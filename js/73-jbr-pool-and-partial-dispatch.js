/* SoftCreation SPGS v1.1.36
 * 1. Top-Right "JBR In / Semi-Cut Stock" Button in Products Tab (Cut & manage shared JBRs)
 * 2. Cross-1UP / 2UP Semi-Cut JBR Reuse inside Product -> JBR In (auto-calculates max rolls & remaining meters)
 * 3. Partial Dispatch Balance Guard (ensures undispatched stock stays in Products tab until 100% dispatched)
 */
(function () {
  'use strict';

  const REST_URL = 'https://qyxgamverzdmhtvezbft.supabase.co/rest/v1';
  const TABLE = 'spgs_product_jbrs';
  const WORKSPACE = 'softcreation_main';

  function apiKey() {
    return (
      window.SPGS_SUPABASE_ANON_KEY ||
      (localStorage.getItem('spgs_supabase_browser_key_v1') || '').trim() ||
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF5eGdhbXZlcnpkbWh0dmV6YmZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc4NjUwMDgsImV4cCI6MjA4MzQ0MTAwOH0.HQhMiD8DwMHMoHj0JtVIXCXhJArfiNnwMfz3a8Z5jyk'
    );
  }

  function headers(extra = {}) {
    const k = apiKey();
    return {
      apikey: k,
      Authorization: `Bearer ${k}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  function escH(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmtM(v) {
    return num(v).toLocaleString('en-US', { maximumFractionDigits: 1 });
  }

  function jbrRemainingMeters(row) {
    if (row.remaining_length_m !== null && row.remaining_length_m !== undefined) {
      return Math.max(0, num(row.remaining_length_m));
    }
    const total = Math.max(0, num(row.jbr_length_m));
    const used = Math.max(0, num(row.used_length_m));
    if (used > 0) return Math.max(0, total - used);
    // Estimate used length from actual_cut_rolls if legacy row
    const cut = num(row.actual_cut_rolls);
    const pcs = num(row.pcs_per_roll);
    const pitch = num(row.pitch_mm) || (num(row.label_height_mm) + (num(row.gap_mm) || 3));
    const lanes = Math.max(1, num(row.lanes));
    if (cut > 0 && pcs > 0 && pitch > 0) {
      const estUsed = (cut * pcs * pitch) / (lanes * 1000);
      return Math.max(0, total - estUsed);
    }
    return total;
  }

  function jbrCode(row) {
    if (row?.jbr_code) return String(row.jbr_code);
    if (row?.jbr_seq) return 'JBR-' + String(row.jbr_seq).padStart(5, '0');
    return 'JBR';
  }

  async function fetchReusableSemiCutJbrs(materialFilter = '') {
    const url =
      `${REST_URL}/${TABLE}?workspace=eq.${encodeURIComponent(WORKSPACE)}` +
      `&process_status=neq.Fully%20Die%20Cut&order=created_at.desc&limit=200`;
    const res = await fetch(url, { headers: headers() });
    if (!res.ok) throw new Error(`JBR query failed (HTTP ${res.status})`);
    const rows = await res.json();
    return (Array.isArray(rows) ? rows : [])
      .map((r) => ({ ...r, _remM: jbrRemainingMeters(r), _code: jbrCode(r) }))
      .filter((r) => r._remM > 1)
      .filter((r) => {
        if (!materialFilter) return true;
        return String(r.material || '').trim().toLowerCase() === String(materialFilter).trim().toLowerCase();
      });
  }

  /* -------------------------------------------------------------------------
   * 1. Top-Right "JBR In / Semi-Cut Stock" Button in Products Tab
   * ------------------------------------------------------------------------- */
  function injectProductsTopRightJbrBtn() {
    const titleBar = document.querySelector('#productionproducts .panel-title');
    if (!titleBar || document.getElementById('productsTopJbrInBtnV1136')) return;

    const btn = document.createElement('button');
    btn.id = 'productsTopJbrInBtnV1136';
    btn.type = 'button';
    btn.className = 'btn sm';
    btn.style.cssText =
      'background:#ffffff;color:#087f83;border:none;font-weight:900;padding:7px 13px;' +
      'border-radius:10px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;box-shadow:0 2px 8px rgba(0,0,0,.15);';
    btn.innerHTML = '<span>🎞</span><span>JBR In / Semi-Cut Pool</span>';
    btn.onclick = () => window.openFactoryJbrPoolModalV1136();
    titleBar.appendChild(btn);
  }

  window.openFactoryJbrPoolModalV1136 = async function () {
    if (window.currentUser?.role !== 'admin' && typeof window.hasPerm === 'function' && !window.hasPerm('production_manage')) {
      return window.toast?.('Production manage permission required');
    }

    let modal = document.getElementById('factoryJbrPoolModalV1136');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'factoryJbrPoolModalV1136';
      modal.className = 'modal';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:820px;width:96%">
          <div class="modal-head">
            <div>
              <b>Factory JBR In &amp; Semi-Cut Pool (1UP / 2UP Shared)</b>
              <div class="small">Cut new JBRs into factory stock or view semi-cut JBR balances reusable across 1UP &amp; 2UP productions.</div>
            </div>
            <button class="closex" type="button" onclick="document.getElementById('factoryJbrPoolModalV1136').classList.remove('show')">×</button>
          </div>
          <div class="modal-body" style="max-height:78vh;overflow-y:auto">
            <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap">
              <button type="button" class="btn primary sm" id="jbrPoolTabListBtn">Reusable Semi-Cut JBRs</button>
              <button type="button" class="btn ghost sm" id="jbrPoolTabAddBtn">+ Cut / Add New JBR to Pool</button>
            </div>

            <div id="jbrPoolAddPane" style="display:none;padding:14px;border:1px solid #cbd5e1;border-radius:12px;margin-bottom:12px">
              <div class="grid">
                <div class="field">
                  <label>Material *</label>
                  <select id="poolJbrMaterial">
                    <option value="DT ECO">DT ECO</option>
                    <option value="TT">TT</option>
                    <option value="ELP HYBRID">ELP HYBRID</option>
                    <option value="PVC">PVC</option>
                    <option value="HIGHSTICK">HIGHSTICK</option>
                  </select>
                </div>
                <div class="field">
                  <label>JBR Width (mm) *</label>
                  <input id="poolJbrWidth" type="number" step="0.5" placeholder="e.g. 110" value="110">
                </div>
                <div class="field">
                  <label>JBR Length (m) *</label>
                  <input id="poolJbrLength" type="number" step="1" placeholder="e.g. 1000" value="1000">
                </div>
                <div class="field">
                  <label>Intended Label Size (optional)</label>
                  <input id="poolJbrSizeHint" type="text" placeholder="e.g. 50mm x 30mm (1UP / 2UP)">
                </div>
                <div class="field full">
                  <label>Batch / Operator Note</label>
                  <input id="poolJbrNote" type="text" placeholder="e.g. Slitted for 50x30 1UP & 2UP runs">
                </div>
              </div>
              <div class="actions" style="margin-top:12px">
                <button type="button" class="btn primary" id="poolJbrSaveBtn">Save JBR to Semi-Cut Pool</button>
              </div>
            </div>

            <div id="jbrPoolListPane">
              <div style="display:flex;gap:8px;margin-bottom:10px;align-items:center;flex-wrap:wrap">
                <select id="poolJbrFilterMat" style="max-width:180px">
                  <option value="">All Materials</option>
                  <option value="DT ECO">DT ECO</option>
                  <option value="TT">TT</option>
                  <option value="ELP HYBRID">ELP HYBRID</option>
                  <option value="PVC">PVC</option>
                  <option value="HIGHSTICK">HIGHSTICK</option>
                </select>
                <button type="button" class="btn ghost sm" id="poolJbrRefreshBtn">↻ Refresh</button>
              </div>
              <div id="jbrPoolTableHost">Loading reusable JBRs...</div>
            </div>
          </div>
        </div>`;
      document.body.appendChild(modal);

      modal.querySelector('#jbrPoolTabListBtn').onclick = () => {
        modal.querySelector('#jbrPoolListPane').style.display = 'block';
        modal.querySelector('#jbrPoolAddPane').style.display = 'none';
        modal.querySelector('#jbrPoolTabListBtn').className = 'btn primary sm';
        modal.querySelector('#jbrPoolTabAddBtn').className = 'btn ghost sm';
        renderPoolTable();
      };
      modal.querySelector('#jbrPoolTabAddBtn').onclick = () => {
        modal.querySelector('#jbrPoolListPane').style.display = 'none';
        modal.querySelector('#jbrPoolAddPane').style.display = 'block';
        modal.querySelector('#jbrPoolTabListBtn').className = 'btn ghost sm';
        modal.querySelector('#jbrPoolTabAddBtn').className = 'btn primary sm';
      };
      modal.querySelector('#poolJbrFilterMat').onchange = () => renderPoolTable();
      modal.querySelector('#poolJbrRefreshBtn').onclick = () => renderPoolTable();

      modal.querySelector('#poolJbrSaveBtn').onclick = async () => {
        const mat = modal.querySelector('#poolJbrMaterial').value;
        const w = num(modal.querySelector('#poolJbrWidth').value);
        const len = num(modal.querySelector('#poolJbrLength').value);
        const hint = modal.querySelector('#poolJbrSizeHint').value.trim() || `${w}mm Slit JBR`;
        const note = modal.querySelector('#poolJbrNote').value.trim();
        if (w <= 0 || len <= 0) return window.toast?.('Enter valid JBR width (mm) and length (m)');

        const btn = modal.querySelector('#poolJbrSaveBtn');
        btn.disabled = true;
        btn.textContent = 'Saving...';
        try {
          const seqRes = await fetch(`${REST_URL}/${TABLE}?select=jbr_seq&order=jbr_seq.desc&limit=1`, { headers: headers() });
          const seqRows = seqRes.ok ? await seqRes.json() : [];
          const nextSeq = (seqRows?.[0]?.jbr_seq ? Number(seqRows[0].jbr_seq) : 100) + 1;

          const payload = {
            workspace: WORKSPACE,
            jbr_seq: nextSeq,
            product_key: `SHARED_JBR_POOL|${mat}|${w}mm`,
            product_size: hint,
            material: mat,
            layout: '1UP / 2UP Shared',
            pcs_per_roll: 0,
            unit: 'Rolls',
            jbr_width_mm: w,
            jbr_length_m: len,
            used_length_m: 0,
            remaining_length_m: len,
            label_width_mm: 0,
            label_height_mm: 0,
            gap_mm: 3,
            pitch_mm: 0,
            lanes: 1,
            labels_per_lane: 0,
            theoretical_labels: 0,
            theoretical_rolls: 0,
            actual_cut_rolls: 0,
            process_status: 'Semi Die Cut',
            note: note || 'Factory slitted JBR available for 1UP / 2UP production',
            created_by_username: window.currentUser?.username || 'staff',
            created_by_display: window.currentUser?.display || 'Staff',
            usage_log: [],
          };

          const ins = await fetch(`${REST_URL}/${TABLE}`, {
            method: 'POST',
            headers: headers({ Prefer: 'return=representation' }),
            body: JSON.stringify(payload),
          });
          if (!ins.ok) throw new Error(`HTTP ${ins.status}: ${await ins.text()}`);
          window.toast?.(`✅ JBR-${String(nextSeq).padStart(5, '0')} (${mat} ${w}mm × ${len}m) added to Semi-Cut Pool`);
          modal.querySelector('#poolJbrNote').value = '';
          modal.querySelector('#jbrPoolTabListBtn').click();
        } catch (e) {
          window.toast?.('Failed to save JBR: ' + (e?.message || e));
        } finally {
          btn.disabled = false;
          btn.textContent = 'Save JBR to Semi-Cut Pool';
        }
      };
    }

    async function renderPoolTable() {
      const host = modal.querySelector('#jbrPoolTableHost');
      const mat = modal.querySelector('#poolJbrFilterMat').value;
      host.innerHTML = '<div class="small">Loading reusable Semi-Cut JBRs...</div>';
      try {
        const list = await fetchReusableSemiCutJbrs(mat);
        if (!list.length) {
          host.innerHTML = '<div class="empty">No reusable Semi-Cut JBRs found. Click "+ Cut / Add New JBR to Pool" to add one.</div>';
          return;
        }
        host.innerHTML = `
          <div style="overflow-x:auto">
            <table class="table">
              <thead>
                <tr>
                  <th>JBR Code</th><th>Material</th><th>JBR Width × Orig. Length</th>
                  <th>Remaining</th><th>Origin / Used In</th><th>Status</th><th></th>
                </tr>
              </thead>
              <tbody>
                ${list.map((r) => {
                  const logs = Array.isArray(r.usage_log) ? r.usage_log : [];
                  const logText = logs.length
                    ? logs.slice(-2).map((l) => `${escH(l.size || '')} ${escH(l.layout || '')}: ${l.rolls} rolls (${fmtM(l.usedM)}m)`).join('<br>')
                    : escH(r.product_size || 'Shared Pool');
                  return `<tr>
                    <td><b>${escH(r._code)}</b></td>
                    <td><b>${escH(r.material)}</b></td>
                    <td>${fmtM(r.jbr_width_mm)}mm × ${fmtM(r.jbr_length_m)}m</td>
                    <td><b style="color:#15803d">${fmtM(r._remM)} m</b><div class="small">Used: ${fmtM(num(r.jbr_length_m) - r._remM)}m</div></td>
                    <td class="small">${logText}</td>
                    <td><span class="tag">${escH(r.process_status || 'Semi Die Cut')}</span></td>
                    <td><button type="button" class="btn ghost sm" onclick="window.closePoolJbrV1136('${escH(r.id)}','${escH(r._code)}')">Mark Full</button></td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>`;
      } catch (e) {
        host.innerHTML = `<div class="notice">Error loading JBR pool: ${escH(e?.message || e)}</div>`;
      }
    }

    window.closePoolJbrV1136 = async function (id, code) {
      if (!confirm(`Mark ${code} as Fully Die Cut (removes from reusable Semi-Cut Pool)?`)) return;
      try {
        await fetch(`${REST_URL}/${TABLE}?id=eq.${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: headers(),
          body: JSON.stringify({
            process_status: 'Fully Die Cut',
            remaining_length_m: 0,
            updated_at: new Date().toISOString(),
          }),
        });
        window.toast?.(`${code} marked Fully Die Cut`);
        renderPoolTable();
      } catch (e) {
        window.toast?.('Failed to update JBR: ' + (e?.message || e));
      }
    };

    modal.classList.add('show');
    renderPoolTable();
  };

  /* -------------------------------------------------------------------------
   * 2. Inject "Use Existing Semi-Cut JBR (1UP / 2UP)" Picker inside Product -> JBR In
   * ------------------------------------------------------------------------- */
  async function attachSemiCutPickerToProductJbrModal() {
    const addPane = document.getElementById('jbrAddPaneV1055');
    if (!addPane) return;
    let box = document.getElementById('jbrSemiCutReuseBoxV1136');
    if (!box) {
      box = document.createElement('div');
      box.id = 'jbrSemiCutReuseBoxV1136';
      box.style.cssText =
        'margin-bottom:14px;padding:12px 14px;border-radius:12px;border:1.5px solid #087f83;' +
        'background:rgba(8,127,131,.07);';
      addPane.insertBefore(box, addPane.firstChild);
    }

    // Identify currently open product group reliably from hidden #jbrProductKeyV1055 (fallback to modal meta text)
    const encodedKey = (document.getElementById('jbrProductKeyV1055')?.value || '').trim();
    let decodedKey = '';
    try { decodedKey = encodedKey ? decodeURIComponent(encodedKey) : ''; } catch (_) { decodedKey = encodedKey; }
    const idText = (document.getElementById('jbrViewProductIdentityV1055')?.textContent || document.getElementById('jbrModalMetaV1055')?.textContent || '').trim();
    const groups = typeof window.productionProductGroupsV103 === 'function' ? window.productionProductGroupsV103() : [];
    const curGroup =
      (decodedKey ? groups.find((g) => String(g.key) === decodedKey) : null) ||
      groups.find((g) => idText.includes(g.size) && idText.includes(g.material)) ||
      null;
    if (!curGroup) {
      box.innerHTML = '<div class="small">Open a product JBR In tab to pull from reusable Semi-Cut JBRs.</div>';
      return;
    }

    // Parse product dimensions & UP layout early so we can filter & prioritize relevant JBRs
    const dims = String(curGroup.size || '').match(/\d+(?:\.\d+)?/g) || [];
    const labelW = num(dims[0] || 50);
    const labelH = num(dims[1] || 30);
    const upMatch = String(curGroup.layout || '1UP').match(/(\d+)\s*UP/i);
    const layoutUps = Math.max(1, Number(upMatch?.[1] || 1));
    const pcsPerRoll = Math.max(1, num(curGroup.pcs || 1000));
    const gapMm = 3;
    const pitchMm = labelH + gapMm;
    const sizeToken = `${labelW}x${labelH}`.toLowerCase();

    box.innerHTML = '<div class="small">Checking relevant Semi-Cut JBRs for ' + escH(curGroup.size) + ' • ' + escH(curGroup.material) + '...</div>';
    let pool = [];
    try {
      const allMat = await fetchReusableSemiCutJbrs(curGroup.material);
      // Keep JBRs wide enough to fit at least 1 label across (or unspecified width), and rank exact size matches first
      pool = allMat
        .filter((r) => {
          const w = num(r.jbr_width_mm);
          return w <= 0 || labelW <= 0 || w >= labelW;
        })
        .map((r) => {
          const ps = String(r.product_size || '').toLowerCase().replace(/\s*mm/g, '').replace(/\s+/g, '');
          const exactSize = Boolean(labelW > 0 && labelH > 0 && (ps.includes(sizeToken) || ps.includes(`${labelW}×${labelH}`)));
          return { ...r, _exactSize: exactSize };
        })
        .sort((a, b) => Number(b._exactSize) - Number(a._exactSize) || b._remM - a._remM);
    } catch (e) {
      box.innerHTML = `<div class="small">Could not load Semi-Cut JBRs: ${escH(e?.message || e)}</div>`;
      return;
    }

    if (!pool.length) {
      box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="small">No relevant Semi-Cut <b>${escH(curGroup.material)}</b> JBRs available for <b>${escH(curGroup.size)}</b>.</span>
        <button type="button" class="btn ghost sm" onclick="window.openFactoryJbrPoolModalV1136()">+ Cut / Add Semi-Cut JBR</button>
      </div>`;
      return;
    }

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px;flex-wrap:wrap">
        <div>
          <b style="font-size:13px;color:#087f83">♻️ Use Existing Semi-Cut JBR (${escH(curGroup.material)} • ${escH(curGroup.layout)})</b>
          <div class="small">Pull remaining meters from a semi-cut JBR (works across both 1UP &amp; 2UP runs)</div>
        </div>
      </div>
      <div class="grid" style="gap:8px">
        <div class="field full">
          <label>Select Semi-Cut JBR (${pool.length} available)</label>
          <select id="semiCutSelectV1136">
            ${pool.map((r) => `<option value="${escH(r.id)}">${r._exactSize ? '★ ' : ''}${escH(r._code)} • ${escH(r.material)} • ${fmtM(r.jbr_width_mm)}mm • ${fmtM(r._remM)}m left (${escH(r.product_size || 'Pool')})</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Cut Rolls (${escH(curGroup.layout)} • ${pcsPerRoll} pcs/roll)</label>
          <input id="semiCutRollsInputV1136" type="number" min="1" step="1" placeholder="Enter rolls to cut">
        </div>
        <div class="field">
          <label>Calculation Preview</label>
          <div id="semiCutPreviewV1136" style="padding:8px 10px;border-radius:8px;background:rgba(15,23,42,.06);font-size:12px;font-weight:700">Select JBR &amp; enter rolls</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;flex-wrap:wrap">
        <label class="checkline" style="font-size:12px"><input id="semiCutMarkFullV1136" type="checkbox"> Mark source JBR as Fully Die Cut after this run</label>
        <button type="button" class="btn primary sm" id="semiCutApplyBtnV1136">Cut from Selected Semi-Cut JBR</button>
      </div>`;

    const sel = box.querySelector('#semiCutSelectV1136');
    const rollsInp = box.querySelector('#semiCutRollsInputV1136');
    const prev = box.querySelector('#semiCutPreviewV1136');
    const markFullChk = box.querySelector('#semiCutMarkFullV1136');
    const applyBtn = box.querySelector('#semiCutApplyBtnV1136');

    function calcSelected() {
      const src = pool.find((x) => x.id === sel.value) || pool[0];
      if (!src) return null;
      // Across lanes: use layoutUps (e.g. 1UP -> 1 lane or width-fit lanes; 2UP -> 2 lanes)
      const widthFitLanes = labelW > 0 ? Math.max(1, Math.floor(num(src.jbr_width_mm) / (labelW + 2))) : layoutUps;
      const effectiveLanes = Math.max(layoutUps, Math.min(widthFitLanes, layoutUps * 2));
      const metersPerRoll = (pcsPerRoll * pitchMm) / (effectiveLanes * 1000);
      const maxRolls = metersPerRoll > 0 ? Math.floor(src._remM / metersPerRoll) : 0;
      const cutRolls = Math.max(0, num(rollsInp.value));
      const usedM = cutRolls * metersPerRoll;
      const newRemM = Math.max(0, src._remM - usedM);
      return { src, effectiveLanes, metersPerRoll, maxRolls, cutRolls, usedM, newRemM };
    }

    function updatePreview() {
      const c = calcSelected();
      if (!c) return;
      prev.innerHTML =
        `Max possible: <b>${c.maxRolls} rolls</b> (${c.effectiveLanes} across) • ` +
        `Used: <b>${fmtM(c.usedM)}m</b> • Remaining after cut: <b style="color:${c.newRemM > 5 ? '#15803d' : '#d97706'}">${fmtM(c.newRemM)}m</b>`;
    }

    sel.onchange = updatePreview;
    rollsInp.oninput = updatePreview;
    updatePreview();

    applyBtn.onclick = async () => {
      const c = calcSelected();
      if (!c || c.cutRolls <= 0) return window.toast?.('Enter how many rolls to cut from this Semi-Cut JBR');
      if (c.usedM > c.src._remM + 2) {
        if (!confirm(`Entered ${c.cutRolls} rolls needs ${fmtM(c.usedM)}m, which exceeds ${fmtM(c.src._remM)}m remaining. Continue anyway?`)) return;
      }

      applyBtn.disabled = true;
      applyBtn.textContent = 'Recording cut...';
      try {
        const nowIso = new Date().toISOString();
        const newUsedTotal = Math.max(0, num(c.src.jbr_length_m) - c.newRemM);
        const isNowFull = markFullChk.checked || c.newRemM <= 5;
        const nextLog = [
          ...(Array.isArray(c.src.usage_log) ? c.src.usage_log : []),
          {
            productKey: curGroup.key,
            size: curGroup.size,
            layout: curGroup.layout,
            rolls: c.cutRolls,
            usedM: Number(c.usedM.toFixed(1)),
            at: nowIso,
            by: window.currentUser?.display || 'Staff',
          },
        ];

        // 1. Update source Semi-Cut JBR remaining balance & usage log
        const patchRes = await fetch(`${REST_URL}/${TABLE}?id=eq.${encodeURIComponent(c.src.id)}`, {
          method: 'PATCH',
          headers: headers(),
          body: JSON.stringify({
            used_length_m: Number(newUsedTotal.toFixed(2)),
            remaining_length_m: isNowFull ? 0 : Number(c.newRemM.toFixed(2)),
            process_status: isNowFull ? 'Fully Die Cut' : 'Semi Die Cut',
            usage_log: nextLog,
            updated_at: nowIso,
          }),
        });
        if (!patchRes.ok) throw new Error(`Source JBR update failed (HTTP ${patchRes.status})`);

        // 2. Insert child JBR run under this product_key so product's JBR Cut total reflects it!
        const seqRes = await fetch(`${REST_URL}/${TABLE}?select=jbr_seq&order=jbr_seq.desc&limit=1`, { headers: headers() });
        const seqRows = seqRes.ok ? await seqRes.json() : [];
        const nextSeq = (seqRows?.[0]?.jbr_seq ? Number(seqRows[0].jbr_seq) : 100) + 1;

        const childPayload = {
          workspace: WORKSPACE,
          jbr_seq: nextSeq,
          parent_jbr_id: c.src.id,
          product_key: curGroup.key,
          product_size: curGroup.size,
          material: curGroup.material,
          layout: curGroup.layout || '1UP',
          pcs_per_roll: pcsPerRoll,
          unit: curGroup.unit || 'Rolls',
          jbr_width_mm: num(c.src.jbr_width_mm),
          jbr_length_m: Number(c.usedM.toFixed(2)),
          used_length_m: Number(c.usedM.toFixed(2)),
          remaining_length_m: 0,
          label_width_mm: labelW,
          label_height_mm: labelH,
          gap_mm: gapMm,
          pitch_mm: pitchMm,
          lanes: c.effectiveLanes,
          labels_per_lane: Math.round((c.usedM * 1000) / pitchMm),
          theoretical_labels: Math.round(((c.usedM * 1000) / pitchMm) * c.effectiveLanes),
          theoretical_rolls: c.cutRolls,
          actual_cut_rolls: c.cutRolls,
          process_status: 'Fully Die Cut',
          note: `Reused from Semi-Cut ${c.src._code} (${fmtM(c.usedM)}m used, ${isNowFull ? '0m left — Closed' : fmtM(c.newRemM) + 'm still reusable'})`,
          created_by_username: window.currentUser?.username || 'staff',
          created_by_display: window.currentUser?.display || 'Staff',
          usage_log: [],
        };

        await fetch(`${REST_URL}/${TABLE}`, {
          method: 'POST',
          headers: headers(),
          body: JSON.stringify(childPayload),
        });

        window.toast?.(
          `✅ Cut ${c.cutRolls} rolls from ${c.src._code}! ${isNowFull ? 'JBR closed.' : fmtM(c.newRemM) + 'm remaining for next 1UP/2UP run.'}`
        );
        try { await window.jbrRefreshProductBalanceV1121?.(curGroup.key, true); } catch (_) {}
        try { window.renderProductionProducts?.(); } catch (_) {}
        try { window.openJbrInV1055?.(encodeURIComponent(curGroup.key)); } catch (_) {}
        attachSemiCutPickerToProductJbrModal();
      } catch (e) {
        window.toast?.('Semi-cut JBR allocation failed: ' + (e?.message || e));
      } finally {
        applyBtn.disabled = false;
        applyBtn.textContent = 'Cut from Selected Semi-Cut JBR';
      }
    };
  }

  /* -------------------------------------------------------------------------
   * 3. Observe Products view & JBR modal openings
   * ------------------------------------------------------------------------- */
  function boot() {
    injectProductsTopRightJbrBtn();
    let timer = null;
    try {
      new MutationObserver(() => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          injectProductsTopRightJbrBtn();
          const jbrModal = document.getElementById('jbrInModalV1055') || document.getElementById('jbrModalV1055');
          const curKey = (document.getElementById('jbrProductKeyV1055')?.value || '').trim();
          if (jbrModal && jbrModal.classList.contains('show') && jbrModal.dataset.semiCutKey !== curKey) {
            jbrModal.dataset.semiCutKey = curKey;
            attachSemiCutPickerToProductJbrModal();
          } else if (jbrModal && !jbrModal.classList.contains('show')) {
            delete jbrModal.dataset.semiCutKey;
          }
        }, 160);
      }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
