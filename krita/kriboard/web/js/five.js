/* 五合一套件（4×4）—— 把取色器 / 量化拾色器 / 预设 / 快捷笔刷位 / 历史色彩
   塞进同一块面板：
     左轨 0.5×4：颜色球 + 大小 S 轨 + 不透明度 O 轨
     右侧 3.5×4：顶部 3.5×1 常驻量化拾色器（复用 KB.ColorBars）
                 下方 3.5×3 三页：
                   色彩页  3×3 取色器（三角/方块/宽幅/圆形 × HSV/v-HSV/HSL/HSY'）+ 0.5×3 色带
                   大小页  0.5×3 微调 + 4 快捷位 | 3×3 大小预设
                   不透明度页 同上（后 4 个快捷位 + 不透明度预设）
   历史色带不自己攒：直接读 Krita 回包 state.pal.hist（或当前色板），
   点一下走 param.set pal.use；选色不入史，真正画过由 Krita 原生历史收进去。 */
(function () {
  'use strict';

  var TAU = Math.PI * 2;
  var VHS_K = 1.8;
  var DEF_SIZE_MIN = 1, DEF_SIZE_MAX = 2000;
  var DEF_SIZE_PRESETS = [2, 5, 10, 20, 50, 100, 200, 500, 1000];
  var DEF_OP_PRESETS = [10, 20, 40, 50, 65, 75, 85, 95, 100];
  var MODELS = {
    hsv: { name: 'HSV' }, vhsv: { name: 'v-HSV' },
    hsl: { name: 'HSL' }, hsy: { name: "HSY'" },
  };
  var MODEL_ORDER = ['hsv', 'vhsv', 'hsl', 'hsy'];
  var SHAPES = [['triangle', '三角'], ['square', '方块'], ['wide', '宽幅'], ['circle', '圆形']];
  var SHAPE_NAME = {};
  SHAPES.forEach(function (s) { SHAPE_NAME[s[0]] = s[1]; });

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function clamp01(v) { return clamp(v, 0, 1); }
  function round2(v) { return Math.round(v * 100) / 100; }
  function mkEl(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = (window.KB && window.KB.t && typeof text === 'string') ? window.KB.t(text) : text;
    return e;
  }

  /* ---------------- 颜色换算（与 Krita colorbars.js 同款公式） ---------------- */

  function hsv2rgb(h, s, v) {
    h = ((h % 1) + 1) % 1; s = clamp01(s); v = clamp01(v);
    var i = Math.floor(h * 6), f = h * 6 - i;
    var p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
    var r, g, b;
    switch (i % 6) {
      case 0: r = v; g = t; b = p; break;
      case 1: r = q; g = v; b = p; break;
      case 2: r = p; g = v; b = t; break;
      case 3: r = p; g = q; b = v; break;
      case 4: r = t; g = p; b = v; break;
      default: r = v; g = p; b = q;
    }
    return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
  }
  function rgb2hsv(r, g, b) {
    if (Array.isArray(r)) { b = r[2]; g = r[1]; r = r[0]; }
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d > 1e-7) {
      if (mx === r) h = ((g - b) / d) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6; if (h < 0) h += 1;
    }
    return [h, mx > 1e-7 ? d / mx : 0, mx];
  }
  function rgbCss(rgb) { return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')'; }
  function rgbHex(rgb) {
    return '#' + rgb.map(function (x) {
      var s = clamp(Math.round(x), 0, 255).toString(16);
      return s.length < 2 ? '0' + s : s;
    }).join('');
  }

  function lin01(c) { c = clamp01(c); return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function gamma01(c) { c = Math.max(0, c); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }

  function hsl2rgb01(h, s, l) {
    h = ((h % 1) + 1) % 1; s = clamp01(s); l = clamp01(l);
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
  function rgb01ToHsl01(r, g, b) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    var l = (mx + mn) / 2, d = mx - mn;
    var s = d < 1e-6 ? 0 : d / Math.max(1e-6, 1 - Math.abs(2 * l - 1));
    return [clamp01(s), clamp01(l)];
  }
  function weightedToRGB01(h, s, y, wr, wg, wb) {
    h = ((h % 1) + 1) % 1;
    var seg = h * 6, sector = Math.floor(seg) % 6;
    var x0 = 1 - Math.abs((seg % 2) - 1);
    var pure = [[1, x0, 0], [x0, 1, 0], [0, 1, x0], [0, x0, 1], [x0, 0, 1], [1, 0, x0]][sector];
    var maxSat = wr * pure[0] + wg * pure[1] + wb * pure[2];
    var la = y <= maxSat ? (maxSat > 1e-9 ? y / maxSat * 0.5 : 0) : (y - maxSat) / Math.max(1e-9, 1 - maxSat) * 0.5 + 0.5;
    var c = s * (y <= maxSat ? 2 * la : 2 - 2 * la);
    var r = pure[0] * c, g = pure[1] * c, b = pure[2] * c;
    var m = y - wr * r - wg * g - wb * b;
    return [Math.max(0, r + m), Math.max(0, g + m), Math.max(0, b + m)];
  }
  function weightedFromRGB01(r, g, b, wr, wg, wb) {
    var mn = Math.min(r, g, b), mx = Math.max(r, g, b), c = mx - mn;
    var y = wr * r + wg * g + wb * b, h = 0, s = 0;
    if (c > 1e-9) {
      if (mx === r) h = (g - b) / c + (mn === b ? 0 : 6);
      else if (mx === g) h = (b - r) / c + 2;
      else h = (r - g) / c + 4;
      h = ((h / 6) % 1 + 1) % 1;
      var seg = h * 6, sec = Math.floor(seg) % 6, x0 = 1 - Math.abs((seg % 2) - 1);
      var pure = [[1, x0, 0], [x0, 1, 0], [0, 1, x0], [0, x0, 1], [x0, 0, 1], [1, 0, x0]][sec];
      var maxSat = wr * pure[0] + wg * pure[1] + wb * pure[2];
      var la = y <= maxSat ? (maxSat > 1e-9 ? y / maxSat * 0.5 : 0) : (y - maxSat) / Math.max(1e-9, 1 - maxSat) * 0.5 + 0.5;
      s = y <= maxSat ? c / Math.max(1e-9, 2 * la) : c / Math.max(1e-9, 2 - 2 * la);
    }
    return [h, Math.max(0, s), y];
  }
  function hsy2rgb01(h, s, y) {
    y = clamp01(y);
    var c = weightedToRGB01(h, s, Math.pow(y, 2.2), 0.2126, 0.7152, 0.0722);
    return [clamp(gamma01(c[0]), 0, 1), clamp(gamma01(c[1]), 0, 1), clamp(gamma01(c[2]), 0, 1)];
  }
  function rgb01ToHsy01(r, g, b) {
    var o = weightedFromRGB01(lin01(r), lin01(g), lin01(b), 0.2126, 0.7152, 0.0722);
    return [clamp01(o[1]), clamp01(Math.pow(Math.max(0, o[2]), 1 / 2.2))];
  }

  function hsvToModelCoords(model, h, s, v) {
    s = clamp01(s); v = clamp01(v);
    if (model === 'vhsv') return { h: h, s: Math.pow(s, VHS_K), t: v };
    if (model === 'hsl' || model === 'hsy') {
      var rgb = hsv2rgb(h, s, v);
      var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
      var q = model === 'hsl' ? rgb01ToHsl01(r, g, b) : rgb01ToHsy01(r, g, b);
      return { h: h, s: q[0], t: q[1] };
    }
    return { h: h, s: s, t: v };
  }
  function modelCoordsToHsv(model, h, sm, tm) {
    sm = clamp01(sm); tm = clamp01(tm); h = ((h % 1) + 1) % 1;
    if (model === 'vhsv') return { h: h, s: Math.pow(sm, 1 / VHS_K), v: tm };
    if (model === 'hsl' || model === 'hsy') {
      var c = model === 'hsl' ? hsl2rgb01(h, sm, tm) : hsy2rgb01(h, sm, tm);
      var hsv = rgb2hsv(clamp(c[0], 0, 1) * 255, clamp(c[1], 0, 1) * 255, clamp(c[2], 0, 1) * 255);
      return { h: h, s: hsv[1], v: hsv[2] };
    }
    return { h: h, s: sm, v: tm };
  }
  function svXY(model, h, s, v) {
    var c = hsvToModelCoords(model, h, s, v);
    return { x: clamp01(c.s), y: 1 - clamp01(c.t) };
  }

  /* 圆形取色器：椭圆网格映射，把整个 S×V 方块光滑铺进圆盘（Procreate Disc 同款思路） */
  var SQRT2 = Math.SQRT2;
  function discToSquare(nx, ny) {
    var rr = Math.hypot(nx, ny);
    if (rr > 1) { nx /= rr; ny /= rr; }
    if (rr < 1e-7) return { x: 0.5, y: 0.5 };
    var x = clamp(nx, -1, 1), y = clamp(ny, -1, 1);
    var q = x * x - y * y;
    var a = Math.sqrt(Math.max(0, 2 + q + 2 * SQRT2 * x));
    var b = Math.sqrt(Math.max(0, 2 + q - 2 * SQRT2 * x));
    var c = Math.sqrt(Math.max(0, 2 - q + 2 * SQRT2 * y));
    var d = Math.sqrt(Math.max(0, 2 - q - 2 * SQRT2 * y));
    var u = 0.5 * (a - b), w = 0.5 * (c - d);
    return { x: clamp01((u + 1) / 2), y: clamp01((w + 1) / 2) };
  }
  function squareToDisc(x, y) {
    var u = clamp(x * 2 - 1, -1, 1), w = clamp(y * 2 - 1, -1, 1);
    var nx = u * Math.sqrt(Math.max(0, 1 - w * w / 2));
    var ny = w * Math.sqrt(Math.max(0, 1 - u * u / 2));
    return { x: clamp01((nx + 1) / 2), y: clamp01((ny + 1) / 2) };
  }

  /* ---------------- 取色器几何与绘制 ---------------- */

  function computeGeom(S, shape) {
    var pad = S * 0.055;
    if (shape === 'wide') {
      var strip = { x: pad, y: pad, w: S - pad * 2, h: S * 0.115 };
      var top = strip.y + strip.h + S * 0.035;
      var bottomPad = S * 0.135;
      var rect = { x: pad, y: top, w: S - pad * 2, h: S - bottomPad - top };
      return { shape: shape, S: S, strip: strip, rect: rect };
    }
    var cx = S / 2, cy = S / 2, R = S / 2 - pad, thick = R * 0.14, rIn = R - thick, rMid = R - thick / 2;
    var g = { shape: shape, S: S, cx: cx, cy: cy, R: R, thick: thick, rIn: rIn, rMid: rMid };
    if (shape === 'square') {
      var half = rIn * 0.705;
      g.rect = { x: cx - half, y: cy - half, w: half * 2, h: half * 2 };
    } else if (shape === 'circle') {
      g.disc = rIn * 0.855;
      g.rect = { x: cx - g.disc, y: cy - g.disc, w: g.disc * 2, h: g.disc * 2 };
    } else {
      var rt = rIn * 0.93;
      g.A = { x: cx, y: cy - rt };
      g.B = { x: cx - rt * Math.sqrt(3) / 2, y: cy + rt / 2 };
      g.C = { x: cx + rt * Math.sqrt(3) / 2, y: cy + rt / 2 };
    }
    return g;
  }

  function rrectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function bary(p, A, B, C) {
    var den = (B.y - C.y) * (A.x - C.x) + (C.x - B.x) * (A.y - C.y);
    var a = ((B.y - C.y) * (p.x - C.x) + (C.x - B.x) * (p.y - C.y)) / den;
    var b = ((C.y - A.y) * (p.x - C.x) + (A.x - C.x) * (p.y - C.y)) / den;
    return { a: a, b: b, c: 1 - a - b };
  }

  // 每张套件自己一份缓存，多开两个五合一也不会串
  var triCache = { canvas: null, h: -1 };
  var planeCache = { key: '', canvas: null };
  var discCache = { key: '', canvas: null };

  function drawTrianglePlane(ctx, g, h) {
    var A = g.A, B = g.B, C = g.C;
    var minX = Math.min(A.x, B.x, C.x), maxX = Math.max(A.x, B.x, C.x);
    var minY = Math.min(A.y, B.y, C.y), maxY = Math.max(A.y, B.y, C.y);
    if (!triCache.canvas) triCache.canvas = document.createElement('canvas');
    if (Math.abs(triCache.h - h) > 1e-4) {
      var scale = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      var W = Math.round((maxX - minX) * scale), H = Math.round((maxY - minY) * scale);
      var cap = 420;
      if (W > cap) { var k = cap / W; W = cap; H = Math.round(H * k); }
      var off = triCache.canvas; off.width = Math.max(2, W); off.height = Math.max(2, H);
      var octx = off.getContext('2d');
      var img = octx.createImageData(off.width, off.height), data = img.data;
      var pure = hsv2rgb(h, 1, 1);
      var den = (B.y - C.y) * (A.x - C.x) + (C.x - B.x) * (A.y - C.y);
      for (var j = 0; j < off.height; j++) {
        var y = minY + (j + 0.5) / off.height * (maxY - minY);
        for (var i = 0; i < off.width; i++) {
          var x = minX + (i + 0.5) / off.width * (maxX - minX);
          var a = ((B.y - C.y) * (x - C.x) + (C.x - B.x) * (y - C.y)) / den;
          var b = ((C.y - A.y) * (x - C.x) + (A.x - C.x) * (y - C.y)) / den;
          var c = 1 - a - b;
          if (a >= -0.01 && b >= -0.01 && c >= -0.01) {
            var aa = Math.max(0, a), bb = Math.max(0, b), cc = Math.max(0, c);
            var sum = (aa + bb + cc) || 1;
            var idx = (j * off.width + i) * 4;
            data[idx] = clamp(Math.round(aa / sum * pure[0] + cc / sum * 255), 0, 255);
            data[idx + 1] = clamp(Math.round(aa / sum * pure[1] + cc / sum * 255), 0, 255);
            data[idx + 2] = clamp(Math.round(aa / sum * pure[2] + cc / sum * 255), 0, 255);
            data[idx + 3] = 255;
          }
        }
      }
      octx.putImageData(img, 0, 0);
      triCache.h = h;
    }
    ctx.save();
    ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.closePath(); ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(triCache.canvas, minX, minY, maxX - minX, maxY - minY);
    ctx.restore();
  }

  function drawKnob(ctx, x, y, r, lw) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 1;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,.05)'; ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.lineWidth = lw; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.restore();
  }

  function getDiscPlane(h) {
    var key = h.toFixed(5);
    if (discCache.key === key && discCache.canvas) return discCache.canvas;
    var N = 320;
    var cv = discCache.canvas || document.createElement('canvas');
    cv.width = N; cv.height = N;
    var octx = cv.getContext('2d');
    var img = octx.createImageData(N, N), data = img.data;
    var hh = ((h % 1) + 1) % 1;
    for (var j = 0; j < N; j++) {
      var ny = (j + 0.5) / N * 2 - 1;
      for (var i = 0; i < N; i++) {
        var nx = (i + 0.5) / N * 2 - 1;
        var sq = discToSquare(nx, ny);
        var rgb = hsv2rgb(hh, sq.x, 1 - sq.y);
        var idx = (j * N + i) * 4;
        data[idx] = rgb[0]; data[idx + 1] = rgb[1]; data[idx + 2] = rgb[2]; data[idx + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    discCache.key = key; discCache.canvas = cv;
    return cv;
  }

  function getModelPlane(model, h) {
    var key = model + '|' + h.toFixed(5);
    if (planeCache.key === key && planeCache.canvas) return planeCache.canvas;
    var N = 240;
    var cv = planeCache.canvas || document.createElement('canvas');
    cv.width = N; cv.height = N;
    var octx = cv.getContext('2d');
    var img = octx.createImageData(N, N), data = img.data;
    var hh = ((h % 1) + 1) % 1;
    for (var j = 0; j < N; j++) {
      var t = 1 - (j + 0.5) / N;
      for (var i = 0; i < N; i++) {
        var f = (i + 0.5) / N;
        var c = model === 'hsl' ? hsl2rgb01(hh, f, t) : hsy2rgb01(hh, f, t);
        var idx = (j * N + i) * 4;
        data[idx] = clamp(Math.round(c[0] * 255), 0, 255);
        data[idx + 1] = clamp(Math.round(c[1] * 255), 0, 255);
        data[idx + 2] = clamp(Math.round(c[2] * 255), 0, 255);
        data[idx + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    planeCache.key = key; planeCache.canvas = cv;
    return cv;
  }

  function drawSVFill(ctx, rect, h, model) {
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
    if (model === 'hsl' || model === 'hsy') {
      var plane = getModelPlane(model, h);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(plane, rect.x, rect.y, rect.w, rect.h);
    } else {
      var gh = ctx.createLinearGradient(rect.x, 0, rect.x + rect.w, 0);
      if (model === 'vhsv') {
        var stops = 12;
        for (var k = 0; k <= stops; k++) {
          var f = k / stops;
          gh.addColorStop(f, rgbCss(hsv2rgb(h, Math.pow(f, 1 / VHS_K), 1)));
        }
      } else {
        gh.addColorStop(0, '#ffffff');
        gh.addColorStop(1, rgbCss(hsv2rgb(h, 1, 1)));
      }
      ctx.fillStyle = gh; ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      var gv = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
      gv.addColorStop(0, 'rgba(0,0,0,0)'); gv.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.fillStyle = gv; ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
    ctx.restore();
  }

  function drawPickerOn(ctx, S, g, h, s, v, opts) {
    opts = opts || {};
    ctx.clearRect(0, 0, S, S);
    var model = opts.model || 'hsv';

    if (g.shape === 'wide') {
      var st = g.strip, rad = st.h * 0.5;
      var grad = ctx.createLinearGradient(st.x, 0, st.x + st.w, 0);
      grad.addColorStop(0, '#ff0000');
      grad.addColorStop(1 / 6, '#ffff00');
      grad.addColorStop(2 / 6, '#00ff00');
      grad.addColorStop(0.5, '#00ffff');
      grad.addColorStop(4 / 6, '#0000ff');
      grad.addColorStop(5 / 6, '#ff00ff');
      grad.addColorStop(1, '#ff0000');
      rrectPath(ctx, st.x, st.y, st.w, st.h, rad);
      ctx.fillStyle = grad; ctx.fill();
    } else {
      var N = 360;
      ctx.lineWidth = g.thick + 1.2;
      var stepA = TAU / N;
      for (var i = 0; i < N; i++) {
        var hh = i / N;
        var a = Math.PI + hh * TAU;
        ctx.beginPath();
        ctx.arc(g.cx, g.cy, g.rMid, a - stepA * 0.72, a + stepA * 0.72);
        ctx.strokeStyle = 'hsl(' + (hh * 360).toFixed(1) + ',100%,50%)';
        ctx.stroke();
      }
    }

    if (g.shape === 'triangle') {
      drawTrianglePlane(ctx, g, h);
    } else if (g.shape === 'circle') {
      ctx.save();
      ctx.beginPath(); ctx.arc(g.cx, g.cy, g.disc, 0, TAU); ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(getDiscPlane(h), g.rect.x, g.rect.y, g.rect.w, g.rect.h);
      ctx.restore();
      ctx.save();
      ctx.beginPath(); ctx.arc(g.cx, g.cy, g.disc, 0, TAU);
      ctx.lineWidth = Math.max(1.2, S * 0.011); ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(g.cx, g.cy, g.disc - Math.max(1.4, S * 0.012), 0, TAU);
      ctx.lineWidth = Math.max(0.8, S * 0.0045); ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.stroke();
      ctx.restore();
    } else {
      var rect = g.rect, rr = S * 0.035;
      ctx.save();
      rrectPath(ctx, rect.x, rect.y, rect.w, rect.h, rr);
      ctx.clip();
      drawSVFill(ctx, rect, h, model);
      ctx.restore();
    }

    if (opts.knobs === false) return;

    if (g.shape !== 'wide') {
      var ka = Math.PI + h * TAU;
      drawKnob(ctx, g.cx + Math.cos(ka) * g.rMid, g.cy + Math.sin(ka) * g.rMid, Math.max(4, g.thick * 0.5), 2.2);
    } else {
      drawKnob(ctx, g.strip.x + clamp01(h) * g.strip.w, g.strip.y + g.strip.h / 2, Math.max(4, g.strip.h * 0.52), 2);
    }

    var px, py;
    if (g.shape === 'triangle') {
      var wA = s * v, wC = v * (1 - s), wB = 1 - v;
      px = wA * g.A.x + wB * g.B.x + wC * g.C.x;
      py = wA * g.A.y + wB * g.B.y + wC * g.C.y;
    } else {
      var xy = opts.svXY || svXY(model, h, s, v);
      xy = { x: clamp01(xy.x), y: clamp01(xy.y) };
      if (g.shape === 'circle' && !opts.svXY) xy = squareToDisc(xy.x, xy.y);
      px = g.rect.x + xy.x * g.rect.w;
      py = g.rect.y + xy.y * g.rect.h;
    }
    drawKnob(ctx, px, py, Math.max(4.5, S * 0.028), 2.2);
  }

  // 设置面板里的形状缩略图用
  function paintMiniPicker(canvas, shape, model, h, s, v) {
    var S = 200;
    if (canvas.width !== S) { canvas.width = S; canvas.height = S; }
    var c = canvas.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, S, S);
    var editable = (shape === 'square' || shape === 'wide');
    var m = editable && MODELS[model] ? model : 'hsv';
    drawPickerOn(c, S, computeGeom(S, shape), h, s, v, { knobs: false, model: m });
  }

  /* ---------------- 五合一模块 ---------------- */

  function fiveModule(el, ctx, item) {
    if (!item.opts) item.opts = {};
    var opt = item.opts;

    // ---- 选项兜底（旧布局 / 缺字段也能正常跑） ----
    if (!SHAPE_NAME[opt.shape] && opt.shape !== 'circle') opt.shape = 'square';
    if (!MODELS[opt.model]) opt.model = 'hsv';
    if (opt.page !== 'color' && opt.page !== 'size' && opt.page !== 'opacity') opt.page = 'color';
    if (!opt.quant || typeof opt.quant !== 'object') {
      opt.quant = { model: 'HSV', depth: 'U8', link: false, pct: false, auto: true };
    }
    var qOpt = opt.quant;
    if (!qOpt.model) qOpt.model = 'HSV';
    if (qOpt.depth == null) qOpt.depth = 'U8';
    if (qOpt.link === undefined) qOpt.link = false;
    if (qOpt.auto === undefined) qOpt.auto = true;
    if (opt.palMode !== 'hist' && opt.palMode !== 'pal') {
      opt.palMode = (opt.pal && opt.pal !== '*hist') ? 'pal' : 'hist';
    }
    if (!opt.pal) opt.pal = '*hist';
    if (!Array.isArray(opt.slots)) opt.slots = [];
    function valid9(a) {
      return Array.isArray(a) && a.length === 9 && a.every(function (x) { return isFinite(Number(x)); });
    }
    if (!valid9(opt.sizePresets)) opt.sizePresets = DEF_SIZE_PRESETS.slice();
    if (!valid9(opt.opPresets)) opt.opPresets = DEF_OP_PRESETS.slice();

    // ---- 当前面板镜像 ----
    var h = 0.08, s = 0.62, v = 0.42;        // HSV 内部真值（0..1）
    var uiSize = 24, uiOpacity = 100;
    var sizeMin = DEF_SIZE_MIN, sizeMax = DEF_SIZE_MAX;
    var last = null;
    var curPreset = null;
    var wantSent = null;
    // 右侧快捷色带独立色板：通过 pal.get 按色板 id 取颜色，不改 Krita 全局色板（不与色板模块抢）。
    // palGetOK：null=未探测；true=后端支持独立取色；false=后端尚未重启不支持 pal.get（退回原全局色板通道）。
    var palGetOK = null;
    var palCache = { id: '', name: '', n: 0, colors: [], ro: false };
    var palFetching = false, palLastFetch = 0, palRetryAt = 0;
    var palFootBtn = null;
    var palOpenedAt = 0;   // 防长按抬手合成 click / 开菜单瞬间误关
    // 参数同步方向：
    // - 发给电脑端（Krita）的调节值实时节流发送，拖动过程中电脑端一直同步；
    // - Kriboard 自己只做本机即时显示，正在调节时不接收电脑回包，
    //   松手 0.7 秒后才恢复接收，避免中途回包把面板拽回去造成闪烁。
    var SYNC_DELAY = 700;
    var locks = { size: 0, opacity: 0, color: 0, preset: 0 };   // 仅锁「接收」：拖动中 = Infinity，松手后 = Date.now() + SYNC_DELAY

    // ---- 构造 DOM ----
    var wrap = mkEl('div', 'fv');
    el.appendChild(wrap);

    var rail = mkEl('div', 'fv-rail');
    var ball = mkEl('button', 'fv-ball');
    ball.type = 'button';
    ball.setAttribute('aria-label', '当前颜色，点按打开色彩页，长按进入吸色');
    ball.title = '点按打开色彩页 · 长按 0.5 秒吸色';
    var ballDot = mkEl('span', 'fv-balldot');
    ball.appendChild(ballDot);
    var SVG_NS = 'http://www.w3.org/2000/svg';
    var BALL_RING_C = 2 * Math.PI * 48;
    var ballRing = document.createElementNS(SVG_NS, 'svg');
    ballRing.setAttribute('class', 'fv-ballring');
    ballRing.setAttribute('viewBox', '0 0 100 100');
    ballRing.setAttribute('aria-hidden', 'true');
    var ballRingBg = document.createElementNS(SVG_NS, 'circle');
    ballRingBg.setAttribute('class', 'bg');
    ballRingBg.setAttribute('cx', '50'); ballRingBg.setAttribute('cy', '50'); ballRingBg.setAttribute('r', '48');
    var ballRingFg = document.createElementNS(SVG_NS, 'circle');
    ballRingFg.setAttribute('class', 'fg');
    ballRingFg.setAttribute('cx', '50'); ballRingFg.setAttribute('cy', '50'); ballRingFg.setAttribute('r', '48');
    ballRingFg.style.strokeDasharray = BALL_RING_C.toFixed(2);
    ballRingFg.style.strokeDashoffset = BALL_RING_C.toFixed(2);
    ballRing.appendChild(ballRingBg); ballRing.appendChild(ballRingFg);
    ball.appendChild(ballRing);
    rail.appendChild(ball);

    function buildRailSeg(kind, label) {
      var seg = mkEl('div', 'fv-rseg');
      seg.setAttribute('role', 'slider');
      seg.setAttribute('data-rail', kind);
      seg.setAttribute('aria-label', kind === 'size' ? '笔刷大小滑条' : '笔刷不透明度滑条');
      var head = mkEl('div', 'fv-rhead');
      head.appendChild(mkEl('b', 'fv-rlab', label));
      var val = mkEl('span', 'fv-rval', '');
      head.appendChild(val);
      var track = mkEl('div', 'fv-rtrack');
      var fill = mkEl('i', 'fv-rfill');
      var knob = mkEl('i', 'fv-rknob');
      track.appendChild(fill); track.appendChild(knob);
      seg.appendChild(head); seg.appendChild(track);
      return { seg: seg, val: val, track: track, fill: fill, knob: knob };
    }
    var rSize = buildRailSeg('size', 'S');
    var rOp = buildRailSeg('opacity', 'O');
    rail.appendChild(rSize.seg);
    rail.appendChild(rOp.seg);

    var main = mkEl('div', 'fv-main');
    var quantHost = mkEl('div', 'fv-quant');
    var pages = mkEl('div', 'fv-pages');

    // —— 色彩页 ——
    var pageColor = mkEl('div', 'fv-page fv-page-color');
    pageColor.setAttribute('data-page', 'color');
    var pick = mkEl('div', 'fv-pick');
    var wheelCanvas = document.createElement('canvas');
    wheelCanvas.className = 'fv-wcv';
    pick.appendChild(wheelCanvas);
    var wheelCtx = wheelCanvas.getContext('2d');
    var shapeBtn = mkEl('button', 'fv-pbtn fv-shapebtn');
    shapeBtn.type = 'button';
    shapeBtn.setAttribute('aria-label', '切换取色器形状');
    shapeBtn.setAttribute('title', '切换取色器形状');
    for (var si = 0; si < 3; si++) shapeBtn.appendChild(mkEl('i'));
    var modelBtn = mkEl('button', 'fv-pbtn fv-modelbtn', 'HSV');
    modelBtn.type = 'button';
    modelBtn.setAttribute('aria-label', '色彩模型');
    modelBtn.setAttribute('title', '切换色彩模型');
    var shapeMenu = mkEl('div', 'fv-menu fv-shapemenu');
    var modelMenu = mkEl('div', 'fv-menu fv-modelmenu');
    var palMenu = mkEl('div', 'fv-menu fv-palmenu');
    var palTitle = mkEl('div', 'fv-paltitle', '右侧快捷色带用哪个色板');
    var palList = mkEl('div', 'fv-pallist');
    palMenu.appendChild(palTitle); palMenu.appendChild(palList);
    pick.appendChild(shapeBtn); pick.appendChild(modelBtn);
    pick.appendChild(shapeMenu); pick.appendChild(modelMenu);

    var strip = mkEl('div', 'fv-strip');
    strip.setAttribute('aria-label', '色带');
    var stripBtns = [];
    for (var hi = 0; hi < 8; hi++) {
      var sb = mkEl('button', 'fv-sw');
      sb.type = 'button';
      sb.setAttribute('data-i', String(hi));
      strip.appendChild(sb);
      stripBtns.push(sb);
    }
    pageColor.appendChild(pick); pageColor.appendChild(strip); pageColor.appendChild(palMenu);
    pages.appendChild(pageColor);

    // —— 大小页 / 不透明度页 ——
    function buildPresetPage(name) {
      var page = mkEl('div', 'fv-page fv-page-presets');
      page.setAttribute('data-page', name);
      var col = mkEl('div', 'fv-ctrlcol');
      var plus = mkEl('button', 'fv-step', '+');
      plus.type = 'button';
      plus.setAttribute('aria-label', name === 'size' ? '增大笔刷大小' : '增大不透明度');
      col.appendChild(plus);
      var slots = [];
      var offset = name === 'size' ? 0 : 4;
      for (var i = 0; i < 4; i++) {
        var slot = offset + i;
        var q = mkEl('button', 'fv-qslot');
        q.type = 'button';
        q.setAttribute('data-slot', String(slot));
        q.setAttribute('aria-label', '快捷笔刷位 ' + (slot + 1));
        var im = document.createElement('img');
        im.alt = '';
        im.decoding = 'async';
        im.style.display = 'none';
        q.appendChild(im);
        var ph = mkEl('i', 'fv-qph', '+');
        q.appendChild(ph);
        col.appendChild(q);
        slots.push({ btn: q, img: im, ph: ph, slot: slot });
      }
      var minus = mkEl('button', 'fv-step', '−');
      minus.type = 'button';
      minus.setAttribute('aria-label', name === 'size' ? '减小笔刷大小' : '减小不透明度');
      col.appendChild(minus);

      var grid = mkEl('div', 'fv-presets');
      var cells = [];
      for (var k = 0; k < 9; k++) {
        var b = mkEl('button', 'fv-preset');
        b.type = 'button';
        b.setAttribute('aria-label', (name === 'size' ? '大小预设 ' : '不透明度预设 ') + (k + 1));
        var lab = mkEl('span', 'fv-plabel', '');
        var bar = mkEl('i', 'fv-lpbar');
        b.appendChild(lab); b.appendChild(bar);
        grid.appendChild(b);
        cells.push({ btn: b, label: lab });
      }
      page.appendChild(col); page.appendChild(grid);
      pages.appendChild(page);
      return { page: page, col: col, grid: grid, cells: cells, plus: plus, minus: minus, slots: slots };
    }
    var pSize = buildPresetPage('size');
    var pOp = buildPresetPage('opacity');
    main.appendChild(quantHost); main.appendChild(pages);
    wrap.appendChild(rail); wrap.appendChild(main);
    var pageEls = { color: pageColor, size: pSize.page, opacity: pOp.page };
    var quickEls = pSize.slots.concat(pOp.slots);

    // —— 顶部量化拾色器：复用现成的 KB.ColorBars（保留原先那套样式与交互） ——
    // 电脑端照旧实时同步；Kriboard 这边只在松手 0.7 秒后恢复接收回包。
    var qItem = { id: item.id + ':q', type: 'colorbars', w: 3, h: 1, opts: qOpt };
    var qCtx = {
      link: {
        send: function (channel, data) {
          if (channel === 'color.set') {
            qLiveSender.flush();             // 量化条拖动中的实时包先收尾，避免旧值晚到
            ctx.link.send(channel, data);
            var lo = qBars && qBars._lastOut;
            var arr = lo && (lo.display || (Array.isArray(lo.rgb) ? lo.rgb : null));
            if (arr && KB.board) KB.board.noteColorSent(arr);
            locks.color = Date.now() + SYNC_DELAY;
            return;
          }
          ctx.link.send(channel, data);
        },
      },
    };
    var qBars = new KB.ColorBars(quantHost, qCtx, qItem);

    /* ---------------- 尺寸单位 ---------------- */
    function fit() {
      if (!el.isConnected) {
        window.removeEventListener('resize', fit);
        return;
      }
      var w = wrap.clientWidth || el.clientWidth || 320;
      var scale = clamp(w / 340, 0.62, 1.16);
      wrap.style.fontSize = (13 * scale).toFixed(2) + 'px';
      scheduleWheel();
    }

    /* ---------------- 颜色镜像与联动（电脑端实时同步，本机松手 0.7 秒后接收回包） ---------------- */
    var sender = new KB.Throttle(20, function (packet) {
      ctx.link.send('color.set', { model: 'HSV', vals: packet.vals });
    });
    // 顶部量化条拖动时也把实时包发给电脑端（仍由 ColorBars 松手时发最终值）
    var qLiveSender = new KB.Throttle(20, function (c) {
      if (!c) return;
      if (c.model === 'HSV' || c.model === 'HSL' || c.model === 'HSI' || c.model === 'HSY') {
        ctx.link.send('color.set', { model: c.model, vals: c.vals, rgb: { model: c.model, vals: c.vals } });
      } else if (c.rgb) {
        ctx.link.send('color.set', { rgb: c.rgb });
      }
    });
    var colorRaf = 0;
    function curRgb() { return hsv2rgb(h, s, v); }
    function packetOf() {
      var rgb = curRgb();
      return {
        rgb: rgb, rgbf: [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255],
        model: 'HSV', vals: [clamp01(h), clamp01(s), clamp01(v)],
        h: clamp01(h) * 360, s: clamp01(s), v: clamp01(v),
      };
    }
    function syncColorUINow() {
      var rgb = curRgb();
      var css = rgbCss(rgb);
      wrap.style.setProperty('--fv-col', css);
      ballDot.style.backgroundColor = css;
      paintStripActive(rgb);
    }
    function syncColorUI() {
      if (colorRaf) return;
      colorRaf = requestAnimationFrame(function () { colorRaf = 0; syncColorUINow(); });
    }
    function emitColor(final) {
      var p = packetOf();
      if (qBars) qBars.setLocalColor(p);
      if (KB.board) KB.board.syncColor(p, item.id);
      sender.push(p);                        // 拖动中持续发送，电脑端实时跟着变
      if (final) {
        sender.flush();
        if (KB.board) KB.board.noteColorSent(p.rgb);
        locks.color = Date.now() + SYNC_DELAY;   // 松手后 0.7 秒才恢复接收电脑回包
      } else {
        locks.color = Infinity;                  // 调节期间不接收回包
      }
      syncColorUI();
      scheduleWheel();
    }

    /* ---------------- 顶部量化拾色器：复用现成的 KB.ColorBars ---------------- */
    function effectiveModel() {
      return (opt.shape === 'square' || opt.shape === 'wide') ? opt.model : 'hsv';
    }
    function modelForPicker() {
      var m = effectiveModel();
      if (m === 'hsl') return 'HSL';
      if (m === 'hsy') return 'HSY';
      return 'HSV';
    }
    function csModelFromDoc(cs) {
      if (!cs || !cs.model) return null;
      if (cs.model === 'RGBA') return cs.use_hsx ? (cs.hsx || 'HSV') : 'RGBA';
      return cs.model;
    }
    function syncQuantModelNow() {
      if (qOpt.link !== false || qOpt.auto === false) return;
      var want = modelForPicker();
      if (qBars.model !== want) {
        qOpt.model = want;
        qBars.setModel(want);
      } else if (qOpt.model !== want) {
        qOpt.model = want;
      }
    }
    function syncQuantFromState(state) {
      if (!state) return;
      var cs = state.colorsel;
      if (qOpt.link !== false) {
        if (cs) {
          var wantDoc = csModelFromDoc(cs);
          if (wantDoc && wantDoc !== qBars.model) qBars.setModel(wantDoc);
          qOpt.model = qBars.model;
          qOpt.depth = cs.depth || qOpt.depth;
          qOpt.profile = cs.profile || qOpt.profile;
          qOpt.pct = !!cs.pct;
        }
      } else if (qOpt.auto !== false) {
        syncQuantModelNow();
      }
      qBars.opt.depth = qOpt.depth;
      qBars.opt.pct = !!qOpt.pct;
      qBars.paint();
    }

    /* ---------------- 色带（历史色彩 / 指定色板） ---------------- */
    function curStripPalId() {
      if (opt.palMode === 'hist') return '*hist';
      return opt.pal || '*hist';
    }
    function curStripPalLabel() {
      var id = curStripPalId();
      if (id === '*hist') return '历史色彩';
      if (palCache.id === id && palCache.name) return palCache.name;
      var list = (last && last.pal && last.pal.list) || [];
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
      return id;
    }
    function refreshPalFromBackend(force) {
      if (opt.palMode !== 'pal' || palGetOK === false) return;
      var target = opt.pal || (last && last.pal && last.pal.id) || '';
      if (!target || target === '*hist') return;
      if (!ctx.link || typeof ctx.link.cmd !== 'function') { palGetOK = false; return; }
      var nowTs = Date.now();
      if (!force && (palFetching || nowTs - palLastFetch < 1500)) return;
      if (!force && nowTs < palRetryAt) return;
      palFetching = true;
      palLastFetch = nowTs;
      ctx.link.cmd('pal.get', { id: target }, 3000).then(function (res) {
        palFetching = false;
        if (res && res.id) {
          palGetOK = true;
          palCache = {
            id: res.id, name: res.name || res.id,
            n: res.n != null ? res.n : (res.colors || []).length,
            colors: res.colors || [], ro: !!res.ro,
          };
          // 存档里的色板若已被删除，后端回落到现有色板：跟着落到真实存在的 id 上
          if (res.id !== '*hist' && res.id !== target) opt.pal = res.id;
          palRetryAt = 0;
          paintStrip();
        } else {
          palRetryAt = Date.now() + 15000;
        }
      }).catch(function () {
        palFetching = false;
        // 后端还没重启（旧后端不认识 pal.get）时立刻退回兼容通道，不反复重试
        if (palGetOK === null) {
          palGetOK = false;
          paintStrip();
        } else {
          palRetryAt = Date.now() + 15000;
        }
      });
    }
    function stripList() {
      var p = last && last.pal;
      if (opt.palMode === 'hist') return { arr: ((p && p.hist) || []).slice(0, 8), ro: true };
      if (palGetOK !== false) {
        var wantId = opt.pal || (p && p.id) || '';
        if (wantId === '*hist') return { arr: ((p && p.hist) || []).slice(0, 8), ro: true };
        if (palCache.id === wantId) return { arr: (palCache.colors || []).slice(0, 8), ro: !!palCache.ro };
        if (p && p.id === wantId) return { arr: (p.colors || []).slice(0, 8), ro: false };
        return { arr: [], ro: false };
      }
      if (!p) return { arr: [], ro: true };
      return { arr: (p.colors || []).slice(0, 8), ro: p.id === '*hist' };
    }
    function paintStripActive(rgb) {
      if (!rgb) rgb = curRgb();
      var arr = stripList().arr;
      for (var i = 0; i < 8; i++) {
        var b = stripBtns[i], c = arr[i];
        var on = !!c && Math.abs(c[0] - rgb[0]) <= 2 && Math.abs(c[1] - rgb[1]) <= 2 && Math.abs(c[2] - rgb[2]) <= 2;
        b.classList.toggle('on', on);
      }
    }
    function paintStrip() {
      if (palFootBtn) palFootBtn.textContent = '色带色板：' + curStripPalLabel() + ' ›';
      var q = stripList();
      for (var i = 0; i < 8; i++) {
        var b = stripBtns[i], c = q.arr[i];
        if (c) {
          b.classList.add('has');
          b.style.backgroundColor = 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')';
        } else {
          b.classList.remove('has');
          b.style.backgroundColor = '';
        }
        b.classList.toggle('ro', !c && q.ro);
        b.setAttribute('aria-label', c ? '色带第 ' + (i + 1) + ' 格' : '色带第 ' + (i + 1) + ' 格（空）');
      }
      paintStripActive();
    }
    function tapStrip(i) {
      if (ctx.editing) return;
      var p = last && last.pal;
      if (!p) return;
      var q = stripList();
      var rgb = q.arr[i];
      if (rgb) {
        // 只改前景色；历史色彩由 Krita 在真正画下去之后自己收，不在选色时入史。
        // 发电脑端立即执行；本机在松手 0.7 秒后才恢复接收回包。
        ctx.link.send('param.set', { id: 'pal.use', v: [rgb[0], rgb[1], rgb[2]] });
        var hsv = rgb2hsv(rgb[0], rgb[1], rgb[2]);
        h = hsv[0]; s = hsv[1]; v = hsv[2];
        wheel.sv = null;
        emitColor(true);
        if (KB.buzz) KB.buzz(8);
        if (KB.sfx) KB.sfx.play('palette');
        return;
      }
      if (q.ro || opt.palMode !== 'pal') return;   // 历史色带只读，空白格不写
      var cur = curRgb();
      if (palGetOK !== false && curStripPalId() !== '*hist') {
        // 写进色带正在显示的这个色板，而不是全局当前色板
        ctx.link.send('param.set', { id: 'pal.addto', v: { pal: curStripPalId(), rgb: cur } });
        setTimeout(function () { refreshPalFromBackend(true); }, 260);
      } else {
        ctx.link.send('param.set', { id: 'pal.add', v: [cur[0], cur[1], cur[2]] });
      }
      if (KB.buzz) KB.buzz(12);
      if (KB.sfx) KB.sfx.play('palette');
      if (ctx.toast) ctx.toast('已加入「' + curStripPalLabel() + '」');
    }
    var stripHoldTimer = 0, stripDownX = 0, stripDownY = 0, stripHoldFired = false;
    strip.addEventListener('click', function (e) {
      if (stripHoldFired) { stripHoldFired = false; return; }
      var t = e.target.closest ? e.target.closest('.fv-sw') : null;
      if (!t) return;
      tapStrip(Number(t.getAttribute('data-i')));
    });
    strip.addEventListener('pointerdown', function (e) {
      if (ctx.editing) return;
      stripHoldFired = false;
      stripDownX = e.clientX; stripDownY = e.clientY;
      clearTimeout(stripHoldTimer);
      try { strip.setPointerCapture(e.pointerId); } catch (err) {}
      stripHoldTimer = setTimeout(function () {
        stripHoldFired = true;
        if (KB.buzz) KB.buzz(12);
        openPalMenu();
      }, 450);
    });
    strip.addEventListener('pointermove', function (e) {
      if (Math.hypot(e.clientX - stripDownX, e.clientY - stripDownY) > 10) clearTimeout(stripHoldTimer);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
      strip.addEventListener(ev, function () { clearTimeout(stripHoldTimer); });
    });

    /* ---------------- 取色器绘制与手势 ---------------- */
    var wheel = { S: 0, geom: null, drag: null, raf: 0, sv: null, offX: 0, offY: 0 };
    function lockedSVXY(model) {
      var lk = wheel.sv;
      if (!lk || lk.model !== model || lk.h !== h) return null;
      if (lk.hex !== rgbHex(hsv2rgb(h, s, v))) return null;
      return { x: lk.x, y: lk.y };
    }
    function paintWheel() {
      var W = pick.clientWidth, H = pick.clientHeight;
      if (!W || !H) return;
      var S = Math.min(W, H);
      var offX = (W - S) / 2, offY = (H - S) / 2;
      var dpr = Math.min(3, window.devicePixelRatio || 1);
      var pxW = Math.round(W * dpr), pxH = Math.round(H * dpr);
      if (wheelCanvas.width !== pxW || wheelCanvas.height !== pxH) {
        wheelCanvas.width = pxW; wheelCanvas.height = pxH;
      }
      wheelCtx.setTransform(pxW / W, 0, 0, pxH / H, 0, 0);
      wheelCtx.clearRect(0, 0, W, H);
      wheelCtx.save();
      wheelCtx.translate(offX, offY);
      var geom = computeGeom(S, opt.shape);
      wheel.geom = geom; wheel.S = S; wheel.offX = offX; wheel.offY = offY;
      var eff = effectiveModel();
      drawPickerOn(wheelCtx, S, geom, h, s, v, {
        knobs: true, model: eff, svXY: lockedSVXY(eff),
      });
      wheelCtx.restore();
      if (shapeMenu.classList.contains('open')) paintShapeMinis();
    }
    function scheduleWheel() {
      if (wheel.raf) return;
      wheel.raf = requestAnimationFrame(function () { wheel.raf = 0; paintWheel(); });
    }
    function paintShapeMinis() {
      Array.prototype.forEach.call(shapeMenu.children, function (btn) {
        var c = btn.querySelector('canvas');
        if (c) paintMiniPicker(c, btn.getAttribute('data-shape'), opt.model, h, s, v);
        btn.classList.toggle('is-sel', btn.getAttribute('data-shape') === opt.shape);
      });
    }
    function closeShapeMenu() {
      shapeMenu.classList.remove('open');
      shapeBtn.setAttribute('aria-expanded', 'false');
    }
    function closePalMenu() {
      if (palMenu) palMenu.classList.remove('open');
    }
    function openPalMenu() {
      closeShapeMenu(); closeModelMenu();
      buildPalMenu();
      palOpenedAt = Date.now();
      palMenu.classList.add('open');
    }
    function buildPalMenu() {
      palList.innerHTML = '';
      var curId = curStripPalId();
      var p = (last && last.pal) || { list: [], hist: [], colors: [] };
      var entries = [{ id: '*hist', name: '历史色彩', ro: true }].concat(p.list || []);
      entries.forEach(function (it) {
        var b = mkEl('button', 'fv-pal-opt' + (it.id === curId ? ' is-sel' : ''));
        b.type = 'button';
        b.setAttribute('data-pid', it.id);
        b.appendChild(mkEl('span', 'fp-name', it.name || it.id));
        var right = mkEl('span', 'fp-right');
        var dots = mkEl('i', 'fp-dots');
        var sample = [];
        if (it.id === '*hist') sample = (p.hist || []).slice(0, 3);
        else if (it.id === palCache.id) sample = (palCache.colors || []).slice(0, 3);
        else if (it.id === p.id) sample = (p.colors || []).slice(0, 3);
        sample.forEach(function (rgb) {
          var d = mkEl('i', 'fp-dot');
          d.style.backgroundColor = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
          dots.appendChild(d);
        });
        if (sample.length) right.appendChild(dots);
        if (it.id === curId) right.appendChild(mkEl('b', 'fp-check', '✓'));
        b.appendChild(right);
        palList.appendChild(b);
      });
    }
    palList.addEventListener('click', function (e) {
      if (Date.now() - palOpenedAt < 260) return;   // 开菜单那一瞬的抬起合成 click 不算用户点选
      var b = e.target && e.target.closest ? e.target.closest('.fv-pal-opt') : null;
      if (!b || ctx.editing) return;
      var id = b.getAttribute('data-pid');
      opt.pal = id;
      opt.palMode = id === '*hist' ? 'hist' : 'pal';
      wantSent = null;
      palLastFetch = 0;
      if (opt.palMode === 'pal') refreshPalFromBackend(true);
      paintStrip();
      saveOpts();
      closePalMenu();
      if (ctx.toast) ctx.toast('右侧色带：' + curStripPalLabel());
      if (KB.buzz) KB.buzz(8);
      if (KB.sfx) KB.sfx.play('palette');
    });
    function closeModelMenu() {
      modelMenu.classList.remove('open');
      modelBtn.classList.remove('is-open');
      modelBtn.setAttribute('aria-expanded', 'false');
    }
    function syncWheelModelUI() {
      var editable = opt.shape === 'square' || opt.shape === 'wide';
      modelBtn.textContent = editable ? MODELS[opt.model].name : 'HSV';
      modelBtn.disabled = !editable;
      modelBtn.title = editable ? '切换色彩模型' : '此形状固定为 HSV 取色器';
      modelBtn.classList.toggle('off', !editable);
      Array.prototype.forEach.call(modelMenu.children, function (b) {
        var on = b.getAttribute('data-model') === opt.model;
        b.classList.toggle('is-sel', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      Array.prototype.forEach.call(shapeMenu.children, function (b) {
        b.classList.toggle('is-sel', b.getAttribute('data-shape') === opt.shape);
      });
    }
    function openShapeMenu() {
      closeModelMenu(); closePalMenu();
      shapeMenu.classList.add('open');
      shapeBtn.setAttribute('aria-expanded', 'true');
      paintShapeMinis();
    }
    function openModelMenu() {
      if (modelBtn.disabled) return;
      closeShapeMenu();
      modelMenu.classList.add('open');
      modelBtn.classList.add('is-open');
      modelBtn.setAttribute('aria-expanded', 'true');
      syncWheelModelUI();
    }

    // 形状 / 模型菜单
    SHAPES.forEach(function (pair) {
      var id = pair[0], name = pair[1];
      var b = mkEl('button', 'fv-shape-opt');
      b.type = 'button';
      b.setAttribute('data-shape', id);
      b.setAttribute('role', 'menuitem');
      var cv = document.createElement('canvas');
      cv.setAttribute('aria-hidden', 'true');
      b.appendChild(cv);
      b.appendChild(mkEl('span', null, name));
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        setShape(id);
        closeShapeMenu();
        if (ctx.toast) ctx.toast('取色器形状：' + name);
        if (KB.buzz) KB.buzz(8);
      });
      shapeMenu.appendChild(b);
    });
    palFootBtn = mkEl('button', 'fv-shape-palbtn', '色带色板：历史色彩 ›');
    palFootBtn.type = 'button';
    palFootBtn.setAttribute('aria-label', '选择右侧色带色板');
    palFootBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (ctx.editing) return;
      openPalMenu();
    });
    shapeMenu.appendChild(palFootBtn);
    MODEL_ORDER.forEach(function (id) {
      var b = mkEl('button', 'fv-model-opt', MODELS[id].name);
      b.type = 'button';
      b.setAttribute('data-model', id);
      b.setAttribute('role', 'menuitemradio');
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (modelBtn.disabled) return;
        setPickerModel(id);
        closeModelMenu();
        if (ctx.toast) ctx.toast('色彩模型：' + MODELS[id].name);
        if (KB.buzz) KB.buzz(8);
      });
      modelMenu.appendChild(b);
    });

    function setShape(id) {
      if (!SHAPE_NAME[id]) return;
      opt.shape = id;
      wheel.sv = null;
      closeShapeMenu(); closeModelMenu();
      syncWheelModelUI();
      syncQuantModelNow();
      scheduleWheel();
      saveOpts();
    }
    function setPickerModel(id) {
      if (!MODELS[id]) return;
      if (opt.shape !== 'square' && opt.shape !== 'wide') return;
      if (opt.model === id) return;
      opt.model = id;
      wheel.sv = null;
      syncWheelModelUI();
      syncQuantModelNow();
      scheduleWheel();
      saveOpts();
    }
    function saveOpts() {
      if (ctx.saveLayout) { try { ctx.saveLayout(); } catch (e) { /* 忽略 */ } }
    }

    function wheelPoint(e) {
      var r = wheelCanvas.getBoundingClientRect();
      var x = (e.clientX - r.left) * (wheel.S / (r.width || 1)) - wheel.offX;
      var y = (e.clientY - r.top) * (wheel.S / (r.height || 1)) - wheel.offY;
      return { x: x, y: y };
    }
    function applyWheelAt(p) {
      if (!wheel.drag || !wheel.geom) return;
      var g = wheel.geom, mode = wheel.drag.mode;
      if (mode === 'h') {
        if (g.shape === 'wide') {
          h = clamp01((p.x - g.strip.x) / g.strip.w);
        } else {
          var a = Math.atan2(p.y - g.cy, p.x - g.cx) - Math.PI;
          var hh = (a / TAU) % 1;
          if (hh < 0) hh += 1;
          h = hh;
        }
        wheel.sv = null;
      } else {
        if (g.shape === 'triangle') {
          var bc = bary(p, g.A, g.B, g.C);
          var a2 = Math.max(0, bc.a), b2 = Math.max(0, bc.b), c2 = Math.max(0, bc.c);
          var sum = a2 + b2 + c2;
          if (sum > 1e-9) { a2 /= sum; b2 /= sum; c2 /= sum; }
          var vv = clamp01(a2 + c2);
          v = vv;
          s = vv > 1e-6 ? clamp01(a2 / vv) : 0;
          wheel.sv = null;
        } else {
          var model = effectiveModel();
          var fx, fy, kx, ky;
          if (g.shape === 'circle') {
            var hw = g.rect.w / 2, hh2 = g.rect.h / 2;
            var nx = (p.x - g.rect.x - hw) / hw, ny = (p.y - g.rect.y - hh2) / hh2;
            var rr = Math.hypot(nx, ny);
            if (rr > 1) { nx /= rr; ny /= rr; rr = 1; }
            var sq = discToSquare(nx, ny);
            fx = sq.x; fy = sq.y;
            kx = (nx + 1) / 2; ky = (ny + 1) / 2;
          } else {
            fx = clamp01((p.x - g.rect.x) / g.rect.w);
            fy = clamp01((p.y - g.rect.y) / g.rect.h);
            kx = fx; ky = fy;
          }
          var mc = modelCoordsToHsv(model, h, fx, 1 - fy);
          s = clamp01(mc.s); v = clamp01(mc.v);
          wheel.sv = { model: model, h: h, x: kx, y: ky, hex: rgbHex(hsv2rgb(h, s, v)) };
        }
      }
      emitColor(false);
    }
    wheelCanvas.addEventListener('pointerdown', function (e) {
      if (ctx.editing) return;
      if (e.button != null && e.button !== 0) return;
      var g = wheel.geom;
      if (!g) return;
      var p = wheelPoint(e), mode = null;
      if (g.shape === 'wide') {
        if (p.x >= g.strip.x - 6 && p.x <= g.strip.x + g.strip.w + 6 && p.y >= g.strip.y - 8 && p.y <= g.strip.y + g.strip.h + 8) mode = 'h';
        else if (p.x >= g.rect.x - 4 && p.x <= g.rect.x + g.rect.w + 4 && p.y >= g.rect.y - 4 && p.y <= g.rect.y + g.rect.h + 4) mode = 'sv';
      } else {
        var dx = p.x - g.cx, dy = p.y - g.cy, dist = Math.hypot(dx, dy);
        if (dist >= g.rIn - 6 && dist <= g.R + 14) mode = 'h';
        else if (g.shape === 'square') {
          if (p.x >= g.rect.x - 4 && p.x <= g.rect.x + g.rect.w + 4 && p.y >= g.rect.y - 4 && p.y <= g.rect.y + g.rect.h + 4) mode = 'sv';
        } else if (g.shape === 'circle') {
          if (dist <= g.rIn - 2) mode = 'sv';
        } else {
          var bc = bary(p, g.A, g.B, g.C);
          if (bc.a >= -0.04 && bc.b >= -0.04 && bc.c >= -0.04) mode = 'sv';
        }
      }
      if (!mode) return;
      e.preventDefault();
      try { wheelCanvas.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      wheel.drag = { id: e.pointerId, mode: mode };
      applyWheelAt(p);
    });
    wheelCanvas.addEventListener('pointermove', function (e) {
      if (!wheel.drag || wheel.drag.id !== e.pointerId) return;
      e.preventDefault();
      applyWheelAt(wheelPoint(e));
    });
    function endWheel(e) {
      if (!wheel.drag || wheel.drag.id !== e.pointerId) return;
      wheel.drag = null;
      emitColor(true);
    }
    wheelCanvas.addEventListener('pointerup', endWheel);
    wheelCanvas.addEventListener('pointercancel', function (e) {
      if (wheel.drag && wheel.drag.id === e.pointerId) {
        wheel.drag = null;
        emitColor(true);
      }
    });

    shapeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (ctx.editing) return;
      if (shapeMenu.classList.contains('open')) closeShapeMenu(); else openShapeMenu();
    });
    modelBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (ctx.editing) return;
      if (modelMenu.classList.contains('open')) closeModelMenu(); else openModelMenu();
    });
    function onDocDown(e) {
      if (!el.isConnected) { document.removeEventListener('pointerdown', onDocDown, true); return; }
      if (shapeMenu.classList.contains('open') && !shapeMenu.contains(e.target) && !shapeBtn.contains(e.target)) closeShapeMenu();
      if (modelMenu.classList.contains('open') && !modelMenu.contains(e.target) && !modelBtn.contains(e.target)) closeModelMenu();
      if (Date.now() - palOpenedAt >= 260 && palMenu.classList.contains('open') && !palMenu.contains(e.target) && !strip.contains(e.target) &&
          !shapeMenu.contains(e.target)) closePalMenu();
    }
    document.addEventListener('pointerdown', onDocDown, true);

    /* ---------------- 预设 3×3（单击取值，长按 2 秒覆盖） ---------------- */
    var HOLD_MS = 2000;

    function sizeToT(val) {
      return Math.log(clamp(val, sizeMin, sizeMax)) / Math.log(sizeMax / Math.max(0.0001, sizeMin));
    }
    function sizeFromT(t) {
      t = clamp01(t);
      return clamp(Math.exp(t * Math.log(sizeMax / Math.max(0.0001, sizeMin))) * sizeMin, sizeMin, sizeMax);
    }
    function normSize(val) {
      val = clamp(Number(val) || sizeMin, sizeMin, sizeMax);
      // 大小最多保留一位小数（不出现 4.24 这种两位小数，用户反馈看着强迫症）
      return val < 20 ? Math.round(val * 10) / 10 : Math.round(val);
    }
    function normOp(val) { return Math.round(clamp(Number(val) || 0, 0, 100)); }
    function fmtSize(val) {
      return String(normSize(val));
    }
    function fmtPresetSize(val) {
      val = normSize(val);
      if (val < 10) {
        return Math.abs(val - Math.round(val * 10) / 10) < 1e-9 ? val.toFixed(1) : String(val);
      }
      return fmtSize(val);
    }
    function sizeStepFor(val) { return val < 5 ? 0.1 : val < 20 ? 0.5 : val < 100 ? 1 : 5; }

    function sendValue(pid, val) {
      if (ctx.paramSupported) {
        ctx.link.send('param.set', { id: pid, v: val });
      } else {
        ctx.link.send('brush.' + (pid.indexOf('.') >= 0 ? pid.split('.')[1] : pid) + '.set', { v: val });
      }
    }
    // 电脑端实时同步（拖动中按 20ms 节流持续发送，松手 flush 最终值）；
    // locks 只负责让 Kriboard 在调节中及松手 0.7 秒内不接收回包。
    var sizeSender = new KB.Throttle(20, function (val) { sendValue('brush.size', val); });
    var opSender = new KB.Throttle(20, function (val) { sendValue('brush.opacity', val); });

    function presetVal(kind, i) { return kind === 'size' ? opt.sizePresets[i] : opt.opPresets[i]; }
    function tapPreset(kind, i) {
      if (kind === 'size') {
        var nv = normSize(presetVal(kind, i));
        uiSize = nv;
        sizeSender.push(nv); sizeSender.flush();
        locks.size = Date.now() + SYNC_DELAY;
      } else {
        var no = normOp(presetVal(kind, i));
        uiOpacity = no;
        opSender.push(no); opSender.flush();
        locks.opacity = Date.now() + SYNC_DELAY;
      }
      syncValueUI();
      if (KB.buzz) KB.buzz(8);
      if (KB.sfx) KB.sfx.play('slider', kind === 'size' ? sizeToT(uiSize) : uiOpacity / 100);
    }
    function overwritePreset(kind, i, btn) {
      if (kind === 'size') {
        var sv = normSize(uiSize);
        opt.sizePresets[i] = sv;
        if (ctx.toast) ctx.toast('已覆盖：当前大小 ' + fmtSize(uiSize) + ' → 预设 ' + fmtPresetSize(sv));
      } else {
        var ov = normOp(uiOpacity);
        opt.opPresets[i] = ov;
        if (ctx.toast) ctx.toast('已覆盖：当前不透明度 ' + ov + '% → 预设 ' + ov + '%');
      }
      saveOpts();
      syncValueUI();
      btn.classList.remove('wrote');
      void btn.offsetWidth;
      btn.classList.add('wrote');
      if (KB.buzz) KB.buzz(24);
    }

    function bindPreset(btn, kind, idx) {
      var pid = null, sx = 0, sy = 0, t0 = 0, timer = null, raf = 0, fired = false, moved = false;
      function setP(p) { btn.style.setProperty('--p', clamp01(p).toFixed(3)); }
      function clearHold() {
        if (timer) { clearTimeout(timer); timer = null; }
        if (raf) { cancelAnimationFrame(raf); raf = 0; }
        btn.classList.remove('pressing');
        setP(0);
      }
      function tick() {
        if (!timer) return;
        setP((Date.now() - t0) / HOLD_MS);
        raf = requestAnimationFrame(tick);
      }
      btn.addEventListener('pointerdown', function (e) {
        if (ctx.editing) return;
        if (e.button != null && e.button !== 0) return;
        pid = e.pointerId; sx = e.clientX; sy = e.clientY; t0 = Date.now();
        fired = false; moved = false;
        try { btn.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        btn.classList.remove('wrote');
        btn.classList.add('pressing');
        setP(0);
        timer = setTimeout(function () {
          fired = true;
          btn.classList.remove('pressing');
          setP(1);
          overwritePreset(kind, idx, btn);
          clearHold();
        }, HOLD_MS);
        raf = requestAnimationFrame(tick);
        e.preventDefault();
      });
      btn.addEventListener('pointermove', function (e) {
        if (pid == null || e.pointerId !== pid) return;
        if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 8) {
          moved = true;
          clearHold();
          pid = null;
        }
      });
      function up(e) {
        if (pid == null || e.pointerId !== pid) return;
        pid = null;
        clearHold();
        if (!fired && !moved) tapPreset(kind, idx);
      }
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', function (e) {
        if (pid != null && e.pointerId !== pid) return;
        pid = null; clearHold();
      });
    }
    for (var pi = 0; pi < 9; pi++) {
      bindPreset(pSize.cells[pi].btn, 'size', pi);
      bindPreset(pOp.cells[pi].btn, 'opacity', pi);
    }

    function bumpVal(node) {
      node.classList.remove('bump');
      void node.offsetWidth;
      node.classList.add('bump');
    }
    function setTxtIf(el, s) { if (el.textContent !== s) el.textContent = s; }
    function setStyIf(el, k, v) { if (el.style[k] !== v) el.style[k] = v; }
    function setDisIf(el, b) { if (el.disabled !== b) el.disabled = b; }

    function syncPresets() {
      ['size', 'opacity'].forEach(function (kind) {
        var cells = kind === 'size' ? pSize.cells : pOp.cells;
        cells.forEach(function (o, i) {
          var val = presetVal(kind, i);
          setTxtIf(o.label, kind === 'size' ? fmtPresetSize(val) : Math.round(normOp(val)) + '%');
          var cur = kind === 'size'
            ? Math.abs(uiSize - normSize(val)) < 1e-6
            : Math.round(uiOpacity) === normOp(val);
          o.btn.classList.toggle('on', cur);
        });
      });
    }
    function syncValueUI() {
      var tS = sizeToT(uiSize), tO = clamp01(uiOpacity / 100);
      setStyIf(rSize.fill, 'height', (tS * 100).toFixed(2) + '%');
      setStyIf(rSize.knob, 'bottom', (tS * 100).toFixed(2) + '%');
      setStyIf(rOp.fill, 'height', (tO * 100).toFixed(2) + '%');
      setStyIf(rOp.knob, 'bottom', (tO * 100).toFixed(2) + '%');
      setTxtIf(rSize.val, fmtSize(uiSize));
      setTxtIf(rOp.val, Math.round(uiOpacity) + '%');
      setDisIf(pSize.plus, uiSize >= sizeMax - 1e-6);
      setDisIf(pSize.minus, uiSize <= sizeMin + 1e-6);
      setDisIf(pOp.plus, uiOpacity >= 100);
      setDisIf(pOp.minus, uiOpacity <= 0);
      syncPresets();
    }
    function stepSize(dir) {
      var base = uiSize;
      var nv = normSize(clamp(base + dir * sizeStepFor(base), sizeMin, sizeMax));
      if (nv === base) return;
      uiSize = nv;
      sizeSender.push(nv); sizeSender.flush();
      locks.size = Date.now() + SYNC_DELAY;
      syncValueUI();
      bumpVal(rSize.val);
      if (KB.buzz) KB.buzz(8);
      if (KB.sfx) KB.sfx.play('slider', sizeToT(uiSize));
    }
    function stepOpacity(dir) {
      var nv = clamp(Math.round(uiOpacity) + dir, 0, 100);
      if (nv === uiOpacity) return;
      uiOpacity = nv;
      opSender.push(nv); opSender.flush();
      locks.opacity = Date.now() + SYNC_DELAY;
      syncValueUI();
      bumpVal(rOp.val);
      if (KB.buzz) KB.buzz(8);
    }
    pSize.plus.addEventListener('click', function () { if (!ctx.editing) stepSize(1); });
    pSize.minus.addEventListener('click', function () { if (!ctx.editing) stepSize(-1); });
    pOp.plus.addEventListener('click', function () { if (!ctx.editing) stepOpacity(1); });
    pOp.minus.addEventListener('click', function () { if (!ctx.editing) stepOpacity(-1); });

    /* ---------------- 左轨：颜色球 / 大小 / 不透明度 ---------------- */
    function bindRail(o, kind) {
      var seg = o.seg;
      var dragging = false, pid = null, startY = 0, startT = 0, moved = false, trackH = 1, prevLock = 0;
      function applyT(t) {
        t = clamp01(t);
        if (kind === 'size') {
          var nv = normSize(sizeFromT(t));
          if (nv !== uiSize) { uiSize = nv; sizeSender.push(nv); syncValueUI(); }
        } else {
          var no = normOp(t * 100);
          if (no !== uiOpacity) { uiOpacity = no; opSender.push(no); syncValueUI(); }
        }
      }
      seg.addEventListener('pointerdown', function (e) {
        if (ctx.editing) return;
        if (e.button != null && e.button !== 0) return;
        e.preventDefault();
        setPage(kind);                         // 点按只切页
        dragging = true; pid = e.pointerId; moved = false;
        startY = e.clientY;
        startT = kind === 'size' ? sizeToT(uiSize) : clamp01(uiOpacity / 100);
        trackH = Math.max(1, o.track.getBoundingClientRect().height || 1);
        prevLock = locks[kind];
        locks[kind] = Infinity;                // 拖动中不接收回包；电脑端仍实时同步
        try { seg.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      });
      seg.addEventListener('pointermove', function (e) {
        if (!dragging || e.pointerId !== pid) return;
        var dy = startY - e.clientY;
        if (!moved) {
          if (Math.abs(dy) < 4) return;        // 位移 < 4px 仍算点按
          moved = true;
        }
        e.preventDefault();
        applyT(startT + dy / trackH);          // 按相对位移计算，不跳到触点
      });
      function end(e) {
        if (!dragging || (e && e.pointerId !== pid)) return;
        var wasMoved = moved;
        dragging = false; pid = null; moved = false;
        if (wasMoved) {
          if (kind === 'size') sizeSender.flush(); else opSender.flush();
          locks[kind] = Date.now() + SYNC_DELAY;   // 松手 0.7 秒后恢复接收电脑回包
          if (KB.buzz) KB.buzz(8);
          if (KB.sfx) KB.sfx.play('slider', kind === 'size' ? sizeToT(uiSize) : uiOpacity / 100);
        } else {
          locks[kind] = prevLock;              // 单纯点按没改值，恢复原来的接收状态
        }
      }
      seg.addEventListener('pointerup', end);
      seg.addEventListener('pointercancel', end);
    }
    bindRail(rSize, 'size');
    bindRail(rOp, 'opacity');

    /* 颜色球：点按打开色彩页；长按 0.5 秒让电脑进入吸色（Krita 内置「拾取屏幕颜色（拾取画布实际颜色）」）。
       点按在 pointerup 里自己判，不走 click——否则长按松手会再补一次 click，误切到色彩页。 */
    var BALL_HOLD_MS = 500;
    var bPid = null, bSx = 0, bSy = 0, bT0 = 0, bTimer = null, bRaf = 0, bFired = false;
    function setBallHoldP(p) {
      p = clamp01(p);
      ballRingFg.style.strokeDashoffset = (BALL_RING_C * (1 - p)).toFixed(2);
    }
    function clearBallHold() {
      if (bTimer) { clearTimeout(bTimer); bTimer = null; }
      if (bRaf) { cancelAnimationFrame(bRaf); bRaf = 0; }
      ball.classList.remove('pressing');
      setBallHoldP(0);
    }
    function ballHoldTick() {
      if (!bTimer) return;
      if (ctx.editing || bPid == null) { bPid = null; clearBallHold(); return; }
      setBallHoldP((Date.now() - bT0) / BALL_HOLD_MS);
      bRaf = requestAnimationFrame(ballHoldTick);
    }
    function startEyedropper() {
      // 清掉颜色入站锁：吸回来的颜色一到就马上刷新颜色球 / 取色器 / 量化条
      locks.color = 0;
      ctx.link.send('action.trigger', { id: 'sample_screen_color_real_canvas' });
      if (KB.buzz) KB.buzz(18);
      if (KB.sfx) KB.sfx.play('actions');
      if (ctx.toast) ctx.toast('吸色：在电脑画布或屏幕上点选颜色，Esc 取消');
    }
    ball.addEventListener('pointerdown', function (e) {
      if (ctx.editing) return;
      if (e.button != null && e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      if (bPid != null && e.pointerId !== bPid) {   // 第二根手指按上来：取消这次长按
        bPid = null;
        clearBallHold();
        return;
      }
      bPid = e.pointerId; bSx = e.clientX; bSy = e.clientY; bT0 = Date.now(); bFired = false;
      try { ball.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      ball.classList.add('pressing');
      setBallHoldP(0);
      bTimer = setTimeout(function () {
        bTimer = null;
        if (bRaf) { cancelAnimationFrame(bRaf); bRaf = 0; }
        bFired = true;
        ball.classList.remove('pressing');
        setBallHoldP(0);
        if (ctx.editing) { bPid = null; return; }
        startEyedropper();
      }, BALL_HOLD_MS);
      bRaf = requestAnimationFrame(ballHoldTick);
    });
    ball.addEventListener('pointermove', function (e) {
      if (bPid == null || e.pointerId !== bPid) return;
      var dx = e.clientX - bSx, dy = e.clientY - bSy;
      if (dx * dx + dy * dy > 144) {   // 12px 抖动容差，按住手稍微抖一下不会取消
        bPid = null;
        clearBallHold();
      }
    });
    ball.addEventListener('pointerup', function (e) {
      if (bPid == null || e.pointerId !== bPid) return;
      bPid = null;
      var wasFired = bFired;
      clearBallHold();
      if (!wasFired && !ctx.editing) {
        setPage('color');
        if (KB.buzz) KB.buzz(4);
      }
    });
    ball.addEventListener('pointercancel', function (e) {
      if (bPid != null && e.pointerId !== bPid) return;
      bPid = null;
      clearBallHold();
    });
    ball.addEventListener('lostpointercapture', function (e) {
      if (bPid == null || e.pointerId !== bPid) return;
      bPid = null;
      clearBallHold();
    });
    ball.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    function setPage(name) {
      if (name !== 'color' && name !== 'size' && name !== 'opacity') return;
      opt.page = name;
      Object.keys(pageEls).forEach(function (k) {
        pageEls[k].classList.toggle('on', k === name);
      });
      ball.classList.toggle('on', name === 'color');
      rSize.seg.classList.toggle('on', name === 'size');
      rOp.seg.classList.toggle('on', name === 'opacity');
      closeShapeMenu(); closeModelMenu();
      if (name === 'color') scheduleWheel();
      saveOpts();
    }

    /* ---------------- 快捷笔刷位（复用笔刷板 / 预设目录） ---------------- */
    var pidx = null, presetsTries = 0;
    function findPreset(name) {
      var arr = (pidx && pidx.items) || [];
      for (var i = 0; i < arr.length; i++) if (arr[i].name === name) return arr[i];
      return null;
    }
    function loadPresetIndex() {
      if (!KB.loadPresets) return;
      KB.loadPresets(false).then(function (data) {
        pidx = data;
        if (!curPreset && pidx.cur) curPreset = pidx.cur;
        paintQuick();
      }).catch(function () {
        if (presetsTries++ < 8) setTimeout(loadPresetIndex, 900);
      });
    }
    function paintQuick() {
      var cur = curPreset || (last && last.preset) || (pidx && pidx.cur) || null;
      for (var i = 0; i < 8; i++) {
        var o = quickEls[i];
        if (!o) continue;
        var nm = opt.slots[i];
        if (!nm) {
          o.btn.className = 'fv-qslot';
          o.img.style.display = 'none';
          o.img.removeAttribute('src');
          o.ph.style.display = '';
          o.ph.textContent = '+';
          o.btn.title = '空位 · 点按选择笔刷';
          continue;
        }
        var it = findPreset(nm);
        o.btn.className = 'fv-qslot' + (nm === cur ? ' on' : '') + (it ? '' : (pidx ? ' gone' : ''));
        if (it && it.thumb) {
          o.img.src = it.thumb;
          o.img.style.display = 'block';
          o.ph.style.display = 'none';
        } else {
          o.img.style.display = 'none';
          o.ph.style.display = '';
          o.ph.textContent = pidx ? '✎' : '·';
        }
        o.btn.title = nm + ' · 点按切换，长按更换或清空';
      }
    }
    function useSlot(slot) {
      var nm = opt.slots[slot];
      if (!nm) return;
      if (pidx && !findPreset(nm)) {
        if (ctx.toast) ctx.toast('电脑端找不到「' + nm + '」');
        return;
      }
      // 发电脑端立即切换；本机保持选中态，松手 0.7 秒后再接收电脑回包
      ctx.link.send('param.set', { id: 'preset.use', v: { name: nm } });
      curPreset = nm;
      if (pidx) pidx.cur = nm;
      if (last) last.preset = nm;
      locks.preset = Date.now() + SYNC_DELAY;
      paintQuick();
      if (KB.buzz) KB.buzz(10);
      if (KB.sfx) KB.sfx.play('brushboard');
    }
    function openSlotPicker(slot) {
      if (!ctx.pickPreset) {
        if (ctx.toast) ctx.toast('这里选不了笔刷预设');
        return;
      }
      var title = (slot < 4 ? '大小页' : '不透明度页') + ' · 第 ' + ((slot % 4) + 1) + ' 格';
      ctx.pickPreset(slot, opt.slots[slot] || null, function (name) {
        if (name === null) delete opt.slots[slot];
        else opt.slots[slot] = name;
        saveOpts();
        paintQuick();
      }, title);
    }
    quickEls.forEach(function (o) {
      var holdTimer = null, pid = null, sx = 0, sy = 0, fired = false, moved = false;
      function clearHold() { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } o.btn.classList.remove('pressing'); }
      o.btn.addEventListener('pointerdown', function (e) {
        if (ctx.editing) return;          // 编辑态交给 board 拖动 + tap()
        if (e.button != null && e.button !== 0) return;
        pid = e.pointerId; sx = e.clientX; sy = e.clientY; fired = false; moved = false;
        e.preventDefault();
        try { o.btn.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
        if (opt.slots[o.slot]) {
          o.btn.classList.add('pressing');
          holdTimer = setTimeout(function () {
            holdTimer = null; fired = true; o.btn.classList.remove('pressing');
            openSlotPicker(o.slot);
          }, 600);
        }
      });
      o.btn.addEventListener('pointermove', function (e) {
        if (pid == null || e.pointerId !== pid) return;
        if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 8) {
          moved = true; clearHold();
        }
      });
      function up(e) {
        if (pid == null || e.pointerId !== pid) return;
        var wasFired = fired;
        pid = null; clearHold();
        if (moved || wasFired) return;
        if (!opt.slots[o.slot]) openSlotPicker(o.slot);   // 空位点按：直接开目录选
        else useSlot(o.slot);
      }
      o.btn.addEventListener('pointerup', up);
      o.btn.addEventListener('pointercancel', function () { pid = null; clearHold(); });
    });

    // 编辑态：记下这一下点在哪个快捷位，松手后由 board 调 tap()
    var downSlot = -1;
    el.addEventListener('pointerdown', function (e) {
      if (!ctx.editing) return;
      var q = e.target && e.target.closest ? e.target.closest('.fv-qslot') : null;
      downSlot = q ? Number(q.getAttribute('data-slot')) : -1;
    }, true);

    /* ---------------- 状态回包 ---------------- */
    function readBrushValue(state, pid) {
      if (state && state.params && state.params[pid] != null) return Number(state.params[pid]);
      var short = pid.split('.')[1] || pid;
      if (state && state.brush && state.brush[short] != null) return Number(state.brush[short]);
      return null;
    }
    function applyState(state) {
      last = state || last;
      if (!last) return;
      // 量程
      var rr = last.range && last.range.size;
      if (rr && rr.length === 2 && isFinite(rr[0]) && isFinite(rr[1]) && rr[1] > rr[0]) {
        sizeMin = Math.max(0.1, Number(rr[0]));
        sizeMax = Number(rr[1]);
      }
      var nowTs = Date.now();
      var sv = readBrushValue(last, 'brush.size');
      if (sv != null && isFinite(sv) && nowTs >= locks.size) uiSize = normSize(sv);
      var ov = readBrushValue(last, 'brush.opacity');
      if (ov != null && isFinite(ov) && nowTs >= locks.opacity) uiOpacity = normOp(ov);
      syncValueUI();

      if (nowTs >= locks.preset) {
        curPreset = last.preset || (pidx && pidx.cur) || curPreset;
        if (pidx && last.preset) pidx.cur = last.preset;
      }
      paintQuick();

      // 颜色：原生浮点 HSX 优先；否则用 8 位 RGB（认领自己的回包，别被拽回去）。
      // 调节中（取色器 / 顶部量化条拖动、兄弟模块刚推来颜色、松手后 0.7s 等待期内）
      // 完全锁住入站同步，避免旧回包把面板拽回去造成闪烁。
      var colorLocalBusy = !!wheel.drag || !!(qBars && qBars._drag) || nowTs < locks.color;
      if (!colorLocalBusy) {
        var adopted = false;
        if (last.native_precise && last.color_hsx) {
          h = clamp01(last.color_hsx[0]); s = clamp01(last.color_hsx[1]); v = clamp01(last.color_hsx[2]);
          adopted = true;
          if (qBars) {
            qBars.setNativeColor({
              rgb: last.color, rgbf: last.color_rgbf, model: 'HSV', vals: last.color_hsx,
              h: last.color_hsx[0] * 360, s: last.color_hsx[1], v: last.color_hsx[2],
            });
          }
        } else if (last.color && !(KB.board && KB.board.isOwnEcho(last.color))) {
          var hsv = rgb2hsv(last.color[0], last.color[1], last.color[2]);
          h = hsv[0]; s = hsv[1]; v = hsv[2];
          adopted = true;
          // 用面板自身的 HSV 真值同步量化条，避免暗部 / 低饱和时 ColorBars
          // 从 RGB 反推把 H 归零，和取色器指针不一致。
          if (qBars) qBars.setLocalColor(packetOf());
        }
        if (adopted) {
          syncColorUI(); scheduleWheel();
        }
      }

      // 色带（历史 / 指定色板）：新后端用 pal.get 独立显示各自色板；旧后端未重启才退回全局 pal.sel
      var p = last.pal;
      if (p && opt.palMode === 'pal') {
        if (!opt.pal) opt.pal = p.id;
        if (palGetOK === false) {
          if (opt.pal !== '*hist' && opt.pal !== p.id && wantSent !== opt.pal) {
            wantSent = opt.pal;
            ctx.link.send('param.set', { id: 'pal.sel', v: opt.pal });
          }
        } else if (opt.pal !== '*hist' && (palCache.id !== opt.pal || nowTs - palLastFetch > 2500)) {
          refreshPalFromBackend(false);
        }
      }
      paintStrip();

      // 顶部量化拾色器：模型设置 + 回包同步（复用 KB.ColorBars）
      if (qBars) qBars.syncSize(1);
      syncQuantFromState(last);
    }

    /* ---------------- 启动 ---------------- */
    syncQuantModelNow();
    setPage(opt.page);          // 先让对应页显示（失败也无妨）
    syncWheelModelUI();
    syncColorUINow();
    syncValueUI();
    paintQuick();
    paintStrip();
    loadPresetIndex();
    fit();
    window.addEventListener('resize', fit);
    if (window.ResizeObserver) {
      try { new ResizeObserver(fit).observe(wrap); } catch (err) { /* 忽略 */ }
    }
    requestAnimationFrame(function () { fit(); paintWheel(); });

    return {
      // 设置面板用
      setShape: setShape,
      setPickerModel: setPickerModel,
      setQuantModel: function (id) {
        qOpt.model = id; qOpt.link = false; qOpt.auto = false;
        qBars.setModel(id);
        qBars.opt.depth = qOpt.depth;
        qBars.opt.pct = !!qOpt.pct;
        qBars.paint();
      },
      quantRefresh: function () {
        if (last) syncQuantFromState(last);
        else {
          qBars.opt.depth = qOpt.depth;
          qBars.opt.pct = !!qOpt.pct;
          qBars.paint();
        }
      },
      setPalMode: function (mode) {
        opt.palMode = mode === 'pal' ? 'pal' : 'hist';
        if (opt.palMode === 'hist') opt.pal = '*hist';
        else if (!opt.pal || opt.pal === '*hist') {
          opt.pal = (last && last.pal && last.pal.id) || '';
        }
        wantSent = null;
        palLastFetch = 0;
        if (opt.palMode === 'pal') refreshPalFromBackend(true);
        paintStrip();
      },
      wanted: function (id) {
        opt.pal = id || '*hist';
        opt.palMode = (opt.pal === '*hist') ? 'hist' : 'pal';
        wantSent = null;
        palLastFetch = 0;
        if (opt.palMode === 'pal') refreshPalFromBackend(true);
        paintStrip();
        saveOpts();
      },
      quickChanged: function () { paintQuick(); },
      current: function () { return { h: h, s: s, v: v, size: uiSize, opacity: uiOpacity }; },

      // board 协议
      tap: function () {
        if (!ctx.editing) return false;
        var slot = downSlot;
        downSlot = -1;
        if (slot < 0) return false;
        openSlotPicker(slot);
        return true;
      },
      resize: function () { fit(); },
      localColor: function (color) {
        if (!color) return;
        // 兄弟模块实时推来的颜色：本机即时跟随，并在这段时间内忽略
        // 电脑在路上的旧回包（松手 0.7 秒后恢复接收）。
        locks.color = Date.now() + SYNC_DELAY;
        // 顶部量化条拖动中：电脑端持续实时同步；本机锁定接收、只做即时显示
        if (qBars && qBars._drag) qLiveSender.push(color);
        var hh, ss, vv;
        if (color.model === 'HSV' && color.vals && color.vals.length >= 3) {
          hh = clamp01(color.vals[0]); ss = clamp01(color.vals[1]); vv = clamp01(color.vals[2]);
        } else if (color.h != null && color.s != null && color.v != null) {
          hh = clamp01(((color.h % 360) + 360) % 360 / 360);
          ss = clamp01(color.s); vv = clamp01(color.v);
        } else {
          var rgb = color.rgb || color;
          if (!rgb || rgb.length < 3) return;
          var hsv = rgb2hsv(rgb[0], rgb[1], rgb[2]);
          hh = hsv[0]; ss = hsv[1]; vv = hsv[2];
        }
        if (!wheel.drag) { h = hh; s = ss; v = vv; }
        if (qBars) qBars.setLocalColor(color);
        syncColorUI();
        scheduleWheel();
      },
      update: function (state) { applyState(state); },
      destroy: function () {
        clearBallHold();
        if (colorRaf) { cancelAnimationFrame(colorRaf); colorRaf = 0; }
        document.removeEventListener('pointerdown', onDocDown, true);
        window.removeEventListener('resize', fit);
      },
    };
  }

  window.KB = window.KB || {};
  KB.MOUNTS = KB.MOUNTS || {};
  KB.MOUNTS.five = fiveModule;
  KB.fiveModule = fiveModule;
  KB.paintFiveMini = paintMiniPicker;
  KB.FIVE_SHAPES = SHAPES;
  KB.FIVE_MODELS = MODEL_ORDER;
  KB.FIVE_MODEL_NAMES = MODELS;
})();