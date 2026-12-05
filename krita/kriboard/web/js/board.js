/* 模块基：固定 4 列 × 8 行的刚性网格。
   每个格子（模块基）在空着的时候显示虚线框 + 加号，模块只能占据完整格子，
   尺寸由模块自己的规格决定，不能自由拉伸；界面不可滚动。 */

(function () {
  'use strict';

  var GAP = 6;
  var COLS = 4;
  var ROWS = 8;
  var KEY = 'kriboard.layout.v2';
  var LEGACY_KEY = 'kriboard.layout.v1';

  function overlap(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }

  function uid() {
    return 'm' + Date.now().toString(36) + Math.floor(Math.random() * 999).toString(36);
  }

  function clone(o) {
    return JSON.parse(JSON.stringify(o));
  }

  function Board(root, ctx) {
    this.root = root;
    this.ctx = ctx;
    this.layout = null;
    this.cell = 60;
    this.editing = false;
    this.mounts = new Map();
    this.slots = [];
    this._drag = null;
    this._bind();
    window.addEventListener('resize', this.relayout.bind(this));
    window.addEventListener('orientationchange', this.relayout.bind(this));
  }

  /* ---------------- 载入 / 保存 ---------------- */

  Board.prototype.load = function () {
    // 模块清单是后端下发的，welcome 之前 REGISTRY 是空的。
    // 这时候读布局会把每个模块都当成「已下线」丢掉，一屏空白，
    // 还会把空盘 push 到电脑上覆盖存档 —— 等清单到了再load。
    if (!KB.REGISTRY || !Object.keys(KB.REGISTRY).length) return false;

    var data = null;
    try {
      data = JSON.parse(localStorage.getItem(KEY) || 'null');
    } catch (e) { data = null; }
    if (!data) data = this._migrate();
    var kept = this._sanitize(data);
    this.layout = kept || clone(KB.DEFAULT_LAYOUT);
    // _sanitize 只留结构，at 得自己带回来 —— 否则跟远端比新旧时永远是 0
    if (kept && data && data.at) this.layout.at = data.at;
    this.render();
    this._syncRemote();
    return true;
  };

  // v1 的布局里有色板（已下线）、有自由拉伸出来的尺寸，尽量救回来
  Board.prototype._migrate = function () {
    var old = null;
    try { old = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null'); } catch (e) { return null; }
    if (!old || !Array.isArray(old.items)) return null;
    var self = this;
    var items = [];
    old.items.forEach(function (it) {
      if (!it || !KB.REGISTRY[it.type]) return;   // 色板等已下线的模块在这里丢掉
      var size = self._closestSize(KB.REGISTRY[it.type], it.w | 0, it.h | 0, it);
      items.push({
        id: it.id || uid(), type: it.type,
        x: it.x | 0, y: it.y | 0, w: size[0], h: size[1],
        opts: it.opts || {},
      });
    });
    return { v: 2, cols: COLS, rows: ROWS, items: items };
  };

  Board.prototype._sizesOf = function (def, item) {
    // 有的模块合法规格跟自身设置有关（量化拾色器：4 个通道必须两格高）
    if (def.sizesFor) {
      try {
        var list = def.sizesFor(item);
        if (list && list.length) return list;
      } catch (e) { /* 回落到底表 */ }
    }
    return def.sizes || [[1, 1]];
  };

  Board.prototype._closestSize = function (def, w, h, item) {
    // 自由规格：在 min~max 之间取整（动作条 1×1 ~ 4×4）
    if (def.free) {
      var mn = def.free.min || [1, 1];
      var mx = def.free.max || [COLS, ROWS];
      return [
        Math.max(mn[0], Math.min(mx[0], (w | 0) || mn[0], COLS)),
        Math.max(mn[1], Math.min(mx[1], (h | 0) || mn[1], ROWS)),
      ];
    }
    var sizes = this._sizesOf(def, item);
    for (var i = 0; i < sizes.length; i++) {
      if (sizes[i][0] === w && sizes[i][1] === h) return sizes[i];
    }
    var best = sizes[0], score = 1e9;
    for (var j = 0; j < sizes.length; j++) {
      var d = Math.abs(sizes[j][0] - w) + Math.abs(sizes[j][1] - h);
      if (d < score) { score = d; best = sizes[j]; }
    }
    return best;
  };

  Board.prototype._sanitize = function (data) {
    if (!data || !Array.isArray(data.items)) return null;
    var self = this;
    var out = [];
    data.items.forEach(function (it) {
      var def = it && KB.REGISTRY[it.type];
      if (!def) return;
      var size = self._closestSize(def, it.w | 0, it.h | 0, it);
      var w = Math.min(size[0], COLS);
      var h = Math.min(size[1], ROWS);
      var item = {
        id: it.id || uid(), type: it.type,
        x: Math.max(0, Math.min(COLS - w, it.x | 0)),
        y: Math.max(0, Math.min(ROWS - h, it.y | 0)),
        w: w, h: h, opts: it.opts || {},
      };
      // 原位置被占了就顺延到第一个空位，实在没地方就丢掉
      if (!self._freeIn(item, out)) {
        var spot = self._firstFree(w, h, out);
        if (!spot) return;
        item.x = spot.x; item.y = spot.y;
      }
      out.push(item);
    });
    return { v: 2, cols: COLS, rows: ROWS, items: out };
  };

  Board.prototype.save = function () {
    // at 是「最后改动时间」：换浏览器/端口/IP 后重新打开，用它和 PC 上的存档比新旧
    this.layout.at = Date.now();
    this._touched = this.layout.at;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.layout));
    } catch (e) { /* 隐私模式可能写不进去 */ }
    this._pushRemote();
  };

  // 存档同时写到 Krita 那边（~/.kriboard/layout.json），
  // 手机浏览器换 origin（端口漂移、IP 变了、清了缓存）时本地存储会空，靠它把布局捞回来。
  Board.prototype._pushRemote = function () {
    var self = this;
    clearTimeout(this._rt);
    this._rt = setTimeout(function () {
      try {
        fetch('layout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(self.layout),
        }).catch(function () { /* 服务没起也不影响本地 */ });
      } catch (e) { /* 忽略 */ }
    }, 400);
  };

  // 打开时和 PC 上的存档对一次：谁新听谁的。
  // 本地有、远端空 -> 把本地推上去（43 之前的老布局就是这样第一次落盘的）；
  // 远端新 -> 拉下来覆盖本地；本地新 -> 反过来推。
  Board.prototype._syncRemote = function () {
    var self = this;
    var hasLocal = false;
    try { hasLocal = !!localStorage.getItem(KEY); } catch (e) { /* 忽略 */ }
    var localAt = (this.layout && this.layout.at) || 0;
    try {
      fetch('layout', { cache: 'no-store' }).then(function (r) {
        return r.ok ? r.json() : null;
      }).then(function (d) {
        var items = d && Array.isArray(d.items) ? d.items : null;
        var remoteAt = (d && d.at) || 0;
        if (!items || !items.length) {
          // PC 上还没有存档：把手机上这套送上去，之后换端口/IP 都能捞回来
          if (hasLocal) {
            self.layout.at = Date.now();
            self._touched = self.layout.at;
            try { localStorage.setItem(KEY, JSON.stringify(self.layout)); } catch (e) { /* 忽略 */ }
            self._pushRemote();
          }
          return;
        }
        // 用户已经开始动手了就别拿旧存档盖他
        if (self._touched) return;
        if (remoteAt > localAt) {
          var s = self._sanitize(d);
          if (!s) return;
          s.at = remoteAt;
          self.layout = s;
          try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* 忽略 */ }
          self.render();
        } else if (hasLocal && localAt > remoteAt) {
          self.layout.at = Date.now();
          self._touched = self.layout.at;
          try { localStorage.setItem(KEY, JSON.stringify(self.layout)); } catch (e) { /* 忽略 */ }
          self._pushRemote();
        }
      }).catch(function () { /* 忽略 */ });
    } catch (e) { /* 忽略 */ }
  };

  Board.prototype.reset = function () {
    this.layout = clone(KB.DEFAULT_LAYOUT);
    this.save();
    this.render();
  };

  /* ---------------- 尺寸计算：4×8 固定，装不下就纵向滚动 ---------------- */

  /* 触控格的最小边长。低于这个值，旋钮/色轮里手指根本落不准，
     而且 4×8 硬塞进横屏会得到 26px 的格子，点什么都点不中。
     装不下时不再继续缩，交给 #board 纵向滚动（见 app.css）。 */
  var MIN_CELL = 40;

  Board.prototype.measure = function () {
    var host = this.root.parentElement;
    var cs = window.getComputedStyle(host);
    var padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    var padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    var w = (host.clientWidth || 320) - padX;
    var h = (host.clientHeight || 400) - padY;
    var cellW = Math.floor((w - GAP * (COLS - 1)) / COLS);
    var cellH = Math.floor((h - GAP * (ROWS - 1)) / ROWS);
    // 宽高两边都得装得下，取小的那个；这是唯一决定格子大小的地方
    this.cell = Math.max(MIN_CELL, Math.min(cellW, cellH));
    this.root.style.width = (this.cell * COLS + GAP * (COLS - 1)) + 'px';
    this.root.style.height = (this.cell * ROWS + GAP * (ROWS - 1)) + 'px';
    // 小屏的滑柄：22px 的金属柄塞进 46px 高的滑块模块会顶穿底边。
    // 63px 以上保持原设计 22px，往下按比例收到 14px 下限。
    this.root.style.setProperty('--kdot',
      Math.min(22, Math.max(14, Math.round(this.cell * 0.35))) + 'px');
    // 格子尺寸也给 CSS：旋钮里的数值字号要跟着格子收，不然 40px 格子
    // 里 20px 的「24px」会压在刻度环上（横屏尤其明显）
    this.root.style.setProperty('--cell', this.cell + 'px');
  };

  Board.prototype._step = function () {
    return this.cell + GAP;
  };

  Board.prototype.place = function (el, item) {
    var s = this._step();
    el.style.left = (item.x * s) + 'px';
    el.style.top = (item.y * s) + 'px';
    el.style.width = (item.w * s - GAP) + 'px';
    el.style.height = (item.h * s - GAP) + 'px';
    // 贴着屏幕右边/下边时把手要内收，不然跑到可视区外面，根本按不到
    el.classList.toggle('edge-r', item.x + item.w >= COLS);
    el.classList.toggle('edge-b', item.y + item.h >= ROWS);
  };

  Board.prototype.relayout = function () {
    var self = this;
    this.measure();
    // 模块清单还没到（load 还没跑过）时 layout 是 null。窗口尺寸变化、屏幕旋转、
    // 进编辑态的下一帧都会走到这里，不挡一下就是一个 TypeError —— 实测把整个
    // 交互打断（自检里抓到的唯一一条异常就是它）。
    if (!this.layout) return;
    this.layout.items.forEach(function (it) {
      var m = self.mounts.get(it.id);
      if (m) self.place(m.el, it);
    });
    this.slots.forEach(function (s) { self.place(s.el, s); });
  };

  /* ---------------- 渲染 ---------------- */

  Board.prototype.render = function () {
    var self = this;
    this.mounts.forEach(function (m) {
      if (m.mod && m.mod.destroy) { try { m.mod.destroy(); } catch (e) {} }
    });
    this.mounts.clear();
    this.slots = [];
    this.root.innerHTML = '';
    this.measure();
    this._renderSlots();
    this.layout.items.forEach(function (it) { self.mountItem(it); });
    if (this._lastState) this.update(this._lastState);
    this.select(this.selectedId);   // 重建后把手柄重新挂到选中的那个上
  };

  // 空格就是「模块基」本身：虚线 + 加号，编辑态点亮
  Board.prototype._renderSlots = function () {
    var used = {};
    this.layout.items.forEach(function (it) {
      for (var y = it.y; y < it.y + it.h; y++) {
        for (var x = it.x; x < it.x + it.w; x++) used[x + ',' + y] = 1;
      }
    });
    for (var y = 0; y < ROWS; y++) {
      for (var x = 0; x < COLS; x++) {
        if (used[x + ',' + y]) continue;
        var el = document.createElement('div');
        el.className = 'slot';
        el.innerHTML = '<i>+</i>';
        this.place(el, { x: x, y: y, w: 1, h: 1 });
        var self = this;
        el.addEventListener('click', function (e) {
          e.stopPropagation();
          if (!self.editing) return;
          if (self.ctx.onSlotTap) self.ctx.onSlotTap();
        });
        this.root.appendChild(el);
        this.slots.push({ el: el, x: x, y: y, w: 1, h: 1 });
      }
    }
  };

  Board.prototype.mountItem = function (item) {
    var def = KB.REGISTRY[item.type];
    if (!def) return;
    var self = this;
    var el = document.createElement('div');
    el.className = 'mod mod-' + item.type;
    el.dataset.id = item.id;
    this.place(el, item);

    var mod = null;
    try {
      mod = def.mount(el, this.ctx, item);
    } catch (e) {
      console.error('模块渲染失败', item.type, e);
      el.textContent = def.label;
    }

    // 编辑态的把手：右上角删、右下角拖大小、动作条另给一条抓手。
    // 手柄在做完 mount 之后才插，保证盖在模块内容上面。
    var del = document.createElement('div');
    del.className = 'mod-del';
    del.textContent = '×';
    del.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    del.addEventListener('click', function (e) {
      e.stopPropagation();
      // 删模块是不可逆的，先问一句。ctx.confirm 在 main.js 里，没接上才直接删。
      if (self.ctx.confirm) {
        self.ctx.confirm('删除「' + (def.label || item.type) + '」这个模块？', '删除', function () {
          self.removeItem(item.id);
        });
      } else {
        self.removeItem(item.id);
      }
    });
    el.appendChild(del);

    var rz = document.createElement('div');
    rz.className = 'mod-rz';
    rz.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      self._startResize(item, el, e);
    });
    el.appendChild(rz);

    var sizeTag = document.createElement('div');
    sizeTag.className = 'mod-size';
    sizeTag.textContent = item.w + '×' + item.h;
    el.appendChild(sizeTag);

    // 动作条整块都是按钮，手指没地方按，单独给一条抓手用来拖位置
    if (item.type === 'actions') {
      var grip = document.createElement('div');
      grip.className = 'mod-grip';
      el.appendChild(grip);
    }

    this.root.appendChild(el);
    this.mounts.set(item.id, { el: el, mod: mod, item: item });
    this._wire(el, item);
    if (this._lastState) this.update(this._lastState);
  };

  /* ---------------- 拖边缘改大小 ---------------- */

  Board.prototype._snapSpec = function (item, w, h) {
    var def = KB.REGISTRY[item.type];
    w = Math.max(1, Math.min(COLS - item.x, w));
    h = Math.max(1, Math.min(ROWS - item.y, h));
    if (!def) return [w, h];
    if (def.free) {
      return [
        Math.max(def.free.min[0], Math.min(def.free.max[0], w)),
        Math.max(def.free.min[1], Math.min(def.free.max[1], h)),
      ];
    }
    return this._closestSize(def, w, h, item);   // 固定规格的模块吸附到最近的合法尺寸
  };

  Board.prototype._startResize = function (item, el, e) {
    var self = this;
    if (!this.editing) return;
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    var step = this._step();
    var w0 = item.w, h0 = item.h;
    var sx = e.clientX, sy = e.clientY;
    var nw = w0, nh = h0;
    var tag = el.querySelector('.mod-size');
    var hz = el.querySelector('.mod-rz');
    try { el.setPointerCapture(e.pointerId); } catch (err) {}
    el.classList.add('sel');
    if (hz) hz.classList.add('on');

    function move(ev) {
      var dx = Math.round((ev.clientX - sx) / step);
      var dy = Math.round((ev.clientY - sy) / step);
      var s = self._snapSpec(item, w0 + dx, h0 + dy);
      if (s[0] === nw && s[1] === nh) return;
      nw = s[0]; nh = s[1];
      item.w = nw; item.h = nh;
      self.place(el, item);              // 拖动中只挪框，不重建模块
      el.classList.toggle('bad', !self.canPlace(item.x, item.y, nw, nh, item.id));
      if (tag) tag.textContent = nw + '×' + nh;
    }

    function up() {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      if (hz) hz.classList.remove('on');
      el.classList.remove('bad');   // 失败分支以前只回滚位置，红框会留在屏幕上
      if (!self.canPlace(item.x, item.y, nw, nh, item.id)) {
        item.w = w0; item.h = h0;
        self.place(el, item);
        if (self.ctx.toast) self.ctx.toast('放不下 ' + nw + '×' + nh);
        return;
      }
      if (nw === w0 && nh === h0) return;
      if (KB.buzz) KB.buzz(10);
      self.setSpec(item, nw, nh);
      // setSpec 在「尺寸已经是目标值」时会提前返回，模块内部的网格不会重建
      // （动作条的列数就卡在旧规格上），这里兜一次底
      self.render();
      self.save();
    }

    // 挂在 document 上而不是模块自己身上：setPointerCapture 一旦没生效，
    // 模块收不到 pointermove，表现就是「按下去有反应、怎么拖都不动」
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  };

  /* ---------------- 拖动手势 ---------------- */

  Board.prototype._wire = function (el, item) {
    var self = this;

    el.addEventListener('pointerdown', function (e) {
      if (!self.editing) return;
      if (e.button != null && e.button !== 0) return;
      // 手柄和动作条按钮各有各的活，别被整块拖动抢走
      if (e.target.closest('.mod-del') || e.target.closest('.mod-rz')) return;
      if (e.target.closest('.act')) return;
      // 右下角一块热区：按下去就是改规格，不用先点一下选中，
      // 再去够那个小方块。但笔刷板的格子必须例外——
      // 右下那格「+」正好落在这块里，以前点它永远变成拖尺寸。
      var rb = el.getBoundingClientRect();
      var onCell = e.target.closest ? e.target.closest('.bbs') : null;
      if (!onCell && e.pointerType !== 'mouse' &&
          e.clientX > rb.right - 30 && e.clientY > rb.bottom - 30) {
        self.select(item.id);
        self._startResize(item, el, e);
        return;
      }
      self._drag = {
        id: item.id, el: el,
        sx: e.clientX, sy: e.clientY,
        ox: item.x, oy: item.y,
        moved: 0, ok: true,
        wasSel: self.selectedId === item.id,
      };
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      self.select(item.id);
      e.preventDefault();
    });

    el.addEventListener('pointermove', function (e) {
      var d = self._drag;
      if (!d || d.id !== item.id) return;
      var s = self._step();
      var dx = e.clientX - d.sx;
      var dy = e.clientY - d.sy;
      d.moved = Math.max(d.moved, Math.abs(dx) + Math.abs(dy));
      // 第一次真正动起来的那一帧给一声「拎」，之后不再响
      if (d.moved >= 6 && !d.lifted) {
        d.lifted = true;
        if (window.KB && KB.sfx) KB.sfx.play('drag');
      }
      var nx = Math.max(0, Math.min(COLS - item.w, d.ox + Math.round(dx / s)));
      var ny = Math.max(0, Math.min(ROWS - item.h, d.oy + Math.round(dy / s)));
      item.x = nx;
      item.y = ny;
      self.place(el, item);
      // 目标位置是否可用，用边框颜色实时告诉他
      d.ok = self.canPlace(nx, ny, item.w, item.h, item.id);
      el.classList.toggle('bad', !d.ok);
      e.preventDefault();
    });

    el.addEventListener('pointerup', function (e) {
      var d = self._drag;
      if (!d || d.id !== item.id) return;
      self._drag = null;
      el.classList.remove('bad');
      if (d.moved < 6) {
        // 第一次点只做选中：手柄出来，模块内容先不动
        if (!d.wasSel) return;
        // 模块自己能吃这一下就先给它（笔刷板：点格子开选笔刷的目录）
        // 注意 setPointerCapture 之后 e.target 已经变成 el，模块得自己记按在哪个子格
        var mm = self.mounts.get(item.id);
        if (window.KB && KB.sfx) KB.sfx.play(item.type);
        if (mm && mm.mod && mm.mod.tap && mm.mod.tap()) return;
        if (self.ctx.onModuleTap) self.ctx.onModuleTap(item);
        return;
      }
      if (!d.ok) {
        // 放不下就弹回原位：模块基是刚性的，不允许叠放
        item.x = d.ox;
        item.y = d.oy;
        self.place(el, item);
        if (self.ctx.toast) self.ctx.toast('这里放不下');
        if (window.KB && KB.sfx) KB.sfx.play('error');
        return;
      }
      if (window.KB && KB.sfx) KB.sfx.play('drop');
      self.render();
      self.save();
    });

    el.addEventListener('pointercancel', function () {
      if (self._drag && self._drag.id === item.id) {
        var d = self._drag;
        self._drag = null;
        el.classList.remove('bad');
        item.x = d.ox; item.y = d.oy;
        self.place(el, item);
      }
    });
  };

  /* ---------------- 空位查询 ---------------- */

  Board.prototype._freeIn = function (item, list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === item.id) continue;
      if (overlap(item, list[i])) return false;
    }
    return true;
  };

  Board.prototype.canPlace = function (x, y, w, h, skipId) {
    if (x < 0 || y < 0 || x + w > COLS || y + h > ROWS) return false;
    var probe = { x: x, y: y, w: w, h: h };
    for (var i = 0; i < this.layout.items.length; i++) {
      var it = this.layout.items[i];
      if (it.id === skipId) continue;
      if (overlap(probe, it)) return false;
    }
    return true;
  };

  Board.prototype._firstFree = function (w, h, list) {
    var items = list || this.layout.items;
    for (var y = 0; y <= ROWS - h; y++) {
      for (var x = 0; x <= COLS - w; x++) {
        var probe = { x: x, y: y, w: w, h: h };
        var hit = false;
        for (var i = 0; i < items.length; i++) {
          if (overlap(probe, items[i])) { hit = true; break; }
        }
        if (!hit) return { x: x, y: y };
      }
    }
    return null;
  };

  Board.prototype.firstFree = function (w, h) {
    return this._firstFree(w, h, null);
  };

  /* ---------------- 增删 / 规格 ---------------- */

  Board.prototype.makeItem = function (type, w, h, x, y) {
    var def = KB.REGISTRY[type];
    if (!def) return null;
    var opts = def.make ? def.make() : {};
    var size = this._closestSize(def, w, h, { type: type, opts: opts });
    return {
      id: uid(), type: type, x: x, y: y,
      w: size[0], h: size[1],
      opts: opts,
    };
  };

  Board.prototype.addAt = function (type, w, h, x, y) {
    var item = this.makeItem(type, w, h, x, y);
    if (!item) return null;
    if (!this.canPlace(item.x, item.y, item.w, item.h, null)) return null;
    this.layout.items.push(item);
    this.render();
    this.save();
    return item;
  };

  Board.prototype.addType = function (type, w, h) {
    var def = KB.REGISTRY[type];
    if (!def) return null;
    var probe = { type: type, opts: def.make ? def.make() : {} };
    var list = this._sizesOf(def, probe);
    var base = def.defaultSize || list[0] || [1, 1];
    var size = this._closestSize(def, w || base[0], h || base[1], probe);
    var spot = this._firstFree(size[0], size[1], null);
    if (!spot) return null;
    return this.addAt(type, size[0], size[1], spot.x, spot.y);
  };

  Board.prototype.removeItem = function (id) {
    this.layout.items = this.layout.items.filter(function (it) { return it.id !== id; });
    this.render();
    this.save();
  };

  // 换规格：左上角不动，放不下就换到最近的空位，再不行就拒绝
  Board.prototype.setSpec = function (item, w, h) {
    var def = KB.REGISTRY[item.type];
    if (!def) return false;
    var size = this._closestSize(def, w, h, item);
    if (size[0] === item.w && size[1] === item.h) return true;
    if (this.canPlace(item.x, item.y, size[0], size[1], item.id)) {
      item.w = size[0]; item.h = size[1];
    } else {
      var spot = this._firstFree(size[0], size[1], [item]);
      if (!spot) return false;
      item.x = spot.x; item.y = spot.y;
      item.w = size[0]; item.h = size[1];
    }
    if (item.x + item.w > COLS) item.x = COLS - item.w;
    if (item.y + item.h > ROWS) item.y = ROWS - item.h;
    this.render();
    this.save();
    return true;
  };

  /* ---------------- 拖放：从托盘拖到某个格子 ---------------- */

  Board.prototype.cellAt = function (clientX, clientY) {
    var r = this.root.getBoundingClientRect();
    var s = this._step();
    return {
      x: Math.floor((clientX - r.left) / s),
      y: Math.floor((clientY - r.top) / s),
    };
  };

  Board.prototype.inBoard = function (clientX, clientY) {
    var r = this.root.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  };

  /* ---------------- 编辑模式 ---------------- */

  Board.prototype.setEdit = function (on) {
    this.editing = !!on;
    this.ctx.editing = this.editing;
    document.body.classList.toggle('editing', this.editing);
    if (this.ctx.onEditChange) this.ctx.onEditChange(this.editing);
    // 编辑态默认选中第一个模块，否则满屏看不到删除按钮，不知道能删
    this.select(this.editing && this.layout && this.layout.items.length ? this.layout.items[0].id : null);
    // 动作条在编辑态要多出一个「＋」格子，切换时得重建一次
    this.mounts.forEach(function (m) {
      if (m.mod && m.mod.rebuild) {
        try { m.mod.rebuild(); } catch (e) { /* 单个模块出错不影响其它 */ }
      }
    });
    var self = this;
    // 托盘显隐会改变 board 的可用高度（flex 让位），下一帧重新量一次
    requestAnimationFrame(function () { self.relayout(); });
  };

  /* 编辑态只剩一个模块带手柄：手柄有 22px，每个角都挂一个的话，6px 的格距里
     一定会压到隔壁模块的格子。只让选中的那个出头，顺带把自己提到最上层。 */
  Board.prototype.select = function (id) {
    this.selectedId = id || null;
    var self = this;
    this.mounts.forEach(function (m) {
      m.el.classList.toggle('sel', m.item.id === self.selectedId);
    });
  };

  /* ---------------- 状态广播 ---------------- */

  Board.prototype.update = function (state) {
    this._lastState = state;
    this.mounts.forEach(function (m) {
      if (m.mod && m.mod.update) {
        try { m.mod.update(state); } catch (e) { /* 单个模块出错不影响其它 */ }
      }
    });
  };

  Board.prototype._bind = function () {
    var self = this;
    this.root.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    // 点空格子＝取消选中，手柄跟着收起来
    this.root.addEventListener('pointerdown', function (e) {
      if (!self.editing) return;
      if (e.target.closest('.mod')) return;
      self.select(null);
    }, true);
  };

  KB.Board = Board;
  KB.GRID = { cols: COLS, rows: ROWS, gap: GAP };
})();
