/* SoftCreation Label Production System V2 — Core Engine & Low-DB Delta Sync
 * Implements the 34-page SoftCreation Production Blueprint:
 *  - One Traceable Parent Job ID with Independent Parallel Stage Statuses
 *  - Mode A (Exact Job) & Mode B (Die-Cut Extra for Semi-Finished Stock)
 *  - Privacy Boundary (Factory roles never see customer names/prices)
 *  - Semi-Finished JBR Stock (SF-xxxx) with Available -> Reserved -> In Use -> Consumed lock
 *  - Slitter (Estimate Only, SPGS automatic roll-length formula)
 *  - Packing (Confirmed Actual good/reject/surplus + Box/Crate/Loose packages)
 *  - Multi-Partial Dispatch with Touch Signature + Guarded Total Job Done
 *  - Head Office Partial GRN per Dispatch
 */
(function () {
  'use strict';

  const REST = 'https://qyxgamverzdmhtvezbft.supabase.co/rest/v1';
  const WORKSPACE = 'softcreation_main';
  const KEY_STORE = 'spgs_supabase_browser_key_v1';
  const FALLBACK_KEY =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF5eGdhbXZlcnpkbWh0dmV6YmZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc4NjUwMDgsImV4cCI6MjA4MzQ0MTAwOH0.HQhMiD8DwMHMoHj0JtVIXCXhJArfiNnwMfz3a8Z5jyk';

  const stateV2 = {
    loaded: false,
    loading: false,
    lastSyncAt: null,
    cursors: {},
    jobs: [],
    semiJbrs: [],
    slitterRuns: [],
    packingCounts: [],
    packages: [],
    dispatches: [],
    grns: [],
  };

  function getApiKey() {
    let k = (localStorage.getItem(KEY_STORE) || '').trim();
    if (!k || k.indexOf('eyJ') === -1) {
      k = window.SPGS_SUPABASE_ANON_KEY || FALLBACK_KEY;
    }
    return k;
  }

  function apiHeaders(extra = {}) {
    const k = getApiKey();
    const h = { apikey: k, ...extra };
    if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
    return h;
  }

  async function dbFetch(path, options = {}) {
    const res = await fetch(REST + path, {
      ...options,
      headers: apiHeaders(options.headers || {}),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => res.statusText);
      throw new Error(`Factory DB ${res.status}: ${txt.slice(0, 400)}`);
    }
    if (res.status === 204) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  function num(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function round2(v) {
    return Math.round(num(v) * 100) / 100;
  }

  function round3(v) {
    return Math.round(num(v) * 1000) / 1000;
  }

  function currentActor() {
    return (
      window.currentUser?.display ||
      window.currentUser?.username ||
      'Operator'
    );
  }

  function dateStamp() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }

  function nextCode(prefix, existingCodes) {
    const stamp = dateStamp();
    const fullPrefix = `${prefix}-${stamp}-`;
    let maxSeq = 0;
    (existingCodes || []).forEach((c) => {
      const s = String(c || '');
      if (s.startsWith(fullPrefix)) {
        const tail = parseInt(s.slice(fullPrefix.length), 10);
        if (Number.isFinite(tail) && tail > maxSeq) maxSeq = tail;
      }
    });
    const randSuffix = maxSeq === 0 ? '' : '';
    return `${fullPrefix}${String(maxSeq + 1).padStart(3, '0')}${randSuffix}`;
  }

  /* -------------------------------------------------------------------------
   * Spec Parsing & SPGS Automatic Roll-Length Formula
   * ------------------------------------------------------------------------- */
  function parseSizeMm(sizeLabel) {
    const m = String(sizeLabel || '')
      .toUpperCase()
      .replace(/MM/g, '')
      .replace(/[×✕*]/g, 'X')
      .match(/(\d+(?:\.\d+)?)\s*X\s*(\d+(?:\.\d+)?)/);
    if (!m) return { widthMm: 50, heightMm: 30 };
    return { widthMm: num(m[1], 50), heightMm: num(m[2], 30) };
  }

  function parseUpCount(layout) {
    const m = String(layout || '1UP').match(/(\d+)/);
    return Math.max(1, parseInt(m ? m[1] : '1', 10) || 1);
  }

  function buildDieKey(widthMm, heightMm, material) {
    const w = Math.round(num(widthMm, 50) * 10) / 10;
    const h = Math.round(num(heightMm, 30) * 10) / 10;
    const mat = String(material || '')
      .trim()
      .toUpperCase()
      .replace(/^DT TOP$/, 'ELP HYBRID')
      .replace(/\s+/g, ' ');
    return `${w}X${h}|${mat}`;
  }

  // Confirmed Decision #2: SPGS automatic item-based roll web length formula
  // Web length (m) = ((Label Height mm + Gap mm) * (Pcs per Roll / UP)) / 1000
  function calcRollLengthM(heightMm, gapMm, pcsPerRoll, upCount) {
    const h = Math.max(1, num(heightMm, 30));
    const g = Math.max(0, num(gapMm, 3));
    const pcs = Math.max(1, num(pcsPerRoll, 1000));
    const up = Math.max(1, num(upCount, 1));
    return Math.max(0.5, round3(((h + g) * (pcs / up)) / 1000));
  }

  // Lanes across actual JBR width (accounting for side trim + matrix gap)
  function calcLanesAcross(jbrWidthMm, labelWidthMm, upCount) {
    const jw = num(jbrWidthMm, 0);
    const lw = Math.max(5, num(labelWidthMm, 50));
    const up = Math.max(1, num(upCount, 1));
    if (jw <= 0) return 1;
    // A single finished roll width is (labelWidth * up) + inter-lane gap * (up - 1)
    const finishedRollWidth = lw * up + Math.max(0, up - 1) * 2;
    const usableWidth = Math.max(finishedRollWidth, jw - 6);
    return Math.max(1, Math.floor(usableWidth / (finishedRollWidth + 2)));
  }

  function calcEstimatedRolls(webLengthM, rollLengthM, lanesAcross) {
    const wl = Math.max(0, num(webLengthM, 0));
    const rl = Math.max(0.5, num(rollLengthM, 33));
    const lanes = Math.max(1, Math.floor(num(lanesAcross, 1)));
    return Math.floor((wl / rl) * lanes);
  }

  /* -------------------------------------------------------------------------
   * Privacy Boundary & Role Access
   * ------------------------------------------------------------------------- */
  function canSeeCustomerDemand() {
    const role = String(window.currentUser?.role || '').toLowerCase();
    if (role === 'admin' || role === 'manager') return true;
    if (typeof window.hasPerm === 'function' && window.hasPerm('production_control_view')) return true;
    return false;
  }

  function hasFactoryPerm(permKey) {
    const role = String(window.currentUser?.role || '').toLowerCase();
    if (role === 'admin') return true;
    const hp = typeof window.hasPerm === 'function' ? window.hasPerm : () => false;
    if (hp(permKey)) return true;
    // Graceful backward compatibility so existing production/stores users aren't locked out
    if (permKey === 'factory_v2_grn' && hp('stores_receive')) return true;
    if (
      ['factory_v2_overview', 'factory_v2_flatbed', 'factory_v2_slitter', 'factory_v2_packing', 'factory_v2_dispatch'].includes(permKey) &&
      (hp('production_manage') || hp('production_control_view'))
    ) {
      return true;
    }
    return false;
  }

  function canAccessFactoryV2() {
    return (
      hasFactoryPerm('factory_v2_overview') ||
      hasFactoryPerm('factory_v2_flatbed') ||
      hasFactoryPerm('factory_v2_slitter') ||
      hasFactoryPerm('factory_v2_packing') ||
      hasFactoryPerm('factory_v2_dispatch') ||
      hasFactoryPerm('factory_v2_grn')
    );
  }

  /* -------------------------------------------------------------------------
   * Low-DB-Usage Parallel Delta Sync (ZERO Realtime WebSockets)
   * ------------------------------------------------------------------------- */
  function mergeRows(existing, incoming) {
    if (!Array.isArray(incoming) || !incoming.length) return existing;
    const map = new Map();
    (existing || []).forEach((r) => map.set(r.id, r));
    incoming.forEach((r) => map.set(r.id, r));
    return Array.from(map.values()).sort(
      (a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)
    );
  }

  async function fetchTableDelta(table, stateProp, forceFull = false) {
    const cursor = !forceFull ? stateV2.cursors[table] : null;
    let qs = `?workspace=eq.${encodeURIComponent(WORKSPACE)}&order=created_at.desc&limit=500`;
    if (cursor) {
      qs = `?workspace=eq.${encodeURIComponent(WORKSPACE)}&updated_at=gt.${encodeURIComponent(cursor)}&order=updated_at.asc&limit=500`;
    }
    const rows = (await dbFetch(`/${table}${qs}`)) || [];
    if (forceFull || !cursor) {
      stateV2[stateProp] = rows;
    } else if (rows.length) {
      stateV2[stateProp] = mergeRows(stateV2[stateProp], rows);
    }
    const all = stateV2[stateProp];
    let maxTs = cursor || '';
    for (const r of all) {
      if (r.updated_at && r.updated_at > maxTs) maxTs = r.updated_at;
    }
    if (maxTs) stateV2.cursors[table] = maxTs;
  }

  async function syncAll(forceFull = false) {
    if (stateV2.loading) return stateV2;
    stateV2.loading = true;
    try {
      await Promise.all([
        fetchTableDelta('spgs_factory_jobs', 'jobs', forceFull),
        fetchTableDelta('spgs_semi_jbrs', 'semiJbrs', forceFull),
        fetchTableDelta('spgs_factory_slitter_runs', 'slitterRuns', forceFull),
        fetchTableDelta('spgs_factory_packing_counts', 'packingCounts', forceFull),
        fetchTableDelta('spgs_factory_packages', 'packages', forceFull),
        fetchTableDelta('spgs_factory_dispatches', 'dispatches', forceFull),
        fetchTableDelta('spgs_factory_grns', 'grns', forceFull),
      ]);
      stateV2.loaded = true;
      stateV2.lastSyncAt = new Date().toISOString();
      window.dispatchEvent(new CustomEvent('spgs-factory-v2-updated'));
      return stateV2;
    } finally {
      stateV2.loading = false;
    }
  }

  /* -------------------------------------------------------------------------
   * Atomic Parent Job Rollup (Independent Parallel Stage Statuses)
   * ------------------------------------------------------------------------- */
  async function recalcJobTotals(jobId) {
    const job = stateV2.jobs.find((j) => j.id === jobId);
    if (!job) return null;

    const jbrs = stateV2.semiJbrs.filter(
      (s) => s.source_job_id === jobId || s.reserved_job_id === jobId
    );
    const runs = stateV2.slitterRuns.filter((r) => r.job_id === jobId);
    const counts = stateV2.packingCounts.filter((c) => c.job_id === jobId);
    const pkgs = stateV2.packages.filter((p) => p.job_id === jobId);
    const dsps = stateV2.dispatches.filter((d) => d.job_id === jobId);
    const grns = stateV2.grns.filter((g) => g.job_id === jobId);

    const estimated_rolls = round2(
      runs.reduce((s, r) => s + num(r.estimated_rolls), 0)
    );
    const confirmed_good_rolls = round2(
      counts.reduce((s, c) => s + num(c.good_rolls), 0)
    );
    const confirmed_reject_rolls = round2(
      counts.reduce((s, c) => s + num(c.reject_rolls), 0)
    );
    const packed_rolls = round2(
      pkgs.reduce((s, p) => s + num(p.rolls_qty), 0)
    );
    const dispatched_rolls = round2(
      dsps.reduce((s, d) => s + num(d.dispatched_rolls), 0)
    );
    const grn_received_rolls = round2(
      grns.reduce((s, g) => s + num(g.received_rolls), 0)
    );
    const surplus_rolls = round2(
      Math.max(0, confirmed_good_rolls - num(job.target_qty))
    );

    // Flatbed stage status
    let flatbed_status = job.flatbed_status || 'pending';
    const flatbedOwned = jbrs.filter((s) => s.source_job_id === jobId);
    if (flatbedOwned.some((s) => s.status === 'in_flatbed')) {
      flatbed_status = 'in_progress';
    } else if (flatbedOwned.length > 0) {
      flatbed_status = 'completed';
    } else if (jbrs.some((s) => s.reserved_job_id === jobId) && flatbed_status === 'not_required') {
      flatbed_status = 'not_required';
    }

    // Slitter stage status
    let slitter_status = 'pending';
    if (runs.some((r) => r.status === 'in_use')) {
      slitter_status = 'in_progress';
    } else if (runs.some((r) => r.status === 'completed')) {
      const stillReserved = jbrs.some(
        (s) => s.reserved_job_id === jobId && s.status === 'reserved'
      );
      slitter_status = stillReserved ? 'in_progress' : 'completed';
    }

    // Packing stage status
    let packing_status = 'pending';
    if (confirmed_good_rolls > 0 || packed_rolls > 0) {
      packing_status =
        confirmed_good_rolls >= num(job.target_qty) &&
        packed_rolls >= num(job.target_qty)
          ? 'completed'
          : 'in_progress';
    }

    // Dispatch stage status
    let dispatch_status = 'pending';
    if (dispatched_rolls > 0) {
      dispatch_status =
        dispatched_rolls >= num(job.target_qty) &&
        pkgs.every((p) => p.status !== 'ready')
          ? 'dispatched'
          : 'partially_dispatched';
    }

    // GRN stage status (Partial GRN per dispatch allowed!)
    let grn_status = 'pending';
    if (grns.length > 0) {
      const allDspsReceived = dsps.length > 0 && dsps.every((d) => d.grn_status === 'received');
      grn_status =
        allDspsReceived && job.job_status === 'total_job_done'
          ? 'grn_completed'
          : 'partial_grn';
    }

    // Parent job status — NEVER auto-closed by partial dispatch!
    let job_status = job.job_status;
    if (job_status !== 'total_job_done' && job_status !== 'cancelled') {
      job_status = dispatched_rolls > 0 ? 'partially_dispatched' : 'active';
    }

    const patch = {
      flatbed_status,
      slitter_status,
      packing_status,
      dispatch_status,
      grn_status,
      job_status,
      estimated_rolls,
      confirmed_good_rolls,
      confirmed_reject_rolls,
      packed_rolls,
      dispatched_rolls,
      grn_received_rolls,
      surplus_rolls,
    };

    const updated = await dbFetch(
      `/spgs_factory_jobs?id=eq.${encodeURIComponent(jobId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      }
    );
    if (Array.isArray(updated) && updated[0]) {
      stateV2.jobs = mergeRows(stateV2.jobs, [updated[0]]);
    }
    window.dispatchEvent(new CustomEvent('spgs-factory-v2-updated'));
    return updated?.[0] || null;
  }

  /* -------------------------------------------------------------------------
   * 1. Create Parent Factory Job (from Production Control or Direct)
   * ------------------------------------------------------------------------- */
  async function createFactoryJob(payload) {
    const size = parseSizeMm(payload.sizeLabel || payload.size);
    const widthMm = num(payload.labelWidthMm, size.widthMm);
    const heightMm = num(payload.labelHeightMm, size.heightMm);
    const gapMm = num(payload.gapMm, 3);
    const upCount = parseUpCount(payload.layout || '1UP');
    const pcsPerRoll = Math.max(1, num(payload.pcsPerRoll ?? payload.pcs, 1000));
    const coreSizeInch = Math.max(0.5, num(payload.coreSizeInch ?? payload.coreSize, 1));
    const rollLengthM = calcRollLengthM(heightMm, gapMm, pcsPerRoll, upCount);
    const material = String(payload.material || 'DT ECO').trim();
    const dieKey = buildDieKey(widthMm, heightMm, material);
    const jobNo = nextCode(
      'JOB',
      stateV2.jobs.map((j) => j.job_no)
    );

    const reserveJbrIds = Array.isArray(payload.reserveJbrIds)
      ? payload.reserveJbrIds.filter(Boolean)
      : [];
    const targetQty = Math.max(1, num(payload.targetQty, 1));

    // Check if reserved Semi-Finished JBRs already cover full target
    let reservedEstRolls = 0;
    reserveJbrIds.forEach((sfId) => {
      const sf = stateV2.semiJbrs.find((x) => x.id === sfId);
      if (sf) {
        const lanes = calcLanesAcross(sf.actual_jbr_width_mm, widthMm, upCount);
        const remM = num(sf.remaining_web_length_m || sf.web_length_m);
        reservedEstRolls += calcEstimatedRolls(remM, rollLengthM, lanes);
      }
    });

    const flatbedStatus =
      reserveJbrIds.length > 0 && reservedEstRolls >= targetQty
        ? 'not_required'
        : 'pending';

    const row = {
      workspace: WORKSPACE,
      job_no: jobNo,
      source_pc_request_id: payload.sourcePcRequestId || null,
      source_pc_request_no: payload.sourcePcRequestNo || null,
      source_pc_line_id: payload.sourcePcLineId || null,
      source_legacy_prod_id: payload.sourceLegacyProdId || null,
      item_id: payload.itemId || null,
      item_key: String(payload.itemKey || dieKey),
      die_key: dieKey,
      description: String(payload.description || 'ELP').trim(),
      size_label: String(payload.sizeLabel || `${widthMm}mm x ${heightMm}mm`).trim(),
      label_width_mm: widthMm,
      label_height_mm: heightMm,
      gap_mm: gapMm,
      material,
      layout: `${upCount}UP`,
      up_count: upCount,
      pcs_per_roll: pcsPerRoll,
      core_size_inch: coreSizeInch,
      roll_length_m: rollLengthM,
      unit: String(payload.unit || 'Rolls'),
      production_mode:
        payload.productionMode === 'mode_b_extra_stock'
          ? 'mode_b_extra_stock'
          : 'mode_a_exact',
      target_qty: targetQty,
      extra_jbr_count:
        payload.productionMode === 'mode_b_extra_stock'
          ? Math.max(0, Math.floor(num(payload.extraJbrCount, 1)))
          : 0,
      priority: ['normal', 'urgent', 'critical'].includes(payload.priority)
        ? payload.priority
        : 'normal',
      required_date: payload.requiredDate || null,
      factory_instructions: String(payload.factoryInstructions || '').trim(),
      customer_demand_json: Array.isArray(payload.customerDemand)
        ? payload.customerDemand
        : [],
      job_status: 'active',
      flatbed_status: flatbedStatus,
      slitter_status: 'pending',
      packing_status: 'pending',
      dispatch_status: 'pending',
      grn_status: 'pending',
      created_by: currentActor(),
    };

    const inserted = await dbFetch('/spgs_factory_jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(row),
    });
    const createdJob = inserted?.[0];
    if (!createdJob) throw new Error('Failed to create Factory Job.');
    stateV2.jobs = mergeRows(stateV2.jobs, [createdJob]);

    // Reserve any selected compatible Semi-Finished JBRs directly into Slitter Queue
    for (const sfId of reserveJbrIds) {
      await reserveSemiJbr(sfId, createdJob.id);
    }

    window.dispatchEvent(new CustomEvent('spgs-factory-v2-updated'));
    return createdJob;
  }

  /* -------------------------------------------------------------------------
   * 2. Flatbed 3-Input Die-Cut & Semi-Finished JBR Stock (SF-xxxx)
   * ------------------------------------------------------------------------- */
  async function startFlatbedJbr(jobId, { dieCutLengthMm, actualJbrWidthMm, notes }) {
    const job = stateV2.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Job not found.');
    const dcl = num(dieCutLengthMm, 0);
    const w = num(actualJbrWidthMm, 0);
    if (dcl <= 0 || w <= 0) {
      throw new Error('Enter valid Die-Cut Length (mm/punch) and Actual JBR Width (mm).');
    }

    const sfCode = nextCode(
      'SF',
      stateV2.semiJbrs.map((s) => s.sf_code)
    );

    const row = {
      workspace: WORKSPACE,
      sf_code: sfCode,
      source_job_id: job.id,
      source_job_no: job.job_no,
      reserved_job_id: job.id,
      reserved_job_no: job.job_no,
      die_key: job.die_key,
      size_label: job.size_label,
      material: job.material,
      label_width_mm: job.label_width_mm,
      label_height_mm: job.label_height_mm,
      gap_mm: job.gap_mm,
      die_cut_length_mm: dcl,
      actual_jbr_width_mm: w,
      punching_count: 0,
      web_length_m: 0,
      gross_area_sqm: 0,
      remaining_web_length_m: 0,
      status: 'in_flatbed',
      started_at: new Date().toISOString(),
      operator_name: currentActor(),
      notes: String(notes || '').trim(),
    };

    const inserted = await dbFetch('/spgs_semi_jbrs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(row),
    });
    const created = inserted?.[0];
    if (created) stateV2.semiJbrs = mergeRows(stateV2.semiJbrs, [created]);
    await recalcJobTotals(job.id);
    return created;
  }

  async function finishFlatbedJbr(sfId, { punchingCount, keepForStock, notes }) {
    const sf = stateV2.semiJbrs.find((s) => s.id === sfId);
    if (!sf) throw new Error('Semi-Finished JBR not found.');
    const punches = Math.floor(num(punchingCount, 0));
    if (punches <= 0) throw new Error('Enter a valid Punching Count (> 0).');

    const webLengthM = round3((num(sf.die_cut_length_mm) * punches) / 1000);
    const grossAreaSqm = round3((num(sf.actual_jbr_width_mm) / 1000) * webLengthM);
    const toStock = Boolean(keepForStock);

    const patch = {
      punching_count: punches,
      web_length_m: webLengthM,
      gross_area_sqm: grossAreaSqm,
      remaining_web_length_m: webLengthM,
      status: toStock ? 'available' : 'reserved',
      reserved_job_id: toStock ? null : sf.source_job_id,
      reserved_job_no: toStock ? '' : sf.source_job_no,
      finished_at: new Date().toISOString(),
      notes: notes !== undefined ? String(notes || '').trim() : sf.notes,
    };

    const updated = await dbFetch(
      `/spgs_semi_jbrs?id=eq.${encodeURIComponent(sfId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify(patch),
      }
    );
    const saved = updated?.[0];
    if (saved) stateV2.semiJbrs = mergeRows(stateV2.semiJbrs, [saved]);
    if (sf.source_job_id) await recalcJobTotals(sf.source_job_id);
    return saved;
  }

  async function reserveSemiJbr(sfId, jobId) {
    const sf = stateV2.semiJbrs.find((s) => s.id === sfId);
    const job = stateV2.jobs.find((j) => j.id === jobId);
    if (!sf || !job) throw new Error('JBR or Job not found.');
    if (sf.status !== 'available') {
      throw new Error(`JBR ${sf.sf_code} is currently "${sf.status}" and cannot be reserved.`);
    }
    const updated = await dbFetch(
      `/spgs_semi_jbrs?id=eq.${encodeURIComponent(sfId)}&status=eq.available`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          status: 'reserved',
          reserved_job_id: job.id,
          reserved_job_no: job.job_no,
        }),
      }
    );
    if (!updated?.length) {
      await syncAll(false);
      throw new Error(`JBR ${sf.sf_code} was already taken by another operator.`);
    }
    stateV2.semiJbrs = mergeRows(stateV2.semiJbrs, [updated[0]]);
    await recalcJobTotals(job.id);
    return updated[0];
  }

  async function releaseSemiJbr(sfId) {
    const sf = stateV2.semiJbrs.find((s) => s.id === sfId);
    if (!sf) throw new Error('JBR not found.');
    if (sf.status === 'in_use') {
      throw new Error('Cannot release a JBR while it is actively In Use on a Slitter.');
    }
    const prevJobId = sf.reserved_job_id;
    const updated = await dbFetch(
      `/spgs_semi_jbrs?id=eq.${encodeURIComponent(sfId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          status: 'available',
          reserved_job_id: null,
          reserved_job_no: '',
          locked_by: null,
          locked_at: null,
        }),
      }
    );
    if (updated?.[0]) stateV2.semiJbrs = mergeRows(stateV2.semiJbrs, [updated[0]]);
    if (prevJobId) await recalcJobTotals(prevJobId);
    return updated?.[0];
  }

  /* -------------------------------------------------------------------------
   * 3. Slitter Stage (JBR Lock In Use + Estimate Only)
   * ------------------------------------------------------------------------- */
  async function startSlitterRun(jobId, semiJbrId, { machineName, lanesAcross, rollLengthM }) {
    const job = stateV2.jobs.find((j) => j.id === jobId);
    const sf = stateV2.semiJbrs.find((s) => s.id === semiJbrId);
    if (!job || !sf) throw new Error('Job or Semi-Finished JBR not found.');
    if (!['available', 'reserved'].includes(sf.status)) {
      throw new Error(`JBR ${sf.sf_code} is "${sf.status}" (already in use or consumed).`);
    }

    // Optimistic lock in Postgres so two slitter operators cannot lock the same JBR
    const locked = await dbFetch(
      `/spgs_semi_jbrs?id=eq.${encodeURIComponent(semiJbrId)}&status=in.(available,reserved)`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          status: 'in_use',
          reserved_job_id: job.id,
          reserved_job_no: job.job_no,
          locked_by: currentActor(),
          locked_at: new Date().toISOString(),
        }),
      }
    );
    if (!locked?.length) {
      await syncAll(false);
      throw new Error(`JBR ${sf.sf_code} was just locked by another operator.`);
    }
    stateV2.semiJbrs = mergeRows(stateV2.semiJbrs, [locked[0]]);

    const lanes = Math.max(
      1,
      Math.floor(
        num(
          lanesAcross,
          calcLanesAcross(sf.actual_jbr_width_mm, job.label_width_mm, job.up_count)
        )
      )
    );
    const rl = Math.max(0.5, num(rollLengthM, job.roll_length_m));
    const remM = num(sf.remaining_web_length_m || sf.web_length_m);
    const estRolls = calcEstimatedRolls(remM, rl, lanes);

    const inserted = await dbFetch('/spgs_factory_slitter_runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        workspace: WORKSPACE,
        job_id: job.id,
        job_no: job.job_no,
        semi_jbr_id: sf.id,
        sf_code: sf.sf_code,
        operator_name: currentActor(),
        machine_name: String(machineName || 'Slitter 1').trim(),
        status: 'in_use',
        started_at: new Date().toISOString(),
        lanes_across: lanes,
        roll_length_m: rl,
        used_web_length_m: remM,
        estimated_rolls: estRolls,
      }),
    });
    if (inserted?.[0]) stateV2.slitterRuns = mergeRows(stateV2.slitterRuns, [inserted[0]]);
    await recalcJobTotals(job.id);
    return inserted?.[0];
  }

  async function finishSlitterRun(runId, { usedWebLengthM, estimatedRolls, notes }) {
    const run = stateV2.slitterRuns.find((r) => r.id === runId);
    if (!run) throw new Error('Slitter run not found.');
    const sf = stateV2.semiJbrs.find((s) => s.id === run.semi_jbr_id);

    const endedAt = new Date();
    const startedMs = Date.parse(run.started_at || endedAt.toISOString());
    const durationSec = Math.max(1, Math.round((endedAt.getTime() - startedMs) / 1000));

    const maxWeb = num(sf?.remaining_web_length_m || sf?.web_length_m || run.used_web_length_m);
    const usedWeb = Math.min(maxWeb, Math.max(0, num(usedWebLengthM, maxWeb)));
    const remainingWeb = round3(Math.max(0, maxWeb - usedWeb));

    const est =
      estimatedRolls !== undefined && estimatedRolls !== ''
        ? Math.max(0, round2(estimatedRolls))
        : calcEstimatedRolls(usedWeb, run.roll_length_m, run.lanes_across);

    const updatedRun = await dbFetch(
      `/spgs_factory_slitter_runs?id=eq.${encodeURIComponent(runId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          status: 'completed',
          ended_at: endedAt.toISOString(),
          duration_sec: durationSec,
          used_web_length_m: usedWeb,
          estimated_rolls: est,
          notes: String(notes || '').trim(),
        }),
      }
    );
    if (updatedRun?.[0]) stateV2.slitterRuns = mergeRows(stateV2.slitterRuns, [updatedRun[0]]);

    // If significant web remains (>= 1 roll length), return Semi-JBR to Available stock with remaining meters!
    if (sf) {
      const hasUsableRemaining = remainingWeb >= Math.max(5, num(run.roll_length_m, 10));
      const updatedSf = await dbFetch(
        `/spgs_semi_jbrs?id=eq.${encodeURIComponent(sf.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
          body: JSON.stringify({
            remaining_web_length_m: hasUsableRemaining ? remainingWeb : 0,
            status: hasUsableRemaining ? 'available' : 'consumed',
            reserved_job_id: null,
            reserved_job_no: '',
            locked_by: null,
            locked_at: null,
          }),
        }
      );
      if (updatedSf?.[0]) stateV2.semiJbrs = mergeRows(stateV2.semiJbrs, [updatedSf[0]]);
    }

    await recalcJobTotals(run.job_id);
    return updatedRun?.[0];
  }

  /* -------------------------------------------------------------------------
   * 4. Packing Confirmed Actuals & Packages (Box / Crate / Loose)
   * ------------------------------------------------------------------------- */
  async function recordPackingCount(jobId, { slitterRunId, goodRolls, rejectRolls, rejectReason, notes }) {
    const job = stateV2.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Job not found.');
    const good = Math.max(0, round2(goodRolls));
    const rej = Math.max(0, round2(rejectRolls));
    if (good <= 0 && rej <= 0) throw new Error('Enter Good Rolls or Reject Rolls.');
    if (rej > 0 && !String(rejectReason || '').trim()) {
      throw new Error('Please enter a Reject Reason when Reject Rolls > 0.');
    }

    const run = slitterRunId
      ? stateV2.slitterRuns.find((r) => r.id === slitterRunId)
      : null;

    const inserted = await dbFetch('/spgs_factory_packing_counts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        workspace: WORKSPACE,
        job_id: job.id,
        job_no: job.job_no,
        slitter_run_id: run?.id || null,
        semi_jbr_id: run?.semi_jbr_id || null,
        sf_code: run?.sf_code || '',
        good_rolls: good,
        reject_rolls: rej,
        reject_reason: String(rejectReason || '').trim(),
        packed_by: currentActor(),
        notes: String(notes || '').trim(),
      }),
    });
    if (inserted?.[0]) stateV2.packingCounts = mergeRows(stateV2.packingCounts, [inserted[0]]);
    await recalcJobTotals(job.id);
    return inserted?.[0];
  }

  async function createPackage(jobId, { packageType, rollsQty, notes }) {
    const job = stateV2.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Job not found.');
    const qty = round2(rollsQty);
    if (qty <= 0) throw new Error('Package rolls quantity must be > 0.');

    const unpackedAvailable = round2(
      num(job.confirmed_good_rolls) - num(job.packed_rolls)
    );
    if (qty > unpackedAvailable + 0.001) {
      throw new Error(
        `Only ${unpackedAvailable} confirmed unpacked roll(s) available. Record Packing Actual Count first.`
      );
    }

    const type = ['box', 'crate', 'loose'].includes(packageType) ? packageType : 'box';
    const prefix = type === 'crate' ? 'CRT' : type === 'loose' ? 'LSE' : 'BOX';
    const pkgCode = nextCode(
      prefix,
      stateV2.packages.map((p) => p.package_code)
    );

    const inserted = await dbFetch('/spgs_factory_packages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        workspace: WORKSPACE,
        package_code: pkgCode,
        job_id: job.id,
        job_no: job.job_no,
        package_type: type,
        rolls_qty: qty,
        pcs_per_roll: job.pcs_per_roll,
        status: 'ready',
        packed_by: currentActor(),
        notes: String(notes || '').trim(),
      }),
    });
    if (inserted?.[0]) stateV2.packages = mergeRows(stateV2.packages, [inserted[0]]);
    await recalcJobTotals(job.id);
    return inserted?.[0];
  }

  /* -------------------------------------------------------------------------
   * 5. Multi-Partial Dispatch with Touch Signature + Guarded Total Job Done
   * ------------------------------------------------------------------------- */
  async function createPartialDispatch(
    jobId,
    { packageIds, receiverName, receiverPhone, vehicleNo, driverName, courierName, signatureDataUrl, notes }
  ) {
    const job = stateV2.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Job not found.');
    if (job.job_status === 'total_job_done') {
      throw new Error('This job is already closed (Total Job Done).');
    }

    const selectedPkgs = stateV2.packages.filter(
      (p) => p.job_id === jobId && p.status === 'ready' && (packageIds || []).includes(p.id)
    );
    if (!selectedPkgs.length) {
      throw new Error('Select at least one Ready package (Box / Crate / Loose) to dispatch.');
    }
    if (!String(receiverName || '').trim()) {
      throw new Error('Enter Receiver / Driver Name.');
    }
    if (!String(signatureDataUrl || '').startsWith('data:image/')) {
      throw new Error('Receiver touch signature is required before locking dispatch.');
    }

    const totalRolls = round2(selectedPkgs.reduce((s, p) => s + num(p.rolls_qty), 0));
    const existingSeq = stateV2.dispatches
      .filter((d) => d.job_id === jobId)
      .reduce((m, d) => Math.max(m, num(d.dispatch_seq)), 0);
    const dispatchNo = nextCode(
      'DSP',
      stateV2.dispatches.map((d) => d.dispatch_no)
    );

    const inserted = await dbFetch('/spgs_factory_dispatches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        workspace: WORKSPACE,
        dispatch_no: dispatchNo,
        job_id: job.id,
        job_no: job.job_no,
        dispatch_seq: existingSeq + 1,
        dispatched_rolls: totalRolls,
        package_ids: selectedPkgs.map((p) => p.id),
        package_codes: selectedPkgs.map((p) => p.package_code),
        receiver_name: String(receiverName || '').trim(),
        receiver_phone: String(receiverPhone || '').trim(),
        vehicle_no: String(vehicleNo || '').trim(),
        driver_name: String(driverName || '').trim(),
        courier_name: String(courierName || '').trim(),
        signature_data_url: signatureDataUrl,
        signed_at: new Date().toISOString(),
        grn_status: 'pending',
        dispatched_by: currentActor(),
        dispatched_at: new Date().toISOString(),
        notes: String(notes || '').trim(),
      }),
    });
    const createdDsp = inserted?.[0];
    if (!createdDsp) throw new Error('Failed to create dispatch record.');
    stateV2.dispatches = mergeRows(stateV2.dispatches, [createdDsp]);

    // Mark selected packages as dispatched
    const idList = selectedPkgs.map((p) => p.id).join(',');
    const updatedPkgs = await dbFetch(
      `/spgs_factory_packages?id=in.(${idList})`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          status: 'dispatched',
          dispatch_id: createdDsp.id,
        }),
      }
    );
    if (Array.isArray(updatedPkgs)) {
      stateV2.packages = mergeRows(stateV2.packages, updatedPkgs);
    }

    await recalcJobTotals(job.id);
    return createdDsp;
  }

  async function markTotalJobDone(jobId, { exceptionReason }) {
    const job = stateV2.jobs.find((j) => j.id === jobId);
    if (!job) throw new Error('Job not found.');

    // Hard block #1: any active Slitter run or In Use JBR
    const activeRuns = stateV2.slitterRuns.filter(
      (r) => r.job_id === jobId && r.status === 'in_use'
    );
    if (activeRuns.length > 0) {
      throw new Error(
        `Cannot close job: ${activeRuns.length} Slitter run(s) are still In Use. Finish them first.`
      );
    }

    const activeFlatbed = stateV2.semiJbrs.filter(
      (s) => s.source_job_id === jobId && s.status === 'in_flatbed'
    );
    if (activeFlatbed.length > 0) {
      throw new Error(
        `Cannot close job: ${activeFlatbed.length} Flatbed JBR(s) are still In Progress.`
      );
    }

    // Guard #2: short dispatch or ready undispatched packages require supervisor exception reason
    const readyPkgs = stateV2.packages.filter(
      (p) => p.job_id === jobId && p.status === 'ready'
    );
    const shortQty = round2(num(job.target_qty) - num(job.dispatched_rolls));
    if ((shortQty > 0 || readyPkgs.length > 0) && !String(exceptionReason || '').trim()) {
      throw new Error(
        `Target balance (${Math.max(0, shortQty)} rolls) or ${readyPkgs.length} undispatched package(s) remain. Enter a Supervisor Exception Reason to close early.`
      );
    }

    // Auto-release any unused reserved JBRs back to Available stock
    const unusedReserved = stateV2.semiJbrs.filter(
      (s) => s.reserved_job_id === jobId && s.status === 'reserved'
    );
    for (const sf of unusedReserved) {
      await releaseSemiJbr(sf.id);
    }

    const dsps = stateV2.dispatches.filter((d) => d.job_id === jobId);
    const allGrnDone = dsps.length > 0 && dsps.every((d) => d.grn_status === 'received');

    const updated = await dbFetch(
      `/spgs_factory_jobs?id=eq.${encodeURIComponent(jobId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          job_status: 'total_job_done',
          grn_status: allGrnDone ? 'grn_completed' : job.grn_status,
          closed_at: new Date().toISOString(),
          closed_by: currentActor(),
          close_exception_reason: String(exceptionReason || '').trim() || null,
        }),
      }
    );
    if (updated?.[0]) stateV2.jobs = mergeRows(stateV2.jobs, [updated[0]]);
    window.dispatchEvent(new CustomEvent('spgs-factory-v2-updated'));
    return updated?.[0];
  }

  /* -------------------------------------------------------------------------
   * 6. Head Office Partial GRN per Dispatch
   * ------------------------------------------------------------------------- */
  async function recordPartialGrn(dispatchId, { receivedRolls, varianceReason, countedBy, receivedFrom, notes }) {
    const dsp = stateV2.dispatches.find((d) => d.id === dispatchId);
    if (!dsp) throw new Error('Dispatch not found.');
    if (dsp.grn_status === 'received') {
      throw new Error(`GRN already recorded for ${dsp.dispatch_no}.`);
    }

    const rec = Math.max(0, round2(receivedRolls));
    const variance = round2(rec - num(dsp.dispatched_rolls));
    if (variance !== 0 && !String(varianceReason || '').trim()) {
      throw new Error('Variance detected! Enter a Variance Reason before posting GRN.');
    }

    const grnNo = nextCode(
      'GRN',
      stateV2.grns.map((g) => g.grn_no)
    );

    const inserted = await dbFetch('/spgs_factory_grns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({
        workspace: WORKSPACE,
        grn_no: grnNo,
        job_id: dsp.job_id,
        job_no: dsp.job_no,
        dispatch_id: dsp.id,
        dispatch_no: dsp.dispatch_no,
        dispatched_rolls: num(dsp.dispatched_rolls),
        received_rolls: rec,
        variance_rolls: variance,
        variance_reason: String(varianceReason || '').trim(),
        counted_by: String(countedBy || currentActor()).trim(),
        received_from: String(receivedFrom || dsp.driver_name || dsp.receiver_name || '').trim(),
        notes: String(notes || '').trim(),
        received_at: new Date().toISOString(),
      }),
    });
    const createdGrn = inserted?.[0];
    if (createdGrn) stateV2.grns = mergeRows(stateV2.grns, [createdGrn]);

    // Update dispatch status to received
    const updatedDsp = await dbFetch(
      `/spgs_factory_dispatches?id=eq.${encodeURIComponent(dsp.id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ grn_status: 'received' }),
      }
    );
    if (updatedDsp?.[0]) stateV2.dispatches = mergeRows(stateV2.dispatches, [updatedDsp[0]]);

    // Update packages in this dispatch to grn_received
    if (Array.isArray(dsp.package_ids) && dsp.package_ids.length) {
      const updatedPkgs = await dbFetch(
        `/spgs_factory_packages?id=in.(${dsp.package_ids.join(',')})`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
          body: JSON.stringify({ status: 'grn_received' }),
        }
      );
      if (Array.isArray(updatedPkgs)) {
        stateV2.packages = mergeRows(stateV2.packages, updatedPkgs);
      }
    }

    await recalcJobTotals(dsp.job_id);
    return createdGrn;
  }

  /* -------------------------------------------------------------------------
   * 7. TSPL Direct Labels (Windows .exe) + Web/Android Printable Fallback
   * ------------------------------------------------------------------------- */
  function tsplEsc(s) {
    return String(s ?? '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/"/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function printTsplRawOrFallback({ tsplCommands, fallbackHtml, title }) {
    // Try direct Windows .exe TSPL label printer first
    if (
      window.SpgsDesktopPrinter &&
      typeof window.SpgsDesktopPrinter.printRaw === 'function'
    ) {
      try {
        const cfg = JSON.parse(localStorage.getItem('spgs_desktop_printers_v1') || '{}');
        if (cfg.labelPrinter) {
          const bytes = new TextEncoder().encode(tsplCommands);
          let bin = '';
          for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
          const res = await window.SpgsDesktopPrinter.printRaw({
            printerName: cfg.labelPrinter,
            dataBase64: btoa(bin),
            docName: title || 'SPGS Factory Label',
          });
          if (res?.ok !== false) {
            if (typeof window.toast === 'function') {
              window.toast(`Label sent to ${cfg.labelPrinter}`);
            }
            return true;
          }
        }
      } catch (e) {
        console.warn('Direct TSPL print failed, falling back to browser print', e);
      }
    }

    // Fallback: clean printable label window
    const w = window.open('', '_blank', 'width=440,height=360');
    if (!w) {
      if (typeof window.toast === 'function') window.toast('Popup blocked — allow popups to print label.');
      return false;
    }
    w.document.write(
      `<!doctype html><html><head><title>${title || 'Label'}</title><style>body{font-family:Arial,sans-serif;margin:12px;color:#111} .lbl{border:2px solid #111;border-radius:8px;padding:10px;max-width:320px} h3{margin:0 0 6px;font-size:15px} p{margin:3px 0;font-size:12px} .code{font-family:monospace;font-size:16px;font-weight:900;letter-spacing:1px;padding:4px 0} @media print{button{display:none}}</style></head><body>${fallbackHtml}<div style="margin-top:10px"><button onclick="window.print()">Print</button></div></body></html>`
    );
    w.document.close();
    return true;
  }

  function printSemiJbrLabel(sf) {
    const cfg = JSON.parse(localStorage.getItem('spgs_desktop_printers_v1') || '{}');
    const w = Number(cfg.labelWidthMm) || 75;
    const h = Number(cfg.labelHeightMm) || 50;
    const g = cfg.labelGapMm !== undefined ? Number(cfg.labelGapMm) : 2;
    const wDots = Math.round(w * 8);
    const hDots = Math.round(h * 8);

    const tspl = [
      `SIZE ${w} mm, ${h} mm`,
      `GAP ${g} mm, 0 mm`,
      'DIRECTION 1',
      'DENSITY 10',
      'SPEED 4',
      'CLS',
      `BOX 10,10,${Math.max(120, wDots - 10)},${Math.max(100, hDots - 10)},3`,
      `TEXT 24,22,"3",0,1,1,"SEMI-JBR ${tsplEsc(sf.sf_code)}"`,
      `BAR 20,56,${Math.max(80, wDots - 40)},2`,
      `TEXT 24,68,"2",0,1,1,"JOB: ${tsplEsc(sf.source_job_no || 'STOCK')}"`,
      `TEXT 24,98,"2",0,1,1,"SPEC: ${tsplEsc(sf.size_label)} ${tsplEsc(sf.material)}"`,
      `TEXT 24,128,"2",0,1,1,"WIDTH: ${num(sf.actual_jbr_width_mm)}mm | PUNCH: ${num(sf.punching_count)}"`,
      `TEXT 24,158,"2",0,1,1,"WEB: ${num(sf.web_length_m)}m | AREA: ${num(sf.gross_area_sqm)}m2"`,
      `QRCODE ${Math.max(24, wDots - 140)},190,L,4,A,0,"${tsplEsc(sf.sf_code)}"`,
      `TEXT 24,210,"2",0,1,1,"STATUS: ${tsplEsc(String(sf.status || '').toUpperCase())}"`,
      `TEXT 24,242,"1",0,1,1,"${tsplEsc(new Date().toISOString().slice(0, 10))}"`,
      'PRINT 1,1',
      '',
    ].join('\r\n');

    const fallbackHtml = `<div class="lbl"><h3>SEMI-FINISHED JBR</h3><div class="code">${sf.sf_code}</div><p><b>Source Job:</b> ${sf.source_job_no || 'Stock'}</p><p><b>Spec:</b> ${sf.size_label} • ${sf.material}</p><p><b>Width:</b> ${sf.actual_jbr_width_mm} mm | <b>Die-Cut:</b> ${sf.die_cut_length_mm} mm/punch</p><p><b>Punches:</b> ${sf.punching_count} | <b>Web:</b> ${sf.web_length_m} m (${sf.gross_area_sqm} m²)</p><p><b>Status:</b> ${String(sf.status || '').toUpperCase()}</p></div>`;

    return printTsplRawOrFallback({
      tsplCommands: tspl,
      fallbackHtml,
      title: `Semi-JBR ${sf.sf_code}`,
    });
  }

  function printPackageLabel(pkg, job) {
    const cfg = JSON.parse(localStorage.getItem('spgs_desktop_printers_v1') || '{}');
    const w = Number(cfg.labelWidthMm) || 75;
    const h = Number(cfg.labelHeightMm) || 50;
    const g = cfg.labelGapMm !== undefined ? Number(cfg.labelGapMm) : 2;
    const wDots = Math.round(w * 8);
    const hDots = Math.round(h * 8);
    const typeLbl = String(pkg.package_type || 'box').toUpperCase();

    const tspl = [
      `SIZE ${w} mm, ${h} mm`,
      `GAP ${g} mm, 0 mm`,
      'DIRECTION 1',
      'DENSITY 10',
      'SPEED 4',
      'CLS',
      `BOX 10,10,${Math.max(120, wDots - 10)},${Math.max(100, hDots - 10)},3`,
      `TEXT 24,22,"3",0,1,1,"${typeLbl} ${tsplEsc(pkg.package_code)}"`,
      `BAR 20,56,${Math.max(80, wDots - 40)},2`,
      `TEXT 24,68,"2",0,1,1,"JOB: ${tsplEsc(pkg.job_no)}"`,
      `TEXT 24,98,"2",0,1,1,"${tsplEsc(job?.size_label || '')} ${tsplEsc(job?.material || '')}"`,
      `TEXT 24,128,"2",0,1,1,"${tsplEsc(job?.layout || '')} | ${num(pkg.pcs_per_roll)} PCS/ROLL | ${num(job?.core_size_inch || 1)}in"`,
      `TEXT 24,162,"3",0,1,1,"QTY: ${num(pkg.rolls_qty)} ROLLS"`,
      `QRCODE ${Math.max(24, wDots - 140)},196,L,4,A,0,"${tsplEsc(pkg.package_code)}"`,
      `TEXT 24,218,"1",0,1,1,"PACKED BY: ${tsplEsc(pkg.packed_by)}"`,
      `TEXT 24,244,"1",0,1,1,"DATE: ${tsplEsc(new Date().toISOString().slice(0, 10))}"`,
      'PRINT 1,1',
      '',
    ].join('\r\n');

    const fallbackHtml = `<div class="lbl"><h3>FACTORY ${typeLbl} LABEL</h3><div class="code">${pkg.package_code}</div><p><b>Job:</b> ${pkg.job_no}</p><p><b>Spec:</b> ${job?.size_label || ''} • ${job?.material || ''} • ${job?.layout || ''}</p><p><b>Pcs/Roll:</b> ${pkg.pcs_per_roll} • <b>Core:</b> ${job?.core_size_inch || 1}"</p><p style="font-size:15px"><b>QTY: ${pkg.rolls_qty} ROLLS</b></p><p><b>Packed By:</b> ${pkg.packed_by}</p></div>`;

    return printTsplRawOrFallback({
      tsplCommands: tspl,
      fallbackHtml,
      title: `Package ${pkg.package_code}`,
    });
  }

  function printRollDescriptionLabel(job, copies = 1) {
    const cfg = JSON.parse(localStorage.getItem('spgs_desktop_printers_v1') || '{}');
    const w = Number(cfg.labelWidthMm) || 75;
    const h = Number(cfg.labelHeightMm) || 50;
    const g = cfg.labelGapMm !== undefined ? Number(cfg.labelGapMm) : 2;
    const wDots = Math.round(w * 8);
    const hDots = Math.round(h * 8);
    const c = Math.max(1, Math.min(500, Math.floor(num(copies, 1))));

    const tspl = [
      `SIZE ${w} mm, ${h} mm`,
      `GAP ${g} mm, 0 mm`,
      'DIRECTION 1',
      'DENSITY 10',
      'SPEED 4',
      'CLS',
      `BOX 10,10,${Math.max(120, wDots - 10)},${Math.max(100, hDots - 10)},3`,
      'TEXT 24,22,"3",0,1,1,"SOFTCREATION LABELS"',
      `BAR 20,56,${Math.max(80, wDots - 40)},2`,
      `TEXT 24,72,"3",0,1,1,"${tsplEsc(job.size_label)}"`,
      `TEXT 24,112,"2",0,1,1,"MATERIAL: ${tsplEsc(job.material)}"`,
      `TEXT 24,144,"2",0,1,1,"LAYOUT: ${tsplEsc(job.layout)} | CORE: ${num(job.core_size_inch || 1)} INCH"`,
      `TEXT 24,176,"3",0,1,1,"${num(job.pcs_per_roll)} PCS / ROLL"`,
      `TEXT 24,224,"1",0,1,1,"JOB: ${tsplEsc(job.job_no)} | ${tsplEsc(new Date().toISOString().slice(0, 10))}"`,
      `PRINT ${c},1`,
      '',
    ].join('\r\n');

    const fallbackHtml = `<div class="lbl"><h3>SOFTCREATION LABELS</h3><p style="font-size:15px"><b>${job.size_label}</b></p><p><b>Material:</b> ${job.material}</p><p><b>Layout:</b> ${job.layout} • <b>Core:</b> ${job.core_size_inch || 1}"</p><p style="font-size:14px"><b>${job.pcs_per_roll} PCS / ROLL</b></p><p><b>Job:</b> ${job.job_no} (${c} copy/copies)</p></div>`;

    return printTsplRawOrFallback({
      tsplCommands: tspl,
      fallbackHtml,
      title: `Roll Label ${job.job_no}`,
    });
  }

  /* -------------------------------------------------------------------------
   * 8. Immutable Dispatch Receipt PDF & GRN PDF
   * ------------------------------------------------------------------------- */
  async function downloadDispatchReceiptPdf(dispatchId) {
    const dsp = stateV2.dispatches.find((d) => d.id === dispatchId);
    if (!dsp) return;
    const job = stateV2.jobs.find((j) => j.id === dsp.job_id);
    const okC = await window.loadScript?.(
      'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
      () => window.html2canvas
    );
    const okP = await window.loadScript?.(
      'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
      () => window.jspdf
    );
    if (!okC || !okP) {
      if (typeof window.toast === 'function') window.toast('PDF libraries unavailable.');
      return;
    }

    const el = document.createElement('div');
    el.style.cssText =
      'position:fixed;left:-9999px;top:0;width:794px;background:#fff;color:#0f172a;padding:42px;box-sizing:border-box;font-family:Arial,sans-serif;';
    el.innerHTML = `
      <div style="border-left:6px solid #087f83;padding-left:14px;display:flex;justify-content:space-between;align-items:center">
        <div>
          <h1 style="margin:0;color:#087f83;font-size:24px">FACTORY DISPATCH RECEIPT</h1>
          <div style="font-size:13px;color:#475569">SoftCreation (Pvt) Ltd. • Partial Dispatch #${dsp.dispatch_seq}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:18px;font-weight:900">${dsp.dispatch_no}</div>
          <div style="font-size:12px;color:#475569">${new Date(dsp.dispatched_at || dsp.created_at).toLocaleString()}</div>
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-top:22px;font-size:13px">
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700;width:22%">Parent Job No</td><td style="padding:8px;border:1px solid #cbd5e1;font-weight:800">${dsp.job_no}</td><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700;width:22%">Dispatched Qty</td><td style="padding:8px;border:1px solid #cbd5e1;font-weight:900;color:#087f83">${dsp.dispatched_rolls} Rolls</td></tr>
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Item Spec</td><td colspan="3" style="padding:8px;border:1px solid #cbd5e1">${job ? `${job.description} • ${job.size_label} • ${job.material} • ${job.layout} • ${job.pcs_per_roll} pcs/roll • ${job.core_size_inch}" core` : dsp.job_no}</td></tr>
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Packages</td><td colspan="3" style="padding:8px;border:1px solid #cbd5e1">${(dsp.package_codes || []).join(', ') || '—'}</td></tr>
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Receiver</td><td style="padding:8px;border:1px solid #cbd5e1">${dsp.receiver_name} ${dsp.receiver_phone ? `(${dsp.receiver_phone})` : ''}</td><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Vehicle / Driver</td><td style="padding:8px;border:1px solid #cbd5e1">${[dsp.vehicle_no, dsp.driver_name, dsp.courier_name].filter(Boolean).join(' • ') || '—'}</td></tr>
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Dispatched By</td><td style="padding:8px;border:1px solid #cbd5e1">${dsp.dispatched_by}</td><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Notes</td><td style="padding:8px;border:1px solid #cbd5e1">${dsp.notes || '—'}</td></tr>
      </table>
      <div style="margin-top:26px;display:flex;justify-content:space-between;align-items:flex-end;gap:20px">
        <div style="flex:1;border:1px solid #cbd5e1;border-radius:10px;padding:12px">
          <div style="font-size:11px;font-weight:700;color:#475569;margin-bottom:6px">RECEIVER ELECTRONIC SIGNATURE</div>
          ${dsp.signature_data_url ? `<img src="${dsp.signature_data_url}" style="max-height:110px;max-width:100%;display:block" />` : '<div style="height:80px"></div>'}
          <div style="font-size:11px;color:#64748b;margin-top:6px">Signed: ${dsp.signed_at ? new Date(dsp.signed_at).toLocaleString() : '—'}</div>
        </div>
        <div style="flex:1;border:1px solid #cbd5e1;border-radius:10px;padding:12px;background:#f0fdfa">
          <div style="font-size:11px;font-weight:700;color:#0f766e">HEAD OFFICE GRN STATUS</div>
          <div style="font-size:16px;font-weight:900;margin-top:6px;color:#0f172a">${String(dsp.grn_status || 'pending').toUpperCase()}</div>
          <div style="font-size:11px;color:#475569;margin-top:6px">Parent Job Target: ${job?.target_qty ?? '—'} • Cumulative Dispatched: ${job?.dispatched_rolls ?? dsp.dispatched_rolls} Rolls</div>
        </div>
      </div>`;
    document.body.appendChild(el);
    try {
      const canvas = await window.html2canvas(el, { scale: 2, backgroundColor: '#fff', useCORS: true });
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
      const imgH = (canvas.height * 190) / canvas.width;
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 10, 10, 190, Math.min(275, imgH));
      pdf.save(`${dsp.dispatch_no.replaceAll('/', '-')}.pdf`);
    } finally {
      el.remove();
    }
  }

  async function downloadFactoryGrnPdf(grnId) {
    const grn = stateV2.grns.find((g) => g.id === grnId);
    if (!grn) return;
    const job = stateV2.jobs.find((j) => j.id === grn.job_id);
    const okC = await window.loadScript?.(
      'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
      () => window.html2canvas
    );
    const okP = await window.loadScript?.(
      'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
      () => window.jspdf
    );
    if (!okC || !okP) return;

    const el = document.createElement('div');
    el.style.cssText =
      'position:fixed;left:-9999px;top:0;width:794px;background:#fff;color:#0f172a;padding:42px;box-sizing:border-box;font-family:Arial,sans-serif;';
    el.innerHTML = `
      <div style="border-left:6px solid #087f83;padding-left:14px;display:flex;justify-content:space-between;align-items:center">
        <div>
          <h1 style="margin:0;color:#087f83;font-size:24px">GOODS RECEIVED NOTE (GRN)</h1>
          <div style="font-size:13px;color:#475569">SoftCreation (Pvt) Ltd. • Head Office Physical Receipt</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:18px;font-weight:900">${grn.grn_no}</div>
          <div style="font-size:12px;color:#475569">${new Date(grn.received_at || grn.created_at).toLocaleString()}</div>
        </div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-top:22px;font-size:13px">
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700;width:24%">Parent Job No</td><td style="padding:8px;border:1px solid #cbd5e1;font-weight:800">${grn.job_no}</td><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700;width:24%">Dispatch Ref</td><td style="padding:8px;border:1px solid #cbd5e1;font-weight:800">${grn.dispatch_no}</td></tr>
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Item Spec</td><td colspan="3" style="padding:8px;border:1px solid #cbd5e1">${job ? `${job.description} • ${job.size_label} • ${job.material} • ${job.layout} • ${job.pcs_per_roll} pcs/roll` : grn.job_no}</td></tr>
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Dispatched Qty</td><td style="padding:8px;border:1px solid #cbd5e1">${grn.dispatched_rolls} Rolls</td><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Physical Received</td><td style="padding:8px;border:1px solid #cbd5e1;font-weight:900;color:#087f83">${grn.received_rolls} Rolls</td></tr>
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Variance</td><td style="padding:8px;border:1px solid #cbd5e1;font-weight:900;color:${num(grn.variance_rolls) === 0 ? '#166534' : '#b91c1c'}">${grn.variance_rolls} Rolls</td><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Variance Reason</td><td style="padding:8px;border:1px solid #cbd5e1">${grn.variance_reason || 'No variance'}</td></tr>
        <tr><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Counted By</td><td style="padding:8px;border:1px solid #cbd5e1">${grn.counted_by}</td><td style="padding:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:700">Received From</td><td style="padding:8px;border:1px solid #cbd5e1">${grn.received_from || '—'}</td></tr>
      </table>`;
    document.body.appendChild(el);
    try {
      const canvas = await window.html2canvas(el, { scale: 2, backgroundColor: '#fff', useCORS: true });
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
      const imgH = (canvas.height * 190) / canvas.width;
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 10, 10, 190, Math.min(275, imgH));
      pdf.save(`${grn.grn_no.replaceAll('/', '-')}.pdf`);
    } finally {
      el.remove();
    }
  }

  // Expose public API
  window.SpgsFactoryV2 = {
    state: stateV2,
    syncAll,
    recalcJobTotals,
    createFactoryJob,
    startFlatbedJbr,
    finishFlatbedJbr,
    reserveSemiJbr,
    releaseSemiJbr,
    startSlitterRun,
    finishSlitterRun,
    recordPackingCount,
    createPackage,
    createPartialDispatch,
    markTotalJobDone,
    recordPartialGrn,
    printSemiJbrLabel,
    printPackageLabel,
    printRollDescriptionLabel,
    downloadDispatchReceiptPdf,
    downloadFactoryGrnPdf,
    parseSizeMm,
    parseUpCount,
    buildDieKey,
    calcRollLengthM,
    calcLanesAcross,
    calcEstimatedRolls,
    canSeeCustomerDemand,
    hasFactoryPerm,
    canAccessFactoryV2,
  };
})();
