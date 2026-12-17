/* E-book reading surface: page images, gestures, pinch zoom, local persistent annotations & background preload. */
(function () {
  'use strict';

  const DATA = window.EBOOK_DATA;
  const SITE = window.NKGJ_SITE;
  const PAGE_COUNT = Number(DATA && DATA.printedPageCount) || 234;
  const IMAGE_BASE = DATA && typeof DATA.pageImageBase === 'string' ? DATA.pageImageBase : 'assets/ebook/pages/';
  const IMAGE_EXT = DATA && typeof DATA.pageImageExt === 'string' ? DATA.pageImageExt : 'webp';
  const IMAGE_VERSION = DATA && typeof DATA.pageImageVersion === 'string' ? DATA.pageImageVersion : '';
  const LEGACY_PAGE_OFFSET = 4;
  const DEFAULT_IMAGE_RATIO = 1683 / 1190;
  const PRELOAD_NORMAL_DELAY_MS = 1500;
  const PRELOAD_SLOW_DELAY_MS = 3000;

  const ANNOT_DB_NAME = 'nkgj-ebook-annotations-v1';
  const ANNOT_STORE = 'pages';
  const ANNOT_LS_PREFIX = 'nkgj-ebook-annot-page-';

  const els = {
    reader: document.getElementById('ebookReader'),
    stage: document.getElementById('readerStage'),
    pageWrap: document.getElementById('pageWrap'),
    image: document.getElementById('pageImage'),
    canvas: document.getElementById('annotationCanvas'),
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
    drawerDownload: document.getElementById('drawerDownloadLink'),
    retry: document.getElementById('retryPage'),
    firstPage: document.getElementById('firstPage'),
    fullscreen: document.getElementById('fullscreenToggle'),
    annotateToggle: document.getElementById('annotateToggle'),
    annotateBar: document.getElementById('annotateBar'),
    annotateToolBtns: Array.from(document.querySelectorAll('[data-annotate-tool]')),
    annotateSwatches: Array.from(document.querySelectorAll('[data-annotate-color]')),
    annotateColorPicker: document.getElementById('annotateColorPicker'),
    annotateSizeLabel: document.getElementById('annotateSizeLabel'),
    annotateSizeInput: document.getElementById('annotateSizeInput'),
    annotateSizeDot: document.getElementById('annotateSizeDot'),
    annotateSizeOutput: document.getElementById('annotateSizeOutput'),
    annotateMouseHint: document.getElementById('annotateMouseHint'),
    annotateUndoBtn: document.getElementById('annotateUndoBtn'),
    eraserCursor: document.getElementById('eraserCursor'),
    clearTrigger: document.getElementById('clearAnnotateTrigger'),
    clearMenu: document.getElementById('clearAnnotateMenu'),
    clearCurrentBtn: document.getElementById('clearCurrentPageBtn'),
    clearAllBtn: document.getElementById('clearAllPagesBtn'),
    clearAllDialog: document.getElementById('clearAllConfirmDialog'),
    clearAllDesc: document.getElementById('clearAllDialogDesc'),
    cancelClearAllBtn: document.getElementById('cancelClearAllBtn'),
    confirmClearAllBtn: document.getElementById('confirmClearAllBtn'),
  };

  const params = new URLSearchParams(window.location.search);
  const preloadSettings = SITE ? SITE.getPreloadSettings() : { before: 3, after: 5 };
  const state = {
    page: initialPage(),
    zoom: 1,
    loading: true,
    failed: false,
    loadSequence: 0,
    imageRatio: DEFAULT_IMAGE_RATIO,
    resizeTimer: 0,
    displayWidth: 0,
    displayHeight: 0,
    annotate: {
      active: false,
      tool: 'pen',
      color: '#e53935',
      penSize: 4,
      eraserSize: 20,
      strokes: [],
      cache: new Map(),
      drawing: false,
      pointerId: null,
      activeStroke: null,
      activeMode: 'pen',
      cursorInside: false,
    },
    preload: {
      generation: 0,
      records: new Map(),
      queue: [],
      idleHandle: null,
      idleKind: null,
      running: false,
      startTimer: null,
      pauseReason: '',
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
      const converted = legacyPdfPage - LEGACY_PAGE_OFFSET;
      if (converted >= 1 && converted <= PAGE_COUNT) return converted;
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
    const url = DATA && typeof DATA.downloadUrl === 'string' ? DATA.downloadUrl.trim() : '';
    [els.downloadPdf, els.drawerDownload].forEach((link) => {
      if (!link) return;
      if (url) {
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.removeAttribute('aria-disabled');
        link.textContent = '网盘下载';
      } else {
        link.removeAttribute('href');
        link.removeAttribute('target');
        link.setAttribute('aria-disabled', 'true');
        link.textContent = '网盘下载 · 待开放';
      }
    });
  }

  function updateURL() {
    const next = new URL(window.location.href);
    next.search = '';
    next.hash = '';
    next.searchParams.set('bookPage', String(state.page));
    try {
      window.history.replaceState(null, '', `${next.pathname}${next.search}`);
    } catch {}
  }

  function syncUI() {
    const pageNumber = state.page;
    els.stageLocation.textContent = `BOOK P.${padPage(pageNumber)} / ${PAGE_COUNT}`;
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
    if (els.annotateUndoBtn) els.annotateUndoBtn.disabled = state.annotate.strokes.length === 0;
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
  }

  function setReady(message) {
    state.loading = false;
    state.failed = false;
    els.loading.hidden = true;
    els.error.hidden = true;
    els.status.textContent = message;
    syncUI();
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
  }

  function renderOutline() {
    const chapters = Array.isArray(DATA && DATA.chapters) ? DATA.chapters : [];
    const desktop = chapters.map((chapter, index) => `
      <button type="button" data-book-page="${chapter.start}" data-end-page="${chapter.end}" data-chapter-id="${escapeHtml(chapter.id)}">
        <span class="ebook-outline__no">${String(index + 1).padStart(2, '0')}</span>
        <span>${escapeHtml(chapter.name)} <small>${chapter.count} 条语法</small></span>
        <span class="ebook-outline__page">p.${chapter.start}</span>
      </button>`).join('');
    const drawer = chapters.map((chapter) => `
      <button type="button" data-book-page="${chapter.start}" data-end-page="${chapter.end}">
        <strong>${escapeHtml(chapter.name)}</strong>
        <span>书页 ${chapter.start}–${chapter.end} / ${chapter.count} 条</span>
      </button>`).join('');
    els.chapterOutline.innerHTML = desktop;
    els.drawerOutline.innerHTML = drawer;
  }

  function updateOutlineState() {
    const pageNumber = state.page;
    const syncButtons = (container) => {
      if (!container) return;
      const buttons = Array.from(container.querySelectorAll('[data-book-page]'));
      let matched = null;
      for (const button of buttons) {
        const start = Number(button.dataset.bookPage);
        const end = Number(button.dataset.endPage) || start;
        if (pageNumber >= start && pageNumber <= end) {
          matched = button;
        }
      }
      if (!matched) {
        for (const button of buttons) {
          const start = Number(button.dataset.bookPage);
          if (start <= pageNumber) matched = button;
        }
      }
      buttons.forEach((button) => {
        const active = button === matched;
        button.classList.toggle('is-current', active);
        if (active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
    };
    syncButtons(els.chapterOutline);
    syncButtons(els.drawerOutline);
  }

  function availableStageWidth() {
    const style = getComputedStyle(els.stage);
    const horizontalPadding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    return Math.max(220, els.stage.clientWidth - horizontalPadding);
  }

  function applyImageSize() {
    const width = Math.max(1, Math.floor(availableStageWidth() * state.zoom));
    const height = Math.max(1, Math.round(width * state.imageRatio));
    state.displayWidth = width;
    state.displayHeight = height;
    els.image.style.width = `${width}px`;
    els.image.style.height = 'auto';
    els.shell.style.minHeight = `${Math.max(320, height + 24)}px`;
    resizeAndRedrawAnnotations();
  }

  // -------------------------------------------------------------------------
  // Local annotation persistence (IndexedDB with localStorage fallback)
  // -------------------------------------------------------------------------
  const AnnotationStore = (() => {
    let dbPromise = null;

    function openDB() {
      if (dbPromise) return dbPromise;
      if (!('indexedDB' in window)) return Promise.resolve(null);
      dbPromise = new Promise((resolve) => {
        try {
          const req = window.indexedDB.open(ANNOT_DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(ANNOT_STORE)) {
              db.createObjectStore(ANNOT_STORE, { keyPath: 'page' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      return dbPromise;
    }

    function lsKey(page) {
      return `${ANNOT_LS_PREFIX}${page}`;
    }

    async function loadPage(page) {
      const db = await openDB();
      if (db) {
        const data = await new Promise((resolve) => {
          try {
            const tx = db.transaction(ANNOT_STORE, 'readonly');
            const req = tx.objectStore(ANNOT_STORE).get(page);
            req.onsuccess = () => resolve(req.result && Array.isArray(req.result.strokes) ? req.result.strokes : []);
            req.onerror = () => resolve([]);
          } catch {
            resolve([]);
          }
        });
        return data;
      }
      try {
        const raw = localStorage.getItem(lsKey(page));
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }

    async function savePage(page, strokes) {
      const clean = Array.isArray(strokes) ? strokes : [];
      const db = await openDB();
      if (db) {
        await new Promise((resolve) => {
          try {
            const tx = db.transaction(ANNOT_STORE, 'readwrite');
            const store = tx.objectStore(ANNOT_STORE);
            if (clean.length) store.put({ page, strokes: clean, updatedAt: Date.now() });
            else store.delete(page);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          } catch {
            resolve();
          }
        });
        return;
      }
      try {
        if (clean.length) localStorage.setItem(lsKey(page), JSON.stringify(clean));
        else localStorage.removeItem(lsKey(page));
      } catch {}
    }

    async function clearAll() {
      const db = await openDB();
      if (db) {
        await new Promise((resolve) => {
          try {
            const tx = db.transaction(ANNOT_STORE, 'readwrite');
            tx.objectStore(ANNOT_STORE).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          } catch {
            resolve();
          }
        });
      }
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const k = localStorage.key(i);
          if (k && k.startsWith(ANNOT_LS_PREFIX)) keys.push(k);
        }
        keys.forEach((k) => localStorage.removeItem(k));
      } catch {}
    }

    async function countAnnotatedPages() {
      const db = await openDB();
      if (db) {
        return new Promise((resolve) => {
          try {
            const tx = db.transaction(ANNOT_STORE, 'readonly');
            const req = tx.objectStore(ANNOT_STORE).count();
            req.onsuccess = () => resolve(Number(req.result) || 0);
            req.onerror = () => resolve(0);
          } catch {
            resolve(0);
          }
        });
      }
      let count = 0;
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const k = localStorage.key(i);
          if (k && k.startsWith(ANNOT_LS_PREFIX)) count += 1;
        }
      } catch {}
      return count;
    }

    return { loadPage, savePage, clearAll, countAnnotatedPages };
  })();

  // -------------------------------------------------------------------------
  // Annotation canvas rendering & drawing
  // -------------------------------------------------------------------------
  function drawStrokeOnCtx(ctx, stroke, width, height) {
    const pts = stroke && stroke.points;
    if (!pts || !pts.length) return;
    const isEraser = stroke.tool === 'eraser';
    const pxWidth = Math.max(1, (stroke.sizeRatio || 0.005) * width);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = pxWidth;
    if (isEraser) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.fillStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color || '#e53935';
      ctx.fillStyle = stroke.color || '#e53935';
    }

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0][0] * width, pts[0][1] * height, pxWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0][0] * width, pts[0][1] * height);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = ((pts[i][0] + pts[i + 1][0]) * 0.5) * width;
      const midY = ((pts[i][1] + pts[i + 1][1]) * 0.5) * height;
      ctx.quadraticCurveTo(pts[i][0] * width, pts[i][1] * height, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last[0] * width, last[1] * height);
    ctx.stroke();
    ctx.restore();
  }

  function redrawAnnotations() {
    if (!els.canvas) return;
    const w = state.displayWidth || els.image.clientWidth || 1;
    const h = state.displayHeight || els.image.clientHeight || 1;
    const ctx = els.canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (const stroke of state.annotate.strokes) {
      drawStrokeOnCtx(ctx, stroke, w, h);
    }
    if (state.annotate.activeStroke) {
      drawStrokeOnCtx(ctx, state.annotate.activeStroke, w, h);
    }
  }

  function resizeAndRedrawAnnotations() {
    if (!els.canvas) return;
    const w = state.displayWidth || els.image.clientWidth || 1;
    const h = state.displayHeight || els.image.clientHeight || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.max(1, Math.round(w * dpr));
    const targetH = Math.max(1, Math.round(h * dpr));
    if (els.canvas.width !== targetW || els.canvas.height !== targetH) {
      els.canvas.width = targetW;
      els.canvas.height = targetH;
    }
    redrawAnnotations();
  }

  async function loadAnnotationsForPage(pageNumber) {
    if (state.annotate.cache.has(pageNumber)) {
      state.annotate.strokes = state.annotate.cache.get(pageNumber).map((s) => ({
        ...s,
        points: s.points.map((p) => [p[0], p[1]]),
      }));
    } else {
      const loaded = await AnnotationStore.loadPage(pageNumber);
      if (state.page !== pageNumber) return;
      state.annotate.cache.set(pageNumber, loaded);
      state.annotate.strokes = loaded.map((s) => ({
        ...s,
        points: s.points.map((p) => [p[0], p[1]]),
      }));
    }
    if (els.annotateUndoBtn) els.annotateUndoBtn.disabled = state.annotate.strokes.length === 0;
    redrawAnnotations();
  }

  function persistCurrentAnnotations() {
    const pageNumber = state.page;
    const snapshot = state.annotate.strokes.map((s) => ({
      tool: s.tool,
      color: s.color,
      sizeRatio: s.sizeRatio,
      points: s.points.map((p) => [p[0], p[1]]),
    }));
    state.annotate.cache.set(pageNumber, snapshot);
    if (els.annotateUndoBtn) els.annotateUndoBtn.disabled = snapshot.length === 0;
    return AnnotationStore.savePage(pageNumber, snapshot);
  }

  function currentToolSize() {
    return state.annotate.tool === 'eraser' ? state.annotate.eraserSize : state.annotate.penSize;
  }

  function updateEraserCursor(clientX, clientY, visible) {
    if (!els.eraserCursor || !els.canvas) return;
    if (!visible || !state.annotate.active) {
      els.eraserCursor.hidden = true;
      return;
    }
    const rect = els.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      els.eraserCursor.hidden = true;
      return;
    }
    const diameter = state.annotate.eraserSize;
    els.eraserCursor.style.width = `${diameter}px`;
    els.eraserCursor.style.height = `${diameter}px`;
    els.eraserCursor.style.left = `${x}px`;
    els.eraserCursor.style.top = `${y}px`;
    els.eraserCursor.hidden = false;
  }

  function hideEraserCursor() {
    state.annotate.cursorInside = false;
    if (els.reader) els.reader.classList.remove('is-erasing-now');
    if (els.eraserCursor) els.eraserCursor.hidden = true;
  }

  function syncAnnotateControls() {
    const isEraser = state.annotate.tool === 'eraser';
    const currentSize = currentToolSize();

    if (els.reader) {
      els.reader.classList.toggle('is-annotating', state.annotate.active);
      els.reader.classList.toggle('is-eraser', state.annotate.active && isEraser);
    }
    if (els.annotateToggle) els.annotateToggle.setAttribute('aria-pressed', String(state.annotate.active));
    if (els.annotateBar) els.annotateBar.hidden = !state.annotate.active;
    if (!state.annotate.active || (!isEraser && !state.annotate.drawing)) {
      if (els.eraserCursor && (!isEraser || !state.annotate.active)) els.eraserCursor.hidden = true;
    }

    els.annotateToolBtns.forEach((btn) => {
      const active = btn.dataset.annotateTool === state.annotate.tool;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    els.annotateSwatches.forEach((swatch) => {
      const active = swatch.dataset.annotateColor.toLowerCase() === state.annotate.color.toLowerCase();
      swatch.classList.toggle('is-active', active);
      swatch.setAttribute('aria-pressed', String(active));
    });
    if (els.annotateColorPicker) els.annotateColorPicker.value = state.annotate.color;

    if (els.annotateSizeLabel) els.annotateSizeLabel.textContent = isEraser ? '橡皮粗细' : '画笔粗细';
    if (els.annotateSizeInput) {
      els.annotateSizeInput.min = isEraser ? '8' : '1';
      els.annotateSizeInput.max = isEraser ? '64' : '24';
      els.annotateSizeInput.value = String(currentSize);
    }
    if (els.annotateSizeOutput) els.annotateSizeOutput.textContent = `${currentSize}px`;
    if (els.annotateSizeDot) {
      const dotSize = isEraser ? clamp(Math.round(currentSize * 0.34), 6, 18) : clamp(currentSize, 2, 18);
      els.annotateSizeDot.style.width = `${dotSize}px`;
      els.annotateSizeDot.style.height = `${dotSize}px`;
      els.annotateSizeDot.style.background = isEraser ? 'transparent' : state.annotate.color;
      els.annotateSizeDot.style.border = isEraser ? '1.5px solid var(--ef-ink)' : '0';
    }
    if (els.annotateMouseHint) {
      els.annotateMouseHint.textContent = isEraser
        ? '橡皮模式：左键与右键均为橡皮'
        : '画笔模式：左键画笔 · 右键橡皮（若与浏览器右键手势冲突，建议在浏览器关闭右键快捷手势或切换橡皮模式）';
    }
  }

  function canvasNormalizedPoint(event) {
    const rect = els.canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const nx = clamp((event.clientX - rect.left) / w, 0, 1);
    const ny = clamp((event.clientY - rect.top) / h, 0, 1);
    return [Number(nx.toFixed(5)), Number(ny.toFixed(5))];
  }

  function cancelActiveStroke() {
    if (!state.annotate.drawing) return;
    state.annotate.drawing = false;
    state.annotate.pointerId = null;
    state.annotate.activeStroke = null;
    if (els.reader) els.reader.classList.remove('is-erasing-now');
    if (state.annotate.tool !== 'eraser') hideEraserCursor();
    redrawAnnotations();
  }

  if (els.pageWrap) {
    els.pageWrap.addEventListener('contextmenu', (event) => {
      if (state.annotate.active) event.preventDefault();
    });
    els.pageWrap.addEventListener('mousedown', (event) => {
      if (state.annotate.active && event.button === 2) event.preventDefault();
    });
  }

  if (els.canvas) {
    els.canvas.addEventListener('pointerenter', (event) => {
      state.annotate.cursorInside = true;
      if (state.annotate.active && state.annotate.tool === 'eraser' && event.pointerType === 'mouse') {
        updateEraserCursor(event.clientX, event.clientY, true);
      }
    });

    els.canvas.addEventListener('pointerleave', () => {
      if (!state.annotate.drawing) hideEraserCursor();
    });

    els.canvas.addEventListener('pointerdown', (event) => {
      if (!state.annotate.active || state.loading || state.failed) return;
      if (event.pointerType === 'touch' && !event.isPrimary) {
        cancelActiveStroke();
        return;
      }

      let mode = state.annotate.tool;
      if (event.pointerType === 'mouse') {
        if (event.button === 2) {
          mode = 'eraser';
        } else if (event.button === 0) {
          mode = state.annotate.tool === 'eraser' ? 'eraser' : 'pen';
        } else {
          return;
        }
      } else if (event.button === 5) {
        mode = 'eraser';
      }

      event.preventDefault();
      try { els.canvas.setPointerCapture(event.pointerId); } catch {}

      const rect = els.canvas.getBoundingClientRect();
      const baseWidth = Math.max(1, rect.width);
      const effectivePx = mode === 'eraser' ? state.annotate.eraserSize : state.annotate.penSize;
      const pt = canvasNormalizedPoint(event);

      state.annotate.drawing = true;
      state.annotate.pointerId = event.pointerId;
      state.annotate.activeMode = mode;
      state.annotate.activeStroke = {
        tool: mode,
        color: state.annotate.color,
        sizeRatio: Number((effectivePx / baseWidth).toFixed(6)),
        points: [pt],
      };

      if (mode === 'eraser') {
        if (els.reader) els.reader.classList.add('is-erasing-now');
        updateEraserCursor(event.clientX, event.clientY, true);
      } else {
        if (els.eraserCursor) els.eraserCursor.hidden = true;
      }

      redrawAnnotations();
    });

    els.canvas.addEventListener('pointermove', (event) => {
      if (state.annotate.active) {
        const showEraserCircle = (state.annotate.drawing && state.annotate.activeMode === 'eraser')
          || (!state.annotate.drawing && state.annotate.tool === 'eraser' && event.pointerType === 'mouse');
        if (showEraserCircle) {
          updateEraserCursor(event.clientX, event.clientY, true);
        } else if (els.eraserCursor && !els.eraserCursor.hidden) {
          els.eraserCursor.hidden = true;
        }
      }

      if (!state.annotate.drawing || event.pointerId !== state.annotate.pointerId || !state.annotate.activeStroke) return;
      event.preventDefault();
      const pt = canvasNormalizedPoint(event);
      const pts = state.annotate.activeStroke.points;
      const last = pts[pts.length - 1];
      if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 0.0015) return;
      pts.push(pt);
      redrawAnnotations();
    });

    function finishStroke(event) {
      if (!state.annotate.drawing || event.pointerId !== state.annotate.pointerId) return;
      const finished = state.annotate.activeStroke;
      state.annotate.drawing = false;
      state.annotate.pointerId = null;
      state.annotate.activeStroke = null;
      if (els.reader) els.reader.classList.remove('is-erasing-now');

      if (event.pointerType !== 'mouse' || state.annotate.tool !== 'eraser') {
        if (els.eraserCursor) els.eraserCursor.hidden = true;
      } else {
        updateEraserCursor(event.clientX, event.clientY, true);
      }

      if (finished && finished.points.length) {
        state.annotate.strokes.push(finished);
        persistCurrentAnnotations();
      }
      redrawAnnotations();
    }

    els.canvas.addEventListener('pointerup', finishStroke);
    els.canvas.addEventListener('pointercancel', () => cancelActiveStroke());
  }

  // -------------------------------------------------------------------------
  // Touch gestures: swipe left/right to turn pages, 2-finger pinch to zoom
  // -------------------------------------------------------------------------
  const touchState = {
    mode: 'none', // 'none' | 'swipe' | 'pinch'
    startX: 0,
    startY: 0,
    startScrollLeft: 0,
    startDistance: 0,
    startZoom: 1,
    previewZoom: 1,
  };

  function distanceBetweenTouches(t1, t2) {
    return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
  }

  els.stage.addEventListener('touchstart', (event) => {
    if (event.touches.length === 2) {
      cancelActiveStroke();
      touchState.mode = 'pinch';
      touchState.startDistance = Math.max(1, distanceBetweenTouches(event.touches[0], event.touches[1]));
      touchState.startZoom = state.zoom;
      touchState.previewZoom = state.zoom;
      return;
    }
    if (event.touches.length === 1 && !state.annotate.active) {
      touchState.mode = 'swipe';
      touchState.startX = event.touches[0].clientX;
      touchState.startY = event.touches[0].clientY;
      touchState.startScrollLeft = els.stage.scrollLeft;
    } else {
      touchState.mode = 'none';
    }
  }, { passive: true });

  els.stage.addEventListener('touchmove', (event) => {
    if (touchState.mode === 'pinch' && event.touches.length === 2) {
      event.preventDefault();
      const dist = distanceBetweenTouches(event.touches[0], event.touches[1]);
      const nextZoom = clamp(Number((touchState.startZoom * (dist / touchState.startDistance)).toFixed(2)), 0.6, 3);
      touchState.previewZoom = nextZoom;
      const ratio = nextZoom / state.zoom;
      if (els.pageWrap) els.pageWrap.style.transform = `scale(${ratio})`;
      els.zoomValue.textContent = Math.abs(nextZoom - 1) < 0.001 ? '适宽' : `${Math.round(nextZoom * 100)}%`;
    }
  }, { passive: false });

  els.stage.addEventListener('touchend', (event) => {
    if (touchState.mode === 'pinch') {
      if (event.touches.length < 2) {
        if (els.pageWrap) els.pageWrap.style.transform = '';
        const prevZoom = state.zoom;
        state.zoom = touchState.previewZoom;
        applyImageSize();
        if (Math.abs(prevZoom) > 0.01) {
          const scaleFactor = state.zoom / prevZoom;
          els.stage.scrollLeft = Math.max(0, els.stage.scrollLeft * scaleFactor);
          els.stage.scrollTop = Math.max(0, els.stage.scrollTop * scaleFactor);
        }
        syncUI();
        touchState.mode = 'none';
      }
      return;
    }

    if (touchState.mode === 'swipe' && !state.annotate.active && event.changedTouches.length === 1) {
      const t = event.changedTouches[0];
      const dx = t.clientX - touchState.startX;
      const dy = t.clientY - touchState.startY;
      touchState.mode = 'none';
      if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) return;

      const maxScrollX = Math.max(0, els.stage.scrollWidth - els.stage.clientWidth);
      if (state.zoom > 1.03 && maxScrollX > 8) {
        const atLeftEdge = touchState.startScrollLeft <= 4;
        const atRightEdge = touchState.startScrollLeft >= maxScrollX - 4;
        if ((dx > 0 && !atLeftEdge) || (dx < 0 && !atRightEdge)) return;
      }

      if (dx < 0 && state.page < PAGE_COUNT) changePage(1);
      else if (dx > 0 && state.page > 1) changePage(-1);
    } else {
      touchState.mode = 'none';
    }
  }, { passive: true });

  // -------------------------------------------------------------------------
  // Background network-aware preload (controlled via settings.html)
  // -------------------------------------------------------------------------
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
  }

  function preloadNetworkPolicy() {
    if (document.hidden) return { blocked: true, delay: 0 };
    if (networkConnection && networkConnection.saveData) return { blocked: true, delay: 0 };
    const effectiveType = String(networkConnection && networkConnection.effectiveType || '').toLowerCase();
    if (effectiveType === 'slow-2g' || effectiveType === '2g') return { blocked: true, delay: 0 };
    if (effectiveType === '3g') return { blocked: false, delay: PRELOAD_SLOW_DELAY_MS };
    return { blocked: false, delay: PRELOAD_NORMAL_DELAY_MS };
  }

  function pausePreloadForCurrentPage() {
    state.preload.generation += 1;
    state.preload.queue.length = 0;
    state.preload.pauseReason = '';
    cancelPreloadStartTimer();
    cancelPreloadIdle();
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
      record = { image: null, imagePromise: null, warmed: false, warming: false, failed: false };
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
    if (record.warmed) return true;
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
    if (pageNumber === null || !record) return;

    state.preload.running = true;
    record.warming = true;
    warmPreloadPage(pageNumber, record)
      .then((warmed) => {
        if (!warmed && !record.warmed) record.imagePromise = null;
      })
      .catch(() => {
        record.failed = true;
        record.imagePromise = null;
      })
      .finally(() => {
        record.warming = false;
        state.preload.running = false;
        if (state.preload.startTimer === null) scheduleNextPreload();
      });
  }

  function scheduleNextPreload() {
    if (state.preload.running || state.preload.idleHandle !== null || !state.preload.queue.length
      || state.loading || state.failed || state.preload.pauseReason
      || state.preload.startTimer !== null || document.hidden) return;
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

  function schedulePreloadStart() {
    cancelPreloadStartTimer();
    if (state.loading || state.failed || !state.preload.queue.length) return;
    const policy = preloadNetworkPolicy();
    if (policy.blocked) {
      state.preload.pauseReason = 'paused';
      cancelPreloadIdle();
      return;
    }
    state.preload.pauseReason = '';
    const generation = state.preload.generation;
    state.preload.startTimer = window.setTimeout(() => {
      state.preload.startTimer = null;
      if (generation !== state.preload.generation || document.hidden || state.loading || state.failed) {
        schedulePreloadStart();
        return;
      }
      scheduleNextPreload();
    }, policy.delay);
  }

  function rebuildPreloadWindow({ start = true } = {}) {
    state.preload.generation += 1;
    cancelPreloadIdle();
    const windowInfo = preloadWindowFor();
    const allowedPages = new Set([...windowInfo.pages, state.page]);
    prunePreloadRecords(allowedPages);
    state.preload.queue = windowInfo.pages.filter((pageNumber) => {
      const record = state.preload.records.get(pageNumber);
      return !record || (!record.warmed && !record.warming && !record.failed);
    });
    if (start && !state.loading && !state.failed) schedulePreloadStart();
  }

  // -------------------------------------------------------------------------
  // Page rendering & navigation
  // -------------------------------------------------------------------------
  async function renderPage(options = {}) {
    const pageNumber = clamp(state.page, 1, PAGE_COUNT);
    const sequence = ++state.loadSequence;
    const scrollToTop = options.scrollToTop !== false;
    pausePreloadForCurrentPage();
    cancelActiveStroke();

    const cachedRecord = state.preload.records.get(pageNumber);
    const hasWarmImage = Boolean(cachedRecord && cachedRecord.warmed && cachedRecord.image);

    if (!hasWarmImage) {
      setLoading(`正在载入第 ${pageNumber} 页…`);
    }

    const annotPromise = loadAnnotationsForPage(pageNumber);

    try {
      const image = hasWarmImage
        ? cachedRecord.image
        : await fetchPageImage(pageImageUrl(pageNumber));
      if (sequence !== state.loadSequence) return;

      if (image.naturalWidth && image.naturalHeight) {
        state.imageRatio = image.naturalHeight / image.naturalWidth;
      }
      els.image.dataset.expectedPage = String(pageNumber);
      els.image.src = image.src;
      applyImageSize();
      await annotPromise;
      if (sequence !== state.loadSequence) return;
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
    if (state.annotate.activeStroke) {
      cancelActiveStroke();
    }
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

  // -------------------------------------------------------------------------
  // Toolbar, annotation controls & clear menu events
  // -------------------------------------------------------------------------
  function setClearMenuOpen(open) {
    if (!els.clearMenu || !els.clearTrigger) return;
    els.clearMenu.hidden = !open;
    els.clearTrigger.setAttribute('aria-expanded', String(open));
  }

  if (els.annotateToggle) {
    els.annotateToggle.addEventListener('click', () => {
      state.annotate.active = !state.annotate.active;
      if (!state.annotate.active) {
        cancelActiveStroke();
        hideEraserCursor();
      }
      syncAnnotateControls();
      els.status.textContent = state.annotate.active
        ? (state.annotate.tool === 'eraser'
          ? '批注模式已开启（橡皮）：左键与右键均为橡皮擦除。'
          : '批注模式已开启（画笔）：鼠标左键画笔、右键橡皮。')
        : '已退出批注模式。';
    });
  }

  els.annotateToolBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.annotate.tool = btn.dataset.annotateTool === 'eraser' ? 'eraser' : 'pen';
      syncAnnotateControls();
    });
  });

  els.annotateSwatches.forEach((swatch) => {
    swatch.addEventListener('click', () => {
      state.annotate.color = swatch.dataset.annotateColor;
      state.annotate.tool = 'pen';
      syncAnnotateControls();
    });
  });

  if (els.annotateColorPicker) {
    els.annotateColorPicker.addEventListener('input', () => {
      state.annotate.color = els.annotateColorPicker.value;
      state.annotate.tool = 'pen';
      syncAnnotateControls();
    });
  }

  if (els.annotateSizeInput) {
    els.annotateSizeInput.addEventListener('input', () => {
      if (state.annotate.tool === 'eraser') {
        state.annotate.eraserSize = clamp(Number(els.annotateSizeInput.value) || 20, 8, 64);
        if (els.eraserCursor && !els.eraserCursor.hidden) {
          els.eraserCursor.style.width = `${state.annotate.eraserSize}px`;
          els.eraserCursor.style.height = `${state.annotate.eraserSize}px`;
        }
      } else {
        state.annotate.penSize = clamp(Number(els.annotateSizeInput.value) || 4, 1, 24);
      }
      syncAnnotateControls();
    });
  }

  if (els.annotateUndoBtn) {
    els.annotateUndoBtn.addEventListener('click', () => {
      if (!state.annotate.strokes.length) return;
      state.annotate.strokes.pop();
      persistCurrentAnnotations();
      redrawAnnotations();
      syncUI();
      els.status.textContent = `已撤销第 ${state.page} 页最后一笔批注。`;
    });
  }

  if (els.clearTrigger && els.clearMenu) {
    els.clearTrigger.addEventListener('click', (event) => {
      event.stopPropagation();
      setClearMenuOpen(els.clearMenu.hidden);
    });
  }

  if (els.clearCurrentBtn) {
    els.clearCurrentBtn.addEventListener('click', async () => {
      setClearMenuOpen(false);
      state.annotate.strokes = [];
      state.annotate.activeStroke = null;
      await persistCurrentAnnotations();
      redrawAnnotations();
      syncUI();
      els.status.textContent = `已清空第 ${state.page} 页批注。`;
    });
  }

  if (els.clearAllBtn && els.clearAllDialog) {
    els.clearAllBtn.addEventListener('click', async () => {
      setClearMenuOpen(false);
      const count = await AnnotationStore.countAnnotatedPages();
      if (els.clearAllDesc) {
        els.clearAllDesc.textContent = count > 0
          ? `当前共有 ${count} 个书页保存了批注。此操作将永久删除所有本地批注且无法恢复，是否继续？`
          : '此操作将永久删除本地保存的全部书页批注，且无法恢复。';
      }
      if (typeof els.clearAllDialog.showModal === 'function') els.clearAllDialog.showModal();
    });
  }

  if (els.cancelClearAllBtn && els.clearAllDialog) {
    els.cancelClearAllBtn.addEventListener('click', () => {
      if (els.clearAllDialog.open) els.clearAllDialog.close();
    });
  }

  if (els.clearAllDialog) {
    els.clearAllDialog.addEventListener('click', (event) => {
      if (event.target === els.clearAllDialog && els.clearAllDialog.open) els.clearAllDialog.close();
    });
  }

  if (els.confirmClearAllBtn && els.clearAllDialog) {
    els.confirmClearAllBtn.addEventListener('click', async () => {
      await AnnotationStore.clearAll();
      state.annotate.cache.clear();
      state.annotate.strokes = [];
      state.annotate.activeStroke = null;
      redrawAnnotations();
      syncUI();
      if (els.clearAllDialog.open) els.clearAllDialog.close();
      els.status.textContent = '已清空全部书页的本地批注。';
    });
  }

  document.addEventListener('click', (event) => {
    if (els.clearMenu && !els.clearMenu.hidden && !event.target.closest('.reader-clear-wrap')) {
      setClearMenuOpen(false);
    }
  });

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

  els.retry.addEventListener('click', () => renderPage({ scrollToTop: true }));
  if (els.firstPage) els.firstPage.addEventListener('click', () => goToPage(1, { focusStage: true }));
  els.chapterOutline.addEventListener('click', handleOutlineClick);
  els.drawerOutline.addEventListener('click', handleOutlineClick);
  els.image.addEventListener('error', () => {
    const expected = Number(els.image.dataset.expectedPage || state.page);
    if (expected !== state.page) return;
    showError(new Error(`无法显示 ${fileNameFor(expected)}`));
  });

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
    if (event.key === 'Escape' && els.clearMenu && !els.clearMenu.hidden) {
      setClearMenuOpen(false);
      return;
    }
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
      state.preload.pauseReason = 'hidden';
    } else {
      state.preload.pauseReason = '';
      if (!state.loading && !state.failed) schedulePreloadStart();
    }
  });

  window.addEventListener('beforeunload', () => {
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
  updateDownloadLink();
  syncAnnotateControls();
  syncUI();
  updateURL();
  applyImageSize();
  renderPage({ scrollToTop: true });
})();
