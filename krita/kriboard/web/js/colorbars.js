/* 量化拾色器（Krita 的 Specific Color Selector）手机版。
   只有通道调节条：1 条 / 3 条 / 4 条，横着排。
   每条的轨道是「该通道从 0 走到 1、其它通道不动」的颜色渐变，末端跟 Krita 一样。
   颜色空间由 opts.model 决定，默认跟随文档（opts.link）。 */

(function () {
  'use strict';

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /* ---------------- 色彩模型的通道表 ---------------- */

  // chans 的顺序就是 Krita 里滑块从上到下的顺序
  var MODELS = [
    { id: 'RGBA', name: 'RGB', chans: ['R', 'G', 'B'] },
    { id: 'HSV', name: 'HSV', chans: ['H', 'S', 'V'], hsx: 0 },
    { id: 'HSL', name: 'HSL', chans: ['H', 'S', 'L'], hsx: 1 },
    { id: 'HSI', name: 'HSI', chans: ['H', 'S', 'I'], hsx: 2 },
    { id: 'HSY', name: 'HSY', chans: ['H', 'S', 'Y'], hsx: 3 },
    { id: 'CMYKA', name: 'CMYK', chans: ['C', 'M', 'Y', 'K'] },
    { id: 'GRAYA', name: '灰度', chans: ['Gray'] },
    { id: 'LABA', name: 'Lab', chans: ['L', 'a', 'b'] },
    { id: 'XYZA', name: 'XYZ', chans: ['X', 'Y', 'Z'] },
    { id: 'YCbCrA', name: 'YCrCb', chans: ['Y', 'Cb', 'Cr'] },
    { id: 'A', name: '透明度', chans: ['A'] },
  ];

  var BY_ID = {};
  MODELS.forEach(function (m) { BY_ID[m.id] = m; });

  function modelOf(id) { return BY_ID[id] || BY_ID.RGBA; }
  function chansOf(id) { return modelOf(id).chans; }

  // 有 H 的模型，H 都在第 0 位
  var HAS_H = { HSV: 1, HSL: 1, HSI: 1, HSY: 1 };

  /* 色度 = max - min。低于这个值时，从 RGB 反解出的色相已经是量化噪声：
     8 位下 d 只有两三个数，差 1 就能让 H 转几十度（色轮那边同一个坑）。 */
  var CHROMA_MIN = 0.12;

  function chromaOf(rgb) {
    var mx = Math.max(rgb[0], rgb[1], rgb[2]);
    var mn = Math.min(rgb[0], rgb[1], rgb[2]);
    return (mx - mn) / 255;
  }

  /* ---------------- 通道 ⇄ RGB（全部用 0~1 的归一值） ---------------- */

  function hsv2rgb(h, s, v) {
    h = ((h % 1) + 1) % 1;
    var i = Math.floor(h * 6), f = h * 6 - i;
    var p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    switch (i % 6) {
      case 0: return [v, t, p];
      case 1: return [q, v, p];
      case 2: return [p, v, t];
      case 3: return [p, q, v];
      case 4: return [t, p, v];
      default: return [v, p, q];
    }
  }

  function rgb2hsv(r, g, b) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    var h = 0;
    if (d > 1e-6) {
      if (mx === r) h = ((g - b) / d) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
      if (h < 0) h += 1;
    }
    return [h, mx > 1e-6 ? d / mx : 0, mx];
  }

  function hsl2rgb(h, s, l) {
    h = ((h % 1) + 1) % 1;
    if (s <= 1e-6) return [l, l, l];
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    function hue(t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    return [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)];
  }

  function rgb2hsl(r, g, b) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    var l = (mx + mn) / 2, d = mx - mn;
    var s = d < 1e-6 ? 0 : d / (1 - Math.abs(2 * l - 1) || 1);
    return [rgb2hsv(r, g, b)[0], clamp01(s), l];
  }

  // HSI：I 是三分量平均，S 用 1 - min/I
  function hsi2rgb(h, s, i) {
    h = ((h % 1) + 1) % 1;
    var r = i * (1 + s * Math.cos(2 * Math.PI * h) / Math.cos(Math.PI / 3 - 2 * Math.PI * h * 0.5));
    var g = 3 * i - r - (i * (1 - s));
    var b = 3 * i - r - g;
    return [clamp01(r), clamp01(g), clamp01(b)];
  }

  function rgb2hsi(r, g, b) {
    var i = (r + g + b) / 3;
    if (i <= 1e-6) return [0, 0, 0];
    var mn = Math.min(r, g, b);
    var s = 1 - mn / i;
    var num = 0.5 * ((r - g) + (r - b));
    var den = Math.sqrt((r - g) * (r - g) + (r - b) * (g - b)) || 1e-6;
    var h = Math.acos(Math.max(-1, Math.min(1, num / den))) / (2 * Math.PI);
    if (b > g) h = 1 - h;
    return [clamp01(h), clamp01(s), clamp01(i)];
  }

  // HSY 的 Y 是 luma，S 按 HSV 的定义取
  function hsy2rgb(h, s, y) {
    var hsv = hsv2rgb(h, s, 1);
    var l = 0.299 * hsv[0] + 0.587 * hsv[1] + 0.114 * hsv[2];
    var k = l > 1e-6 ? y / l : 0;
    return [clamp01(hsv[0] * k), clamp01(hsv[1] * k), clamp01(hsv[2] * k)];
  }

  function rgb2hsy(r, g, b) {
    var hsv = rgb2hsv(r, g, b);
    return [hsv[0], hsv[1], clamp01(0.299 * r + 0.587 * g + 0.114 * b)];
  }

  // sRGB ⇄ XYZ（D65）
  function srgbToXyz(r, g, b) {
    function lin(v) { return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
    r = lin(r); g = lin(g); b = lin(b);
    return [
      0.4124564 * r + 0.3575761 * g + 0.1804375 * b,
      0.2126729 * r + 0.7151522 * g + 0.0721750 * b,
      0.0193339 * r + 0.1191920 * g + 0.9503041 * b,
    ];
  }

  function xyzToSrgb(x, y, z) {
    var r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
    var g = -0.9692660 * x + 1.8760108 * y + 0.0415560 * z;
    var b = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
    function gam(v) {
      v = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - 0.055;
      return clamp01(v);
    }
    return [gam(r), gam(g), gam(b)];
  }

  function xyzToLab(x, y, z) {
    var wx = 0.95047, wy = 1.0, wz = 1.08883;
    function f(t) { return t > 0.008856 ? Math.cbrt(t) : (7.787 * t + 16 / 116); }
    var fx = f(x / wx), fy = f(y / wy), fz = f(z / wz);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }

  function labToXyz(L, a, b) {
    var fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    function f(t) { var t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787; }
    // 低亮度配负 a 时 f(fx) 会算成负数，转 sRGB 反而透出一层绿——
    // L=0 本该是纯黑，所以三个分量都不许为负
    return [Math.max(0, 0.95047 * f(fx)), Math.max(0, f(fy)), Math.max(0, 1.08883 * f(fz))];
  }

  // norm(0~1) → 该模型下通道的真实值
  function realOf(model, ch, n) {
    if (model === 'LABA') {
      if (ch === 'L') return n * 100;
      return n * 255 - 128;          // a / b：-128 ~ 127
    }
    if (model === 'XYZA') return n * 1.1;
    if (model === 'YCbCrA' && ch !== 'Y') return n - 0.5;   // -0.5 ~ 0.5
    return n;
  }

  function toRGB(model, v) {
    var r;
    switch (model) {
      case 'HSV': return hsv2rgb(realOf(model, 'H', v[0]), v[1], v[2]);
      case 'HSL': return hsl2rgb(realOf(model, 'H', v[0]), v[1], v[2]);
      case 'HSI': return hsi2rgb(realOf(model, 'H', v[0]), v[1], v[2]);
      case 'HSY': return hsy2rgb(realOf(model, 'H', v[0]), v[1], v[2]);
      case 'CMYKA': {
        var k = v[3];
        return [clamp01((1 - v[0]) * (1 - k)), clamp01((1 - v[1]) * (1 - k)), clamp01((1 - v[2]) * (1 - k))];
      }
      case 'GRAYA': return [v[0], v[0], v[0]];
      case 'A': return [v[0], v[0], v[0]];
      case 'LABA': {
        var lab = labToXyz(realOf('LABA', 'L', v[0]), realOf('LABA', 'a', v[1]), realOf('LABA', 'b', v[2]));
        return xyzToSrgb(lab[0], lab[1], lab[2]);
      }
      case 'XYZA': {
        var xyz = [realOf('XYZA', 'X', v[0]), realOf('XYZA', 'Y', v[1]), realOf('XYZA', 'Z', v[2])];
        return xyzToSrgb(xyz[0], xyz[1], xyz[2]);
      }
      case 'YCbCrA': {
        var y2 = v[0], cb = v[1] - 0.5, cr = v[2] - 0.5;
        r = y2 + 1.402 * cr;
        var g = y2 - 0.344136 * cb - 0.714136 * cr;
        var b = y2 + 1.772 * cb;
        return [clamp01(r), clamp01(g), clamp01(b)];
      }
      default: return [v[0], v[1], v[2]];
    }
  }

  function fromRGB(model, rgb) {
    var r = clamp01(rgb[0] / 255), g = clamp01(rgb[1] / 255), b = clamp01(rgb[2] / 255);
    switch (model) {
      case 'HSV': return rgb2hsv(r, g, b);
      case 'HSL': return rgb2hsl(r, g, b);
      case 'HSI': return rgb2hsi(r, g, b);
      case 'HSY': return rgb2hsy(r, g, b);
      case 'CMYKA': {
        var k = 1 - Math.max(r, g, b);
        if (k >= 0.9999) return [0, 0, 0, 1];
        var d = 1 - k;
        return [clamp01((1 - r - k) / d), clamp01((1 - g - k) / d), clamp01((1 - b - k) / d), k];
      }
      case 'GRAYA': {
        var l = clamp01(0.299 * r + 0.587 * g + 0.114 * b);
        return [l];
      }
      case 'A': return [1];
      case 'LABA': {
        var xyz = srgbToXyz(r, g, b);
        var lab = xyzToLab(xyz[0], xyz[1], xyz[2]);
        return [clamp01(lab[0] / 100), clamp01((lab[1] + 128) / 255), clamp01((lab[2] + 128) / 255)];
      }
      case 'XYZA': {
        var x2 = srgbToXyz(r, g, b);
        return [clamp01(x2[0] / 1.1), clamp01(x2[1] / 1.1), clamp01(x2[2] / 1.1)];
      }
      case 'YCbCrA': {
        var y3 = 0.299 * r + 0.587 * g + 0.114 * b;
        return [clamp01(y3), clamp01(0.5 - 0.168736 * r - 0.331264 * g + 0.5 * b),
          clamp01(0.5 + 0.5 * r - 0.418688 * g - 0.081312 * b)];
      }
      default: return [r, g, b];
    }
  }

  /* ---------------- 数值显示 ---------------- */

  function fmt(model, ch, n, opt) {
    if (opt.pct) return (n * 100).toFixed(1) + '%';
    // 一圈的末点就是起点：按 Krita 的 0~359 收口，别先显示 360° 再跳回 0°
    if (ch === 'H') return Math.min(359, Math.round(n * 360)) + '°';
    if (model === 'LABA' && ch !== 'L') return Math.round(realOf(model, ch, n));
    if (model === 'LABA') return Math.round(n * 100);
    var d = opt.depth || 'U8';
    if (d === 'U16') return Math.round(n * 65535);
    if (d === 'F16' || d === 'F32') return (n * 1).toFixed(3);
    return Math.round(n * 255);
  }

  function css(rgb) {
    return 'rgb(' + Math.round(rgb[0] * 255) + ',' + Math.round(rgb[1] * 255) + ',' + Math.round(rgb[2] * 255) + ')';
  }

  /* ---------------- 模块 ---------------- */

  function Bars(el, ctx, item) {
    var self = this;
    this.el = el;
    this.ctx = ctx;
    this.item = item;
    this.opt = item.opts || (item.opts = {});
    this.model = modelOf(this.opt.model).id;
    this.vals = [0, 0, 0, 0];
    this._drag = null;
    this._winMove = null;

    this.box = document.createElement('div');
    this.box.className = 'csb';
    el.appendChild(this.box);

    // 33ms（30Hz）拖着会明显慢半拍；12ms 差不多 83Hz，和手指采样对得上
    this._sender = new KB.Throttle(12, function (rgb) {
      self._sentRgb = rgb;
      self._sentAt = Date.now();
      ctx.link.send('color.set', { rgb: rgb });
    });

    this.build();
    this._bind();
    this.paint();       // 先把滑块和数值落到初始位置，别等第一次回包
  }

  Bars.prototype.chans = function () { return chansOf(this.model); };

  Bars.prototype.build = function () {
    var self = this;
    this.box.innerHTML = '';
    this.rows = [];
    var chans = this.chans();
    var tall = (this.item.h || 1) >= 2;
    this._tall = tall;
    this.box.className = 'csb' + (tall ? ' tall' : '') + (chans.length === 1 ? ' one' : '');
    this.box.style.gridTemplateRows = 'repeat(' + chans.length + ',1fr)';

    chans.forEach(function (ch, i) {
      var row = document.createElement('div');
      row.className = 'csr';
      var k = document.createElement('b');
      k.className = 'csk';
      k.textContent = ch;
      var track = document.createElement('div');
      track.className = 'cst';
      var head = document.createElement('i');
      track.appendChild(head);
      var v = document.createElement('em');
      v.className = 'csv';
      row.appendChild(k); row.appendChild(track); row.appendChild(v);
      self.box.appendChild(row);
      self.rows.push({ row: row, track: track, head: head, val: v, ch: ch });
    });
  };

  // 轨道两端颜色：该通道从 0 到 1，其它通道保持当前
  Bars.prototype.paintTracks = function () {
    var model = this.model, vals = this.vals;
    var chans = this.chans();
    this.rows.forEach(function (r, i) {
      if ((model === 'HSV' || model === 'HSL' || model === 'HSI' || model === 'HSY') && i === 0) {
        // 色标落在 1/6 的整数倍上，和 hsv2rgb 的分段对齐；
        // 写成 16% / 33% 的话，轨道上那个位置的颜色和拖出来的颜色差一截
        r.track.style.background =
          'linear-gradient(90deg,#f00,#ff0 16.667%,#0f0 33.333%,#0ff 50%,#00f 66.667%,#f0f 83.333%,#f00)';
        return;
      }
      var a = vals.slice(), b = vals.slice();
      a[i] = 0; b[i] = 1;
      r.track.style.background =
        'linear-gradient(90deg,' + css(toRGB(model, a)) + ',' + css(toRGB(model, b)) + ')';
    });
  };

  Bars.prototype.paint = function () {
    var self = this;
    this.paintTracks();
    this.rows.forEach(function (r, i) {
      var n = self.vals[i] == null ? 0 : self.vals[i];
      r.head.style.left = (n * 100).toFixed(2) + '%';
      r.val.textContent = fmt(self.model, r.ch, n, self.opt);
      // 滑块永远是白的——轨道背景是它自己那个通道的颜色，
      // 跟着涂色会在亮色区彻底看不见
    });
  };

  Bars.prototype.setModel = function (id) {
    var next = modelOf(id).id;
    if (next === this.model) return;
    var rgb = toRGB(this.model, this.vals);
    this.model = next;
    this.opt.model = next;
    this.build();
    this.vals = fromRGB(next, [rgb[0] * 255, rgb[1] * 255, rgb[2] * 255]);
    this.paint();
  };

  // 从 RGB 反推时，有些分量在极端值上「不可观测」：
  //   V=0 的 H / S、S=0 的 H、K=1 的 C/M/Y、L=0 的 Lab a/b、XYZ 全零……
  // 这些分量如果照反推结果写回去，用户拖它就会被后端回包重置回 0，
  // 表现就是「V 是黑的时候 H 和 S 拖不动」。
  // 逐个试：把这个分量换回旧值，若 RGB 一点不变，说明它对这个颜色没贡献，保留旧的。
  // 这样先把 H/S 设好、再把 V 拉起来，颜色就会照原样出来。
  function mergeDegenerate(model, nv, old) {
    var out = nv.slice();
    // 基准用「反推出来的这组值本身转回 RGB」，不用外面传进来的 rgb：
    // Lab 的 L=0 之类情形往返本来就有偏差，拿原始 rgb 比会永远对不上
    var base = toRGB(model, out);
    var eps = 1.5 / 255;             // 半个 U8 的容差
    for (var i = 0; i < out.length && i < old.length; i++) {
      if (Math.abs(out[i] - old[i]) < 1e-6) continue;
      var probe = out.slice();
      probe[i] = old[i];
      var p = toRGB(model, probe);
      if (Math.abs(p[0] - base[0]) <= eps &&
          Math.abs(p[1] - base[1]) <= eps &&
          Math.abs(p[2] - base[2]) <= eps) {
        out[i] = old[i];
      }
    }
    return out;
  }

  Bars.prototype.setColor = function (rgb) {
    if (this._drag) return;      // 正拖着别被后端回包拽回去
    // 松手之后还有在路上的旧包：最后那几下拖动还没被 Krita 处理完，
    // 回来的 rgb 是几百毫秒前的颜色，照着它重算会把刚拖到的位置弹回去。
    // 只认自己发出去的那个值，或者等过了这段窗口再以后端为准。
    // 900ms 覆盖蓝牙的慢回包（色轮用的是同一个量级）。
    if (this._sentAt && Date.now() - this._sentAt < 900) {
      var s = this._sentRgb;
      if (!s || rgb[0] !== s[0] || rgb[1] !== s[1] || rgb[2] !== s[2]) return;
    }

    // 回包和面板正显示的颜色基本一样，就一个通道都别重算。
    // 同一个颜色经 Krita 色彩管理往返，通道值能差一两个；灰部、暗部反解
    // 出来的色相是随机数，照着写回去滑块会从 92% 啪地甩到 3%，颜色却没变。
    var cur = toRGB(this.model, this.vals);
    var delta = Math.max(
      Math.abs(rgb[0] - Math.round(cur[0] * 255)),
      Math.abs(rgb[1] - Math.round(cur[1] * 255)),
      Math.abs(rgb[2] - Math.round(cur[2] * 255))
    );
    if (delta <= 2) return;

    var next = fromRGB(this.model, rgb);
    if (HAS_H[this.model] && next.length) {
      // 三件事都说明「这个 H 不是真换了色相」：
      //   1. 手指刚离开色相条，最后的拖动还在路上
      //   2. 颜色只差几个数，是往返噪声
      //   3. 色度太低，H 本来就是算出来的
      var locked = this._hTouchedAt && Date.now() - this._hTouchedAt < 1500;
      if (locked || delta < 24 || chromaOf(rgb) < CHROMA_MIN) next[0] = this.vals[0];
    }
    this.vals = mergeDegenerate(this.model, next, this.vals);
    this.paint();
  };

  Bars.prototype.resize = function () {
    this.build();
    this.paint();
  };

  // 高度变了（1 格 ↔ 2 格）要换一套字号，行结构不变所以单独判一下
  Bars.prototype.syncSize = function (h) {
    var tall = (h || 1) >= 2;
    if (this._tall === tall) return;
    this.build();
    this.paint();
  };

  /* ---------------- 交互 ---------------- */

  Bars.prototype._bind = function () {
    var self = this;
    this.box.addEventListener('pointerdown', function (e) {
      var row = e.target.closest ? e.target.closest('.csr') : null;
      if (!row) return;
      var i = self.rows.findIndex(function (r) { return r.row === row; });
      if (i < 0) return;
      if (e.button != null && e.button !== 0) return;
      self._drag = { i: i };
      try { self.box.setPointerCapture(e.pointerId); } catch (err) {}
      self._winMove = function (ev) { self._move(ev.clientX, ev.clientY, i); };
      self._winUp = function () { self._end(); };
      window.addEventListener('pointermove', self._winMove, { capture: true, passive: false });
      window.addEventListener('pointerup', self._winUp, { capture: true });
      window.addEventListener('pointercancel', self._winUp, { capture: true });
      self._move(e.clientX, e.clientY, i);
      e.preventDefault();
    });
  };

  Bars.prototype._move = function (cx, cy, i) {
    var r = this.rows[i];
    if (!r) return;
    var box = r.track.getBoundingClientRect();
    if (!box.width) return;
    var n = clamp01((cx - box.left) / box.width);
    this.vals[i] = n;
    this.paint();
    var rgb = toRGB(this.model, this.vals);
    this._sender.push([
      Math.round(rgb[0] * 255), Math.round(rgb[1] * 255), Math.round(rgb[2] * 255),
    ]);
    if (KB.sfx) {
      var t = (window.performance && performance.now) ? performance.now() : Date.now();
      if (t - (this._sfxAt || 0) > 60) {
        this._sfxAt = t;
        KB.sfx.play('colorbars', i, n);
      }
    }
  };

  Bars.prototype._end = function () {
    if (!this._drag) return;
    var i = this._drag.i;
    // 拖的是色相条就把回包挡 1.5 秒：抬手后那几个包还是拖动中途的颜色，
    // 不挡的话刚拖到的角度会被改回去，看起来就是色相自己跳了一下
    if (HAS_H[this.model] && i === 0) this._hTouchedAt = Date.now();
    this._drag = null;
    window.removeEventListener('pointermove', this._winMove, { capture: true });
    window.removeEventListener('pointerup', this._winUp, { capture: true });
    window.removeEventListener('pointercancel', this._winUp, { capture: true });
    this._winMove = null;
    this._sender.flush();
    if (KB.sfx) KB.sfx.play('colorbars', i, this.vals[i]);
  };

  window.KB = window.KB || {};
  KB.ColorBars = Bars;
  KB.CS_MODELS = MODELS;
  KB.csChans = chansOf;
  KB.csToRGB = toRGB;
  KB.csFromRGB = fromRGB;
  KB.csFmt = fmt;
})();
