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
  var DRAG_KEY = 'kriboard.dragsfx.v2';   // v2：只有 '0' 才是抬手响，没有值 = 连续
  var on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch (e) { /* 隐私模式 */ }

  /* 连续音（滑块摩擦、旋钮刻度）默认跟随手指一直响，这是手感的一部分。
     只在音频要排队的环境里才需要切成「抬手响」——安卓兼容层、蓝牙耳机、
     或者系统音频缓冲偏大的机器：连续响会一直把这段延迟暴露出来，听起来像慢半拍。
     那个开关在 设置 → 反馈 → 拖动音效，默认「连续」。 */
  var live = true;
  try { live = localStorage.getItem(DRAG_KEY) !== '0'; } catch (e) { /* 忽略 */ }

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
        // interactive：让浏览器走最小缓冲。默认的 balanced 在移动端经常
        // 给到 100ms 以上，按键音会明显落后于手指。
        try { actx = new AC({ latencyHint: 'interactive' }); }
        catch (e0) { actx = new AC(); }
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
        var room = makeRoom(0.05);
        if (room) {
          var send = actx.createGain();
          send.gain.value = 0.09;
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
    /* 通道条：不再用短音了，拖动时和色相环走同一套「拨星星」，见下面的 STAR */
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

  /* ---------- 色相环：拨星星 ----------
     三版下来用户要的是「星辰拨动」：像踩在星辰沙滩上，一脚一颗，柔和、不亮、不刺耳。
     - 第一版：每 60ms 敲一颗带音高的短音 → 「气泡」+「音阶」；
     - 第二版：一条常驻的噪声带 → 「像暴风雨、像噪声」；
     - 第三版：两条常驻的正弦 → 「不符合审美」。

     这一版是「一颗一颗地拨」，但和第一版不是一回事：
     - 音高固定（392Hz 主音 + 一下高八度的泛音），不跟色相走，没有音阶；
     - 拨不拨看手指走了多远：色相每走约 11°、或明度 / 饱和度每变 3% 拨一颗，
       拖得快时最快 10 颗 / 秒，所以是「一串」而不是「机关枪」；
     - 每颗 5ms 起音 + 指数衰减，尾巴约 0.8 秒，前后几颗叠在一起是连绵的；
     - 另挂一条 1.8 秒的合成混响（低通过的，不是嘶嘶声），尾巴散开就是「星」；
     - 30% 的概率在 45~75ms 后跟一颗很轻的纯五度泛音（587Hz，固定），是「闪」；
     - 主音 392、泛音 784、星音 587，全在 800Hz 以下，没有 2kHz 以上的亮。 */

  var STAR = {
    f0: 392,          // 主音，固定，不随色相变
    level: 0.020,     // 主音电平：乘总音量 5.19 后单颗峰值约 0.11，比短音键帽低 18dB
    tau: 0.12,        // 主音衰减时间常数（s），约 0.83s 掉到 -60dB
    edge: 0.26,       // 高八度泛音音量（相对主音）
    edgeTau: 0.03,    // 泛音衰减时间常数（s），很快就收掉，不留亮
    sparkF: 587,      // 星音：主音上方纯五度，固定
    spark: 0.16,      // 星音音量（相对主音）
    sparkTau: 0.06,   // 星音衰减时间常数（s）
    sparkP: 0.3,      // 星音出现概率
    gap: 95,          // 两颗之间最短间隔（ms）
    dense: 130,       // 上一颗离得比这还近，就按「密集」处理：降音量、不加星
    step: 0.03,       // 手指要走多远才拨下一颗（色相约 11°，明度 / 饱和度 3%）
    send: 0.75        // 送进星尘混响的比例（实测尾巴在 0.5s 处约比峰值低 28dB）
  };

  /* 星尘混响的脉冲响应：25ms 预延迟 + 指数衰减的低通噪声。
     低通是为了尾巴「暖」——高频一多就成了嘶嘶声。 */
  function makeStarTail() {
    try {
      var sr = actx.sampleRate, dur = 1.8, pre = Math.floor(sr * 0.025), n = Math.floor(sr * dur);
      var buf = actx.createBuffer(2, n, sr);
      for (var c = 0; c < 2; c++) {
        var d = buf.getChannelData(c), lp = 0, i;
        for (i = pre; i < n; i++) {
          var t = (i - pre) / sr;
          lp += ((Math.random() * 2 - 1) - lp) * 0.24;          // 一阶低通，约 1.8kHz
          d[i] = lp * Math.exp(-t / 0.38) * Math.min(1, (n - i) / (sr * 0.2));
        }
      }
      var cv = actx.createConvolver();
      cv.normalize = true;
      cv.buffer = buf;
      return cv;
    } catch (e) { return null; }
  }

  /* 星星的落点：干声走总线，另分一路进星尘混响。只建一次，之后一直留着。 */
  var starBus = null;
  function starIn() {
    if (starBus) return starBus;
    var ac = ensure();
    if (!ac) return null;
    starBus = ac.createGain();
    starBus.gain.value = 1;
    starBus.connect(bus);
    var cv = makeStarTail();
    if (cv) {
      var send = ac.createGain();
      send.gain.value = STAR.send;
      starBus.connect(send);
      send.connect(cv);
      cv.connect(master);
    }
    return starBus;
  }

  /* 一颗：f 频率 / lv 电平 / tau 衰减时间常数 / at 起音时长 */
  function ping(ac, dest, t, f, lv, tau, at) {
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lv, t + at);
    g.gain.setTargetAtTime(0, t + at, tau);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + at + tau * 7);
  }

  function makeVoice() {
    var ac = ensure();
    if (!ac) return null;
    var dest = starIn();
    if (!dest) return null;
    var lastP = null, lastS = null, lastV = null, lastAt = 0, acc = 0;

    function fire(now, dense) {
      lastAt = now;
      var lv = STAR.level * (0.86 + Math.random() * 0.28);   // 每颗差一点点
      if (dense) lv *= 0.8;
      var t = ac.currentTime + 0.002;
      ping(ac, dest, t, STAR.f0, lv, STAR.tau * (0.9 + Math.random() * 0.2), 0.005);
      ping(ac, dest, t, STAR.f0 * 2, lv * STAR.edge, STAR.edgeTau, 0.003);
      if (!dense && Math.random() < STAR.sparkP) {
        ping(ac, dest, t + 0.045 + Math.random() * 0.03, STAR.sparkF, lv * STAR.spark, STAR.sparkTau, 0.004);
      }
    }

    return {
      /* p 色相 0~1，s / v 是饱和度、明度 0~1。三者里走得最远的那个决定什么时候拨下一颗 */
      set: function (p, s, v) {
        if (!on) return;
        var now = (window.performance && performance.now) ? performance.now() : Date.now();
        p = Math.max(0, Math.min(1, p || 0));
        s = Math.max(0, Math.min(1, s || 0));
        v = Math.max(0, Math.min(1, v || 0));
        if (lastP === null) {                 // 这次拖动的第一颗：直接拨
          if (now - lastAt >= STAR.gap) fire(now, now - lastAt < STAR.dense);
          lastP = p; lastS = s; lastV = v;
          return;
        }
        acc += Math.max(Math.abs(p - lastP), Math.abs(s - lastS), Math.abs(v - lastV));
        lastP = p; lastS = s; lastV = v;
        if (acc >= STAR.step && now - lastAt >= STAR.gap) {
          acc = 0;
          fire(now, now - lastAt < STAR.dense);
        }
      },
      /* 抬手：已经拨出去的星星让它们自己响完 */
      stop: function () { lastP = null; lastS = null; lastV = null; acc = 0; },
      isAlive: function () { return true; }
    };
  }

  var NULL_VOICE = { set: function () {}, stop: function () {}, isAlive: function () { return false; } };
  var voices = {};

  /* 拿一条「拨星星」的声音；kind 只是记账用的，色相环和通道条各记各的 */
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
    /* 拖动过程中要不要连续发声。false = 抬手响一次（低延迟环境默认） */
    live: live,
    setLive: function (v) {
      live = !!v;
      try { localStorage.setItem(DRAG_KEY, live ? '1' : '0'); } catch (e) { /* 忽略 */ }
      KB.sfx.live = live;
    },
    /* 调试 / 自检用：拿总输出节点挂分析器，确认每个音真的出声 */
    _out: function () { return outNode || master; },
    _ctx: function () { return actx; },
    _star: function () { return STAR; },
    isOn: function () { return on; },
    set: function (v) {
      on = !!v;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* 忽略 */ }
      // 关掉音效时已经拨出去的星星也要收掉：把星星总线压到 0，再开时放回来
      if (starBus && actx) {
        try { starBus.gain.setTargetAtTime(on ? 1 : 0, actx.currentTime, 0.02); } catch (e) { /* 忽略 */ }
      }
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
