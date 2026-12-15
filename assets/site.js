/* Shared page behavior: theme, settings storage, return navigation, dialogs, readouts, parallax. */
(function () {
  'use strict';

  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  const THEME_KEY = 'nkgj-theme';
  const PRELOAD_KEY = 'nkgj-ebook-preload-v1';
  const COLLAPSE_EXAMPLES_KEY = 'nkgj-collapse-examples-v1';
  const SETTINGS_RETURN_KEY = 'nkgj-settings-return';
  const PRELOAD_DEFAULTS = Object.freeze({ before: 3, after: 5 });
  const PRELOAD_MIN = 0;
  const PRELOAD_MAX = 10;

  function resolvedTheme() {
    return root.dataset.theme || (darkQuery.matches ? 'dark' : 'light');
  }

  function syncThemeButtons() {
    const theme = resolvedTheme();
    document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
      const next = theme === 'dark' ? '浅色模式' : '深色模式';
      button.setAttribute('aria-pressed', String(theme === 'dark'));
      button.setAttribute('aria-label', `切换到${next}`);
      const label = button.querySelector('[data-theme-label]');
      if (label) label.textContent = next;
    });
  }

  function applyTheme(next, persist = true) {
    const normalized = next === 'dark' ? 'dark' : 'light';
    root.dataset.theme = normalized;
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, normalized);
      } catch {}
    }
    syncThemeButtons();
  }

  function toggleTheme() {
    const next = resolvedTheme() === 'dark' ? 'light' : 'dark';
    if (!document.startViewTransition || reduceMotion.matches) {
      applyTheme(next, true);
      return next;
    }
    document.startViewTransition(() => applyTheme(next, true));
    return next;
  }

  function clampInt(value, min, max, fallback) {
    const number = Number(value);
    if (!Number.isInteger(number)) return fallback;
    return Math.min(Math.max(number, min), max);
  }

  function getPreloadSettings() {
    try {
      const raw = localStorage.getItem(PRELOAD_KEY);
      if (!raw) return { ...PRELOAD_DEFAULTS };
      const parsed = JSON.parse(raw);
      return {
        before: clampInt(parsed && parsed.before, PRELOAD_MIN, PRELOAD_MAX, PRELOAD_DEFAULTS.before),
        after: clampInt(parsed && parsed.after, PRELOAD_MIN, PRELOAD_MAX, PRELOAD_DEFAULTS.after),
      };
    } catch {
      return { ...PRELOAD_DEFAULTS };
    }
  }

  function savePreloadSettings(next) {
    const normalized = {
      before: clampInt(next && next.before, PRELOAD_MIN, PRELOAD_MAX, PRELOAD_DEFAULTS.before),
      after: clampInt(next && next.after, PRELOAD_MIN, PRELOAD_MAX, PRELOAD_DEFAULTS.after),
    };
    try {
      localStorage.setItem(PRELOAD_KEY, JSON.stringify(normalized));
    } catch {}
    return normalized;
  }

  function resetPreloadSettings() {
    return savePreloadSettings(PRELOAD_DEFAULTS);
  }

  function getCollapseExamples() {
    try {
      return localStorage.getItem(COLLAPSE_EXAMPLES_KEY) === 'true';
    } catch {
      return false;
    }
  }

  function setCollapseExamples(enabled) {
    const value = Boolean(enabled);
    try {
      localStorage.setItem(COLLAPSE_EXAMPLES_KEY, String(value));
    } catch {}
    return value;
  }

  function rememberReturnTarget() {
    try {
      const file = window.location.pathname.split('/').pop() || 'index.html';
      if (file.toLowerCase() === 'settings.html') return;
      const target = `${file}${window.location.search}${window.location.hash}`;
      sessionStorage.setItem(SETTINGS_RETURN_KEY, target);
    } catch {}
  }

  function getReturnTarget() {
    try {
      const saved = sessionStorage.getItem(SETTINGS_RETURN_KEY);
      if (saved && !saved.toLowerCase().startsWith('settings.html')) return saved;
    } catch {}
    return 'index.html';
  }

  window.NKGJ_SITE = Object.freeze({
    THEME_KEY,
    PRELOAD_KEY,
    COLLAPSE_EXAMPLES_KEY,
    PRELOAD_DEFAULTS,
    PRELOAD_MIN,
    PRELOAD_MAX,
    getTheme: resolvedTheme,
    applyTheme,
    toggleTheme,
    getPreloadSettings,
    savePreloadSettings,
    resetPreloadSettings,
    getCollapseExamples,
    setCollapseExamples,
    getReturnTarget,
  });

  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    button.addEventListener('click', toggleTheme);
  });
  syncThemeButtons();

  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-settings-link]')) {
      rememberReturnTarget();
    }
  });

  function wireDrawers() {
    let lastTrigger = null;
    document.querySelectorAll('[data-open-drawer]').forEach((trigger) => {
      trigger.addEventListener('click', () => {
        const dialog = document.getElementById(trigger.dataset.openDrawer);
        if (!dialog || typeof dialog.showModal !== 'function') return;
        lastTrigger = trigger;
        dialog.showModal();
      });
    });

    document.querySelectorAll('dialog.ef-drawer').forEach((dialog) => {
      const close = () => {
        if (!dialog.open) return;
        dialog.close();
        if (lastTrigger) lastTrigger.focus();
      };
      dialog.querySelectorAll('[data-close-drawer]').forEach((button) => {
        button.addEventListener('click', close);
      });
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) close();
      });
      dialog.addEventListener('cancel', (event) => {
        event.preventDefault();
        close();
      });
    });
  }

  function wireReadouts() {
    const nodes = Array.from(document.querySelectorAll('[data-readout]'));
    if (!nodes.length) return;
    const formatNumber = (node, value) => {
      const decimals = Number(node.dataset.decimals || 0);
      return new Intl.NumberFormat('zh-CN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(value);
    };
    if (reduceMotion.matches) {
      nodes.forEach((node) => {
        const target = Number(node.dataset.value || node.textContent || 0);
        node.textContent = formatNumber(node, target);
      });
      return;
    }
    nodes.forEach((node, index) => {
      const target = Number(node.dataset.value || node.textContent || 0);
      const duration = 560;
      const delay = Math.min(index * 90, 270);
      const start = performance.now() + delay;
      const from = Math.max(0, Math.round(target * 0.2));
      function tick(now) {
        const progress = Math.max(0, Math.min(1, (now - start) / duration));
        const eased = 1 - Math.pow(1 - progress, 3);
        node.textContent = formatNumber(node, from + (target - from) * eased);
        if (progress < 1) requestAnimationFrame(tick);
        else node.textContent = formatNumber(node, target);
      }
      requestAnimationFrame(tick);
    });
  }

  function wireParallax() {
    const hero = document.querySelector('[data-parallax-hero]');
    if (!hero || reduceMotion.matches || !window.matchMedia('(pointer: fine)').matches) return;
    hero.addEventListener('pointermove', (event) => {
      const rect = hero.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      hero.style.setProperty('--mx', x.toFixed(3));
      hero.style.setProperty('--my', y.toFixed(3));
    });
    hero.addEventListener('pointerleave', () => {
      hero.style.setProperty('--mx', '0');
      hero.style.setProperty('--my', '0');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      wireDrawers();
      wireReadouts();
      wireParallax();
    }, { once: true });
  } else {
    wireDrawers();
    wireReadouts();
    wireParallax();
  }
})();
