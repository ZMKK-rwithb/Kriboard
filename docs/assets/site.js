/* Kriboard 官网三语运行时：简体中文(zh) / 繁體中文(tw) / English(en)，默认按地区自动识别(auto)。
   规则：繁体语言标签或港台澳时区（非明确简体标签）-> tw；简体中文标签 -> zh；其它纯中文 -> 按时区细分；
   非中文地区用户 -> en。手动选择持久存在 localStorage('kb.site.lang.v2')。
   手册/开发者文档构建时会把本文件原样内联，保证 file:// 离线双击也完整可用。 */
(function () {
  'use strict';
  var KEY = 'kb.site.lang.v2';
  var LEGACY_KEY = 'kb.site.lang';
  var root = document.documentElement;

  function isHantTag(t) {
    t = String(t || '').toLowerCase().replace('_', '-');
    return /^zh-(tw|hk|mo)\b/.test(t) || t.indexOf('hant') >= 0;
  }
  function isHansTag(t) {
    t = String(t || '').toLowerCase().replace('_', '-');
    return /^zh-(cn|sg)\b/.test(t) || t.indexOf('hans') >= 0;
  }

  function detectRegion() {
    var langs = [];
    try {
      if (navigator.languages && navigator.languages.length) langs = navigator.languages.slice();
      else if (navigator.language) langs = [navigator.language];
      else if (navigator.userLanguage) langs = [navigator.userLanguage];
    } catch (e) {}
    var first = String(langs[0] || '').toLowerCase();
    var tz = '';
    try { tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').toLowerCase(); } catch (e) {}
    var twTz = (tz === 'asia/taipei' || tz === 'asia/hong_kong' || tz === 'asia/macau');

    if (isHantTag(first)) return 'tw';
    if (isHansTag(first)) return 'zh';
    if (first.indexOf('zh') === 0) {
      for (var i = 1; i < langs.length; i++) if (isHantTag(langs[i])) return 'tw';
      return twTz ? 'tw' : 'zh';
    }
    for (var j = 0; j < langs.length; j++) if (isHantTag(langs[j])) return 'tw';
    if (twTz) return 'tw';
    return 'en';
  }

  var mode = 'auto';
  try {
    var s = localStorage.getItem(KEY);
    if (!s) {
      var old = localStorage.getItem(LEGACY_KEY);
      if (old === 'zh') s = 'zh';
      else if (old === 'en') s = 'en';
    }
    if (s === 'auto' || s === 'zh' || s === 'tw' || s === 'en') mode = s;
  } catch (e) {}

  function curLang() { return mode === 'auto' ? detectRegion() : mode; }

  // ---- 切换器 UI ----
  var SWITCH_HTML = '<button type="button" data-l="auto">Auto</button><button type="button" data-l="zh">简</button><button type="button" data-l="tw">繁</button><button type="button" data-l="en">EN</button>';

  function ensureSwitcher() {
    var box = document.getElementById('langsw');
    if (!box) {
      // 替换旧版 EN 单按钮
      var oldBtn = document.getElementById('langbtn');
      if (oldBtn && oldBtn.parentNode) oldBtn.parentNode.removeChild(oldBtn);
      box = document.createElement('div');
      box.className = 'langsw';
      box.id = 'langsw';
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'Language');
      box.setAttribute('data-noi18n', '1');
      var themeBtn = document.getElementById('themeBtn');
      if (themeBtn && themeBtn.parentNode) {
        themeBtn.parentNode.insertBefore(box, themeBtn);
      } else {
        var navin = document.querySelector('.navin') || document.querySelector('nav') || document.body;
        navin.appendChild(box);
      }
    }
    box.setAttribute('data-noi18n', '1');
    if (box.innerHTML.indexOf('data-l=') < 0) box.innerHTML = SWITCH_HTML;
    var btns = box.querySelectorAll('button[data-l]');
    for (var i = 0; i < btns.length; i++) {
      if (!btns[i]._kbBound) {
        btns[i]._kbBound = true;
        btns[i].addEventListener('click', function () {
          setMode(this.getAttribute('data-l'));
        });
      }
    }
    return box;
  }

  function paintSwitcher() {
    var box = ensureSwitcher();
    var lang = curLang();
    var btns = box.querySelectorAll('button[data-l]');
    for (var i = 0; i < btns.length; i++) {
      var l = btns[i].getAttribute('data-l');
      var on = (l === mode) || (mode === 'auto' && l === 'auto');
      // Auto 选中时同时点亮识别出的语言按钮轮廓感（简单起见 Auto 高亮，非 auto 点亮对应语言）
      if (l === mode || (mode !== 'auto' && l === lang)) on = true;
      btns[i].classList.toggle('on', on);
    }
  }

  // ---- index.html 纯 span 三语模式 ----
  function isSpanMode() { return !!document.getElementById('langbtn') || document.body.getAttribute('data-i18n-mode') === 'span'; }

  function updateTitle() {
    var t = window.KB_PAGE_TITLE;
    if (!t) return;
    var lang = curLang();
    var v = t[lang] || t.zh;
    if (v) document.title = v;
  }

  // iOS / 鸿蒙纯静态图解页的对应语言链接改写（ios.html / ios-tw.html / ios-en.html）
  function updateGuideLinks(lang) {
    var suffix = lang === 'tw' ? '-tw' : (lang === 'en' ? '-en' : '');
    var links = document.querySelectorAll('a[href]');
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      if (a.hasAttribute('data-keep-href')) continue;
      var h = a.getAttribute('href') || '';
      var m = h.match(/^(ios|harmony)(-tw|-en)?\.html(#[^]*)?$/);
      if (m) {
        // 只有在当前页面是这些平台页或首页/changelog 时才改写；保持 hash
        a.setAttribute('href', m[1] + suffix + '.html' + (m[3] || ''));
      }
    }
  }

  // ---- 块级（data-kbi）与零散文本节点映射模式 ----
  function getBlockEls() {
    return document.querySelectorAll('[data-kbi]');
  }

  function applyBlocks(lang) {
    var pack = window.KB_PAGE_I18N || {};
    var arr = pack[lang];
    var els = getBlockEls();
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el._origHtml === undefined) el._origHtml = el.innerHTML;
      var idx = parseInt(el.getAttribute('data-kbi'), 10);
      var next = el._origHtml;
      if (lang !== 'zh' && arr && idx >= 0 && idx < arr.length && arr[idx]) {
        next = arr[idx];
      }
      if (el.innerHTML !== next) el.innerHTML = next;
    }
  }

  function applyTextNodes(lang) {
    var pack = window.KB_PAGE_TEXT_I18N || {};
    var map = pack[lang] || {};
    var twPack = window.KB_PAGE_TEXT_I18N_TW_FALLBACK || null;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    var list = [];
    var n;
    while ((n = walker.nextNode())) {
      var p = n.parentNode;
      var skip = false;
      var q = p;
      while (q && q !== document.body) {
        var tag = q.nodeName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') { skip = true; break; }
        if (q.getAttribute && q.getAttribute('data-noi18n') !== null) { skip = true; break; }
        q = q.parentNode;
      }
      if (!skip) list.push(n);
    }
    for (var i = 0; i < list.length; i++) {
      var node = list[i];
      if (node._origText === undefined) node._origText = node.nodeValue;
      var orig = node._origText;
      var target = orig;
      if (lang !== 'zh') {
        if (map[orig] !== undefined) {
          target = map[orig];
        } else {
          // 首尾空白保留，核心字符串查表（覆盖按钮前后带换行/缩进的文本节点）
          var ms = orig.match(/^(\s*)([\s\S]*?)(\s*)$/);
          var core = ms ? ms[2] : '';
          if (core && map[core] !== undefined) target = ms[1] + map[core] + ms[3];
        }
      }
      if (node.nodeValue !== target) node.nodeValue = target;
    }
    // 属性（placeholder / title / aria-label）
    var attrMap = (window.KB_PAGE_ATTR_I18N || {})[lang] || {};
    var els = document.querySelectorAll('[placeholder],[title],[aria-label]');
    for (var j = 0; j < els.length; j++) {
      var el = els[j];
      if (el.closest && el.closest('[data-noi18n]')) continue;
      var attrs = ['placeholder', 'title', 'aria-label'];
      for (var k = 0; k < attrs.length; k++) {
        var a = attrs[k];
        if (!el.hasAttribute(a)) continue;
        var cacheKey = '_origAttr_' + a;
        if (el[cacheKey] === undefined) el[cacheKey] = el.getAttribute(a);
        var o = el[cacheKey];
        var nv = (lang !== 'zh' && attrMap[o] !== undefined) ? attrMap[o] : o;
        if (el.getAttribute(a) !== nv) el.setAttribute(a, nv);
      }
    }
  }

  // 手册/开发者文档的 window.DOC_INDEX 标题与面包屑同步翻译（搜索浮层与目录一致）
  function applyDocIndex(lang) {
    if (!window.DOC_INDEX || !window.DOC_INDEX.length) return;
    if (!window._kbOrigDocIndex) {
      window._kbOrigDocIndex = [];
      for (var i = 0; i < window.DOC_INDEX.length; i++) {
        window._kbOrigDocIndex.push({ title: window.DOC_INDEX[i].title, crumb: window.DOC_INDEX[i].crumb });
      }
    }
    var textPack = (window.KB_PAGE_TEXT_I18N || {})[lang] || {};
    for (var j = 0; j < window.DOC_INDEX.length; j++) {
      var orig = window._kbOrigDocIndex[j];
      var tTitle = orig.title;
      var tCrumb = orig.crumb;
      if (lang !== 'zh') {
        // title 形如「1.2 标题正文」：保留编号前缀，翻译后面的标题正文（与页面标题文本键一致）
        var m = orig.title.match(/^([\d.\s]+\s)([\s\S]*)$/);
        if (m) {
          tTitle = m[1] + (textPack[m[2]] || textPack[m[2].trim()] || m[2]);
        } else {
          tTitle = textPack[orig.title] || orig.title;
        }
        tCrumb = textPack[orig.crumb] || orig.crumb;
      }
      window.DOC_INDEX[j].title = tTitle;
      window.DOC_INDEX[j].crumb = tCrumb;
    }
  }

  function applyAll() {
    var lang = curLang();
    root.setAttribute('data-lang', lang);
    root.setAttribute('lang', lang === 'en' ? 'en' : (lang === 'tw' ? 'zh-TW' : 'zh-CN'));
    paintSwitcher();
    updateTitle();
    updateGuideLinks(lang);
    applyBlocks(lang);
    if (window.KB_DOC_ENSURE_COPY) { try { window.KB_DOC_ENSURE_COPY(); } catch (e) {} }
    applyTextNodes(lang);
    applyDocIndex(lang);
  }

  function setMode(m) {
    if (m !== 'auto' && m !== 'zh' && m !== 'tw' && m !== 'en') m = 'auto';
    mode = m;
    try { localStorage.setItem(KEY, m); } catch (e) {}
    applyAll();
  }

  window.KB_SITE_I18N = { setMode: setMode, detect: detectRegion, apply: applyAll, getMode: function () { return mode; }, getLang: curLang };

  function boot() {
    applyAll();
    // 手册目录脚本若在之后运行，延迟补一次确保搜索索引已翻译
    setTimeout(function () { applyDocIndex(curLang()); }, 50);
    // 点目录跳转时不改变语言；仅处理少量动态更新后的文字
    var clickTimer = 0;
    document.addEventListener('click', function () {
      if (clickTimer) clearTimeout(clickTimer);
      clickTimer = setTimeout(function () {
        if (curLang() !== 'zh') { applyTextNodes(curLang()); applyDocIndex(curLang()); }
      }, 120);
    });

    // .rise 滚动渐入动画（官网首页/更新页原有效果）
    var items = document.querySelectorAll('.rise');
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: .08 });
      items.forEach(function (el) { io.observe(el); });
    } else {
      items.forEach(function (el) { el.classList.add('in'); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
