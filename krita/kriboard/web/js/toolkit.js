/* toolkit.js —— 「工具箱 + 工具选项」套件（0.1.0）
 *
 * 左 1 比例：Krita 工具箱全部工具（原生 QIcon 图标，后端 icon token 经 ui.icons 批量拉取）
 * 右 3 比例：当前激活工具的完整工具选项（滑条、复选/单选、下拉、按钮组/菜单、分页、色块、文本、网格）。
 *
 * 同步口径（用户定稿）：
 *   - 出站（Kriboard → 电脑）：滑条拖动/步进/切换实时下发 param.set，电脑端始终实时同步；
 *   - 入站（电脑 → Kriboard）：本机正在调节的控件加锁，松手/点选满 0.7 秒后才接收服务器值，
 *     避免回包比手慢导致的数值回跳与闪烁；
 *   - 切工具瞬间锁定 activeTool 高亮，防止旧快照把高亮弹回原工具闪一下。
 *
 * 防闪烁结构原则：
 *   - 所有行、工具按钮按稳定 key 复用 DOM，schema 未变只改文本/数值/选中类，绝不重建；
 *   - 用户点击与服务器入站共用同一套 paint 函数，本机乐观状态只写 local 覆盖层，单向一致；
 *   - 原生滚动（不叠加任何自定义惯性，抬手即停），无外发光、无蓝色闪光。
 */
(function () {
  'use strict';

  window.KB = window.KB || {};
  KB.MOUNTS = KB.MOUNTS || {};

  var LOCK_MS = 700;
  // 手机竖屏 4×8：支持 3 格宽与 1 格模块拼行；手机横屏 8×4：高度最多 4 行，给宽版档位让选项舒展
  var PHONE_P_SIZES = [[4, 4], [3, 4], [4, 3], [3, 3]];
  var PHONE_L_SIZES = [[4, 4], [4, 3], [5, 3], [6, 3]];
  var TABLET_SIZES = (function () {
    var out = [];
    for (var w = 4; w <= 6; w++) {
      for (var h = 3; h <= 7; h++) out.push([w, h]);
    }
    return out;
  })();
  var GROUPS = ['基础工具', '形状工具', '变形工具', '填充工具', '视图工具', '选择工具'];

  /* 左栏工具范围统一解析（兼容多选与历史单选存档）：
     - 'all' / undefined / null / []  → 返回 null，表示不过滤（显示全部）
     - 旧字符串 '基础工具'           → 返回 ['基础工具']
     - 新多选数组 ['基础工具',...]    → 返回去重后的非空组名数组
     左侧显示顺序始终按 Krita 原生分组顺序稳定排列，与勾选先后无关。 */
  function normGroupFilter(gf) {
    if (gf === undefined || gf === null || gf === '' || gf === 'all') return null;
    if (typeof gf === 'string') return [gf];
    if (Array.isArray(gf)) {
      var seen = {}, out = [];
      for (var i = 0; i < gf.length; i++) {
        var g = String(gf[i] || '');
        if (g && g !== 'all' && !seen[g]) { seen[g] = 1; out.push(g); }
      }
      return out.length ? out : null;
    }
    return null;
  }
  function groupOrderIndex(g) {
    var i = GROUPS.indexOf(g);
    return i >= 0 ? i : (g === '其他工具' ? 90 : 50);
  }
  function sortGroupNames(arr) {
    return arr.slice().sort(function (a, b) { return groupOrderIndex(a) - groupOrderIndex(b); });
  }

  /* ---------------- 基础小工具 ---------------- */

  function H(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = (window.KB && window.KB.t) ? window.KB.t(String(text)) : String(text);
    return el;
  }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function fmtNum(v, dec) {
    var n = Number(v);
    if (!isFinite(n)) return '0';
    dec = clamp(dec | 0, 0, 6);
    var s = n.toFixed(dec);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s || '0';
  }

  function stepOf(seg) {
    var st = Number(seg.step);
    if (st > 0) return st;
    var d = clamp(seg.dec | 0, 0, 6);
    return d === 0 ? 1 : Math.pow(10, -d);
  }

  function quantize(val, seg) {
    var dec = clamp(seg.dec | 0, 0, 6);
    var st = stepOf(seg);
    var v = Math.round(val / st) * st;
    v = Number(v.toFixed(Math.max(dec, 4)));
    return clamp(v, Number(seg.min), Number(seg.max));
  }

  function buzz(ms) { try { if (KB.buzz) KB.buzz(ms || 8); } catch (e) {} }
  function toast(ctx, msg) { try { if (ctx && ctx.toast) ctx.toast(msg); } catch (e) {} }

  /* ---------------- 全局共享原生图标缓存 ---------------- */

  var ICON_CACHE = Object.create(null);   // token -> dataURL 或 ''（已确认无图标）
  var ICON_INFLIGHT = Object.create(null);
  var ICON_FAIL_AT = 0;
  var ICON_SUBS = [];

  function onIconsReady(fn) {
    ICON_SUBS.push(fn);
    return function () {
      var i = ICON_SUBS.indexOf(fn);
      if (i >= 0) ICON_SUBS.splice(i, 1);
    };
  }

  function emitIcons() {
    for (var i = ICON_SUBS.length - 1; i >= 0; i--) {
      try { ICON_SUBS[i](); } catch (e) {}
    }
  }

  function requestIcons(tokens, link) {
    if (!link || !link.connected || !tokens || !tokens.length) return;
    if (Date.now() < ICON_FAIL_AT) return;
    var missing = [], seen = Object.create(null);
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (!t || seen[t]) continue;
      seen[t] = true;
      if (!(t in ICON_CACHE) && !ICON_INFLIGHT[t]) {
        ICON_INFLIGHT[t] = true;
        missing.push(t);
      }
    }
    for (var off = 0; off < missing.length; off += 40) {
      (function (b) {
        link.cmd('ui.icons', { names: b }, 9000).then(function (ret) {
          for (var j = 0; j < b.length; j++) {
            var k = b[j];
            ICON_CACHE[k] = (ret && typeof ret[k] === 'string' && ret[k]) ? ret[k] : '';
            delete ICON_INFLIGHT[k];
          }
          emitIcons();
        }, function () {
          for (var j = 0; j < b.length; j++) delete ICON_INFLIGHT[b[j]];
          ICON_FAIL_AT = Date.now() + 3000;
        });
      })(missing.slice(off, off + 40));
    }
  }

  /* 长按工具图标显示名称小气泡（单例复用，无外发光，pointer-events:none） */
  var _tipEl = null, _tipTimer = null;
  function hideToolBubble() {
    if (_tipTimer) { clearTimeout(_tipTimer); _tipTimer = null; }
    if (_tipEl) _tipEl.style.display = 'none';
  }
  function showToolBubble(btn, text) {
    if (!_tipEl || !_tipEl.parentNode) {
      _tipEl = H('div', 'tk-tip-bubble');
      document.body.appendChild(_tipEl);
    }
    _tipEl.textContent = text;
    _tipEl.style.left = '-9999px';
    _tipEl.style.top = '-9999px';
    _tipEl.style.display = 'block';
    var r = btn.getBoundingClientRect();
    var tw = _tipEl.offsetWidth || 90, th = _tipEl.offsetHeight || 26;
    var lx = r.right + 8;
    if (lx + tw > window.innerWidth - 8) lx = Math.max(8, r.left + r.width / 2 - tw / 2);
    var ty = (lx < r.right && lx + tw > r.left) ? (r.top - th - 7) : (r.top + r.height / 2 - th / 2);
    if (ty < 8) ty = r.bottom + 6;
    _tipEl.style.left = Math.round(Math.max(8, lx)) + 'px';
    _tipEl.style.top = Math.round(ty) + 'px';
    if (_tipTimer) clearTimeout(_tipTimer);
    _tipTimer = setTimeout(function () { if (_tipEl) _tipEl.style.display = 'none'; }, 1250);
  }

  // 收集右栏所有控件需要的图标 token（后端 btns 的 it.icon 是布尔值，真正的 token 在 iconKey）
  function collectOptionIcons(options) {
    var out = [];
    for (var i = 0; i < options.length; i++) {
      var o = options[i];
      if (!o) continue;
      if (o.type === 'tabs' && o.items) {
        for (var t = 0; t < o.items.length; t++) {
          var tk = o.items[t] && o.items[t].iconKey;
          if (typeof tk === 'string' && tk) out.push(tk);
        }
      }
      var segs = (o.segs && o.segs.length) ? o.segs : (o.kind ? [o] : []);
      for (var j = 0; j < segs.length; j++) {
        var s = segs[j];
        if (!s) continue;
        var items = s.items;
        if (s.kind === 'action' && s.item) items = [s.item];
        if (items && items.length) {
          for (var m = 0; m < items.length; m++) {
            var it = items[m];
            if (!it) continue;
            var key = (typeof it.iconKey === 'string' && it.iconKey) ? it.iconKey : (typeof it.icon === 'string' ? it.icon : '');
            if (key) out.push(key);
          }
        }
      }
    }
    return out;
  }

  function makeIcon(iconKey, cls, fallbackChar) {
    var wrap = H('span', (cls || '') + ' tk-icbox');
    if (!iconKey) {
      if (fallbackChar) wrap.textContent = fallbackChar;
      return wrap;
    }
    if (ICON_CACHE[iconKey] === '') {
      wrap.classList.add('noic');
      if (fallbackChar) wrap.textContent = fallbackChar;
      return wrap;
    }
    var img = H('img', 'tk-ic');
    img.alt = '';
    img.draggable = false;
    img.setAttribute('data-ickey', iconKey);
    if (ICON_CACHE[iconKey]) img.src = ICON_CACHE[iconKey];
    else wrap.classList.add('wait');
    wrap.appendChild(img);
    return wrap;
  }

  function hydrateIconsIn(root) {
    if (!root || !root.querySelectorAll) return;
    var wraps = root.querySelectorAll('.tk-icbox');
    for (var i = 0; i < wraps.length; i++) {
      var wrap = wraps[i];
      var im = wrap.querySelector('img[data-ickey]');
      if (im) {
        var k = im.getAttribute('data-ickey');
        var url = ICON_CACHE[k];
        if (url) {
          if (im.getAttribute('src') !== url) im.src = url;
          if (wrap.classList.contains('wait')) wrap.classList.remove('wait');
        } else if (url === '') {
          // 确认该 token 无原生图标：移除 img 显示占位字（如 label 首字）
          if (im.parentNode === wrap) wrap.removeChild(im);
          wrap.classList.remove('wait');
          wrap.classList.add('noic');
          var fb = wrap.getAttribute('data-fb') || '';
          if (fb && wrap.textContent !== fb) wrap.textContent = fb;
        }
      }
    }
  }

  function bindSheetCleanup(fn) {
    var sheetEl = document.getElementById('sheet');
    if (!sheetEl || !window.MutationObserver) return;
    var ob = new MutationObserver(function () {
      if (!sheetEl.classList.contains('on')) {
        try { ob.disconnect(); } catch (e) {}
        fn();
      }
    });
    ob.observe(sheetEl, { attributes: true, attributeFilter: ['class'] });
  }

  /* ---------------- 模块本体 ---------------- */

  function toolkitModule(el, ctx, item) {
    if (!item.opts) item.opts = {};
    var defO = { cols: 3, labels: false, groupLabels: false, groupFilter: 'all', compact: false };
    for (var dk in defO) if (item.opts[dk] === undefined) item.opts[dk] = defO[dk];
    // 旧默认（单列图标+名称、未在详细面板手动选过排布）自动升级为纯图标紧凑网格
    if (!item.opts.layoutTouched && (item.opts.cols | 0) === 1 && item.opts.labels !== false) {
      item.opts.cols = 3;
      item.opts.labels = false;
      item.opts.groupLabels = false;
    }

    var root = H('div', 'tk');
    var left = H('div', 'tk-left');
    var right = H('div', 'tk-right');
    var rhead = H('div', 'tk-rhead');
    var rtitle = H('span', 'tk-rt', '工具箱');
    var rsub = H('span', 'tk-rs', '工具选项');
    rhead.appendChild(rtitle); rhead.appendChild(rsub);
    var rbody = H('div', 'tk-rbody');
    right.appendChild(rhead); right.appendChild(rbody);
    root.appendChild(left); root.appendChild(right);
    var sfadeL = H('div', 'tk-sfade l'), sfadeR = H('div', 'tk-sfade r');
    root.appendChild(sfadeL); root.appendChild(sfadeR);
    el.appendChild(root);

    function updateFades() {
      if (inst.destroyed) return;
      sfadeL.classList.toggle('on', left.scrollHeight - left.clientHeight - left.scrollTop > 4);
      sfadeR.classList.toggle('on', rbody.scrollHeight - rbody.clientHeight - rbody.scrollTop > 4);
    }
    left.addEventListener('scroll', updateFades, { passive: true });
    rbody.addEventListener('scroll', updateFades, { passive: true });

    var inst = {
      locks: Object.create(null),     // uid -> 到期时间戳
      local: Object.create(null),     // uid -> { value, checked, cur, color, text, sel }
      lockTimers: Object.create(null),
      lastSnap: null,
      renderedTool: null,         // rbody 当前实际渲染的后端工具 id（'__waiting__<id>' 表示等待切换占位）
      pendingTool: null,
      toolLockUntil: 0,
      toolNodes: Object.create(null),
      lastToolStruct: '',
      rowNodes: Object.create(null),
      lastStructSig: '',
      numTimers: Object.create(null),
      lastSentAt: Object.create(null),
      pendingNum: Object.create(null),
      destroyed: false,
      scrollLockTipUntil: 0,     // 滚动中/刚滚完一小段时间内禁止弹工具名长按气泡
      activeSliderAbort: null,   // 当前按住但还没定方向的滑条中止回调（滚动时调用，防止误改值）
      _cleanups: [],             // 模块卸载时要解绑的全局监听
    };

    function isLocked(uid) {
      return !!(inst.locks[uid] && Date.now() < inst.locks[uid]);
    }

    function lockUid(uid, localPatch) {
      if (!uid) return;
      inst.locks[uid] = Date.now() + LOCK_MS;
      if (localPatch) {
        var l = inst.local[uid] || {};
        for (var k in localPatch) if (localPatch.hasOwnProperty(k)) l[k] = localPatch[k];
        inst.local[uid] = l;
      }
      if (inst.lockTimers[uid]) clearTimeout(inst.lockTimers[uid]);
      inst.lockTimers[uid] = setTimeout(function () {
        delete inst.lockTimers[uid];
        delete inst.locks[uid];
        delete inst.local[uid];
        if (!inst.destroyed && inst.lastSnap) updateValuesOnly(inst.lastSnap);
      }, LOCK_MS + 60);
    }

    function eff(uid, field, serverVal, aliasField) {
      var lf = aliasField || field;
      if (isLocked(uid) && inst.local[uid] && (lf in inst.local[uid])) {
        return inst.local[uid][lf];
      }
      return serverVal;
    }

    function isEn(s) { return s && s.en !== false; }

    function setOff(node, en) {
      var off = !en;
      if (node._off !== off) { node._off = off; node.classList.toggle('off', off); }
    }

    function sendTopt(id, payload) {
      try { ctx.link.send('param.set', { id: id, v: payload }); } catch (e) {}
    }
    function sendSet(uid, op, extra) {
      var p = { uid: uid, op: op };
      if (extra) for (var k in extra) if (extra.hasOwnProperty(k)) p[k] = extra[k];
      sendTopt('topt.set', p);
    }

    /* 本地乐观修改后统一走一次值刷新（不会重建 DOM，不会闪） */
    function repaintLocal() {
      if (inst.lastSnap) updateValuesOnly(inst.lastSnap);
    }

    function pullOnce(delayMs) {
      setTimeout(function () {
        if (inst.destroyed || !ctx.link || !ctx.link.connected) return;
        ctx.link.cmd('state.get', {}, 5000).then(function (st) {
          if (inst.destroyed || !st || !st.toolkit) return;
          applySnapshot(st.toolkit);
        }, function () {});
      }, delayMs == null ? 140 : delayMs);
    }

    function sendNumThrottled(uid, val, immediate) {
      inst.pendingNum[uid] = val;
      var now = Date.now();
      var last = inst.lastSentAt[uid] || 0;
      if (immediate || now - last >= 26) {
        inst.lastSentAt[uid] = now;
        var v = inst.pendingNum[uid];
        delete inst.pendingNum[uid];
        if (inst.numTimers[uid]) { clearTimeout(inst.numTimers[uid]); delete inst.numTimers[uid]; }
        sendSet(uid, 'num', { v: v });
      } else if (!inst.numTimers[uid]) {
        inst.numTimers[uid] = setTimeout(function () {
          delete inst.numTimers[uid];
          if (inst.destroyed) return;
          var v2 = inst.pendingNum[uid];
          delete inst.pendingNum[uid];
          if (v2 !== undefined) {
            inst.lastSentAt[uid] = Date.now();
            sendSet(uid, 'num', { v: v2 });
          }
        }, Math.max(1, 26 - (now - last)));
      }
    }

    /* ---------------- 左栏工具箱 ---------------- */

    function applyOptsClasses() {
      var o = item.opts || {};
      var reqCols = Math.max(1, Math.min(4, (o.cols | 0) || 3));
      var labelsOn = o.labels !== false && reqCols === 1;
      var W = root.clientWidth || el.clientWidth || 320;
      // 左栏宽度用「精确像素」反推，不再写死 25% 比例：
      // 像素宽 = 列数 × 格子像素 + 缝隙(2px) + 内边距(6px)，格子和图标永远不会超出左栏挤在一起。
      var effCols = reqCols;
      if (!o.layoutTouched && !labelsOn && W < 230) effCols = 2;
      root.classList.toggle('tgrid', !labelsOn);
      if (root.classList.contains('cols2')) root.classList.remove('cols2');
      var leftPx;
      if (labelsOn) {
        leftPx = Math.max(92, Math.min(134, Math.round(W * 0.36)));
        root.style.setProperty('--tk-cols', '1');
      } else {
        var cellPx = effCols === 1 ? 32 : (effCols === 2 ? 28 : 30);
        var needW = effCols * cellPx + (effCols - 1) * 2 + 6;
        if (needW > W * 0.46) {
          cellPx = Math.max(24, Math.floor((Math.floor(W * 0.46) - (effCols - 1) * 2 - 6) / effCols));
          needW = effCols * cellPx + (effCols - 1) * 2 + 6;
        }
        leftPx = needW;
        root.style.setProperty('--tk-cols', String(effCols));
        root.style.setProperty('--tk-cell', cellPx + 'px');
        var icSz = Math.max(15, Math.min(24, Math.round(cellPx * 0.73)));
        root.style.setProperty('--tk-icsz', icSz + 'px');
      }
      root.style.gridTemplateColumns = leftPx + 'px minmax(0, 1fr)';
      sfadeL.style.width = leftPx + 'px';
      sfadeR.style.left = leftPx + 'px';
      sfadeR.style.right = '0px';
      sfadeR.style.width = 'auto';
      var compact = !!o.compact;
      if (root.classList.contains('compact') !== compact) root.classList.toggle('compact', compact);
      requestAnimationFrame(updateFades);
    }

    /* ---------------- 统一滚动协调（左栏 1 份 / 右栏 3 份，各自独立跟手滚） ----------------
       为什么自己用 pointer 驱动 scrollTop：
         1. .mod * 全局 touch-action:none，浏览器原生触摸滚动在模块里根本不会启动；
         2. 右栏铺满按钮/复选框/下拉框/滑条，若交给原生滚动，手指一碰控件或滑条就卡死或误改参数；
         3. 外壳 90° 旋转兜底下，原生纵向滚动方向与屏幕手势方向不一致。
       规则：
         · 位移 < 7px：不拦截任何事件，点按、长按看名字完全照旧；
         · 左栏任意方向滑过 7px 即滚（左栏没有横向手势）；右栏纵向占优才滚，横向留给滑条调值；
         · 一旦判定为滚动：取消左栏长按计时器、中止未定方向的滑条手势、拦截后续 pointer 事件与抬手 click，
           直接按内部坐标位移改 scrollTop——跟手、松手即停、零惯性；
         · 鼠标滚轮不受影响（原生 overflow:auto 照常用），鼠标按住拖列表同样支持。 */
    (function wireKitScroll() {
      var g = null;              // 当前进行中的手势状态
      var swallowClick = false;  // 是否正处于「等本次滚动残余 click」窗口
      var clickGuardTimer = null;

      function disarmClickGuard() {
        swallowClick = false;
        if (clickGuardTimer) { clearTimeout(clickGuardTimer); clickGuardTimer = null; }
        document.removeEventListener('click', onSwallowClick, true);
      }
      function onSwallowClick(ev) {
        disarmClickGuard();
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
      // 只在「本次滚动松手之后 → 下一次任意 pointerdown 之前」拦截旧手势可能合成的残余 click。
      // 一旦用户手指再次按下，onDown 第一行就立即撤掉它——新点击永远不会被误吞（没有时间窗口误伤）。
      function armClickGuard() {
        disarmClickGuard();
        swallowClick = true;
        document.addEventListener('click', onSwallowClick, true);
        clickGuardTimer = setTimeout(disarmClickGuard, 1000);   // 纯兜底防泄漏
      }

      // 读外壳 iframe 的 CSS 旋转角度（0 / ±90），没旋转或跨域拿不到就按 0
      function shellRotDeg() {
        if (window.parent === window) return 0;
        try {
          var f = window.parent.document.getElementById('frame');
          if (!f) return 0;
          var t = window.parent.getComputedStyle(f).transform;
          if (!t || t === 'none') return 0;
          var m = /matrix\(([-\d.e]+),\s*([-\d.e]+)/.exec(t);
          if (!m) return 0;
          var deg = Math.atan2(parseFloat(m[2]), parseFloat(m[1])) * 180 / Math.PI;
          return Math.abs(deg) < 0.5 ? 0 : deg;
        } catch (e) { return 0; }
      }

      // 屏幕位移 (dxs, dys) → 模块内部未旋转坐标系的位移 (ix, iy)
      function toLocalDelta(dxs, dys, deg) {
        if (!deg) return { x: dxs, y: dys };
        var rad = deg * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
        return { x: dxs * c + dys * s, y: -dxs * s + dys * c };
      }

      function stopGestureSession() {
        g = null;
        inst.scrollLockTipUntil = Date.now() + 300;
      }

      function onDown(e) {
        // 只要来了新的按下，先无条件撤掉上一轮残余 click 拦截器，放行本次完整点击
        if (swallowClick) disarmClickGuard();
        if (inst.destroyed || ctx.editing) return;
        if (e.button != null && e.button !== 0) return;
        if (!root.contains(e.target)) return;
        if (g && e.pointerId !== g.pid) {
          // 第二根手指按下：若正在滚先收掉本次滚动状态，避免多指抢 scrollTop
          stopGestureSession();
          return;
        }
        var tg = e.target;
        if (!tg || !tg.closest) return;
        if (tg.closest('input,textarea,canvas,[data-noscroll]')) return;   // 输入框/取色画布手势归控件自己
        var inLeft = left.contains(tg);
        var scEl = inLeft ? left : (rbody.contains(tg) ? rbody : null);
        if (!scEl) return;
        g = {
          pid: e.pointerId, scEl: scEl, inLeft: inLeft, target: tg,
          sx: e.clientX, sy: e.clientY, lx: e.clientX, ly: e.clientY,
          mode: 'pending', movedScroll: false, ts: Date.now(),
          rot: shellRotDeg(),
        };
      }

      function onMove(e) {
        if (!g || e.pointerId !== g.pid) return;
        if (g.mode === 'control') { g = null; return; }
        var dx = e.clientX - g.sx, dy = e.clientY - g.sy;
        if (g.mode === 'pending') {
          if (Math.hypot(dx, dy) < 8) return;          // 还在点按抖动容差内（与长按容差一致 8px），原样放行
          var loc = toLocalDelta(dx, dy, g.rot);
          // 左栏无横向手势 → 任意方向超阈值都滚；右栏只有纵向占优才滚，横向交给滑条
          if (!g.inLeft && Math.abs(loc.y) < Math.abs(loc.x)) {
            g.mode = 'control';
            g = null;
            return;
          }
          g.mode = 'scroll';
          inst.scrollLockTipUntil = Date.now() + 300;
          // 取消按住的工具按钮长按气泡计时器，并收起已弹出的气泡
          var btn = g.target.closest ? g.target.closest('.tk-tl') : null;
          if (btn && btn._clearLp) btn._clearLp();
          hideToolBubble();
          // 若起手压在滑条上、滑条还处在「待定方向」状态，让它干净退出本次手势
          if (inst.activeSliderAbort) {
            var ab = inst.activeSliderAbort;
            inst.activeSliderAbort = null;
            try { ab(); } catch (err) {}
          }
          // 清掉按钮按下时的轻按高亮，滚动完别留着像被选中了
          var taps = g.scEl.querySelectorAll('.tap');
          for (var ti = 0; ti < taps.length; ti++) taps[ti].classList.remove('tap');
        }
        if (g.mode === 'scroll') {
          // 这里不 cancel pointermove：touch-action:none 已在源头禁掉原生滚动，取消 pointermove
          // 会把整段触摸序列标记为「已消费」，导致 Chromium 在滑完后的第一次轻点偶发不合成 click。
          e.stopPropagation();
          var cur = toLocalDelta(e.clientX - g.lx, e.clientY - g.ly, g.rot);
          g.lx = e.clientX; g.ly = e.clientY;
          if (Math.abs(cur.y) > 0.01) {
            g.scEl.scrollTop -= cur.y;
            g.movedScroll = true;
            inst.scrollLockTipUntil = Date.now() + 300;
            updateFades();
          }
        }
      }

      function onEnd(e) {
        if (!g || (e.pointerId != null && e.pointerId !== g.pid)) return;
        if (g.mode === 'scroll') {
          var needGuard = g.movedScroll && e.type === 'pointerup';
          if (e.type === 'pointerup') {
            if (e.cancelable) e.preventDefault();
            e.stopPropagation();
          }
          stopGestureSession();
          if (needGuard) armClickGuard();
        } else {
          // 原地轻点松手：正常交给浏览器原生 click；若浏览器因前序手势状态没合成 click，30ms 后补一次激活
          var tapTarget = g.target, downTs = g.ts || 0;
          g = null;
          if (e.type === 'pointerup' && downTs && (Date.now() - downTs < 360) && tapTarget && tapTarget.isConnected) {
            var clickEl = tapTarget.closest ? tapTarget.closest('.tk-tl,.tk-ck,.tk-bt,.tk-cb,.tk-rp') : null;
            if (clickEl && root.contains(clickEl)) {
              var done = false;
              function onNativeClick() {
                if (done) return;
                done = true;
                document.removeEventListener('click', onNativeClick, true);
              }
              document.addEventListener('click', onNativeClick, true);
              setTimeout(function () {
                if (done) return;
                done = true;
                document.removeEventListener('click', onNativeClick, true);
                if (!inst.destroyed && clickEl.isConnected && root.contains(clickEl)) {
                  try { clickEl.click(); } catch (err) {}
                }
              }, 30);
            }
          }
        }
      }

      document.addEventListener('pointerdown', onDown, true);
      document.addEventListener('pointermove', onMove, true);
      document.addEventListener('pointerup', onEnd, true);
      document.addEventListener('pointercancel', onEnd, true);
      inst._cleanups.push(function () {
        document.removeEventListener('pointerdown', onDown, true);
        document.removeEventListener('pointermove', onMove, true);
        document.removeEventListener('pointerup', onEnd, true);
        document.removeEventListener('pointercancel', onEnd, true);
        disarmClickGuard();
      });
    })();

    // 纯读函数：绝不在 getter 里清 pendingTool（旧代码在 prevEff 和 active 两次调用间改变返回值，
    // 导致从 Kriboard 切工具时 activeChanged 恒为 false，旧工具的锁和 DOM 全被带进新工具）。
    function currentActiveId(snap) {
      if (inst.pendingTool && Date.now() < inst.toolLockUntil) return inst.pendingTool;
      return (snap && snap.activeTool) || null;
    }

    function toolLabelOf(tid, snap) {
      if (snap && snap.tools) {
        for (var i = 0; i < snap.tools.length; i++) {
          if (snap.tools[i].id === tid) return snap.tools[i].label || tid;
        }
      }
      return tid || '工具箱';
    }

    function updateHeaderTitle(effActive, snap) {
      var lbl = toolLabelOf(effActive, snap);
      if (snap && effActive === snap.activeTool && snap.activeLabel) lbl = snap.activeLabel;
      if (rtitle.textContent !== lbl) rtitle.textContent = lbl;
    }

    function renderTools(snap, effActive) {
      var o = item.opts || {};
      var gfList = normGroupFilter(o.groupFilter);
      var gfKey = gfList ? sortGroupNames(gfList).join('\u0001') : 'all';
      var gfMap = null;
      if (gfList) {
        gfMap = Object.create(null);
        for (var gi = 0; gi < gfList.length; gi++) gfMap[gfList[gi]] = 1;
      }
      var raw = snap.tools || [];
      // 按 Krita 工具箱原生大类稳定聚簇：同一分组只出现一次小标题，组内保持原生先后顺序
      var GO = { '基础工具': 0, '形状工具': 1, '变形工具': 2, '填充工具': 3, '视图工具': 4, '选择工具': 5, '其他工具': 8 };
      var pairs = [];
      for (var i = 0; i < raw.length; i++) {
        if (gfMap && !gfMap[raw[i].group]) continue;
        var gn = raw[i].group || '';
        var go = Object.prototype.hasOwnProperty.call(GO, gn) ? GO[gn] : 6;
        pairs.push({ t: raw[i], go: go, oi: i });
      }
      pairs.sort(function (a, b) { return (a.go - b.go) || (a.oi - b.oi); });
      var list = [];
      for (var pi = 0; pi < pairs.length; pi++) list.push(pairs[pi].t);
      var colsN = Math.max(1, Math.min(4, (o.cols | 0) || 3));
      var labelsOn = o.labels !== false && colsN === 1;
      var groupHdrOn = o.groupLabels === true;

      var ids = [];
      for (var j = 0; j < list.length; j++) ids.push(list[j].id);
      var struct = colsN + ':' + (labelsOn ? 1 : 0) + ':' + (groupHdrOn ? 1 : 0) + ':' + gfKey + ':' + ids.join(',');

      if (struct !== inst.lastToolStruct) {
        inst.lastToolStruct = struct;
        left.textContent = '';
        inst.toolNodes = Object.create(null);
        var lastG = null, needed = [];
        for (var k = 0; k < list.length; k++) {
          (function (t) {
            var gChanged = (lastG !== null && t.group !== lastG);
            if (groupHdrOn && (lastG === null || t.group !== lastG)) {
              left.appendChild(H('div', 'tk-grp', t.group || ''));
            } else if (!groupHdrOn && gChanged) {
              left.appendChild(H('div', 'tk-gsep'));
            }
            lastG = t.group;
            var b = H('button', 'tk-tl' + (labelsOn ? '' : ' iconly'));
            b.type = 'button';
            b.setAttribute('data-tid', t.id);
            var fullLbl = t.label || t.id;
            b.title = fullLbl + (t.tip && t.tip !== fullLbl ? ' · ' + t.tip : '');
            b.setAttribute('aria-label', fullLbl);
            var icKey = t.icon || ('tool:' + t.id);
            var ic = makeIcon(icKey, 'tk-tl-ic', t.label ? t.label.slice(0, 1) : '');
            ic.setAttribute('data-fb', t.label ? t.label.slice(0, 1) : '');
            b.appendChild(ic);
            needed.push(icKey);
            if (labelsOn) b.appendChild(H('span', 'tk-tl-t', fullLbl));
            var lpTimer = null, lpStart = null, lpFired = false;
            function clearLp() {
              if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
              lpStart = null;
            }
            b._clearLp = clearLp;
            b.addEventListener('pointerdown', function (ev) {
              lpFired = false;
              if (ctx.editing || (ev.button != null && ev.button > 0)) return;
              clearLp();
              lpStart = { x: ev.clientX, y: ev.clientY };
              lpTimer = setTimeout(function () {
                lpTimer = null;
                if (inst.destroyed || !lpStart) return;
                if (Date.now() < inst.scrollLockTipUntil) { clearLp(); return; }
                lpFired = true;
                showToolBubble(b, fullLbl);
                buzz(8);
              }, 450);
            });
            b.addEventListener('pointermove', function (ev) {
              if (lpStart && (Math.abs(ev.clientX - lpStart.x) > 8 || Math.abs(ev.clientY - lpStart.y) > 8)) clearLp();
            });
            b.addEventListener('pointerup', clearLp);
            b.addEventListener('pointercancel', clearLp);
            b.addEventListener('pointerleave', clearLp);
            b.addEventListener('contextmenu', function (ev) { if (lpFired) ev.preventDefault(); });
            b.addEventListener('click', function (ev) {
              ev.preventDefault(); ev.stopPropagation();
              if (lpFired) { lpFired = false; return; }
              if (ctx.editing) return;
              selectTool(t.id);
            });
            left.appendChild(b);
            inst.toolNodes[t.id] = b;
          })(list[k]);
        }
        requestIcons(needed, ctx.link);
        hydrateIconsIn(left);
      }

      for (var id in inst.toolNodes) {
        if (!Object.prototype.hasOwnProperty.call(inst.toolNodes, id)) continue;
        var btn = inst.toolNodes[id];
        var on = (id === effActive);
        if (btn._on !== on) { btn._on = on; btn.classList.toggle('on', on); }
      }
    }

    function selectTool(tid) {
      if (!tid || !inst.lastSnap) return;
      if (currentActiveId(inst.lastSnap) === tid) { buzz(5); return; }
      inst.pendingTool = tid;
      inst.toolLockUntil = Date.now() + 900;
      updateHeaderTitle(tid, inst.lastSnap);
      renderTools(inst.lastSnap, tid);
      showWaitingOptions(tid, inst.lastSnap);
      buzz(8);
      sendTopt('topt.select', { id: tid });
      pullOnce(130);
      pullOnce(340);
    }

    /* ---------------- 控件构建与原地更新（每个闭包只读 rec.seg，绝不读旧 seg 参数） ---------------- */

    /* 滑条 */
    function buildSlider(seg, inlineMode) {
      var rec = { kind: 'slider', seg: seg };
      var w = H('div', 'tk-sl' + (inlineMode ? ' inl' : ''));
      var head = H('div', 'tk-sl-h');
      var lb = H('span', 'tk-sl-lb', seg.label || '');
      var valBtn = H('button', 'tk-sl-val');
      valBtn.type = 'button';
      head.appendChild(lb); head.appendChild(valBtn);

      var bar = H('div', 'tk-sl-b');
      var minus = H('button', 'tk-sl-st', '−');
      minus.type = 'button'; minus.setAttribute('data-nosfx', '');
      var track = H('div', 'tk-sl-tr');
      var fill = H('div', 'tk-sl-fl');
      var thumb = H('div', 'tk-sl-th');
      track.appendChild(fill); track.appendChild(thumb);
      var plus = H('button', 'tk-sl-st', '+');
      plus.type = 'button'; plus.setAttribute('data-nosfx', '');
      bar.appendChild(minus); bar.appendChild(track); bar.appendChild(plus);
      w.appendChild(head); w.appendChild(bar);
      rec.el = w;

      rec.paint = function () {
        var s = rec.seg;
        var v = Number(eff(s.uid, 'value', s.value));
        if (!isFinite(v)) v = 0;
        var lbTxt = s.label || '';
        if (lb.textContent !== lbTxt) lb.textContent = lbTxt;
        lb.style.display = lbTxt ? '' : 'none';

        var vs = fmtNum(v, s.dec) + (s.suffix || '');
        if (valBtn.textContent !== vs) valBtn.textContent = vs;
        var lo = Number(s.min), hi = Number(s.max);
        var ratio = hi > lo ? clamp((v - lo) / (hi - lo), 0, 1) : 0;
        var pct = (ratio * 100).toFixed(2) + '%';
        if (fill.style.width !== pct) fill.style.width = pct;
        var lp = (ratio * 100).toFixed(2) + '%';
        if (thumb.style.left !== lp) thumb.style.left = lp;
        setOff(w, isEn(s));
      };

      function applyLocalNum(v, immediate) {
        var s = rec.seg;
        v = quantize(v, s);
        lockUid(s.uid, { value: v });
        rec.paint();
        sendNumThrottled(s.uid, v, immediate);
        if (immediate) pullOnce(LOCK_MS + 90);
      }

      // 滑条手势三向分流：横向拨 = 调值（跟手），原地轻点 = 跳到点的位置，纵向滑 = 交给列表滚页面、数值一分不动。
      // 所以按下瞬间绝不立即跳值、也不加参数锁，等确认横向意图后才改值。
      var dragId = null, sx0 = 0, sy0 = 0, sDecided = false;
      function applyAtClientX(clientX, immediate) {
        var s = rec.seg;
        var r = track.getBoundingClientRect();
        if (r.width <= 1) return;
        var ratio = clamp((clientX - r.left) / r.width, 0, 1);
        applyLocalNum(Number(s.min) + ratio * (Number(s.max) - Number(s.min)), immediate);
      }
      function clearDragState(releasePid) {
        dragId = null;
        sDecided = false;
        w.classList.remove('drag');
        if (inst.activeSliderAbort === abortSlider) inst.activeSliderAbort = null;
        if (releasePid !== null && releasePid !== undefined) {
          try { track.releasePointerCapture(releasePid); } catch (err) {}
        }
      }
      function abortSlider() {
        if (dragId === null) return;
        clearDragState(dragId);   // 尚未改过值，只清手势与指针捕获，不动本地缓存避免闪值
      }

      track.addEventListener('pointerdown', function (e) {
        var s = rec.seg;
        if (!isEn(s) || (e.button != null && e.button !== 0)) return;
        e.preventDefault(); e.stopPropagation();
        if (dragId !== null) return;
        dragId = e.pointerId;
        sx0 = e.clientX; sy0 = e.clientY; sDecided = false;
        try { track.setPointerCapture(e.pointerId); } catch (err) {}
        inst.activeSliderAbort = abortSlider;
      });
      track.addEventListener('pointermove', function (e) {
        if (dragId === null || e.pointerId !== dragId) return;
        var dx = e.clientX - sx0, dy = e.clientY - sy0;
        if (!sDecided) {
          // 明显在竖着滑（比如协调器在边缘情况下没拦到 move）：自己主动退出，不改值
          if (Math.abs(dy) > 9 && Math.abs(dy) > Math.abs(dx) * 1.2) { abortSlider(); return; }
          if (Math.abs(dx) < 4 && Math.hypot(dx, dy) < 7) return;   // 还没确定方向，再等等
          sDecided = true;
          w.classList.add('drag');
          buzz(4);
        }
        e.preventDefault();
        applyAtClientX(e.clientX, false);
      });
      function endDrag(e) {
        if (dragId === null || (e && e.pointerId != null && e.pointerId !== dragId)) return;
        var pid = dragId;
        var wasDecided = sDecided;
        var endX = (e && e.clientX != null) ? e.clientX : sx0;
        clearDragState(pid);
        if (e && e.type === 'pointercancel') return;    // 系统取消：不发送值
        if (!wasDecided) {
          // 纯轻点轨道：点哪跳哪，并立即同步一次
          applyAtClientX(endX, true);
          pullOnce(LOCK_MS + 90);
          return;
        }
        var s = rec.seg;
        var lv = inst.local[s.uid] && inst.local[s.uid].value;
        if (lv !== undefined) {
          lockUid(s.uid, { value: lv });
          sendNumThrottled(s.uid, lv, true);
        }
        pullOnce(LOCK_MS + 90);
      }
      track.addEventListener('pointerup', endDrag);
      track.addEventListener('pointercancel', endDrag);
      track.addEventListener('lostpointercapture', function () {
        if (dragId !== null) clearDragState(null);
      });

      function nudge(dir) {
        var s = rec.seg;
        if (!isEn(s)) return;
        var cur = Number(eff(s.uid, 'value', s.value));
        applyLocalNum(cur + dir * stepOf(s), true);
        buzz(5);
      }
      minus.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); nudge(-1); });
      plus.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); nudge(1); });
      valBtn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (!isEn(rec.seg)) return;
        openNumberPad(rec);
      });
      return rec;
    }

    function openNumberPad(slRec) {
      var seg = slRec.seg;
      var uid = seg.uid;
      var box = H('div');
      box.appendChild(H('h3', null, (seg.label || '数值') + ' · 精确输入'));
      var f = H('div', 'field');
      f.appendChild(H('label', null, '范围 ' + fmtNum(seg.min, seg.dec) + ' ~ ' + fmtNum(seg.max, seg.dec) + (seg.suffix || '')));
      var row = H('div', 'steppers');
      var st = H('div', 'stepper');
      st.style.gridColumn = '1 / -1';
      st.style.display = 'flex';
      var m = H('button', 'chip', '−'); m.type = 'button';
      var input = document.createElement('input');
      input.type = 'text'; input.inputMode = seg.dec > 0 ? 'decimal' : 'numeric';
      input.value = fmtNum(Number(eff(uid, 'value', seg.value)), seg.dec);
      input.style.cssText = 'flex:1;min-width:0;text-align:center;font-size:16px;font-weight:600;border:none;background:transparent;height:40px;color:var(--tx)';
      var p = H('button', 'chip', '+'); p.type = 'button';
      st.appendChild(m); st.appendChild(input); st.appendChild(p);
      row.appendChild(st);
      f.appendChild(row);
      box.appendChild(f);
      var btns = H('div', 'rowbtns two');
      var cancel = H('button', null, '取消'); cancel.type = 'button';
      var ok = H('button', 'on', '确定'); ok.type = 'button';
      btns.appendChild(cancel); btns.appendChild(ok);
      box.appendChild(btns);
      function applyStep(d) {
        var cur = parseFloat(input.value);
        if (!isFinite(cur)) cur = Number(seg.min);
        input.value = fmtNum(quantize(cur + d * stepOf(seg), seg), seg.dec);
      }
      m.onclick = function () { applyStep(-1); };
      p.onclick = function () { applyStep(1); };
      function commit() {
        var nv = parseFloat(input.value);
        if (!isFinite(nv)) { toast(ctx, '请输入有效数字'); return; }
        nv = quantize(nv, seg);
        lockUid(uid, { value: nv });
        sendSet(uid, 'num', { v: nv });
        repaintLocal();
        ctx.sheet.close();
        pullOnce(LOCK_MS + 80);
        buzz(8);
      }
      ok.onclick = commit;
      cancel.onclick = function () { ctx.sheet.close(); };
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
      ctx.sheet.open(box);
      setTimeout(function () { try { input.focus(); input.select(); } catch (e) {} }, 120);
    }

    /* 复选 / 单选 */
    function buildCheck(seg) {
      var rec = { kind: 'check', seg: seg };
      var w = H('div', 'tk-ck' + (seg.radio ? ' rd' : '') + (seg.isGroup ? ' grp' : ''));
      var bx = H('span', 'tk-ck-b');
      var tx = H('span', 'tk-ck-l', seg.label || '选项');
      w.appendChild(bx); w.appendChild(tx);
      rec.el = w;
      rec.paint = function () {
        var s = rec.seg;
        if (tx.textContent !== (s.label || '选项')) tx.textContent = s.label || '选项';
        var on = !!eff(s.uid, 'checked', s.checked);
        if (rec._on !== on) { rec._on = on; w.classList.toggle('on', on); }
        setOff(w, isEn(s));
      };
      w.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var s = rec.seg;
        if (!isEn(s)) return;
        var cur = !!eff(s.uid, 'checked', s.checked);
        var want = s.radio ? true : !cur;
        if (s.radio) uncheckRadioPeers(s.uid);
        lockUid(s.uid, { checked: want });
        repaintLocal();
        sendSet(s.uid, 'check', { v: want });
        buzz(7);
        pullOnce(LOCK_MS + 80);
      });
      return rec;
    }

    function uncheckRadioPeers(uid) {
      if (!inst.lastSnap) return;
      var opts = inst.lastSnap.options || [];
      for (var i = 0; i < opts.length; i++) {
        var segs = (opts[i].segs || []).slice();
        // normalizeRow 已把 check radio 统一成 radios 段
        for (var j = 0; j < segs.length; j++) {
          var s = segs[j];
          if (s.kind === 'radios' && s.items.some(function (x) { return x.uid === uid; })) {
            for (var k = 0; k < s.items.length; k++) {
              var xu = s.items[k].uid;
              lockUid(xu, { checked: xu === uid });
            }
            return;
          }
        }
      }
    }

    /* 单选胶囊组 */
    function buildRadios(seg) {
      var rec = { kind: 'radios', seg: seg };
      var wrap = H('div', 'tk-rgs');
      var pills = [];
      var srcItems = seg.items || [];
      for (var i = 0; i < srcItems.length; i++) {
        (function (it) {
          var b = H('button', 'tk-rp', it.label || '选项');
          b.type = 'button';
          b._itUid = it.uid;
          b.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            if (!isEn(it) || b._on) return;
            for (var j = 0; j < pills.length; j++) lockUid(pills[j].uid, { checked: pills[j].uid === it.uid });
            repaintLocal();
            sendSet(it.uid, 'check', { v: true });
            buzz(7);
            pullOnce(LOCK_MS + 80);
          });
          pills.push({ uid: it.uid, el: b });
          wrap.appendChild(b);
        })(srcItems[i]);
      }
      rec.el = wrap;
      rec.paint = function () {
        var s = rec.seg;
        var map = Object.create(null);
        for (var i = 0; i < (s.items || []).length; i++) map[s.items[i].uid] = s.items[i];
        for (var j = 0; j < pills.length; j++) {
          var it = map[pills[j].uid];
          if (!it) continue;
          var on = !!eff(it.uid, 'checked', it.checked);
          var b = pills[j].el;
          if (b._on !== on) { b._on = on; b.classList.toggle('on', on); }
          setOff(b, isEn(it));
        }
      };
      return rec;
    }

    /* 下拉框 */
    function buildCombo(seg, inlineMode) {
      var rec = { kind: 'combo', seg: seg };
      var b = H('button', 'tk-cb' + (inlineMode ? ' inl' : ''));
      b.type = 'button';
      var lb = H('span', 'tk-cb-l', seg.label || '');
      var v = H('span', 'tk-cb-v');
      var ar = H('span', 'tk-cb-a', '▾');
      b.appendChild(lb); b.appendChild(v); b.appendChild(ar);
      rec.el = b;
      rec.paint = function () {
        var s = rec.seg;
        if (lb.textContent !== (s.label || '')) lb.textContent = s.label || '';
        lb.style.display = s.label ? '' : 'none';
        var items = s.items || [];
        var curIdx = Number(eff(s.uid, 'cur', s.cur));
        if (!isFinite(curIdx) || curIdx < 0 || curIdx >= items.length) curIdx = 0;
        var txt = (curIdx === s.cur && s.curText) ? s.curText : items[curIdx];
        txt = txt || s.curText || '请选择';
        if (v.textContent !== txt) v.textContent = txt;
        setOff(b, isEn(s));
      };
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        if (!isEn(rec.seg)) return;
        openComboSheet(rec);
      });
      return rec;
    }

    function openComboSheet(rec) {
      var seg = rec.seg;
      var items = seg.items || [];
      if (!items.length) return;
      var curIdx = Number(eff(seg.uid, 'cur', seg.cur));
      var box = H('div');
      box.appendChild(H('h3', null, (seg.label || seg.tip || '选择选项') + ' · ' + items.length + ' 项'));
      var listWrap = H('div', 'tk-clist');
      box.appendChild(listWrap);

      function renderList(filterText) {
        listWrap.textContent = '';
        var q = (filterText || '').toLowerCase();
        var shown = 0;
        for (var i = 0; i < items.length; i++) {
          var t = String(items[i]);
          if (q && t.toLowerCase().indexOf(q) < 0) continue;
          shown++;
          (function (idx, label) {
            var b = H('button', 'tk-ci' + (idx === curIdx ? ' on' : ''), label);
            b.type = 'button';
            b.addEventListener('click', function () {
              lockUid(seg.uid, { cur: idx });
              ctx.sheet.close();
              repaintLocal();
              sendSet(seg.uid, 'combo', { idx: idx });
              buzz(8);
              pullOnce(LOCK_MS + 80);
            });
            listWrap.appendChild(b);
          })(i, t);
        }
        if (!shown) listWrap.appendChild(H('div', 'tk-cnone', '没有匹配的选项'));
      }

      if (items.length > 14) {
        var sf = H('div', 'field');
        var input = document.createElement('input');
        input.type = 'text';
        input.placeholder = '输入关键字筛选（共 ' + items.length + ' 项）';
        input.addEventListener('input', function () { renderList(input.value); });
        sf.appendChild(input);
        box.insertBefore(sf, listWrap);
      }
      renderList('');
      ctx.sheet.open(box);
    }

    /* 参考点 3×3 方阵：9 个等大正方形格子，点位图标自绘（不依赖中心按钮缺失的位图，绝不塞文字块） */
    var ANC_NAMES = ['左上', '上', '右上', '左', '居中', '右', '左下', '下', '右下'];
    function ancDotSvg(pos) {
      var p = (pos == null || isNaN(pos)) ? 4 : Math.max(0, Math.min(8, pos));
      var cx0 = p % 3, cy0 = Math.floor(p / 3);
      var out = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style="display:block;pointer-events:none">';
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) {
          var cx = 4.5 + c * 7.5, cy = 4.5 + r * 7.5;
          if (r === cy0 && c === cx0) {
            if (p === 4) out += '<circle cx="' + cx + '" cy="' + cy + '" r="4.2" fill="none" stroke="currentColor" stroke-width="1.2"/>';
            out += '<circle cx="' + cx + '" cy="' + cy + '" r="2.8" fill="currentColor"/>';
          } else {
            out += '<circle cx="' + cx + '" cy="' + cy + '" r="1.6" fill="rgba(255,255,255,.25)"/>';
          }
        }
      }
      return out + '</svg>';
    }

    function buildAnchorGrid(seg) {
      var rec = { kind: 'btns', seg: seg, isAncGrid: true };
      var wrap = H('div', 'tk-ancbox');
      var hd = H('div', 'tk-anc-hd');
      hd.appendChild(H('span', 'tk-anc-t', '参考点位置'));
      var curTxt = H('span', 'tk-anc-cur', '');
      hd.appendChild(curTxt);
      wrap.appendChild(hd);
      var grid = H('div', 'tk-anc-grid');
      wrap.appendChild(grid);
      var btns = [];

      for (var k = 0; k < seg.items.length; k++) {
        (function (it, idx) {
          var pos = (it.ancPos != null) ? Number(it.ancPos) : idx;
          var nm = ANC_NAMES[pos] || it.label || '参考点';
          var b = H('button', 'tk-anc-bt');
          b.type = 'button';
          b.title = nm + '参考点';
          b.setAttribute('aria-label', nm + '参考点');
          b.innerHTML = ancDotSvg(pos);
          b.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            var s = rec.seg;
            var cur = null, all = s.items || [];
            for (var m = 0; m < all.length; m++) if (all[m].uid === it.uid) cur = all[m];
            if (!cur || !isEn(cur)) return;
            // 互斥参考点：整个 3×3 方阵只有当前点亮的格子处于选中，跨行也立即同步本地状态
            lockUid(cur.uid, { checked: true });
            for (var j = 0; j < all.length; j++) {
              if (all[j].uid !== cur.uid && all[j].checkable) lockUid(all[j].uid, { checked: false });
            }
            repaintLocal();
            sendSet(cur.uid, 'btn', { checked: true });
            buzz(7);
            pullOnce(LOCK_MS + 80);
          });
          grid.appendChild(b);
          btns.push({ uid: it.uid, el: b, pos: pos, nm: nm });
        })(seg.items[k], k);
      }

      rec.el = wrap;
      rec.paint = function () {
        var s = rec.seg;
        var map = Object.create(null);
        for (var i = 0; i < (s.items || []).length; i++) map[s.items[i].uid] = s.items[i];
        var activeName = '';
        for (var j = 0; j < btns.length; j++) {
          var it = map[btns[j].uid];
          if (!it) continue;
          var on = it.checkable ? !!eff(it.uid, 'checked', it.checked) : false;
          btns[j].el.classList.toggle('on', on);
          setOff(btns[j].el, isEn(it));
          btns[j].el.setAttribute('aria-pressed', on ? 'true' : 'false');
          if (on) activeName = btns[j].nm;
        }
        var txt = activeName ? ('当前：' + activeName) : '未选中';
        if (curTxt.textContent !== txt) curTxt.textContent = txt;
      };
      rec.paint();
      return rec;
    }

    /* 兼容旧后端（未重启时）发来的参考点数据：
       旧后端把 9 个互斥参考点按 3 行×3 个按钮拆分，每行还混着一个复选框，按钮 label 全是「参照点变形」。
       在渲染前识别连续的这种行，把里面的锚点按钮按原行序拼回一个 9 格方阵 seg，复选框各自独立成行。 */
    function isLegacyAncBtnSeg(s) {
      if (!s || s.kind !== 'btns' || !s.items || s.items.length < 2 || s.items.length > 3) return false;
      for (var i = 0; i < s.items.length; i++) {
        var it = s.items[i];
        var lbl = it.label || it.text || '';
        if (!(it.checkable && it.exclusive && (lbl === '参照点变形' || lbl === '参考点变形'))) return false;
      }
      return true;
    }
    function normalizeAnchorOptions(options) {
      if (!options || !options.length) return options;
      for (var z = 0; z < options.length; z++) {
        var os = options[z].segs || [];
        for (var zi = 0; zi < os.length; zi++) if (os[zi].anchorGrid) return options;
      }
      var out = [], i = 0;
      while (i < options.length) {
        var o = options[i];
        var segs = o.type === 'row' ? (o.segs || []) : [];
        if (segs.some(isLegacyAncBtnSeg)) {
          var ancItems = [], sideChecks = [], j = i, uids = [];
          while (j < options.length) {
            var oj = options[j];
            var sj = oj.type === 'row' ? (oj.segs || []) : [];
            if (!sj.some(isLegacyAncBtnSeg)) break;
            for (var q = 0; q < sj.length; q++) {
              var sq = sj[q];
              if (isLegacyAncBtnSeg(sq)) {
                for (var m = 0; m < sq.items.length; m++) {
                  var it = sq.items[m];
                  var cp = Object.assign({}, it, { text: '', label: ANC_NAMES[ancItems.length] || it.label, ancPos: ancItems.length });
                  ancItems.push(cp);
                  uids.push(it.uid);
                }
              } else if (sq.kind === 'check') {
                sideChecks.push(sq);
              }
            }
            j++;
          }
          out.push({
            type: 'row',
            id: 'row-anchor-legacy-' + (uids[0] || 'x') + '-' + (uids.length),
            segs: [{ kind: 'btns', label: '', iconOnly: true, cols: 3, anchorGrid: true, exclusive: true, items: ancItems }],
          });
          for (var c = 0; c < sideChecks.length; c++) {
            out.push({
              type: 'row',
              id: 'row-anc-side-' + sideChecks[c].uid,
              segs: [sideChecks[c]],
            });
          }
          i = j;
          continue;
        }
        out.push(o);
        i++;
      }
      return out;
    }

    /* 图标按钮组 / 色标矩阵 */
    function buildBtns(seg, inlineMode) {
      if (seg.anchorGrid) return buildAnchorGrid(seg);
      var rec = { kind: 'btns', seg: seg };
      var wrap = H('div', 'tk-bg' + (seg.label ? ' has-l' : ''));
      var cap = null;
      if (seg.label) {
        cap = H('div', 'tk-bg-l', seg.label);
        wrap.appendChild(cap);
      }
      var list = H('div', 'tk-bg-i' + (inlineMode ? ' inl' : ''));
      wrap.appendChild(list);
      var btns = [];

      // 按按钮文字实际宽度估算最小列宽：短标签一行排满、长标签自动少放几列，绝不把图标和字挤重叠
      var hasSw = false, maxTw = 0;
      for (var q0 = 0; q0 < seg.items.length; q0++) {
        var it0 = seg.items[q0];
        if (it0.swatch) hasSw = true;
        var ct0 = it0.label || it0.text || '';
        var tw0 = 0;
        for (var ci = 0; ci < ct0.length; ci++) tw0 += (ct0.charCodeAt(ci) > 255 ? 10.2 : 5.6);
        if (tw0 > maxTw) maxTw = tw0;
      }
      if (seg.cols > 0) {
        list.style.gridTemplateColumns = 'repeat(' + (seg.cols | 0) + ', minmax(0, 1fr))';
        if (seg.iconOnly) list.classList.add('cols-pad');
      } else if (hasSw) {
        list.classList.add('swatches');
      } else if (!inlineMode) {
        var minCell = (seg.items.length <= 12) ? Math.max(44, Math.min(92, Math.ceil(maxTw) + 10)) : 38;
        list.style.gridTemplateColumns = 'repeat(auto-fill, minmax(' + minCell + 'px, 1fr))';
      } else {
        var ncol = Math.min(Math.max(1, seg.items.length), 4);
        list.style.gridTemplateColumns = 'repeat(' + ncol + ', minmax(0, 1fr))';
      }

      for (var k = 0; k < seg.items.length; k++) {
        (function (it) {
          var hasMenu = !!(it.menu && it.menu.length);
          var capTxt = it.label || it.text || '';
          var showCap = !seg.iconOnly && !inlineMode && !it.swatch && !!capTxt && seg.items.length <= 12;
          var cls = 'tk-bt' + (it.swatch ? ' sw' : '') + (showCap ? ' cap' : '');
          if (it.cls === 'KisColorLabelButton') cls += ' lblsw';
          var b = H('button', cls);
          b.type = 'button';
          if (it.tip) b.title = it.tip;

          if (it.swatch) {
            var sw = H('i', 'tk-bsw');
            sw.style.background = it.swatch;
            b.appendChild(sw);
          } else if (it.icon) {
            b.appendChild(makeIcon(it.iconKey || (typeof it.icon === 'string' ? it.icon : '') || ('btn:' + it.uid), 'tk-bic', ''));
          }

          var capEl = null, txtEl = null;
          if (showCap && capTxt) {
            capEl = H('span', 'tk-bt-l', capTxt);
            b.appendChild(capEl);
          } else if (!it.icon && !it.swatch) {
            txtEl = H('span', 'tk-bt-t', capTxt || '·');
            b.appendChild(txtEl);
          }
          if (hasMenu) b.appendChild(H('span', 'tk-bm', '▾'));

          b.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            var s = rec.seg;
            var cur = null;
            for (var m = 0; m < (s.items || []).length; m++) if (s.items[m].uid === it.uid) cur = s.items[m];
            if (!cur || !isEn(cur)) return;

            if (cur.menu && cur.menu.length) {
              openMenuSheet(cur);
              return;
            }
            if (cur.checkable) {
              var itemsNow = s.items || [];
              var isEx = !!s.exclusive || !!cur.exclusive;
              var want = isEx ? true : !eff(cur.uid, 'checked', cur.checked);
              lockUid(cur.uid, { checked: want });
              if (isEx) {
                for (var j = 0; j < itemsNow.length; j++) {
                  var pi = itemsNow[j];
                  if (pi.uid !== cur.uid && (s.exclusive || pi.exclusive)) lockUid(pi.uid, { checked: false });
                }
              }
              repaintLocal();
              sendSet(cur.uid, 'btn', { checked: want });
              buzz(7);
              pullOnce(LOCK_MS + 80);
            } else {
              b.classList.add('tap');
              setTimeout(function () { b.classList.remove('tap'); }, 140);
              sendSet(cur.uid, 'btn', {});
              buzz(7);
              pullOnce(180);
            }
          });

          list.appendChild(b);
          btns.push({ uid: it.uid, el: b });
        })(seg.items[k]);
      }
      rec.el = wrap;
      rec.paint = function () {
        var s = rec.seg;
        if (cap && cap.textContent !== (s.label || '')) cap.textContent = s.label || '';
        var map = Object.create(null);
        for (var i = 0; i < (s.items || []).length; i++) map[s.items[i].uid] = s.items[i];
        for (var j = 0; j < btns.length; j++) {
          var it = map[btns[j].uid];
          if (!it) continue;
          var b = btns[j].el;
          var on = it.checkable ? !!eff(it.uid, 'checked', it.checked) : false;
          b.classList.toggle('on', on);
          setOff(b, isEn(it));
          var tsp = b.getElementsByClassName('tk-bt-t');
          if (tsp.length) {
            var t = it.label || it.text || '·';
            if (tsp[0].textContent !== t) tsp[0].textContent = t;
          }
          // 色标选中用描边环强调（无外发光）
          b.classList.toggle('sw-on', !!it.swatch && on);
        }
      };
      return rec;
    }

    function openMenuSheet(it) {
      var menu = it.menu || [];
      var box = H('div');
      box.appendChild(H('h3', null, it.label || it.tip || '菜单'));

      function renderMenuItems(arr, prefix) {
        var listWrap = H('div', 'tk-clist');
        for (var i = 0; i < arr.length; i++) {
          (function (m) {
            if (m.sep) { listWrap.appendChild(H('div', 'tk-msep')); return; }
            var path = prefix.concat([m.idx]);
            var hasSub = !!(m.sub && m.sub.length);
            var b = H('button', 'tk-ci' + (m.checked === true ? ' on' : ''), (m.checked === true ? '✓ ' : '') + (m.text || '选项') + (hasSub ? '  ›' : ''));
            b.type = 'button';
            if (m.en === false) b.classList.add('off');
            b.addEventListener('click', function () {
              if (m.en === false) return;
              if (hasSub) {
                box.textContent = '';
                box.appendChild(H('h3', null, m.text || '子菜单'));
                box.appendChild(renderMenuItems(m.sub, path));
                var back = H('button', 'wide', '‹ 返回上一级');
                back.type = 'button';
                back.onclick = function () {
                  box.textContent = '';
                  box.appendChild(H('h3', null, it.label || it.tip || '菜单'));
                  box.appendChild(renderMenuItems(menu, []));
                };
                box.appendChild(back);
                return;
              }
              sendSet(it.uid, 'btn', { menuIdx: path });
              ctx.sheet.close();
              buzz(8);
              pullOnce(260);
            });
            listWrap.appendChild(b);
          })(arr[i]);
        }
        return listWrap;
      }

      box.appendChild(renderMenuItems(menu, []));
      ctx.sheet.open(box);
    }

    /* 动作按钮 */
    function buildAction(seg) {
      var rec = { kind: 'action', seg: seg };
      var b = H('button', 'tk-act');
      b.type = 'button';
      var it0 = seg.item || {};
      if (it0.icon) b.appendChild(makeIcon(it0.iconKey || ('btn:' + it0.uid), 'tk-act-ic', ''));
      var txt = H('span', 'tk-act-t', seg.label || it0.text || it0.label || '执行');
      b.appendChild(txt);
      rec.el = b;
      rec.paint = function () {
        var s = rec.seg;
        var it = s.item || {};
        var label = s.label || it.text || it.label || '执行';
        if (txt.textContent !== label) txt.textContent = label;
        setOff(b, isEn(it) && isEn(s));
      };
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var s = rec.seg;
        var it = s.item || {};
        if (!isEn(it) || !isEn(s)) return;
        sendSet(it.uid, 'btn', {});
        buzz(8);
        pullOnce(180);
      });
      return rec;
    }

    /* 文本框 */
    function buildText(seg) {
      var rec = { kind: 'text', seg: seg };
      var wrap = H('div', 'tk-tx');
      var lb = null;
      if (seg.label) {
        lb = H('span', 'tk-tx-l', seg.label);
        wrap.appendChild(lb);
      }
      var input = document.createElement('input');
      input.type = 'text'; input.className = 'tk-tx-i';
      input.value = seg.value || '';
      wrap.appendChild(input);
      rec.el = wrap;
      rec.paint = function () {
        var s = rec.seg;
        if (lb) lb.textContent = s.label || '';
        input.readOnly = !!s.ro;
        var v = String(eff(s.uid, 'value', s.value, 'text') || '');
        if (document.activeElement !== input && input.value !== v) input.value = v;
        setOff(wrap, isEn(s));
      };
      function commit() {
        var s = rec.seg;
        if (s.ro) return;
        if (input.value === String(s.value || '')) return;
        lockUid(s.uid, { value: input.value, text: input.value });
        sendSet(s.uid, 'text', { v: input.value });
        pullOnce(LOCK_MS + 80);
      }
      input.addEventListener('change', commit);
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
      return rec;
    }

    /* 颜色 */
    function buildColor(seg) {
      var rec = { kind: 'color', seg: seg };
      var b = H('button', 'tk-col');
      b.type = 'button';
      var lb = H('span', 'tk-col-l', seg.label || '颜色');
      var sw = H('span', 'tk-col-s');
      var hx = H('span', 'tk-col-h', seg.color || '#808080');
      b.appendChild(lb); b.appendChild(sw); b.appendChild(hx);
      rec.el = b;
      rec.paint = function () {
        var s = rec.seg;
        if (lb.textContent !== (s.label || '颜色')) lb.textContent = s.label || '颜色';
        var c = String(eff(s.uid, 'color', s.color) || '#808080');
        if (hx.textContent !== c) hx.textContent = c;
        if (sw.style.background !== c) sw.style.background = c;
        setOff(b, isEn(s));
      };
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var s = rec.seg;
        if (!isEn(s)) return;
        var col = String(eff(s.uid, 'color', s.color) || '#808080');
        if (s.direct) openColorSheet(s.uid, col);
        else openNativeColorConfirm(s.uid, col);
      });
      return rec;
    }

    function hexToRgb(hx) {
      hx = String(hx || '#808080').replace('#', '');
      if (hx.length === 3) hx = hx[0] + hx[0] + hx[1] + hx[1] + hx[2] + hx[2];
      var n = parseInt(hx, 16);
      if (!isFinite(n)) return [128, 128, 128];
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    function rgbToHex(r, g, b) {
      function c(x) { x = clamp(Math.round(x), 0, 255).toString(16); return x.length < 2 ? '0' + x : x; }
      return '#' + c(r) + c(g) + c(b);
    }
    function hsvToRgb(h, s, v) {
      h = ((h % 360) + 360) % 360;
      s = clamp(s, 0, 1); v = clamp(v, 0, 1);
      var c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
      var r = 0, g = 0, b = 0;
      if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
      else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
      else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
      return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
    }
    function rgbToHsv(r, g, b) {
      r /= 255; g /= 255; b /= 255;
      var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      var h = 0;
      if (d > 1e-6) {
        if (mx === r) h = ((g - b) / d) % 6;
        else if (mx === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
      }
      return [h, mx === 0 ? 0 : d / mx, mx];
    }

    function openColorSheet(uid, initHex) {
      var rgb = hexToRgb(initHex);
      var hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
      var curHex = initHex;

      var box = H('div');
      box.appendChild(H('h3', null, '选择颜色 · 手机实时同步'));
      var prev = H('div', 'tk-cprev');
      var prevSw = H('i', 'tk-cprev-s');
      prevSw.style.background = curHex;
      var prevHex = H('span', 'tk-cprev-h', curHex.toUpperCase());
      prev.appendChild(prevSw); prev.appendChild(prevHex);
      box.appendChild(prev);

      var svCv = document.createElement('canvas');
      svCv.className = 'tk-csv'; svCv.width = 360; svCv.height = 170;
      box.appendChild(svCv);
      var hCv = document.createElement('canvas');
      hCv.className = 'tk-chue'; hCv.width = 360; hCv.height = 30;
      box.appendChild(hCv);

      function drawCanvases() {
        var sctx = svCv.getContext('2d');
        var W = svCv.width, Hh = svCv.height;
        var base = hsvToRgb(hsv[0], 1, 1);
        var g1 = sctx.createLinearGradient(0, 0, W, 0);
        g1.addColorStop(0, '#ffffff');
        g1.addColorStop(1, rgbToHex(base[0], base[1], base[2]));
        sctx.fillStyle = g1; sctx.fillRect(0, 0, W, Hh);
        var g2 = sctx.createLinearGradient(0, 0, 0, Hh);
        g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,1)');
        sctx.fillStyle = g2; sctx.fillRect(0, 0, W, Hh);
        var px = hsv[1] * W, py = (1 - hsv[2]) * Hh;
        sctx.beginPath(); sctx.arc(px, py, 8, 0, Math.PI * 2);
        sctx.lineWidth = 2.5; sctx.strokeStyle = '#ffffff'; sctx.stroke();
        sctx.lineWidth = 1; sctx.strokeStyle = 'rgba(0,0,0,.5)'; sctx.stroke();

        var hctx = hCv.getContext('2d');
        for (var i = 0; i < 36; i++) {
          var c2 = hsvToRgb(i * 10, 1, 1);
          hctx.fillStyle = rgbToHex(c2[0], c2[1], c2[2]);
          hctx.fillRect(i * 10, 0, 10.5, 30);
        }
        var hx = Math.max(5, Math.min(hCv.width - 5, (hsv[0] / 360) * hCv.width));
        hctx.save();
        hctx.beginPath();
        hctx.moveTo(hx - 3.4, 1.2); hctx.lineTo(hx + 3.4, 1.2);
        hctx.lineTo(hx + 2.1, 28.8); hctx.lineTo(hx - 2.1, 28.8);
        hctx.closePath();
        hctx.lineJoin = 'round';
        var hg = hctx.createLinearGradient(0, 0, 0, 30);
        hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.5, '#f2f6fb'); hg.addColorStop(1, '#c7d2e0');
        hctx.fillStyle = hg; hctx.fill();
        hctx.lineWidth = 1.5; hctx.strokeStyle = 'rgba(0,0,0,0.55)'; hctx.stroke();
        hctx.restore();
      }

      var lastSent = 0, sendTm = null;
      function syncColor(send) {
        var c = hsvToRgb(hsv[0], hsv[1], hsv[2]);
        curHex = rgbToHex(c[0], c[1], c[2]);
        prevSw.style.background = curHex;
        prevHex.textContent = curHex.toUpperCase();
        drawCanvases();
        if (send) {
          lockUid(uid, { color: curHex });
          var now = Date.now();
          if (now - lastSent >= 40) {
            lastSent = now;
            sendSet(uid, 'color', { v: curHex });
          } else if (!sendTm) {
            sendTm = setTimeout(function () { sendTm = null; sendSet(uid, 'color', { v: curHex }); }, 42);
          }
        }
      }

      function wireCv(cv, fn) {
        var pid = null;
        cv.addEventListener('pointerdown', function (e) {
          e.preventDefault();
          if (pid !== null) return;
          pid = e.pointerId;
          try { cv.setPointerCapture(pid); } catch (err) {}
          fn(e); syncColor(true);
        });
        cv.addEventListener('pointermove', function (e) {
          if (pid === null || e.pointerId !== pid) return;
          e.preventDefault();
          fn(e); syncColor(true);
        });
        function up(e) {
          if (pid === null || (e && e.pointerId !== pid)) return;
          pid = null;
          sendSet(uid, 'color', { v: curHex });
          lockUid(uid, { color: curHex });
        }
        cv.addEventListener('pointerup', up);
        cv.addEventListener('pointercancel', up);
      }
      wireCv(svCv, function (e) {
        var r = svCv.getBoundingClientRect();
        hsv[1] = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
        hsv[2] = 1 - clamp((e.clientY - r.top) / Math.max(1, r.height), 0, 1);
      });
      wireCv(hCv, function (e) {
        var r = hCv.getBoundingClientRect();
        hsv[0] = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1) * 360;
      });

      var pal = H('div', 'tk-cpal');
      ['#000000', '#ffffff', '#808080', '#e74c3c', '#f39c12', '#f1c40f', '#2ecc71', '#1abc9c', '#3498db', '#2c3e50', '#9b59b6', '#e91e63'].forEach(function (pc) {
        var pb = H('button', 'tk-cpp');
        pb.type = 'button'; pb.style.background = pc;
        pb.addEventListener('click', function () {
          var r2 = hexToRgb(pc);
          hsv = rgbToHsv(r2[0], r2[1], r2[2]);
          syncColor(true);
        });
        pal.appendChild(pb);
      });
      box.appendChild(pal);

      var rb2 = H('div', 'rowbtns two');
      var closeB = H('button', null, '关闭'); closeB.type = 'button';
      var done = H('button', 'on', '完成'); done.type = 'button';
      closeB.onclick = function () { ctx.sheet.close(); };
      done.onclick = function () { sendSet(uid, 'color', { v: curHex }); ctx.sheet.close(); pullOnce(LOCK_MS + 80); };
      rb2.appendChild(closeB); rb2.appendChild(done);
      box.appendChild(rb2);

      drawCanvases();
      ctx.sheet.open(box);
      bindSheetCleanup(function () { if (sendTm) { clearTimeout(sendTm); sendTm = null; } });
    }

    function openNativeColorConfirm(uid, colorHex) {
      var box = H('div');
      box.appendChild(H('h3', null, '原生颜色选择器'));
      var prev = H('div', 'tk-cprev');
      var prevSw = H('i', 'tk-cprev-s');
      prevSw.style.background = colorHex;
      prev.appendChild(prevSw);
      prev.appendChild(H('span', 'tk-cprev-h', colorHex.toUpperCase()));
      box.appendChild(prev);
      var tip = H('div', 'hintline', '此颜色框属于 Krita 私有颜色类型（KoColor），无法在手机端直写。点下面按钮会在电脑端弹出 Krita 原生选色窗口。');
      tip.style.color = 'var(--tx2)';
      box.appendChild(tip);
      var rb = H('div', 'rowbtns two');
      var cancel = H('button', null, '取消'); cancel.type = 'button';
      var ok = H('button', 'on', '在电脑端选色'); ok.type = 'button';
      cancel.onclick = function () { ctx.sheet.close(); };
      ok.onclick = function () {
        sendSet(uid, 'pickcolor', {});
        ctx.sheet.close();
        toast(ctx, '已在电脑端打开颜色选择器');
      };
      rb.appendChild(cancel); rb.appendChild(ok);
      box.appendChild(rb);
      ctx.sheet.open(box);
    }

    /* tabs 分页 */
    function buildTabs(o) {
      var node = H('div', 'tk-tabs');
      node._kind = 'tabs';
      var btns = [];
      for (var i = 0; i < o.items.length; i++) {
        (function (idx) {
          var b = H('button', 'tk-tab');
          b.type = 'button';
          var it = o.items[idx];
          if (it.iconKey) b.appendChild(makeIcon(it.iconKey, 'tk-tab-ic', ''));
          b.appendChild(H('span', 'tk-tab-t', it.text || ('页' + (idx + 1))));
          b.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            var co = node._o || o;
            if (co.en === false || node._cur === idx) return;
            lockUid(co.uid, { cur: idx });
            node._cur = idx;
            for (var j = 0; j < btns.length; j++) btns[j].classList.toggle('on', j === idx);
            sendSet(co.uid, 'tabs', { idx: idx });
            buzz(7);
            pullOnce(180);
          });
          btns.push(b);
          node.appendChild(b);
        })(i);
      }
      node._btns = btns;
      node._o = o;
      return node;
    }

    function updateTabsNode(node, o) {
      node._o = o;
      var cur = Number(eff(o.uid, 'cur', o.cur));
      if (!isFinite(cur)) cur = o.cur || 0;
      if (node._cur !== cur) {
        node._cur = cur;
        for (var i = 0; i < node._btns.length; i++) node._btns[i].classList.toggle('on', i === cur);
      }
      for (var j = 0; j < node._btns.length; j++) setOff(node._btns[j], o.en !== false);
    }

    /* grid 色格矩阵 */
    function buildGrid(o) {
      var wrap = H('div', 'tk-grd');
      wrap._kind = 'grid';
      wrap.style.gridTemplateColumns = 'repeat(' + Math.max(1, o.cols || 1) + ', 1fr)';
      var cells = [];
      for (var r = 0; r < (o.rows || 0); r++) {
        for (var c = 0; c < (o.cols || 0); c++) {
          (function (rr_, cc_) {
            var cell = H('button', 'tk-gc');
            cell.type = 'button';
            cell.dataset.rc = rr_ + ',' + cc_;
            cell.addEventListener('click', function (e) {
              e.preventDefault(); e.stopPropagation();
              var co = wrap._o || o;
              if (co.en === false) return;
              var ns = rr_ + ',' + cc_;
              lockUid(co.uid, { sel: [[rr_, cc_]] });
              sendSet(co.uid, 'grid', { r: rr_, c: cc_ });
              wrap._selStr = ns;
              for (var i = 0; i < cells.length; i++) cells[i].classList.toggle('on', cells[i].dataset.rc === ns);
              buzz(7);
              pullOnce(260);
            });
            cells.push(cell);
            wrap.appendChild(cell);
          })(r, c);
        }
      }
      wrap._cells = cells;
      wrap._o = o;
      return wrap;
    }

    function updateGridNode(wrap, o) {
      wrap._o = o;
      var selStr = '';
      if (isLocked(o.uid) && inst.local[o.uid] && inst.local[o.uid].sel && inst.local[o.uid].sel[0]) {
        var s = inst.local[o.uid].sel[0];
        selStr = s[0] + ',' + s[1];
      } else if (o.sel && o.sel[0]) {
        selStr = o.sel[0][0] + ',' + o.sel[0][1];
      }
      wrap._selStr = selStr;
      for (var i = 0; i < wrap._cells.length && i < (o.cells || []).length; i++) {
        var cell = wrap._cells[i];
        var bg = o.cells[i] || '#666666';
        if (cell.dataset.bg !== bg) { cell.dataset.bg = bg; cell.style.background = bg; }
        var on = cell.dataset.rc === selStr;
        if (cell._on !== on) { cell._on = on; cell.classList.toggle('on', on); }
      }
      setOff(wrap, o.en !== false);
    }

    /* 组装一行：每个 child 记录精确 segIndex，与 normalizeRow 后的 segs 一一对应 */
    function normalizeRow(o) {
      var segs = o.segs || [];
      var hasCheckRadio = false;
      for (var i = 0; i < segs.length; i++) {
        if (segs[i].kind === 'check' && segs[i].radio) { hasCheckRadio = true; break; }
      }
      if (!hasCheckRadio) return { type: 'row', id: o.id, segs: segs };

      var radios = [], out = [], inserted = false;
      for (var j = 0; j < segs.length; j++) {
        var s = segs[j];
        if (s.kind === 'check' && s.radio) {
          radios.push({ uid: s.uid, label: s.label, checked: s.checked, en: s.en, tip: s.tip });
        } else if (s.kind === 'radios') {
          radios = radios.concat(s.items || []);
          if (!inserted) { out.push({ kind: 'radios', items: radios }); inserted = true; }
        } else {
          out.push(s);
        }
      }
      if (radios.length && !inserted) out.unshift({ kind: 'radios', items: radios });
      return { type: 'row', id: o.id, segs: out };
    }

    function buildRow(o) {
      var nr = normalizeRow(o);
      var multi = nr.segs.length > 1;
      var node = H('div', 'tk-row' + (multi ? ' multi' : ''));
      var ch = [];
      for (var i = 0; i < nr.segs.length; i++) {
        var s = nr.segs[i], rec = null;
        switch (s.kind) {
          case 'slider': rec = buildSlider(s, multi); break;
          case 'check': rec = buildCheck(s); break;
          case 'radios': rec = buildRadios(s); break;
          case 'combo': rec = buildCombo(s, multi); break;
          case 'btns': rec = buildBtns(s, multi); break;
          case 'action': rec = buildAction(s); break;
          case 'text': rec = buildText(s); break;
          case 'color': rec = buildColor(s); break;
          case 'note':
            rec = { kind: 'note', seg: s, el: H('span', 'tk-nt' + (s.val ? ' val' : ''), s.text || '') };
            rec.paint = function () {};
            break;
          default:
            rec = { kind: 'noop', seg: s, el: H('span'), paint: function () {} };
        }
        rec.segIndex = i;
        node.appendChild(rec.el);
        ch.push(rec);
      }
      node._kind = 'row';
      node._ch = ch;
      return node;
    }

    function updateRowNode(node, o) {
      var nr = normalizeRow(o);
      var ch = node._ch || [];
      for (var i = 0; i < ch.length; i++) {
        var rec = ch[i];
        var seg = nr.segs[rec.segIndex];
        if (seg && seg.kind === rec.kind) rec.seg = seg;
        rec.paint();
      }
    }

    function buildNodeForOption(o, schema) {
      var node;
      if (o.type === 'header') {
        var empty = (o.text === '无选项');
        node = H('div', empty ? 'tk-empty' : 'tk-h', empty ? '当前工具没有可调选项' : (o.text || ''));
        node._kind = 'header';
      } else if (o.type === 'tabs') {
        node = buildTabs(o);
      } else if (o.type === 'grid') {
        node = buildGrid(o);
      } else {
        node = buildRow(o);
      }
      node._schema = schema;
      return node;
    }

    function updateNodeInPlace(node, o) {
      if (!node || !node._kind) return;
      if (node._kind === 'header') {
        var txt = (o.text === '无选项') ? '当前工具没有可调选项' : (o.text || '');
        if (node.textContent !== txt) node.textContent = txt;
      } else if (node._kind === 'tabs') updateTabsNode(node, o);
      else if (node._kind === 'grid') updateGridNode(node, o);
      else if (node._kind === 'row') updateRowNode(node, o);
    }

    function rowSchema(o) {
      return o.segs.map(function (s) {
        switch (s.kind) {
          case 'btns': return 'btns:' + (s.anchorGrid ? 'A' : '') + (s.cols || 0) + (s.iconOnly ? 'I' : '') + (s.label ? 'L' : '') + s.items.map(function (b) {
            return b.uid + (b.icon ? 'i' : '') + (b.swatch ? 's' : '') + ((b.menu && b.menu.length) ? 'm' : '');
          }).join(',');
          case 'action': return 'act:' + ((s.item && s.item.uid) || '') + ':' + ((s.item && (s.item.text || s.item.label)) || '');
          case 'slider': return 'sl:' + s.uid + ':' + s.min + '-' + s.max + ':' + (s.dec | 0) + ':' + (s.suffix || '') + ':' + (s.label || '');
          case 'check': return 'ck:' + s.uid + ':' + (s.radio ? 'r' : 'c') + ':' + (s.isGroup ? 'g' : '') + ':' + (s.label || '');
          case 'combo': return 'cb:' + s.uid + ':' + (s.label || '');
          case 'color': return 'col:' + s.uid + ':' + (s.direct ? 'd' : 'p') + ':' + (s.label || '');
          case 'text': return 'tx:' + s.uid + ':' + (s.ro ? 'r' : '') + ':' + (s.label || '');
          case 'radios': return 'rd:' + s.items.map(function (x) { return x.uid + ':' + (x.label || ''); }).join(',');
          case 'note': return 'nt:' + (s.text || '');
          default: return String(s.kind) + ':' + (s.uid || '');
        }
      }).join('|') + '|#' + o.segs.length;
    }

    function reconcileRows(options, activeChanged) {
      options = normalizeAnchorOptions(options);
      if (activeChanged) {
        // activeChanged 的契约就是「强制重建」：跨工具绝不复用 DOM（Qt 控件指针地址会被新工具复用）。
        inst.rowNodes = Object.create(null);
        inst.lastStructSig = '';
        rbody.textContent = '';
      }
      var seen = Object.create(null);
      var list = [];
      for (var i = 0; i < (options || []).length; i++) {
        var o = options[i], baseKey, schema;
        if (o.type === 'header') {
          baseKey = 'H:' + (o.id || ('i' + i));
          schema = 'H:' + (o.text === '无选项' ? 'E' : 'N');
        } else if (o.type === 'tabs') {
          baseKey = 'T:' + o.uid;
          schema = 'T:' + o.items.map(function (it) { return (it.text || '') + ':' + (it.iconKey || ''); }).join(',');
        } else if (o.type === 'grid') {
          baseKey = 'G:' + o.uid;
          schema = 'G:' + o.rows + 'x' + o.cols;
        } else {
          var norm = normalizeRow(o);
          baseKey = 'R:' + (o.id || ('i' + i));
          schema = 'R:' + rowSchema(norm);
        }
        // key 带 schema：同 id 但模板结构/标签变化时生成新 key，旧 key 自然落入待删集合
        var key = baseKey + '@' + schema;
        var occ = seen[key] || 0;
        seen[key] = occ + 1;
        list.push({ key: key + '#' + occ, schema: schema, o: o });
      }

      var structSig = list.map(function (d) { return d.key; }).join(';');
      if (!activeChanged && structSig === inst.lastStructSig && rbody.childNodes.length === list.length) {
        // 同结构且 DOM 节点引用与位置完全一致时才走原位快路径；多出任何孤儿节点都会落回下方全量清理
        var clean = true;
        for (var k0 = 0; k0 < list.length; k0++) {
          if (rbody.childNodes[k0] !== inst.rowNodes[list[k0].key]) { clean = false; break; }
        }
        if (clean) {
          for (var k = 0; k < list.length; k++) updateNodeInPlace(inst.rowNodes[list[k].key], list[k].o);
          return;
        }
      }
      inst.lastStructSig = structSig;

      var nextMap = Object.create(null);
      var wanted = [];
      for (var j = 0; j < list.length; j++) {
        var d = list[j];
        var node = activeChanged ? null : inst.rowNodes[d.key];
        if (node && node._schema === d.schema) updateNodeInPlace(node, d.o);
        else node = buildNodeForOption(d.o, d.schema);
        nextMap[d.key] = node;
        wanted.push(node);
      }

      // 先按「节点引用」清理 rbody 中所有不在新列表里的子节点：
      // 旧代码只看 !nextMap[key]，key 相同但换了新节点时旧节点永远删不掉，变成孤儿永远残留；
      // 而且只遍历 inst.rowNodes 导致一旦变孤儿就再也清不到。这里连历史孤儿一起清干净。
      var oldChildren = Array.prototype.slice.call(rbody.childNodes);
      for (var m = 0; m < oldChildren.length; m++) {
        if (wanted.indexOf(oldChildren[m]) === -1 && oldChildren[m].parentNode === rbody) {
          rbody.removeChild(oldChildren[m]);
        }
      }
      // 再按目标顺序精确摆位（wanted 中节点引用互不重复）
      for (var p = 0; p < wanted.length; p++) {
        if (rbody.childNodes[p] !== wanted[p]) rbody.insertBefore(wanted[p], rbody.childNodes[p] || null);
      }
      inst.rowNodes = nextMap;
    }

    function resetRightState() {
      // 中止按住未决的滑条手势，并取消旧工具尚未发出的节流数值包，防切工具后写进新工具的复用 uid
      if (inst.activeSliderAbort) {
        try { inst.activeSliderAbort(); } catch (e) {}
        inst.activeSliderAbort = null;
      }
      inst.locks = Object.create(null);
      inst.local = Object.create(null);
      for (var lk in inst.lockTimers) { clearTimeout(inst.lockTimers[lk]); delete inst.lockTimers[lk]; }
      for (var nt in inst.numTimers) { clearTimeout(inst.numTimers[nt]); delete inst.numTimers[nt]; }
      inst.pendingNum = Object.create(null);
      inst.lastSentAt = Object.create(null);
    }

    function showWaitingOptions(tid, snap) {
      var tag = '__waiting__' + tid;
      if (inst.renderedTool === tag) return;
      resetRightState();
      inst.renderedTool = tag;
      inst.rowNodes = Object.create(null);
      inst.lastStructSig = '';
      rbody.scrollTop = 0;
      rbody.textContent = '';
      rbody.appendChild(H('div', 'tk-empty', '正在切换到「' + toolLabelOf(tid, snap) + '」…'));
    }

    function updateValuesOnly(snap) {
      if (!snap || !snap.options) return;
      // 按稳定 key/schema 对号入座更新；绝不按 childNodes[i] 下标硬套 options[i]
      reconcileRows(snap.options, false);
    }

    function applySnapshot(snap, force) {
      if (!snap || !snap.tools || inst.destroyed) return;
      // 12Hz 心跳会反复推同一份工具箱快照。若内容没变还照旧 reconcileRows + paint 所有行 +
      // querySelectorAll 扫图标，光 DOM/样式重算就会把同页面板的抓手 pointermove / setTimeout 饿死，
      // 手感变成「拖着不动、松手才跳」。先用内容签名短路，没变就完全不碰 DOM。
      // 注意 pendingTool 期间不能短路，否则 900ms 切工具锁超时逻辑不会跑到。
      var sig = '';
      try { sig = JSON.stringify([snap.activeTool, snap.activeLabel, snap.tools, snap.options]); } catch (e) { sig = ''; }
      if (!force && !inst.pendingTool && sig && sig === inst.lastSig) return;
      inst.lastSnap = snap;
      // 后端确认已切到目标工具、或 900ms 切工具锁超时后，才解除 pendingTool
      if (inst.pendingTool && (snap.activeTool === inst.pendingTool || Date.now() >= inst.toolLockUntil)) {
        inst.pendingTool = null;
        inst.toolLockUntil = 0;
      }
      var active = currentActiveId(snap);

      applyOptsClasses();
      updateHeaderTitle(active, snap);
      renderTools(snap, active);

      if (inst.pendingTool && snap.activeTool !== inst.pendingTool) {
        // 后端还没切完：右栏只放轻量切换占位，不把旧工具的可点控件顶在新工具标题下面
        showWaitingOptions(inst.pendingTool, snap);
        return;
      }

      var backendTool = snap.activeTool || '';
      if (inst.renderedTool !== backendTool) {
        // 真实切工具（无论手机点切还是电脑端直接切）：清锁清延迟包清旧 DOM，整棵重建
        resetRightState();
        rbody.scrollTop = 0;
        inst.renderedTool = backendTool;
        reconcileRows(snap.options || [], true);
      } else {
        reconcileRows(snap.options || [], false);
      }
      requestIcons(collectOptionIcons(snap.options || []), ctx.link);
      hydrateIconsIn(root);
      inst.lastSig = sig;
    }

    /* ---------------- 挂载与回调 ---------------- */

    var unsubIcons = onIconsReady(function () {
      if (!inst.destroyed) hydrateIconsIn(root);
    });
    function onCtxMenu(e) { e.preventDefault(); }
    root.addEventListener('contextmenu', onCtxMenu);

    applyOptsClasses();
    // 首帧主动拉一次 state.get（返回 snapshot 自带 toolkit），之后靠 state 心跳 mod.update 驱动
    pullOnce(0);
    pullOnce(300);

    var ro = null;
    if (window.ResizeObserver) {
      ro = new ResizeObserver(function () { applyOptsClasses(); requestAnimationFrame(updateFades); });
      try { ro.observe(el); } catch (e) {}
    }

    return {
      update: function (state) {
        if (state && state.toolkit) applySnapshot(state.toolkit);
      },
      resize: function () { applyOptsClasses(); },
      rebuild: function () {
        applyOptsClasses();
        inst.lastToolStruct = '';
        inst.lastStructSig = '';
        inst.lastSig = '';
        if (inst.lastSnap) applySnapshot(inst.lastSnap, true);
      },
      tap: function () { return false; },
      refreshOpts: function () { this.rebuild(); },
      destroy: function () {
        inst.destroyed = true;
        for (var ci = 0; ci < inst._cleanups.length; ci++) {
          try { inst._cleanups[ci](); } catch (e) {}
        }
        inst._cleanups.length = 0;
        unsubIcons();
        for (var k in inst.lockTimers) clearTimeout(inst.lockTimers[k]);
        for (var t in inst.numTimers) clearTimeout(inst.numTimers[t]);
        root.removeEventListener('contextmenu', onCtxMenu);
        if (ro) { try { ro.disconnect(); } catch (e) {} }
        if (root.parentNode === el) el.removeChild(root);
      },
    };
  }

  /* ---------------- 模块详细编辑面板 ---------------- */

  function toolkitPanel(box, item) {
    if (!item.opts) item.opts = {};
    var o = item.opts;
    if (o.cols === undefined) o.cols = 3;
    if (o.labels === undefined) o.labels = false;
    if (o.groupLabels === undefined) o.groupLabels = false;
    if (!o.groupFilter) o.groupFilter = 'all';
    if (o.compact === undefined) o.compact = false;

    var root = H('div', 'tkp');
    box.appendChild(root);

    var refreshers = [];
    function saveAndApply() {
      for (var i = 0; i < refreshers.length; i++) refreshers[i]();
      if (KB.board) {
        KB.board.save();
        var m = KB.board.mounts.get(item.id);
        if (m && m.mod && m.mod.rebuild) m.mod.rebuild();
      }
      paintPv();
    }

    /* ---------- 1. 外观实时预览 ---------- */
    var pvSec = H('div', 'tkp-sec');
    var pvHead = H('div', 'tkp-label-row');
    pvHead.appendChild(H('span', 'tkp-label-t', '外观预览'));
    var pvSpecTxt = H('span', 'tkp-count', '当前 ' + item.w + '×' + item.h + ' 规格');
    pvHead.appendChild(pvSpecTxt);
    pvSec.appendChild(pvHead);
    var pvWrap = H('div', 'tk-sheet-pv tkp-pv');
    var cv = document.createElement('canvas');
    pvWrap.appendChild(cv);
    pvSec.appendChild(pvWrap);
    root.appendChild(pvSec);

    function paintPv() {
      pvSpecTxt.textContent = '当前 ' + item.w + '×' + item.h + ' 规格';
      if (KB.paintPreview) KB.paintPreview(cv, 'toolkit', item.w, item.h, {
        w: pvWrap.clientWidth || 280, h: pvWrap.clientHeight || 108, opts: o, plate: false,
      });
    }
    requestAnimationFrame(paintPv);

    /* ---------- 2. 左栏排布：4 段连体分段控件（一行排齐，无 3+1 孤儿） ---------- */
    var laySec = H('div', 'tkp-sec');
    laySec.appendChild(H('div', 'tkp-label-t', '左栏工具箱排布'));
    var laySeg = H('div', 'seg seg4');
    var layBtns = [];
    [
      { t: '3列图标', v: [3, false], tip: '3 列纯图标：紧凑省宽度，默认推荐' },
      { t: '2列图标', v: [2, false], tip: '2 列纯图标：给右边工具选项让出更多宽度' },
      { t: '1列图标', v: [1, false], tip: '1 列纯图标：窄条纯图标' },
      { t: '图标+名称', v: [1, true], tip: '单列图标加中文名称' },
    ].forEach(function (c) {
      var b = H('button', '', c.t);
      b.type = 'button';
      b.title = c.tip;
      b.addEventListener('click', function () {
        o.layoutTouched = true;
        o.cols = c.v[0]; o.labels = c.v[1];
        o.groupLabels = c.v[1];
        saveAndApply();
        if (KB.buzz) KB.buzz(8);
      });
      laySeg.appendChild(b);
      layBtns.push({ b: b, c: c });
    });
    laySec.appendChild(laySeg);
    laySec.appendChild(H('div', 'tkp-note', '左栏宽度按列数自动算像素，图标不挤不变形；点按切工具、长按看名称。'));
    root.appendChild(laySec);
    refreshers.push(function () {
      layBtns.forEach(function (x) {
        var curCols = (o.cols | 0) || 3;
        var curLbl = o.labels !== false && curCols === 1;
        var on = curCols === x.c.v[0] && (x.c.v[1] ? curLbl : !curLbl);
        x.b.classList.toggle('on', on);
        x.b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    });

    /* ---------- 3. 两个即时开关/档位：左标签 + 右紧凑分段控件 ---------- */
    function makeOptRow(title, sub, choices, isOn, onPick) {
      var row = H('div', 'opt-row');
      var l = H('div', 'opt-row-l');
      l.appendChild(H('span', 'opt-row-t', title));
      l.appendChild(H('span', 'opt-row-s', sub));
      row.appendChild(l);
      var seg = H('div', 'seg seg-sm');
      var btns = [];
      choices.forEach(function (c) {
        var b = H('button', '', c.t);
        b.type = 'button';
        b.addEventListener('click', function () {
          onPick(c);
          saveAndApply();
          if (KB.buzz) KB.buzz(8);
        });
        seg.appendChild(b);
        btns.push({ b: b, c: c });
      });
      row.appendChild(seg);
      refreshers.push(function () {
        btns.forEach(function (x) {
          var on = isOn(x.c);
          x.b.classList.toggle('on', on);
          x.b.setAttribute('aria-checked', on ? 'true' : 'false');
        });
      });
      return row;
    }
    var optSec = H('div', 'tkp-sec tkp-rows');
    optSec.appendChild(makeOptRow('分组小标题', '在左栏标出工具大类名称', [
      { t: '显示', v: true }, { t: '隐藏', v: false },
    ], function (c) { return (o.groupLabels !== false) === c.v; }, function (c) {
      o.groupLabels = c.v;
    }));
    optSec.appendChild(makeOptRow('右栏选项行距', '参数实时同步电脑，紧凑档一屏更多', [
      { t: '标准', v: false }, { t: '紧凑', v: true },
    ], function (c) { return (!!o.compact) === c.v; }, function (c) {
      o.compact = c.v;
    }));
    root.appendChild(optSec);

    /* ---------- 4. 左栏工具范围：多选过滤胶囊 ---------- */
    var fltSec = H('div', 'tkp-sec');
    var fltHead = H('div', 'tkp-label-row');
    var fltTitleL = H('span', 'tkp-label-t', '左栏工具范围');
    fltTitleL.appendChild(H('span', 'tkp-tag', '可多选'));
    fltHead.appendChild(fltTitleL);
    var fltCount = H('span', 'tkp-count', '');
    fltHead.appendChild(fltCount);
    fltSec.appendChild(fltHead);

    // 总开关「全部工具」
    var masterRow = H('div', 'fchips-master');
    var masterChip = H('button', 'fchip master-chip');
    masterChip.type = 'button';
    masterChip.appendChild(H('i', 'fck'));
    masterChip.appendChild(H('span', 'fg-t', '全部工具（不限分组）'));
    masterChip.addEventListener('click', function () {
      o.groupFilter = 'all';
      saveAndApply();
      if (KB.buzz) KB.buzz(8);
    });
    masterRow.appendChild(masterChip);
    fltSec.appendChild(masterRow);

    // 6 个分组 3×2 等宽网格
    var fgrid = H('div', 'fgrid');
    fltSec.appendChild(fgrid);
    fltSec.appendChild(H('div', 'tkp-note',
      '点分组勾选，再点其它组可多选叠加；再点已亮的组取消，取消到空自动回到「全部工具」。右栏参数始终跟随当前激活工具。'));
    root.appendChild(fltSec);

    function curToolsRaw() {
      var st = (KB.board && KB.board._lastState) || {};
      return (st.toolkit && st.toolkit.tools) || [];
    }
    function groupCounts() {
      var raw = curToolsRaw();
      var counts = {};
      for (var i = 0; i < raw.length; i++) {
        var g = raw[i].group || '基础工具';
        counts[g] = (counts[g] || 0) + 1;
      }
      // 保底：后端尚未推来工具列表时给常见组一个空计数位（不编造假数量）
      var order = GROUPS.slice();
      Object.keys(counts).forEach(function (g) {
        if (order.indexOf(g) < 0) order.push(g);
      });
      order.sort(function (a, b) { return groupOrderIndex(a) - groupOrderIndex(b); });
      return { order: order, counts: counts, total: raw.length };
    }

    // 分组按钮复用 DOM，只更新内容与选中态，避免重绘闪烁
    function paintFilterUI() {
      var info = groupCounts();
      var explicit = normGroupFilter(o.groupFilter); // null 表示「全部工具」总开关模式
      var isAllMode = !explicit;
      masterChip.classList.toggle('on', isAllMode);
      masterChip.setAttribute('aria-pressed', isAllMode ? 'true' : 'false');

      fgrid.innerHTML = '';
      var pickedMap = {};
      if (explicit) explicit.forEach(function (g) { pickedMap[g] = 1; });
      var sumShown = 0;
      info.order.forEach(function (g) {
        var on = isAllMode ? false : !!pickedMap[g];
        if (on) sumShown += (info.counts[g] || 0);
        var b = H('button', 'fchip' + (on ? ' on' : ''));
        b.type = 'button';
        b.setAttribute('data-grp', g);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.title = g + ((info.counts[g] || 0) ? ('（' + info.counts[g] + ' 个工具）') : '') + '：点击' + (on ? '取消勾选' : '勾选加入范围');
        b.appendChild(H('i', 'fck'));
        b.appendChild(H('span', 'fg-t', g.replace('工具', '')));
        if (info.counts[g]) b.appendChild(H('span', 'fg-n', String(info.counts[g])));
        b.addEventListener('click', function () {
          var cur = normGroupFilter(o.groupFilter); // null = 全部
          var next;
          if (!cur) {
            // 当前是全部模式：点哪组就先单选哪组，进入多选流程
            next = [g];
          } else {
            var has = cur.indexOf(g) >= 0;
            if (has) next = cur.filter(function (x) { return x !== g; });
            else next = cur.concat([g]);
          }
          if (!next.length) o.groupFilter = 'all';   // 取消到空 -> 自动回到全部，零死路
          else if (next.length === GROUPS.length && info.order.every(function (gn) { return next.indexOf(gn) >= 0; })) {
            // 手动把全部组都勾满时，直接等价归一为全部模式（计数与状态一致）
            o.groupFilter = 'all';
          } else {
            o.groupFilter = sortGroupNames(next);
          }
          saveAndApply();
          if (KB.buzz) KB.buzz(8);
        });
        fgrid.appendChild(b);
      });

      if (isAllMode) {
        fltCount.textContent = info.total ? ('全部 · 共 ' + info.total + ' 个工具') : '全部工具';
      } else {
        fltCount.textContent = '已选 ' + explicit.length + ' 组 · ' + sumShown + ' 个工具';
      }
    }
    refreshers.push(paintFilterUI);
    for (var ri = 0; ri < refreshers.length; ri++) refreshers[ri]();
  }

  KB.toolkitPanel = toolkitPanel;
  KB.toolkitNormFilter = normGroupFilter;
  KB.toolkitModule = toolkitModule;
  KB.toolkitSizes = { phone: PHONE_P_SIZES, phoneP: PHONE_P_SIZES, phoneL: PHONE_L_SIZES, tablet: TABLET_SIZES };
  KB.MOUNTS.toolkit = function (box, ctx, item) { return toolkitModule(box, ctx, item); };
  KB.mountToolkit = KB.MOUNTS.toolkit;
})();
