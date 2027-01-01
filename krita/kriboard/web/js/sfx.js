/* 音效引擎（v4：真实采样 · 固定音色版）。
   设计约定（按用户反馈明确写死）：
   - 同一个按钮 / 同一种操作，每次按下都播放**同一个固定的录音样本、同一个固定音高**。
     不再随机轮换不同变体，也不加随机音高抖动——用户反馈「同一个按钮每次声音不同很奇怪」。
   - 旋钮刻度、滑块刻度也固定同一个声音（像真实机械编码器每一格是同一个齿音），位置不额外拉音调。
   - 「开」和「关」固定使用同一颗实体开关的 ON / OFF 两种实录（方向固定对应，不随机）。
   - 连上（固定 C5-E5-G5）与掉线（固定 G4-E4）按固定顺序排三音/两音；进组/出组两声木敲顺序固定。
   - 所有源素材均为 Freesound CC0 1.0 公有领域真实录音（已逐条在详情页核实），打包在 web/audio/ 离线播放。

   播放架构：Web Audio AudioBufferSourceNode 并发混音（多声部叠加不打断），解码后扫描真实起音点跳过
   MP3 编码器前导静音，软削波 WaveShaper 防多音叠加破音，节点 onended 自动 disconnect 不泄漏。
   设置存储键保持不变：kriboard.sfx.v1（'0' 关）、kriboard.sfx.vol（0–100 默认 85）、
   kriboard.dragsfx.v2（'0' 抬手响，其余连续，默认连续）。
   署名与源链接：设置 → 开源项目与许可，或 web/licenses/AUDIO_CREDITS.txt。 */

(function () {
  'use strict';

  var KEY = 'kriboard.sfx.v1';
  var VOL_KEY = 'kriboard.sfx.vol';
  var DRAG_KEY = 'kriboard.dragsfx.v2';

  var on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch (e) { /* 隐私模式 */ }

  var live = true;
  try { live = localStorage.getItem(DRAG_KEY) !== '0'; } catch (e) { /* 忽略 */ }

  var vol = 85;
  try {
    var sv = localStorage.getItem(VOL_KEY);
    if (sv != null) vol = Math.max(0, Math.min(100, parseInt(sv, 10) || 0));
  } catch (e) { /* 忽略 */ }

  /* 固定样本表：每个键 0 号就是它的固定声音（note_hi / note_lo 由编排函数按下标顺序取用） */
  var FILES = {
    ui:         ['audio/ui_1.mp3'],
    actions:    ['audio/act_1.mp3'],
    hand:       ['audio/hd_1.mp3'],
    knob:       ['audio/kn_1.mp3'],
    slider:     ['audio/sl_1.mp3'],
    toggle_on:  ['audio/ton_1.mp3'],
    toggle_off: ['audio/toff_1.mp3'],
    layerstrip: ['audio/ls_1.mp3'],
    palette:    ['audio/pa_1.mp3'],
    brushboard: ['audio/bb_1.mp3'],
    page:       ['audio/pg_1.mp3'],
    drag:       ['audio/dr_1.mp3'],
    drop:       ['audio/dp_1.mp3'],
    del:        ['audio/del_1.mp3'],
    star:       ['audio/star_1.mp3'],
    note_hi:    ['audio/nc5.mp3', 'audio/ne5.mp3', 'audio/ng5.mp3'],
    note_lo:    ['audio/ng4.mp3', 'audio/ne4.mp3']
  };

  var actx = null, master = null, bus = null, starBus = null, outNode = null;
  var loadStarted = false;
  var bufCache = {};
  var lastTime = {};

  function gainValue() { return Math.max(0, Math.min(100, vol)) / 100 * 1.6; }

  /* 固定种子线性同余伪随机：连房间空气脉冲都是每次启动完全一致的序列，绝不用 Math.random */
  function makeRoomIR(dur, decay, lpK, preSec) {
    try {
      var sr = actx.sampleRate;
      var n = Math.floor(sr * dur);
      var pre = Math.floor(sr * (preSec || 0));
      var buf = actx.createBuffer(2, n, sr);
      var seed = 123456789;
      function nextRnd() { seed = (seed * 1103515245 + 12345) >>> 0; return (seed / 4294967296) * 2 - 1; }
      for (var c = 0; c < 2; c++) {
        var d = buf.getChannelData(c), lp = 0;
        for (var i = pre; i < n; i++) {
          var t = (i - pre) / sr;
          lp += (nextRnd() - lp) * lpK;
          d[i] = lp * Math.exp(-t / decay) * Math.min(1, (n - i) / (sr * 0.02));
        }
      }
      var cv = actx.createConvolver();
      cv.normalize = true;
      cv.buffer = buf;
      return cv;
    } catch (e) { return null; }
  }

  function ensure() {
    if (!actx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        try { actx = new AC({ latencyHint: 'interactive' }); }
        catch (e0) { actx = new AC(); }

        master = actx.createGain();
        master.gain.value = on ? gainValue() : 0;

        var shaper = actx.createWaveShaper();
        var N = 2049, curve = new Float32Array(N);
        for (var i = 0; i < N; i++) {
          var x = (i / (N - 1)) * 2 - 1, ax = Math.abs(x);
          curve[i] = ax < 0.72 ? x : (x < 0 ? -1 : 1) * (0.72 + 0.22 * Math.tanh((ax - 0.72) / 0.22));
        }
        shaper.curve = curve;
        shaper.oversample = '2x';
        master.connect(shaper);
        shaper.connect(actx.destination);
        outNode = shaper;

        bus = actx.createGain();
        bus.gain.value = 1;
        bus.connect(master);
        var room = makeRoomIR(0.08, 0.022, 0.45, 0.002);
        if (room) {
          var send = actx.createGain();
          send.gain.value = 0.055;
          bus.connect(send);
          send.connect(room);
          room.connect(master);
        }

        starBus = actx.createGain();
        starBus.gain.value = 1;
        starBus.connect(master);
        var tail = makeRoomIR(1.35, 0.32, 0.22, 0.022);
        if (tail) {
          var tSend = actx.createGain();
          tSend.gain.value = 0.42;
          starBus.connect(tSend);
          tSend.connect(tail);
          tail.connect(master);
        }
        startLoad();
      } catch (e) {
        actx = null;
        return null;
      }
    }
    if (actx.state === 'suspended') {
      try {
        var p = actx.resume();
        if (p && p.catch) p.catch(function () { });
      } catch (e) { /* 忽略 */ }
    }
    return actx;
  }

  function decodeBuf(ab, cb) {
    var done = false;
    function ok(b) { if (done) return; done = true; cb(b || null); }
    function err() { if (done) return; done = true; cb(null); }
    try {
      var p = actx.decodeAudioData(ab, ok, err);
      if (p && typeof p.then === 'function') p.then(ok, err);
    } catch (e) {
      try { actx.decodeAudioData(ab, ok, err); } catch (e2) { err(); }
    }
  }

  function prepBuffer(buf) {
    if (!buf) return null;
    var ch = buf.getChannelData(0);
    var len = ch.length;
    var win = Math.min(len, Math.floor(buf.sampleRate * 0.25));
    var pk = 0;
    for (var i = 0; i < win; i++) {
      var a = Math.abs(ch[i]);
      if (a > pk) pk = a;
    }
    if (pk <= 1e-5) return { buf: buf, off: 0 };
    var thr = pk * 0.03;
    var idx = 0;
    for (var j = 0; j < win; j++) {
      if (Math.abs(ch[j]) >= thr) { idx = j; break; }
    }
    var off = Math.max(0, idx / buf.sampleRate - 0.0012);
    return { buf: buf, off: off };
  }

  function loadGroup(g) {
    if (bufCache[g]) return;
    bufCache[g] = new Array(FILES[g].length);
    FILES[g].forEach(function (url, idx) {
      fetch(url, { cache: 'force-cache' }).then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.arrayBuffer();
      }).then(function (ab) {
        return new Promise(function (resolve) {
          if (!ensure()) { resolve(null); return; }
          decodeBuf(ab, resolve);
        });
      }).then(function (buf) {
        bufCache[g][idx] = buf ? prepBuffer(buf) : false;
      }).catch(function () {
        bufCache[g][idx] = false;
      });
    });
  }

  function startLoad() {
    if (loadStarted) return;
    loadStarted = true;
    Object.keys(FILES).forEach(loadGroup);
  }

  /* 固定取用 group 的第 idx 个样本（默认 0 号），绝不随机 */
  function fixedEntry(group, idx) {
    var arr = bufCache[group];
    if (!arr) { loadGroup(group); return null; }
    var e = arr[idx || 0];
    return (e && e.buf) ? e : null;
  }

  function triggerAt(when, entry, rate, gain, dest) {
    if (!entry || !entry.buf || !actx) return;
    try {
      var src = actx.createBufferSource();
      src.buffer = entry.buf;
      src.playbackRate.setValueAtTime(rate || 1, when);
      var g = actx.createGain();
      g.gain.setValueAtTime(Math.max(0.0001, gain == null ? 1 : gain), when);
      src.connect(g);
      g.connect(dest || bus);
      src.onended = function () {
        try { src.disconnect(); g.disconnect(); } catch (e) { /* 忽略 */ }
      };
      var playDur = Math.max(0.01, entry.buf.duration - entry.off - 0.002);
      src.start(when, entry.off, playDur);
    } catch (e) { /* 音频设备异常不影响操作 */ }
  }

  /* 每个音色映射固定样本 + 固定参数，每次触发结果完全一致 */
  var MAP = {
    actions:    function (t) { triggerAt(t, fixedEntry('actions', 0), 1, 1.0, bus); },
    ui:         function (t) { triggerAt(t, fixedEntry('ui', 0), 1, 0.85, bus); },
    hand:       function (t) { triggerAt(t, fixedEntry('hand', 0), 1, 0.95, bus); },
    knob:       function (t) { triggerAt(t, fixedEntry('knob', 0), 1, 0.85, bus); },
    slider:     function (t) { triggerAt(t, fixedEntry('slider', 0), 1, 0.85, bus); },
    colorwheel: function (t) { triggerAt(t, fixedEntry('star', 0), 1, 0.8, starBus || bus); },
    layerstrip: function (t) { triggerAt(t, fixedEntry('layerstrip', 0), 1, 0.95, bus); },
    palette:    function (t) { triggerAt(t, fixedEntry('palette', 0), 1, 0.9, bus); },
    brushboard: function (t) { triggerAt(t, fixedEntry('brushboard', 0), 1, 0.95, bus); },
    page:       function (t, p) { triggerAt(t, fixedEntry('page', 0), p ? 0.92 : 1.05, 0.95, bus); },
    drag:       function (t) { triggerAt(t, fixedEntry('drag', 0), 1, 0.9, bus); },
    drop:       function (t) { triggerAt(t, fixedEntry('drop', 0), 1, 1.05, bus); },
    into:       function (t) {
      triggerAt(t, fixedEntry('layerstrip', 0), 1.06, 0.9, bus);
      triggerAt(t + 0.055, fixedEntry('brushboard', 0), 1.16, 0.95, bus);
    },
    outof:      function (t) {
      triggerAt(t, fixedEntry('brushboard', 0), 1.06, 0.95, bus);
      triggerAt(t + 0.055, fixedEntry('layerstrip', 0), 0.86, 0.88, bus);
    },
    del:        function (t) { triggerAt(t, fixedEntry('del', 0), 1, 1.05, bus); },
    toggle:     function (t, p) {
      var isOn = (p == null) ? true : !!p;
      triggerAt(t, fixedEntry(isOn ? 'toggle_on' : 'toggle_off', 0), 1, 0.98, bus);
    },
    connect:    function (t) {
      triggerAt(t, fixedEntry('note_hi', 0), 1, 0.75, starBus || bus);
      triggerAt(t + 0.075, fixedEntry('note_hi', 1), 1, 0.72, starBus || bus);
      triggerAt(t + 0.15, fixedEntry('note_hi', 2), 1, 0.75, starBus || bus);
    },
    lost:       function (t) {
      triggerAt(t, fixedEntry('note_lo', 0), 1, 0.78, starBus || bus);
      triggerAt(t + 0.13, fixedEntry('note_lo', 1), 1, 0.78, starBus || bus);
    },
    error:      function (t) {
      triggerAt(t, fixedEntry('drop', 0), 0.76, 0.95, bus);
      triggerAt(t + 0.105, fixedEntry('drop', 0), 0.71, 0.85, bus);
    }
  };

  /* 只限制「同种声音最短间隔」（防回包双响和连发糊音），不改变音色或音高 */
  var THROTTLE = { knob: 22, slider: 26, ui: 14, actions: 18, palette: 20, layerstrip: 20, brushboard: 24 };
  var last = 0, lastKind = '';

  function play(kind, param, param2) {
    if (!on) return;
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (now - last < 9 && kind === lastKind) return;
    var minGap = THROTTLE[kind] || 0;
    if (minGap && now - (lastTime[kind] || 0) < minGap) return;
    last = now;
    lastKind = kind;
    lastTime[kind] = now;

    var ac = ensure();
    if (!ac) return;
    var fn = MAP[kind] || MAP.ui;
    try { fn(ac.currentTime + 0.001, param, param2); } catch (e) { /* 忽略 */ }
  }

  var STAR = { step: 0.03, gap: 95, dense: 130, level: 0.42 };

  function makeVoice() {
    var ac = ensure();
    if (!ac) return null;
    var lastP = null, lastS = null, lastV = null, lastAt = 0, acc = 0;

    function fire() {
      lastAt = (window.performance && performance.now) ? performance.now() : Date.now();
      var entry = fixedEntry('star', 0);
      if (!entry) return;
      var t = ac.currentTime + 0.002;
      var lv = STAR.level;
      triggerAt(t, entry, 1, lv * 0.78, bus);
      triggerAt(t, entry, 1, lv * 0.35, starBus || bus);
    }

    return {
      set: function (p, s, v) {
        if (!on) return;
        var now = (window.performance && performance.now) ? performance.now() : Date.now();
        p = Math.max(0, Math.min(1, p || 0));
        s = Math.max(0, Math.min(1, s || 0));
        v = Math.max(0, Math.min(1, v || 0));
        if (lastP === null) {
          if (now - lastAt >= STAR.gap) fire();
          lastP = p; lastS = s; lastV = v;
          return;
        }
        acc += Math.max(Math.abs(p - lastP), Math.abs(s - lastS), Math.abs(v - lastV));
        lastP = p; lastS = s; lastV = v;
        if (acc >= STAR.step && now - lastAt >= STAR.gap) {
          acc = 0;
          fire();
        }
      },
      stop: function () { lastP = null; lastS = null; lastV = null; acc = 0; },
      isAlive: function () { return true; }
    };
  }

  var NULL_VOICE = { set: function () {}, stop: function () {}, isAlive: function () { return false; } };
  var voices = {};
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

  try {
    startLoad();
    if (window.addEventListener) {
      var warm = function () { ensure(); startLoad(); };
      window.addEventListener('pointerdown', warm, { once: true, passive: true });
      window.addEventListener('touchstart', warm, { once: true, passive: true });
      window.addEventListener('mousedown', warm, { once: true, passive: true });
    }
  } catch (e) { /* 忽略 */ }

  window.KB = window.KB || {};
  KB.sfx = {
    play: play,
    voice: voice,
    voiceStop: voiceStop,
    unlock: ensure,
    kinds: Object.keys(MAP),
    live: live,
    setLive: function (v) {
      live = !!v;
      try { localStorage.setItem(DRAG_KEY, live ? '1' : '0'); } catch (e) { /* 忽略 */ }
      KB.sfx.live = live;
    },
    _out: function () { return outNode || master; },
    _ctx: function () { return actx; },
    _star: function () { return STAR; },
    _loaded: function () {
      var n = 0, total = 0;
      Object.keys(FILES).forEach(function (g) {
        total += FILES[g].length;
        var arr = bufCache[g] || [];
        for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].buf) n++;
      });
      return { ready: n, total: total };
    },
    isOn: function () { return on; },
    set: function (v) {
      on = !!v;
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) { /* 忽略 */ }
      if (master && actx) {
        try { master.gain.setTargetAtTime(on ? gainValue() : 0, actx.currentTime, 0.015); } catch (e) { /* 忽略 */ }
      }
      if (!on) voiceStopAll();
      else ensure();
    },
    volume: function () { return vol; },
    setVolume: function (v) {
      vol = Math.max(0, Math.min(100, parseInt(v, 10) || 0));
      try { localStorage.setItem(VOL_KEY, String(vol)); } catch (e) { /* 忽略 */ }
      if (master && actx && on) master.gain.value = gainValue();
      else if (vol > 0 && on) ensure();
    }
  };
})();
