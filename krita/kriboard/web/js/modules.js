/* 模块注册表：每种模块声明「固定规格」和渲染方式，网格只管摆放。
   规格是硬约束——模块只能取 listed 的几个尺寸，不能自由拉伸。 */

(function () {
  'use strict';

  function h(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = (window.KB && window.KB.t && typeof text === 'string') ? window.KB.t(text) : text;
    return el;
  }

  /* ---------------- 可绑定参数 ---------------- */

  // 参数表的权威版本在后端（backends.PARAMS），这里只是没握手成功时的兜底。
  var FALLBACK_PARAMS = [
    { id: 'brush.size', label: '笔刷大小', min: 1, max: 2000, scale: 'log', unit: 'px' },
    { id: 'brush.opacity', label: '不透明度', min: 0, max: 100, scale: 'linear', unit: '%' },
    { id: 'brush.flow', label: '流量', min: 0, max: 100, scale: 'linear', unit: '%' },
    { id: 'canvas.zoom', label: '画面大小', min: 5, max: 3200, scale: 'log', unit: '%' },
  ];

  // 老布局里 bind 只有 'size' / 'opacity' / 'flow'
  function pidOf(opt) {
    var b = (opt && opt.bind) || 'brush.size';
    return b.indexOf('.') >= 0 ? b : 'brush.' + b;
  }

  function shortOf(pid) {
    return String(pid).split('.')[1] || pid;
  }

  // 连续参数统一保留两位小数；读数去掉多余的 0（16.50 → 16.5），不把小数截成整数。
  // 笔刷大小沿用 Kriboard 的操控精度：20 以下保留小数，20 及以上取整。
  function round2(v) { return Math.round((Number(v) || 0) * 100) / 100; }
  function normParam(pid, v) {
    // 笔刷大小滑块/旋钮最多保留一位小数（20 及以上取整），其余连续参数照旧两位
    if (shortOf(pid) === 'size') {
      var sv = Math.max(0, Number(v) || 0);
      return sv >= 20 ? Math.round(sv) : Math.round(sv * 10) / 10;
    }
    return round2(v);
  }
  function fmtNum(pid, v) { return String(normParam(pid, v)); }

  function paramDefs(ctx) {
    var list = (ctx && ctx.paramDefs) || [];
    return list.length ? list : FALLBACK_PARAMS;
  }

  function findDef(ctx, pid) {
    var list = paramDefs(ctx);
    for (var i = 0; i < list.length; i++) if (list[i].id === pid) return list[i];
    return null;
  }

  // 读值：优先新通道 state.params，回退老的 state.brush
  function readValue(state, pid) {
    if (state && state.params && state.params[pid] != null) return state.params[pid];
    var short = shortOf(pid);
    if (state && state.brush && state.brush[short] != null) return state.brush[short];
    return null;
  }

  // 量程：state.range 是后端每帧按当前笔刷算出来的，最准，必须优先。
  // def 里的 max 只是握手那一刻的快照（笔刷大小固定 2000），拿它挡住真实量程
  // 就会出现「电脑上把笔刷设到 3000，手机滑块顶死在 2000」。
  function readRange(state, ctx, pid) {
    if (state && state.range && state.range[shortOf(pid)]) return state.range[shortOf(pid)];
    var def = findDef(ctx, pid);
    if (def && def.min != null && def.max != null) return [def.min, def.max];
    return [0, 100];
  }

  function sendValue(ctx, pid, v) {
    if (ctx.paramSupported) {
      ctx.link.send('param.set', { id: pid, v: v });
    } else {
      // 还没握到新后端：退化成老的三条指令
      ctx.link.send('brush.' + shortOf(pid) + '.set', { v: v });
    }
  }

  /* ---------------- 动作条 ---------------- */

  // 按键规格：整条动作条统一换，1×1 / 1×2 / 2×1 / 2×2。
  // 为什么不给单个按钮做拖拽拉伸：编辑态已经有「选中 / 点一下换动作 / 长按删」
  // 三件事，再塞拉伸手柄进去，手指根本分不清是按还是拉。做成模块的一个设置项，
  // 整条一起换，按钮永远对齐网格，也不会把 4×8 的面板撑乱。
  function actionCell(item) {
    var c = (item && item.opts && item.opts.cell) || [1, 1];
    var bw = Math.max(1, Math.min(4, (c[0] | 0) || 1));
    var bh = Math.max(1, Math.min(4, (c[1] | 0) || 1));
    return [bw, bh];
  }

  function actionsModule(el, ctx, item) {
    var wrap = h('div', 'acts');
    el.appendChild(wrap);
    var buttons = [];
    var pressTimer = null, pressed = null;

    function run(entry) {
      if (!entry) return;
      if (KB.buzz) KB.buzz(12);
      if (KB.sfx) KB.sfx.play('actions');
      if (entry.kind === 'app') {
        if (entry.id === 'focus') ctx.toggleFocus();
        else if (entry.id === 'layers') ctx.openLayers();
        else if (entry.id === 'presets') {
          // 上一版这里是独立的「笔刷预设」抽屉，现在改成模块了
          if (ctx.toast) ctx.toast('笔刷预设改成笔刷板模块了，进编辑态拖进来');
        }
        return;
      }
      ctx.link.send('action.trigger', { id: entry.id });
    }

    function entries() {
      if (!item.opts) item.opts = {};
      if (!Array.isArray(item.opts.items)) item.opts.items = [];
      return item.opts.items;
    }

    // 编辑态：点一下 = 换动作，长按 = 删掉这个按钮。
    // 不弹模块设置面板——面板里改按钮还要多走两层，直接按最直觉。
    function bindOne(entry, btn) {
      btn.textContent = entry.label || entry.id;
      var wasSelAtDown = true;

      btn.addEventListener('pointerdown', function (e) {
        if (!ctx.editing) return;
        e.stopPropagation();          // 别让模块拖动把手指抢走
        // 动作条铺满按钮，没有空白可点，所以选中只能从按钮上拿：
        // 第一次点＝选中这个模块（手柄出来），第二次点才是换动作
        wasSelAtDown = !!(KB.board && KB.board.selectedId === item.id);
        if (KB.board) KB.board.select(item.id);
        if (!wasSelAtDown) return;
        clearTimeout(pressTimer);
        pressed = entry;
        pressTimer = setTimeout(function () {
          pressTimer = null;
          pressed = null;
          var list = entries();
          if (list.length <= 1) {
            if (ctx.toast) ctx.toast('至少留一个按钮');
            return;
          }
          var i = list.indexOf(entry);
          if (i >= 0) list.splice(i, 1);
          if (KB.buzz) KB.buzz(24);
          ctx.saveLayout();
          rebuild();
        }, 620);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
        btn.addEventListener(ev, function () {
          if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
        });
      });

      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (ctx.editing) {
          if (!wasSelAtDown) { wasSelAtDown = true; return; }
          if (!pressed) return;
          pressed = null;
          ctx.pickAction(entry, function (next) {
            entry.kind = next.kind || 'krita';
            entry.id = next.id;
            entry.label = next.label;
            ctx.saveLayout();
            rebuild();
          });
          return;
        }
        run(entry);
      });
    }

    function rebuild() {
      wrap.innerHTML = '';
      buttons = [];
      var list = entries();
      // 动作条是自由规格：1×1 到 4×4，能显示几个按钮由格数决定
      var w = Math.max(1, item.w || 1);
      var hgt = Math.max(1, item.h || 1);
      // 按键大小跟着模块走：4×1 的条子选 2×1 就是两个长键，选 1×1 就是四个方键。
      // 放不下就退回 1×1 —— 比如模块刚被缩到 1×1 却还存着 2×1 的按键设置，
      // 这时候宁可先按方键画出来，也不能让整块模块空着。
      var cell = actionCell(item);
      var bw = cell[0], bh = cell[1];
      var cols = Math.floor(w / bw), rows = Math.floor(hgt / bh);
      if (cols < 1 || rows < 1) { bw = 1; bh = 1; cols = w; rows = hgt; }
      var cap = cols * rows;
      var show = list.slice(0, cap);
      show.forEach(function (entry) {
        var btn = h('div', 'act', entry.label || entry.id);
        if (bw > 1) btn.classList.add('c-w2');
        if (bh > 1) btn.classList.add('c-h2');
        btn.style.gridColumn = 'span ' + bw;
        btn.style.gridRow = 'span ' + bh;
        bindOne(entry, btn);
        wrap.appendChild(btn);
        buttons.push({ el: btn, entry: entry });
      });
      // 编辑态留一个「＋」格子，按钮可以继续加
      if (ctx.editing && show.length < cap) {
        var plus = h('div', 'act add', '＋');
        plus.style.gridColumn = 'span ' + bw;
        plus.style.gridRow = 'span ' + bh;
        plus.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
        plus.addEventListener('click', function (e) {
          e.stopPropagation();
          var entry = { kind: 'krita', id: 'edit_undo', label: '撤销' };
          list.push(entry);
          ctx.saveLayout();
          rebuild();
          ctx.pickAction(entry, function (next) {
            entry.kind = next.kind || 'krita';
            entry.id = next.id;
            entry.label = next.label;
            ctx.saveLayout();
            rebuild();
          });
        });
        wrap.appendChild(plus);
      }
      // 列 = 宽、行 = 高：按钮按规格跨格，剩下的格子留白，绝不被拉成面条
      wrap.style.gridTemplateColumns = 'repeat(' + w + ',1fr)';
      wrap.style.gridTemplateRows = 'repeat(' + hgt + ',1fr)';
    }
    rebuild();

    return {
      update: function (state) {
        buttons.forEach(function (b) {
          if (b.entry.kind === 'app' && b.entry.id === 'focus') {
            b.el.classList.toggle('on', !!state.focus);
          }
        });
      },
      rebuild: rebuild,
    };
  }

  /* ---------------- 旋钮 ---------------- */

  function knobModule(el, ctx, item) {
    var opt = item.opts || {};
    var host = h('div');
    host.setAttribute('data-drag', '1');
    el.appendChild(host);

    var pid = pidOf(opt);
    var def = findDef(ctx, pid) || {};
    // 33ms 是 30Hz，旋钮转起来会明显「跟不上手」；12ms 约 83Hz
    var sender = new KB.Throttle(20, function (v) { sendValue(ctx, pid, v); });

    var knob = new KB.Knob(host, {
      min: def.min != null ? def.min : (opt.min != null ? opt.min : 1),
      max: def.max != null ? def.max : (opt.max != null ? opt.max : 100),
      scale: opt.scale || def.scale || 'linear',
      unit: opt.unit != null ? opt.unit : (def.unit || ''),
      label: opt.label || def.label || '',
      defaultValue: opt.defaultValue,
      format: function (v) { return fmtNum(pid, v); },
      onChange: function (v, final) {
        sender.push(normParam(pid, v));
        if (final) sender.flush();
      },
      // 双击旋钮：触发用户配的动作（默认橡皮擦）
      onDoubleTap: function () {
        var d = (item.opts || {}).dbl;
        if (!d) d = { kind: 'app', id: 'eraser', label: '橡皮擦' };
        if (d.kind === 'app') ctx.link.send('param.set', { id: 'app.' + d.id, v: 1 });
        else ctx.link.send('action.trigger', { id: d.id });
        if (ctx.toast) ctx.toast('双击：' + (d.label || d.id));
      },
    });
    host._knob = knob;

    return {
      update: function (state) {
        var r = readRange(state, ctx, pid);
        if (r) knob.setRange(r[0], r[1]);
        var v = readValue(state, pid);
        if (v != null) knob.set(v, true);
      },
    };
  }

  /* ---------------- 滑块（横 / 竖） ---------------- */

  function sliderModule(el, ctx, item) {
    var opt = item.opts || {};
    var pid = pidOf(opt);
    var def = findDef(ctx, pid) || {};
    var vertical = (item.w || 1) === 1;
    // 和旋钮同一套刻度：笔刷大小这种量程 1~2000 的必须是 log，否则前 90% 都在 200px 以下
    var logScale = (opt.scale || def.scale || 'linear') === 'log';
    var lastSfx = 0;

    el.setAttribute('data-drag', '1');
    var wrap = h('div', 'sld' + (vertical ? ' v' : ''));
    var row = h('div', 'row');
    var name = h('span', null, opt.label || def.label || shortOf(pid));
    var val = h('b', null, '0');
    row.appendChild(name); row.appendChild(val);
    var track = h('div', 'track');
    var fill = h('div', 'fill');
    var dot = h('div', 'knobdot');
    track.appendChild(fill); track.appendChild(dot);
    wrap.appendChild(row); wrap.appendChild(track);
    el.appendChild(wrap);

    var min = def.min != null ? def.min : 0;
    var max = def.max != null ? def.max : 100;
    var cur = min;
    // 同上：滑块也是连续量，30Hz 的节流能摸出来
    var sender = new KB.Throttle(20, function (v) { sendValue(ctx, pid, v); });

    function toT(v) {
      v = Math.min(max, Math.max(min, v));
      if (logScale) {
        var lo = Math.log(Math.max(min, 0.0001)), hi = Math.log(max);
        return (Math.log(Math.max(v, 0.0001)) - lo) / (hi - lo);
      }
      return (v - min) / (max - min || 1);
    }

    function fromT(t) {
      t = Math.min(1, Math.max(0, t));
      if (logScale) {
        var lo = Math.log(Math.max(min, 0.0001)), hi = Math.log(max);
        return Math.exp(lo + (hi - lo) * t);
      }
      return min + (max - min) * t;
    }

    function paint() {
      var f = toT(cur);
      if (vertical) {
        fill.style.height = (f * 100) + '%';
        dot.style.bottom = (f * 100) + '%';
      } else {
        fill.style.width = (f * 100) + '%';
        dot.style.left = (f * 100) + '%';
      }
      var unit = opt.unit != null ? opt.unit : (def.unit || '');
      val.textContent = fmtNum(pid, cur) + unit;
    }

    // 拖动过程中轨道的几何是固定的，起手读一次就够。
    // 原来每个 pointermove 都 getBoundingClientRect / clientWidth，等于每帧
    // 逼浏览器先做一次同步布局再算值——弱机上拖一下就要多花好几毫秒。
    var rectCache = null;
    function trackRect() {
      if (!rectCache) rectCache = track.getBoundingClientRect();
      return rectCache;
    }

    // 点击 = 跳到该位置（保留这个直觉），拖动 = 沿轨道方向相对调节
    function seekTo(e) {
      var r = trackRect();
      var f = vertical
        ? 1 - (e.clientY - r.top) / r.height
        : (e.clientX - r.left) / r.width;
      f = Math.min(1, Math.max(0, f));
      cur = fromT(f);
      paint();
      sender.push(normParam(pid, cur));
    }

    var dragging = false, moved = false, lastPos = 0, startPos = 0;

    function axis(e) { return vertical ? e.clientY : e.clientX; }

    // 手指横向离开轨道越远，每像素推进得越少 —— 这就是「拖开微调」。
    // 用离开轨道的垂直距离算，和轨道长度无关，横竖两种规格手感一致。
    function precision(e) {
      var r = trackRect();
      var off = vertical
        ? Math.abs(e.clientX - (r.left + r.width / 2))
        : Math.abs(e.clientY - (r.top + r.height / 2));
      var base = vertical ? r.width / 2 : r.height / 2;
      var ext = Math.max(0, off - base);
      return 1 / (1 + ext / 40);   // 拖开 40px 灵敏度减半，80px 剩三分之一
    }

    wrap.addEventListener('pointerdown', function (e) {
      if (ctx.editing) return;
      if (e.button != null && e.button !== 0) return;
      dragging = true;
      moved = false;
      rectCache = track.getBoundingClientRect();   // 整段拖动只用这一份
      startPos = lastPos = axis(e);
      try { wrap.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });

    wrap.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var pos = axis(e);
      var delta = pos - lastPos;
      if (!moved) {
        // 用离起点的累计位移判定，不能看单帧增量——
        // 高刷屏一帧只走两三像素，看单帧会永远进不了拖动状态
        if (Math.abs(pos - startPos) < 5) return;
        moved = true;
        lastPos = pos;          // 吃掉起步的那几像素，避免一拖就跳
        return;
      }
      lastPos = pos;
      var r = trackRect();
      var len = vertical ? r.height : r.width;
      if (!len) return;
      var dt = (vertical ? -delta : delta) / len * precision(e);
      var f = Math.min(1, Math.max(0, toT(cur) + dt));
      cur = fromT(f);
      paint();
      sender.push(normParam(pid, cur));
      // 连续音只在「连续」模式下播（默认是抬手响）。位置照样传给音效，
      // 摩擦声的中心频率跟着值走，盲操能听出大概在哪。
      if (KB.sfx && KB.sfx.live) {
        var now = (window.performance && performance.now) ? performance.now() : Date.now();
        if (now - lastSfx > 45) {
          lastSfx = now;
          KB.sfx.play('slider', f);
        }
      }
      e.preventDefault();
    });

    function end(e) {
      if (!dragging) return;
      dragging = false;
      if (!moved) seekTo(e);     // 没拖动 = 点击，跳到点上
      rectCache = null;
      sender.flush();
      if (KB.buzz) KB.buzz(8);
      if (KB.sfx) KB.sfx.play('slider', toT(cur));
    }
    wrap.addEventListener('pointerup', end);
    wrap.addEventListener('pointercancel', function () { dragging = false; rectCache = null; });

    paint();
    return {
      update: function (state) {
        var r = readRange(state, ctx, pid);
        min = r[0]; max = r[1];
        if (dragging) return;
        var v = readValue(state, pid);
        if (v == null) return;
        cur = v;
        paint();
      },
    };
  }

  /* ---------------- 抓手（平移画布） ---------------- */

  // 平移发的是「位移量」，不能用 Throttle —— 它只保留最新值，
  // 中间挪过的像素会被整段吞掉，手快了画面就跟不上手指。
  // 这里自己攒余量，每 8ms 合发一次，等于 125Hz 上限。
  function handModule(el, ctx, item) {
    var opt = item.opts || {};
    // 档位整体翻倍之后，老布局里存的还是旧刻度（1 = 一比一）。
    // 一次性把它抬到新刻度，sens2 打标防止每次重挂都再翻一遍。
    if (!opt.sens2) {
      opt.sens2 = true;
      opt.sens = (opt.sens != null ? Number(opt.sens) : 1) * 2;
      item.opts = opt;
      if (KB.board) setTimeout(function () { KB.board.save(); }, 0);
    }
    var sens = opt.sens != null ? Number(opt.sens) : 2;
    el.setAttribute('data-drag', '1');

    var pad = h('div', 'hand');
    // 一格的小方块里图标加文字会挤成一团，大块里一个 36px 图标又显得空
    var cells = (item.w || 1) * (item.h || 1);
    if (cells >= 9) pad.classList.add('big');
    else if (cells <= 1) pad.classList.add('tiny');
    var gly = h('div', 'handgly');
    gly.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 15.2 6H13v5.2h5.2V8.8L21.5 12l-3.3 3.2V13H13v5.2h2.2L12 21.5 8.8 18H11v-5.2H5.8V15L2.5 12l3.3-3.2V11H11V6H8.8z"/></svg>';
    var tip = h('div', 'handtip', '拖动平移');
    pad.appendChild(gly); pad.appendChild(tip);
    el.appendChild(pad);

    // 以「电脑显示器帧率」为准的平移发送泵：120Hz 就每秒发 120 次，165Hz 就每秒发 165 次。
    // 为什么不用 rAF 或手机帧率：Krita 画布画在电脑显示器上，OpenGL 重绘节拍跟着电脑刷新率走；
    // 手机 rAF 是手机屏幕帧率（可能只有 60Hz），跟不上电脑 120/165Hz。
    // 实现上用 performance.now() 死线补偿 setTimeout（消抖不漂移），均值严格为 targetHandHz()。
    function targetHandHz() {
      var pref = (window.KB && KB.getHandPcPref) ? KB.getHandPcPref() : 'auto';
      if (pref !== 'auto') {
        var p = parseInt(pref, 10);
        if (p >= 30 && p <= 240) return p;
      }
      var pc = Number(window.KB && KB.pcHz) || 0;
      if (pc >= 30 && pc <= 300) return pc;   // 新后端从 QScreen.refreshRate() 上报的真实电脑刷新率
      return 120;                              // 旧后端尚未上报 pcHz 时的电脑默认帧率（当前电脑 120Hz）
    }

    var accX = 0, accY = 0, pumpOn = false, pumpTimer = null, nextAt = 0, lastFireMs = 0, shownHz = 0;

    function scalePx(acc, dtMs) {
      var dtS = Math.max(0.001, dtMs / 1000);
      var halfRate = 2700 * Math.max(1, sens);   // 低于每秒 2700*sens 像素 100% 线性不打折
      var rate = Math.abs(acc) / dtS;
      if (rate <= halfRate) return acc;
      var outRate = halfRate + halfRate * Math.tanh((rate - halfRate) / halfRate);
      var outPx = outRate * dtS;
      return (acc < 0 ? -1 : 1) * Math.min(Math.abs(acc), outPx);
    }

    function useSimNow() {
      var mode = (window.KB && KB.getHandPanMode) ? KB.getHandPanMode() : 'scroll';
      return mode === 'sim' && !!(window.KB && KB.features && KB.features.sim_hand);
    }

    function endSimIfNeeded() {
      var tok = simToken;
      if (tok) {
        if (simModeRun && simReady) {
          try { ctx.link.send('canvas.sim_hand', { phase: 'end', sid: tok.sid }); } catch (e) { /* 忽略 */ }
          tok.ended = true;
        } else {
          tok.cancelled = true;   // start 还在途中：等 start 完成回调里立即补发 end
        }
      }
      simToken = null;
      simReady = false;
      simModeRun = false;
    }

    var simModeRun = false, simReady = false, simToken = null, simSeqCounter = 0;

    function fire(dtMs) {
      if (simModeRun && !simReady) return;   // 等 start 在主线程对焦画布+按住空格完成后再发位移（TCP 有序，但这里等确认更稳）
      var ix = Math.round(scalePx(accX, dtMs)), iy = Math.round(scalePx(accY, dtMs));
      var rx = accX - ix, ry = accY - iy;
      accX = (Math.abs(rx) < 1) ? rx : (rx > 0 ? 0.5 : -0.5);
      accY = (Math.abs(ry) < 1) ? ry : (ry > 0 ? 0.5 : -0.5);
      if (!ix && !iy) return;
      if (simModeRun) ctx.link.send('canvas.sim_hand', { phase: 'move', sid: (simToken && simToken.sid), dx: ix, dy: iy });
      else ctx.link.send('canvas.pan', { dx: ix, dy: iy });
    }

    function pumpTick() {
      pumpTimer = null;
      if (!pumpOn) return;
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      var hz = targetHandHz();
      if (hz !== shownHz) { shownHz = hz; try { pad.setAttribute('data-hz', String(Math.round(hz))); } catch (e) {} }
      var dtMs = now - lastFireMs;
      if (dtMs <= 0) dtMs = 1;
      fire(dtMs);
      lastFireMs = now;

      var period = 1000 / hz;
      // 均匀节拍不扎堆：晚醒时不把多个包塞进几毫秒里连发（那在合并器下只会变成大跳），
      // 而是把下一拍保持在平滑间隔上继续走，保证一帧一小步。
      nextAt += period;
      if (nextAt < now - period * 0.4) nextAt = now + period * 0.6;
      var delay = Math.max(1, nextAt - now);
      pumpTimer = setTimeout(pumpTick, delay);
    }

    function startPump() {
      if (pumpOn) return;
      pumpOn = true;
      simModeRun = useSimNow();
      simReady = false;
      simToken = null;
      if (simModeRun) {
        var tok = { cancelled: false, ended: false, sid: ++simSeqCounter };
        simToken = tok;
        ctx.link.cmd('canvas.sim_hand', { phase: 'start', sid: tok.sid }, 1800).then(function (res) {
          if (res === false || (res && res.ok === false)) {
            if (simToken === tok) { simModeRun = false; simReady = false; }
            return;
          }
          if (tok.cancelled || tok.ended || simToken !== tok || !pumpOn) {
            // 本次拖动已经结束或被打断：若还没发过 end 就立刻补发松开空格
            if (!tok.ended) {
              tok.ended = true;
              try { ctx.link.send('canvas.sim_hand', { phase: 'end', sid: tok.sid }); } catch (e) { /* 忽略 */ }
            }
            return;
          }
          simReady = true;
        }, function () {
          // 后端不支持或超时：若已标记需要补 end 但从未成功 start，则无需发 end；静默退回画布直滚
          if (simToken === tok) { simModeRun = false; simReady = false; }
        });
      }
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      lastFireMs = now;
      nextAt = now;
      pumpTimer = setTimeout(pumpTick, 0);
    }

    function stopPump() {
      pumpOn = false;
      if (pumpTimer != null) { clearTimeout(pumpTimer); pumpTimer = null; }
    }

    var dragging = false, pid = null;
    var lastX = 0, lastY = 0, sumX = 0, sumY = 0;

    function feed(dx, dy) {
      accX += dx * sens;
      accY += dy * sens;
      startPump();
    }

    function move(x, y, id) {
      if (!dragging) return;
      if (pid != null && id != null && id !== pid) return;   // 多指时只认按下去那根
      var dx = x - lastX, dy = y - lastY;
      lastX = x; lastY = y;
      if (!dx && !dy) return;
      sumX += dx; sumY += dy;
      // 图标跟手走一小段，像真的攥住了画布
      var tx = Math.max(-14, Math.min(14, sumX * 0.18));
      var ty = Math.max(-14, Math.min(14, sumY * 0.18));
      gly.style.transform = 'translate(' + tx + 'px,' + ty + 'px)';
      feed(dx, dy);
    }

    function end() {
      // 先在栈上把它拆干净再判断状态：万一哪次 pointerup 没被 window 收到，
      // 残留的监听会让下一次拖动一个事件吃两遍，位移直接翻倍
      window.removeEventListener('pointermove', winMove, true);
      window.removeEventListener('pointerup', winUp, true);
      window.removeEventListener('pointercancel', winUp, true);
      if (!dragging) return;
      dragging = false; pid = null;
      stopPump();
      pad.classList.remove('live');
      gly.style.transform = '';
      fire(1000 / targetHandHz());     // 补发最后一小段余量后立即停手
      accX = 0; accY = 0;
      endSimIfNeeded();
      if (KB.buzz) KB.buzz(6);
      if (KB.sfx) KB.sfx.play('hand');
    }

    // 和取色器同一个老毛病：capture 被系统手势打断，move 就彻底没有，
    // 所以 window 上再挂一层兜底，抬手时拆掉
    function winMove(e) { move(e.clientX, e.clientY, e.pointerId); }
    function winUp() { end(); }

    pad.addEventListener('pointerdown', function (e) {
      if (ctx.editing) return;
      if (dragging) return;
      if (e.button != null && e.button !== 0) return;
      try { pad.setPointerCapture(e.pointerId); } catch (err) {}
      dragging = true;
      pid = e.pointerId;
      lastX = e.clientX; lastY = e.clientY;
      sumX = 0; sumY = 0;
      stopPump();
      accX = 0; accY = 0;
      startPump();
      pad.classList.add('live');
      // 先拆再挂，保证 window 上永远只有一份监听
      window.removeEventListener('pointermove', winMove, true);
      window.removeEventListener('pointerup', winUp, true);
      window.removeEventListener('pointercancel', winUp, true);
      window.addEventListener('pointermove', winMove, true);
      window.addEventListener('pointerup', winUp, true);
      window.addEventListener('pointercancel', winUp, true);
      e.preventDefault();
    });

    return {
      setSens: function (v) { sens = Math.max(0.5, Number(v) || 2); opt.sens = sens; },
      update: function () {},
    };
  }

  /* ---------------- 取色器 ---------------- */

  function colorModule(el, ctx, item) {
    var opt = item.opts || {};
    el.setAttribute('data-drag', '1');
    // 33ms 是 30Hz，手指采样是 60~120Hz，中间一大半帧直接被丢了，
    // 摸上去就是「跟手但慢半拍」。12ms 能给到 ~83Hz，后端一次
    // setForegroundColor 是毫秒级，扛得住。
    var sender = new KB.Throttle(20, function (packet) {
      ctx.link.send('color.set', {
        model: packet.model, vals: packet.vals,
        // 兼容仍在运行、尚未重启的旧 server；重启后走上面的原生字段。
        rgb: packet,
      });
    });
    // 默认 dir=1，和 Krita 默认环一致（红9点 / 绿12点 / 青3点 / 紫6点）
    var wheel = new KB.ColorWheel(el, {
      dir: opt.dir === -1 ? -1 : 1,
      rot: opt.rot || 0,
      onChange: function (rgb, final) {
        // 手机显示色与发送值分开：发送原始 HSV 浮点，绝不做 U8 挪格。
        var out = rgb;
        if (KB.board) KB.board.syncColor({ rgb: out, h: wheel.h, s: wheel.s, v: wheel.v,
          model: 'HSV', vals: [wheel.h / 360, wheel.s, wheel.v] }, item.id);
        if (final) {
          if (KB.board) KB.board.noteColorSent(out);
          sender.push({ model: 'HSV', vals: [wheel.h / 360, wheel.s, wheel.v] });
          sender.flush();
        }
      },
    });
    if (opt.preset) wheel.setPreset(opt.preset);
    if (opt.model) wheel.setModel(opt.model);

    return {
      wheel: wheel,
      destroy: function () { if (wheel.destroy) wheel.destroy(); },
      setDir: function (d) { wheel.setDir(d); },
      setRot: function (r) { wheel.setRot(r); },
      setPreset: function (id) { wheel.setPreset(id); },
      setModel: function (m) { wheel.setModel(m); },
      // 别的拾色器拖出来的颜色：本机直接落色，不等电脑回包
      localColor: function (rgb) { wheel.setLocalRGB(rgb); },
      update: function (state) {
        // 原生浮点回包可以直接落针；不再从 8 位 RGB 猜色相。
        if (state.native_precise && state.color_hsx) {
          wheel.setLocalRGB({ rgb: state.color, h: state.color_hsx[0] * 360,
            s: state.color_hsx[1], v: state.color_hsx[2] });
        } else if (state.color && !(KB.board && KB.board.isOwnEcho(state.color))) wheel.setRGB(state.color);
        // 形状只听手机的（面板上也写着「不与电脑同步」），电脑换形状不覆盖这里
      },
    };
  }

  /* ---------------- 量化拾色器 ---------------- */

  // Krita 的 HSX 不是独立色彩模型，是 RGB 模型下换一套滑块算法，
  // 所以文档色彩空间是 RGBA 且开了 UseHsx 时，手机这边用 HSx 那套通道。
  function csModelFromDoc(cs) {
    if (!cs || !cs.model) return null;
    if (cs.model === 'RGBA') return cs.use_hsx ? (cs.hsx || 'HSV') : 'RGBA';
    return cs.model;
  }

  function colorBarsModule(el, ctx, item) {
    el.setAttribute('data-drag', '1');
    if (!item.opts) item.opts = {};
    var opt = item.opts;
    var bars = new KB.ColorBars(el, ctx, item);

    // 4 条（CMYK）必须两格高，1 格高塞不下四条可拖的轨道
    function fixSpec() {
      var reg = KB.REGISTRY.colorbars;
      var list = reg.sizesFor ? reg.sizesFor(item) : reg.sizes;
      for (var i = 0; i < list.length; i++) {
        if (list[i][0] === item.w && list[i][1] === item.h) return;
      }
      if (KB.board) KB.board.setSpec(item, item.w, list[0][1]);
    }

    return {
      bars: bars,
      // 别的拾色器拖出来的颜色：本机直接落色，不等电脑回包
      localColor: function (rgb) { bars.setLocalColor(rgb); },
      setModel: function (id) {
        opt.link = false;         // 手动选过就不再跟文档走
        bars.setModel(id);
        fixSpec();
      },
      resize: function () { bars.resize(); },
      update: function (state) {
        if (state.native_precise && state.color_hsx) {
          bars.setNativeColor({ rgb: state.color, rgbf: state.color_rgbf,
            model: 'HSV', vals: state.color_hsx,
            h: state.color_hsx[0] * 360, s: state.color_hsx[1], v: state.color_hsx[2] });
        } else if (state.color && !(KB.board && KB.board.isOwnEcho(state.color))) bars.setColor(state.color);
        bars.syncSize(item.h);

        var cs = state.colorsel;
        if (!cs) return;
        if (cs.gamma && KB.setHsyGamma) KB.setHsyGamma(cs.gamma);
        if (opt.link !== false) {
          var want = csModelFromDoc(cs);
          if (want && want !== bars.model) bars.setModel(want);
          opt.model = bars.model;
          opt.depth = cs.depth || opt.depth;
          opt.profile = cs.profile || opt.profile;
          opt.pct = !!cs.pct;
        }
        bars.opt.depth = opt.depth;
        bars.opt.pct = !!opt.pct;
      },
    };
  }

  /* ---------------- 图层条 ---------------- */

  function layerStripModule(el, ctx, item) {
    var narrow = (item.w || 4) <= 2;
    var wrap = h('div', 'lstrip' + (narrow ? ' small' : ''));
    var ic = h('div', 'ic');
    var box = h('div', 'txt');
    var t1 = h('div', 't1', '未连接');
    var t2 = h('div', 't2', '—');
    box.appendChild(t1); box.appendChild(t2);
    var arw = h('div', 'arw', narrow ? '›' : '图层 ›');
    wrap.appendChild(ic); wrap.appendChild(box); wrap.appendChild(arw);
    el.appendChild(wrap);
    // 绑在 wrap 上而不是 el 上：编辑态 .mod > * 是 pointer-events:none，
    // 绑在 el 上的话点模块本体就会误触发「打开图层」，没法编辑它
    wrap.addEventListener('click', function () {
      if (ctx.editing) return;
      ctx.openLayers();
    });

    return {
      update: function (state) {
        var list = ctx.layers || [];
        var active = state.active_layer || ctx.activeLayer;
        var cur = null;
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === active) { cur = list[i]; break; }
        }
        if (cur) {
          t1.textContent = cur.name;
          t2.textContent = cur.opacity + '% · ' + ctx.modeLabel(cur.mode);
          ic.style.background = cur.thumb ? 'url(' + cur.thumb + ') center/cover' : '';
          ic.style.backgroundSize = 'cover';
        } else if (state.doc) {
          t1.textContent = state.doc.name;
          t2.textContent = state.doc.w + ' × ' + state.doc.h;
        }
      },
    };
  }

  /* ---------------- 图层板（平板 4×7 的常驻图层控件） ----------------

     跟抽屉里那套是同一个 LayersPanel，只是换一组 DOM：抽屉窄、靠滑出来；
     这块一直摊在面板上，高度固定，列表自己滚。
     main.js 把所有 layers 回包同时喂给每个实例，两边数据永远一致；
     多选状态是各自的——在一块上勾选，另一块不会跟着变，省得误删。 */
  function layerPanelModule(el, ctx, item) {
    var box = h('div', 'lpanel');
    el.appendChild(box);

    var head = h('div', 'dhead');
    var mbtn = h('button', 'chip mbtn', '多选');
    var dtitle = h('span', 'dtitle', '图层');
    var selinfo = h('span', 'selinfo');
    head.appendChild(mbtn);
    head.appendChild(dtitle);
    head.appendChild(selinfo);
    box.appendChild(head);

    var ltop = h('div', 'ltop');
    var modeBtn = h('button', 'modebtn');
    modeBtn.appendChild(h('span', null, '—'));
    modeBtn.appendChild(h('span', 'caret', '▾'));
    ltop.appendChild(modeBtn);
    box.appendChild(ltop);

    var opBar = h('div', 'opbar');
    var opFill = h('div', 'opfill');
    var opText = h('span', 'optext', '不透明度: —');
    opBar.appendChild(opFill);
    opBar.appendChild(opText);
    box.appendChild(opBar);

    var list = h('div', 'layer-list');
    box.appendChild(list);

    // 底部七格：和抽屉里那排一字不差
    var foot = h('div', 'lfooter');
    [['add', '新建'], ['group', '组'], ['duplicate', '复制'],
     ['lower', '下移'], ['raise', '上移'], ['props', '属性']].forEach(function (x) {
      var b = h('button', null, x[1]);
      b.setAttribute('data-op', x[0]);
      foot.appendChild(b);
    });
    var del = h('button', 'danger', '删除');
    del.setAttribute('data-op', 'remove');
    foot.appendChild(del);
    box.appendChild(foot);

    // 多选态才出现的三格
    var mbar = h('div', 'lfooter mbar');
    [['group', '编组'], ['merge', '合并'], ['del', '删除', 'danger']].forEach(function (x) {
      var b = h('button', x[2] || null, x[1]);
      b.setAttribute('data-mop', x[0]);
      mbar.appendChild(b);
    });
    box.appendChild(mbar);

    // 两个占位件：LayersPanel 构造时要摸 closeBtn / scrim 并绑事件，
    // 模块没有「关」这个概念，也不能有遮罩，给两个不挂到页面上的空壳就行。
    var stubScrim = h('div');
    var stubClose = h('button');

    var panel = new KB.LayersPanel({
      drawer: box,
      scrim: stubScrim,
      list: list,
      closeBtn: stubClose,
      modeBtn: modeBtn,
      opBar: opBar,
      opFill: opFill,
      opText: opText,
      footer: foot,
      multiBtn: mbtn,
      selInfo: selinfo,
      multiBar: mbar,
    }, ctx);

    // 常显：render / setData 里有些分支看 open_ 决定要不要画
    panel.open_ = true;
    KB.layerMirrors = KB.layerMirrors || [];
    KB.layerMirrors.push(panel);

    // 让主实例开始轮询（它自己关着抽屉时也会因为这里有镜像而保持拉取）
    if (KB.layersPanel && KB.layersPanel.ensurePoll) KB.layersPanel.ensurePoll();
    if (KB.layersLast) panel.setData(KB.layersLast);
    else panel.render();

    return {
      update: function (state) {
        if (state && state.layers) panel.setData(state.layers);
      },
      destroy: function () {
        var arr = KB.layerMirrors || [];
        var i = arr.indexOf(panel);
        if (i >= 0) arr.splice(i, 1);
        panel.open_ = false;
      },
    };
  }

  /* ---------------- 色板 ---------------- */

  /* 一格模块四等分成四个色块：不像滑块那样一个模块一个功能，
     色板是「一屏能摸到多少个颜色」，所以按面积切而不是按格子切。
     4×4 模块 = 64 个色块，1×1 = 4 个。 */
  function paletteModule(el, ctx, item) {
    if (!item.opts) item.opts = {};
    var opt = item.opts;
    var wrap = h('div', 'pal');
    el.appendChild(wrap);

    var cells = [];
    var built = '';
    var last = null;
    var wantSent = '';

    function cap() { return (item.w | 0) * (item.h | 0) * 4; }

    function list() {
      var p = last && last.pal;
      return (p && p.colors) || [];
    }

    function build() {
      var key = item.w + 'x' + item.h;
      if (key === built) return;
      built = key;
      wrap.style.gridTemplateColumns = 'repeat(' + (item.w | 0) + ',1fr)';
      wrap.innerHTML = '';
      cells = [];
      for (var b = 0; b < (item.w | 0) * (item.h | 0); b++) {
        var box = h('div', 'pcell');
        for (var k = 0; k < 4; k++) {
          var q = h('i', 'pcw');
          q.setAttribute('data-i', cells.length);
          cells.push(q);
          box.appendChild(q);
        }
        wrap.appendChild(box);
      }
      paint();
    }

    function paint() {
      var arr = list();
      var ro = last && last.pal && last.pal.id === '*hist';
      for (var i = 0; i < cells.length; i++) {
        var c = cells[i];
        var rgb = arr[i];
        if (rgb) {
          c.className = 'pcw';
          c.style.backgroundColor = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
        } else {
          c.className = 'pcw empty' + (ro ? ' ro' : '');
          c.style.backgroundColor = '';
        }
      }
    }

    var downIdx = -1, downX = 0, downY = 0, moved = 0;

    wrap.addEventListener('pointerdown', function (e) {
      if (ctx.editing) return;          // 编辑态让模块基座接管：点一下开设置
      var t = e.target && e.target.closest ? e.target.closest('.pcw') : null;
      if (!t) return;
      downIdx = Number(t.getAttribute('data-i'));
      downX = e.clientX; downY = e.clientY; moved = 0;
      e.preventDefault();
    });

    wrap.addEventListener('pointermove', function (e) {
      if (downIdx < 0) return;
      moved = Math.max(moved, Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY));
    });

    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
      wrap.addEventListener(ev, function () {
        if (downIdx < 0) return;
        var idx = downIdx;
        downIdx = -1;
        if (ev !== 'pointerup' || moved > 10) return;
        tap(idx);
      });
    });

    function tap(idx) {
      var p = last && last.pal;
      if (!p) return;
      var arr = p.colors || [];
      if (arr[idx]) {
        // 已有颜色：只改前景色，不算用过；真画下去之后由 Krita 原生「历史色彩」收进去
        ctx.link.send('param.set', { id: 'pal.use', v: arr[idx] });
        if (KB.buzz) KB.buzz(8);
        if (KB.sfx) KB.sfx.play('palette');
        return;
      }
      // 空白格：把画布当前的色收进这个色板
      if (p.id === '*hist') {
        if (ctx.toast) ctx.toast('历史色彩是自动攒的，不往里塞');
        return;
      }
      var cur = last && last.color;
      if (!cur) return;
      ctx.link.send('param.set', { id: 'pal.add', v: [cur[0], cur[1], cur[2]] });
      if (KB.buzz) KB.buzz(12);
      if (KB.sfx) KB.sfx.play('palette');
      if (ctx.toast) ctx.toast('已加入「' + (p.name || '色板') + '」');
    }

    build();

    return {
      // 面板里选了别的色板，模块自己把本地偏好换成那个
      wanted: function (id) { opt.pal = id; },
      resize: function () { built = ''; build(); },
      update: function (state) {
        last = state;
        build();
        paint();
        var p = state.pal;
        if (!p) return;
        if (!opt.pal) { opt.pal = p.id; return; }
        if (opt.pal === p.id || wantSent === opt.pal) return;
        // 只报一次，等后端回话；一直报会和用户刚选的打架
        wantSent = opt.pal;
        ctx.link.send('param.set', { id: 'pal.sel', v: opt.pal });
      },
    };
  }

  /* ---------------- 笔刷板 ---------------- */

  // 一个单位格切四份，每份绑一根快捷笔刷，尺寸 1×1 到 4×4。
  // 槽位按行优先：单位格 u 的第 k 个角 = u*4 + k。名字存 opts.slots，空着就是 undefined。
  function brushBoardModule(el, ctx, item) {
    if (!item.opts) item.opts = {};
    var opt = item.opts;
    if (!Array.isArray(opt.slots)) opt.slots = [];

    var wrap = h('div', 'bb');
    el.appendChild(wrap);

    var cells = [];
    var built = '';
    var idx = null;        // 预设索引 {tags, items, cur}
    var last = null;       // 最近一次 state
    var downIdx = -1;
    var downX = 0, downY = 0, moved = 0;

    function build() {
      var key = (item.w | 0) + 'x' + (item.h | 0);
      if (key === built) return;
      built = key;
      wrap.style.gridTemplateColumns = 'repeat(' + (item.w | 0) + ',1fr)';
      wrap.innerHTML = '';
      cells = [];
      for (var u = 0; u < (item.w | 0) * (item.h | 0); u++) {
        var box = h('div', 'bbu');
        for (var k = 0; k < 4; k++) {
          var i = u * 4 + k;
          var s = h('div', 'bbs');
          s.setAttribute('data-i', i);
          var im = document.createElement('img');
          im.alt = '';
          im.decoding = 'async';
          im.style.display = 'none';
          s.appendChild(im);
          var ph = h('i', 'bbp', '+');
          s.appendChild(ph);
          cells.push({ el: s, img: im, ph: ph, i: i });
          box.appendChild(s);
        }
        wrap.appendChild(box);
      }
      paint();
    }

    function find(name) {
      var arr = (idx && idx.items) || [];
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].name === name) return arr[i];
      }
      return null;
    }

    function curName() {
      return (last && last.preset) || (idx && idx.cur) || null;
    }

    function paint() {
      var cur = curName();
      for (var i = 0; i < cells.length; i++) {
        var c = cells[i];
        var nm = opt.slots[c.i];
        if (!nm) {
          c.el.className = 'bbs';
          c.img.style.display = 'none';
          c.img.removeAttribute('src');
          c.ph.style.display = '';
          c.ph.textContent = '+';
          continue;
        }
        var it = find(nm);
        c.el.className = 'bbs' + (nm === cur ? ' on' : '') + (it ? '' : ' gone');
        if (it && it.thumb) {
          c.img.src = it.thumb;
          c.img.style.display = 'block';
          c.ph.style.display = 'none';
        } else {
          c.img.style.display = 'none';
          c.ph.style.display = '';
          c.ph.textContent = it ? '·' : '?';
        }
      }
    }

    // 模块在 board.load() 时就挂上了，那时 WebSocket 多半还没 open，
    // 直接拉会 reject —— 这里重试几次，别让缩略图永远空着
    var tries = 0;
    function reload() {
      if (!KB.loadPresets) return;
      KB.loadPresets(false).then(function (data) {
        idx = data;
        paint();
      }).catch(function () {
        if (tries++ < 8) setTimeout(reload, 900);
      });
    }

    // 普通态点一下就切；编辑态只记位置，交给 tap()（基座会先抢 pointerdown 做拖动）
    wrap.addEventListener('pointerdown', function (e) {
      var t = e.target.closest ? e.target.closest('.bbs') : null;
      if (!t) { downIdx = -1; return; }
      downIdx = Number(t.getAttribute('data-i'));
      downX = e.clientX; downY = e.clientY; moved = 0;
      if (!ctx.editing) e.preventDefault();
    });

    wrap.addEventListener('pointermove', function (e) {
      if (downIdx < 0) return;
      moved = Math.max(moved, Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY));
    });

    // 这里不能监听 pointerleave：编辑态 board 会把指针 capture 到 .mod 上，
    // 浏览器随即对原来的 .bbs 触发一串 pointerleave，会把 downIdx 清掉，
    // 结果「点格子」永远变成「打开模块设置」。滑出靠 moved 阈值兜。
    ['pointerup', 'pointercancel'].forEach(function (ev) {
      wrap.addEventListener(ev, function () {
        if (downIdx < 0) return;
        // 编辑态不能在这里清 downIdx：基座（.mod）的 pointerup 在冒泡后
        // 才调 tap()，这里清了它就读到 -1，右下那格永远开不出选笔目录
        if (ctx.editing) {
          if (ev === 'pointercancel') downIdx = -1;
          return;
        }
        var i = downIdx;
        downIdx = -1;
        if (ev !== 'pointerup' || moved > 10) return;
        useSlot(i);
      });
    });

    function useSlot(i) {
      var nm = opt.slots[i];
      if (!nm) {
        if (ctx.toast) ctx.toast('这一格还空着，进编辑态点一下选笔刷');
        return;
      }
      var it = find(nm);
      if (!it && idx) {
        if (ctx.toast) ctx.toast('电脑端找不到「' + nm + '」');
        return;
      }
      ctx.link.send('param.set', { id: 'preset.use', v: { name: nm } });
      if (idx) idx.cur = nm;
      if (last) last.preset = nm;
      paint();
      if (KB.buzz) KB.buzz(10);
      if (KB.sfx) KB.sfx.play('brushboard');
    }

    build();
    reload();

    return {
      // 编辑态点格子：开预设目录选一根绑上去（board 只在「没拖动」时调这里）
      tap: function () {
        var i = downIdx;
        downIdx = -1;
        if (i < 0) return false;
        if (!ctx.pickPreset) return false;
        ctx.pickPreset(i, opt.slots[i] || null, function (name) {
          if (name === null) delete opt.slots[i];
          else opt.slots[i] = name;
          ctx.saveLayout();
          paint();
        });
        return true;
      },
      update: function (state) {
        last = state;
        if (state && state.preset && idx && idx.cur !== state.preset) idx.cur = state.preset;
        paint();
      },
    };
  }

  /* ---------------- 注册表 ---------------- */

  // 两种规格制度：
  //   sizes  —— 固定规格，只能从中挑一个
  //   free   —— 自由规格，在 min~max 之间任意宽高（只有动作条用）
  /* ---------------- 模块注册表 ----------------

     元数据全部由后端下发（welcome.registry）：有哪些模块、叫什么、
     支持哪些规格、默认参数是什么。前端只保留「怎么画」——mount 是
     canvas 绘制代码，传不过来；sizesFor 是依赖 opts 的派生逻辑，也留本地。

     后端没连上时 REGISTRY 是空的，托盘就是空的。这是有意的：
     模块清单只能有一个来源，前端再留一份副本迟早和后端对不上。 */

  var MOUNTS = {
    actions: actionsModule,
    hand: handModule,
    knob: knobModule,
    slider: sliderModule,
    colorwheel: colorModule,
    colorbars: colorBarsModule,
    layerstrip: layerStripModule,
    layerpanel: layerPanelModule,
    palette: paletteModule,
    brushboard: brushBoardModule,
    toolkit: function (box, ctx, item) { return KB.mountToolkit ? KB.mountToolkit(box, ctx, item) : { update: function () {}, destroy: function () {} }; },
  };

  var DERIVED = {
    colorbars: {
      // 4 条（CMYK）必须两格高，1 格高塞不下四条可拖的轨道
      sizesFor: function (item) {
        var opt = (item && item.opts) || {};
        var n = KB.csChans ? KB.csChans(opt.model || 'RGBA').length : 3;
        return n >= 4
          ? [[2, 2], [3, 2], [4, 2]]
          : [[2, 1], [3, 1], [4, 1]];
      },
    },
    toolkit: {
      sizesFor: function () {
        var mode = (KB.board && KB.board.mode) || 'phoneP';
        var m = KB.MODES && KB.MODES[mode];
        var isTablet = m ? m.device === 'tablet' : (mode === 'tabletL' || mode === 'tabletP');
        var ts = KB.toolkitSizes || {};
        var src;
        if (isTablet) src = ts.tablet;
        else if (mode === 'phoneL') src = ts.phoneL || ts.phone || [[4, 4], [4, 3], [5, 3], [6, 3]];
        else src = ts.phoneP || ts.phone || [[4, 4], [3, 4], [4, 3], [3, 3]];
        if (!src || !src.length) src = [[4, 4], [4, 3]];
        var out = [];
        for (var i = 0; i < src.length; i++) out.push([src[i][0], src[i][1]]);
        return out;
      },
    },
  };

  // five.js 在 modules.js 之后加载，把自己的 mount 补进 KB.MOUNTS；applyRegistry
  // 读的是同一个 MOUNTS 对象，所以 welcome 里带 "five" 就会自动出现在托盘里。
  var FIVE_MAKE = {
    page: 'color', shape: 'square', model: 'hsv',
    pal: '*hist', palMode: 'hist',
    quant: { model: 'HSV', depth: 'U8', link: false, pct: false, auto: true },
    sizePresets: [2, 5, 10, 20, 50, 100, 200, 500, 1000],
    opPresets: [10, 20, 40, 50, 65, 75, 85, 95, 100],
    slots: [],
  };

  var TOOLKIT_MAKE = {
    labels: false, cols: 3, groupLabels: false, groupFilter: 'all', compact: false,
  };

  var REGISTRY = {};

  /* 把后端下发的清单装进 REGISTRY。
     前端不认识的 type 直接丢掉（后端加了新模块但页面还是旧缓存的情况），
     后端没给的 type 也就不会出现在托盘里。 */
  function applyRegistry(list) {
    if (!list || !list.length) return false;
    var next = {};
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || !m.type || !MOUNTS[m.type]) continue;
      var def = { label: m.label || m.type, mount: MOUNTS[m.type] };
      if (m.free) {
        def.free = { min: m.free.min || [1, 1], max: m.free.max || [4, 4] };
        def.defaultSize = m.defaultSize || def.free.min;
      } else {
        def.sizes = (m.sizes && m.sizes.length) ? m.sizes : [[1, 1]];
        def.defaultSize = m.defaultSize || def.sizes[0];
      }
      if (m.make !== undefined) {
        // 每次给一份新的：模块的 opts 是会被就地改的，共享一份会串味。
        // 必须用 IIFE 把 proto 关进去——var 在循环里是函数作用域，
        // 七个 make 会全都指向最后一个模块的默认值
        def.make = (function (proto) {
          return function () { return JSON.parse(JSON.stringify(proto)); };
        })(m.make);
      }
      var d = DERIVED[m.type];
      if (d) for (var k in d) if (d.hasOwnProperty(k)) def[k] = d[k];
      next[m.type] = def;
    }
    // 图层板是前端自己带的：后端清单里没有它（旧插件还没热更）也要能画出来，
    // 否则默认平板布局右侧会空出 4×7 一大块。后端给了就以后端为准。
    if (!next.layerpanel && MOUNTS.layerpanel) {
      next.layerpanel = {
        label: '图层面板', mount: MOUNTS.layerpanel,
        sizes: [[4, 7], [4, 6], [4, 5], [3, 7], [3, 6], [3, 5], [2, 6], [2, 5]],
        defaultSize: [4, 7],
      };
    }
    // 五合一同理：旧后端没下发时也用前端这份兜底，重开面板就能拖出来
    if (!next.five && MOUNTS.five) {
      next.five = {
        label: '五合一', mount: MOUNTS.five,
        sizes: [[4, 4]], defaultSize: [4, 4],
        make: (function (proto) {
          return function () { return JSON.parse(JSON.stringify(proto)); };
        })(FIVE_MAKE),
      };
    }
    if (!next.toolkit && MOUNTS.toolkit) {
      next.toolkit = {
        label: '工具箱+选项', mount: MOUNTS.toolkit,
        sizes: [[4, 4], [4, 3]], defaultSize: [4, 4],
        sizesFor: DERIVED.toolkit.sizesFor,
        make: (function (proto) {
          return function () { return JSON.parse(JSON.stringify(proto)); };
        })(TOOLKIT_MAKE),
      };
    }
    if (next.toolkit) {
      if (!next.toolkit.sizes || !next.toolkit.sizes.length) next.toolkit.sizes = [[4, 4], [4, 3]];
      if (!next.toolkit.sizesFor) next.toolkit.sizesFor = DERIVED.toolkit.sizesFor;
    }
    if (!Object.keys(next).length) return false;
    REGISTRY = next;
    KB.REGISTRY = next;
    return true;
  }
  // 四套「开发者推荐」布局：手机竖屏 4×8、手机横屏 8×4、平板横屏 12×7、平板竖屏 7×12。
  // 四套都刚好铺满自己的网格，高频动作放拇指顺手的一侧。
  var DEFAULT_LAYOUT = {
    v: 4, cols: 4, rows: 8,
    items: [
      { id: 'a1', type: 'actions', x: 0, y: 0, w: 2, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'edit_undo', label: '撤销' },
          { kind: 'krita', id: 'edit_redo', label: '重做' },
          { kind: 'app', id: 'layers', label: '图层' },
          { kind: 'app', id: 'focus', label: '专注' },
        ] } },
      { id: 's1', type: 'slider', x: 2, y: 0, w: 2, h: 1,
        opts: { bind: 'brush.flow', label: '流量', unit: '%' } },
      { id: 'k1', type: 'knob', x: 0, y: 1, w: 2, h: 2,
        opts: { bind: 'brush.size', label: '大小', scale: 'log', defaultValue: 24 } },
      { id: 'k2', type: 'knob', x: 2, y: 1, w: 2, h: 2,
        opts: { bind: 'brush.opacity', label: '不透明度', unit: '%', defaultValue: 100 } },
      { id: 'b1', type: 'brushboard', x: 0, y: 3, w: 1, h: 1, opts: { slots: [] } },
      { id: 'c1', type: 'colorwheel', x: 1, y: 3, w: 3, h: 3, opts: {} },
      { id: 'p1', type: 'palette', x: 0, y: 4, w: 1, h: 2, opts: { pal: '*hist' } },
      { id: 'h1', type: 'hand', x: 0, y: 6, w: 1, h: 1, opts: { sens: 2, sens2: true } },
      { id: 'cb1', type: 'colorbars', x: 1, y: 6, w: 3, h: 1,
        opts: { model: 'HSV', depth: 'U8', link: false, pct: false } },
      { id: 'a2', type: 'actions', x: 0, y: 7, w: 2, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'view_zoom_in', label: '放大' },
          { kind: 'krita', id: 'view_zoom_out', label: '缩小' },
          { kind: 'app', id: 'layers', label: '图层' },
          { kind: 'app', id: 'focus', label: '专注' },
        ] } },
      { id: 'l1', type: 'layerstrip', x: 2, y: 7, w: 2, h: 1, opts: {} },
    ],
  };

  /* 平板横屏 12×7 的「开发者推荐」布局 —— 作者自己在用的那一套，84 格一格不剩。
     左边 8×7 是手的地盘，右边 4×7（28 格）整块留给常驻图层板：
     图层树、混合模式、不透明度一直摊在面板上，不用点开抽屉。

     0–3 列：4×4 色轮，下面是 4×1 量化色条；再往下 2×3 笔刷板 + 2×1 抓手；
             最底一行 4×1 撤销/重做/放大/缩小。
     4–5 列：两个 2×2 旋钮上下叠（大小、不透明度），底下一格 2×1 的
             HSV 调整动作条 —— 贴着笔刷板上沿，拇指够得着。
     6–7 列：顶部两根 1×2 竖滑条（流量、画布旋转），
             下面 2×1 保存/导出动作条，再往下 2×4 竖色板一直到最低行。

     和上一版比：拆掉了三份重复的动作条和一整块 4×4 的大动作盘，
     腾出来的格子给了笔刷板、竖色板和竖向滑块；旋钮从横排改成竖排，
     手指落在 4–5 列这一竖条上，来回拧两个参数不用横移。 */
  var TABLET_LAYOUT = {
    v: 4, cols: 12, rows: 7,
    items: [
      { id: 'tw1', type: 'colorwheel', x: 0, y: 0, w: 4, h: 4, opts: {} },
      { id: 'tk1', type: 'knob', x: 4, y: 0, w: 2, h: 2,
        opts: { bind: 'brush.size', label: '大小', scale: 'log', defaultValue: 24,
          dbl: { kind: 'app', id: 'eraser', label: '橡皮擦' } } },
      { id: 'tk2', type: 'knob', x: 4, y: 2, w: 2, h: 2,
        opts: { bind: 'brush.opacity', label: '不透明度', unit: '%', defaultValue: 100,
          dbl: { kind: 'app', id: 'eraser', label: '橡皮擦' } } },
      // 1 格宽 2 格高：竖着推，比横条省地方，也不容易被手掌误蹭
      { id: 'ts1', type: 'slider', x: 6, y: 0, w: 1, h: 2,
        opts: { bind: 'brush.flow', label: '流量', unit: '%' } },
      { id: 'ts2', type: 'slider', x: 7, y: 0, w: 1, h: 2,
        opts: { bind: 'canvas.rotation', label: '画布旋转' } },
      // 4 个键塞进 2×1：按键 1×1，格子只装得下两个（宽 2 × 高 1）。
      // 多填的键不会显示，所以预设里只留真正画得出来的两个。
      { id: 'ta4', type: 'actions', x: 6, y: 2, w: 2, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'file_save', label: '保存' },
          { kind: 'krita', id: 'file_export_file', label: '导出(X)...' },
        ], cell: [1, 1] } },
      { id: 'tcb1', type: 'colorbars', x: 0, y: 4, w: 4, h: 1,
        opts: { model: 'HSV', depth: 'U8', link: false, pct: false } },
      { id: 'tb1', type: 'brushboard', x: 4, y: 4, w: 2, h: 3, opts: { slots: [] } },
      // 2 格宽 4 格高：色板竖着排，跟左边的笔刷板、右边的图层板同高
      { id: 'tp1', type: 'palette', x: 6, y: 3, w: 2, h: 4, opts: { pal: 'default' } },
      { id: 'th1', type: 'hand', x: 0, y: 5, w: 2, h: 1, opts: { sens: 2, sens2: true } },
      // 按键 2×1 铺满整块 2×1，所以只放得下一个键（就是 HSV 调整）
      { id: 'ta3', type: 'actions', x: 2, y: 5, w: 2, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'krita_filter_hsvadjustment', label: 'HSV 调整...' },
        ], cell: [2, 1] } },
      { id: 'ta2', type: 'actions', x: 0, y: 6, w: 4, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'edit_undo', label: '撤销' },
          { kind: 'krita', id: 'edit_redo', label: '重做' },
          { kind: 'krita', id: 'view_zoom_in', label: '放大' },
          { kind: 'krita', id: 'view_zoom_out', label: '缩小' },
        ] } },
      { id: 'tlp1', type: 'layerpanel', x: 8, y: 0, w: 4, h: 7, opts: {} },
    ],
  };

  /* 手机横屏 8×4 的「开发者推荐」布局 —— 32 格铺满。
     手机竖屏那套的模块原样带过来，按横向的 4 行重排：
     左上是 3×3 色轮，下面 3×1 色条；中间两列上下叠两个大旋钮；
     右上是 1×2 历史色板和两条 2×1 动作条，右下是流量、笔刷板、图层条和抓手。 */
  var PHONE_LAND_LAYOUT = {
    v: 4, cols: 8, rows: 4,
    items: [
      { id: 'a1', type: 'actions', x: 6, y: 0, w: 2, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'edit_undo', label: '撤销' },
          { kind: 'krita', id: 'edit_redo', label: '重做' },
        ], cell: [1, 1] } },
      { id: 's1', type: 'slider', x: 5, y: 2, w: 2, h: 1,
        opts: { bind: 'brush.flow', label: '流量', unit: '%' } },
      { id: 'k1', type: 'knob', x: 3, y: 0, w: 2, h: 2,
        opts: { bind: 'brush.size', label: '大小', scale: 'log', defaultValue: 24 } },
      { id: 'k2', type: 'knob', x: 3, y: 2, w: 2, h: 2,
        opts: { bind: 'brush.opacity', label: '不透明度', unit: '%', defaultValue: 100 } },
      { id: 'b1', type: 'brushboard', x: 7, y: 2, w: 1, h: 1, opts: { slots: [] } },
      { id: 'c1', type: 'colorwheel', x: 0, y: 0, w: 3, h: 3, opts: {} },
      { id: 'p1', type: 'palette', x: 5, y: 0, w: 1, h: 2, opts: { pal: '*hist' } },
      { id: 'h1', type: 'hand', x: 7, y: 3, w: 1, h: 1, opts: { sens: 2, sens2: true } },
      { id: 'cb1', type: 'colorbars', x: 0, y: 3, w: 3, h: 1,
        opts: { model: 'HSV', depth: 'U8', link: false, pct: false } },
      { id: 'a2', type: 'actions', x: 6, y: 1, w: 2, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'view_zoom_in', label: '放大' },
          { kind: 'krita', id: 'view_zoom_out', label: '缩小' },
        ], cell: [1, 1] } },
      { id: 'l1', type: 'layerstrip', x: 5, y: 3, w: 2, h: 1, opts: {} },
    ],
  };

  /* 平板竖屏 7×12 的「开发者推荐」布局 —— 84 格铺满。
     从平板横屏那套改过来：左上 4×4 色轮，右边 3×4 竖色板；
     色轮下面并排两个 2×2 旋钮，右侧 3×7 常驻图层板；
     左半区往下依次是 4×1 色条、保存/导出 + HSV 调整两条动作、
     1 宽竖滑条（流量/画布旋转）夹着 3×3 笔刷板，
     最底一行是 2×1 抓手 + 4×1 撤销/重做/放大/缩小。 */
  var TABLET_PORTRAIT_LAYOUT = {
    v: 4, cols: 7, rows: 12,
    items: [
      { id: 'tw1', type: 'colorwheel', x: 0, y: 0, w: 4, h: 4, opts: {} },
      { id: 'tp1', type: 'palette', x: 4, y: 0, w: 3, h: 4, opts: { pal: 'default' } },
      { id: 'tk1', type: 'knob', x: 0, y: 4, w: 2, h: 2,
        opts: { bind: 'brush.size', label: '大小', scale: 'log', defaultValue: 24,
          dbl: { kind: 'app', id: 'eraser', label: '橡皮擦' } } },
      { id: 'tk2', type: 'knob', x: 2, y: 4, w: 2, h: 2,
        opts: { bind: 'brush.opacity', label: '不透明度', unit: '%', defaultValue: 100,
          dbl: { kind: 'app', id: 'eraser', label: '橡皮擦' } } },
      { id: 'tlp1', type: 'layerpanel', x: 4, y: 4, w: 3, h: 7, opts: {} },
      { id: 'tcb1', type: 'colorbars', x: 0, y: 6, w: 4, h: 1,
        opts: { model: 'HSV', depth: 'U8', link: false, pct: false } },
      { id: 'ta4', type: 'actions', x: 0, y: 7, w: 2, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'file_save', label: '保存' },
          { kind: 'krita', id: 'file_export_file', label: '导出(X)...' },
        ], cell: [1, 1] } },
      { id: 'ta3', type: 'actions', x: 2, y: 7, w: 2, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'krita_filter_hsvadjustment', label: 'HSV 调整...' },
        ], cell: [2, 1] } },
      { id: 'ts1', type: 'slider', x: 0, y: 8, w: 1, h: 2,
        opts: { bind: 'brush.flow', label: '流量', unit: '%' } },
      { id: 'tb1', type: 'brushboard', x: 1, y: 8, w: 3, h: 3, opts: { slots: [] } },
      { id: 'ts2', type: 'slider', x: 0, y: 10, w: 1, h: 2,
        opts: { bind: 'canvas.rotation', label: '画布旋转' } },
      { id: 'th1', type: 'hand', x: 1, y: 11, w: 2, h: 1, opts: { sens: 2, sens2: true } },
      { id: 'ta2', type: 'actions', x: 3, y: 11, w: 4, h: 1,
        opts: { items: [
          { kind: 'krita', id: 'edit_undo', label: '撤销' },
          { kind: 'krita', id: 'edit_redo', label: '重做' },
          { kind: 'krita', id: 'view_zoom_in', label: '放大' },
          { kind: 'krita', id: 'view_zoom_out', label: '缩小' },
        ] } },
    ],
  };

  /* ---------------- 内置预设「开发者推荐-套件面板」（0.1.0 新增） ----------------
     按开发者自己手机与平板四个方向的实机排布定稿（五合一 + 工具箱+选项为主角）：
       phoneP  4×8 ：五合一(圆形色彩页) 4×4 + 工具箱 4×3 + 抓手 2×1 + pixelart-32 色板 2×1
       phoneL  8×4 ：五合一(大小页数字格) 4×4 + 工具箱 4×3 + 抓手 2×1 + pixelart-32 色板 2×1
       tabletL 12×7：五合一(大小页) 4×4；左下 pixelart-32 2×3 + HSV调整 2×1 + 撤销重做 2×1 +
                     画布旋转滑条 2×1；中间工具箱 4×7；右侧图层面板 4×7
       tabletP 7×12：五合一(圆形色彩页) 4×4 + pixelart-32 色板 3×4；工具箱 4×5 + 图层面板 3×7；
                     画布旋转 1×2 + HSV调整 2×1 + 保存导出 2×1 + 流量 1×2；底部动作条 4×1 + 抓手 3×1
     老的内置「开发者推荐」不动，这套是额外新增的一份。 */
  var FIVE_COLOR_OPTS = {
    page: 'color', shape: 'circle', model: 'hsv',
    pal: '*hist', palMode: 'hist',
    quant: { model: 'HSV', depth: 'U8', link: false, pct: false, auto: true },
    sizePresets: [2, 5, 10, 20, 50, 100, 200, 500, 1000],
    opPresets: [10, 20, 40, 50, 65, 75, 85, 95, 100],
    slots: ['b) Basic-1 压感', 'b) Airbrush Soft', 'a) Eraser Circle', 'c) Pencil-2', 'd) Ink-1 Precision'],
  };
  var FIVE_SIZE_OPTS = {
    page: 'size', shape: 'square', model: 'hsv',
    pal: '*hist', palMode: 'hist',
    quant: { model: 'HSV', depth: 'U8', link: false, pct: false, auto: true },
    sizePresets: [2, 5, 10, 20, 50, 100, 200, 500, 1000],
    opPresets: [10, 20, 40, 50, 65, 75, 85, 95, 100],
    slots: [],
  };
  var TK_SUITE_OPTS = { labels: false, cols: 3, groupLabels: false, compact: false, groupFilter: 'all' };
  var HSV_ACT = [{ kind: 'krita', id: 'krita_filter_hsvadjustment', label: 'HSV 调整...' }];
  var UNDO_REDO_ACT = [
    { kind: 'krita', id: 'edit_undo', label: '撤销' },
    { kind: 'krita', id: 'edit_redo', label: '重做' },
  ];
  var SAVE_EXP_ACT = [
    { kind: 'krita', id: 'file_save', label: '保存' },
    { kind: 'krita', id: 'file_export_file', label: '导出(X)...' },
  ];
  var ZOOM_ACTS = [
    { kind: 'krita', id: 'edit_undo', label: '撤销' },
    { kind: 'krita', id: 'edit_redo', label: '重做' },
    { kind: 'krita', id: 'view_zoom_in', label: '放大' },
    { kind: 'krita', id: 'view_zoom_out', label: '缩小' },
  ];
  function cp(o) { return JSON.parse(JSON.stringify(o)); }

  KB.SUITE_LAYOUTS = {
    phoneP: {
      cols: 4, rows: 8,
      items: [
        { id: 'suf', type: 'five', x: 0, y: 0, w: 4, h: 4, opts: cp(FIVE_COLOR_OPTS) },
        { id: 'sut', type: 'toolkit', x: 0, y: 4, w: 4, h: 3, opts: cp(TK_SUITE_OPTS) },
        { id: 'suh', type: 'hand', x: 0, y: 7, w: 2, h: 1, opts: { sens: 2, sens2: true } },
        { id: 'sup', type: 'palette', x: 2, y: 7, w: 2, h: 1, opts: { pal: 'pixelart-32' } },
      ],
    },
    phoneL: {
      cols: 8, rows: 4,
      items: [
        { id: 'suf', type: 'five', x: 0, y: 0, w: 4, h: 4, opts: cp(FIVE_SIZE_OPTS) },
        { id: 'sut', type: 'toolkit', x: 4, y: 0, w: 4, h: 3, opts: cp(TK_SUITE_OPTS) },
        { id: 'suh', type: 'hand', x: 4, y: 3, w: 2, h: 1, opts: { sens: 2, sens2: true } },
        { id: 'sup', type: 'palette', x: 6, y: 3, w: 2, h: 1, opts: { pal: 'pixelart-32' } },
      ],
    },
    tabletL: {
      cols: 12, rows: 7,
      items: [
        { id: 'suf', type: 'five', x: 0, y: 0, w: 4, h: 4, opts: cp(FIVE_SIZE_OPTS) },
        { id: 'sup', type: 'palette', x: 0, y: 4, w: 2, h: 3, opts: { pal: 'pixelart-32' } },
        { id: 'sua1', type: 'actions', x: 2, y: 4, w: 2, h: 1, opts: { items: cp(HSV_ACT), cell: [2, 1] } },
        { id: 'sua2', type: 'actions', x: 2, y: 5, w: 2, h: 1, opts: { items: cp(UNDO_REDO_ACT), cell: [1, 1] } },
        { id: 'sus1', type: 'slider', x: 2, y: 6, w: 2, h: 1, opts: { bind: 'canvas.rotation', label: '画布旋转', unit: '°' } },
        { id: 'sut', type: 'toolkit', x: 4, y: 0, w: 4, h: 7, opts: cp(TK_SUITE_OPTS) },
        { id: 'sulp', type: 'layerpanel', x: 8, y: 0, w: 4, h: 7, opts: {} },
      ],
    },
    tabletP: {
      cols: 7, rows: 12,
      items: [
        { id: 'suf', type: 'five', x: 0, y: 0, w: 4, h: 4, opts: cp(FIVE_COLOR_OPTS) },
        { id: 'sup', type: 'palette', x: 4, y: 0, w: 3, h: 4, opts: { pal: 'pixelart-32' } },
        { id: 'sut', type: 'toolkit', x: 0, y: 4, w: 4, h: 5, opts: cp(TK_SUITE_OPTS) },
        { id: 'sulp', type: 'layerpanel', x: 4, y: 4, w: 3, h: 7, opts: {} },
        { id: 'sus1', type: 'slider', x: 0, y: 9, w: 1, h: 2, opts: { bind: 'canvas.rotation', label: '画布旋转', unit: '°' } },
        { id: 'sua1', type: 'actions', x: 1, y: 9, w: 2, h: 1, opts: { items: cp(HSV_ACT), cell: [2, 1] } },
        { id: 'sua2', type: 'actions', x: 1, y: 10, w: 2, h: 1, opts: { items: cp(SAVE_EXP_ACT), cell: [1, 1] } },
        { id: 'sus2', type: 'slider', x: 3, y: 9, w: 1, h: 2, opts: { bind: 'brush.flow', label: '流量', unit: '%' } },
        { id: 'sua3', type: 'actions', x: 0, y: 11, w: 4, h: 1, opts: { items: cp(ZOOM_ACTS), cell: [1, 1] } },
        { id: 'suh', type: 'hand', x: 4, y: 11, w: 3, h: 1, opts: { sens: 2, sens2: true } },
      ],
    },
  };

  window.KB = window.KB || {};
  KB.H = h;
  KB.REGISTRY = REGISTRY;
  KB.MOUNTS = MOUNTS;
  KB.applyRegistry = applyRegistry;
  KB.DEFAULT_LAYOUT = DEFAULT_LAYOUT;
  KB.DEFAULT_LAYOUTS = {
    phoneP: DEFAULT_LAYOUT,
    phoneL: PHONE_LAND_LAYOUT,
    tabletL: TABLET_LAYOUT,
    tabletP: TABLET_PORTRAIT_LAYOUT,
  };
  KB.PARAMS = FALLBACK_PARAMS;
  KB.pidOf = pidOf;
  KB.findDef = findDef;
  KB.actionCell = actionCell;
})();
