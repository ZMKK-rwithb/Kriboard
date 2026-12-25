/* 量化拾色器（Krita 的 Specific Color Selector）手机版。
   只有通道调节条：1 条 / 3 条 / 4 条，横着排。
   每条的轨道是「该通道从 0 走到 1、其它通道不动」的颜色渐变，末端跟 Krita 一样。
   颜色空间由 opts.model 决定，默认跟随文档（opts.link）。 */

(function () {
  'use strict';

  var HSY_GAMMA = 2.2;  // 与 Krita advancedColorSelector/gamma 同步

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
  // Krita KoColorConversions.cpp::HSYToRGB。HSI 就是 R=G=B=1/3。
  function weightedToRGB(h, s, y, wr, wg, wb) {
    h = ((h % 1) + 1) % 1;
    var seg = h * 6, sector = Math.floor(seg) % 6;
    var x0 = 1 - Math.abs((seg % 2) - 1);
    var pure = [[1, x0, 0], [x0, 1, 0], [0, 1, x0],
      [0, x0, 1], [x0, 0, 1], [1, 0, x0]][sector];
    var maxSat = wr * pure[0] + wg * pure[1] + wb * pure[2];
    var la = y <= maxSat ? y / maxSat * 0.5 : (y - maxSat) / (1 - maxSat) * 0.5 + 0.5;
    var c = s * (y <= maxSat ? 2 * la : 2 - 2 * la);
    var r = pure[0] * c, g = pure[1] * c, b = pure[2] * c;
    var m = y - wr * r - wg * g - wb * b;
    return [Math.max(0, r + m), Math.max(0, g + m), Math.max(0, b + m)];
  }

  function hsi2rgb(h, s, i) {
    return weightedToRGB(h, s, i, 1 / 3, 1 / 3, 1 / 3).map(clamp01);
  }

  function linearSrgb(q) {
    q = Math.max(0, q);
    return q <= 0.04045 ? q / 12.92 : Math.pow((q + 0.055) / 1.055, 2.4);
  }

  function gammaSrgb(q) {
    q = Math.max(0, q);
    return q <= 0.0031308 ? q * 12.92 : 1.055 * Math.pow(q, 1 / 2.4) - 0.055;
  }

  // Krita 的 HSY 先在线性空间计算 luma，再用 sRGB TRC 编码，Y 显示值带 2.2 gamma。
  function hsy2rgb(h, s, y) {
    return weightedToRGB(h, s, Math.pow(y, HSY_GAMMA), 0.2126, 0.7152, 0.0722)
      .map(function (q) { return clamp01(gammaSrgb(q)); });
  }

  function weightedFromRGB(r, g, b, wr, wg, wb) {
    var mn = Math.min(r, g, b), mx = Math.max(r, g, b), c = mx - mn;
    var y = wr * r + wg * g + wb * b, h = 0, s = 0;
    if (c > 0) {
      if (mx === r) h = (g - b) / c + (mn === b ? 0 : 6);
      else if (mx === g) h = (b - r) / c + 2;
      else h = (r - g) / c + 4;
      h = ((h / 6) % 1 + 1) % 1;
      var seg = h * 6, sec = Math.floor(seg) % 6, x0 = 1 - Math.abs((seg % 2) - 1);
      var pure = [[1, x0, 0], [x0, 1, 0], [0, 1, x0],
        [0, x0, 1], [x0, 0, 1], [1, 0, x0]][sec];
      var maxSat = wr * pure[0] + wg * pure[1] + wb * pure[2];
      var la = y <= maxSat ? y / maxSat * 0.5 : (y - maxSat) / (1 - maxSat) * 0.5 + 0.5;
      s = y <= maxSat ? c / (2 * la) : c / (2 - 2 * la);
    }
    return [h, Math.max(0, s), y];
  }

  function rgb2hsi(r, g, b) {
    return weightedFromRGB(r, g, b, 1 / 3, 1 / 3, 1 / 3).map(clamp01);
  }

  function rgb2hsy(r, g, b) {
    var out = weightedFromRGB(linearSrgb(r), linearSrgb(g), linearSrgb(b), 0.2126, 0.7152, 0.0722);
    out[2] = Math.pow(Math.max(0, out[2]), 1 / HSY_GAMMA);
    return out.map(clamp01);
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

  /* 递给兄弟模块的颜色。
     关键在 h：这个模型自己有色相通道时，把通道值原样带过去，绝不让对面从 RGB 反推。
     低明度下一个通道差 1/255，反推出来的色相能跳十几度，滑块就是「抖」——
     之前那套颜色同步的抖动就是这么来的。没有色相通道的模型（RGB / CMYK / Lab …）
     才让对面自己算，那边有阈值兜着。 */
  function packColor(model, vals, rgb) {
    var mx = Math.max(rgb[0], rgb[1], rgb[2]);
    var mn = Math.min(rgb[0], rgb[1], rgb[2]);
    return {
      rgb: [Math.round(rgb[0] * 255), Math.round(rgb[1] * 255), Math.round(rgb[2] * 255)],
      rgbf: rgb.slice(0, 3),
      model: model,
      vals: vals.slice(0, 3),
      h: HAS_H[model] ? clamp01(vals[0]) * 360 : null,
      s: mx > 1e-6 ? (mx - mn) / mx : 0,
      v: mx,
    };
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
    this._sender = new KB.Throttle(12, function (packet) {
      var rgb = packet.display || packet.rgb;
      self._sentRgb = rgb;
      self._sentAt = Date.now();
      if (packet.model) {
        ctx.link.send('color.set', { model: packet.model, vals: packet.vals,
          // 兼容尚未重启的旧 server：它只把 rgb 参数转给新 backend。
          rgb: { model: packet.model, vals: packet.vals } });
      } else {
        ctx.link.send('color.set', { rgb: rgb });
      }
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
    // 松手之后回来的包，就是我们自己刚发出去的那个颜色（Krita 色彩管理
    // 可能把它挪了一两个数）。面板本来就停在这个颜色上，一个通道都别重算。
    // 这不看时间窗口——晚到的包也算数，宁可不动，也不要照着回包把色相重算一遍。
    var s = this._sentRgb;
    if (s && Math.abs(rgb[0] - s[0]) <= 3 && Math.abs(rgb[1] - s[1]) <= 3 && Math.abs(rgb[2] - s[2]) <= 3) return;
    // 松手之后还有在路上的旧包：送回的是几百毫秒前的颜色，这一段一律不认。
    // 1200ms 覆盖蓝牙的慢回包（色轮用的是同一个量级）。
    if (this._sentAt && Date.now() - this._sentAt < 1200) return;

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

  /* 兄弟模块拖出来的颜色：同机同步。不走 setColor 那套「回包校正」的阈值，
     数值原样落下去，两块面板才是同一个颜色、同一帧。
     c 是 packColor 出来的 {rgb, h, s, v}；有色相通道就照它写，不从 RGB 反推。 */
  Bars.prototype.setLocalColor = function (c) {
    if (!c || this._drag) return;
    var rgb = c.rgb || c;
    // 有浮点 RGB 时以浮点为准；8 位色仅供色块显示，不能再参与通道计算。
    if (c.rgbf) rgb = c.rgbf.map(function (q) { return q * 255; });
    var direct = c.model === this.model && c.vals && c.vals.length >= this.vals.length;
    var next = direct ? c.vals.slice(0, this.vals.length) : fromRGB(this.model, rgb);
    // 色相环每次移动都喂一下，83Hz；颜色几乎没变就别重画那几条渐变轨道
    var same = true;
    for (var i = 0; i < next.length && i < this.vals.length; i++) {
      if (Math.abs(next[i] - this.vals[i]) > 0.0015) { same = false; break; }
    }
    var hOk = HAS_H[this.model] && c.h != null && next.length > 0;
    if (hOk) {
      var hh = ((c.h % 360) + 360) % 360 / 360;
      if (Math.abs(hh - this.vals[0]) > 0.002) same = false;
    }
    // 对方没给色相（它的模型没有 H 通道）：暗部 / 灰部一律不认 RGB 反推的色相，
    // 保留自己原来的针。亮且浓的时候才跟着走，否则低明度下差 1 就是十几度。
    var mxc = Math.max(rgb[0], rgb[1], rgb[2]), mnc = Math.min(rgb[0], rgb[1], rgb[2]);
    var hKeep = !hOk && HAS_H[this.model] && next.length > 0 &&
                !((mxc - mnc >= 64) && (mxc >= 96));
    var oldH = this.vals[0];
    this._sentRgb = rgb;             // 挡住随后的旧回包
    this._sentAt = Date.now();
    if (same) return;
    this.vals = direct ? next : mergeDegenerate(this.model, next, this.vals);
    // 合并之后再写色相：低明度下 mergeDegenerate 会判定「这个 H 对 RGB 没贡献」而回退，
    // 但这里带过来的 H 是对方通道上的真值，不是反推出来的，必须照写
    if (hOk) this.vals[0] = ((c.h % 360) + 360) % 360 / 360;
    else if (hKeep) this.vals[0] = oldH;
    this.paint();
  };

  // Krita F32 原生回包：无需 RGB 容差或 mergeDegenerate，这些只服务旧 U8 路径。
  Bars.prototype.setNativeColor = function (c) {
    if (!c || this._drag) return;
    if (this.model === 'HSV') {
      this.vals = c.vals.slice(0, 3);
    } else {
      var next = fromRGB(this.model, c.rgbf.map(function (q) { return q * 255; }));
      if (HAS_H[this.model] && c.h != null) next[0] = ((c.h % 360) + 360) % 360 / 360;
      this.vals = next;
    }
    this._sentRgb = c.rgb;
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
    var c = packColor(this.model, this.vals, rgb);
    // RGB 只负责画色块；发送给 Krita 的是原始模型分量。
    this._sentRgb = c.rgb;
    this._sentAt = Date.now();
    this._lastOut = HAS_H[this.model]
      ? { model: this.model, vals: this.vals.slice(0, 3), display: c.rgb }
      : { display: c.rgb, rgb: c.rgb };
    if (KB.board) KB.board.syncColor(c, this.item.id);
    // 电脑那边：拖的过程中一个包都不发，抬手在 _end 里发一次最终值。
    // 边拖边发会招来一堆中途颜色的回包，色彩管理算过之后照着校正，
    // 会把刚拖到的色相弹回去——低明度下尤其明显。
    // 星星：和色相环同一套音色，走多远拨一颗，音高固定
    if (KB.sfx && KB.sfx.voice) KB.sfx.voice('colorbars').set(n, 0, 0);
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
    // 松手把最终颜色发一次。拖的过程中一个包都没发，这里发出去的就是最终值，
    // 中途没有别的包在路上，回包不会再把面板拽回去。
    if (this._lastOut) {
      // noteColorSent 要的是 rgb 数组；以前把整个 packet 传了进去，认领回包时
      // sent 成了 [undefined, undefined, undefined]，等于没认领。
      if (KB.board) KB.board.noteColorSent(this._lastOut.display || this._lastOut.rgb);
      this._sender.push(this._lastOut);
      this._sender.flush();
    }
    // 抬手：已经拨出去的星星让它们自己响完
    if (KB.sfx && KB.sfx.voiceStop) KB.sfx.voiceStop('colorbars');
  };

  window.KB = window.KB || {};
  KB.ColorBars = Bars;
  KB.CS_MODELS = MODELS;
  KB.csChans = chansOf;
  KB.csToRGB = toRGB;
  KB.csFromRGB = fromRGB;
  KB.csFmt = fmt;
  KB.setHsyGamma = function (g) {
    g = Number(g);
    if (isFinite(g) && g > 0) HSY_GAMMA = g;
  };
})();
