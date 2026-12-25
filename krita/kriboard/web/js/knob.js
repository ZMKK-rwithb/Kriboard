/* 旋钮：转圈拧 + 对数刻度 + 刻度震动。
   手势按旋钮的样子来：按住盘面绕圆心转，顺时针变大、逆时针变小，一圈走完整个量程。
   用的是「转过的角度」而不是「手指指到几度就是几度」——后者一碰盘面就跳值，
   想从 24px 调到 26px 会先被甩到 200px。 */


(function () {
  'use strict';

  var R = 42;
  var CIRC = 2 * Math.PI * R;
  var ARC = CIRC * 0.75;

  function Knob(host, opts) {
    this.host = host;
    this.o = Object.assign({
      min: 0, max: 100, scale: 'linear', label: '',
      unit: '', decimals: 0, defaultValue: null,
      sensitivity: 360, bargraph: true,   // 走完整个量程要转多少度
    }, opts || {});
    this.value = this.o.min;
    this.t = 0;
    this._lastBucket = -1;
    this._build();
    this._bind();
  }

  Knob.prototype._toT = function (v) {
    var o = this.o;
    v = Math.min(o.max, Math.max(o.min, v));
    if (o.scale === 'log') {
      var lo = Math.log(Math.max(o.min, 0.0001)), hi = Math.log(o.max);
      return (Math.log(Math.max(v, 0.0001)) - lo) / (hi - lo);
    }
    return (v - o.min) / (o.max - o.min || 1);
  };

  Knob.prototype._fromT = function (t) {
    var o = this.o;
    t = Math.min(1, Math.max(0, t));
    if (o.scale === 'log') {
      var lo = Math.log(Math.max(o.min, 0.0001)), hi = Math.log(o.max);
      return Math.exp(lo + (hi - lo) * t);
    }
    return o.min + (o.max - o.min) * t;
  };

  Knob.prototype._build = function () {
    this.host.classList.add('knob');
    /* 刻度：21 根短线铺满 270°，从 135° 起每 13.5° 一根。
       纯装饰，不参与任何计算——改它不会影响取值。
       拟物档靠它把「一圈弧线」变成「一个带刻度的旋钮」。
       半径卡在盘面（r33）和轨道槽内沿（r37.5）之间，不压任何一边。 */
    var ticks = '';
    for (var i = 0; i <= 20; i++) {
      var a = (135 + i * 13.5) * Math.PI / 180;
      var major = i % 5 === 0;
      var r1 = major ? 33.8 : 34.6, r2 = 36.6;
      ticks += '<line class="tick' + (major ? ' major' : '') + '" ' +
        'x1="' + (50 + Math.cos(a) * r1).toFixed(2) + '" y1="' + (50 + Math.sin(a) * r1).toFixed(2) + '" ' +
        'x2="' + (50 + Math.cos(a) * r2).toFixed(2) + '" y2="' + (50 + Math.sin(a) * r2).toFixed(2) + '"/>';
    }
    this.host.innerHTML =
      '<svg viewBox="0 0 100 100">' +
      '<g class="ticks">' + ticks + '</g>' +
      '<circle class="trk" cx="50" cy="50" r="' + R + '" fill="none" stroke-width="7" ' +
      'stroke-linecap="round" stroke-dasharray="' + ARC.toFixed(1) + ' ' + CIRC.toFixed(1) + '" ' +
      'transform="rotate(135 50 50)"/>' +
      '<circle class="prg" cx="50" cy="50" r="' + R + '" fill="none" stroke-width="7" ' +
      'stroke-linecap="round" stroke-dasharray="0 ' + CIRC.toFixed(1) + '" ' +
      'transform="rotate(135 50 50)"/>' +
      '</svg>' +
      '<div class="val"><b class="num">0</b><span class="cap">' + this.o.label + '</span></div>';
    this._prg = this.host.querySelector('.prg');
    this._num = this.host.querySelector('.num');
  };

  Knob.prototype._paint = function () {
    var f = this.t;
    var len = Math.max(ARC * f, f > 0.002 ? 1.2 : 0);
    var dash = len.toFixed(1) + ' ' + CIRC.toFixed(1);
    if (this._dash !== dash) {
      this._dash = dash;
      this._prg.setAttribute('stroke-dasharray', dash);
    }
    /* 盘面指针的角度交给 CSS（--rot），JS 只写变量、不画图。
       SVG 的 0° 在 3 点钟、顺时针为正；CSS 的 0° 在 12 点钟、也是顺时针为正。
       所以 CSS 角度 = SVG 角度 + 90：弧线起点 SVG 135°（7 点半）对应 CSS 225°。
       值没变就别重写变量——写一次会让整棵子树重新比对样式。 */
    var rot = (225 + 270 * f).toFixed(1) + 'deg';
    if (this._rot !== rot) {
      this._rot = rot;
      this.host.style.setProperty('--rot', rot);
    }
    var o = this.o;
    var txt = o.format ? o.format(this.value)
      : o.decimals ? this.value.toFixed(o.decimals)
      : String(Math.round((Number(this.value) || 0) * 100) / 100);
    txt += (o.unit ? o.unit : '');
    if (this._txt !== txt) {
      this._txt = txt;
      this._num.textContent = txt;
    }
  };

  Knob.prototype.setRange = function (min, max) {
    if (min == null || max == null || max <= min) return;
    if (this.o.min === min && this.o.max === max) return;
    this.o.min = min;
    this.o.max = max;
    this.value = Math.min(max, Math.max(min, this.value));
    this.t = this._toT(this.value);
    this._paint();
  };

  Knob.prototype.set = function (v, fromServer) {
    if (this._dragging && fromServer) return; // 拖动中不信服务器回传，避免打架
    var o = this.o;
    var clamped = Math.min(o.max, Math.max(o.min, Number(v) || 0));
    this.value = clamped;
    this.t = this._toT(clamped);
    this._paint();
  };

  Knob.prototype._bind = function () {
    var self = this;
    var pid = null;             // 正在跟的手指；别的手指一概不理
    var cx = 0, cy = 0, dead = 0;  // 圆心与盘心死区半径
    var lastA = 0;              // 上一个角度
    var acc = 0;                // 累计转过的角度（可超过一圈，正负都有）
    var startT = 0;             // 按下时的位置
    var active = false;         // 是否已经「对上表」——从盘心起手时先不对
    var lastTap = 0;
    var tapMoved = false;       // 上一把是不是真拧过：拧过就不算双击的第一下
    var downX = 0, downY = 0;

    function polar(e) {
      var dx = e.clientX - cx, dy = e.clientY - cy;
      return { d: Math.sqrt(dx * dx + dy * dy), a: Math.atan2(dy, dx) * 180 / Math.PI };
    }

    function down(e) {
      if (e.button != null && e.button !== 0) return;
      if (pid !== null) return;
      var now = Date.now();
      var dbl = now - lastTap < 300 && !tapMoved;
      lastTap = now;
      tapMoved = false;
      e.preventDefault();
      if (dbl) {
        // 双击：这次按下不算拖动，否则手一抖就把值带跑了
        self._dragging = false;
        self.host.classList.remove('drag');
        if (self.o.onDoubleTap) {
          if (window.KB && KB.buzz) KB.buzz(14);
          self.o.onDoubleTap();
        } else if (self.o.defaultValue != null) {
          self.set(self.o.defaultValue);
          self._emit(true);
        }
        return;
      }
      var r = self.host.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
      // 死区：指尖压在盘心的数字上时半径太小，1px 抖动就是几十度，先不认角度
      dead = Math.max(10, Math.min(r.width, r.height) * 0.16);
      pid = e.pointerId;
      self._dragging = true;
      startT = self.t;
      acc = 0;
      downX = e.clientX;
      downY = e.clientY;
      self.host.classList.add('drag');
      try { self.host.setPointerCapture(e.pointerId); } catch (err) {}
      var p = polar(e);
      active = p.d >= dead;
      if (active) lastA = p.a;
    }

    function move(e) {
      if (!self._dragging || e.pointerId !== pid) return;
      // 手指挪过 4px 就算拧过——不然值已经顶到上限时，acc 一直是 0，
      // 紧接着再按一下就会被当成双击
      if (Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 4) tapMoved = true;
      var p = polar(e);
      if (p.d < dead) { active = false; return; }   // 手指扫过盘心，停一下再重新对表
      if (!active) { lastA = p.a; active = true; return; }
      var d = p.a - lastA;
      if (d > 180) d -= 360; else if (d < -180) d += 360;
      // 单帧转 90° 只有两种可能：报点丢了，或者手指从盘心穿过去。都不是真在拧。
      if (d > 90) d = 90; else if (d < -90) d = -90;
      lastA = p.a;
      acc += d;
      if (Math.abs(acc) > 6) tapMoved = true;

      var raw = startT + acc / self.o.sensitivity;
      if (raw > 1) { raw = 1; acc = (1 - startT) * self.o.sensitivity; }
      else if (raw < 0) { raw = 0; acc = (0 - startT) * self.o.sensitivity; }
      var before = self.t;
      self.t = raw;
      self.value = self._fromT(raw);
      self._paint();
      if (Math.abs(raw - before) > 0.0005) {
        var bucket = Math.round(raw * 20);
        if (bucket !== self._lastBucket) {
          self._lastBucket = bucket;
          if (window.KB && KB.buzz) KB.buzz(6);
          // 刻度音在「连续」模式下才跟手播；默认等抬手补一声（见 up）
          if (window.KB && KB.sfx && KB.sfx.live) KB.sfx.play('knob', raw);
        }
        self._emit(false);
      }
      e.preventDefault();
    }

    function up(e) {
      if (!self._dragging) return;
      if (e.pointerId != null && e.pointerId !== pid) return;
      self._dragging = false;
      pid = null;
      active = false;
      self.host.classList.remove('drag');
      // 真正拧过才补一声，抬手即响：延迟落在动作之后，不再像"声音慢半拍"
      if (tapMoved && window.KB && KB.sfx) KB.sfx.play('knob', self.t);
      self._lastBucket = -1;
      self._emit(true);
    }

    this.host.addEventListener('pointerdown', down);
    this.host.addEventListener('pointermove', move);
    this.host.addEventListener('pointerup', up);
    this.host.addEventListener('pointercancel', up);
    this.host.addEventListener('lostpointercapture', up);
  };

  Knob.prototype._emit = function (final) {
    if (this.o.onChange) this.o.onChange(this.value, final);
  };

  window.KB = window.KB || {};
  window.KB.Knob = Knob;
})();
