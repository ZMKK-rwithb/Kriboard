/* 模块基：四套刚性网格。
   手机竖屏 = 4 列 × 8 行，手机横屏 = 8 列 × 4 行；
   平板横屏 = 12 列 × 7 行，平板竖屏 = 7 列 × 12 行。
   每个格子（模块基）在空着的时候显示虚线框 + 加号，模块只能占据完整格子，
   尺寸由模块自己的规格决定，不能自由拉伸；装不下时滚动查看。 */

(function () {
  'use strict';

  var GAP = 6;
  var KEY = 'kriboard.layout.v4';
  var KEY_V3 = 'kriboard.layout.v3';
  var OLD_KEY = 'kriboard.layout.v2';
  var LEGACY_KEY = 'kriboard.layout.v1';
  var MODE_KEY = 'kriboard.device.v2';
  var MODE_KEY_OLD = 'kriboard.device.v1';

  var MODES = {
    phoneP: { cols: 4, rows: 8, name: '手机', orient: 'portrait', orientName: '竖屏', device: 'phone' },
    phoneL: { cols: 8, rows: 4, name: '手机', orient: 'landscape', orientName: '横屏', device: 'phone' },
    tabletL: { cols: 12, rows: 7, name: '平板', orient: 'landscape', orientName: '横屏', device: 'tablet' },
    tabletP: { cols: 7, rows: 12, name: '平板', orient: 'portrait', orientName: '竖屏', device: 'tablet' },
  };
  var MODE_ORDER = ['phoneP', 'phoneL', 'tabletL', 'tabletP'];
  var DEVICES = {
    phone: { name: '手机', states: ['phoneP', 'phoneL'] },
    tablet: { name: '平板', states: ['tabletL', 'tabletP'] },
  };
  // 上一版只有 phone / tablet 两个桶：手机就是竖屏，平板就是横屏
  var OLD_MODE_ALIAS = { phone: 'phoneP', tablet: 'tabletL' };

  function readMode() {
    var m;
    try { m = localStorage.getItem(MODE_KEY); } catch (e) { m = null; }
    if (MODES[m]) return m;
    try { m = localStorage.getItem(MODE_KEY_OLD); } catch (e) { m = null; }
    var mapped = OLD_MODE_ALIAS[m];
    return mapped && MODES[mapped] ? mapped : null;
  }
  function writeMode(mode) {
    if (!MODES[mode]) return;
    try { localStorage.setItem(MODE_KEY, mode); } catch (e) { /* 忽略 */ }
  }
  function hasStoredLayout() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && s.v === 4 && s.modes) {
          // 空壳 {modes:{}} 不算存档，否则首启页会被跳过、进到一片默认布局
          return Object.keys(s.modes).some(function (k) {
            var m = s.modes[k];
            return !!(m && Array.isArray(m.items) && m.items.length);
          });
        }
      }
      raw = localStorage.getItem(KEY_V3);
      if (raw) {
        var s3 = JSON.parse(raw);
        if (s3 && s3.v === 3 && s3.modes) {
          return Object.keys(s3.modes).some(function (k) {
            var m = s3.modes[k];
            return !!(m && Array.isArray(m.items) && m.items.length);
          });
        }
      }
      return !!(localStorage.getItem(OLD_KEY) || localStorage.getItem(LEGACY_KEY));
    } catch (e) { return false; }
  }

  // 早期内测把手机默认布局（11 个模块）直接重排进 12×7，结果只占左上三行，
  // 下面四行全是空格。ID 是手机预设原样带过来的，认这套签名做一次迁移。
  var LEGACY_TABLET_IDS = 'a1,a2,b1,c1,cb1,h1,k1,k2,l1,p1,s1';
  function isLegacyTablet(data) {
    if (!data || !Array.isArray(data.items) || data.items.length !== 11) return false;
    var ids = data.items.map(function (it) { return it && it.id; }).sort().join(',');
    return ids === LEGACY_TABLET_IDS;
  }

  // 更近的一版：16 个模块铺满 12×7，图层只有右边一条 4×1 的入口，
  // 想看图层得点开抽屉。现在平板自带一块 4×7 的常驻图层板，
  // 这一整版签名换掉，认这套再迁移一次（迁完 ID 集合就不一样了，只跑一次）。
  var LEGACY_PANEL_IDS = 'ta1,ta2,ta3,ta4,tb1,tb2,tcb1,th1,tk1,tk2,tls1,tp1,ts1,ts2,ts3,tw1';
  function isLegacyTablet16(data) {
    if (!data || !Array.isArray(data.items) || data.items.length !== 16) return false;
    var ids = data.items.map(function (it) { return it && it.id; }).sort().join(',');
    return ids === LEGACY_PANEL_IDS;
  }

  // 第三种旧状态：平板存档里一个 layerpanel 都没有、模块 ID 又都是 t 开头。
  // 这可能是上面两版，也可能是上一版被 _sanitize 削过一轮的结果（16 个掉到 12 个，
  // 认不出来）。升级过一次以后就写个记号，之后再判就不看这条了 ——
  // 否则用户哪天真把图层板删掉，下次打开又给他塞回来。
  var UPGRADE_KEY = 'kriboard.tabletpanel.v1';
  function upgraded() {
    try { return !!localStorage.getItem(UPGRADE_KEY); } catch (e) { return false; }
  }
  function markUpgraded() {
    try { localStorage.setItem(UPGRADE_KEY, '1'); } catch (e) { /* 忽略 */ }
  }
  function needsPanel(data) {
    if (upgraded()) return false;
    if (!data || !Array.isArray(data.items) || !data.items.length) return false;
    var hasPanel = false;
    for (var i = 0; i < data.items.length; i++) {
      var it = data.items[i];
      if (!it) continue;
      if (it.type === 'layerpanel') { hasPanel = true; break; }
      if (String(it.id).charAt(0) !== 't') return false;   // 手机那套 ID 不碰
    }
    return !hasPanel;
  }
  function isOldTablet(data) {
    return isLegacyTablet(data) || isLegacyTablet16(data) || needsPanel(data);
  }
  // 远端存档的过滤只认那两套确切签名：升级记号写完以后 isOldTablet 会返回 false，
  // 不能让它把远端的旧盘也放进合并流程
  function isOldTabletStrict(data) { return isLegacyTablet(data) || isLegacyTablet16(data); }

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
    this.mode = readMode() || 'phoneP';
    this._applyModeSize();
    this._syncBody();
    this._bind();
    window.addEventListener('resize', this.relayout.bind(this));
    window.addEventListener('orientationchange', this.relayout.bind(this));
  }

  Board.prototype._applyModeSize = function () {
    var m = MODES[this.mode] || MODES.phoneP;
    this.cols = m.cols;
    this.rows = m.rows;
    KB.GRID = { cols: this.cols, rows: this.rows, gap: GAP };
  };

  Board.prototype._syncBody = function () {
    if (!document.body) return;
    var m = MODES[this.mode] || MODES.phoneP;
    document.body.dataset.mode = this.mode;
    document.body.dataset.device = m.device;
    document.body.dataset.orient = m.orient;
  };

  Board.prototype.defaultLayout = function () {
    var all = KB.DEFAULT_LAYOUTS || {};
    return all[this.mode] || KB.DEFAULT_LAYOUT || { v: 4, cols: this.cols, rows: this.rows, items: [] };
  };

  // 四种状态各一套：{phoneP: {…}, phoneL: {…}, tabletL: {…}, tabletP: {…}}
  Board.prototype._store = function () {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && s.v === 4 && s.modes && typeof s.modes === 'object') return s.modes;
    } catch (e) { /* 忽略 */ }
    return null;
  };
  // 上一版 v3 只有 phone / tablet 两个桶，读到后归到 phoneP / tabletL
  Board.prototype._legacyStore = function () {
    try {
      var s = JSON.parse(localStorage.getItem(KEY_V3) || 'null');
      if (s && s.v === 3 && s.modes && typeof s.modes === 'object') {
        var out = {};
        Object.keys(s.modes).forEach(function (k) {
          var dst = OLD_MODE_ALIAS[k] || (MODES[k] ? k : null);
          if (dst && s.modes[k]) out[dst] = s.modes[k];
        });
        return out;
      }
    } catch (e) { /* 忽略 */ }
    return null;
  };
  Board.prototype._writeStore = function (modes) {
    try { localStorage.setItem(KEY, JSON.stringify({ v: 4, modes: modes })); } catch (e) { /* 忽略 */ }
  };

  /* ---------------- 载入 / 保存 ---------------- */

  Board.prototype.load = function () {
    // 模块清单是后端下发的，welcome 之前 REGISTRY 是空的。
    // 这时候读布局会把每个模块都当成「已下线」丢掉，一屏空白，
    // 还会把空盘 push 到电脑上覆盖存档 —— 等清单到了再load。
    if (!KB.REGISTRY || !Object.keys(KB.REGISTRY).length) return false;

    var modes = this._store();
    if (!modes) {
      modes = this._legacyStore();
      if (!modes) {
        // 更老的存档只有一套 4×8，归到手机竖屏；第一次升级不弹选择页。
        modes = {};
        var old = null;
        try { old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null'); } catch (e) { old = null; }
        if (!old || !Array.isArray(old.items)) old = this._migrate();
        if (old) modes.phoneP = old;
      }
    }
    var data = modes[this.mode] || null;
    var curDef = MODES[this.mode] || MODES.phoneP;
    // 旧的 12×7「手机布局重排版」、以及 16 模块那版，都不再当用户存档，
    // 直接落到新的平板预设（右侧整块 4×7 常驻图层板）
    if (curDef.device === 'tablet' && isOldTablet(data)) data = null;
    var kept = this._sanitize(data);
    this.layout = kept || clone(this.defaultLayout());
    // _sanitize 只留结构，at 得自己带回来 —— 否则跟远端比新旧时永远是 0
    if (kept && data && data.at) this.layout.at = data.at;
    if (curDef.device === 'tablet') markUpgraded();
    // 默认布局也要落本地：不写的话下一次打开仍是「无存档」，首启页会再弹一次。
    // 刚从 v3/v2/v1 迁过来的其它状态也一起写进 v4，切过去不会丢。
    var ms = this._store() || modes;
    ms[this.mode] = this.layout;
    this._writeStore(ms);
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
    return { v: 4, cols: MODES.phoneP.cols, rows: MODES.phoneP.rows, items: items };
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
      var mx = def.free.max || [this.cols, this.rows];
      return [
        Math.max(mn[0], Math.min(mx[0], (w | 0) || mn[0], this.cols)),
        Math.max(mn[1], Math.min(mx[1], (h | 0) || mn[1], this.rows)),
      ];
    }
    // 有档位的模块只能落在设计好的那几档上：存档里出现 2×2 的横滑条这种
    // 「能拉但很难看」的尺寸时，读盘就吸附回最接近的合法档。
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
      var w = Math.min(size[0], self.cols);
      var h = Math.min(size[1], self.rows);
      // 越界的存档项直接丢掉，不再 clamp 后顺延 —— 以前 clamp 到界内再找空位，
      // 会把它塞到别的模块头上，把整块面板的正常模块挤下线（图层面板就这么没的）。
      if ((it.x | 0) + w > self.cols || (it.y | 0) + h > self.rows) return;
      var item = {
        id: it.id || uid(), type: it.type,
        x: Math.max(0, Math.min(self.cols - w, it.x | 0)),
        y: Math.max(0, Math.min(self.rows - h, it.y | 0)),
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
    return { v: 4, cols: this.cols, rows: this.rows, items: out };
  };

  Board.prototype.save = function () {
    // at 是「最后改动时间」：换浏览器/端口/IP 后重新打开，用它和 PC 上的存档比新旧
    this.layout.at = Date.now();
    this._touched = this.layout.at;
    var modes = this._store() || {};
    modes[this.mode] = this.layout;
    this._writeStore(modes);
    this._pushRemote();
  };

  // 存档同时写到 Krita 那边（~/.kriboard/layout.json），一份文件里装着
  // 四种状态的布局。手机浏览器换 origin（端口漂移、IP 变了、清缓存）时
  // 本地存储会空，靠它把布局捞回来；旧版单套/双套存档也能直接读。
  Board.prototype._remotePayload = function () {
    var modes = this._store() || {};
    modes[this.mode] = this.layout;
    return {
      v: 4, mode: this.mode, at: this.layout.at || 0,
      cols: this.cols, rows: this.rows, items: this.layout.items,
      modes: modes,
    };
  };

  Board.prototype._pushRemote = function () {
    var self = this;
    clearTimeout(this._rt);
    this._rt = setTimeout(function () {
      try {
        fetch('layout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(self._remotePayload()),
        }).catch(function () { /* 服务没起也不影响本地 */ });
      } catch (e) { /* 忽略 */ }
    }, 400);
  };

  // 打开时和 PC 上的存档对一次：谁新听谁的。
  // 远端一份文件里带四套 modes（旧版可能只有 phone/tablet），先合并进本地，免得切状态时丢。
  Board.prototype._syncRemote = function () {
    var self = this;
    var hasLocal = false;
    try { hasLocal = !!localStorage.getItem(KEY); } catch (e) { /* 忽略 */ }
    var localAt = (this.layout && this.layout.at) || 0;
    var mode = this.mode;
    try {
      fetch('layout', { cache: 'no-store' }).then(function (r) {
        return r.ok ? r.json() : null;
      }).then(function (d) {
        if (self.mode !== mode) return;   // 拉的路上用户切了状态，这份存档作废
        if (!d || (!d.modes && !Array.isArray(d.items))) {
          // PC 上还没有存档：把本地这套送上去，之后换端口/IP 都能捞回来
          if (hasLocal) self._pushRemote();
          return;
        }
        var remoteModes = {};
        function take(dst, r, isNewKey) {
          if (!dst || !r || !Array.isArray(r.items)) return;
          // 旧平板重排版也别再合并回来，否则每次打开都要迁移一遍
          if (MODES[dst].device === 'tablet' && isOldTabletStrict(r)) return;
          if (!isNewKey && remoteModes[dst]) return;   // 同一状态新 key 优先
          remoteModes[dst] = r;
        }
        if (d.modes && typeof d.modes === 'object') {
          Object.keys(d.modes).forEach(function (k) {
            if (MODES[k]) take(k, d.modes[k], true);
            else if (OLD_MODE_ALIAS[k]) take(OLD_MODE_ALIAS[k], d.modes[k], false);
          });
        } else if (Array.isArray(d.items)) {
          // 更老的远端只有一套 4×8 → 当作手机竖屏
          take('phoneP', d, true);
        }
        var localModes = self._store() || {};
        Object.keys(remoteModes).forEach(function (k) {
          var r = remoteModes[k];
          var l = localModes[k];
          if (!l || (r.at || 0) > (l.at || 0)) localModes[k] = r;
        });
        self._writeStore(localModes);

        var cur = remoteModes[mode];
        if (!cur || !Array.isArray(cur.items)) {
          if (hasLocal) self._pushRemote();
          return;
        }
        var remoteAt = cur.at || 0;
        // 用户已经开始动手了就别拿旧存档盖他
        if (self._touched) return;
        if (remoteAt > localAt) {
          var s = self._sanitize(cur);
          if (!s) return;
          s.at = remoteAt;
          self.layout = s;
          var ms = self._store() || {};
          ms[mode] = s;
          self._writeStore(ms);
          self.render();
        } else if (hasLocal && localAt > remoteAt) {
          self._pushRemote();
        }
      }).catch(function () { /* 忽略 */ });
    } catch (e) { /* 忽略 */ }
  };

  Board.prototype.reset = function () {
    this.layout = clone(this.defaultLayout());
    this.save();
    this.render();
  };

  /* ---------------- 两套尺寸：装得下就居中，装不下就滚动 ---------------- */

  /* 触控格的最小边长。低于这个值，旋钮/色轮里手指根本落不准，
     而且 12×7 硬塞进竖屏会得到 26px 的格子，点什么都点不中。
     装不下时不再继续缩，交给 #board 滚动（见 app.css）。 */
  var MIN_CELL = 40;

  Board.prototype.measure = function () {
    var host = this.root.parentElement;
    var cs = window.getComputedStyle(host);
    var padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    var padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    var w = (host.clientWidth || 320) - padX;
    var h = (host.clientHeight || 400) - padY;
    // clientHeight 不一定靠得住：#app 的定高在个别 WebView 里失效时会被内容
    // 撑开，#board 就跟着 grid 一起长 —— 格子永远「刚好装得下」，实际却顶出
    // 屏幕，表现是顶上一行被切、底下压着托盘。再用「视口高 - 顶栏 - 托盘 -
    // 外壳内边距」量一次，比 clientHeight 小就用它。
    var appEl = document.getElementById('app');
    if (appEl) {
      var acs = window.getComputedStyle(appEl);
      var apad = parseFloat(acs.paddingTop) + parseFloat(acs.paddingBottom);
      var apadX = parseFloat(acs.paddingLeft) + parseFloat(acs.paddingRight);
      var barEl = document.getElementById('bar');
      var trayEl = document.querySelector('.tray');
      // 贴在旁边的竖轨（手机横屏的顶栏、编辑态右侧托盘）只占宽度、不占高度；
      // 横贯顶部/底部的条才从高度里扣。竖轨高度接近整屏，据此区分。
      var sideRail = function (el) {
        if (!el || !el.offsetParent) return false;
        var r = el.getBoundingClientRect();
        return r.width > 0 && r.height > window.innerHeight * 0.5 && r.height > r.width;
      };
      var barH = 0, barW = 0;
      if (barEl && barEl.offsetParent) {
        if (sideRail(barEl)) barW = barEl.offsetWidth;
        else barH = barEl.offsetHeight;
      }
      var trayH = 0, trayW = 0;
      if (trayEl && trayEl.offsetParent) {
        if (sideRail(trayEl)) trayW = trayEl.offsetWidth;
        else trayH = trayEl.offsetHeight;
      }
      var real = window.innerHeight - apad
        - barH - trayH - padY;
      if (real > 0 && real < h) h = real;
      var realW = window.innerWidth - apadX - barW - trayW - padX;
      if (realW > 0 && realW < w) w = realW;
    }
    var cellW = Math.floor((w - GAP * (this.cols - 1)) / this.cols);
    var cellH = Math.floor((h - GAP * (this.rows - 1)) / this.rows);
    // 宽高两边都得装得下，取小的那个；这是唯一决定格子大小的地方
    this.cell = Math.max(MIN_CELL, Math.min(cellW, cellH));
    this.root.style.width = (this.cell * this.cols + GAP * (this.cols - 1)) + 'px';
    this.root.style.height = (this.cell * this.rows + GAP * (this.rows - 1)) + 'px';
    // 小屏的滑柄：22px 的金属柄塞进 46px 高的滑块模块会顶穿底边。
    // 63px 以上保持原设计 22px，往下按比例收到 14px 下限。
    this.root.style.setProperty('--kdot',
      Math.min(22, Math.max(14, Math.round(this.cell * 0.35))) + 'px');
    // 格子尺寸也给 CSS：旋钮里的数值字号要跟着格子收，不然 40px 格子
    // 里 20px 的「24px」会压在刻度环上（横屏尤其明显）
    this.root.style.setProperty('--cell', this.cell + 'px');
    // 装得下才居中。flex 的 align-items:center 碰上比容器高的滚动内容，
    // 会把顶部推到视口外，而且滚不回去——看起来就是「最上面一行被切了」。
    var fits = this.root.offsetHeight <= (host.clientHeight - padY) + 1;
    document.body.classList.toggle('board-fits', fits);
  };

  Board.prototype._step = function () {
    return this.cell + GAP;
  };

  Board.prototype.place = function (el, item) {
    var s = this._step();
    // 内联写死 absolute：之前某个主题样式把 .mod-colorwheel 改成 relative，
    // 元素回到文档流，top 叠在前面兄弟的静态位置上，坐标算得再对也会画偏。
    // 内联样式优先级高于任何样式表规则，从根上堵死这类事故。
    el.style.position = 'absolute';
    el.style.left = (item.x * s) + 'px';
    el.style.top = (item.y * s) + 'px';
    el.style.width = (item.w * s - GAP) + 'px';
    el.style.height = (item.h * s - GAP) + 'px';
    // 贴着屏幕边时把手要内收，不然跑到可视区外面，根本按不到
    el.classList.toggle('edge-l', item.x <= 0);
    el.classList.toggle('edge-t', item.y <= 0);
    el.classList.toggle('edge-r', item.x + item.w >= this.cols);
    el.classList.toggle('edge-b', item.y + item.h >= this.rows);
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
    this.buildMap();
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
    for (var y = 0; y < this.rows; y++) {
      for (var x = 0; x < this.cols; x++) {
        if (used[x + ',' + y]) continue;
        var el = document.createElement('div');
        el.className = 'slot';
        el.innerHTML = '<i>+</i>';
        this.place(el, { x: x, y: y, w: 1, h: 1 });
        var self = this;
        (function (sx, sy, slotEl) {
          slotEl.addEventListener('click', function (e) {
            e.stopPropagation();
            if (!self.editing) return;
            if (self.ctx.onSlotTap) self.ctx.onSlotTap(sx, sy);
          });
        })(x, y, el);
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

    // 右下角改尺寸手柄：按住拖动改宽高（松手才落地），轻点一下直接打开规格选择。
    // 只有选中的模块显示这个手柄，看得见的才负责缩放，不再有隐形角落热区。
    var rz = document.createElement('div');
    rz.className = 'mod-rz se';
    rz.dataset.dir = 'se';
    rz.title = '按住拖动改大小；轻点一下选规格';
    rz.setAttribute('aria-label', '拖动改变模块大小');
    rz.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      self._startResize(item, el, e, 'se');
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

  /* ---------------- 右下角手柄改大小 ---------------- */

  /* 从某个角改大小：dir 的两个字母分别表示被拖动的那两条边（n/s + w/e）。
     对角/对边保持不动（se 锚左上、nw 锚右下、sw 锚右上），返回吸附后的
     {x, y, w, h}。固定规格模块只在合法尺寸里挑，没拖的那条轴不跟着变。 */
  Board.prototype._resizeTarget = function (item, dir, o, dx, dy) {
    var def = KB.REGISTRY[item.type];
    if (!def) return { x: o.x, y: o.y, w: o.w, h: o.h };
    dir = dir || 'se';
    var cols = this.cols, rows = this.rows;
    var west = dir.indexOf('w') >= 0, east = dir.indexOf('e') >= 0;
    var north = dir.indexOf('n') >= 0, south = dir.indexOf('s') >= 0;
    var L0 = o.x, T0 = o.y, R0 = o.x + o.w, B0 = o.y + o.h;
    var L = L0, T = T0, R = R0, B = B0;
    if (west) L = Math.max(0, Math.min(R0 - 1, L0 + dx));
    if (east) R = Math.min(cols, Math.max(L0 + 1, R0 + dx));
    if (north) T = Math.max(0, Math.min(B0 - 1, T0 + dy));
    if (south) B = Math.min(rows, Math.max(T0 + 1, B0 + dy));
    var rawW = R - L, rawH = B - T;

    // 只往模块自己的合法规格里走：拖出来的形状一定是设计好的那一档，
    // 不会拉出 2×2 的横滑条这种一大片空档的形状。
    if (def.free) {
      var mn = def.free.min || [1, 1], mx = def.free.max || [cols, rows];
      var fw = o.w, fh = o.h, fx = o.x, fy = o.y;
      if (west) {
        fw = Math.max(mn[0], Math.min(mx[0], rawW, R0));
        fx = R0 - fw;
      } else if (east) {
        fw = Math.max(mn[0], Math.min(mx[0], rawW, cols - L0));
      }
      if (north) {
        fh = Math.max(mn[1], Math.min(mx[1], rawH, B0));
        fy = B0 - fh;
      } else if (south) {
        fh = Math.max(mn[1], Math.min(mx[1], rawH, rows - T0));
      }
      return { x: fx, y: fy, w: fw, h: fh };
    }

    var sizes = this._sizesOf(def, item);
    var axisW = west || east, axisH = north || south;
    var limW = axisW ? (west ? R0 : cols - L0) : o.w;
    var limH = axisH ? (north ? B0 : rows - T0) : o.h;
    var pick = null, best = 1e9;
    // 第一轮：没拖的那条轴保持原样，能只变一个方向就只变一个方向
    for (var i = 0; i < sizes.length; i++) {
      var s = sizes[i];
      if (!axisW && s[0] !== o.w) continue;
      if (!axisH && s[1] !== o.h) continue;
      if (s[0] > limW || s[1] > limH) continue;
      if (s[0] === rawW && s[1] === rawH) { pick = s; best = -1; break; }
      var score = Math.abs(s[0] - rawW) + Math.abs(s[1] - rawH);
      // 距离一样时优先小一号：缩到两档之间不该突然弹成更大的规格
      if (score < best || (score === best && pick && s[0] * s[1] < pick[0] * pick[1])) {
        best = score; pick = s;
      }
    }
    // 第二轮：这个方向压根没有「只改这一轴」的档（横滑条往下拖就没有更高的档），
    // 那就换一条最接近的合法档——2×1 横滑条往下拖变成 1×2 竖滑条。
    // 前提是必须朝你拖的方向走；边上没空间时就老老实实不动，不能反向缩一格。
    var wantW = rawW > o.w ? 1 : (rawW < o.w ? -1 : 0);
    var wantH = rawH > o.h ? 1 : (rawH < o.h ? -1 : 0);
    var moved = pick && ((axisW && wantW && (pick[0] - o.w) * wantW > 0) ||
                         (axisH && wantH && (pick[1] - o.h) * wantH > 0));
    if (!moved) {
      var alt = null, altBest = 1e9;
      for (var j = 0; j < sizes.length; j++) {
        var a = sizes[j];
        if (a[0] === o.w && a[1] === o.h) continue;
        var okW = axisW && wantW && (a[0] - o.w) * wantW > 0;
        var okH = axisH && wantH && (a[1] - o.h) * wantH > 0;
        if (!okW && !okH) continue;
        if (a[0] > (west ? R0 : cols - L0) || a[1] > (north ? B0 : rows - T0)) continue;
        var d2 = Math.abs(a[0] - rawW) + Math.abs(a[1] - rawH);
        if (d2 < altBest) { altBest = d2; alt = a; }
      }
      if (alt) pick = alt;
    }
    if (!pick) return { x: o.x, y: o.y, w: o.w, h: o.h };
    var w = pick[0], h = pick[1];
    return {
      x: west ? R0 - w : L0,
      y: north ? B0 - h : T0,
      w: w, h: h,
    };
  };

  /* 右下角缩放（2026-12-24 彻底重写）
     旧版三个反人类根源一次拔掉：
       1) 右下角 30×30 隐形热区劫持触控：想挪模块、点右下角按钮都会被抢去改尺寸；
       2) 一个手柄四向乱跳边：往上推从顶边长、模块位置跟着往上跑，完全不符合「右下角」直觉；
       3) 拖动中每跨一格就销毁重建模块 DOM（闪烁、内部滚动/状态丢失），落点不可预期。
     现在：
       - 只有看得见的蓝色手柄能触发；固定左上角 (x,y)，只改宽 w 和高 h；
       - 拖动全程只移动一个轻量预览框（.mod-resize-ghost）+ 大号尺寸气泡，模块本身不动、不重建；
       - 实时用 canPlace 判定，放不下时红框并写明挡住它的模块；松手时若最后位置放不下，
         自动落到拖动过程中最后一个放得下的规格（lastGood），绝不硬塞也不乱挤邻居；
       - 轻点一下手柄（没拖动）直接打开模块规格面板，懒得拖也能一键选档。 */
  Board.prototype._startResize = function (item, el, e, dir) {
    var self = this;
    if (!this.editing || this._resizing) return;
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    var pid = e.pointerId;
    var step = this._step();
    var o = { x: item.x, y: item.y, w: item.w, h: item.h };
    var sx = e.clientX, sy = e.clientY;
    var hz = el.querySelector('.mod-rz');
    var def = KB.REGISTRY[item.type];
    if (!def) return;

    self._resizing = true;
    self.select(item.id);
    el.classList.add('sel');
    el.classList.remove('dragging');
    if (hz) {
      hz.classList.add('on');
      try { hz.setPointerCapture(pid); } catch (err) {}
    }

    var ghost = document.createElement('div');
    ghost.className = 'mod-resize-ghost';
    var bubble = document.createElement('div');
    bubble.className = 'mrg-bubble';
    var bubbleMain = document.createElement('b');
    var bubbleSub = document.createElement('span');
    bubble.appendChild(bubbleMain); bubble.appendChild(bubbleSub);
    ghost.appendChild(bubble);
    this.root.appendChild(ghost);

    var lastGood = { w: o.w, h: o.h };
    var lastTarget = { w: o.w, h: o.h };
    var lastOK = true, moved = false;

    function targetFor(ev) {
      var dxPx = ev.clientX - sx, dyPx = ev.clientY - sy;
      var dx = Math.round(dxPx / step), dy = Math.round(dyPx / step);
      var rawW = Math.max(1, o.w + dx), rawH = Math.max(1, o.h + dy);
      if (def.free) {
        var mn = def.free.min || [1, 1], mx = def.free.max || [self.cols, self.rows];
        var maxW = Math.min(mx[0], self.cols - o.x), maxH = Math.min(mx[1], self.rows - o.y);
        return {
          w: Math.max(mn[0], Math.min(maxW, rawW)),
          h: Math.max(mn[1], Math.min(maxH, rawH)),
        };
      }
      var list = self._sizesOf(def, item).filter(function (sz) {
        return o.x + sz[0] <= self.cols && o.y + sz[1] <= self.rows;
      });
      if (!list.length) list = self._sizesOf(def, item);
      var mostlyX = Math.abs(dxPx) >= Math.abs(dyPx);
      var best = null, bestScore = 1e18, bestDelta = 1e18, bestArea = 1e18;
      for (var i = 0; i < list.length; i++) {
        var w = list[i][0], h = list[i][1];
        // 主要横着拖时轻微偏向保持原高度，主要竖着拖时偏向保持原宽度，减少斜向跳档
        var score = Math.abs(w - rawW) + Math.abs(h - rawH);
        if (mostlyX) score += 0.45 * Math.abs(h - o.h);
        else score += 0.45 * Math.abs(w - o.w);
        var delta = Math.abs(w - o.w) + Math.abs(h - o.h);
        var area = w * h;
        if (score < bestScore - 1e-6 ||
            (Math.abs(score - bestScore) < 1e-6 && (delta < bestDelta || (delta === bestDelta && area < bestArea)))) {
          bestScore = score; bestDelta = delta; bestArea = area;
          best = { w: w, h: h };
        }
      }
      return best || { w: o.w, h: o.h };
    }

    function blockerName(w, h) {
      for (var i = 0; i < self.layout.items.length; i++) {
        var it = self.layout.items[i];
        if (it.id === item.id) continue;
        if (it.x < o.x + w && o.x < it.x + it.w &&
            it.y < o.y + h && o.y < it.y + it.h) {
          return self.labelOf(it);
        }
      }
      return '';
    }

    function paintPreview(t, ok) {
      lastTarget = t; lastOK = ok;
      ghost.style.left = (o.x * step) + 'px';
      ghost.style.top = (o.y * step) + 'px';
      ghost.style.width = (t.w * step - GAP) + 'px';
      ghost.style.height = (t.h * step - GAP) + 'px';
      ghost.classList.toggle('bad', !ok);
      bubbleMain.textContent = t.w + ' × ' + t.h;
      var who = ok ? '' : blockerName(t.w, t.h);
      bubbleSub.textContent = ok ? '松手生效' : (who ? '被「' + who + '」挡住' : '空间不够');
      // 气泡默认在预览框上方（远离右下角的手指）；顶行没空间时翻到下方，绝不飞出屏幕
      ghost.classList.toggle('bubble-below', o.y < 1);
    }

    function cleanup() {
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('blur', onCancel, true);
      if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
      if (hz) hz.classList.remove('on');
      self._resizing = false;
    }

    function onMove(ev) {
      if (ev.pointerId != null && ev.pointerId !== pid) return;
      if (Math.abs(ev.clientX - sx) >= 5 || Math.abs(ev.clientY - sy) >= 5) moved = true;
      if (ev.cancelable) ev.preventDefault();
      var t = targetFor(ev);
      var ok = self.canPlace(o.x, o.y, t.w, t.h, item.id);
      if (ok) { lastGood.w = t.w; lastGood.h = t.h; }
      paintPreview(t, ok);
    }

    function onUp(ev) {
      if (ev && ev.pointerId != null && ev.pointerId !== pid) return;
      cleanup();
      if (!moved) {
        if (self.ctx.onModuleTap) self.ctx.onModuleTap(item);
        return;
      }
      var nw = lastGood.w, nh = lastGood.h;
      if (nw !== o.w || nh !== o.h) {
        item.x = o.x; item.y = o.y; item.w = nw; item.h = nh;
        self.render();
        self.select(item.id);
        self.save();
        if (KB.buzz) KB.buzz(10);
        if (KB.sfx) KB.sfx.play('drop');
        if (!lastOK && self.ctx.toast) {
          self.ctx.toast('放不下 ' + lastTarget.w + '×' + lastTarget.h + '，已改为 ' + nw + '×' + nh);
        }
      } else if (!lastOK && self.ctx.toast) {
        self.ctx.toast('这里没有空位放下 ' + lastTarget.w + '×' + lastTarget.h + '，保持 ' + o.w + '×' + o.h);
      }
    }

    function onCancel(ev) {
      if (ev && ev.pointerId != null && ev.pointerId !== pid) return;
      cleanup();
    }

    paintPreview({ w: o.w, h: o.h }, true);
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('blur', onCancel, true);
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
      // 已删除旧版「右下角 30×30 像素内一碰就改尺寸」的隐形热区：
      // 想拖动模块或点右下角按钮时经常被误抢成缩放。现在改尺寸只走看得见的 .mod-rz 手柄。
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

      // 移动和抬起挂到 document，不挂模块自己：
      // 手指一移出模块边界（2×1 的滑块、4×1 的动作条尤其容易），
      // 模块就再也收不到 pointermove，表现就是「按下去有反应、怎么拖都不动」。
      var d = self._drag;

      function onMove(ev) {
        if (self._drag !== d) return;
        var s = self._step();
        var dx = ev.clientX - d.sx;
        var dy = ev.clientY - d.sy;
        d.moved = Math.max(d.moved, Math.abs(dx) + Math.abs(dy));
        // 第一次真正动起来的那一帧给一声「拎」，之后不再响
        if (d.moved >= 6 && !d.lifted) {
          d.lifted = true;
          el.classList.add('dragging');   // 轻抬：浮起阴影 + 换格时 left/top 过渡顺过去
          if (window.KB && KB.sfx) KB.sfx.play('drag');
        }
        // 这里以前写的是 this.cols：监听器里的 this 是元素、不是 board，
        // this.cols 拿到 undefined，Math.min/max 一路算出 NaN，
        // 于是 canPlace 永远 false —— 拖到哪都红边，一松手就弹回
        var nx = Math.max(0, Math.min(self.cols - item.w, d.ox + Math.round(dx / s)));
        var ny = Math.max(0, Math.min(self.rows - item.h, d.oy + Math.round(dy / s)));
        item.x = nx;
        item.y = ny;
        self.place(el, item);
        // 目标位置是否可用，用边框颜色实时告诉他
        d.ok = self.canPlace(nx, ny, item.w, item.h, item.id);
        el.classList.toggle('bad', !d.ok);
        ev.preventDefault();
      }

      function off() {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
      }

      function onUp() {
        if (self._drag !== d) return;
        self._drag = null;
        off();
        el.classList.remove('bad');
        if (d.moved < 6) {
          el.classList.remove('dragging');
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
          // 落点被占：同尺寸的换位；尺寸不同的，只要挡路的只有一个、
          // 而且它回得去我原来的格子，也换——不然满盘时想把小模块挪到上面，
          // 永远是「拖上去、松手、又弹回原位」
          if (self.swapInto(item, d.ox, d.oy) || self.swapAny(item, d.ox, d.oy)) {
            if (window.KB && KB.sfx) KB.sfx.play('drop');
            self.render();
            self.save();
            return;
          }
          var why = self.whyNot(item);   // 得在回滚之前问，回滚后就只剩「放不下」
          item.x = d.ox;
          item.y = d.oy;
          self.place(el, item);
          // 回弹也留一小段滑回去的路径，别瞬移
          el.classList.remove('bad');
          window.setTimeout(function () { el.classList.remove('dragging'); }, 140);
          if (self.ctx.toast) self.ctx.toast(why);
          if (window.KB && KB.sfx) KB.sfx.play('error');
          return;
        }
        if (window.KB && KB.sfx) KB.sfx.play('drop');
        el.classList.remove('dragging');
        self.render();
        self.save();
      }

      function onCancel() {
        if (self._drag !== d) return;
        self._drag = null;
        off();
        el.classList.remove('bad');
        item.x = d.ox; item.y = d.oy;
        self.place(el, item);
        window.setTimeout(function () { el.classList.remove('dragging'); }, 140);
      }

      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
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
    if (x < 0 || y < 0 || x + w > this.cols || y + h > this.rows) return false;
    var probe = { x: x, y: y, w: w, h: h };
    for (var i = 0; i < this.layout.items.length; i++) {
      var it = this.layout.items[i];
      if (it.id === skipId) continue;
      if (overlap(probe, it)) return false;
    }
    return true;
  };

  /* 整块面板是铺满的，一拖就「被占」。同尺寸的两个模块允许直接换位：
     A 拖到 B 的格子上，B 自动退到 A 原来的位置。这是编辑态最常用的一步，
     以前只会弹回，满盘等于什么都拖不动。不同尺寸换完会各自压住别人，不做。 */
  Board.prototype.swapInto = function (item, ox, oy) {
    var probe = { x: item.x, y: item.y, w: item.w, h: item.h };
    var hits = [];
    for (var i = 0; i < this.layout.items.length; i++) {
      var it = this.layout.items[i];
      if (it.id === item.id) continue;
      if (overlap(probe, it)) hits.push(it);
    }
    if (hits.length !== 1) return false;
    var other = hits[0];
    if (other.w !== item.w || other.h !== item.h) return false;
    // 对方要落回我原来的格子，得先确认那里空着。把自己临时挪出棋盘，
    // 否则 canPlace 会把我自己也当成障碍。
    var mx = item.x, my = item.y;
    item.x = -100; item.y = -100;
    var ok = this.canPlace(ox, oy, other.w, other.h, other.id);
    item.x = mx; item.y = my;
    if (!ok) return false;
    other.x = ox; other.y = oy;
    return true;
  };

  /* 尺寸不同也能换：落点只压到一个模块、而它能挪进我原来的格子时，
     直接对调。1×1/2×1 的小件把 2×2 的位置让出来，比「放不下」有用得多。 */
  Board.prototype.swapAny = function (item, ox, oy) {
    var probe = { x: item.x, y: item.y, w: item.w, h: item.h };
    var hit = null, n = 0;
    for (var i = 0; i < this.layout.items.length; i++) {
      var it = this.layout.items[i];
      if (it.id === item.id) continue;
      if (overlap(probe, it)) { hit = it; n++; }
    }
    if (n !== 1) return false;
    var mx = item.x, my = item.y;
    item.x = -100; item.y = -100;
    var ok = this.canPlace(ox, oy, hit.w, hit.h, hit.id);
    item.x = mx; item.y = my;
    if (!ok) return false;
    hit.x = ox; hit.y = oy;
    return true;
  };

  /* ================= 放置引擎（唯一入口） =================
     规则只有一条：手指指哪一格，模块就落在哪一格。放不下就当场拒绝，绝不搬家。

     以前的实现有一整条兜底链：canPlace 失败 → 换个尺寸 → 把挡路的挤走 →
     就近找空位 → 全盘找最近空位。任何一级都会把模块丢到别处，用户看到的就是
     「我明明放这儿，它跑到下面去了」。链路越长越不可预测，所以整条删掉。

     现在的判定是纯函数：给「哪一格、想要多大」，返回「能不能放、落成多大、
     左上角在哪」。拖动时的预览和松手后的落地调用同一个函数，看到的框就是结果。 */

  // 这一格归谁
  Board.prototype.whoAt = function (x, y) {
    for (var i = 0; i < this.layout.items.length; i++) {
      var it = this.layout.items[i];
      if (x >= it.x && x < it.x + it.w && y >= it.y && y < it.y + it.h) return it;
    }
    return null;
  };

  Board.prototype.labelOf = function (item) {
    if (!item) return '';
    var def = (window.KB && KB.REGISTRY && KB.REGISTRY[item.type]) || null;
    return (def && def.label) || item.type;
  };

  // 这个模块允许的规格表，只留不超过手上尺寸的，按面积从大到小
  Board.prototype.sizeListFor = function (type, maxW, maxH) {
    var def = KB.REGISTRY[type];
    if (!def) return [];
    var out = [];
    var i;
    if (def.free) {
      var mn = def.free.min || [1, 1];
      var mx = def.free.max || [this.cols, this.rows];
      var wTop = Math.min(mx[0], this.cols, maxW || mx[0]);
      var hTop = Math.min(mx[1], this.rows, maxH || mx[1]);
      for (var w = wTop; w >= mn[0]; w--) {
        for (var h = hTop; h >= mn[1]; h--) out.push([w, h]);
      }
    } else {
      var probe = { type: type, opts: def.make ? def.make() : {} };
      var list = this._sizesOf(def, probe);
      for (i = 0; i < list.length; i++) {
        var s = list[i];
        if (maxW && s[0] > maxW) continue;
        if (maxH && s[1] > maxH) continue;
        out.push([s[0], s[1]]);
      }
    }
    out.sort(function (a, b) { return b[0] * b[1] - a[0] * a[1]; });
    return out;
  };

  /* 判定：type 落在 (x,y) 这一格，最大给到 maxW×maxH。
     返回 {ok:true, x, y, w, h} 或 {ok:false, reason, by}
     reason: outside（在面板外）/ blocked（这一格被占）/ tight（周围塞不下最小号）

     关键点：模块必须**盖住手指那一格**。所以左上角只能在
     [x-w+1, x] × [y-h+1, y] 这个范围里挑，纵向永远 ≤ 手指所在行。
     也就是说落点不可能比手指更低——「往下跑」在结构上就不成立。 */
  Board.prototype.resolveDrop = function (type, x, y, maxW, maxH) {
    if (!KB.REGISTRY[type]) return { ok: false, reason: 'unknown' };
    if (x == null || y == null) return { ok: false, reason: 'outside' };
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return { ok: false, reason: 'outside' };

    var sizes = this.sizeListFor(type, maxW, maxH);
    if (!sizes.length) return { ok: false, reason: 'tight', by: this.labelOf(this.whoAt(x, y)) };

    for (var i = 0; i < sizes.length; i++) {
      var w = sizes[i][0], h = sizes[i][1];
      var axMin = Math.max(0, x - w + 1);
      var axMax = Math.min(x, this.cols - w);
      var ayMin = Math.max(0, y - h + 1);
      var ayMax = Math.min(y, this.rows - h);
      if (axMax < axMin || ayMax < ayMin) continue;   // 这一格连最小的角都摆不开
      var cands = [];
      for (var ax = axMin; ax <= axMax; ax++) {
        for (var ay = ayMin; ay <= ayMax; ay++) {
          cands.push({ x: ax, y: ay, d: Math.abs(ax - x) + Math.abs(ay - y) });
        }
      }
      // 首选「手指那格就是左上角」，其次才是绕它一圈；同距离时先上后左
      cands.sort(function (a, b) { return a.d - b.d || a.y - b.y || a.x - b.x; });
      for (var k = 0; k < cands.length; k++) {
        if (this.canPlace(cands[k].x, cands[k].y, w, h, null)) {
          return { ok: true, x: cands[k].x, y: cands[k].y, w: w, h: h };
        }
      }
    }
    var blocked = this.whoAt(x, y);
    if (blocked) return { ok: false, reason: 'blocked', by: this.labelOf(blocked) };
    return { ok: false, reason: 'tight', by: '' };
  };

  /* 落地：尺寸和坐标都已经是判定过的事实，这里不再做任何「最接近规格」的换算。
     以前 addAt → makeItem → _closestSize 会二次吸附尺寸，判定说 4×2、
     存下来可能变成 4×3，再落不下就继续兜底——整条乱源就在这一次吸附上。 */
  Board.prototype.dropAt = function (type, x, y, w, h) {
    var def = KB.REGISTRY[type];
    if (!def) return null;
    if (!this.canPlace(x, y, w, h, null)) return null;
    var item = {
      id: uid(), type: type, x: x, y: y, w: w, h: h,
      opts: def.make ? def.make() : {},
    };
    this.layout.items.push(item);
    try { KB.__lastAdd = [type, x, y, w, h]; } catch (e) {}
    this.render();
    this.save();
    return item;
  };

  /* 从托盘拖出来、落点又刚好被占一块时，别直接丢到「第一个空位」（那是左上角），
     在落点附近找最近的一个能放下的位置——拖到哪，就在哪附近落地。 */
  Board.prototype.nearestFree = function (w, h, x0, y0) {
    var best = null, bestD = 1e9;
    for (var y = 0; y <= this.rows - h; y++) {
      for (var x = 0; x <= this.cols - w; x++) {
        if (!this.canPlace(x, y, w, h, null)) continue;
        // 纵向多算一点权重：同样的距离优先留在同一行，别为了往右挪一格跳下一行
        var d = Math.abs(x - x0) + Math.abs(y - y0) * 1.5;
        if (d < bestD) { bestD = d; best = { x: x, y: y }; }
      }
    }
    return best;
  };

  // 拖到放不下的地方时，说清楚是被谁占了，别只丢一句「放不下」
  Board.prototype.whyNot = function (item) {    if (item.x < 0 || item.y < 0 || item.x + item.w > this.cols || item.y + item.h > this.rows) {
      return '超出面板边界';
    }
    for (var i = 0; i < this.layout.items.length; i++) {
      var it = this.layout.items[i];
      if (it.id === item.id) continue;
      if (overlap(item, it)) {
        var def = (window.KB && KB.REGISTRY && KB.REGISTRY[it.type]) || null;
        return '这格被「' + ((def && def.label) || it.type) + '」占着';
      }
    }
    return '这里放不下';
  };

  Board.prototype._firstFree = function (w, h, list) {
    var items = list || this.layout.items;
    for (var y = 0; y <= this.rows - h; y++) {
      for (var x = 0; x <= this.cols - w; x++) {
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
    try { KB.__lastAdd = [type, item.x, item.y, item.w, item.h]; } catch (e) {}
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
    // 点一下就从左上角找第一个空位的话，竖屏或大色轮布局里那格常常远在下面，
    // 看着就像「我自己跑掉了」。改成从面板中心往外找最近的空位。
    var cx = Math.floor((this.cols - size[0]) / 2);
    var cy = Math.floor((this.rows - size[1]) / 2);
    var spot = this.nearestFree(size[0], size[1], cx, cy) || this._firstFree(size[0], size[1], null);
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
    if (item.x + item.w > this.cols) item.x = this.cols - item.w;
    if (item.y + item.h > this.rows) item.y = this.rows - item.h;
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

  /* 一整套透明格子铺在面板底下，只用来「命中」：拖动时用 elementsFromPoint 问浏览器
     手指压着哪一格，不再自己用 clientX/clientY 减 rect 做算术。WebView 的旋转、
     缩放、安全区只要让算术偏一格，就会出现「拖到上面、东西掉到下面」这种鬼故事
     而按钮点击却一切正常——因为按钮是浏览器自己判的命中。 */
  Board.prototype.buildMap = function () {
    var key = this.cols + 'x' + this.rows;
    if (this.mapEl && this.mapKey === key && this.mapEl.parentNode === this.root) return;
    if (this.mapEl && this.mapEl.parentNode) this.mapEl.parentNode.removeChild(this.mapEl);
    var map = document.createElement('div');
    map.className = 'cellmap';
    map.style.gridTemplateColumns = 'repeat(' + this.cols + ',1fr)';
    map.style.gridTemplateRows = 'repeat(' + this.rows + ',1fr)';
    for (var y = 0; y < this.rows; y++) {
      for (var x = 0; x < this.cols; x++) {
        var cell = document.createElement('i');
        cell.setAttribute('data-cell', x + ',' + y);
        map.appendChild(cell);
      }
    }
    this.root.appendChild(map);       // 垫在最下面，平时不接收任何事件
    this.mapEl = map;
    this.mapKey = key;
  };

  Board.prototype.setMapping = function (on) {
    if (this.root && this.root.classList) this.root.classList.toggle('mapping', !!on);
  };

  /* 返回 null 表示指针不在面板上。只有拖动期间格子层会接收命中，
     松手/取消后再关掉，免得挡住模块自己的交互。 */
  Board.prototype.cellOfPoint = function (clientX, clientY) {
    if (document.elementsFromPoint) {
      var list = document.elementsFromPoint(clientX, clientY);
      for (var i = 0; i < list.length; i++) {
        var d = list[i].getAttribute && list[i].getAttribute('data-cell');
        if (d) {
          var p = d.split(',');
          return { x: parseInt(p[0], 10), y: parseInt(p[1], 10) };
        }
      }
      if (this.mapEl && this.root.classList.contains('mapping')) {
        // 手指落在格子之间的 6px 缝里：elementsFromPoint 只命中外层 .cellmap，
        // 找不到具体的 i[data-cell]。只要点还在面板范围内，就按格子几何补算一格，
        // 别让 6px 的缝变成「拖到面板外面了」的死区。
        var r = this.root.getBoundingClientRect();
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          var c = this.cellAt(clientX, clientY);
          c.x = Math.max(0, Math.min(this.cols - 1, c.x));
          c.y = Math.max(0, Math.min(this.rows - 1, c.y));
          return c;
        }
        return null;
      }
    }
    return this.cellAt(clientX, clientY);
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

  /* 手机内的颜色同步：拖动拾色器时先让板子上其它拾色器模块立刻跟着变色，
     不等电脑回包。回包是 12Hz，还要经 Krita 色彩管理往返，看起来就是慢半拍、
     甚至被旧颜色拽回去。srcId 是发起者自己，别把颜色再塞回给它。
     color 是 {rgb, h, s, v}：h / s / v 由发起者按自己的通道给，没有就传 null。 */
  Board.prototype.syncColor = function (color, srcId) {
    this.mounts.forEach(function (m) {
      if (!m.mod || (srcId && m.item.id === srcId)) return;
      if (!m.mod.localColor) return;
      try { m.mod.localColor(color); } catch (e) { /* 单个模块出错不影响别的 */ }
    });
  };

  /* 发完颜色之后，认领自己的那一颗回包。
     为什么要认领而不是靠时间窗口：手机发 [31,5,16]，Krita 那边经过色彩管理
     可能回 [38,3,20]。这种包跟「真的在电脑上换了颜色」长得一样，光看 rgb 分不出来，
     等窗口一过它就会把面板上的色相重算一遍——肉眼看到的就是松手之后颜色自己飘了。
     所以：发出去之后第一个「跟发出去的不一样」的状态色，就是我们的回包，记下来，
     以后凡是这个值一律不落面板。 */
  Board.prototype.noteColorSent = function (rgb) {
    if (!rgb) return;
    this._echo = { sent: [rgb[0], rgb[1], rgb[2]], seen: null, at: Date.now() };
  };

  // true = 这个颜色是我们自己动作的回包（或者就是刚发出去的那个），别拿去重算面板
  Board.prototype.isOwnEcho = function (rgb) {
    var e = this._echo;
    if (!e || !rgb) return false;
    var d = function (a, b) {
      return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    };
    if (d(rgb, e.sent) <= 2) return true;              // 就是我们发的那个颜色本身
    if (e.seen) return d(rgb, e.seen) <= 2;            // 认领过的那颗回包（含色彩管理偏移）
    // 回包都是一秒内到；超过就不认领了，免得把「电脑上真换了颜色」误当回包吞掉
    if (Date.now() - e.at <= 1500) {
      e.seen = [rgb[0], rgb[1], rgb[2]];
      return true;
    }
    this._echo = null;
    return false;
  };

  Board.prototype.update = function (state) {
    this._lastState = state;
    // 后端可能一秒钟推好几次 state（笔刷大小、颜色、图层各来一条），
    // 每条都全量刷 16 个模块没必要：同一帧里的更新合并成一次，
    // 既省掉重复的样式比对，也避免一帧里排好几次绘制。
    if (this._updPending) return;
    this._updPending = true;
    var self = this;
    var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
    raf(function () {
      self._updPending = false;
      var s = self._lastState;
      self.mounts.forEach(function (m) {
        if (m.mod && m.mod.update) {
          try { m.mod.update(s); } catch (e) { /* 单个模块出错不影响其它 */ }
        }
      });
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
  // 切换状态：四种布局各存各的。目标状态还没有布局时，把现在的模块
  // 按原视觉顺序在新网格上重排一遍（opts 全部保留），而不是直接清成默认。
  Board.prototype.hasModeLayout = function (mode) {
    var m = this._store();
    var v = m && m[mode];
    return !!(v && Array.isArray(v.items) && v.items.length);
  };

  Board.prototype.refit = function (src) {
    var self = this;
    var list = (src || (this.layout && this.layout.items) || []).slice();
    // 按原来的阅读顺序放，重排后大致保持「上面的还在上面」
    list.sort(function (a, b) { return ((a.y | 0) - (b.y | 0)) || ((a.x | 0) - (b.x | 0)); });
    var out = [];
    list.forEach(function (it) {
      var def = it && KB.REGISTRY[it.type];
      if (!def) return;
      var size = self._closestSize(def, it.w | 0, it.h | 0, it);
      var w = Math.min(size[0], self.cols);
      var h = Math.min(size[1], self.rows);
      var spot = self._firstFree(w, h, out);
      if (!spot) return;   // 新网格装不下的，先留在旧布局里
      out.push({
        id: it.id || uid(), type: it.type,
        x: spot.x, y: spot.y, w: w, h: h, opts: it.opts || {},
      });
    });
    if (this.layout) this.layout.items = out;
    return out.length;
  };

  Board.prototype.setMode = function (mode) {
    if (!MODES[mode] || mode === this.mode) return false;
    var modes = this._store() || {};
    if (this.layout) {
      modes[this.mode] = this.layout;
      this._writeStore(modes);   // 先把当前这套落盘，切走再切回来还在
    }

    var saved = modes[mode];
    if (MODES[mode].device === 'tablet' && isOldTablet(saved)) saved = null;
    this.mode = mode;
    writeMode(mode);
    this._applyModeSize();
    this._syncBody();
    if (this.layout) {
      var kept = this._sanitize(saved);
      if (kept && !kept.items.length) kept = null;
      if (kept) {
        if (saved && saved.at) kept.at = saved.at;
        this.layout = kept;
      } else {
        // 目标状态没有存档（或存档一个模块都放不下）：先拿现在的模块在新网格上重排。
        // 但 12×7 塞进 4×8 会掉一大半模块，这种时候宁可给目标状态的预设，
        // 也别把用户切过去看到一块残盘。
        var src = this.layout.items;
        this.layout = { v: 4, cols: this.cols, rows: this.rows, items: [] };
        this.refit(src);
        var def = clone(this.defaultLayout());
        if (this.layout.items.length < def.items.length) this.layout = def;
      }
      this.render();
      this.save();
    } else {
      // 模块清单还没到，等 welcome 里的 load() 按新模式取。
      // 不要在这里写空 store：会把还没迁移的 v3 旧存档挡在后面。
      if (this._store()) this._writeStore(modes);
    }
    return true;
  };

  KB.MODES = MODES;
  KB.MODE_ORDER = MODE_ORDER;
  KB.DEVICES = DEVICES;
  KB.readDeviceMode = readMode;
  KB.setDeviceMode = function (mode) { if (MODES[mode]) writeMode(mode); };
  KB.hasDeviceMode = function () { return !!readMode(); };
  KB.hasStoredLayout = hasStoredLayout;
  KB.GRID = { cols: 4, rows: 8, gap: GAP };
})();
