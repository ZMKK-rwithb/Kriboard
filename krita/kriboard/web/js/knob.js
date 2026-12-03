/* 旋钮：垂直拖动 + 对数刻度 + 刻度震动。
   为什么不用旋转手势——画圈在盲操时既难对准又难控精度，上下滑是手指最擅长的动作。 */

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
      sensitivity: 240, bargraph: true,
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
    this.host.innerHTML =
      '<svg viewBox="0 0 100 100">' +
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
    this._prg.setAttribute('stroke-dasharray', len.toFixed(1) + ' ' + CIRC.toFixed(1));
    var o = this.o;
    var txt = o.decimals ? this.value.toFixed(o.decimals) : String(Math.round(this.value));
    this._num.textContent = txt + (o.unit ? o.unit : '');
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
    var startY = 0, startT = 0, lastTap = 0;

    function down(e) {
      if (e.button != null && e.button !== 0) return;
      self._dragging = true;
      startY = e.clientY;
      startT = self.t;
      self.host.classList.add('drag');
      try { self.host.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
      var now = Date.now();
      if (now - lastTap < 300) {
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
      }
      lastTap = now;
    }

    function move(e) {
      if (!self._dragging) return;
      var dy = startY - e.clientY;
      var t = startT + dy / self.o.sensitivity;
      var before = self.t;
      self.t = Math.min(1, Math.max(0, t));
      self.value = self._fromT(self.t);
      self._paint();
      if (Math.abs(self.t - before) > 0.0005) {
        var bucket = Math.round(self.t * 20);
        if (bucket !== self._lastBucket) {
          self._lastBucket = bucket;
          if (window.KB && KB.buzz) KB.buzz(6);
          if (window.KB && KB.sfx) KB.sfx.play('knob', self.t);
        }
        self._emit(false);
      }
      e.preventDefault();
    }

    function up(e) {
      if (!self._dragging) return;
      self._dragging = false;
      self.host.classList.remove('drag');
      self._emit(true);
    }

    this.host.addEventListener('pointerdown', down);
    this.host.addEventListener('pointermove', move);
    this.host.addEventListener('pointerup', up);
    this.host.addEventListener('pointercancel', up);
  };

  Knob.prototype._emit = function (final) {
    if (this.o.onChange) this.o.onChange(this.value, final);
  };

  window.KB = window.KB || {};
  window.KB.Knob = Knob;
})();
