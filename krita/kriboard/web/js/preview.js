/* 模块可视化预览：把每种模块在「某个规格」下长什么样，画成一张小 canvas。
   编辑托盘卡片、规格选择卡片、拖动时的跟手幽灵、落点预览全都吃这一份，
   所以看到的小图和真正落进面板的模块是同一个样子、同一个宽高比。

   用法：KB.paintPreview(canvas, type, gw, gh[, opts])
     gw / gh 是模块的逻辑格数（比如滑块 4×1 就传 4, 1）
     opts.plate === false   不画模块底板（只画内容）
     opts.alpha             整体透明度
     opts.vertical          强制滑块横 / 竖（默认按 gw / gh 判断） */
(function () {
  'use strict';

  var FONT = '-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif';

  // 托盘卡片里的「代表比例」：取最常见、最好认的形状，不拿 4×7 图层板那种极端长条去挤小图
  var TRAY_ASPECT = {
    actions: [1.9, 1], hand: [1, 1], knob: [1, 1], slider: [3.6, 1], colorwheel: [1, 1],
    colorbars: [3.4, 1], layerstrip: [3.2, 1], layerpanel: [0.95, 1], palette: [1, 1], brushboard: [1, 1],
    five: [1, 1],
  };

  var PALETTE_COLORS = [
    '#f4f1ea', '#e9e4da', '#d8d2c6', '#c9b89e', '#b08a66', '#8a5a3b',
    '#6b4c35', '#3d2c22', '#e7b071', '#f0c88b', '#d98a4e', '#c85f3b',
    '#a8402f', '#f6d97a', '#e8a23a', '#7b8fa3', '#5b7288', '#3e566b',
    '#22272c', '#ffffff', '#c2c7cc', '#8d949b', '#596066', '#343a40',
  ];

  function n(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function rr(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  function readTheme() {
    var cs = window.getComputedStyle(document.documentElement);
    function v(name, d) { var s = cs.getPropertyValue(name); s = s ? s.trim() : ''; return s || d; }
    return {
      ac: v('--ac', '#3daee9'), tx: v('--tx', '#eff0f1'), tx2: v('--tx2', '#b3bcc0'),
      tx3: v('--tx3', '#7f8c8d'), s1: v('--s1', '#232629'), s2: v('--s2', '#2b2f33'), s3: v('--s3', '#31363b'),
    };
  }

  /* ---------- 底板：一小块深色模块卡片，圆角随尺寸收 ---------- */

  function drawPlate(ctx, x, y, w, h, opts) {
    var r = clamp(Math.min(w, h) * 0.13, 2.5, 12);
    var g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#2b3036');
    g.addColorStop(1, '#1e2226');
    rr(ctx, x, y, w, h, r);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,.11)';
    ctx.stroke();
    // 上沿一道很淡的亮边，和面板里模块的玻璃感对得上
    if (h > 14) {
      ctx.save();
      rr(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(0, r - 1));
      ctx.clip();
      var hl = ctx.createLinearGradient(0, y, 0, y + Math.min(h * 0.36, 18));
      hl.addColorStop(0, 'rgba(255,255,255,.075)');
      hl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hl;
      ctx.fillRect(x, y, w, Math.min(h * 0.36, 18));
      ctx.restore();
    }
  }

  /* ---------- 取色器：色相环 + SV 方块 ---------- */

  function drawColorwheel(ctx, x, y, w, h, T) {
    var cx = x + w / 2, cy = y + h / 2;
    var R = Math.min(w, h) * 0.47;
    var thick = R * 0.27;
    var rMid = R - thick / 2;
    var rIn = R - thick - R * 0.03;
    var N = 72, step = Math.PI * 2 / N;
    ctx.lineWidth = thick;
    ctx.lineCap = 'butt';
    for (var i = 0; i < N; i++) {
      var a0 = Math.PI + i * step;
      ctx.beginPath();
      ctx.arc(cx, cy, rMid, a0, a0 + step * 1.08);
      ctx.strokeStyle = 'hsl(' + (i / N * 360).toFixed(1) + ',96%,52%)';
      ctx.stroke();
    }
    var half = rIn * 0.70, sq = half * 2;
    ctx.save();
    rr(ctx, cx - half, cy - half, sq, sq, sq * 0.07);
    ctx.clip();
    var gh = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
    gh.addColorStop(0, '#ffffff'); gh.addColorStop(1, '#ff2a2a');
    ctx.fillStyle = gh; ctx.fillRect(cx - half, cy - half, sq, sq);
    var gv = ctx.createLinearGradient(0, cy - half, 0, cy + half);
    gv.addColorStop(0, 'rgba(0,0,0,0)'); gv.addColorStop(1, '#000000');
    ctx.fillStyle = gv; ctx.fillRect(cx - half, cy - half, sq, sq);
    ctx.restore();
    rr(ctx, cx - half, cy - half, sq, sq, sq * 0.07);
    ctx.lineWidth = Math.max(0.6, R * 0.025);
    ctx.strokeStyle = 'rgba(255,255,255,.16)';
    ctx.stroke();
    if (R >= 14) {
      var kr = Math.max(2, thick * 0.42);
      ctx.beginPath(); ctx.arc(cx - rMid, cy, kr, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.2, R * 0.065); ctx.strokeStyle = '#ffffff'; ctx.stroke();
      var kx = cx - half + sq * 0.68, ky = cy - half + sq * 0.30;
      ctx.beginPath(); ctx.arc(kx, ky, kr * 0.95, 0, Math.PI * 2);
      ctx.fillStyle = '#f03535'; ctx.fill();
      ctx.lineWidth = Math.max(1.1, R * 0.06); ctx.strokeStyle = '#ffffff'; ctx.stroke();
    }
  }

  /* ---------- 旋钮：发光弧 + 刻度 + 圆盘 + 读数 ---------- */

  function drawKnob(ctx, x, y, w, h, T) {
    var cx = x + w / 2, cy = y + h / 2, R = Math.min(w, h) * 0.47;
    var a0 = Math.PI * 0.75, sweep = Math.PI * 1.5, f = 0.34;
    ctx.lineCap = 'round';
    ctx.lineWidth = R * 0.16;
    ctx.strokeStyle = 'rgba(255,255,255,.10)';
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.84, a0, a0 + sweep); ctx.stroke();
    ctx.save();
    ctx.shadowColor = T.ac;
    ctx.shadowBlur = Math.max(3, R * 0.28);
    ctx.strokeStyle = '#6fc7f5';
    ctx.lineWidth = R * 0.16;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.84, a0, a0 + sweep * f); ctx.stroke();
    ctx.restore();
    ctx.lineWidth = Math.max(0.7, R * 0.045);
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.lineCap = 'butt';
    var r1 = R * 0.60, r2 = R * 0.68;
    for (var i = 0; i < 24; i++) {
      var a = a0 + sweep * i / 23;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
    var g = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.3, R * 0.05, cx, cy, R * 0.6);
    g.addColorStop(0, '#40464d'); g.addColorStop(0.72, '#2b3036'); g.addColorStop(1, '#24282c');
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = Math.max(0.8, R * 0.04);
    ctx.strokeStyle = 'rgba(255,255,255,.10)';
    ctx.stroke();
    var av = a0 + sweep * f;
    ctx.strokeStyle = '#79cdf7';
    ctx.lineWidth = Math.max(1, R * 0.07);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(av) * R * 0.44, cy + Math.sin(av) * R * 0.44);
    ctx.lineTo(cx + Math.cos(av) * R * 0.56, cy + Math.sin(av) * R * 0.56);
    ctx.stroke();
    if (R >= 13) {
      var fs = Math.max(6.5, R * 0.36);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = T.tx;
      ctx.font = '600 ' + fs.toFixed(1) + 'px ' + FONT;
      ctx.fillText('24px', cx, cy - (R >= 22 ? fs * 0.22 : 0));
      if (R >= 22) {
        ctx.fillStyle = T.tx3;
        ctx.font = Math.max(6, R * 0.2).toFixed(1) + 'px ' + FONT;
        ctx.fillText('大小', cx, cy + fs * 0.78);
      }
    }
  }

  /* ---------- 滑块：横条 / 竖条 ---------- */

  function drawSlider(ctx, x, y, w, h, T, opts, lg) {
    var vert = opts.vertical != null ? opts.vertical : (lg.h > lg.w);
    var f = 0.62;
    ctx.textBaseline = 'middle';
    if (!vert) {
      var padX = Math.max(3, w * 0.085);
      var fs = Math.max(6, Math.min(10.5, h * 0.21));
      var ly = y + Math.max(fs * 0.7, h * 0.24);
      ctx.font = fs.toFixed(1) + 'px ' + FONT;
      ctx.fillStyle = T.tx2; ctx.textAlign = 'left';
      ctx.fillText('流量', x + padX, ly);
      var th = Math.max(2.6, Math.min(8, h * 0.14));
      var ty = y + h * 0.64;
      var tx = x + padX, tw = w - padX * 2;
      rr(ctx, tx, ty - th / 2, tw, th, th / 2);
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fill();
      ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.stroke();
      var fw = Math.max(th, tw * f);
      rr(ctx, tx, ty - th / 2, fw, th, th / 2);
      ctx.fillStyle = T.ac; ctx.fill();
      var kr = Math.max(2.6, Math.min(8, h * 0.15));
      var kx = tx + tw * f;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = kr * 0.7; ctx.shadowOffsetY = kr * 0.15;
      var kg = ctx.createRadialGradient(kx - kr * 0.3, ty - kr * 0.35, kr * 0.1, kx, ty, kr);
      kg.addColorStop(0, '#ffffff'); kg.addColorStop(0.7, '#f1f5f8'); kg.addColorStop(1, '#c3d0db');
      ctx.beginPath(); ctx.arc(kx, ty, kr, 0, Math.PI * 2);
      ctx.fillStyle = kg; ctx.fill();
      ctx.restore();
    } else {
      var cx = x + w / 2;
      var fsv = Math.max(5.5, Math.min(9.5, w * 0.24));
      var lyv = y + Math.max(fsv * 0.75, h * 0.09);
      ctx.textAlign = 'center';
      ctx.font = fsv.toFixed(1) + 'px ' + FONT;
      ctx.fillStyle = T.tx2;
      ctx.fillText('流量', cx, lyv);
      var top = y + h * 0.24;
      var bot = y + h * 0.91;
      var twv = Math.max(3, Math.min(7, w * 0.15));
      var len = Math.max(8, bot - top);
      rr(ctx, cx - twv / 2, top, twv, len, twv / 2);
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fill();
      var fh = Math.max(twv, len * f);
      rr(ctx, cx - twv / 2, bot - fh, twv, fh, twv / 2);
      ctx.fillStyle = T.ac; ctx.fill();
      var krv = Math.max(3, Math.min(8, w * 0.21));
      var kyv = bot - len * f;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = krv * 0.7; ctx.shadowOffsetY = krv * 0.15;
      var kgv = ctx.createRadialGradient(cx - krv * 0.3, kyv - krv * 0.35, krv * 0.1, cx, kyv, krv);
      kgv.addColorStop(0, '#ffffff'); kgv.addColorStop(0.7, '#f1f5f8'); kgv.addColorStop(1, '#c3d0db');
      ctx.beginPath(); ctx.arc(cx, kyv, krv, 0, Math.PI * 2);
      ctx.fillStyle = kgv; ctx.fill();
      ctx.restore();
    }
  }

  /* ---------- 量化拾色器：三条 H / S / V 渐变条 ---------- */

  function drawColorbars(ctx, x, y, w, h, T) {
    var padX = Math.max(3, w * 0.055);
    var padY = Math.max(3, h * 0.14);
    var gap = Math.max(1.5, h * 0.07);
    var rowH = Math.max(2.2, (h - padY * 2 - gap * 2) / 3);
    var letters = ['H', 'S', 'V'];
    var thumbs = [0.03, 0.72, 0.78];
    var x0 = x + padX;
    var bx = x + Math.max(padX + Math.min(11, w * 0.09), w * 0.115);
    var showNum = w >= 66;
    var br = showNum ? x + w - padX - Math.min(22, w * 0.17) : x + w - padX;
    var bw = Math.max(4, br - bx);
    var fs = Math.max(4.6, Math.min(8.6, rowH * 0.66));
    ctx.textBaseline = 'middle';
    for (var i = 0; i < 3; i++) {
      var ry = y + padY + i * (rowH + gap);
      var mid = ry + rowH / 2;
      ctx.font = '600 ' + fs.toFixed(1) + 'px ' + FONT;
      ctx.fillStyle = T.tx3; ctx.textAlign = 'left';
      ctx.fillText(letters[i], x0, mid);
      var g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      if (i === 0) {
        g.addColorStop(0, '#ff1e1e'); g.addColorStop(1 / 6, '#ffee00'); g.addColorStop(2 / 6, '#18e018');
        g.addColorStop(0.5, '#10e8e8'); g.addColorStop(4 / 6, '#2030ff'); g.addColorStop(5 / 6, '#ee18ee'); g.addColorStop(1, '#ff1e1e');
      } else if (i === 1) {
        g.addColorStop(0, '#f4f4f4'); g.addColorStop(1, '#e8392f');
      } else {
        g.addColorStop(0, '#050505'); g.addColorStop(1, '#e8392f');
      }
      rr(ctx, bx, ry, bw, rowH, Math.min(rowH * 0.36, 3));
      ctx.fillStyle = g; ctx.fill();
      ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke();
      // 白色滑柄：窄窄一条，和真实面板里那根一致
      var sw = Math.max(1.7, Math.min(5, rowH * 0.30));
      var sx = bx + bw * thumbs[i] - sw / 2;
      rr(ctx, sx, ry - rowH * 0.06, sw, rowH * 1.12, sw * 0.35);
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.lineWidth = 0.6; ctx.strokeStyle = 'rgba(0,0,0,.42)'; ctx.stroke();
      if (showNum) {
        ctx.font = Math.max(5, fs * 0.88).toFixed(1) + 'px ' + FONT;
        ctx.fillStyle = T.tx3; ctx.textAlign = 'right';
        ctx.fillText(i === 0 ? '4°' : (i === 1 ? '191' : '200'), x + w - padX, mid);
      }
    }
  }

  /* ---------- 色板：一片小色块 ---------- */

  function drawPalette(ctx, x, y, w, h) {
    var p = Math.min(w, h) * 0.075;
    var cols = (w / h > 1.28) ? 4 : 3;
    var g = Math.max(1.2, Math.min(w, h) * 0.045);
    var sw = (w - p * 2 - g * (cols - 1)) / cols;
    var rows = Math.floor((h - p * 2 + g) / (sw + g));
    rows = clamp(rows, 1, 8);
    var totalH = rows * sw + (rows - 1) * g;
    var y0 = y + (h - totalH) / 2;
    var k = 0;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var sx = x + p + c * (sw + g);
        var sy = y0 + r * (sw + g);
        var col = PALETTE_COLORS[k % PALETTE_COLORS.length];
        k++;
        rr(ctx, sx, sy, sw, sw, Math.min(sw * 0.2, 3.2));
        ctx.fillStyle = col; ctx.fill();
        // 上沿一层很淡的高光，别做成塑料按键
        var hg = ctx.createLinearGradient(0, sy, 0, sy + sw);
        hg.addColorStop(0, 'rgba(255,255,255,.14)'); hg.addColorStop(0.45, 'rgba(255,255,255,0)'); hg.addColorStop(1, 'rgba(0,0,0,.12)');
        ctx.fillStyle = hg; ctx.fill();
        ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke();
      }
    }
  }

  /* ---------- 动作条：一格一个圆角键 ---------- */

  function drawActions(ctx, x, y, w, h, T, opts, lg) {
    var asp = lg.w / lg.h;
    var cols = asp >= 2.6 ? 4 : (asp >= 0.82 ? 2 : 1);
    var rows = Math.ceil(4 / cols);
    var p = Math.min(w, h) * 0.07;
    var g = Math.max(1.5, Math.min(w, h) * 0.055);
    var cw = (w - p * 2 - g * (cols - 1)) / cols;
    var ch = (h - p * 2 - g * (rows - 1)) / rows;
    var names = ['撤销', '重做', '放大', '缩小'];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (var i = 0; i < 4; i++) {
      var r = Math.floor(i / cols), c = i % cols;
      var bx = x + p + c * (cw + g), by = y + p + r * (ch + g);
      var rad = Math.min(cw, ch) * 0.17;
      rr(ctx, bx, by, cw, ch, rad);
      var bg = ctx.createLinearGradient(0, by, 0, by + ch);
      bg.addColorStop(0, '#363c43'); bg.addColorStop(0.5, '#2d3238'); bg.addColorStop(1, '#272b30');
      ctx.fillStyle = bg; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.stroke();
      if (cw >= 15 && ch >= 10) {
        var fs = Math.max(5.5, Math.min(11.5, Math.min(cw * 0.36, ch * 0.38)));
        ctx.fillStyle = T.tx;
        ctx.font = fs.toFixed(1) + 'px ' + FONT;
        ctx.fillText(names[i], bx + cw / 2, by + ch / 2 + 0.5);
      }
    }
  }

  /* ---------- 抓手：点阵 + 四向箭头 ---------- */

  function drawHand(ctx, x, y, w, h, T) {
    var r = clamp(Math.min(w, h) * 0.12, 2.5, 10);
    ctx.save();
    rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.clip();
    var sp = Math.max(4.2, Math.min(w, h) * 0.13);
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    for (var dy = sp * 0.5; dy < h; dy += sp) {
      for (var dx = sp * 0.5; dx < w; dx += sp) {
        ctx.beginPath(); ctx.arc(x + dx, y + dy, Math.max(0.45, sp * 0.085), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
    var withTip = h >= 34 || w >= 44;
    var cx = x + w / 2, cy = y + h * (withTip ? 0.42 : 0.5);
    var L = Math.min(w, h) * (withTip ? 0.20 : 0.28);
    var lw = Math.max(1.2, L * 0.20);
    ctx.strokeStyle = 'rgba(226,233,239,.88)';
    ctx.fillStyle = 'rgba(226,233,239,.88)';
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - L, cy); ctx.lineTo(cx + L, cy);
    ctx.moveTo(cx, cy - L); ctx.lineTo(cx, cy + L);
    ctx.stroke();
    var hd = L * 0.52;
    function head(px, py, ux, uy) {
      // (ux,uy) 是指向外的单位方向
      var nx = -uy, ny = ux;
      ctx.beginPath();
      ctx.moveTo(px + ux * hd * 1.05, py + uy * hd * 1.05);
      ctx.lineTo(px - ux * hd * 0.15 + nx * hd * 0.62, py - uy * hd * 0.15 + ny * hd * 0.62);
      ctx.lineTo(px - ux * hd * 0.15 - nx * hd * 0.62, py - uy * hd * 0.15 - ny * hd * 0.62);
      ctx.closePath(); ctx.fill();
    }
    head(cx + L, cy, 1, 0); head(cx - L, cy, -1, 0);
    head(cx, cy + L, 0, 1); head(cx, cy - L, 0, -1);
    if (withTip) {
      var fs = Math.max(5.5, Math.min(9, Math.min(w, h) * 0.13));
      ctx.fillStyle = T.tx3;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = fs.toFixed(1) + 'px ' + FONT;
      ctx.fillText('拖动平移', cx, y + h * 0.80);
    }
  }

  /* ---------- 图层条：图标 + 两行字 + 右箭头 ---------- */

  function drawLayerstrip(ctx, x, y, w, h, T) {
    var p = Math.max(3, w * 0.045);
    var ic = Math.min(h - p * 2, w * 0.24);
    var ix = x + p + 1, iy = y + (h - ic) / 2;
    rr(ctx, ix, iy, ic, ic, Math.min(ic * 0.24, 6));
    ctx.fillStyle = 'rgba(255,255,255,.085)'; ctx.fill();
    ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(255,255,255,.10)'; ctx.stroke();
    // 图层小菱形
    var dcx = ix + ic / 2, dcy = iy + ic / 2, dr = ic * 0.26;
    ctx.beginPath();
    ctx.moveTo(dcx, dcy - dr); ctx.lineTo(dcx + dr, dcy); ctx.lineTo(dcx, dcy + dr); ctx.lineTo(dcx - dr, dcy); ctx.closePath();
    ctx.fillStyle = 'rgba(220,233,245,.55)'; ctx.fill();
    var tx = ix + ic + Math.max(4, ic * 0.24);
    var tw = Math.max(6, x + w - p - tx - Math.max(6, w * 0.075));
    var b1h = Math.max(2.2, h * 0.14);
    rr(ctx, tx, y + h * 0.36 - b1h / 2, tw * 0.62, b1h, b1h / 2);
    ctx.fillStyle = 'rgba(236,241,246,.62)'; ctx.fill();
    rr(ctx, tx, y + h * 0.62 - b1h * 0.36, tw * 0.40, b1h * 0.72, b1h * 0.36);
    ctx.fillStyle = 'rgba(236,241,246,.25)'; ctx.fill();
    var ax = x + w - p - Math.max(2.5, w * 0.025), ay = y + h / 2, as = Math.max(2, h * 0.10);
    ctx.beginPath();
    ctx.moveTo(ax - as * 0.45, ay - as); ctx.lineTo(ax + as * 0.45, ay); ctx.lineTo(ax - as * 0.45, ay + as);
    ctx.lineWidth = Math.max(1.1, as * 0.5); ctx.strokeStyle = T.tx3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.stroke();
  }

  /* ---------- 图层面板：一列图层行 ---------- */

  function drawLayerpanel(ctx, x, y, w, h, T) {
    var r = clamp(Math.min(w, h) * 0.10, 2.5, 10);
    ctx.save();
    rr(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.clip();
    var p = Math.max(2.5, w * 0.07);
    // 顶部两条小工具条：多选 / 图层、混合模式下拉
    var hy = y + p;
    var hh = Math.max(3.5, Math.min(11, h * 0.085));
    rr(ctx, x + p, hy, w * 0.26, hh, hh * 0.35);
    ctx.fillStyle = 'rgba(255,255,255,.13)'; ctx.fill();
    rr(ctx, x + w - p - w * 0.20, hy + hh * 0.2, w * 0.20, hh * 0.6, hh * 0.2);
    ctx.fillStyle = 'rgba(255,255,255,.16)'; ctx.fill();
    var my = hy + hh + Math.max(2, h * 0.03);
    var mh = Math.max(4, Math.min(12, h * 0.10));
    rr(ctx, x + p, my, w - p * 2, mh, mh * 0.28);
    ctx.fillStyle = 'rgba(255,255,255,.10)'; ctx.fill();
    // 图层行
    var listTop = my + mh + Math.max(2, h * 0.035);
    var listH = y + h - p - listTop;
    var rowH = clamp(h * 0.105, 6.5, 20);
    var gap = Math.max(1.5, rowH * 0.24);
    var n = Math.max(1, Math.floor((listH + gap) / (rowH + gap)));
    for (var i = 0; i < n; i++) {
      var ry = listTop + i * (rowH + gap);
      if (i === 1) {
        rr(ctx, x + p * 0.4, ry - gap * 0.15, w - p * 0.8, rowH + gap * 0.3, rowH * 0.22);
        ctx.fillStyle = 'rgba(61,174,233,.30)'; ctx.fill();
      }
      var ey = ry + rowH / 2;
      var er = Math.max(1.2, rowH * 0.17);
      ctx.beginPath(); ctx.arc(x + p + er * 1.4, ey, er, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(0.8, er * 0.55);
      ctx.strokeStyle = i === 4 ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.62)';
      ctx.stroke();
      if (i !== 4) { ctx.beginPath(); ctx.arc(x + p + er * 1.4, ey, er * 0.42, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fill(); }
      var th = rowH * 0.68;
      var tx0 = x + p + er * 3.2;
      rr(ctx, tx0, ey - th / 2, th, th, th * 0.2);
      var tg = ctx.createLinearGradient(tx0, ey - th / 2, tx0 + th, ey + th / 2);
      var cc = ['#6d7c8c', '#3f6d8f', '#7b6c8d', '#8b7f68', '#4e6472', '#3c4b58'][i % 6];
      tg.addColorStop(0, cc); tg.addColorStop(1, 'rgba(20,25,30,.9)');
      ctx.fillStyle = tg; ctx.fill();
      ctx.lineWidth = 0.6; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke();
      var bxx = tx0 + th + Math.max(2, rowH * 0.28);
      var avail = x + w - p - bxx - rowH * 0.9;
      if (avail > 8) {
        var b1 = Math.max(1.6, rowH * 0.13);
        rr(ctx, bxx, ey - b1 * 1.15, avail * 0.55, b1, b1 / 2);
        ctx.fillStyle = i === 4 ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.58)'; ctx.fill();
        if (rowH >= 9) {
          rr(ctx, bxx, ey + b1 * 0.45, avail * 0.34, b1 * 0.72, b1 * 0.36);
          ctx.fillStyle = 'rgba(255,255,255,.24)'; ctx.fill();
        }
      }
      if (w >= 46) {
        var ax = x + w - p - rowH * 0.32;
        ctx.fillStyle = 'rgba(255,255,255,.30)';
        ctx.font = Math.max(4.8, rowH * 0.46).toFixed(1) + 'px ' + FONT;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('α', ax, ey);
      }
      if (i < n - 1) {
        ctx.fillStyle = 'rgba(255,255,255,.055)';
        ctx.fillRect(x + p, ry + rowH + gap * 0.5, w - p * 2, 1);
      }
    }
    ctx.restore();
  }

  /* ---------- 笔刷板：w×h 个 2×2 小格，空格带 +，几格有笔触 ---------- */

  function drawBrushboard(ctx, x, y, w, h, T, opts, lg) {
    var cols = clamp(Math.round(lg.w), 1, 4), rows = clamp(Math.round(lg.h), 1, 4);
    var p = Math.min(w, h) * 0.05;
    var gg = Math.max(1.2, Math.min(w, h) * 0.035);
    var gw = (w - p * 2 - gg * (cols - 1)) / cols;
    var gh = (h - p * 2 - gg * (rows - 1)) / rows;
    var ig = Math.max(1, Math.min(gw, gh) * 0.055);
    var sub = Math.min((gw - ig) / 2, (gh - ig) / 2) - 0.5;
    var k = 0;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var gx = x + p + c * (gw + gg), gy = y + p + r * (gh + gg);
        for (var s = 0; s < 4; s++) {
          var sc = s % 2, sr = Math.floor(s / 2);
          var sx = gx + sc * (sub + ig * 0.9), sy = gy + sr * (sub + ig * 0.9);
          var rad = Math.max(1, sub * 0.16);
          rr(ctx, sx, sy, sub, sub, rad);
          var g = ctx.createLinearGradient(0, sy, 0, sy + sub);
          g.addColorStop(0, '#333940'); g.addColorStop(1, '#272b30');
          ctx.fillStyle = g; ctx.fill();
          var filled = (k === 0 || k === 1 || k === 6);
          if (filled) {
            // 几格放上笔触：暖色圆点 / 冷色柔边 / 斜划
            ctx.save();
            rr(ctx, sx, sy, sub, sub, rad); ctx.clip();
            if (k === 0) {
              var og = ctx.createRadialGradient(sx + sub * 0.5, sy + sub * 0.52, 0, sx + sub * 0.5, sy + sub * 0.52, sub * 0.42);
              og.addColorStop(0, '#f3a15a'); og.addColorStop(1, 'rgba(243,161,90,0)');
              ctx.fillStyle = og; ctx.fillRect(sx, sy, sub, sub);
            } else if (k === 1) {
              var bg2 = ctx.createRadialGradient(sx + sub * 0.45, sy + sub * 0.45, 0, sx + sub * 0.45, sy + sub * 0.45, sub * 0.46);
              bg2.addColorStop(0, '#6ec8f2'); bg2.addColorStop(1, 'rgba(110,200,242,0)');
              ctx.fillStyle = bg2; ctx.fillRect(sx, sy, sub, sub);
            } else {
              ctx.strokeStyle = 'rgba(240,226,205,.8)';
              ctx.lineWidth = Math.max(1, sub * 0.16); ctx.lineCap = 'round';
              ctx.beginPath(); ctx.moveTo(sx + sub * 0.25, sy + sub * 0.72); ctx.lineTo(sx + sub * 0.72, sy + sub * 0.3); ctx.stroke();
            }
            ctx.restore();
          } else if (sub >= 8) {
            // 空格里的「+」
            var px = sx + sub / 2, py = sy + sub / 2, ps = sub * 0.16;
            ctx.strokeStyle = 'rgba(255,255,255,.26)';
            ctx.lineWidth = Math.max(0.9, sub * 0.055); ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(px - ps, py); ctx.lineTo(px + ps, py); ctx.moveTo(px, py - ps); ctx.lineTo(px, py + ps); ctx.stroke();
          }
          if (k === 1) {
            rr(ctx, sx, sy, sub, sub, rad);
            ctx.lineWidth = Math.max(1, sub * 0.08); ctx.strokeStyle = T.ac; ctx.stroke();
          }
          ctx.lineWidth = Math.max(0.6, sub * 0.03); ctx.strokeStyle = 'rgba(255,255,255,.07)';
          rr(ctx, sx, sy, sub, sub, rad); ctx.stroke();
          k++;
        }
      }
    }
  }

  /* ---------- 五合一套件：左轨球/两条竖轨 + 顶部量化条 + 3×3 取色器 + 色带 ---------- */

  function drawFive(ctx, x, y, w, h, T, opts, lg) {
    var railW = w * 0.125;
    var qH = h * 0.25;
    // 左轨底
    ctx.save();
    rr(ctx, x, y, w, h, Math.min(w, h) * 0.10);
    ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.fillRect(x, y, railW, h);
    ctx.fillStyle = 'rgba(255,255,255,.05)';
    ctx.fillRect(x + railW, y, 0.8, h);
    // 颜色球（左轨 0.5×0.5 格）
    var br = Math.max(2.2, Math.min(railW * 0.36, h * 0.0625 * 0.78));
    var bx = x + railW / 2, by = y + h * 0.0625;
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = '#d98a4e'; ctx.fill();
    ctx.lineWidth = Math.max(0.8, br * 0.16); ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.stroke();
    // S / O 竖轨（各占 1.75 格）
    var trackW = Math.max(2, railW * 0.24);
    var segUnit = h * 0.4375;
    for (var r = 0; r < 2; r++) {
      var segTop = y + h * 0.125 + r * segUnit;
      var segH = segUnit;
      var top = segTop + segH * 0.18, len = segH * 0.76;
      var trackX = bx - trackW / 2;
      rr(ctx, trackX, top, trackW, len, trackW / 2);
      ctx.fillStyle = 'rgba(0,0,0,.42)'; ctx.fill();
      var frac = r === 0 ? 0.42 : 0.78;
      rr(ctx, trackX, top + len * (1 - frac), trackW, len * frac, trackW / 2);
      ctx.fillStyle = T.ac; ctx.fill();
      var kr = Math.max(1.8, trackW * 0.78);
      ctx.beginPath(); ctx.arc(bx, top + len * (1 - frac), kr, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff'; ctx.fill();
    }
    // 顶部量化条：三条细渐变
    var qx = x + railW, qy = y, qw = w - railW;
    ctx.fillStyle = 'rgba(0,0,0,.26)';
    ctx.fillRect(qx, qy, qw, qH);
    var qp = Math.max(1.8, qw * 0.045);
    var qrow = Math.max(1.8, (qH - qp * 1.4) / 3 - 2.2);
    var qgap = Math.max(1.6, (qH - qp * 1.4 - qrow * 3) / 2);
    var bx0 = qx + qp + Math.max(5, qw * 0.07);
    var bw0 = Math.max(4, qx + qw - qp - Math.max(9, qw * 0.11) - bx0);
    for (var i = 0; i < 3; i++) {
      var ry = qy + qp * 0.7 + i * (qrow + qgap);
      var g = ctx.createLinearGradient(bx0, 0, bx0 + bw0, 0);
      if (i === 0) {
        g.addColorStop(0, '#ff2a2a'); g.addColorStop(0.33, '#27e527'); g.addColorStop(0.66, '#2c44ff'); g.addColorStop(1, '#ff2a2a');
      } else if (i === 1) {
        g.addColorStop(0, '#efefef'); g.addColorStop(1, '#e05b3d');
      } else {
        g.addColorStop(0, '#0c0c0c'); g.addColorStop(1, '#e05b3d');
      }
      rr(ctx, bx0, ry, bw0, qrow, Math.min(qrow * 0.4, 3));
      ctx.fillStyle = g; ctx.fill();
      var sx = bx0 + bw0 * [0.03, 0.72, 0.78][i];
      var sw = Math.max(1.5, qrow * 0.5);
      rr(ctx, sx - sw / 2, ry - qrow * 0.1, sw, qrow * 1.2, sw * 0.4);
      ctx.fillStyle = '#ffffff'; ctx.fill();
      ctx.lineWidth = 0.6; ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.stroke();
    }
    // 下半区：左 6/7 取色器 + 右 1/7 色带
    var bodyY = qy + qH, bodyH = h - qH, bodyX = qx, bodyW = qw;
    var p = Math.max(1.5, Math.min(bodyW, bodyH) * 0.045);
    var stripW = bodyW * 0.115;
    var pickW = bodyW - stripW - p * 0.5;
    var S = Math.min(pickW - p, bodyH - p * 2);
    var pcx = bodyX + p + (pickW - p) / 2, pcy = bodyY + bodyH / 2;
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    rr(ctx, bodyX + p * 0.3, bodyY + p * 0.2, pickW, bodyH - p * 0.4, Math.max(1.5, S * 0.08)); ctx.fill();
    var R = S * 0.46, thick = R * 0.15;
    var N = 36, stepA = Math.PI * 2 / N;
    ctx.lineWidth = thick;
    for (var k = 0; k < N; k++) {
      var hh = k / N;
      ctx.beginPath();
      ctx.arc(pcx, pcy, R - thick / 2, Math.PI + hh * Math.PI * 2 - stepA * 0.7, Math.PI + hh * Math.PI * 2 + stepA * 0.7);
      ctx.strokeStyle = 'hsl(' + (hh * 360).toFixed(0) + ',100%,50%)';
      ctx.stroke();
    }
    var half = R * 0.54, sq = half * 2;
    ctx.save();
    rr(ctx, pcx - half, pcy - half, sq, sq, Math.max(1, sq * 0.07)); ctx.clip();
    var gh = ctx.createLinearGradient(pcx - half, 0, pcx + half, 0);
    gh.addColorStop(0, '#ffffff'); gh.addColorStop(1, '#c85a2d');
    ctx.fillStyle = gh; ctx.fillRect(pcx - half, pcy - half, sq, sq);
    var gv = ctx.createLinearGradient(0, pcy - half, 0, pcy + half);
    gv.addColorStop(0, 'rgba(0,0,0,0)'); gv.addColorStop(1, '#000000');
    ctx.fillStyle = gv; ctx.fillRect(pcx - half, pcy - half, sq, sq);
    ctx.restore();
    if (R >= 14) {
      var kr2 = Math.max(1.6, thick * 0.44);
      ctx.beginPath(); ctx.arc(pcx - (R - thick / 2), pcy, kr2, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1, kr2 * 0.7); ctx.strokeStyle = '#ffffff'; ctx.stroke();
      ctx.beginPath(); ctx.arc(pcx - half + sq * 0.66, pcy - half + sq * 0.34, kr2 * 0.95, 0, Math.PI * 2);
      ctx.fillStyle = '#d98a4e'; ctx.fill();
      ctx.lineWidth = Math.max(1, kr2 * 0.7); ctx.strokeStyle = '#ffffff'; ctx.stroke();
    }
    // 色带：单列 8 条（从上到下）
    var stX = bodyX + bodyW - stripW - p * 0.35, stY = bodyY + p, stH = bodyH - p * 2;
    var gap = Math.max(0.7, stH * 0.018);
    var cw = stripW, chh = (stH - gap * 7) / 8;
    var cols = ['#f3ad6b', '#d77a3f', '#b54b35', '#7c3d35', '#e3c26d', '#7d9cb8', '#444f5b', '#e9e6df'];
    for (var s2 = 0; s2 < 8; s2++) {
      rr(ctx, stX, stY + s2 * (chh + gap), cw, chh, Math.max(0.8, Math.min(cw, chh) * 0.26));
      ctx.fillStyle = cols[s2]; ctx.fill();
      if (s2 === 0) { ctx.lineWidth = 1; ctx.strokeStyle = '#ffffff'; ctx.stroke(); }
    }
    ctx.restore();
  }

  /* 工具箱 + 工具选项预览：左 1 原生工具矩阵 + 右 3 当前工具选项 */
  function hexAlpha(hex, a) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (!isFinite(n)) return 'rgba(120,170,255,' + a + ')';
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  function miniGlyph(c, cx, cy, s, idx, color) {
    c.save();
    c.translate(cx, cy);
    c.strokeStyle = color; c.fillStyle = color;
    c.lineWidth = Math.max(1, s * 0.14); c.lineCap = 'round'; c.lineJoin = 'round';
    var h = s * 0.5, k = idx % 10;
    if (k === 0) {
      c.beginPath(); c.moveTo(-h * 0.6, -h); c.lineTo(-h * 0.6, h * 0.9); c.lineTo(h * 0.05, h * 0.4);
      c.lineTo(h * 0.5, h); c.lineTo(h * 0.8, h * 0.85); c.lineTo(h * 0.36, h * 0.22); c.lineTo(h * 0.9, h * 0.22); c.closePath();
      c.stroke();
    } else if (k === 1) {
      c.beginPath(); c.moveTo(-h * 0.8, h * 0.8); c.lineTo(h * 0.55, -h * 0.55); c.stroke();
      c.beginPath(); c.arc(-h * 0.75, h * 0.78, s * 0.12, 0, Math.PI * 2); c.fill();
    } else if (k === 2) {
      c.beginPath(); c.ellipse(0, -h * 0.05, h * 0.8, h * 0.62, -0.3, 0, Math.PI * 2); c.stroke();
    } else if (k === 3) {
      c.strokeRect(-h * 0.85, -h * 0.7, h * 1.7, h * 1.4);
    } else if (k === 4) {
      c.beginPath(); c.ellipse(0, 0, h * 0.88, h * 0.72, 0, 0, Math.PI * 2); c.stroke();
    } else if (k === 5) {
      c.beginPath(); c.moveTo(0, -h); c.quadraticCurveTo(h * 0.85, h * 0.2, 0, h * 0.9);
      c.quadraticCurveTo(-h * 0.85, h * 0.2, 0, -h); c.fill();
    } else if (k === 6) {
      var g = c.createLinearGradient(-h, 0, h, 0);
      g.addColorStop(0, color); g.addColorStop(1, 'rgba(150,150,150,0.08)');
      c.fillStyle = g; c.fillRect(-h * 0.85, -h * 0.75, h * 1.7, h * 1.5);
    } else if (k === 7) {
      c.beginPath(); c.moveTo(-h * 0.8, h * 0.8); c.lineTo(h * 0.6, -h * 0.6); c.stroke();
      c.strokeRect(-h * 0.95, h * 0.55, h * 0.45, h * 0.4);
    } else if (k === 8) {
      c.beginPath(); c.arc(-h * 0.2, -h * 0.2, h * 0.6, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.moveTo(h * 0.25, h * 0.25); c.lineTo(h * 0.9, h * 0.9); c.stroke();
    } else {
      c.beginPath(); c.moveTo(-h * 0.85, -h * 0.7); c.lineTo(h * 0.85, -h * 0.7);
      c.moveTo(0, -h * 0.7); c.lineTo(0, h * 0.85); c.stroke();
    }
    c.restore();
  }

  function drawToolkit(c, x, y, w, h, T, opts, lg) {
    opts = opts || {};
    var r = Math.min(w, h) * 0.06;
    c.save();
    rr(c, x, y, w, h, r); c.clip();

    var colsOpt = opts.cols !== undefined ? (opts.cols | 0) : 3;
    if (colsOpt < 1) colsOpt = 3;
    var labelsOn = opts.labels === true && colsOpt === 1;
    var nCols = Math.max(1, Math.min(4, colsOpt));
    var ratioMap = { 1: 0.14, 2: 0.22, 3: 0.30, 4: 0.38 };
    var rw = w * (labelsOn ? 0.36 : (ratioMap[nCols] || 0.30)), ox = x + rw, ow = w - rw;
    c.fillStyle = 'rgba(0,0,0,0.16)'; c.fillRect(x, y, rw, h);
    c.fillStyle = hexAlpha(T.tx, 0.12); c.fillRect(x + rw - 0.8, y, 0.8, h);

    var pad = Math.max(1.5, Math.min(w, h) * 0.018);
    var cy = y + pad * 1.4;
    var groupHdr = opts.groupLabels === true;

    if (!labelsOn) {
      nCols = Math.max(1, Math.min(4, nCols || 2));
      var gapC = Math.max(1, pad * 0.75);
      var cell = Math.min((rw - pad * 2 - (nCols - 1) * gapC) / nCols, rw * 0.34), step = cell + gapC;
      if (groupHdr && cell > 8) {
        c.fillStyle = hexAlpha(T.tx2, 0.65);
        rr(c, x + pad, cy, rw * 0.55, Math.max(1.2, cell * 0.12), 1); c.fill();
        cy += cell * 0.12 + pad * 1.3;
      }
      for (var r2 = 0; r2 < 14; r2++) {
        var yy = cy + r2 * step;
        if (yy + cell > y + h - pad) break;
        for (var col = 0; col < nCols; col++) {
          var idx = r2 * nCols + col, xx = x + pad + col * (cell + gapC);
          var on = (idx === 4);
          c.fillStyle = on ? hexAlpha(T.ac, 0.22) : hexAlpha(T.tx, 0.03);
          rr(c, xx, yy, cell, cell, cell * 0.2); c.fill();
          c.lineWidth = on ? 1.1 : 0.6;
          c.strokeStyle = on ? T.ac : hexAlpha(T.line, 0.8); c.stroke();
          miniGlyph(c, xx + cell / 2, yy + cell / 2, cell * 0.48, idx, on ? T.tx : hexAlpha(T.tx2, 0.9));
        }
      }
    } else {
      var rowH = Math.max(8, Math.min(h * 0.068, rw * 0.34));
      var gap = Math.max(1, rowH * 0.14), sH = rowH + gap;
      if (groupHdr && rowH > 10) {
        c.fillStyle = hexAlpha(T.tx2, 0.6);
        rr(c, x + pad, cy, rw * 0.62, Math.max(1.5, rowH * 0.13), 1); c.fill();
        cy += rowH * 0.13 + pad * 1.2;
      }
      var showLabel = opts.labels !== false;
      for (var i = 0; i < 22; i++) {
        var ty = cy + i * sH;
        if (ty + rowH > y + h - pad) break;
        var onT = (i === 3);
        if (onT) {
          c.fillStyle = hexAlpha(T.ac, 0.22);
          rr(c, x + pad * 0.6, ty, rw - pad * 1.2, rowH, rowH * 0.24); c.fill();
          c.lineWidth = 1; c.strokeStyle = T.ac; c.stroke();
        }
        var gs = rowH * 0.62;
        miniGlyph(c, x + pad * 0.6 + rowH * 0.45 + gs * 0.2, ty + rowH / 2, gs, i + 1, onT ? T.tx : hexAlpha(T.tx2, 0.88));
        if (showLabel) {
          var lx = x + pad * 0.6 + rowH * 0.95;
          var lw = (x + rw - pad * 1.6) - lx;
          if (lw > 5) {
            c.fillStyle = onT ? hexAlpha(T.tx, 0.85) : hexAlpha(T.tx2, 0.5);
            rr(c, lx, ty + rowH * 0.42, lw * (0.55 + (i % 3) * 0.15), Math.max(1.3, rowH * 0.15), 1); c.fill();
          }
        }
      }
    }

    // 右 3 工具选项
    var hdrH = Math.max(6, Math.min(h * 0.075, 24));
    c.fillStyle = hexAlpha(T.s2, 0.85); c.fillRect(ox, y, ow, hdrH);
    c.fillStyle = hexAlpha(T.line, 0.9); c.fillRect(ox, y + hdrH - 0.7, ow, 0.7);
    c.fillStyle = T.ac;
    rr(c, ox + pad * 2, y + hdrH * 0.32, 2, hdrH * 0.36, 1); c.fill();
    c.fillStyle = hexAlpha(T.tx, 0.88);
    rr(c, ox + pad * 2 + 4, y + hdrH * 0.35, ow * 0.28, hdrH * 0.3, 1.2); c.fill();
    c.fillStyle = hexAlpha(T.tx2, 0.5);
    rr(c, x + w - pad * 2 - ow * 0.11, y + hdrH * 0.38, ow * 0.11, hdrH * 0.24, 1); c.fill();

    var ry = y + hdrH + pad * 1.8, bottom = y + h - pad;
    var rp = pad * 1.8;

    // 1. 操作按钮组（第一颗激活）
    var gLblH = Math.max(2.5, Math.min(5, h * 0.015));
    if (ry + gLblH + 5 + h * 0.06 < bottom) {
      c.fillStyle = hexAlpha(T.tx2, 0.7);
      rr(c, ox + rp, ry, ow * 0.18, gLblH, 1); c.fill();
      ry += gLblH + pad * 1.1;
      var bH = Math.max(8, Math.min(24, h * 0.062));
      var nB = ow > 150 ? 5 : 4, gapB = pad * 1.2, bw = (ow - rp * 2 - gapB * (nB - 1)) / nB;
      for (var bi = 0; bi < nB; bi++) {
        var bx = ox + rp + bi * (bw + gapB);
        var bon = (bi === 0);
        c.fillStyle = bon ? hexAlpha(T.ac, 0.22) : T.s2;
        rr(c, bx, ry, bw, bH, bH * 0.2); c.fill();
        c.lineWidth = 0.9; c.strokeStyle = bon ? T.ac : hexAlpha(T.line, 0.95); c.stroke();
        c.fillStyle = bon ? hexAlpha(T.tx, 0.85) : hexAlpha(T.tx2, 0.6);
        rr(c, bx + bw * 0.28, ry + bH * 0.4, bw * 0.44, Math.max(1.3, bH * 0.14), 1); c.fill();
      }
      ry += bH + pad * 2;
    }

    // 滑条卡绘制闭包
    function sliderCard(ratio, subTint) {
      var sH2 = Math.max(13, Math.min(34, h * 0.092));
      if (ry + sH2 > bottom) return false;
      c.fillStyle = subTint || T.s2;
      rr(c, ox + rp, ry, ow - rp * 2, sH2, sH2 * 0.22); c.fill();
      c.fillStyle = hexAlpha(T.tx2, 0.65);
      rr(c, ox + rp * 2, ry + sH2 * 0.2, ow * 0.22, Math.max(1.6, sH2 * 0.13), 1); c.fill();
      c.fillStyle = hexAlpha(T.tx, 0.14);
      rr(c, ox + ow - rp * 2 - ow * 0.15, ry + sH2 * 0.16, ow * 0.15, sH2 * 0.21, 2); c.fill();
      var tx0 = ox + rp * 2, tx1 = ox + ow - rp * 2, th = Math.max(1.8, sH2 * 0.12), tyk = ry + sH2 * 0.66;
      c.fillStyle = hexAlpha(T.tx, 0.12);
      rr(c, tx0, tyk - th / 2, tx1 - tx0, th, th / 2); c.fill();
      c.fillStyle = T.ac;
      rr(c, tx0, tyk - th / 2, (tx1 - tx0) * ratio, th, th / 2); c.fill();
      var kx = tx0 + (tx1 - tx0) * ratio, kr = sH2 * 0.19;
      c.beginPath(); c.arc(kx, tyk, kr, 0, Math.PI * 2);
      c.fillStyle = '#eef2f6'; c.fill();
      c.lineWidth = Math.max(1, kr * 0.32); c.strokeStyle = T.ac; c.stroke();
      ry += sH2 + pad * 1.5;
      return true;
    }

    sliderCard(0.62);

    // 复选框两行（一勾一空）
    for (var ci = 0; ci < 2; ci++) {
      var ckH = Math.max(8, Math.min(18, h * 0.048));
      if (ry + ckH > bottom) break;
      var bs = ckH * 0.68;
      c.fillStyle = ci === 0 ? T.ac : hexAlpha(T.tx, 0.06);
      rr(c, ox + rp, ry + (ckH - bs) / 2, bs, bs, bs * 0.26); c.fill();
      if (ci === 0) {
        c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(1, bs * 0.18);
        c.beginPath(); c.moveTo(ox + rp + bs * 0.24, ry + (ckH - bs) / 2 + bs * 0.52);
        c.lineTo(ox + rp + bs * 0.44, ry + (ckH - bs) / 2 + bs * 0.72);
        c.lineTo(ox + rp + bs * 0.78, ry + (ckH - bs) / 2 + bs * 0.28); c.stroke();
      } else {
        c.lineWidth = 1; c.strokeStyle = hexAlpha(T.tx2, 0.55);
        rr(c, ox + rp, ry + (ckH - bs) / 2, bs, bs, bs * 0.26); c.stroke();
      }
      c.fillStyle = hexAlpha(T.tx, 0.55);
      rr(c, ox + rp + bs + pad * 1.6, ry + ckH * 0.38, ow * (ci === 0 ? 0.48 : 0.34), Math.max(1.4, ckH * 0.2), 1); c.fill();
      ry += ckH + pad * 1.2;
    }

    ry += pad * 0.8;
    sliderCard(0.34);

    // 下拉行
    var cbH = Math.max(8, Math.min(22, h * 0.058));
    if (ry + cbH <= bottom) {
      c.fillStyle = T.s2;
      rr(c, ox + rp, ry, ow - rp * 2, cbH, cbH * 0.22); c.fill();
      c.lineWidth = 0.8; c.strokeStyle = hexAlpha(T.line, 0.95); c.stroke();
      c.fillStyle = hexAlpha(T.tx, 0.62);
      rr(c, ox + rp * 2, ry + cbH * 0.39, ow * 0.3, Math.max(1.4, cbH * 0.22), 1); c.fill();
      c.fillStyle = hexAlpha(T.tx2, 0.6);
      rr(c, ox + ow - rp * 2 - cbH * 0.6, ry + cbH * 0.42, cbH * 0.3, Math.max(1.2, cbH * 0.16), 1); c.fill();
      ry += cbH + pad * 1.5;
    }

    sliderCard(0.78);
    c.restore();
  }

  var DRAW = {
    colorwheel: drawColorwheel, knob: drawKnob, slider: drawSlider, colorbars: drawColorbars,
    palette: drawPalette, actions: drawActions, hand: drawHand, layerstrip: drawLayerstrip,
    layerpanel: drawLayerpanel, brushboard: drawBrushboard, five: drawFive, toolkit: drawToolkit,
  };

  function paintPreview(canvas, type, gw, gh, opts) {
    if (!canvas || !canvas.getContext) return;
    opts = opts || {};
    var W = opts.w || canvas.clientWidth || 64;
    var H = opts.h || canvas.clientHeight || 48;
    if (W < 2 || H < 2) return;
    var dpr = Math.min(3, window.devicePixelRatio || 1);
    var pxw = Math.max(2, Math.round(W * dpr)), pxh = Math.max(2, Math.round(H * dpr));
    if (canvas.width !== pxw || canvas.height !== pxh) { canvas.width = pxw; canvas.height = pxh; }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    gw = Math.max(0.2, n(gw, 1)); gh = Math.max(0.2, n(gh, 1));
    var T = readTheme();
    var pad = opts.pad != null ? opts.pad : Math.max(1.2, Math.min(W, H) * 0.045);
    var aw = Math.max(2, W - pad * 2), ah = Math.max(2, H - pad * 2);
    var scale = Math.min(aw / gw, ah / gh);
    var mw = gw * scale, mh = gh * scale;
    var mx = (W - mw) / 2, my = (H - mh) / 2;
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    if (opts.plate !== false) drawPlate(ctx, mx, my, mw, mh, opts);
    var fn = DRAW[type];
    if (fn) {
      ctx.save();
      fn(ctx, mx, my, mw, mh, T, opts, { w: gw, h: gh });
      ctx.restore();
    } else {
      ctx.fillStyle = T.tx3;
      ctx.font = '10px ' + FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(type), W / 2, H / 2);
    }
    ctx.globalAlpha = 1;
  }

  function trayAspect(type) {
    return TRAY_ASPECT[type] || [1, 1];
  }

  window.KB = window.KB || {};
  KB.paintPreview = paintPreview;
  KB.trayAspect = trayAspect;
})();