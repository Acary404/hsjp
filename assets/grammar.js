/* Public grammar index: filtering, search, formatting and accessible disclosure. */
(function () {
  'use strict';

  const DATA = window.GRAMMAR_DATA || [];
  const CIRCLE = /[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]/;
  const HEADING = /^(?:[一二三四五六七八九十百]+、|◆|[A-ZＡ-Ｚ][.．]|\d+[.．](?!\d))/;
  const RULE = /^(接续|用法|意义|注意|注|区别|比较|说明|构成|结构|变化|活用)([：:])/;
  const VALID_SCOPES = new Set(['all', 'name', 'examples']);

  const categories = [];
  const byId = new Map();
  let displayNo = 1;
  for (let c = 0; c < DATA.length; c += 1) {
    const source = DATA[c];
    const category = { index: c + 1, name: source.category, sections: [], count: 0 };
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
  const initialChapter = params.get('chapter') || '';
  const state = {
    q: (params.get('q') || '').slice(0, 160),
    scope: VALID_SCOPES.has(params.get('scope')) ? params.get('scope') : 'all',
    chapter: categories.some((category) => category.name === initialChapter) ? initialChapter : '',
    openId: null,
  };

  const els = {
    search: document.getElementById('grammarSearch'),
    clear: document.getElementById('clearSearch'),
    count: document.getElementById('resultCount'),
    results: document.getElementById('grammarResults'),
    scopeInputs: Array.from(document.querySelectorAll('input[name="searchScope"]')),
    chipContainers: Array.from(document.querySelectorAll('[data-filter-chips]')),
    filterButtons: Array.from(document.querySelectorAll('[data-open-drawer="filterDrawer"]')),
    drawerCount: document.getElementById('drawerResultCount'),
  };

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
    return Number.isFinite(page) ? `电子书.html?bookPage=${page}` : '电子书.html';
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
    const regex = new RegExp(`(${queryTerms.map(escapeRegExp).join('|')})`, 'gi');
    return text.split(regex).map((part) => {
      if (!part) return '';
      const normalized = part.toLowerCase();
      return queryTerms.includes(normalized) ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part);
    }).join('');
  }

  function isExampleLine(line) {
    const trimmed = line.trim();
    return CIRCLE.test(trimmed.slice(0, 3)) || trimmed.includes(' / ') || trimmed.includes('／') || /^(例句?|例)[：:]/.test(trimmed);
  }

  function exampleLines(detail) {
    return String(detail || '').split('\n').filter(isExampleLine);
  }

  function matchesItem(item, queryTerms) {
    if (!queryTerms.length) return true;
    if (state.scope === 'name') return matchesTerms(item.name, queryTerms);
    if (state.scope === 'examples') return matchesTerms(exampleLines(item.detail).join('\n'), queryTerms);
    return matchesTerms(`${item.name}\n${item.detail}`, queryTerms);
  }

  function filterLine(line, queryTerms, keyLine) {
    const trimmed = line.trim();
    if (!trimmed) return '';

    if (isExampleLine(trimmed)) {
      const match = trimmed.match(/^([①-⑳])(.*)$/);
      const number = match ? match[1] : '例';
      const body = match ? match[2].trim() : trimmed.replace(/^例句?[：:]\s*/, '');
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

    if (trimmed.length < 110 && HEADING.test(trimmed)) {
      return `<h4 class="grammar-subhead">${highlightText(trimmed, queryTerms)}</h4>`;
    }

    const rule = trimmed.match(RULE);
    if (rule) {
      const rest = trimmed.slice(rule[0].length).trim();
      return `<p class="grammar-rule"><span class="rule-label">${escapeHtml(rule[1])}</span>${highlightText(rest, queryTerms)}</p>`;
    }

    let body = highlightText(trimmed, queryTerms);
    if (keyLine) {
      const source = trimmed;
      const stop = source.search(/[。！？!?]/);
      if (stop > 0 && stop < source.length - 1) {
        const first = source.slice(0, stop + 1);
        const rest = source.slice(stop + 1);
        body = `<span class="focus-stroke">${highlightText(first, queryTerms)}</span>${highlightText(rest, queryTerms)}`;
      } else if (source.length <= 220) {
        body = `<span class="focus-stroke">${body}</span>`;
      }
    }
    return `<p class="grammar-text">${body}</p>`;
  }

  function renderDetail(item) {
    const queryTerms = terms();
    const lines = String(item.detail || '').split('\n');
    let keyLineUsed = false;
    const html = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const firstPossibleKey = !keyLineUsed && !isExampleLine(trimmed) && !RULE.test(trimmed) && !(trimmed.length < 110 && HEADING.test(trimmed)) && !/^[（(]\d+[）)]/.test(trimmed);
      const block = filterLine(line, queryTerms, firstPossibleKey);
      if (firstPossibleKey) keyLineUsed = true;
      if (block) html.push(block);
    }
    const sourceNote = item.bookPageNote
      ? `<p class="source-note"><strong>来源说明 / </strong>${escapeHtml(item.bookPageNote)}</p>`
      : '';
    return `<div class="grammar-detail__inner"><div class="grammar-prose">${html.join('')}</div><p class="grammar-source"><span class="ef-tag">书 p.${escapeHtml(item.bookPage)}</span><span>${escapeHtml(item.category)} / ${escapeHtml(item.section)}</span><a class="grammar-source__link" href="${ebookHref(item.bookPage)}">查看教材原页 <span aria-hidden="true">→</span></a></p>${sourceNote}</div>`;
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
    els.search.value = state.q;
    els.clear.hidden = !state.q;
    els.scopeInputs.forEach((input) => { input.checked = input.value === state.scope; });
    els.count.innerHTML = `命中 <strong>${visibleCount}</strong> 条 / 全站 ${total} 条`;
    if (els.drawerCount) els.drawerCount.textContent = `${visibleCount} 条`;
    els.filterButtons.forEach((button) => {
      button.classList.toggle('has-filter', Boolean(state.chapter));
    });

    if (!visibleCount) {
      els.results.innerHTML = `<div class="no-results"><strong>没有找到匹配的语法</strong><p>可以试试更短的日文或中文关键词，或者清除章节筛选后重新查询。</p><button class="ef-btn go" type="button" data-reset-all>清除全部条件</button></div>`;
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
<div class="grammar-detail" id="grammar-detail-${item.id}" hidden>${renderDetail(item)}</div>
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

  function closeAllDetails() {
    els.results.querySelectorAll('.grammar-item.is-open').forEach((item) => {
      item.classList.remove('is-open');
      const button = item.querySelector('[data-toggle-item]');
      const detail = item.querySelector('.grammar-detail');
      if (button) button.setAttribute('aria-expanded', 'false');
      if (button && button.querySelector('.grammar-toggle')) button.querySelector('.grammar-toggle').textContent = '详情';
      if (detail) detail.hidden = true;
    });
  }

  function openDetail(id) {
    const item = els.results.querySelector(`[data-item-id="${id}"]`);
    if (!item) return;
    closeAllDetails();
    item.classList.add('is-open');
    const button = item.querySelector('[data-toggle-item]');
    const detail = item.querySelector('.grammar-detail');
    if (button) button.setAttribute('aria-expanded', 'true');
    if (button && button.querySelector('.grammar-toggle')) button.querySelector('.grammar-toggle').textContent = '收起';
    if (detail) detail.hidden = false;
    state.openId = Number(id);
  }

  function toggleDetail(id) {
    const item = els.results.querySelector(`[data-item-id="${id}"]`);
    if (!item) return;
    if (item.classList.contains('is-open')) {
      item.classList.remove('is-open');
      const button = item.querySelector('[data-toggle-item]');
      const detail = item.querySelector('.grammar-detail');
      if (button) button.setAttribute('aria-expanded', 'false');
      if (button && button.querySelector('.grammar-toggle')) button.querySelector('.grammar-toggle').textContent = '详情';
      if (detail) detail.hidden = true;
      state.openId = null;
    } else {
      openDetail(id);
    }
  }

  function updateURL() {
    const next = new URLSearchParams();
    if (state.q.trim()) next.set('q', state.q.trim());
    if (state.scope !== 'all') next.set('scope', state.scope);
    if (state.chapter) next.set('chapter', state.chapter);
    const suffix = next.toString() ? `?${next.toString()}` : '';
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${suffix}${window.location.hash}`);
    } catch {
      // Local previews opened via file:// may not permit history updates.
    }
  }

  function resetAll() {
    state.q = '';
    state.scope = 'all';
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

  els.scopeInputs.forEach((input) => {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      state.scope = input.value;
      state.openId = null;
      render();
    });
  });

  document.addEventListener('click', (event) => {
    const chapterButton = event.target.closest('[data-chapter]');
    if (chapterButton) {
      state.chapter = chapterButton.dataset.chapter || '';
      state.openId = null;
      render();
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
    const tag = document.activeElement && document.activeElement.tagName;
    if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
      event.preventDefault();
      els.search.focus();
    }
  });

  render();
})();


