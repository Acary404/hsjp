/* Public grammar index: filtering, romaji chapter URLs, lazy rendering, collapsible examples. */
(function () {
  'use strict';

  const DATA = window.GRAMMAR_DATA || [];
  const SITE = window.NKGJ_SITE;
  const CIRCLE = /[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/;
  const TITLE_HEAD = /^(?:[一二三四五六七八九十百]+、|◆|第[一二三四五六七八九十]+[章节]|（[一二三四五六七八九十]+）)/;
  const RULE = /^(接续|用法|意义|注意|注|区别|比较|说明|构成|结构|变化|活用)([：:])/;
  const KEY_POINT_PREFIX = /^(?:\d+[.．](?!\d)|[（(]\d+[）)]|[A-ZＡ-Ｚ][.．]|(?=[A-ZＡ-Ｚ][“"「（(]))/;
  const SHORT_LABEL_VERB = /(表示|意为|用于|强调|相当于|指|做|接|是|构成|多用)/;
  const AUXILIARY_LINE = /^(?:常用|注[：:\d]|如[：:]|图示[：:]|句式[：:])/;
  const MEANING_RULE = /^(用法|意义)([：:])/;

  const CHAPTER_ROMAJI = Object.freeze({
    '助词': 'jyoshi',
    '动词': 'doushi',
    '形容词': 'keiyoushi',
    '副词': 'fukushi',
    '连词': 'setsuzokushi',
    '助动词': 'jyodoushi',
    '连体词': 'rentaishi',
    '名词': 'meishi',
    '外来语': 'gairaigo',
    '敬体与敬语': 'keigo',
    '句型': 'bunkei',
    '感叹词': 'kandoushi',
    '日常交际表达': 'kaiwa',
  });
  const ROMAJI_TO_CHAPTER = Object.freeze(
    Object.fromEntries(Object.entries(CHAPTER_ROMAJI).map(([zh, slug]) => [slug, zh]))
  );

  const categories = [];
  const byId = new Map();
  let displayNo = 1;
  for (let c = 0; c < DATA.length; c += 1) {
    const source = DATA[c];
    const category = {
      index: c + 1,
      name: source.category,
      slug: CHAPTER_ROMAJI[source.category] || source.category,
      sections: [],
      count: 0,
    };
    for (const sourceSection of source.sections || []) {
      const sectionName = String(sourceSection.section || '').trim() || '综合句型';
      const section = { name: sectionName, items: [] };
      for (const item of sourceSection.items || []) {
        const copy = { ...item, category: source.category, section: sectionName, displayNo: displayNo++ };
        section.items.push(copy);
        category.count += 1;
        byId.set(copy.id, copy);
      }
      if (section.items.length) category.sections.push(section);
    }
    categories.push(category);
  }

  const allItems = Array.from(byId.values());
  const total = allItems.length;
  const params = new URLSearchParams(window.location.search);

  function resolveChapterParam(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (categories.some((c) => c.name === trimmed)) return trimmed;
    const mapped = ROMAJI_TO_CHAPTER[trimmed.toLowerCase()];
    if (mapped && categories.some((c) => c.name === mapped)) return mapped;
    return '';
  }

  const initialScope = params.get('scope') || '';
  const state = {
    q: (params.get('q') || '').slice(0, 160),
    scopeName: initialScope === 'examples' ? false : true,
    scopeExamples: initialScope === 'name' ? false : true,
    chapter: resolveChapterParam(params.get('chapter')),
    openId: null,
    collapseExamples: SITE ? SITE.getCollapseExamples() : (localStorage.getItem('nkgj-collapse-examples-v1') === 'true'),
  };

  const els = {
    search: document.getElementById('grammarSearch'),
    clear: document.getElementById('clearSearch'),
    count: document.getElementById('resultCount'),
    results: document.getElementById('grammarResults'),
    scopeToggle: document.getElementById('searchScopeToggle'),
    scopeMenu: document.getElementById('searchScopeMenu'),
    scopeHint: document.getElementById('searchScopeHint'),
    scopeCheckboxes: Array.from(document.querySelectorAll('input[name="searchField"]')),
    chipContainers: Array.from(document.querySelectorAll('[data-filter-chips]')),
    filterButtons: Array.from(document.querySelectorAll('[data-open-drawer="filterDrawer"]')),
    filterDrawer: document.getElementById('filterDrawer'),
    filterCancel: document.getElementById('filterDrawerCancel'),
    drawerCount: document.getElementById('drawerResultCount'),
  };

  let chapterBeforeDrawer = null;

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char]));
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function ebookHref(bookPage) {
    const page = Number(bookPage);
    return Number.isFinite(page) ? `Ebook.html?bookPage=${page}` : 'Ebook.html';
  }

  function terms() {
    return state.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  function matchesTerms(text, queryTerms) {
    if (!queryTerms.length) return true;
    const haystack = String(text || '').toLowerCase();
    return queryTerms.every((term) => haystack.includes(term));
  }

  function highlightText(value, queryTerms = terms()) {
    const text = String(value ?? '');
    if (!queryTerms.length) return escapeHtml(text);
    const uniqueSorted = Array.from(new Set(queryTerms)).sort((a, b) => b.length - a.length);
    const regex = new RegExp(`(${uniqueSorted.map(escapeRegExp).join('|')})`, 'gi');
    const lookup = new Set(uniqueSorted);
    return text.split(regex).map((part) => {
      if (!part) return '';
      return lookup.has(part.toLowerCase()) ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part);
    }).join('');
  }

  function isExampleLine(line) {
    const trimmed = line.trim();
    return CIRCLE.test(trimmed.slice(0, 3))
      || trimmed.includes(' / ')
      || trimmed.includes('／')
      || /^(例句?|例)[：:]/.test(trimmed)
      || trimmed.startsWith('—');
  }

  function exampleLines(detail) {
    return String(detail || '').split('\n').filter(isExampleLine);
  }

  function currentScopeMode() {
    if (state.scopeName && state.scopeExamples) return 'all';
    if (state.scopeName) return 'name';
    return 'examples';
  }

  function matchesItem(item, queryTerms) {
    if (!queryTerms.length) return true;
    const mode = currentScopeMode();
    if (mode === 'name') return matchesTerms(item.name, queryTerms);
    if (mode === 'examples') return matchesTerms(exampleLines(item.detail).join('\n'), queryTerms);
    return matchesTerms(`${item.name}\n${item.detail}`, queryTerms);
  }

  function formatExampleLine(trimmed, queryTerms) {
    const match = trimmed.match(/^([①-⑳])(.*)$/);
    const number = match ? match[1] : (trimmed.startsWith('—') ? '答' : '例');
    const body = match
      ? match[2].trim()
      : trimmed.replace(/^例句?[：:]\s*/, '').replace(/^—\s*/, '');
    let splitAt = body.indexOf(' / ');
    let separator = ' / ';
    if (splitAt < 0 && body.includes('／')) {
      splitAt = body.indexOf('／');
      separator = '／';
    }
    const jp = splitAt >= 0 ? body.slice(0, splitAt) : body;
    const zh = splitAt >= 0 ? body.slice(splitAt + separator.length) : '';
    return `<p class="grammar-example"><span class="example-no" aria-hidden="true">${escapeHtml(number)}</span><span class="example-copy"><strong class="example-jp">${highlightText(jp, queryTerms)}</strong>${zh ? `<span class="example-zh">${escapeHtml(separator)}${highlightText(zh, queryTerms)}</span>` : ''}</span></p>`;
  }

  function isShortSubheadPoint(trimmed) {
    return trimmed.length <= 24 && !SHORT_LABEL_VERB.test(trimmed);
  }

  function formatExplainLine(trimmed, queryTerms, highlightKeyPoint) {
    if (trimmed.length < 110 && TITLE_HEAD.test(trimmed)) {
      return `<h4 class="grammar-subhead">${highlightText(trimmed, queryTerms)}</h4>`;
    }
    const rule = trimmed.match(RULE);
    if (rule) {
      const rest = trimmed.slice(rule[0].length).trim();
      const restHtml = highlightKeyPoint
        ? `<span class="focus-stroke">${highlightText(rest, queryTerms)}</span>`
        : highlightText(rest, queryTerms);
      return `<p class="grammar-rule"><span class="rule-label">${escapeHtml(rule[1])}</span>${restHtml}</p>`;
    }
    if (!highlightKeyPoint && KEY_POINT_PREFIX.test(trimmed) && isShortSubheadPoint(trimmed)) {
      return `<h4 class="grammar-subhead">${highlightText(trimmed, queryTerms)}</h4>`;
    }
    const body = highlightText(trimmed, queryTerms);
    if (highlightKeyPoint) {
      return `<p class="grammar-text grammar-keypoint"><span class="focus-stroke">${body}</span></p>`;
    }
    return `<p class="grammar-text">${body}</p>`;
  }

  function groupDetailBlocks(detail) {
    const lines = String(detail || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const groups = [];
    let current = { explain: [], examples: [] };
    for (const line of lines) {
      if (isExampleLine(line)) {
        current.examples.push(line);
      } else {
        if (current.examples.length) {
          groups.push(current);
          current = { explain: [], examples: [] };
        }
        current.explain.push(line);
      }
    }
    if (current.explain.length || current.examples.length) {
      groups.push(current);
    }
    return groups;
  }

  function renderDetail(item) {
    const queryTerms = terms();
    const groups = groupDetailBlocks(item.detail);
    const collapseMode = state.collapseExamples;
    const html = [];

    groups.forEach((group, groupIndex) => {
      const hasExamples = group.examples.length > 0;
      const groupId = `eg-${item.id}-${groupIndex}`;
      const groupExampleText = group.examples.join('\n').toLowerCase();
      const matchedInExamples = hasExamples && queryTerms.length > 0 && queryTerms.some((term) => groupExampleText.includes(term));
      const startOpen = !collapseMode || matchedInExamples;

      if (group.explain.length) {
        let matchedPoint = false;
        const lineFlags = group.explain.map((trimmed) => {
          if (TITLE_HEAD.test(trimmed) || RULE.test(trimmed)) return false;
          if (KEY_POINT_PREFIX.test(trimmed) && !isShortSubheadPoint(trimmed)) {
            matchedPoint = true;
            return true;
          }
          return false;
        });

        if (hasExamples && !matchedPoint) {
          for (let idx = group.explain.length - 1; idx >= 0; idx -= 1) {
            const trimmed = group.explain[idx];
            if (TITLE_HEAD.test(trimmed)) continue;
            if (RULE.test(trimmed)) {
              if (MEANING_RULE.test(trimmed)) {
                lineFlags[idx] = true;
                matchedPoint = true;
                break;
              }
              continue;
            }
            if (KEY_POINT_PREFIX.test(trimmed) && isShortSubheadPoint(trimmed)) continue;
            if (AUXILIARY_LINE.test(trimmed)) continue;
            if (/^(?:接在|前接|附在)/.test(trimmed) && !/(表示|意为|用于|强调|相当于)/.test(trimmed)) continue;
            lineFlags[idx] = true;
            matchedPoint = true;
            break;
          }
          if (!matchedPoint) {
            for (let idx = group.explain.length - 1; idx >= 0; idx -= 1) {
              const trimmed = group.explain[idx];
              if (RULE.test(trimmed) && /(表示|意为|用于|强调|相当于)/.test(trimmed)) {
                lineFlags[idx] = true;
                break;
              }
            }
          }
        }

        const explainHtml = group.explain.map((trimmed, idx) =>
          formatExplainLine(trimmed, queryTerms, lineFlags[idx])
        );
        if (collapseMode && hasExamples) {
          html.push(
            `<div class="grammar-explain-block is-collapsible" role="button" tabindex="0" data-toggle-examples="${groupId}" aria-expanded="${startOpen}" aria-controls="${groupId}">`
            + explainHtml.join('')
            + `<span class="example-fold-badge" aria-hidden="true">${startOpen ? '收起例句 ▴' : `例句 (${group.examples.length}) ▾`}</span>`
            + `</div>`
          );
        } else {
          html.push(`<div class="grammar-explain-block">${explainHtml.join('')}</div>`);
        }
      } else if (collapseMode && hasExamples) {
        html.push(
          `<button class="grammar-examples-stub" type="button" data-toggle-examples="${groupId}" aria-expanded="${startOpen}" aria-controls="${groupId}">`
          + `<span>${startOpen ? '收起例句 ▴' : `展开例句 (${group.examples.length} 条) ▾`}</span>`
          + `</button>`
        );
      }

      if (hasExamples) {
        const examplesHtml = group.examples.map((line) => formatExampleLine(line, queryTerms)).join('');
        html.push(
          `<div class="grammar-examples-group" id="${groupId}" data-example-count="${group.examples.length}"${startOpen ? '' : ' hidden'}>${examplesHtml}</div>`
        );
      }
    });

    const sourceNote = item.bookPageNote
      ? `<p class="source-note"><strong>来源说明 / </strong>${escapeHtml(item.bookPageNote)}</p>`
      : '';

    return `<div class="grammar-detail__inner">`
      + `<div class="grammar-prose">${html.join('')}</div>`
      + `<div class="grammar-source">`
      +   `<div class="grammar-source__left">`
      +     `<span class="ef-tag">书 p.${escapeHtml(item.bookPage)}</span>`
      +     `<a class="grammar-source__link" href="${ebookHref(item.bookPage)}">查看教材原页 <span aria-hidden="true">→</span></a>`
      +     `<span class="grammar-source__path">${escapeHtml(item.category)} / ${escapeHtml(item.section)}</span>`
      +   `</div>`
      +   `<button class="ef-btn small grammar-source__collapse" type="button" data-collapse-item="${item.id}">收起 <span aria-hidden="true">↑</span></button>`
      + `</div>`
      + `${sourceNote}`
      + `</div>`;
  }

  function syncScopeUI(customHint) {
    els.scopeCheckboxes.forEach((cb) => {
      if (cb.value === 'name') cb.checked = state.scopeName;
      if (cb.value === 'examples') cb.checked = state.scopeExamples;
    });
    const mode = currentScopeMode();
    if (els.scopeToggle) {
      els.scopeToggle.classList.toggle('is-filtered', mode !== 'all');
    }
    if (els.scopeHint) {
      if (customHint) {
        els.scopeHint.textContent = customHint;
        els.scopeHint.classList.add('is-warn');
      } else {
        els.scopeHint.classList.remove('is-warn');
        if (mode === 'all') els.scopeHint.textContent = '默认全选：搜索全部内容';
        else if (mode === 'name') els.scopeHint.textContent = '仅搜索：语法名称';
        else els.scopeHint.textContent = '仅搜索：例句';
      }
    }
  }

  function setScopeMenuOpen(open) {
    if (!els.scopeMenu || !els.scopeToggle) return;
    els.scopeMenu.hidden = !open;
    els.scopeToggle.setAttribute('aria-expanded', String(open));
    if (open) syncScopeUI();
  }

  function renderFilterButtons() {
    const entries = [{ name: '全部', count: total, value: '' }, ...categories.map((category) => ({ name: category.name, count: category.count, value: category.name }))];
    for (const container of els.chipContainers) {
      container.innerHTML = entries.map((entry) => {
        const active = state.chapter === entry.value;
        return `<button class="ef-chip" type="button" data-chapter="${escapeHtml(entry.value)}" aria-pressed="${active}">${escapeHtml(entry.name)} <span class="n">${entry.count}</span></button>`;
      }).join('');
    }
    const activeChapter = state.chapter || '全部章节';
    els.filterButtons.forEach((button) => {
      const label = button.querySelector('[data-filter-label]');
      if (label) label.textContent = state.chapter ? `筛选 · ${activeChapter}` : '筛选章节';
    });
  }

  function ensureDetailRendered(itemNode, id) {
    const detail = itemNode.querySelector('.grammar-detail');
    if (!detail) return null;
    if (!detail.dataset.rendered) {
      const itemData = byId.get(Number(id));
      if (itemData) {
        detail.innerHTML = renderDetail(itemData);
        detail.dataset.rendered = '1';
      }
    }
    return detail;
  }

  function render() {
    const queryTerms = terms();
    const visibleGroups = [];
    let visibleCount = 0;
    for (const category of categories) {
      if (state.chapter && category.name !== state.chapter) continue;
      const sections = [];
      for (const section of category.sections) {
        const items = section.items.filter((item) => matchesItem(item, queryTerms));
        if (!items.length) continue;
        sections.push({ ...section, items });
        visibleCount += items.length;
      }
      if (sections.length) visibleGroups.push({ ...category, sections });
    }

    renderFilterButtons();
    syncScopeUI();
    els.search.value = state.q;
    els.clear.hidden = !state.q;
    els.count.innerHTML = `命中 <strong>${visibleCount}</strong> 条 / 全站 ${total} 条`;
    if (els.drawerCount) els.drawerCount.textContent = `${visibleCount} 条`;
    els.filterButtons.forEach((button) => {
      button.classList.toggle('has-filter', Boolean(state.chapter));
    });

    if (!visibleCount) {
      els.results.innerHTML = `<div class="no-results"><strong>没有找到匹配的语法</strong><p>可以试试更短的日文或中文关键词，或者清除章节与搜索范围限制后重新查询。</p><button class="ef-btn go" type="button" data-reset-all>清除全部条件</button></div>`;
      updateURL();
      return;
    }

    const hasFilter = Boolean(state.q.trim() || state.chapter);
    const html = visibleGroups.map((category) => {
      const open = hasFilter || category.index === 1;
      const sectionHtml = category.sections.map((section) => {
        const itemsHtml = section.items.map((item) => {
          return `<li class="grammar-item" data-item-id="${item.id}">
<button class="ef-record grammar-entry" type="button" aria-expanded="false" aria-controls="grammar-detail-${item.id}" data-toggle-item="${item.id}">
<span class="ef-tag">No.${String(item.displayNo).padStart(3, '0')}</span>
<span class="grammar-entry-main"><span class="grammar-entry-name">${highlightText(item.name, queryTerms)}</span><span class="grammar-entry-sub">${escapeHtml(item.category)} / ${escapeHtml(item.section)}</span></span>
<span class="grammar-entry-page">书 p.${escapeHtml(item.bookPage)}</span>
<span class="grammar-toggle">详情</span>
</button>
<div class="grammar-detail" id="grammar-detail-${item.id}" hidden></div>
</li>`;
        }).join('');
        return `<section class="grammar-section"><header class="grammar-section-head"><h3>${escapeHtml(section.name)}</h3><span>${section.items.length} 条</span></header><ol class="grammar-items">${itemsHtml}</ol></section>`;
      }).join('');
      return `<details class="grammar-chapter" ${open ? 'open' : ''} data-chapter-group="${escapeHtml(category.name)}"><summary><span class="chapter-no">${String(category.index).padStart(2, '0')}</span><span class="chapter-name">${escapeHtml(category.name)}</span><span class="chapter-count">${category.sections.reduce((n, section) => n + section.items.length, 0)} 条</span></summary><div class="chapter-body">${sectionHtml}</div></details>`;
    }).join('');
    els.results.innerHTML = html;

    if (visibleCount === 1) {
      const onlyItem = visibleGroups[0].sections[0].items[0];
      openDetail(onlyItem.id);
    } else if (state.openId && byId.has(state.openId)) {
      const stillVisible = els.results.querySelector(`[data-toggle-item="${state.openId}"]`);
      if (stillVisible) openDetail(state.openId);
      else state.openId = null;
    }
    updateURL();
  }

  function closeItemNode(item) {
    item.classList.remove('is-open');
    const button = item.querySelector('[data-toggle-item]');
    const detail = item.querySelector('.grammar-detail');
    if (button) button.setAttribute('aria-expanded', 'false');
    if (button && button.querySelector('.grammar-toggle')) button.querySelector('.grammar-toggle').textContent = '详情';
    if (detail) detail.hidden = true;
  }

  function closeAllDetails() {
    els.results.querySelectorAll('.grammar-item.is-open').forEach(closeItemNode);
  }

  function openDetail(id) {
    const item = els.results.querySelector(`[data-item-id="${id}"]`);
    if (!item) return;
    closeAllDetails();
    const detail = ensureDetailRendered(item, id);
    item.classList.add('is-open');
    const button = item.querySelector('[data-toggle-item]');
    if (button) button.setAttribute('aria-expanded', 'true');
    if (button && button.querySelector('.grammar-toggle')) button.querySelector('.grammar-toggle').textContent = '收起';
    if (detail) detail.hidden = false;
    state.openId = Number(id);
  }

  function collapseDetail(id, scrollIfNeeded = false) {
    const item = els.results.querySelector(`[data-item-id="${id}"]`);
    if (!item) return;
    closeItemNode(item);
    state.openId = null;
    if (scrollIfNeeded) {
      const button = item.querySelector('[data-toggle-item]');
      if (button) {
        const rect = button.getBoundingClientRect();
        if (rect.top < 72 || rect.top > window.innerHeight - 80) {
          button.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        button.focus({ preventScroll: true });
      }
    }
  }

  function toggleDetail(id) {
    const item = els.results.querySelector(`[data-item-id="${id}"]`);
    if (!item) return;
    if (item.classList.contains('is-open')) {
      collapseDetail(id, false);
    } else {
      openDetail(id);
    }
  }

  function toggleExampleGroup(trigger) {
    const groupId = trigger.dataset.toggleExamples;
    if (!groupId) return;
    const group = document.getElementById(groupId);
    if (!group) return;
    const nextOpen = group.hidden;
    group.hidden = !nextOpen;
    trigger.setAttribute('aria-expanded', String(nextOpen));
    const count = Number(group.dataset.exampleCount || 0);
    const badge = trigger.querySelector('.example-fold-badge');
    if (badge) {
      badge.textContent = nextOpen ? '收起例句 ▴' : `例句 (${count}) ▾`;
    } else if (trigger.classList.contains('grammar-examples-stub')) {
      trigger.innerHTML = `<span>${nextOpen ? '收起例句 ▴' : `展开例句 (${count} 条) ▾`}</span>`;
    }
  }

  function updateURL() {
    const next = new URLSearchParams();
    if (state.q.trim()) next.set('q', state.q.trim());
    const mode = currentScopeMode();
    if (mode !== 'all') next.set('scope', mode);
    if (state.chapter) {
      next.set('chapter', CHAPTER_ROMAJI[state.chapter] || state.chapter);
    }
    const suffix = next.toString() ? `?${next.toString()}` : '';
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${suffix}${window.location.hash}`);
    } catch {}
  }

  function resetAll() {
    state.q = '';
    state.scopeName = true;
    state.scopeExamples = true;
    state.chapter = '';
    state.openId = null;
    render();
  }

  let inputTimer = 0;
  els.search.addEventListener('input', () => {
    window.clearTimeout(inputTimer);
    inputTimer = window.setTimeout(() => {
      state.q = els.search.value;
      state.openId = null;
      render();
    }, 90);
  });

  els.clear.addEventListener('click', () => {
    state.q = '';
    state.openId = null;
    els.search.value = '';
    els.search.focus();
    render();
  });

  if (els.scopeToggle && els.scopeMenu) {
    els.scopeToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      setScopeMenuOpen(els.scopeMenu.hidden);
    });
  }

  els.scopeCheckboxes.forEach((cb) => {
    cb.addEventListener('change', () => {
      const nameChecked = els.scopeCheckboxes.find((x) => x.value === 'name')?.checked ?? true;
      const examplesChecked = els.scopeCheckboxes.find((x) => x.value === 'examples')?.checked ?? true;
      if (!nameChecked && !examplesChecked) {
        cb.checked = true;
        syncScopeUI('至少保留一项搜索范围');
        return;
      }
      state.scopeName = nameChecked;
      state.scopeExamples = examplesChecked;
      state.openId = null;
      render();
    });
  });

  els.filterButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      chapterBeforeDrawer = state.chapter;
    });
  });

  if (els.filterCancel) {
    els.filterCancel.addEventListener('click', () => {
      if (chapterBeforeDrawer !== null && chapterBeforeDrawer !== state.chapter) {
        state.chapter = chapterBeforeDrawer;
        state.openId = null;
        render();
      }
      chapterBeforeDrawer = null;
    });
  }

  if (els.filterDrawer) {
    els.filterDrawer.addEventListener('cancel', () => {
      if (chapterBeforeDrawer !== null && chapterBeforeDrawer !== state.chapter) {
        state.chapter = chapterBeforeDrawer;
        state.openId = null;
        render();
      }
      chapterBeforeDrawer = null;
    });
  }

  document.addEventListener('click', (event) => {
    if (els.scopeMenu && !els.scopeMenu.hidden) {
      const insideScope = event.target.closest('.search-scope-wrap');
      if (!insideScope) setScopeMenuOpen(false);
    }

    const chapterButton = event.target.closest('[data-chapter]');
    if (chapterButton) {
      state.chapter = chapterButton.dataset.chapter || '';
      state.openId = null;
      render();
      return;
    }

    const collapseBtn = event.target.closest('[data-collapse-item]');
    if (collapseBtn) {
      collapseDetail(Number(collapseBtn.dataset.collapseItem), true);
      return;
    }

    const toggleExamplesTrigger = event.target.closest('[data-toggle-examples]');
    if (toggleExamplesTrigger) {
      toggleExampleGroup(toggleExamplesTrigger);
      return;
    }

    const itemButton = event.target.closest('[data-toggle-item]');
    if (itemButton) {
      toggleDetail(Number(itemButton.dataset.toggleItem));
      return;
    }

    if (event.target.closest('[data-reset-all]')) resetAll();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && els.scopeMenu && !els.scopeMenu.hidden) {
      setScopeMenuOpen(false);
      if (els.scopeToggle) els.scopeToggle.focus();
      return;
    }

    const toggleExamplesTrigger = event.target.closest && event.target.closest('[data-toggle-examples]');
    if (toggleExamplesTrigger && toggleExamplesTrigger.tagName !== 'BUTTON' && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      toggleExampleGroup(toggleExamplesTrigger);
      return;
    }

    const tag = document.activeElement && document.activeElement.tagName;
    if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      event.preventDefault();
      els.search.focus();
    }
  });

  render();
})();
