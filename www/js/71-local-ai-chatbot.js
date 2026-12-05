/* SoftCreation SPGS Local AI Chatbot (RouteX LM Studio + Cloudflare Tunnel Sync) */
(function () {
  'use strict';

  const ROUTEX_SUPA_URL = 'https://pazppuiclbnfuzjkrmwg.supabase.co';
  const ROUTEX_AI_REST =
    ROUTEX_SUPA_URL + '/rest/v1/routex_ai_config?id=eq.default&select=base_url,model';
  const ROUTEX_AI_ANON =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBhenBwdWljbGJuZnV6amtybXdnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjYzNzU1MDQsImV4cCI6MjA4MTk1MTUwNH0.Zv7vzFsUgPgdyq6OAmI8ilrpZIiButjwZzw5fGC9bso';
  const ROUTEX_AUTH_EMAIL = 'soffice@gmail.com';
  const ROUTEX_AUTH_PASS = '22222222';
  const ROUTEX_TOKEN_KEY = 'spgs_routex_translanka_token_v1';
  const DEFAULT_BASE_URL = 'https://cow-exploration-pubs-rich.trycloudflare.com';
  const LOCAL_FALLBACK_URLS = ['http://127.0.0.1:5555', 'http://127.0.0.1:1234', 'http://127.0.0.1:8080'];
  const DEFAULT_MODEL = 'auto';
  const KEY_URL = 'spgs_ai_base_url';
  const KEY_MODEL = 'spgs_ai_model';

  const QUICK_PROMPTS = [
    'Summarize pending quotation requests',
    'Show recent sales orders & outstanding totals',
    'What production jobs are currently active?',
    'Summarize today’s quotations and PIs'
  ];

  let drawerOpen = false;
  let settingsOpen = false;
  let serverOnline = null;
  let detectedModel = '';
  let availableModels = [];
  let messages = [];
  let sending = false;
  let lastError = '';

  const escH = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function loadCfg() {
    try {
      const baseUrl = (localStorage.getItem(KEY_URL) || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
      const model = (localStorage.getItem(KEY_MODEL) || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
      return { baseUrl, model };
    } catch (_) {
      return { baseUrl: DEFAULT_BASE_URL, model: DEFAULT_MODEL };
    }
  }

  function saveCfg(cfg) {
    const cleaned = {
      baseUrl: (String(cfg.baseUrl || '').trim() || DEFAULT_BASE_URL).replace(/\/+$/, ''),
      model: String(cfg.model || '').trim() || DEFAULT_MODEL
    };
    try {
      localStorage.setItem(KEY_URL, cleaned.baseUrl);
      localStorage.setItem(KEY_MODEL, cleaned.model);
    } catch (_) {}
    return cleaned;
  }

  let cachedRouteXToken = null;

  async function getRouteXToken(forceRefresh = false) {
    if (!forceRefresh && cachedRouteXToken && cachedRouteXToken.expiresAt > Date.now() + 60000) {
      return cachedRouteXToken.token;
    }
    if (!forceRefresh) {
      try {
        const raw = localStorage.getItem(ROUTEX_TOKEN_KEY);
        if (raw) {
          const p = JSON.parse(raw);
          if (p && p.token && p.expiresAt > Date.now() + 60000) {
            cachedRouteXToken = p;
            return p.token;
          }
        }
      } catch (_) {}
    }
    try {
      const resp = await fetch(`${ROUTEX_SUPA_URL}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: { apikey: ROUTEX_AI_ANON, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: ROUTEX_AUTH_EMAIL, password: ROUTEX_AUTH_PASS })
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data && data.access_token) {
        const entry = {
          token: data.access_token,
          expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000
        };
        cachedRouteXToken = entry;
        try { localStorage.setItem(ROUTEX_TOKEN_KEY, JSON.stringify(entry)); } catch (_) {}
        return entry.token;
      }
    } catch (_) {}
    return null;
  }

  async function fetchRemoteCfg() {
    try {
      let token = await getRouteXToken(false);
      let r = await fetch(ROUTEX_AI_REST, {
        headers: { apikey: ROUTEX_AI_ANON, Authorization: 'Bearer ' + (token || ROUTEX_AI_ANON) }
      });
      if (r.status === 401) {
        token = await getRouteXToken(true);
        if (token) {
          r = await fetch(ROUTEX_AI_REST, {
            headers: { apikey: ROUTEX_AI_ANON, Authorization: 'Bearer ' + token }
          });
        }
      }
      if (!r.ok) return null;
      const rows = await r.json();
      const row = Array.isArray(rows) ? rows[0] : null;
      if (row && row.base_url) {
        return saveCfg({ baseUrl: row.base_url, model: row.model || DEFAULT_MODEL });
      }
    } catch (_) {}
    return null;
  }

  function pickChatModel(models, pref) {
    const chat = (models || []).filter((m) => !/embed|bge-|e5-|nomic-embed/i.test(m));
    const pool = chat.length ? chat : models || [];
    if (!pool.length) return '';
    const p = String(pref || '').trim();
    if (p && p.toLowerCase() !== 'auto') {
      const exact = pool.find((m) => m === p);
      if (exact) return exact;
    }
    return pool[0];
  }

  async function checkHealth(baseUrl) {
    const clean = String(baseUrl || '').replace(/\/+$/, '');
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(`${clean}/v1/models`, { signal: ctrl.signal });
      clearTimeout(t);
      if (!r.ok) return { online: false, models: [], activeModel: '', error: `HTTP ${r.status}` };
      const j = await r.json().catch(() => ({}));
      const models = Array.isArray(j.data) ? j.data.map((x) => String(x?.id || '').trim()).filter(Boolean) : [];
      return { online: true, models, activeModel: pickChatModel(models, 'auto') };
    } catch (e) {
      return { online: false, models: [], activeModel: '', error: e?.message || 'Unreachable' };
    }
  }

  function buildSpgsLiveContext() {
    const st = window.state || {};
    const u = window.currentUser || {};
    const todayStr = new Date().toISOString().slice(0, 10);
    const docs = Array.isArray(st.docs) ? st.docs : [];
    const todayDocs = docs.filter((d) => String(d?.date || '').startsWith(todayStr));
    const quotes = docs.filter((d) => d?.type === 'Q');
    const pis = docs.filter((d) => d?.type === 'PI');
    const reqs = Array.isArray(st.quoteRequests) ? st.quoteRequests : [];
    const pendingReqs = reqs.filter((r) => String(r?.status || 'Pending') === 'Pending');
    const orders = Array.isArray(st.salesOrders) ? st.salesOrders : [];
    const activeOrders = orders.filter((o) => o && o.status !== 'Cancelled' && !o.cancelledAt);
    const prods = Array.isArray(st.productionRequests) ? st.productionRequests : [];
    const activeProds = prods.filter((p) => p && !['Received', 'GRN Closed', 'Cancelled'].includes(p.status));
    const grns = Array.isArray(st.grns) ? st.grns : [];
    const fmt = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    return [
      `Date: ${todayStr}`,
      `User: ${u.display || u.username || 'Guest'} (Role: ${u.role || 'user'})`,
      `Totals: ${quotes.length} Quotations, ${pis.length} Pro Forma Invoices, ${activeOrders.length} active Sales Orders, ${activeProds.length} active Production Jobs, ${grns.length} GRNs.`,
      `Today (${todayStr}): ${todayDocs.length} documents created.`,
      '',
      `PENDING QUOTATION REQUESTS (${pendingReqs.length}):`,
      ...(pendingReqs.length
        ? pendingReqs.slice(0, 10).map(
            (r) =>
              `- ${r.requestNo || r.id} | ${r.customer?.name || r.customerName || '-'} | By: ${r.requesterName || r.requester || '-'} | ${(r.lines || []).length} items | LKR ${fmt(r.total || 0)}`
          )
        : ['- None']),
      '',
      `RECENT SALES ORDERS (${activeOrders.length} active):`,
      ...(activeOrders.length
        ? activeOrders.slice(0, 10).map((o) => {
            const grand = Number(o.total || 0) + Number(o.courierCharge || 0);
            const paid = Number(o.paidAmount || 0);
            const due = Math.max(0, grand - paid);
            return `- ${o.soNo} | ${o.customerName || '-'} | Total LKR ${fmt(grand)} | Paid LKR ${fmt(paid)} | Due LKR ${fmt(due)} | Status: ${o.erpStatus || o.status || '-'}`;
          })
        : ['- None']),
      '',
      `ACTIVE PRODUCTION JOBS (${activeProds.length}):`,
      ...(activeProds.length
        ? activeProds.slice(0, 10).map((p) => `- ${p.orderNo} | ${p.customerName || '-'} | ${p.size || ''} ${p.material || ''} | Status: ${p.status || '-'}`)
        : ['- None'])
    ].join('\n');
  }

  function stripThink(raw) {
    return String(raw || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .replace(/<think>[\s\S]*$/gi, '')
      .trim();
  }

  function updateStatusDot() {
    const dot = document.getElementById('spgsAiStatusDot');
    if (dot) {
      dot.style.background = serverOnline === false ? '#94a3b8' : '#10b981';
    }
  }

  function ensureStylesAndDrawer() {
    if (!document.getElementById('spgsAiChatStyles')) {
      const style = document.createElement('style');
      style.id = 'spgsAiChatStyles';
      style.textContent = `
        @keyframes spgsAiFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
        @keyframes spgsAiBlink{0%,45%,53%,100%{transform:scaleY(1)}49%{transform:scaleY(0.15)}}
        .spgs-ai-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:12px;border:1px solid rgba(7,156,159,.28);background:rgba(7,156,159,.09);color:#079C9F;cursor:pointer;transition:all .18s ease;flex-shrink:0}
        .spgs-ai-btn:hover{background:rgba(7,156,159,.18);transform:translateY(-1px)}
        .spgs-ai-btn svg{animation:spgsAiFloat 2.6s ease-in-out infinite}
        .spgs-ai-eye{transform-origin:center;transform-box:fill-box;animation:spgsAiBlink 4.2s infinite}
        .spgs-ai-dot{position:absolute;top:5px;right:5px;width:8px;height:8px;border-radius:999px;background:#10b981;box-shadow:0 0 0 2px #fff}
        body.dark .spgs-ai-dot{box-shadow:0 0 0 2px #0f172a}
        #spgsAiBackdrop{position:fixed;inset:0;background:rgba(0,0,0,.48);backdrop-filter:blur(2px);z-index:1490;display:none}
        #spgsAiBackdrop.show{display:flex;justify-content:flex-end;align-items:stretch}
        #spgsAiDrawer{width:min(430px,100vw);height:100dvh;background:#fff;color:#0f172a;display:flex;flex-direction:column;box-shadow:-12px 0 36px rgba(0,0,0,.22);overflow:hidden}
        body.dark #spgsAiDrawer{background:#111c18;color:#f1f5f9}
        .spgs-ai-head{padding:14px 16px;background:linear-gradient(135deg,#079C9F,#05787B);color:#fff;display:flex;align-items:center;justify-content:space-between;gap:10px}
        .spgs-ai-msgs{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px}
        .spgs-ai-bubble{max-width:86%;padding:10px 13px;border-radius:14px;font-size:13px;line-height:1.48;white-space:pre-wrap;word-break:break-word}
        .spgs-ai-bubble.user{align-self:flex-end;background:#079C9F;color:#fff;border-bottom-right-radius:4px}
        .spgs-ai-bubble.assistant{align-self:flex-start;background:#f1f7f5;color:#0f172a;border:1px solid #d7ebe5;border-bottom-left-radius:4px}
        body.dark .spgs-ai-bubble.assistant{background:#192923;color:#e2e8f0;border-color:#264037}
        .spgs-ai-prompts{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
        .spgs-ai-prompt{border:1px solid #bfe3dc;background:#f0fdfa;color:#0f766e;border-radius:999px;padding:6px 11px;font-size:11.5px;font-weight:700;cursor:pointer;text-align:left}
        body.dark .spgs-ai-prompt{background:#162923;border-color:#2a4f44;color:#5eead4}
        .spgs-ai-foot{padding:10px 12px;border-top:1px solid #e2e8f0;display:flex;gap:8px;align-items:center;background:#fafdfb}
        body.dark .spgs-ai-foot{border-color:#233831;background:#0e1714}
        .spgs-ai-input{flex:1;border:1px solid #cbd5e1;border-radius:12px;padding:10px 12px;font-size:13px;background:#fff;color:#0f172a}
        body.dark .spgs-ai-input{background:#182520;border-color:#2a4038;color:#f1f5f9}
        .spgs-ai-cfg{padding:12px 14px;background:#f8fafc;border-bottom:1px solid #e2e8f0;display:flex;flex-direction:column;gap:8px;font-size:12px}
        body.dark .spgs-ai-cfg{background:#15221e;border-color:#243a33}
      `;
      document.head.appendChild(style);
    }

    if (!document.getElementById('spgsAiBackdrop')) {
      const wrap = document.createElement('div');
      wrap.id = 'spgsAiBackdrop';
      wrap.innerHTML = `<div id="spgsAiDrawer" role="dialog" aria-modal="true" aria-label="SPGS Local AI Assistant"></div>`;
      wrap.addEventListener('click', (e) => {
        if (e.target === wrap) closeSpgsAiDrawer();
      });
      document.body.appendChild(wrap);
    }
  }

  function renderDrawer() {
    ensureStylesAndDrawer();
    const drawer = document.getElementById('spgsAiDrawer');
    if (!drawer) return;
    const isAdmin = window.currentUser?.role === 'admin';
    const cfg = loadCfg();

    drawer.innerHTML = `
      <div class="spgs-ai-head">
        <div style="min-width:0">
          <div style="display:flex;align-items:center;gap:7px">
            <b style="font-size:15px">SoftCreation AI</b>
            <span style="font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;background:${serverOnline ? 'rgba(16,185,129,.25)' : 'rgba(255,255,255,.2)'}">${serverOnline === true ? 'ONLINE' : serverOnline === false ? 'OFFLINE' : 'CHECKING...'}</span>
          </div>
          <div style="font-size:11px;opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${detectedModel ? escH(detectedModel) : 'Local LM Studio Assistant'}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px">
          ${isAdmin ? `<button type="button" class="btn ghost sm" style="color:#fff;border-color:rgba(255,255,255,.35)" id="spgsAiGearBtn" title="AI Server Settings">⚙</button>` : ''}
          ${messages.length ? `<button type="button" class="btn ghost sm" style="color:#fff;border-color:rgba(255,255,255,.35)" id="spgsAiClearBtn" title="Clear chat">Clear</button>` : ''}
          <button type="button" class="closex" style="color:#fff;background:rgba(255,255,255,.18)" id="spgsAiCloseBtn">×</button>
        </div>
      </div>

      ${isAdmin && settingsOpen ? `
        <div class="spgs-ai-cfg">
          <label style="font-weight:700">AI Server / Cloudflare Tunnel URL
            <input id="spgsAiUrlInp" class="spgs-ai-input" style="width:100%;margin-top:4px" value="${escH(cfg.baseUrl)}" placeholder="https://....trycloudflare.com">
          </label>
          <label style="font-weight:700">Model ID (use "auto" for active LM Studio model)
            <input id="spgsAiModelInp" class="spgs-ai-input" style="width:100%;margin-top:4px" value="${escH(cfg.model)}" placeholder="auto">
          </label>
          ${availableModels.length ? `<div class="small">Detected models: ${escH(availableModels.join(', '))}</div>` : ''}
          <div style="display:flex;justify-content:flex-end;gap:6px">
            <button type="button" class="btn ghost sm" id="spgsAiSyncBtn">Sync Tunnel</button>
            <button type="button" class="btn primary sm" id="spgsAiSaveCfgBtn">Save & Test</button>
          </div>
        </div>
      ` : ''}

      <div class="spgs-ai-msgs" id="spgsAiMsgs">
        ${messages.length === 0 ? `
          <div class="spgs-ai-bubble assistant">
            <b>Hi ${escH(window.currentUser?.display || 'there')}!</b> I'm your local SoftCreation SPGS AI assistant (English & Sinhala). Ask me about pending quotation requests, sales orders, production jobs, or general questions.
            <div class="spgs-ai-prompts">
              ${QUICK_PROMPTS.map((q) => `<button type="button" class="spgs-ai-prompt" data-q="${escH(q)}">${escH(q)}</button>`).join('')}
            </div>
          </div>
        ` : messages.map((m) => `<div class="spgs-ai-bubble ${m.role}">${escH(m.content)}</div>`).join('')}
        ${sending ? `<div class="spgs-ai-bubble assistant" style="opacity:.75">Thinking...</div>` : ''}
        ${lastError ? `<div style="padding:10px 12px;border-radius:10px;background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;font-size:12px">${escH(lastError)}</div>` : ''}
      </div>

      <form class="spgs-ai-foot" id="spgsAiForm">
        <input id="spgsAiText" class="spgs-ai-input" placeholder="Ask SPGS AI anything..." autocomplete="off" ${sending ? 'disabled' : ''}>
        <button type="submit" class="btn primary sm" style="padding:10px 14px" ${sending ? 'disabled' : ''}>Send</button>
      </form>
    `;

    document.getElementById('spgsAiCloseBtn')?.addEventListener('click', closeSpgsAiDrawer);
    document.getElementById('spgsAiGearBtn')?.addEventListener('click', () => {
      settingsOpen = !settingsOpen;
      renderDrawer();
    });
    document.getElementById('spgsAiClearBtn')?.addEventListener('click', () => {
      messages = [];
      lastError = '';
      renderDrawer();
    });
    document.getElementById('spgsAiSyncBtn')?.addEventListener('click', async () => {
      const remote = await fetchRemoteCfg();
      const target = remote || loadCfg();
      const h = await checkHealth(target.baseUrl);
      serverOnline = h.online;
      availableModels = h.models;
      detectedModel = h.activeModel;
      updateStatusDot();
      renderDrawer();
    });
    document.getElementById('spgsAiSaveCfgBtn')?.addEventListener('click', async () => {
      const saved = saveCfg({
        baseUrl: document.getElementById('spgsAiUrlInp')?.value || DEFAULT_BASE_URL,
        model: document.getElementById('spgsAiModelInp')?.value || DEFAULT_MODEL
      });
      settingsOpen = false;
      const h = await checkHealth(saved.baseUrl);
      serverOnline = h.online;
      availableModels = h.models;
      detectedModel = h.activeModel;
      updateStatusDot();
      renderDrawer();
    });
    drawer.querySelectorAll('.spgs-ai-prompt').forEach((btn) => {
      btn.addEventListener('click', () => sendMessage(btn.getAttribute('data-q') || ''));
    });
    document.getElementById('spgsAiForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('spgsAiText');
      const val = inp?.value || '';
      if (inp) inp.value = '';
      sendMessage(val);
    });
    const msgsEl = document.getElementById('spgsAiMsgs');
    if (msgsEl) msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  async function resolveBestServer(preferredUrl) {
    const candidates = [];
    const pushUnique = (u) => {
      const clean = String(u || '').trim().replace(/\/+$/, '');
      if (clean && !candidates.includes(clean)) candidates.push(clean);
    };
    const remote = await fetchRemoteCfg();
    if (remote?.baseUrl) pushUnique(remote.baseUrl);
    pushUnique(preferredUrl);
    LOCAL_FALLBACK_URLS.forEach(pushUnique);

    let lastErr = 'Unreachable';
    for (const url of candidates) {
      const h = await checkHealth(url);
      if (h.online) {
        return { baseUrl: url, health: h, cfg: { baseUrl: url, model: (remote || loadCfg()).model } };
      }
      lastErr = h.error || lastErr;
    }
    return { baseUrl: candidates[0] || DEFAULT_BASE_URL, health: { online: false, models: [], activeModel: '', error: lastErr }, cfg: loadCfg() };
  }

  async function sendMessage(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed || sending) return;
    messages.push({ role: 'user', content: trimmed });
    lastError = '';
    sending = true;
    renderDrawer();

    try {
      const resolved = await resolveBestServer(loadCfg().baseUrl);
      const cfg = resolved.cfg;
      const h = resolved.health;
      serverOnline = h.online;
      availableModels = h.models;
      updateStatusDot();
      if (!h.online) throw new Error(h.error || 'Local AI server is offline');

      const model = pickChatModel(h.models, cfg.model) || (cfg.model !== 'auto' ? cfg.model : '');
      if (!model) throw new Error('LM Studio is online, but no chat model is loaded.');
      detectedModel = model;

      const sysPrompt = [
        'You are SoftCreation SPGS AI, the built-in local assistant for SoftCreation Business Operations System.',
        'Answer concisely and accurately in English or Sinhala matching the user.',
        'Use ONLY the live SPGS snapshot below for numbers. Never invent figures.',
        '',
        '=== LIVE SPGS DATA SNAPSHOT ===',
        buildSpgsLiveContext()
      ].join('\n');

      const resp = await fetch(`${cfg.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: sysPrompt }, ...messages.slice(-10)],
          temperature: 0.3,
          max_tokens: 1024,
          stream: false
        })
      });
      if (!resp.ok) throw new Error(`LM Studio HTTP ${resp.status}`);
      const data = await resp.json();
      const reply = stripThink(data?.choices?.[0]?.message?.content || '');
      messages.push({ role: 'assistant', content: reply || 'Empty response received from local AI.' });
    } catch (err) {
      serverOnline = false;
      updateStatusDot();
      const isAdmin = window.currentUser?.role === 'admin';
      lastError = isAdmin
        ? `${err?.message || 'Connection failed'} — Check LM Studio (port 5555) / Cloudflare Tunnel or Settings (⚙).`
        : 'Local AI assistant is temporarily offline. Please try again shortly.';
    } finally {
      sending = false;
      renderDrawer();
    }
  }

  window.openSpgsAiDrawer = async function () {
    ensureStylesAndDrawer();
    drawerOpen = true;
    document.getElementById('spgsAiBackdrop')?.classList.add('show');
    renderDrawer();
    const resolved = await resolveBestServer(loadCfg().baseUrl);
    const h = resolved.health;
    serverOnline = h.online;
    availableModels = h.models;
    detectedModel = h.activeModel;
    if (h.online && resolved.baseUrl) saveCfg({ baseUrl: resolved.baseUrl, model: loadCfg().model });
    updateStatusDot();
    if (drawerOpen) renderDrawer();
  };

  function closeSpgsAiDrawer() {
    drawerOpen = false;
    document.getElementById('spgsAiBackdrop')?.classList.remove('show');
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawerOpen) closeSpgsAiDrawer();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureStylesAndDrawer, { once: true });
  } else {
    ensureStylesAndDrawer();
  }
})();
