/* SoftCreation SPGS v1.1.31 — Android Performance, Login Stability & Native In-App APK Updater */
(function () {
  'use strict';

  const SPGS_APK_VERSION = '1.1.42';
  const SPGS_GITHUB_REPO = 'Neth8/SoftCreation_Price_Group_Selector';
  const isCapacitorNative = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  const isDesktopElectron = !!(window.SpgsDesktopUpdater && typeof window.SpgsDesktopUpdater.downloadAndInstall === 'function');
  const isAndroid = isCapacitorNative || /Android/i.test(navigator.userAgent || '');

  if (isAndroid) {
    document.documentElement.classList.add('spgs-android-app');
  }

  /* -------------------------------------------------------------------------
   * 1. localStorage 5MB Quota Guard + IndexedDB Async Mirror (Fixes Android login/save bugs)
   * ------------------------------------------------------------------------- */
  let idbPromise = null;
  function getIdb() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open('spgs_idb_cache_v1', 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    return idbPromise;
  }

  function idbSet(key, val) {
    getIdb().then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(val, key);
      } catch (_) {}
    });
  }

  try {
    const origSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      try {
        return origSetItem.call(this, k, v);
      } catch (err) {
        if (this === window.localStorage && (err?.name === 'QuotaExceededError' || err?.code === 22)) {
          // Persist full value safely to IndexedDB and store a lean copy in localStorage
          idbSet(String(k), String(v));
          try {
            const stripped = String(v).replace(/data:[^"']{4000,}/g, '');
            return origSetItem.call(this, k, stripped);
          } catch (_) {
            console.warn('[SPGS Android] localStorage quota exceeded; mirrored safely to IndexedDB for key:', k);
            return;
          }
        }
        throw err;
      }
    };
  } catch (_) {}

  /* -------------------------------------------------------------------------
   * 2. Hardened Login UX (Instant feedback, prevents double-tap freezes on Android)
   * ------------------------------------------------------------------------- */
  function patchLoginUx() {
    const passInput = document.getElementById('loginPass');
    if (passInput && !passInput.dataset.spgsEnterBound) {
      passInput.dataset.spgsEnterBound = '1';
      passInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && typeof window.loginUser === 'function') {
          e.preventDefault();
          window.loginUser();
        }
      });
    }

    if (typeof window.loginUser === 'function' && !window.loginUser.__spgsHardened) {
      const origLogin = window.loginUser;
      let loggingIn = false;
      const wrappedLogin = async function () {
        if (loggingIn) return;
        loggingIn = true;
        const btn = document.querySelector('#loginScreen .actions .btn.primary');
        const prevText = btn ? btn.textContent : 'Login';
        if (btn) {
          btn.disabled = true;
          btn.textContent = 'Signing in...';
        }
        try {
          return await Promise.resolve(origLogin.apply(this, arguments));
        } catch (err) {
          console.error('[SPGS Login] Error:', err);
          const errEl = document.getElementById('loginError');
          if (errEl) errEl.textContent = 'Login failed: ' + (err?.message || err);
        } finally {
          loggingIn = false;
          if (btn) {
            btn.disabled = false;
            btn.textContent = prevText || 'Login';
          }
        }
      };
      wrappedLogin.__spgsHardened = true;
      window.loginUser = wrappedLogin;
    }
  }

  /* -------------------------------------------------------------------------
   * 3. Native Android In-App APK Updater (GitHub Releases -> Native FileProvider)
   * ------------------------------------------------------------------------- */
  function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('+')[0].split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('+')[0].split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va !== vb) return va > vb ? 1 : -1;
    }
    return 0;
  }

  async function fetchLatestSpgsRelease() {
    const res = await fetch(`https://api.github.com/repos/${SPGS_GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);
    const data = await res.json();
    const tag = String(data.tag_name || '').trim();
    const version = tag.replace(/^v/i, '');
    const notes = String(data.body || '').trim();
    const htmlUrl = String(data.html_url || `https://github.com/${SPGS_GITHUB_REPO}/releases`);
    const assets = Array.isArray(data.assets) ? data.assets : [];
    const apkAsset = assets.find((a) => String(a?.name || '').toLowerCase().endsWith('.apk'));
    const exeAsset = assets.find((a) => String(a?.name || '').toLowerCase().endsWith('.exe'));
    return {
      tag: tag || `v${SPGS_APK_VERSION}`,
      version: version || SPGS_APK_VERSION,
      notes,
      htmlUrl,
      apkUrl: apkAsset?.browser_download_url || '',
      apkName: apkAsset?.name || `SoftCreation-SPGS-${tag || 'latest'}.apk`,
      exeUrl: exeAsset?.browser_download_url || '',
      exeName: exeAsset?.name || `SoftCreation-SPGS-Setup-${tag || 'latest'}.exe`,
      hasUpdate: version ? compareSemver(version, SPGS_APK_VERSION) > 0 : false,
    };
  }

  window.spgsOpenAppUpdater = async function () {
    let modal = document.getElementById('spgsApkUpdaterModal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'spgsApkUpdaterModal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.58);z-index:999999;display:flex;align-items:center;justify-content:center;padding:16px;';
    modal.innerHTML = `
      <div style="background:#fff;color:#0f172a;border-radius:18px;max-width:420px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.3);overflow:hidden;font-family:inherit">
        <div style="background:linear-gradient(135deg,#087f83,#065f63);color:#fff;padding:15px 18px;display:flex;justify-content:space-between;align-items:center">
          <div>
            <div style="font-size:10px;font-weight:800;letter-spacing:1px;opacity:.85">${isDesktopElectron ? 'WINDOWS APP UPDATER' : 'ANDROID APP UPDATER'}</div>
            <div style="font-size:15px;font-weight:800">SoftCreation SPGS v${SPGS_APK_VERSION}</div>
          </div>
          <button id="spgsUpdClose" type="button" style="background:transparent;border:none;color:#fff;font-size:20px;cursor:pointer">✕</button>
        </div>
        <div id="spgsUpdBody" style="padding:18px;font-size:13px;line-height:1.5">
          Checking GitHub Releases for the latest SPGS ${isDesktopElectron ? 'Windows installer' : 'APK'}...
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector('#spgsUpdClose').onclick = () => modal.remove();

    const body = modal.querySelector('#spgsUpdBody');
    try {
      const info = await fetchLatestSpgsRelease();
      body.innerHTML = `
        <div style="padding:11px 12px;border-radius:12px;background:${info.hasUpdate ? '#e0f2fe' : '#dcfce7'};border:1px solid ${info.hasUpdate ? '#7dd3fc' : '#86efac'};margin-bottom:12px">
          <div style="font-weight:800;color:${info.hasUpdate ? '#0369a1' : '#166534'}">
            ${info.hasUpdate ? `New update available: ${info.tag}` : `You are up to date (v${SPGS_APK_VERSION})`}
          </div>
          <div style="font-size:12px;color:#475569;margin-top:2px">Installed: v${SPGS_APK_VERSION} • Latest: ${info.tag}</div>
        </div>
        ${info.notes ? `<div style="font-weight:700;font-size:12px;margin-bottom:4px">Release Notes:</div><div style="font-size:12px;color:#475569;max-height:130px;overflow:auto;white-space:pre-wrap;margin-bottom:12px">${info.notes.replace(/</g, '&lt;')}</div>` : ''}
        <div id="spgsUpdProgWrap" style="display:none;margin-bottom:12px">
          <div style="height:8px;background:#e2e8f0;border-radius:99px;overflow:hidden">
            <div id="spgsUpdProgBar" style="height:100%;width:0%;background:#087f83;transition:width .18s"></div>
          </div>
          <div id="spgsUpdProgText" style="font-size:11.5px;font-weight:700;color:#087f83;margin-top:5px">Starting download...</div>
        </div>
        <div id="spgsUpdErr" style="display:none;color:#dc2626;font-size:12px;font-weight:600;margin-bottom:10px"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button id="spgsUpdCancel" type="button" class="btn ghost sm">Close</button>
          <button id="spgsUpdInstall" type="button" class="btn primary sm" style="background:#087f83;color:#fff;padding:8px 14px;border-radius:10px;font-weight:800">
            ${info.hasUpdate ? 'Download & Install Update' : `Reinstall ${info.tag}`}
          </button>
        </div>`;

      body.querySelector('#spgsUpdCancel').onclick = () => modal.remove();
      const installBtn = body.querySelector('#spgsUpdInstall');
      installBtn.onclick = async () => {
        if (isDesktopElectron) {
          if (!info.exeUrl) {
            window.open(info.htmlUrl, '_blank');
            return;
          }
          const progWrap = body.querySelector('#spgsUpdProgWrap');
          const progBar = body.querySelector('#spgsUpdProgBar');
          const progText = body.querySelector('#spgsUpdProgText');
          const errBox = body.querySelector('#spgsUpdErr');
          progWrap.style.display = 'block';
          errBox.style.display = 'none';
          installBtn.disabled = true;
          installBtn.textContent = 'Downloading...';
          let unsub = null;
          try {
            unsub = window.SpgsDesktopUpdater.onProgress((ev) => {
              const pct = Number(ev?.percent || 0);
              progBar.style.width = `${pct}%`;
              progText.textContent = pct >= 100
                ? 'Download complete! Installing update and restarting...'
                : `Downloading... ${pct}% (${ev?.mbDone || '0'} / ${ev?.mbTotal || '?'} MB)`;
            });
            await window.SpgsDesktopUpdater.downloadAndInstall(info.exeUrl, info.exeName);
            progBar.style.width = '100%';
            progText.textContent = 'Installer started! SoftCreation SPGS will close and relaunch automatically.';
          } catch (e) {
            errBox.style.display = 'block';
            errBox.textContent = String(e?.message || e);
            installBtn.disabled = false;
            installBtn.textContent = 'Retry Update';
          } finally {
            try { unsub?.(); } catch (_) {}
          }
          return;
        }

        if (!info.apkUrl) {
          window.open(info.htmlUrl, '_blank');
          return;
        }
        const plugin = window.Capacitor?.Plugins?.SpgsUpdater;
        if (!plugin) {
          window.open(info.apkUrl, '_blank');
          return;
        }
        const progWrap = body.querySelector('#spgsUpdProgWrap');
        const progBar = body.querySelector('#spgsUpdProgBar');
        const progText = body.querySelector('#spgsUpdProgText');
        const errBox = body.querySelector('#spgsUpdErr');
        progWrap.style.display = 'block';
        errBox.style.display = 'none';
        installBtn.disabled = true;
        installBtn.textContent = 'Downloading...';

        let listener = null;
        try {
          if (typeof plugin.addListener === 'function') {
            listener = await plugin.addListener('downloadProgress', (ev) => {
              const pct = Number(ev?.percent || 0);
              progBar.style.width = `${pct}%`;
              progText.textContent = `Downloading... ${pct}% (${ev?.mbDone || '0'} / ${ev?.mbTotal || '?'} MB)`;
            });
          }
          const res = await plugin.downloadAndInstall({ url: info.apkUrl, fileName: info.apkName });
          if (res?.status === 'PERMISSION_REQUIRED') {
            progText.textContent = 'Enable "Allow from this source" for SoftCreation SPGS, then tap Download & Install again.';
            installBtn.disabled = false;
            installBtn.textContent = 'Install Update';
          } else {
            progBar.style.width = '100%';
            progText.textContent = 'Installer opened! Follow the Android prompt to finish updating.';
            installBtn.disabled = false;
            installBtn.textContent = 'Install Again';
          }
        } catch (e) {
          errBox.style.display = 'block';
          errBox.textContent = String(e?.message || e);
          installBtn.disabled = false;
          installBtn.textContent = 'Retry Update';
        } finally {
          try { listener?.remove?.(); } catch (_) {}
        }
      };
    } catch (e) {
      body.innerHTML = `<div style="color:#dc2626;font-weight:600;margin-bottom:12px">Could not check updates: ${String(e?.message || e)}</div>
        <div style="text-align:right"><button id="spgsUpdErrClose" class="btn ghost sm">Close</button></div>`;
      body.querySelector('#spgsUpdErrClose').onclick = () => modal.remove();
    }
  };

  function injectAndroidUpdateButton() {
    if (!isCapacitorNative && !isDesktopElectron) return;
    const menuBtn = document.getElementById('profileAppUpdateBtn');
    if (menuBtn) {
      menuBtn.style.display = 'flex';
    }
    const profileBtn = document.getElementById('userProfileBtn');

    // Silent background check 4s after launch
    setTimeout(async () => {
      try {
        const info = await fetchLatestSpgsRelease();
        const dot = document.getElementById('spgsUpdDot');
        if (dot && info.hasUpdate) dot.style.display = 'inline-block';
        if (profileBtn && info.hasUpdate && !document.getElementById('spgsProfileUpdPip')) {
          profileBtn.style.position = 'relative';
          const pip = document.createElement('span');
          pip.id = 'spgsProfileUpdPip';
          pip.style.cssText = 'position:absolute;top:2px;right:2px;width:9px;height:9px;border-radius:50%;background:#ef4444;border:1.5px solid #fff;pointer-events:none;';
          profileBtn.appendChild(pip);
        }
      } catch (_) {}
    }, 4000);
  }

  /* -------------------------------------------------------------------------
   * 4. Ensure every dynamically rendered table scrolls horizontally on mobile
   * ------------------------------------------------------------------------- */
  function ensureMobileTableScrolling() {
    if (!isAndroid && window.innerWidth > 1024) return;
    const fixTables = () => {
      document.querySelectorAll('.view table, .panel table, .modal table').forEach((tbl) => {
        const parent = tbl.parentElement;
        if (!parent || parent.dataset.spgsScrollOk) return;
        parent.dataset.spgsScrollOk = '1';
        parent.style.overflowX = 'auto';
        parent.style.webkitOverflowScrolling = 'touch';
        parent.style.maxWidth = '100%';
      });
    };
    fixTables();
    let timer = null;
    try {
      const obs = new MutationObserver(() => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          fixTables();
        }, 120);
      });
      obs.observe(document.body, { childList: true, subtree: true });
    } catch (_) {}
  }

  /* -------------------------------------------------------------------------
   * 5. Two-Finger Pinch-to-Zoom on ALL PDF & Document Previews (Real CSS Zoom)
   * ------------------------------------------------------------------------- */
  function initPdfPinchZoom() {
    const PREVIEW_SELECTOR = '.paperwrap, .viewer-paperwrap, #miPreviewHost, #miViewHost, .mi-view-wrap';

    function attachZoom(wrap) {
      if (!wrap || wrap.dataset.spgsPinchReady === '1') return;
      wrap.dataset.spgsPinchReady = '1';
      wrap.style.position = wrap.style.position || 'relative';
      wrap.style.overflow = 'auto';
      wrap.style.webkitOverflowScrolling = 'touch';
      wrap.style.display = 'block';
      wrap.style.touchAction = 'pan-x pan-y';

      const getTargets = () => {
        const list = [...wrap.children].filter((el) => !el.classList.contains('spgs-pdf-zoom-bar'));
        return list;
      };

      let scale = 1.0;
      let startDist = 0;
      let startScale = 1.0;
      let lastTap = 0;

      // Floating zoom controls bar
      let bar = wrap.querySelector('.spgs-pdf-zoom-bar');
      if (!bar) {
        bar = document.createElement('div');
        bar.className = 'spgs-pdf-zoom-bar';
        bar.style.cssText =
          'position:sticky;top:6px;left:6px;z-index:30;display:inline-flex;align-items:center;gap:4px;' +
          'padding:4px 8px;margin-bottom:8px;border-radius:999px;background:rgba(15,23,42,.88);color:#fff;' +
          'font-size:11px;font-weight:800;box-shadow:0 4px 12px rgba(0,0,0,.25);user-select:none;';
        bar.innerHTML =
          '<button type="button" data-z="out" style="background:transparent;border:none;color:#fff;font-size:16px;font-weight:900;width:26px;height:26px;cursor:pointer;line-height:1">−</button>' +
          '<span data-z="lbl" style="min-width:42px;text-align:center">100%</span>' +
          '<button type="button" data-z="in" style="background:transparent;border:none;color:#fff;font-size:16px;font-weight:900;width:26px;height:26px;cursor:pointer;line-height:1">+</button>' +
          '<button type="button" data-z="fit" style="background:rgba(255,255,255,.18);border:none;color:#fff;font-size:10.5px;font-weight:800;padding:4px 8px;border-radius:999px;cursor:pointer;margin-left:2px">Fit</button>';
        wrap.insertBefore(bar, wrap.firstChild);
      }

      const lbl = bar.querySelector('[data-z="lbl"]');

      function applyScale(nextScale) {
        scale = Math.max(0.35, Math.min(3.0, Number(nextScale) || 1));
        const targets = getTargets();
        targets.forEach((t) => {
          // Use native Chromium CSS zoom with !important so layout + scrollbox scale together cleanly
          t.style.setProperty('zoom', scale.toFixed(3), 'important');
          t.style.removeProperty('transform');
          t.style.removeProperty('margin-right');
          t.style.removeProperty('margin-bottom');
        });
        if (lbl) lbl.textContent = `${Math.round(scale * 100)}%`;
      }

      function fitToWidth() {
        const availW = Math.max(240, wrap.clientWidth - 20);
        const fit = Math.min(1.0, Math.max(0.38, availW / 794));
        applyScale(fit);
      }

      bar.querySelector('[data-z="in"]').onclick = () => applyScale(scale + 0.2);
      bar.querySelector('[data-z="out"]').onclick = () => applyScale(scale - 0.2);
      bar.querySelector('[data-z="fit"]').onclick = () => fitToWidth();

      // Re-apply zoom automatically whenever the preview DOM re-renders inside wrap
      try {
        const innerObs = new MutationObserver(() => {
          if (scale !== 1.0) applyScale(scale);
        });
        innerObs.observe(wrap, { childList: true });
      } catch (_) {}

      // Two-finger pinch gesture
      wrap.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          startDist = Math.hypot(dx, dy) || 1;
          startScale = scale;
        } else if (e.touches.length === 1) {
          const now = Date.now();
          if (now - lastTap < 280) {
            if (Math.abs(scale - 1.0) < 0.08) fitToWidth();
            else applyScale(1.0);
          }
          lastTap = now;
        }
      }, { passive: true });

      wrap.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2 && startDist > 0) {
          e.preventDefault();
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          if (dist > 0) {
            applyScale(startScale * (dist / startDist));
          }
        }
      }, { passive: false });

      wrap.addEventListener('touchend', (e) => {
        if (e.touches.length < 2) startDist = 0;
      }, { passive: true });

      // Desktop Ctrl + wheel zoom support
      wrap.addEventListener('wheel', (e) => {
        if (e.ctrlKey) {
          e.preventDefault();
          applyScale(scale + (e.deltaY < 0 ? 0.12 : -0.12));
        }
      }, { passive: false });

      // Auto-fit on small mobile screens when preview first renders
      if (window.innerWidth <= 820) {
        setTimeout(() => {
          if (wrap.clientWidth > 0 && wrap.clientWidth < 760) fitToWidth();
        }, 250);
      }
    }

    const scan = () => {
      document.querySelectorAll(PREVIEW_SELECTOR).forEach(attachZoom);
    };
    scan();
    let zTimer = null;
    try {
      const obs = new MutationObserver(() => {
        if (zTimer) return;
        zTimer = setTimeout(() => {
          zTimer = null;
          scan();
        }, 180);
      });
      obs.observe(document.body, { childList: true, subtree: true });
    } catch (_) {}
  }

  /* -------------------------------------------------------------------------
   * 6. Runtime Dark Mode Contrast Guard (Fixes all remaining dark inline texts)
   * ------------------------------------------------------------------------- */
  function initDarkModeContrastGuard() {
    function parseRgb(str) {
      const m = String(str || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (!m) return null;
      return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
    }
    function lum(c) {
      return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
    }
    function isInsidePaper(el) {
      return !!(el.closest && el.closest('.paper, .mi-invoice-page, .sc-page-stack, .sc-print-stack, #printHost, #miPrintHost'));
    }
    function hasLightBgAncestor(el) {
      let cur = el;
      for (let i = 0; i < 4 && cur && cur !== document.body; i++) {
        const bg = parseRgb(getComputedStyle(cur).backgroundColor);
        if (bg && bg.a > 0.4 && lum(bg) > 0.6) return true;
        cur = cur.parentElement;
      }
      return false;
    }

    function sweep() {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      if (!isDark) {
        document.querySelectorAll('[data-spgs-dark-color="1"]').forEach((el) => {
          const orig = el.dataset.spgsOrigColor;
          if (orig !== undefined) el.style.color = orig;
          else el.style.removeProperty('color');
          delete el.dataset.spgsDarkColor;
        });
        return;
      }

      const roots = document.querySelectorAll('.view.active, .modal.show, .modal.open, .modal[style*="flex"], .modal[style*="block"], #spgsApkUpdaterModal, #spgsInvModal91');
      roots.forEach((root) => {
        const nodes = root.querySelectorAll('div, span, p, b, strong, small, label, td, th, h1, h2, h3, h4, h5, a, li, summary');
        nodes.forEach((el) => {
          if (el.dataset.spgsDarkColor === '1' || isInsidePaper(el)) return;
          if (el.closest('button.primary, button.green, button.red, button.amber, .tag, .badge, .so-status')) return;
          const cs = getComputedStyle(el);
          const col = parseRgb(cs.color);
          if (!col || col.a < 0.3) return;
          const onLight = hasLightBgAncestor(el);
          const L = lum(col);
          // Dark text on dark background -> boost to crisp light slate
          if (L < 0.36 && !onLight) {
            el.dataset.spgsOrigColor = el.style.color || '';
            el.dataset.spgsDarkColor = '1';
            const isHeading = /^(H[1-5]|B|STRONG|TH)$/.test(el.tagName) || parseInt(cs.fontWeight, 10) >= 700;
            el.style.setProperty('color', isHeading ? '#f1f5f9' : '#cbd5e1', 'important');
          } else if (L > 0.72 && onLight) {
            // Light text accidentally placed on a light/white card -> darken for crisp readability
            el.dataset.spgsOrigColor = el.style.color || '';
            el.dataset.spgsDarkColor = '1';
            el.style.setProperty('color', '#0f172a', 'important');
          }
        });
      });
    }

    let t = null;
    const schedule = () => {
      if (t) return;
      t = setTimeout(() => {
        t = null;
        sweep();
      }, 260);
    };

    sweep();
    try {
      new MutationObserver(schedule).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });
      new MutationObserver(schedule).observe(document.body, {
        childList: true,
        subtree: true,
      });
    } catch (_) {}
  }

  /* -------------------------------------------------------------------------
   * 7. Native Android APK File Download Bridge (PDFs, Images, Blob & Data URLs)
   * ------------------------------------------------------------------------- */
  function initAndroidNativeDownloads() {
    if (!isCapacitorNative) return;
    const plugin = window.Capacitor?.Plugins?.SpgsUpdater;
    if (!plugin || typeof plugin.saveFile !== 'function') return;

    function guessMime(name, fallback) {
      const n = String(name || '').toLowerCase();
      if (n.endsWith('.pdf')) return 'application/pdf';
      if (n.endsWith('.png')) return 'image/png';
      if (n.endsWith('.jpg') || n.endsWith('.jpeg')) return 'image/jpeg';
      if (n.endsWith('.svg')) return 'image/svg+xml';
      if (n.endsWith('.csv')) return 'text/csv';
      return fallback || 'application/octet-stream';
    }

    function blobToBase64(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const res = String(reader.result || '');
          const idx = res.indexOf(',');
          resolve(idx >= 0 ? res.slice(idx + 1) : res);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }

    const origClick = HTMLAnchorElement.prototype.click;
    if (origClick.__spgsAndroidDlWrapped) return;
    HTMLAnchorElement.prototype.click = function () {
      try {
        const href = String(this.getAttribute('href') || this.href || '');
        const hasDl = this.hasAttribute('download') || !!this.download;
        if (hasDl && (href.startsWith('blob:') || href.startsWith('data:'))) {
          const rawName = String(this.download || 'SoftCreation_Document.pdf').trim() || 'SoftCreation_Document.pdf';
          (async () => {
            try {
              let base64 = '';
              let mimeType = guessMime(rawName, 'application/pdf');
              if (href.startsWith('data:')) {
                const m = href.match(/^data:([^;,]+)?/i);
                if (m && m[1]) mimeType = m[1];
                const comma = href.indexOf(',');
                base64 = comma >= 0 ? href.slice(comma + 1) : '';
              } else {
                const resp = await fetch(href);
                const blob = await resp.blob();
                if (blob.type) mimeType = blob.type;
                base64 = await blobToBase64(blob);
              }
              if (!base64) throw new Error('Could not read file bytes');
              const saved = await plugin.saveFile({ base64, fileName: rawName, mimeType, openAfter: true });
              window.toast?.(`✅ Saved to Downloads/SoftCreation/${saved?.fileName || rawName}`);
            } catch (err) {
              console.error('[SPGS Android Download]', err);
              window.toast?.(`Download failed: ${err?.message || err}`);
            }
          })();
          return;
        }
      } catch (_) {}
      return origClick.apply(this, arguments);
    };
    HTMLAnchorElement.prototype.click.__spgsAndroidDlWrapped = true;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      patchLoginUx();
      injectAndroidUpdateButton();
      ensureMobileTableScrolling();
      initPdfPinchZoom();
      initDarkModeContrastGuard();
      initAndroidNativeDownloads();
    });
  } else {
    patchLoginUx();
    injectAndroidUpdateButton();
    ensureMobileTableScrolling();
    initPdfPinchZoom();
    initDarkModeContrastGuard();
    initAndroidNativeDownloads();
  }
})();
