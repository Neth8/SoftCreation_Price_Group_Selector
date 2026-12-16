
/* V1.1.00 — Production Control. Existing Factory tab is intentionally untouched. */
(function(){
'use strict';
const PC_REST='https://qyxgamverzdmhtvezbft.supabase.co/rest/v1',PC_WORKSPACE='softcreation_main',PC_KEY_STORE='spgs_supabase_browser_key_v1';
let pcSearchTermNov3='';
let pcSelectedOrderKeys=new Set();
let pcCurrentGroupKey='';
let pcSavedExtraQty=null;
let pcSavedOverrideReason=null;
let pcView='planner',pcCloud={requests:[],lines:[],allocations:[],messages:[],audit:[],policies:[],releases:[]},pcBasket=[],pcSelectedRequest='',pcReturnTarget='',pcPlannerItemKey='';
function pcKey(){const k=(localStorage.getItem(PC_KEY_STORE)||'').trim();if(!k)throw new Error('SoftCreation cloud key is not configured on this device.');return k}
function pcHeaders(extra={}){const k=pcKey(),h={apikey:k,...extra};if(k.startsWith('eyJ'))h.Authorization='Bearer '+k;return h}
async function pcFetch(path,options={}){const r=await fetch(PC_REST+path,{...options,headers:pcHeaders(options.headers||{})});if(!r.ok){const b=await r.text().catch(()=>r.statusText);throw new Error(`Production Control DB ${r.status}: ${b.slice(0,500)}`)}if(r.status===204)return null;const t=await r.text();return t?JSON.parse(t):null}
async function pcRpc(name,args){return await pcFetch('/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args||{})})}
function pcHas(p){
  const role=String(currentUser?.role||'').toLowerCase();
  if(role==='admin')return true;
  // Permissions must be granted by Admin; a role alone grants nothing.
  if(typeof hasPerm!=='function'||!hasPerm(p))return false;
  // Keep role separation even if a legacy account has an old approval flag.
  if(role==='sales' && ['production_control_approve','production_control_policy'].includes(p))return false;
  if(role==='manager' && p==='production_control_create')return false;
  return true;
}
function pcEsc(v){return typeof esc==='function'?esc(v):String(v??'')}
function pcNum(v){return Number(v||0)}
function pcMoney(v){return pcNum(v).toLocaleString(undefined,{maximumFractionDigits:2})}
function pcNorm(v){return String(v??'').trim().toUpperCase().replace(/\s+/g,' ')}
// A factory product is identified by its manufacturing specification, not by
// which Sales Order / manually created Item Master ID introduced the demand.
// Keep a stable existing Item Master ID where available: legacy policies,
// downstream source_item_id and historical IDs must not be rewritten.
function pcSpecKey(l){
 const size=String(l?.size||l?.size_label||'').toUpperCase().replace(/\s*MM\s*/g,'').replace(/[×✕]/g,'X').replace(/\s*X\s*/g,'X').replace(/\s+/g,'');
 const material=pcNorm(l?.material).replace(/^DT TOP$/,'ELP HYBRID');
 const layout=pcNorm(l?.layout).replace(/\s+/g,'');
 const pcs=pcNum(l?.pcs??l?.pcs_per_roll);
 const unit=pcNorm(l?.unit||'Rolls');
 const desc=pcNorm(l?.desc||l?.description||'ELP');
 return ['SPEC',desc,size,material,layout,pcs,unit].join('|');
}
function pcCanonicalMaster(l){
 const key=pcSpecKey(l);
 const matches=(state.items||[]).filter(i=>pcSpecKey(i)===key);
 if(!matches.length)return null;
 // Stable primary identity for identical physical specifications.
 return matches.sort((a,b)=>String(a.id||'').localeCompare(String(b.id||'')))[0];
}
function pcLineKey(l){
 const primary=pcCanonicalMaster(l);
 if(primary?.id)return 'ID:'+String(primary.id);
 return pcSpecKey(l);
}
function pcPolicy(k){
 const direct=pcCloud.policies.find(x=>x.item_key===k);
 if(direct)return direct;
 // Preserve policies saved under another legacy Item Master ID.
 const matching=(state.items||[]).find(i=>pcLineKey(i)===k);
 if(matching){
   const aliases=(state.items||[]).filter(i=>pcSpecKey(i)===pcSpecKey(matching)).map(i=>'ID:'+i.id);
   const legacy=pcCloud.policies.find(x=>aliases.includes(x.item_key)||x.item_key===pcSpecKey(matching));
   if(legacy)return legacy;
 }
 return {safety_stock_qty:0,available_stock_qty:0,cover_weeks:2};
}
function pcLineLabel(l){return [l?.desc,l?.size,l?.material,l?.layout,l?.pcs?`${l.pcs} pcs/roll`:null].filter(Boolean).join(' • ')}

const pcOpenReqStatuses=()=>new Set(['Pending Approval','Approved']),pcOpenProdStatuses=()=>new Set(['Requested','Approved','Planned','In Production','QC Check']);
function pcFulfilmentForSO(so){return (state.dealerFulfilments||[]).find(p=>p.sourceSOId===so.id||p.id===so.fulfilmentPlanId)||null}
let pcOrdexaSent=new Map(),pcOrdexaReady=false,pcOrdexaConflicts=[];
async function pcLoadOrdexaSent(){
 pcOrdexaReady=false;
 const rows=await pcRpc('spgs_pc_ordexa_dispatch_totals',{});
 if(!Array.isArray(rows))throw new Error('Unexpected Ordexa dispatch totals response');
 const next=new Map();
 for(const r of rows){next.set(String(r.source_so_id)+'|'+String(r.source_line_index),pcNum(r.sent_qty));}
 pcOrdexaSent=next;pcOrdexaReady=true;pcOrdexaConflicts=[];
 for(const so of (state.salesOrders||[]))for(let i=0;i<(so.lines||[]).length;i++){
   const existing=pcLegacyDispatchedForSOLine(so,i),cloud=pcOrdexaSent.get(String(so.id)+'|'+i)||0;
   if(existing>0&&cloud>0)pcOrdexaConflicts.push((so.soNo||so.id)+' line '+i);
 }
 if(pcOrdexaConflicts.length)console.error('SPGS duplicate dispatch source requires reconciliation',pcOrdexaConflicts);
}
function pcLegacyDispatchedForSOLine(so,i){const p=pcFulfilmentForSO(so);if(!p)return 0;const statuses=new Set(['Handed to Courier','In Transit','Delivered']);return (p.consignments||[]).filter(c=>statuses.has(String(c.status||''))).reduce((n,c)=>n+pcNum((c.allocations||[]).find(a=>Number(a.lineIndex)===Number(i))?.qty),0)}
function pcDispatchedForSOLine(so,i){
 const old=pcLegacyDispatchedForSOLine(so,i),now=pcOrdexaSent.get(String(so.id)+'|'+i)||0;
 // Overlapping sources are an unresolved reconciliation conflict; do not sum.
 return Math.max(old,now);
}

// Read-only per-line dispatch snapshot for the existing Open Plan modal.
// Uses the same freshly verified quantities as Production Control.
window.spgsGetSalesOrderPlanProgressV4=async function(sourceSoId){
 await pcLoadOrdexaSent();
 const so=(state.salesOrders||[]).find(x=>String(x.id)===String(sourceSoId));
 if(!so)throw new Error('Linked Sales Order not found in current workspace');
 return {sourceSoId:String(so.id),salesOrderNo:String(so.soNo||''),lines:(so.lines||[]).map((l,i)=>{
   const ordered=Math.max(0,Number(l.qty||0));
   const sent=Math.max(0,Math.min(ordered,Number(pcDispatchedForSOLine(so,i))||0));
   return {index:i,ordered,sent,remaining:Math.max(0,ordered-sent)};
 })};
};

// Read-only status bridge for Sales Orders list; inside Production Control closure.
window.spgsGetSalesOrderStatusesV2=async function(){
 await pcLoadOrdexaSent();
 const statuses={};
 for(const so of (state.salesOrders||[])){
   let ordered=0,sent=0,invalid=false;
   for(let i=0;i<(so.lines||[]).length;i++){
     const l=so.lines[i];if(l.use===false)continue;
     const qty=Number(l.qty||0), shipped=Number(pcDispatchedForSOLine(so,i));
     if(!Number.isFinite(qty)||qty<0||!Number.isFinite(shipped)){invalid=true;break;}
     ordered+=qty;sent+=Math.min(qty,Math.max(0,shipped));
   }
   statuses[String(so.id)]=invalid||ordered<=0?'Unknown':sent>=ordered-0.00001?'Fully Sent':sent>0?'Partially Sent':'New';
 }
 return statuses;
};
// Extended read-only order progress: quantities come from exactly the same source
// as Production Control. This endpoint does NOT provide a dispatch event timestamp.
window.spgsGetSalesOrderProgressV3=async function(){
 await pcLoadOrdexaSent();
 const statuses={};
 for(const so of (state.salesOrders||[])){
   let ordered=0,sent=0,invalid=false;
   for(let i=0;i<(so.lines||[]).length;i++){
     const l=so.lines[i];if(l.use===false)continue;
     const qty=Number(l.qty||0), shipped=Number(pcDispatchedForSOLine(so,i));
     if(!Number.isFinite(qty)||qty<0||!Number.isFinite(shipped)){invalid=true;break;}
     ordered+=qty;sent+=Math.min(qty,Math.max(0,shipped));
   }
   const status=invalid||ordered<=0?'Unknown':sent>=ordered-0.00001?'Fully Sent':sent>0?'Partially Sent':'New';
   statuses[String(so.id)]={status,ordered,sent,remaining:Math.max(0,ordered-sent),lastDispatchAt:null};
 }
 return statuses;
};

async function pcCheckDispatchSafe(){
 await pcLoadOrdexaSent();
 if(pcOrdexaConflicts.length)throw new Error('Dispatch records overlap in old fulfilments and Ordexa: '+pcOrdexaConflicts.slice(0,4).join(', ')+'. Reconcile before releasing production.');
}

function pcDeliveredMovementWeeks(k){const now=Date.now(),w=7*86400000,b=[0,0,0,0];(state.dealerFulfilments||[]).forEach(p=>(p.consignments||[]).forEach(c=>{if(c.status!=='Delivered')return;const t=Date.parse(c.deliveredDate||c.updatedAt||0);if(!t)return;const bi=Math.floor((now-t)/w);if(bi<0||bi>3)return;(c.allocations||[]).forEach(a=>{const l=p.lines?.[Number(a.lineIndex)];if(l&&pcLineKey(l)===k)b[3-bi]+=pcNum(a.qty)})}));return b}
function pcAllocatedToOpenRequests(soid,i){const ids=new Set(pcCloud.lines.filter(l=>{const r=pcCloud.requests.find(x=>x.id===l.request_id);return r&&pcOpenReqStatuses().has(r.status)}).map(l=>l.id));return pcCloud.allocations.filter(a=>ids.has(a.request_line_id)&&a.source_so_id===soid&&Number(a.source_so_line_index)===Number(i)).reduce((n,a)=>n+pcNum(a.allocated_qty),0)}
function pcPipelineForItem(k){return (state.productionRequests||[]).filter(r=>pcOpenProdStatuses().has(String(r.status||''))&&pcLineKey(r)===k).reduce((n,r)=>n+pcNum(r.requestQty),0)}
function pcIsBarcodeLabelLine(l){
  if(!l)return false;
  const kind=String(l.kind||'').toLowerCase().trim();
  if(['device','product','ribbon','paper','supply','hardware','accessory'].includes(kind))return false;
  const text=[l.desc,l.description,l.name,l.material,l.size,l.layout].filter(Boolean).join(' ').toLowerCase();
  if(/\b(ribbon|wax|resin|pos paper|paper roll|thermal paper|receipt roll|printer|scanner|barcode scanner|scale|cash drawer|adapter|cable|printhead|battery|stand|tablet|pos terminal)\b/i.test(text))return false;
  if(kind==='label')return true;
  if(/\b(elp|label|sticker|dt eco|elp hybrid|highstick|pvc|tt)\b/i.test(text))return true;
  if(/\d+\s*up\b/i.test(String(l.layout||'')))return true;
  return false;
}
function pcDemandGroups(){
  const m=new Map();
  (state.salesOrders||[]).forEach(so=>{
    if(String(so.status).toLowerCase()==='cancelled')return;
    (so.lines||[]).forEach((l,i)=>{
      if(l.use===false)return;
      if(!pcIsBarcodeLabelLine(l))return;
      const k=pcLineKey(l);
      let g=m.get(k);
      if(!g){
        g={key:k,sourceItemId:pcCanonicalMaster(l)?.id||l.itemId||'',desc:l.desc||'Item',size:l.size||'',material:l.material||'',layout:l.layout||'',pcs:pcNum(l.pcs),unit:l.unit||'Rolls',orders:[]};
        m.set(k,g);
      }
      const ordered=pcNum(l.qty),
            dispatched=Math.min(ordered,pcDispatchedForSOLine(so,i)),
            cancelled=pcNum(l.cancelledQty),
            grossOpen=Math.max(0,ordered-dispatched-cancelled),
            allocated=Math.min(grossOpen,pcAllocatedToOpenRequests(so.id,i)),
            available=Math.max(0,grossOpen-allocated);
      const coveredBySoftCreationSoNo=l.coveredBySoftCreationSoNo||'';
      const coveredBySoftCreationSoId=l.coveredBySoftCreationSoId||'';
      const alreadyAddedQty=pcNum(l.alreadyAddedQty);

      if(grossOpen>0 && available>0 && !coveredBySoftCreationSoNo){
        g.orders.push({
          sourceSoId:so.id,
          sourceSoNo:so.soNo||so.id,
          lineIndex:i,
          customer:so.customerName||'',
          requiredDate:so.needDate||'',
          ordered,
          dispatched,
          cancelled,
          grossOpen,
          allocated,
          available,
          coveredBySoftCreationSoNo,
          coveredBySoftCreationSoId,
          alreadyAddedQty
        });
      }
    });
  });
  return [...m.values()].map(g=>{
    const p=pcPolicy(g.key),movement=pcDeliveredMovementWeeks(g.key),avg=movement.reduce((a,b)=>a+b,0)/4,coverWeeks=Math.max(.25,pcNum(p.cover_weeks)||2),demand=g.orders.reduce((n,o)=>n+o.available,0),cover=Math.ceil(avg*coverWeeks),safety=Math.max(0,pcNum(p.safety_stock_qty)),stock=Math.max(0,pcNum(p.available_stock_qty)),pipeline=Math.max(0,pcPipelineForItem(g.key)),recommended=Math.max(0,Math.ceil(demand+cover+safety-stock-pipeline));
    return {...g,movement,avg,coverWeeks,demand,cover,safety,stock,pipeline,recommended};
  }).filter(g=>g.orders.length>0).sort((a,b)=>b.recommended-a.recommended||a.size.localeCompare(b.size,undefined,{numeric:true}));
}
// Customer matching is exact after case and whitespace normalization; never use a substring.
function pcIsSoftcreationOrder(o){
  const c=pcNorm(o?.customer).replace(/[.,]/g,'').replace(/\s*\(\s*/g,' (').replace(/\s*\)\s*/g,')').replace(/\s+/g,' ').trim();
  return c==='SOFTCREATION (PVT) LTD'||c==='SOFTCREATION'||c.startsWith('SOFTCREATION');
}
function pcOrderSelectionKey(o){return String(o.sourceSoId)+'|'+Number(o.lineIndex)}

function pcSyncSelectedOrderKeys(g){
  if(!g){
    pcSelectedOrderKeys.clear();
    pcCurrentGroupKey='';
    return;
  }
  if(pcCurrentGroupKey!==g.key){
    pcCurrentGroupKey=g.key;
    pcSelectedOrderKeys.clear();
    (g.orders||[]).forEach(o=>{
      if(o.available>0)pcSelectedOrderKeys.add(pcOrderSelectionKey(o));
    });
  }else{
    const valid=new Set((g.orders||[]).filter(o=>o.available>0).map(pcOrderSelectionKey));
    for(const k of pcSelectedOrderKeys){
      if(!valid.has(k))pcSelectedOrderKeys.delete(k);
    }
  }
}

function pcSelectedOrders(g){
  if(!g)return [];
  return (g.orders||[]).filter(o=>o.available>0&&pcSelectedOrderKeys.has(pcOrderSelectionKey(o)));
}

function pcSelectedDemand(g){
  return pcSelectedOrders(g).reduce((sum,o)=>sum+pcNum(o.available),0);
}

function pcSelectedRecommended(g){
  return Math.max(0,Math.ceil(pcSelectedDemand(g)+g.cover+g.safety-g.stock-g.pipeline));
}

function pcSelectionSummary(g){
  const chosen=pcSelectedOrders(g);
  if(!chosen.length)return 'No Sales Orders selected · 0 rolls';
  const names=chosen.map(o=>o.sourceSoNo).slice(0,3).join(', ');
  const more=chosen.length>3?` +${chosen.length-3} more`:'';
  return `${chosen.length} Sales Order line(s) selected · ${pcMoney(pcSelectedDemand(g))} rolls (${names}${more})`;
}

window.pcToggleOrderSelection=function(soId,lineIndex,checked){
  const g=pcGroup(pcPlannerItemKey);
  if(!g)return;
  const key=String(soId)+'|'+Number(lineIndex);
  if(checked){
    pcSelectedOrderKeys.add(key);
  }else{
    pcSelectedOrderKeys.delete(key);
  }
  pcRender();
};

window.pcToggleSelectAllOrders=function(checked){
  const g=pcGroup(pcPlannerItemKey);
  if(!g)return;
  if(checked){
    (g.orders||[]).forEach(o=>{
      if(o.available>0)pcSelectedOrderKeys.add(pcOrderSelectionKey(o));
    });
  }else{
    pcSelectedOrderKeys.clear();
  }
  pcRender();
};

function pcEnsureAlreadyAddedModal(){
  if(document.getElementById('pcAlreadyAddedModal'))return;
  document.body.insertAdjacentHTML('beforeend',`
    <div id="pcAlreadyAddedModal" class="modal" role="dialog" aria-modal="true">
      <div class="modal-card" style="max-width:560px">
        <div class="modal-head" style="display:flex;justify-content:space-between;align-items:center">
          <b>Mark Demand as Already Added</b>
          <button class="closex" type="button" onclick="pcCloseAlreadyAddedModal()">×</button>
        </div>
        <div class="modal-body" style="padding:16px 20px">
          <input type="hidden" id="pcAlreadyAddedSoId">
          <input type="hidden" id="pcAlreadyAddedLineIndex">
          <div id="pcAlreadyAddedMeta" class="notice" style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;line-height:1.6"></div>
          <div class="field" style="margin-top:14px">
            <label><b>Covering SoftCreation Order *</b></label>
            <select id="pcAlreadyAddedScOrder" style="width:100%"></select>
            <div class="hint" style="color:#64748b;font-size:11px;margin-top:4px">Select the SoftCreation order that includes this customer requirement to prevent duplicate production.</div>
          </div>
          <div class="field" style="margin-top:12px;border:1px dashed #cbd5e1;padding:10px 14px;border-radius:8px;background:#f8fafc">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <label style="margin:0;font-weight:700">Customer Purchase Order (PO)</label>
              <span id="pcAlreadyAddedPOBadge" style="font-size:11px"></span>
            </div>
            <div id="pcAlreadyAddedPOExisting" style="font-size:12px;margin:4px 0"></div>
            <div style="margin-top:6px">
              <input id="pcAlreadyAddedPOFile" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*" style="font-size:12px">
            </div>
            <div class="hint" style="color:#64748b;font-size:11px;margin-top:4px">Attach customer PO so production and stores can view and verify it when sending to factory.</div>
          </div>
          <div class="field" style="margin-top:12px">
            <label><b>Remarks / Note</b></label>
            <textarea id="pcAlreadyAddedReason" placeholder="Optional explanation (e.g. Qty included in SoftCreation batch)..." style="width:100%;height:70px;box-sizing:border-box"></textarea>
          </div>
          <div class="actions" style="margin-top:16px;display:flex;justify-content:flex-end;gap:10px">
            <button type="button" class="btn ghost" onclick="pcCloseAlreadyAddedModal()">Keep Open Demand</button>
            <button type="button" class="btn amber" id="pcAlreadyAddedConfirmBtn" style="background:#d97706;border-color:#b45309;color:#fff" onclick="pcConfirmAlreadyAdded()">Confirm Already Added</button>
          </div>
        </div>
      </div>
    </div>
  `);
}

window.pcOpenAlreadyAddedModal=function(soId,lineIndex){
  pcEnsureAlreadyAddedModal();
  const so=(state.salesOrders||[]).find(s=>String(s.id)===String(soId));
  if(!so)return toast('Sales order not found');
  if(pcIsSoftcreationOrder({customer:so.customerName})){
    return toast('SoftCreation orders cannot be marked as Already Added.');
  }
  const l=so.lines?.[lineIndex];
  if(!l)return toast('Order line not found');

  const ordered=pcNum(l.qty);
  const dispatched=Math.min(ordered,pcDispatchedForSOLine(so,lineIndex));
  const cancelled=pcNum(l.cancelledQty);
  const grossOpen=Math.max(0,ordered-dispatched-cancelled);
  const allocated=Math.min(grossOpen,pcAllocatedToOpenRequests(so.id,lineIndex));
  const available=Math.max(0,grossOpen-allocated);

  if(available<=0)return toast('No open demand remains to mark on this line.');

  const g=pcGroup(pcPlannerItemKey);
  const scSelect=document.getElementById('pcAlreadyAddedScOrder');
  if(scSelect && g){
    const scOrders=(g.orders||[]).filter(o=>pcIsSoftcreationOrder(o) && String(o.sourceSoId)!==String(soId));
    let options='';
    if(scOrders.length>0){
      options=scOrders.map(o=>`<option value="${pcEsc(o.sourceSoId)}|${pcEsc(o.sourceSoNo)}">${pcEsc(o.sourceSoNo)} — SoftCreation (Pvt) Ltd (${pcMoney(o.available)} rolls open / ${pcMoney(o.ordered)} ordered)</option>`).join('');
      options+=`<option value="NONE">-- Direct Cancellation (Not inside SoftCreation) --</option>`;
    }else{
      options=`<option value="NONE">-- Direct Cancellation (No open SoftCreation order found for this item) --</option>`;
    }
    scSelect.innerHTML=options;
  }

  document.getElementById('pcAlreadyAddedSoId').value=soId;
  document.getElementById('pcAlreadyAddedLineIndex').value=lineIndex;
  document.getElementById('pcAlreadyAddedReason').value='';
  document.getElementById('pcAlreadyAddedMeta').innerHTML=`
    <b>Sales Order: ${pcEsc(so.soNo||so.id)}</b> • Customer: <b>${pcEsc(so.customerName||'')}</b><br>
    Item: <b>${pcEsc(l.desc||'Item')} ${pcEsc(l.size||'')} ${pcEsc(l.material||'')}</b><br>
    Ordered: <b>${pcMoney(ordered)}</b> • Open Demand: <b>${pcMoney(available)} ${pcEsc(l.unit||'Rolls')}</b>
  `;

  const poBadge=document.getElementById('pcAlreadyAddedPOBadge');
  const poExisting=document.getElementById('pcAlreadyAddedPOExisting');
  if(so.poAttachment){
    if(poBadge)poBadge.innerHTML='<span style="color:#16a34a;font-weight:700">✓ PO Attached</span>';
    if(poExisting)poExisting.innerHTML=`
      <div style="display:flex;align-items:center;gap:8px">
        <span>📄 ${pcEsc(so.poAttachment.fileName||'Customer PO')}</span>
        <button type="button" class="btn ghost sm" onclick="pcViewPOAttachmentDirect('${pcEsc(so.poAttachment.bucket||'sales-order-po-files')}','${pcEsc(so.poAttachment.path)}')">View PO</button>
      </div>`;
  }else{
    if(poBadge)poBadge.innerHTML='<span style="color:#64748b">No PO attached</span>';
    if(poExisting)poExisting.innerHTML='<span style="color:#94a3b8">Attach customer PO file below (optional).</span>';
  }
  const fileInp=document.getElementById('pcAlreadyAddedPOFile');
  if(fileInp)fileInp.value='';

  document.getElementById('pcAlreadyAddedModal')?.classList.add('show');
};

window.pcCloseAlreadyAddedModal=function(){
  document.getElementById('pcAlreadyAddedModal')?.classList.remove('show');
};

window.pcConfirmAlreadyAdded=async function(){
  const soId=document.getElementById('pcAlreadyAddedSoId')?.value;
  const lineIndex=Number(document.getElementById('pcAlreadyAddedLineIndex')?.value);
  const scVal=String(document.getElementById('pcAlreadyAddedScOrder')?.value||'');
  let note=String(document.getElementById('pcAlreadyAddedReason')?.value||'').trim();

  const isNone=scVal==='NONE'||!scVal;
  let scSoId='',scSoNo='';
  if(!isNone){
    const parts=scVal.split('|');
    scSoId=parts[0];
    scSoNo=parts[1]||parts[0];
  }else{
    if(!note){
      return toast('Please enter a reason for cancellation when not linked to a SoftCreation order.');
    }
  }

  const so=(state.salesOrders||[]).find(s=>String(s.id)===String(soId));
  if(!so)return toast('Sales order not found');
  const l=so.lines?.[lineIndex];
  if(!l)return toast('Order line not found');

  const ordered=pcNum(l.qty);
  const dispatched=Math.min(ordered,pcDispatchedForSOLine(so,lineIndex));
  const cancelled=pcNum(l.cancelledQty);
  const grossOpen=Math.max(0,ordered-dispatched-cancelled);
  const allocated=Math.min(grossOpen,pcAllocatedToOpenRequests(so.id,lineIndex));
  const available=Math.max(0,grossOpen-allocated);

  if(available<=0){
    pcCloseAlreadyAddedModal();
    return toast('No open demand available to mark on this line.');
  }

  const confirmBtn=document.getElementById('pcAlreadyAddedConfirmBtn');
  if(confirmBtn)confirmBtn.disabled=true;

  // Upload PO file if selected
  const fileInp=document.getElementById('pcAlreadyAddedPOFile');
  if(fileInp?.files?.[0]){
    try{
      const file=fileInp.files[0];
      const nonce=(crypto?.randomUUID?.()||uid('po')).replace(/[^a-zA-Z0-9_-]/g,'');
      const safePart=String(so.id).replace(/[^\w.-]+/g,'_');
      const path=`sales-orders/${safePart}/${Date.now()}_${nonce}_${encodeURIComponent(file.name)}`;
      const key=(localStorage.getItem('spgs_supabase_browser_key_v1')||window.SPGS_SUPABASE_ANON_KEY||'').trim();
      const upUrl=`https://qyxgamverzdmhtvezbft.supabase.co/storage/v1/object/sales-order-po-files/${path}`;
      const res=await fetch(upUrl,{
        method:'POST',
        headers:{
          apikey:key,
          Authorization:`Bearer ${key}`,
          'Content-Type':file.type||'application/octet-stream',
          'cache-control':'max-age=3600',
          'x-upsert':'false'
        },
        body:file
      });
      if(res.ok){
        so.poAttachment={
          storage:'supabase',
          bucket:'sales-order-po-files',
          path,
          fileName:file.name||'Customer PO',
          mime:file.type||'',
          bytes:Number(file.size||0),
          uploadedAt:new Date().toISOString(),
          uploadedBy:currentUser?.display||currentUser?.username||'User'
        };
        audit('SALES_ORDER_PO_ATTACHMENT',`${so.soNo} • ${so.poAttachment.fileName}`);
      }
    }catch(err){
      console.warn('PO file upload error in Already Added modal:', err);
    }
  }

  const now=new Date().toISOString();
  const userName=currentUser?.display||currentUser?.username||'User';

  if(!note && scSoNo){
    note=`Demand covered under SoftCreation order ${scSoNo} (Already Added)`;
  }

  l.cancelledQty=cancelled+available;
  if(scSoNo){
    l.coveredBySoftCreationSoId=scSoId;
    l.coveredBySoftCreationSoNo=scSoNo;
    l.alreadyAddedQty=available;

    // Link customer PO to covering SoftCreation order
    if(so.poAttachment){
      const scSo=(state.salesOrders||[]).find(s=>String(s.id)===String(scSoId));
      if(scSo){
        scSo.linkedCustomerPOs=scSo.linkedCustomerPOs||[];
        if(!scSo.linkedCustomerPOs.some(p=>p.sourceSoId===so.id)){
          scSo.linkedCustomerPOs.push({
            sourceSoId:so.id,
            sourceSoNo:so.soNo,
            customerName:so.customerName,
            poAttachment:so.poAttachment,
            linkedAt:now,
            linkedBy:userName
          });
        }
      }
    }
  }
  l.cancellationHistory=l.cancellationHistory||[];
  l.cancellationHistory.push({
    reason:note,
    coveredBySoftCreationSoNo:scSoNo||'',
    cancelledQty:available,
    user:userName,
    username:currentUser?.username||'user',
    at:now
  });

  so.history=so.history||[];
  so.history.push({
    action:scSoNo?'Demand Already Added':'Demand Cancelled',
    by:userName,
    at:now,
    note:`Line ${lineIndex+1} (${l.desc} ${l.size}): ${available} rolls demand ${scSoNo?'covered in '+scSoNo:'cancelled'}. Note: ${note}`
  });

  pcSelectedOrderKeys.delete(String(soId)+'|'+lineIndex);

  saveState();
  if(confirmBtn)confirmBtn.disabled=false;
  pcCloseAlreadyAddedModal();
  pcRender();
  toast(scSoNo
    ? `Marked ${so.soNo}: ${available} rolls covered under SoftCreation ${scSoNo}`
    : `Cancelled demand for ${so.soNo}: ${available} rolls removed from planning.`
  );
};

window.pcRevertAlreadyAdded=function(soId,lineIndex){
  const so=(state.salesOrders||[]).find(s=>String(s.id)===String(soId));
  if(!so)return toast('Sales order not found');
  const l=so.lines?.[lineIndex];
  if(!l)return toast('Order line not found');

  const coveredQty=pcNum(l.alreadyAddedQty||l.cancelledQty);
  if(coveredQty<=0)return toast('No already added demand to revert.');

  const scSoNo=l.coveredBySoftCreationSoNo||'';
  l.cancelledQty=Math.max(0,pcNum(l.cancelledQty)-coveredQty);
  l.alreadyAddedQty=0;
  l.coveredBySoftCreationSoId='';
  l.coveredBySoftCreationSoNo='';

  const now=new Date().toISOString();
  const userName=currentUser?.display||currentUser?.username||'User';
  l.cancellationHistory=l.cancellationHistory||[];
  l.cancellationHistory.push({
    action:'Already Added Reverted',
    revertedQty:coveredQty,
    user:userName,
    username:currentUser?.username||'user',
    at:now
  });
  so.history=so.history||[];
  so.history.push({
    action:'Demand Restored',
    by:userName,
    at:now,
    note:`Line ${lineIndex+1}: Reverted Already Added status (restored ${coveredQty} rolls to Production Control)`
  });

  pcSelectedOrderKeys.add(String(soId)+'|'+lineIndex);

  saveState();
  pcRender();
  toast(`Restored ${coveredQty} rolls demand for ${so.soNo}`);
};

// Backwards compatibility aliases
window.pcOpenCancelDemandModal=window.pcOpenAlreadyAddedModal;
window.pcCloseCancelDemandModal=window.pcCloseAlreadyAddedModal;
window.pcConfirmCancelDemand=window.pcConfirmAlreadyAdded;
window.pcCloseScOrdersModal=function(){};
function pcGroup(k){return pcDemandGroups().find(x=>x.key===k)||null}
async function pcLoadCloud(){const q='?select=*&order=created_at.desc';const [requests,lines,allocations,messages,audit,policies,releases]=await Promise.all([
pcFetch('/spgs_prod_control_requests?workspace=eq.'+encodeURIComponent(PC_WORKSPACE)+'&select=*&order=created_at.desc'),pcFetch('/spgs_prod_control_request_lines'+q),pcFetch('/spgs_prod_control_so_allocations'+q),pcFetch('/spgs_prod_control_messages'+q),pcFetch('/spgs_prod_control_audit'+q),pcFetch('/spgs_prod_control_item_policy?workspace=eq.'+encodeURIComponent(PC_WORKSPACE)+'&select=*'),pcFetch('/spgs_prod_control_releases?workspace=eq.'+encodeURIComponent(PC_WORKSPACE)+'&select=*&order=created_at.asc')]);pcCloud={requests:requests||[],lines:lines||[],allocations:allocations||[],messages:messages||[],audit:audit||[],policies:policies||[],releases:releases||[]}}
/* A production-control order cycle is historical only when ALL its allocated
   sales-order lines are fully dispatched.  Archive is derived from dispatched
   quantities, not the product specification, so a fresh SO starts a new cycle. */
function pcRequestFullyDispatchedV1130(request){
  if(!request || ['Pending Approval','Returned'].includes(String(request.status)))return false;
  // Remove production request from active list once its factory production job(s) are Dispatched / Received / GRN Closed
  const linkedJobs=(state.productionRequests||[]).filter(j=>String(j?.productionControlRequestId||'')===String(request.id));
  if(linkedJobs.length>0 && linkedJobs.every(j=>['Dispatched','Received','GRN Closed'].includes(String(j.status||'')))){
    return true;
  }
  const lines=(pcCloud.lines||[]).filter(l=>String(l.request_id)===String(request.id));
  if(!lines.length)return false;
  const allocations=(pcCloud.allocations||[]).filter(a=>lines.some(l=>String(l.id)===String(a.request_line_id)));
  if(!allocations.length || !pcOrdexaReady)return false;
  // Compare with the verified dispatch snapshot even when the sales order
  // has not yet been hydrated into this browser's local state.
  return allocations.every(a=>{
    const index=Number(a.source_so_line_index);
    const so=(state.salesOrders||[]).find(x=>String(x.id)===String(a.source_so_id));
    const key=String(a.source_so_id)+'|'+index;
    // Archiving a Production Control request is based on the quantity actually
    // allocated to that request, NOT the full Sales Order line quantity. A
    // single Sales Order line may be covered by several production requests.
    const required=pcNum(a.allocated_qty);
    const cloudSent=pcOrdexaSent.has(key)?pcNum(pcOrdexaSent.get(key)):0;
    const legacySent=so?pcLegacyDispatchedForSOLine(so,index):0;
    const dispatched=Math.max(cloudSent,legacySent);
    if(required<=0 || (!pcOrdexaSent.has(key) && legacySent<=0))return false;
    return dispatched+0.00001>=required;
  });
}
function pcHistoryRequestIdsV1130(){
  return new Set((pcCloud.requests||[]).filter(pcRequestFullyDispatchedV1130).map(r=>String(r.id)));
}
function pcIsArchivedProductionJobV1130(job){
  if(!job)return false;
  if(['Dispatched','Received','GRN Closed'].includes(String(job.status||'')))return true;
  const id=job.productionControlRequestId;
  return !!id && pcHistoryRequestIdsV1130().has(String(id));
}
window.pcIsArchivedProductionJobV1130=pcIsArchivedProductionJobV1130;
function pcRequestLines(id){return pcCloud.lines.filter(x=>x.request_id===id).sort((a,b)=>a.line_no-b.line_no)}
function pcRequestAlloc(id){return pcCloud.allocations.filter(x=>x.request_line_id===id)}
function pcRequestMsgs(id){return pcCloud.messages.filter(x=>x.request_id===id).sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at))}
function pcRequestAudit(id){return pcCloud.audit.filter(x=>x.request_id===id).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at))}
async function pcConsumeReleases(){for(const rel of (pcCloud.releases||[]).filter(x=>!x.consumed_at)){const p=rel.payload||{},exists=(state.productionRequests||[]).some(r=>r.productionControlReleaseId===rel.id||r.productionControlLineId===p.request_line_id);const req=(pcCloud.requests||[]).find(x=>x.id===(p.request_id||rel.request_id));const reqLine=(pcCloud.lines||[]).find(x=>x.id===(p.request_line_id||rel.request_line_id));const rawReason=String(p.override_reason||reqLine?.override_reason||p.reason||p.request_reason||req?.reason||'').trim();const extraMeta=window.ejParseExtraTag?.(rawReason)||window.ejParseExtraTag?.(req?.reason||'');const reqReason=extraMeta?extraMeta.note:String(p.reason||p.request_reason||req?.reason||'').trim();if(!exists){const now=new Date().toISOString(),prod={id:uid('prod'),orderNo:typeof prodNoV8==='function'?prodNoV8():('PC-'+String(p.request_no||'').replace(/\W+/g,'-')),piId:'',piSerial:'',quoteId:'',poRef:'',customerId:'',customerName:'Stock / Sales Order Demand',customerPhone:'',ownerUser:currentUser?.username||'',ownerDisplay:currentUser?.display||currentUser?.username||'',lineIndex:0,itemId:p.source_item_id||'',desc:p.description||'ELP',size:p.size_label||'',material:p.material||'',layout:p.layout||'',pcs:pcNum(p.pcs_per_roll),piQty:0,requestQty:pcNum(p.requested_qty),unit:p.unit||'Rolls',needDate:p.required_date||'',priority:'normal',shift:'day',requestNote:reqReason,productionMode:extraMeta?'extra_jbr_stock':'job_only',extraJbrQty:extraMeta?extraMeta.jbrQty:0,extraJbrEstRolls:extraMeta?extraMeta.estRolls:0,extraJbrWidthMm:extraMeta?extraMeta.widthMm:206,extraJbrLengthM:extraMeta?extraMeta.lengthM:1500,extraJbrNote:extraMeta?extraMeta.note:'',instructions:reqReason?`NOTE: ${reqReason} • Production Control ${p.request_no||''} • ${p.material_mode||''}`:`Production Control ${p.request_no||''} • ${p.material_mode||''}`,status:'Requested',createdBy:currentUser?.display||currentUser?.username||'System',createdByUser:currentUser?.username||'system',createdAt:now,productionControlRequestId:p.request_id||rel.request_id,productionControlRequestNo:p.request_no||'',productionControlLineId:p.request_line_id||rel.request_line_id,productionControlReleaseId:rel.id,history:[{status:'Requested',note:`Released from Production Control ${p.request_no||''}${extraMeta?` [Die-Cut Extra JBR Stock: ${extraMeta.jbrQty} JBRs, ~${extraMeta.estRolls} est. rolls]`:''}${reqReason?` (Note: ${reqReason})`:''}`,by:currentUser?.display||currentUser?.username||'System',username:currentUser?.username||'system',at:now}]};state.productionRequests=state.productionRequests||[];state.productionRequests.unshift(prod);saveState()}await pcRpc('spgs_pc_mark_release_consumed',{p_release_id:rel.id,p_username:currentUser?.username||''})}}
function pcSyncRequestNotes(){if(!Array.isArray(state?.productionRequests)||!Array.isArray(pcCloud?.requests))return;let changed=false;state.productionRequests.forEach(r=>{const req=pcCloud.requests.find(x=>x.id===r.productionControlRequestId);const note=String(r.requestNote||req?.reason||'').trim();if(note){if(!r.requestNote){r.requestNote=note;changed=true}if(r.instructions&&!r.instructions.includes('NOTE:')){r.instructions=`NOTE: ${note} • ${r.instructions}`;changed=true}}});if(changed)saveState()}
window.pcSyncRequestNotes=pcSyncRequestNotes;
window.pcGetGroupV2026=(key)=>pcGroup(key);
window.pcGetSelectedDemandV2026=(g)=>g?pcSelectedDemand(g):0;
window.pcRenderV2026=()=>pcRender();
function pcEnsurePermissions(){if(typeof USER_FEATURES==='undefined')return;[['production_control_view','Production Control — View'],['production_control_create','Production Control — Create / Submit'],['production_control_approve','Production Control — Approve / Return'],['production_control_chat','Production Control — Communication'],['production_control_policy','Production Control — Stock / Safety Settings']].forEach(x=>{if(!USER_FEATURES.some(y=>y[0]===x[0]))USER_FEATURES.push(x)})}

function pcInstallUI(){
  if(document.getElementById('productioncontrol'))return;
  pcEnsurePermissions();
  if(typeof VIEW_PERMS!=='undefined')VIEW_PERMS.productioncontrol='production_control_view';
  const nav=document.querySelector('.nav'),before=nav?.querySelector('[data-view="production"]')||nav?.querySelector('[data-view="settings"]');
  if(nav){const b=document.createElement('button');b.className='navbtn';b.dataset.view='productioncontrol';b.textContent='Production Control';b.onclick=()=>showView('productioncontrol');b.style.display=pcHas('production_control_view')?'inline-block':'none';nav.insertBefore(b,before||null)}
  const section=document.createElement('section');section.id='productioncontrol';section.className='view';section.innerHTML=`
    <div class="panel pc-shell"><div class="panel-title pc-title"><div><span>Production Control</span><small>SC HO planning → Manager approval → existing Products execution</small></div><button class="btn sm pc-refresh" onclick="pcRefresh(true)">Refresh Live Data</button></div>
    <div class="panel-body"><div class="pc-tabs"><button data-pc-view="planner" onclick="pcGo('planner')">Production Request</button><button data-pc-view="approvals" onclick="pcGo('approvals')">Manager Approvals <span id="pcPendingCount"></span></button><button data-pc-view="extrajbr" onclick="pcGo('extrajbr')">Extra JBR Requests <span id="pcExtraJbrCount"></span></button><button data-pc-view="register" onclick="pcGo('register')">Request Register</button><button data-pc-view="history" onclick="pcGo('history')">History <span id="pcHistoryCount"></span></button><button data-pc-view="demand" onclick="pcGo('demand')">Demand / Sales Orders</button></div><div id="pcKpis" class="pc-kpis"></div><div class="pc-search-nov3"><input type="search" id="pcSearchNov3" placeholder="Search current view: order, request, customer, material, item..." oninput="pcSearchChangedNov3(this.value)" aria-label="Search Production Control"></div><div id="pcBody"></div></div></div>`;
  const firstModal=document.querySelector('.modal');if(firstModal)firstModal.insertAdjacentElement('beforebegin',section);else document.querySelector('.app')?.appendChild(section);
  document.body.insertAdjacentHTML('beforeend',`<div id="pcReturnModal" class="modal"><div class="modal-card" style="max-width:520px"><div class="modal-head"><b>Return Production Request</b><button class="closex" onclick="closeModal('pcReturnModal')">×</button></div><div class="modal-body"><div class="field"><label>Return Reason</label><textarea id="pcReturnReason" placeholder="Explain what HO Stores must correct"></textarea></div><div class="actions"><button class="btn amber" onclick="pcConfirmReturn()">Return to HO Stores</button></div></div></div></div>`);
  try{pcEnsureScOrdersModal()}catch(_){}
}
window.pcSearchChangedNov3=function(value){
 pcSearchTermNov3=String(value||'').trim().toLowerCase();
 const body=document.getElementById('pcBody');if(!body)return;
 // Filter visible rows/cards without changing any underlying production quantities.
 const groups=body.querySelectorAll('tbody tr,.pc-approval-entry,.pc-demand-title,.pc-history-entry');
 groups.forEach(row=>{
   row.style.display=(!pcSearchTermNov3||row.textContent.toLowerCase().includes(pcSearchTermNov3))?'':'none';
 });
};
window.pcGo=function(v){pcView=v;pcRender()}
window.pcRefresh=async function(showToast=false){try{await pcLoadOrdexaSent();await pcLoadCloud();await pcConsumeReleases();await pcLoadCloud();pcSyncRequestNotes();pcRender();if(showToast)toast('Production Control live data refreshed')}catch(e){console.error(e);const b=document.getElementById('pcBody');if(b)b.innerHTML=`<div class="notice"><b>Production Control database is not ready.</b><br>${pcEsc(e.message)}<br><br>Run <b>01_PRODUCTION_CONTROL_DATABASE.sql</b> in Supabase, then refresh.</div>`;if(showToast)toast('Production Control refresh failed')}}

// Refresh Production Control every 12s while visible; read-only, no release consumption.
// Never overlap requests, interrupt editing, or replace the existing manual Refresh.
let pcAutoRefreshBusyV20261024=false;
async function pcAutoRefreshV20261024(){
 if(pcAutoRefreshBusyV20261024||document.hidden||!document.querySelector('#productioncontrol.active'))return;
 const active=document.activeElement;
 if(active&&document.querySelector('#productioncontrol')?.contains(active)&&/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))return;
 pcAutoRefreshBusyV20261024=true;
 try{
   await pcLoadOrdexaSent();
   await pcLoadCloud();
   if(!document.hidden&&document.querySelector('#productioncontrol.active'))pcRender();
 }catch(err){console.warn('Production Control automatic refresh failed',err);}
 finally{pcAutoRefreshBusyV20261024=false;}
}
setInterval(()=>{void pcAutoRefreshV20261024();},12000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void pcAutoRefreshV20261024();});
function pcRenderKpis(){
 const groups=pcDemandGroups(),open=groups.reduce((n,x)=>n+x.demand,0),scOpen=groups.reduce((n,g)=>n+g.orders.filter(pcIsSoftcreationOrder).reduce((x,o)=>x+pcNum(o.available),0),0),awaiting=pcCloud.requests.filter(r=>r.status==='Pending Approval').length,pipeline=(state.productionRequests||[]).filter(r=>pcOpenProdStatuses().has(String(r.status||''))).reduce((n,r)=>n+pcNum(r.requestQty),0),stock=pcCloud.policies.reduce((n,p)=>n+pcNum(p.available_stock_qty),0),el=document.getElementById('pcKpis');
 if(el)el.innerHTML=[['OPEN SALES DEMAND',open,'Rolls not allocated to an open PR',''],['SOFTCREATION (PVT) LTD',scOpen,'Outstanding rolls · included in open demand','pc-kpi-softcreation'],['AWAITING APPROVAL',awaiting,'Manager decisions required',''],['PRODUCTION PIPELINE',pipeline,'Current productionRequests',''],['HO AVAILABLE STOCK',stock,'Production Control stock','']].map(x=>`<div class="pc-kpi ${x[3]}"><small>${x[0]}</small><strong>${pcMoney(x[1])}</strong><span>${x[2]}</span></div>`).join('')
}
function pcRender(){
  const role=String(currentUser?.role||'').toLowerCase();
  const isManager=role==='manager';

  const extraInput=document.getElementById('pcExtraQty');
  const overrideInput=document.getElementById('pcOverride');
  if(extraInput){
    pcSavedExtraQty=extraInput.value;
  }
  if(overrideInput){
    pcSavedOverrideReason=overrideInput.value;
  }

  const plannerBtn=document.querySelector('[data-pc-view="planner"]');
  if(plannerBtn)plannerBtn.style.display=isManager?'none':'';

  if(isManager&&pcView==='planner')pcView='approvals';
  const approveTab=document.querySelector('[data-pc-view="approvals"]');
  if(approveTab)approveTab.style.display=pcHas('production_control_approve')?'':'none';
  const pendingCount=document.getElementById('pcPendingCount');
  if(pendingCount)pendingCount.textContent='('+pcCloud.requests.filter(r=>r.status==='Pending Approval').length+')';
  const extraJbrCount=document.getElementById('pcExtraJbrCount');
  if(extraJbrCount)extraJbrCount.textContent='('+(state.extraJbrRequests||[]).filter(x=>x.status==='Pending Approval').length+')';
  const historyCount=document.getElementById('pcHistoryCount');
  if(historyCount)historyCount.textContent='('+pcHistoryRequestIdsV1130().size+')';

  document.querySelectorAll('[data-pc-view]').forEach(
    b=>b.classList.toggle('active',b.dataset.pcView===pcView)
  );

  pcRenderKpis();

  const b=document.getElementById('pcBody');
  if(!b)return;

  const roleBanner=isManager
    ? `<div class="pc-role-banner-v1119 manager"><b>Manager Approval Workspace</b><span>You can review, approve or return Sales production requests. Managers cannot create production requests.</span></div>`
    : role==='sales'
      ? `<div class="pc-role-banner-v1119 sales"><b>Sales Production Request Workspace</b><span>Create and submit requests. Approval is controlled by Manager.</span></div>`
      : '';

  const body=pcView==='planner'
    ? pcPlannerHTML()
    : pcView==='approvals'
      ? pcApprovalsHTML()
    : pcView==='extrajbr'
      ? (window.ejRenderExtraJbrTabHTML?.()||'<div class="pc-card">Extra JBR Requests module loading...</div>')
    : pcView==='register'
      ? pcRegisterHTML()
      : pcView==='history'
        ? pcHistoryHTMLV1130()
        : pcDemandHTML();

  b.innerHTML=roleBanner+body;
  const search=document.getElementById('pcSearchNov3');if(search&&search.value!==pcSearchTermNov3)search.value=pcSearchTermNov3;
  if(pcSearchTermNov3)window.pcSearchChangedNov3(pcSearchTermNov3);
}
function pcPlannerHTML(){
  const groups=pcDemandGroups();if(!pcPlannerItemKey&&groups.length)pcPlannerItemKey=groups[0].key;const g=pcGroup(pcPlannerItemKey)||groups[0];
  return `<div class="pc-grid"><div><div class="pc-card"><div class="pc-card-head"><div><h3>Build a production request</h3><p>Real Sales Orders are linked automatically by item.</p></div><span class="pc-pill">SC HO Stores</span></div><div class="field"><label>Item / SKU</label><select onchange="pcSelectItem(this.value)">${[...groups].sort((a,b)=>pcLineLabel(a).localeCompare(pcLineLabel(b),undefined,{numeric:true,sensitivity:'base'})).map((x,i)=>`<option value="${encodeURIComponent(x.key)}" ${g&&x.key===g.key?'selected':''}>${i+1}. ${pcEsc(pcLineLabel(x))}</option>`).join('')}</select></div>${g?pcPlannerGroupHTML(g):'<div class="empty">No outstanding Sales Order demand found.</div>'}</div>${g?`<div class="pc-card"><div class="pc-card-head"><h3>4-week fulfilled movement</h3><span class="pc-pill blue">${pcMoney(g.avg)} avg / week</span></div><div class="pc-bars">${g.movement.map(n=>`<div class="pc-bar" style="height:${Math.max(4,(n/Math.max(1,...g.movement))*90)}%"><span>${pcMoney(n)}</span></div>`).join('')}</div><div class="pc-week-labels"><span>W-4</span><span>W-3</span><span>W-2</span><span>Last week</span></div></div>`:''}</div>
  <div>${g?pcIntelligenceHTML(g):''}<div class="pc-card pc-request-submission-v1143"><div class="pc-card-head"><h3>Submit production request</h3></div><p class="pc-muted">Requests with additional production go to Manager Approval. Sales Order-only requests are eligible for automatic approval by the server.</p><div class="pc-submission-counter-v1143">Prepared items: <b>${pcBasket.length}</b> · Route: <b>${pcBasket.some(x=>pcNum(x.additionalQty)>0||x.productionMode==='extra_jbr_stock')?'Manager approval required':'Automatic approval eligible (server controlled)'}</b></div><div class="field"><label>Required at HO</label><input id="pcDue" type="date" value="${today()}"></div><div class="field"><label>Material arrangement</label><select id="pcMaterial"><option>Factory to arrange material</option><option>HO material issued</option><option>HO material pending issue</option></select></div><div class="field"><label>Request note</label><textarea id="pcRequestReason"></textarea></div><div class="actions"><button class="btn primary" onclick="pcSubmitRequest()" ${!pcHas('production_control_create')||!pcBasket.length?'disabled':''}>Submit Production Request →</button><button class="btn ghost sm" type="button" onclick="pcBasket=[];pcRender()" ${!pcBasket.length?'disabled':''}>Clear prepared items</button></div></div></div></div>`;
}
function pcPlannerGroupHTML(g){
  pcSyncSelectedOrderKeys(g);
  const availOrders=(g.orders||[]).filter(o=>o.available>0);
  const allChecked=availOrders.length>0&&availOrders.every(o=>pcSelectedOrderKeys.has(pcOrderSelectionKey(o)));
  const selectedDemand=pcSelectedDemand(g);

  return `<div class="pc-demand-title"><div><b>${pcEsc(pcLineLabel(g))}</b><small>${pcEsc(g.key)}</small></div><span class="pc-pill blue">${pcMoney(selectedDemand)} rolls selected to plan${selectedDemand!==g.demand?` (${pcMoney(g.demand)} total open)`:''}</span></div>
  <div class="pc-scroll"><table class="pc-table" style="width:100%"><thead><tr>
    <th style="width:54px;text-align:center">
      <label style="cursor:pointer;display:inline-flex;align-items:center;gap:3px;font-size:12px;margin:0" title="Toggle Select All">
        <input type="checkbox" id="pcSelectAllTick" ${allChecked?'checked':''} ${availOrders.length===0?'disabled':''} onchange="pcToggleSelectAllOrders(this.checked)">
      </label>
    </th>
    <th>SO / Customer &amp; Action</th>
    <th class="num">Ord / Open</th>
    <th class="num">To Plan</th>
  </tr></thead><tbody>${g.orders.map(o=>{
    const open=pcNum(o.grossOpen),assigned=pcNum(o.allocated),toPlan=pcNum(o.available);
    const isSC=pcIsSoftcreationOrder(o);
    const rowKey=pcOrderSelectionKey(o);
    const isChecked=toPlan>0&&pcSelectedOrderKeys.has(rowKey);
    const rowState=assigned>0&&toPlan>0?'mixed':assigned>0?'assigned':toPlan>0?'toplan':'open';

    let checkCell='';
    if(toPlan>0){
      checkCell=`<input type="checkbox" class="pc-order-tick pc-sc-tick" aria-label="Select order ${pcEsc(o.sourceSoNo)}" ${isChecked?'checked':''} onchange="pcToggleOrderSelection(decodeURIComponent('${encodeURIComponent(String(o.sourceSoId))}'),${Number(o.lineIndex)},this.checked)">`;
    }else if(o.coveredBySoftCreationSoNo){
      checkCell=`<span class="tag amber sm" style="font-size:10px;padding:2px 5px">Covered</span>`;
    }else{
      checkCell=`<span style="color:#94a3b8;font-size:12px">—</span>`;
    }

    let actionBtn='';
    if(!isSC && toPlan>0){
      actionBtn=`<button type="button" class="btn amber sm" style="font-size:11px;padding:3px 9px;white-space:nowrap;background:#d97706;border-color:#b45309;color:#fff;margin-top:4px" onclick="pcOpenAlreadyAddedModal(decodeURIComponent('${encodeURIComponent(String(o.sourceSoId))}'),${Number(o.lineIndex)})">Already Added</button>`;
    }

    return `<tr class="pc-so-row-nov11 pc-so-row-${rowState} ${isSC?'pc-so-softcreation':''} ${isChecked?'pc-so-selected':''}">
      <td style="text-align:center">${checkCell}</td>
      <td>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div>
            <b>${pcEsc(o.sourceSoNo)}</b> ${o.requiredDate?`<span class="small" style="color:#64748b">• Due ${pcEsc(o.requiredDate)}</span>`:''}
            <div><small>${pcEsc(o.customer)} ${isSC?'<span class="pc-softcreation-label">Softcreation order</span>':''}</small></div>
          </div>
          ${actionBtn}
        </div>
      </td>
      <td class="num"><span class="small">${pcMoney(o.ordered)}</span> / <b>${pcMoney(o.grossOpen)}</b>${o.dispatched?`<div class="small" style="color:#059669">Sent ${pcMoney(o.dispatched)}</div>`:''}</td>
      <td class="num"><b style="color:#087f83;font-size:13px">${pcMoney(o.available)}</b>${o.allocated?`<div class="small">PR ${pcMoney(o.allocated)}</div>`:''}</td>
    </tr>`;
  }).join('')||'<tr><td colspan="4">No outstanding barcode label SO demand.</td></tr>'}</tbody></table></div>`;
}
function pcIntelligenceHTML(g){
 const chosen=pcSelectedOrders(g);
 const selectedDemand=pcSelectedDemand(g),selectedRecommended=pcSelectedRecommended(g);
 
 const soOpen=chosen.reduce((n,o)=>n+pcNum(o.grossOpen),0);
 const totalSoOpen=g.orders.reduce((n,o)=>n+pcNum(o.grossOpen),0);
 
 const allocated=chosen.reduce((n,o)=>n+pcNum(o.allocated),0);
 const totalAllocated=g.orders.reduce((n,o)=>n+pcNum(o.allocated),0);
 
 const scAvailable=chosen.filter(pcIsSoftcreationOrder).reduce((n,o)=>n+pcNum(o.available),0);
 const totalScAvailable=g.orders.filter(pcIsSoftcreationOrder).reduce((n,o)=>n+pcNum(o.available),0);

 const defaultExtra=0;
 const extraVal=pcSavedExtraQty!==null?pcSavedExtraQty:defaultExtra;
 const reasonVal=pcSavedOverrideReason!==null?pcSavedOverrideReason:'';
 pcSavedExtraQty=null;
 pcSavedOverrideReason=null;
 const numExtra=Math.max(0,Number(extraVal)||0);
 const totalQty=selectedDemand+numExtra;

 return `<div class="pc-card pc-simple-v1142"><h3>Production quantity planner</h3>
 <p class="pc-muted">See the current Sales Order requirement, then add extra production only if needed.</p>
 ${g.pipeline>0||allocated>0?`<div class="pc-live-production-alert-v20261030" role="alert"><strong>⚠ PRODUCTION ALREADY ASSIGNED / IN PROGRESS</strong><span>${pcMoney(g.pipeline)} rolls in existing production pipeline · ${pcMoney(allocated)} rolls assigned to Sales Orders. Check outstanding demand before requesting more.</span></div>`:''}
 <div class="pc-simple-stats-v1142">
 <div class="pc-kpi-softcreation pc-sc-item-card"><small>SoftCreation (Pvt) Ltd · Selected</small><strong>${pcMoney(scAvailable)} rolls</strong><span>${scAvailable!==totalScAvailable?`${pcMoney(totalScAvailable)} rolls total in group`:'Included in selected demand'}</span></div>
 <div class="pc-kpi-open-nov11"><small>Selected open Sales Orders</small><strong>${pcMoney(soOpen)} rolls</strong><span>${soOpen!==totalSoOpen?`${pcMoney(totalSoOpen)} rolls total open`:'Matches Open column'}</span></div>
 <div class="pc-kpi-assigned-nov11"><small>Already assigned to production</small><strong>${pcMoney(allocated)} rolls</strong><span>${allocated!==totalAllocated?`${pcMoney(totalAllocated)} rolls total assigned`:'Matches Already PR column'}</span></div>
 <div class="pc-kpi-to-plan-nov11"><small>Sales Orders still to produce</small><strong>${pcMoney(selectedDemand)} rolls</strong><span>${selectedDemand!==g.demand?`${pcMoney(g.demand)} rolls total to produce`:'Matches To Plan column'}</span></div>
 <div class="pc-kpi-pipeline-nov11"><small>Existing production pipeline</small><strong>${pcMoney(g.pipeline)} rolls</strong><span>Includes production outside these SO allocations</span></div>
 </div>
 <div class="pc-simple-note-v1142"><b>Selected order lines:</b> ${pcEsc(pcSelectionSummary(g))}<br>Suggested production for this selection: <b>${pcMoney(selectedRecommended)} rolls</b> (includes stock cover / safety stock / HO stock settings).</div>
 ${g.orders.length?`<details class="pc-order-details-v1142"><summary>View ${chosen.length} selected Sales Order line(s) (${g.orders.length} total)</summary><div>${g.orders.map(o=>{
   const isTicked=chosen.some(c=>c.sourceSoId===o.sourceSoId&&c.lineIndex===o.lineIndex);
   return `<div style="${isTicked?'':'opacity:0.6'}">${isTicked?'✓ ':'— '}<b>${pcEsc(o.sourceSoNo)}</b> • ${pcEsc(o.customer)} <span>Open ${pcMoney(o.grossOpen)} • Already assigned ${pcMoney(o.allocated)} • To plan ${pcMoney(o.available)}</span></div>`;
 }).join('')}</div></details>`:''}
 <div class="pc-simple-entry-v1142">
 <div class="field"><label>Sales Order quantity to include (rolls)</label><input id="pcSalesQty" type="number" readonly value="${selectedDemand}"></div>
 <div class="field"><label>Additional production required (rolls)</label><input id="pcExtraQty" type="number" min="0" step="1" value="${extraVal}" oninput="pcUpdateSimpleQtyV1142()"></div>
 </div>
 <div class="field"><label>Total requested production (rolls)</label><input id="pcQty" type="number" readonly value="${totalQty}"></div>
 <div class="field"><label>Production Option</label><select id="pcProdModeV2026" onchange="window.ejHandleProdModeChange?.(this.value, '${encodeURIComponent(g.key)}')"><option value="job_only" ${(window.ejGetDraftPlan?.(g.key)?.productionMode||'job_only')==='job_only'?'selected':''}>Total production is only for this job (Default)</option><option value="extra_jbr_stock" ${window.ejGetDraftPlan?.(g.key)?.productionMode==='extra_jbr_stock'?'selected':''}>Die cut extra JBRs for stock</option></select>${window.ejRenderDraftChipHTML?.(g.key)||''}</div>
 <div class="field" id="pcOverrideWrapV20261109" style="${numExtra>0?'':'display:none'}"><label>Reason for additional production *</label><textarea id="pcOverride" placeholder="Required only when additional production quantity is greater than zero">${pcEsc(reasonVal)}</textarea></div>
 
 <div class="actions"><button class="btn primary" onclick="pcAddToBasket()" ${!pcHas('production_control_create')?'disabled':''}>Add item to request</button></div></div>`
}
window.pcUpdateSimpleQtyV1142=function(){
 const sales=Number(document.getElementById('pcSalesQty')?.value||0),extra=Number(document.getElementById('pcExtraQty')?.value||0);
 const el=document.getElementById('pcQty');if(el)el.value=sales+Math.max(0,extra);
 const reasonWrap=document.getElementById('pcOverrideWrapV20261109');if(reasonWrap)reasonWrap.style.display=extra>0?'':'none';
 const reason=document.getElementById('pcOverride');if(reason)reason.required=extra>0;
}
window.pcSelectItem=function(v){pcSavedExtraQty=null;pcSavedOverrideReason=null;pcPlannerItemKey=decodeURIComponent(v);pcRender()}
window.pcRemoveBasket=function(i){pcBasket.splice(i,1);pcRender()}
window.pcAddToBasket=function(){
  const g=pcGroup(pcPlannerItemKey);if(!g)return;
  const qty=pcNum(document.getElementById('pcQty')?.value),reason=String(document.getElementById('pcOverride')?.value||'').trim();
  const extra=pcNum(document.getElementById('pcExtraQty')?.value);
  if(!Number.isInteger(extra)||extra<0)return toast('Additional production must be zero or a positive whole number.');
  if(!Number.isInteger(qty)||qty<=0)return toast('Enter a positive whole quantity.');

  const chosen=pcSelectedOrders(g),chosenDemand=pcSelectedDemand(g);
  if(!chosen.length&&extra<=0)return toast('Select at least one Sales Order with the tick box, or enter additional production quantity.');
  if(qty<chosenDemand)return toast('Quantity must cover selected SO demand ('+pcMoney(chosenDemand)+' rolls).');
  if(qty!==chosenDemand+extra)return toast('Requested quantity must equal selected SO demand plus additional production.');
  if(extra>0&&!reason)return toast('Enter a reason for additional production quantity.');
  if(pcBasket.some(x=>x.itemKey===g.key))return toast('This item is already in the basket.');

  const draftPlan=window.ejGetDraftPlan?.(g.key);
  const isExtraJbr=draftPlan?.productionMode==='extra_jbr_stock'&&Number(draftPlan?.jbrQty||0)>0;
  const combinedReason=isExtraJbr
    ? window.ejBuildExtraTag(draftPlan, reason||draftPlan.note)
    : reason;

  pcBasket.push({
    additionalQty:extra,
    productionMode:isExtraJbr?'extra_jbr_stock':'job_only',
    extraJbrQty:isExtraJbr?Number(draftPlan.jbrQty):0,
    extraJbrEstRolls:isExtraJbr?Number(draftPlan.estRolls||0):0,
    extraJbrWidthMm:isExtraJbr?Number(draftPlan.widthMm||206):206,
    extraJbrLengthM:isExtraJbr?Number(draftPlan.lengthM||1500):1500,
    extraJbrNote:isExtraJbr?String(draftPlan.note||''):'',
    itemKey:g.key,
    sourceItemId:g.sourceItemId,
    label:pcLineLabel(g),
    desc:g.desc,
    size:g.size,
    material:g.material,
    layout:g.layout,
    pcs:g.pcs,
    unit:g.unit,
    requestedQty:qty,
    soDemand:chosenDemand,
    cover:g.cover,
    safety:g.safety,
    stock:g.stock,
    pipeline:g.pipeline,
    recommended:pcSelectedRecommended(g),
    overrideReason:combinedReason,
    coverWeeks:g.coverWeeks,
    allocations:chosen.map(o=>({
      source_so_id:o.sourceSoId,
      source_so_no:o.sourceSoNo,
      source_so_line_index:o.lineIndex,
      customer_name:o.customer,
      required_date:o.requiredDate,
      qty:o.available
    }))
  });
  if(isExtraJbr)window.ejClearDraftPlan?.(g.key);
  pcRender();
  toast(isExtraJbr?`Item added (Die-Cut Extra JBR Stock: ${draftPlan.jbrQty} JBRs — requires Manager Approval)`:'Item added to request');
};
window.pcSavePolicy=async function(){const g=pcGroup(pcPlannerItemKey);if(!g)return;try{await pcRpc('spgs_pc_upsert_item_policy',{p_item_key:g.key,p_source_item_id:g.sourceItemId||'',p_safety_stock_qty:pcNum(document.getElementById('pcSafety')?.value),p_available_stock_qty:pcNum(document.getElementById('pcStock')?.value),p_cover_weeks:pcNum(document.getElementById('pcCoverWeeks')?.value)||2,p_username:currentUser?.username||''});await pcRefresh(false);toast('Stock policy saved')}catch(e){console.error(e);toast(e.message)}}
window.pcSubmitRequest=async function(){
  const oldDispatchSnapshot=JSON.stringify([...pcOrdexaSent.entries()].sort());
  try{await pcCheckDispatchSafe()}catch(e){pcOrdexaReady=false;toast('Production blocked: '+e.message);return}
  if(pcBasket.length&&oldDispatchSnapshot!==JSON.stringify([...pcOrdexaSent.entries()].sort())){toast('Dispatch balances changed: rebuild production request basket before submitting.');pcBasket=[];pcRender();return}

  const role=String(currentUser?.role||'').toLowerCase();
  if(role==='manager')return toast('Managers cannot create Production Control requests.');
  if(!pcHas('production_control_create'))return requirePerm('production_control_create','submit Production Control requests');if(!pcBasket.length)return toast('Add at least one item.');const due=document.getElementById('pcDue')?.value;if(!due)return toast('Choose Required at HO date.');const hasExtraJbrStock=pcBasket.some(x=>x.productionMode==='extra_jbr_stock');const needsManagerApproval=hasExtraJbrStock||pcBasket.some(x=>pcNum(x.additionalQty)>0);
  const rawReqReason=String(document.getElementById('pcRequestReason')?.value||'').trim();
  const extraLine=pcBasket.find(x=>x.productionMode==='extra_jbr_stock');
  const reqReason=extraLine&&!rawReqReason.includes('[EXTRA_JBR_STOCK|')?window.ejBuildExtraTag({jbrQty:extraLine.extraJbrQty,estRolls:extraLine.extraJbrEstRolls,widthMm:extraLine.extraJbrWidthMm,lengthM:extraLine.extraJbrLengthM,note:rawReqReason||extraLine.extraJbrNote},rawReqReason||extraLine.extraJbrNote):rawReqReason;
  const payload={approval_route:needsManagerApproval?'manager':'automatic',auto_approve_eligible:!needsManagerApproval,workspace:PC_WORKSPACE,required_date:due,material_mode:document.getElementById('pcMaterial')?.value||'Factory to arrange material',reason:reqReason,user:{username:currentUser?.username||'',display_name:currentUser?.display||currentUser?.username||''},lines:pcBasket.map(x=>({item_key:x.itemKey,source_item_id:x.sourceItemId,description:x.desc,size_label:x.size,material:x.material,layout:x.layout,pcs_per_roll:x.pcs,unit:x.unit,requested_qty:x.requestedQty,additional_production_qty:pcNum(x.additionalQty),so_demand_qty:x.soDemand,stock_cover_qty:x.cover,safety_stock_qty:x.safety,available_stock_qty:x.stock,pipeline_qty:x.pipeline,recommended_qty:x.recommended,override_reason:x.overrideReason,cover_weeks:x.coverWeeks,allocations:x.allocations,request_reason:reqReason,reason:reqReason}))};
  try{
    const r=await pcRpc('spgs_pc_create_request',{p_payload:payload});

    // Update all sent orders to "In Production"
    const allAllocations=pcBasket.flatMap(x=>x.allocations||[]);
    let soUpdatedCount=0;
    allAllocations.forEach(alloc=>{
      const so=(state.salesOrders||[]).find(s=>String(s.id)===String(alloc.source_so_id));
      if(so){
        so.productionStatus='In Production';
        so.productionRequestId=r?.id||'';
        so.productionRequestNo=r?.request_no||'';
        so.inProduction=true;
        so.history=so.history||[];
        so.history.push({
          action:'In Production',
          by:currentUser?.display||currentUser?.username||'User',
          at:new Date().toISOString(),
          note:`Allocated to Production Request ${r?.request_no||''}`
        });
        soUpdatedCount++;
      }
    });
    if(soUpdatedCount>0){
      saveState();
      try{if(typeof window.renderSalesOrders91==='function')window.renderSalesOrders91()}catch(_){}
    }

    pcBasket=[];
    pcSelectedOrderKeys.clear();
    pcCurrentGroupKey='';
    pcView='register';
    pcSelectedRequest=r?.id||'';
    await pcRefresh(false);
    const saved=pcCloud.requests.find(x=>x.id===(r?.id||''));
    const actual=saved?.status||r?.status||'Unknown';
    if(needsManagerApproval){
      toast(`${r?.request_no||'Production request'} submitted — ${actual}. Manager approval required.`);
    }else if(actual==='Approved'){
      toast(`${r?.request_no||'Production request'} automatically approved and released to production.`);
    }else{
      toast(`${r?.request_no||'Production request'} saved as ${actual}.`);
    }
  }catch(e){console.error(e);toast(e.message)}
};

function pcApprovalsHTML(){
  if(!pcHas('production_control_approve'))return '<div class="pc-card">You do not have approval permission.</div>';
  const rows=[...(pcCloud.requests||[])].filter(r=>r.status==='Pending Approval').sort((a,b)=>Date.parse(a.created_at||0)-Date.parse(b.created_at||0));
  const approved=(pcCloud.requests||[]).filter(r=>r.status==='Approved').length;
  const selected=rows.find(r=>r.id===pcSelectedRequest)||rows[0]||null;
  if(selected)pcSelectedRequest=selected.id;
  return `<div class="pc-card pc-approval-dashboard"><div class="pc-card-head"><div><h3>Manager approval queue</h3><p class="pc-muted">${rows.length} waiting for decision · ${approved} approved requests</p></div><button class="btn ghost sm" onclick="pcRefresh(true)">Refresh approvals</button></div>
   <div class="pc-approval-list">${rows.map(r=>{const lines=pcRequestLines(r.id);const qty=lines.reduce((n,l)=>n+pcNum(l.requested_qty),0);const extraMeta=window.ejParseExtraTag?.(r.reason||'')||lines.map(l=>window.ejParseExtraTag?.(l.override_reason||'')).find(Boolean);const itemBadges=lines.slice(0,2).map(l=>{const spec=[l.size_label,l.material,l.layout,l.pcs_per_roll?`${l.pcs_per_roll} pcs`:''].filter(Boolean).join(' • ')||l.description||'Item';return `<div class="pc-approval-item-chip"><b>${pcEsc(spec)}</b><span>${pcMoney(l.requested_qty)} ${pcEsc(l.unit||'rolls')}</span></div>`;}).join('');const moreChip=lines.length>2?`<div class="pc-approval-item-more">+${lines.length-2} more item(s)</div>`:'';return `<div class="pc-approval-entry ${r.id===selected?.id?'selected':''}" style="flex-direction:column;align-items:stretch;gap:8px;${extraMeta?'border:2px solid #7c3aed;':''}"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div><b>${pcEsc(r.request_no||r.id)}</b>${extraMeta?` <span class="pp-extra-jbr-badge">⚡ Extra JBR Stock: ${extraMeta.jbrQty} JBRs (~${pcMoney(extraMeta.estRolls)} rolls)</span>`:''}<small>${pcEsc(r.created_by_display||r.created_by||'Sales')} · Required ${pcEsc(r.required_date||'-')}</small><span>${lines.length} item(s) · <b>${pcMoney(qty)} rolls</b></span></div><button class="btn primary sm" onclick="pcOpenApproval('${r.id}')">Review request</button></div>${extraMeta?.note?`<div style="font-size:12px;color:#5b21b6;background:#f5f3ff;padding:6px 9px;border-radius:8px"><b>Note:</b> ${pcEsc(extraMeta.note)}</div>`:''}${itemBadges?`<div class="pc-approval-items-preview">${itemBadges}${moreChip}</div>`:''}</div>`}).join('')||'<div class="pc-approval-empty">No requests waiting for manager approval.</div>'}</div></div>`;
}
window.pcOpenApproval=function(id){pcSelectedRequest=id;pcView='approvals';pcRender();pcOpenDetailModalV20261030(id);};
function pcRegisterHTML(){
  const role=String(currentUser?.role||'').toLowerCase();
  const archived=pcHistoryRequestIdsV1130();
  const rows=[...(pcCloud.requests||[])].filter(r=>!archived.has(String(r.id))).sort((a,b)=>{
    if(role==='manager'){
      const ap=a.status==='Pending Approval'?0:1;
      const bp=b.status==='Pending Approval'?0:1;
      if(ap!==bp)return ap-bp;
    }
    return Date.parse(b.created_at||0)-Date.parse(a.created_at||0);
  });
  const selected=rows.find(x=>x.id===pcSelectedRequest)||rows[0];if(selected&&!pcSelectedRequest)pcSelectedRequest=selected.id;
  return `<div class="pc-card"><div class="pc-card-head"><h3>Production request register</h3><span class="pc-pill">${rows.length} request(s)</span></div><div class="pc-scroll"><table class="pc-table"><thead><tr><th>Request</th><th>Required</th><th>Items / Rolls</th><th>Status</th><th>Created By</th><th></th></tr></thead><tbody>${rows.map(r=>{const ls=pcRequestLines(r.id);return `<tr><td><b>${pcEsc(r.request_no)}</b><small>${new Date(r.created_at).toLocaleString()}</small></td><td>${pcEsc(r.required_date||'-')}</td><td>${ls.length} item(s) • ${pcMoney(ls.reduce((n,l)=>n+pcNum(l.requested_qty),0))}</td><td><span class="pc-status ${String(r.status).toLowerCase().replace(/\s+/g,'-')}">${pcEsc(r.status)}</span></td><td>${pcEsc(r.created_by_display||r.created_by)}</td><td><button class="btn ghost sm" onclick="pcOpenRequest('${r.id}')">Review →</button></td></tr>`}).join('')||'<tr><td colspan="6">No Production Control requests yet.</td></tr>'}</tbody></table></div></div>`;
}
let pcHistoryPageV20261030=1,pcHistorySizeV20261030=10,pcHistorySearchV20261030='';
window.pcHistoryFilterV20261030=function(value){pcHistorySearchV20261030=String(value||'');pcHistoryPageV20261030=1;pcRender();const el=document.getElementById('pcHistorySearchV20261030');if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}};
window.pcHistorySizeChangedV20261030=function(value){pcHistorySizeV20261030=Number(value)||10;pcHistoryPageV20261030=1;pcRender();};
window.pcHistoryMoveV20261030=function(page){pcHistoryPageV20261030=Math.max(1,Number(page)||1);pcRender();};
function pcHistoryHTMLV1130(){
  const archived=pcHistoryRequestIdsV1130();
  const all=(pcCloud.requests||[]).filter(r=>archived.has(String(r.id)))
    .sort((a,b)=>Date.parse(b.created_at||0)-Date.parse(a.created_at||0));
  const term=pcHistorySearchV20261030.toLowerCase().trim();
  const rows=term?all.filter(r=>[r.request_no,r.required_date,r.created_by_display,r.created_by,
    ...pcRequestLines(r.id).flatMap(l=>[l.description,l.size_label,l.item_key,...(pcCloud.allocations||[]).filter(a=>a.request_line_id===l.id).map(a=>a.source_so_no)])]
    .some(v=>String(v||'').toLowerCase().includes(term))):all;
  const pages=Math.max(1,Math.ceil(rows.length/pcHistorySizeV20261030));
  pcHistoryPageV20261030=Math.min(pcHistoryPageV20261030,pages);
  const subset=rows.slice((pcHistoryPageV20261030-1)*pcHistorySizeV20261030,pcHistoryPageV20261030*pcHistorySizeV20261030);
  return `<div class="pc-card"><div class="pc-card-head"><div><h3>History — All Sales Orders Dispatched</h3><p>Completed order cycles remain searchable. A new sales order creates a separate active cycle.</p></div><span class="pc-pill">${all.length} archived request(s)</span></div>
  <div class="pc-history-tools-v20261030"><input id="pcHistorySearchV20261030" type="search" value="${pcEsc(pcHistorySearchV20261030)}" placeholder="Search request, Sales Order, item..." oninput="pcHistoryFilterV20261030(this.value)"><label>Rows <select onchange="pcHistorySizeChangedV20261030(this.value)">${[10,25,50].map(n=>`<option value="${n}" ${pcHistorySizeV20261030===n?'selected':''}>${n}</option>`).join('')}</select></label></div>
  <div class="pc-scroll"><table class="pc-table"><thead><tr><th>Request</th><th>Required</th><th>Items / Rolls</th><th>Dispatch</th><th>Created By</th><th></th></tr></thead><tbody>
  ${subset.map(r=>{const ls=pcRequestLines(r.id);return `<tr><td><b>${pcEsc(r.request_no)}</b><small>${new Date(r.created_at).toLocaleString()}</small></td><td>${pcEsc(r.required_date||'-')}</td><td>${ls.length} item(s) • ${pcMoney(ls.reduce((n,l)=>n+pcNum(l.requested_qty),0))}</td><td><span class="pc-status approved">ALL DISPATCHED</span></td><td>${pcEsc(r.created_by_display||r.created_by||'-')}</td><td><button class="btn ghost sm" onclick="pcOpenHistoryV1130('${r.id}')">View →</button></td></tr>`}).join('')||'<tr><td colspan="6">No matching fully dispatched production requests.</td></tr>'}
  </tbody></table></div><div class="pc-history-pages-v20261030"><span>${rows.length?((pcHistoryPageV20261030-1)*pcHistorySizeV20261030+1):0}–${Math.min(pcHistoryPageV20261030*pcHistorySizeV20261030,rows.length)} of ${rows.length}</span><button type="button" class="btn ghost sm" ${pcHistoryPageV20261030<=1?'disabled':''} onclick="pcHistoryMoveV20261030(${pcHistoryPageV20261030-1})">Previous</button><span>Page ${pcHistoryPageV20261030} / ${pages}</span><button type="button" class="btn ghost sm" ${pcHistoryPageV20261030>=pages?'disabled':''} onclick="pcHistoryMoveV20261030(${pcHistoryPageV20261030+1})">Next</button></div></div>`;
}
window.pcOpenHistoryV1130=function(id){pcSelectedRequest=id;pcOpenDetailModalV20261030(id);};
window.pcOpenRequest=function(id){pcSelectedRequest=id;pcOpenDetailModalV20261030(id);};
function pcOpenDetailModalV20261030(id){
  const request=(pcCloud.requests||[]).find(r=>String(r.id)===String(id));if(!request)return;
  pcCloseDetailModalV20261030();
  const host=document.createElement('div');host.id='pcDetailModalV20261030';
  host.className='modal show pc-detail-overlay-v20261030';host.setAttribute('role','dialog');
  host.setAttribute('aria-modal','true');host.setAttribute('aria-label','Production request details');
  host.innerHTML=`<div class="modal-card pc-detail-window-v20261030"><div class="pc-detail-toolbar-v20261030"><strong>Production Request Details</strong><button type="button" class="btn ghost sm" onclick="pcCloseDetailModalV20261030()">Close ✕</button></div><div class="pc-detail-content-v20261030">${pcRequestDetailHTML(request)}</div></div>`;
  host.addEventListener('click',event=>{if(event.target===host)pcCloseDetailModalV20261030();});
  document.body.appendChild(host);
}
function pcCloseDetailModalV20261030(){document.getElementById('pcDetailModalV20261030')?.remove();}
window.pcCloseDetailModalV20261030=pcCloseDetailModalV20261030;

window.pcViewPOAttachmentDirect=async function(bucket,path){
  const key=(localStorage.getItem('spgs_supabase_browser_key_v1')||window.SPGS_SUPABASE_ANON_KEY||'').trim();
  const baseRest=(typeof PC_REST!=='undefined'?PC_REST:'https://qyxgamverzdmhtvezbft.supabase.co/rest/v1').replace(/\/rest\/v1\/?$/,'');
  const url=`${baseRest}/storage/v1/object/${encodeURIComponent(bucket)}/${String(path).split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
  const popup=window.open('about:blank','_blank');
  try{
    const res=await fetch(url,{
      headers:{
        apikey:key,
        Authorization:`Bearer ${key}`
      }
    });
    if(!res.ok)throw new Error(`Could not fetch PO file (${res.status})`);
    const blob=await res.blob();
    const objUrl=URL.createObjectURL(blob);
    if(popup)popup.location=objUrl;
    else window.open(objUrl,'_blank','noopener');
    setTimeout(()=>URL.revokeObjectURL(objUrl),10*60*1000);
  }catch(err){
    if(popup)popup.close();
    toast(err.message||'PO file could not be opened');
  }
};

function pcRequestDetailHTML(r){
  const lines=pcRequestLines(r.id),msgs=pcRequestMsgs(r.id),audit=pcRequestAudit(r.id),canApprove=pcHas('production_control_approve')&&r.status==='Pending Approval';

  const allReqSoIds=lines.flatMap(l=>pcRequestAlloc(l.id).map(a=>a.source_so_id));
  const attachedPOs=[];
  allReqSoIds.forEach(soId=>{
    const so=(state.salesOrders||[]).find(s=>String(s.id)===String(soId));
    if(so){
      if(so.poAttachment&&!attachedPOs.some(p=>p.path===so.poAttachment.path)){
        attachedPOs.push({soNo:so.soNo,customer:so.customerName,...so.poAttachment});
      }
      if(so.linkedCustomerPOs?.length){
        so.linkedCustomerPOs.forEach(lp=>{
          if(lp.poAttachment&&!attachedPOs.some(p=>p.path===lp.poAttachment.path)){
            attachedPOs.push({soNo:lp.sourceSoNo||so.soNo,customer:lp.customerName,isLinked:true,...lp.poAttachment});
          }
        });
      }
    }
  });

  return `<div class="pc-card pc-detail"><div class="pc-card-head"><div><h3>${pcEsc(r.request_no)} · Evidence & Approval</h3><p>Required ${pcEsc(r.required_date||'-')} • ${pcEsc(r.material_mode||'')}</p></div><span class="pc-status ${String(r.status).toLowerCase().replace(/\s+/g,'-')}">${pcEsc(r.status)}</span></div>${canApprove?`<div class="pc-approval-actions"><strong>Manager decision required</strong><div><button class="btn green" onclick="pcApproveRequest('${r.id}')">Approve & Release to Production</button><button class="btn amber" onclick="pcOpenReturn('${r.id}')">Return with Reason</button></div></div>`:''}${r.return_reason?`<div class="notice"><b>Returned:</b> ${pcEsc(r.return_reason)}</div>`:''}
  
  <div class="pc-card" style="margin-bottom:14px;background:#f8fafc;border:1px solid #cbd5e1">
    <div class="pc-card-head">
      <div>
        <h4 style="margin:0;color:#0f172a">Customer Purchase Orders (POs)</h4>
        <p class="pc-muted" style="margin:2px 0 0">Verified customer POs attached to sales orders in this production request.</p>
      </div>
      <span class="pc-pill ${attachedPOs.length?'green':''}">${attachedPOs.length} attached PO(s)</span>
    </div>
    ${attachedPOs.length?`
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">
        ${attachedPOs.map(po=>`
          <div style="display:flex;justify-content:space-between;align-items:center;background:#fff;border:1px solid #e2e8f0;padding:8px 12px;border-radius:8px">
            <div>
              <b>📎 ${pcEsc(po.fileName||'Customer PO')}</b>
              <div style="font-size:11px;color:#64748b">SO: <b>${pcEsc(po.soNo||'')}</b> • Customer: <b>${pcEsc(po.customer||'')}</b> ${po.isLinked?'<span style="color:#0284c7;font-weight:600">(Covered Customer Demand)</span>':''}</div>
            </div>
            <div>
              <button type="button" class="btn ghost sm" onclick="pcViewPOAttachmentDirect('${pcEsc(po.bucket||'sales-order-po-files')}','${pcEsc(po.path)}')">Open / Download PO</button>
            </div>
          </div>
        `).join('')}
      </div>
    `:'<p class="pc-muted" style="margin-top:8px">No customer PO files attached to the included sales orders.</p>'}
  </div>

  ${lines.map(l=>{const extraMeta=window.ejParseExtraTag?.(l.override_reason||'')||window.ejParseExtraTag?.(r.reason||'');return `<div class="pc-line-detail" style="${extraMeta?'border:2px solid #7c3aed;border-radius:12px':''}"><div class="pc-card-head"><div><b>${pcEsc(pcLineLabel({desc:l.description,size:l.size_label,material:l.material,layout:l.layout,pcs:l.pcs_per_roll}))}</b><small>${pcEsc(l.item_key)}</small></div><strong>${pcMoney(l.requested_qty)} ${pcEsc(l.unit)}</strong></div>${extraMeta?`<div class="pp-extra-jbr-banner" style="margin-bottom:10px"><span class="pp-extra-jbr-badge">⚡ Die-Cut Extra JBRs for Stock · ${extraMeta.jbrQty} JBRs (~${pcMoney(extraMeta.estRolls)} est. rolls)</span><span><b>Note:</b> ${pcEsc(extraMeta.note||'—')}</span></div>`:''}<div class="pc-split"><div><h4>Linked Sales Orders · ${pcMoney(l.so_demand_qty)}</h4>${pcRequestAlloc(l.id).map(a=>`<div class="pc-message"><b>${pcEsc(a.source_so_no)}</b><span>${pcEsc(a.customer_name)} • ${pcEsc(a.required_date||'-')}</span><strong>${pcMoney(a.allocated_qty)}</strong></div>`).join('')||'<p class="pc-muted">Stock-only replenishment.</p>'}</div><div><h4>Why this quantity?</h4><p>${pcMoney(l.so_demand_qty)} SO + ${pcMoney(l.stock_cover_qty)} cover + ${pcMoney(l.safety_stock_qty)} safety − ${pcMoney(l.available_stock_qty)} stock − ${pcMoney(l.pipeline_qty)} pipeline = <b>${pcMoney(l.recommended_qty)} recommended</b></p><p>Override: ${pcEsc(extraMeta?(extraMeta.note||'Die-Cut Extra JBRs for Stock'):(l.override_reason||'None'))}</p></div></div></div>`;}).join('')}
  </div>
  <div class="pc-split"><div class="pc-card"><h3>Stores ↔ Production Communication</h3>${msgs.map(m=>`<div class="pc-chat"><b>${pcEsc(m.created_by_display||m.created_by)}</b><small>${new Date(m.created_at).toLocaleString()}</small><p>${pcEsc(m.message)}</p></div>`).join('')||'<p class="pc-muted">No messages yet.</p>'}${pcHas('production_control_chat')?`<div class="field"><label>Message</label><textarea id="pcMessageText" placeholder="Material, priority, progress or clarification"></textarea></div><button class="btn primary sm" onclick="pcSendMessage('${r.id}')">Send Update</button>`:''}</div>
  <div class="pc-card"><h3>Audit Trail</h3>${audit.map(a=>`<div class="pc-audit"><b>${pcEsc(a.action)}</b><span>${pcEsc(a.detail||'')}</span><small>${pcEsc(a.display_name||a.username)} • ${new Date(a.created_at).toLocaleString()}</small></div>`).join('')||'<p class="pc-muted">No audit entries.</p>'}</div></div>`;
}
window.pcApproveRequest=async function(id){
  try{await pcCheckDispatchSafe()}catch(e){pcOrdexaReady=false;toast('Approval blocked: '+e.message);return}
  const disputed=pcCloud.allocations
    .filter(a=>pcRequestLines(id).some(l=>l.id===a.request_line_id))
    .filter(a=>{
      const so=(state.salesOrders||[]).find(s=>s.id===a.source_so_id);
      if(!so)return false;
      const line=(so.lines||[])[Number(a.source_so_line_index)];
      if(!line)return false;
      const ordered=pcNum(line.qty),cancelled=pcNum(line.cancelledQty);
      const dispatched=Math.min(ordered,pcDispatchedForSOLine(so,a.source_so_line_index));
      const remaining=Math.max(0,ordered-dispatched-cancelled);
      return pcNum(a.allocated_qty)>remaining+0.001;
    });
  if(disputed.length){
    const details=disputed.slice(0,3).map(a=>a.source_so_no||a.source_so_id).join(', ');
    toast('Approval blocked: '+disputed.length+' allocated SO line(s) ('+details+') exceed remaining undispatched qty. Revise request first.');
    return;
  }

  const role=String(currentUser?.role||'').toLowerCase();
  if(role==='sales')return toast('Sales users cannot approve Production Control requests.');
  if(!pcHas('production_control_approve'))return requirePerm('production_control_approve','approve Production Control requests');
  try{
    await pcRpc('spgs_pc_transition',{
      p_request_id:id,
      p_action:'approve',
      p_reason:'',
      p_username:currentUser?.username||'',
      p_display_name:currentUser?.display||currentUser?.username||''
    });
    await pcRefresh(false);
    const requestAfter=pcCloud.requests.find(r=>r.id===id);
    const releases=(pcCloud.releases||[]).filter(r=>r.request_id===id);
    if(requestAfter?.status!=='Approved')throw new Error('Approval was submitted but the approved status could not be verified. Refresh and check request register before retrying.');
    if(!releases.length){toast('Approved in database, but no production release was found. Check spgs_pc_transition / release processing.');return;}
    const unprocessed=releases.filter(r=>!r.consumed_at);
    if(unprocessed.length){toast('Approved; '+unprocessed.length+' production release(s) still pending sync. Use Refresh Live Data.');return;}
    try{renderProductionBoard?.()}catch(_){}
    try{renderProductionProducts?.()}catch(_){}
    pcCloseDetailModalV20261030();
    toast('Approved and production release(s) processed. Check Production / Products.');
  }catch(e){
    console.error(e);
    toast(e.message);
  }
}
window.pcOpenReturn=function(id){pcReturnTarget=id;document.getElementById('pcReturnReason').value='';document.getElementById('pcReturnModal').classList.add('show')}
window.pcConfirmReturn=async function(){
  const role=String(currentUser?.role||'').toLowerCase();
  if(role==='sales')return toast('Sales users cannot return approval requests.');
  if(!pcHas('production_control_approve'))return requirePerm('production_control_approve','return Production Control requests');
  const reason=String(document.getElementById('pcReturnReason')?.value||'').trim();
  if(!reason)return toast('Return reason is required');
  try{
    await pcRpc('spgs_pc_transition',{
      p_request_id:pcReturnTarget,
      p_action:'return',
      p_reason:reason,
      p_username:currentUser?.username||'',
      p_display_name:currentUser?.display||currentUser?.username||''
    });
    closeModal('pcReturnModal');
    pcCloseDetailModalV20261030();
    await pcRefresh(false);
    toast('Request returned to Sales with reason');
  }catch(e){
    console.error(e);
    toast(e.message);
  }
}
window.pcSendMessage=async function(id){const text=String(document.getElementById('pcMessageText')?.value||'').trim();if(!text)return toast('Enter a message');try{await pcRpc('spgs_pc_add_message',{p_request_id:id,p_message:text,p_username:currentUser?.username||'',p_display_name:currentUser?.display||currentUser?.username||''});await pcRefresh(false);toast('Message sent')}catch(e){console.error(e);toast(e.message)}}
window.pcDemandProductionPDFV1128=async function(){
  const groups=pcDemandGroups();
  if(!groups.length)return toast('No current Sales Order demand to export.');
  try{
    if(typeof window.jbrRefreshProductBalanceV1121==='function'){
      for(const g of groups){
        try{await window.jbrRefreshProductBalanceV1121(g.key,true)}catch(_){}
      }
    }
    const ok=await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',()=>window.jspdf);
    if(!ok||!window.jspdf)return toast('PDF library unavailable');
    const {jsPDF}=window.jspdf;
    const pdf=new jsPDF({unit:'mm',format:'a4',orientation:'portrait'});
    const W=210,H=297,M=14,contentW=W-M*2;
    let y=16,page=1;
    const num=v=>Number(v||0);
    const money=v=>num(v).toLocaleString(undefined,{maximumFractionDigits:2});
    const safe=v=>String(v??'').replace(/[^\x20-\x7E]/g,' ').replace(/\s+/g,' ').trim();
    const newPage=()=>{pdf.addPage();page++;y=16;header(false)};
    const ensure=h=>{if(y+h>H-16)newPage()};
    const text=(t,x=M,size=9,style='normal',max=contentW)=>{pdf.setFont('helvetica',style);pdf.setFontSize(size);const lines=pdf.splitTextToSize(safe(t),max);ensure(lines.length*(size*.36)+2);pdf.text(lines,x,y);y+=lines.length*(size*.36)+2;return lines};
    const rule=()=>{ensure(4);pdf.setDrawColor(185);pdf.line(M,y,W-M,y);y+=4};
    const header=first=>{
      pdf.setTextColor(8,127,131);pdf.setFont('helvetica','bold');pdf.setFontSize(first?18:13);pdf.text('SOFTCREATION',M,y);y+=first?8:6;
      pdf.setTextColor(25);pdf.setFontSize(first?14:11);pdf.text('Production Demand & Cut Report',M,y);y+=6;
      pdf.setFont('helvetica','normal');pdf.setFontSize(8);pdf.setTextColor(90);pdf.text(`Generated ${new Date().toLocaleString()}  |  Page ${page}`,M,y);y+=5;
      rule();pdf.setTextColor(25);
    };
    header(true);

    const totalDemand=groups.reduce((n,g)=>n+num(g.demand),0);
    const totalRecommended=groups.reduce((n,g)=>n+num(g.recommended),0);
    const totalCut=groups.reduce((n,g)=>n+num(window.jbrCutForProductV1121?.(g.key)||0),0);
    text(`SUMMARY  |  Open SO Demand ${money(totalDemand)} rolls  |  Recommended ${money(totalRecommended)} rolls  |  JBR Cut ${money(totalCut)} rolls`,M,9,'bold');
    text('JBR Cut may exceed requested production quantity. Positive variances are shown as + Extra Output / Stock.',M,8,'normal');
    rule();

    groups.forEach((g,idx)=>{
      const jobs=(state.productionRequests||[]).filter(r=>pcLineKey(r)===g.key);
      const requested=jobs.reduce((n,r)=>n+num(r.requestQty),0);
      const jbrCut=num(window.jbrCutForProductV1121?.(g.key)||0);
      const finished=jobs.reduce((n,r)=>['Finished','Dispatched','Received','GRN Closed'].includes(String(r.status||''))?n+num(r.finishedQty||r.packing?.total||r.requestQty):n,0);
      const cutVar=jbrCut-requested;
      ensure(36);
      pdf.setFillColor(239,250,250);pdf.roundedRect(M,y,contentW,9,2,2,'F');
      pdf.setTextColor(8,127,131);pdf.setFont('helvetica','bold');pdf.setFontSize(10);pdf.text(`${idx+1}. ${safe(pcLineLabel(g))}`,M+3,y+6);y+=13;pdf.setTextColor(25);
      text(`SO Demand: ${money(g.demand)}   Cover: ${money(g.cover)}   Safety: ${money(g.safety)}   HO Stock: ${money(g.stock)}   Pipeline: ${money(g.pipeline)}   Recommended: ${money(g.recommended)}`,M,8,'normal');
      text(`Production Jobs Requested: ${money(requested)}   JBR Cut: ${money(jbrCut)}   ${cutVar>0?`+ Extra Output / Stock: ${money(cutVar)}`:cutVar<0?`Still To Cut: ${money(Math.abs(cutVar))}`:'Cut matches requested'}   Finished: ${money(finished)}`,M,8,'bold');

      if(g.orders.length){
        text('SALES ORDER LINES',M,8,'bold');
        g.orders.forEach(o=>text(`${o.sourceSoNo} | ${o.customer||'-'} | Ordered ${money(o.ordered)} | Dispatched ${money(o.dispatched)} | Allocated ${money(o.allocated)} | Open ${money(o.available)} | Need ${o.requiredDate||'-'}`,M+2,7.5,'normal',contentW-2));
      }
      if(jobs.length){
        text('PRODUCTION JOBS',M,8,'bold');
        jobs.forEach(r=>{
          const fq=['Finished','Dispatched','Received','GRN Closed'].includes(String(r.status||''))?num(r.finishedQty||r.packing?.total||r.requestQty):0;
          text(`${r.orderNo||'-'} | ${r.status||'-'} | Requested ${money(r.requestQty)} | Finished ${money(fq)} | Need ${r.needDate||'-'}${r.productionControlRequestNo?` | PC ${r.productionControlRequestNo}`:''}`,M+2,7.5,'normal',contentW-2);
        });
      }else{
        text('PRODUCTION JOBS: No released production job for this item yet.',M,7.5,'normal');
      }
      rule();
    });

    const stamp=today().replaceAll('-','');
    pdf.save(`SoftCreation_Production_Demand_Cut_Report_${stamp}.pdf`);
    toast('Production Demand & Cut PDF generated.');
  }catch(e){
    console.error('Production demand PDF',e);
    toast('Could not generate Production Demand PDF: '+(e?.message||e));
  }
};
let pcDemandPageV2026=1;
let pcDemandPageSizeV2026=10;
let pcDemandSearchV2026='';
window.pcSetDemandPageV2026=function(n){pcDemandPageV2026=Math.max(1,Number(n)||1);pcRender()};
window.pcSetDemandSizeV2026=function(n){pcDemandPageSizeV2026=[10,25,50].includes(Number(n))?Number(n):10;pcDemandPageV2026=1;pcRender()};
window.pcSetDemandSearchV2026=function(v){pcDemandSearchV2026=String(v||'');pcDemandPageV2026=1;pcRender();const e=document.getElementById('pcDemandSearchV2026');if(e){e.focus();e.setSelectionRange(e.value.length,e.value.length)}};
function pcDemandHTML(){
  const all=pcDemandGroups();
  const q=pcDemandSearchV2026.trim().toLowerCase();
  const groups=q?all.filter(g=>[pcLineLabel(g),g.key,...g.orders.map(o=>o.sourceSoNo),...g.orders.map(o=>o.customer)].join(' ').toLowerCase().includes(q)):all;
  const pages=Math.max(1,Math.ceil(groups.length/pcDemandPageSizeV2026));
  pcDemandPageV2026=Math.min(pcDemandPageV2026,pages);
  const start=(pcDemandPageV2026-1)*pcDemandPageSizeV2026;
  const rows=groups.slice(start,start+pcDemandPageSizeV2026);
  return `<div class="pc-card"><div class="pc-card-head"><div><h3>Live Sales Order production demand</h3><p>Outstanding order demand and production planning.</p></div><button class="btn navy sm" type="button" onclick="pcDemandProductionPDFV1128()">Download Demand / Cut PDF</button></div>
  <div class="pc-demand-controls-v2026"><input id="pcDemandSearchV2026" type="search" placeholder="Search item, customer or Sales Order" value="${pcEsc(pcDemandSearchV2026)}" oninput="pcSetDemandSearchV2026(this.value)"><label>Rows <select onchange="pcSetDemandSizeV2026(this.value)">${[10,25,50].map(n=>`<option value="${n}" ${pcDemandPageSizeV2026===n?'selected':''}>${n}</option>`).join('')}</select></label></div>
  <div class="pc-scroll"><table class="pc-table"><thead><tr><th>Item</th><th class="num">SO Demand</th><th class="num">JBR Cut</th><th class="num">+ Extra / Balance</th><th class="num">Cover</th><th class="num">Safety</th><th class="num">HO Stock</th><th class="num">Pipeline</th><th class="num">Recommended</th></tr></thead><tbody>${rows.map(g=>{const requested=(state.productionRequests||[]).filter(r=>pcLineKey(r)===g.key&&!pcIsArchivedProductionJobV1130(r)).reduce((n,r)=>n+pcNum(r.requestQty),0);const cut=pcNum(window.jbrCutForProductV1121?.(g.key)||0);const diff=cut-requested;return `<tr><td><b>${pcEsc(pcLineLabel(g))}</b><small>${g.orders.length} open SO line(s)</small></td><td class="num">${pcMoney(g.demand)}</td><td class="num"><b>${pcMoney(cut)}</b></td><td class="num ${diff>0?'pc-plus-v1128':''}">${diff>0?`+${pcMoney(diff)} extra`:diff<0?`${pcMoney(Math.abs(diff))} to cut`:'0'}</td><td class="num">${pcMoney(g.cover)}</td><td class="num">${pcMoney(g.safety)}</td><td class="num">${pcMoney(g.stock)}</td><td class="num">${pcMoney(g.pipeline)}</td><td class="num"><b>${pcMoney(g.recommended)}</b></td></tr>`}).join('')||'<tr><td colspan="9">No matching open Sales Order demand.</td></tr>'}</tbody></table></div>
  <div class="pc-demand-pagination-v2026"><span>${groups.length?`${start+1}–${Math.min(start+rows.length,groups.length)} of ${groups.length}`:'0 results'}</span><div><button class="btn ghost sm" ${pcDemandPageV2026===1?'disabled':''} onclick="pcSetDemandPageV2026(${pcDemandPageV2026-1})">Previous</button><span>Page ${pcDemandPageV2026} / ${pages}</span><button class="btn ghost sm" ${pcDemandPageV2026>=pages?'disabled':''} onclick="pcSetDemandPageV2026(${pcDemandPageV2026+1})">Next</button></div></div></div>`;
}
const baseAccessApplyPC=window.applyUserAccess;
window.applyUserAccess=function(){const result=baseAccessApplyPC?.apply(this,arguments);const nav=document.querySelector('.navbtn[data-view="productioncontrol"]');if(nav)nav.style.display=pcHas('production_control_view')?'inline-block':'none';if(document.getElementById('productioncontrol')?.classList.contains('active')&&!pcHas('production_control_view'))window.showView('dashboard');return result};
try{applyUserAccess=window.applyUserAccess}catch(_){}
const showBase=window.showView;
window.showView=function(id){if(id==='productioncontrol'&&!pcHas('production_control_view'))return requirePerm('production_control_view','open Production Control');const r=showBase.apply(this,arguments);if(id==='productioncontrol')pcRefresh(false);return r};
try{showView=window.showView}catch(_){}
pcInstallUI();
try{renderUserPrivilegeEditor(null)}catch(_){}
})();
