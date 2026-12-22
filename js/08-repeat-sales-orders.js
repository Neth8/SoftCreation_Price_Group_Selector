
/* V9.1 - Repeat Sales Orders, ERP API queue and generic Order Fulfilment */
(function () {
  const ALL = 'Deliver all to dealer', PICKUP = 'Dealer pickup', DIRECT = 'Direct delivery to dealer customers', MIXED = 'Mixed delivery';
  state.salesOrders = state.salesOrders || []; state.settings = state.settings || {};
  if (!USER_FEATURES.some(x => x[0] === 'sales_orders')) USER_FEATURES.push(['sales_orders', 'Repeat Sales Orders']);
  VIEW_PERMS.salesorders = 'sales_orders';
  const save91 = saveState; saveState = function () { state.salesOrders = state.salesOrders || []; return save91() };
  const style = document.createElement('style'); style.textContent = '.so-status{display:inline-block;padding:4px 8px;border-radius:999px;font-size:9px;font-weight:1000;background:#e9f1f3;color:#38545d}.so-status.synced{background:#ddf6e8;color:#087247}.so-status.error{background:#ffe6e6;color:#a22525}.so-price-lock{background:#eefafa;border:1px solid #b4dede;border-radius:9px;padding:8px}.so-line{display:grid;grid-template-columns:42px 1fr 120px 140px 150px;gap:8px;align-items:center;padding:8px;border-bottom:1px solid #deeaec}.so-line input[type=number]{width:100%}@media(max-width:800px){.so-line{grid-template-columns:34px 1fr 90px}.so-line .so-price,.so-line .so-amount{grid-column:2/4}}'; document.head.appendChild(style);
  const nav = document.querySelector('.nav'), fulfilBtn = document.querySelector('[data-view="dealerfulfilment"]'), settingsBtn = document.querySelector('[data-view="settings"]');
  if (fulfilBtn) fulfilBtn.textContent = 'Order Fulfilment';
  if (!document.querySelector('[data-view="salesorders"]')) { const b = document.createElement('button'); b.className = 'navbtn'; b.dataset.view = 'salesorders'; b.textContent = 'Sales Orders'; b.onclick = () => showView('salesorders'); nav.insertBefore(b, fulfilBtn || settingsBtn) }
  const firstModal = document.querySelector('.modal'); firstModal.insertAdjacentHTML('beforebegin', `<section id="salesorders" class="view"><div class="panel"><div class="panel-title">Repeat Sales Orders <button class="btn sm" style="background:#fff;color:#087f83" onclick="openSalesOrder91()">+ Create SO</button></div><div class="panel-body"><div class="notice"><b>Repeat-order control:</b> Only customers with at least one saved PI are eligible. Customer identity and unit prices come from the selected PI; prices remain locked.</div><div class="listbar"><input id="soSearch91" class="search" placeholder="Search SO / customer / PI / ERP number" oninput="renderSalesOrders91()"><select id="soOrderStatus91" aria-label="Filter by order status" onchange="if(this.value&&window.spgsIsSOStatusReadyV3&&!window.spgsIsSOStatusReadyV3())window.spgsRefreshSOStatusesV3?.(true);renderSalesOrders91()"><option value="">All statuses</option><option value="New">New Order</option><option value="In Production">In Production</option><option value="Partially Sent">Partially Sent</option><option value="Fully Sent">Fully Sent</option><option value="Cancelled">Cancelled</option><option value="Unknown">Status Unavailable</option></select><select id="soStatus91" onchange="renderSalesOrders91()"><option value="">All ERP statuses</option><option>Pending ERP Sync</option><option>Synced</option><option>Sync Error</option></select><select id="soSort91" onchange="renderSalesOrders91()"><option value="added_desc">Sort: Latest Added</option><option value="updated_desc">Sort: Latest Updated</option><option value="added_asc">Sort: Oldest First</option></select></div><div id="soList91"></div></div></div></section>`);
  document.body.insertAdjacentHTML('beforeend', `<div id="soModal91" class="modal"><div class="modal-card" style="max-width:1150px"><div class="modal-head"><div><b id="soTitle91">Create Repeat Sales Order</b><div class="small">Existing PI customer and approved price snapshot only.</div></div><button class="closex" onclick="closeModal('soModal91')">×</button></div><div class="modal-body"><input id="soId91" type="hidden"><div class="grid"><div class="field"><label>Existing Customer</label><select id="soCustomer91" onchange="loadSoCustomer91()"></select></div><div class="field"><label>Approved Price Source PI</label><select id="soSource91" onchange="loadSoSource91()"></select></div><div class="field"><label>SO Date</label><input id="soDate91" type="date"></div><div class="field"><label>Required Date</label><input id="soNeed91" type="date"></div><div class="field"><label>Customer PO / Reference</label><input id="soRef91"></div><div class="field"><label>Fulfilment Method</label><select id="soMethod91" onchange="toggleSoDestination91()"><option value="${ALL}">Deliver all to customer</option><option value="${PICKUP}">Customer pickup</option><option value="${DIRECT}">Deliver to nominated address</option><option value="${MIXED}">Mixed delivery</option></select></div><div id="soDestination91" class="field full"><div class="grid"><div class="field"><label>Ship-To Name</label><input id="soShipName91"></div><div class="field"><label>Contact</label><input id="soShipPhone91"></div><div class="field full"><label>Ship-To Address</label><textarea id="soShipAddress91"></textarea></div><div class="field full"><label>Google Maps Link</label><input id="soShipMap91"></div></div></div><div class="field full"><label>Special Notes for Stores / Production</label><textarea id="soNote91"></textarea></div></div><div class="section">Locked Price Items</div><div class="so-price-lock">Select the required repeat-order items and change quantity only. Description and approved unit price cannot be edited.</div><div id="soLines91"></div><div class="sumline"><span>Sales Order Value</span><strong id="soTotal91">LKR 0.00</strong></div><div class="actions"><button class="btn primary" onclick="saveSalesOrder91()">Save SO & Create Fulfilment Plan</button><button class="btn green" onclick="saveAndSyncSO91()">Save & Send to ERP</button></div></div></div></div>`);
  const settingsBody = document.querySelector('#settings .panel-body'); if (settingsBody) settingsBody.insertAdjacentHTML('beforeend', `<div class="section">ERP Sales Order API Integration</div><div class="grid"><div class="field full"><label>ERP Sales Order API Endpoint</label><input id="erpEndpoint91" placeholder="https://erp.example.lk/api/sales-orders"></div><div class="field full"><label>API Bearer Token</label><input id="erpToken91" type="password" placeholder="Use a restricted integration token"></div><div class="field full"><div class="notice">For the hosted production system, keep the API token on the server—not in browser storage. This HTML connector is suitable for testing and handover to your IT developer.</div></div></div><div class="actions"><button class="btn green" onclick="saveErpSettings91()">Save ERP API Settings</button></div>`);

  function ownedPI91(d) {
    if (d.type !== 'PI') return false;
    if (currentUser?.role === 'admin' || d.ownerUser === currentUser?.username || d.createdBy === currentUser?.display) return true;
    const username = currentUser?.username || '';
    const u = (state.users || []).find(v => v.id === currentUser?.id || v.username === username);
    const allowed = new Set();
    if (u?.companyLinkType === 'customer' && u.companyLinkId) allowed.add(String(u.companyLinkId));
    (state.customers || []).filter(c => c.ownerUser === username).forEach(c => allowed.add(String(c.id)));
    if (u?.companyLinkType === 'introducer' && u.companyLinkId) {
      (state.customers || []).filter(c => c.introducerId === u.companyLinkId).forEach(c => allowed.add(String(c.id)));
    }
    return allowed.has(String(d.customerId || ''));
  }
  function eligibleCustomers91() { const ids = new Set(state.docs.filter(ownedPI91).map(d => d.customerId)); return state.customers.filter(c => ids.has(c.id) && (currentUser?.role === 'admin' || c.ownerUser === currentUser?.username || state.docs.some(d => ownedPI91(d) && d.customerId === c.id))) }
  function customerPIs91(id) { return state.docs.filter(d => ownedPI91(d) && d.customerId === id).sort((a, b) => Number(b.created || 0) - Number(a.created || 0)) }
  function soVisible91(x) {
    if (!x) return false;
    const role = String(currentUser?.role || '').toLowerCase();
    if (role === 'admin' || role === 'manager' || x.ownerUser === currentUser?.username) return true;
    // Partner App mobile orders (so_mobile_* / SC/MSO/*) should be visible to internal sales/stores staff
    if ((String(x.id || '').startsWith('so_mobile_') || String(x.soNo || '').startsWith('SC/MSO/')) && ['sales', 'stores', 'coordinator', 'factory', 'staff'].includes(role)) return true;
    const username = currentUser?.username || '';
    const u = (state.users || []).find(v => v.id === currentUser?.id || v.username === username);
    const allowed = new Set();
    if (u?.companyLinkType === 'customer' && u.companyLinkId) allowed.add(String(u.companyLinkId));
    (state.customers || []).filter(c => c.ownerUser === username).forEach(c => allowed.add(String(c.id)));
    if (u?.companyLinkType === 'introducer' && u.companyLinkId) {
      (state.customers || []).filter(c => c.introducerId === u.companyLinkId).forEach(c => allowed.add(String(c.id)));
    }
    return allowed.has(String(x.customerId || ''));
  }
  window.soVisible91 = soVisible91;
  // Assignment is explicit for admin-created repeat Sales Orders; it does not alter pricing or fulfilment.
  function soAssignee91() { return document.getElementById('soAssignee91') }
  function soSetupAssignee91(order) {
    const modal = document.getElementById('soModal91'); if (!modal) return;
    let wrap = document.getElementById('soAssigneeWrap91');
    if (!wrap) {
      wrap = document.createElement('div'); wrap.id = 'soAssigneeWrap91'; wrap.className = 'field';
      wrap.style.cssText = 'margin:12px 20px;padding:12px;border:1px solid #cbd5e1;border-radius:10px;background:#f0fdfa';
      const label = document.createElement('label'); label.htmlFor = 'soAssignee91'; label.textContent = 'Assigned Sales User (order owner)';
      const select = document.createElement('select'); select.id = 'soAssignee91'; select.style.cssText = 'width:100%;padding:9px;margin-top:5px';
      wrap.append(label, select);
      const head = modal.querySelector('.modal-head'); if (head) head.insertAdjacentElement('afterend', wrap);
      else modal.querySelector('.modal-card')?.prepend(wrap);
    }
    wrap.style.display = currentUser?.role === 'admin' ? 'block' : 'none';
    if (currentUser?.role !== 'admin') return;
    const users = (state.users || []).filter(u => u.username && u.role !== 'admin');
    const owner = order?.ownerUser || currentUser.username;
    const candidates = [{ username: currentUser.username, display: currentUser.display || currentUser.username }, ...users];
    if (owner && !candidates.some(u => u.username === owner)) candidates.push({ username: owner, display: order?.ownerDisplay || owner });
    const sel = soAssignee91(); sel.replaceChildren();
    candidates.forEach(u => { const opt = document.createElement('option'); opt.value = u.username; opt.textContent = (u.display || u.username) + ' (' + u.username + ')'; sel.appendChild(opt) });
    sel.value = owner;
  }
  function soNo91() { let maxSeq = 0; const scan = (val) => { const m = String(val || '').match(/^SC\/SO\/\d+\/(\d+)$/i); if (m) { const n = Number(m[1] || 0); if (n > maxSeq) maxSeq = n; } }; (state.salesOrders || []).forEach(x => scan(x?.soNo)); (state.dealerFulfilments || []).forEach(x => { scan(x?.sourceSerial); scan(x?.piSerial); }); const next = Math.max(maxSeq + 1, (state.salesOrders || []).length + 1); return `SC/SO/${today().replaceAll('-', '')}/${String(next).padStart(3, '0')}` }
  function soTotalCalc91(lines) { return (lines || []).filter(x => x.use !== false).reduce((s, x) => s + Number(x.qty || 0) * Number(x.price || 0), 0) }
  function soClass91(s) { return s === 'Synced' ? 'synced' : s === 'Sync Error' ? 'error' : '' }
  window.openSalesOrder91 = function (id = '') { const x = state.salesOrders.find(y => y.id === id); if (x && window.scSOIsCancelledV57?.(x)) return window.scSOViewOnlyV57(x.id); if (x?.recoveredStoresOrder === true || x?.readOnly === true) return toast('Recovered Stores order: read-only. No editing or fulfilment actions.'); if (currentUser?.role === 'admin' && typeof adminOpenEditSalesOrderV1030 === 'function' && (x?.portalSalesOrder || (x?.deliveries && x.deliveries.length))) { return adminOpenEditSalesOrderV1030(id) } const cs = eligibleCustomers91(); if (!cs.length) return toast('No eligible customer. A saved PI is required before creating a repeat SO.'); soSetupAssignee91(x); $('soId91').value = x?.id || ''; $('soTitle91').textContent = x ? `Edit ${x.soNo}` : 'Create Repeat Sales Order'; $('soCustomer91').innerHTML = cs.map(c => `<option value="${c.id}">${esc(c.name)} • ${esc(c.phone || '')}</option>`).join(''); $('soCustomer91').value = x?.customerId || cs[0].id; $('soDate91').value = x?.date || today(); $('soNeed91').value = x?.needDate || ''; $('soRef91').value = x?.customerRef || ''; $('soMethod91').value = x?.method || ALL; $('soNote91').value = x?.note || ''; loadSoCustomer91(x?.sourcePIId || '', x); $('soModal91').classList.add('show') };
  window.loadSoCustomer91 = function (preferred = '', existing = null) { const id = $('soCustomer91').value, ps = customerPIs91(id); $('soSource91').innerHTML = ps.map(d => `<option value="${d.id}">${esc(d.serial)} • ${esc(d.date)} • LKR ${money(docTotals(d).gross)}</option>`).join(''); $('soSource91').value = preferred && ps.some(d => d.id === preferred) ? preferred : ps[0]?.id || ''; const c = state.customers.find(x => x.id === id); $('soShipName91').value = existing?.shipTo?.name || c?.name || ''; $('soShipPhone91').value = existing?.shipTo?.phone || c?.phone || ''; $('soShipAddress91').value = existing?.shipTo?.address || c?.delivery || c?.address || ''; $('soShipMap91').value = existing?.shipTo?.map || c?.map || ''; loadSoSource91(existing?.lines); toggleSoDestination91() };
  window.loadSoSource91 = function (existingLines = null) { const d = state.docs.find(x => x.id === $('soSource91').value), lines = existingLines || activeDocLines(d || {}).map(l => ({ kind: l.kind || 'label', itemId: l.itemId || '', desc: l.desc || 'ELP', size: l.size || '', material: l.material || '', layout: l.layout || '', pcs: l.pcs || '', unit: l.unit || 'Rolls', qty: Number(l.qty || 0), price: Number(l.price || 0), priceTier: l.priceTier || '', use: true })); $('soLines91').innerHTML = lines.length ? lines.map((l, i) => `<div class="so-line"><input class="soUse91" data-i="${i}" type="checkbox" ${l.use !== false ? 'checked' : ''} onchange="calcSo91()"><div><b>${esc([l.desc, l.size, l.material, l.layout, l.pcs ? l.pcs + ' pcs' : ''].filter(Boolean).join(' • '))}</b><div class="small">Locked from ${esc(d?.serial || 'saved SO')} • ${esc(l.priceTier || 'approved price')}</div></div><div><label>Qty</label><input class="soQty91" data-i="${i}" type="number" min="0.01" step="0.01" value="${Number(l.qty || 1)}" oninput="calcSo91()"></div><div class="so-price">Unit: <b>LKR ${money(l.price)}</b></div><div class="so-amount" id="soAmount91_${i}">LKR ${money(Number(l.qty || 0) * Number(l.price || 0))}</div><input class="soData91" type="hidden" value="${encodeURIComponent(JSON.stringify(l))}"></div>`).join('') : '<div class="empty">Selected PI has no active items.</div>'; calcSo91() };
  window.calcSo91 = function () { let t = 0; document.querySelectorAll('#soLines91 .so-line').forEach((r, i) => { const l = JSON.parse(decodeURIComponent(r.querySelector('.soData91').value)), use = r.querySelector('.soUse91').checked, qty = Number(r.querySelector('.soQty91').value || 0), a = use ? qty * Number(l.price || 0) : 0; t += a; const e = $(`soAmount91_${i}`); if (e) e.textContent = `LKR ${money(a)}` }); $('soTotal91').textContent = `LKR ${money(t)}` };
  window.toggleSoDestination91 = function () { const m = $('soMethod91').value, show = m === DIRECT || m === MIXED; $('soDestination91').style.display = show ? 'block' : 'none' };
  function collectSoLines91() { return [...document.querySelectorAll('#soLines91 .so-line')].map(r => { const l = JSON.parse(decodeURIComponent(r.querySelector('.soData91').value)); return { ...l, use: r.querySelector('.soUse91').checked, qty: Number(r.querySelector('.soQty91').value || 0) } }).filter(x => x.use && x.qty > 0) }
  function createSoFulfilment91(so) { let p = state.dealerFulfilments.find(x => x.sourceSOId === so.id); if (p) return p; p = { id: uid('df'), planNo: `SC/OF/${today().slice(0, 4)}/${String(state.dealerFulfilments.length + 1).padStart(4, '0')}`, piId: '', piSerial: so.soNo, sourceType: 'SO', sourceSOId: so.id, sourceSerial: so.soNo, dealerId: so.customerId, dealerName: so.customerName, dealerPhone: so.customerPhone, poRef: so.customerRef || '', method: so.method, instructions: so.note || '', ownerUser: so.ownerUser, ownerDisplay: so.ownerDisplay, lines: so.lines.map(l => ({ desc: l.desc, size: l.size, material: l.material, layout: l.layout, pcs: l.pcs, qty: l.qty, unit: l.unit })), consignments: [], createdAt: new Date().toISOString(), createdBy: currentUser.display, erpSONo: so.erpSONo || '' }; state.dealerFulfilments.unshift(p); if (so.method === DIRECT) { p.consignments.push({ id: uid('con'), consignmentNo: `${p.planNo}/S01`, recipient: so.shipTo.name, phone: so.shipTo.phone, address: so.shipTo.address, map: so.shipTo.map, payer: 'Customer', charge: 0, blind: false, allocations: p.lines.map((l, i) => ({ lineIndex: i, qty: l.qty })), status: 'Awaiting Instructions', courier: '', tracking: '', dispatchDate: '', expectedDate: '', deliveredDate: '', receiver: '', deliveredQty: 0, note: so.note || '', proof: null, packageImages: [], history: [], updatedAt: new Date().toISOString(), updatedBy: currentUser.display }) } return p }
  window.saveSalesOrder91 = function (sync = false) { const id = $('soId91').value, old = state.salesOrders.find(x => x.id === id); if (window.scSOIsCancelledV57?.(old)) return toast('Cancelled Sales Order: view only.'); if (old?.recoveredStoresOrder === true || old?.readOnly === true) return toast('Recovered Stores order: changes blocked.'); const c = state.customers.find(x => x.id === $('soCustomer91').value), pi = state.docs.find(x => x.id === $('soSource91').value), lines = collectSoLines91(); if (!c || !pi) return toast('Select an eligible customer and source PI'); if (!customerPIs91(c.id).some(x => x.id === pi.id)) return toast('The selected PI does not belong to this customer'); if (!lines.length) return toast('Select at least one repeat-order item with a valid quantity'); const method = $('soMethod91').value, shipTo = { name: method === DIRECT || method === MIXED ? $('soShipName91').value.trim() : c.name, phone: method === DIRECT || method === MIXED ? $('soShipPhone91').value.trim() : c.phone || '', address: method === DIRECT || method === MIXED ? $('soShipAddress91').value.trim() : c.delivery || c.address || '', map: method === DIRECT || method === MIXED ? $('soShipMap91').value.trim() : c.map || '' }; if ((method === DIRECT || method === MIXED) && (!shipTo.name || !shipTo.phone || !shipTo.address)) return toast('Complete the nominated delivery details'); const so = { ...(old || {}), id: old?.id || uid('so'), soNo: old?.soNo || soNo91(), date: $('soDate91').value || today(), needDate: $('soNeed91').value, customerRef: $('soRef91').value.trim(), customerId: c.id, customerName: c.name, customerPhone: c.phone || '', sourcePIId: pi.id, sourcePISerial: pi.serial, method, deliveryMethod: old?.deliveryMethod || method, shipTo, note: $('soNote91').value.trim(), lines, total: soTotalCalc91(lines), ownerUser: (currentUser?.role === 'admin' && soAssignee91()?.value) || old?.ownerUser || currentUser.username, ownerDisplay: (() => { const name = (currentUser?.role === 'admin' && soAssignee91()?.value) || old?.ownerUser || currentUser.username; const u = (state.users || []).find(u => u.username === name); return u?.display || ((name === currentUser.username) ? currentUser.display : (old?.ownerDisplay || name)) })(), erpStatus: old?.erpStatus || 'Pending ERP Sync', erpSONo: old?.erpSONo || '', erpMessage: old?.erpMessage || '', createdAt: old?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(), history: [...(old?.history || []), { action: old ? 'Updated' : 'Created', by: currentUser.display, at: new Date().toISOString() }] }; if (old) Object.assign(old, so); else state.salesOrders.unshift(so); const p = createSoFulfilment91(so); so.fulfilmentPlanId = p.id; audit(old ? 'UPDATE_SALES_ORDER' : 'CREATE_SALES_ORDER', `${so.soNo} • ${c.name}`); saveState(); closeModal('soModal91'); renderSalesOrders91(); renderDealerFulfilment(); toast(`${so.soNo} saved and linked to Order Fulfilment`); if (!old) { setTimeout(async () => { try { if (typeof window.syncSalesOrderTabToStoresV1076 === 'function') { const r = await window.syncSalesOrderTabToStoresV1076(so); if (r?.print_enqueued) toast(`${so.soNo} Sales Order receipt queued`) } } catch (err) { console.error('Automatic direct Sales Order receipt failed', err); toast(`${so.soNo} saved, but receipt queue failed: ${err?.message || err}`) } }, 0) } if (sync) syncSalesOrder91(so.id); return so };
  window.spgsMatchesSOOrderStatus = function (so, filter) {
    if (!filter) return true;
    if (!so) return false;
    const isCancelled = !!(so.cancelledAt || so.cancelled_at || ['cancelled', 'canceled'].includes(String(so.status || so.order_status || '').trim().toLowerCase()));
    if (filter === 'Cancelled') return isCancelled;
    if (isCancelled) return false;
    if (filter === 'In Production') return so.productionStatus === 'In Production' || so.inProduction === true;
    if (typeof window.spgsIsSOStatusReadyV3 === 'function' && !window.spgsIsSOStatusReadyV3()) return false;
    const live = typeof window.spgsGetCachedSOStatusV3 === 'function' ? window.spgsGetCachedSOStatusV3(so) : 'Unknown';
    return live === filter;
  };
  window.saveAndSyncSO91 = function () { return saveSalesOrder91(true) };
  window.renderSalesOrders91 = function () {
    if (!$('soList91')) return; try {
      const q = ($('soSearch91')?.value || '').toLowerCase().trim(), f = $('soStatus91')?.value || '', of = $('soOrderStatus91')?.value || ''; const soList = Array.isArray(state?.salesOrders) ? state.salesOrders : []; const docs = Array.isArray(state?.docs) ? state.docs : []; const a = soList.filter(soVisible91).filter(x => { if (!x) return false; if (f && x.erpStatus !== f) return false; if (of && !window.spgsMatchesSOOrderStatus(x, of)) return false; if (!q) return true; const pi = docs.find(d => d && d.type === 'PI' && (d.id === x.sourcePIId || d.serial === x.sourcePISerial)); const quote = pi?.sourceQuoteId ? docs.find(d => d && d.type === 'Q' && d.id === pi.sourceQuoteId) : null; const lineText = (Array.isArray(x.lines) ? x.lines : []).map(l => l ? `${l.desc || ''} ${l.size || ''} ${l.material || ''} ${l.layout || ''} ${l.itemId || ''}` : '').join(' '); const delivText = (Array.isArray(x.deliveries) ? x.deliveries : []).map(d => d ? `${d.name || ''} ${d.line1 || ''} ${d.contact1 || ''} ${d.deliveryOrderNo || ''}` : '').join(' '); const searchable = [x.id, x.soNo, x.customerName, x.customerPhone, x.sourcePISerial, pi?.serial, x.quotationSerial, pi?.sourceQuoteSerial, quote?.serial, x.erpSONo, x.customerRef, x.note, x.portalSource, x.invoiceNo, x.invoice_no, x.invoicedCompany, x.courierTrackingNo, x.trackingNo, x.courierName, delivText, lineText].filter(Boolean).join(' ').toLowerCase(); return searchable.includes(q); }); const sortMode = $('soSort91')?.value || 'added_desc'; const soTimeAdded = x => Date.parse(x?.createdAt || x?.date || x?._spgsUpdatedAt || 0) || 0; const soTimeUpdated = x => Date.parse(x?._spgsUpdatedAt || x?.updatedAt || x?.createdAt || x?.date || 0) || 0; a.sort((x, y) => sortMode === 'updated_desc' ? soTimeUpdated(y) - soTimeUpdated(x) : sortMode === 'added_asc' ? soTimeAdded(x) - soTimeAdded(y) : soTimeAdded(y) - soTimeAdded(x)); $('soList91').innerHTML = a.length ? `<table class="table"><thead><tr><th>Sales Order</th><th>Customer / Source</th><th>Items</th><th>Value</th><th>ERP Status</th><th>Fulfilment</th><th></th></tr></thead><tbody>${a.map(x => `<tr><td><b>${esc(x.soNo)}</b>${(String(x.id || '').startsWith('so_mobile_') || String(x.soNo || '').startsWith('SC/MSO/') || x.portalSalesOrder) ? `<div style="margin-top:3px"><span class="tag sm" style="font-size:10px;font-weight:800;background:#eef2ff;color:#4338ca;border:1px solid #c7d2fe;display:inline-block;padding:2px 7px;border-radius:999px;">📱 ${esc(x.portalSource ? `Partner App • ${x.portalSource}` : 'Partner App Order')}</span></div>` : ''}<div class="small">${esc(x.date)} • Need ${esc(x.needDate || '-')}</div>${(x.invoiceNo || x.invoice_no) ? `<div style="margin-top:3px"><span class="tag sm" style="font-size:10px;font-weight:800;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;display:inline-block;padding:2px 7px;border-radius:999px;">🧾 #${esc(x.invoiceNo || x.invoice_no)}${x.invoicedCompany ? ` • ${esc(x.invoicedCompany)}` : ''}</span></div>` : ''}${x.productionStatus === 'In Production' || x.inProduction === true ? `<div style="margin-top:3px"><span class="tag green sm" style="font-size:10px;font-weight:800;background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc;display:inline-block;padding:2px 7px;border-radius:999px;">In Production</span></div>` : ''}${(x.receiptAttachments?.length || x.receiptAttachment || (Array.isArray(x.payments) && x.payments.length)) ? `<div style="margin-top:4px"><button class="btn sm" style="background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:11px;font-weight:800;padding:2px 8px;border-radius:6px;cursor:pointer;display:inline-flex;align-items:center;gap:4px" onclick="typeof bpSoViewReceiptAttachment==='function'?bpSoViewReceiptAttachment('${x.id}',0):toast('Receipt view unavailable')" title="Click to view Payment Receipt"><span>🧾</span> <span>Receipt Attached (View)</span></button></div>` : ''}</td><td><b>${esc(x.customerName)}</b><div class="small">Price source: ${esc(x.sourcePISerial)}<br>PO/Ref: ${esc(x.customerRef || '-')}</div></td><td>${x.lines.length}<div class="small">${x.lines.slice(0, 2).map(l => esc(l.desc + ' ' + l.size + ' × ' + money(l.qty))).join('<br>')}</div></td><td><b>LKR ${money(Number(x.total || 0) + Number(x.courierCharge || 0))}</b>${Number(x.courierCharge || 0) > 0 ? `<div class="small" style="color:#0284c7;font-weight:600">Items: LKR ${money(x.total)}<br>+ 🚚 Courier: LKR ${money(x.courierCharge)}${x.courierName ? ` (${esc(x.courierName)})` : ''}</div>` : ''}${Number(x.paidAmount || 0) > 0 ? `<div class="small" style="color:#059669;font-weight:700">✓ Paid: LKR ${money(x.paidAmount)}</div>` : ''}${(() => { const grand = Number(x.total || 0) + Number(x.courierCharge || 0), paid = Number(x.paidAmount || 0), due = Math.max(0, grand - paid); return (paid > 0 && due > 0.01) ? `<div class="small" style="color:#b42318;font-weight:700">⚠️ Due: LKR ${money(due)}</div>` : (paid >= grand && grand > 0) ? `<div class="small" style="color:#059669;font-weight:700">✓ Fully Paid</div>` : ''; })()}${x.courierTrackingNo || x.trackingNo ? `<div class="small" style="color:#0369a1;font-weight:700">📦 Trk: ${esc(x.courierTrackingNo || x.trackingNo)}</div>` : ''}</td><td><span class="so-status ${soClass91(x.erpStatus)}">${esc(x.erpStatus)}</span>${x.erpSONo ? `<div class="small">ERP: ${esc(x.erpSONo)}</div>` : ''}${x.erpMessage ? `<div class="small">${esc(x.erpMessage)}</div>` : ''}</td><td>${x.recoveredStoresOrder === true || x.readOnly === true ? '<span class="sc-recovered-lock">Read-only · no fulfilment</span>' : `<button class="btn ghost sm" onclick="showView('dealerfulfilment');openDfPlan('${x.fulfilmentPlanId}')">Open Plan</button>`}</td><td>
${x.recoveredStoresOrder === true || x.readOnly === true ? '<span class="sc-recovered-lock" title="Original Stores order reference. Editing, printing, ERP and production are disabled.">Recovered Stores Order</span>' : `  <button class="btn ghost sm" onclick="openSalesOrder91('${x.id}')">Open</button>
  ${currentUser?.role === 'admin' ? `<button class="btn amber sm" onclick="typeof adminOpenEditSalesOrderV1030==='function'?adminOpenEditSalesOrderV1030('${x.id}'):openSalesOrder91('${x.id}')">Edit</button>` : ''}
  <button class="btn sm" style="${(x.invoiceNo || x.invoice_no || x.invoiceAttachment) ? 'background:#0f766e;color:#fff;border:none;font-weight:800' : 'background:transparent;color:#0f766e;border:1px solid #5eead4'}" onclick="spgsOpenInvoiceModal91('${x.id}')" title="Set Invoice Number, Company & Attach PDF/Image">🧾 ${(x.invoiceNo || x.invoice_no || x.invoiceAttachment) ? 'Invoice Details - Attached' : 'Invoice Details'}</button>
  ${(x.invoiceAttachment && (x.invoiceAttachment.url || x.invoiceAttachment.dataUrl)) ? `<button class="btn sm" style="background:#0d9488;color:#fff;border:none;font-weight:800" onclick="spgsViewInvoiceAttachment91('${x.id}')" title="View/Download Attached Invoice File">📄 View Invoice</button>` : ''}
  <button class="btn sm" style="${(Number(x.courierCharge || 0) > 0 || x.courierTrackingNo || x.trackingNo) ? 'background:#0284c7;color:#fff;border:none;font-weight:800' : 'background:transparent;color:#098aca;border:1px solid #7dd3fc'}" onclick="typeof spgsOpenEditCourierModal==='function'?spgsOpenEditCourierModal('${x.id}'):toast('Courier fee manager not available')" title="Set Courier Delivery Charge & Tracking">🚚 ${(Number(x.courierCharge || 0) > 0 || x.courierTrackingNo || x.trackingNo) ? 'Courier Fee - Added' : 'Courier Fee'}</button>
  ${(Number(x.courierCharge || 0) > 0 || x.courierTrackingNo || x.trackingNo) ? `<button class="btn sm" style="background:#0f766e;color:white;border:none;font-size:11px;font-weight:800;padding:2px 8px;border-radius:6px;cursor:pointer;" onclick="typeof openCityPakTrackingMapModal==='function'?openCityPakTrackingMapModal('${x.id}'):window.open('https://track.citypak.lk/track?tracking_number='+encodeURIComponent('${esc(x.courierTrackingNo || x.trackingNo || x.soNo)}'),'_blank')" title="Track CityPak Live Delivery & Route Map">📍 Track</button>` : ''}
  ${(x.receiptAttachments?.length || x.receiptAttachment) ? `<button class="btn sm" style="background:#16a34a;color:#fff;border:none;font-weight:800" onclick="typeof bpSoViewReceiptAttachment==='function'?bpSoViewReceiptAttachment('${x.id}',0):toast('Receipt view unavailable')" title="View attached payment receipt">🧾 Receipt - Attached</button>` : ''}
  <button class="btn amber sm" onclick="reprintSalesOrderTabV1076('${x.id}')">Reprint Receipt</button>
  <button class="btn green sm" onclick="syncSalesOrder91('${x.id}')">${x.erpStatus === 'Synced' ? 'Re-Sync' : 'Send ERP'}</button>`}
</td></tr>`).join('')}</tbody></table>` : `<div class="empty">${(['New', 'Partially Sent', 'Fully Sent', 'Unknown'].includes(of) && typeof window.spgsIsSOStatusReadyV3 === 'function' && !window.spgsIsSOStatusReadyV3()) ? 'Loading live order statuses…' : (q || f || of) ? 'No Sales Orders match the selected filters.' : 'No repeat Sales Orders found.'}</div>`;
    } catch (err) { console.warn('renderSalesOrders91 safe guard:', err); }
  };
  function erpPayload91(x) { return { externalOrderNo: x.soNo, orderDate: x.date, requiredDate: x.needDate, customer: { id: x.customerId, name: x.customerName, phone: x.customerPhone }, sourcePI: x.sourcePISerial, customerReference: x.customerRef, delivery: { method: x.method, shipTo: x.shipTo }, notes: x.note, items: x.lines.map(l => ({ itemId: l.itemId, description: l.desc, size: l.size, material: l.material, layout: l.layout, pcs: l.pcs, unit: l.unit, quantity: l.qty, unitPrice: l.price, amount: l.qty * l.price })), total: x.total } }
  window.syncSalesOrder91 = async function (id) { const x = state.salesOrders.find(y => y.id === id); if (!x) return; if (window.scSOIsCancelledV57?.(x)) return toast('Cancelled Sales Order: ERP Sync disabled.'); if (x.recoveredStoresOrder === true || x.readOnly === true) return toast('Recovered Stores order: ERP Sync disabled.'); const url = (state.settings.erpSalesOrderApi || '').trim(); if (!url) { x.erpStatus = 'Pending ERP Sync'; x.erpMessage = 'ERP endpoint is not configured'; saveState(); renderSalesOrders91(); return toast('Configure the ERP Sales Order API endpoint in Settings') } x.erpStatus = 'Sending'; x.erpMessage = ''; saveState(); renderSalesOrders91(); try { const headers = { 'Content-Type': 'application/json', 'X-Idempotency-Key': x.soNo }; if (state.settings.erpApiToken) headers.Authorization = `Bearer ${state.settings.erpApiToken}`; const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(erpPayload91(x)) }); const raw = await r.text(); let data = {}; try { data = raw ? JSON.parse(raw) : {} } catch (e) { data = { message: raw } } if (!r.ok) throw new Error(data.message || `ERP HTTP ${r.status}`); x.erpStatus = 'Synced'; x.erpSONo = data.soNo || data.orderNo || data.documentNo || x.erpSONo || ''; x.erpMessage = data.message || 'Accepted by ERP'; x.erpSyncedAt = new Date().toISOString(); x.history.push({ action: 'ERP Sync', by: currentUser.display, at: x.erpSyncedAt, erpSONo: x.erpSONo }); const p = state.dealerFulfilments.find(p => p.sourceSOId === x.id); if (p) p.erpSONo = x.erpSONo; audit('SYNC_ERP_SALES_ORDER', `${x.soNo} → ${x.erpSONo || 'accepted'}`); toast(`ERP accepted ${x.soNo}${x.erpSONo ? ' as ' + x.erpSONo : ''}`) } catch (e) { x.erpStatus = 'Sync Error'; x.erpMessage = e.message; audit('ERP_SYNC_ERROR', `${x.soNo}: ${e.message}`); toast(`ERP sync failed: ${e.message}`) } saveState(); renderSalesOrders91() };
  window.saveErpSettings91 = function () { if (currentUser?.role !== 'admin') return toast('Administrator access is required'); state.settings.erpSalesOrderApi = $('erpEndpoint91').value.trim(); state.settings.erpApiToken = $('erpToken91').value.trim(); audit('ERP_API_SETTINGS', 'Sales Order endpoint updated'); saveState(); toast('ERP API settings saved') };
  function refreshGenericLabels91() { const b = document.querySelector('[data-view="dealerfulfilment"]'); if (b) b.textContent = 'Order Fulfilment'; const title = document.querySelector('#dealerfulfilment .panel-title'); if (title) title.childNodes[0].nodeValue = 'Order Fulfilment & Delivery Monitoring '; const notice = document.querySelector('#dealerfulfilment .notice'); if (notice) notice.innerHTML = '<b>Bill To remains the customer.</b> Monitor PI and repeat Sales Order deliveries, split shipments, tracking, package proof and delivery completion.'; const createTitle = $('dfCreateModal')?.querySelector('.modal-head b'); if (createTitle) createTitle.textContent = 'Create Order Fulfilment Plan'; const createSub = $('dfCreateModal')?.querySelector('.modal-head .small'); if (createSub) createSub.textContent = 'Confirmed PI becomes the bill-to order. Sales Orders are linked automatically.'; const label = $('dfDeliveredQty')?.closest('.field')?.querySelector('label'); if (label) label.textContent = 'Delivered Box Quantity'; if ($('dfDeliveredQty')) $('dfDeliveredQty').placeholder = 'Number of boxes / packages'; const opts = $('dfMethod')?.options || [];[...opts].forEach(o => { if (o.value === DIRECT) o.textContent = 'Direct delivery to nominated recipient'; if (o.value === ALL) o.textContent = 'Deliver all to customer'; if (o.value === PICKUP) o.textContent = 'Customer pickup'; if (o.value === MIXED) o.textContent = 'Mixed delivery' }); const createBtn = document.querySelector('#dealerfulfilment .panel-title button'); if (createBtn) createBtn.textContent = '+ Create from PI' }
  const renderDf91 = window.renderDealerFulfilment; window.renderDealerFulfilment = function () { renderDf91(); refreshGenericLabels91(); const first = $('dfKpis')?.querySelector('.df-kpi span'); if (first) first.textContent = 'Orders' };
  const openCon91 = window.openDfConsignment; window.openDfConsignment = function (a, b = '') { openCon91(a, b); refreshGenericLabels91(); const w = $('dfConWarning'); if (w && w.textContent.includes('Delivered quantity')) w.innerHTML = w.innerHTML.replaceAll('Delivered quantity', 'Delivered box quantity') };
  const show91 = showView; showView = function (id) { const r = show91(id); if (id === 'salesorders') renderSalesOrders91(); if (id === 'settings') { $('erpEndpoint91').value = state.settings.erpSalesOrderApi || ''; $('erpToken91').value = state.settings.erpApiToken || '' } if (id === 'dealerfulfilment') refreshGenericLabels91(); return r };
  const refresh91 = refreshAll; refreshAll = function () { refresh91(); renderSalesOrders91(); refreshGenericLabels91() };
  window.spgsViewInvoiceAttachment91 = function (soId) {
    const so = state.salesOrders.find(x => x.id === soId);
    const att = so?.invoiceAttachment;
    if (!att || (!att.url && !att.dataUrl)) return toast('No invoice file attached to this order');
    if (att.url) {
      window.open(att.url, '_blank', 'noopener');
      return;
    }
    const w = window.open('', '_blank');
    if (!w) return toast('Popup blocked — allow popups to view invoice');
    if (String(att.mimeType || '').startsWith('image/') || String(att.dataUrl || '').startsWith('data:image/')) {
      w.document.write(`<html><head><title>${esc(att.fileName || 'Invoice')}</title></head><body style="margin:0;background:#111;display:flex;justify-content:center;align-items:center;min-height:100vh"><img src="${att.dataUrl}" style="max-width:100%;max-height:100vh"></body></html>`);
    } else {
      w.document.write(`<html><head><title>${esc(att.fileName || 'Invoice')}</title></head><body style="margin:0"><iframe src="${att.dataUrl}" style="border:0;width:100vw;height:100vh"></iframe></body></html>`);
    }
    w.document.close();
  };

  window.spgsOpenInvoiceModal91 = async function (soId) {
    const so = state.salesOrders.find(x => x.id === soId);
    if (!so) return toast('Sales order not found');
    const currentInv = so.invoiceNo || so.invoice_no || '';
    const currentComp = so.invoicedCompany || so.invoiced_company || 'Softcreation (Pvt) Ltd';

    let overlay = document.getElementById('spgsInvModal91');
    if (overlay) overlay.remove();
    overlay = document.createElement('div');
    overlay.id = 'spgsInvModal91';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;';
    overlay.innerHTML = `
     <div style="background:#fff;color:#0f172a;border-radius:16px;max-width:480px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.25);overflow:hidden;font-family:inherit">
       <div style="background:linear-gradient(135deg,#0d7a68,#0a5c4e);color:#fff;padding:16px 20px;display:flex;justify-content:space-between;align-items:center">
         <div>
           <div style="font-size:11px;font-weight:800;letter-spacing:1px;opacity:.85">INVOICE DETAILS</div>
           <div style="font-size:16px;font-weight:800">${esc(so.soNo)} • ${esc(so.customerName || '')}</div>
         </div>
         <button id="spgsInvClose91" style="background:transparent;border:none;color:#fff;font-size:20px;cursor:pointer">✕</button>
       </div>
       <div style="padding:18px 20px;display:flex;flex-direction:column;gap:12px">
         <div>
           <label style="font-size:11px;font-weight:800;color:#475569;display:block;margin-bottom:5px">ATTACH INVOICE PDF / IMAGE (Auto-detects Invoice No.)</label>
           <input id="spgsInvFile91" type="file" accept=".pdf,image/*" style="width:100%;padding:8px;border:1px solid #cbd5e1;border-radius:10px;font-size:12px">
           ${so.invoiceAttachment?.fileName ? `<div style="font-size:11px;color:#0f766e;margin-top:4px;font-weight:700">Current file: ${esc(so.invoiceAttachment.fileName)}</div>` : ''}
         </div>
         <div>
           <label style="font-size:11px;font-weight:800;color:#475569;display:block;margin-bottom:5px">INVOICED COMPANY *</label>
           <select id="spgsInvComp91" style="width:100%;padding:9px 10px;border:1px solid #cbd5e1;border-radius:10px;font-size:13px;font-weight:700">
             <option value="Softcreation (Pvt) Ltd" ${currentComp === 'Softcreation (Pvt) Ltd' ? 'selected' : ''}>Softcreation (Pvt) Ltd</option>
             <option value="Translanka Nexus (Pvt) Ltd" ${currentComp === 'Translanka Nexus (Pvt) Ltd' ? 'selected' : ''}>Translanka Nexus (Pvt) Ltd</option>
           </select>
         </div>
         <div>
           <label style="font-size:11px;font-weight:800;color:#475569;display:block;margin-bottom:5px">INVOICE NUMBER * (Auto-filled or edit manually)</label>
           <input id="spgsInvNo91" type="text" value="${esc(currentInv)}" placeholder="e.g. INV-2026-0894" style="width:100%;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px;font-weight:700;box-sizing:border-box">
           <div id="spgsInvSuggest91" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:7px"></div>
         </div>
         <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
           <button id="spgsInvCancel91" class="btn ghost sm" type="button">Cancel</button>
           <button id="spgsInvSave91" class="btn green sm" type="button" style="background:#0f766e;color:#fff;padding:8px 16px;font-weight:800">Save Invoice Details</button>
         </div>
       </div>
     </div>`;
    document.body.appendChild(overlay);

    let pendingAttachment = null;
    const close = () => overlay.remove();
    overlay.querySelector('#spgsInvClose91').onclick = close;
    overlay.querySelector('#spgsInvCancel91').onclick = close;

    const extractCandidates = (text) => {
      const found = [];
      const add = (s) => {
        const c = String(s || '').trim().replace(/^[:#\s]+|[,.;:\s]+$/g, '');
        if (c.length < 3 || c.length > 36 || !/\d/.test(c)) return;
        if (/^(19|20)\d{2}$/.test(c)) return;
        if (!found.some(x => x.toLowerCase() === c.toLowerCase())) found.push(c);
      };
      (text.match(/\b(?:INV|INVOICE|SI|TI|TX|IN|SC|TL)[-_/\s]?[A-Z0-9]{2,}(?:[-_/][A-Z0-9]{2,})*\b/gi) || []).forEach(m => {
        if (m.toLowerCase() !== 'invoice') add(m.replace(/\s+/g, '-'));
      });
      for (const m of text.matchAll(/(?:invoice\s*(?:no\.?|number|#)|inv\.?\s*(?:no\.?|#))\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{2,28})/gi)) add(m[1]);
      for (const m of text.matchAll(/\b\d{5,10}\b/g)) add(m[0]);
      return found.slice(0, 6);
    };

    overlay.querySelector('#spgsInvFile91').onchange = async (ev) => {
      const f = ev.target.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = String(reader.result || '');
        pendingAttachment = { fileName: f.name, mimeType: f.type || 'application/octet-stream', dataUrl, uploadedAt: new Date().toISOString(), uploadedBy: currentUser?.display || 'Staff' };
        let scanText = f.name + ' ';
        try {
          if (f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf') {
            const raw = await f.text();
            scanText += raw.replace(/[^\x20-\x7E]/g, ' ');
          }
        } catch (_) { }
        const cands = extractCandidates(scanText);
        const box = overlay.querySelector('#spgsInvSuggest91');
        const inp = overlay.querySelector('#spgsInvNo91');
        if (cands.length) {
          inp.value = cands[0];
          box.innerHTML = cands.map(c => `<button type="button" data-c="${esc(c)}" style="padding:3px 9px;border-radius:999px;border:1px solid #0f766e;background:#ecfdf5;color:#0f766e;font-size:11px;font-weight:700;cursor:pointer">${esc(c)}</button>`).join('');
          box.querySelectorAll('button').forEach(b => { b.onclick = () => { inp.value = b.dataset.c; } });
        }
      };
      reader.readAsDataURL(f);
    };

    overlay.querySelector('#spgsInvSave91').onclick = async () => {
      const cleanInv = overlay.querySelector('#spgsInvNo91').value.trim();
      const company = overlay.querySelector('#spgsInvComp91').value;
      if (!cleanInv) return alert('Invoice number is required.');

      so.invoiceNo = cleanInv;
      so.invoice_no = cleanInv;
      so.invoicedCompany = company;
      so.invoiced_company = company;
      so.invoicedAt = new Date().toISOString();
      so.invoicedBy = currentUser?.display || 'Staff';
      so.updatedAt = new Date().toISOString();
      if (pendingAttachment) {
        so.invoiceAttachment = pendingAttachment;
      }
      saveState();
      renderSalesOrders91();
      close();

      try {
        if (typeof miRpc === 'function') {
          await miRpc('ordexa_spgs_set_invoice_details', {
            p_session_token: state.userSessionToken || '',
            p_sales_order_id: so.id,
            p_sales_order_no: so.soNo,
            p_invoice_no: cleanInv,
            p_invoiced_company: company,
            p_user_name: currentUser?.display || 'Staff'
          });
          toast(`✅ Invoice #${cleanInv} synced to database!`);
        } else {
          toast(`✅ Invoice #${cleanInv} saved`);
        }
      } catch (e) {
        console.warn('RPC sync notice:', e);
        toast(`Invoice #${cleanInv} saved locally`);
      }
    };
  };

  const access91 = applyUserAccess; applyUserAccess = function () { access91(); const b = document.querySelector('[data-view="salesorders"]'); if (b) b.style.display = hasPerm('sales_orders') ? 'inline-block' : 'none' };
  const saveBoxes91 = window.saveDfConsignment; window.saveDfConsignment = async function () { const p = state.dealerFulfilments.find(x => x.id === $('dfPlanId')?.value), id = $('dfConId')?.value, before = p?.consignments.find(x => x.id === id)?.updatedAt || '', boxes = Number($('dfDeliveredQty')?.value || 0), status = $('dfStatus')?.value; if (status === 'Delivered' && p) { const c = p.consignments.find(x => x.id === id), itemQty = (c?.allocations || []).reduce((s, x) => s + Number(x.qty || 0), 0); if (boxes > itemQty && $('dfDeliveredQty')) $('dfDeliveredQty').value = Math.min(itemQty || 1, 1) } await saveBoxes91(); const c = id ? p?.consignments.find(x => x.id === id) : null; if (c && c.updatedAt !== before && status === 'Delivered') { c.deliveredBoxQty = boxes; c.deliveredQty = boxes; saveState(); renderDealerFulfilment() } };
  const saveSOBase91 = window.saveSalesOrder91; window.saveSalesOrder91 = function (sync = false) { const existing = state.salesOrders.find(x => x.id === $('soId91')?.value), oldPlan = existing && state.dealerFulfilments.find(p => p.sourceSOId === existing.id); if (oldPlan?.consignments.some(c => ['Handed to Courier', 'In Transit', 'Delivered', 'Returned'].includes(c.status))) { toast('This SO already has a dispatched shipment. Create a new SO revision instead of changing quantities.'); return } const so = saveSOBase91(sync); if (!so) return so; const p = state.dealerFulfilments.find(x => x.sourceSOId === so.id); if (p) { p.method = so.method; p.instructions = so.note || ''; p.poRef = so.customerRef || ''; p.lines = so.lines.map(l => ({ desc: l.desc, size: l.size, material: l.material, layout: l.layout, pcs: l.pcs, qty: l.qty, unit: l.unit })); if (p.consignments.length === 1) { const c = p.consignments[0]; c.allocations = p.lines.map((l, i) => ({ lineIndex: i, qty: l.qty })); if (so.method === DIRECT) { Object.assign(c, { recipient: so.shipTo.name, phone: so.shipTo.phone, address: so.shipTo.address, map: so.shipTo.map }) } } saveState(); renderDealerFulfilment() } return so };
  refreshGenericLabels91(); renderSalesOrders91(); applyUserAccess(); saveState();
})();
