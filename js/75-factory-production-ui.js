/* SoftCreation Label Production System V2 — Interactive Role-Filtered UI */
(function () {
  'use strict';

  const ui = {
    subtab: 'overview',
    toolsExpanded: false,
    grnExpanded: false,
    storesPage: 1,
    storesPageSize: 10,
    storesSearch: '',
    search: '',
    statusFilter: 'open',
    sortBy: 'created_desc',
    jbrStatusFilter: 'all',
    activeProductKey: '',
    productModalTab: 'overview',
    selectedProductJobId: '',
    autoEnsuringKeys: new Set(),
    selectedSlitterJobId: '',
    selectedPackingJobId: '',
    selectedDispatchJobId: '',
    sigPad: null,
  };

  function F() {
    return window.SpgsFactoryV2;
  }

  function escH(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtN(v) {
    const n = Number(v || 0);
    return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '0';
  }

  function fmtDur(sec) {
    const s = Math.max(0, Math.floor(Number(sec || 0)));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h > 0 ? `${h}h ${m}m` : m > 0 ? `${m}m ${r}s` : `${r}s`;
  }

  function notify(msg) {
    if (typeof window.toast === 'function') window.toast(msg);
    else alert(msg);
  }

  function stageClass(st) {
    if (st === 'completed' || st === 'dispatched' || st === 'grn_completed') return 'st-done';
    if (st === 'in_progress' || st === 'partially_dispatched' || st === 'partial_grn') return 'st-active';
    if (st === 'not_required') return 'st-na';
    return '';
  }

  function stageLabel(st) {
    const map = {
      pending: 'Pending',
      in_progress: 'Running',
      completed: 'Done',
      not_required: 'Reused SF',
      partially_dispatched: 'Partial',
      dispatched: 'Sent',
      partial_grn: 'Partial',
      grn_completed: 'Closed',
    };
    return map[st] || st || 'Pending';
  }

  function jobStatusPill(st) {
    if (st === 'total_job_done') return '<span class="fv2-pill green">Total Job Done</span>';
    if (st === 'partially_dispatched') return '<span class="fv2-pill amber">Partially Dispatched</span>';
    if (st === 'cancelled') return '<span class="fv2-pill red">Cancelled</span>';
    return '<span class="fv2-pill teal">Active</span>';
  }

  function jbrStatusPill(st) {
    if (st === 'available') return '<span class="fv2-pill green">Available</span>';
    if (st === 'reserved') return '<span class="fv2-pill blue">Reserved</span>';
    if (st === 'in_use') return '<span class="fv2-pill amber">In Use</span>';
    if (st === 'in_flatbed') return '<span class="fv2-pill purple">In Flatbed</span>';
    if (st === 'consumed') return '<span class="fv2-pill">Consumed</span>';
    return `<span class="fv2-pill red">${escH(st)}</span>`;
  }

  /* -------------------------------------------------------------------------
   * Permissions, Navigation & View Mount
   * ------------------------------------------------------------------------- */
  function registerPermissions() {
    if (typeof window.USER_FEATURES === 'undefined') return;
    [
      ['factory_v2_overview', 'Factory V2 — Job Overview & Close'],
      ['factory_v2_flatbed', 'Factory V2 — Flatbed & Semi-JBR'],
      ['factory_v2_slitter', 'Factory V2 — Slitter Queue'],
      ['factory_v2_packing', 'Factory V2 — Packing & Packages'],
      ['factory_v2_dispatch', 'Factory V2 — Partial Dispatch'],
      ['factory_v2_grn', 'Factory V2 — Head Office GRN'],
    ].forEach((pair) => {
      if (!window.USER_FEATURES.some((x) => x[0] === pair[0])) {
        window.USER_FEATURES.push(pair);
      }
    });
  }

  function ensureShellMounted() {
    registerPermissions();

    // Remove any separate Factory V2 nav button or top Products mount if present
    const oldNav = document.querySelector('.navbtn[data-view="factoryv2"]');
    if (oldNav) oldNav.remove();
    const oldSec = document.getElementById('factoryv2');
    if (oldSec) oldSec.remove();
    const oldMount = document.getElementById('fv2ProductsMount');
    if (oldMount) oldMount.remove();

    // 2. Non-destructive compact Factory Partial GRN toggle inside existing Stores / GRN tab (#stores)
    const storesSec = document.getElementById('stores');
    if (storesSec && !document.getElementById('fv2StoresGrnMount')) {
      const body = storesSec.querySelector('.panel-body');
      if (body) {
        const grnMount = document.createElement('div');
        grnMount.id = 'fv2StoresGrnMount';
        grnMount.className = 'fv2-shell';
        grnMount.style.marginBottom = '12px';
        body.insertBefore(grnMount, body.firstChild);
      }
    }

    // Inject modals
    if (!document.getElementById('fv2NewJobModal')) {
      const modalHost = document.createElement('div');
      modalHost.innerHTML = `
        <!-- New Factory Job Modal -->
        <div id="fv2NewJobModal" class="modal">
          <div class="modal-card" style="max-width:740px">
            <div class="modal-head">
              <b>Create Parent Factory Job</b>
              <button class="closex" onclick="closeModal('fv2NewJobModal')">×</button>
            </div>
            <div class="modal-body" id="fv2NewJobBody"></div>
          </div>
        </div>

        <!-- Total Job Done Modal -->
        <div id="fv2CloseJobModal" class="modal">
          <div class="modal-card" style="max-width:560px">
            <div class="modal-head">
              <b>Confirm Total Job Done</b>
              <button class="closex" onclick="closeModal('fv2CloseJobModal')">×</button>
            </div>
            <div class="modal-body" id="fv2CloseJobBody"></div>
          </div>
        </div>

        <!-- Generic Action Modal (Flatbed Finish / Slitter Finish / GRN / Reserve) -->
        <div id="fv2ActionModal" class="modal">
          <div class="modal-card" style="max-width:600px">
            <div class="modal-head">
              <b id="fv2ActionModalTitle">Factory Action</b>
              <button class="closex" onclick="closeModal('fv2ActionModal')">×</button>
            </div>
            <div class="modal-body" id="fv2ActionModalBody"></div>
          </div>
        </div>`;
      document.body.appendChild(modalHost);
    }
  }

  /* -------------------------------------------------------------------------
   * Sub-tab Access List
   * ------------------------------------------------------------------------- */
  function availableSubtabs() {
    const f = F();
    const s = f.state;
    const activeJobs = s.jobs.filter((j) => j.job_status !== 'total_job_done' && j.job_status !== 'cancelled');
    const flatbedNeed = activeJobs.filter((j) => j.flatbed_status === 'pending' || j.flatbed_status === 'in_progress');
    const availJbrs = s.semiJbrs.filter((x) => x.status === 'available' || x.status === 'reserved');
    const slitterNeed = activeJobs.filter((j) => j.slitter_status !== 'completed');
    const packingNeed = activeJobs.filter((j) => s.slitterRuns.some((r) => r.job_id === j.id && r.status === 'completed'));
    const readyDispatchJobs = activeJobs.filter((j) => s.packages.some((p) => p.job_id === j.id && p.status === 'ready'));
    const pendingGrns = s.dispatches.filter((d) => d.grn_status === 'pending');

    const tabs = [];
    if (f.hasFactoryPerm('factory_v2_overview')) tabs.push({ id: 'overview', label: 'Jobs Overview', count: activeJobs.length });
    if (f.hasFactoryPerm('factory_v2_flatbed')) tabs.push({ id: 'flatbed', label: 'Flatbed (3-Input)', count: flatbedNeed.length });
    if (f.hasFactoryPerm('factory_v2_flatbed') || f.hasFactoryPerm('factory_v2_slitter')) tabs.push({ id: 'semijbr', label: 'Semi-JBR Stock', count: availJbrs.length });
    if (f.hasFactoryPerm('factory_v2_slitter')) tabs.push({ id: 'slitter', label: 'Slitter Queue', count: slitterNeed.length });
    if (f.hasFactoryPerm('factory_v2_packing')) tabs.push({ id: 'packing', label: 'Packing & Packages', count: packingNeed.length });
    if (f.hasFactoryPerm('factory_v2_dispatch')) tabs.push({ id: 'dispatch', label: 'Partial Dispatch', count: readyDispatchJobs.length });
    return tabs;
  }

  /* -------------------------------------------------------------------------
   * Main Renderer (Mounted inside Products & Stores / GRN tabs)
   * ------------------------------------------------------------------------- */
  function render() {
    ensureShellMounted();
    if (!F()) return;
    renderProductsWorkspace();
    renderStoresGrnPanel();
  }

  function renderProductsWorkspace() {
    const oldMount = document.getElementById('fv2ProductsMount');
    if (oldMount) oldMount.remove();
    refreshOpenProductFactoryRoot();
    if (document.getElementById('productionproducts')?.classList.contains('active')) {
      try { window.renderProductionProducts?.(); } catch (_) {}
    }
  }

  function renderExpandedStageBody() {
    const f = F();
    let bodyHtml = '';
    if (ui.subtab === 'overview') bodyHtml = renderOverview();
    else if (ui.subtab === 'flatbed') bodyHtml = renderFlatbed();
    else if (ui.subtab === 'semijbr') bodyHtml = renderSemiJbrStock();
    else if (ui.subtab === 'slitter') bodyHtml = renderSlitter();
    else if (ui.subtab === 'packing') bodyHtml = renderPacking();
    else if (ui.subtab === 'dispatch') bodyHtml = renderDispatch();

    return `
      <div style="border-top:1px solid rgba(15,23,42,0.1);padding-top:12px">
        ${!f.canSeeCustomerDemand() ? '<div class="fv2-privacy-banner" style="margin-bottom:10px">🔒 Factory Floor View: Customer names, prices, and payment details are hidden.</div>' : ''}
        ${bodyHtml}
      </div>`;
  }

  function renderStoresGrnPanel() {
    const grnRoot = document.getElementById('fv2StoresGrnMount');
    if (!grnRoot || !F()) return;
    if (!F().hasFactoryPerm('factory_v2_grn')) {
      grnRoot.innerHTML = '';
      return;
    }
    const pendingCount = F().state.dispatches.filter((d) => d.grn_status === 'pending').length;
    grnRoot.innerHTML = `
      <div class="fv2-card" style="padding:10px 12px;gap:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <b style="font-size:13px;color:#087f83">Factory Partial Dispatches — Head Office GRN</b>
            <span class="fv2-pill ${pendingCount > 0 ? 'amber' : 'green'}">${pendingCount} Pending</span>
          </div>
          <div style="display:flex;gap:6px;align-items:center">
            <button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.refresh(true)">↻ Sync</button>
            <button type="button" class="btn ${ui.grnExpanded ? 'ghost' : 'primary'} sm" onclick="SpgsFactoryV2UI.toggleGrnPanel()">
              ${ui.grnExpanded ? '▲ Hide Partial GRN' : '▼ Open Partial GRN'}
            </button>
          </div>
        </div>
        ${ui.grnExpanded ? `<div style="border-top:1px solid rgba(15,23,42,0.1);padding-top:10px">${renderGrn()}</div>` : ''}
      </div>
    `;
  }

  /* -------------------------------------------------------------------------
   * Pagination for Stores / GRN Queue (#storesQueue)
   * ------------------------------------------------------------------------- */
  function applyStoresQueuePagination() {
    const qEl = document.getElementById('storesQueue');
    if (!qEl) return;
    const table = qEl.querySelector('table');
    const tbody = table?.querySelector('tbody');
    if (!tbody) return;

    const allRows = Array.from(tbody.querySelectorAll('tr'));
    if (!allRows.length) return;

    const term = String(ui.storesSearch || '').trim().toLowerCase();
    const matched = term
      ? allRows.filter((tr) => tr.textContent.toLowerCase().includes(term))
      : allRows;

    const pageSize = Math.max(5, Number(ui.storesPageSize || 10));
    const totalPages = Math.max(1, Math.ceil(matched.length / pageSize));
    if (ui.storesPage > totalPages) ui.storesPage = totalPages;
    if (ui.storesPage < 1) ui.storesPage = 1;

    const startIdx = (ui.storesPage - 1) * pageSize;
    const endIdx = startIdx + pageSize;
    const visibleSet = new Set(matched.slice(startIdx, endIdx));

    allRows.forEach((tr) => {
      tr.style.display = visibleSet.has(tr) ? '' : 'none';
    });

    // Inject or update top search bar & bottom pagination bar
    let topBar = document.getElementById('fv2StoresSearchBar');
    if (!topBar) {
      topBar = document.createElement('div');
      topBar.id = 'fv2StoresSearchBar';
      topBar.className = 'fv2-toolbar';
      topBar.style.marginBottom = '10px';
      qEl.insertBefore(topBar, table);
    }
    topBar.innerHTML = `
      <div class="fv2-toolbar-left">
        <input id="fv2StoresSearchInput" class="fv2-input" style="min-width:220px" placeholder="Search dispatch no, order, customer, GRN..." value="${escH(ui.storesSearch)}" oninput="SpgsFactoryV2UI.setStoresSearch(this.value)" />
        <select class="fv2-select" onchange="SpgsFactoryV2UI.setStoresPageSize(this.value)">
          <option value="10" ${pageSize === 10 ? 'selected' : ''}>10 / page</option>
          <option value="25" ${pageSize === 25 ? 'selected' : ''}>25 / page</option>
          <option value="50" ${pageSize === 50 ? 'selected' : ''}>50 / page</option>
        </select>
      </div>
      <div class="fv2-toolbar-right">
        <span class="fv2-spec-sub">Showing <b>${matched.length ? startIdx + 1 : 0}–${Math.min(endIdx, matched.length)}</b> of <b>${matched.length}</b> dispatch(es)</span>
      </div>`;

    // Restore focus if user is actively typing in search
    const activeInput = document.getElementById('fv2StoresSearchInput');
    if (activeInput && ui._keepStoresSearchFocus) {
      activeInput.focus();
      activeInput.setSelectionRange(activeInput.value.length, activeInput.value.length);
      ui._keepStoresSearchFocus = false;
    }

    let pager = document.getElementById('fv2StoresPager');
    if (!pager) {
      pager = document.createElement('div');
      pager.id = 'fv2StoresPager';
      pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:10px;margin-top:12px;flex-wrap:wrap';
      qEl.appendChild(pager);
    }
    pager.innerHTML = `
      <button type="button" class="btn ghost sm" ${ui.storesPage <= 1 ? 'disabled' : ''} onclick="SpgsFactoryV2UI.setStoresPage(${ui.storesPage - 1})">← Previous</button>
      <span class="fv2-spec-sub">Page <b>${ui.storesPage}</b> / <b>${totalPages}</b></span>
      <button type="button" class="btn ghost sm" ${ui.storesPage >= totalPages ? 'disabled' : ''} onclick="SpgsFactoryV2UI.setStoresPage(${ui.storesPage + 1})">Next →</button>
    `;
  }

  /* -------------------------------------------------------------------------
   * SUB-TAB 1: JOBS OVERVIEW
   * ------------------------------------------------------------------------- */
  function renderOverview() {
    const f = F();
    const s = f.state;
    const q = ui.search.trim().toLowerCase();
    let jobs = s.jobs.slice();

    if (ui.statusFilter === 'open') {
      jobs = jobs.filter((j) => j.job_status !== 'total_job_done' && j.job_status !== 'cancelled');
    } else if (ui.statusFilter !== 'all') {
      jobs = jobs.filter((j) => j.job_status === ui.statusFilter);
    }

    if (q) {
      jobs = jobs.filter((j) =>
        `${j.job_no} ${j.size_label} ${j.material} ${j.layout} ${j.description} ${j.source_pc_request_no || ''}`
          .toLowerCase()
          .includes(q)
      );
    }

    jobs.sort((a, b) => {
      if (ui.sortBy === 'updated_desc') return Date.parse(b.updated_at || 0) - Date.parse(a.updated_at || 0);
      if (ui.sortBy === 'created_asc') return Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0);
      return Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0);
    });

    const toolbar = `
      <div class="fv2-toolbar" style="margin-bottom:12px">
        <div class="fv2-toolbar-left">
          <input class="fv2-input" style="min-width:220px" placeholder="Search Job ID, size, material..." value="${escH(ui.search)}" oninput="SpgsFactoryV2UI.setSearch(this.value)" />
          <select class="fv2-select" onchange="SpgsFactoryV2UI.setStatusFilter(this.value)">
            <option value="open" ${ui.statusFilter === 'open' ? 'selected' : ''}>Open Jobs (Active + Partial)</option>
            <option value="active" ${ui.statusFilter === 'active' ? 'selected' : ''}>Active Only</option>
            <option value="partially_dispatched" ${ui.statusFilter === 'partially_dispatched' ? 'selected' : ''}>Partially Dispatched</option>
            <option value="total_job_done" ${ui.statusFilter === 'total_job_done' ? 'selected' : ''}>Total Job Done</option>
            <option value="all" ${ui.statusFilter === 'all' ? 'selected' : ''}>All Jobs</option>
          </select>
          <select class="fv2-select" onchange="SpgsFactoryV2UI.setSort(this.value)">
            <option value="created_desc" ${ui.sortBy === 'created_desc' ? 'selected' : ''}>Sort: Latest Added</option>
            <option value="updated_desc" ${ui.sortBy === 'updated_desc' ? 'selected' : ''}>Sort: Latest Updated</option>
            <option value="created_asc" ${ui.sortBy === 'created_asc' ? 'selected' : ''}>Sort: Oldest First</option>
          </select>
        </div>
        <div class="fv2-toolbar-right">
          <button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.openNewJobModal()">+ New Factory Job</button>
        </div>
      </div>`;

    if (!jobs.length) {
      return `${toolbar}<div class="fv2-empty">No Factory V2 jobs match your filter. Click <b>+ New Factory Job</b> or release an approved Production Control request.</div>`;
    }

    const cards = jobs
      .map((j) => {
        const balanceToDispatch = Math.max(0, Number(j.target_qty || 0) - Number(j.dispatched_rolls || 0));
        const readyToDispatch = s.packages
          .filter((p) => p.job_id === j.id && p.status === 'ready')
          .reduce((a, p) => a + Number(p.rolls_qty || 0), 0);
        const showCustomers = f.canSeeCustomerDemand() && Array.isArray(j.customer_demand_json) && j.customer_demand_json.length > 0;
        const modePill =
          j.production_mode === 'mode_b_extra_stock'
            ? `<span class="fv2-pill purple">Mode B (+${j.extra_jbr_count || 1} Extra JBR)</span>`
            : '<span class="fv2-pill">Mode A (Exact)</span>';
        const prioPill =
          j.priority === 'critical'
            ? '<span class="fv2-pill red">CRITICAL</span>'
            : j.priority === 'urgent'
              ? '<span class="fv2-pill amber">URGENT</span>'
              : '';

        return `
          <div class="fv2-card">
            <div class="fv2-card-head">
              <div>
                <div class="fv2-job-no">${escH(j.job_no)}</div>
                <div class="fv2-spec-title">${escH(j.size_label)} • ${escH(j.material)}</div>
                <div class="fv2-spec-sub">${escH(j.description)} • ${escH(j.layout)} • ${fmtN(j.pcs_per_roll)} pcs/roll • ${j.core_size_inch || 1}" core • ${fmtN(j.roll_length_m)} m/roll</div>
              </div>
              <div style="text-align:right">${jobStatusPill(j.job_status)}</div>
            </div>

            <div class="fv2-pill-row">
              ${modePill}
              ${prioPill}
              ${j.required_date ? `<span class="fv2-pill">Need: ${escH(j.required_date)}</span>` : ''}
              ${j.source_pc_request_no ? `<span class="fv2-pill blue">PC: ${escH(j.source_pc_request_no)}</span>` : ''}
            </div>

            <div class="fv2-stage-strip">
              <div class="fv2-stage-box ${stageClass(j.flatbed_status)}"><small>Flatbed</small><b>${stageLabel(j.flatbed_status)}</b></div>
              <div class="fv2-stage-box ${stageClass(j.slitter_status)}"><small>Slitter</small><b>${stageLabel(j.slitter_status)}</b></div>
              <div class="fv2-stage-box ${stageClass(j.packing_status)}"><small>Packing</small><b>${stageLabel(j.packing_status)}</b></div>
              <div class="fv2-stage-box ${stageClass(j.dispatch_status)}"><small>Dispatch</small><b>${stageLabel(j.dispatch_status)}</b></div>
              <div class="fv2-stage-box ${stageClass(j.grn_status)}"><small>GRN</small><b>${stageLabel(j.grn_status)}</b></div>
            </div>

            <div class="fv2-counters">
              <div class="fv2-counter"><small>Target</small><b>${fmtN(j.target_qty)}</b></div>
              <div class="fv2-counter"><small>Est. Slit</small><b>${fmtN(j.estimated_rolls)}</b></div>
              <div class="fv2-counter"><small>Actual Good</small><b>${fmtN(j.confirmed_good_rolls)}</b></div>
              <div class="fv2-counter"><small>Ready Pkg</small><b>${fmtN(readyToDispatch)}</b></div>
              <div class="fv2-counter"><small>Dispatched</small><b>${fmtN(j.dispatched_rolls)}</b></div>
              <div class="fv2-counter"><small>Balance</small><b>${fmtN(balanceToDispatch)}</b></div>
              <div class="fv2-counter"><small>GRN Recv</small><b>${fmtN(j.grn_received_rolls)}</b></div>
              <div class="fv2-counter"><small>Surplus</small><b>${fmtN(j.surplus_rolls)}</b></div>
            </div>

            ${j.factory_instructions ? `<div class="fv2-spec-sub"><b>Factory Note:</b> ${escH(j.factory_instructions)}</div>` : ''}
            ${
              showCustomers
                ? `<div class="fv2-spec-sub" style="padding:7px 9px;border-radius:9px;background:rgba(8,127,131,0.08)"><b>PC Customer Breakdown (Hidden from Factory):</b> ${j.customer_demand_json
                    .map((c) => `${escH(c.customer || c.name || 'Stock')} (${fmtN(c.qty)})`)
                    .join(' + ')}</div>`
                : ''
            }

            <div class="fv2-actions">
              ${j.job_status !== 'total_job_done' ? `<button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.jumpTo('flatbed','${j.id}')">Flatbed</button>` : ''}
              ${j.job_status !== 'total_job_done' ? `<button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.jumpTo('slitter','${j.id}')">Slitter</button>` : ''}
              ${j.job_status !== 'total_job_done' ? `<button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.jumpTo('packing','${j.id}')">Packing</button>` : ''}
              ${readyToDispatch > 0 && j.job_status !== 'total_job_done' ? `<button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.jumpTo('dispatch','${j.id}')">Dispatch (${fmtN(readyToDispatch)})</button>` : ''}
              <button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.printRollLabelPrompt('${j.id}')">Roll Label</button>
              ${j.job_status !== 'total_job_done' ? `<button type="button" class="btn green sm" onclick="SpgsFactoryV2UI.openCloseJobModal('${j.id}')">✓ Total Job Done</button>` : `<span class="fv2-spec-sub">Closed by ${escH(j.closed_by || 'Supervisor')}</span>`}
            </div>
          </div>`;
      })
      .join('');

    return `${toolbar}<div class="fv2-grid">${cards}</div>`;
  }

  /* -------------------------------------------------------------------------
   * SUB-TAB 2: FLATBED (3-INPUT SIMPLE OPERATOR VIEW)
   * ------------------------------------------------------------------------- */
  function renderFlatbed() {
    const s = F().state;
    const openJobs = s.jobs.filter((j) => j.job_status !== 'total_job_done' && j.job_status !== 'cancelled');
    const inFlatbed = s.semiJbrs.filter((x) => x.status === 'in_flatbed');

    const activeSection = inFlatbed.length
      ? `<div class="fv2-card" style="margin-bottom:14px;border-color:#a855f7">
          <div class="fv2-card-head"><b>Running on Flatbed (${inFlatbed.length})</b><span class="fv2-pill purple">Enter Punching Count to Finish</span></div>
          <div class="fv2-table-wrap"><table class="fv2-table">
            <thead><tr><th>SF Code</th><th>Job No</th><th>Spec</th><th>Die-Cut (mm/punch)</th><th>Actual Width (mm)</th><th>Started</th><th>Action</th></tr></thead>
            <tbody>
              ${inFlatbed
                .map(
                  (sf) => `<tr>
                    <td><b>${escH(sf.sf_code)}</b></td>
                    <td>${escH(sf.source_job_no)}</td>
                    <td>${escH(sf.size_label)} • ${escH(sf.material)}</td>
                    <td>${fmtN(sf.die_cut_length_mm)} mm</td>
                    <td>${fmtN(sf.actual_jbr_width_mm)} mm</td>
                    <td>${sf.started_at ? new Date(sf.started_at).toLocaleTimeString() : '—'}</td>
                    <td><button type="button" class="btn green sm" onclick="SpgsFactoryV2UI.openFinishFlatbedModal('${sf.id}')">Finish & Print QR</button></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table></div>
        </div>`
      : '';

    if (!openJobs.length) {
      return `${activeSection}<div class="fv2-empty">No open jobs in Flatbed queue.</div>`;
    }

    const cards = openJobs
      .map((j) => {
        const jobJbrs = s.semiJbrs.filter((x) => x.source_job_id === j.id || x.reserved_job_id === j.id);
        const compatAvail = s.semiJbrs.filter((x) => x.status === 'available' && x.die_key === j.die_key);
        return `
          <div class="fv2-card">
            <div class="fv2-card-head">
              <div>
                <div class="fv2-job-no">${escH(j.job_no)}</div>
                <div class="fv2-spec-title">${escH(j.size_label)} • ${escH(j.material)}</div>
                <div class="fv2-spec-sub">Target: <b>${fmtN(j.target_qty)}</b> rolls • ${escH(j.layout)} • ${fmtN(j.pcs_per_roll)} pcs/roll • Roll Web: ${fmtN(j.roll_length_m)} m</div>
              </div>
              <span class="fv2-pill ${j.production_mode === 'mode_b_extra_stock' ? 'purple' : 'teal'}">${j.production_mode === 'mode_b_extra_stock' ? `Mode B (+${j.extra_jbr_count} Extra)` : 'Mode A'}</span>
            </div>
            ${compatAvail.length ? `<div class="fv2-calc-preview">♻️ <b>${compatAvail.length} compatible Available Semi-JBR(s)</b> already in stock for ${escH(j.size_label)} ${escH(j.material)}! You can reserve them in <b>Semi-JBR Stock</b> without die-cutting new rolls.</div>` : ''}
            <div class="fv2-spec-sub">Linked JBRs: ${jobJbrs.length ? jobJbrs.map((x) => `<b>${escH(x.sf_code)}</b> (${escH(x.status)}, ${fmtN(x.web_length_m)}m)`).join(', ') : 'None yet'}</div>
            <div class="fv2-actions">
              <button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.openStartFlatbedModal('${j.id}')">+ Start Flatbed JBR (2 Inputs)</button>
            </div>
          </div>`;
      })
      .join('');

    return `${activeSection}<div class="fv2-grid">${cards}</div>`;
  }

  /* -------------------------------------------------------------------------
   * SUB-TAB 3: SEMI-FINISHED JBR STOCK (SF-xxxx)
   * ------------------------------------------------------------------------- */
  function renderSemiJbrStock() {
    const s = F().state;
    let rows = s.semiJbrs.slice();
    if (ui.jbrStatusFilter !== 'all') {
      rows = rows.filter((r) => r.status === ui.jbrStatusFilter);
    }

    const toolbar = `
      <div class="fv2-toolbar" style="margin-bottom:12px">
        <div class="fv2-toolbar-left">
          <select class="fv2-select" onchange="SpgsFactoryV2UI.setJbrStatusFilter(this.value)">
            <option value="all" ${ui.jbrStatusFilter === 'all' ? 'selected' : ''}>All Semi-JBRs (${s.semiJbrs.length})</option>
            <option value="available" ${ui.jbrStatusFilter === 'available' ? 'selected' : ''}>Available Stock</option>
            <option value="reserved" ${ui.jbrStatusFilter === 'reserved' ? 'selected' : ''}>Reserved for Job</option>
            <option value="in_use" ${ui.jbrStatusFilter === 'in_use' ? 'selected' : ''}>In Use (Slitter Locked)</option>
            <option value="consumed" ${ui.jbrStatusFilter === 'consumed' ? 'selected' : ''}>Consumed</option>
          </select>
        </div>
      </div>`;

    if (!rows.length) {
      return `${toolbar}<div class="fv2-empty">No Semi-Finished JBR records yet. Complete a Flatbed run to create an <b>SF-xxxx</b> stock roll.</div>`;
    }

    return `${toolbar}
      <div class="fv2-table-wrap"><table class="fv2-table">
        <thead><tr><th>SF Code</th><th>Die Spec</th><th>Width</th><th>Punches</th><th>Web (m)</th><th>Rem (m)</th><th>Area (m²)</th><th>Status</th><th>Reserved Job</th><th>Actions</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (sf) => `<tr>
                <td><b>${escH(sf.sf_code)}</b><div class="fv2-spec-sub">From: ${escH(sf.source_job_no || 'Stock')}</div></td>
                <td>${escH(sf.size_label)}<div class="fv2-spec-sub">${escH(sf.material)}</div></td>
                <td>${fmtN(sf.actual_jbr_width_mm)} mm</td>
                <td>${fmtN(sf.punching_count)}</td>
                <td>${fmtN(sf.web_length_m)} m</td>
                <td><b>${fmtN(sf.remaining_web_length_m)} m</b></td>
                <td>${fmtN(sf.gross_area_sqm)} m²</td>
                <td>${jbrStatusPill(sf.status)}</td>
                <td>${escH(sf.reserved_job_no || '—')}</td>
                <td>
                  <div style="display:flex;gap:5px;flex-wrap:wrap">
                    ${sf.status === 'available' ? `<button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.openReserveJbrModal('${sf.id}')">Reserve</button>` : ''}
                    ${sf.status === 'reserved' ? `<button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.releaseJbr('${sf.id}')">Release</button>` : ''}
                    <button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.reprintSfLabel('${sf.id}')">QR Label</button>
                  </div>
                </td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table></div>`;
  }

  /* -------------------------------------------------------------------------
   * SUB-TAB 4: SLITTER QUEUE (ESTIMATE ONLY + JBR LOCK)
   * ------------------------------------------------------------------------- */
  function renderSlitter(scopedJob = null) {
    const f = F();
    const s = f.state;
    const openJobs = scopedJob ? [scopedJob] : s.jobs.filter((j) => j.job_status !== 'total_job_done' && j.job_status !== 'cancelled');
    if (!scopedJob && !ui.selectedSlitterJobId && openJobs.length) ui.selectedSlitterJobId = openJobs[0].id;
    const job = scopedJob || openJobs.find((j) => j.id === ui.selectedSlitterJobId) || openJobs[0] || null;

    const activeRuns = s.slitterRuns.filter((r) => r.status === 'in_use');
    const activeBox = activeRuns.length
      ? `<div class="fv2-card" style="margin-bottom:14px;border-color:#f59e0b">
          <div class="fv2-card-head"><b>Slitter Runs Currently In Use (${activeRuns.length})</b><span class="fv2-pill amber">JBR Locked</span></div>
          <div class="fv2-table-wrap"><table class="fv2-table">
            <thead><tr><th>Job</th><th>SF JBR</th><th>Machine / Operator</th><th>Lanes</th><th>Roll Web</th><th>Est. Rolls</th><th>Started</th><th>Action</th></tr></thead>
            <tbody>
              ${activeRuns
                .map(
                  (r) => `<tr>
                    <td><b>${escH(r.job_no)}</b></td>
                    <td><b>${escH(r.sf_code)}</b></td>
                    <td>${escH(r.machine_name)} • ${escH(r.operator_name)}</td>
                    <td>${r.lanes_across}</td>
                    <td>${fmtN(r.roll_length_m)} m</td>
                    <td>~${fmtN(r.estimated_rolls)} (Est)</td>
                    <td>${new Date(r.started_at).toLocaleTimeString()}</td>
                    <td><button type="button" class="btn green sm" onclick="SpgsFactoryV2UI.openFinishSlitterModal('${r.id}')">Finish Slitter Run</button></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table></div>
        </div>`
      : '';

    if (!job) {
      return `${activeBox}<div class="fv2-empty">No open jobs available for Slitter.</div>`;
    }

    const eligibleJbrs = s.semiJbrs.filter(
      (x) =>
        (x.status === 'reserved' && x.reserved_job_id === job.id) ||
        (x.status === 'available' && x.die_key === job.die_key)
    );
    const jobRuns = s.slitterRuns.filter((r) => r.job_id === job.id);

    return `${activeBox}
      ${scopedJob ? '' : `<div class="fv2-toolbar" style="margin-bottom:12px">
        <div class="fv2-toolbar-left">
          <label style="font-weight:700;font-size:13px">Select Job:</label>
          <select class="fv2-select" style="min-width:300px" onchange="SpgsFactoryV2UI.selectSlitterJob(this.value)">
            ${openJobs
              .map(
                (j) => `<option value="${j.id}" ${j.id === job.id ? 'selected' : ''}>${escH(j.job_no)} — ${escH(j.size_label)} ${escH(j.material)} (${escH(j.layout)}, Target ${fmtN(j.target_qty)})</option>`
              )
              .join('')}
          </select>
        </div>
      </div>`}

      <div class="fv2-card" style="margin-bottom:14px">
        <div class="fv2-card-head">
          <div>
            <div class="fv2-job-no">${escH(job.job_no)} — Ready Semi-JBRs for Slitting</div>
            <div class="fv2-spec-sub">Auto Roll Length: <b>${fmtN(job.roll_length_m)} m/roll</b> (${job.label_height_mm}mm + ${job.gap_mm}mm gap × ${fmtN(job.pcs_per_roll)} ÷ ${job.up_count}UP) • Target: <b>${fmtN(job.target_qty)}</b> • Est. Slit So Far: <b>${fmtN(job.estimated_rolls)}</b></div>
          </div>
          <span class="fv2-pill teal">Estimate Only — Actuals at Packing</span>
        </div>
        ${
          eligibleJbrs.length
            ? `<div class="fv2-table-wrap"><table class="fv2-table">
                <thead><tr><th>SF Code</th><th>Status</th><th>Actual Width</th><th>Available Web</th><th>Auto Lanes</th><th>Est. Rolls</th><th>Action</th></tr></thead>
                <tbody>
                  ${eligibleJbrs
                    .map((sf) => {
                      const lanes = f.calcLanesAcross(sf.actual_jbr_width_mm, job.label_width_mm, job.up_count);
                      const webM = Number(sf.remaining_web_length_m || sf.web_length_m || 0);
                      const est = f.calcEstimatedRolls(webM, job.roll_length_m, lanes);
                      return `<tr>
                        <td><b>${escH(sf.sf_code)}</b></td>
                        <td>${jbrStatusPill(sf.status)}</td>
                        <td>${fmtN(sf.actual_jbr_width_mm)} mm</td>
                        <td><b>${fmtN(webM)} m</b></td>
                        <td>${lanes} lane(s)</td>
                        <td><b>~${fmtN(est)} rolls</b></td>
                        <td><button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.openStartSlitterModal('${job.id}','${sf.id}')">▶ Start Slitting</button></td>
                      </tr>`;
                    })
                    .join('')}
                </tbody>
              </table></div>`
            : '<div class="fv2-empty">No Reserved or Compatible Available Semi-JBRs for this job yet. Die-cut one in <b>Flatbed</b> first.</div>'
        }
      </div>

      ${
        jobRuns.length
          ? `<div class="fv2-card">
              <b>Completed Slitter Runs for ${escH(job.job_no)}</b>
              <div class="fv2-table-wrap"><table class="fv2-table">
                <thead><tr><th>SF Code</th><th>Machine</th><th>Duration</th><th>Used Web</th><th>Est. Rolls</th><th>Status</th></tr></thead>
                <tbody>
                  ${jobRuns
                    .map(
                      (r) => `<tr>
                        <td><b>${escH(r.sf_code)}</b></td>
                        <td>${escH(r.machine_name)} (${escH(r.operator_name)})</td>
                        <td>${fmtDur(r.duration_sec)}</td>
                        <td>${fmtN(r.used_web_length_m)} m</td>
                        <td>~${fmtN(r.estimated_rolls)}</td>
                        <td>${r.status === 'completed' ? '<span class="fv2-pill green">Completed</span>' : '<span class="fv2-pill amber">In Use</span>'}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table></div>
            </div>`
          : ''
      }`;
  }

  /* -------------------------------------------------------------------------
   * SUB-TAB 5: PACKING & PACKAGES (CONFIRMED ACTUALS + BOX/CRATE/LOOSE)
   * ------------------------------------------------------------------------- */
  function renderPacking(scopedJob = null) {
    const s = F().state;
    const openJobs = scopedJob ? [scopedJob] : s.jobs.filter((j) => j.job_status !== 'total_job_done' && j.job_status !== 'cancelled');
    if (!scopedJob && !ui.selectedPackingJobId && openJobs.length) ui.selectedPackingJobId = openJobs[0].id;
    const job = scopedJob || openJobs.find((j) => j.id === ui.selectedPackingJobId) || openJobs[0] || null;
    if (!job) return '<div class="fv2-empty">No open jobs in Packing queue.</div>';

    const runs = s.slitterRuns.filter((r) => r.job_id === job.id && r.status === 'completed');
    const counts = s.packingCounts.filter((c) => c.job_id === job.id);
    const pkgs = s.packages.filter((p) => p.job_id === job.id);
    const unpackedAvail = Math.max(0, Number(job.confirmed_good_rolls || 0) - Number(job.packed_rolls || 0));

    return `
      <div class="fv2-toolbar" style="margin-bottom:12px">
        <div class="fv2-toolbar-left">
          ${scopedJob ? `<b style="font-size:13px;color:#087f83">${escH(job.job_no)} — Packing & Packages</b>` : `<label style="font-weight:700;font-size:13px">Select Job:</label>
          <select class="fv2-select" style="min-width:300px" onchange="SpgsFactoryV2UI.selectPackingJob(this.value)">
            ${openJobs
              .map(
                (j) => `<option value="${j.id}" ${j.id === job.id ? 'selected' : ''}>${escH(j.job_no)} — ${escH(j.size_label)} ${escH(j.material)} (Actual ${fmtN(j.confirmed_good_rolls)} / Target ${fmtN(j.target_qty)})</option>`
              )
              .join('')}
          </select>`}
        </div>
        <div class="fv2-toolbar-right">
          <button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.printRollLabelPrompt('${job.id}')">🖨 Print Roll Labels</button>
        </div>
      </div>

      <div class="fv2-grid">
        <!-- Card 1: Enter Confirmed Actual Count -->
        <div class="fv2-card">
          <div class="fv2-card-head">
            <b>1. Confirmed Actual Roll Count</b>
            <span class="fv2-pill green">Actual Good: ${fmtN(job.confirmed_good_rolls)}</span>
          </div>
          <div class="fv2-counters">
            <div class="fv2-counter"><small>Target</small><b>${fmtN(job.target_qty)}</b></div>
            <div class="fv2-counter"><small>Est. Slit</small><b>${fmtN(job.estimated_rolls)}</b></div>
            <div class="fv2-counter"><small>Actual Good</small><b>${fmtN(job.confirmed_good_rolls)}</b></div>
            <div class="fv2-counter"><small>Surplus</small><b>${fmtN(job.surplus_rolls)}</b></div>
          </div>
          <div class="grid" style="margin-top:4px">
            <div class="field full">
              <label>Slitter Run / Semi-JBR (Optional)</label>
              <select id="fv2PackRunId" class="fv2-select">
                <option value="">General Job Count</option>
                ${runs.map((r) => `<option value="${r.id}">${escH(r.sf_code)} — Est ~${fmtN(r.estimated_rolls)} rolls</option>`).join('')}
              </select>
            </div>
            <div class="field"><label>Confirmed Good Rolls</label><input id="fv2PackGood" type="number" min="0" step="1" placeholder="e.g. 48" /></div>
            <div class="field"><label>Reject Rolls</label><input id="fv2PackReject" type="number" min="0" step="1" value="0" /></div>
            <div class="field full"><label>Reject Reason (Required if Reject > 0)</label><input id="fv2PackRejectReason" placeholder="e.g. Splice / Adhesive tear / Print smudge" /></div>
          </div>
          <div class="fv2-actions">
            <button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.submitPackingCount('${job.id}')">Save Confirmed Count</button>
          </div>
          ${
            counts.length
              ? `<div class="fv2-table-wrap"><table class="fv2-table">
                  <thead><tr><th>JBR</th><th>Good</th><th>Reject</th><th>Reason</th><th>By</th></tr></thead>
                  <tbody>${counts.map((c) => `<tr><td>${escH(c.sf_code || 'Job')}</td><td><b>${fmtN(c.good_rolls)}</b></td><td>${fmtN(c.reject_rolls)}</td><td>${escH(c.reject_reason || '—')}</td><td>${escH(c.packed_by)}</td></tr>`).join('')}</tbody>
                </table></div>`
              : ''
          }
        </div>

        <!-- Card 2: Build Verified Packages (Boxes / Crates / Loose) -->
        <div class="fv2-card">
          <div class="fv2-card-head">
            <b>2. Pack into Boxes / Crates / Loose</b>
            <span class="fv2-pill teal">Unpacked Available: ${fmtN(unpackedAvail)}</span>
          </div>
          <div class="grid">
            <div class="field">
              <label>Package Type</label>
              <select id="fv2PkgType" class="fv2-select">
                <option value="box">Carton Box (BOX)</option>
                <option value="crate">Plastic Crate (CRT)</option>
                <option value="loose">Loose Rolls (LSE)</option>
              </select>
            </div>
            <div class="field">
              <label>Rolls in Package</label>
              <input id="fv2PkgRolls" type="number" min="1" step="1" value="${Math.min(25, unpackedAvail) || ''}" placeholder="e.g. 25" />
            </div>
            <div class="field full">
              <label>Package Note (Optional)</label>
              <input id="fv2PkgNote" placeholder="e.g. Box 1 of 4" />
            </div>
          </div>
          <div class="fv2-actions">
            <button type="button" class="btn green sm" onclick="SpgsFactoryV2UI.submitCreatePackage('${job.id}')">+ Create Package & Print QR</button>
          </div>
          <div class="fv2-label-preview-grid">
            <div class="fv2-label-preview">
              <div class="fv2-label-preview-head"><span>SoftCreation (Pvt) Ltd — Box/Crate Label</span><span class="fv2-label-qr-box">QR</span></div>
              <div><b>BOX-${String(pkgs.length + 1).padStart(2, '0')}</b> • ${escH(job.size_label)} (${escH(job.layout)})</div>
              <div>${fmtN(job.pcs_per_roll)} pcs/roll • <b>${fmtN(Math.min(25, unpackedAvail) || 0)} rolls</b> in pkg</div>
              <div style="color:#475569">Job: ${escH(job.job_no)}</div>
            </div>
            <div class="fv2-label-preview">
              <div class="fv2-label-preview-head"><span>Roll Description Label</span><span class="fv2-label-qr-box">BAR</span></div>
              <div><b>${escH(job.size_label)} • ${escH(job.material)}</b></div>
              <div>${escH(job.layout)} • ${fmtN(job.pcs_per_roll)} pcs/roll • ${fmtN(job.roll_length_m)} m</div>
              <div style="color:#475569">Job: ${escH(job.job_no)}</div>
            </div>
          </div>
          ${
            pkgs.length
              ? `<div class="fv2-table-wrap"><table class="fv2-table">
                  <thead><tr><th>Code</th><th>Type</th><th>Rolls</th><th>Status</th><th>Label</th></tr></thead>
                  <tbody>${pkgs
                    .map(
                      (p) => `<tr>
                        <td><b>${escH(p.package_code)}</b></td>
                        <td>${escH(String(p.package_type || '').toUpperCase())}</td>
                        <td><b>${fmtN(p.rolls_qty)}</b></td>
                        <td>${p.status === 'ready' ? '<span class="fv2-pill green">Ready</span>' : p.status === 'dispatched' ? '<span class="fv2-pill amber">Dispatched</span>' : '<span class="fv2-pill blue">GRN Recv</span>'}</td>
                        <td><button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.reprintPkgLabel('${p.id}')">QR</button></td>
                      </tr>`
                    )
                    .join('')}</tbody>
                </table></div>`
              : '<div class="fv2-empty">No packages created yet.</div>'
          }
        </div>
      </div>`;
  }

  /* -------------------------------------------------------------------------
   * SUB-TAB 6: MULTI-PARTIAL DISPATCH + TOUCH SIGNATURE
   * ------------------------------------------------------------------------- */
  function renderDispatch(scopedJob = null) {
    const s = F().state;
    const openJobs = scopedJob ? [scopedJob] : s.jobs.filter((j) => j.job_status !== 'total_job_done' && j.job_status !== 'cancelled');
    if (!scopedJob && !ui.selectedDispatchJobId && openJobs.length) {
      const withReady = openJobs.find((j) => s.packages.some((p) => p.job_id === j.id && p.status === 'ready'));
      ui.selectedDispatchJobId = (withReady || openJobs[0]).id;
    }
    const job = scopedJob || openJobs.find((j) => j.id === ui.selectedDispatchJobId) || openJobs[0] || null;
    if (!job) return '<div class="fv2-empty">No open jobs available for dispatch.</div>';

    const readyPkgs = s.packages.filter((p) => p.job_id === job.id && p.status === 'ready');
    const jobDsps = s.dispatches.filter((d) => d.job_id === job.id);
    const balance = Math.max(0, Number(job.target_qty || 0) - Number(job.dispatched_rolls || 0));

    return `
      <div class="fv2-toolbar" style="margin-bottom:12px">
        <div class="fv2-toolbar-left">
          ${scopedJob ? `<b style="font-size:13px;color:#087f83">${escH(job.job_no)} — Partial Dispatch</b>` : `<label style="font-weight:700;font-size:13px">Select Job:</label>
          <select class="fv2-select" style="min-width:300px" onchange="SpgsFactoryV2UI.selectDispatchJob(this.value)">
            ${openJobs
              .map(
                (j) => `<option value="${j.id}" ${j.id === job.id ? 'selected' : ''}>${escH(j.job_no)} — ${escH(j.size_label)} ${escH(j.material)} (Sent ${fmtN(j.dispatched_rolls)} / Target ${fmtN(j.target_qty)})</option>`
              )
              .join('')}
          </select>`}
        </div>
        <div class="fv2-toolbar-right">
          <button type="button" class="btn green sm" onclick="SpgsFactoryV2UI.openCloseJobModal('${job.id}')">✓ Mark Total Job Done</button>
        </div>
      </div>

      <div class="fv2-grid">
        <div class="fv2-card">
          <div class="fv2-card-head">
            <b>Create Partial Dispatch (#${jobDsps.length + 1})</b>
            <span class="fv2-pill amber">Balance to Target: ${fmtN(balance)} Rolls</span>
          </div>
          <div class="fv2-spec-sub">Partial dispatch does <b>NOT</b> close this job. You can send multiple deliveries until you click <b>Total Job Done</b>.</div>

          ${
            readyPkgs.length
              ? `<div>
                  <div style="font-weight:800;font-size:12px;margin-bottom:6px">Select Verified Ready Packages (${readyPkgs.length}):</div>
                  ${readyPkgs
                    .map(
                      (p) => `<label class="fv2-pkg-check">
                        <span><b>${escH(p.package_code)}</b> (${escH(String(p.package_type).toUpperCase())}) — <b>${fmtN(p.rolls_qty)} rolls</b></span>
                        <input type="checkbox" class="fv2-dsp-pkg-cb" value="${p.id}" checked />
                      </label>`
                    )
                    .join('')}
                </div>
                <div class="grid">
                  <div class="field"><label>Receiver / Driver Name *</label><input id="fv2DspReceiver" placeholder="Full name" /></div>
                  <div class="field"><label>Receiver Phone</label><input id="fv2DspPhone" placeholder="07X..." /></div>
                  <div class="field"><label>Vehicle No.</label><input id="fv2DspVehicle" placeholder="e.g. WP-CAB-1234" /></div>
                  <div class="field"><label>Courier / Transport</label><input id="fv2DspCourier" placeholder="Company Van / CityPak" /></div>
                  <div class="field full"><label>Dispatch Note</label><input id="fv2DspNote" placeholder="Optional delivery remark" /></div>
                </div>
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
                    <label style="font-weight:800;font-size:12px">Receiver Touch Signature *</label>
                    <button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.clearSignature()">Clear Signature</button>
                  </div>
                  <div class="fv2-sig-wrap"><canvas id="fv2SigCanvas" class="fv2-sig-canvas" width="520" height="150"></canvas></div>
                </div>
                <div class="fv2-actions">
                  <button type="button" class="btn primary" onclick="SpgsFactoryV2UI.submitPartialDispatch('${job.id}')">Lock Partial Dispatch & Download Receipt PDF</button>
                </div>`
              : '<div class="fv2-empty">No Ready packages to dispatch for this job. Pack confirmed rolls in <b>Packing & Packages</b> first.</div>'
          }
        </div>

        <div class="fv2-card">
          <div class="fv2-card-head">
            <b>Dispatches Sent for ${escH(job.job_no)} (${jobDsps.length})</b>
            <span class="fv2-pill teal">Total Sent: ${fmtN(job.dispatched_rolls)}</span>
          </div>
          ${
            jobDsps.length
              ? `<div class="fv2-table-wrap"><table class="fv2-table">
                  <thead><tr><th>Dispatch No</th><th>Qty</th><th>Packages</th><th>Receiver</th><th>GRN</th><th>Receipt</th></tr></thead>
                  <tbody>${jobDsps
                    .map(
                      (d) => `<tr>
                        <td><b>${escH(d.dispatch_no)}</b><div class="fv2-spec-sub">#${d.dispatch_seq} • ${new Date(d.dispatched_at || d.created_at).toLocaleDateString()}</div></td>
                        <td><b>${fmtN(d.dispatched_rolls)}</b></td>
                        <td>${escH((d.package_codes || []).join(', '))}</td>
                        <td>${escH(d.receiver_name)}</td>
                        <td>${d.grn_status === 'received' ? '<span class="fv2-pill green">GRN Done</span>' : '<span class="fv2-pill amber">Pending</span>'}</td>
                        <td><button type="button" class="btn ghost sm" onclick="SpgsFactoryV2.downloadDispatchReceiptPdf('${d.id}')">PDF</button></td>
                      </tr>`
                    )
                    .join('')}</tbody>
                </table></div>`
              : '<div class="fv2-empty">No partial dispatches sent yet for this job.</div>'
          }
        </div>
      </div>`;
  }

  /* -------------------------------------------------------------------------
   * SUB-TAB 7: HEAD OFFICE PARTIAL GRN
   * ------------------------------------------------------------------------- */
  function renderGrn() {
    const s = F().state;
    const pending = s.dispatches.filter((d) => d.grn_status === 'pending');
    const grns = s.grns;

    return `
      <div class="fv2-card" style="margin-bottom:14px">
        <div class="fv2-card-head">
          <b>Pending Factory Dispatches Awaiting Head Office GRN (${pending.length})</b>
          <span class="fv2-pill teal">Partial GRN Enabled per Dispatch</span>
        </div>
        ${
          pending.length
            ? `<div class="fv2-table-wrap"><table class="fv2-table">
                <thead><tr><th>Dispatch No</th><th>Parent Job</th><th>Dispatched Qty</th><th>Packages</th><th>Receiver / Vehicle</th><th>Dispatched At</th><th>Action</th></tr></thead>
                <tbody>${pending
                  .map(
                    (d) => `<tr>
                      <td><b>${escH(d.dispatch_no)}</b> (#${d.dispatch_seq})</td>
                      <td><b>${escH(d.job_no)}</b></td>
                      <td><b>${fmtN(d.dispatched_rolls)} Rolls</b></td>
                      <td>${escH((d.package_codes || []).join(', '))}</td>
                      <td>${escH(d.receiver_name)} ${d.vehicle_no ? `• ${escH(d.vehicle_no)}` : ''}</td>
                      <td>${new Date(d.dispatched_at || d.created_at).toLocaleString()}</td>
                      <td>
                        <div style="display:flex;gap:6px">
                          <button type="button" class="btn green sm" onclick="SpgsFactoryV2UI.openGrnModal('${d.id}')">Count & Post GRN</button>
                          <button type="button" class="btn ghost sm" onclick="SpgsFactoryV2.downloadDispatchReceiptPdf('${d.id}')">Receipt</button>
                        </div>
                      </td>
                    </tr>`
                  )
                  .join('')}</tbody>
              </table></div>`
            : '<div class="fv2-empty">All factory dispatches have been received and GRN posted!</div>'
        }
      </div>

      <div class="fv2-card">
        <div class="fv2-card-head"><b>Completed Head Office GRNs (${grns.length})</b></div>
        ${
          grns.length
            ? `<div class="fv2-table-wrap"><table class="fv2-table">
                <thead><tr><th>GRN No</th><th>Job / Dispatch</th><th>Dispatched</th><th>Received</th><th>Variance</th><th>Counted By</th><th>PDF</th></tr></thead>
                <tbody>${grns
                  .map(
                    (g) => `<tr>
                      <td><b>${escH(g.grn_no)}</b><div class="fv2-spec-sub">${new Date(g.received_at || g.created_at).toLocaleString()}</div></td>
                      <td>${escH(g.job_no)}<div class="fv2-spec-sub">${escH(g.dispatch_no)}</div></td>
                      <td>${fmtN(g.dispatched_rolls)}</td>
                      <td><b>${fmtN(g.received_rolls)}</b></td>
                      <td style="font-weight:800;color:${Number(g.variance_rolls) === 0 ? '#166534' : '#dc2626'}">${fmtN(g.variance_rolls)} ${g.variance_reason ? `(${escH(g.variance_reason)})` : ''}</td>
                      <td>${escH(g.counted_by)}</td>
                      <td><button type="button" class="btn ghost sm" onclick="SpgsFactoryV2.downloadFactoryGrnPdf('${g.id}')">GRN PDF</button></td>
                    </tr>`
                  )
                  .join('')}</tbody>
              </table></div>`
            : '<div class="fv2-empty">No GRNs recorded yet.</div>'
        }
      </div>`;
  }

  /* -------------------------------------------------------------------------
   * Modals & Interactive Handlers
   * ------------------------------------------------------------------------- */
  function openNewJobModal(prefill = {}) {
    const f = F();
    const items = Array.isArray(window.state?.items) ? window.state.items : [];
    const body = document.getElementById('fv2NewJobBody');
    if (!body) return;

    body.innerHTML = `
      <div class="grid">
        <div class="field full">
          <label>Quick Fill from Label Master (Optional)</label>
          <select id="fv2NJItemPick" class="fv2-select" onchange="SpgsFactoryV2UI.applyItemPrefill(this.value)">
            <option value="">-- Enter manually or select Label Master item --</option>
            ${items
              .map(
                (it) => `<option value="${escH(it.id)}">${escH(it.size || '')} • ${escH(it.material || '')} • ${escH(it.layout || '1UP')} • ${fmtN(it.pcs)} pcs/roll</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="field"><label>Label Size (e.g. 50mm x 30mm)</label><input id="fv2NJSize" value="${escH(prefill.sizeLabel || '50mm x 30mm')}" oninput="SpgsFactoryV2UI.updateNewJobPreview()" /></div>
        <div class="field"><label>Material</label><input id="fv2NJMat" value="${escH(prefill.material || 'DT ECO')}" oninput="SpgsFactoryV2UI.updateNewJobPreview()" /></div>
        <div class="field"><label>Layout (UP)</label><input id="fv2NJLayout" value="${escH(prefill.layout || '1UP')}" oninput="SpgsFactoryV2UI.updateNewJobPreview()" /></div>
        <div class="field"><label>Pieces / Roll</label><input id="fv2NJPcs" type="number" value="${prefill.pcsPerRoll || 1000}" oninput="SpgsFactoryV2UI.updateNewJobPreview()" /></div>
        <div class="field"><label>Gap (mm)</label><input id="fv2NJGap" type="number" step="0.5" value="${prefill.gapMm ?? 3}" oninput="SpgsFactoryV2UI.updateNewJobPreview()" /></div>
        <div class="field"><label>Core Size (inch)</label><input id="fv2NJCore" type="number" step="0.5" value="${prefill.coreSizeInch ?? 1}" /></div>
        <div class="field"><label>Target Qty (Rolls) *</label><input id="fv2NJTarget" type="number" min="1" value="${prefill.targetQty || 100}" /></div>
        <div class="field"><label>Required Date</label><input id="fv2NJDate" type="date" value="${escH(prefill.requiredDate || '')}" /></div>
        <div class="field">
          <label>Production Mode</label>
          <select id="fv2NJMode" class="fv2-select" onchange="document.getElementById('fv2NJExtraWrap').style.display=this.value==='mode_b_extra_stock'?'block':'none'">
            <option value="mode_a_exact">Mode A — Exact Target Only</option>
            <option value="mode_b_extra_stock">Mode B — Die-Cut Extra JBR for Stock</option>
          </select>
        </div>
        <div class="field" id="fv2NJExtraWrap" style="display:none"><label>Extra Stock JBR Count</label><input id="fv2NJExtra" type="number" min="1" value="1" /></div>
        <div class="field">
          <label>Priority</label>
          <select id="fv2NJPrio" class="fv2-select">
            <option value="normal">Normal</option>
            <option value="urgent">Urgent</option>
            <option value="critical">Critical</option>
          </select>
        </div>
        <div class="field full"><label>Factory Instructions (No customer names/prices)</label><input id="fv2NJNote" value="${escH(prefill.factoryInstructions || '')}" placeholder="Core direction, packaging note, urgency..." /></div>
      </div>
      <div id="fv2NJPreview" class="fv2-calc-preview" style="margin-top:10px"></div>
      <div id="fv2NJCompatJbrs" style="margin-top:10px"></div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn primary" onclick="SpgsFactoryV2UI.submitNewJob()">Create Parent Factory Job</button>
      </div>`;

    document.getElementById('fv2NewJobModal').classList.add('show');
    updateNewJobPreview();
  }

  function applyItemPrefill(itemId) {
    const it = (window.state?.items || []).find((x) => String(x.id) === String(itemId));
    if (!it) return;
    const set = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = v; };
    set('fv2NJSize', it.size || '');
    set('fv2NJMat', it.material || '');
    set('fv2NJLayout', it.layout || '1UP');
    set('fv2NJPcs', it.pcs || 1000);
    set('fv2NJCore', it.coreSize || 1);
    updateNewJobPreview();
  }

  function updateNewJobPreview() {
    const f = F();
    const size = f.parseSizeMm(document.getElementById('fv2NJSize')?.value);
    const mat = document.getElementById('fv2NJMat')?.value || '';
    const up = f.parseUpCount(document.getElementById('fv2NJLayout')?.value || '1UP');
    const pcs = Number(document.getElementById('fv2NJPcs')?.value || 1000);
    const gap = Number(document.getElementById('fv2NJGap')?.value ?? 3);
    const rollLen = f.calcRollLengthM(size.heightMm, gap, pcs, up);
    const dieKey = f.buildDieKey(size.widthMm, size.heightMm, mat);

    const prev = document.getElementById('fv2NJPreview');
    if (prev) {
      prev.innerHTML = `<span><b>Auto Roll Length:</b> ${fmtN(rollLen)} m / roll</span><span><b>Die Key:</b> ${escH(dieKey)}</span>`;
    }

    const compat = f.state.semiJbrs.filter((x) => x.status === 'available' && x.die_key === dieKey);
    const box = document.getElementById('fv2NJCompatJbrs');
    if (box) {
      if (compat.length) {
        box.innerHTML = `
          <div style="font-weight:800;font-size:12px;margin-bottom:6px;color:#087f83">♻️ Compatible Available Semi-Finished JBRs Found (${compat.length}) — Check to reserve straight to Slitter:</div>
          ${compat
            .map((sf) => {
              const lanes = f.calcLanesAcross(sf.actual_jbr_width_mm, size.widthMm, up);
              const remM = Number(sf.remaining_web_length_m || sf.web_length_m || 0);
              const est = f.calcEstimatedRolls(remM, rollLen, lanes);
              return `<label class="fv2-pkg-check">
                <span><b>${escH(sf.sf_code)}</b> • ${fmtN(sf.actual_jbr_width_mm)}mm × ${fmtN(remM)}m • Est ~<b>${fmtN(est)} rolls</b> (${lanes} lanes)</span>
                <input type="checkbox" class="fv2-nj-reserve-cb" value="${sf.id}" />
              </label>`;
            })
            .join('')}`;
      } else {
        box.innerHTML = '';
      }
    }
  }

  async function submitNewJob() {
    try {
      const reserveIds = Array.from(document.querySelectorAll('.fv2-nj-reserve-cb:checked')).map((el) => el.value);
      const job = await F().createFactoryJob({
        sizeLabel: document.getElementById('fv2NJSize')?.value,
        material: document.getElementById('fv2NJMat')?.value,
        layout: document.getElementById('fv2NJLayout')?.value,
        pcsPerRoll: Number(document.getElementById('fv2NJPcs')?.value || 1000),
        gapMm: Number(document.getElementById('fv2NJGap')?.value ?? 3),
        coreSizeInch: Number(document.getElementById('fv2NJCore')?.value ?? 1),
        targetQty: Number(document.getElementById('fv2NJTarget')?.value || 1),
        requiredDate: document.getElementById('fv2NJDate')?.value || '',
        productionMode: document.getElementById('fv2NJMode')?.value || 'mode_a_exact',
        extraJbrCount: Number(document.getElementById('fv2NJExtra')?.value || 0),
        priority: document.getElementById('fv2NJPrio')?.value || 'normal',
        factoryInstructions: document.getElementById('fv2NJNote')?.value || '',
        reserveJbrIds: reserveIds,
      });
      window.closeModal?.('fv2NewJobModal');
      notify(`Created Parent Job ${job.job_no}`);
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function openStartFlatbedModal(jobId) {
    const job = F().state.jobs.find((j) => j.id === jobId);
    if (!job) return;
    document.getElementById('fv2ActionModalTitle').textContent = `Start Flatbed JBR — ${job.job_no}`;
    document.getElementById('fv2ActionModalBody').innerHTML = `
      <div class="fv2-spec-sub" style="margin-bottom:10px"><b>${escH(job.size_label)} • ${escH(job.material)}</b> (Target ${fmtN(job.target_qty)} rolls). Enter only 2 measurements to start; Punching Count is entered at Finish.</div>
      <div class="grid">
        <div class="field"><label>1. Die-Cut Length (mm / punch) *</label><input id="fv2FbDieLen" type="number" step="0.1" value="${Number(job.label_height_mm || 30) + Number(job.gap_mm || 3)}" /></div>
        <div class="field"><label>2. Actual JBR Width (mm) *</label><input id="fv2FbWidth" type="number" step="1" value="${Math.max(100, Number(job.label_width_mm || 50) * Number(job.up_count || 1) + 10)}" /></div>
        <div class="field full"><label>Operator Note (Optional)</label><input id="fv2FbNote" placeholder="JBR batch / die cylinder ref" /></div>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn primary" onclick="SpgsFactoryV2UI.confirmStartFlatbed('${job.id}')">▶ Start Flatbed Run</button>
      </div>`;
    document.getElementById('fv2ActionModal').classList.add('show');
  }

  async function confirmStartFlatbed(jobId) {
    try {
      const sf = await F().startFlatbedJbr(jobId, {
        dieCutLengthMm: Number(document.getElementById('fv2FbDieLen')?.value || 0),
        actualJbrWidthMm: Number(document.getElementById('fv2FbWidth')?.value || 0),
        notes: document.getElementById('fv2FbNote')?.value || '',
      });
      window.closeModal?.('fv2ActionModal');
      notify(`Flatbed started: ${sf.sf_code}`);
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function openFinishFlatbedModal(sfId) {
    const sf = F().state.semiJbrs.find((x) => x.id === sfId);
    if (!sf) return;
    document.getElementById('fv2ActionModalTitle').textContent = `Finish Flatbed — ${sf.sf_code}`;
    document.getElementById('fv2ActionModalBody').innerHTML = `
      <div class="fv2-spec-sub" style="margin-bottom:10px">Die-Cut Length: <b>${fmtN(sf.die_cut_length_mm)} mm/punch</b> • Width: <b>${fmtN(sf.actual_jbr_width_mm)} mm</b></div>
      <div class="grid">
        <div class="field full"><label>3. Total Punching Count *</label><input id="fv2FbPunch" type="number" min="1" step="1" placeholder="e.g. 45000" oninput="SpgsFactoryV2UI.previewFlatbedFinish(${sf.die_cut_length_mm},${sf.actual_jbr_width_mm})" /></div>
        <div class="field full">
          <label class="checkline"><input id="fv2FbToStock" type="checkbox" /> Save as <b>Available Extra Stock</b> (Mode B — do not reserve to ${escH(sf.source_job_no)})</label>
        </div>
      </div>
      <div id="fv2FbFinishPreview" class="fv2-calc-preview" style="margin-top:8px">Enter Punching Count to auto-calculate Web Length (m) and Gross Area (m²).</div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn green" onclick="SpgsFactoryV2UI.confirmFinishFlatbed('${sf.id}')">✓ Finish & Print SF QR Label</button>
      </div>`;
    document.getElementById('fv2ActionModal').classList.add('show');
  }

  function previewFlatbedFinish(dieCutMm, widthMm) {
    const p = Number(document.getElementById('fv2FbPunch')?.value || 0);
    const webM = Math.round(((dieCutMm * p) / 1000) * 1000) / 1000;
    const area = Math.round(((widthMm / 1000) * webM) * 1000) / 1000;
    const el = document.getElementById('fv2FbFinishPreview');
    if (el) el.innerHTML = `<span><b>Auto Web Length:</b> ${fmtN(webM)} m</span><span><b>Gross Area:</b> ${fmtN(area)} m²</span>`;
  }

  async function confirmFinishFlatbed(sfId) {
    try {
      const saved = await F().finishFlatbedJbr(sfId, {
        punchingCount: Number(document.getElementById('fv2FbPunch')?.value || 0),
        keepForStock: Boolean(document.getElementById('fv2FbToStock')?.checked),
      });
      window.closeModal?.('fv2ActionModal');
      notify(`Flatbed finished: ${saved.sf_code} (${saved.web_length_m} m)`);
      F().printSemiJbrLabel(saved);
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function openReserveJbrModal(sfId) {
    const sf = F().state.semiJbrs.find((x) => x.id === sfId);
    if (!sf) return;
    const jobs = F().state.jobs.filter((j) => j.job_status !== 'total_job_done' && j.job_status !== 'cancelled');
    document.getElementById('fv2ActionModalTitle').textContent = `Reserve ${sf.sf_code} for Job`;
    document.getElementById('fv2ActionModalBody').innerHTML = `
      <div class="field">
        <label>Select Target Job</label>
        <select id="fv2ReserveJobSel" class="fv2-select">
          ${jobs
            .map(
              (j) => `<option value="${j.id}">${escH(j.job_no)} — ${escH(j.size_label)} ${escH(j.material)} (${escH(j.layout)}, Target ${fmtN(j.target_qty)})${j.die_key === sf.die_key ? ' ★ EXACT DIE MATCH' : ''}</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn primary" onclick="SpgsFactoryV2UI.confirmReserveJbr('${sf.id}')">Reserve for Slitter</button>
      </div>`;
    document.getElementById('fv2ActionModal').classList.add('show');
  }

  async function confirmReserveJbr(sfId) {
    try {
      const jobId = document.getElementById('fv2ReserveJobSel')?.value;
      await F().reserveSemiJbr(sfId, jobId);
      window.closeModal?.('fv2ActionModal');
      notify('Semi-Finished JBR reserved for Slitter!');
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  async function releaseJbr(sfId) {
    try {
      await F().releaseSemiJbr(sfId);
      notify('Released back to Available Semi-JBR Stock.');
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function openStartSlitterModal(jobId, sfId) {
    const f = F();
    const job = f.state.jobs.find((j) => j.id === jobId);
    const sf = f.state.semiJbrs.find((x) => x.id === sfId);
    if (!job || !sf) return;
    const autoLanes = f.calcLanesAcross(sf.actual_jbr_width_mm, job.label_width_mm, job.up_count);
    const webM = Number(sf.remaining_web_length_m || sf.web_length_m || 0);
    const autoEst = f.calcEstimatedRolls(webM, job.roll_length_m, autoLanes);

    document.getElementById('fv2ActionModalTitle').textContent = `Start Slitter — ${sf.sf_code} → ${job.job_no}`;
    document.getElementById('fv2ActionModalBody').innerHTML = `
      <div class="fv2-calc-preview" style="margin-bottom:10px">
        <span><b>Available Web:</b> ${fmtN(webM)} m</span>
        <span><b>Auto Roll Length:</b> ${fmtN(job.roll_length_m)} m</span>
        <span><b>Est. Output:</b> ~${fmtN(autoEst)} rolls</span>
      </div>
      <div class="grid">
        <div class="field"><label>Slitter Machine</label><input id="fv2SlitMachine" value="Slitter 1" /></div>
        <div class="field"><label>Lanes Across JBR</label><input id="fv2SlitLanes" type="number" min="1" value="${autoLanes}" /></div>
        <div class="field full"><label>Roll Web Length (m / roll)</label><input id="fv2SlitRollLen" type="number" step="0.1" value="${job.roll_length_m}" /></div>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn primary" onclick="SpgsFactoryV2UI.confirmStartSlitter('${job.id}','${sf.id}')">🔒 Lock JBR & Start Slitting</button>
      </div>`;
    document.getElementById('fv2ActionModal').classList.add('show');
  }

  async function confirmStartSlitter(jobId, sfId) {
    try {
      await F().startSlitterRun(jobId, sfId, {
        machineName: document.getElementById('fv2SlitMachine')?.value || 'Slitter 1',
        lanesAcross: Number(document.getElementById('fv2SlitLanes')?.value || 1),
        rollLengthM: Number(document.getElementById('fv2SlitRollLen')?.value || 33),
      });
      window.closeModal?.('fv2ActionModal');
      notify('Slitter started & JBR locked In Use.');
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function openFinishSlitterModal(runId) {
    const run = F().state.slitterRuns.find((r) => r.id === runId);
    if (!run) return;
    const sf = F().state.semiJbrs.find((x) => x.id === run.semi_jbr_id);
    const maxWeb = Number(sf?.remaining_web_length_m || sf?.web_length_m || run.used_web_length_m || 0);
    document.getElementById('fv2ActionModalTitle').textContent = `Finish Slitter Run — ${run.sf_code}`;
    document.getElementById('fv2ActionModalBody').innerHTML = `
      <div class="fv2-spec-sub" style="margin-bottom:10px">Output recorded here is <b>Estimate Only</b>. Packing will enter Confirmed Actual rolls. If you did not slit the full JBR, enter actual used meters and the remaining web will automatically return to <b>Available Semi-JBR Stock</b>!</div>
      <div class="grid">
        <div class="field"><label>Web Meters Used (Max ${fmtN(maxWeb)} m)</label><input id="fv2SlitUsedWeb" type="number" step="0.5" max="${maxWeb}" value="${maxWeb}" /></div>
        <div class="field"><label>Estimated Rolls Produced</label><input id="fv2SlitEstRolls" type="number" min="0" value="${run.estimated_rolls}" /></div>
        <div class="field full"><label>Slitter Note</label><input id="fv2SlitEndNote" placeholder="Optional note" /></div>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn green" onclick="SpgsFactoryV2UI.confirmFinishSlitter('${run.id}')">✓ Finish Slitter Run</button>
      </div>`;
    document.getElementById('fv2ActionModal').classList.add('show');
  }

  async function confirmFinishSlitter(runId) {
    try {
      await F().finishSlitterRun(runId, {
        usedWebLengthM: Number(document.getElementById('fv2SlitUsedWeb')?.value || 0),
        estimatedRolls: Number(document.getElementById('fv2SlitEstRolls')?.value || 0),
        notes: document.getElementById('fv2SlitEndNote')?.value || '',
      });
      window.closeModal?.('fv2ActionModal');
      notify('Slitter run finished — ready for Packing!');
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  async function submitPackingCount(jobId) {
    try {
      await F().recordPackingCount(jobId, {
        slitterRunId: document.getElementById('fv2PackRunId')?.value || null,
        goodRolls: Number(document.getElementById('fv2PackGood')?.value || 0),
        rejectRolls: Number(document.getElementById('fv2PackReject')?.value || 0),
        rejectReason: document.getElementById('fv2PackRejectReason')?.value || '',
      });
      notify('Confirmed Actual packing count saved!');
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  async function submitCreatePackage(jobId) {
    try {
      const pkg = await F().createPackage(jobId, {
        packageType: document.getElementById('fv2PkgType')?.value || 'box',
        rollsQty: Number(document.getElementById('fv2PkgRolls')?.value || 0),
        notes: document.getElementById('fv2PkgNote')?.value || '',
      });
      const job = F().state.jobs.find((j) => j.id === jobId);
      notify(`Created ${pkg.package_code} (${pkg.rolls_qty} rolls)`);
      F().printPackageLabel(pkg, job);
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  /* -------------------------------------------------------------------------
   * HTML5 Touch & Mouse Signature Pad
   * ------------------------------------------------------------------------- */
  function initSignaturePad() {
    const canvas = document.getElementById('fv2SigCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    let drawing = false;
    let hasInk = false;

    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const pt = e.touches ? e.touches[0] : e;
      return {
        x: ((pt.clientX - rect.left) * canvas.width) / rect.width,
        y: ((pt.clientY - rect.top) * canvas.height) / rect.height,
      };
    };

    const start = (e) => {
      e.preventDefault();
      drawing = true;
      const p = getPos(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    };
    const move = (e) => {
      if (!drawing) return;
      e.preventDefault();
      hasInk = true;
      const p = getPos(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };
    const end = () => { drawing = false; };

    canvas.onmousedown = start;
    canvas.onmousemove = move;
    window.addEventListener('mouseup', end);
    canvas.ontouchstart = start;
    canvas.ontouchmove = move;
    canvas.ontouchend = end;

    ui.sigPad = {
      clear: () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        hasInk = false;
      },
      toDataUrl: () => (hasInk ? canvas.toDataURL('image/png') : ''),
    };
  }

  function clearSignature() {
    ui.sigPad?.clear();
  }

  async function submitPartialDispatch(jobId) {
    try {
      const pkgIds = Array.from(document.querySelectorAll('.fv2-dsp-pkg-cb:checked')).map((el) => el.value);
      const sig = ui.sigPad?.toDataUrl() || '';
      const dsp = await F().createPartialDispatch(jobId, {
        packageIds: pkgIds,
        receiverName: document.getElementById('fv2DspReceiver')?.value || '',
        receiverPhone: document.getElementById('fv2DspPhone')?.value || '',
        vehicleNo: document.getElementById('fv2DspVehicle')?.value || '',
        courierName: document.getElementById('fv2DspCourier')?.value || '',
        notes: document.getElementById('fv2DspNote')?.value || '',
        signatureDataUrl: sig,
      });
      notify(`Partial Dispatch ${dsp.dispatch_no} locked! Parent job remains open.`);
      F().downloadDispatchReceiptPdf(dsp.id);
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function openCloseJobModal(jobId) {
    const job = F().state.jobs.find((j) => j.id === jobId);
    if (!job) return;
    const readyPkgs = F().state.packages.filter((p) => p.job_id === jobId && p.status === 'ready');
    const shortQty = Math.max(0, Number(job.target_qty || 0) - Number(job.dispatched_rolls || 0));
    const needsReason = shortQty > 0 || readyPkgs.length > 0;

    document.getElementById('fv2CloseJobBody').innerHTML = `
      <div class="fv2-spec-title">${escH(job.job_no)} — ${escH(job.size_label)} ${escH(job.material)}</div>
      <div class="fv2-counters" style="margin:10px 0">
        <div class="fv2-counter"><small>Target</small><b>${fmtN(job.target_qty)}</b></div>
        <div class="fv2-counter"><small>Confirmed Actual</small><b>${fmtN(job.confirmed_good_rolls)}</b></div>
        <div class="fv2-counter"><small>Dispatched</small><b>${fmtN(job.dispatched_rolls)}</b></div>
        <div class="fv2-counter"><small>Shortfall</small><b>${fmtN(shortQty)}</b></div>
      </div>
      ${
        needsReason
          ? `<div class="fv2-privacy-banner" style="margin-bottom:10px">⚠️ Target shortfall (${fmtN(shortQty)} rolls) or ${readyPkgs.length} undispatched package(s) remain. Supervisor Exception Reason is required to close early.</div>`
          : '<div class="fv2-calc-preview" style="margin-bottom:10px">✅ Target reached and all packages dispatched. Unused reserved JBRs will automatically return to Available stock.</div>'
      }
      <div class="field">
        <label>Supervisor Exception / Closure Note ${needsReason ? '*' : '(Optional)'}</label>
        <input id="fv2CloseReason" placeholder="e.g. Customer accepted short quantity / Balance cancelled" />
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn green" onclick="SpgsFactoryV2UI.confirmCloseJob('${job.id}')">✓ Confirm Total Job Done</button>
      </div>`;
    document.getElementById('fv2CloseJobModal').classList.add('show');
  }

  async function confirmCloseJob(jobId) {
    try {
      await F().markTotalJobDone(jobId, {
        exceptionReason: document.getElementById('fv2CloseReason')?.value || '',
      });
      window.closeModal?.('fv2CloseJobModal');
      notify('Job marked Total Job Done! Unused JBRs returned to stock.');
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function openGrnModal(dispatchId) {
    const dsp = F().state.dispatches.find((d) => d.id === dispatchId);
    if (!dsp) return;
    document.getElementById('fv2ActionModalTitle').textContent = `Head Office GRN — ${dsp.dispatch_no}`;
    document.getElementById('fv2ActionModalBody').innerHTML = `
      <div class="fv2-spec-sub" style="margin-bottom:10px">Parent Job: <b>${escH(dsp.job_no)}</b> • Factory Dispatched: <b>${fmtN(dsp.dispatched_rolls)} Rolls</b> (${escH((dsp.package_codes || []).join(', '))})</div>
      <div class="grid">
        <div class="field"><label>Physical Counted Received Rolls *</label><input id="fv2GrnRecv" type="number" min="0" step="1" value="${dsp.dispatched_rolls}" /></div>
        <div class="field"><label>Counted By</label><input id="fv2GrnBy" value="${escH(window.currentUser?.display || window.currentUser?.username || '')}" /></div>
        <div class="field"><label>Received From (Driver/Carrier)</label><input id="fv2GrnFrom" value="${escH(dsp.receiver_name || dsp.driver_name || '')}" /></div>
        <div class="field"><label>Variance Reason (Required if qty differs)</label><input id="fv2GrnVarReason" placeholder="Leave blank if exact match" /></div>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn green" onclick="SpgsFactoryV2UI.confirmGrn('${dsp.id}')">✓ Post Partial GRN & Download PDF</button>
      </div>`;
    document.getElementById('fv2ActionModal').classList.add('show');
  }

  async function confirmGrn(dispatchId) {
    try {
      const grn = await F().recordPartialGrn(dispatchId, {
        receivedRolls: Number(document.getElementById('fv2GrnRecv')?.value || 0),
        countedBy: document.getElementById('fv2GrnBy')?.value || '',
        receivedFrom: document.getElementById('fv2GrnFrom')?.value || '',
        varianceReason: document.getElementById('fv2GrnVarReason')?.value || '',
      });
      window.closeModal?.('fv2ActionModal');
      notify(`GRN ${grn.grn_no} posted!`);
      F().downloadFactoryGrnPdf(grn.id);
      render();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function printRollLabelPrompt(jobId) {
    const job = F().state.jobs.find((j) => j.id === jobId);
    if (!job) return;
    const copies = prompt(`How many Roll Description Labels to print for ${job.job_no}?`, '1');
    if (copies === null) return;
    F().printRollDescriptionLabel(job, Math.max(1, parseInt(copies, 10) || 1));
  }

  /* -------------------------------------------------------------------------
   * Open Product Embedded Factory Workflow (Flatbed • Semi-JBR • Slitter • Packing • Partial Dispatch)
   * ------------------------------------------------------------------------- */
  function normSpecVal(s) {
    return String(s || '').toLowerCase().replace(/\s+/g, '');
  }

  function findFactoryJobsForProduct(g) {
    const f = F();
    if (!f || !g) return [];
    const gSize = normSpecVal(g.size);
    const gMat = normSpecVal(g.material);
    const gLay = normSpecVal(g.layout);
    const gPcs = Number(g.pcs || 0);
    return (f.state.jobs || []).filter((j) => {
      if (j.job_status === 'total_job_done' || j.job_status === 'cancelled') return false;
      if (j.item_key && g.key && j.item_key === g.key) return true;
      return (
        normSpecVal(j.size_label) === gSize &&
        normSpecVal(j.material) === gMat &&
        normSpecVal(j.layout) === gLay &&
        Number(j.pcs_per_roll || 0) === gPcs
      );
    });
  }

  async function createFactoryJobForProduct(encodedKey) {
    const f = F();
    if (!f) return;
    const key = decodeURIComponent(encodedKey || '');
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === key);
    if (!g) return notify('Product group not found');
    const activeJobs = (g.jobs || []).filter((r) => !['Dispatched', 'Received', 'GRN Closed'].includes(String(r.status || '')));
    const targetQty = Math.max(1, activeJobs.reduce((n, r) => n + Math.max(0, Number(r.requestQty || 0)), 0));
    const mode = document.getElementById('fv2ProdJobMode')?.value || 'mode_a_exact';
    const extra = mode === 'mode_b_extra_stock' ? Math.max(1, parseInt(document.getElementById('fv2ProdJobExtra')?.value || '1', 10) || 1) : 0;

    try {
      const job = await f.createFactoryJob({
        itemKey: g.key,
        sourceLegacyProdId: activeJobs[0]?.id || null,
        description: g.desc || 'ELP',
        sizeLabel: g.size,
        material: g.material,
        layout: g.layout,
        pcsPerRoll: g.pcs,
        unit: g.unit || 'Rolls',
        targetQty,
        productionMode: mode,
        extraJbrCount: extra,
      });
      ui.selectedProductJobId = job.id;
      ui.selectedSlitterJobId = job.id;
      ui.selectedPackingJobId = job.id;
      ui.selectedDispatchJobId = job.id;
      ui.productModalTab = 'flatbed';
      notify(`Factory job ${job.job_no} started`);
      refreshOpenProductFactoryRoot();
    } catch (e) {
      notify(e.message || String(e));
    }
  }

  function renderOpenProductFlatbedTab(job) {
    const f = F();
    const s = f.state;
    const inFlatbed = s.semiJbrs.filter((x) => x.status === 'in_flatbed' && x.source_job_id === job.id);
    const jobJbrs = s.semiJbrs.filter((x) => x.source_job_id === job.id || x.reserved_job_id === job.id);
    const compatAvail = s.semiJbrs.filter((x) => x.status === 'available' && x.die_key === job.die_key);
    const reservedForJob = s.semiJbrs.filter((x) => x.status === 'reserved' && x.reserved_job_id === job.id);

    const activeFlatbedHtml = inFlatbed.length
      ? `<div class="fv2-card" style="margin-bottom:12px;border-color:#a855f7">
          <div class="fv2-card-head"><b>Running on Flatbed (${inFlatbed.length})</b><span class="fv2-pill purple">Enter Punching Count to Finish</span></div>
          <div class="fv2-table-wrap"><table class="fv2-table">
            <thead><tr><th>SF Code</th><th>Die-Cut (mm)</th><th>Actual Width (mm)</th><th>Started</th><th>Action</th></tr></thead>
            <tbody>
              ${inFlatbed.map((sf) => `<tr>
                <td><b>${escH(sf.sf_code)}</b></td>
                <td>${fmtN(sf.die_cut_length_mm)} mm</td>
                <td>${fmtN(sf.actual_jbr_width_mm)} mm</td>
                <td>${sf.started_at ? new Date(sf.started_at).toLocaleTimeString() : '—'}</td>
                <td><button type="button" class="btn green sm" onclick="SpgsFactoryV2UI.openFinishFlatbedModal('${sf.id}')">Finish & Print QR</button></td>
              </tr>`).join('')}
            </tbody>
          </table></div>
        </div>`
      : '';

    const reuseList = [...reservedForJob, ...compatAvail];
    const semiJbrHtml = `
      <div class="fv2-card" style="margin-top:12px">
        <div class="fv2-card-head">
          <b>Available & Reserved Semi-JBRs for This Product (${reuseList.length})</b>
          <span class="fv2-pill teal">${escH(job.size_label)} • ${escH(job.material)}</span>
        </div>
        ${
          reuseList.length
            ? `<div class="fv2-table-wrap"><table class="fv2-table">
                <thead><tr><th>SF Code</th><th>Width</th><th>Rem Web (m)</th><th>Est. Rolls (${escH(job.layout)})</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  ${reuseList.map((sf) => {
                    const lanes = f.calcLanesAcross(sf.actual_jbr_width_mm, job.label_width_mm, job.up_count);
                    const remM = Number(sf.remaining_web_length_m ?? sf.web_length_m ?? 0);
                    const estRolls = f.calcEstimatedRolls(remM, job.roll_length_m, lanes);
                    return `<tr>
                      <td><b>${escH(sf.sf_code)}</b></td>
                      <td>${fmtN(sf.actual_jbr_width_mm)} mm</td>
                      <td><b>${fmtN(remM)} m</b></td>
                      <td><b>~${fmtN(estRolls)} rolls</b> (${lanes} lane)</td>
                      <td>${jbrStatusPill(sf.status)}</td>
                      <td>
                        <div style="display:flex;gap:5px;flex-wrap:wrap">
                          ${sf.status === 'available' ? `<button type="button" class="btn primary sm" onclick="SpgsFactoryV2.reserveSemiJbr('${sf.id}','${job.id}').then(()=>SpgsFactoryV2UI.render()).catch(e=>toast(e.message))">Reserve for Job</button>` : ''}
                          ${sf.status === 'reserved' ? `<button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.releaseJbr('${sf.id}')">Release</button>` : ''}
                          <button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.reprintSfLabel('${sf.id}')">QR Label</button>
                        </div>
                      </td>
                    </tr>`;
                  }).join('')}
                </tbody>
              </table></div>`
            : '<div class="fv2-empty">No compatible Semi-JBRs in stock yet. Start a Flatbed JBR above to cut a new SF-xxxx roll.</div>'
        }
      </div>`;

    return `
      ${activeFlatbedHtml}
      <div class="fv2-card">
        <div class="fv2-card-head">
          <div>
            <b>Flatbed Die-Cut (3-Input Simple Mode)</b>
            <div class="fv2-spec-sub">Linked JBRs: ${jobJbrs.length ? jobJbrs.map((x) => `<b>${escH(x.sf_code)}</b> (${escH(x.status)}, ${fmtN(x.remaining_web_length_m ?? x.web_length_m)}m)`).join(', ') : 'None yet'}</div>
          </div>
          <button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.openStartFlatbedModal('${job.id}')">+ Start Flatbed JBR (2 Inputs)</button>
        </div>
      </div>
      ${semiJbrHtml}`;
  }

  function renderOpenProductFactorySection(g) {
    const f = F();
    if (!f || !f.canAccessFactoryV2()) return '';
    const openJobs = findFactoryJobsForProduct(g);
    const activeLegacy = (g.jobs || []).filter((r) => !['Dispatched', 'Received', 'GRN Closed'].includes(String(r.status || '')));
    const totalTarget = Math.max(1, activeLegacy.reduce((n, r) => n + Math.max(0, Number(r.requestQty || 0)), 0));

    if (!openJobs.length) {
      if (f.state.loaded && !ui.autoEnsuringKeys.has(g.key)) {
        ui.autoEnsuringKeys.add(g.key);
        f.createFactoryJob({
          itemKey: g.key,
          sourceLegacyProdId: activeLegacy[0]?.id || null,
          description: g.desc || 'ELP',
          sizeLabel: g.size,
          material: g.material,
          layout: g.layout,
          pcsPerRoll: g.pcs,
          unit: g.unit || 'Rolls',
          targetQty: totalTarget,
          productionMode: 'mode_a_exact',
          extraJbrCount: 0,
        })
          .then((job) => {
            ui.selectedProductJobId = job.id;
            refreshOpenProductFactoryRoot();
          })
          .catch((err) => console.warn('Auto factory job creation skipped:', err));
        return `<div class="fv2-card" style="margin-top:14px"><div class="fv2-spec-sub">Loading Factory Workflow (Flatbed • Semi-JBR • Slitter • Packing • Partial Dispatch)...</div></div>`;
      }
      return `
        <div class="fv2-card" style="margin-top:16px;border-color:rgba(8,127,131,.35)">
          <div class="fv2-card-head">
            <div>
              <b style="color:#087f83">Factory Stage Workflow (Flatbed • Semi-JBR • Slitter • Packing • Partial Dispatch)</b>
              <div class="fv2-spec-sub">Start a Factory Job for <b>${escH(g.size)} • ${escH(g.material)} • ${escH(g.layout)}</b> (Target: <b>${fmtN(totalTarget)}</b> ${escH(g.unit || 'Rolls')}) to track Flatbed, Semi-JBR reuse, Slitter, Box/Crate packing, and Partial Dispatch inside this window.</div>
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px">
            <select id="fv2ProdJobMode" class="fv2-select" style="max-width:260px" onchange="document.getElementById('fv2ProdJobExtraWrap').style.display=this.value==='mode_b_extra_stock'?'inline-flex':'none'">
              <option value="mode_a_exact">Mode A — Exact Order Qty (${fmtN(totalTarget)})</option>
              <option value="mode_b_extra_stock">Mode B — Extra JBR for Stock</option>
            </select>
            <span id="fv2ProdJobExtraWrap" style="display:none;align-items:center;gap:6px">
              <label style="font-size:12px;font-weight:700">Extra JBRs:</label>
              <input id="fv2ProdJobExtra" type="number" min="1" value="1" style="width:70px;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px" />
            </span>
            <button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.createFactoryJobForProduct('${encodeURIComponent(g.key)}')">+ Start Factory Workflow Job</button>
          </div>
        </div>`;
    }

    let job = openJobs.find((j) => j.id === ui.selectedProductJobId) || openJobs[0];
    ui.selectedProductJobId = job.id;
    ui.selectedSlitterJobId = job.id;
    ui.selectedPackingJobId = job.id;
    ui.selectedDispatchJobId = job.id;

    const tabs = [];
    tabs.push({ id: 'overview', label: 'Job Overview' });
    if (f.hasFactoryPerm('factory_v2_flatbed')) tabs.push({ id: 'flatbed', label: 'Flatbed & Semi-JBR' });
    if (f.hasFactoryPerm('factory_v2_slitter')) tabs.push({ id: 'slitter', label: 'Slitter' });
    if (f.hasFactoryPerm('factory_v2_packing')) tabs.push({ id: 'packing', label: 'Packing & Packages' });
    if (f.hasFactoryPerm('factory_v2_dispatch')) tabs.push({ id: 'dispatch', label: 'Partial Dispatch' });

    if (!tabs.some((t) => t.id === ui.productModalTab)) ui.productModalTab = tabs[0].id;

    const balance = Math.max(0, Number(job.target_qty || 0) - Number(job.dispatched_rolls || 0));
    let tabBody = '';
    if (ui.productModalTab === 'overview') {
      tabBody = `
        <div class="fv2-card">
          <div class="fv2-card-head">
            <div>
              <div class="fv2-job-no">${escH(job.job_no)}</div>
              <div class="fv2-spec-sub">Roll Web: <b>${fmtN(job.roll_length_m)} m/roll</b> • ${job.production_mode === 'mode_b_extra_stock' ? `Mode B (+${job.extra_jbr_count} Extra JBR)` : 'Mode A (Exact)'}</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center">
              ${jobStatusPill(job.job_status)}
              <button type="button" class="btn green sm" onclick="SpgsFactoryV2UI.openCloseJobModal('${job.id}')">✓ Mark Total Job Done</button>
            </div>
          </div>
          <div class="fv2-counters">
            <div class="fv2-counter"><small>Target</small><b>${fmtN(job.target_qty)}</b></div>
            <div class="fv2-counter"><small>Est. Slit</small><b>${fmtN(job.estimated_rolls)}</b></div>
            <div class="fv2-counter"><small>Actual Good</small><b>${fmtN(job.confirmed_good_rolls)}</b></div>
            <div class="fv2-counter"><small>Packed</small><b>${fmtN(job.packed_rolls)}</b></div>
            <div class="fv2-counter"><small>Dispatched</small><b>${fmtN(job.dispatched_rolls)}</b></div>
            <div class="fv2-counter"><small>Balance</small><b>${fmtN(balance)}</b></div>
          </div>
        </div>`;
    } else if (ui.productModalTab === 'flatbed') {
      tabBody = renderOpenProductFlatbedTab(job);
    } else if (ui.productModalTab === 'slitter') {
      tabBody = renderSlitter(job);
    } else if (ui.productModalTab === 'packing') {
      tabBody = renderPacking(job);
    } else if (ui.productModalTab === 'dispatch') {
      tabBody = renderDispatch(job);
    }

    const tgt = Math.max(1, Number(job.target_qty || 1));
    const dspRolls = Math.max(0, Number(job.dispatched_rolls || 0));
    const pckRolls = Math.max(0, Number(job.packed_rolls || 0));
    const dspPct = Math.min(100, Math.round((dspRolls / tgt) * 100));
    const pckPct = Math.min(100, Math.round((pckRolls / tgt) * 100));
    const fbDone = job.flatbed_status === 'completed' || job.flatbed_status === 'not_required';
    const slDone = job.slitter_status === 'completed';
    const pkDone = pckRolls >= tgt;
    const dpDone = dspRolls >= tgt;

    return `
      <div style="border-top:2px solid rgba(8,127,131,.25);padding-top:14px;margin-top:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <b style="font-size:14px;color:#087f83">Factory Production Workflow — ${escH(job.job_no)}</b>
            ${openJobs.length > 1 ? `<select class="fv2-select" onchange="SpgsFactoryV2UI.selectProductJob(this.value)">${openJobs.map((j) => `<option value="${j.id}" ${j.id === job.id ? 'selected' : ''}>${escH(j.job_no)} (Target ${fmtN(j.target_qty)})</option>`).join('')}</select>` : ''}
          </div>
          <button type="button" class="btn ghost sm" onclick="SpgsFactoryV2UI.refresh(true)">↻ Sync</button>
        </div>
        <div class="fv2-progress-wrap">
          <div class="fv2-progress-head">
            <span>Dispatch Progress: ${fmtN(dspRolls)} / ${fmtN(tgt)} Rolls (${dspPct}%)</span>
            <span>Packed: ${fmtN(pckRolls)} Rolls (${pckPct}%) • Remaining: ${fmtN(balance)}</span>
          </div>
          <div class="fv2-progress-bar"><div class="fv2-progress-fill" style="width:${dspPct}%"></div></div>
        </div>
        <div class="fv2-flow-steps">
          <div class="fv2-flow-step ${ui.productModalTab === 'overview' ? 'active' : 'done'}" onclick="SpgsFactoryV2UI.setProductModalTab('overview')"><b>1. Overview</b>Job Summary</div>
          ${f.hasFactoryPerm('factory_v2_flatbed') ? `<div class="fv2-flow-step ${ui.productModalTab === 'flatbed' ? 'active' : fbDone ? 'done' : ''}" onclick="SpgsFactoryV2UI.setProductModalTab('flatbed')"><b>2. Flatbed</b>${fbDone ? 'Done / Reused' : 'Die-Cut & JBR'}</div>` : ''}
          ${f.hasFactoryPerm('factory_v2_slitter') ? `<div class="fv2-flow-step ${ui.productModalTab === 'slitter' ? 'active' : slDone ? 'done' : ''}" onclick="SpgsFactoryV2UI.setProductModalTab('slitter')"><b>3. Slitter</b>${slDone ? 'Done' : 'Slit JBR'}</div>` : ''}
          ${f.hasFactoryPerm('factory_v2_packing') ? `<div class="fv2-flow-step ${ui.productModalTab === 'packing' ? 'active' : pkDone ? 'done' : ''}" onclick="SpgsFactoryV2UI.setProductModalTab('packing')"><b>4. Packing</b>${fmtN(pckRolls)} Packed</div>` : ''}
          ${f.hasFactoryPerm('factory_v2_dispatch') ? `<div class="fv2-flow-step ${ui.productModalTab === 'dispatch' ? 'active' : dpDone ? 'done' : ''}" onclick="SpgsFactoryV2UI.setProductModalTab('dispatch')"><b>5. Dispatch</b>${fmtN(dspRolls)} Sent</div>` : ''}
          <div class="fv2-flow-step ${job.job_status === 'total_job_done' ? 'done' : ''}" onclick="SpgsFactoryV2UI.openCloseJobModal('${job.id}')"><b>6. Done</b>${job.job_status === 'total_job_done' ? 'Closed' : 'Close → GRN'}</div>
        </div>
        ${!f.canSeeCustomerDemand() ? '<div class="fv2-privacy-banner" style="margin-bottom:10px">🔒 Factory Floor View: Customer names, prices, and payment details are hidden.</div>' : ''}
        ${tabBody}
      </div>`;
  }

  window.fv2ReadyRollsForProduct = function (g) {
    const f = F();
    if (!f || !g) return 0;
    const jobs = findFactoryJobsForProduct(g);
    if (!jobs.length) return 0;
    const jobIds = new Set(jobs.map((j) => j.id));
    return (f.state.packages || [])
      .filter((p) => jobIds.has(p.job_id) && p.status === 'ready')
      .reduce((n, p) => n + Math.max(0, Number(p.rolls_qty || 0)), 0);
  };

  function refreshOpenProductFactoryRoot() {
    const modal = document.getElementById('productionProductDetailModal');
    const root = document.getElementById('fv2OpenProductRoot');
    if (!modal || !modal.classList.contains('show') || !root || !ui.activeProductKey) return;
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === ui.activeProductKey);
    if (!g) return;
    root.innerHTML = renderOpenProductFactorySection(g);
    if (ui.productModalTab === 'dispatch') {
      setTimeout(initSignaturePad, 30);
    }
  }

  /* -------------------------------------------------------------------------
   * Hook into SPGS showView, applyUserAccess, Open Product & Dispatch
   * ------------------------------------------------------------------------- */
  function wireAppHooks() {
    ensureShellMounted();

    const baseOpenProd = window.openProductionProductDetailsV103;
    if (typeof baseOpenProd === 'function') {
      window.openProductionProductDetailsV103 = function (encodedKey, initialTab) {
        const res = baseOpenProd.apply(this, arguments);
        try {
          ui.activeProductKey = decodeURIComponent(encodedKey || '');
          ui.productModalTab = initialTab || 'overview';
          const body = document.getElementById('productionProductDetailBody');
          if (body) {
            const actions = body.querySelector('.actions');
            if (actions) {
              const jbrBtn = actions.querySelector('.jbr-in-btn-v1055');
              if (jbrBtn) {
                jbrBtn.textContent = 'JBR In (Flatbed & Semi-JBR)';
                jbrBtn.setAttribute('onclick', "SpgsFactoryV2UI.setProductModalTab('flatbed');document.getElementById('fv2OpenProductRoot')?.scrollIntoView({behavior:'smooth',block:'start'})");
              }
              const packBtn = [...actions.querySelectorAll('button')].find((b) =>
                String(b.getAttribute('onclick') || '').includes('openGroupedPackingV1040')
              );
              if (packBtn) {
                packBtn.textContent = 'Packing & Packages';
                packBtn.setAttribute('onclick', "SpgsFactoryV2UI.setProductModalTab('packing');document.getElementById('fv2OpenProductRoot')?.scrollIntoView({behavior:'smooth',block:'start'})");
              }
            }
            if (!document.getElementById('fv2OpenProductRoot')) {
              body.insertAdjacentHTML('beforeend', '<div id="fv2OpenProductRoot" class="fv2-shell"></div>');
            }
          }
          refreshOpenProductFactoryRoot();
          if (F() && !F().state.loaded) {
            F().syncAll(false).then(() => refreshOpenProductFactoryRoot()).catch(() => {});
          }
        } catch (err) {
          console.error('Open Product Factory V2 hook', err);
        }
        return res;
      };
      try { openProductionProductDetailsV103 = window.openProductionProductDetailsV103; } catch (_) {}
    }

    const baseOpenDispatch = window.openProductDispatchV1124;
    if (typeof baseOpenDispatch === 'function') {
      window.openProductDispatchV1124 = function (encodedKey) {
        const res = baseOpenDispatch.apply(this, arguments);
        try {
          const key = decodeURIComponent(encodedKey || '');
          const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === key);
          const body = document.getElementById('productDispatchBodyV1124');
          if (g && body && F() && F().hasFactoryPerm('factory_v2_dispatch')) {
            const jobs = findFactoryJobsForProduct(g);
            const readyCount = jobs.reduce((n, j) => n + F().state.packages.filter((p) => p.job_id === j.id && p.status === 'ready').length, 0);
            if (jobs.length) {
              body.insertAdjacentHTML(
                'afterbegin',
                `<div class="fv2-card" style="margin-bottom:12px;border-color:#087f83">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                    <div>
                      <b style="color:#087f83">Factory Partial Dispatch (${readyCount} Ready Package${readyCount === 1 ? '' : 's'})</b>
                      <div class="small">Dispatch ready Boxes/Crates/Loose rolls with Receiver Touch Signature without closing the remaining job balance.</div>
                    </div>
                    <button type="button" class="btn primary sm" onclick="SpgsFactoryV2UI.openProductFactoryDispatch('${encodeURIComponent(key)}')">Open Partial Dispatch</button>
                  </div>
                </div>`
              );
            }
          }
        } catch (err) {
          console.error('Dispatch Factory V2 hook', err);
        }
        return res;
      };
      try { openProductDispatchV1124 = window.openProductDispatchV1124; } catch (_) {}
    }

    const baseAccess = window.applyUserAccess;
    window.applyUserAccess = function () {
      const res = baseAccess?.apply(this, arguments);
      ensureShellMounted();
      return res;
    };

    const baseShow = window.showView;
    window.showView = function (id) {
      const res = baseShow?.apply(this, arguments);
      if (id === 'productionproducts' || id === 'stores') {
        ensureShellMounted();
        if (id === 'stores') applyStoresQueuePagination();
        F().syncAll(!F().state.loaded).then(() => render()).catch((e) => notify(e.message || String(e)));
      }
      return res;
    };
    try { showView = window.showView; } catch (_) {}

    // Wrap renderStoresQueueV8 so pagination automatically re-applies on every Stores/GRN refresh
    const baseStoresRender = window.renderStoresQueueV8;
    if (typeof baseStoresRender === 'function') {
      window.renderStoresQueueV8 = function () {
        const res = baseStoresRender.apply(this, arguments);
        try { applyStoresQueuePagination(); } catch (_) {}
        return res;
      };
      try { renderStoresQueueV8 = window.renderStoresQueueV8; } catch (_) {}
    }

    window.addEventListener('spgs-factory-v2-updated', () => {
      const prodActive = document.getElementById('productionproducts')?.classList.contains('active');
      const storesActive = document.getElementById('stores')?.classList.contains('active');
      if (prodActive || storesActive) {
        render();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireAppHooks);
  } else {
    wireAppHooks();
  }

  window.SpgsFactoryV2UI = {
    render,
    toggleTools: () => {
      ui.toolsExpanded = !ui.toolsExpanded;
      renderProductsWorkspace();
    },
    openSubtab: (t) => {
      ui.subtab = t;
      ui.toolsExpanded = true;
      renderProductsWorkspace();
    },
    toggleGrnPanel: () => {
      ui.grnExpanded = !ui.grnExpanded;
      renderStoresGrnPanel();
    },
    setStoresPage: (p) => {
      ui.storesPage = Math.max(1, Number(p || 1));
      applyStoresQueuePagination();
    },
    setStoresPageSize: (sz) => {
      ui.storesPageSize = Math.max(5, Number(sz || 10));
      ui.storesPage = 1;
      applyStoresQueuePagination();
    },
    setStoresSearch: (v) => {
      ui.storesSearch = String(v || '');
      ui.storesPage = 1;
      ui._keepStoresSearchFocus = true;
      applyStoresQueuePagination();
    },
    refresh: (full = false) => F().syncAll(full).then(() => { render(); notify('Factory Production synced'); }).catch((e) => notify(e.message)),
    setSubtab: (t) => { ui.subtab = t; render(); },
    setSearch: (v) => { ui.search = v; render(); },
    setStatusFilter: (v) => { ui.statusFilter = v; render(); },
    setSort: (v) => { ui.sortBy = v; render(); },
    setJbrStatusFilter: (v) => { ui.jbrStatusFilter = v; render(); },
    selectSlitterJob: (id) => { ui.selectedSlitterJobId = id; render(); },
    selectPackingJob: (id) => { ui.selectedPackingJobId = id; render(); },
    selectDispatchJob: (id) => { ui.selectedDispatchJobId = id; render(); },
    jumpTo: (subtab, jobId) => {
      ui.subtab = subtab;
      if (subtab === 'slitter') ui.selectedSlitterJobId = jobId;
      if (subtab === 'packing') ui.selectedPackingJobId = jobId;
      if (subtab === 'dispatch') ui.selectedDispatchJobId = jobId;
      if (ui.activeProductKey) {
        ui.productModalTab = subtab === 'semijbr' ? 'flatbed' : subtab;
        if (jobId) ui.selectedProductJobId = jobId;
      }
      render();
    },
    setProductModalTab: (tab) => {
      ui.productModalTab = tab || 'overview';
      refreshOpenProductFactoryRoot();
    },
    selectProductJob: (jobId) => {
      ui.selectedProductJobId = jobId || '';
      refreshOpenProductFactoryRoot();
    },
    createFactoryJobForProduct,
    openProductFactoryDispatch: (encodedKey) => {
      try { if (typeof closeModal === 'function') closeModal('productDispatchModalV1124'); } catch (_) {}
      ui.productModalTab = 'dispatch';
      if (typeof window.openProductionProductDetailsV103 === 'function') {
        window.openProductionProductDetailsV103(encodedKey, 'dispatch');
      }
    },
    openNewJobModal,
    applyItemPrefill,
    updateNewJobPreview,
    submitNewJob,
    openStartFlatbedModal,
    confirmStartFlatbed,
    openFinishFlatbedModal,
    previewFlatbedFinish,
    confirmFinishFlatbed,
    openReserveJbrModal,
    confirmReserveJbr,
    releaseJbr,
    reprintSfLabel: (id) => { const sf = F().state.semiJbrs.find((x) => x.id === id); if (sf) F().printSemiJbrLabel(sf); },
    reprintPkgLabel: (id) => { const p = F().state.packages.find((x) => x.id === id); const j = F().state.jobs.find((x) => x.id === p?.job_id); if (p) F().printPackageLabel(p, j); },
    openStartSlitterModal,
    confirmStartSlitter,
    openFinishSlitterModal,
    confirmFinishSlitter,
    submitPackingCount,
    submitCreatePackage,
    clearSignature,
    submitPartialDispatch,
    openCloseJobModal,
    confirmCloseJob,
    openGrnModal,
    confirmGrn,
    printRollLabelPrompt,
  };
})();
