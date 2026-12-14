/* E-book reading surface and printed-page deep links. */
import * as pdfjsLib from './vendor/pdfjs/pdf.min.mjs?v=2221020ea508';

const DATA = window.EBOOK_DATA;
const PAGE_COUNT = Number(DATA && DATA.totalPages) || 238;
const PRINTED_PAGE_COUNT = Number(DATA && DATA.printedPageCount) || 234;
const PAGE_OFFSET = Number(DATA && DATA.printedPageOffset) || 4;
const DEFAULT_PDF_PAGE = Number(DATA && DATA.defaultPdfPage) || PAGE_OFFSET + 1;
const RANGE_CHUNK_SIZE = 64 * 1024;
const PRELOAD_DEFAULTS = Object.freeze({ before: 3, after: 5 });
const PRELOAD_MIN = 0;
const PRELOAD_MAX = 10;
const PRELOAD_STORAGE_KEY = 'nkgj-ebook-preload-v1';
const PRELOAD_NORMAL_DELAY_MS = 1500;
const PRELOAD_SLOW_DELAY_MS = 3000;
const RASTER_CACHE_MAX_ENTRIES = 4;
const RASTER_CACHE_BUDGET_BYTES = window.matchMedia('(max-width: 719px), (pointer: coarse)').matches
  ? 16 * 1024 * 1024
  : 64 * 1024 * 1024;

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs?v=51a2fd1ea47f', import.meta.url).href;

const els = {
  reader: document.getElementById('ebookReader'),
  stage: document.getElementById('readerStage'),
  canvas: document.getElementById('pdfCanvas'),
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
  scrubber: document.getElementById('pageScrubber'),
  scrubberReadout: document.getElementById('scrubberReadout'),
  zoomValue: document.getElementById('zoomValue'),
  stageLocation: document.getElementById('stageLocation'),
  bookReadout: document.getElementById('bookPageReadout'),
  pdfReadout: document.getElementById('pdfPageReadout'),
  renderStateReadout: document.getElementById('renderStateReadout'),
  chapterOutline: document.getElementById('chapterOutline'),
  drawerOutline: document.getElementById('tocDrawerOutline'),
  downloadPdf: document.getElementById('downloadPdfLink'),
  retry: document.getElementById('retryPdf'),
  fullscreen: document.getElementById('fullscreenToggle'),
  jumpToc: document.getElementById('jumpToc'),
  preloadInputs: Array.from(document.querySelectorAll('[data-preload-input]')),
  preloadOutputs: Array.from(document.querySelectorAll('[data-preload-output]')),
  preloadWindows: Array.from(document.querySelectorAll('[data-preload-window]')),
  preloadStatuses: Array.from(document.querySelectorAll('[data-preload-status]')),
  preloadResets: Array.from(document.querySelectorAll('[data-reset-preload]')),
};

const ctx = els.canvas.getContext('2d', { alpha: false });
const params = new URLSearchParams(window.location.search);
const preloadSettings = loadPreloadSettings();
const state = {
  pdfPage: initialPdfPage(),
  zoom: 1,
  pdfDoc: null,
  loadingTask: null,
  renderTask: null,
  renderSequence: 0,
  loading: true,
  failed: false,
  resizeTimer: 0,
  currentRasterSignature: '',
  rasterCache: new Map(),
  rasterCacheBytes: 0,
  snapshotHandle: null,
  snapshotKind: null,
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

const resolver = document.createElement('a');

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function numericParam(name) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.trunc(value) : null;
}

function initialPdfPage() {
  const bookPage = numericParam('bookPage');
  if (bookPage !== null && bookPage >= 1 && bookPage <= PRINTED_PAGE_COUNT) {
    return bookPage + PAGE_OFFSET;
  }
  const pdfPage = numericParam('page');
  if (pdfPage !== null && pdfPage >= 1 && pdfPage <= PAGE_COUNT) {
    return pdfPage;
  }
  return clamp(DEFAULT_PDF_PAGE, 1, PAGE_COUNT);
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

function bookPageFor(pdfPage) {
  const bookPage = pdfPage - PAGE_OFFSET;
  return bookPage >= 1 && bookPage <= PRINTED_PAGE_COUNT ? bookPage : null;
}

function resolveAssetUrl(value) {
  resolver.href = value;
  return resolver.href;
}

function pdfSource() {
  const preferred = DATA && typeof DATA.pdfUrl === 'string' ? DATA.pdfUrl.trim() : '';
  const fallback = DATA && DATA.localPdfUrl ? DATA.localPdfUrl : '新高考日语知识总结与练习.pdf';
  return resolveAssetUrl(preferred || fallback);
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
  const bookPage = bookPageFor(state.pdfPage);
  if (bookPage) next.searchParams.set('bookPage', String(bookPage));
  else next.searchParams.set('page', String(state.pdfPage));
  try {
    window.history.replaceState(null, '', `${next.pathname}${next.search}`);
  } catch {
    // Local file previews may not allow updating history.
  }
}

function syncUI() {
  const bookPage = bookPageFor(state.pdfPage);
  const locationLabel = bookPage
    ? `BOOK P.${padPage(bookPage)} / PDF ${padPage(state.pdfPage)}`
    : `FRONT MATTER / PDF ${padPage(state.pdfPage)}`;

  els.stageLocation.textContent = locationLabel;
  if (document.activeElement !== els.pageInput) {
    els.pageInput.value = bookPage ? String(bookPage) : '';
  }
  els.pageInput.placeholder = bookPage ? String(bookPage) : '目录';
  els.bookReadout.textContent = bookPage ? String(bookPage) : '—';
  els.pdfReadout.textContent = `${state.pdfPage} / ${PAGE_COUNT}`;
  els.scrubber.value = String(state.pdfPage);
  els.scrubberReadout.textContent = `PDF ${state.pdfPage} / ${PAGE_COUNT}`;
  els.prev.disabled = state.pdfPage <= 1;
  els.next.disabled = state.pdfPage >= PAGE_COUNT;
  els.zoomValue.textContent = Math.abs(state.zoom - 1) < 0.001 ? '适宽' : `${Math.round(state.zoom * 100)}%`;
  els.renderStateReadout.textContent = state.failed ? '读取失败' : state.loading ? '载入中' : '已载入';
  els.canvas.setAttribute('aria-label', bookPage
    ? `教材第 ${bookPage} 页，PDF 第 ${state.pdfPage} 页`
    : `PDF 前置页第 ${state.pdfPage} 页`);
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
    : '请检查 PDF 地址，或在本地启动 HTTP 服务后重试。';
  els.status.textContent = 'PDF 载入失败。';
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
  const bookPage = bookPageFor(state.pdfPage);
  els.chapterOutline.querySelectorAll('[data-book-page]').forEach((button) => {
    const active = bookPage !== null && Number(button.dataset.bookPage) === bookPage;
    button.classList.toggle('is-current', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function availableCanvasWidth() {
  const style = getComputedStyle(els.stage);
  const horizontalPadding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  return Math.max(220, els.stage.clientWidth - horizontalPadding);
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

function preloadWindowFor(currentPage = state.pdfPage) {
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

function currentRasterSignature() {
  return `${Math.round(availableCanvasWidth() * state.zoom)}x${Math.min(window.devicePixelRatio || 1, 2)}`;
}

function updateRasterDebug() {
  els.stage.dataset.rasterCacheBytes = String(state.rasterCacheBytes);
  els.stage.dataset.rasterCacheEntries = String(state.rasterCache.size);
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
  const windowLabel = `PDF ${windowInfo.start}–${windowInfo.end}`;
  els.preloadWindows.forEach((element) => { element.textContent = windowLabel; });

  const warmed = windowInfo.pages.filter((pageNumber) => Boolean(state.preload.records.get(pageNumber)?.warmed)).length;
  const failed = windowInfo.pages.filter((pageNumber) => Boolean(state.preload.records.get(pageNumber)?.failed)).length;
  const target = windowInfo.pages.length;
  state.preload.warmedCount = warmed;
  state.preload.targetCount = target;

  let status = message;
  if (!status) {
    if (state.failed) status = 'PDF 读取失败，预加载已暂停。';
    else if (target === 0) status = '已关闭相邻页面预加载。';
    else if (state.loading) status = '当前页优先，预加载待命。';
    else if (state.preload.pauseReason) status = state.preload.pauseReason;
    else if (state.preload.running) status = `正在预热 PDF ${state.preload.runningPage}（${warmed}/${target}）。`;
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
  updateRasterDebug();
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
    try { record.page?.cleanup(); } catch {}
  }
}

function ensurePreloadRecord(pageNumber) {
  let record = state.preload.records.get(pageNumber);
  if (!record) {
    record = {
      page: null,
      pagePromise: null,
      warmed: false,
      warming: false,
      failed: false,
      lastUsed: performance.now(),
    };
    state.preload.records.set(pageNumber, record);
  }
  return record;
}

async function warmPreloadPage(pageNumber, record) {
  if (!state.pdfDoc || record.warmed) return record.warmed;
  if (!record.pagePromise) record.pagePromise = state.pdfDoc.getPage(pageNumber);
  const page = await record.pagePromise;
  record.page = page;
  if (!isPageInsidePreloadWindow(pageNumber)) {
    try { page.cleanup(); } catch {}
    return false;
  }
  await page.getOperatorList({ intent: 'display' });
  if (!isPageInsidePreloadWindow(pageNumber)) {
    try { page.cleanup(); } catch {}
    return false;
  }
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
    .catch((error) => {
      if (error && error.name === 'AbortException') return;
      record.failed = true;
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
  const allowedPages = new Set([...windowInfo.pages, state.pdfPage]);
  prunePreloadRecords(allowedPages);
  pruneRasterCache(allowedPages);
  state.preload.queue = windowInfo.pages.filter((pageNumber) => {
    const record = state.preload.records.get(pageNumber);
    return !record || (!record.warmed && !record.warming && !record.failed);
  });
  state.preload.targetCount = windowInfo.pages.length;
  state.preload.warmedCount = windowInfo.pages.filter((pageNumber) => state.preload.records.get(pageNumber)?.warmed).length;
  updatePreloadUI();
  if (start && !state.loading && !state.failed) schedulePreloadStart();
}
function releaseRasterSource(source) {
  if (!source) return;
  try {
    if (typeof source.close === 'function') source.close();
    else if ('width' in source && 'height' in source) {
      source.width = 0;
      source.height = 0;
    }
  } catch {}
}

function releaseRasterEntry(entry) {
  if (!entry) return;
  releaseRasterSource(entry.source);
  state.rasterCacheBytes = Math.max(0, state.rasterCacheBytes - entry.bytes);
}

function pruneRasterCache(allowedPages = null) {
  const signature = currentRasterSignature();
  for (const [pageNumber, entry] of state.rasterCache) {
    if ((allowedPages && !allowedPages.has(pageNumber)) || entry.signature !== signature) {
      state.rasterCache.delete(pageNumber);
      releaseRasterEntry(entry);
    }
  }
  while (state.rasterCache.size > RASTER_CACHE_MAX_ENTRIES || state.rasterCacheBytes > RASTER_CACHE_BUDGET_BYTES) {
    let oldestPage = null;
    let oldestEntry = null;
    for (const [pageNumber, entry] of state.rasterCache) {
      if (pageNumber === state.pdfPage && state.rasterCache.size > 1) continue;
      if (!oldestEntry || entry.lastUsed < oldestEntry.lastUsed) {
        oldestPage = pageNumber;
        oldestEntry = entry;
      }
    }
    if (oldestPage === null || !oldestEntry) break;
    state.rasterCache.delete(oldestPage);
    releaseRasterEntry(oldestEntry);
  }
  updateRasterDebug();
}

function clearRasterCache() {
  for (const entry of state.rasterCache.values()) releaseRasterEntry(entry);
  state.rasterCache.clear();
  state.rasterCacheBytes = 0;
  updateRasterDebug();
}

function cancelSnapshotTask() {
  if (state.snapshotHandle === null) return;
  if (state.snapshotKind === 'idle' && typeof window.cancelIdleCallback === 'function') {
    window.cancelIdleCallback(state.snapshotHandle);
  } else {
    window.clearTimeout(state.snapshotHandle);
  }
  state.snapshotHandle = null;
  state.snapshotKind = null;
}
function scheduleRasterSnapshot(pageNumber, signature) {
  cancelSnapshotTask();
  if (state.rasterCache.get(pageNumber)?.signature === signature) return;

  const callback = async () => {
    state.snapshotHandle = null;
    state.snapshotKind = null;
    if (state.pdfPage !== pageNumber || state.loading || currentRasterSignature() !== signature) return;

    const width = els.canvas.width;
    const height = els.canvas.height;
    const bytes = Math.max(1, width * height * 4);
    if (!width || !height || bytes > RASTER_CACHE_BUDGET_BYTES) return;

    let source = null;
    try {
      if (typeof window.createImageBitmap === 'function') source = await window.createImageBitmap(els.canvas);
    } catch {}
    if (!source) {
      try {
        const copy = document.createElement('canvas');
        copy.width = width;
        copy.height = height;
        copy.getContext('2d', { alpha: false }).drawImage(els.canvas, 0, 0);
        source = copy;
      } catch {
        return;
      }
    }

    if (state.pdfPage !== pageNumber || state.loading || currentRasterSignature() !== signature) {
      releaseRasterSource(source);
      return;
    }

    const previous = state.rasterCache.get(pageNumber);
    if (previous) {
      state.rasterCache.delete(pageNumber);
      releaseRasterEntry(previous);
    }
    state.rasterCache.set(pageNumber, {
      source,
      bytes,
      signature,
      lastUsed: performance.now(),
      width,
      height,
      cssWidth: els.canvas.style.width,
      cssHeight: els.canvas.style.height,
    });
    state.rasterCacheBytes += bytes;
    pruneRasterCache(new Set([...preloadWindowFor().pages, state.pdfPage]));
    updatePreloadUI();
  };

  if (typeof window.requestIdleCallback === 'function') {
    state.snapshotKind = 'idle';
    state.snapshotHandle = window.requestIdleCallback(callback, { timeout: 1000 });
  } else {
    state.snapshotKind = 'timeout';
    state.snapshotHandle = window.setTimeout(callback, 160);
  }
}

function restoreRasterPage(pageNumber) {
  const entry = state.rasterCache.get(pageNumber);
  if (!entry || entry.signature !== currentRasterSignature()) return false;

  state.renderSequence += 1;
  if (state.renderTask) {
    try { state.renderTask.cancel(); } catch {}
    state.renderTask = null;
  }
  els.canvas.width = entry.width;
  els.canvas.height = entry.height;
  els.canvas.style.width = entry.cssWidth || `${Math.floor(availableCanvasWidth() * state.zoom)}px`;
  els.canvas.style.height = entry.cssHeight || 'auto';
  const cssHeight = parseFloat(entry.cssHeight) || entry.height;
  els.shell.style.minHeight = `${Math.max(320, Math.ceil(cssHeight + 24))}px`;
  ctx.clearRect(0, 0, entry.width, entry.height);
  ctx.drawImage(entry.source, 0, 0);
  entry.lastUsed = performance.now();
  state.currentRasterSignature = entry.signature;
  const bookPage = bookPageFor(pageNumber);
  els.stage.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  setReady(bookPage
    ? `已从缓存恢复教材第 ${bookPage} 页，PDF 第 ${pageNumber} 页。`
    : `已从缓存恢复 PDF 前置页 ${pageNumber}。`);
  updateURL();
  return true;
}
async function renderPage(options = {}) {
  if (!state.pdfDoc) return;
  const pageNumber = clamp(state.pdfPage, 1, PAGE_COUNT);
  const sequence = ++state.renderSequence;
  const scrollToTop = options.scrollToTop !== false;
  pausePreloadForCurrentPage();

  if (state.renderTask) {
    try { state.renderTask.cancel(); } catch {}
    state.renderTask = null;
  }

  setLoading(`正在读取 PDF 第 ${pageNumber} 页…`);

  try {
    const page = await state.pdfDoc.getPage(pageNumber);
    if (sequence !== state.renderSequence) return;

    const baseViewport = page.getViewport({ scale: 1 });
    const cssWidth = availableCanvasWidth() * state.zoom;
    const cssHeight = cssWidth * (baseViewport.height / baseViewport.width);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewport = page.getViewport({ scale: (cssWidth / baseViewport.width) * dpr });
    const signature = `${Math.round(cssWidth)}x${dpr}`;

    els.canvas.width = Math.max(1, Math.floor(viewport.width));
    els.canvas.height = Math.max(1, Math.floor(viewport.height));
    els.canvas.style.width = `${Math.max(1, Math.floor(cssWidth))}px`;
    els.canvas.style.height = `${Math.max(1, Math.floor(cssHeight))}px`;
    els.shell.style.minHeight = `${Math.max(320, Math.ceil(cssHeight + 24))}px`;

    const renderTask = page.render({
      canvasContext: ctx,
      viewport,
      intent: 'display',
    });
    state.renderTask = renderTask;
    await renderTask.promise;
    if (sequence !== state.renderSequence) return;

    state.renderTask = null;
    state.currentRasterSignature = signature;
    if (scrollToTop) els.stage.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const bookPage = bookPageFor(pageNumber);
    setReady(bookPage
      ? `已载入教材第 ${bookPage} 页，PDF 第 ${pageNumber} 页。`
      : `已载入 PDF 前置页 ${pageNumber}。`);
    updateURL();
    rebuildPreloadWindow({ start: true });
    scheduleRasterSnapshot(pageNumber, signature);
  } catch (error) {
    if (error && error.name === 'RenderingCancelledException') return;
    if (sequence !== state.renderSequence) return;
    state.renderTask = null;
    showError(error);
  }
}

async function loadPdf() {
  state.renderSequence += 1;
  if (state.renderTask) {
    try { state.renderTask.cancel(); } catch {}
    state.renderTask = null;
  }
  pausePreloadForCurrentPage();
  cancelSnapshotTask();
  for (const record of state.preload.records.values()) {
    try { record.page?.cleanup(); } catch {}
  }
  state.preload.records.clear();
  state.preload.queue.length = 0;
  clearRasterCache();
  if (state.loadingTask) {
    try { await state.loadingTask.destroy(); } catch {}
    state.loadingTask = null;
  }
  state.pdfDoc = null;
  setLoading(`正在连接 PDF…`);

  const task = pdfjsLib.getDocument({
    url: pdfSource(),
    rangeChunkSize: RANGE_CHUNK_SIZE,
    disableRange: false,
    disableAutoFetch: true,
    disableStream: true,
  });
  state.loadingTask = task;

  try {
    state.pdfDoc = await task.promise;
    await renderPage({ scrollToTop: true });
  } catch (error) {
    if (error && error.name === 'AbortException') return;
    showError(error);
  }
}

function goToPdf(pageNumber, options = {}) {
  const next = clamp(Math.trunc(pageNumber), 1, PAGE_COUNT);
  if (!Number.isFinite(next)) return;
  pausePreloadForCurrentPage();
  state.pdfPage = next;
  syncUI();
  updateURL();
  if (state.pdfDoc) {
    if (restoreRasterPage(next)) rebuildPreloadWindow({ start: true });
    else renderPage({ scrollToTop: options.scrollToTop !== false });
  }
  if (options.focusStage) els.stage.focus();
}

function goToBookPage(bookPage) {
  const next = Number(bookPage);
  if (!Number.isFinite(next)) return;
  goToPdf(clamp(Math.trunc(next), 1, PRINTED_PAGE_COUNT) + PAGE_OFFSET);
}

function changeZoom(direction) {
  if (direction === 0) state.zoom = 1;
  else state.zoom = clamp(Number((state.zoom + direction * 0.15).toFixed(2)), 0.6, 3);
  cancelSnapshotTask();
  clearRasterCache();
  syncUI();
  if (state.pdfDoc) renderPage({ scrollToTop: false });
}

function changePage(delta) {
  goToPdf(state.pdfPage + delta);
}

function handleOutlineClick(event) {
  const button = event.target.closest('[data-book-page]');
  if (!button) return;
  goToBookPage(Number(button.dataset.bookPage));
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
    const current = bookPageFor(state.pdfPage);
    els.pageInput.value = current ? String(current) : '';
    return;
  }
  goToBookPage(next);
});
els.scrubber.addEventListener('input', () => {
  els.scrubberReadout.textContent = `PDF ${els.scrubber.value} / ${PAGE_COUNT}`;
});
els.scrubber.addEventListener('change', () => goToPdf(Number(els.scrubber.value)));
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
      if (state.pdfDoc) rebuildPreloadWindow({ start: !state.loading });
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
    if (state.pdfDoc) rebuildPreloadWindow({ start: !state.loading });
  });
});
els.retry.addEventListener('click', loadPdf);
els.jumpToc.addEventListener('click', () => goToPdf(1, { focusStage: true }));
els.chapterOutline.addEventListener('click', handleOutlineClick);
els.drawerOutline.addEventListener('click', handleOutlineClick);

if (els.downloadPdf) {
  els.downloadPdf.addEventListener('click', (event) => {
    if (els.downloadPdf.getAttribute('aria-disabled') === 'true') event.preventDefault();
  });
}

function handlePreloadNetworkChange() {
  cancelPreloadIdle();
  if (state.pdfDoc && !state.loading) schedulePreloadStart();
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
  window.setTimeout(() => {
    cancelSnapshotTask();
    clearRasterCache();
    if (state.pdfDoc) renderPage({ scrollToTop: false });
  }, 120);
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
    goToPdf(1);
  } else if (event.key === 'End') {
    event.preventDefault();
    goToPdf(PAGE_COUNT);
  }
});

window.addEventListener('resize', () => {
  window.clearTimeout(state.resizeTimer);
  state.resizeTimer = window.setTimeout(() => {
    cancelSnapshotTask();
    clearRasterCache();
    if (state.pdfDoc) renderPage({ scrollToTop: false });
  }, 180);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelPreloadStartTimer();
    cancelPreloadIdle();
    state.preload.pauseReason = '页面不可见，预加载已暂停。';
    updatePreloadUI();
  } else {
    state.preload.pauseReason = '';
    if (state.pdfDoc && !state.loading) schedulePreloadStart();
  }
});

window.addEventListener('beforeunload', () => {
  window.clearTimeout(state.preload.settingsTimer);
  cancelPreloadStartTimer();
  cancelPreloadIdle();
  cancelSnapshotTask();
  if (networkConnection && typeof networkConnection.removeEventListener === 'function') {
    networkConnection.removeEventListener('change', handlePreloadNetworkChange);
  }
  for (const record of state.preload.records.values()) {
    try { record.page?.cleanup(); } catch {}
  }
  state.preload.records.clear();
  clearRasterCache();
  if (state.loadingTask) {
    try { state.loadingTask.destroy(); } catch {}
  }
});

els.pageInput.max = String(PRINTED_PAGE_COUNT);
els.pageTotal.textContent = `/ ${PRINTED_PAGE_COUNT}`;
els.scrubber.max = String(PAGE_COUNT);
renderOutline();
syncPreloadControls();
updateDownloadLink();
syncUI();
updateURL();
loadPdf();
