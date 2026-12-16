/* SoftCreation Extra-JBR Stock, Flatbed/Slitter View Semi & Pagination Workflow */
(function () {
  'use strict';

  const SUPA_URL = 'https://qyxgamverzdmhtvezbft.supabase.co/rest/v1';
  const WORKSPACE = 'softcreation_main';
  const JBR_TABLE = 'spgs_jbr_records';

  const draftPlans = new Map(); // itemKey -> { productionMode, jbrQty, estRolls, widthMm, lengthM, gapMm, note }
  let semiCacheAll = [];
  let semiCacheLoadedAt = 0;
  let semiFetchBusy = false;

  const extraTabUi = { status: 'all', page: 1, pageSize: 10, search: '' };
  const storesUi = { page: 1, pageSize: 10, search: '', _keepFocus: false };

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmt(n) {
    const v = Number(n || 0);
    if (!Number.isFinite(v)) return '0';
    return Math.abs(v - Math.round(v)) < 0.005
      ? Math.round(v).toLocaleString()
      : v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }

  function getKey() {
    return (
      localStorage.getItem('spgs_supabase_browser_key_v1') ||
      window.SPGS_SUPABASE_ANON_KEY ||
      'sb_publishable_4XEww63kZBPmcxBUbjA6rA_ZqA720UA'
    ).trim();
  }

  function supaHeaders(extra = {}) {
    const k = getKey();
    const h = { apikey: k, ...extra };
    if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
    return h;
  }

  async function supaFetch(path, opts = {}) {
    const res = await fetch(SUPA_URL + path, {
      ...opts,
      headers: supaHeaders(opts.headers || {}),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Supabase (${res.status}): ${txt.slice(0, 180)}`);
    }
    if (res.status === 204) return null;
    const ct = res.headers.get('content-type') || '';
    return ct.includes('json') ? res.json() : null;
  }

  function parseSize(sizeStr) {
    const m = String(sizeStr || '').match(/(\d+(?:\.\d+)?)\s*(?:mm)?\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
    return m ? { width: Number(m[1]), height: Number(m[2]) } : { width: 50, height: 25 };
  }

  function parseUps(layoutStr) {
    const m = String(layoutStr || '1UP').match(/(\d+)/);
    return Math.max(1, Number(m?.[1] || 1));
  }

  function calcJbrEstimate(spec, jbrQty, jbrWidthMm = 206, jbrLengthM = 1500, gapMm = 3) {
    const sz = parseSize(spec?.size || spec?.size_label || '');
    const labelW = Math.max(1, Number(sz.width || 50));
    const labelH = Math.max(1, Number(sz.height || 25));
    const ups = parseUps(spec?.layout || '1UP');
    const pcsPerRoll = Math.max(1, Number(spec?.pcs || spec?.pcs_per_roll || 1000));
    const w = Math.max(10, Number(jbrWidthMm || 206));
    const l = Math.max(10, Number(jbrLengthM || 1500));
    const gap = Math.max(0, Number(gapMm ?? 3));
    const qty = Math.max(1, Math.floor(Number(jbrQty || 1)));

    const totalLanes = Math.floor(w / labelW);
    const usableLanes = ups > 1 ? Math.floor(totalLanes / ups) * ups : totalLanes;
    const pitch = labelH + gap;
    const labelsPerLane = pitch > 0 ? Math.floor((l * 1000) / pitch) : 0;
    const totalLabelsPerJbr = usableLanes * labelsPerLane;
    const rollsPerJbr = pcsPerRoll > 0 ? Math.floor(totalLabelsPerJbr / pcsPerRoll) : 0;
    const totalEstRolls = rollsPerJbr * qty;
    const rollLengthM = ((labelH + gap) * (pcsPerRoll / ups)) / 1000;

    return {
      labelW,
      labelH,
      ups,
      pcsPerRoll,
      jbrWidthMm: w,
      jbrLengthM: l,
      gapMm: gap,
      jbrQty: qty,
      totalLanes,
      usableLanes,
      pitch,
      labelsPerLane,
      rollsPerJbr,
      totalEstRolls,
      rollLengthM: Number(rollLengthM.toFixed(2)),
    };
  }

  /* -------------------------------------------------------------------------
   * 1. Structured Tag for Extra JBR Stock in Production Control Requests
   * ------------------------------------------------------------------------- */
  function ejBuildExtraTag(plan, noteText) {
    const jbrs = Math.max(1, Math.floor(Number(plan?.jbrQty || 1)));
    const est = Math.max(0, Math.floor(Number(plan?.estRolls || 0)));
    const w = Math.max(10, Number(plan?.widthMm || 206));
    const l = Math.max(10, Number(plan?.lengthM || 1500));
    const cleanNote = String(noteText ?? plan?.note ?? '').replace(/\[EXTRA_JBR_STOCK\|[^\]]*\]\s*/g, '').trim();
    return `[EXTRA_JBR_STOCK|jbrs=${jbrs}|est=${est}|w=${w}|l=${l}]${cleanNote ? ' ' + cleanNote : ''}`;
  }

  function ejParseExtraTag(text) {
    const s = String(text || '');
    const m = s.match(/\[EXTRA_JBR_STOCK\|([^\]]+)\]\s*(.*)/s);
    if (!m) return null;
    const kv = {};
    m[1].split('|').forEach((part) => {
      const [k, v] = part.split('=');
      if (k) kv[k.trim()] = v;
    });
    return {
      jbrQty: Math.max(1, Number(kv.jbrs || 1)),
      estRolls: Math.max(0, Number(kv.est || 0)),
      widthMm: Math.max(10, Number(kv.w || 206)),
      lengthM: Math.max(10, Number(kv.l || 1500)),
      note: String(m[2] || '').trim(),
    };
  }

  /* -------------------------------------------------------------------------
   * 2. Production Control — Mode Dropdown & Extra JBR Stock Popup Modal
   * ------------------------------------------------------------------------- */
  function ensureExtraJbrModals() {
    if (!document.getElementById('pcExtraJbrPopupModal')) {
      document.body.insertAdjacentHTML(
        'beforeend',
        `<div id="pcExtraJbrPopupModal" class="modal">
          <div class="modal-card" style="max-width:580px">
            <div class="modal-head">
              <div>
                <b>Die Cut Extra JBRs for Stock</b>
                <div id="pcExtraJbrPopupMeta" class="small"></div>
              </div>
              <button class="closex" type="button" onclick="window.ejCloseExtraPopup(true)">×</button>
            </div>
            <div class="modal-body" id="pcExtraJbrPopupBody"></div>
          </div>
        </div>
        <div id="ejNoteModal" class="modal">
          <div class="modal-card" style="max-width:560px">
            <div class="modal-head">
              <div>
                <b>Extra JBR Production Note & Plan</b>
                <div id="ejNoteModalMeta" class="small"></div>
              </div>
              <button class="closex" type="button" onclick="closeModal('ejNoteModal')">×</button>
            </div>
            <div class="modal-body" id="ejNoteModalBody"></div>
          </div>
        </div>
        <div id="ejViewSemiModal" class="modal">
          <div class="modal-card" style="max-width:860px">
            <div class="modal-head">
              <div>
                <b>Semi-Finished JBRs — Slitter Queue</b>
                <div id="ejViewSemiMeta" class="small"></div>
              </div>
              <button class="closex" type="button" onclick="closeModal('ejViewSemiModal')">×</button>
            </div>
            <div class="modal-body" id="ejViewSemiBody"></div>
          </div>
        </div>
        <div id="ejRequestExtraModal" class="modal">
          <div class="modal-card" style="max-width:540px">
            <div class="modal-head">
              <div>
                <b>Request Extra JBR from Manager</b>
                <div id="ejReqExtraMeta" class="small"></div>
              </div>
              <button class="closex" type="button" onclick="closeModal('ejRequestExtraModal')">×</button>
            </div>
            <div class="modal-body" id="ejReqExtraBody"></div>
          </div>
        </div>`
      );
    }
  }

  let activePopupItemKey = '';

  function ejHandleProdModeChange(val, encodedKey) {
    const key = decodeURIComponent(encodedKey || '');
    if (val === 'extra_jbr_stock') {
      ejOpenExtraPopup(key);
    } else {
      draftPlans.delete(key);
      window.pcRenderV2026?.();
    }
  }

  function ejOpenExtraPopup(itemKey) {
    ensureExtraJbrModals();
    const g = window.pcGetGroupV2026?.(itemKey);
    if (!g) return toast('Select an item first');
    activePopupItemKey = itemKey;
    const orderDemand = Number(window.pcGetSelectedDemandV2026?.(g) || g.demand || 0);
    const existing = draftPlans.get(itemKey);
    const sz = parseSize(g.size);
    const defaultW = existing?.widthMm || Math.max(206, Math.ceil((sz.width * parseUps(g.layout)) / 10) * 10);
    const defaultL = existing?.lengthM || 1500;
    const defaultGap = existing?.gapMm ?? 3;
    const oneJbr = calcJbrEstimate(g, 1, defaultW, defaultL, defaultGap);
    const suggestedJbrs = existing?.jbrQty || Math.max(2, oneJbr.rollsPerJbr > 0 ? Math.ceil(orderDemand / oneJbr.rollsPerJbr) + 1 : 2);

    document.getElementById('pcExtraJbrPopupMeta').textContent = `${g.size} • ${g.material} • ${g.layout} • ${fmt(g.pcs)} pcs/roll • Order Demand: ${fmt(orderDemand)} rolls`;
    document.getElementById('pcExtraJbrPopupBody').innerHTML = `
      <div class="notice" style="margin-bottom:10px">
        Enter the <b>number of JBRs</b> to die-cut for this batch. This request will route to <b>Manager Approval</b>, and the Products card will highlight with a special outline, badge, and note for Flatbed & Slitter.
      </div>
      <div class="grid">
        <div class="field">
          <label>No. of JBRs to Use *</label>
          <input id="pcPopupJbrQty" type="number" min="1" step="1" value="${suggestedJbrs}" oninput="window.ejUpdatePopupEstimate()">
        </div>
        <div class="field">
          <label>Standard JBR Width (mm)</label>
          <input id="pcPopupJbrWidth" type="number" min="20" step="1" value="${defaultW}" oninput="window.ejUpdatePopupEstimate()">
        </div>
        <div class="field">
          <label>Standard JBR Length (m)</label>
          <input id="pcPopupJbrLen" type="number" min="50" step="10" value="${defaultL}" oninput="window.ejUpdatePopupEstimate()">
        </div>
        <div class="field">
          <label>Label Gap (mm)</label>
          <input id="pcPopupJbrGap" type="number" min="0" step="0.5" value="${defaultGap}" oninput="window.ejUpdatePopupEstimate()">
        </div>
      </div>
      <div id="pcPopupEstBox" class="ej-est-box"></div>
      <div class="field full">
        <label>Note for Manager & Flatbed Operator *</label>
        <textarea id="pcPopupJbrNote" rows="3" placeholder="e.g. Die-cut 5 full JBRs — use needed rolls for order and keep remaining semi-finished JBRs for stock">${esc(existing?.note || '')}</textarea>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn primary" onclick="window.ejConfirmExtraPopup()">Confirm Extra JBR Plan</button>
        <button type="button" class="btn ghost" onclick="window.ejCloseExtraPopup(true)">Cancel</button>
      </div>`;
    ejUpdatePopupEstimate();
    document.getElementById('pcExtraJbrPopupModal').classList.add('show');
  }

  function ejUpdatePopupEstimate() {
    const g = window.pcGetGroupV2026?.(activePopupItemKey);
    const box = document.getElementById('pcPopupEstBox');
    if (!g || !box) return;
    const qty = Math.max(1, Math.floor(Number(document.getElementById('pcPopupJbrQty')?.value || 1)));
    const w = Math.max(10, Number(document.getElementById('pcPopupJbrWidth')?.value || 206));
    const l = Math.max(10, Number(document.getElementById('pcPopupJbrLen')?.value || 1500));
    const gap = Math.max(0, Number(document.getElementById('pcPopupJbrGap')?.value ?? 3));
    const orderDemand = Number(window.pcGetSelectedDemandV2026?.(g) || g.demand || 0);
    const est = calcJbrEstimate(g, qty, w, l, gap);
    const extraRolls = Math.max(0, est.totalEstRolls - orderDemand);

    box.innerHTML = `
      <div><small>Usable Lanes (${est.ups}UP)</small><b>${est.usableLanes} lane${est.usableLanes === 1 ? '' : 's'}</b></div>
      <div><small>Est. Rolls / 1 JBR</small><b>~${fmt(est.rollsPerJbr)} rolls</b></div>
      <div><small>Total Est. (${qty} JBR${qty === 1 ? '' : 's'})</small><b>~${fmt(est.totalEstRolls)} rolls</b></div>
      <div><small>Est. Extra for Semi Stock</small><b>+${fmt(extraRolls)} rolls</b></div>`;
  }

  function ejConfirmExtraPopup() {
    const g = window.pcGetGroupV2026?.(activePopupItemKey);
    if (!g) return;
    const jbrQty = Math.floor(Number(document.getElementById('pcPopupJbrQty')?.value || 0));
    const widthMm = Number(document.getElementById('pcPopupJbrWidth')?.value || 206);
    const lengthM = Number(document.getElementById('pcPopupJbrLen')?.value || 1500);
    const gapMm = Number(document.getElementById('pcPopupJbrGap')?.value ?? 3);
    const note = String(document.getElementById('pcPopupJbrNote')?.value || '').trim();
    if (!(jbrQty >= 1)) return toast('Enter a valid number of JBRs (at least 1)');
    if (!note) return toast('Enter a note for Manager & Flatbed');

    const est = calcJbrEstimate(g, jbrQty, widthMm, lengthM, gapMm);
    draftPlans.set(activePopupItemKey, {
      productionMode: 'extra_jbr_stock',
      jbrQty,
      estRolls: est.totalEstRolls,
      rollsPerJbr: est.rollsPerJbr,
      widthMm,
      lengthM,
      gapMm,
      note,
    });
    closeModal('pcExtraJbrPopupModal');
    window.pcRenderV2026?.();
    toast(`Extra JBR Stock configured: ${jbrQty} JBR(s) (~${fmt(est.totalEstRolls)} est. rolls)`);
  }

  function ejCloseExtraPopup(revertIfUnset) {
    closeModal('pcExtraJbrPopupModal');
    if (revertIfUnset && activePopupItemKey && !draftPlans.has(activePopupItemKey)) {
      const sel = document.getElementById('pcProdModeV2026');
      if (sel) sel.value = 'job_only';
    }
  }

  function ejRenderDraftChipHTML(itemKey) {
    const p = draftPlans.get(itemKey);
    if (!p || p.productionMode !== 'extra_jbr_stock') return '';
    return `<div class="ej-mode-chip">
      <div>
        <span class="pp-extra-jbr-badge">⚡ ${p.jbrQty} JBR${p.jbrQty === 1 ? '' : 's'} (~${fmt(p.estRolls)} est. rolls)</span>
        <div style="margin-top:4px"><b>Note:</b> ${esc(p.note)}</div>
      </div>
      <button type="button" class="btn sm pp-note-btn" onclick="window.ejOpenExtraPopup(decodeURIComponent('${encodeURIComponent(itemKey)}'))">Edit</button>
    </div>`;
  }

  /* -------------------------------------------------------------------------
   * 3. Semi-JBR Cache (spgs_jbr_records with remaining_length_m > 0.5)
   * ------------------------------------------------------------------------- */
  function sameItemSpec(jbrRow, g) {
    if (!jbrRow || !g) return false;
    const rMat = String(jbrRow.material || '').trim().toLowerCase();
    const gMat = String(g.material || '').trim().toLowerCase();
    if (rMat && gMat && rMat !== gMat) return false;
    const rSz = parseSize(jbrRow.product_size || jbrRow.productSize || '');
    const gSz = parseSize(g.size || '');
    if (rSz.width > 0 && gSz.width > 0 && rSz.height > 0 && gSz.height > 0) {
      return Math.abs(rSz.width - gSz.width) < 0.5 && Math.abs(rSz.height - gSz.height) < 0.5;
    }
    return String(jbrRow.product_size || '').trim().toLowerCase() === String(g.size || '').trim().toLowerCase();
  }

  async function ejRefreshSemiCache(force = false) {
    if (semiFetchBusy) return semiCacheAll;
    if (!force && Date.now() - semiCacheLoadedAt < 15000 && semiCacheLoadedAt > 0) {
      return semiCacheAll;
    }
    semiFetchBusy = true;
    try {
      const rows = await supaFetch(
        `/${JBR_TABLE}?workspace=eq.${encodeURIComponent(WORKSPACE)}&remaining_length_m=gt.0.5&order=created_at.desc&select=*`
      );
      semiCacheAll = Array.isArray(rows) ? rows : [];
      semiCacheLoadedAt = Date.now();
    } catch (e) {
      console.warn('Semi-JBR cache refresh warning:', e.message);
    } finally {
      semiFetchBusy = false;
    }
    return semiCacheAll;
  }

  /* -------------------------------------------------------------------------
   * 4. Product Card Info Helpers (Extra JBR Highlight, Note, View Semi, Persistence)
   * ------------------------------------------------------------------------- */
  function extraRequestsForProduct(g) {
    if (!g) return [];
    const list = Array.isArray(state?.extraJbrRequests) ? state.extraJbrRequests : [];
    const gSz = parseSize(g.size);
    const gMat = String(g.material || '').trim().toLowerCase();
    return list.filter((req) => {
      if (req.productKey && g.key && req.productKey === g.key) return true;
      const rSz = parseSize(req.size || '');
      const rMat = String(req.material || '').trim().toLowerCase();
      return rMat === gMat && Math.abs(rSz.width - gSz.width) < 0.5 && Math.abs(rSz.height - gSz.height) < 0.5;
    });
  }

  function ejGetProductExtraInfo(g) {
    const jobs = (g?.jobs || []).filter((r) => !['Dispatched', 'Received', 'GRN Closed'].includes(String(r.status || '')));
    const extraJobs = jobs.filter((r) => r.productionMode === 'extra_jbr_stock' || Number(r.extraJbrQty || 0) > 0);
    const reqs = extraRequestsForProduct(g);
    const approvedReqs = reqs.filter((r) => r.status === 'Approved');
    const pendingReqs = reqs.filter((r) => r.status === 'Pending Approval');

    let totalJbrQty = extraJobs.reduce((n, r) => n + Math.max(0, Number(r.extraJbrQty || 0)), 0);
    let totalEstRolls = extraJobs.reduce((n, r) => n + Math.max(0, Number(r.extraJbrEstRolls || 0)), 0);
    const notes = [];

    extraJobs.forEach((r) => {
      notes.push({
        source: `${r.orderNo || 'Order'} (Production Control)`,
        jbrQty: Number(r.extraJbrQty || 0),
        estRolls: Number(r.extraJbrEstRolls || 0),
        note: r.extraJbrNote || r.requestNote || 'Die cut extra JBRs for stock',
        at: r.createdAt,
      });
    });

    approvedReqs.forEach((r) => {
      totalJbrQty += Math.max(0, Number(r.jbrQty || 0));
      totalEstRolls += Math.max(0, Number(r.estRolls || 0));
      notes.push({
        source: `Approved Extra JBR Request (${r.reqNo || r.id})`,
        jbrQty: Number(r.jbrQty || 0),
        estRolls: Number(r.estRolls || 0),
        note: `${r.note || ''} (Approved by ${r.approvedBy || 'Manager'})`,
        at: r.approvedAt || r.createdAt,
      });
    });

    const flatbedFinished = jobs.some((r) => !!r.flatbedFinishedAt);

    return {
      isExtraJbr: extraJobs.length > 0 || approvedReqs.length > 0,
      totalJbrQty,
      totalEstRolls,
      notes,
      flatbedFinished,
      approvedReqs,
      pendingReqs,
    };
  }

  function ejGetProductSemiInfo(g) {
    const matchingSemi = semiCacheAll.filter((row) => Number(row.remaining_length_m || 0) > 0.5 && sameItemSpec(row, g));
    const extra = ejGetProductExtraInfo(g);
    const showViewSemi = matchingSemi.length > 0 || extra.flatbedFinished || extra.isExtraJbr;
    return {
      showViewSemi,
      semiCount: matchingSemi.length,
      matchingSemi,
    };
  }

  function ejProductHasOngoingWork(g) {
    const reqs = extraRequestsForProduct(g);
    if (reqs.some((r) => r.status === 'Pending Approval' || (r.status === 'Approved' && !r.fulfilledAt))) {
      return true;
    }
    // Also keep card visible if any active job has undispatched balance
    const activeJobs = (g?.jobs || []).filter((r) => !window.pcIsArchivedProductionJobV1130?.(r));
    return activeJobs.some((r) => {
      const st = String(r.status || '');
      if (!['Dispatched', 'Received', 'GRN Closed'].includes(st)) return true;
      const reqQ = Math.max(0, Number(r.requestQty || 0));
      const dspQ = (r.dispatches || []).reduce((s, d) => s + Math.max(0, Number(d?.qty || 0)), 0) || Number(r.dispatch?.qty || 0);
      return reqQ > 0 && dspQ < reqQ - 0.01;
    });
  }

  function ejOpenExtraNoteModal(encodedKey) {
    ensureExtraJbrModals();
    const key = decodeURIComponent(encodedKey || '');
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === key);
    if (!g) return;
    const info = ejGetProductExtraInfo(g);
    document.getElementById('ejNoteModalMeta').textContent = `${g.size} • ${g.material} • ${g.layout} • ${fmt(g.pcs)} pcs/roll`;
    document.getElementById('ejNoteModalBody').innerHTML = `
      <div class="ej-est-box">
        <div><small>Total Target JBRs</small><b>${fmt(info.totalJbrQty)} JBR${info.totalJbrQty === 1 ? '' : 's'}</b></div>
        <div><small>Estimated Output</small><b>~${fmt(info.totalEstRolls)} rolls</b></div>
        <div><small>Flatbed Status</small><b>${info.flatbedFinished ? 'Finished → Sent to Semi' : 'Active / Pending'}</b></div>
      </div>
      ${
        info.notes.length
          ? info.notes
              .map(
                (n) => `<div class="ej-semi-card">
                  <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:4px">
                    <b>${esc(n.source)}</b>
                    <span class="pp-extra-jbr-badge">${n.jbrQty} JBR • ~${fmt(n.estRolls)} rolls</span>
                  </div>
                  <div style="font-size:13px">${esc(n.note || 'No additional note.')}</div>
                </div>`
              )
              .join('')
          : '<div class="empty">No extra JBR notes recorded.</div>'
      }
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn primary sm" onclick="closeModal('ejNoteModal');openProductionProductDetailsV103('${encodeURIComponent(g.key)}')">Open Product</button>
        <button type="button" class="btn sm pp-semi-btn" onclick="closeModal('ejNoteModal');window.ejOpenViewSemiModal('${encodeURIComponent(g.key)}')">View Semi</button>
        <button type="button" class="btn ghost sm" onclick="closeModal('ejNoteModal')">Close</button>
      </div>`;
    document.getElementById('ejNoteModal').classList.add('show');
  }

  /* -------------------------------------------------------------------------
   * 5. Flatbed Progress Bar & Finish Flatbed inside JBR In Modal
   * ------------------------------------------------------------------------- */
  function ejRenderFlatbedProgressInJbrModal(g, stats) {
    const host = document.getElementById('ejFlatbedProgressHost');
    if (!host || !g) return;

    const activeJobs = (g.jobs || []).filter((r) => !['Dispatched', 'Received', 'GRN Closed'].includes(String(r.status || '')));
    const totalOrderRolls = Math.max(1, activeJobs.reduce((n, r) => n + Math.max(0, Number(r.requestQty || 0)), 0));
    const currentCutRolls = Math.max(0, Number(stats?.actualCut ?? window.jbrCutForProductV1121?.(g.key) ?? 0));
    const enteredRolls = Math.max(0, Number(document.getElementById('jbrActualRollsV1055')?.value || 0));
    const estTotalRolls = currentCutRolls + enteredRolls;
    const rollPct = Math.min(100, Math.round((estTotalRolls / totalOrderRolls) * 100));

    const extraInfo = ejGetProductExtraInfo(g);
    const recordedJbrCount = Math.max(0, Number(stats?.count || 0));
    const jbrPct = extraInfo.totalJbrQty > 0 ? Math.min(100, Math.round((recordedJbrCount / extraInfo.totalJbrQty) * 100)) : 0;

    host.innerHTML = `
      <div class="ej-progress-box">
        <div class="ej-progress-row">
          <div class="ej-progress-head">
            <span>Order Roll Qty Progress (Estimate): <b>${fmt(estTotalRolls)} / ${fmt(totalOrderRolls)}</b> rolls (${rollPct}%)</span>
            <span style="color:${estTotalRolls >= totalOrderRolls ? '#15803d' : '#087f83'}">${estTotalRolls >= totalOrderRolls ? '✓ Order Target Filled' : `${fmt(Math.max(0, totalOrderRolls - estTotalRolls))} rolls remaining`}</span>
          </div>
          <div class="ej-progress-track"><div class="ej-progress-fill" style="width:${rollPct}%"></div></div>
        </div>
        ${
          extraInfo.isExtraJbr
            ? `<div class="ej-progress-row">
                <div class="ej-progress-head">
                  <span style="color:#6d28d9">⚡ Requested Extra JBR Progress: <b>${recordedJbrCount} / ${extraInfo.totalJbrQty} JBRs</b> (${jbrPct}%)</span>
                  <span>Est. Target: ~${fmt(extraInfo.totalEstRolls)} rolls</span>
                </div>
                <div class="ej-progress-track"><div class="ej-progress-fill purple" style="width:${jbrPct}%"></div></div>
                ${extraInfo.notes[0]?.note ? `<div class="small" style="margin-top:6px;color:#5b21b6"><b>Note:</b> ${esc(extraInfo.notes[0].note)}</div>` : ''}
              </div>`
            : ''
        }
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;padding-top:8px;border-top:1px solid rgba(15,23,42,0.08)">
          <button type="button" class="btn sm pp-semi-btn" onclick="window.ejFinishFlatbedForProduct('${encodeURIComponent(g.key)}')">✓ Finish Flatbed & Show View Semi</button>
          <button type="button" class="btn sm pp-note-btn" onclick="window.ejOpenRequestExtraModal('${encodeURIComponent(g.key)}','Flatbed')">+ Request Extra JBR from Manager</button>
        </div>
      </div>`;
  }

  async function ejFinishFlatbedForProduct(encodedKey) {
    const key = decodeURIComponent(encodedKey || '');
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === key);
    if (!g) return;
    if (!confirm(`Mark Flatbed die-cutting finished for ${g.size} (${g.material}) and enable "View Semi" on the product card for Slitter?`)) return;

    const now = new Date().toISOString();
    const activeJobs = (g.jobs || []).filter((r) => !['Dispatched', 'Received', 'GRN Closed'].includes(String(r.status || '')));
    activeJobs.forEach((r) => {
      r.flatbedFinishedAt = now;
      r.flatbedFinishedBy = currentUser?.display || currentUser?.username || 'Flatbed';
      r._spgsUpdatedAt = now;
      r.history = r.history || [];
      r.history.push({
        status: r.status,
        note: 'Flatbed finished die-cutting — Semi-Finished JBRs ready for Slitter (View Semi)',
        by: r.flatbedFinishedBy,
        at: now,
      });
    });

    // Mark any approved extra JBR requests for this product as fulfilled by flatbed
    extraRequestsForProduct(g).forEach((req) => {
      if (req.status === 'Approved' && !req.fulfilledAt) {
        req.fulfilledAt = now;
        req.fulfilledBy = currentUser?.display || currentUser?.username || 'Flatbed';
      }
    });

    saveState();
    await ejRefreshSemiCache(true);
    try { renderProductionProducts(); } catch (_) {}
    if (typeof closeJbrAndroidV1131 === 'function') closeJbrAndroidV1131(false);
    toast('✅ Flatbed finished! "View Semi" is now available on the product card for Slitter.');
  }

  /* -------------------------------------------------------------------------
   * 6. Slitter "View Semi" Modal (Slit JBR One by One + Required Roll Qty Bar)
   * ------------------------------------------------------------------------- */
  let activeSemiKey = '';

  async function ejOpenViewSemiModal(encodedKey) {
    ensureExtraJbrModals();
    const key = decodeURIComponent(encodedKey || '');
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === key);
    if (!g) return toast('Product batch not found');
    activeSemiKey = key;

    document.getElementById('ejViewSemiMeta').textContent = `${g.size} • ${g.material} • ${g.layout} • ${fmt(g.pcs)} pcs/roll`;
    document.getElementById('ejViewSemiBody').innerHTML = '<div class="empty">Loading Semi-Finished JBRs...</div>';
    document.getElementById('ejViewSemiModal').classList.add('show');

    await ejRefreshSemiCache(true);
    renderViewSemiModalBody(g);
  }

  function renderViewSemiModalBody(g) {
    const body = document.getElementById('ejViewSemiBody');
    if (!body || !g) return;

    const activeJobs = (g.jobs || []).filter((r) => !['Dispatched', 'Received', 'GRN Closed'].includes(String(r.status || '')));
    const requiredRolls = Math.max(1, activeJobs.reduce((n, r) => n + Math.max(0, Number(r.requestQty || 0)), 0));
    const currentCutRolls = Math.max(0, Number(window.jbrCutForProductV1121?.(g.key) || 0));
    const pct = Math.min(100, Math.round((currentCutRolls / requiredRolls) * 100));
    const remainingRolls = Math.max(0, requiredRolls - currentCutRolls);

    const semiList = semiCacheAll.filter((row) => Number(row.remaining_length_m || 0) > 0.5 && sameItemSpec(row, g));
    const pendingReqs = extraRequestsForProduct(g).filter((r) => r.status === 'Pending Approval');
    const approvedReqs = extraRequestsForProduct(g).filter((r) => r.status === 'Approved' && !r.fulfilledAt);

    body.innerHTML = `
      <div class="ej-progress-box">
        <div class="ej-progress-row">
          <div class="ej-progress-head">
            <span>Slitter Required Roll Qty Progress: <b>${fmt(currentCutRolls)} / ${fmt(requiredRolls)}</b> rolls (${pct}%)</span>
            <span style="color:${remainingRolls <= 0 ? '#15803d' : '#d97706'}">${remainingRolls <= 0 ? '✓ Required Qty Filled — Ready for Packing' : `${fmt(remainingRolls)} rolls still needed`}</span>
          </div>
          <div class="ej-progress-track"><div class="ej-progress-fill ${remainingRolls <= 0 ? '' : 'amber'}" style="width:${pct}%"></div></div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px">
          <div class="small">Slit available Semi-Finished JBRs one by one. Each slit immediately unlocks rolls for Packing & Dispatch.</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button type="button" class="btn ghost sm" onclick="window.ejOpenViewSemiModal('${encodeURIComponent(g.key)}')">↻ Refresh</button>
            <button type="button" class="btn sm pp-note-btn" onclick="window.ejOpenRequestExtraModal('${encodeURIComponent(g.key)}','Slitter')">+ Need Extra JBR? Request Manager</button>
          </div>
        </div>
      </div>

      ${pendingReqs.length ? `<div class="notice" style="margin-bottom:10px">⏳ <b>${pendingReqs.length} Extra JBR Request(s) pending Manager Approval</b> (${pendingReqs.map((r) => `${r.jbrQty} JBRs`).join(', ')}).</div>` : ''}
      ${approvedReqs.length ? `<div class="notice" style="margin-bottom:10px;border-color:#10b981;background:#ecfdf5">✅ <b>Manager Approved Extra JBR (${approvedReqs.map((r) => `${r.jbrQty} JBRs`).join(', ')})!</b> Flatbed operator can now record JBR In and finish to Semi.</div>` : ''}

      ${
        semiList.length
          ? semiList
              .map((src) => {
                const remM = Number(src.remaining_length_m || 0);
                const w = Number(src.jbr_width_mm || 206);
                const gap = Number(src.gap_mm ?? 3);
                const estFull = calcJbrEstimate(g, 1, w, remM, gap);
                const code = src.jbr_code || `JBR-${String(src.id || '').slice(0, 6)}`;
                return `<div class="ej-semi-card">
                  <div class="ej-semi-head">
                    <div>
                      <b style="font-size:14px">${esc(code)}</b>
                      <span class="tag" style="margin-left:6px">${esc(src.product_size || g.size)} • ${esc(src.material || g.material)}</span>
                      <div class="small" style="margin-top:3px">Width: <b>${fmt(w)} mm</b> • Remaining Die-Cut Web: <b style="color:#15803d">${fmt(remM)} m</b> • Usable Lanes (${estFull.ups}UP): <b>${estFull.usableLanes}</b></div>
                    </div>
                    <span class="pp-extra-jbr-badge" style="background:#0f766e">Max ~${fmt(estFull.rollsPerJbr)} rolls</span>
                  </div>
                  <div class="ej-semi-controls">
                    <div class="field" style="margin:0;min-width:150px">
                      <label style="font-size:11px">Meters to Slit Now (max ${fmt(remM)}m)</label>
                      <input id="ejSemiM_${esc(src.id)}" type="number" min="1" max="${remM}" step="any" value="${remM}" oninput="window.ejPreviewSemiSlit('${esc(src.id)}')">
                    </div>
                    <button type="button" class="btn ghost sm" onclick="document.getElementById('ejSemiM_${esc(src.id)}').value='${remM}';window.ejPreviewSemiSlit('${esc(src.id)}')">Use Full (${fmt(remM)}m)</button>
                    <button type="button" class="btn primary sm" onclick="window.ejSlitSemiJbr('${esc(src.id)}')">▶ Slit This JBR → Packing</button>
                  </div>
                  <div id="ejSemiPrev_${esc(src.id)}" class="small" style="margin-top:6px">
                    Slitting <b>${fmt(remM)} m</b> → <b>~${fmt(estFull.rollsPerJbr)} rolls</b> (${estFull.usableLanes} lanes) • Remaining after slit: <b>0 m</b>
                  </div>
                </div>`;
              })
              .join('')
          : `<div class="empty" style="padding:26px">
              No Semi-Finished JBR rolls with remaining meters found for <b>${esc(g.size)} • ${esc(g.material)}</b>.<br><br>
              <button type="button" class="btn sm pp-note-btn" onclick="window.ejOpenRequestExtraModal('${encodeURIComponent(g.key)}','Slitter')">+ Request Extra JBR from Manager</button>
            </div>`
      }`;
  }

  function ejPreviewSemiSlit(srcId) {
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === activeSemiKey);
    const src = semiCacheAll.find((x) => String(x.id) === String(srcId));
    const inp = document.getElementById('ejSemiM_' + srcId);
    const out = document.getElementById('ejSemiPrev_' + srcId);
    if (!g || !src || !inp || !out) return;
    const remM = Number(src.remaining_length_m || 0);
    const useM = Math.min(remM, Math.max(0, Number(inp.value || 0)));
    const est = calcJbrEstimate(g, 1, Number(src.jbr_width_mm || 206), useM, Number(src.gap_mm ?? 3));
    const left = Math.max(0, remM - useM);
    if (est.usableLanes < est.ups) {
      out.innerHTML = `<span style="color:#dc2626">Width (${fmt(src.jbr_width_mm)}mm) cannot fit ${est.ups}UP</span>`;
      return;
    }
    out.innerHTML = `Slitting <b>${fmt(useM)} m</b> → <b>~${fmt(est.rollsPerJbr)} rolls</b> (${est.usableLanes} lanes) • Remaining after slit: <b style="color:${left > 0.5 ? '#15803d' : '#64748b'}">${fmt(left)} m</b>`;
  }

  let slitBusy = false;
  async function ejSlitSemiJbr(srcId) {
    if (slitBusy) return toast('Already processing slitter run...');
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === activeSemiKey);
    const src = semiCacheAll.find((x) => String(x.id) === String(srcId));
    const inp = document.getElementById('ejSemiM_' + srcId);
    if (!g || !src || !inp) return toast('Semi-JBR record not found');

    const remM = Number(src.remaining_length_m || 0);
    const rawM = Number(inp.value || 0);
    if (!(rawM > 0)) return toast('Enter meters to slit');
    if (rawM > remM + 0.05) return toast(`Cannot exceed remaining ${fmt(remM)} m`);

    const useM = Math.min(remM, rawM);
    const w = Number(src.jbr_width_mm || 206);
    const gap = Number(src.gap_mm ?? 3);
    const est = calcJbrEstimate(g, 1, w, useM, gap);
    if (est.usableLanes < est.ups) return toast(`This JBR width (${w}mm) cannot run ${est.ups}UP`);
    if (est.rollsPerJbr < 1) return toast(`Entered ${fmt(useM)} m is too short to produce 1 full roll`);

    const leftAfter = Math.max(0, remM - useM);
    const cleanLeft = leftAfter <= 0.5 ? 0 : Number(leftAfter.toFixed(3));
    const cleanUse = Number(useM.toFixed(3));
    const code = src.jbr_code || `JBR-${String(src.id || '').slice(0, 6)}`;
    if (!confirm(`Slit ${cleanUse} m from ${code} for ${g.size} (${g.layout}, ${g.pcs} pcs/roll)?\n\nCalculated Rolls: ${est.rollsPerJbr} rolls\nRemaining on ${code}: ${cleanLeft} m`)) return;

    slitBusy = true;
    try {
      const nowIso = new Date().toISOString();
      const nextLog = [
        ...(Array.isArray(src.usage_log) ? src.usage_log : []),
        {
          productKey: g.key,
          size: g.size,
          material: g.material,
          layout: g.layout,
          pcs: Number(g.pcs || 0),
          usedM: cleanUse,
          rolls: est.rollsPerJbr,
          at: nowIso,
          by: String(currentUser?.display || currentUser?.username || 'Slitter'),
        },
      ];

      // 1. Deduct remaining meters on source semi-JBR
      await supaFetch(`/${JBR_TABLE}?workspace=eq.${encodeURIComponent(WORKSPACE)}&id=eq.${encodeURIComponent(src.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          remaining_length_m: cleanLeft,
          usage_log: nextLog,
          updated_at: nowIso,
        }),
      });

      // 2. Insert child JBR record under this product so Packing unlocks immediately
      const activeIds = (g.jobs || [])
        .filter((r) => !['Dispatched', 'Received', 'GRN Closed'].includes(String(r.status || '')))
        .map((r) => String(r.id));

      await supaFetch(`/${JBR_TABLE}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          workspace: WORKSPACE,
          parent_jbr_id: src.id,
          product_key: g.key,
          product_size: String(g.size || ''),
          material: String(g.material || ''),
          layout: String(g.layout || ''),
          pcs_per_roll: Number(g.pcs || 0),
          unit: String(g.unit || 'Rolls'),
          source_job_ids: activeIds,
          jbr_width_mm: w,
          jbr_length_m: cleanUse,
          used_length_m: cleanUse,
          remaining_length_m: 0,
          label_width_mm: est.labelW,
          label_height_mm: est.labelH,
          gap_mm: gap,
          pitch_mm: est.pitch,
          lanes: est.usableLanes,
          labels_per_lane: est.labelsPerLane,
          theoretical_labels: est.usableLanes * est.labelsPerLane,
          theoretical_rolls: est.rollsPerJbr,
          actual_cut_rolls: est.rollsPerJbr,
          process_status: 'Fully Die Cut',
          note: `[Slit from Semi-JBR ${code}; used ${cleanUse} m = ${est.rollsPerJbr} rolls for ${g.layout} ${g.pcs}pcs; ${cleanLeft} m left on ${code}]`,
          created_by_username: String(currentUser?.username || ''),
          created_by_display: String(currentUser?.display || currentUser?.username || 'Slitter'),
        }),
      });

      if (typeof audit === 'function') {
        audit('SLITTER_SEMI_JBR', `${code} -> ${g.size}/${g.material} (${g.layout}) | ${cleanUse}m = ${est.rollsPerJbr} rolls`);
      }
      if (typeof window.jbrRefreshProductBalanceV1121 === 'function') {
        await window.jbrRefreshProductBalanceV1121(g.key, true);
      }
      await ejRefreshSemiCache(true);
      try { renderProductionProducts(); } catch (_) {}
      renderViewSemiModalBody(g);
      toast(`✅ Slit ${cleanUse} m (${fmt(est.rollsPerJbr)} rolls) from ${code} → Ready for Packing!`);
    } catch (e) {
      console.error(e);
      toast('Slitter update failed: ' + (e.message || String(e)));
    } finally {
      slitBusy = false;
    }
  }

  /* -------------------------------------------------------------------------
   * 7. Flatbed / Slitter Extra JBR Request → Production Control Tab (Manager Approval)
   * ------------------------------------------------------------------------- */
  let reqExtraContext = { key: '', fromRole: 'Flatbed' };

  function ejOpenRequestExtraModal(encodedKey, fromRole = 'Flatbed') {
    ensureExtraJbrModals();
    const key = decodeURIComponent(encodedKey || '');
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === key);
    if (!g) return toast('Product not found');
    reqExtraContext = { key, fromRole };

    document.getElementById('ejReqExtraMeta').textContent = `${g.size} • ${g.material} • ${g.layout} • ${fmt(g.pcs)} pcs/roll (Requested by ${fromRole})`;
    document.getElementById('ejReqExtraBody').innerHTML = `
      <div class="notice" style="margin-bottom:10px">
        This request will appear in <b>Production Control → Extra JBR Requests</b> for Manager Approval. Once approved, Flatbed can JBR In & semi-finish these JBRs for Slitter.
      </div>
      <div class="grid">
        <div class="field">
          <label>Extra JBR Qty Needed *</label>
          <input id="ejReqJbrQty" type="number" min="1" step="1" value="2" oninput="window.ejUpdateReqExtraEst()">
        </div>
        <div class="field">
          <label>JBR Width (mm)</label>
          <input id="ejReqJbrWidth" type="number" min="20" step="1" value="206" oninput="window.ejUpdateReqExtraEst()">
        </div>
        <div class="field">
          <label>JBR Length (m)</label>
          <input id="ejReqJbrLen" type="number" min="50" step="10" value="1500" oninput="window.ejUpdateReqExtraEst()">
        </div>
        <div class="field">
          <label>Gap (mm)</label>
          <input id="ejReqJbrGap" type="number" min="0" step="0.5" value="3" oninput="window.ejUpdateReqExtraEst()">
        </div>
      </div>
      <div id="ejReqEstBox" class="ej-est-box"></div>
      <div class="field full">
        <label>Reason / Note for Manager *</label>
        <textarea id="ejReqNote" rows="3" placeholder="e.g. Semi-JBR stock finished, need 2 more JBRs to cover remaining rolls and stock"></textarea>
      </div>
      <div class="actions" style="margin-top:12px">
        <button type="button" class="btn primary" onclick="window.ejSubmitExtraJbrRequest()">Send Request to Manager →</button>
        <button type="button" class="btn ghost" onclick="closeModal('ejRequestExtraModal')">Cancel</button>
      </div>`;
    ejUpdateReqExtraEst();
    document.getElementById('ejRequestExtraModal').classList.add('show');
  }

  function ejUpdateReqExtraEst() {
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === reqExtraContext.key);
    const box = document.getElementById('ejReqEstBox');
    if (!g || !box) return;
    const qty = Math.max(1, Math.floor(Number(document.getElementById('ejReqJbrQty')?.value || 1)));
    const w = Math.max(10, Number(document.getElementById('ejReqJbrWidth')?.value || 206));
    const l = Math.max(10, Number(document.getElementById('ejReqJbrLen')?.value || 1500));
    const gap = Math.max(0, Number(document.getElementById('ejReqJbrGap')?.value ?? 3));
    const est = calcJbrEstimate(g, qty, w, l, gap);
    box.innerHTML = `
      <div><small>Est. Rolls / JBR</small><b>~${fmt(est.rollsPerJbr)} rolls</b></div>
      <div><small>Total Est. (${qty} JBR${qty === 1 ? '' : 's'})</small><b>~${fmt(est.totalEstRolls)} rolls</b></div>`;
  }

  function ejSubmitExtraJbrRequest() {
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === reqExtraContext.key);
    if (!g) return;
    const jbrQty = Math.floor(Number(document.getElementById('ejReqJbrQty')?.value || 0));
    const widthMm = Number(document.getElementById('ejReqJbrWidth')?.value || 206);
    const lengthM = Number(document.getElementById('ejReqJbrLen')?.value || 1500);
    const gapMm = Number(document.getElementById('ejReqJbrGap')?.value ?? 3);
    const note = String(document.getElementById('ejReqNote')?.value || '').trim();
    if (!(jbrQty >= 1)) return toast('Enter extra JBR quantity');
    if (!note) return toast('Enter a reason / note for Manager');

    const est = calcJbrEstimate(g, jbrQty, widthMm, lengthM, gapMm);
    state.extraJbrRequests = Array.isArray(state.extraJbrRequests) ? state.extraJbrRequests : [];
    const seq = state.extraJbrRequests.length + 1;
    const req = {
      id: typeof uid === 'function' ? uid('ejbr') : 'ejbr_' + Date.now(),
      reqNo: `EJBR-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(seq).padStart(3, '0')}`,
      productKey: g.key,
      size: g.size,
      material: g.material,
      layout: g.layout,
      pcs: g.pcs,
      unit: g.unit || 'Rolls',
      jbrQty,
      estRolls: est.totalEstRolls,
      widthMm,
      lengthM,
      note,
      requestedFrom: reqExtraContext.fromRole || 'Factory',
      requestedBy: currentUser?.display || currentUser?.username || 'Operator',
      requestedByUser: currentUser?.username || '',
      status: 'Pending Approval',
      createdAt: new Date().toISOString(),
    };
    state.extraJbrRequests.unshift(req);
    saveState();
    if (typeof audit === 'function') audit('EXTRA_JBR_REQUEST', `${req.reqNo}: ${g.size} ${g.material} · ${jbrQty} JBRs`);
    closeModal('ejRequestExtraModal');
    try { renderProductionProducts(); } catch (_) {}
    try { window.pcRenderV2026?.(); } catch (_) {}
    if (document.getElementById('ejViewSemiModal')?.classList.contains('show')) {
      renderViewSemiModalBody(g);
    }
    toast(`✅ Extra JBR request ${req.reqNo} sent to Manager Approval (Production Control → Extra JBR Requests)`);
  }

  function ejRenderExtraJbrTabHTML() {
    const all = Array.isArray(state?.extraJbrRequests) ? state.extraJbrRequests : [];
    const canApprove = currentUser?.role === 'admin' || (typeof hasPerm === 'function' && hasPerm('production_control_approve'));
    const term = extraTabUi.search.trim().toLowerCase();

    let rows = all.filter((r) => {
      if (extraTabUi.status !== 'all' && r.status !== extraTabUi.status) return false;
      if (term) {
        const hay = [r.reqNo, r.size, r.material, r.layout, r.note, r.requestedBy, r.status].join(' ').toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / extraTabUi.pageSize));
    extraTabUi.page = Math.min(Math.max(1, extraTabUi.page), totalPages);
    const slice = rows.slice((extraTabUi.page - 1) * extraTabUi.pageSize, extraTabUi.page * extraTabUi.pageSize);
    const pendingCount = all.filter((x) => x.status === 'Pending Approval').length;

    return `
      <div class="pc-card">
        <div class="pc-card-head">
          <div>
            <h3>Extra JBR Requests (From Flatbed / Slitter)</h3>
            <p class="pc-muted">${pendingCount} pending manager approval · Approved requests allow Flatbed to die-cut extra JBRs into Semi stock for Slitter.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            <select style="padding:6px 10px;border-radius:8px;border:1px solid #cbd5e1" onchange="window.ejSetExtraTabFilter(this.value)">
              <option value="all" ${extraTabUi.status === 'all' ? 'selected' : ''}>All (${all.length})</option>
              <option value="Pending Approval" ${extraTabUi.status === 'Pending Approval' ? 'selected' : ''}>Pending Approval (${pendingCount})</option>
              <option value="Approved" ${extraTabUi.status === 'Approved' ? 'selected' : ''}>Approved</option>
              <option value="Rejected" ${extraTabUi.status === 'Rejected' ? 'selected' : ''}>Rejected</option>
            </select>
            <input type="search" value="${esc(extraTabUi.search)}" placeholder="Search item, req no, note..." style="padding:6px 10px;border-radius:8px;border:1px solid #cbd5e1" oninput="window.ejSetExtraTabSearch(this.value)">
          </div>
        </div>
        ${
          slice.length
            ? slice
                .map((r) => {
                  const stClass = r.status === 'Approved' ? 'approved' : r.status === 'Rejected' ? 'rejected' : 'pending';
                  return `<div class="ej-req-card ${stClass}">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
                      <div>
                        <b style="font-size:14px">${esc(r.reqNo || r.id)}</b>
                        <span class="pp-extra-jbr-badge" style="margin-left:6px">⚡ ${r.jbrQty} JBR${r.jbrQty === 1 ? '' : 's'} (~${fmt(r.estRolls)} est. rolls)</span>
                        <span class="tag" style="margin-left:6px">${esc(r.status)}</span>
                        <div style="font-weight:700;margin-top:5px">${esc(r.size)} • ${esc(r.material)} • ${esc(r.layout)} • ${fmt(r.pcs)} pcs/roll</div>
                        <div class="small" style="margin-top:3px">Requested by <b>${esc(r.requestedBy)}</b> (${esc(r.requestedFrom || 'Factory')}) • ${new Date(r.createdAt).toLocaleString()}</div>
                        <div style="margin-top:6px;font-size:12.5px"><b>Reason / Note:</b> ${esc(r.note)}</div>
                        ${r.approvedBy ? `<div class="small" style="margin-top:4px;color:#15803d">✓ Approved by <b>${esc(r.approvedBy)}</b> on ${new Date(r.approvedAt).toLocaleString()}${r.fulfilledAt ? ' • Flatbed Finished' : ' • Ready for Flatbed JBR In'}</div>` : ''}
                        ${r.rejectedReason ? `<div class="small" style="margin-top:4px;color:#dc2626">✕ Rejected by <b>${esc(r.rejectedBy || 'Manager')}</b>: ${esc(r.rejectedReason)}</div>` : ''}
                      </div>
                      ${
                        canApprove && r.status === 'Pending Approval'
                          ? `<div style="display:flex;gap:6px;flex-wrap:wrap">
                              <button type="button" class="btn green sm" onclick="window.ejApproveExtraJbrRequest('${esc(r.id)}')">✓ Approve Extra JBR</button>
                              <button type="button" class="btn amber sm" onclick="window.ejRejectExtraJbrRequest('${esc(r.id)}')">✕ Reject</button>
                            </div>`
                          : ''
                      }
                    </div>
                  </div>`;
                })
                .join('')
            : '<div class="empty">No Extra JBR requests found.</div>'
        }
        ${
          total > 0
            ? `<div class="ej-pager-bar">
                <div>Showing <b>${(extraTabUi.page - 1) * extraTabUi.pageSize + 1}–${Math.min(extraTabUi.page * extraTabUi.pageSize, total)}</b> of <b>${total}</b></div>
                <div class="ej-pager-controls">
                  <button type="button" class="btn ghost sm" ${extraTabUi.page <= 1 ? 'disabled' : ''} onclick="window.ejSetExtraTabPage(${extraTabUi.page - 1})">← Prev</button>
                  <span>Page <b>${extraTabUi.page}</b> / ${totalPages}</span>
                  <button type="button" class="btn ghost sm" ${extraTabUi.page >= totalPages ? 'disabled' : ''} onclick="window.ejSetExtraTabPage(${extraTabUi.page + 1})">Next →</button>
                </div>
              </div>`
            : ''
        }
      </div>`;
  }

  function ejApproveExtraJbrRequest(reqId) {
    const req = (state.extraJbrRequests || []).find((x) => x.id === reqId);
    if (!req) return;
    if (!confirm(`Approve ${req.jbrQty} Extra JBR(s) (~${fmt(req.estRolls)} est. rolls) for ${req.size} • ${req.material}?`)) return;
    const now = new Date().toISOString();
    req.status = 'Approved';
    req.approvedBy = currentUser?.display || currentUser?.username || 'Manager';
    req.approvedAt = now;

    // Unlock flatbed on any active job for this product (clear flatbedFinishedAt so flatbed can JBR In again)
    const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === req.productKey);
    if (g) {
      (g.jobs || []).forEach((j) => {
        if (!['Dispatched', 'Received', 'GRN Closed'].includes(String(j.status || ''))) {
          delete j.flatbedFinishedAt;
          j._spgsUpdatedAt = now;
        }
      });
    }
    saveState();
    if (typeof audit === 'function') audit('EXTRA_JBR_APPROVED', `${req.reqNo}: ${req.size} ${req.material} · ${req.jbrQty} JBRs`);
    try { window.pcRenderV2026?.(); } catch (_) {}
    try { renderProductionProducts(); } catch (_) {}
    toast(`✅ Approved ${req.reqNo}! Flatbed operator can now JBR In & semi-finish for Slitter.`);
  }

  function ejRejectExtraJbrRequest(reqId) {
    const req = (state.extraJbrRequests || []).find((x) => x.id === reqId);
    if (!req) return;
    const reason = prompt('Enter reason for rejecting this Extra JBR request:');
    if (reason === null) return;
    if (!reason.trim()) return toast('Rejection reason is required');
    req.status = 'Rejected';
    req.rejectedReason = reason.trim();
    req.rejectedBy = currentUser?.display || currentUser?.username || 'Manager';
    req.rejectedAt = new Date().toISOString();
    saveState();
    if (typeof audit === 'function') audit('EXTRA_JBR_REJECTED', `${req.reqNo}: ${reason.trim()}`);
    try { window.pcRenderV2026?.(); } catch (_) {}
    toast(`Rejected ${req.reqNo}`);
  }

  /* -------------------------------------------------------------------------
   * 8. Stores / GRN Queue Pagination (Preserved & Fast)
   * ------------------------------------------------------------------------- */
  function applyStoresQueuePagination() {
    const queue = document.getElementById('storesQueue');
    if (!queue) return;
    const items = Array.from(queue.children).filter((el) => !el.classList.contains('empty'));
    let pager = document.getElementById('ejStoresPagerBar');
    if (!pager) {
      pager = document.createElement('div');
      pager.id = 'ejStoresPagerBar';
      queue.parentElement.insertBefore(pager, queue);
    }

    const q = storesUi.search.trim().toLowerCase();
    const matched = items.filter((el) => !q || (el.textContent || '').toLowerCase().includes(q));
    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / storesUi.pageSize));
    if (storesUi.page > totalPages) storesUi.page = totalPages;
    if (storesUi.page < 1) storesUi.page = 1;
    const startIdx = (storesUi.page - 1) * storesUi.pageSize;
    const endIdx = startIdx + storesUi.pageSize;

    items.forEach((el) => (el.style.display = 'none'));
    matched.forEach((el, idx) => {
      el.style.display = idx >= startIdx && idx < endIdx ? '' : 'none';
    });

    pager.innerHTML = `<div class="ej-pager-bar" style="margin:0 0 10px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <input id="ejStoresSearchInput" type="search" value="${esc(storesUi.search)}" placeholder="Search Stores / GRN..." style="padding:6px 10px;border-radius:8px;border:1px solid #cbd5e1;min-width:200px" oninput="window.ejSetStoresSearch(this.value)">
        <span>Showing <b>${total ? startIdx + 1 : 0}–${Math.min(endIdx, total)}</b> of <b>${total}</b></span>
      </div>
      <div class="ej-pager-controls">
        <select style="padding:5px 8px;border-radius:8px;border:1px solid #cbd5e1" onchange="window.ejSetStoresPageSize(this.value)">
          <option value="10" ${storesUi.pageSize === 10 ? 'selected' : ''}>10 / page</option>
          <option value="25" ${storesUi.pageSize === 25 ? 'selected' : ''}>25 / page</option>
          <option value="50" ${storesUi.pageSize === 50 ? 'selected' : ''}>50 / page</option>
        </select>
        <button type="button" class="btn ghost sm" ${storesUi.page <= 1 ? 'disabled' : ''} onclick="window.ejSetStoresPage(${storesUi.page - 1})">← Prev</button>
        <span>Page <b>${storesUi.page}</b> / ${totalPages}</span>
        <button type="button" class="btn ghost sm" ${storesUi.page >= totalPages ? 'disabled' : ''} onclick="window.ejSetStoresPage(${storesUi.page + 1})">Next →</button>
      </div>
    </div>`;

    if (storesUi._keepFocus) {
      storesUi._keepFocus = false;
      const inp = document.getElementById('ejStoresSearchInput');
      if (inp) {
        inp.focus();
        try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) {}
      }
    }
  }

  /* -------------------------------------------------------------------------
   * 9. App Hooks & Public API
   * ------------------------------------------------------------------------- */
  function wireHooks() {
    const baseShow = window.showView;
    if (typeof baseShow === 'function') {
      window.showView = function (id) {
        const res = baseShow.apply(this, arguments);
        if (id === 'productionproducts') {
          ejRefreshSemiCache(false).then(() => {
            try { renderProductionProducts(); } catch (_) {}
          });
        }
        if (id === 'stores') {
          setTimeout(applyStoresQueuePagination, 20);
        }
        return res;
      };
      try { showView = window.showView; } catch (_) {}
    }

    const baseStores = window.renderStoresQueueV8;
    if (typeof baseStores === 'function') {
      window.renderStoresQueueV8 = function () {
        const res = baseStores.apply(this, arguments);
        try { applyStoresQueuePagination(); } catch (_) {}
        return res;
      };
      try { renderStoresQueueV8 = window.renderStoresQueueV8; } catch (_) {}
    }

    // Live update flatbed progress bar while typing in JBR In modal
    document.addEventListener('input', (ev) => {
      if (ev.target && ev.target.closest('#jbrInModalV1055')) {
        const enc = document.getElementById('jbrProductKeyV1055')?.value;
        if (enc) {
          const g = (window.productionProductGroupsV103?.() || []).find((x) => x.key === decodeURIComponent(enc));
          if (g) ejRenderFlatbedProgressInJbrModal(g);
        }
      }
    });
  }

  // Expose public functions
  window.ejBuildExtraTag = ejBuildExtraTag;
  window.ejParseExtraTag = ejParseExtraTag;
  window.ejGetDraftPlan = (k) => draftPlans.get(k);
  window.ejClearDraftPlan = (k) => draftPlans.delete(k);
  window.ejRenderDraftChipHTML = ejRenderDraftChipHTML;
  window.ejHandleProdModeChange = ejHandleProdModeChange;
  window.ejOpenExtraPopup = ejOpenExtraPopup;
  window.ejUpdatePopupEstimate = ejUpdatePopupEstimate;
  window.ejConfirmExtraPopup = ejConfirmExtraPopup;
  window.ejCloseExtraPopup = ejCloseExtraPopup;
  window.ejRefreshSemiCache = ejRefreshSemiCache;
  window.ejGetProductExtraInfo = ejGetProductExtraInfo;
  window.ejGetProductSemiInfo = ejGetProductSemiInfo;
  window.ejProductHasOngoingWork = ejProductHasOngoingWork;
  window.ejOpenExtraNoteModal = ejOpenExtraNoteModal;
  window.ejRenderFlatbedProgressInJbrModal = ejRenderFlatbedProgressInJbrModal;
  window.ejFinishFlatbedForProduct = ejFinishFlatbedForProduct;
  window.ejOpenViewSemiModal = ejOpenViewSemiModal;
  window.ejPreviewSemiSlit = ejPreviewSemiSlit;
  window.ejSlitSemiJbr = ejSlitSemiJbr;
  window.ejOpenRequestExtraModal = ejOpenRequestExtraModal;
  window.ejUpdateReqExtraEst = ejUpdateReqExtraEst;
  window.ejSubmitExtraJbrRequest = ejSubmitExtraJbrRequest;
  window.ejRenderExtraJbrTabHTML = ejRenderExtraJbrTabHTML;
  window.ejApproveExtraJbrRequest = ejApproveExtraJbrRequest;
  window.ejRejectExtraJbrRequest = ejRejectExtraJbrRequest;

  window.ejSetProductsPage = (p) => {
    window.ejProductsPager = window.ejProductsPager || { page: 1, size: 12 };
    window.ejProductsPager.page = Math.max(1, Number(p || 1));
    try { renderProductionProducts(); } catch (_) {}
  };
  window.ejSetProductsPageSize = (sz) => {
    window.ejProductsPager = window.ejProductsPager || { page: 1, size: 12 };
    window.ejProductsPager.size = sz === 'all' ? 'all' : Math.max(6, Number(sz || 12));
    window.ejProductsPager.page = 1;
    try { renderProductionProducts(); } catch (_) {}
  };
  window.ejSetExtraTabFilter = (st) => {
    extraTabUi.status = st || 'all';
    extraTabUi.page = 1;
    window.pcRenderV2026?.();
  };
  window.ejSetExtraTabSearch = (v) => {
    extraTabUi.search = String(v || '');
    extraTabUi.page = 1;
    window.pcRenderV2026?.();
  };
  window.ejSetExtraTabPage = (p) => {
    extraTabUi.page = Math.max(1, Number(p || 1));
    window.pcRenderV2026?.();
  };
  window.ejSetStoresPage = (p) => {
    storesUi.page = Math.max(1, Number(p || 1));
    applyStoresQueuePagination();
  };
  window.ejSetStoresPageSize = (sz) => {
    storesUi.pageSize = Math.max(5, Number(sz || 10));
    storesUi.page = 1;
    applyStoresQueuePagination();
  };
  window.ejSetStoresSearch = (v) => {
    storesUi.search = String(v || '');
    storesUi.page = 1;
    storesUi._keepFocus = true;
    applyStoresQueuePagination();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wireHooks);
  } else {
    wireHooks();
  }
})();
