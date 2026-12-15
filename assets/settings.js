/* Settings hub and sub-views: dark mode switch, preload window, example folding, about page. */
(function () {
  'use strict';

  const site = window.NKGJ_SITE;
  if (!site) return;

  const VALID_PANELS = new Set(['main', 'preload', 'examples', 'about']);

  const els = {
    backBtn: document.getElementById('settingsBackBtn'),
    title: document.getElementById('settingsTitle'),
    subtitle: document.getElementById('settingsSubtitle'),
    crumbCurrent: document.getElementById('settingsCrumbCurrent'),
    views: Array.from(document.querySelectorAll('[data-settings-view]')),
    themeSwitch: document.getElementById('settingThemeSwitch'),
    themeSummary: document.getElementById('settingThemeSummary'),
    preloadSummary: document.getElementById('settingPreloadSummary'),
    examplesSummary: document.getElementById('settingExamplesSummary'),
    preloadBefore: document.getElementById('settingPreloadBefore'),
    preloadAfter: document.getElementById('settingPreloadAfter'),
    preloadBeforeVal: document.getElementById('settingPreloadBeforeVal'),
    preloadAfterVal: document.getElementById('settingPreloadAfterVal'),
    preloadWindowLabel: document.getElementById('settingPreloadWindow'),
    preloadReset: document.getElementById('settingPreloadReset'),
    examplesSwitch: document.getElementById('settingExamplesSwitch'),
    examplesStateText: document.getElementById('settingExamplesStateText'),
  };

  function currentPanelFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const panel = params.get('panel') || 'main';
    return VALID_PANELS.has(panel) ? panel : 'main';
  }

  function syncThemeUI() {
    const dark = site.getTheme() === 'dark';
    if (els.themeSwitch) els.themeSwitch.checked = dark;
    if (els.themeSummary) els.themeSummary.textContent = dark ? '已开启深色外观' : '当前为浅色外观';
  }

  function syncPreloadUI() {
    const cfg = site.getPreloadSettings();
    if (els.preloadBefore) els.preloadBefore.value = String(cfg.before);
    if (els.preloadAfter) els.preloadAfter.value = String(cfg.after);
    if (els.preloadBeforeVal) els.preloadBeforeVal.textContent = String(cfg.before);
    if (els.preloadAfterVal) els.preloadAfterVal.textContent = String(cfg.after);
    if (els.preloadWindowLabel) {
      els.preloadWindowLabel.textContent = cfg.before === 0 && cfg.after === 0
        ? '已关闭相邻页预加载'
        : `当前页前 ${cfg.before} 页、后 ${cfg.after} 页`;
    }
    if (els.preloadSummary) {
      els.preloadSummary.textContent = cfg.before === 0 && cfg.after === 0
        ? '已关闭'
        : `前 ${cfg.before} 页 / 后 ${cfg.after} 页`;
    }
  }

  function syncExamplesUI() {
    const collapsed = site.getCollapseExamples();
    if (els.examplesSwitch) els.examplesSwitch.checked = collapsed;
    if (els.examplesStateText) {
      els.examplesStateText.textContent = collapsed ? '已开启：进入语法详情时默认隐藏例句' : '已关闭：正常展开全部例句';
    }
    if (els.examplesSummary) {
      els.examplesSummary.textContent = collapsed ? '已开启' : '已关闭（默认）';
    }
  }

  const PANEL_META = {
    main: {
      title: '设置',
      subtitle: '调整站点外观、电子书预加载窗口、语法例句显示方式，或查看项目关于信息。',
      crumb: '设置',
      backLabel: '‹ 返回',
    },
    preload: {
      title: '页面预加载',
      subtitle: '设置电子书阅读器在当前页周围提前缓存的相邻书页数量。当前页始终优先载入。',
      crumb: '页面预加载',
      backLabel: '‹ 返回设置',
    },
    examples: {
      title: '默认例句折叠',
      subtitle: '控制语法查询条目展开时是否默认隐藏例句，便于快速刷过语法规则并按需对照。',
      crumb: '默认例句折叠',
      backLabel: '‹ 返回设置',
    },
    about: {
      title: '关于',
      subtitle: '查看站点公开仓库地址与开源信息。',
      crumb: '关于',
      backLabel: '‹ 返回设置',
    },
  };

  function showPanel(panel, { push = false } = {}) {
    const targetPanel = VALID_PANELS.has(panel) ? panel : 'main';
    const meta = PANEL_META[targetPanel];

    els.views.forEach((view) => {
      view.hidden = view.dataset.settingsView !== targetPanel;
    });
    if (els.title) els.title.textContent = meta.title;
    if (els.subtitle) els.subtitle.textContent = meta.subtitle;
    if (els.crumbCurrent) els.crumbCurrent.textContent = meta.crumb;
    if (els.backBtn) els.backBtn.textContent = meta.backLabel;

    document.title = targetPanel === 'main'
      ? '设置｜新高考日语知识总结'
      : `${meta.title}｜设置｜新高考日语知识总结`;

    const nextUrl = targetPanel === 'main' ? 'settings.html' : `settings.html?panel=${targetPanel}`;
    try {
      if (push) window.history.pushState({ panel: targetPanel }, '', nextUrl);
      else window.history.replaceState({ panel: targetPanel }, '', nextUrl);
    } catch {}

    syncThemeUI();
    syncPreloadUI();
    syncExamplesUI();
  }

  if (els.backBtn) {
    els.backBtn.addEventListener('click', () => {
      const panel = currentPanelFromUrl();
      if (panel !== 'main') {
        showPanel('main', { push: true });
        return;
      }
      window.location.href = site.getReturnTarget();
    });
  }

  document.querySelectorAll('[data-open-panel]').forEach((button) => {
    button.addEventListener('click', () => {
      showPanel(button.dataset.openPanel, { push: true });
    });
  });

  if (els.themeSwitch) {
    els.themeSwitch.addEventListener('change', () => {
      const next = els.themeSwitch.checked ? 'dark' : 'light';
      if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        site.applyTheme(next, true);
        syncThemeUI();
      } else {
        document.startViewTransition(() => {
          site.applyTheme(next, true);
          syncThemeUI();
        });
      }
    });
  }

  function handlePreloadInput() {
    site.savePreloadSettings({
      before: els.preloadBefore ? Number(els.preloadBefore.value) : 3,
      after: els.preloadAfter ? Number(els.preloadAfter.value) : 5,
    });
    syncPreloadUI();
  }

  if (els.preloadBefore) els.preloadBefore.addEventListener('input', handlePreloadInput);
  if (els.preloadAfter) els.preloadAfter.addEventListener('input', handlePreloadInput);
  if (els.preloadReset) {
    els.preloadReset.addEventListener('click', () => {
      site.resetPreloadSettings();
      syncPreloadUI();
    });
  }

  if (els.examplesSwitch) {
    els.examplesSwitch.addEventListener('change', () => {
      site.setCollapseExamples(els.examplesSwitch.checked);
      syncExamplesUI();
    });
  }

  window.addEventListener('popstate', () => {
    showPanel(currentPanelFromUrl(), { push: false });
  });

  showPanel(currentPanelFromUrl(), { push: false });
})();
