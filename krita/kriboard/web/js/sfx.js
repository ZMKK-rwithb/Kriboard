/* 音效：每种控件一套音色，全部用 Web Audio 现场合成，不加载任何音频文件。
   为什么不用音频文件——几百 KB 的采样要跟着页面一起下发，改一个音色还得重新打包；
   合成器几十行就能出「咔哒 / 齿轮 / 沙沙 / 音高随色相」这些区别，且零版权风险。

   第二版（拟物外观一起做的）：把「电子蜂鸣」换成「机械声」。
   - 每个音都由「一下低频的咚」+「一下高频的咔」组成，键帽才有厚度；
   - 轨道 / 旋钮 / 色轮这类连续控件，音色跟着数值走，盲操时耳朵能听出大概位置；
   - 总线上挂一个极短的房间脉冲（合成出来的，不是文件），咔哒声不再干巴巴；
   - 再挂一个软削波，连按十几下、几个音叠在一起也不破音。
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

  var actx = null, master = null, bus = null, noiseBuf = null, outNode = null;

  /* 总音量：85% 时是 5.19。
     用户反馈「声音有点小」，所以在交付版（1.275）的基础上整体抬 2.5 倍 ——
     注意这 2.5 倍是按「最终从扬声器出来的峰值」算的，不是按这个系数算的：
     交付版后面挂的限幅器自带约 ×1.63 的补偿增益，抬 2.5 倍就得把这部分也补回来，
     所以系数是 1.5 × 2.5 × 1.63 ÷ 1.275 ≈ 6.1（85% 时 5.19）。
     最响的键帽抬完会顶到 1.0 附近，由后面的软削波收在 0.93 以内，不会破音。 */
  function gainValue() { return Math.max(0, Math.min(100, vol)) / 100 * 6.1; }

  /* ±a 的随机量：同一个键连按十几次，每次差一点点，才不像机关枪 */
  function rnd(a) { return (Math.random() * 2 - 1) * a; }

  /* 一段极短的合成脉冲响应：指数衰减的噪声 + 一阶低通。
     0.11s 足够给咔哒声一层「空气」，又不会糊成回声。 */
  function makeRoom(dur) {
    try {
      var n = Math.floor(actx.sampleRate * dur);
      var buf = actx.createBuffer(2, n, actx.sampleRate);
      for (var c = 0; c < 2; c++) {
        var d = buf.getChannelData(c), lp = 0;
        for (var i = 0; i < n; i++) {
          lp += ((Math.random() * 2 - 1) - lp) * 0.42;
          d[i] = lp * Math.pow(1 - i / n, 2.6);
        }
      }
      var cv = actx.createConvolver();
      cv.normalize = true;
      cv.buffer = buf;
      return cv;
    } catch (e) { return null; }
  }

  function ensure() {
    if (!on) return null;
    if (!actx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        actx = new AC();
        master = actx.createGain();
        master.gain.value = gainValue();

        // 软削波：唯一的「安全阀」。为什么不用限幅器（DynamicsCompressor）——
        // 实测 Chrome 的限幅器有两个坑：① 自带补偿增益（阈值 -14/ratio 6 时约 ×1.63），
        // 音量系数和实际响度对不上；② 节点刚创建的头 100ms 会把第一声压掉约 12dB，
        // 也就是每次打开 App 的第一下按键是哑的。软削波没有内部状态，没有这两个问题。
        // 0.7 以内完全线性，超过的部分按 tanh 收；WaveShaper 会把输入夹在 ±1，
        // 所以输出永远不超过 0.928 —— 抬再大也不会削成方波。
        var shaper = actx.createWaveShaper();
        var N = 2049, curve = new Float32Array(N);
        for (var i = 0; i < N; i++) {
          var x = (i / (N - 1)) * 2 - 1, ax = Math.abs(x);
          curve[i] = ax < 0.7 ? x : (x < 0 ? -1 : 1) * (0.7 + 0.3 * Math.tanh((ax - 0.7) / 0.3));
        }
        shaper.curve = curve;
        shaper.oversample = '2x';
        master.connect(shaper);
        shaper.connect(actx.destination);
        outNode = shaper;

        // 总线：干声直走，另分一路进房间
        bus = actx.createGain();
        bus.gain.value = 1;
        bus.connect(master);
        var room = makeRoom(0.11);
        if (room) {
          var send = actx.createGain();
          send.gain.value = 0.16;
          bus.connect(send);
          send.connect(room);
          room.connect(master);
        }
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

  /* 包络：极短的起音 + 指数衰减。起音不给 0，exponentialRamp 撑不住 0 值 */
  function shape(g, t, peak, attack, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  /* 有音高的短音：wave 波形 / f0 起始 / f1 结束（0 = 不滑）/ dur 时长 / v 音量 */
  function tone(t, wave, f0, f1, dur, v, attack) {
    var o = actx.createOscillator(), g = actx.createGain();
    o.type = wave || 'sine';
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    shape(g, t, v || 0.12, attack || Math.min(0.006, dur * 0.3), dur);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + dur + 0.03);
  }

  /* 一段滤过的噪声：type 滤波类型 / f 中心频率 / q 带宽 / f1 结束时频率（0 = 不扫） */
  function hiss(t, type, f, q, dur, v, f1) {
    if (!noiseBuf) {
      var n = Math.floor(actx.sampleRate * 0.5);
      noiseBuf = actx.createBuffer(1, n, actx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    var src = actx.createBufferSource();
    src.buffer = noiseBuf;
    var flt = actx.createBiquadFilter();
    flt.type = type;
    flt.frequency.setValueAtTime(f, t);
    flt.Q.value = q || 1;
    if (f1) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    var g = actx.createGain();
    shape(g, t, v || 0.08, Math.min(0.004, dur * 0.25), dur);
    src.connect(flt); flt.connect(g); g.connect(bus);
    src.start(t, Math.random() * Math.max(0, 0.48 - dur));
    src.stop(t + dur + 0.03);
  }

  /* 键帽：低频的「咚」给厚度，高频的「咔」给边缘。pitch 整体升降 */
  function thock(t, v, pitch) {
    var p = pitch || 1;
    tone(t, 'sine', 190 * p, 96 * p, 0.07, 0.20 * v, 0.004);
    hiss(t, 'bandpass', 2600 * p, 1.4, 0.016, 0.16 * v);
  }
  /* 纯咔：开关、刻度、吸附 */
  function tick(t, v, f) {
    hiss(t, 'bandpass', f || 3400, 2.2, 0.010, 0.20 * v);
  }

  /* 每种控件一套音色。参数 p（0~1）由控件传进来做音高 / 频率变化，p2 是第二个参数 */
  var MAP = {
    /* 动作条按键：标准键帽 */
    actions:    function (t) { thock(t, 1, 1 + rnd(0.045)); },
    /* 顶栏 / 设置页的小按钮：轻一档、亮一档 */
    ui:         function (t) { thock(t, 0.6, 1.36 + rnd(0.03)); },
    /* 抓手：闷一点的「抓」 */
    hand:       function (t) {
      tone(t, 'sine', 150, 82, 0.09, 0.20, 0.006);
      hiss(t, 'lowpass', 900, 0.7, 0.03, 0.07);
    },
    /* 旋钮刻度：极短的一声咔，音高跟着值走 */
    knob:       function (t, p) {
      p = p || 0;
      hiss(t, 'bandpass', 2600 + p * 1800, 3.2, 0.009, 0.22);
      tone(t, 'triangle', 1200 + p * 900, 0, 0.012, 0.07);
    },
    /* 滑块：摩擦的沙沙，中心频率跟着值走 */
    slider:     function (t, p) { hiss(t, 'bandpass', 1500 + (p || 0) * 2600, 1.1, 0.026, 0.12); },
    /* 色轮：只在编辑态点选模块时用一次。拖动取色走下面的连续音，
       不再一颗一颗地敲 —— 那种「叮」听起来像气泡，音高再跟着色相变
       就像有人在耳边弹音阶。 */
    colorwheel: function (t) { hiss(t, 'bandpass', 900, 0.8, 0.07, 0.09, 1600); },
    /* 通道条：p 是第几条，p2 是这条走到哪 */
    colorbars:  function (t, p, p2) {
      var f = 360 + (p || 0) * 45 + (p2 || 0) * 320;
      tone(t, 'triangle', f, f * 0.94, 0.03, 0.12, 0.003);
      hiss(t, 'bandpass', 3000, 2, 0.008, 0.06);
    },
    /* 图层条：软一点的「啵」 */
    layerstrip: function (t) { tone(t, 'sine', 430, 290, 0.06, 0.16, 0.004); tick(t, 0.5, 2400); },
    /* 色板：敲一块小瓷砖 */
    palette:    function (t) { tone(t, 'sine', 760, 1080, 0.035, 0.13, 0.003); tick(t, 0.7, 3200); },
    /* 笔刷板：捡起一支笔，两声上行 */
    brushboard: function (t) {
      tone(t, 'triangle', 700, 0, 0.03, 0.10, 0.003);
      tone(t + 0.035, 'triangle', 1050, 0, 0.045, 0.11, 0.003);
      tick(t, 0.6, 2800);
    },
    /* 抽屉 / 面板开合：一声短「嗖」。p=1 是关（往下扫），0 是开（往上扫） */
    page:       function (t, p) {
      hiss(t, 'bandpass', p ? 2300 : 900, 0.9, 0.09, 0.13, p ? 900 : 2300);
    },
    /* 拖起来：一声上扬的「拎」 */
    drag:       function (t) {
      hiss(t, 'bandpass', 700, 1.0, 0.07, 0.12, 1900);
      tone(t, 'sine', 240, 330, 0.06, 0.09, 0.01);
    },
    /* 放下：比键帽沉一档 */
    drop:       function (t) { thock(t, 0.9, 0.78 + rnd(0.03)); },
    /* 放进组里：两声上行 */
    into:       function (t) {
      tone(t, 'sine', 520, 0, 0.045, 0.13, 0.004);
      tone(t + 0.05, 'sine', 780, 0, 0.07, 0.14, 0.004);
      tick(t, 0.5, 2600);
    },
    /* 从组里拖出来：两声下行 */
    outof:      function (t) {
      tone(t, 'sine', 700, 0, 0.045, 0.12, 0.004);
      tone(t + 0.05, 'sine', 470, 0, 0.07, 0.13, 0.004);
      tick(t, 0.5, 2600);
    },
    /* 删除：闷响 + 一声下行 */
    del:        function (t) {
      tone(t, 'triangle', 420, 180, 0.12, 0.14, 0.004);
      hiss(t, 'lowpass', 1200, 0.8, 0.09, 0.08);
    },
    /* 开关：按下 + 弹起两下咔。p=1 是打开（亮），0 是关闭（暗） */
    toggle:     function (t, p) {
      tick(t, 0.9, p ? 3000 : 2200);
      tick(t + 0.045, 0.7, p ? 3800 : 2600);
    },
    /* 连上：三个音上行 */
    connect:    function (t) {
      [523, 659, 784].forEach(function (f, i) { tone(t + i * 0.07, 'sine', f, 0, 0.16, 0.13, 0.006); });
    },
    /* 掉线：两个音下行 */
    lost:       function (t) {
      tone(t, 'sine', 520, 0, 0.14, 0.12, 0.006);
      tone(t + 0.09, 'sine', 390, 0, 0.2, 0.12, 0.006);
    },
    /* 出错：低沉的嗡 */
    error:      function (t) {
      tone(t, 'square', 150, 120, 0.14, 0.07, 0.004);
      tone(t, 'square', 157, 126, 0.14, 0.05, 0.004);
    }
  };

  var last = 0, lastKind = '';
  function play(kind, param, param2) {
    if (!on) return;
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    // 同一个控件 12ms 内连发只留一颗；不同控件互不干扰（比如旋钮咔 + 键帽咚可以叠）
    if (now - last < 12 && kind === lastKind) return;
    last = now;
    lastKind = kind;
    var ac = ensure();
    if (!ac) return;
    var fn = MAP[kind] || MAP.ui;
    try { fn(ac.currentTime + 0.001, param, param2); } catch (e) { /* 音频设备异常不该影响操作 */ }
  }

  /* ---------- 连续音：色相环这类「一直拖着走」的控件 ----------
     原来色轮是每 60ms 敲一颗带音高的短音：实测 31% 的时间是静音，
     峰值是中间值的 19 倍，频谱质心在 461~1894Hz 之间跳（4.1 倍）。
     听感就是「气泡」+「音阶」，而且手指停在色相环上不动时也在响。

     改成一条常驻的噪声带：
     - 手指一动就淡入，停手 90ms 自动淡出，声音只代表「在滑」，不占耳朵；
     - 中心频率只跟着色相做 1.25 倍的小幅滑动，不指望靠它分辨色相；
     - 高通 + 低通把噪声收成一条柔和的「沙」，不是「嘶」；
     - 淡入淡出全用 setTargetAtTime 走指数曲线，没有一颗一颗的起音。 */

  var VOICE_LEVEL = 0.085;      // 连续音比短音省得多，这个值实测峰值约 0.3
  var VOICE_IDLE = 90;         // 停手多久开始淡出（ms）
  var VOICE_F0 = 820;           // 中心频率下限
  var VOICE_SPAN = 0.25;        // 中心频率随色相上浮 25%

  function loopNoise(ac, sec) {
    var n = Math.floor(ac.sampleRate * sec);
    var buf = ac.createBuffer(1, n, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function makeVoice() {
    var ac = ensure();
    if (!ac) return null;
    var src = ac.createBufferSource();
    src.buffer = loopNoise(ac, 2.3);   // 2.3s 一循环，循环点听不出来
    src.loop = true;

    var hp = ac.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 240; hp.Q.value = 0.5;
    var lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = 0.6;
    var bp = ac.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = VOICE_F0; bp.Q.value = 0.7;
    var g = ac.createGain();
    g.gain.value = 0.0001;

    src.connect(hp); hp.connect(lp); lp.connect(bp); bp.connect(g); g.connect(bus);
    src.start();

    var idle = null, dead = null, alive = true;

    function fade(to, tc) {
      var t = ac.currentTime;
      try {
        // cancelScheduledValues 会把进行中的指数逼近也一起抹掉，
        // 换成 cancelAndHoldAtTime 才是「从当前值接着走」，不会跳
        if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(t);
        else g.gain.cancelScheduledValues(t);
        g.gain.setTargetAtTime(to, t, tc);
      } catch (e) { /* 忽略 */ }
    }
    function teardown() {
      if (!alive) return;
      alive = false;
      clearTimeout(idle); clearTimeout(dead);
      try { src.stop(); } catch (e) { /* 忽略 */ }
      try { g.disconnect(); } catch (e) { /* 忽略 */ }
    }

    return {
      /* p：0~1 的位置参数，只用来小幅偏移中心频率 */
      set: function (p) {
        if (!alive || !on) return;
        clearTimeout(idle); clearTimeout(dead);
        var t = ac.currentTime;
        var q = Math.max(0, Math.min(1, p || 0));
        try { bp.frequency.setTargetAtTime(VOICE_F0 * (1 + VOICE_SPAN * q), t, 0.03); } catch (e) {}
        fade(VOICE_LEVEL, 0.018);
        idle = setTimeout(function () {
          fade(0, 0.05);
          dead = setTimeout(teardown, 400);
        }, VOICE_IDLE);
      },
      stop: function () {
        if (!alive) return;
        clearTimeout(idle);
        fade(0, 0.05);
        clearTimeout(dead);
        dead = setTimeout(teardown, 400);
      },
      isAlive: function () { return alive; }
    };
  }

  var NULL_VOICE = { set: function () {}, stop: function () {}, isAlive: function () { return false; } };
  var voices = {};

  /* 拿一条连续音；死了（淡出完拆掉）就重建一条 */
  function voice(kind) {
    if (!on) return NULL_VOICE;
    var v = voices[kind];
    if (v && v.isAlive()) return v;
    v = makeVoice();
    if (!v) return NULL_VOICE;
    voices[kind] = v;
    return v;
  }
  function voiceStop(kind) {
    var v = voices[kind];
    if (v && v.isAlive()) v.stop();
    delete voices[kind];
  }
  function voiceStopAll() {
    Object.keys(voices).forEach(voiceStop);
  }

  window.KB = window.KB || {};
  KB.sfx = {
    play: play,
    voice: voice,
    voiceStop: voiceStop,
    unlock: ensure,
    kinds: Object.keys(MAP),
    /* 调试 / 自检用：拿总输出节点挂分析器，确认每个音真的出声 */
    _out: function () { return outNode || master; },
    _ctx: function () { return actx; },
    isOn: function () { return on; },
    set: function (v) {
      on = !!v;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* 忽略 */ }
      // 关掉音效时正在响的连续音也要停，不然要等它自己淡出
      if (!on) voiceStopAll();
      else ensure();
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
