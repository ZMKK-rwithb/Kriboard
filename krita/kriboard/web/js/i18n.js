/* Kriboard 前端三语引擎：简体中文 / 繁體中文（台湾惯用词与 Krita 官方译名） / English。
   默认 mode = auto：按浏览器语言标签 + 时区判断地区。
     繁体语言标签（zh-TW/zh-HK/zh-MO/zh-Hant）或港台澳时区（在非明确简体中文标签时） -> tw
     简体中文标签（zh-CN/zh-SG/zh-Hans） -> zh
     其余纯中文标签 -> 按地区时区细分，兜底 zh；非中文地区 -> en。
   设置页可手动选 auto / zh / tw / en，持久存 localStorage。 */
(function () {
  'use strict';

  var KEY = 'kriboard.lang.v1';
  var win = window;
  win.KB = win.KB || {};
  var KB = win.KB;

  var UI = win.KB_I18N_UI || {};
  var KRITA = win.KB_I18N_KRITA || {};
  var TW_CHARS = win.KB_I18N_TWCHARS || {};
  var TW_PHRASES = win.KB_I18N_TWPHRASES || {};

  var CJK_RE = /[\u3400-\u9fff]/;

  function hasCJK(s) { return CJK_RE.test(s); }

  // ---- 地区与语言自动识别 ----
  function isHantTag(t) {
    t = String(t || '').toLowerCase().replace('_', '-');
    return /^zh-(tw|hk|mo)\b/.test(t) || t.indexOf('hant') >= 0;
  }
  function isHansTag(t) {
    t = String(t || '').toLowerCase().replace('_', '-');
    return /^zh-(cn|sg)\b/.test(t) || t.indexOf('hans') >= 0;
  }

  function detectByRegion() {
    var langs = [];
    try {
      if (navigator.languages && navigator.languages.length) langs = navigator.languages.slice();
      else if (navigator.language) langs = [navigator.language];
      else if (navigator.userLanguage) langs = [navigator.userLanguage];
    } catch (e) {}
    var first = String(langs[0] || navigator.language || '').toLowerCase();
    var tz = '';
    try {
      tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '').toLowerCase();
    } catch (e) {}

    var twTz = (tz === 'asia/taipei' || tz === 'asia/hong_kong' || tz === 'asia/macau');
    // 1. 首选语言显式为繁体中文 -> 繁体
    if (isHantTag(first)) return 'tw';
    // 2. 首选语言显式为简体中文 -> 简体
    if (isHansTag(first)) return 'zh';
    // 3. 首选语言为泛 zh（如 zh-Hant 已在上面，纯 zh）-> 看时区/其余语言标签
    if (first.indexOf('zh') === 0) {
      for (var i = 1; i < langs.length; i++) {
        if (isHantTag(langs[i])) return 'tw';
      }
      if (twTz) return 'tw';
      return 'zh';
    }
    // 4. 首选语言不是中文，但语言列表里带繁体中文（比如台湾用户浏览器首选英文）-> 繁体
    for (var j = 0; j < langs.length; j++) {
      if (isHantTag(langs[j])) return 'tw';
    }
    // 5. 语言不是中文，但时区在港澳台 -> 使用繁体中文的地区归繁体
    if (twTz) return 'tw';
    // 6. 简体中文区域（大陆时区且带中文）已在上面返回 zh；其余非中文用户全部归英文
    return 'en';
  }

  var savedMode = 'auto';
  try {
    var s = localStorage.getItem(KEY);
    if (s === 'auto' || s === 'zh' || s === 'tw' || s === 'en') savedMode = s;
  } catch (e) {}

  var activeLang = savedMode === 'auto' ? detectByRegion() : savedMode;
  if (activeLang !== 'zh' && activeLang !== 'tw' && activeLang !== 'en') activeLang = 'zh';

  // 首屏立即把语言写到 html lang，便于 CSS 或排查识别
  try {
    document.documentElement.setAttribute('data-kb-lang', activeLang);
    document.documentElement.setAttribute('lang', activeLang === 'en' ? 'en' : (activeLang === 'tw' ? 'zh-TW' : 'zh-CN'));
  } catch (e) {}

  // ---- 繁体最长匹配兜底表（按首字分桶，速度极快） ----
  var twBuckets = null;
  function buildTwBuckets() {
    var all = {};
    // 先放通用台湾词组，再用词典里的精确 tw 覆盖
    for (var k in TW_PHRASES) if (Object.prototype.hasOwnProperty.call(TW_PHRASES, k)) all[k] = TW_PHRASES[k];
    for (var u in UI) {
      if (Object.prototype.hasOwnProperty.call(UI, u) && UI[u] && UI[u][1] && hasCJK(u)) {
        // 只把纯中文/带少量数字符号的短词组放进分桶，避免把整句模板当词组误替
        if (u.length >= 2 && u.length <= 10 && !/[<>]/.test(u)) all[u] = UI[u][1];
      }
    }
    twBuckets = Object.create(null);
    for (var kk in all) {
      if (!Object.prototype.hasOwnProperty.call(all, kk)) continue;
      var c0 = kk.charAt(0);
      (twBuckets[c0] || (twBuckets[c0] = [])).push([kk, all[kk]]);
    }
    for (var c in twBuckets) {
      if (Object.prototype.hasOwnProperty.call(twBuckets, c)) {
        twBuckets[c].sort(function (a, b) { return b[0].length - a[0].length; });
      }
    }
  }

  function twConvert(str) {
    if (!twBuckets) buildTwBuckets();
    var out = '', i = 0, n = str.length;
    while (i < n) {
      var ch = str.charAt(i);
      if (ch.charCodeAt(0) > 0x2e80) {
        var b = twBuckets[ch];
        var hit = false;
        if (b) {
          for (var j = 0; j < b.length; j++) {
            if (str.substr(i, b[j][0].length) === b[j][0]) {
              out += b[j][1];
              i += b[j][0].length;
              hit = true;
              break;
            }
          }
        }
        if (hit) continue;
        out += (TW_CHARS[ch] || ch);
        i++;
      } else {
        out += ch;
        i++;
      }
    }
    return out;
  }

  // ---- 英文动态模板规则（处理「标签 + 数值/名称」的拼接文案） ----
  function trInner(x) { return translate(x); }

  var EN_RULES = [
    [/^不透明度\s*(\d+)%$/, function (m) { return 'Opacity ' + m[1] + '%'; }],
    [/^色彩不透明度\s*(\d+)%$/, function (m) { return 'Color Opacity ' + m[1] + '%'; }],
    [/^色彩\s*(\d+)%$/, function (m) { return 'Color ' + m[1] + '%'; }],
    [/^音量\s*(\d+)%$/, function (m) { return 'Volume ' + m[1] + '%'; }],
    [/^(\d+)\s*个模块\s*·\s*(.+)$/, function (m) { return m[1] + ' modules · ' + m[2]; }],
    [/^(\d+)\s*个模块$/, function (m) { return m[1] + ' modules'; }],
    [/^模块组预设\s*·\s*(.+)$/, function (m) { return 'Preset · ' + trInner(m[1]); }],
    [/^删除「(.+)」？$/, function (m) { return 'Delete "' + trInner(m[1]) + '"?'; }],
    [/^已删除「(.+)」$/, function (m) { return 'Deleted "' + trInner(m[1]) + '"'; }],
    [/^已取消「(.+)」的待放置$/, function (m) { return 'Cancelled pending "' + trInner(m[1]) + '"'; }],
    [/^已选中「(.+)」，再点面板空格放置$/, function (m) { return 'Selected "' + trInner(m[1]) + '" — tap an empty slot to place'; }],
    [/^音效：(.*)$/, function (m) { return 'Sound: ' + trInner(m[1]); }],
    [/^拖动音效：(.*)$/, function (m) { return 'Drag Sound: ' + trInner(m[1]); }],
    [/^拖动音效：(.*)一次$/, function (m) { return 'Drag sound: ' + trInner(m[1]); }],
    [/^延迟\s*(.+)$/, function (m) { return 'Latency ' + m[1]; }],
    [/^正在检查更新…$/, function () { return 'Checking…'; }],
    [/^正在检查…$/, function () { return 'Checking…'; }],
    [/^已是最新版本（(.+)）$/, function (m) { return 'Up to date (' + trInner(m[1]) + ')'; }],
    [/^已忽略 v(.+)$/, function (m) { return 'Ignored v' + m[1]; }],
    [/^已忽略 v(.+) 的自动提醒：.*$/, function (m) { return 'Auto-update reminders for v' + m[1] + ' are muted'; }],
    [/^已忽略\s*已忽略$/, function () { return 'Ignored'; }],
    [/^（已忽略）$/, function () { return ' (muted)'; }],
    [/^v(.+)（已忽略）$/, function (m) { return 'v' + m[1] + ' (muted)'; }],
    [/^已忽略此版本$/, function () { return 'Version ignored'; }],
    [/^还差一步：给「(.+)」选横屏或竖屏$/, function (m) { return 'Pick portrait or landscape for "' + trInner(m[1]) + '"'; }],
    [/^还差一步：给「(.+)」选横屏还是竖屏（点上面两个方向之一完成设定）$/, function (m) { return 'Almost there: pick portrait or landscape for "' + trInner(m[1]) + '" above'; }],
    [/^把当前这套恢复成「(.+)」的标准布局？其它状态不动。$/, function (m) { return 'Reset current layout to the standard "' + trInner(m[1]) + '" preset? Other modes stay unchanged.'; }],
    [/^恢复当前方向的标准布局？$/, function () { return 'Reset to the standard layout for this orientation?'; }],
    [/^恢复到默认布局$/, function () { return 'Reset to default layout'; }],
    [/^全屏：需加到主屏幕$/, function () { return 'Fullscreen: add to Home Screen'; }],
    [/^全屏（加到主屏幕）$/, function () { return 'Fullscreen (add to Home Screen)'; }],
    [/^已在主屏幕模式（无地址栏）$/, function () { return 'Home Screen app (no address bar)'; }],
    [/^视频壁纸要新版 APK（现在是 v(\d+)）.*$/, function (m) { return 'Video wallpaper requires a newer APK (current: v' + m[1] + ')'; }],
    [/^当前 APP 还是 v(\d+)：.*$/, function (m) { return 'App is v' + m[1]; }],
    [/^当前运行环境：APP\s+(.+)$/, function (m) { return 'Running in App ' + trInner(m[1]); }],
    [/^已存：(.+)$/, function (m) { return 'Saved: ' + m[1]; }],
    [/^已存视频壁纸：(.+)·\s*([^，,]+).*$/, function (m) { return 'Saved video: ' + m[1] + ' · ' + m[2]; }],
    [/^色带色板：(.*)\s*›$/, function (m) { return 'Strip palette: ' + trInner(m[1]) + ' ›'; }],
    [/^右侧色带：(.*)$/, function (m) { return 'Color strip: ' + trInner(m[1]); }],
    [/^第\s*(\d+)\s*页$/, function (m) { return 'Page ' + m[1]; }],
    [/^共\s*(\d+)\s*页$/, function (m) { return m[1] + ' pages'; }],
    [/^(\d+)\s*个参数：(.*)$/, function (m) { return m[1] + ' parameters: ' + m[2]; }],
    [/^安装说明$/, function () { return 'Setup Guide'; }]
  ];

  // 用于非精确命中字符串里的常见中文短语替换（英文模式最后兜底）
  var enBuckets = null;
  function buildEnBuckets() {
    var all = {};
    for (var u in UI) {
      if (!Object.prototype.hasOwnProperty.call(UI, u)) continue;
      if (u.length >= 2 && u.length <= 14 && hasCJK(u) && !/[<>「」]/.test(u) && UI[u] && UI[u][0]) {
        all[u] = UI[u][0];
      }
    }
    for (var k in KRITA) {
      if (!Object.prototype.hasOwnProperty.call(KRITA, k)) continue;
      if (k.length >= 2 && k.length <= 12 && KRITA[k] && KRITA[k][0]) {
        if (!(k in all)) all[k] = KRITA[k][0];
      }
    }
    enBuckets = Object.create(null);
    for (var kk in all) {
      if (!Object.prototype.hasOwnProperty.call(all, kk)) continue;
      var c0 = kk.charAt(0);
      (enBuckets[c0] || (enBuckets[c0] = [])).push([kk, all[kk]]);
    }
    for (var c in enBuckets) {
      if (Object.prototype.hasOwnProperty.call(enBuckets, c)) {
        enBuckets[c].sort(function (a, b) { return b[0].length - a[0].length; });
      }
    }
  }

  function enPhraseFallback(str) {
    if (!enBuckets) buildEnBuckets();
    var out = '', i = 0, n = str.length, changed = false;
    while (i < n) {
      var ch = str.charAt(i);
      var b = (ch.charCodeAt(0) > 0x2e80) ? enBuckets[ch] : null;
      var hit = false;
      if (b) {
        for (var j = 0; j < b.length; j++) {
          if (str.substr(i, b[j][0].length) === b[j][0]) {
            out += b[j][1];
            i += b[j][0].length;
            hit = true;
            changed = true;
            break;
          }
        }
      }
      if (hit) continue;
      out += ch;
      i++;
    }
    // 清理中英交界多余空格：英文短语替换后出现的全角标点换半角
    if (changed) {
      out = out.replace(/，/g, ', ').replace(/。/g, '. ').replace(/；/g, '; ').replace(/：/g, ': ')
               .replace(/！/g, '! ').replace(/？/g, '?').replace(/「/g, '"').replace(/」/g, '"')
               .replace(/（/g, ' (').replace(/）/g, ') ').replace(/、/g, ', ');
      out = out.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').replace(/([([])\s+/g, '$1').trim();
    }
    return out;
  }

  function lookupExact(s) {
    var idx = activeLang === 'tw' ? 1 : 0;
    var e = UI[s];
    if (e && e.length > idx && e[idx]) return e[idx];
    var k = KRITA[s];
    if (k && k.length > idx && k[idx]) return k[idx];
    return null;
  }

  function translate(s) {
    if (s == null || typeof s !== 'string') return s;
    if (activeLang === 'zh') return s;
    if (!hasCJK(s)) return s;

    // 精确命中（UI 词典优先，其次 Krita 官方术语表）
    var ex = lookupExact(s);
    if (ex) return ex;

    if (activeLang === 'tw') return twConvert(s);

    // English：模板规则优先，其次短语级替换
    for (var i = 0; i < EN_RULES.length; i++) {
      var m = s.match(EN_RULES[i][0]);
      if (m) return EN_RULES[i][1](m);
    }
    return enPhraseFallback(s);
  }

  // 工具箱原生控件标签专用：去首尾冒号做 Krita 官方词典精确反查，再退回普通翻译
  function term(s) {
    if (s == null || typeof s !== 'string') return s;
    if (activeLang === 'zh' || !hasCJK(s)) return s;
    var t0 = s.replace(/^\s+|\s+$/g, '');
    var m = t0.match(/^(.+?)([:：])?$/);
    var core = m ? m[1] : t0;
    var tail = m && m[2] ? m[2] : '';
    var hit = lookupExact(core);
    if (hit) return hit + (tail ? ':' : '');
    // Krita Qt 标签常见带括号快捷键或提示（例如「大小 (1)」），先尝试整串精确，再退 t()
    return translate(s);
  }

  // ---- DOM 文本与常用属性扫描 ----
  function scanNodeText(node) {
    var val = node.nodeValue;
    if (val == null) return;
    // 若是上次翻译写入的值则不动；若外部已改写则重新翻译
    if (node._kbOut !== undefined && val === node._kbOut) return;
    if (!hasCJK(val)) { node._kbOut = val; return; }
    var out = translate(val);
    if (out !== val) {
      node.nodeValue = out;
      node._kbOut = out;
    } else {
      node._kbOut = val;
    }
  }

  var ATTRS = ['title', 'placeholder', 'aria-label'];
  function scanElementAttrs(el) {
    if (!el.getAttribute) return;
    if (el.hasAttribute && el.hasAttribute('data-noi18n')) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (!el.hasAttribute(a)) continue;
      var v = el.getAttribute(a);
      var cache = el._kbAttrOut || (el._kbAttrOut = Object.create(null));
      if (cache[a] !== undefined && v === cache[a]) continue;
      if (!hasCJK(v)) { cache[a] = v; continue; }
      var out = translate(v);
      if (out !== v) {
        el.setAttribute(a, out);
        cache[a] = out;
      } else {
        cache[a] = v;
      }
    }
  }

  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, CODE: 0 }; // CODE 里的中文菜单提示也要翻，所以设 0

  function scan(root) {
    if (!root || activeLang === 'zh') return;
    if (root.nodeType === 3) { scanNodeText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (SKIP_TAGS[root.tagName]) return;
      if (root.hasAttribute && root.hasAttribute('data-noi18n')) return;
      scanElementAttrs(root);
    }
    var walker = document.createTreeWalker ? document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false) : null;
    if (walker) {
      var nodes = [];
      var cur = walker.nextNode();
      while (cur) { nodes.push(cur); cur = walker.nextNode(); }
      for (var i = 0; i < nodes.length; i++) {
        var pn = nodes[i].parentNode;
        if (pn && pn.tagName && (pn.tagName === 'SCRIPT' || pn.tagName === 'STYLE')) continue;
        var pe = pn;
        var skip = false;
        while (pe && pe !== root.parentNode) {
          if (pe.hasAttribute && pe.hasAttribute('data-noi18n')) { skip = true; break; }
          pe = pe.parentNode;
        }
        if (!skip) scanNodeText(nodes[i]);
      }
    }
    // 扫描子元素 title/placeholder/aria-label
    if (root.querySelectorAll) {
      var els = root.querySelectorAll('[title],[placeholder],[aria-label]');
      for (var j = 0; j < els.length; j++) {
        var ep = els[j], sk = false;
        while (ep && ep !== root) {
          if (ep.hasAttribute && ep.hasAttribute('data-noi18n')) { sk = true; break; }
          ep = ep.parentNode;
        }
        if (!sk) scanElementAttrs(els[j]);
      }
    }
  }

  var observer = null, obsTimer = 0, pendingSet = null;
  function startObserver() {
    if (observer || activeLang === 'zh' || !win.MutationObserver || !document.body) return;
    pendingSet = [];
    observer = new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        if (r.type === 'characterData' && r.target) pendingSet.push(r.target);
        else if (r.addedNodes) {
          for (var j = 0; j < r.addedNodes.length; j++) pendingSet.push(r.addedNodes[j]);
        }
        if (r.type === 'attributes' && r.target) pendingSet.push(r.target);
      }
      if (!obsTimer) {
        obsTimer = setTimeout(function () {
          obsTimer = 0;
          var list = pendingSet;
          pendingSet = [];
          for (var k = 0; k < list.length; k++) {
            try { scan(list[k]); } catch (e) {}
          }
        }, 80);
      }
    });
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS
    });
  }

  KB.t = translate;
  KB.i18n = {
    mode: savedMode,
    lang: activeLang,
    t: translate,
    term: term,
    twConvert: twConvert,
    scan: scan,
    detect: detectByRegion,
    setMode: function (m) {
      if (m !== 'auto' && m !== 'zh' && m !== 'tw' && m !== 'en') m = 'auto';
      try { localStorage.setItem(KEY, m); } catch (e) {}
      try { sessionStorage.setItem(KEY, m); } catch (e) {}
      try { location.reload(); } catch (e) {}
    },
    start: function () {
      if (activeLang === 'zh') return;
      var run = function () {
        try { scan(document.body); } catch (e) {}
        startObserver();
      };
      if (document.body) run();
      else document.addEventListener('DOMContentLoaded', run);
      // 首屏连接与模块挂载后再补扫两次（mounts 重建的纯 textContent 文案）
      setTimeout(run, 400);
      setTimeout(run, 1500);
    }
  };
  // 立即启动（脚本在 body 底部所有其它模块之前加载，document.body 已存在）
  KB.i18n.start();
})();
