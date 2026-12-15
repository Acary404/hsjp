/* E-book reading surface (page images) and printed-page deep links. */
const DATA = window.EBOOK_DATA;
const PAGE_COUNT = Number(DATA && DATA.printedPageCount) || 234;
const IMAGE_BASE = DATA && typeof DATA.pageImageBase === 'string' ? DATA.pageImageBase : 'assets/ebook/pages/';
const IMAGE_EXT = DATA && typeof DATA.pageImageExt === 'string' ? DATA.pageImageExt : 'jpg';
const IMAGE_VERSION = DATA && typeof DATA.pageImageVersion === 'string' ? DATA.pageImageVersion : '';
const LEGACY_PAGE_OFFSET = 4; // Older links used ?page= with PDF page numbers (front matter removed).
const DEFAULT_IMAGE_RATIO = 1683 / 1190;
const PRELOAD_DEFAULTS = Object.freeze({ before: 3, after: 5 });
const PRELOAD_MIN = 0;
const PRELOAD_MAX = 10;
const PRELOAD_STORAGE_KEY = 'nkgj-ebook-preload-v1';
const PRELOAD_NORMAL_DELAY_MS = 1500;
const PRELOAD_SLOW_DELAY_MS = 3000;

const els = {
  reader: document.getElementById('ebookReader'),
  stage: document.getElementById('readerStage'),
  image: document.getElementById('pageImage'),
  shell: document.querySelector('.reader-canvas-shell'),
  loading: document.getElementById('readerLoading'),
  loadingText: document.getElementById('loadingText'),
  error: document.getElementById('readerError'),
  errorText: document.getElementById('readerErrorText'),
  status: document.getElementById('readerStatus'),
  prev: document.getElementById('prevPage'),
  next: document.getElementById('nextPage'),
  pageForm: document.getElementById('pageForm'),
  pageInput: document.getElementById('bookPageInput'),
  pageTotal: document.getElementById('bookPageTotal'),
  fileReadout: document.getElementById('pageFileReadout'),
  scrubber: document.getElementById('pageScrubber'),
  scrubberReadout: document.getElementById('scrubberReadout'),
  zoomValue: document.getElementById('zoomValue'),
  stageLocation: document.getElementById('stageLocation'),
  bookReadout: document.getElementById('bookPageReadout'),
  renderStateReadout: document.getElementById('renderStateReadout'),
  chapterOutline: document.getElementById('chapterOutline'),
  drawerOutline: document.getElementById('tocDrawerOutline'),
  downloadPdf: document.getElementById('downloadPdfLink'),
  retry: document.getElementById('retryPage'),
  firstPage: document.getElementById('firstPage'),
  fullscreen: document.getElementById('fullscreenToggle'),
  preloadInputs: Array.from(document.querySelectorAll('[data-preload-input]')),
  preloadOutputs: Array.from(document.querySelectorAll('[data-preload-output]')),
  preloadWindows: Array.from(document.querySelectorAll('[data-preload-window]')),
  preloadStatuses: Array.from(document.querySelectorAll('[data-preload-status]')),
  preloadResets: Array.from(document.querySelectorAll('[data-reset-preload]')),
};

const params = new URLSearchParams(window.location.search);
const preloadSettings = loadPreloadSettings();
const state = {
  page: initialPage(),
  zoom: 1,
  loading: true,
  failed: false,
  loadSequence: 0,
  imageRatio: DEFAULT_IMAGE_RATIO,
  resizeTimer: 0,
  preload: {
    generation: 0,
    records: new Map(),
    queue: [],
    idleHandle: null,
    idleKind: null,
    running: false,
    runningPage: null,
    targetCount: 0,
    warmedCount: 0,
    settingsTimer: 0,
    startTimer: null,
    pauseReason: '',
    delayMessage: '',
    lastError: '',
  },
};
const networkConnection = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function numericParam(name) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.trunc(value) : null;
}

function initialPage() {
  const bookPage = numericParam('bookPage');
  if (bookPage !== null && bookPage >= 1 && bookPage <= PAGE_COUNT) return bookPage;
  const legacyPdfPage = numericParam('page');
  if (legacyPdfPage !== null) {
    const bookPage = legacyPdfPage - LEGACY_PAGE_OFFSET;
    if (bookPage >= 1 && bookPage <= PAGE_COUNT) return bookPage;
  }
  return 1;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

function padPage(value) {
  return String(value).padStart(3, '0');
}

function fileNameFor(pageNumber) {
  return `${padPage(pageNumber)}.${IMAGE_EXT}`;
}

function pageImageUrl(pageNumber) {
  const base = IMAGE_BASE.endsWith('/') ? IMAGE_BASE : `${IMAGE_BASE}/`;
  return `${base}${fileNameFor(pageNumber)}${IMAGE_VERSION ? `?v=${IMAGE_VERSION}` : ''}`;
}

function updateDownloadLink() {
  if (!els.downloadPdf) return;
  const url = DATA && typeof DATA.downloadUrl === 'string' ? DATA.downloadUrl.trim() : '';
  if (url) {
    els.downloadPdf.href = url;
    els.downloadPdf.target = '_blank';
    els.downloadPdf.rel = 'noopener noreferrer';
    els.downloadPdf.removeAttribute('aria-disabled');
    els.downloadPdf.textContent = '网盘下载';
  } else {
    els.downloadPdf.removeAttribute('href');
    els.downloadPdf.removeAttribute('target');
    els.downloadPdf.setAttribute('aria-disabled', 'true');
    els.downloadPdf.textContent = '网盘下载 · 待开放';
  }
}

function updateURL() {
  const next = new URL(window.location.href);
  next.search = '';
  next.hash = '';
  next.searchParams.set('bookPage', String(state.page));
  try {
    window.history.replaceState(null, '', `${next.pathname}${next.search}`);
  } catch {
    // Local file previews may not allow updating history.
  }
}

function syncUI() {
  const pageNumber = state.page;
  const locationLabel = `BOOK P.${padPage(pageNumber)} / ${PAGE_COUNT}`;

  els.stageLocation.textContent = locationLabel;
  if (document.activeElement !== els.pageInput) els.pageInput.value = String(pageNumber);
  els.bookReadout.textContent = String(pageNumber);
  els.fileReadout.textContent = fileNameFor(pageNumber);
  els.scrubber.value = String(pageNumber);
  els.scrubberReadout.textContent = `第 ${pageNumber} / ${PAGE_COUNT} 页`;
  els.prev.disabled = pageNumber <= 1;
  els.next.disabled = pageNumber >= PAGE_COUNT;
  els.zoomValue.textContent = Math.abs(state.zoom - 1) < 0.001 ? '适宽' : `${Math.round(state.zoom * 100)}%`;
  els.renderStateReadout.textContent = state.failed ? '读取失败' : state.loading ? '载入中' : '已载入';
  els.image.alt = `教材第 ${pageNumber} 页`;
  els.stage.setAttribute('aria-busy', String(state.loading));
  updateOutlineState();
}

function setLoading(message) {
  state.loading = true;
  state.failed = false;
  els.loading.hidden = false;
  els.loadingText.textContent = message;
  els.error.hidden = true;
  els.status.textContent = message;
  syncUI();
  updatePreloadUI();
}

function setReady(message) {
  state.loading = false;
  state.failed = false;
  els.loading.hidden = true;
  els.error.hidden = true;
  els.status.textContent = message;
  syncUI();
  updatePreloadUI();
}

function showError(error) {
  state.loading = false;
  state.failed = true;
  els.loading.hidden = true;
  els.error.hidden = false;
  els.errorText.textContent = error && error.message
    ? `错误信息：${error.message}`
    : '请检查 assets/ebook/pages/ 中的图片是否完整。';
  els.status.textContent = '页面载入失败。';
  syncUI();
  updatePreloadUI();
}

function renderOutline() {
  const chapters = Array.isArray(DATA && DATA.chapters) ? DATA.chapters : [];
  const desktop = chapters.map((chapter, index) => `
    <button type="button" data-book-page="${chapter.start}" data-chapter-id="${escapeHtml(chapter.id)}">
      <span class="ebook-outline__no">${String(index + 1).padStart(2, '0')}</span>
      <span>${escapeHtml(chapter.name)} <small>${chapter.count} 条语法</small></span>
      <span class="ebook-outline__page">p.${chapter.start}</span>
    </button>`).join('');
  const drawer = chapters.map((chapter) => `
    <button type="button" data-book-page="${chapter.start}">
      <strong>${escapeHtml(chapter.name)}</strong>
      <span>书页 ${chapter.start}–${chapter.end} / ${chapter.count} 条</span>
    </button>`).join('');
  els.chapterOutline.innerHTML = desktop;
  els.drawerOutline.innerHTML = drawer;
}

function updateOutlineState() {
  const pageNumber = state.page;
  els.chapterOutline.querySelectorAll('[data-book-page]').forEach((button) => {
    const active = Number(button.dataset.bookPage) === pageNumber;
    button.classList.toggle('is-current', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function availableStageWidth() {
  const style = getComputedStyle(els.stage);
  const horizontalPadding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  return Math.max(220, els.stage.clientWidth - horizontalPadding);
}

function applyImageSize() {
  const width = Math.max(1, Math.floor(availableStageWidth() * state.zoom));
  els.image.style.width = `${width}px`;
  els.image.style.height = 'auto';
  els.shell.style.minHeight = `${Math.max(320, Math.ceil(width * state.imageRatio + 24))}px`;
}

function normalizePreloadValue(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) ? clamp(number, PRELOAD_MIN, PRELOAD_MAX) : fallback;
}

function loadPreloadSettings() {
  try {
    const raw = window.localStorage.getItem(PRELOAD_STORAGE_KEY);
    if (!raw) return { ...PRELOAD_DEFAULTS };
    const parsed = JSON.parse(raw);
    return {
      before: normalizePreloadValue(parsed && parsed.before, PRELOAD_DEFAULTS.before),
      after: normalizePreloadValue(parsed && parsed.after, PRELOAD_DEFAULTS.after),
    };
  } catch {
    return { ...PRELOAD_DEFAULTS };
  }
}

function persistPreloadSettings() {
  try {
    window.localStorage.setItem(PRELOAD_STORAGE_KEY, JSON.stringify(preloadSettings));
  } catch {
    // localStorage can be unavailable in private contexts; in-memory settings still apply.
  }
}

function preloadWindowFor(currentPage = state.page) {
  const current = clamp(Math.trunc(currentPage), 1, PAGE_COUNT);
  const start = clamp(current - preloadSettings.before, 1, PAGE_COUNT);
  const end = clamp(current + preloadSettings.after, 1, PAGE_COUNT);
  const pages = [];
  const maxDistance = Math.max(preloadSettings.before, preloadSettings.after);
  for (let distance = 1; distance <= maxDistance; distance += 1) {
    const forward = current + distance;
    if (forward <= end) pages.push(forward);
    const backward = current - distance;
    if (backward >= start) pages.push(backward);
  }
  return { current, start, end, pages };
}

function isPageInsidePreloadWindow(pageNumber) {
  const windowInfo = preloadWindowFor();
  return pageNumber >= windowInfo.start && pageNumber <= windowInfo.end;
}

function cancelPreloadIdle() {
  if (state.preload.idleHandle === null) return;
  if (state.preload.idleKind === 'idle' && typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(state.preload.idleHandle);
  } else {
    window.clearTimeout(state.preload.idleHandle);
  }
  state.preload.idleHandle = null;
  state.preload.idleKind = null;
}

function schedulePreloadIdle(callback) {
  cancelPreloadIdle();
  if (typeof window.requestIdleCallback === 'function') {
    state.preload.idleKind = 'idle';
    state.preload.idleHandle = window.requestIdleCallback(callback, { timeout: 500 });
  } else {
    state.preload.idleKind = 'timeout';
    state.preload.idleHandle = window.setTimeout(callback, 80);
  }
}

function cancelPreloadStartTimer() {
  if (state.preload.startTimer !== null) {
    window.clearTimeout(state.preload.startTimer);
    state.preload.startTimer = null;
  }
  state.preload.delayMessage = '';
}

function preloadNetworkPolicy() {
  if (document.hidden) {
    return { blocked: true, delay: 0, reason: '页面不可见，预加载已暂停。' };
  }
  if (networkConnection && networkConnection.saveData) {
    return { blocked: true, delay: 0, reason: '已启用 Save-Data，自动预加载已暂停。' };
  }
  const effectiveType = String(networkConnection && networkConnection.effectiveType || '').toLowerCase();
  if (effectiveType === 'slow-2g' || effectiveType === '2g') {
    return { blocked: true, delay: 0, reason: '当前网络较慢，自动预加载已暂停。' };
  }
  if (effectiveType === '3g') {
    return { blocked: false, delay: PRELOAD_SLOW_DELAY_MS, reason: '' };
  }
  return { blocked: false, delay: PRELOAD_NORMAL_DELAY_MS, reason: '' };
}

function schedulePreloadStart() {
  cancelPreloadStartTimer();
  if (state.loading || state.failed) {
    updatePreloadUI();
    return;
  }
  if (!state.preload.queue.length) {
    state.preload.pauseReason = '';
    updatePreloadUI();
    return;
  }
  const policy = preloadNetworkPolicy();
  if (policy.blocked) {
    state.preload.pauseReason = policy.reason;
    cancelPreloadIdle();
    updatePreloadUI();
    return;
  }
  state.preload.pauseReason = '';

  const generation = state.preload.generation;
  state.preload.delayMessage = policy.delay === PRELOAD_SLOW_DELAY_MS
    ? '当前网络较慢，稍后开始预加载。'
    : '当前页稳定后开始预加载。';
  state.preload.startTimer = window.setTimeout(() => {
    state.preload.startTimer = null;
    state.preload.delayMessage = '';
    if (generation !== state.preload.generation || document.hidden || state.loading || state.failed) {
      schedulePreloadStart();
      return;
    }
    scheduleNextPreload();
  }, policy.delay);
  updatePreloadUI();
}

function updatePreloadUI(message = '') {
  const windowInfo = preloadWindowFor();
  const windowLabel = `第 ${windowInfo.start}–${windowInfo.end} 页`;
  els.preloadWindows.forEach((element) => { element.textContent = windowLabel; });

  const warmed = windowInfo.pages.filter((pageNumber) => Boolean(state.preload.records.get(pageNumber)?.warmed)).length;
  const failed = windowInfo.pages.filter((pageNumber) => Boolean(state.preload.records.get(pageNumber)?.failed)).length;
  const target = windowInfo.pages.length;
  state.preload.warmedCount = warmed;
  state.preload.targetCount = target;

  let status = message;
  if (!status) {
    if (state.failed) status = '页面读取失败，预加载已暂停。';
    else if (target === 0) status = '已关闭相邻页面预加载。';
    else if (state.loading) status = '当前页优先，预加载待命。';
    else if (state.preload.pauseReason) status = state.preload.pauseReason;
    else if (state.preload.running) status = `正在预热第 ${state.preload.runningPage} 页（${warmed}/${target}）。`;
    else if (state.preload.startTimer !== null) status = state.preload.delayMessage;
    else if (state.preload.lastError) status = `部分页面预热失败，已完成 ${warmed}/${target}。`;
    else if (warmed >= target) status = `预加载完成：${warmed}/${target} 页。`;
    else status = `预加载窗口已更新：${warmed}/${target} 页。`;
  }

  els.preloadStatuses.forEach((element) => { element.textContent = status; });
  els.stage.dataset.preloadState = state.failed
    ? 'error'
    : target === 0
      ? 'off'
      : state.loading
        ? 'waiting-current'
        : state.preload.pauseReason
          ? 'paused'
          : state.preload.running
            ? 'warming'
            : state.preload.startTimer !== null
              ? 'delayed'
              : warmed >= target
                ? 'complete'
                : failed > 0
                  ? 'partial'
                  : 'idle';
  els.stage.dataset.preloadWarmed = String(warmed);
  els.stage.dataset.preloadTarget = String(target);
  els.stage.dataset.preloadWindow = `${windowInfo.start}-${windowInfo.end}`;
  els.stage.dataset.preloadGeneration = String(state.preload.generation);
}

function syncPreloadControls() {
  els.preloadInputs.forEach((input) => {
    const side = input.dataset.preloadInput;
    if (side === 'before' || side === 'after') input.value = String(preloadSettings[side]);
  });
  els.preloadOutputs.forEach((output) => {
    const side = output.dataset.preloadOutput;
    if (side === 'before' || side === 'after') output.textContent = String(preloadSettings[side]);
  });
  updatePreloadUI();
}

function pausePreloadForCurrentPage() {
  state.preload.generation += 1;
  state.preload.queue.length = 0;
  state.preload.lastError = '';
  state.preload.pauseReason = '';
  cancelPreloadStartTimer();
  cancelPreloadIdle();
  updatePreloadUI('当前页优先，预加载暂停。');
}

function prunePreloadRecords(allowedPages) {
  for (const [pageNumber, record] of state.preload.records) {
    if (allowedPages.has(pageNumber)) continue;
    state.preload.records.delete(pageNumber);
    record.image = null;
  }
}

function ensurePreloadRecord(pageNumber) {
  let record = state.preload.records.get(pageNumber);
  if (!record) {
    record = {
      image: null,
      imagePromise: null,
      warmed: false,
      warming: false,
      failed: false,
      lastUsed: performance.now(),
    };
    state.preload.records.set(pageNumber, record);
  }
  return record;
}

function fetchPageImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      const decoded = typeof image.decode === 'function' ? image.decode().catch(() => {}) : Promise.resolve();
      decoded.then(() => resolve(image));
    };
    image.onerror = () => reject(new Error(`无法读取 ${url}`));
    image.src = url;
  });
}

async function warmPreloadPage(pageNumber, record) {
  if (record.warmed) return record.warmed;
  if (!record.imagePromise) record.imagePromise = fetchPageImage(pageImageUrl(pageNumber));
  const image = await record.imagePromise;
  if (!isPageInsidePreloadWindow(pageNumber)) {
    record.image = null;
    return false;
  }
  record.image = image;
  record.warmed = true;
  record.failed = false;
  record.warming = false;
  record.lastUsed = performance.now();
  return true;
}

function runNextPreload(generation) {
  if (generation !== state.preload.generation) {
    scheduleNextPreload();
    return;
  }
  if (state.preload.running || state.loading || state.failed || state.preload.pauseReason || state.preload.startTimer !== null || document.hidden) return;

  let pageNumber = null;
  let record = null;
  while (state.preload.queue.length) {
    const candidate = state.preload.queue.shift();
    const candidateRecord = ensurePreloadRecord(candidate);
    if (candidateRecord.warmed || candidateRecord.warming || candidateRecord.failed) continue;
    pageNumber = candidate;
    record = candidateRecord;
    break;
  }
  if (pageNumber === null || !record) {
    updatePreloadUI();
    return;
  }

  state.preload.running = true;
  state.preload.runningPage = pageNumber;
  record.warming = true;
  updatePreloadUI();

  warmPreloadPage(pageNumber, record)
    .then((warmed) => {
      if (!warmed && !record.warmed) record.imagePromise = null;
    })
    .catch((error) => {
      record.failed = true;
      record.imagePromise = null;
      if (isPageInsidePreloadWindow(pageNumber)) {
        state.preload.lastError = error && error.message ? error.message : '页面预热失败';
      }
    })
    .finally(() => {
      record.warming = false;
      state.preload.running = false;
      state.preload.runningPage = null;
      updatePreloadUI();
      if (state.preload.startTimer === null) scheduleNextPreload();
    });
}

function scheduleNextPreload() {
  if (state.preload.running || state.preload.idleHandle !== null || !state.preload.queue.length ||
      state.loading || state.failed || state.preload.pauseReason ||
      state.preload.startTimer !== null || document.hidden) return;
  const generation = state.preload.generation;
  schedulePreloadIdle(() => {
    state.preload.idleHandle = null;
    state.preload.idleKind = null;
    if (generation !== state.preload.generation) {
      scheduleNextPreload();
      return;
    }
    runNextPreload(generation);
  });
}

function rebuildPreloadWindow({ start = true } = {}) {
  state.preload.generation += 1;
  cancelPreloadIdle();
  state.preload.lastError = '';
  const windowInfo = preloadWindowFor();
  const allowedPages = new Set([...windowInfo.pages, state.page]);
  prunePreloadRecords(allowedPages);
  state.preload.queue = windowInfo.pages.filter((pageNumber) => {
    const record = state.preload.records.get(pageNumber);
    return !record || (!record.warmed && !record.warming && !record.failed);
  });
  state.preload.targetCount = windowInfo.pages.length;
  state.preload.warmedCount = windowInfo.pages.filter((pageNumber) => state.preload.records.get(pageNumber)?.warmed).length;
  updatePreloadUI();
  if (start && !state.loading && !state.failed) schedulePreloadStart();
}

async function renderPage(options = {}) {
  const pageNumber = clamp(state.page, 1, PAGE_COUNT);
  const sequence = ++state.loadSequence;
  const scrollToTop = options.scrollToTop !== false;
  pausePreloadForCurrentPage();

  setLoading(`正在载入第 ${pageNumber} 页…`);

  try {
    const image = await fetchPageImage(pageImageUrl(pageNumber));
    if (sequence !== state.loadSequence) return;

    if (image.naturalWidth && image.naturalHeight) {
      state.imageRatio = image.naturalHeight / image.naturalWidth;
    }
    els.image.src = image.src;
    applyImageSize();
    if (scrollToTop) els.stage.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    setReady(`已载入教材第 ${pageNumber} 页。`);
    updateURL();
    rebuildPreloadWindow({ start: true });
  } catch (error) {
    if (sequence !== state.loadSequence) return;
    showError(error);
  }
}

function goToPage(pageNumber, options = {}) {
  const next = clamp(Math.trunc(Number(pageNumber)), 1, PAGE_COUNT);
  if (!Number.isFinite(next)) return;
  pausePreloadForCurrentPage();
  state.page = next;
  syncUI();
  updateURL();
  renderPage({ scrollToTop: options.scrollToTop !== false });
  if (options.focusStage) els.stage.focus();
}

function changeZoom(direction) {
  if (direction === 0) state.zoom = 1;
  else state.zoom = clamp(Number((state.zoom + direction * 0.15).toFixed(2)), 0.6, 3);
  applyImageSize();
  syncUI();
}

function changePage(delta) {
  goToPage(state.page + delta);
}

function handleOutlineClick(event) {
  const button = event.target.closest('[data-book-page]');
  if (!button) return;
  goToPage(Number(button.dataset.bookPage));
  const dialog = button.closest('dialog');
  if (dialog && dialog.open) dialog.close();
  els.stage.focus();
}

els.prev.addEventListener('click', () => changePage(-1));
els.next.addEventListener('click', () => changePage(1));
els.pageForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const next = Number(els.pageInput.value);
  if (!Number.isFinite(next)) {
    els.pageInput.value = String(state.page);
    return;
  }
  goToPage(next);
});
els.scrubber.addEventListener('input', () => {
  els.scrubberReadout.textContent = `第 ${els.scrubber.value} / ${PAGE_COUNT} 页`;
});
els.scrubber.addEventListener('change', () => goToPage(Number(els.scrubber.value)));
document.querySelectorAll('[data-zoom]').forEach((button) => {
  button.addEventListener('click', () => {
    const action = button.dataset.zoom;
    changeZoom(action === 'in' ? 1 : action === 'out' ? -1 : 0);
  });
});

els.preloadInputs.forEach((input) => {
  input.addEventListener('input', () => {
    const side = input.dataset.preloadInput;
    if (side !== 'before' && side !== 'after') return;
    preloadSettings[side] = normalizePreloadValue(input.value, PRELOAD_DEFAULTS[side]);
    els.preloadInputs.forEach((otherInput) => {
      if (otherInput.dataset.preloadInput === side) otherInput.value = String(preloadSettings[side]);
    });
    els.preloadOutputs.forEach((output) => {
      if (output.dataset.preloadOutput === side) output.textContent = String(preloadSettings[side]);
    });
    updatePreloadUI('设置已更新，预加载窗口即将刷新。');
    window.clearTimeout(state.preload.settingsTimer);
    state.preload.settingsTimer = window.setTimeout(() => {
      persistPreloadSettings();
      rebuildPreloadWindow({ start: !state.loading });
    }, 120);
  });
});

els.preloadResets.forEach((button) => {
  button.addEventListener('click', () => {
    window.clearTimeout(state.preload.settingsTimer);
    preloadSettings.before = PRELOAD_DEFAULTS.before;
    preloadSettings.after = PRELOAD_DEFAULTS.after;
    persistPreloadSettings();
    syncPreloadControls();
    rebuildPreloadWindow({ start: !state.loading });
  });
});
els.retry.addEventListener('click', () => renderPage({ scrollToTop: true }));
if (els.firstPage) els.firstPage.addEventListener('click', () => goToPage(1, { focusStage: true }));
els.chapterOutline.addEventListener('click', handleOutlineClick);
els.drawerOutline.addEventListener('click', handleOutlineClick);
els.image.addEventListener('error', () => showError(new Error(`无法显示 ${fileNameFor(state.page)}`)));

if (els.downloadPdf) {
  els.downloadPdf.addEventListener('click', (event) => {
    if (els.downloadPdf.getAttribute('aria-disabled') === 'true') event.preventDefault();
  });
}

function handlePreloadNetworkChange() {
  cancelPreloadIdle();
  if (!state.loading && !state.failed) schedulePreloadStart();
}

if (networkConnection && typeof networkConnection.addEventListener === 'function') {
  networkConnection.addEventListener('change', handlePreloadNetworkChange);
}

els.fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (els.reader.requestFullscreen) await els.reader.requestFullscreen();
    else els.fullscreen.hidden = true;
  } catch (error) {
    console.warn('Fullscreen failed:', error);
  }
});

document.addEventListener('fullscreenchange', () => {
  const active = Boolean(document.fullscreenElement);
  const label = els.fullscreen.querySelector('.reader-btn-label');
  if (label) label.textContent = active ? '退出' : '全屏';
  els.fullscreen.setAttribute('aria-label', active ? '退出全屏' : '进入全屏');
  window.setTimeout(applyImageSize, 120);
});

if (!els.reader.requestFullscreen) {
  els.fullscreen.hidden = true;
}

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
  if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
    event.preventDefault();
    changePage(-1);
  } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
    event.preventDefault();
    changePage(1);
  } else if (event.key === 'Home') {
    event.preventDefault();
    goToPage(1);
  } else if (event.key === 'End') {
    event.preventDefault();
    goToPage(PAGE_COUNT);
  }
});

window.addEventListener('resize', () => {
  window.clearTimeout(state.resizeTimer);
  state.resizeTimer = window.setTimeout(applyImageSize, 180);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelPreloadStartTimer();
    cancelPreloadIdle();
    state.preload.pauseReason = '页面不可见，预加载已暂停。';
    updatePreloadUI();
  } else {
    state.preload.pauseReason = '';
    if (!state.loading && !state.failed) schedulePreloadStart();
  }
});

window.addEventListener('beforeunload', () => {
  window.clearTimeout(state.preload.settingsTimer);
  cancelPreloadStartTimer();
  cancelPreloadIdle();
  if (networkConnection && typeof networkConnection.removeEventListener === 'function') {
    networkConnection.removeEventListener('change', handlePreloadNetworkChange);
  }
  state.preload.records.clear();
});

els.pageInput.max = String(PAGE_COUNT);
els.pageTotal.textContent = `/ ${PAGE_COUNT}`;
els.scrubber.max = String(PAGE_COUNT);
renderOutline();
syncPreloadControls();
updateDownloadLink();
syncUI();
updateURL();
applyImageSize();
renderPage({ scrollToTop: true });