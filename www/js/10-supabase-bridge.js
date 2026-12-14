
/* SPGS Supabase bridge - cloud persistence + application-user table.
   Business/pricing/document logic above is intentionally left unchanged. */
(function(){
  const SPGS_REST='https://qyxgamverzdmhtvezbft.supabase.co/rest/v1';
  const SPGS_WORKSPACE='softcreation_main';
  const SPGS_KEY_STORE='spgs_supabase_browser_key_v1';
  const SPGS_LOCAL_KEYS=['sc_qpi_v85_branch_portal_clean','sc_qpi_v84_clean_release_20260917'];
let spgsReady=false,
    spgsBootError=null,
    spgsSaveTimer=null,
    spgsSaving=false,
    spgsSaveAgain=false,
    spgsLastUsersJson='',
    spgsProductionJson='',
    spgsProductionClient=null,
    spgsProductionChannel=null,
    spgsPurchaseChannel=null,
    spgsPurchaseCloudReady=false,
    spgsQuoteRequestChannel=null,
    spgsQuoteRequestCloudReady=false,
    spgsSalesOrderChannel=null,
    spgsSalesOrderCloudReady=false,
    spgsFulfilmentChannel=null,
    spgsFulfilmentCloudReady=false,
    spgsEntityChannel=null,
    spgsEntityStoreReady=false,
    spgsEntityHashes={},
    spgsEntityUiTimer=null;

  const SPGS_DEFAULT_ANON_KEY='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF5eGdhbXZlcnpkbWh0dmV6YmZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc4NjUwMDgsImV4cCI6MjA4MzQ0MTAwOH0.HQhMiD8DwMHMoHj0JtVIXCXhJArfiNnwMfz3a8Z5jyk';
  function spgsApiKey(){
    let key=(localStorage.getItem(SPGS_KEY_STORE)||'').trim();
    if(!key || key.indexOf('eyJ')===-1){
      key=window.SPGS_SUPABASE_ANON_KEY || SPGS_DEFAULT_ANON_KEY;
      try{ localStorage.setItem(SPGS_KEY_STORE,key); }catch(e){}
    }
    return key;
  }
  function spgsHeaders(extra={}){
    const key=spgsApiKey();
    if(!key)throw new Error('Supabase key is not configured.');
    const h={apikey:key,...extra};
    if(key.startsWith('eyJ'))h.Authorization='Bearer '+key;
    return h;
  }
  let spgsProductionSeen={};
  let spgsProductionSeenReady=false;


async function spgsLoadProductionSeen(){
    spgsProductionSeen={};
    spgsProductionSeenReady=false;
    const username=currentUser?.username;
    if(!username)return;
    try{
        const rows=await spgsFetch(
            `/spgs_production_seen?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}&username=eq.${encodeURIComponent(username)}&select=production_id,seen_at`
        );
        (rows||[]).forEach(row=>{spgsProductionSeen[row.production_id]=row.seen_at});
        spgsProductionSeenReady=true;
    }catch(e){
        console.error('Production seen status load failed',e);
    }
}


function spgsProductionIsUnread(r){

    if(
        !spgsProductionSeenReady ||
        !currentUser?.username ||
        !r?.id ||
        !r?._spgsUpdatedAt
    ){
        return false;
    }

    const updated=
        Date.parse(r._spgsUpdatedAt)||0;

    const seen=
        Date.parse(
            spgsProductionSeen[r.id]||''
        )||0;

    return updated>seen;
}


async function spgsMarkProductionSeen(id){

    const username=
        currentUser?.username;

    if(!username || !id)return;

    const job=(state.productionRequests||[]).find(x=>x.id===id);
    const seenAt=job?._spgsUpdatedAt || new Date().toISOString();


    // Immediately remove GIF from screen.
    spgsProductionSeen[id]=seenAt;

    try{
        renderProductionBoard();
    }catch(e){}


    try{

        await spgsFetch(
            '/spgs_production_seen' +
            '?on_conflict=workspace,production_id,username',
            {
                method:'POST',

                headers:{
                    'Content-Type':'application/json',
                    'Prefer':
                      'resolution=merge-duplicates,return=minimal'
                },

                body:JSON.stringify({
                    workspace:SPGS_WORKSPACE,
                    production_id:id,
                    username:username,
                    seen_at:seenAt
                })
            }
        );

    }catch(e){

        console.error(
            'Production seen save failed',
            e
        );
    }
}


window.spgsProductionIsUnread=
    spgsProductionIsUnread;

window.spgsMarkProductionSeen=
    spgsMarkProductionSeen;

window.spgsLoadProductionSeen=
    spgsLoadProductionSeen;
  async function spgsFetch(path,options={}){
    const res=await fetch(SPGS_REST+path,{...options,headers:spgsHeaders(options.headers||{})});
    if(!res.ok){const body=await res.text().catch(()=>res.statusText);throw new Error(`Supabase ${res.status}: ${body.slice(0,500)}`)}
    if(res.status===204)return null;
    const text=await res.text();return text?JSON.parse(text):null;
  }
  window.spgsUploadPODocumentNov3=async function(file,quoteId){
    if(!file||!file.size)return null;
    if(file.size>10*1024*1024)throw new Error('The PO document exceeds 10 MB.');
    const allowed={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
    const ext=allowed[file.type];
    if(!ext)throw new Error('Only PDF, JPG, PNG and WebP documents are accepted.');
    const cleanId=String(quoteId||'quote').replace(/[^a-zA-Z0-9_-]/g,'_');
    const path=cleanId+'/'+(crypto.randomUUID?crypto.randomUUID():String(Date.now()))+'.'+ext;
    const base='https://qyxgamverzdmhtvezbft.supabase.co/storage/v1/object/customer-po-documents/';
    const res=await fetch(base+path,{method:'POST',headers:spgsHeaders({'Content-Type':file.type,'x-upsert':'false'}),body:file});
    if(!res.ok)throw new Error('Storage '+res.status+': '+(await res.text()).slice(0,240));
    return {bucket:'customer-po-documents',path,name:file.name,size:file.size,mime:file.type,uploadedAt:new Date().toISOString()};
  };
  // Cancellation requires the existing SPGS password; verification occurs inside Supabase.
  window.spgsCancelSalesOrderRPCV2=async (args)=>spgsFetch('/rpc/softcreation_cancel_sales_order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});
  // Read-only cancellation status for the separate Sales Orders list.
  window.spgsReadCancelledSOStatusesV54=async function(){
    const rows=await spgsFetch('/softcreation_sales_orders?select=source_so_id,cancelled_at&cancelled_at=not.is.null&limit=1000');
    return Array.isArray(rows)?rows:[];
  };
  // Stores-origin orders are intentionally READ-ONLY and are never inserted into state.salesOrders.
  window.spgsReadStoresOrdersV4=async function(username){
    const filter=username?'&created_by_username=eq.'+encodeURIComponent(username):'';
    const rows=await spgsFetch('/softcreation_orders?select=id,order_no,pi_no,customer_id,customer_name,created_by_username,created_at,order_status,grand_total,po_ref&order=created_at.desc&limit=300'+filter);
    return Array.isArray(rows)?rows:[];
  };
  window.spgsReadStoresOrderLinesV4=async function(id){
    // UUID is validated before inclusion in PostgREST URL.
    if(!/^[a-f0-9-]{36}$/i.test(String(id)))throw new Error('Invalid order ID');
    const rows=await spgsFetch('/softcreation_order_lines?order_id=eq.'+encodeURIComponent(id)+'&select=line_no,description,size_label,material,layout,pcs_per_roll,qty,unit,unit_price&order=line_no.asc');
    return Array.isArray(rows)?rows:[];
  };
  function spgsUserFromRow(r){
    const base={id:r.id,username:r.username,password:r.password,display:r.display,role:r.role,active:r.active!==false,permissions:Array.isArray(r.permissions)?r.permissions:[],priceCategoryIds:Array.isArray(r.price_category_ids)?r.price_category_ids:[],quoteHandler:r.quote_handler||'',companyLinkType:r.company_link_type||'',companyLinkId:r.company_link_id||'',lastPortalCustomerKey:r.last_portal_customer_key||''};
    return {...(r.extra&&typeof r.extra==='object'?r.extra:{}),...base};
  }
  function spgsUserToRow(u){
    const known=new Set(['id','username','password','display','role','active','permissions','priceCategoryIds','quoteHandler','companyLinkType','companyLinkId','lastPortalCustomerKey']);
    const extra={};Object.keys(u||{}).forEach(k=>{if(!known.has(k))extra[k]=u[k]});
    return {id:u.id,username:u.username,password:String(u.password??''),display:u.display||u.username||'',role:u.role||'user',active:u.active!==false,permissions:Array.isArray(u.permissions)?u.permissions:[],price_category_ids:Array.isArray(u.priceCategoryIds)?u.priceCategoryIds:[],quote_handler:u.quoteHandler||null,company_link_type:u.companyLinkType||null,company_link_id:u.companyLinkId||null,last_portal_customer_key:u.lastPortalCustomerKey||null,extra,updated_at:new Date().toISOString()};
  }
  // ------------------------------------------------------------------
  // v1.0.10 Per-record realtime entity store
  // Prevents a stale browser from replacing the entire shared application
  // payload. Each mutable business record is stored independently.
  // ------------------------------------------------------------------
  const SPGS_ENTITY_ARRAYS=[
    'customers','items','devices','productItems','priceCategories','docs',
    'approvals','audit','introducers','commissionPayments','notifications','grns'
  ];
  const SPGS_ENTITY_SINGLETONS=['settings','counters'];

  function spgsEntityKey(type,id){return `${type}::${id}`}
  function spgsEntityCleanPayload(value){
    const x=JSON.parse(JSON.stringify(value??{}));
    if(x&&typeof x==='object')delete x._spgsUpdatedAt;
    return x;
  }
  function spgsEntitySignature(value,sortOrder=0){return JSON.stringify({payload:spgsEntityCleanPayload(value),sort_order:Number(sortOrder)||0})}
  function spgsEnsureEntityIds(){
    SPGS_ENTITY_ARRAYS.forEach(type=>{
      const arr=Array.isArray(state[type])?state[type]:(state[type]=[]);
      arr.forEach((row,i)=>{
        if(row&&typeof row==='object'&&!row.id){
          row.id=uid(`ent_${type.slice(0,4)}`);
        }
      });
    });
    state.settings=state.settings||{};
    state.counters=state.counters||{};
  }
  function spgsEntityRowsFromState(){
    spgsEnsureEntityIds();
    const rows=[];
    SPGS_ENTITY_ARRAYS.forEach(type=>{
      (state[type]||[]).forEach((row,index)=>{
        if(!row?.id)return;
        rows.push({entity_type:type,id:String(row.id),payload:spgsEntityCleanPayload(row),sort_order:index});
      });
    });
    SPGS_ENTITY_SINGLETONS.forEach(type=>{
      rows.push({entity_type:type,id:'singleton',payload:spgsEntityCleanPayload(state[type]||{}),sort_order:0});
    });
    return rows;
  }
  async function spgsLoadEntityMeta(){
    const rows=await spgsFetch(`/spgs_entity_store_meta?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}&select=workspace,initialized_at&limit=1`);
    return rows?.[0]||null;
  }
  async function spgsSetEntityMeta(){
    await spgsFetch('/spgs_entity_store_meta?on_conflict=workspace',{
      method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},
      body:JSON.stringify([{workspace:SPGS_WORKSPACE,initialized_at:new Date().toISOString()}])
    });
  }
  async function spgsLoadEntities(){
    const rows=await spgsFetch(`/spgs_entities?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}&select=entity_type,id,payload,sort_order,updated_at&order=entity_type.asc,sort_order.asc,updated_at.asc`);
    return rows||[];
  }
  function spgsApplyEntityRows(rows,{replace=true}={}){
    if(replace){
      spgsEntityHashes={};
      SPGS_ENTITY_ARRAYS.forEach(type=>{state[type]=[]});
    }
    const grouped={};
    (rows||[]).forEach(row=>{
      const type=row.entity_type,id=String(row.id||'');
      if(!type||!id)return;
      const payload=spgsEntityCleanPayload(row.payload||{});
      if(type==='settings'){
        state.settings=(typeof DEFAULT_SETTINGS==='object')?{...DEFAULT_SETTINGS,...payload}:payload;
      }else if(type==='counters'){
        state.counters=payload||{};
      }else if(SPGS_ENTITY_ARRAYS.includes(type)){
        if(payload&&typeof payload==='object'&&!payload.id)payload.id=id;
        grouped[type]=grouped[type]||[];
        grouped[type].push({payload,sort_order:Number(row.sort_order)||0});
      }
      spgsEntityHashes[spgsEntityKey(type,id)]=spgsEntitySignature(payload,row.sort_order);
    });
    Object.keys(grouped).forEach(type=>{state[type]=grouped[type].sort((a,b)=>a.sort_order-b.sort_order).map(x=>x.payload)});
    SPGS_ENTITY_ARRAYS.forEach(type=>{state[type]=state[type]||[]});
    state.settings=state.settings||{};
    state.counters=state.counters||{};
  }
  async function spgsSeedEntityStoreFromState(){
    const rows=spgsEntityRowsFromState();
    if(rows.length){
      const now=new Date().toISOString(),by=currentUser?.username||'migration';
      const dbRows=rows.map(r=>({workspace:SPGS_WORKSPACE,entity_type:r.entity_type,id:r.id,payload:r.payload,sort_order:r.sort_order||0,updated_at:now,updated_by:by}));
      await spgsFetch('/spgs_entities?on_conflict=workspace,entity_type,id',{
        method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(dbRows)
      });
    }
    await spgsSetEntityMeta();
  }
  async function spgsBootstrapEntityStore(){
    try{
      let meta=await spgsLoadEntityMeta();
      let rows=await spgsLoadEntities();
      if(!meta){
        // Deployment-order fallback. The supplied SQL normally performs this
        // migration before the HTML is deployed. If it did not, seed once from
        // the currently loaded legacy state instead of dropping any records.
        if(!rows.length){
          await spgsSeedEntityStoreFromState();
          rows=await spgsLoadEntities();
        }else{
          await spgsSetEntityMeta();
        }
      }
      if(rows.length)spgsApplyEntityRows(rows,{replace:true});
      else{
        // Empty is valid for array collections; keep settings/counters and
        // initialise hashes from the current state.
        spgsEntityHashes={};
        spgsEntityRowsFromState().forEach(r=>{spgsEntityHashes[spgsEntityKey(r.entity_type,r.id)]=spgsEntitySignature(r.payload,r.sort_order)});
      }
      spgsEntityStoreReady=true;
      return true;
    }catch(e){
      spgsEntityStoreReady=false;
      console.warn('Per-record entity store is not ready. Run spgs_data_integrity_v110.sql.',e);
      return false;
    }
  }
  async function spgsSyncEntities(force=false){
    if(!spgsEntityStoreReady)return;
    const rows=spgsEntityRowsFromState();
    const currentKeys=new Set(rows.map(r=>spgsEntityKey(r.entity_type,r.id)));
    const changed=[];
    const now=new Date().toISOString(),by=currentUser?.username||'system';
    for(const r of rows){
      const key=spgsEntityKey(r.entity_type,r.id),sig=spgsEntitySignature(r.payload,r.sort_order);
      if(!force&&spgsEntityHashes[key]===sig)continue;
      changed.push({workspace:SPGS_WORKSPACE,entity_type:r.entity_type,id:r.id,payload:r.payload,sort_order:r.sort_order||0,updated_at:now,updated_by:by});
    }
    if(changed.length){
      await spgsFetch('/spgs_entities?on_conflict=workspace,entity_type,id',{
        method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(changed)
      });
      changed.forEach(r=>{spgsEntityHashes[spgsEntityKey(r.entity_type,r.id)]=spgsEntitySignature(r.payload,r.sort_order)});
    }
    // IMPORTANT: Never infer cloud deletions from the current in-memory array.
    // UI pagination and per-user visibility temporarily replace state.docs /
    // state.customers with subsets. A concurrent sync could otherwise DELETE
    // legitimate records from spgs_entities. Cloud deletion requires a separate
    // explicit, permission-checked operation (not performed by this autosync).

  }
  // Confirm critical business records in Supabase before telling a user a
  // quotation was saved. Does not delete, replace other records or alter owner.
  window.spgsConfirmDocumentSavedV1131=async function(id){
    if(!spgsReady||!spgsEntityStoreReady)throw new Error('Cloud entity storage is offline. The draft remains in this browser.');
    const d=(state.docs||[]).find(x=>String(x.id)===String(id));
    if(!d)throw new Error('Document not found in the current session');
    const now=new Date().toISOString();
    const username=currentUser?.username||'system';
    const entities=[{entity_type:'docs',payload:d}];
    const customer=(state.customers||[]).find(x=>String(x.id)===String(d.customerId));
    if(customer)entities.unshift({entity_type:'customers',payload:customer});
    const rows=entities.map((r,i)=>({
      workspace:SPGS_WORKSPACE,entity_type:r.entity_type,id:String(r.payload.id),
      payload:spgsEntityCleanPayload(r.payload),sort_order:0,
      updated_at:now,updated_by:username
    }));
    await spgsFetch('/spgs_entities?on_conflict=workspace,entity_type,id',{
      method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},
      body:JSON.stringify(rows)
    });
    const found=await spgsFetch(`/spgs_entities?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}&entity_type=eq.docs&id=eq.${encodeURIComponent(String(id))}&select=id,payload&limit=1`);
    if(!Array.isArray(found)||String(found[0]?.id)!==String(id) ||
       String(found[0]?.payload?.serial||'')!==String(d.serial||'')){
      throw new Error('Cloud verification failed; document is preserved locally');
    }
    rows.forEach(r=>{
      spgsEntityHashes[spgsEntityKey(r.entity_type,r.id)]=spgsEntitySignature(r.payload,r.sort_order);
    });
    return true;
  };
  function spgsApplyEntityRealtime(change){
    const oldRow=change.old||{},newRow=change.new||{};
    const row=change.eventType==='DELETE'?oldRow:newRow;
    const type=row.entity_type,id=String(row.id||'');
    if(!type||!id)return;
    const key=spgsEntityKey(type,id);
    if(change.eventType==='DELETE'){
      if(SPGS_ENTITY_ARRAYS.includes(type))state[type]=(state[type]||[]).filter(x=>String(x?.id)!==id);
      delete spgsEntityHashes[key];
    }else{
      const payload=spgsEntityCleanPayload(newRow.payload||{});
      if(type==='settings')state.settings=(typeof DEFAULT_SETTINGS==='object')?{...DEFAULT_SETTINGS,...payload}:payload;
      else if(type==='counters')state.counters=payload||{};
      else if(SPGS_ENTITY_ARRAYS.includes(type)){
        if(payload&&typeof payload==='object'&&!payload.id)payload.id=id;
        const arr=state[type]=state[type]||[],i=arr.findIndex(x=>String(x?.id)===id);
        if(i>=0)arr.splice(i,1);
        const at=Math.max(0,Math.min(Number(newRow.sort_order)||0,arr.length));
        arr.splice(at,0,payload);
      }
      spgsEntityHashes[key]=spgsEntitySignature(payload,newRow.sort_order);
    }
    spgsWriteLocal();
    clearTimeout(spgsEntityUiTimer);
    spgsEntityUiTimer=setTimeout(()=>{
      try{refreshAll()}catch(e){}
    },120);
  }
  async function spgsStartEntityRealtime(){
    if(!spgsEntityStoreReady||!spgsProductionClient)return;
    if(spgsEntityChannel){try{await spgsProductionClient.removeChannel(spgsEntityChannel)}catch(e){}}
    spgsEntityChannel=spgsProductionClient.channel('spgs-entities-'+SPGS_WORKSPACE)
      .on('postgres_changes',{event:'*',schema:'public',table:'spgs_entities',filter:`workspace=eq.${SPGS_WORKSPACE}`},spgsApplyEntityRealtime)
      .subscribe(status=>console.log('Entity realtime status:',status));
  }

  function spgsCloudPayload(){
    const copy=JSON.parse(JSON.stringify(state));
    delete copy.productionRequests;
    delete copy.purchaseOrders;
    // Live-safe migration: only remove quoteRequests from the legacy shared
    // payload after the dedicated realtime table has been confirmed available.
    if(spgsQuoteRequestCloudReady)delete copy.quoteRequests;
    // v1.0.9 live-safe isolation: keep these in legacy shared state until
    // their dedicated tables have been confirmed available.
    if(spgsSalesOrderCloudReady)delete copy.salesOrders;
    if(spgsFulfilmentCloudReady)delete copy.dealerFulfilments;
    // v1.0.10: once the per-record store is available, never place mutable
    // masters/documents back into the giant shared JSON row.
    if(spgsEntityStoreReady){
      SPGS_ENTITY_ARRAYS.forEach(k=>delete copy[k]);
      SPGS_ENTITY_SINGLETONS.forEach(k=>delete copy[k]);
    }
    delete copy.users;
    copy.current=null;
    return copy;
  }
let spgsProductionHashes={};

function spgsCleanProductionPayload(r){
    const x={...r};
    delete x._spgsUpdatedAt;
    return x;
}

function spgsProductionSignature(r){
    return JSON.stringify(spgsCleanProductionPayload(r));
}

async function spgsLoadProduction(){

    const rows=await spgsFetch(
        `/spgs_production_requests` +
        `?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}` +
        `&select=id,payload,updated_at` +
        `&order=updated_at.desc`
    );

    const jobs=(rows||[])
        .map(row=>({
            ...(row.payload||{}),
            _spgsUpdatedAt:row.updated_at
        }))
        .filter(x=>x.id);

    spgsProductionHashes={};

    jobs.forEach(r=>{
        spgsProductionHashes[r.id]=
            spgsProductionSignature(r);
    });

    return jobs;
}
async function spgsSyncProduction(force=false){

    state.productionRequests=
        state.productionRequests||[];

    const changed=[];

    for(const r of state.productionRequests){

        if(!r?.id)continue;

        const payload=
            spgsCleanProductionPayload(r);

        const sig=
            JSON.stringify(payload);

        if(
            !force &&
            spgsProductionHashes[r.id]===sig
        ){
            continue;
        }

        changed.push({
            workspace:SPGS_WORKSPACE,
            id:r.id,
            order_no:r.orderNo||'',
            status:r.status||'Requested',
            owner_user:r.ownerUser||'',
            payload:payload,
            updated_at:new Date().toISOString()
        });
    }

    if(!changed.length)return;

    await spgsFetch(
        '/spgs_production_requests' +
        '?on_conflict=workspace,id',
        {
            method:'POST',
            headers:{
                'Content-Type':'application/json',
                'Prefer':
                  'resolution=merge-duplicates,return=minimal'
            },
            body:JSON.stringify(changed)
        }
    );

    changed.forEach(row=>{
        spgsProductionHashes[row.id]=
            JSON.stringify(row.payload);
    });
}

let spgsQuoteRequestHashes={};

function spgsCleanQuoteRequestPayload(r){
    const x={...r};
    delete x._spgsUpdatedAt;
    return x;
}

function spgsQuoteRequestSignature(r){
    return JSON.stringify(spgsCleanQuoteRequestPayload(r));
}

async function spgsLoadQuoteRequests(){
    const rows=await spgsFetch(
        `/spgs_quote_requests`+
        `?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}`+
        `&select=id,payload,updated_at`+
        `&order=updated_at.desc`
    );

    const list=(rows||[])
        .map(row=>({
            ...(row.payload||{}),
            _spgsUpdatedAt:row.updated_at
        }))
        .filter(x=>x.id);

    spgsQuoteRequestHashes={};
    list.forEach(r=>{
        spgsQuoteRequestHashes[r.id]=spgsQuoteRequestSignature(r);
    });

    spgsQuoteRequestCloudReady=true;
    return list;
}

async function spgsSyncQuoteRequests(force=false){
    if(!spgsQuoteRequestCloudReady)return;

    state.quoteRequests=state.quoteRequests||[];
    const changed=[];

    for(const r of state.quoteRequests){
        if(!r?.id)continue;

        const payload=spgsCleanQuoteRequestPayload(r);
        const sig=JSON.stringify(payload);

        if(!force && spgsQuoteRequestHashes[r.id]===sig)continue;

        const updated_at=new Date().toISOString();

        changed.push({
            workspace:SPGS_WORKSPACE,
            id:r.id,
            request_no:r.requestNo||'',
            status:r.status||'Pending',
            requester:r.requester||'',
            handler:r.handler||'',
            payload,
            updated_at
        });
    }

    if(!changed.length)return;

    await spgsFetch(
        '/spgs_quote_requests?on_conflict=workspace,id',
        {
            method:'POST',
            headers:{
                'Content-Type':'application/json',
                'Prefer':'resolution=merge-duplicates,return=minimal'
            },
            body:JSON.stringify(changed)
        }
    );

    changed.forEach(row=>{
        spgsQuoteRequestHashes[row.id]=JSON.stringify(row.payload);
        const r=state.quoteRequests.find(x=>x.id===row.id);
        if(r)r._spgsUpdatedAt=row.updated_at;
    });
}

async function spgsStartQuoteRequestsRealtime(){
    if(!spgsQuoteRequestCloudReady||!spgsProductionClient)return;

    spgsQuoteRequestChannel=spgsProductionClient
        .channel('spgs-quote-requests-'+SPGS_WORKSPACE)
        .on(
            'postgres_changes',
            {
                event:'*',
                schema:'public',
                table:'spgs_quote_requests',
                filter:`workspace=eq.${SPGS_WORKSPACE}`
            },
            change=>{
                state.quoteRequests=state.quoteRequests||[];

                if(change.eventType==='DELETE'){
                    const id=change.old?.id;
                    if(id){
                        state.quoteRequests=state.quoteRequests.filter(x=>x.id!==id);
                        delete spgsQuoteRequestHashes[id];
                    }
                }else{
                    const incoming={
                        ...(change.new?.payload||{}),
                        _spgsUpdatedAt:change.new?.updated_at||new Date().toISOString()
                    };

                    if(!incoming.id)return;

                    const i=state.quoteRequests.findIndex(x=>x.id===incoming.id);
                    if(i>=0)state.quoteRequests[i]=incoming;
                    else state.quoteRequests.unshift(incoming);

                    spgsQuoteRequestHashes[incoming.id]=spgsQuoteRequestSignature(incoming);
                }

                spgsWriteLocal();

                try{
                    if($('quoterequests')?.classList.contains('active'))renderBranchRequests();
                    if($('branchportal')?.classList.contains('active'))renderMyBranchRequests();
                    if(typeof window.spgsRenderPendingRequestsInQuotationsBanner==='function')window.spgsRenderPendingRequestsInQuotationsBanner();
                }catch(e){
                    console.warn('Quote Requests realtime render failed',e);
                }

                console.log(
                    'Quote Requests realtime:',
                    change.eventType,
                    change.new?.request_no||change.old?.request_no||''
                );
            }
        )
        .subscribe(status=>console.log('Quote Requests realtime status:',status));
}


// -----------------------------------------------------------------------------
// v1.0.9 - Repeat Sales Orders + Order Fulfilment dedicated realtime persistence
// -----------------------------------------------------------------------------
let spgsSalesOrderHashes={};
let spgsFulfilmentHashes={};

function spgsCleanV109Payload(r){
  const x={...r};
  delete x._spgsUpdatedAt;
  return x;
}
function spgsV109Signature(r){return JSON.stringify(spgsCleanV109Payload(r))}

async function spgsLoadSalesOrders(){
  const rows=await spgsFetch(`/spgs_sales_orders?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}&select=id,payload,updated_at&order=updated_at.desc`);
  const list=(rows||[]).map(row=>({...(row.payload||{}),_spgsUpdatedAt:row.updated_at})).filter(x=>x.id);
  spgsSalesOrderHashes={};
  list.forEach(r=>spgsSalesOrderHashes[r.id]=spgsV109Signature(r));
  spgsSalesOrderCloudReady=true;
  return list;
}

async function spgsSyncSalesOrders(force=false){
  state.salesOrders=state.salesOrders||[];
  const changed=[];
  for(const r of state.salesOrders){
    if(r?.recoveredStoresOrder===true || r?.readOnly===true)continue; // Imported visibility rows are never written back.
    if(!r?.id)continue;
    const payload=spgsCleanV109Payload(r),sig=JSON.stringify(payload);
    if(!force&&spgsSalesOrderCloudReady&&spgsSalesOrderHashes[r.id]===sig)continue;
    const updated_at=new Date().toISOString();
    changed.push({
      workspace:SPGS_WORKSPACE,
      id:r.id,
      so_no:r.soNo||'',
      customer_name:r.customerName||'',
      erp_status:r.erpStatus||'Pending ERP Sync',
      owner_user:r.ownerUser||'',
      payload,
      updated_at
    });
  }
  if(!changed.length)return;
  await spgsFetch('/spgs_sales_orders?on_conflict=workspace,id',{
    method:'POST',
    headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},
    body:JSON.stringify(changed)
  });
  spgsSalesOrderCloudReady=true;
  changed.forEach(row=>{
    spgsSalesOrderHashes[row.id]=JSON.stringify(row.payload);
    const x=state.salesOrders.find(y=>y.id===row.id);if(x)x._spgsUpdatedAt=row.updated_at;
  });
}

async function spgsLoadOrderFulfilments(){
  const rows=await spgsFetch(`/spgs_order_fulfilments?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}&select=id,payload,updated_at&order=updated_at.desc`);
  const list=(rows||[]).map(row=>({...(row.payload||{}),_spgsUpdatedAt:row.updated_at})).filter(x=>x.id);
  spgsFulfilmentHashes={};
  list.forEach(r=>spgsFulfilmentHashes[r.id]=spgsV109Signature(r));
  spgsFulfilmentCloudReady=true;
  return list;
}

async function spgsSyncOrderFulfilments(force=false){
  if(!spgsFulfilmentCloudReady)return;
  state.dealerFulfilments=state.dealerFulfilments||[];
  const changed=[];
  for(const r of state.dealerFulfilments){
    if(!r?.id)continue;
    const payload=spgsCleanV109Payload(r),sig=JSON.stringify(payload);
    if(!force&&spgsFulfilmentHashes[r.id]===sig)continue;
    const updated_at=new Date().toISOString();
    const statuses=(r.consignments||[]).map(c=>c.status||'').filter(Boolean);
    const status=statuses.length&&statuses.every(x=>x==='Delivered')?'Delivered':
      statuses.some(x=>['Handed to Courier','In Transit'].includes(x))?'In Transit':
      statuses.some(x=>x==='Ready for Dispatch')?'Ready for Dispatch':'Active';
    changed.push({
      workspace:SPGS_WORKSPACE,
      id:r.id,
      plan_no:r.planNo||'',
      source_type:r.sourceType||'PI',
      source_serial:r.sourceSerial||r.piSerial||'',
      status,
      owner_user:r.ownerUser||'',
      payload,
      updated_at
    });
  }
  if(!changed.length)return;
  await spgsFetch('/spgs_order_fulfilments?on_conflict=workspace,id',{
    method:'POST',
    headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},
    body:JSON.stringify(changed)
  });
  changed.forEach(row=>{
    spgsFulfilmentHashes[row.id]=JSON.stringify(row.payload);
    const x=state.dealerFulfilments.find(y=>y.id===row.id);if(x)x._spgsUpdatedAt=row.updated_at;
  });
}

async function spgsStartSalesOrdersRealtime(){
  if(!spgsSalesOrderCloudReady||!spgsProductionClient)return;
  spgsSalesOrderChannel=spgsProductionClient.channel('spgs-sales-orders-'+SPGS_WORKSPACE)
    .on('postgres_changes',{event:'*',schema:'public',table:'spgs_sales_orders',filter:`workspace=eq.${SPGS_WORKSPACE}`},change=>{
      state.salesOrders=state.salesOrders||[];
      if(change.eventType==='DELETE'){
        const id=change.old?.id;if(id){state.salesOrders=state.salesOrders.filter(x=>x.id!==id);delete spgsSalesOrderHashes[id]}
      }else{
        const incoming={...(change.new?.payload||{}),_spgsUpdatedAt:change.new?.updated_at||new Date().toISOString()};
        if(!incoming.id)return;
        const i=state.salesOrders.findIndex(x=>x.id===incoming.id);
        if(i>=0)state.salesOrders[i]=incoming;else state.salesOrders.unshift(incoming);
        spgsSalesOrderHashes[incoming.id]=spgsV109Signature(incoming);
      }
      spgsWriteLocal();
      try{if($('salesorders')?.classList.contains('active')&&window.renderSalesOrders91)window.renderSalesOrders91()}catch(e){console.warn('Sales Orders realtime render failed',e)}
      try{window.bpSoRealtimeRefreshV1032?.('sales-order')}catch(e){console.warn('Portal Sales Order realtime render failed',e)}
    }).subscribe(status=>console.log('Sales Orders realtime status:',status));
}

async function spgsStartFulfilmentRealtime(){
  if(!spgsFulfilmentCloudReady||!spgsProductionClient)return;
  spgsFulfilmentChannel=spgsProductionClient.channel('spgs-order-fulfilments-'+SPGS_WORKSPACE)
    .on('postgres_changes',{event:'*',schema:'public',table:'spgs_order_fulfilments',filter:`workspace=eq.${SPGS_WORKSPACE}`},change=>{
      state.dealerFulfilments=state.dealerFulfilments||[];
      if(change.eventType==='DELETE'){
        const id=change.old?.id;if(id){state.dealerFulfilments=state.dealerFulfilments.filter(x=>x.id!==id);delete spgsFulfilmentHashes[id]}
      }else{
        const incoming={...(change.new?.payload||{}),_spgsUpdatedAt:change.new?.updated_at||new Date().toISOString()};
        if(!incoming.id)return;
        const i=state.dealerFulfilments.findIndex(x=>x.id===incoming.id);
        if(i>=0)state.dealerFulfilments[i]=incoming;else state.dealerFulfilments.unshift(incoming);
        spgsFulfilmentHashes[incoming.id]=spgsV109Signature(incoming);
      }
      spgsWriteLocal();
      try{if($('dealerfulfilment')?.classList.contains('active')&&window.renderDealerFulfilment)window.renderDealerFulfilment()}catch(e){console.warn('Order Fulfilment realtime render failed',e)}
      try{window.bpSoRealtimeRefreshV1032?.('fulfilment')}catch(e){console.warn('Portal fulfilment realtime render failed',e)}
    }).subscribe(status=>console.log('Order Fulfilment realtime status:',status));
}

let spgsPurchaseHashes={};
function spgsCleanPurchasePayload(r){const x={...r};delete x._spgsUpdatedAt;return x}
function spgsPurchaseSignature(r){return JSON.stringify(spgsCleanPurchasePayload(r))}
async function spgsLoadPurchaseOrders(){
  const rows=await spgsFetch(`/spgs_purchase_orders?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}&select=id,payload,updated_at&order=updated_at.desc`);
  const list=(rows||[]).map(row=>({...(row.payload||{}),_spgsUpdatedAt:row.updated_at})).filter(x=>x.id);spgsPurchaseHashes={};list.forEach(r=>spgsPurchaseHashes[r.id]=spgsPurchaseSignature(r));spgsPurchaseCloudReady=true;return list
}
async function spgsSyncPurchaseOrders(force=false){
  if(!spgsPurchaseCloudReady)return;state.purchaseOrders=state.purchaseOrders||[];const changed=[];for(const r of state.purchaseOrders){if(!r?.id)continue;const payload=spgsCleanPurchasePayload(r),sig=JSON.stringify(payload);if(!force&&spgsPurchaseHashes[r.id]===sig)continue;const updated_at=new Date().toISOString();changed.push({workspace:SPGS_WORKSPACE,id:r.id,po_no:r.poNo||'',supplier:r.supplier?.name||'',status:r.status||'Draft',created_by:r.createdBy||'',payload,updated_at})}if(!changed.length)return;await spgsFetch('/spgs_purchase_orders?on_conflict=workspace,id',{method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(changed)});changed.forEach(row=>{spgsPurchaseHashes[row.id]=JSON.stringify(row.payload);const p=state.purchaseOrders.find(x=>x.id===row.id);if(p)p._spgsUpdatedAt=row.updated_at})
}
async function spgsStartPurchaseOrdersRealtime(){
  if(!spgsPurchaseCloudReady||!spgsProductionClient)return;spgsPurchaseChannel=spgsProductionClient.channel('spgs-purchase-orders-'+SPGS_WORKSPACE).on('postgres_changes',{event:'*',schema:'public',table:'spgs_purchase_orders',filter:`workspace=eq.${SPGS_WORKSPACE}`},change=>{state.purchaseOrders=state.purchaseOrders||[];if(change.eventType==='DELETE'){const id=change.old?.id;if(id){state.purchaseOrders=state.purchaseOrders.filter(x=>x.id!==id);delete spgsPurchaseHashes[id]}}else{const incoming={...(change.new?.payload||{}),_spgsUpdatedAt:change.new?.updated_at||new Date().toISOString()};if(!incoming.id)return;const i=state.purchaseOrders.findIndex(x=>x.id===incoming.id);if(i>=0)state.purchaseOrders[i]=incoming;else state.purchaseOrders.unshift(incoming);spgsPurchaseHashes[incoming.id]=spgsPurchaseSignature(incoming)}spgsWriteLocal();try{if(window.refreshPOAutoCompleteLists)window.refreshPOAutoCompleteLists();if($('purchaseorders')?.classList.contains('active'))renderPurchaseOrders()}catch(e){console.warn('Purchase Orders realtime render failed',e)}}).subscribe(status=>console.log('Purchase Orders realtime status:',status))
}

async function spgsStartProductionRealtime(){

    const ok=await loadScript(
        'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
        ()=>window.supabase && window.supabase.createClient
    );

    if(!ok){
        throw new Error('Supabase Realtime library could not be loaded');
    }

    const key=spgsApiKey();

    spgsProductionClient=window.supabase.createClient(
        'https://qyxgamverzdmhtvezbft.supabase.co',
        key,
        {
            auth:{
                persistSession:false,
                autoRefreshToken:false,
                detectSessionInUrl:false
            }
        }
    );

    spgsProductionChannel=spgsProductionClient
        .channel('spgs-production-'+SPGS_WORKSPACE)

        .on(
            'postgres_changes',
            {
                event:'*',
                schema:'public',
                table:'spgs_production_requests',
                filter:`workspace=eq.${SPGS_WORKSPACE}`
            },

            change=>{

                state.productionRequests=state.productionRequests||[];

                // DELETE
                if(change.eventType==='DELETE'){

                    const id=change.old?.id;

                    if(id){
                        state.productionRequests=
                            state.productionRequests.filter(x=>x.id!==id);
                        delete spgsProductionHashes[id];
                        delete spgsProductionSeen[id];
                    }

                }

                // INSERT / UPDATE
                else{

                  const incoming={
    ...(change.new?.payload||{}),

    _spgsUpdatedAt:
        change.new?.updated_at ||
        new Date().toISOString()
};

                    if(!incoming || !incoming.id)return;

                    const index=
                        state.productionRequests.findIndex(
                            x=>x.id===incoming.id
                        );

                    if(index>=0){
                        state.productionRequests[index]=incoming;
                    }else{
                        state.productionRequests.unshift(incoming);
                    }
                    spgsProductionHashes[incoming.id]=spgsProductionSignature(incoming);
                }

                // Prevent the realtime event being written back again.
                spgsProductionJson=
                    JSON.stringify(state.productionRequests);

                // Keep local backup current.
                spgsWriteLocal();


                // Update Production screen immediately.
                try{
                    if(
                        $('production') &&
                        $('production').classList.contains('active')
                    ){
                        renderProductionBoard();
                    }
                }catch(e){
                    console.warn(
                        'Production board realtime render failed',
                        e
                    );
                }


                // Products summary uses the same realtime Production source.
                try{
                    if(
                        $('productionproducts') &&
                        $('productionproducts').classList.contains('active')
                    ){
                        renderProductionProducts();
                    }
                }catch(e){
                    console.warn(
                        'Products realtime render failed',
                        e
                    );
                }


                // Production dispatch information is also used here.
                try{
                    if(
                        $('stores') &&
                        $('stores').classList.contains('active')
                    ){
                        renderStoresQueueV8();
                    }
                }catch(e){}

                console.log(
                    'Production realtime:',
                    change.eventType,
                    change.new?.order_no ||
                    change.old?.order_no ||
                    ''
                );
            }
        )

        .subscribe(status=>{
            console.log(
                'Production realtime status:',
                status
            );

            if(status==='SUBSCRIBED'){
                console.log(
                    'SoftCreation Production realtime connected'
                );
            }
        });
}
  function spgsLocalPayload(compact=false){
    const copy=JSON.parse(JSON.stringify(state));
    copy.users=(copy.users||[]).map(u=>{const x={...u};delete x.password;return x});
    // Trim old audit logs in the localStorage mirror so local cache stays well under browser quota.
    // Cloud state in Supabase still retains the complete audit history.
    if(Array.isArray(copy.audit)&&copy.audit.length>150)copy.audit=copy.audit.slice(0,150);
    if(compact){
      copy.audit=[];
      if(Array.isArray(copy.notifications)&&copy.notifications.length>50)copy.notifications=copy.notifications.slice(0,50);
    }
    return copy;
  }
  function spgsWriteLocal(){
    try{
      // Store a single authoritative local copy instead of duplicating ~2.5MB across two keys.
      try{if(SPGS_LOCAL_KEYS[1])localStorage.removeItem(SPGS_LOCAL_KEYS[1]);}catch(_){}
      const primaryKey=SPGS_LOCAL_KEYS[0];
      try{
        localStorage.setItem(primaryKey,JSON.stringify(spgsLocalPayload(false)));
      }catch(quotaErr){
        localStorage.setItem(primaryKey,JSON.stringify(spgsLocalPayload(true)));
      }
    }catch(e){console.warn('SPGS local save failed',e)}
  }
  function spgsFreshness(x){
    if(!x||typeof x!=='object')return 0;
    let best=0;
    const auditAt=x.audit?.[0]?.at;if(auditAt)best=Math.max(best,Date.parse(auditAt)||0);
    (x.docs||[]).slice(0,25).forEach(d=>{best=Math.max(best,Date.parse(d.updatedAt||d.revisedAt||d.createdAt||d.created||0)||Number(d.created)||0)});
    (x.quoteRequests||[]).slice(0,25).forEach(r=>best=Math.max(best,Date.parse(r.createdAt||0)||0));
    return best;
  }
  function spgsBestLocal(){
    let best=null,bestScore=-1;
    for(const k of SPGS_LOCAL_KEYS){
      try{const raw=localStorage.getItem(k);if(!raw)continue;const x=JSON.parse(raw),score=spgsFreshness(x)+(k.includes('v85')?1:0);if(score>bestScore){best=x;bestScore=score}}catch(e){}
    }
    return best||JSON.parse(JSON.stringify(state));
  }
  // Track confirmed server values individually. Never re-upload every cached
  // account from a stale browser when an unrelated document is saved.
  const spgsConfirmedUserRows=new Map();
  function spgsUserSignature(u){
    const row=spgsUserToRow(u);
    delete row.updated_at;
    return JSON.stringify(row);
  }
  window.spgsSaveUserVerifiedV1132=async function(user,existing){
    if(!spgsReady)throw new Error('Cloud connection is not ready. Reopen SPGS after it connects.');
    if(!user?.id||!user?.username)throw new Error('User identity is missing.');
    const id=String(user.id);
    const row=spgsUserToRow(user);
    const expectedPermissions=JSON.stringify(row.permissions);
    const expectedCategories=JSON.stringify(row.price_category_ids);
    let result;
    if(existing){
      result=await spgsFetch('/spgs_users?id=eq.'+encodeURIComponent(id)+'&select=*',{
        method:'PATCH',
        headers:{'Content-Type':'application/json','Prefer':'return=representation'},
        body:JSON.stringify(row)
      });
    }else{
      result=await spgsFetch('/spgs_users?on_conflict=id&select=*',{
        method:'POST',
        headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=representation'},
        body:JSON.stringify(row)
      });
    }
    if(!Array.isArray(result)||result.length!==1||String(result[0].id)!==id){
      throw new Error('Supabase did not confirm one saved user record. Check access policy and retry.');
    }
    // Independent read-back confirms the persisted permissions, not just HTTP 200.
    const rows=await spgsFetch('/spgs_users?id=eq.'+encodeURIComponent(id)+'&select=*');
    const saved=Array.isArray(rows)?rows[0]:null;
    if(!saved||JSON.stringify(saved.permissions||[])!==expectedPermissions||
        JSON.stringify(saved.price_category_ids||[])!==expectedCategories||
        saved.role!==row.role||saved.display!==row.display||
        (saved.quote_handler||null)!==(row.quote_handler||null)||
        (saved.company_link_id||null)!==(row.company_link_id||null)||
        (saved.company_link_type||null)!==(row.company_link_type||null)){
      throw new Error('Cloud read-back does not match the submitted permissions. No success was reported.');
    }
    const confirmed=spgsUserFromRow(saved);
    spgsConfirmedUserRows.set(id,spgsUserSignature(confirmed));
    return confirmed;
  };
  async function spgsLoadUsers(){
    const rows=await spgsFetch('/spgs_users?select=*&order=created_at.asc');
    const users=(rows||[]).map(spgsUserFromRow);
    users.forEach(u=>spgsConfirmedUserRows.set(String(u.id),spgsUserSignature(u)));
    return users;
  }
  async function spgsSyncUsers(force=false){
    // Save only changed accounts. In particular, do not overwrite permissions
    // changed by another administrator when saving unrelated business records.
    const users=(state.users||[]).filter(u=>u?.id&&u?.username&&u?.password!==undefined);
    for(const u of users){
      const id=String(u.id);
      const sig=spgsUserSignature(u);
      if(spgsConfirmedUserRows.get(id)===sig)continue;
      const row=spgsUserToRow(u);
      // Create only previously absent accounts; patch existing by exact ID.
      const exists=spgsConfirmedUserRows.has(id);
      const result=await spgsFetch(exists
        ? '/spgs_users?id=eq.'+encodeURIComponent(id)+'&select=id'
        : '/spgs_users?on_conflict=id&select=id',{
          method:exists?'PATCH':'POST',
          headers:{'Content-Type':'application/json','Prefer':exists?'return=representation':'resolution=merge-duplicates,return=representation'},
          body:JSON.stringify(row)
        });
      if(!Array.isArray(result)||result.length!==1)throw new Error('User update was not confirmed: '+u.username);
      spgsConfirmedUserRows.set(id,sig);
    }
    spgsLastUsersJson=JSON.stringify(users);
  }
  // Lightweight low-DB-usage delta polling (no WebSockets, only fetches rows changed since last cursor).
  let spgsPollRunning=false;
  const spgsDeltaCursors={};

  function spgsMaxIso(list,fallback){
    let best=fallback||'';
    for(const item of (list||[])){
      const ts=item?._spgsUpdatedAt||item?.updated_at||item?.updatedAt||'';
      if(ts&&(!best||ts>best))best=ts;
    }
    return best;
  }

  function spgsRefreshActiveViewOnly(){
    try{updateStats()}catch(_){}
    const activeId=document.querySelector('.view.active')?.id||'';
    if(activeId==='salesorders'&&typeof window.renderSalesOrders91==='function')return window.renderSalesOrders91();
    if(activeId==='productionproducts'&&typeof window.renderProductionProducts==='function')return window.renderProductionProducts();
    if(activeId==='productionsummary'&&typeof window.renderProductionBoard==='function')return window.renderProductionBoard();
    if(activeId==='quoterequests'&&typeof window.renderQuoteRequests==='function')return window.renderQuoteRequests();
    if(activeId==='purchaseorders'&&typeof window.renderPurchaseOrders==='function')return window.renderPurchaseOrders();
    if(activeId==='dealerfulfilment'&&typeof window.renderDealerFulfilment==='function')return window.renderDealerFulfilment();
    if((activeId==='quotations'||activeId==='pis')&&typeof window.renderDocLists==='function')return window.renderDocLists();
    if(activeId==='stores'&&typeof window.renderStoresQueueV8==='function')return window.renderStoresQueueV8();
    try{refreshAll()}catch(_){}
  }

  async function spgsDeltaPollTable(field,table,ready,hashMap){
    if(!ready)return false;
    const cursor=spgsDeltaCursors[field]||spgsMaxIso(state[field],'');
    const filter=cursor?`&updated_at=gt.${encodeURIComponent(cursor)}`:'';
    const rows=await spgsFetch(`/${table}?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}${filter}&select=id,payload,updated_at&order=updated_at.desc&limit=100`);
    if(!Array.isArray(rows)||!rows.length)return false;
    const local=Array.isArray(state[field])?state[field]:[];
    const byId=new Map(local.filter(x=>x?.id).map(x=>[x.id,x]));
    let changed=false;
    for(const row of rows){
      const item={...(row.payload||{}),_spgsUpdatedAt:row.updated_at};
      if(!item.id)continue;
      const old=byId.get(item.id);
      const remoteTime=Date.parse(row.updated_at||item.updatedAt||0)||0;
      const localTime=Date.parse(old?._spgsUpdatedAt||old?.updatedAt||0)||0;
      if(!old||remoteTime>=localTime){
        byId.set(item.id,item);
        if(hashMap)hashMap[item.id]=spgsV109Signature(item);
        changed=true;
      }
      if(!spgsDeltaCursors[field]||row.updated_at>spgsDeltaCursors[field])spgsDeltaCursors[field]=row.updated_at;
    }
    if(changed){
      state[field]=[...byId.values()];
    }
    return changed;
  }

  async function spgsSafePoll(){
    if(spgsPollRunning||!spgsReady||!currentUser||document.hidden||spgsSaving||spgsSaveTimer)return;
    // Do not interrupt while an editing modal is open (search inputs are safe to keep live!).
    if(document.querySelector('.modal.show,.mi-modal-backdrop,.spgs-modal.show,[role="dialog"]:not([hidden])'))return;
    spgsPollRunning=true;
    try{
      const jobs=[
        spgsDeltaPollTable('salesOrders','spgs_sales_orders',spgsSalesOrderCloudReady,spgsSalesOrderHashes),
        spgsDeltaPollTable('productionRequests','spgs_production_requests',true,null),
        spgsDeltaPollTable('quoteRequests','spgs_quote_requests',spgsQuoteRequestCloudReady,null),
        spgsDeltaPollTable('purchaseOrders','spgs_purchase_orders',spgsPurchaseCloudReady,null),
        spgsDeltaPollTable('dealerFulfilments','spgs_order_fulfilments',spgsFulfilmentCloudReady,spgsFulfilmentHashes)
      ];
      if(spgsEntityStoreReady){
        jobs.push((async()=>{
          const cursor=spgsDeltaCursors.entities||'';
          const filter=cursor?`&updated_at=gt.${encodeURIComponent(cursor)}`:'';
          const rows=await spgsFetch(`/spgs_entities?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}${filter}&select=entity_type,id,payload,sort_order,updated_at&order=updated_at.desc&limit=100`);
          if(!Array.isArray(rows)||!rows.length)return false;
          rows.forEach(r=>{if(!spgsDeltaCursors.entities||r.updated_at>spgsDeltaCursors.entities)spgsDeltaCursors.entities=r.updated_at;});
          spgsApplyEntityRows(rows,{replace:false});
          return true;
        })());
      }
      const results=await Promise.allSettled(jobs);
      const changed=results.some(r=>r.status==='fulfilled'&&r.value===true);
      if(changed){
        spgsWriteLocal();
        spgsRefreshActiveViewOnly();
      }
    }catch(e){console.warn('Delta poll error',e)}
    finally{spgsPollRunning=false}
  }
  function spgsStartSafePolling(){
    if(window.__spgsPollTimer)return;
    // Seed delta cursors from bootstrap load so first poll only pulls NEW changes
    spgsDeltaCursors.salesOrders=spgsMaxIso(state.salesOrders,'');
    spgsDeltaCursors.productionRequests=spgsMaxIso(state.productionRequests,'');
    spgsDeltaCursors.quoteRequests=spgsMaxIso(state.quoteRequests,'');
    spgsDeltaCursors.purchaseOrders=spgsMaxIso(state.purchaseOrders,'');
    spgsDeltaCursors.dealerFulfilments=spgsMaxIso(state.dealerFulfilments,'');
    spgsDeltaCursors.entities=new Date().toISOString();
    window.__spgsPollTimer=setInterval(()=>{spgsSafePoll().catch(console.warn)},20000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)spgsSafePoll().catch(console.warn)});
  }

  async function spgsLoadCloudState(){
    const rows=await spgsFetch(`/spgs_app_state?workspace=eq.${encodeURIComponent(SPGS_WORKSPACE)}&select=payload,revision,updated_at&limit=1`);
    return rows?.[0]||null;
  }
  async function spgsWriteCloudState(){
    const row={workspace:SPGS_WORKSPACE,payload:spgsCloudPayload(),revision:Date.now(),updated_at:new Date().toISOString()};
    await spgsFetch('/spgs_app_state?on_conflict=workspace',{method:'POST',headers:{'Content-Type':'application/json','Prefer':'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(row)});
  }
  const SPGS_PENDING_SYNC_KEY='spgs_pending_cloud_sync_v1';
  let spgsRetryCount=0;

  function spgsSetSyncBanner(mode,text){
    try{
      let pill=document.getElementById('spgsOfflineSyncPill');
      if(mode==='hide'){if(pill)pill.remove();return;}
      if(!pill){
        pill=document.createElement('div');
        pill.id='spgsOfflineSyncPill';
        pill.style.cssText='position:fixed;left:14px;bottom:14px;z-index:99998;display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:999px;font-size:12px;font-weight:800;box-shadow:0 8px 24px rgba(0,0,0,.22);transition:all .2s ease;';
        document.body.appendChild(pill);
      }
      if(mode==='pending'){
        pill.style.background='#b45309';pill.style.color='#fff';
        pill.innerHTML=`<span>⚠️ ${text||'Offline — changes saved locally, auto-syncing when online'}</span><button type="button" style="background:rgba(255,255,255,.22);color:#fff;border:none;border-radius:99px;padding:3px 9px;font-weight:800;cursor:pointer;font-size:11px" onclick="window.spgsForceFlushNow?.()">Sync Now</button>`;
      }else if(mode==='syncing'){
        pill.style.background='#0369a1';pill.style.color='#fff';
        pill.innerHTML=`<span>🔄 ${text||'Syncing pending changes to cloud...'}</span>`;
      }else if(mode==='ok'){
        pill.style.background='#15803d';pill.style.color='#fff';
        pill.innerHTML=`<span>✅ ${text||'All changes synced to cloud'}</span>`;
        setTimeout(()=>{const p=document.getElementById('spgsOfflineSyncPill');if(p&&p.dataset.mode==='ok')p.remove();},3000);
      }
      pill.dataset.mode=mode;
    }catch(_){}
  }

  function spgsMarkPending(isPending){
    try{
      if(isPending)localStorage.setItem(SPGS_PENDING_SYNC_KEY,'1');
      else localStorage.removeItem(SPGS_PENDING_SYNC_KEY);
    }catch(_){}
  }
  function spgsHasPending(){
    try{return localStorage.getItem(SPGS_PENDING_SYNC_KEY)==='1';}catch(_){return false;}
  }

  async function spgsFlush(){
    if(!spgsReady)return;
    if(spgsSaving){spgsSaveAgain=true;return}
    if(typeof navigator!=='undefined'&&navigator.onLine===false){
      spgsMarkPending(true);
      spgsSetSyncBanner('pending','No internet — saved locally, will auto-sync when online');
      spgsSchedule(10000);
      return;
    }
    spgsSaving=true;
    const hadPending=spgsHasPending();
    if(hadPending)spgsSetSyncBanner('syncing','Syncing pending changes to cloud...');
    let failedCount=0;
    const steps=[
      ['QuoteRequests',()=>spgsSyncQuoteRequests()],
      ['SalesOrders',()=>spgsSyncSalesOrders()],
      ['OrderFulfilments',()=>spgsSyncOrderFulfilments()],
      ['Entities',()=>spgsSyncEntities()],
      ['CloudState',()=>spgsWriteCloudState()],
      ['Users',()=>spgsSyncUsers()],
      ['Production',()=>spgsSyncProduction()],
      ['PurchaseOrders',()=>spgsSyncPurchaseOrders()]
    ];
    try{
      // Run each table sync independently so one table error can NEVER block Sales Orders or other tables!
      for(const [name,fn] of steps){
        try{await fn();}
        catch(err){
          failedCount++;
          console.error(`SPGS cloud save [${name}] failed:`,err);
        }
      }
      if(failedCount>0){
        spgsMarkPending(true);
        spgsRetryCount=Math.min(spgsRetryCount+1,6);
        spgsSetSyncBanner('pending',`Pending cloud sync (${failedCount}) — retrying automatically...`);
        spgsSchedule(Math.min(15000,4000*spgsRetryCount));
      }else{
        spgsRetryCount=0;
        spgsMarkPending(false);
        if(hadPending)spgsSetSyncBanner('ok','All pending changes synced to cloud');
        else spgsSetSyncBanner('hide');
      }
    }
    finally{spgsSaving=false;if(spgsSaveAgain){spgsSaveAgain=false;spgsSchedule(80)}}
  }
  window.spgsForceFlushNow=function(){
    if(!spgsReady)return;
    spgsRetryCount=0;
    spgsFlush();
  };
  window.addEventListener('online',()=>{
    if(spgsReady){
      if(spgsHasPending()||spgsRetryCount>0){
        spgsSetSyncBanner('syncing','Internet restored — syncing pending changes...');
        spgsFlush().then(()=>spgsSafePoll().catch(()=>{}));
      }else{
        spgsSafePoll().catch(()=>{});
      }
    }
  });
  window.addEventListener('offline',()=>{
    if(spgsHasPending()){
      spgsSetSyncBanner('pending','Offline — saved locally, will auto-sync when internet returns');
    }
  });
  function spgsSchedule(ms=300){clearTimeout(spgsSaveTimer);spgsSaveTimer=setTimeout(spgsFlush,ms)}

  saveState=function(){
    state.productionRequests=state.productionRequests||[];
    state.purchaseOrders=state.purchaseOrders||[];
    state.notifications=state.notifications||[];
    state.grns=state.grns||[];
    state.quoteRequests=state.quoteRequests||[];
    state.salesOrders=state.salesOrders||[];
    state.dealerFulfilments=state.dealerFulfilments||[];
    spgsWriteLocal();
    spgsMarkPending(true);
    try{updateStats()}catch(e){}
    try{if($('productionproducts')?.classList.contains('active'))renderProductionProducts()}catch(e){}
    try{if($('purchaseorders')?.classList.contains('active'))renderPurchaseOrders()}catch(e){}
    try{if($('salesorders')?.classList.contains('active')&&window.renderSalesOrders91)window.renderSalesOrders91()}catch(e){}
    try{if($('dealerfulfilment')?.classList.contains('active')&&window.renderDealerFulfilment)window.renderDealerFulfilment()}catch(e){}
    if(spgsReady)spgsSchedule();
  };

  async function spgsBootstrap(){
    const err=$('loginError');
    try{
      if(err){err.style.display='block';err.textContent='Connecting to SoftCreation cloud database...'}
      const local=spgsBestLocal(),localUsers=Array.isArray(local.users)?local.users.filter(u=>u?.username&&u?.password):[];
      const [cloud,cloudUsers0]=await Promise.all([spgsLoadCloudState(),spgsLoadUsers()]);
      let cloudUsers=cloudUsers0;

      if(!cloud){
        state={...state,...local,current:local.current||state.current};
        if(localUsers.length){state.users=localUsers;await spgsSyncUsers(true);cloudUsers=await spgsLoadUsers()}
        else state.users=cloudUsers;
        migrateV7();migrateUserPrivileges();
        await spgsWriteCloudState();
      }else{
        const localCurrent=state.current;
        const payload=(cloud.payload&&typeof cloud.payload==='object')?cloud.payload:{};
        state={...state,...payload,current:localCurrent||null,users:cloudUsers};
        migrateV7();migrateUserPrivileges();
      }

// ------------------------------------
// v1.0.10 per-record business data bootstrap
// ------------------------------------
await spgsBootstrapEntityStore();
// Re-run non-destructive migrations against the authoritative entity rows and
// persist any schema-normalisation changes per record.
migrateV7();migrateUserPrivileges();
if(spgsEntityStoreReady)await spgsSyncEntities(false);

// ------------------------------------
// Production dedicated cloud bootstrap
// ------------------------------------

const cloudProduction=await spgsLoadProduction();

if(cloudProduction.length){

    // Existing production table wins.
    state.productionRequests=cloudProduction;

}else{

    // First upgrade from old v8.7:
    // productionRequests already in state are copied to
    // the new realtime table.
    state.productionRequests=
        state.productionRequests||[];

    if(state.productionRequests.length){
        await spgsSyncProduction(true);
    }
}

// ------------------------------------
// Supplier Purchase Orders dedicated cloud bootstrap
// ------------------------------------
try{
  const cloudPurchaseOrders=await spgsLoadPurchaseOrders();
  state.purchaseOrders=cloudPurchaseOrders;
}catch(e){
  // Live-system safety: if the new SQL has not been run yet, the rest of the
  // application continues normally and no existing data is modified.
  spgsPurchaseCloudReady=false;
  state.purchaseOrders=state.purchaseOrders||[];
  console.warn('Purchase Orders cloud table is not ready yet. Run spgs_purchase_orders.sql.',e);
}

// ------------------------------------
// Quote Requests dedicated realtime cloud bootstrap
// ------------------------------------
try{
  // Keep any legacy requests already loaded from spgs_app_state/local backup.
  const legacyQuoteRequests=Array.isArray(state.quoteRequests)
      ? state.quoteRequests.filter(x=>x?.id)
      : [];

  const cloudQuoteRequests=await spgsLoadQuoteRequests();

  // Merge by id. Dedicated-table rows win when both copies exist, while any
  // legacy-only request is retained and then migrated into the new table.
  const merged=new Map();
  legacyQuoteRequests.forEach(r=>merged.set(r.id,r));
  cloudQuoteRequests.forEach(r=>merged.set(r.id,r));
  state.quoteRequests=[...merged.values()].sort((a,b)=>
      (Date.parse(b.createdAt||b._spgsUpdatedAt||0)||0)-
      (Date.parse(a.createdAt||a._spgsUpdatedAt||0)||0)
  );

  // Inserts only legacy/missing or changed rows. Existing dedicated rows are
  // protected by signatures and are not blindly overwritten.
  await spgsSyncQuoteRequests(false);
}catch(e){
  // Deployment-order safety: if SQL is not installed yet, keep quoteRequests
  // in the legacy shared state so existing requests cannot disappear.
  spgsQuoteRequestCloudReady=false;
  state.quoteRequests=state.quoteRequests||[];
  console.warn('Quote Requests cloud table is not ready yet. Run spgs_quote_requests.sql.',e);
}


// ------------------------------------
// v1.0.9 Repeat Sales Orders dedicated realtime bootstrap
// ------------------------------------
try{
  const legacySales=[
    ...(Array.isArray(local?.salesOrders)?local.salesOrders:[]),
    ...(Array.isArray(state.salesOrders)?state.salesOrders:[])
  ].filter(x=>x?.id);
  const cloudSales=await spgsLoadSalesOrders();
  const mergedSales=new Map();
  legacySales.forEach(x=>mergedSales.set(x.id,x));
  cloudSales.forEach(x=>mergedSales.set(x.id,x));
  state.salesOrders=[...mergedSales.values()].sort((a,b)=>(Date.parse(b.createdAt||b.date||b._spgsUpdatedAt||0)||0)-(Date.parse(a.createdAt||a.date||a._spgsUpdatedAt||0)||0));
  await spgsSyncSalesOrders(false);
}catch(e){
  spgsSalesOrderCloudReady=false;
  state.salesOrders=state.salesOrders||[];
  console.warn('Sales Orders cloud table is not ready yet. Run spgs_sales_orders_fulfilments.sql.',e);
}

// ------------------------------------
// v1.0.9 Order Fulfilment dedicated realtime bootstrap
// ------------------------------------
try{
  const legacyFulfilments=[
    ...(Array.isArray(local?.dealerFulfilments)?local.dealerFulfilments:[]),
    ...(Array.isArray(state.dealerFulfilments)?state.dealerFulfilments:[])
  ].filter(x=>x?.id);
  const cloudFulfilments=await spgsLoadOrderFulfilments();
  const mergedFulfilments=new Map();
  legacyFulfilments.forEach(x=>mergedFulfilments.set(x.id,x));
  cloudFulfilments.forEach(x=>mergedFulfilments.set(x.id,x));
  state.dealerFulfilments=[...mergedFulfilments.values()].sort((a,b)=>(Date.parse(b.createdAt||b.date||b._spgsUpdatedAt||0)||0)-(Date.parse(a.createdAt||a.date||a._spgsUpdatedAt||0)||0));
  await spgsSyncOrderFulfilments(false);
}catch(e){
  spgsFulfilmentCloudReady=false;
  state.dealerFulfilments=state.dealerFulfilments||[];
  console.warn('Order Fulfilment cloud table is not ready yet. Run spgs_sales_orders_fulfilments.sql.',e);
}

spgsProductionJson=
    JSON.stringify(state.productionRequests||[]);
      if(!state.users.length)throw new Error('spgs_users is empty. Run the supplied SQL and refresh.');
      state.users.forEach(u=>{u.companyLinkType=u.companyLinkType||'';u.companyLinkId=u.companyLinkId||''});
      // Cloud users were already loaded and registered as the authoritative baseline.
      // Do not overwrite their permissions from a stale cached browser on login.
      spgsLastUsersJson=JSON.stringify(state.users);
      spgsReady=true;
      // Polling mode: no Supabase websocket subscriptions are opened.
      // Never merge server records during a local pending save or an editing dialog.
      spgsStartSafePolling();
      spgsWriteLocal();
      if(spgsHasPending())spgsSchedule(500);

      const session=(()=>{try{return JSON.parse(sessionStorage.getItem('sc_active_user_v75_clean')||'null')}catch(e){return null}})();
      if(session){
        const u=state.users.find(x=>x.id===session.id&&x.active!==false);
        if(u){currentUser={id:u.id,username:u.username,display:u.display,role:u.role};$('loginScreen').style.display='none';$('currentUserChip').textContent=`${u.display} • ${u.role}`}
        else{sessionStorage.removeItem('sc_active_user_v75_clean');currentUser=null;$('loginScreen').style.display='flex'}
      }
      if(currentUser?.username)await spgsLoadProductionSeen();
      refreshAll();
      try{if(typeof calculateLabelPrice==='function')calculateLabelPrice()}catch(e){}
      try{if(typeof bpCalculate==='function')bpCalculate()}catch(e){}
      try{applyUserAccess()}catch(e){}
      try{refreshBranchCustomerProfiles()}catch(e){}
      if(err){err.style.display='none';err.textContent=''}
      console.info('SPGS Supabase connected');
    }catch(e){
      spgsBootError=e;console.error('SPGS bootstrap failed',e);
      if(err){err.style.display='block';err.textContent='Cloud connection failed: '+e.message}
    }
  }

  const spgsExistingLogin=loginUser;
  loginUser=async function(){
    if(!spgsReady&&!spgsBootError)await spgsReadyPromise;
    if(!spgsReady){toast('Cloud database is not connected');return}
    const result=spgsExistingLogin();
    if(currentUser?.username){
      await spgsLoadProductionSeen();
      try{renderProductionBoard()}catch(e){}
    }
    return result;
  };

  const spgsExistingLogout=logoutUser;
  logoutUser=function(){
    spgsProductionSeen={};
    spgsProductionSeenReady=false;
    return spgsExistingLogout.apply(this,arguments);
  };

  window.spgsRefreshQuoteRequestsNow=async function(silent=true){
    try{
      const cloud=await spgsLoadQuoteRequests();
      const merged=new Map();
      (state.quoteRequests||[]).filter(x=>x?.id).forEach(r=>merged.set(r.id,r));
      cloud.forEach(r=>merged.set(r.id,r));
      state.quoteRequests=[...merged.values()].sort((a,b)=>
        (Date.parse(b.createdAt||b._spgsUpdatedAt||0)||0)-
        (Date.parse(a.createdAt||a._spgsUpdatedAt||0)||0)
      );
      spgsWriteLocal();
      try{if(typeof renderBranchRequests==='function')renderBranchRequests();}catch(_){}
      try{if(typeof renderMyBranchRequests==='function')renderMyBranchRequests();}catch(_){}
      try{if(typeof window.spgsRenderPendingRequestsInQuotationsBanner==='function')window.spgsRenderPendingRequestsInQuotationsBanner();}catch(_){}
      return state.quoteRequests;
    }catch(e){
      if(!silent)console.warn('spgsRefreshQuoteRequestsNow failed:',e);
      return state.quoteRequests||[];
    }
  };
  setInterval(()=>{
    if(document.hidden||!spgsReady)return;
    if($('quoterequests')?.classList.contains('active')||$('history')?.classList.contains('active')||$('branchportal')?.classList.contains('active')){
      void window.spgsRefreshQuoteRequestsNow(true);
    }
  },15000);
  window.spgsResetSupabaseKey=function(){localStorage.removeItem(SPGS_KEY_STORE);location.reload()};
  window.spgsCloudSaveNow=async function(){if(!spgsReady)return false;await spgsFlush();toast('Cloud save completed');return true};
  window.spgsPurchaseOrdersCloudReady=()=>spgsPurchaseCloudReady;
  window.spgsQuoteRequestsCloudReady=()=>spgsQuoteRequestCloudReady;
  window.spgsSalesOrdersCloudReady=()=>spgsSalesOrderCloudReady;
  window.spgsOrderFulfilmentCloudReady=()=>spgsFulfilmentCloudReady;
  window.spgsEntityStoreCloudReady=()=>spgsEntityStoreReady;

  const spgsReadyPromise=spgsBootstrap();
})();
