
/* =========================================================
   v1.0.30
   APPROVED PRICES: QUOTATION REQUEST / SALES ORDER PORTAL
   + HIGH-FREQUENCY DROPDOWN PERFORMANCE
   ---------------------------------------------------------
   Sales Order sources:
   - Only saved PIs that were converted from quotations.
   - For portal users, the PI must belong to the signed-in user
     through a Branch Quotation Request, linked customer/company,
     owned customer, or introducer-linked customer.
   - Approved unit price is taken from the saved PI snapshot.
   - The newest converted-PI snapshot is shown per repeated item.
   - Sales Orders reuse state.salesOrders and Order Fulfilment.
   ========================================================= */
(function(){
  'use strict';

  const MODE_KEY_PREFIX='sc_branchportal_mode_v1030_';
  const SO_PAGE_SIZE=5;
  const SO_ITEM_PAGE_SIZE_V1032=5;
  const SO_PO_BUCKET_V1032='sales-order-po-files';
  const SO_INVOICE_BUCKET_V20261104='sales-order-invoice-pdfs';
  const SO_RECEIPT_BUCKET_V20261117='sales-order-payment-receipts';
  const SO_PO_PROJECT_URL_V1032='https://qyxgamverzdmhtvezbft.supabase.co';
  const SO_PO_MAX_BYTES_V1032=10*1024*1024;
  const SO_RECEIPT_MAX_BYTES_V20261117=15*1024*1024;
  const DIRECT='Direct delivery to dealer customers';
  const MIXED='Mixed delivery';

  let portalMode='quote';
  let soCart=[];
  let soDeliveries=[];
  let soPrimaryChoiceV1150='';
  let soItemCache=[];
  let soPage=1;
  let soItemPageV1032=1;
  let soPOFilePendingV1032=null;
  let soInvoiceFilePendingV20261104=null;
  let soReceiptFilePendingV20261117=null;
  let soRealtimeTimerV1032=0;
  let lastSOEligibleCustomerId='';

  /* -------------------------------------------------------
     Shared helpers
     ------------------------------------------------------- */
  function userRecordV1030(){
    return (state.users||[]).find(
      u=>u.id===currentUser?.id || u.username===currentUser?.username
    )||null;
  }

  function normalizeV1030(v=''){
    return String(v??'').trim().toLowerCase().replace(/\s+/g,' ');
  }

  function itemFingerprintV1030(l={}){
    if(l.itemId)return `${l.kind||'item'}::${l.itemId}`;
    return [
      l.kind||'label',
      l.desc||'',
      l.size||'',
      l.material||'',
      l.layout||'',
      l.pcs||'',
      l.unit||''
    ].map(normalizeV1030).join('::');
  }

  function customerAddressPartsV1030(c={}){
    const raw=String(c.delivery||c.address||'').trim();
    if(!raw)return {line1:'',line2:''};

    let parts=raw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(parts.length<2){
      const comma=raw.split(',').map(x=>x.trim()).filter(Boolean);
      if(comma.length>1)parts=comma;
    }

    return {
      line1:parts[0]||raw,
      line2:parts.slice(1).join(', ')
    };
  }

  function selectSetFastV1030(select,html,preferred='',signature=''){
    if(!select)return;
    const sig=signature||html;

    if(select.dataset.scOptionsV1030!==sig){
      select.innerHTML=html;
      select.dataset.scOptionsV1030=sig;
    }

    if(preferred!==undefined && preferred!==null){
      const value=String(preferred);
      if([...select.options].some(o=>o.value===value)){
        select.value=value;
      }
    }
  }

  window.scSelectSetFastV1030=selectSetFastV1030;

  function convertedPISourcesV1030(){
    const docs=state.docs||[];
    const byId=new Map(docs.map(d=>[d.id,d]));
    const requests=new Map((state.quoteRequests||[]).map(r=>[r.id,r]));
    const u=userRecordV1030();
    const username=currentUser?.username||'';

    const allowedCustomerIds=new Set();

    if(u?.companyLinkType==='customer' && u.companyLinkId){
      allowedCustomerIds.add(u.companyLinkId);
    }

    (state.customers||[])
      .filter(c=>c.ownerUser===username)
      .forEach(c=>allowedCustomerIds.add(c.id));

    if(u?.companyLinkType==='introducer' && u.companyLinkId){
      (state.customers||[])
        .filter(c=>c.introducerId===u.companyLinkId)
        .forEach(c=>allowedCustomerIds.add(c.id));
    }

    return docs
      .filter(d=>{
        if(d.type!=='PI' || !d.sourceQuoteId)return false;

        const q=byId.get(d.sourceQuoteId);
        if(!q || q.type!=='Q')return false;

        if(currentUser?.role==='admin')return true;

        const req=q.sourceBranchRequestId
          ? requests.get(q.sourceBranchRequestId)
          : null;

        if(req?.requester===username)return true;

        if(allowedCustomerIds.has(d.customerId))return true;

        if(
          d.ownerUser===username ||
          q.ownerUser===username ||
          d.createdByUser===username ||
          q.createdByUser===username
        ){
          return true;
        }

        return false;
      })
      .sort((a,b)=>
        Number(b.created||Date.parse(b.createdAt||b.date||0)||0) -
        Number(a.created||Date.parse(a.createdAt||a.date||0)||0)
      );
  }

  function eligibleCustomersV1030(){
    const source=convertedPISourcesV1030();
    const ids=new Set(source.map(d=>d.customerId).filter(Boolean));
    return (state.customers||[])
      .filter(c=>ids.has(c.id))
      .sort((a,b)=>String(a.name||'').localeCompare(String(b.name||'')));
  }

  function eligibleItemsV1030(customerId){
    const map=new Map();

    convertedPISourcesV1030()
      .filter(pi=>pi.customerId===customerId)
      .forEach(pi=>{
        const lines=
          typeof activeDocLines==='function'
            ? activeDocLines(pi)
            : (pi.lines||[]).filter(l=>l.use!==false);

        lines.forEach(line=>{
          const price=Number(line.price||0);
          if(!(price>0))return;

          const key=itemFingerprintV1030(line);
          if(map.has(key))return; // newest PI wins because source is newest first

          const q=(state.docs||[]).find(x=>x.id===pi.sourceQuoteId);

          map.set(key,{
            cartKey:`${key}::${pi.id}`,
            fingerprint:key,
            kind:line.kind||'label',
            itemId:line.itemId||'',
            desc:line.desc||'ELP',
            size:line.size||'',
            material:line.material||'',
            layout:line.layout||'',
            pcs:line.pcs||'',
            unit:line.unit||'Rolls',
            price,
            priceTier:line.priceTier||'Approved PI Price',
            sourcePIId:pi.id,
            sourcePISerial:pi.serial||'',
            sourcePIDate:pi.date||'',
            sourceQuoteId:pi.sourceQuoteId||'',
            sourceQuoteSerial:q?.serial||'',
            customerId:pi.customerId,
            customerName:pi.customer?.name||''
          });
        });
      });

    return [...map.values()];
  }

  function selectedSOCustomerV1030(){
    const id=$('bpSoCustomerV1030')?.value||'';
    return (state.customers||[]).find(c=>c.id===id)||null;
  }

  function newDeliveryV1030(customer=null,primary=false){
    const p=customerAddressPartsV1030(customer||{});

    return {
      id:uid('sodel'),
      primary:!!primary,
      name:customer?.name||'',
      line1:p.line1,
      line2:p.line2,
      contact1:customer?.phone||'',
      contact2:'',
      allocations:{},
      recipientChoice: primary ? '' : 'separate'
    };
  }

  function ensureDeliveryBaseV1030(){
    const c=selectedSOCustomerV1030();
    if(!c)return;

    if(!soDeliveries.length){
      // Do not prefill user/customer details automatically to avoid accidental submissions
      soDeliveries=[newDeliveryV1030(null,true)];
      soPrimaryChoiceV1150='';
    }
  }

  function lineByKeyV1030(key){
    return soCart.find(l=>l.cartKey===key)||null;
  }

  function rebalanceAllocationsV1030(){
    ensureDeliveryBaseV1030();
    if(!soDeliveries.length)return;

    for(const line of soCart){
      let remaining=Math.max(0,Number(line.qty||0));

      for(let i=1;i<soDeliveries.length;i++){
        const d=soDeliveries[i];
        let q=Math.max(0,Number(d.allocations?.[line.cartKey]||0));
        q=Math.min(q,remaining);
        d.allocations[line.cartKey]=q;
        remaining-=q;
      }

      soDeliveries[0].allocations[line.cartKey]=remaining;
    }

    /* Remove allocations for cart lines that were deleted. */
    const keys=new Set(soCart.map(l=>l.cartKey));
    soDeliveries.forEach(d=>{
      Object.keys(d.allocations||{}).forEach(k=>{
        if(!keys.has(k))delete d.allocations[k];
      });
    });
  }

  function deliveryAllocatedV1030(d){
    return Object.values(d?.allocations||{})
      .reduce((s,q)=>s+Number(q||0),0);
  }

  function orderTotalV1030(){
    return soCart.reduce(
      (s,l)=>s+Number(l.qty||0)*Number(l.price||0),
      0
    );
  }

  /* -------------------------------------------------------
     Build portal UI without disturbing Quotation Request mode.
     ------------------------------------------------------- */
  function ensurePortalSOUIV1030(){
    const portal=$('branchportal');
    if(!portal || $('bpModeSwitchV1030'))return;

    const hero=portal.querySelector('.branch-hero');
    const grid=portal.querySelector('.portal-grid');
    if(!grid || grid.children.length<2)return;

    const left=grid.children[0];
    const right=grid.children[1];

    [...left.children].forEach(el=>{
      if(el.classList.contains('portal-card')){
        el.classList.add('bp-v1030-quote-only');
      }
    });

    [...right.children].forEach(el=>{
      if(el.classList.contains('portal-card')){
        el.classList.add('bp-v1030-quote-only');
      }
    });

    const modeHtml=`
      <div id="bpModeSwitchV1030" class="bp-mode-switch-v1030">
        <div>
          <b>Approved Prices Workflow</b>
          <span>Switch between a new quotation request and a repeat sales order.</span>
        </div>
        <div class="bp-mode-buttons-v1030">
          <button id="bpModeQuoteV1030" class="btn primary" type="button" onclick="bpSetPortalModeV1030('quote')">Quotation Request</button>
          <button id="bpModeSalesV1030" class="btn ghost" type="button" onclick="bpSetPortalModeV1030('sales')">Sales Order</button>
        </div>
      </div>
    `;

    if(hero)hero.insertAdjacentHTML('afterend',modeHtml);
    else grid.insertAdjacentHTML('beforebegin',modeHtml);

    left.insertAdjacentHTML('afterbegin',`
      <div id="bpSoItemCardV1030" class="portal-card bp-v1030-sales-only">
        <div class="bp-so-card-head-v1030">
          <div>
            <h3>Previously Approved Items</h3>
            <div class="hint">Only items from your quotations that were converted to Pro Forma Invoices are available. The newest approved PI price is locked.</div>
          </div>
          <span class="bp-so-lock-badge-v1030">PI PRICE LOCKED</span>
        </div>

        <div class="grid bp-so-filter-grid-v1030">
          <div class="field full">
            <label>Customer / Company</label>
            <select id="bpSoCustomerV1030" onchange="bpSoCustomerChangedV1030()"></select>
            <div id="bpSoErpLinkV20261109" style="margin-top:7px;display:none"><div class="actions"><input id="bpSoErpSearchV20261109" placeholder="Search ERP customer by name or phone" autocomplete="off" style="flex:1;min-width:150px"><button class="btn ghost sm" type="button" onclick="bpSoSearchERPCustomersV20261109()">Search ERP</button></div><div id="bpSoErpMatchesV20261109" style="max-height:220px;overflow:auto"></div><small>ERP lookup matches existing approved-PI customers. It does not replace the PI/customer price relationship.</small></div>
          </div>
          <div class="field full">
            <label>Search Previous Items</label>
            <input id="bpSoItemSearchV1030" type="search" placeholder="Search size, material, item, PI number..." oninput="bpSoItemSearchChangedV1032()">
          </div>
        </div>

        <div id="bpSoEligibleSummaryV1030" class="bp-so-source-summary-v1030"></div>
        <div id="bpSoEligibleItemsV1030" class="bp-so-eligible-items-v1030"></div>
        <div id="bpSoEligiblePagerV1032" class="bp-so-item-pager-v1032"></div>
      </div>
    `);

    right.insertAdjacentHTML('afterbegin',`
      <div id="bpSoOrderCardV1030" class="portal-card bp-v1030-sales-only">
        <div class="bp-so-card-head-v1030">
          <div>
            <h3>Sales Order</h3>
            <div class="hint">Select repeat-order items, set quantities, then split the order between one or more delivery addresses.</div>
          </div>
          <span id="bpSoOrderCustomerBadgeV1030" class="bp-so-lock-badge-v1030"></span>
        </div>

        <div class="section">Selected Items</div>
        <div id="bpSoSelectedItemsV1030"></div>

        <div class="grid bp-so-meta-v1030">
          <div class="field">
            <label>Sales Order Date</label>
            <input id="bpSoDateV1030" type="date">
          </div>
          <div class="field">
            <label>Required Date</label>
            <input id="bpSoNeedDateV1030" type="date">
          </div>
          <div class="field full">
            <label>Customer PO / Reference</label>
            <input id="bpSoRefV1030" placeholder="Optional customer PO / reference">

            <div class="bp-so-po-attach-v1032">
              <input
                id="bpSoPOFileV1032"
                type="file"
                hidden
                accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,application/pdf,image/jpeg,image/png,image/webp,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onchange="bpSoPOFileChangedV1032(this)"
              >

              <button
                class="btn ghost sm"
                type="button"
                onclick="$('bpSoPOFileV1032').click()"
              >
                + Attach PO / Order File
              </button>

              <div id="bpSoPOFileStatusV1032" class="bp-so-po-file-status-v1032">
                No file attached.
              </div>

              <div id="bpSoPOFileActionsV1032" class="bp-so-po-file-actions-v1032" style="display:none">
                <button class="btn ghost sm" type="button" onclick="bpSoViewPendingPOV1032()">View Selected</button>
                <button class="btn red sm" type="button" onclick="bpSoRemovePendingPOV1032()">Remove</button>
              </div>
            </div>
          </div>
          <div class="field full">
            <label>Customer Invoice PDF (optional)</label>
            <div class="bp-so-po-attach-v1032">
              <input id="bpSoInvoiceFileV20261104" type="file" hidden accept=".pdf,application/pdf" onchange="bpSoInvoiceFileChangedV20261104(this)">
              <button class="btn ghost sm" type="button" onclick="$('bpSoInvoiceFileV20261104').click()">+ Attach Invoice PDF</button>
              <div id="bpSoInvoiceFileStatusV20261104" class="bp-so-po-file-status-v1032">No invoice attached.</div>
              <div id="bpSoInvoiceFileActionsV20261104" class="bp-so-po-file-actions-v1032" style="display:none">
                <button class="btn ghost sm" type="button" onclick="bpSoViewPendingInvoiceV20261104()">Preview Selected</button>
                <button class="btn red sm" type="button" onclick="bpSoRemovePendingInvoiceV20261104()">Remove</button>
              </div>
              <small class="muted">PDF only, maximum 10 MB. Invoice is optional and stored separately from the PO.</small>
            </div>
          </div>
          <div class="field full">
            <label>Payment Receipt (optional, PDF or Image)</label>
            <div class="bp-so-po-attach-v1032">
              <input id="bpSoReceiptFileV20261117" type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*" onchange="bpSoReceiptFileChangedV20261117(this)">
              <button class="btn ghost sm" type="button" onclick="$('bpSoReceiptFileV20261117').click()">+ Attach Payment Receipt</button>
              <div id="bpSoReceiptFileStatusV20261117" class="bp-so-po-file-status-v1032">No receipt attached.</div>
              <div id="bpSoReceiptFileActionsV20261117" class="bp-so-po-file-actions-v1032" style="display:none">
                <button class="btn ghost sm" type="button" onclick="bpSoViewPendingReceiptV20261117()">Preview Selected</button>
                <button class="btn red sm" type="button" onclick="bpSoRemovePendingReceiptV20261117()">Remove</button>
              </div>
              <small class="muted">PDF, PNG, JPG, WEBP, max 15 MB. Admin and accounting can verify payment receipt.</small>
            </div>
          </div>
          <div class="field full">
            <label>Stores / Production Note</label>
            <textarea id="bpSoNoteV1030" placeholder="Optional instructions"></textarea>
          </div>
        </div>

        <div class="section">Delivery Customers & Item Allocation</div>
        <div id="bpSoDeliveriesV1030"></div>

        <div class="actions bp-so-bottom-actions-v1030">
          <button class="btn ghost" type="button" onclick="bpSoUseMyDetailsV1030(0)">+ Add my details</button>
          <button class="btn ghost" type="button" onclick="bpSoBottomSeparateV2026()">+ Add Separate Customer</button>
        </div>

        <div id="bpSoValidationV1030"></div>

        <div class="bp-so-grand-total-v1030">
          <span>Sales Order Total</span>
          <strong id="bpSoTotalV1030">LKR 0.00</strong>
        </div>

        <div class="actions">
          <button id="bpSoSubmitBtnV1032" class="btn green" type="button" onclick="bpSoSubmitV1030()">Submit Sales Order</button>
          <button class="btn ghost" type="button" onclick="bpSoClearV1030()">Clear</button>
        </div>
      </div>
    `);

    right.insertAdjacentHTML('beforeend',`
      <div id="bpSoHistoryCardV1030" class="portal-card bp-v1030-sales-only" style="margin-top:12px">
        <div class="bp-so-card-head-v1030">
          <div>
            <h3>My Sales Orders</h3>
            <div class="hint">Your repeat Sales Orders are listed here with pagination.</div>
          </div>
        </div>
        <div id="bpSoMyOrdersV1030"></div>
      </div>
    `);

    document.body.insertAdjacentHTML('beforeend',`
      <div id="bpSoViewModalV1030" class="modal">
        <div class="modal-card" style="max-width:1000px">
          <div class="modal-head">
            <div>
              <b id="bpSoViewTitleV1030">Sales Order</b>
              <div id="bpSoViewMetaV1030" class="small"></div>
            </div>
            <div style="display:flex;gap:8px;align-items:center">
              <button id="bpSoViewEditBtnV1030" class="btn amber sm" type="button" style="display:none" onclick="adminOpenEditSalesOrderV1030(document.getElementById('bpSoViewModalV1030')?.dataset?.soIdV1032)">
                Edit Order (Admin)
              </button>
              <button class="closex" type="button" onclick="closeModal('bpSoViewModalV1030')">×</button>
            </div>
          </div>
          <div id="bpSoViewBodyV1030" class="modal-body"></div>
        </div>
      </div>

      <div id="adminSoEditModalV1030" class="modal">
        <div class="modal-card" style="width:min(1150px,96vw)">
          <div class="modal-head">
            <div>
              <b id="adminSoEditTitleV1030">Edit Sales Order (Admin)</b>
              <div id="adminSoEditMetaV1030" class="small"></div>
            </div>
            <button class="closex" type="button" onclick="closeModal('adminSoEditModalV1030')">×</button>
          </div>
          <div id="adminSoEditBodyV1030" class="modal-body"></div>
        </div>
      </div>
    `);

    $('bpSoDateV1030').value=today();
  }

  /* -------------------------------------------------------
     Mode switch
     ------------------------------------------------------- */
  window.bpSetPortalModeV1030=function(mode){
    ensurePortalSOUIV1030();

    portalMode=mode==='sales'?'sales':'quote';

    const portal=$('branchportal');
    portal?.classList.toggle('bp-portal-sales-mode-v1030',portalMode==='sales');

    const q=$('bpModeQuoteV1030');
    const s=$('bpModeSalesV1030');

    if(q){
      q.className=portalMode==='quote'?'btn primary':'btn ghost';
      q.setAttribute('aria-pressed',portalMode==='quote'?'true':'false');
    }

    if(s){
      s.className=portalMode==='sales'?'btn primary':'btn ghost';
      s.setAttribute('aria-pressed',portalMode==='sales'?'true':'false');
    }

    try{
      localStorage.setItem(
        MODE_KEY_PREFIX+(currentUser?.username||'guest'),
        portalMode
      );
    }catch(_){}

    if(portalMode==='sales'){
      bpSoRefreshV1030();
    }else{
      try{window.bpCalculate?.()}catch(_){}
      try{window.renderBpCart?.()}catch(_){}
      try{window.refreshBranchCustomerProfiles?.()}catch(_){}
    }
  };

  function restorePortalModeV1030(){
    let mode='quote';
    try{
      mode=localStorage.getItem(
        MODE_KEY_PREFIX+(currentUser?.username||'guest')
      )||'quote';
    }catch(_){}
    bpSetPortalModeV1030(mode);
  }

  /* -------------------------------------------------------
     Sales Order customer + item source
     ------------------------------------------------------- */
  window.bpSoCustomerChangedV1030=function(){
    if(soCart.length){
      /* The customer selector is disabled once items are added, so this
         path is mainly a safety backstop. */
      return;
    }

    lastSOEligibleCustomerId=$('bpSoCustomerV1030')?.value||'';
    soItemPageV1032=1;
    soDeliveries=[];
    soPrimaryChoiceV1150='';
    ensureDeliveryBaseV1030();
    bpSoRenderEligibleItemsV1030();
    renderSOCartV1030();
    renderSODeliveriesV1030();
  };

  function renderSOCustomerOptionsV1030(){
    const select=$('bpSoCustomerV1030');
    if(!select)return;

    const customers=eligibleCustomersV1030();
    const current=select.value||lastSOEligibleCustomerId||'';
    const u=userRecordV1030();

    const preferred=
      customers.some(c=>c.id===current)
        ? current
        : (
            u?.companyLinkType==='customer' &&
            customers.some(c=>c.id===u.companyLinkId)
              ? u.companyLinkId
              : customers[0]?.id||''
          );

    const html=customers.length
      ? customers.map(c=>
          `<option value="${esc(c.id)}">${esc(c.name)}${c.phone?` • ${esc(c.phone)}`:''}</option>`
        ).join('')
      : '<option value="">No converted-PI customer available</option>';

    const sig=customers.map(c=>`${c.id}|${c.name}|${c.phone||''}`).join('~');

    selectSetFastV1030(select,html,preferred,sig);
    select.disabled=soCart.length>0 || !customers.length;

    lastSOEligibleCustomerId=select.value||'';

    if(!soDeliveries.length && select.value){
      ensureDeliveryBaseV1030();
    }

    const badge=$('bpSoOrderCustomerBadgeV1030');
    if(badge){
      const c=selectedSOCustomerV1030();
      badge.textContent=c?c.name:'NO ELIGIBLE CUSTOMER';
    }
  }

  window.bpSoItemSearchChangedV1032=function(){
    soItemPageV1032=1;
    bpSoRenderEligibleItemsV1030();
  };

  window.bpSoSetItemPageV1032=function(page){
    soItemPageV1032=Math.max(1,Number(page)||1);
    bpSoRenderEligibleItemsV1030();
  };

  window.bpSoRenderEligibleItemsV1030=function(){
    renderSOCustomerOptionsV1030();

    const customerId=$('bpSoCustomerV1030')?.value||'';
    const search=normalizeV1030($('bpSoItemSearchV1030')?.value||'');

    let items=customerId?eligibleItemsV1030(customerId):[];

    if(search){
      items=items.filter(x=>
        [
          x.desc,x.size,x.material,x.layout,x.pcs,
          x.sourcePISerial,x.sourceQuoteSerial,x.priceTier
        ].join(' ').toLowerCase().includes(search)
      );
    }

    const totalItems=items.length;
    const pages=Math.max(1,Math.ceil(totalItems/SO_ITEM_PAGE_SIZE_V1032));

    if(soItemPageV1032>pages)soItemPageV1032=pages;
    if(soItemPageV1032<1)soItemPageV1032=1;

    const start=(soItemPageV1032-1)*SO_ITEM_PAGE_SIZE_V1032;
    const pageItems=items.slice(start,start+SO_ITEM_PAGE_SIZE_V1032);

    /*
      Add-button indexes intentionally point only to the current page.
      This keeps the DOM small and makes Qty / Add controls immediately
      reachable without an inner scrolling panel.
    */
    soItemCache=pageItems;

    const sourceCount=new Set(items.map(x=>x.sourcePIId)).size;
    const summary=$('bpSoEligibleSummaryV1030');

    if(summary){
      summary.innerHTML=customerId
        ? (
            totalItems
              ? `<b>${totalItems}</b> repeat item${totalItems===1?'':'s'} from <b>${sourceCount}</b> converted PI${sourceCount===1?'':'s'} • Showing <b>${start+1}-${Math.min(start+pageItems.length,totalItems)}</b>.`
              : 'No matching previously approved items.'
          )
        : 'No eligible customer selected.';
    }

    const box=$('bpSoEligibleItemsV1030');
    const pager=$('bpSoEligiblePagerV1032');

    if(!box)return;

    box.innerHTML=pageItems.length
      ? pageItems.map((x,i)=>`
          <div class="bp-so-eligible-item-v1030">
            <div class="bp-so-item-main-v1030">
              <b>${esc([x.desc,x.size,x.material,x.layout,x.pcs?x.pcs+' pcs':''].filter(Boolean).join(' • '))}</b>

              <div class="small">
                Approved from ${esc(x.sourcePISerial)}
                ${x.sourcePIDate?` • ${esc(x.sourcePIDate)}`:''}
                ${x.sourceQuoteSerial?` • Quote ${esc(x.sourceQuoteSerial)}`:''}
              </div>

              <div class="bp-so-approved-price-v1030">
                LKR ${money(x.price)} / ${esc(x.unit||'Unit')}
                <span>${esc(x.priceTier||'Approved PI Price')}</span>
              </div>
            </div>

            <div class="bp-so-add-controls-v1030">
              <label>Qty</label>

              <div class="bp-so-qty-stepper-v1031">
                <button
                  type="button"
                  class="bp-so-qty-step-v1031"
                  onclick="bpSoAdjustAddQtyV1031(${i},-1)"
                  aria-label="Decrease quantity"
                >−</button>

                <input
                  id="bpSoAddQtyV1030_${i}"
                  type="text"
                  inputmode="decimal"
                  autocomplete="off"
                  value="1"
                  onfocus="this.select()"
                  oninput="bpSoCleanAddQtyV1031(this)"
                  onkeydown="if(event.key==='Enter'){event.preventDefault();bpSoAddItemV1030(${i})}"
                >

                <button
                  type="button"
                  class="bp-so-qty-step-v1031"
                  onclick="bpSoAdjustAddQtyV1031(${i},1)"
                  aria-label="Increase quantity"
                >+</button>
              </div>

              <button
                class="btn primary sm bp-so-add-visible-v1032"
                type="button"
                onclick="bpSoAddItemV1030(${i})"
              >
                + Add Item
              </button>
            </div>
          </div>
        `).join('')
      : '<div class="empty">No previously approved items found for this customer. Only quotation → PI history belonging to this portal user is shown.</div>';

    if(pager){
      pager.innerHTML=totalItems>SO_ITEM_PAGE_SIZE_V1032
        ? `
          <span>Items ${start+1}-${Math.min(start+pageItems.length,totalItems)} of ${totalItems}</span>

          <div>
            <button
              class="btn ghost sm"
              type="button"
              onclick="bpSoSetItemPageV1032(${soItemPageV1032-1})"
              ${soItemPageV1032<=1?'disabled':''}
            >
              ← Previous
            </button>

            <span>Page <b>${soItemPageV1032}</b> / ${pages}</span>

            <button
              class="btn ghost sm"
              type="button"
              onclick="bpSoSetItemPageV1032(${soItemPageV1032+1})"
              ${soItemPageV1032>=pages?'disabled':''}
            >
              Next →
            </button>
          </div>
        `
        : '';
    }
  };

  window.bpSoCleanAddQtyV1031=function(input){
    if(!input)return;

    let value=String(input.value||'')
      .replace(/[^\d.]/g,'');

    const dot=value.indexOf('.');

    if(dot!==-1){
      value=
        value.slice(0,dot+1)+
        value.slice(dot+1).replace(/\./g,'');
    }

    if(
      value.length>1 &&
      value.startsWith('0') &&
      value[1]!=='.'
    ){
      value=value.replace(/^0+/,'')||'0';
    }

    input.value=value;
  };

  window.bpSoAdjustAddQtyV1031=function(index,change){
    const input=$(`bpSoAddQtyV1030_${index}`);
    if(!input)return;

    let qty=Number(input.value||0);

    if(!Number.isFinite(qty)||qty<=0){
      qty=1;
    }

    qty=Math.max(
      1,
      qty+Number(change||0)
    );

    input.value=
      String(
        Math.round(qty*100)/100
      );

    input.focus();
    input.select();
  };

  window.bpSoAddItemV1030=function(index){
    const src=soItemCache[Number(index)];
    if(!src)return;

    const input=$(`bpSoAddQtyV1030_${index}`);

    const qty=
      Number(
        String(input?.value||'')
          .replace(',','.')
      );

    if(!(qty>0)){
      input?.focus();
      return toast('Enter a valid quantity');
    }

    const existing=soCart.find(x=>x.cartKey===src.cartKey);

    if(existing){
      existing.qty=Number(existing.qty||0)+qty;
    }else{
      soCart.push({...src,qty});
    }

    if(input){
      input.value='1';
    }

    ensureDeliveryBaseV1030();
    rebalanceAllocationsV1030();
    renderSOCartV1030();
    renderSODeliveriesV1030();
    renderSOCustomerOptionsV1030();

    toast('Item added to Sales Order');
  };

  window.bpSoSetQtyV1030=function(index,value){
    const line=soCart[Number(index)];
    if(!line)return;

    const qty=Math.max(0,Number(value||0));
    if(!(qty>0))return;

    line.qty=qty;
    rebalanceAllocationsV1030();
    renderSOCartV1030();
    renderSODeliveriesV1030();
  };

  window.bpSoRemoveItemV1030=function(index){
    index=Number(index);
    if(!Number.isInteger(index) || index<0 || index>=soCart.length)return;

    soCart.splice(index,1);
    rebalanceAllocationsV1030();
    renderSOCartV1030();
    renderSODeliveriesV1030();
    renderSOCustomerOptionsV1030();
    toast('Item removed from Sales Order');
  };

  function renderSOCartV1030(){
    const box=$('bpSoSelectedItemsV1030');
    if(!box)return;

    box.innerHTML=soCart.length
      ? `
        <div class="bp-so-selected-list-v1030">
          ${soCart.map((l,i)=>`
            <div class="bp-so-selected-line-v1030">
              <div>
                <b>${esc([l.desc,l.size,l.material,l.layout,l.pcs?l.pcs+' pcs':''].filter(Boolean).join(' • '))}</b>
                <div class="small">Locked: ${esc(l.sourcePISerial)} • LKR ${money(l.price)} / ${esc(l.unit)}</div>
              </div>
              <div class="field">
                <label>Qty</label>
                <input type="number" min="0.01" step="0.01" value="${Number(l.qty||1)}" onchange="bpSoSetQtyV1030(${i},this.value)">
              </div>
              <div class="bp-so-line-amount-v1030">
                <span>Amount</span>
                <b>LKR ${money(Number(l.qty||0)*Number(l.price||0))}</b>
              </div>
              <button class="btn red sm" type="button" onclick="bpSoRemoveItemV1030(${i})">×</button>
            </div>
          `).join('')}
        </div>
      `
      : '<div class="empty">Use the + Add buttons on the left to select repeat-order items.</div>';

    if($('bpSoTotalV1030')){
      $('bpSoTotalV1030').textContent=`LKR ${money(orderTotalV1030())}`;
    }
  }

  /* -------------------------------------------------------
     v1.0.32 — Sales Order PO / order-file attachment
     Private Supabase Storage bucket: sales-order-po-files
     ------------------------------------------------------- */
  function soPOBrowserKeyV1032(){
    let key=(localStorage.getItem('spgs_supabase_browser_key_v1')||'').trim();
    if(!key || key.indexOf('eyJ')===-1){
      key=window.SPGS_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF5eGdhbXZlcnpkbWh0dmV6YmZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc4NjUwMDgsImV4cCI6MjA4MzQ0MTAwOH0.HQhMiD8DwMHMoHj0JtVIXCXhJArfiNnwMfz3a8Z5jyk';
    }
    return key;
  }

  function soPOHeadersV1032(extra={}){
    const key=soPOBrowserKeyV1032();
    const headers={apikey:key,...extra};

    if(key.startsWith('eyJ')){
      headers.Authorization=`Bearer ${key}`;
    }

    return headers;
  }

  function soPOSafePartV1032(value='file'){
    return String(value||'file')
      .replace(/[^\w.-]+/g,'_')
      .replace(/^_+|_+$/g,'')
      ||'file';
  }

  function soPOExtV1032(file){
    return String(file?.name||'')
      .split('.')
      .pop()
      .toLowerCase();
  }

  function validateSOPOFileV1032(file){
    if(!file)return;

    if(file.size>SO_PO_MAX_BYTES_V1032){
      throw new Error('PO / order file must be 10 MB or smaller.');
    }

    const allowed=[
      'pdf','jpg','jpeg','png','webp',
      'doc','docx','xls','xlsx'
    ];

    const ext=soPOExtV1032(file);

    if(!allowed.includes(ext)){
      throw new Error('PO / order file must be PDF, JPG, PNG, WEBP, DOC, DOCX, XLS or XLSX.');
    }
  }

  function soPOEncodedPathV1032(path=''){
    return String(path)
      .split('/')
      .filter(Boolean)
      .map(encodeURIComponent)
      .join('/');
  }

  function soPOStoragePathV1032(soId,file){
    const ext=soPOExtV1032(file)||'bin';
    const name=soPOSafePartV1032(
      String(file?.name||`customer_po.${ext}`)
        .replace(/\.[^.]+$/,'')
    );

    const nonce=(crypto?.randomUUID?.()||uid('pofile'))
      .replace(/[^a-zA-Z0-9_-]/g,'');

    return `sales-orders/${soPOSafePartV1032(soId)}/${Date.now()}_${nonce}_${name}.${ext}`;
  }

  async function uploadSOPOFileV1032(soId,file){
    validateSOPOFileV1032(file);

    const path=soPOStoragePathV1032(soId,file);
    const url=
      `${SO_PO_PROJECT_URL_V1032}/storage/v1/object/`+
      `${SO_PO_BUCKET_V1032}/`+
      `${soPOEncodedPathV1032(path)}`;

    const response=await fetch(url,{
      method:'POST',
      headers:soPOHeadersV1032({
        'Content-Type':file.type||'application/octet-stream',
        'cache-control':'max-age=3600',
        'x-upsert':'false'
      }),
      body:file
    });

    if(!response.ok){
      let detail='';
      try{detail=await response.text()}catch(_){}

      throw new Error(
        `PO file upload failed (${response.status})`+
        `${detail?`: ${detail}`:''}. `+
        `Run sales_order_po_files_policy.sql once in Supabase if this bucket has not been created.`
      );
    }

    return {
      storage:'supabase',
      bucket:SO_PO_BUCKET_V1032,
      path,
      fileName:file.name||'Customer PO',
      mime:file.type||'',
      bytes:Number(file.size||0),
      uploadedAt:new Date().toISOString(),
      uploadedBy:currentUser?.display||currentUser?.username||''
    };
  }

  async function fetchSOPOBlobV1032(asset){
    if(!asset?.path){
      throw new Error('PO attachment path is missing.');
    }

    const url=
      `${SO_PO_PROJECT_URL_V1032}/storage/v1/object/`+
      `${asset.bucket||SO_PO_BUCKET_V1032}/`+
      `${soPOEncodedPathV1032(asset.path)}`;

    const response=await fetch(url,{
      headers:soPOHeadersV1032()
    });

    if(!response.ok){
      let detail='';
      try{detail=await response.text()}catch(_){}

      throw new Error(
        `Could not open PO attachment (${response.status})`+
        `${detail?`: ${detail}`:''}`
      );
    }

    return response.blob();
  }

  function renderPendingSOPOV1032(){
    const status=$('bpSoPOFileStatusV1032');
    const actions=$('bpSoPOFileActionsV1032');

    if(!status||!actions)return;

    if(!soPOFilePendingV1032){
      status.textContent='No file attached.';
      status.className='bp-so-po-file-status-v1032';
      actions.style.display='none';
      return;
    }

    status.textContent=
      `${soPOFilePendingV1032.name} • `+
      `${Math.max(1,Math.round(soPOFilePendingV1032.size/1024))} KB • Ready to upload with Sales Order`;

    status.className='bp-so-po-file-status-v1032 ready';
    actions.style.display='flex';
  }

  function validateSOInvoiceV20261104(file){
    if(!file)return;
    if(file.size<=0||file.size>10*1024*1024)throw new Error('Invoice PDF must be between 1 byte and 10 MB.');
    if(!/\.pdf$/i.test(String(file.name||'')))throw new Error('Only PDF invoice files are allowed.');
    if(file.type && file.type!=='application/pdf')throw new Error('Invoice must be a PDF file.');
  }

  function renderPendingSOInvoiceV20261104(){
    const status=$('bpSoInvoiceFileStatusV20261104');
    const actions=$('bpSoInvoiceFileActionsV20261104');
    if(!status||!actions)return;
    if(!soInvoiceFilePendingV20261104){
      status.textContent='No invoice attached.';
      status.className='bp-so-po-file-status-v1032';
      actions.style.display='none';
      return;
    }
    status.textContent=`${soInvoiceFilePendingV20261104.name} • ${Math.max(1,Math.round(soInvoiceFilePendingV20261104.size/1024))} KB • Ready to upload`;
    status.className='bp-so-po-file-status-v1032 ready';
    actions.style.display='flex';
  }

  window.bpSoInvoiceFileChangedV20261104=function(input){
    const file=input?.files?.[0]||null;
    try{validateSOInvoiceV20261104(file);soInvoiceFilePendingV20261104=file;}
    catch(err){if(input)input.value='';soInvoiceFilePendingV20261104=null;toast(err.message||'Invalid PDF');}
    renderPendingSOInvoiceV20261104();
  };
  window.bpSoRemovePendingInvoiceV20261104=function(){
    soInvoiceFilePendingV20261104=null;
    if($('bpSoInvoiceFileV20261104'))$('bpSoInvoiceFileV20261104').value='';
    renderPendingSOInvoiceV20261104();
  };
  window.bpSoViewPendingInvoiceV20261104=function(){
    const file=soInvoiceFilePendingV20261104;
    if(!file)return toast('No invoice selected');
    const url=URL.createObjectURL(file);
    window.open(url,'_blank','noopener');
    setTimeout(()=>URL.revokeObjectURL(url),10*60*1000);
  };

  async function uploadSOInvoiceV20261104(soId,file){
    validateSOInvoiceV20261104(file);
    const nonce=(crypto?.randomUUID?.()||uid('invoice')).replace(/[^a-zA-Z0-9_-]/g,'');
    const path=`sales-orders/${soPOSafePartV1032(soId)}/${nonce}.pdf`;
    const url=`${SO_PO_PROJECT_URL_V1032}/storage/v1/object/${SO_INVOICE_BUCKET_V20261104}/${soPOEncodedPathV1032(path)}`;
    const response=await fetch(url,{
      method:'POST',
      headers:soPOHeadersV1032({'Content-Type':'application/pdf','x-upsert':'false'}),
      body:file
    });
    if(!response.ok){
      const detail=await response.text().catch(()=>response.statusText);
      throw new Error(`Invoice upload failed (${response.status}): ${String(detail).slice(0,250)}. Run CREATE_SALES_ORDER_INVOICE_BUCKET.sql first.`);
    }
    return {storage:'supabase',bucket:SO_INVOICE_BUCKET_V20261104,path,fileName:file.name||'Invoice.pdf',mime:'application/pdf',bytes:file.size,uploadedAt:new Date().toISOString(),uploadedBy:currentUser?.display||currentUser?.username||''};
  }

  window.bpSoViewInvoiceAttachmentV20261104=async function(soId){
    const so=(state.salesOrders||[]).find(x=>x.id===soId);
    if(!so)return toast('Sales Order not found');
    if(currentUser?.role!=='admin' && so.ownerUser!==currentUser?.username)return toast('Not authorized to view this Sales Order');
    const asset=so.invoiceAttachment;
    if(!asset?.path)return toast('No invoice attached');
    // Storage is deliberately private: no anonymous SELECT policy is created.
    // An authorized download endpoint is required for production secure viewing.
    try{
      const url=`${SO_PO_PROJECT_URL_V1032}/storage/v1/object/${SO_INVOICE_BUCKET_V20261104}/${soPOEncodedPathV1032(asset.path)}`;
      const response=await fetch(url,{headers:soPOHeadersV1032()});
      if(!response.ok)throw new Error('Private invoice downloads require an authenticated server-side file service.');
      const blob=await response.blob();
      const objectUrl=URL.createObjectURL(blob);
      window.open(objectUrl,'_blank','noopener');
      setTimeout(()=>URL.revokeObjectURL(objectUrl),10*60*1000);
    }catch(err){toast(err?.message||'Invoice could not be opened');}
  };

  /* ---------------------------------------------------------------------
     v20261117 — Sales Order Payment Receipt Attachment & Storage (PDF + Images)
     Private/Public Supabase Storage bucket: sales-order-payment-receipts
     --------------------------------------------------------------------- */
  function validateSOReceiptFileV20261117(file){
    if(!file)return;
    if(file.size > SO_RECEIPT_MAX_BYTES_V20261117){
      throw new Error('Payment receipt must be 15 MB or smaller.');
    }
    const ext=String(file.name||'').split('.').pop().toLowerCase();
    const allowed=['pdf','png','jpg','jpeg','webp','gif'];
    if(!allowed.includes(ext)){
      throw new Error('Payment receipt must be a PDF or image (PNG, JPG, JPEG, WEBP).');
    }
  }

  function renderPendingSOReceiptV20261117(){
    const file=soReceiptFilePendingV20261117;
    const status=$('bpSoReceiptFileStatusV20261117');
    const actions=$('bpSoReceiptFileActionsV20261117');
    if(!status)return;

    if(!file){
      status.textContent='No receipt attached.';
      status.className='bp-so-po-file-status-v1032';
      if(actions)actions.style.display='none';
      return;
    }

    const kb=Math.max(1,Math.round(file.size/1024));
    status.textContent=`Attached: ${file.name} (${kb} KB)`;
    status.className='bp-so-po-file-status-v1032 ready';
    if(actions)actions.style.display='flex';
  }

  window.bpSoReceiptFileChangedV20261117=function(input){
    const file=input?.files?.[0]||null;
    try{
      validateSOReceiptFileV20261117(file);
      soReceiptFilePendingV20261117=file;
    }catch(err){
      if(input)input.value='';
      soReceiptFilePendingV20261117=null;
      toast(err.message||'Invalid receipt file');
    }
    renderPendingSOReceiptV20261117();
  };

  window.bpSoRemovePendingReceiptV20261117=function(){
    soReceiptFilePendingV20261117=null;
    if($('bpSoReceiptFileV20261117'))$('bpSoReceiptFileV20261117').value='';
    renderPendingSOReceiptV20261117();
  };

  window.bpSoViewPendingReceiptV20261117=function(){
    const file=soReceiptFilePendingV20261117;
    if(!file)return toast('No receipt selected');
    const url=URL.createObjectURL(file);
    window.open(url,'_blank','noopener');
    setTimeout(()=>URL.revokeObjectURL(url),10*60*1000);
  };

  async function uploadSOReceiptFileV20261117(soId,file,note=''){
    validateSOReceiptFileV20261117(file);
    const ext=String(file?.name||'').split('.').pop().toLowerCase()||'bin';
    const nonce=(crypto?.randomUUID?.()||uid('rec')).replace(/[^a-zA-Z0-9_-]/g,'');
    const safeName=soPOSafePartV1032(String(file?.name||`receipt.${ext}`).replace(/\.[^.]+$/,''));
    const path=`receipts/${soPOSafePartV1032(soId)}/${Date.now()}_${nonce}_${safeName}.${ext}`;
    const url=`${SO_PO_PROJECT_URL_V1032}/storage/v1/object/${SO_RECEIPT_BUCKET_V20261117}/${soPOEncodedPathV1032(path)}`;

    const response=await fetch(url,{
      method:'POST',
      headers:soPOHeadersV1032({
        'Content-Type':file.type||'application/octet-stream',
        'cache-control':'max-age=3600',
        'x-upsert':'false'
      }),
      body:file
    });

    if(!response.ok){
      const detail=await response.text().catch(()=>response.statusText);
      throw new Error(`Receipt upload failed (${response.status}): ${String(detail).slice(0,250)}. Run 02_PAYMENT_RECEIPTS_AND_ITEM_IMAGES.sql in Supabase SQL Editor.`);
    }

    const publicUrl=`${SO_PO_PROJECT_URL_V1032}/storage/v1/object/public/${SO_RECEIPT_BUCKET_V20261117}/${soPOEncodedPathV1032(path)}`;
    const receiptObj={
      id:uid('rcpt'),
      soId,
      storage:'supabase',
      bucket:SO_RECEIPT_BUCKET_V20261117,
      path,
      fileName:file.name||'Payment Receipt',
      mime:file.type||'',
      bytes:Number(file.size||0),
      publicUrl,
      note:note||'',
      uploadedAt:new Date().toISOString(),
      uploadedBy:currentUser?.display||currentUser?.username||'User',
      uploadedByUsername:currentUser?.username||''
    };

    // Sync to Supabase table in background
    try{
      const so=(state.salesOrders||[]).find(x=>x.id===soId);
      const restUrl=`${SO_PO_PROJECT_URL_V1032}/rest/v1/spgs_sales_order_receipts`;
      fetch(restUrl,{
        method:'POST',
        headers:soPOHeadersV1032({
          'Content-Type':'application/json',
          'Prefer':'return=minimal'
        }),
        body:JSON.stringify({
          id:receiptObj.id,
          so_id:soId,
          so_no:so?.soNo||'',
          file_name:receiptObj.fileName,
          file_path:receiptObj.path,
          bucket:receiptObj.bucket,
          mime_type:receiptObj.mime,
          file_bytes:receiptObj.bytes,
          public_url:receiptObj.publicUrl,
          note:receiptObj.note,
          attached_by:receiptObj.uploadedBy,
          attached_by_username:receiptObj.uploadedByUsername
        })
      }).catch(e=>console.warn('Receipt DB sync notice:',e));
    }catch(e){}

    return receiptObj;
  }

  window.bpSoViewReceiptAttachment=async function(soId,receiptIndex=0){
    const so=(state.salesOrders||[]).find(x=>x.id===soId);
    if(!so)return toast('Sales Order not found');
    const list=so.receiptAttachments?.length?so.receiptAttachments:(so.receiptAttachment?[so.receiptAttachment]:[]);
    const asset=list[receiptIndex]||list[0];
    if(!asset)return toast('No payment receipt attached');

    const directUrl = asset.publicUrl || asset.url || asset.fileUrl;
    if(directUrl){
      window.open(directUrl, '_blank', 'noopener');
      return;
    }
    if(!asset.path)return toast('No payment receipt path or URL attached');

    const popup=window.open('about:blank','_blank');
    try{
      const url=`${SO_PO_PROJECT_URL_V1032}/storage/v1/object/${asset.bucket||SO_RECEIPT_BUCKET_V20261117}/${soPOEncodedPathV1032(asset.path)}`;
      const response=await fetch(url,{headers:soPOHeadersV1032()});
      if(!response.ok)throw new Error(`Receipt fetch failed (${response.status})`);
      const blob=await response.blob();
      const objectUrl=URL.createObjectURL(blob);
      if(popup)popup.location=objectUrl;
      else window.open(objectUrl,'_blank','noopener');
      setTimeout(()=>URL.revokeObjectURL(objectUrl),10*60*1000);
    }catch(err){
      if(popup)popup.close();
      toast(err?.message||'Receipt could not be opened');
    }
  };

  /* Modal for attaching receipts to existing sales orders */
  function bpSoEnsureAttachReceiptModal(){
    if(document.getElementById('bpSoAttachReceiptModal'))return;
    document.body.insertAdjacentHTML('beforeend',`
      <div id="bpSoAttachReceiptModal" class="modal" role="dialog" aria-modal="true">
        <div class="modal-card" style="max-width:540px">
          <div class="modal-head" style="display:flex;justify-content:space-between;align-items:center">
            <b>Attach Payment Receipt to Sales Order</b>
            <button class="closex" type="button" onclick="bpSoCloseAttachReceiptModal()">×</button>
          </div>
          <div class="modal-body" style="padding:16px 20px">
            <input type="hidden" id="bpSoReceiptModalSoId">
            <div id="bpSoReceiptModalMeta" class="notice" style="background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;line-height:1.6"></div>
            <div id="bpSoReceiptModalExistingList" style="margin:12px 0"></div>
            <div class="field" style="margin-top:14px">
              <label><b>Select Receipt File (PDF or Image) *</b></label>
              <input id="bpSoReceiptModalFileInput" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/*" style="width:100%">
              <div class="hint" style="color:#64748b;font-size:11px;margin-top:4px">Accepts PDF, PNG, JPG, JPEG, WEBP. Maximum 15 MB.</div>
            </div>
            <div class="field" style="margin-top:12px">
              <label><b>Payment / Transfer Reference Note</b></label>
              <input id="bpSoReceiptModalNote" placeholder="e.g. Bank Transfer Ref 88291, Cheque #4928" style="width:100%">
            </div>
            <div id="bpSoReceiptModalStatus" style="margin-top:10px;font-size:12px"></div>
            <div class="actions" style="margin-top:16px;display:flex;justify-content:flex-end;gap:10px">
              <button type="button" class="btn ghost" onclick="bpSoCloseAttachReceiptModal()">Cancel</button>
              <button type="button" class="btn green" id="bpSoReceiptModalUploadBtn" onclick="bpSoConfirmUploadReceiptModal()">Upload & Save Receipt</button>
            </div>
          </div>
        </div>
      </div>
    `);
  }

  window.bpSoOpenAttachReceiptModal=function(soId){
    bpSoEnsureAttachReceiptModal();
    const so=(state.salesOrders||[]).find(x=>x.id===soId);
    if(!so)return toast('Sales order not found');

    document.getElementById('bpSoReceiptModalSoId').value=soId;
    document.getElementById('bpSoReceiptModalFileInput').value='';
    document.getElementById('bpSoReceiptModalNote').value='';
    document.getElementById('bpSoReceiptModalStatus').innerHTML='';

    const meta=document.getElementById('bpSoReceiptModalMeta');
    meta.innerHTML=`<b>Sales Order: ${esc(so.soNo||so.id)}</b> • Customer: <b>${esc(so.customerName||'')}</b><br>Total: <b>LKR ${money(so.total||0)}</b> • Date: ${esc(so.date||'')}`;

    bpSoRenderReceiptModalExistingList(so);
    document.getElementById('bpSoAttachReceiptModal')?.classList.add('show');
  };

  function bpSoRenderReceiptModalExistingList(so){
    const listEl=document.getElementById('bpSoReceiptModalExistingList');
    if(!listEl)return;
    const list=so.receiptAttachments?.length?so.receiptAttachments:(so.receiptAttachment?[so.receiptAttachment]:[]);
    if(!list.length){
      listEl.innerHTML='<div style="font-size:12px;color:#64748b;padding:6px 0">No receipts attached yet.</div>';
      return;
    }
    listEl.innerHTML=`
      <div style="font-weight:700;font-size:12px;margin-bottom:6px;color:#334155">Attached Receipts (${list.length}):</div>
      <div style="display:flex;flex-direction:column;gap:6px">
        ${list.map((r,idx)=>`
          <div style="display:flex;justify-content:space-between;align-items:center;background:#f8fafc;border:1px solid #e2e8f0;padding:8px 12px;border-radius:8px">
            <div>
              <b>💳 ${esc(r.fileName||'Receipt')}</b>
              ${r.note?`<div style="font-size:11px;color:#64748b">Note: ${esc(r.note)}</div>`:''}
              <div style="font-size:10px;color:#94a3b8">Uploaded by ${esc(r.uploadedBy||'')} • ${r.uploadedAt?(new Date(r.uploadedAt)).toLocaleDateString():''}</div>
            </div>
            <div style="display:flex;gap:6px">
              <button class="btn ghost sm" type="button" onclick="bpSoViewReceiptAttachment('${so.id}',${idx})">View</button>
              ${currentUser?.role==='admin'?`<button class="btn red sm" type="button" onclick="bpSoDeleteReceipt('${so.id}','${r.id||idx}')">×</button>`:''}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  window.bpSoCloseAttachReceiptModal=function(){
    document.getElementById('bpSoAttachReceiptModal')?.classList.remove('show');
  };

  window.bpSoConfirmUploadReceiptModal=async function(){
    const soId=document.getElementById('bpSoReceiptModalSoId')?.value;
    const so=(state.salesOrders||[]).find(x=>x.id===soId);
    if(!so)return toast('Sales order not found');

    const fileInput=document.getElementById('bpSoReceiptModalFileInput');
    const file=fileInput?.files?.[0];
    if(!file)return toast('Please select a receipt file to upload');

    const note=document.getElementById('bpSoReceiptModalNote')?.value.trim()||'';
    const statusEl=document.getElementById('bpSoReceiptModalStatus');
    const btn=document.getElementById('bpSoReceiptModalUploadBtn');

    try{
      btn.disabled=true;
      if(statusEl)statusEl.innerHTML='<span style="color:#0284c7">Uploading receipt to Supabase...</span>';

      const receiptObj=await uploadSOReceiptFileV20261117(soId,file,note);

      so.receiptAttachments=so.receiptAttachments||[];
      so.receiptAttachments.push(receiptObj);
      so.receiptAttachment=receiptObj;

      so.history=so.history||[];
      so.history.push({
        action:'Payment Receipt Attached',
        by:currentUser?.display||currentUser?.username||'User',
        username:currentUser?.username||'user',
        at:new Date().toISOString(),
        note:`Receipt: ${receiptObj.fileName}${note?` (${note})`:''}`
      });

      audit('SALES_ORDER_PAYMENT_RECEIPT',`${so.soNo} • ${receiptObj.fileName}`);
      saveState();

      if(statusEl)statusEl.innerHTML='<span style="color:#16a34a">✓ Receipt uploaded and linked successfully!</span>';
      toast(`Receipt attached to ${so.soNo}`);
      bpSoRenderReceiptModalExistingList(so);
      fileInput.value='';
      document.getElementById('bpSoReceiptModalNote').value='';

      renderSoListV1030();
      setTimeout(()=>{
        bpSoCloseAttachReceiptModal();
      },900);
    }catch(err){
      if(statusEl)statusEl.innerHTML=`<span style="color:#dc2626">Upload error: ${esc(err?.message||'Failed')}</span>`;
      toast(err?.message||'Upload failed');
    }finally{
      btn.disabled=false;
    }
  };

  window.bpSoDeleteReceipt=function(soId,receiptId){
    if(currentUser?.role!=='admin')return toast('Admin approval required to delete receipts');
    if(!confirm('Delete this payment receipt attachment?'))return;
    const so=(state.salesOrders||[]).find(x=>x.id===soId);
    if(!so)return;

    so.receiptAttachments=(so.receiptAttachments||[]).filter((r,idx)=>r.id!==receiptId && String(idx)!==String(receiptId));
    so.receiptAttachment=so.receiptAttachments[0]||null;
    saveState();
    bpSoRenderReceiptModalExistingList(so);
    renderSoListV1030();
    toast('Receipt removed');
  };

  function renderSoListV1030() {
    renderMySalesOrdersV1030();
    try { renderSalesOrders91?.(); } catch(_) {}
  }

  window.bpSoDownloadReceiptAttachment = async function(soId, receiptIndex = 0) {
    const so = (state.salesOrders || []).find(x => x.id === soId);
    if (!so) return toast('Sales Order not found');
    const list = so.receiptAttachments?.length ? so.receiptAttachments : (so.receiptAttachment ? [so.receiptAttachment] : []);
    const asset = list[receiptIndex] || list[0];
    if (!asset?.path) return toast('No payment receipt attached');

    try {
      const url = `${SO_PO_PROJECT_URL_V1032}/storage/v1/object/${asset.bucket || SO_RECEIPT_BUCKET_V20261117}/${soPOEncodedPathV1032(asset.path)}`;
      const response = await fetch(url, { headers: soPOHeadersV1032() });
      if (!response.ok) throw new Error(`Receipt fetch failed (${response.status})`);
      const blob = await response.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = asset.fileName || `${so.soNo || 'SO'}_Receipt.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('Receipt downloaded');
    } catch(err) {
      toast(err?.message || 'Receipt could not be downloaded');
    }
  };

  /* Quick Courier Delivery Charge & Tracking Modal (Ordexa & Mobile App Sync) */
  window.spgsOpenEditCourierModal = function(soId) {
    const so = (state.salesOrders || []).find(x => x.id === soId);
    if (!so) return toast('Sales Order not found');

    let modal = $('spgsCourierFeeModal');
    if (!modal) {
      document.body.insertAdjacentHTML('beforeend', `
        <div id="spgsCourierFeeModal" class="modal">
          <div class="modal-card" style="width:min(580px,96vw)">
            <div class="modal-head" style="background:#f0f9ff;border-bottom:1px solid #bae6fd">
              <div style="display:flex;align-items:center;gap:10px">
                <span style="font-size:24px">🚚</span>
                <div>
                  <b id="spgsCourierModalTitle" style="color:#0369a1;font-size:16px">Set Courier Delivery Fee & Tracking</b>
                  <div id="spgsCourierModalMeta" class="small" style="color:#0284c7"></div>
                </div>
              </div>
              <button class="closex" type="button" onclick="closeModal('spgsCourierFeeModal')">×</button>
            </div>
            <div id="spgsCourierModalBody" class="modal-body" style="padding:20px"></div>
          </div>
        </div>
      `);
      modal = $('spgsCourierFeeModal');
    }

    const itemsTotal = Number(so.total || 0);
    const curCharge = Number(so.courierCharge || 0);
    const curName = so.courierName || 'Domex Courier';
    const curTrk = so.courierTrackingNo || so.trackingNo || '';

    $('spgsCourierModalTitle').textContent = `Courier Fee & Tracking — ${so.soNo}`;
    $('spgsCourierModalMeta').textContent = `Customer: ${so.customerName || 'N/A'} • Placed: ${so.date || ''}`;

    $('spgsCourierModalBody').innerHTML = `
      <form onsubmit="event.preventDefault(); spgsSaveCourierModal('${so.id}')">
        <datalist id="spgsCourierDatalist">
          <option value="Domex Courier">
          <option value="Pronto Lanka">
          <option value="Koombiyo Delivery">
          <option value="Certis Lanka">
          <option value="Fardar Express">
          <option value="PickMe Flash">
          <option value="Prompt Xpress">
          <option value="Direct Delivery">
        </datalist>

        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center">
          <div>
            <div style="font-size:12px;color:#64748b;text-transform:uppercase;font-weight:700">Order Items Subtotal</div>
            <div style="font-size:16px;font-weight:700;color:#0f172a">LKR ${money(itemsTotal)}</div>
          </div>
          <div style="text-align:right">
            <div style="font-size:12px;color:#64748b;text-transform:uppercase;font-weight:700">Total Items</div>
            <div style="font-size:14px;font-weight:600;color:#475569">${(so.lines || []).length} item line(s)</div>
          </div>
        </div>

        <div class="grid" style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px">
          <div class="field" style="grid-column:span 2">
            <label style="font-weight:600;font-size:13px;color:#334155;display:block;margin-bottom:4px">Courier Service Provider</label>
            <input id="spgsCourierInputName" list="spgsCourierDatalist" value="${esc(curName)}" placeholder="e.g. Domex Courier" style="width:100%;padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px">
          </div>
          <div class="field">
            <label style="font-weight:600;font-size:13px;color:#334155;display:block;margin-bottom:4px">Courier Delivery Fee (LKR)</label>
            <input id="spgsCourierInputCharge" type="number" min="0" step="1" value="${curCharge}" placeholder="0" oninput="spgsCalcCourierModalTotal(${itemsTotal})" style="width:100%;padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px;font-weight:700;color:#0369a1">
          </div>
          <div class="field">
            <label style="font-weight:600;font-size:13px;color:#334155;display:block;margin-bottom:4px">Tracking Number / Waybill</label>
            <input id="spgsCourierInputTracking" value="${esc(curTrk)}" placeholder="e.g. LK-DM-DEX-032681067" style="width:100%;padding:8px 12px;border:1px solid #cbd5e1;border-radius:8px">
          </div>
        </div>

        <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:12px;margin-bottom:18px">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#166534;margin-bottom:4px">
            <span>Items Subtotal:</span>
            <span>LKR ${money(itemsTotal)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#0284c7;margin-bottom:6px">
            <span>+ Courier Delivery Fee:</span>
            <span id="spgsCourierPreviewFee">LKR ${money(curCharge)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px dashed #86efac;padding-top:6px;font-size:16px;font-weight:800;color:#14532d">
            <span>Grand Total To Pay:</span>
            <span id="spgsCourierPreviewGrandTotal">LKR ${money(itemsTotal + curCharge)}</span>
          </div>
        </div>

        <div style="display:flex;justify-content:flex-end;gap:10px">
          <button class="btn ghost" type="button" onclick="closeModal('spgsCourierFeeModal')">Cancel</button>
          <button class="btn primary" type="submit" style="background:#0284c7;border-color:#0284c7;color:#fff">💾 Save Courier Charge</button>
        </div>
      </form>
    `;

    modal.classList.add('show');
  };

  window.spgsCalcCourierModalTotal = function(itemsTotal) {
    const feeInput = $('spgsCourierInputCharge');
    const fee = Math.max(0, Number(feeInput?.value || 0));
    if ($('spgsCourierPreviewFee')) $('spgsCourierPreviewFee').textContent = `LKR ${money(fee)}`;
    if ($('spgsCourierPreviewGrandTotal')) $('spgsCourierPreviewGrandTotal').textContent = `LKR ${money(itemsTotal + fee)}`;
  };

  window.spgsSaveCourierModal = function(soId) {
    const so = (state.salesOrders || []).find(x => x.id === soId);
    if (!so) return toast('Sales Order not found');

    const name = String($('spgsCourierInputName')?.value || '').trim();
    const charge = Math.max(0, Number($('spgsCourierInputCharge')?.value || 0));
    const trk = String($('spgsCourierInputTracking')?.value || '').trim();

    so.courierCharge = charge;
    so.courierName = name;
    so.courierTrackingNo = trk;
    if (trk) so.trackingNo = trk;
    so.updatedAt = new Date().toISOString();

    so.history = so.history || [];
    so.history.push({
      action: `Courier delivery charge set: LKR ${money(charge)} (${name || 'Courier'}${trk ? ' • ' + trk : ''})`,
      by: currentUser?.display || currentUser?.username || 'Staff',
      username: currentUser?.username || 'staff',
      at: so.updatedAt
    });

    saveState();
    if (typeof window.spgsCloudSaveNow === 'function') {
      window.spgsCloudSaveNow();
    }

    closeModal('spgsCourierFeeModal');
    renderMySalesOrdersV1030();
    try { renderSalesOrders91?.(); } catch(_) {}
    if ($('bpSoViewModalV1030')?.classList.contains('show')) {
      bpSoViewOrderV1030(so.id);
    }

    toast(`Courier fee (LKR ${money(charge)}) updated for ${so.soNo}!`);
  };

  window.bpSoPOFileChangedV1032=function(input){
    const file=input?.files?.[0]||null;

    if(!file){
      soPOFilePendingV1032=null;
      renderPendingSOPOV1032();
      return;
    }

    try{
      validateSOPOFileV1032(file);
      soPOFilePendingV1032=file;
      renderPendingSOPOV1032();
    }catch(err){
      input.value='';
      soPOFilePendingV1032=null;
      renderPendingSOPOV1032();
      toast(err?.message||'Invalid PO file');
    }
  };

  window.bpSoViewPendingPOV1032=function(){
    const file=soPOFilePendingV1032;
    if(!file)return toast('No PO file selected');

    const url=URL.createObjectURL(file);
    const ext=soPOExtV1032(file);

    if(['pdf','jpg','jpeg','png','webp'].includes(ext)){
      window.open(url,'_blank','noopener');
      setTimeout(()=>URL.revokeObjectURL(url),10*60*1000);
    }else{
      const a=document.createElement('a');
      a.href=url;
      a.download=file.name||'customer_po_file';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(url),5000);
    }
  };

  window.bpSoRemovePendingPOV1032=function(){
    soPOFilePendingV1032=null;

    if($('bpSoPOFileV1032')){
      $('bpSoPOFileV1032').value='';
    }

    renderPendingSOPOV1032();
  };

  window.bpSoViewPOAttachmentV1032=async function(soId){
    const so=(state.salesOrders||[]).find(x=>x.id===soId);
    if(!so)return;

    const canViewPO = currentUser?.role==='admin' ||
      currentUser?.role==='manager' ||
      so.ownerUser===currentUser?.username ||
      (typeof hasPerm==='function' && (hasPerm('products_view')||hasPerm('products_view_jobs')||hasPerm('production_control_view')||hasPerm('delivery_orders_view')));
    if(!canViewPO){
      return toast('This PO attachment is not available to this user');
    }

    const asset=so.poAttachment;
    if(!asset)return toast('No PO attachment saved for this Sales Order');

    const popup=window.open('about:blank','_blank');

    try{
      const blob=await fetchSOPOBlobV1032(asset);
      const url=URL.createObjectURL(blob);
      const ext=String(asset.fileName||'').split('.').pop().toLowerCase();

      if(['pdf','jpg','jpeg','png','webp'].includes(ext)){
        if(popup){
          popup.location=url;
        }else{
          window.open(url,'_blank','noopener');
        }

        setTimeout(()=>URL.revokeObjectURL(url),10*60*1000);
      }else{
        if(popup)popup.close();

        const a=document.createElement('a');
        a.href=url;
        a.download=asset.fileName||'customer_po_file';
        a.click();

        setTimeout(()=>URL.revokeObjectURL(url),5000);
      }
    }catch(err){
      if(popup)popup.close();
      console.error(err);
      toast(err?.message||'Could not open PO attachment');
    }
  };

  /* -------------------------------------------------------
     Multiple delivery customers + item allocation
     ------------------------------------------------------- */
  window.bpSoBottomSeparateV2026=function(){
    ensureDeliveryBaseV1030();
    if(!soDeliveries[0]?.recipientChoice){bpSoAddSeparateCustomerV1030(0);return;}
    bpSoAddDeliveryV1030();
  };

  window.bpSoAddDeliveryV1030=function(){
    const c=selectedSOCustomerV1030();
    if(!c)return toast('Select an eligible customer first');

    ensureDeliveryBaseV1030();
    soDeliveries.push(newDeliveryV1030(null,false));
    rebalanceAllocationsV1030();
    renderSODeliveriesV1030();

    setTimeout(()=>{
      const list=$('bpSoDeliveriesV1030');
      list?.lastElementChild?.scrollIntoView({behavior:'smooth',block:'nearest'});
    },20);
  };

  window.bpSoRemoveDeliveryV1030=function(index){
    index=Number(index);
    if(index<=0 || index>=soDeliveries.length)return;

    soDeliveries.splice(index,1);
    rebalanceAllocationsV1030();
    renderSODeliveriesV1030();
  };

  window.bpSoUpdateDeliveryV1030=function(index,field,value){
    const d=soDeliveries[Number(index)];
    if(!d)return;
    if(!['name','line1','line2','contact1','contact2'].includes(field))return;
    d[field]=String(value??'');
  };

  window.bpSoUpdateDeliveryNameV1030=function(index,value){
    const d=soDeliveries[Number(index)];
    if(!d)return;
    d.name=String(value??'');
    // Check if matches an existing customer in state.customers
    const match=(state.customers||[]).find(c=>c.name && c.name.trim().toLowerCase()===d.name.trim().toLowerCase());
    if(match){
      const p=customerAddressPartsV1030(match);
      if(p.line1)d.line1=p.line1;
      if(p.line2)d.line2=p.line2;
      if(match.phone)d.contact1=match.phone;
      renderSODeliveriesV1030();
      toast(`Auto-filled details from Customer Master for "${match.name}"`);
    }
  };

  window.bpSoUseMyDetailsV1030=function(di=0){
    const c=selectedSOCustomerV1030();
    if(!c)return toast('Select an eligible ordering customer first');
    ensureDeliveryBaseV1030();
    const d=soDeliveries[Number(di)||0];
    if(!d)return;
    const p=customerAddressPartsV1030(c);
    d.name=c.name||'';
    d.line1=p.line1||'';
    d.line2=p.line2||'';
    d.contact1=c.phone||'';
    d.contact2='';
    if(Number(di)===0){d.recipientChoice='mine';soPrimaryChoiceV1150='mine';}
    renderSODeliveriesV1030();
    toast(`Ordering customer details applied to Delivery Customer ${Number(di)+1}`);
  };

  window.bpSoAddSeparateCustomerV1030=function(di=0){
    ensureDeliveryBaseV1030();
    const index=Number(di)||0;
    const d=soDeliveries[index];
    if(!d)return;
    if(index===0){
      // Explicitly choose a nominated customer rather than defaulting to the ordering customer.
      if(d.recipientChoice!=='separate'){
        d.name='';d.line1='';d.line2='';d.contact1='';d.contact2='';
      }
      d.recipientChoice='separate';
      soPrimaryChoiceV1150='separate';
      renderSODeliveriesV1030();
      const input=document.querySelector('.bp-so-del-name-input[data-di="0"]');
      input?.focus();
      toast('Enter the separate recipient details for Delivery Customer 1');
      return;
    }
    bpSoAddDeliveryV1030();
  };

  window.bpSoClearDeliveryDetailsV1030=function(di=0){
    const d=soDeliveries[Number(di)||0];
    if(!d)return;
    d.name='';
    d.line1='';
    d.line2='';
    d.contact1='';
    d.contact2='';
    if(Number(di)===0){d.recipientChoice='';soPrimaryChoiceV1150='';}
    renderSODeliveriesV1030();
    toast(`Delivery Customer ${Number(di)+1} details cleared`);
  };

  window.bpSoSetAllocationV1030=function(index,encodedKey,value){
    index=Number(index);
    if(index<=0 || index>=soDeliveries.length)return;

    const key=decodeURIComponent(encodedKey);
    const line=lineByKeyV1030(key);
    if(!line)return;

    let desired=Math.max(0,Number(value||0));

    const usedByOtherExtras=soDeliveries
      .slice(1)
      .filter((_,i)=>i+1!==index)
      .reduce((s,d)=>s+Number(d.allocations?.[key]||0),0);

    const max=Math.max(0,Number(line.qty||0)-usedByOtherExtras);
    desired=Math.min(desired,max);

    soDeliveries[index].allocations[key]=desired;

    rebalanceAllocationsV1030();
    renderSODeliveriesV1030();
  };

  function renderSODeliveriesV1030(){
    const box=$('bpSoDeliveriesV1030');
    if(!box)return;

    const c=selectedSOCustomerV1030();

    if(!c){
      box.innerHTML='<div class="empty">Select an eligible ordering customer.</div>';
      return;
    }

    ensureDeliveryBaseV1030();
    rebalanceAllocationsV1030();

    const customerOptionsHtml = (state.customers||[])
      .filter(x=>x && x.name)
      .map(x=>`<option value="${esc(x.name)}">${esc(x.phone?`${x.name} (${x.phone})`:x.name)}</option>`)
      .join('');

    box.innerHTML=
      `<datalist id="soCustomerOptionsListV1030">${customerOptionsHtml}</datalist>` +
      soDeliveries.map((d,di)=>{
        const total=
          deliveryAllocatedV1030(d);

        const isPrimary=
          di===0;

        return `
          <div class="bp-so-delivery-card-v1030">

            <div class="bp-so-delivery-title-v1030">
              <div>
                <b>
                  Delivery Customer ${di+1}
                  ${isPrimary?' • Primary / Balance Customer':' • Separate Customer'}
                </b>

              </div>

              <div class="bp-so-del-actions-v1030" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                ${isPrimary ? '' : `<button class="btn red sm" type="button" onclick="bpSoRemoveDeliveryV1030(${di})">Remove Customer</button>`}
              </div>
            </div>

            <div class="bp-delivery-grid">
              <div class="field full">
                <label>
                  Delivery Customer / Company Name
                  <span class="required-dot">*</span>
                </label>

                <input
                  class="bp-so-del-name-input"
                  data-di="${di}"
                  list="soCustomerOptionsListV1030"
                  value="${esc(d.name||'')}"
                  placeholder="${isPrimary ? 'Choose \"+ Add my details\" or type customer name' : 'Enter separate customer / company name'}"
                  oninput="bpSoUpdateDeliveryNameV1030(${di},this.value)"
                >
              </div>

              <div class="field">
                <label>
                  Address Line 1
                  <span class="required-dot">*</span>
                </label>

                <input
                  value="${esc(d.line1||'')}"
                  oninput="bpSoUpdateDeliveryV1030(${di},'line1',this.value)"
                >
              </div>

              <div class="field">
                <label>
                  Address Line 2
                  <span class="required-dot">*</span>
                </label>

                <input
                  value="${esc(d.line2||'')}"
                  oninput="bpSoUpdateDeliveryV1030(${di},'line2',this.value)"
                >
              </div>

              <div class="field">
                <label>
                  Customer Contact Number
                  <span class="required-dot">*</span>
                </label>

                <input
                  type="tel"
                  value="${esc(d.contact1||'')}"
                  oninput="bpSoUpdateDeliveryV1030(${di},'contact1',this.value)"
                >
              </div>

              <div class="field">
                <label>
                  Second Contact Number
                  <span class="hint">(Optional)</span>
                </label>

                <input
                  type="tel"
                  value="${esc(d.contact2||'')}"
                  oninput="bpSoUpdateDeliveryV1030(${di},'contact2',this.value)"
                >
              </div>
            </div>

            <div class="bp-so-allocation-head-v1030">
              <b>
                Items for Delivery Customer ${di+1}
              </b>

              <span>
                Total allocated quantity: ${money(total)}
              </span>
            </div>

            <div class="bp-so-allocation-list-v1030">
              ${
                soCart.length
                  ? soCart.map(line=>{
                      const qty=
                        Number(
                          d.allocations?.[
                            line.cartKey
                          ]||0
                        );

                      const encoded=
                        encodeURIComponent(
                          line.cartKey
                        );

                      const otherExtra=
                        soDeliveries
                          .slice(1)
                          .filter(
                            (_,i)=>i+1!==di
                          )
                          .reduce(
                            (s,x)=>
                              s+
                              Number(
                                x.allocations?.[
                                  line.cartKey
                                ]||0
                              ),
                            0
                          );

                      const max=
                        Math.max(
                          0,
                          Number(line.qty||0)-
                          otherExtra
                        );

                      return `
                        <div class="bp-so-allocation-row-v1030">
                          <div>
                            <b>
                              ${
                                esc(
                                  [
                                    line.desc,
                                    line.size,
                                    line.material
                                  ]
                                  .filter(Boolean)
                                  .join(' • ')
                                )
                              }
                            </b>

                            <span>
                              Ordered
                              ${money(line.qty)}
                              ${esc(line.unit)}
                              ${
                                isPrimary
                                  ? ' • receives remaining balance automatically'
                                  : ''
                              }
                            </span>
                          </div>

                          <div class="field">
                            <label>
                              Qty for Customer ${di+1}
                            </label>

                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              ${isPrimary?'readonly':''}
                              ${!isPrimary?`max="${max}"`:''}
                              value="${qty}"
                              ${
                                !isPrimary
                                  ? `onchange="bpSoSetAllocationV1030(${di},'${encoded}',this.value)"`
                                  : ''
                              }
                            >
                          </div>
                        </div>
                      `;
                    }).join('')
                  : `
                      <div class="empty">
                        Add Sales Order items first.
                      </div>
                    `
              }
            </div>
          </div>
        `;
      }).join('');
  }

  /* -------------------------------------------------------
     Sales Order submit → existing state.salesOrders +
     existing Order Fulfilment architecture.
     ------------------------------------------------------- */
  function nextSONoV1030(){
    const prefix=`SC/SO/${today().replaceAll('-','')}/`;
    const used=new Set((state.salesOrders||[]).map(x=>x.soNo));
    let n=Math.max(1,(state.salesOrders||[]).length+1);

    while(used.has(prefix+String(n).padStart(3,'0')))n++;

    return prefix+String(n).padStart(3,'0');
  }

  function nextOFNoV1030(){
    const prefix=`SC/OF/${today().slice(0,4)}/`;
    const used=new Set((state.dealerFulfilments||[]).map(x=>x.planNo));
    let n=Math.max(1,(state.dealerFulfilments||[]).length+1);

    while(used.has(prefix+String(n).padStart(4,'0')))n++;

    return prefix+String(n).padStart(4,'0');
  }

  function validateSOAllocationsV1030(){
    if(!soDeliveries[0]?.recipientChoice)return 'Select + Add My Details or + Add Separate Customer for Delivery Customer 1 before submitting.';
    if(!soCart.length)return 'Add at least one repeat-order item.';

    for(const line of soCart){
      const allocated=soDeliveries.reduce(
        (s,d)=>s+Number(d.allocations?.[line.cartKey]||0),
        0
      );

      if(Math.abs(allocated-Number(line.qty||0))>0.001){
        return `${[line.desc,line.size].filter(Boolean).join(' ')} is not fully allocated. Ordered ${money(line.qty)}, allocated ${money(allocated)}.`;
      }
    }

    for(let i=0;i<soDeliveries.length;i++){
      const d=soDeliveries[i];
      const total=deliveryAllocatedV1030(d);
      if(!(total>0))continue;

      if(!String(d.name||'').trim())return `Delivery Customer ${i+1}: Customer / Company Name is required. Choose '+ Add my details' or enter customer name.`;
      if(!String(d.line1||'').trim())return `Delivery Customer ${i+1}: Address Line 1 is required.`;
      if(!String(d.line2||'').trim())return `Delivery Customer ${i+1}: Address Line 2 is required.`;
      if(!String(d.contact1||'').trim())return `Delivery Customer ${i+1}: Contact Number is required.`;
    }

    return '';
  }

  function createPortalFulfilmentV1030(so){
    const plan={
      id:uid('df'),
      planNo:nextOFNoV1030(),
      piId:'',
      piSerial:so.soNo,
      sourceType:'SO',
      sourceSOId:so.id,
      sourceSerial:so.soNo,
      dealerId:so.customerId,
      dealerName:so.customerName,
      dealerPhone:so.customerPhone,
      poRef:so.customerRef||'',
      poAttachment:so.poAttachment||null,
      invoiceAttachment:so.invoiceAttachment||null,
      method:so.method,
      instructions:so.note||'',
      ownerUser:so.ownerUser,
      ownerDisplay:so.ownerDisplay,
      lines:so.lines.map(l=>({
        desc:l.desc,
        size:l.size,
        material:l.material,
        layout:l.layout,
        pcs:l.pcs,
        qty:l.qty,
        unit:l.unit
      })),
      consignments:[],
      createdAt:new Date().toISOString(),
      createdBy:currentUser?.display||currentUser?.username||'',
      erpSONo:so.erpSONo||''
    };

    so.deliveries.forEach((d,di)=>{
      const allocations=(d.allocations||[])
        .map(a=>({
          lineIndex:Number(a.lineIndex),
          qty:Number(a.qty||0)
        }))
        .filter(a=>a.qty>0);

      if(!allocations.length)return;

      plan.consignments.push({
        id:uid('con'),
        consignmentNo:`${plan.planNo}/S${String(plan.consignments.length+1).padStart(2,'0')}`,
        recipient:d.name,
        phone:d.contact1,
        phone2:d.contact2||'',
        address:[d.line1,d.line2].filter(Boolean).join(', '),
        map:'',
        payer:'Customer',
        charge:0,
        blind:false,
        allocations,
        status:'Awaiting Instructions',
        courier:'',
        tracking:'',
        dispatchDate:'',
        expectedDate:'',
        deliveredDate:'',
        receiver:'',
        deliveredQty:0,
        note:so.note||'',
        proof:null,
        packageImages:[],
        history:[],
        updatedAt:new Date().toISOString(),
        updatedBy:currentUser?.display||currentUser?.username||''
      });
    });

    state.dealerFulfilments=state.dealerFulfilments||[];
    state.dealerFulfilments.unshift(plan);

    return plan;
  }

  window.bpSoSubmitV1030=async function(){
    const customer=selectedSOCustomerV1030();
    if(!customer)return toast('Select an eligible customer');

    rebalanceAllocationsV1030();

    const error=validateSOAllocationsV1030();
    const warn=$('bpSoValidationV1030');

    if(error){
      if(warn){
        warn.innerHTML=`<div class="bp-so-validation-error-v1030">${esc(error)}</div>`;
      }
      return toast(error);
    }

    if(warn)warn.innerHTML='';

    const validPIIds=new Set(
      convertedPISourcesV1030()
        .filter(pi=>pi.customerId===customer.id)
        .map(pi=>pi.id)
    );

    if(soCart.some(l=>!validPIIds.has(l.sourcePIId))){
      return toast('An approved PI source is no longer available. Refresh the Sales Order and try again.');
    }

    const submitBtn=$('bpSoSubmitBtnV1032');
    const submitText=submitBtn?.textContent||'Submit Sales Order';

    if(submitBtn){
      submitBtn.disabled=true;
      submitBtn.textContent=(soPOFilePendingV1032||soInvoiceFilePendingV20261104)
        ? 'Uploading attachments & saving...'
        : 'Saving Sales Order...';
    }

    try{
      const sourcePIIds=[
        ...new Set(
          soCart.map(l=>l.sourcePIId)
        )
      ];

      const sourcePISerials=[
        ...new Set(
          soCart
            .map(l=>l.sourcePISerial)
            .filter(Boolean)
        )
      ];

      const activeDeliveries=
        soDeliveries
          .map((d,di)=>{
            const allocations=
              soCart
                .map((line,lineIndex)=>({
                  lineKey:line.cartKey,
                  lineIndex,
                  qty:Number(
                    d.allocations?.[
                      line.cartKey
                    ]||0
                  )
                }))
                .filter(a=>a.qty>0);

            return {
              id:d.id,
              sequence:di+1,
              primary:di===0,
              name:String(d.name||'').trim(),
              line1:String(d.line1||'').trim(),
              line2:String(d.line2||'').trim(),
              contact1:String(d.contact1||'').trim(),
              contact2:String(d.contact2||'').trim(),
              allocations
            };
          })
          .filter(d=>d.allocations.length);

      const first=activeDeliveries[0];
      const now=new Date().toISOString();
      const soId=uid('so');

      let poAttachment=null;

      if(soPOFilePendingV1032){
        if($('bpSoPOFileStatusV1032')){
          $('bpSoPOFileStatusV1032').textContent=
            'Uploading PO / order file to Supabase...';
          $('bpSoPOFileStatusV1032').className=
            'bp-so-po-file-status-v1032 uploading';
        }

        poAttachment=
          await uploadSOPOFileV1032(
            soId,
            soPOFilePendingV1032
          );
      }

      let invoiceAttachment=null;
      if(soInvoiceFilePendingV20261104){
        const invoiceStatus=$('bpSoInvoiceFileStatusV20261104');
        if(invoiceStatus){invoiceStatus.textContent='Uploading invoice PDF...';invoiceStatus.className='bp-so-po-file-status-v1032 uploading';}
        invoiceAttachment=await uploadSOInvoiceV20261104(soId,soInvoiceFilePendingV20261104);
      }

      let receiptAttachment=null;
      if(soReceiptFilePendingV20261117){
        const receiptStatus=$('bpSoReceiptFileStatusV20261117');
        if(receiptStatus){
          receiptStatus.textContent='Uploading payment receipt...';
          receiptStatus.className='bp-so-po-file-status-v1032 uploading';
        }
        receiptAttachment=await uploadSOReceiptFileV20261117(soId,soReceiptFilePendingV20261117);
      }

      const so={
        id:soId,
        soNo:nextSONoV1030(),
        date:$('bpSoDateV1030')?.value||today(),
        needDate:$('bpSoNeedDateV1030')?.value||'',
        customerRef:$('bpSoRefV1030')?.value.trim()||'',
        poAttachment,
        invoiceAttachment,
        receiptAttachment,
        receiptAttachments:receiptAttachment?[receiptAttachment]:[],

        customerId:customer.id,
        customerName:customer.name,
        customerPhone:customer.phone||'',

        sourcePIId:sourcePIIds[0]||'',
        sourcePISerial:
          sourcePISerials.length===1
            ? sourcePISerials[0]
            : `${sourcePISerials.length} Approved PIs`,
        sourcePIIds,
        sourcePISerials,

        method:
          activeDeliveries.length>1
            ? MIXED
            : DIRECT,

        shipTo:{
          name:first?.name||customer.name,
          phone:first?.contact1||customer.phone||'',
          phone2:first?.contact2||'',
          address:
            [first?.line1,first?.line2]
              .filter(Boolean)
              .join(', '),
          map:''
        },

        deliveries:activeDeliveries,

        note:
          $('bpSoNoteV1030')
            ?.value
            .trim()
          ||'',

        lines:
          soCart.map(l=>({
            kind:l.kind||'label',
            itemId:l.itemId||'',
            desc:l.desc||'ELP',
            size:l.size||'',
            material:l.material||'',
            layout:l.layout||'',
            pcs:l.pcs||'',
            unit:l.unit||'Rolls',
            qty:Number(l.qty||0),
            price:Number(l.price||0),
            priceTier:l.priceTier||'Approved PI Price',
            use:true,
            sourcePIId:l.sourcePIId,
            sourcePISerial:l.sourcePISerial,
            sourceQuoteId:l.sourceQuoteId||'',
            sourceQuoteSerial:l.sourceQuoteSerial||''
          })),

        total:orderTotalV1030(),

        ownerUser:
          currentUser?.username||'',

        ownerDisplay:
          currentUser?.display||
          currentUser?.username||
          '',

        portalSource:'Approved Prices',
        portalSalesOrder:true,

        erpStatus:'Pending ERP Sync',
        erpSONo:'',
        erpMessage:'',

        createdAt:now,
        updatedAt:now,

        history:[
          {
            action:'Created from Approved Prices Portal',
            by:
              currentUser?.display||
              currentUser?.username||
              '',
            username:
              currentUser?.username||
              '',
            at:now
          }
        ]
      };

      state.salesOrders=
        state.salesOrders||[];

      state.salesOrders.unshift(so);

      const plan=
        createPortalFulfilmentV1030(so);

      so.fulfilmentPlanId=plan.id;

      audit(
        'CREATE_PORTAL_SALES_ORDER',
        `${so.soNo} • ${so.customerName} • ${so.lines.length} item(s) • ${activeDeliveries.length} delivery customer(s)`
      );

      if(invoiceAttachment){
        audit('SALES_ORDER_INVOICE_ATTACHMENT',`${so.soNo} • ${invoiceAttachment.fileName}`);
      }
      if(poAttachment){
        audit(
          'SALES_ORDER_PO_ATTACHMENT',
          `${so.soNo} • ${poAttachment.fileName}`
        );
      }
      if(receiptAttachment){
        audit('SALES_ORDER_PAYMENT_RECEIPT',`${so.soNo} • ${receiptAttachment.fileName}`);
      }

      saveState();

      soCart=[];
      soDeliveries=[];
      soPage=1;
      soItemPageV1032=1;
      soPOFilePendingV1032=null;
      soInvoiceFilePendingV20261104=null;
      soReceiptFilePendingV20261117=null;

      [
        'bpSoNeedDateV1030',
        'bpSoRefV1030',
        'bpSoNoteV1030'
      ].forEach(id=>{
        if($(id))$(id).value='';
      });

      if($('bpSoPOFileV1032')){
        $('bpSoPOFileV1032').value='';
      }

      renderPendingSOPOV1032();
      if($('bpSoInvoiceFileV20261104'))$('bpSoInvoiceFileV20261104').value='';
      renderPendingSOInvoiceV20261104();
      if($('bpSoReceiptFileV20261117'))$('bpSoReceiptFileV20261117').value='';
      renderPendingSOReceiptV20261117();

      if($('bpSoDateV1030')){
        $('bpSoDateV1030').value=today();
      }

      ensureDeliveryBaseV1030();
      bpSoRefreshV1030();

      try{
        renderSalesOrders91?.();
      }catch(_){}

      try{
        renderDealerFulfilment?.();
      }catch(_){}

      toast(
        `${so.soNo} submitted and linked to Order Fulfilment`
      );

    }catch(err){
      console.error(
        'Portal Sales Order submit failed',
        err
      );

      if($('bpSoPOFileStatusV1032')&&soPOFilePendingV1032){
        $('bpSoPOFileStatusV1032').textContent=
          `Upload failed: ${err?.message||'Unknown error'}`;
        $('bpSoPOFileStatusV1032').className=
          'bp-so-po-file-status-v1032 error';
      }

      if($('bpSoInvoiceFileStatusV20261104')&&soInvoiceFilePendingV20261104){
        $('bpSoInvoiceFileStatusV20261104').textContent=`Invoice upload/save failed: ${err?.message||'Unknown error'}`;
        $('bpSoInvoiceFileStatusV20261104').className='bp-so-po-file-status-v1032 error';
      }
      toast(
        err?.message||
        'Sales Order could not be submitted'
      );

    }finally{
      if(submitBtn){
        submitBtn.disabled=false;
        submitBtn.textContent=submitText;
      }
    }
  };

  window.bpSoClearV1030=function(){
    if((soCart.length||soPOFilePendingV1032||soInvoiceFilePendingV20261104||soReceiptFilePendingV20261117) && !confirm('Clear the current Sales Order items, attachments and delivery allocations?'))return;

    soCart=[];
    soDeliveries=[];
    soItemPageV1032=1;
    soPOFilePendingV1032=null;
    soInvoiceFilePendingV20261104=null;
    soReceiptFilePendingV20261117=null;

    ['bpSoNeedDateV1030','bpSoRefV1030','bpSoNoteV1030'].forEach(id=>{
      if($(id))$(id).value='';
    });

    if($('bpSoPOFileV1032')){
      $('bpSoPOFileV1032').value='';
    }

    renderPendingSOPOV1032();
    if($('bpSoInvoiceFileV20261104'))$('bpSoInvoiceFileV20261104').value='';
    renderPendingSOInvoiceV20261104();
    if($('bpSoReceiptFileV20261117'))$('bpSoReceiptFileV20261117').value='';
    renderPendingSOReceiptV20261117();
    ensureDeliveryBaseV1030();
    bpSoRefreshV1030();
  };

  /* -------------------------------------------------------
     My Sales Orders pagination + view
     ------------------------------------------------------- */
  function mySalesOrdersV1030(){
    const username=currentUser?.username||'';

    return (state.salesOrders||[])
      .filter(x=>
        currentUser?.role==='admin'
          ? true
          : x.ownerUser===username
      )
      .sort((a,b)=>
        Date.parse(b.updatedAt||b.createdAt||b.date||0) -
        Date.parse(a.updatedAt||a.createdAt||a.date||0)
      );
  }

  function portalSOStatusInfoV1032(so){
    if(so.cancelledAt || so.cancelled_at || ['cancelled','canceled'].includes(String(so.status||so.order_status||'').trim().toLowerCase()))return {label:'CANCELLED',cls:'sc-cancelled-status-v4',plan:null,consignments:[],lastUpdated:Date.parse(so.cancelledAt||so.cancelled_at||so.updatedAt)||0};
    const p=
      (state.dealerFulfilments||[])
        .find(x=>
          x.id===so.fulfilmentPlanId ||
          x.sourceSOId===so.id
        );

    const consignments=p?.consignments||[];
    const statuses=
      consignments
        .map(c=>String(c.status||''))
        .filter(Boolean);

    let label='Order Received';
    let cls='received';

    if(statuses.length && statuses.every(x=>x==='Delivered')){
      label='Delivered';
      cls='delivered';

    }else if(statuses.some(x=>['Delivery Failed','Returned','Cancelled'].includes(x))){
      label='Delivery Issue';
      cls='issue';

    }else if(statuses.some(x=>x==='In Transit')){
      label='In Transit';
      cls='transit';

    }else if(statuses.some(x=>x==='Handed to Courier')){
      label='Handed to Courier';
      cls='transit';

    }else if(statuses.some(x=>x==='Ready for Dispatch')){
      label='Ready for Dispatch';
      cls='ready';

    }else if(statuses.some(x=>x==='Awaiting Instructions')){
      label='Awaiting Instructions';
      cls='awaiting';

    }else if(p && !statuses.length){
      label='Awaiting Fulfilment';
      cls='awaiting';

    }else if(so.erpStatus==='Sync Error'){
      label='ERP Sync Issue';
      cls='issue';
    }

    const updateCandidates=[
      so._spgsUpdatedAt,
      so.updatedAt,
      p?._spgsUpdatedAt,
      p?.updatedAt,
      ...consignments.map(c=>c.updatedAt)
    ]
      .filter(Boolean)
      .map(x=>Date.parse(x)||0);

    const lastUpdated=
      updateCandidates.length
        ? Math.max(...updateCandidates)
        : 0;

    return {
      label,
      cls,
      plan:p||null,
      consignments,
      lastUpdated
    };
  }

  function portalSOStatusV1030(so){
    return portalSOStatusInfoV1032(so).label;
  }

  function portalSOTrackingSummaryV1032(so){
    const info=portalSOStatusInfoV1032(so);

    return info.consignments
      .filter(c=>c.courier||c.tracking)
      .slice(0,2)
      .map(c=>
        `${c.courier||'Courier'}${c.tracking?` • ${c.tracking}`:''}`
      );
  }

  window.bpSoSetPageV1030=function(page){
    const all=mySalesOrdersV1030();
    const pages=Math.max(1,Math.ceil(all.length/SO_PAGE_SIZE));
    soPage=Math.max(1,Math.min(pages,Number(page)||1));
    renderMySalesOrdersV1030();
  };

  function renderMySalesOrdersV1030(){
    const box=$('bpSoMyOrdersV1030');
    if(!box)return;

    const all=mySalesOrdersV1030();
    const pages=Math.max(
      1,
      Math.ceil(all.length/SO_PAGE_SIZE)
    );

    if(soPage>pages)soPage=pages;
    if(soPage<1)soPage=1;

    const start=
      (soPage-1)*SO_PAGE_SIZE;

    const rows=
      all.slice(
        start,
        start+SO_PAGE_SIZE
      );

    box.innerHTML=rows.length
      ? `
        <div class="bp-so-history-list-v1030">
          ${rows.map(so=>{
            const status=portalSOStatusInfoV1032(so);
            const tracking=portalSOTrackingSummaryV1032(so);
            const updated=status.lastUpdated ? new Date(status.lastUpdated).toLocaleString('en-GB') : '';
            const receipts=so.receiptAttachments?.length ? so.receiptAttachments : (so.receiptAttachment ? [so.receiptAttachment] : []);
            const receiptCount=receipts.length;
            const linesCount=Number(so.lines?.length || 0);
            const canCancel=(!so.cancelledAt && so.status!=='Cancelled' && so.recoveredStoresOrder!==true && so.readOnly!==true && (currentUser?.role==='admin' || (so.ownerUser===currentUser?.username && Number(so.courierCharge || 0) <= 0)));
            const canEdit=(currentUser?.role === 'admin' && !window.scSOIsCancelledV57?.(so) && so.recoveredStoresOrder !== true && so.readOnly !== true);
            const itemTotal = Number(so.total || 0);
            const courierCharge = Number(so.courierCharge || 0);
            const grandTotal = itemTotal + courierCharge;

            return `
              <div class="bp-so-history-card-v1032">

                <!-- 1. Header Bar: SO #, Customer, Date, Status, Total -->
                <div class="bp-so-card-header-v1032">
                  <div class="bp-so-card-head-left">
                    <span class="bp-so-no-badge">${esc(so.soNo||'Sales Order')}</span>
                    ${status.label==='CANCELLED'?'<span class="sc-so-cancelled-chip-v4">CANCELLED</span>':''}
                    <span class="bp-so-meta-pill">📅 ${esc(so.date||'')}</span>
                    <span class="bp-so-meta-pill">📦 ${linesCount} item${linesCount===1?'':'s'}</span>
                  </div>

                  <div class="bp-so-card-head-right">
                    <div class="bp-so-status-badge ${status.cls}">
                      <span class="bp-so-status-dot"></span>
                      <b>${esc(status.label)}</b>
                    </div>
                    <div class="bp-so-total-box">
                      <span class="bp-so-total-lbl">${courierCharge > 0 ? 'TOTAL TO PAY' : 'TOTAL AMOUNT'}</span>
                      <b class="bp-so-total-val" ${courierCharge > 0 ? 'style="color:#098aca"' : ''}>LKR ${money(grandTotal)}</b>
                      ${courierCharge > 0 ? `<small style="display:block;font-size:10px;color:#64748b;font-weight:600">Items: LKR ${money(itemTotal)} + Courier: LKR ${money(courierCharge)}</small>` : ''}
                    </div>
                  </div>
                </div>

                <!-- 2. Three-Column Structured Details Grid -->
                <div class="bp-so-card-body-v1032">
                  <!-- Block 1: Customer & Fulfilment Details -->
                  <div class="bp-so-info-block">
                    <div class="bp-so-block-label">CUSTOMER & FULFILMENT</div>
                    <div class="bp-so-cust-name">${esc(so.customerName||'Unknown Customer')}</div>
                    <div class="bp-so-cust-sub">
                      ${so.customerPhone?`<span>📞 ${esc(so.customerPhone)}</span>`:''}
                      ${so.deliveryMethod||so.deliveryMode?`<span>🚚 Delivery: <b>${esc(so.deliveryMethod||so.deliveryMode)}</b></span>`:''}
                      <span>👤 Prepared By: <b>${esc(so.ownerUser||'Admin')}</b></span>
                    </div>
                  </div>

                  <!-- Block 2: ERP & Order References -->
                  <div class="bp-so-info-block">
                    <div class="bp-so-block-label">REFERENCES & ERP SYNC</div>
                    <div class="bp-so-refs-list">
                      <div class="bp-so-ref-row">
                        <span class="bp-so-ref-key">ERP SO Ref:</span>
                        ${so.erpSONo ? `<span class="bp-so-erp-chip synced">${esc(so.erpSONo)}</span>` : `<span class="bp-so-erp-chip pending">Pending Sync</span>`}
                      </div>
                      <div class="bp-so-ref-row">
                        <span class="bp-so-ref-key">Customer PO/Ref:</span>
                        <b>${esc(so.customerRef || '—')}</b>
                      </div>
                      ${updated ? `<div class="bp-so-updated-hint">🕒 Status updated: ${esc(updated)}</div>` : ''}
                    </div>
                  </div>

                  <!-- Block 3: Attached Documents Pills -->
                  <div class="bp-so-info-block">
                    <div class="bp-so-block-label">ATTACHED DOCUMENTS</div>
                    <div class="bp-so-docs-list">
                      ${so.poAttachment ? `
                        <button class="bp-so-doc-btn has-file" type="button" onclick="bpSoViewPOAttachmentV1032('${so.id}')" title="Click to view Customer PO file">
                          <span class="bp-so-doc-icon">📎</span>
                          <span class="bp-so-doc-name">${esc(so.poAttachment.fileName||'Customer PO')}</span>
                          <span class="bp-so-doc-action">View</span>
                        </button>
                      ` : `
                        <div class="bp-so-doc-btn empty-file">
                          <span class="bp-so-doc-icon">📎</span>
                          <span class="bp-so-doc-name">No Customer PO</span>
                        </div>
                      `}

                      ${so.invoiceAttachment ? `
                        <button class="bp-so-doc-btn has-file" type="button" onclick="bpSoViewInvoiceAttachmentV20261104('${so.id}')" title="Click to view Invoice PDF">
                          <span class="bp-so-doc-icon">📄</span>
                          <span class="bp-so-doc-name">${esc(so.invoiceAttachment.fileName||'Invoice.pdf')}</span>
                          <span class="bp-so-doc-action">View</span>
                        </button>
                      ` : `
                        <div class="bp-so-doc-btn empty-file">
                          <span class="bp-so-doc-icon">📄</span>
                          <span class="bp-so-doc-name">No Invoice PDF</span>
                        </div>
                      `}

                      ${receiptCount > 0 ? `
                        <button class="bp-so-doc-btn has-receipt" type="button" onclick="bpSoViewReceiptAttachment('${so.id}', 0)" title="Click to view Payment Receipt">
                          <span class="bp-so-doc-icon">💳</span>
                          <span class="bp-so-doc-name">${esc(receiptCount===1 ? (receipts[0]?.fileName||'Payment Receipt') : `${receiptCount} Payment Receipts`)}</span>
                          <span class="bp-so-doc-action">View</span>
                        </button>
                      ` : `
                        <div class="bp-so-doc-btn empty-file">
                          <span class="bp-so-doc-icon">💳</span>
                          <span class="bp-so-doc-name">No Payment Receipt</span>
                        </div>
                      `}
                    </div>
                  </div>
                </div>

                <!-- 3. Tracking Summary Bar (if any tracking data exists) -->
                ${(tracking.length || so.courierTrackingNo || so.courierName) ? `
                  <div class="bp-so-tracking-bar-v1032">
                    <span class="bp-so-tracking-lbl">🚚 COURIER & FULFILMENT TRACKING:</span>
                    <div class="bp-so-tracking-pills">
                      ${so.courierTrackingNo ? `<span class="bp-so-track-pill" style="background:#e0f2fe;color:#0369a1;border:1px solid #bae6fd">📦 ${esc(so.courierName||'Courier')}: <b>${esc(so.courierTrackingNo)}</b>${courierCharge > 0 ? ` (LKR ${money(courierCharge)})` : ''}</span>` : ''}
                      ${tracking.map(x=>`<span class="bp-so-track-pill">${esc(x)}</span>`).join('')}
                    </div>
                  </div>
                ` : ''}

                <!-- 4. Grouped Action Footer -->
                <div class="bp-so-card-footer-v1032">
                  <div class="bp-so-footer-quick-docs">
                    <button class="btn ghost sm bp-so-receipt-action-btn" type="button" onclick="bpSoOpenAttachReceiptModal('${so.id}')">
                      💳 + Attach Receipt
                    </button>
                    ${receiptCount > 1 ? `
                      <button class="btn ghost sm" type="button" style="color:#047857;border-color:#10b981" onclick="bpSoOpenAttachReceiptModal('${so.id}')">
                        Manage Receipts (${receiptCount})
                      </button>
                    ` : ''}
                  </div>

                  <div class="bp-so-footer-main-actions bp-so-history-row-v1030">
                    ${(so.courierTrackingNo || so.trackingNo) ? `
                      <button class="btn sm" type="button" style="background:#0f766e;color:#fff;border:none;font-weight:800" onclick="typeof openCityPakTrackingMapModal==='function'?openCityPakTrackingMapModal('${so.id}'):window.open('https://track.citypak.lk/track?tracking_number='+encodeURIComponent('${esc(so.courierTrackingNo||so.trackingNo||'')}'),'_blank')" title="Track Delivery & View Live Route Map">
                        📍 Track &amp; Map
                      </button>
                    ` : ''}
                    <button class="btn primary sm" type="button" onclick="bpSoViewOrderV1030('${so.id}')">
                      View Order
                    </button>
                    ${canEdit ? `
                      <button class="btn sm" type="button" style="${(Number(so.courierCharge||0)>0||so.courierTrackingNo||so.trackingNo)?'background:#0284c7;color:#fff;border:none;font-weight:800':'background:transparent;color:#098aca;border:1px solid #7dd3fc'}" onclick="spgsOpenEditCourierModal('${so.id}')" title="Set Courier Delivery Charge & Tracking">
                        🚚 ${(Number(so.courierCharge||0)>0||so.courierTrackingNo||so.trackingNo)?'Courier Fee - Added':'Courier Fee'}
                      </button>
                      <button class="btn amber sm" type="button" onclick="adminOpenEditSalesOrderV1030('${so.id}')">
                        Edit
                      </button>
                    ` : ''}
                    ${canCancel ? `
                      <button class="btn red sm" type="button" onclick="scOpenCancelOrderV2('${so.id}')">
                        Cancel Order
                      </button>
                    ` : (Number(so.courierCharge || 0) > 0 && !so.cancelledAt && so.status !== 'Cancelled' ? `
                      <span class="small" style="color:#0284c7;font-weight:700;padding:4px 8px;border-radius:6px;background:rgba(2,132,199,0.08);border:1px solid rgba(2,132,199,0.2)">
                        🔒 Non-cancellable (Courier Added)
                      </span>
                    ` : '')}
                  </div>
                </div>

              </div>
            `;
          }).join('')}
        </div>

        <div class="bp-so-pager-v1030">
          <span>
            Showing
            ${start+1}-${Math.min(start+rows.length,all.length)}
            of ${all.length}
          </span>

          <div>
            <button
              class="btn ghost sm"
              type="button"
              onclick="bpSoSetPageV1030(${soPage-1})"
              ${soPage<=1?'disabled':''}
            >
              ← Previous
            </button>

            <span>
              Page <b>${soPage}</b> / ${pages}
            </span>

            <button
              class="btn ghost sm"
              type="button"
              onclick="bpSoSetPageV1030(${soPage+1})"
              ${soPage>=pages?'disabled':''}
            >
              Next →
            </button>
          </div>
        </div>
      `
      : '<div class="empty">No Sales Orders submitted yet.</div>';
  }

  window.bpSoViewOrderV1030=function(id){
    const so=
      (state.salesOrders||[])
        .find(x=>x.id===id);

    if(!so)return;

    if(
      currentUser?.role!=='admin' &&
      so.ownerUser!==currentUser?.username
    ){
      return toast(
        'This Sales Order is not available to this user'
      );
    }

    const status=
      portalSOStatusInfoV1032(so);

    const p=status.plan;
    const consignments=
      p?.consignments||[];

    const deliveries=
      so.deliveries||[];

    $('bpSoViewTitleV1030').textContent=
      so.soNo||'Sales Order';

    $('bpSoViewMetaV1030').textContent=
      `${so.date||''} • ${so.customerName||''} • ${status.label}`;

    const modal=$('bpSoViewModalV1030');
    if(modal){
      modal.dataset.soIdV1032=so.id;
    }

    const scCancelBtn=document.getElementById('scCancelViewBtnV2');
    if(scCancelBtn){ scCancelBtn.style.display=(!so.cancelledAt && String(so.status||'').toLowerCase()!=='cancelled' && (currentUser?.role==='admin'||(so.ownerUser===currentUser?.username && Number(so.courierCharge || 0) <= 0)))?'inline-flex':'none'; scCancelBtn.dataset.soId=so.id; }
    const editBtn=$('bpSoViewEditBtnV1030');
    if(editBtn){
      editBtn.style.display=(currentUser?.role==='admin' && !window.scSOIsCancelledV57?.(so) && so.recoveredStoresOrder!==true && so.readOnly!==true)?'inline-flex':'none';
    }

    const deliveryRows=
      Math.max(
        deliveries.length,
        consignments.length
      );

    const liveDeliveries=
      Array.from(
        {length:deliveryRows},
        (_,i)=>{
          const d=deliveries[i]||{};
          const c=consignments[i]||null;

          return {
            sequence:
              d.sequence||
              i+1,

            name:
              c?.recipient||
              d.name||
              '',

            address:
              c?.address||
              [d.line1,d.line2]
                .filter(Boolean)
                .join(', '),

            contact1:
              c?.phone||
              d.contact1||
              '',

            contact2:
              c?.phone2||
              d.contact2||
              '',

            allocations:
              (c?.allocations?.length
                ? c.allocations
                : d.allocations
              )||[],

            consignment:c
          };
        }
      );

    $('bpSoViewBodyV1030').innerHTML=`

      <div class="bp-so-status-banner-v1032 ${status.cls} bp-so-status-large-v1032">
        <div>
          <span>LIVE ORDER STATUS</span>
          <b>${esc(status.label)}</b>
        </div>

        <small>
          ${
            status.lastUpdated
              ? `Updated ${esc(new Date(status.lastUpdated).toLocaleString('en-GB'))}`
              : 'Waiting for fulfilment update'
          }
        </small>
      </div>

      <div class="bp-so-view-summary-v1032">

        <div>
          <span>Customer PO / Reference</span>
          <b>${esc(so.customerRef||'-')}</b>
        </div>

        <div>
          <span>ERP Status</span>
          <b>${esc(so.erpStatus||'-')}</b>
          ${so.erpSONo?`<small>ERP SO: ${esc(so.erpSONo)}</small>`:''}
        </div>

        <div>
          <span>Courier Service</span>
          <b>${esc(so.courierName||'-')}</b>
          ${(so.courierTrackingNo || so.trackingNo) ? `
            <small style="color:#0369a1;display:block">Waybill: <b>${esc(so.courierTrackingNo || so.trackingNo)}</b></small>
            <button class="btn sm" type="button" style="margin-top:5px;background:#0f766e;color:#fff;border:none;font-weight:800" onclick="typeof openCityPakTrackingMapModal==='function'&&openCityPakTrackingMapModal('${so.id}')">📍 Track &amp; Route Map</button>
          ` : ''}
        </div>

        <div>
          <span>Courier Delivery Fee</span>
          <b style="${Number(so.courierCharge||0) > 0 ? 'color:#0284c7' : ''}">${Number(so.courierCharge||0) > 0 ? `LKR ${money(so.courierCharge)}` : 'LKR 0.00 (Free / Not Set)'}</b>
          ${currentUser?.role === 'admin' ? `<button class="btn ghost sm" type="button" style="margin-top:4px;color:#098aca;border-color:#7dd3fc" onclick="spgsOpenEditCourierModal('${so.id}')">✏️ Edit Courier Fee</button>` : ''}
        </div>

        <div>
          <span>Invoice PDF</span>
          ${so.invoiceAttachment ? `<b>${esc(so.invoiceAttachment.fileName||'Invoice.pdf')}</b><button class="btn ghost sm" type="button" onclick="bpSoViewInvoiceAttachmentV20261104('${so.id}')">Open Invoice</button>` : '<b>Not attached</b>'}
        </div>

        <div>
          <span>PO / Order File</span>
          ${
            so.poAttachment
              ? `
                <b>${esc(so.poAttachment.fileName||'Attached file')}</b>
                <button class="btn ghost sm" type="button" onclick="bpSoViewPOAttachmentV1032('${so.id}')">
                  Open / Download
                </button>
              `
              : '<b>Not attached</b>'
          }
        </div>

        <div>
          <span>Payment Receipt</span>
          ${
            (so.receiptAttachments?.length || so.receiptAttachment)
              ? `
                <b>${esc(so.receiptAttachments?.[0]?.fileName || so.receiptAttachment?.fileName || 'Attached receipt')}</b>
                <button class="btn ghost sm" type="button" onclick="bpSoViewReceiptAttachment('${so.id}', 0)">
                  Open / Download
                </button>
              `
              : '<b>Not attached</b>'
          }
          <button class="btn ghost sm" type="button" style="margin-left:6px;color:#087f83" onclick="bpSoOpenAttachReceiptModal('${so.id}')">+ Attach Receipt</button>
        </div>

      </div>

      <div class="section">Items</div>

      <div style="overflow:auto">
        <table class="table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Source PI</th>
              <th>Qty</th>
              <th>Unit Price</th>
              <th>Amount</th>
            </tr>
          </thead>

          <tbody>
            ${(so.lines||[]).map(l=>`
              <tr>
                <td>
                  <b>
                    ${esc(
                      [
                        l.desc,
                        l.size,
                        l.material,
                        l.layout,
                        l.pcs?l.pcs+' pcs':''
                      ]
                      .filter(Boolean)
                      .join(' • ')
                    )}
                  </b>
                </td>

                <td>
                  ${esc(l.sourcePISerial||so.sourcePISerial||'-')}
                </td>

                <td>
                  ${money(l.qty)}
                  ${esc(l.unit||'')}
                </td>

                <td>
                  LKR ${money(l.price)}
                </td>

                <td>
                  <b>
                    LKR
                    ${money(
                      Number(l.qty||0)*
                      Number(l.price||0)
                    )}
                  </b>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="sumline" style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">
        <div>
          <span style="font-size:12px;color:#64748b">Items Subtotal: </span>
          <strong style="font-size:14px">LKR ${money(so.total||0)}</strong>
        </div>
        ${Number(so.courierCharge||0) > 0 ? `
          <div>
            <span style="font-size:12px;color:#64748b">Courier Delivery Fee (${esc(so.courierName||'Courier')}): </span>
            <strong style="font-size:14px;color:#0284c7">LKR ${money(so.courierCharge)}</strong>
          </div>
        ` : ''}
        <div style="border-top:1px solid #cbd5e1;padding-top:4px;margin-top:2px">
          <span style="font-size:14px;font-weight:700">Total Amount to Pay: </span>
          <strong style="font-size:18px;color:#047857">LKR ${money(Number(so.total||0) + Number(so.courierCharge||0))}</strong>
        </div>
        ${Number(so.paidAmount||0) > 0 ? `
          <div style="margin-top:2px">
            <span style="font-size:12px;color:#64748b">Amount Paid: </span>
            <strong style="font-size:14px;color:#059669">✓ LKR ${money(so.paidAmount)}</strong>
          </div>
          <div>
            <span style="font-size:13px;font-weight:700">Remaining Due: </span>
            <strong style="font-size:15px;color:${Math.max(0, Number(so.total||0)+Number(so.courierCharge||0)-Number(so.paidAmount||0)) > 0.01 ? '#b42318' : '#059669'}">LKR ${money(Math.max(0, Number(so.total||0)+Number(so.courierCharge||0)-Number(so.paidAmount||0)))}</strong>
          </div>
        ` : ''}
      </div>

      <div class="section">
        Delivery Customers — Live Courier / Tracking
      </div>

      <div class="bp-so-view-deliveries-v1030">

        ${
          liveDeliveries.map((d,i)=>{
            const c=d.consignment;

            const allocationHtml=
              (d.allocations||[])
                .map(a=>{
                  const l=
                    (so.lines||[])[
                      Number(a.lineIndex)
                    ];

                  return l
                    ? `
                      ${esc(
                        [l.desc,l.size]
                          .filter(Boolean)
                          .join(' ')
                      )}:
                      <b>
                        ${money(a.qty)}
                        ${esc(l.unit||'')}
                      </b>
                    `
                    : '';
                })
                .filter(Boolean)
                .join('<br>');

            const consignmentClass=
              !c
                ? 'awaiting'
                : c.status==='Delivered'
                  ? 'delivered'
                  : ['Delivery Failed','Returned','Cancelled'].includes(c.status)
                    ? 'issue'
                    : ['Handed to Courier','In Transit'].includes(c.status)
                      ? 'transit'
                      : c.status==='Ready for Dispatch'
                        ? 'ready'
                        : 'awaiting';

            return `
              <div class="bp-so-view-delivery-v1030 bp-so-live-delivery-v1032">

                <div class="bp-so-delivery-live-head-v1032">
                  <div>
                    <b>
                      Delivery Customer
                      ${d.sequence||i+1}
                      • ${esc(d.name||'')}
                    </b>

                    ${
                      c?.consignmentNo
                        ? `<span>${esc(c.consignmentNo)}</span>`
                        : ''
                    }
                  </div>

                  <span class="bp-so-mini-status-v1032 ${consignmentClass}">
                    ${esc(c?.status||'Awaiting Instructions')}
                  </span>
                </div>

                <div>
                  ${esc(d.address||'')}
                </div>

                <div class="small">
                  ${esc(d.contact1||'')}
                  ${
                    d.contact2
                      ? ` • ${esc(d.contact2)}`
                      : ''
                  }
                </div>

                <div class="bp-so-live-courier-grid-v1032">

                  <div>
                    <span>Courier / Driver</span>
                    <b>${esc(c?.courier||'-')}</b>
                  </div>

                  <div>
                    <span>Tracking / Reference</span>
                    <b>${esc(c?.tracking||'-')}</b>
                  </div>

                  <div>
                    <span>Dispatch Date</span>
                    <b>${esc(c?.dispatchDate||'-')}</b>
                  </div>

                  <div>
                    <span>Expected Delivery</span>
                    <b>${esc(c?.expectedDate||'-')}</b>
                  </div>

                  <div>
                    <span>Delivered Date</span>
                    <b>${esc(c?.deliveredDate||'-')}</b>
                  </div>

                  <div>
                    <span>Received By</span>
                    <b>${esc(c?.receiver||'-')}</b>
                  </div>

                </div>

                ${
                  c?.note
                    ? `
                      <div class="bp-so-live-note-v1032">
                        <b>Courier / Delivery Note:</b>
                        ${esc(c.note)}
                      </div>
                    `
                    : ''
                }

                <div class="small bp-so-live-allocation-v1032">
                  ${allocationHtml||'No item allocation saved.'}
                </div>

              </div>
            `;
          }).join('')
          ||
          '<div class="empty">No delivery allocation saved.</div>'
        }

      </div>
    `;

    modal?.classList.add('show');
  };

  /* -------------------------------------------------------
     Admin Sales Order Editing System
     ------------------------------------------------------- */
  let adminEditingSO = null;

  window.adminOpenEditSalesOrderV1030 = function(soId) {
    if (currentUser?.role !== 'admin') {
      return toast('Administrator access is required to edit sales orders.');
    }
    const so = (state.salesOrders || []).find(x => x.id === soId);
    if (!so) return toast('Sales Order not found');
    if (window.scSOIsCancelledV57?.(so)) return toast('Cancelled Sales Order: view only.');
    if (so.recoveredStoresOrder === true || so.readOnly === true) {
      return toast('Recovered Stores order: read-only. Editing is disabled.');
    }

    // Deep clone
    adminEditingSO = JSON.parse(JSON.stringify(so));
    adminEditingSO.courierCharge = Number(so.courierCharge || 0);
    adminEditingSO.courierName = so.courierName || '';
    adminEditingSO.courierTrackingNo = so.courierTrackingNo || so.trackingNo || '';
    adminEditingSO.lines = (adminEditingSO.lines || []).map(l => ({
      ...l,
      qty: Number(l.qty || 0),
      price: Number(l.price || 0)
    }));

    if (!Array.isArray(adminEditingSO.deliveries) || !adminEditingSO.deliveries.length) {
      const p = customerAddressPartsV1030({ address: so.shipTo?.address, phone: so.shipTo?.phone });
      adminEditingSO.deliveries = [{
        id: uid('sodel'),
        sequence: 1,
        primary: true,
        name: so.shipTo?.name || so.customerName || '',
        line1: p.line1 || '',
        line2: p.line2 || '',
        contact1: so.shipTo?.phone || so.customerPhone || '',
        contact2: so.shipTo?.phone2 || '',
        allocations: adminEditingSO.lines.map((l, lineIndex) => ({
          lineIndex,
          qty: Number(l.qty || 0)
        }))
      }];
    } else {
      adminEditingSO.deliveries = adminEditingSO.deliveries.map((d, di) => {
        let allocs = [];
        if (Array.isArray(d.allocations)) {
          allocs = adminEditingSO.lines.map((l, lineIndex) => {
            const match = d.allocations.find(a => Number(a.lineIndex) === lineIndex || (a.lineKey && (a.lineKey === l.cartKey || a.lineKey === l.itemId)));
            return {
              lineIndex,
              qty: match ? Number(match.qty || 0) : (di === 0 ? Number(l.qty || 0) : 0)
            };
          });
        } else if (d.allocations && typeof d.allocations === 'object') {
          allocs = adminEditingSO.lines.map((l, lineIndex) => {
            const key = l.cartKey || l.itemId || '';
            return {
              lineIndex,
              qty: Number(d.allocations[key] || 0)
            };
          });
        } else {
          allocs = adminEditingSO.lines.map((l, lineIndex) => ({
            lineIndex,
            qty: di === 0 ? Number(l.qty || 0) : 0
          }));
        }
        return {
          id: d.id || uid('sodel'),
          sequence: d.sequence || (di + 1),
          primary: di === 0,
          name: d.name || '',
          line1: d.line1 || '',
          line2: d.line2 || '',
          contact1: d.contact1 || '',
          contact2: d.contact2 || '',
          allocations: allocs
        };
      });
    }

    renderAdminEditSOModalV1030();
    const modal = $('adminSoEditModalV1030');
    if (modal) modal.classList.add('show');
  };

  window.adminEditUpdateCourierCharge = function(val) {
    if (!adminEditingSO) return;
    adminEditingSO.courierCharge = Math.max(0, Number(val || 0));
    renderAdminEditSOModalV1030();
  };

  window.adminEditUpdateField = function(field, val) {
    if (!adminEditingSO) return;
    adminEditingSO[field] = val;
  };

  window.adminEditUpdateLineQty = function(lineIndex, newQty) {
    if (!adminEditingSO) return;
    const l = adminEditingSO.lines[Number(lineIndex)];
    if (!l) return;
    const qty = Math.max(0, Number(newQty || 0));
    l.qty = qty;

    // Auto balance to primary customer if single delivery
    if (adminEditingSO.deliveries.length === 1) {
      const a = adminEditingSO.deliveries[0].allocations.find(x => x.lineIndex === Number(lineIndex));
      if (a) a.qty = qty;
    }
    renderAdminEditSOModalV1030();
  };

  window.adminEditSetAllocation = function(di, lineIndex, val) {
    if (!adminEditingSO) return;
    const d = adminEditingSO.deliveries[Number(di)];
    if (!d) return;
    let alloc = d.allocations.find(a => a.lineIndex === Number(lineIndex));
    if (!alloc) {
      alloc = { lineIndex: Number(lineIndex), qty: 0 };
      d.allocations.push(alloc);
    }
    alloc.qty = Math.max(0, Number(val || 0));
    renderAdminEditSOModalV1030();
  };

  window.adminEditBalanceToPrimary = function() {
    if (!adminEditingSO || !adminEditingSO.deliveries.length) return;
    const primary = adminEditingSO.deliveries[0];
    adminEditingSO.lines.forEach((l, li) => {
      const otherAlloc = adminEditingSO.deliveries.slice(1).reduce((s, d) => {
        const a = d.allocations.find(x => x.lineIndex === li);
        return s + Number(a?.qty || 0);
      }, 0);
      const remaining = Math.max(0, Number(l.qty || 0) - otherAlloc);
      let a0 = primary.allocations.find(x => x.lineIndex === li);
      if (!a0) {
        a0 = { lineIndex: li, qty: remaining };
        primary.allocations.push(a0);
      } else {
        a0.qty = remaining;
      }
    });
    renderAdminEditSOModalV1030();
    toast('Balanced remaining quantities to Delivery Customer 1');
  };

  window.adminEditAddDelivery = function() {
    if (!adminEditingSO) return;
    adminEditingSO.deliveries.push({
      id: uid('sodel'),
      sequence: adminEditingSO.deliveries.length + 1,
      primary: false,
      name: '',
      line1: '',
      line2: '',
      contact1: '',
      contact2: '',
      allocations: adminEditingSO.lines.map((l, lineIndex) => ({
        lineIndex,
        qty: 0
      }))
    });
    renderAdminEditSOModalV1030();
  };

  window.adminEditRemoveDelivery = function(di) {
    if (!adminEditingSO || di <= 0 || di >= adminEditingSO.deliveries.length) return;
    adminEditingSO.deliveries.splice(di, 1);
    adminEditingSO.deliveries.forEach((d, i) => { d.sequence = i + 1; });
    renderAdminEditSOModalV1030();
  };

  window.adminEditUseMyDetails = function(di = 0) {
    if (!adminEditingSO) return;
    const cust = (state.customers || []).find(c => c.id === adminEditingSO.customerId || c.name === adminEditingSO.customerName);
    if (!cust) return toast('Customer record not found');
    const p = customerAddressPartsV1030(cust);
    const d = adminEditingSO.deliveries[Number(di)];
    if (!d) return;
    d.name = cust.name || '';
    d.line1 = p.line1 || '';
    d.line2 = p.line2 || '';
    d.contact1 = cust.phone || '';
    d.contact2 = '';
    renderAdminEditSOModalV1030();
    toast('Customer Master details applied');
  };

  window.adminEditUpdateDeliveryName = function(di, val) {
    if (!adminEditingSO) return;
    const d = adminEditingSO.deliveries[Number(di)];
    if (!d) return;
    d.name = String(val || '');
    const match = (state.customers || []).find(c => c.name && c.name.trim().toLowerCase() === d.name.trim().toLowerCase());
    if (match) {
      const p = customerAddressPartsV1030(match);
      if (p.line1) d.line1 = p.line1;
      if (p.line2) d.line2 = p.line2;
      if (match.phone) d.contact1 = match.phone;
      renderAdminEditSOModalV1030();
      toast(`Auto-filled details for "${match.name}"`);
    }
  };

  window.adminEditUpdateDeliveryField = function(di, field, val) {
    if (!adminEditingSO) return;
    const d = adminEditingSO.deliveries[Number(di)];
    if (!d) return;
    if (['line1', 'line2', 'contact1', 'contact2'].includes(field)) {
      d[field] = String(val ?? '');
    }
  };

  function renderAdminEditSOModalV1030() {
    const box = $('adminSoEditBodyV1030');
    if (!box || !adminEditingSO) return;

    $('adminSoEditTitleV1030').textContent = `Edit Sales Order — ${adminEditingSO.soNo}`;
    $('adminSoEditMetaV1030').textContent = `Customer: ${adminEditingSO.customerName} • Created by: ${adminEditingSO.ownerDisplay || adminEditingSO.ownerUser || 'User'} (${adminEditingSO.date})`;

    const itemsTotal = adminEditingSO.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.price || 0), 0);
    const courierFee = Number(adminEditingSO.courierCharge || 0);
    const grandTotal = itemsTotal + courierFee;

    const customerOptionsHtml = (state.customers || [])
      .filter(c => c && c.name)
      .map(c => `<option value="${esc(c.name)}">${esc(c.phone ? `${c.name} (${c.phone})` : c.name)}</option>`)
      .join('');

    box.innerHTML = `
      <datalist id="adminEditCustomerList">${customerOptionsHtml}</datalist>

      <div class="grid">
        <div class="field">
          <label>Sales Order Date <span class="required-dot">*</span></label>
          <input type="date" value="${adminEditingSO.date || today()}" onchange="adminEditUpdateField('date', this.value)">
        </div>
        <div class="field">
          <label>Required Delivery Date</label>
          <input type="date" value="${adminEditingSO.needDate || ''}" onchange="adminEditUpdateField('needDate', this.value)">
        </div>
        <div class="field">
          <label>Delivery Method</label>
          <select id="adminEditDeliveryMethod" onchange="adminEditUpdateField('deliveryMethod', this.value)">
            <option value="">-- Select Delivery Method --</option>
            ${(typeof getAllDeliveryMethods === 'function' ? getAllDeliveryMethods() : []).map(m => {
              const curM = adminEditingSO.deliveryMethod || '';
              const isSel = (curM === m.name || curM === m.id || (typeof deliveryMethodLabel === 'function' && deliveryMethodLabel(curM) === m.name));
              return `<option value="${esc(m.name)}" ${isSel ? 'selected' : ''}>${esc(m.name)}</option>`;
            }).join('')}
            <option value="WhatsApp PO" ${adminEditingSO.deliveryMethod === 'WhatsApp PO' ? 'selected' : ''}>WhatsApp PO</option>
          </select>
        </div>
        <div class="field full">
          <label>Customer PO / Reference</label>
          <input value="${esc(adminEditingSO.customerRef || '')}" placeholder="Customer PO number or reference" oninput="adminEditUpdateField('customerRef', this.value)">
        </div>
        <div class="field full">
          <label>Special Instructions / Production Note</label>
          <textarea placeholder="Instructions for stores / dispatch" oninput="adminEditUpdateField('note', this.value)">${esc(adminEditingSO.note || '')}</textarea>
        </div>
      </div>

      <div class="section" style="margin-top:16px">Ordered Items & Quantities</div>
      <div style="overflow:auto">
        <table class="table">
          <thead>
            <tr>
              <th>Item / Specification</th>
              <th>Source PI</th>
              <th>Unit Price</th>
              <th style="width:130px">Order Qty</th>
              <th>Line Total</th>
            </tr>
          </thead>
          <tbody>
            ${adminEditingSO.lines.map((l, li) => `
              <tr>
                <td>
                  <b>${esc([l.desc, l.size, l.material, l.layout, l.pcs ? l.pcs + ' pcs' : ''].filter(Boolean).join(' • '))}</b>
                </td>
                <td>${esc(l.sourcePISerial || adminEditingSO.sourcePISerial || '-')}</td>
                <td>LKR ${money(l.price)}</td>
                <td>
                  <input type="number" min="0.01" step="0.01" value="${l.qty}" style="width:100%" onchange="adminEditUpdateLineQty(${li}, this.value)">
                </td>
                <td><b>LKR ${money(Number(l.qty || 0) * Number(l.price || 0))}</b></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div class="section" style="margin-top:16px;display:flex;align-items:center;gap:8px">
        <span>🚚 Courier Delivery & Tracking (Ordexa & Mobile App Sync)</span>
      </div>
      <div class="grid" style="background:rgba(2,132,199,0.04);border:1px solid rgba(2,132,199,0.2);border-radius:10px;padding:12px;margin-bottom:14px">
        <div class="field">
          <label>Courier Service Provider</label>
          <input list="adminCourierList" value="${esc(adminEditingSO.courierName || '')}" placeholder="e.g. Domex Courier, Pronto Lanka" oninput="adminEditUpdateField('courierName', this.value)">
          <datalist id="adminCourierList">
            <option value="Domex Courier">
            <option value="Pronto Lanka">
            <option value="Koombiyo Delivery">
            <option value="Certis Lanka">
            <option value="Fardar Express">
            <option value="PickMe Flash">
            <option value="Prompt Xpress">
            <option value="Direct Delivery">
          </datalist>
        </div>
        <div class="field">
          <label>Courier Delivery Fee (LKR)</label>
          <input type="number" min="0" step="1" value="${adminEditingSO.courierCharge ?? 0}" placeholder="0" oninput="adminEditUpdateCourierCharge(this.value)">
        </div>
        <div class="field full">
          <label>Courier Tracking Number / Waybill</label>
          <input value="${esc(adminEditingSO.courierTrackingNo || '')}" placeholder="e.g. LK-DM-DEX-032681067" oninput="adminEditUpdateField('courierTrackingNo', this.value)">
        </div>
      </div>

      <div class="sumline" style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">
        <div style="font-size:12px;color:var(--sc-muted, #64748b)">Items Subtotal: <b>LKR ${money(itemsTotal)}</b></div>
        <div style="font-size:12px;color:#0284c7">Courier Delivery Fee: <b>LKR ${money(courierFee)}</b></div>
        <div style="font-size:16px;border-top:1px solid #cbd5e1;padding-top:4px">
          <span>Total Amount to Pay:</span>
          <strong style="color:#0f172a;margin-left:8px">LKR ${money(grandTotal)}</strong>
        </div>
      </div>

      <div class="section" style="margin-top:16px">Delivery Customers & Item Allocation</div>
      <div class="bp-so-delivery-hint-v1030" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
        <span>Manage delivery destinations. Allocate items for each recipient below.</span>
        <button class="btn ghost sm" type="button" onclick="adminEditBalanceToPrimary()">⚡ Balance Remaining to Customer 1</button>
      </div>

      <div class="admin-so-deliveries-list">
        ${adminEditingSO.deliveries.map((d, di) => {
          const isPrimary = di === 0;
          return `
            <div class="bp-so-delivery-card-v1030 admin-so-edit-card" style="margin-bottom:14px;padding:16px;border:1px solid var(--sc-glass-border-subtle);border-radius:14px;background:var(--sc-glass-bg-card)">
              <div class="bp-so-delivery-title-v1030" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
                <div>
                  <b>Delivery Customer ${di + 1} ${isPrimary ? '• Primary / Balance' : '• Separate Customer'}</b>
                  <span>${isPrimary ? 'Primary delivery recipient.' : 'Separate customer / destination.'}</span>
                </div>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                  ${isPrimary ? `
                    <button class="btn ghost sm" type="button" onclick="adminEditUseMyDetails(${di})">+ Add my details</button>
                  ` : `
                    <button class="btn red sm" type="button" onclick="adminEditRemoveDelivery(${di})">Remove Customer</button>
                  `}
                </div>
              </div>

              <div class="bp-delivery-grid">
                <div class="field full">
                  <label>Customer / Company Name <span class="required-dot">*</span></label>
                  <input list="adminEditCustomerList" value="${esc(d.name || '')}" placeholder="Customer or company name" oninput="adminEditUpdateDeliveryName(${di}, this.value)">
                </div>
                <div class="field">
                  <label>Address Line 1 <span class="required-dot">*</span></label>
                  <input value="${esc(d.line1 || '')}" oninput="adminEditUpdateDeliveryField(${di}, 'line1', this.value)">
                </div>
                <div class="field">
                  <label>Address Line 2 <span class="required-dot">*</span></label>
                  <input value="${esc(d.line2 || '')}" oninput="adminEditUpdateDeliveryField(${di}, 'line2', this.value)">
                </div>
                <div class="field">
                  <label>Contact Number <span class="required-dot">*</span></label>
                  <input type="tel" value="${esc(d.contact1 || '')}" oninput="adminEditUpdateDeliveryField(${di}, 'contact1', this.value)">
                </div>
                <div class="field">
                  <label>Second Contact Number (Optional)</label>
                  <input type="tel" value="${esc(d.contact2 || '')}" oninput="adminEditUpdateDeliveryField(${di}, 'contact2', this.value)">
                </div>
              </div>

              <div class="bp-so-allocation-head-v1030" style="margin-top:12px">
                <b>Items Allocated to Customer ${di + 1}</b>
              </div>

              <div class="bp-so-allocation-list-v1030">
                ${adminEditingSO.lines.map((l, li) => {
                  const alloc = d.allocations.find(a => a.lineIndex === li);
                  const allocQty = alloc ? Number(alloc.qty || 0) : 0;
                  return `
                    <div class="bp-so-allocation-row-v1030">
                      <div>
                        <b>${esc([l.desc, l.size, l.material].filter(Boolean).join(' • '))}</b>
                        <span>Total Ordered: <b>${money(l.qty)} ${esc(l.unit)}</b></span>
                      </div>
                      <div class="field">
                        <label>Allocated Qty</label>
                        <input type="number" min="0" step="0.01" max="${l.qty}" value="${allocQty}" onchange="adminEditSetAllocation(${di}, ${li}, this.value)">
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="actions" style="margin:12px 0">
        <button class="btn ghost" type="button" onclick="adminEditAddDelivery()">+ Add Separate Customer</button>
      </div>

      <div id="adminEditWarning" style="margin:10px 0"></div>

      <div class="actions" style="margin-top:20px;border-top:1px solid var(--sc-divider);padding-top:14px">
        <button class="btn primary" type="button" onclick="adminSaveSalesOrderV1030()">Save Changes</button>
        <button class="btn ghost" type="button" onclick="closeModal('adminSoEditModalV1030')">Cancel</button>
      </div>
    `;
  }

  window.adminSaveSalesOrderV1030 = function() {
    if (!adminEditingSO) return;
    if (currentUser?.role !== 'admin') {
      return toast('Administrator access is required.');
    }

    const so = (state.salesOrders || []).find(x => x.id === adminEditingSO.id);
    if (!so) return toast('Sales Order not found in state.');
    if (window.scSOIsCancelledV57?.(so)) return toast('Cancelled Sales Order: editing disabled.');

    // 1. Validate Lines
    if (!adminEditingSO.lines.length || adminEditingSO.lines.some(l => !(Number(l.qty) > 0))) {
      return toast('All items must have a valid quantity greater than 0.');
    }

    // 2. Validate Allocations
    for (let li = 0; li < adminEditingSO.lines.length; li++) {
      const l = adminEditingSO.lines[li];
      const sumAllocated = adminEditingSO.deliveries.reduce((sum, d) => {
        const a = d.allocations.find(x => x.lineIndex === li);
        return sum + Number(a?.qty || 0);
      }, 0);

      if (Math.abs(sumAllocated - Number(l.qty || 0)) > 0.001) {
        const msg = `Item "${l.desc}" ordered quantity (${money(l.qty)}) does not match total allocated quantity (${money(sumAllocated)}). Please balance allocations.`;
        const warn = $('adminEditWarning');
        if (warn) warn.innerHTML = `<div class="bp-so-validation-error-v1030">${esc(msg)}</div>`;
        return toast(msg);
      }
    }

    // 3. Validate Delivery Customers
    for (let di = 0; di < adminEditingSO.deliveries.length; di++) {
      const d = adminEditingSO.deliveries[di];
      const hasAlloc = d.allocations.some(a => Number(a.qty) > 0);
      if (hasAlloc) {
        if (!String(d.name || '').trim()) return toast(`Delivery Customer ${di + 1}: Customer / Company Name is required.`);
        if (!String(d.line1 || '').trim()) return toast(`Delivery Customer ${di + 1}: Address Line 1 is required.`);
        if (!String(d.line2 || '').trim()) return toast(`Delivery Customer ${di + 1}: Address Line 2 is required.`);
        if (!String(d.contact1 || '').trim()) return toast(`Delivery Customer ${di + 1}: Contact Number is required.`);
      }
    }

    // 4. Update Sales Order
    so.date = adminEditingSO.date || so.date;
    so.needDate = adminEditingSO.needDate || '';
    so.customerRef = adminEditingSO.customerRef || '';
    so.note = adminEditingSO.note || '';
    so.lines = adminEditingSO.lines;
    so.total = adminEditingSO.lines.reduce((s, l) => s + Number(l.qty || 0) * Number(l.price || 0), 0);
    so.courierCharge = Math.max(0, Number(adminEditingSO.courierCharge || 0));
    so.courierName = String(adminEditingSO.courierName || '').trim();
    so.courierTrackingNo = String(adminEditingSO.courierTrackingNo || '').trim();
    if (so.courierTrackingNo) {
      so.trackingNo = so.courierTrackingNo;
    }
    so.deliveries = adminEditingSO.deliveries.filter(d => d.allocations.some(a => Number(a.qty) > 0));

    const first = so.deliveries[0];
    so.shipTo = {
      name: first?.name || so.customerName,
      phone: first?.contact1 || so.customerPhone || '',
      phone2: first?.contact2 || '',
      address: [first?.line1, first?.line2].filter(Boolean).join(', '),
      map: ''
    };
    so.method = so.deliveries.length > 1 ? MIXED : DIRECT;
    so.updatedAt = new Date().toISOString();

    so.history = so.history || [];
    so.history.push({
      action: 'Edited by Administrator (' + (currentUser?.display || currentUser?.username || 'Admin') + ')',
      by: currentUser?.display || currentUser?.username || 'Admin',
      username: currentUser?.username || 'admin',
      at: so.updatedAt
    });

    // 5. Update linked Dealer Fulfilment Plan
    const plan = (state.dealerFulfilments || []).find(p => p.sourceSOId === so.id || p.id === so.fulfilmentPlanId);
    if (plan) {
      plan.instructions = so.note || '';
      plan.poRef = so.customerRef || '';
      plan.lines = so.lines.map(l => ({
        desc: l.desc,
        size: l.size,
        material: l.material,
        layout: l.layout,
        pcs: l.pcs,
        qty: l.qty,
        unit: l.unit
      }));

      const newConsignments = [];
      so.deliveries.forEach((d, di) => {
        const allocs = d.allocations.map(a => ({ lineIndex: Number(a.lineIndex), qty: Number(a.qty || 0) })).filter(a => a.qty > 0);
        if (!allocs.length) return;
        const existing = plan.consignments?.[di];
        const c = existing ? { ...existing } : {
          id: uid('con'),
          consignmentNo: `${plan.planNo}/S${String(di + 1).padStart(2, '0')}`,
          payer: 'Customer',
          charge: 0,
          blind: false,
          status: 'Awaiting Instructions',
          courier: '',
          tracking: '',
          dispatchDate: '',
          expectedDate: '',
          deliveredDate: '',
          receiver: '',
          deliveredQty: 0,
          proof: null,
          packageImages: [],
          history: []
        };
        c.recipient = d.name;
        c.phone = d.contact1;
        c.phone2 = d.contact2 || '';
        c.address = [d.line1, d.line2].filter(Boolean).join(', ');
        c.allocations = allocs;
        c.note = so.note || '';
        c.updatedAt = so.updatedAt;
        c.updatedBy = currentUser?.display || currentUser?.username || 'Admin';
        newConsignments.push(c);
      });
      plan.consignments = newConsignments;
      plan.updatedAt = so.updatedAt;
    }

    saveState();
    if (typeof window.spgsCloudSaveNow === 'function') {
      window.spgsCloudSaveNow();
    }
    if (typeof audit === 'function') {
      audit('ADMIN_EDIT_SALES_ORDER', `${so.soNo} updated by ${currentUser?.username || 'admin'}`);
    }

    closeModal('adminSoEditModalV1030');
    if ($('bpSoViewModalV1030')?.classList.contains('show')) {
      bpSoViewOrderV1030(so.id);
    }
    renderMySalesOrdersV1030();
    try { renderSalesOrders91?.(); } catch(_) {}
    try { renderDealerFulfilment?.(); } catch(_) {}

    toast(`Sales Order ${so.soNo} updated successfully!`);
  };

  function bpSoRefreshV1030(){
    ensurePortalSOUIV1030();
    renderSOCustomerOptionsV1030();
    bpSoRenderEligibleItemsV1030();
    renderSOCartV1030();
    renderSODeliveriesV1030();
    renderMySalesOrdersV1030();

    if($('bpSoDateV1030') && !$('bpSoDateV1030').value){
      $('bpSoDateV1030').value=today();
    }
  }

  window.bpSoRefreshV1030=bpSoRefreshV1030;

  window.bpSoRealtimeRefreshV1032=function(source=''){
    if(soRealtimeTimerV1032){
      clearTimeout(soRealtimeTimerV1032);
    }

    soRealtimeTimerV1032=setTimeout(()=>{
      soRealtimeTimerV1032=0;

      if(
        !$('branchportal')?.classList.contains('active') ||
        portalMode!=='sales'
      ){
        return;
      }

      renderMySalesOrdersV1030();

      const modal=$('bpSoViewModalV1030');
      const openId=modal?.dataset?.soIdV1032||'';

      if(
        openId &&
        modal?.classList.contains('show')
      ){
        const stillExists=
          (state.salesOrders||[])
            .some(x=>x.id===openId);

        if(stillExists){
          bpSoViewOrderV1030(openId);
        }else{
          closeModal('bpSoViewModalV1030');
        }
      }
    },60);
  };

  renderPendingSOPOV1032();

  /* -------------------------------------------------------
     Dropdown performance
     -------------------------------------------------------
     The application has many nested refresh wrappers. Large selects were
     repeatedly being rebuilt even when their option set had not changed.
     These wrappers cache the expensive high-frequency dropdowns while
     preserving synchronous behaviour required by the existing system.
     ------------------------------------------------------- */

  /* Customer + customer item dropdowns */
  if(typeof window.refreshCustomerPick==='function'){
    const baseRefreshCustomerPickV1030=window.refreshCustomerPick;
    let lastCustomerPickSigV1030='';

    window.refreshCustomerPick=function(force=false){
      const selected=$('customerSelect')?.value||'';
      const cSig=(state.customers||[])
        .map(c=>`${c.id}|${c.name||''}`)
        .join('~');
      const iSig=(state.items||[])
        .map(i=>`${i.id}|${i.size||''}|${i.material||''}|${i.layout||''}|${i.pcs||''}`)
        .join('~');
      const c=(state.customers||[]).find(x=>x.id===selected);
      const h=c?.priceHistory||[];
      const hLast=h[h.length-1];
      const sig=[
        state.current?.id||'',
        $('docType')?.value||'',
        $('quoteCategory')?.value||'',
        $('payMode')?.value||'',
        selected,
        cSig,
        iSig,
        h.length,
        hLast?.changedAt||hLast?.date||''
      ].join('¦');

      if(!force && sig===lastCustomerPickSigV1030)return;

      const r=baseRefreshCustomerPickV1030.apply(this,arguments);
      lastCustomerPickSigV1030=sig;
      return r;
    };

    try{refreshCustomerPick=window.refreshCustomerPick}catch(_){}
  }

  /* User → linked company/customer dropdown */
  if(typeof window.refreshUserCompanyLinkOptions==='function'){
    const baseCompanyOptionsV1030=window.refreshUserCompanyLinkOptions;
    let lastCompanySigV1030='';

    window.refreshUserCompanyLinkOptions=function(selected=''){
      const type=$('userCompanyLinkType')?.value||'customer';
      const records=type==='introducer'
        ? (state.introducers||[])
        : (state.customers||[]);

      const sig=type+'¦'+records
        .map(x=>`${x.id}|${x.name||''}|${x.phone||''}|${x.active!==false}`)
        .join('~');

      const select=$('userCompanyLinkId');

      if(sig===lastCompanySigV1030 && select){
        if(selected && [...select.options].some(o=>o.value===selected)){
          select.value=selected;
        }
        return;
      }

      lastCompanySigV1030=sig;
      return baseCompanyOptionsV1030.apply(this,arguments);
    };

    try{refreshUserCompanyLinkOptions=window.refreshUserCompanyLinkOptions}catch(_){}
  }

  /* Approved Prices customer-profile dropdown */
  if(typeof window.refreshBranchCustomerProfiles==='function'){
    const baseBranchProfilesV1030=window.refreshBranchCustomerProfiles;
    let lastBranchProfileSigV1030='';

    window.refreshBranchCustomerProfiles=function(force=false){
      const u=userRecordV1030();
      const sig=[
        currentUser?.username||'',
        u?.companyLinkType||'',
        u?.companyLinkId||'',
        u?.lastPortalCustomerKey||'',
        (state.customers||[])
          .map(c=>`${c.id}|${c.name||''}|${c.phone||''}|${c.ownerUser||''}|${c.introducerId||''}`)
          .join('~'),
        (state.introducers||[])
          .map(i=>`${i.id}|${i.name||''}|${i.active!==false}`)
          .join('~')
      ].join('¦');

      if(!force && sig===lastBranchProfileSigV1030)return;

      const r=baseBranchProfilesV1030.apply(this,arguments);
      lastBranchProfileSigV1030=sig;
      return r;
    };

    try{refreshBranchCustomerProfiles=window.refreshBranchCustomerProfiles}catch(_){}
  }

  /* Admin profit-document dropdown */
  if(typeof window.loadAdminPanel==='function'){
    window.loadAdminPanel=function(){
      const p=state.settings.pricing||DEFAULT_PRICING;
      const m=p.materialRates;

      $('admTT').value=m.TT;
      $('admDTTop').value=m['ELP HYBRID'];
      $('admPVC').value=m.PVC;
      $('admDTEco').value=m['DT ECO'];
      $('admHighstick').value=m.HIGHSTICK;
      $('admCore').value=p.core;
      $('admStrap').value=p.strappingRoll;
      $('admStretch').value=p.stretchFilm;
      $('admService').value=p.service;
      $('admScaleService').value=p.scaleService;
      $('admVat').value=p.vat;
      $('admSsclShare').value=p.ssclShare;
      $('admSsclRate').value=p.ssclRate;
      $('admCommission').value=p.commission;

      const sel=$('profitDoc');
      const current=sel?.value||'';
      const docs=state.docs||[];
      const html=
        '<option value="">-- Select document --</option>'+
        docs.map(d=>
          `<option value="${d.id}">${esc(d.serial)} • ${esc(d.customer?.name||'')} • ${esc(d.date)}</option>`
        ).join('');
      const sig=docs.map(d=>`${d.id}|${d.serial}|${d.customer?.name||''}|${d.date||''}`).join('~');

      selectSetFastV1030(sel,html,current,sig);

      try{lastProfitDocId=''}catch(_){}
      if(typeof renderProfitReport==='function')renderProfitReport();
      if(typeof renderAdminDeliveryMethods==='function')renderAdminDeliveryMethods();
    };

    try{loadAdminPanel=window.loadAdminPanel}catch(_){}
  }

  /* Approved Prices calculator keeps its original closure-owned
     price-tier state. It is intentionally not replaced here. The main
     dropdown performance gains come from preventing repeated customer,
     company-link and Admin document option rebuilds. */

  /* -------------------------------------------------------
     Integrate with existing view/refresh chain.
     ------------------------------------------------------- */
  const showViewV1030=window.showView;
  if(typeof showViewV1030==='function'){
    window.showView=function(id){
      const r=showViewV1030.apply(this,arguments);

      if(id==='branchportal'){
        ensurePortalSOUIV1030();
        restorePortalModeV1030();
      }

      return r;
    };

    try{showView=window.showView}catch(_){}
  }

  const refreshAllV1030=window.refreshAll;
  if(typeof refreshAllV1030==='function'){
    window.refreshAll=function(){
      const r=refreshAllV1030.apply(this,arguments);

      if($('branchportal')?.classList.contains('active') && portalMode==='sales'){
        bpSoRefreshV1030();
      }

      return r;
    };

    try{refreshAll=window.refreshAll}catch(_){}
  }

  /* Dedicated cloud realtime updates may arrive while the portal is open. */
  const renderSOInternalV1030=window.renderSalesOrders91;
  if(typeof renderSOInternalV1030==='function'){
    window.renderSalesOrders91=function(){
      const r=renderSOInternalV1030.apply(this,arguments);

      if($('branchportal')?.classList.contains('active') && portalMode==='sales'){
        renderMySalesOrdersV1030();
      }

      return r;
    };

    try{renderSalesOrders91=window.renderSalesOrders91}catch(_){}
  }

  ensurePortalSOUIV1030();

  if($('branchportal')?.classList.contains('active')){
    restorePortalModeV1030();
  }

})();
