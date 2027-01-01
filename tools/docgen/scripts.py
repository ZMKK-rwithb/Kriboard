# -*- coding: utf-8 -*-
"""两套文档共用的内联 JS（原生 JS，无 fetch，file:// 直接可搜）。"""

DOC_JS = r"""
(function () {
  'use strict';
  var INDEX = Array.isArray(window.DOC_INDEX) ? window.DOC_INDEX : [];
  var HOT = Array.isArray(window.DOC_HOT) ? window.DOC_HOT : [];
  var htmlEl = document.documentElement;

  /* ---------- 主题 ---------- */
  function systemTheme() {
    return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }
  function applyTheme(t) {
    if (t !== 'dark' && t !== 'light') t = systemTheme();
    htmlEl.setAttribute('data-theme', t);
    var b = document.getElementById('themeBtn');
    if (b) {
      b.textContent = t === 'dark' ? '☀' : '☾';
      b.title = t === 'dark' ? '切换为浅色外观' : '切换为深色外观';
    }
  }
  var savedTheme = null;
  try { savedTheme = localStorage.getItem('kriboard.docs.theme'); } catch (e) {}
  applyTheme(savedTheme);
  var themeBtn = document.getElementById('themeBtn');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var cur = htmlEl.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      var next = cur === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('kriboard.docs.theme', next); } catch (e) {}
      applyTheme(next);
    });
  }

  /* ---------- 移动端目录抽屉 ---------- */
  var scrim = document.getElementById('scrim');
  function closeNav() { document.body.classList.remove('nav-open'); }
  var menuBtn = document.getElementById('menuBtn');
  if (menuBtn) {
    menuBtn.addEventListener('click', function () {
      var open = document.body.classList.toggle('nav-open');
      if (open) {
        var si = document.getElementById('sideSearch');
        if (si) setTimeout(function () { si.focus(); }, 60);
      }
    });
  }
  if (scrim) scrim.addEventListener('click', closeNav);

  /* ---------- 目录树：折叠 / 展开 / 滚动跟随 ---------- */
  var tItems = Array.prototype.slice.call(document.querySelectorAll('.titem'));
  var byId = {};
  tItems.forEach(function (li) {
    var a = li.querySelector('a.tlink');
    if (a) {
      var href = a.getAttribute('href') || '';
      var id = href.charAt(0) === '#' ? href.slice(1) : '';
      if (id) byId[id] = li;
    }
    var caret = li.querySelector(':scope > .trow > .tcaret');
    if (caret && !caret.classList.contains('leaf')) {
      caret.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        li.classList.toggle('collapsed');
      });
    }
  });
  function expandAncestors(li) {
    var p = li ? li.parentElement : null;
    while (p) {
      if (p.classList && p.classList.contains('tchildren')) {
        p.classList.remove('collapsed');
        var host = p.parentElement;
        if (host && host.classList.contains('titem')) host.classList.remove('collapsed');
        p = host ? host.parentElement : null;
      } else {
        break;
      }
    }
  }
  var expandBtn = document.getElementById('treeExpandAll');
  if (expandBtn) expandBtn.addEventListener('click', function () {
    tItems.forEach(function (li) { li.classList.remove('collapsed'); });
  });
  var collapseBtn = document.getElementById('treeCollapseAll');
  if (collapseBtn) collapseBtn.addEventListener('click', function () {
    tItems.forEach(function (li) {
      if (li.querySelector(':scope > .tchildren')) li.classList.add('collapsed');
      else li.classList.remove('collapsed');
    });
  });

  var secs = Array.prototype.slice.call(document.querySelectorAll('section.doc-sec[id]'));
  var activeId = '';
  function onScroll() {
    var line = 96;
    var cur = '';
    for (var i = 0; i < secs.length; i++) {
      var r = secs[i].getBoundingClientRect();
      if (r.top <= line) cur = secs[i].id;
      else break;
    }
    if (!cur && secs.length) cur = secs[0].id;
    if (cur && cur !== activeId) {
      activeId = cur;
      tItems.forEach(function (li) { li.classList.remove('active'); });
      var li = byId[cur];
      if (li) {
        li.classList.add('active');
        expandAncestors(li);
        var sc = document.querySelector('.tree-scroll');
        if (sc) {
          var lr = li.getBoundingClientRect(), sr = sc.getBoundingClientRect();
          if (lr.top < sr.top + 50 || lr.bottom > sr.bottom - 40) {
            var want = sc.scrollTop + (lr.top - sr.top) - sc.clientHeight / 2 + lr.height / 2;
            try { sc.scrollTo({ top: want, behavior: 'smooth' }); } catch (e) { sc.scrollTop = want; }
          }
        }
      }
    }
  }
  var scrollT = null;
  window.addEventListener('scroll', function () {
    if (scrollT) return;
    scrollT = setTimeout(function () { scrollT = null; onScroll(); }, 80);
  }, { passive: true });

  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
    if (!a) return;
    var raw = a.getAttribute('href') || '';
    if (raw.length <= 1) return;
    var id;
    try { id = decodeURIComponent(raw.slice(1)); } catch (e) { id = raw.slice(1); }
    var target = document.getElementById(id);
    if (!target || target.classList.contains('legacy-anchor')) return;
    ev.preventDefault();
    jumpTo(id);
  });

  var jumpToken = 0;
  window.addEventListener('wheel', function () { jumpToken++; }, { passive: true });
  function scrollInstantY(y) {
    var prev = htmlEl.style.scrollBehavior;
    htmlEl.style.scrollBehavior = 'auto';
    window.scrollTo(0, Math.max(0, y));
    htmlEl.style.scrollBehavior = prev;
  }
  function jumpTo(id) {
    var target = document.getElementById(id);
    if (!target) return;
    var li = byId[id];
    if (li) expandAncestors(li);
    if (window.innerWidth <= 960) closeNav();
    closeResults();
    try { history.replaceState(null, '', '#' + id); } catch (e) {}
    var myToken = ++jumpToken;
    function align() {
      if (myToken !== jumpToken) return;
      var margin = parseFloat(getComputedStyle(target).scrollMarginTop);
      if (isNaN(margin)) {
        margin = (parseFloat(getComputedStyle(htmlEl).getPropertyValue('--top-h')) || 58) + 20;
      }
      scrollInstantY(target.getBoundingClientRect().top + window.pageYOffset - margin);
      activeId = '';
      onScroll();
    }
    align();
    [120, 400, 950].forEach(function (ms) { setTimeout(align, ms); });
    setTimeout(function () { if (myToken === jumpToken) jumpToken++; }, 1500);
    target.classList.remove('flash-target');
    void target.offsetWidth;
    target.classList.add('flash-target');
    setTimeout(function () { target.classList.remove('flash-target'); }, 2500);
  }
  window.__kbJump = jumpTo;

  /* ---------- 全文检索 ---------- */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function escReg(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function highlightSafe(text, words) {
    var out = esc(text);
    words.forEach(function (w) {
      if (!w) return;
      var re = new RegExp('(' + escReg(esc(w)) + ')', 'gi');
      out = out.replace(re, '<mark>$1</mark>');
    });
    return out;
  }
  function makeSnippet(entry, words) {
    var text = entry.text || '';
    var lower = text.toLowerCase();
    var pos = -1, hitLen = 0;
    for (var i = 0; i < words.length; i++) {
      var p = lower.indexOf(words[i].toLowerCase());
      if (p !== -1 && (pos === -1 || p < pos)) { pos = p; hitLen = words[i].length; }
    }
    if (pos === -1) {
      var s0 = text.slice(0, 90);
      return highlightSafe(s0 + (text.length > 90 ? '…' : ''), words);
    }
    var start = Math.max(0, pos - 42);
    var end = Math.min(text.length, pos + hitLen + 86);
    var chunk = (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
    return highlightSafe(chunk, words);
  }
  function searchDocs(q) {
    var raw = String(q || '').trim();
    if (!raw) return [];
    var words = raw.split(/\s+/).filter(Boolean);
    var results = [];
    for (var i = 0; i < INDEX.length; i++) {
      var it = INDEX[i];
      var titleL = it.title.toLowerCase();
      var kwL = (it.kw || '').toLowerCase();
      var crumbL = (it.crumb || '').toLowerCase();
      var textL = (it._low || (it._low = (it.text || '').toLowerCase()));
      var score = 0, ok = true;
      for (var w = 0; w < words.length; w++) {
        var wl = words[w].toLowerCase();
        var inT = titleL.indexOf(wl) !== -1;
        var inK = kwL.indexOf(wl) !== -1;
        var inC = crumbL.indexOf(wl) !== -1;
        var inB = textL.indexOf(wl) !== -1;
        if (!inT && !inK && !inC && !inB) { ok = false; break; }
        if (titleL === wl) score += 120;
        else if (inT) score += 46;
        if (inK) score += 28;
        if (inC && !inT) score += 14;
        if (inB) {
          score += 10;
          var first = textL.indexOf(wl);
          if (first < 220) score += 5;
        }
      }
      if (ok) results.push({ it: it, score: score, words: words });
    }
    results.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return (a.it.order || 0) - (b.it.order || 0);
    });
    return results;
  }

  var openWrap = null;
  var curHits = [];
  var selIdx = 0;

  function closeResults() {
    document.querySelectorAll('.search-results').forEach(function (el) {
      if (el.parentNode) el.parentNode.removeChild(el);
    });
    openWrap = null;
  }

  function renderResults(wrap, input, q) {
    closeResults();
    q = String(q || '').trim();
    if (!q) { openWrap = null; return; }
    var hits = searchDocs(q);
    curHits = hits;
    selIdx = 0;

    var box = document.createElement('div');
    box.className = 'search-results';
    var bar = document.createElement('div');
    bar.className = 'sr-bar';
    var left = document.createElement('span');
    left.textContent = hits.length ? ('找到 ' + hits.length + ' 个小节' + (hits.length > 30 ? '（显示前 30 个）' : '')) : '没有找到匹配内容';
    var right = document.createElement('span');
    right.textContent = '↑↓ 选择 · Enter 打开 · Esc 关闭';
    bar.appendChild(left); bar.appendChild(right);
    box.appendChild(bar);

    var list = document.createElement('div');
    list.className = 'sr-list';
    box.appendChild(list);

    if (!hits.length) {
      var empty = document.createElement('div');
      empty.className = 'sr-empty';
      var p = document.createElement('div');
      p.textContent = '没找到「' + q + '」。可以换个更短的说法，或者试试下面几个常用词：';
      empty.appendChild(p);
      var tags = document.createElement('div');
      tags.className = 'sr-tags';
      HOT.forEach(function (tag) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = tag;
        b.addEventListener('click', function () {
          input.value = tag;
          renderResults(wrap, input, tag);
          input.focus();
        });
        tags.appendChild(b);
      });
      empty.appendChild(tags);
      list.appendChild(empty);
    } else {
      hits.slice(0, 30).forEach(function (h, idx) {
        var a = document.createElement('a');
        a.className = 'sr-item' + (idx === 0 ? ' sel' : '');
        a.setAttribute('href', '#' + h.it.id);
        var c = document.createElement('div');
        c.className = 'sr-crumb';
        c.textContent = h.it.crumb || '';
        var t = document.createElement('div');
        t.className = 'sr-title';
        t.innerHTML = highlightSafe(h.it.title, h.words);
        a.appendChild(c); a.appendChild(t);
        var snipHtml = makeSnippet(h.it, h.words);
        if (snipHtml) {
          var s = document.createElement('div');
          s.className = 'sr-snip';
          s.innerHTML = snipHtml;
          a.appendChild(s);
        }
        a.addEventListener('click', function (ev) {
          ev.preventDefault();
          jumpTo(h.it.id);
        });
        list.appendChild(a);
      });
    }
    wrap.appendChild(box);
    openWrap = wrap;
  }

  function updateSel() {
    if (!openWrap) return;
    var items = openWrap.querySelectorAll('.sr-item');
    items.forEach(function (el, i) { el.classList.toggle('sel', i === selIdx); });
    var cur = items[selIdx];
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  document.querySelectorAll('input.js-doc-search').forEach(function (input) {
    var wrap = input.closest('.search-box-wrap');
    var timer = null;
    input.setAttribute('autocomplete', 'off');
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { renderResults(wrap, input, input.value); }, 90);
    });
    input.addEventListener('focus', function () {
      if (input.value.trim()) renderResults(wrap, input, input.value);
    });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (!openWrap && input.value.trim()) { renderResults(wrap, input, input.value); return; }
        if (!curHits.length || !openWrap) return;
        var n = Math.min(30, curHits.length);
        selIdx = (selIdx + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n;
        updateSel();
      } else if (ev.key === 'Enter') {
        if (curHits.length) {
          ev.preventDefault();
          var pick = curHits[Math.min(selIdx, curHits.length - 1)];
          jumpTo(pick.it.id);
        }
      } else if (ev.key === 'Escape') {
        if (openWrap) { closeResults(); }
        else { input.value = ''; }
        input.blur();
      }
    });
  });

  document.addEventListener('click', function (ev) {
    if (openWrap && !openWrap.contains(ev.target) && !ev.target.classList.contains('js-doc-search')) {
      closeResults();
    }
  });

  /* 代码块一键复制 + 外链新窗口（幂等挂载，供三语切换后补回按钮） */
  function copyLabel(key) {
    var m = (window.KB_PAGE_TEXT_I18N && window.KB_PAGE_TEXT_I18N[window.KB_SITE_I18N ? window.KB_SITE_I18N.getLang() : 'zh']) || {};
    return m[key] || key;
  }
  function ensureCopyBtns() {
    document.querySelectorAll('pre').forEach(function (pre) {
      var btn = pre.querySelector(':scope > button.copy-code');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'copy-code';
        pre.appendChild(btn);
      }
      if (!btn.dataset.busy) btn.textContent = copyLabel('复制');
      if (!btn._boundCopy) {
        btn._boundCopy = true;
        btn.addEventListener('click', function () {
          var code = pre.querySelector('code');
          var clone = btn.cloneNode(true);
          var txt = code ? code.textContent : pre.textContent;
          function done() {
            btn.dataset.busy = '1';
            btn.textContent = copyLabel('已复制 ✓');
            setTimeout(function () {
              btn.dataset.busy = '';
              btn.textContent = copyLabel('复制');
            }, 1600);
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt, done); });
          } else fallbackCopy(txt, done);
        });
      }
    });
  }
  window.KB_DOC_ENSURE_COPY = ensureCopyBtns;
  ensureCopyBtns();
  function fallbackCopy(txt, done) {
    var ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    document.body.removeChild(ta);
  }
  document.querySelectorAll('main a[href^="http"]').forEach(function (a) {
    a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener');
  });

  /* 快捷键 Ctrl+K / / */
  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target && ev.target.tagName) || '';
    var typing = tag === 'INPUT' || tag === 'TEXTAREA' || (ev.target && ev.target.isContentEditable);
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'K')) {
      ev.preventDefault(); openSearchInput();
    } else if (ev.key === '/' && !typing) {
      ev.preventDefault(); openSearchInput();
    }
  });
  function openSearchInput() {
    var topIn = document.querySelector('.top-search-wrap input.js-doc-search');
    var sideIn = document.getElementById('sideSearch');
    var vis = topIn && topIn.offsetParent !== null;
    if (!vis && window.innerWidth <= 960) {
      document.body.classList.add('nav-open');
      setTimeout(function () { if (sideIn) { sideIn.focus(); sideIn.select(); } }, 80);
      return;
    }
    var target = vis ? topIn : sideIn;
    if (target) { target.focus(); target.select(); }
  }

  /* 初始 hash 定位与滚动监听启动 */
  if (location.hash && location.hash.length > 1) {
    var id = decodeURIComponent(location.hash.slice(1));
    setTimeout(function () { jumpTo(id); }, 80);
  } else {
    onScroll();
  }
  setTimeout(onScroll, 250);
})();
"""
