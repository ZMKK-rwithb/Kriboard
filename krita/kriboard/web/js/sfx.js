/* 音效：每种控件一套音色，全部用 Web Audio 现场合成，不加载任何音频文件。
   为什么不用音频文件——几百 KB 的采样要跟着页面一起下发，改一个音色还得重新打包；
   合成器几十行就能出「咔哒 / 齿轮 / 沙沙 / 音高随色相」这些区别，且零版权风险。

   开关存在 localStorage 的 kriboard.sfx.v1，默认开。 */

(function () {
  'use strict';

  var KEY = 'kriboard.sfx.v1';
  var VOL_KEY = 'kriboard.sfx.vol';
  var on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch (e) { /* 隐私模式 */ }

  var vol = 85;
  try {
    var sv = localStorage.getItem(VOL_KEY);
    if (sv != null) vol = Math.max(0, Math.min(100, parseInt(sv, 10) || 0));
  } catch (e) { /* 忽略 */ }

  var actx = null, master = null;

  function gainValue() { return Math.max(0, Math.min(100, vol)) / 100 * 1.6; }

  function ensure() {
    if (!on) return null;
    if (!actx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        actx = new AC();
        master = actx.createGain();
        master.gain.value = gainValue();
        master.connect(actx.destination);
      } catch (e) {
        // 某些 WebView 不给创建，静默降级，别影响操作
        actx = null;
        return null;
      }
    }
    // 手机上 AudioContext 出生就是 suspended，必须在手势里 resume
    if (actx.state === 'suspended') {
      try { actx.resume(); } catch (e) { /* 忽略 */ }
    }
    return actx;
  }

  /* 一个短音：wave 波形 / freq 起始频率 / dur 时长 / vol 音量 / slide 结束时频率倍数 */
  function blip(wave, freq, dur, vol, slide) {
    var ac = ensure();
    if (!ac) return;
    var t0 = ac.currentTime;
    var o = ac.createOscillator();
    var g = ac.createGain();
    o.type = wave || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (slide) {
      o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + Math.min(0.008, dur * 0.35));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  /* 噪声：滑块的「沙沙」，用高通滤掉低频，避免闷 */
  function noise(dur, vol, hp) {
    var ac = ensure();
    if (!ac) return;
    var n = Math.max(1, Math.floor(ac.sampleRate * dur));
    var buf = ac.createBuffer(1, n, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = ac.createBufferSource();
    src.buffer = buf;
    var f = ac.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp || 1400;
    var g = ac.createGain();
    g.gain.value = vol || 0.05;
    src.connect(f); f.connect(g); g.connect(master);
    src.start();
  }

  /* 九种控件各一种音色，参数 p 用来做音高变化 */
  var MAP = {
    actions:    function () { blip('square', 760, 0.035, 0.15); },
    hand:       function () { blip('sine', 200, 0.055, 0.11); },
    knob:       function (p) { blip('triangle', 1250 + (p || 0) * 600, 0.012, 0.11); },
    slider:     function () { noise(0.018, 0.07, 1900); },
    colorwheel: function (p) { blip('sine', 320 + (p || 0) * 560, 0.03, 0.14); },
    colorbars:  function (p) { blip('triangle', 380 + (p || 0) * 95, 0.025, 0.12); },
    layerstrip: function () { blip('square', 520, 0.03, 0.12); },
    palette:    function () { blip('sine', 700, 0.045, 0.14, 1.5); },
    brushboard: function () { blip('triangle', 940, 0.03, 0.13); },
    ui:         function () { blip('square', 900, 0.02, 0.085); }
  };

  var last = 0;
  function play(kind, param) {
    if (!on) return;
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (now - last < 10) return; // 连发时只留一颗，免得糊成噪音
    last = now;
    var fn = MAP[kind] || MAP.ui;
    try { fn(param); } catch (e) { /* 音频设备异常不该影响操作 */ }
  }

  window.KB = window.KB || {};
  KB.sfx = {
    play: play,
    unlock: ensure,
    kinds: Object.keys(MAP),
    isOn: function () { return on; },
    set: function (v) {
      on = !!v;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* 忽略 */ }
      if (on) ensure();
    },
    volume: function () { return vol; },
    setVolume: function (v) {
      vol = Math.max(0, Math.min(100, parseInt(v, 10) || 0));
      try { localStorage.setItem(VOL_KEY, String(vol)); } catch (e) { /* 忽略 */ }
      if (master) master.gain.value = gainValue();
      else if (vol > 0) ensure();
    }
  };
})();
