
(function(){
  // Permanent default Supabase anon key for qyxgamverzdmhtvezbft
  window.SPGS_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF5eGdhbXZlcnpkbWh0dmV6YmZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc4NjUwMDgsImV4cCI6MjA4MzQ0MTAwOH0.HQhMiD8DwMHMoHj0JtVIXCXhJArfiNnwMfz3a8Z5jyk';
  const BROWSER_KEY_STORE = 'spgs_supabase_browser_key_v1';
  try {
    const existing = (localStorage.getItem(BROWSER_KEY_STORE) || '').trim();
    if (!existing || existing.indexOf('eyJ') === -1) {
      localStorage.setItem(BROWSER_KEY_STORE, window.SPGS_SUPABASE_ANON_KEY);
    }
  } catch(e) {}

  const KEY = 'softcreation_theme_v1';

  try{
    const saved = localStorage.getItem(KEY);
    let theme = 'light';
    if (saved === 'dark' || saved === 'light') {
      theme = saved;
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      theme = 'dark';
    } else {
      theme = 'light';
    }

    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;

    // Listen to device system theme changes in real time if no manual override is saved
    if (window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const handleSystemTheme = function(e) {
        try {
          if (!localStorage.getItem(KEY)) {
            const sysTheme = e.matches ? 'dark' : 'light';
            document.documentElement.setAttribute('data-theme', sysTheme);
            document.documentElement.style.colorScheme = sysTheme;
            if (typeof updateThemeToggle === 'function') {
              updateThemeToggle();
            } else {
              const icon = document.getElementById('loginThemeIcon');
              if (icon) icon.textContent = sysTheme === 'dark' ? '☀' : '🌙';
            }
          }
        } catch(_) {}
      };
      if (mql.addEventListener) {
        mql.addEventListener('change', handleSystemTheme);
      } else if (mql.addListener) {
        mql.addListener(handleSystemTheme);
      }
    }
  }catch(e){}

  // Android Large-Screen & WebView Typing Repaint Guard for Login Screen
  (function initAndroidLoginTypingGuard() {
    function refreshLoginThemeIcon() {
      try {
        const icon = document.getElementById('loginThemeIcon');
        if (icon) {
          const isDark = (document.documentElement.getAttribute('data-theme') || 'light') === 'dark';
          icon.textContent = isDark ? '☀' : '🌙';
        }
      } catch(_) {}
    }

    function setupLoginTypingGuard() {
      refreshLoginThemeIcon();

      const userInp = document.getElementById('loginUser');
      const passInp = document.getElementById('loginPass');

      [userInp, passInp].forEach(function(el) {
        if (!el || el.__scTypingGuardReady) return;
        el.__scTypingGuardReady = true;

        function forceRepaint() {
          // Force layout geometry recalculation
          void el.offsetHeight;
          void el.offsetWidth;
          // Toggle zero-impact text-shadow to force Chromium Blink compositor
          // to mark the input's raster tile dirty and repaint typed characters immediately
          const cur = el.style.textShadow;
          el.style.textShadow = (!cur || cur === 'none') ? '0 0 0.001px transparent' : '';
        }

        const events = ['input', 'beforeinput', 'compositionstart', 'compositionupdate', 'compositionend', 'keyup', 'change', 'focus'];
        events.forEach(function(evt) {
          el.addEventListener(evt, forceRepaint, { passive: true });
        });
      });

      if (userInp && !userInp.__scEnterBound) {
        userInp.__scEnterBound = true;
        userInp.addEventListener('keydown', function(e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (passInp && !passInp.value) {
              passInp.focus();
            } else if (typeof window.loginUser === 'function') {
              window.loginUser();
            }
          }
        });
      }
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', setupLoginTypingGuard);
    } else {
      setupLoginTypingGuard();
    }
    window.addEventListener('load', setupLoginTypingGuard);
  })();

  // Global prevention of mouse wheel altering input values or dropdowns across the whole system
  (function initGlobalWheelProtection() {
    function isModifiableOnWheel(el) {
      if (!el || !el.tagName) return false;
      const tag = el.tagName.toUpperCase();
      if (tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = (el.type || '').toLowerCase();
        if (type === 'number' || type === 'range' || type === 'date' || type === 'time' || type === 'datetime-local') return true;
        if (el.classList && (el.classList.contains('num') || el.classList.contains('tinyin'))) return true;
      }
      return false;
    }

    // Capture phase on window: blur active number input / select before browser can step the value
    window.addEventListener('wheel', function(e) {
      const active = document.activeElement;
      if (isModifiableOnWheel(active)) {
        active.blur();
      }
      if (isModifiableOnWheel(e.target) && document.activeElement === e.target) {
        e.target.blur();
      }
    }, { capture: true, passive: true });

    // Also bind directly on focusin for immediate per-element protection
    document.addEventListener('focusin', function(e) {
      const t = e.target;
      if (isModifiableOnWheel(t) && !t.__scWheelLockActive) {
        t.__scWheelLockActive = true;
        t.addEventListener('wheel', function() {
          if (document.activeElement === t) {
            t.blur();
          }
        }, { passive: true });
      }
    }, true);
  })();

})();
