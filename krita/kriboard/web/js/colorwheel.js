/* 取色器：3 种布局 × 4 种色彩模型，全部自绘。
 *
 * 之前的 9 种（主体形状 × 副区位置）太杂，只留下三种：
 *   三角 —— 外环 + 三角，对着 Krita 的三角拾色器
 *   方块 —— 外环 + 方块，就是原来默认那个
 *   宽幅 —— 顶条 + 铺满的方块，对着 Krita 的宽拾色器
 *
 * 4 种模型（RGB / HSV / HSL / CMYK）决定"平面用哪两个通道、副区是哪一条通道"：
 *   HSV  → 平面 S×V，副区 H
 *   HSL  → 平面 S×L，副区 H
 *   RGB  → 平面 R×G，副区 B
 *   CMYK → 平面 C×M，副区 Y（K 恒为 0）
 * 内部唯一真值仍然是 HSV，其它模型都是临时换算出来的；
 * 松手时把原始 HSX 浮点交给后端，由 Krita 原生颜色链路写入。
 *
 * 形状只听手机这边：面板上写的就是「独立调节显示面板，不与电脑同步」。
 * 电脑的 [advancedColorSelector] 配置仍然从后端推过来，但不再覆盖手机的选择
 * （applyRemote 留着，需要时可以手动接回去）。
 */

(function () {
  'use strict';

  /* ---------------- 颜色数学 ---------------- */

  function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }

  function hsv2rgbInto(out, h, s, v) {
    h = ((h % 360) + 360) % 360;
    var c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    out[0] = Math.round((r + m) * 255);
    out[1] = Math.round((g + m) * 255);
    out[2] = Math.round((b + m) * 255);
    return out;
  }

  function rgb2hsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    var h = 0;
    if (d > 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    return [h, max === 0 ? 0 : d / max, max];
  }

  /* 色度 = max - min = s × v。低于这个值时 RGB 反解出的色相已经不可信：
     8 位量化下 d 只有两三个数，差 1 就能让 h 转几十度。 */
  var CHROMA_MIN = 0.18;

  function chromaOf(hsv) { return hsv[1] * hsv[2]; }

  // 两个角度之间的最短差，带符号，范围 (-180, 180]
  function hueDiff(a, b) {
    return (((a - b + 540) % 360) + 360) % 360 - 180;
  }

  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    var l = (max + min) / 2, h = 0, s = 0;
    if (d > 0) {
      s = l === 0 || l === 1 ? 0 : d / (1 - Math.abs(2 * l - 1));
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    return [h, s, l];
  }

  // HSV → HSL 的 l / s（比走 RGB 往返快，也更稳）
  function hsvToL(s, v) { return v * (1 - s / 2); }

  function hsvToHslS(s, v) {
    var l = hsvToL(s, v);
    if (l <= 0 || l >= 1) return 0;
    return (v - l) / Math.min(l, 1 - l);
  }

  /* ---------------- 通道读写 ----------------
   * st 是就地改的 {h:0-360, s:0-1, v:0-1}。通道名取自模型三元组。 */

  var _rgbTmp = [0, 0, 0];

  function getCh(st, name) {
    switch (name) {
      case 'H': return (((st.h % 360) + 360) % 360) / 360;
      case 'S': return st.s;
      case 'V': return st.v;
      case 'L': return hsvToL(st.s, st.v);
    }
    hsv2rgbInto(_rgbTmp, st.h, st.s, st.v);
    switch (name) {
      case 'R': return _rgbTmp[0] / 255;
      case 'G': return _rgbTmp[1] / 255;
      case 'B': return _rgbTmp[2] / 255;
      case 'C': return 1 - _rgbTmp[0] / 255;
      case 'M': return 1 - _rgbTmp[1] / 255;
      case 'Y': return 1 - _rgbTmp[2] / 255;
    }
    return 0;
  }

  function applyCh(st, name, val, keepHue) {
    val = clamp01(val);
    switch (name) {
      case 'H': st.h = val * 360; return;
      case 'S': st.s = val; return;
      case 'V': st.v = val; return;
      case 'L': {
        var sHsl = hsvToHslS(st.s, st.v);
        var l2 = val;
        var vNew = l2 + sHsl * Math.min(l2, 1 - l2);
        st.v = clamp01(vNew);
        st.s = vNew <= 0 ? 0 : clamp01(2 * (1 - l2 / vNew));
        return;
      }
    }
    hsv2rgbInto(_rgbTmp, st.h, st.s, st.v);
    var r = _rgbTmp[0], g = _rgbTmp[1], b = _rgbTmp[2];
    if (name === 'R') r = val * 255;
    else if (name === 'G') g = val * 255;
    else if (name === 'B') b = val * 255;
    else if (name === 'C') r = (1 - val) * 255;
    else if (name === 'M') g = (1 - val) * 255;
    else if (name === 'Y') b = (1 - val) * 255;
    var hsv = rgb2hsv(r, g, b);
    // keepHue：手指在 RGB / CMYK 平面上拖动时，只该改通道，色相不能被
    // 反解误差带跑（暗部尤其明显）。平面逐像素绘制不传这个，
    // 否则重新合成的 RGB 对不上刚写进去的通道。
    if (!keepHue || chromaOf(hsv) >= 0.12) st.h = hsv[0];
    st.s = hsv[1]; st.v = hsv[2];
  }

  /* ---------------- 3 种布局 ---------------- */

  var PRESETS = [
    { id: 'triangle', name: '三角', main: 'triangle', sub: 'ring' },
    { id: 'square', name: '方块', main: 'square', sub: 'ring' },
    { id: 'wide', name: '宽幅', main: 'wide', sub: 'bar' },
  ];

  var PRESET_BY_ID = {};
  PRESETS.forEach(function (p) { PRESET_BY_ID[p.id] = p; });

  // 老布局的 id 还活着（存在 opts 里的、面板缓存的），统一折到新的三种上
  var PRESET_ALIAS = {
    'ring-triangle': 'triangle', 'bar-triangle': 'triangle', 'side-triangle': 'triangle',
    'ring-square': 'square',
    'bar-square': 'wide', 'side-square': 'wide',
    'ring-wheel': 'square', 'bar-wheel': 'wide', 'side-wheel': 'wide',
  };

  var MODELS = ['hsv', 'hsl', 'rgb', 'cmyk'];
  // plane：方块/三角的两个轴；wheel：圆盘的角度轴、半径轴；sub：环/条那条
  var MODEL_CH = {
    hsv: { plane: ['S', 'V'], wheel: ['H', 'S'], sub: 'H' },
    hsl: { plane: ['S', 'L'], wheel: ['H', 'S'], sub: 'H' },
    rgb: { plane: ['R', 'G'], wheel: ['R', 'G'], sub: 'B' },
    cmyk: { plane: ['C', 'M'], wheel: ['C', 'M'], sub: 'Y' },
  };
  var MODEL_LABEL = {
    hsv: 'HSV / HSL', hsl: 'HSL / HSV', rgb: 'RGB / 透明度', cmyk: 'CMYK / 透明度',
  };

  /* ---------------- 主体 ---------------- */

  function Picker(host, opts) {
    this.host = host;
    this.o = Object.assign({ onChange: null, dir: 1, rot: 0 }, opts || {});
    this.dir = this.o.dir === -1 ? -1 : 1;
    this.rot = ((Number(this.o.rot) || 0) % 360 + 360) % 360;

    this.preset = PRESET_BY_ID.square;   // 默认方块（用户习惯的那个）
    this.model = 'hsv';

    this.h = 0; this.s = 0.7; this.v = 0.78;
    this._dragging = false;
    this._zone = null;
    this._pointerId = null;
    this._winMove = null;
    this._winUp = null;
    this._winTouch = null;
    this._lastPointerAt = 0;
    this._lastRaw = 0;
    this._cont = 0;
    this._localAt = 0;
    this._planeDirty = true;
    this._st = { h: 0, s: 0, v: 0 };
    this._rgb3 = [0, 0, 0];

    this.wrap = document.createElement('div');
    this.wrap.className = 'wheel';
    this.canvas = document.createElement('canvas');
    this.wrap.appendChild(this.canvas);
    host.appendChild(this.wrap);
    this.ctx = this.canvas.getContext('2d');

    this._bind();
    this._ro = new ResizeObserver(this.resize.bind(this));
    this._ro.observe(this.wrap);
    this.resize();
  }

  Picker.prototype.setDir = function (d) {
    var next = d === -1 ? -1 : 1;
    if (next === this.dir) return;
    this.dir = next;
    this._paintSub();
    this.draw();
  };

  Picker.prototype.setRot = function (r) {
    var next = ((Number(r) || 0) % 360 + 360) % 360;
    if (next === this.rot) return;
    this.rot = next;
    this._paintSub();
    this.draw();
  };

  Picker.prototype.setPreset = function (id) {
    var p = PRESET_BY_ID[PRESET_ALIAS[id] || id];
    if (!p || p === this.preset) return;
    this.preset = p;
    this._geo();
  };

  Picker.prototype.presetId = function () { return this.preset.id; };

  Picker.prototype.setModel = function (m) {
    if (MODELS.indexOf(m) < 0 || m === this.model) return;
    this.model = m;
    this._geo();
  };

  Picker.prototype.modelId = function () { return this.model; };

  /* 电脑上的配置变了：三角就给三角，其余全落到宽幅。
     返回是否真的换了，前端据此决定要不要提示。 */
  Picker.prototype.applyRemote = function (cfg) {
    if (!cfg) return false;
    var want = cfg.main === 'triangle' ? PRESET_BY_ID.triangle
      : (cfg.main === 'square' ? PRESET_BY_ID.square : PRESET_BY_ID.wide);
    if (!want || want === this.preset) return false;
    this.preset = want;
    this._geo();
    return true;
  };

  Picker.prototype.resize = function () {
    var w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.w = w; this.hh = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this._geo();
  };

  // 改尺寸时模块会被重新挂载：旧的 ResizeObserver 要断开，别守着已经丢掉的画布
  Picker.prototype.destroy = function () {
    if (this._ro) {
      try { this._ro.disconnect(); } catch (e) { /* 忽略 */ }
      this._ro = null;
    }
  };

  /* 算几何：副区（环 / 顶条 / 侧条）占掉一条，主体在剩下的框里取最大内接形状 */
  Picker.prototype._geo = function () {
    var w = this.w, h = this.hh;
    if (!w || !h) return;
    var p = this.preset;
    var pad = 1;
    var W = w - pad * 2, H = h - pad * 2;
    var box, sub;

    if (p.sub === 'ring') {
      var R = Math.min(W, H) / 2;
      var ringW = Math.max(12, R * 0.16);
      var inner = (R - ringW) * 1.32;
      box = { x: w / 2 - inner / 2, y: h / 2 - inner / 2, w: inner, h: inner };
      sub = { kind: 'ring', cx: w / 2, cy: h / 2, R: R, w: ringW };
    } else if (p.sub === 'bar') {
      var bh = Math.max(14, Math.min(H * 0.26, 36));
      var gap = 6;
      box = { x: pad, y: pad + bh + gap, w: W, h: H - bh - gap };
      sub = { kind: 'bar', x: pad, y: pad, w: W, h: bh };
    } else {
      var bw = Math.max(14, Math.min(W * 0.26, 36));
      var gap2 = 6;
      box = { x: pad + bw + gap2, y: pad, w: W - bw - gap2, h: H };
      sub = { kind: 'side', x: pad, y: pad, w: bw, h: H };
    }

    var ax, ay, aw, ah;
    if (p.main === 'wide') {
      // 宽幅：不内接正方形，副区之外的地方全给它，宽扁的模块也能铺满
      ax = box.x; ay = box.y; aw = box.w; ah = box.h;
    } else if (p.main === 'square') {
      var side = Math.min(box.w, box.h);
      ax = box.x + (box.w - side) / 2;
      ay = box.y + (box.h - side) / 2;
      aw = ah = side;
    } else if (p.main === 'wheel') {
      var r2 = Math.min(box.w, box.h) / 2;
      ax = box.x + box.w / 2 - r2;
      ay = box.y + box.h / 2 - r2;
      aw = ah = r2 * 2;
    } else {
      // 三角：等边三角内接在环内圆里——顶点贴内圆顶、底边落在圆心下方 rIn/2。
      // 之前按「内接正方形再缩一圈」算，出来又瘦又小，比 Krita 原版差一截。
      var rIn = sub.kind === 'ring' ? (sub.R - sub.w) : Math.min(W, H) / 2;
      var th = Math.min(rIn * 1.5, H - pad * 2);
      var tw = th * 1.1547;                 // 等边三角形：底 = 高 × 2/√3
      if (tw > W - pad * 2) { tw = W - pad * 2; th = tw / 1.1547; }
      ax = w / 2 - tw / 2;
      ay = h / 2 - rIn;
      if (ay + th > h - pad) ay = h - pad - th;   // 扁模块兜底
      if (ay < pad) ay = pad;
      aw = tw; ah = th;
    }

    this.g = { ax: ax, ay: ay, aw: aw, ah: ah, shape: p.main, sub: sub, box: box };
    this._paintSub();
    this._planeDirty = true;
    this._paintPlane();
    this.draw();
  };

  /* 当前形状下三个通道的分配：[x轴, y轴, 副区] */
  Picker.prototype._chans = function () {
    var m = MODEL_CH[this.model] || MODEL_CH.hsv;
    var two = (this.g && this.g.shape === 'wheel') ? m.wheel : m.plane;
    return [two[0], two[1], m.sub];
  };

  /* 主体平面：离屏画，再拉伸贴上（比逐像素铺整块快一个量级）。
     以前固定 64×64，三角的斜边放大四五倍后台阶特别明显；
     现在按实际显示尺寸给纹理，384 封顶，缩小绘制时边缘就平了。 */
  Picker.prototype._paintPlane = function () {
    var g = this.g;
    if (!g) return;
    var N = Math.min(384, Math.max(96, Math.round(Math.max(g.aw, g.ah) * Math.min(this.dpr || 1, 2))));
    if (!this._plane || this._plane.width !== N) {
      this._plane = document.createElement('canvas');
      this._plane.width = N; this._plane.height = N;
      this._planeCtx = this._plane.getContext('2d');
    }
    var img = this._planeCtx.createImageData(N, N);
    var d = img.data;
    var ch = this._chans();
    var xc = ch[0], yc = ch[1];
    var st = this._st;
    var h0 = this.h, s0 = this.s, v0 = this.v;
    var out = this._rgb3;
    var i = 0;
    // 三角按 Krita 的老规矩画：顶点纯色、左下黑、右下白。
    // 不能像方块那样把两个通道线性铺进三角——顶点那一行会铺满整条边，
    // 而且顶点会变成"半饱和"的灰调，看起来颜色就是淡的。
    if (g.shape === 'triangle') {
      var pure = [0, 0, 0];
      hsv2rgbInto(pure, h0, 1, 1);
      for (var ty = 0; ty < N; ty++) {
        var dyn = ty / (N - 1);          // 0 = 顶点
        var wid = dyn;                    // 该行三角的宽度占比
        var xl = 0.5 * (1 - dyn);
        for (var tx = 0; tx < N; tx++) {
          var txn = tx / (N - 1);
          var tu = wid < 1e-5 ? 0.5 : (txn - xl) / wid;
          if (tu < -0.02 || tu > 1.02) {
            // 三角外面给全透明，别铺黑——拉大之后裁剪边缘会露出一圈黑牙
            d[i++] = 0; d[i++] = 0; d[i++] = 0; d[i++] = 0;
            continue;
          }
          tu = tu < 0 ? 0 : (tu > 1 ? 1 : tu);
          var wA = 1 - dyn, wC = tu * dyn;
          d[i++] = Math.round(wA * pure[0] + wC * 255);
          d[i++] = Math.round(wA * pure[1] + wC * 255);
          d[i++] = Math.round(wA * pure[2] + wC * 255);
          d[i++] = 255;
        }
      }
      this._planeCtx.putImageData(img, 0, 0);
      this._planeDirty = false;
      this._baseDirty = true;
      return;
    }
    for (var y = 0; y < N; y++) {
      var vv = 1 - y / (N - 1);
      for (var x = 0; x < N; x++) {
        var xn = x / (N - 1);
        st.h = h0; st.s = s0; st.v = v0;
        applyCh(st, xc, xn);
        applyCh(st, yc, vv);
        hsv2rgbInto(out, st.h, st.s, st.v);
        d[i++] = out[0]; d[i++] = out[1]; d[i++] = out[2]; d[i++] = 255;
      }
    }
    this._planeCtx.putImageData(img, 0, 0);
    this._planeDirty = false;
    this._baseDirty = true;
  };

  /* 副区：环用 360 段拼，条用 48 段渐变 —— 都不依赖 conic-gradient */
  Picker.prototype._paintSub = function () {
    var g = this.g;
    if (!g) return;
    var dpr = this.dpr;
    var cv = document.createElement('canvas');
    cv.width = Math.round(this.w * dpr);
    cv.height = Math.round(this.hh * dpr);
    var c = cv.getContext('2d');
    c.scale(dpr, dpr);

    var subCh = this._chans()[2];
    var st = this._st;
    var out = this._rgb3;
    var s = g.sub;

    // 色带 / 色环的底色不能拿当前颜色来铺：色相环要的是纯色相，
    // 用当前的 S、V 去铺，环就变成一圈发灰的粉彩，越暗的颜色越明显。
    // 规则：走 H 的环/条钉死 S=1 V=1；走 S 的条 V=1；走 V 的条保持当前的 S。
    var b = this._subBase(subCh);
    var h0 = b[0], s0 = b[1], v0 = b[2];

    if (s.kind === 'ring') {
      var rMid = s.R - s.w / 2;
      c.lineWidth = s.w;
      for (var i = 0; i < 360; i++) {
        var t = i / 360;
        st.h = h0; st.s = s0; st.v = v0;
        applyCh(st, subCh, t);
        hsv2rgbInto(out, st.h, st.s, st.v);
        var mid = this._angle(i);
        c.beginPath();
        c.arc(s.cx, s.cy, rMid, mid - 0.011, mid + 0.011);
        c.strokeStyle = 'rgb(' + out[0] + ',' + out[1] + ',' + out[2] + ')';
        c.stroke();
      }
    } else {
      var hor = s.kind === 'bar';
      var grd = hor
        ? c.createLinearGradient(s.x, 0, s.x + s.w, 0)
        : c.createLinearGradient(0, s.y, 0, s.y + s.h);
      var steps = 48;
      for (var k = 0; k <= steps; k++) {
        var tt = k / steps;
        st.h = h0; st.s = s0; st.v = v0;
        applyCh(st, subCh, tt);
        hsv2rgbInto(out, st.h, st.s, st.v);
        grd.addColorStop(tt, 'rgb(' + out[0] + ',' + out[1] + ',' + out[2] + ')');
      }
      c.fillStyle = grd;
      c.fillRect(s.x, s.y, s.w, s.h);
    }
    this._sub = cv;
    this._baseDirty = true;
  };

  /* 副区铺色时的基色 [h, s, v] */
  Picker.prototype._subBase = function (ch) {
    var h = this.h, s = this.s, v = this.v;
    if (ch === 'H') { s = 1; v = 1; }
    else if (ch === 'S') { v = 1; }
    return [h, s, v];
  };

  // 色相 → 画布角度；dir / rot 用来对齐各家不一样的起手位置
  Picker.prototype._angle = function (deg) {
    return (180 + this.dir * deg + this.rot) * Math.PI / 180;
  };

  Picker.prototype._degOf = function (raw) {
    return this.dir * (raw - 180 - this.rot);
  };

  /* 静态底（副区 + 色板 + 描边）离屏画一次，之后每帧只贴一张图。
     原来每次指针移动都要 clear 整块画布、再重贴副区和色板、再描一遍边，
     平板上一帧要多花十几毫秒；现在只剩一次 drawImage 加两个光标圈。 */
  Picker.prototype._renderBase = function () {
    var g = this.g;
    if (!g) return;
    if (!this._base) this._base = document.createElement('canvas');
    if (this._base.width !== this.canvas.width || this._base.height !== this.canvas.height) {
      this._base.width = this.canvas.width;
      this._base.height = this.canvas.height;
    }
    var bc = this._base.getContext('2d');
    var dpr = this.dpr;
    bc.setTransform(1, 0, 0, 1, 0, 0);
    bc.clearRect(0, 0, this._base.width, this._base.height);
    bc.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this._sub) bc.drawImage(this._sub, 0, 0, this.w, this.hh);
    bc.save();
    this._pathShape(bc, g);
    bc.clip();
    bc.imageSmoothingEnabled = true;
    bc.drawImage(this._plane, g.ax, g.ay, g.aw, g.ah);
    bc.strokeStyle = 'rgba(255,255,255,.16)';
    bc.lineWidth = 1;
    this._pathShape(bc, g);
    bc.stroke();
    bc.restore();
    this._baseDirty = false;
  };

  Picker.prototype.draw = function () {
    var g = this.g, ctx = this.ctx, dpr = this.dpr;
    if (!g) return;
    if (this._planeDirty) this._paintPlane();
    if (this._baseDirty || !this._base) this._renderBase();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this._base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 标记
    var s = g.sub;
    var subCh = this._chans()[2];
    if (s.kind === 'ring') {
      var t = getCh(this._stOf(), subCh);
      var ang = this._angle(t * 360);
      var rMid = s.R - s.w / 2;
      this._thumb(ctx, s.cx + Math.cos(ang) * rMid, s.cy + Math.sin(ang) * rMid, s.w * 0.52);
    } else {
      var tv = getCh(this._stOf(), subCh);
      var px = s.kind === 'bar' ? s.x + tv * s.w : s.x + s.w / 2;
      var py = s.kind === 'bar' ? s.y + s.h / 2 : s.y + tv * s.h;
      this._thumb(ctx, px, py, Math.min(s.w, s.h) * 0.34);
    }

    var uv = this._curUV();
    var p = this._uvToXY(uv[0], uv[1]);
    this._thumb(ctx, p.x, p.y, 9);
  };

  Picker.prototype._stOf = function () {
    var st = this._st;
    st.h = this.h; st.s = this.s; st.v = this.v;
    return st;
  };

  Picker.prototype._pathShape = function (ctx, g) {
    ctx.beginPath();
    if (g.shape === 'wheel') {
      ctx.arc(g.ax + g.aw / 2, g.ay + g.ah / 2, g.aw / 2, 0, Math.PI * 2);
    } else if (g.shape === 'triangle') {
      ctx.moveTo(g.ax + g.aw / 2, g.ay);
      ctx.lineTo(g.ax + g.aw, g.ay + g.ah);
      ctx.lineTo(g.ax, g.ay + g.ah);
      ctx.closePath();
    } else {
      ctx.rect(g.ax, g.ay, g.aw, g.ah);
    }
  };

  Picker.prototype._thumb = function (ctx, x, y, r) {
    r = Math.max(4, Math.min(r, 12));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,.5)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  };

  /* 当前颜色在平面上的 (u,v) */
  Picker.prototype._curUV = function () {
    if (this.g && this.g.shape === 'triangle') {
      // 三角是「纯色 / 黑 / 白」三顶点，用 HSV 的三个量反推重心：
      // 画的时候 y（顶点→底边）满足 wA = 1-y、wC = tu*y，
      // 解出来 y = 1 - s*v，纵向位置就是 1-y = s*v；
      // u = v(1-s)/(1-sv)。之前第二分量直接写了 v，标记会往高处飘。
      var v = this.v, s = this.s;
      var den = 1 - s * v;
      return [den > 1e-5 ? v * (1 - s) / den : 0.5, s * v];
    }
    var st = this._stOf();
    var ch = this._chans();
    return [getCh(st, ch[0]), getCh(st, ch[1])];
  };

  /* 平面 (u,v) → 画布坐标 */
  Picker.prototype._uvToXY = function (u, v) {
    var g = this.g;
    if (g.shape === 'wheel') {
      var ang = this._angle(u * 360);
      var r = v * (g.aw / 2);
      return { x: g.ax + g.aw / 2 + Math.cos(ang) * r, y: g.ay + g.ah / 2 + Math.sin(ang) * r };
    }
    if (g.shape === 'triangle') {
      // v=1 顶点，v=0 底边；该行的左边界在左侧边上，宽度就是 v
      var y = 1 - v;
      var x = 0.5 * (1 - y) + u * y;
      return { x: g.ax + x * g.aw, y: g.ay + y * g.ah };
    }
    return { x: g.ax + u * g.aw, y: g.ay + (1 - v) * g.ah };
  };

  /* 画布坐标 → 平面 (u,v)。
     clampEdge=true 时越界会贴到边缘（拖出模块继续取色用），否则点空返回 null */
  Picker.prototype._xyToUV = function (px, py, clampEdge) {
    var g = this.g;
    if (g.shape === 'wheel') {
      var dx = px - (g.ax + g.aw / 2), dy = py - (g.ay + g.ah / 2);
      var r = Math.sqrt(dx * dx + dy * dy), R = g.aw / 2;
      if (R <= 0) return null;
      if (r > R && !clampEdge) return null;
      var raw = Math.atan2(dy, dx) * 180 / Math.PI;
      var deg = this._degOf(raw);
      var u = ((deg % 360) + 360) % 360 / 360;
      return [u, clamp01(r / R)];
    }
    var x = (px - g.ax) / g.aw, y = (py - g.ay) / g.ah;
    if (g.shape === 'triangle') {
      if (!clampEdge && (y < 0 || y > 1)) return null;
      y = clamp01(y);
      var wid = y;                       // 该行三角宽度
      var xl = 0.5 * (1 - y);
      var tu = wid < 1e-5 ? 0.5 : (x - xl) / wid;
      if (clampEdge) tu = clamp01(tu);
      else if (tu < -0.04 || tu > 1.04) return null;
      return [clamp01(tu), clamp01(1 - y)];
    }
    if (clampEdge) {
      x = clamp01(x); y = clamp01(y);
    } else if (x < 0 || x > 1 || y < 0 || y > 1) {
      return null;
    }
    return [clamp01(x), clamp01(1 - y)];
  };

  /* ---------------- 交互 ---------------- */

  Picker.prototype._hit = function (px, py) {
    var g = this.g;
    if (!g) return null;
    var s = g.sub;
    if (s.kind === 'ring') {
      var dx = px - s.cx, dy = py - s.cy;
      var r = Math.sqrt(dx * dx + dy * dy);
      if (r >= s.R - s.w - 2 && r <= s.R + 6) return { zone: 'sub' };
      return this._xyToUV(px, py) ? { zone: 'main' } : null;
    }
    if (px >= s.x - 4 && px <= s.x + s.w + 4 && py >= s.y - 4 && py <= s.y + s.h + 4) {
      return { zone: 'sub' };
    }
    return this._xyToUV(px, py) ? { zone: 'main' } : null;
  };

  Picker.prototype._bind = function () {
    var self = this;

    function localXY(cx, cy) {
      var r = self.canvas.getBoundingClientRect();
      return { x: cx - r.left, y: cy - r.top };
    }
    function local(e) { return localXY(e.clientX, e.clientY); }
    function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

    function assignSub(p) {
      var s = self.g.sub;
      var t;
      if (s.kind === 'ring') {
        var raw = Math.atan2(p.y - s.cy, p.x - s.cx) * 180 / Math.PI;
        var deg = self._degOf(raw);
        t = (((deg % 360) + 360) % 360) / 360;
      } else if (s.kind === 'bar') {
        t = clamp01((p.x - s.x) / s.w);
      } else {
        t = clamp01((p.y - s.y) / s.h);
      }
      var sch = self._chans()[2];
      var st = self._stOf();
      applyCh(st, sch, t);
      if (sch === 'H') self._hTouchedAt = Date.now();
      self._syncFromSt();
      self._planeDirty = true;
    }

    function assignMain(p, edge) {
      var uv = self._xyToUV(p.x, p.y, edge);
      if (!uv) return;
      if (self.g.shape === 'triangle') {
        // 三角是「纯色 / 黑 / 白」，按重心混出 RGB 再反解回 HSV
        var pure = [0, 0, 0];
        hsv2rgbInto(pure, self.h, 1, 1);
        var wA = uv[1], wC = uv[0] * (1 - uv[1]);
        var r = wA * pure[0] + wC * 255;
        var gg = wA * pure[1] + wC * 255;
        var bb = wA * pure[2] + wC * 255;
        var hsv = rgb2hsv(r, gg, bb);
        // 三角底边（黑角和白角之间）色度极低，那里的色相是算出来的噪声。
        // 只有明确离开底边、并且颜色本身够纯时才改色相；
        // 只是淡一点的话，要求新色相跟原来差得不多。
        if (chromaOf(hsv) >= CHROMA_MIN) {
          var dh = Math.abs(hueDiff(hsv[0], self.h));
          // 暗部（三角靠底边）一律不拿反推的色相改针：那里 RGB 差 1 就是十几度，
          // 每挪一像素把针往反推值上拽一下，看起来就是针在慢慢飘。
          var bright = Math.max(r, gg, bb) >= 96;
          if (bright && (chromaOf(hsv) >= 0.40 || dh <= 12)) {
            self.h = hsv[0];
            self._hTouchedAt = Date.now();
            self._planeDirty = true;
          }
        }
        self.s = clamp01(hsv[1]);
        self.v = clamp01(hsv[2]);
        return;
      }
      var ch = self._chans();
      var st = self._stOf();
      applyCh(st, ch[0], uv[0], true);
      applyCh(st, ch[1], uv[1], true);
      self._syncFromSt();
    }

    /* 唯一落点入口：canvas 事件、window 兜底、touch 兜底都从这里进来 */
    function applyPoint(cx, cy, edge) {
      if (!self._dragging) return;
      var p = localXY(cx, cy);
      if (self._zone === 'sub') assignSub(p);
      else assignMain(p, edge);
      self.draw();
      self._fire(false);
    }

    function down(e) {
      if (e.button != null && e.button !== 0) return;
      if (!self.g) self.resize();
      if (!self.g) return;
      var p = local(e);
      var hit = self._hit(p.x, p.y);
      if (!hit) return;
      self._dragging = true;
      self._zone = hit.zone;
      self._pointerId = e.pointerId;
      try { self.canvas.setPointerCapture(e.pointerId); } catch (err) {}
      // 手指滑出模块、滑到别的模块上、甚至滑到屏幕边缘，都要接着取色。
      // 只靠 setPointerCapture 在手机上不够稳（系统手势一插手就没有 move 了），
      // 所以同时挂 window 的 pointer/touch 兜底，抬手指时拆掉。
      attachWindow();
      applyPoint(e.clientX, e.clientY, false);
      e.preventDefault();
    }

    function move(e) {
      if (!self._dragging) return;
      // window 上的兜底会收到所有手指，只认按下去的那一根
      if (e.pointerId != null && self._pointerId != null && e.pointerId !== self._pointerId) return;
      self._lastPointerAt = now();
      applyPoint(e.clientX, e.clientY, true);
      // 星星：每次移动都喂一下位置，走够了才拨下一颗
      if (KB.sfx && KB.sfx.voice) KB.sfx.voice('colorwheel').set((self.h || 0) / 360, self.s || 0, self.v || 0);
      if (e.cancelable) e.preventDefault();
    }

    /* 原生 touch 兜底：老 WebView 的 pointer 事件在手指移出元素后可能直接断供，
       touch 事件只要 touch-action:none 就一路都收得到 */
    function touchMove(e) {
      if (!self._dragging) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (now() - self._lastPointerAt < 16) return;   // 这次移动 pointer 已经处理过了
      applyPoint(e.touches[0].clientX, e.touches[0].clientY, true);
      if (KB.sfx && KB.sfx.voice) KB.sfx.voice('colorwheel').set((self.h || 0) / 360, self.s || 0, self.v || 0);
      if (e.cancelable) e.preventDefault();
    }

    function up() {
      if (!self._dragging) return;
      self._dragging = false;
      self._zone = null;
      self._pointerId = null;
      detachWindow();
      self._fire(true);
      // 抬手就淡出，不留尾巴
      if (KB.sfx && KB.sfx.voiceStop) KB.sfx.voiceStop('colorwheel');
    }

    function attachWindow() {
      if (self._winMove) return;
      self._winMove = function (ev) { move(ev); };
      self._winUp = function (ev) { up(ev); };
      self._winTouch = function (ev) { touchMove(ev); };
      window.addEventListener('pointermove', self._winMove, { capture: true, passive: false });
      window.addEventListener('pointerup', self._winUp, { capture: true });
      window.addEventListener('pointercancel', self._winUp, { capture: true });
      window.addEventListener('touchmove', self._winTouch, { capture: true, passive: false });
      window.addEventListener('touchend', self._winUp, { capture: true });
      window.addEventListener('touchcancel', self._winUp, { capture: true });
      window.addEventListener('blur', self._winUp);
    }

    function detachWindow() {
      if (!self._winMove) return;
      window.removeEventListener('pointermove', self._winMove, { capture: true });
      window.removeEventListener('pointerup', self._winUp, { capture: true });
      window.removeEventListener('pointercancel', self._winUp, { capture: true });
      window.removeEventListener('touchmove', self._winTouch, { capture: true });
      window.removeEventListener('touchend', self._winUp, { capture: true });
      window.removeEventListener('touchcancel', self._winUp, { capture: true });
      window.removeEventListener('blur', self._winUp);
      self._winMove = null;
      self._winUp = null;
      self._winTouch = null;
    }

    this.canvas.addEventListener('pointerdown', down);
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
  };

  Picker.prototype._syncFromSt = function () {
    // 注意：这里不能调 _stOf()，那会把 _st 重置成旧的 h/s/v，
    // 刚 applyCh 进去的通道值就全丢了
    var st = this._st;
    this.h = ((st.h % 360) + 360) % 360;
    this.s = clamp01(st.s);
    this.v = clamp01(st.v);
    this._planeDirty = true;
  };

  Picker.prototype.rgb = function () {
    var out = [0, 0, 0];
    hsv2rgbInto(out, this.h, this.s, this.v);
    return out;
  };

  Picker.prototype.setRGB = function (rgb) {
    if (this._dragging || !rgb) return;
    var now = Date.now();
    // 松手之后回来的包，就是我们自己刚发出去的那个颜色（Krita 色彩管理
    // 可能把它挪一两个数）。面板本来就停在这个颜色上，别照着回包重算一遍——
    // 低明度下这一步会把针甩到别的色相上。不看时间窗口，晚到的也算。
    var sent = this._sentRgb;
    if (sent && Math.abs(rgb[0] - sent[0]) <= 3 && Math.abs(rgb[1] - sent[1]) <= 3 && Math.abs(rgb[2] - sent[2]) <= 3) {
      this._lastRGB = [rgb[0], rgb[1], rgb[2]];
      return;
    }
    // 刚推上去的颜色回传会有色彩空间的细微差异，短时间内不理，
    // 免得手指还没抬起来就被服务器纠正。1200ms 覆盖抬手后那几帧回传。
    if (this._localAt && now - this._localAt < 1200) return;
    var last = this._lastRGB;
    if (last && last[0] === rgb[0] && last[1] === rgb[1] && last[2] === rgb[2]) return;
    this._lastRGB = [rgb[0], rgb[1], rgb[2]];

    var hsv = rgb2hsv(rgb[0], rgb[1], rgb[2]);
    var cur = this.rgb();
    var delta = Math.max(
      Math.abs(rgb[0] - cur[0]),
      Math.abs(rgb[1] - cur[1]),
      Math.abs(rgb[2] - cur[2])
    );
    var hLocked = this._hTouchedAt && now - this._hTouchedAt < 3000;
    var oldH = this.h, oldS = this.s, oldV = this.v;

    // 色相只认「电脑那边确实换了颜色」这一种情况。
    // 同一个颜色经 Krita 色彩管理往返，通道值能差三四十；在暗部、灰部
    // 用这种回传反解色相，结果就是随机数。所以要同时满足：
    // 跟面板当前颜色差得够远（70/255），且新颜色本身有明确色彩倾向。
    if (!hLocked && delta >= 70 && chromaOf(hsv) >= 0.22) this.h = hsv[0];

    // s / v 同样只在大幅变化时同步。色彩管理往返那一两个数的差，
    // 在暗部会被放大成肉眼可见的明度跳变，整块平面跟着重画就是「闪」。
    // 48 这个线高于同一颜色的往返误差，低于真正换色的幅度。
    if (delta >= 48) {
      this.s = hsv[1];
      this.v = hsv[2];
    }

    // 三个通道都没动就到此为止。后端 12Hz 一直推，色彩管理带来的
    // 一两个数值差会每帧触发整块平面重算，看起来就是一直闪。
    if (this.h === oldH && this.s === oldS && this.v === oldV) return;

    this._planeDirty = true;
    this._paintPlane();
    this.draw();
  };

  /* 兄弟模块（量化拾色器）拖出来的颜色：同机同步。
     不走 setRGB 那套「回包校正」的阈值——那些阈值是给 Krita 色彩管理往返用的。
     c 是 {rgb, h, s, v}：h 有值就直接用，绝不从 RGB 反推。
     低明度下 RGB 只差一两个数，反推出来的色相能跳十几度——色相环的针就是那样抖起来的。 */
  Picker.prototype.setLocalRGB = function (c) {
    if (this._dragging || !c) return;
    var rgb = c.rgb || c;
    var h, s, v;
    if (c.h != null) {
      h = ((c.h % 360) + 360) % 360;
      s = c.s != null ? clamp01(c.s) : this.s;
      v = c.v != null ? clamp01(c.v) : this.v;
    } else {
      // 对方没有色相通道：只有颜色本身又亮又浓时，RGB 反推的色相才靠得住。
      // 20/255 那条线太松了——明度一低，差 1 就能让色相转十几度，针就是那样抖起来的。
      // 宁可针不动，也不要在暗部猜色相。
      var mx = Math.max(rgb[0], rgb[1], rgb[2]), mn = Math.min(rgb[0], rgb[1], rgb[2]);
      var trusted = (mx - mn >= 64) && (mx >= 96);
      var hsv = rgb2hsv(rgb[0], rgb[1], rgb[2]);
      h = trusted ? hsv[0] : this.h;
      s = clamp01(hsv[1]);
      v = clamp01(hsv[2]);
    }
    var oh = this.h, os = this.s, ov = this.v;
    this.h = h;
    this.s = s;
    this.v = v;
    // 顺手把回包窗口推开：拖动中电脑一直在推旧颜色，不挡就会被拽回去
    this._localAt = Date.now();
    this._lastRGB = [rgb[0], rgb[1], rgb[2]];
    if (this.h === oh && this.s === os && this.v === ov) return;
    this._planeDirty = true;
    this._paintPlane();
    this.draw();
  };

  Picker.prototype._fire = function (final) {
    this._localAt = Date.now();
    // 记下这一帧真正发出去的颜色，回包回来时按它认领，不重算
    this._sentRgb = this.rgb();
    if (this.o.onChange) this.o.onChange(this._sentRgb, final);
  };

  window.KB = window.KB || {};
  window.KB.ColorWheel = Picker;
  window.KB.PICKER_PRESETS = PRESETS;
  window.KB.PICKER_ALIAS = PRESET_ALIAS;
  window.KB.PICKER_MODELS = MODELS;
  window.KB.PICKER_MODEL_LABEL = MODEL_LABEL;
  window.KB.hsv2rgb = function (h, s, v) {
    var o = [0, 0, 0];
    return hsv2rgbInto(o, h, s, v);
  };

  /* 8 位 RGB 只用于 canvas 色块。原生颜色由 modules.js 直接发送 HSV 浮点，
     不再在这里把颜色挪到某个 RGB 网格。 */
})();
