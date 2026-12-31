/* 启动与粘合：连接、状态、手势、模块基托盘、模块设置。 */

(function () {
  'use strict';

  var H = KB.H;
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- 外观主题 ----------
     不设 data-theme 就是简洁（CSS 里那套原始值一行都没改）。
     键名带 v2：v1 时代默认是「简洁」，改成默认「拟物」后如果不换键，
     老机器会一直停在旧默认上，看不到新外观。 */
  var TKEY = 'kriboard.theme.v2';
  /* 档位名单。删掉的档（比如「铝」）不在名单里：老机器 localStorage 里还存着它，
     落回默认档，别让整屏掉进一个没有任何样式的状态 */
  var THEMES = [['instr', '拟物'], ['plain', '简洁'], ['glass', '磨砂'], ['liquid', '液态']];
  function curTheme() {
    var t;
    try { t = localStorage.getItem(TKEY) || 'instr'; } catch (e) { return 'instr'; }
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i][0] === t) return t;
    return 'instr';
  }
  function applyTheme(name) {
    var root = document.documentElement;
    if (!name || name === 'plain') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', name);
    try { localStorage.setItem(TKEY, name || 'plain'); } catch (e) { /* 忽略 */ }
  }
  applyTheme(curTheme());

  /* ---------- 主题色相 ----------
     只改 --ac / --acd / --tint 三个变量：
     简洁档靠 --ac 染控件高亮，玻璃档靠 --tint 染背景光晕 */
  var HUEKEY = 'kriboard.hue.v1';
  function curHue() {
    try { return localStorage.getItem(HUEKEY) || 'blue'; } catch (e) { return 'blue'; }
  }
  /* hex → [r,g,b] */
  function hex2rgb(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
  }
  /* 七个预设的主色，只给 JS 算边框色/洗色用（CSS 里那份是权威，这里的值必须一致） */
  var HUES = {
    blue: '#4a9eff', cyan: '#2fd3c5', violet: '#a688f0',
    green: '#5fce7a', orange: '#f0902e', rose: '#f06a90', steel: '#9aa7b2',
  };

  /* 简洁档的模块级染色：边框一圈本色 + 底上一层极淡的洗色。
     只染按钮的 15% 淡染在深色底上几乎看不见——用户原话「调节好像没有一样」。
     预设和自定义都走这里，所以换色时整屏每一块模块都会跟着变。 */
  function accentShades(hex) {
    var root = document.documentElement;
    var p = hex2rgb(hex);
    var rgb = p[0] + ',' + p[1] + ',' + p[2];
    root.style.setProperty('--acline', 'rgba(' + rgb + ',.26)');
    root.style.setProperty('--acwash', 'rgba(' + rgb + ',.09)');
  }

  /* 从主色派生：本色、暗版（选中底）、按钮淡染、背景光晕。
     自定义选色时不用改 CSS，全靠这些内联变量 */
  function applyAccent(hex) {
    var root = document.documentElement;
    var p = hex2rgb(hex);
    root.style.setProperty('--ac', hex);
    root.style.setProperty('--acd',
      'rgba(' + Math.round(p[0] * 0.34) + ',' + Math.round(p[1] * 0.34) + ',' + Math.round(p[2] * 0.34) + ',.90)');
    root.style.setProperty('--actint', 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',.20)');
    root.style.setProperty('--tint', 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',.22)');
    accentShades(hex);
  }
  function clearAccent() {
    var root = document.documentElement;
    ['--ac', '--acd', '--actint', '--tint', '--acline', '--acwash'].forEach(function (k) { root.style.removeProperty(k); });
  }
  function applyHue(name) {
    var root = document.documentElement;
    if (name && name.charAt(0) === '#') {
      root.setAttribute('data-hue', 'custom');
      applyAccent(name);
    } else {
      clearAccent();
      if (!name || name === 'blue') root.removeAttribute('data-hue');
      else root.setAttribute('data-hue', name);
      accentShades(HUES[name] || HUES.blue);
    }
    try { localStorage.setItem(HUEKEY, name || 'blue'); } catch (e) { /* 忽略 */ }
  }
  /* HSL → hex，色相滑条用 */
  function hsl2hex(h, s, l) {
    s /= 100; l /= 100;
    var k = function (n) { return (n + h / 30) % 12; };
    var a = s * Math.min(l, 1 - l);
    var f = function (n) {
      return l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    };
    var to = function (x) { var v = Math.round(255 * x); return ('0' + v.toString(16)).slice(-2); };
    return '#' + to(f(0)) + to(f(8)) + to(f(4));
  }
  /* hex → 色相角度，用来把滑条拨回上次选的颜色 */
  function hex2hue(hex) {
    var q = hex2rgb(hex).map(function (v) { return v / 255; });
    var mx = Math.max(q[0], q[1], q[2]), mn = Math.min(q[0], q[1], q[2]), d = mx - mn;
    if (!d) return 0;
    var h;
    if (mx === q[0]) h = ((q[1] - q[2]) / d) % 6;
    else if (mx === q[1]) h = (q[2] - q[0]) / d + 2;
    else h = (q[0] - q[1]) / d + 4;
    return Math.round((h * 60 + 360) % 360);
  }
  applyHue(curHue());

  /* ---------- 壁纸 ----------
     静态预设是几段渐变，自选图是压缩过的 dataURL（直接进 localStorage：缩到 1440 宽、JPEG .86，一张 200~400KB）。
     动态壁纸是 #wall 上两团慢慢漂移的光晕（纯 CSS transform 动画），给防烧屏用：
     屏幕大部分面积一直在动，再把「面板不透明度」调低，静态高亮区就只剩几排按钮。
     视频壁纸：选一段本地视频存进 IndexedDB（localStorage 装不下），由 #wall 里的 <video> 静音循环播放 */
  var WALLKEY = 'kriboard.wall.v1';
  var WALLS = [
    ['none', '无', 'none'],
    ['dawn', '晨雾', 'linear-gradient(165deg,#1b2735 0%,#243447 42%,#3a4a5c 76%,#6b7180 100%)'],
    ['dusk', '暮山', 'linear-gradient(180deg,#161b2b 0%,#2a2036 46%,#4a2c3a 78%,#6d3b34 100%)'],
    ['moss', '苔原', 'linear-gradient(160deg,#101a17 0%,#1b2f28 44%,#2c4a3c 76%,#3f5e46 100%)'],
    ['ink', '墨', 'radial-gradient(120% 90% at 30% 10%,#232a33 0%,#14181d 52%,#0a0d10 100%)'],
    ['amber', '琥珀', 'linear-gradient(150deg,#241a12 0%,#3d2718 40%,#5e3c1f 72%,#7d5527 100%)'],
    ['slate', '岩', 'linear-gradient(170deg,#2a2f36 0%,#1e2329 46%,#12161a 100%)']
  ];
  /* 动态壁纸三个内置预设：第三项是设置页格子里的静态缩略图（真实效果在 CSS 的 data-wanim 里） */
  var WANIMS = [
    ['aurora', '极光', 'radial-gradient(circle at 26% 28%,rgba(40,210,180,.85),transparent 54%),radial-gradient(circle at 76% 72%,rgba(120,90,230,.8),transparent 56%),linear-gradient(170deg,#07131a,#0b1220)'],
    ['ember', '余烬', 'radial-gradient(circle at 24% 30%,rgba(255,140,54,.8),transparent 55%),radial-gradient(circle at 78% 74%,rgba(214,48,86,.75),transparent 56%),linear-gradient(170deg,#150b08,#1a0f12)'],
    ['tide', '潮汐', 'radial-gradient(circle at 28% 30%,rgba(50,150,255,.8),transparent 55%),radial-gradient(circle at 74% 72%,rgba(70,92,230,.76),transparent 56%),linear-gradient(170deg,#061120,#0a1226)']
  ];
  var WALL_VIDEO_MAX = 80 * 1024 * 1024;   // 视频壁纸上限 80 MB
  function isAnimWall(id) {
    for (var i = 0; i < WANIMS.length; i++) if (WANIMS[i][0] === id) return true;
    return false;
  }
  var wallNow = 'none';
  try { wallNow = localStorage.getItem(WALLKEY) || 'none'; } catch (e) { /* 忽略 */ }
  function curWall() { return wallNow; }
  function wallCss(id) {
    if (!id || id === 'none') return 'none';
    if (id.indexOf('data:') === 0) return 'url("' + id + '")';
    for (var i = 0; i < WALLS.length; i++) if (WALLS[i][0] === id) return WALLS[i][2];
    return 'none';
  }

  /* 视频壁纸存储：IndexedDB 里只存一条 'video'（Blob + 文件名/大小） */
  var wallEl = $('wall'), wallVid = $('wallVid');
  var vidUrl = null;       // 当前视频的 objectURL（切走壁纸时留着，切回来不用重读）
  var vidRec = null;       // { name, size, type }，设置页显示用
  var vidWanted = false;   // 当前壁纸是不是视频
  var vidDbp = null;
  function vidDB() {
    if (vidDbp) return vidDbp;
    vidDbp = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no-indexeddb')); return; }
      var rq = indexedDB.open('kriboard-wall', 1);
      rq.onupgradeneeded = function () {
        var db = rq.result;
        if (db.objectStoreNames && !db.objectStoreNames.contains('media')) db.createObjectStore('media');
      };
      rq.onsuccess = function () { resolve(rq.result); };
      rq.onerror = function () { reject(rq.error || new Error('idb-open')); };
    });
    return vidDbp;
  }
  function vidGet() {
    return vidDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var rq = db.transaction('media', 'readonly').objectStore('media').get('video');
        rq.onsuccess = function () { resolve(rq.result || null); };
        rq.onerror = function () { reject(rq.error); };
      });
    });
  }
  function vidPut(blob, meta) {
    return vidDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('media', 'readwrite');
        tx.objectStore('media').put({ blob: blob, name: meta.name, size: meta.size, type: meta.type, at: Date.now() }, 'video');
        tx.oncomplete = function () { resolve(true); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('idb-abort')); };
      });
    });
  }
  function vidKick() {
    if (!vidWanted || !vidUrl || !wallVid) return;
    try {
      var p = wallVid.play();
      if (p && p.catch) p.catch(function () { /* 自动播放被拦：等第一次碰屏幕再放 */ });
    } catch (e) { /* 忽略 */ }
  }
  function stopWallVideo() {
    vidWanted = false;
    if (wallEl) wallEl.classList.remove('vid');
    if (wallVid) {
      try { wallVid.pause(); } catch (e) { /* 忽略 */ }
      try { wallVid.removeAttribute('src'); wallVid.load(); } catch (e) { /* 忽略 */ }
    }
  }
  function startWallVideo(url) {
    vidWanted = true;
    vidUrl = url;
    if (wallEl) wallEl.classList.add('vid');
    if (wallVid) {
      if (wallVid.getAttribute('src') !== url) wallVid.src = url;
      try { wallVid.currentTime = 0; } catch (e) { /* 忽略 */ }
      vidKick();
    }
  }
  function loadVideoWall() {
    return vidGet().then(function (rec) {
      if (rec && rec.blob) {
        if (vidUrl) { try { URL.revokeObjectURL(vidUrl); } catch (e) { /* 忽略 */ } }
        vidRec = rec;
        vidUrl = URL.createObjectURL(rec.blob);
        return rec;
      }
      return null;
    }).catch(function () { return null; });
  }

  function applyWall(id, noSave) {
    var root = document.documentElement;
    if (!id) id = 'none';
    var anim = isAnimWall(id);
    var isVid = id === 'video';
    wallNow = id;
    if (!anim && !isVid) document.body.style.setProperty('--wall', wallCss(id));
    else document.body.style.setProperty('--wall', 'none');
    if (anim) root.setAttribute('data-wanim', id);
    else root.removeAttribute('data-wanim');
    if (isVid) {
      if (vidUrl) startWallVideo(vidUrl);
      else {
        stopWallVideo();
        vidWanted = true;     // 先记下要视频，等 IndexedDB 读完
        loadVideoWall().then(function (rec) {
          if (wallNow !== 'video') return;
          if (rec) {
            startWallVideo(vidUrl);
            // 设置页已经开着的话（极少见，IndexedDB 读得慢时），把「已存视频壁纸」那行补出来
            var sp = document.getElementById('settingsPage');
            if (sp && sp.classList.contains('on') && renderSettings) renderSettings();
          } else {
            // 没存过视频（或站点数据被清了）：退回无壁纸，别留一块黑屏
            applyWall('none');
            if (!noSave) toast('没找到视频壁纸，已换回无壁纸');
            renderSettings();
          }
        });
      }
    } else stopWallVideo();
    if (id !== 'none') root.setAttribute('data-wall', '1');
    else root.removeAttribute('data-wall');
    if (!noSave) { try { localStorage.setItem(WALLKEY, id); } catch (e) { /* 忽略 */ } }
  }
  if (wallVid) {
    wallVid.addEventListener('error', function () {
      if (vidWanted) toast('视频壁纸放不出来，换一段试试');
    });
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) vidKick();
  });
  // 个别浏览器拦截静音自动播放：第一次碰屏幕时再推一把
  document.addEventListener('pointerdown', function () {
    if (vidWanted && wallVid && wallVid.paused) vidKick();
  }, { passive: true });
  applyWall(wallNow, true);

  function pickWallpaper(file) {
    if (!file) return;
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        var maxW = 1440, w = img.width, h = img.height;
        if (w > maxW) { h = Math.round(h * maxW / w); w = maxW; }
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        var url = cv.toDataURL('image/jpeg', 0.86);
        try {
          localStorage.setItem(WALLKEY, url);
          applyWall(url);
          renderSettings();
          toast('壁纸已换上');
        } catch (e) { toast('这张图太大了，换一张小一点的'); }
      };
      img.onerror = function () { toast('读不出这张图'); };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  function pickWallVideo(file) {
    if (!file) return;
    if (!/^video\//i.test(file.type || '') && !/\.(mp4|webm|m4v|mov|3gp|mkv)$/i.test(file.name || '')) {
      toast('请选一个视频文件');
      return;
    }
    if (file.size > WALL_VIDEO_MAX) { toast('视频超过 80 MB，换一段短一点的'); return; }
    var meta = { name: file.name || '视频', size: file.size, type: file.type || '' };
    toast('正在保存视频壁纸…');
    vidPut(file, meta).then(function () {
      if (vidUrl) { try { URL.revokeObjectURL(vidUrl); } catch (e) { /* 忽略 */ } }
      vidRec = { name: meta.name, size: meta.size, type: meta.type };
      vidUrl = URL.createObjectURL(file);
      applyWall('video');
      renderSettings();
      toast('视频壁纸已换上');
    }).catch(function () {
      // 存不进 IndexedDB（隐私模式 / 老 WebView）：这一次先用上，不写 localStorage，刷新后回到原来的壁纸
      if (vidUrl) { try { URL.revokeObjectURL(vidUrl); } catch (e) { /* 忽略 */ } }
      vidRec = { name: meta.name, size: meta.size, type: meta.type };
      vidUrl = URL.createObjectURL(file);
      applyWall('video', true);
      renderSettings();
      toast('这台设备存不住视频壁纸：这次可用，刷新后需重选');
    });
  }

  /* ---------- 面板不透明度 ----------
     20–100（默认 100 完全不透明）。只调顶栏、模块和编辑托盘；设置页、抽屉、弹层保持不透明。
     逐块设 opacity 而不是套父容器，见 app.css 里的说明（会截断玻璃档的 backdrop 采样）。
     取色器 / 量化拾色器 / 色板这三块里的颜色本体不吃这个值（壁纸底色透上来会带偏判色），
     只淡掉卡片底、描边、读数字——CSS 里按 --uiop / --uiop-p 处理 */
  var UIOPKEY = 'kriboard.uiop.v1';
  var UIOP_MIN = 20, UIOP_MAX = 100;
  function curUiOp() {
    try {
      var v = parseInt(localStorage.getItem(UIOPKEY), 10);
      if (!(v >= UIOP_MIN && v <= UIOP_MAX)) return 100;
      return v;
    } catch (e) { return 100; }
  }
  function applyUiOp(v, save) {
    v = Math.max(UIOP_MIN, Math.min(UIOP_MAX, Math.round(v || 100)));
    var root = document.documentElement;
    root.style.setProperty('--uiop', String(v / 100));
    root.style.setProperty('--uiop-p', v + '%');
    if (v < 100) root.setAttribute('data-uiop', String(v));
    else root.removeAttribute('data-uiop');
    if (save !== false) { try { localStorage.setItem(UIOPKEY, String(v)); } catch (e) { /* 忽略 */ } }
    return v;
  }
  applyUiOp(curUiOp(), false);

  /* ---------- 颜色模块色彩不透明度 ----------
     20–100（默认 100 = 实色）。单独一条滑条，只管取色器 / 量化拾色器 / 色板里的颜色本体
     （色轮画布、色条轨道、已填色的色块）；卡片底、描边、字母、读数字仍归 --uiop 管。
     颜色一直 100% 实色且静止不动也可能烧屏，所以允许调低，但壁纸底色会透上来带偏颜色，
     设置页那条醒目黄字已写明原因和后果。默认 100 时不挂 data-ciop，样式与此前完全一致 */
  var CIOPKEY = 'kriboard.ciop.v1';
  var CIOP_MIN = 20, CIOP_MAX = 100;
  function curColorOp() {
    try {
      var v = parseInt(localStorage.getItem(CIOPKEY), 10);
      if (!(v >= CIOP_MIN && v <= CIOP_MAX)) return 100;
      return v;
    } catch (e) { return 100; }
  }
  function applyColorOp(v, save) {
    v = Math.max(CIOP_MIN, Math.min(CIOP_MAX, Math.round((v || 100) / 5) * 5));
    var root = document.documentElement;
    root.style.setProperty('--ciop', String(v / 100));
    if (v < 100) root.setAttribute('data-ciop', String(v));
    else root.removeAttribute('data-ciop');
    if (save !== false) {
      try {
        if (v >= 100) localStorage.removeItem(CIOPKEY);
        else localStorage.setItem(CIOPKEY, String(v));
      } catch (e) { /* 忽略 */ }
    }
    return v;
  }
  applyColorOp(curColorOp(), false);

  /* ---------- 反馈 ---------- */

  var toastEl = $('toast'), toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    document.body.classList.add('toast-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('on');
      document.body.classList.remove('toast-on');
    }, 1800);
  }

  KB.haptics = true;
  /* Android 上每次 vibrate 都是一次跨进程调用，拧旋钮时每 5% 打一下，
     快速拧一圈能连打二十几次，攒在系统队列里就是一顿顿的。
     这里压到最快 40ms 一次，手感还在，队列不会再堆。 */
  var lastBuzz = 0;
  KB.buzz = function (ms) {
    if (!KB.haptics) return;
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    if (now - lastBuzz < 40) return;
    lastBuzz = now;
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* 忽略 */ }
  };

  /* 触点反馈：通用按钮按下给一下极轻的震动。
     模块内部各交互有自己的 buzz，这里只兜底没单独处理过的按钮。
     挂了 data-nosfx 的按钮不响——它们有自己专属的音（开关、抽屉、删除），
     再叠一层通用咔就变成两声。 */
  document.addEventListener('pointerdown', function (e) {
    if (!e.target || !e.target.closest) return;
    // 第一次触摸就把音频上下文唤醒，否则后面所有音都哑着响不出来
    if (window.KB && KB.sfx) KB.sfx.unlock();
    if (e.target.closest('.mod')) return;
    if (e.target.closest('[data-nosfx]')) return;
    if (e.target.closest('button,.act,.chip,.bbs,.pcw,.tray-item,.themebtn')) {
      KB.buzz(5);
      if (window.KB && KB.sfx) KB.sfx.play('ui');
    }
  }, { passive: true });
  /* ---------- 确认层 ---------- */

  var cfmEl = $('confirm'), cfmMsg = cfmEl.querySelector('.cfm-msg'), cfmCb = null;
  function askConfirm(msg, okText, onOk) {
    cfmMsg.textContent = msg;
    cfmEl.querySelector('.cfm-yes').textContent = okText || '删除';
    cfmEl.classList.add('on');
    cfmCb = onOk;
  }
  cfmEl.querySelector('.cfm-no').addEventListener('click', function () {
    cfmEl.classList.remove('on'); cfmCb = null;
  });
  cfmEl.querySelector('.cfm-yes').addEventListener('click', function () {
    cfmEl.classList.remove('on');
    var cb = cfmCb; cfmCb = null;
    if (KB.sfx) KB.sfx.play('del');   // 确认层基本只用来删东西
    if (cb) cb();
  });
  // 点面板外面也算取消，免得卡在确认层里出不来
  cfmEl.addEventListener('click', function (e) {
    if (e.target === cfmEl) { cfmEl.classList.remove('on'); cfmCb = null; }
  });

  /* ---------- 底部面板 ---------- */

  var sheetEl = $('sheet'), sheetBody = $('sheetBody'), sheetTitle = $('sheetTitle');
  var sheet = {
    open: function (node) {
      sheetBody.innerHTML = '';
      // 面板第一个 h3 是「这是谁的设置」，提到标题栏上去；
      // 留在正文里的 h3 才是分节标题
      var h3 = node.querySelector(':scope > h3');
      sheetTitle.textContent = h3 ? h3.textContent : '';
      if (h3) h3.remove();
      sheetBody.appendChild(node);
      sheetEl.classList.add('on');
    },
    close: function () { sheetEl.classList.remove('on'); },
  };
  sheetEl.querySelector('.sheet-grip').addEventListener('click', function () { sheet.close(); });
  $('sheetDone').addEventListener('click', function () { sheet.close(); });

  /* ---------- 状态 ---------- */

  var state = {
    brush: { size: 24, opacity: 100, flow: 100 },
    params: {},
    range: null,
    color: [200, 60, 50],
    focus: false,
    doc: null,
    active_layer: null,
    picker: null,
    colorsel: null,
    pal: null,
    preset: null,
  };

  var FALLBACK_MODES = {
    normal: '正常', dissolve: '溶解', darken: '变暗', multiply: '正片叠底',
    color_burn: '颜色加深', lighten: '变亮', screen: '滤色', color_dodge: '颜色减淡',
    linear_dodge: '线性减淡', overlay: '叠加', soft_light: '柔光', hard_light: '强光',
    difference: '差值', exclusion: '排除', hue: '色相', saturation: '饱和度',
    color: '颜色', luminosity: '明度', plus: '相加', minus: '相减',
  };

  var link = new KB.Link();
  var layersPanel = null;

  var ctx = {
    link: link,
    layers: [],
    activeLayer: null,
    modes: [],
    editing: false,
    connected: false,
    sheet: sheet,
    toast: toast,
    modeGroups: [],
    modeLabels: {},
    paramDefs: [],
    paramSupported: false,
    modeLabel: function (id) {
      if (!id) return '正常';
      if (ctx.modeLabels[id]) return ctx.modeLabels[id];
      var list = ctx.modes || [];
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].label;
      return FALLBACK_MODES[id] || id;
    },
    saveLayout: function () { board.save(); },
    openLayers: function () {
      if (layersPanel) layersPanel.open();
      link.cmd('layers.get').catch(function () {});
    },
    toggleFocus: function () {
      var next = !state.focus;
      link.send('focus.set', { on: next });
      state.focus = next;
      board.update(state);
      toast(next ? '专注模式：画布铺满' : '已恢复原布局');
    },
    pickAction: function (entry, cb) { pickAction(entry, cb); },
    toast: toast,
    confirm: askConfirm,
    trayHeight: function () { return tray ? tray.offsetHeight : 0; },
    onModuleTap: function (item) { moduleSettings(item); },
    onSlotTap: function (cx, cy) { handleSlotTapForTray(cx, cy); },
    onEditChange: function (on) {
      $('btnEdit').classList.toggle('on', on);
      $('btnEdit').textContent = on ? '完成' : '编辑';
      document.body.classList.toggle('editing', on);
      if (!on) clearTrayPending();
    },
  };

  // 预设索引（含 147 张缩略图，约 290KB）全局一份：笔刷板和目录共用，别各拉各的。
  // 必须定义在 board.load() 之前 —— 模块是在那一步 mount 的。
  var presetCache = null, presetLoading = null;
  KB.loadPresets = function (force) {
    if (!force && presetCache) return Promise.resolve(presetCache);
    if (presetLoading) return presetLoading;
    presetLoading = link.cmd('sys.diag').then(function (r) {
      presetLoading = null;
      var p = r && r.presets;
      if (!p || !p.items) throw new Error('no presets');
      presetCache = p;
      return p;
    }, function (e) {
      presetLoading = null;
      throw e;
    });
    return presetLoading;
  };

  var board = new KB.Board($('grid'), ctx);
  var layoutLoaded = false;
  KB.board = board;   // 调试入口：控制台 / 截图脚本里能直接摆布局
  KB.link = link;     // 同上：直接发指令、看握手状态

  /* 拖放诊断：默认关闭。落点问题（主题样式把 .mod-colorwheel 改成 relative）已经
     从 CSS 和 place() 的內联定位两头堵死，不再自动弹浮层。
     以后再排查同类问题：控制台执行 KB.diag = true，然后拖一次模块即可。 */
  KB.diag = false;
  KB.diagFrames = [];
  function diagShow(extra) {
    var box = document.createElement('div');
    box.className = 'diagbox';
    var head = document.createElement('div');
    head.className = 'diaghead';
    head.textContent = '拖放诊断 · 点任意处关闭';
    box.appendChild(head);
    // 结论行：把「手指在哪、程序以为在哪」直接写成一句人话
    var verdict = document.createElement('div');
    verdict.className = 'diagverdict';
    var last = null, lastUp = null;
    for (var i = 0; i < KB.diagFrames.length; i++) {
      if (KB.diagFrames[i].t === 'move') last = KB.diagFrames[i];
      if (KB.diagFrames[i].t === 'up') lastUp = KB.diagFrames[i];
    }
    var target = lastUp || last;
    if (target) {
      var pt = target.cellPt, ar = target.cellAt;
      var same = pt && ar && pt.x === ar.x && pt.y === ar.y;
      verdict.textContent =
        '手指命中：' + (pt ? pt.x + ',' + pt.y : '面板外') +
        ' ｜ 按坐标算：' + (ar ? ar.x + ',' + ar.y : '—') +
        ' ｜ ' + (same ? '两者一致，落点逻辑没问题' : '两者不一致：坐标换算偏了');
    } else {
      verdict.textContent = '这一趟没有在面板上留下任何命中记录';
    }
    box.appendChild(verdict);
    var pre = document.createElement('pre');
    var lines = [];
    lines.push('屏幕 ' + window.innerWidth + '×' + window.innerHeight +
      ' 视口 ' + Math.round(window.visualViewport.width) + '×' + Math.round(window.visualViewport.height) +
      ' dpr=' + (window.devicePixelRatio || 1));
    lines.push('模式 ' + board.mode + ' 格 ' + board.cols + '×' + board.rows +
      ' cell=' + board.cell + ' step=' + board._step());
    var rr = board.root.getBoundingClientRect();
    lines.push('网格 l=' + Math.round(rr.left) + ' t=' + Math.round(rr.top) +
      ' w=' + Math.round(rr.width) + ' h=' + Math.round(rr.height));
    lines.push('—');
    for (var j = 0; j < KB.diagFrames.length; j++) {
      var f = KB.diagFrames[j];
      lines.push(f.t + ' raw(' + f.cx + ',' + f.cy + ') 命中=' +
        (f.cellPt ? f.cellPt.x + ',' + f.cellPt.y : 'null') +
        ' 算术=' + (f.cellAt ? f.cellAt.x + ',' + f.cellAt.y : 'null') +
        ' 尺寸=' + f.fit[0] + '×' + f.fit[1]);
    }
    if (extra) { lines.push('—'); lines.push(extra); }
    pre.textContent = lines.join('\n');
    box.appendChild(pre);
    box.addEventListener('pointerdown', function () {
      box.parentNode && box.parentNode.removeChild(box);
      KB.diag = false;
      KB.diagFrames = [];
    });
    document.body.appendChild(box);
  }
  /* 版本号胶囊只显示版本，不再挂长按开诊断的手势：用户会误触，
     一按下去就弹一整屏浮层挡住面板。 */

  /* 外壳与 APP 方向联动：
     APP 新版通过 KBNative.setOrientation 让原生层按四态自动转屏；
     网页端（以及没带方向接口的旧版 APP）转不动时，外壳把 iframe 整体 CSS 旋转 90° 兜底。
     用户在提示条点「旋转画面」，或者在设置页选顺/逆时针，外壳都会立刻执行并记住。 */
  var ROTATE_KEY = 'kriboard.rotatetip.v1';
  var MANUAL_ROT_KEY = 'kriboard.manualrot.v1';
  var IN_SHELL = !!(window.parent && window.parent !== window);
  function nativeOrientOk() {
    return !!(window.KBNative && typeof window.KBNative.setOrientation === 'function');
  }
  function orientMismatch(mode) {
    var m = KB.MODES[mode] || KB.MODES.phoneP;
    var vw = window.innerWidth, vh = window.innerHeight;
    return m.orient === 'landscape' ? (vh > vw) : (vh < vw);
  }
  var manualRot = 'none';
  var manualRotActive = false;
  try {
    var mr = localStorage.getItem(MANUAL_ROT_KEY);
    if (mr === 'cw' || mr === 'ccw') manualRot = mr;
  } catch (e) { /* 忽略 */ }
  function setManualRot(v) {
    manualRot = (v === 'cw' || v === 'ccw') ? v : 'none';
    if (!IN_SHELL) return;
    try {
      window.parent.postMessage({ kriboard: true, type: 'manualrot', value: manualRot }, '*');
    } catch (e) { /* 忽略 */ }
    paintRotRow();
  }
  function rotRowVisible() {
    return IN_SHELL && (manualRot !== 'none' || orientMismatch(board.mode));
  }
  function paintRotRow() {
    var box = $('rotWrap');
    if (box) box.classList.toggle('off', !rotRowVisible());
    var opts = document.querySelectorAll('.rotopt');
    for (var i = 0; i < opts.length; i++) {
      var k = opts[i].dataset.rot;
      var on = manualRotActive ? (k === manualRot) : (k === 'none');
      opts[i].classList.toggle('on', on);
    }
  }
  function notifyNative(mode) {
    var m = KB.MODES[mode] || KB.MODES.phoneP;
    // 页面在 index.html 的 iframe 里：两个通道都报一次（iframe 内能拿到 KBNative 就直接调，
    // 拿不到就由外层页面代调），Web 端没有 KBNative 时两边都是空操作。
    if (window.KBNative && typeof window.KBNative.setOrientation === 'function') {
      try { window.KBNative.setOrientation(mode); } catch (e) { /* 忽略 */ }
    }
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ kriboard: true, type: 'state', mode: mode, orient: m.orient }, '*');
      }
    } catch (e) { /* 独立打开 app.html 时没有父页面，忽略 */ }
  }
  function syncRotateHint(mode) {
    var tip = $('rotateTip'), txt = $('rotateTipText');
    if (!tip) return;
    var m = KB.MODES[mode] || KB.MODES.phoneP;
    var mismatch = orientMismatch(mode);
    if (txt) txt.textContent = m.orient === 'landscape' ? '横屏面板 · 把设备横过来用' : '竖屏面板 · 把设备竖起来用';
    var go = $('rotateTipGo');
    if (go) go.hidden = !IN_SHELL;
    document.body.classList.toggle('rot-mismatch', mismatch);
    paintRotRow();
  }
  function onStateChrome(mode) {
    notifyNative(mode);
    syncRotateHint(mode);
  }
  onStateChrome(board.mode);
  try {
    new MutationObserver(function () { onStateChrome(board.mode); }).observe(document.body, {
      attributes: true, attributeFilter: ['data-mode'],
    });
  } catch (e) { /* 忽略 */ }
  window.addEventListener('resize', function () { syncRotateHint(board.mode); });
  window.addEventListener('orientationchange', function () {
    setTimeout(function () { syncRotateHint(board.mode); }, 60);
  });

  /* 外壳把 iframe 整体转好之后会回报 rot：active 表示这次是不是真的转了（而不是设备本来方向就对）。 */
  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (!d || d.kriboard !== true || d.type !== 'rot') return;
    manualRot = (d.value === 'cw' || d.value === 'ccw') ? d.value : 'none';
    manualRotActive = !!d.active;
    paintRotRow();
    syncRotateHint(board.mode);
    setTimeout(function () { syncRotateHint(board.mode); }, 80);
  });

  /* 方向不对时的轻提示：点「旋转画面」直接让外壳转 90°，点 × 后记住不再提醒。 */
  (function () {
    var tip = $('rotateTip'), x = $('rotateTipClose'), go = $('rotateTipGo');
    if (!tip) return;
    try {
      if (localStorage.getItem(ROTATE_KEY) === 'off') tip.classList.add('off');
    } catch (e) { /* 忽略 */ }
    if (go) go.addEventListener('click', function () {
      if (!IN_SHELL) return;
      setManualRot(manualRot === 'ccw' ? 'ccw' : 'cw');
    });
    if (x) x.addEventListener('click', function () {
      tip.classList.add('off');
      try { localStorage.setItem(ROTATE_KEY, 'off'); } catch (e) { /* 忽略 */ }
    });
  })();

  /* ---------- 首次进入：设备 + 方向 ---------- */
  // 老用户已经有布局，直接按旧状态进来，不弹这一页；第一次装的人先选设备和方向。
  // 首启关键：先别 load，否则会在选之前把默认布局装进来，
  // 选另一个状态时就会变成「把现有模块重排进去」，而不是用它自己的预设。
  var firstRun = !KB.hasDeviceMode() && !KB.hasStoredLayout();
  var gateEl = $('modeGate');
  gateEl.hidden = !firstRun;
  var gateDevice = 'phone';

  function enterState(mode, opts) {
    var m = KB.MODES[mode];
    if (!m) return false;
    KB.setDeviceMode(mode);
    var ok = board.setMode(mode);
    if (KB.rebuildTray) KB.rebuildTray();
    if (!board.layout) layoutLoaded = board.load();   // 清单已经到了的话，这里直接按状态取默认
    document.body.dataset.mode = mode;
    if (!opts || !opts.quiet) toast('已选「' + m.name + ' · ' + m.orientName + '」');
    return ok;
  }
  function renderGateDirs() {
    var box = $('mgDirs');
    if (!box) return;
    box.innerHTML = '';
    gateEl.querySelectorAll('.mg-opt').forEach(function (b) {
      b.classList.toggle('on', b.dataset.device === gateDevice);
    });
    var dev = KB.DEVICES && KB.DEVICES[gateDevice];
    if (!dev) return;
    dev.states.forEach(function (k) {
      var m = KB.MODES[k];
      if (!m) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mg-dir';
      b.dataset.mode = k;
      b.dataset.orient = m.orient;
      var ico = document.createElement('span');
      ico.className = 'mg-dir-ico';
      b.appendChild(ico);
      var txt = document.createElement('span');
      txt.className = 'mg-dir-txt';
      var nm = document.createElement('span');
      nm.className = 'mg-dir-name';
      nm.textContent = m.orientName;
      var mt = document.createElement('span');
      mt.className = 'mg-dir-meta';
      mt.textContent = m.cols + ' × ' + m.rows;
      txt.appendChild(nm);
      txt.appendChild(mt);
      b.appendChild(txt);
      box.appendChild(b);
    });
  }

  if (firstRun) renderGateDirs();
  else layoutLoaded = board.load();   // 清单多来自后端，这一下多半是空转，真正的首次载入在 welcome 里
  gateEl.addEventListener('click', function (e) {
    var db = e.target.closest ? e.target.closest('.mg-opt[data-device]') : null;
    if (db) {
      gateDevice = db.dataset.device === 'tablet' ? 'tablet' : 'phone';
      renderGateDirs();
      if (KB.sfx) KB.sfx.play('page', 0);
      return;
    }
    var ob = e.target.closest ? e.target.closest('.mg-dir[data-mode]') : null;
    if (!ob) return;
    var mode = ob.dataset.mode;
    if (!KB.MODES[mode]) return;
    enterState(mode);
    gateEl.hidden = true;
    if (KB.sfx) KB.sfx.play('page', 0);
  });

  // 混合模式直接从 Krita 的下拉框导出来（modes.json），132 个、14 个分组。
  ctx.pickModes = function () {
    if (ctx.modeGroups.length) return ctx.modeGroups;
    var flat = (ctx.modes && ctx.modes.length)
      ? ctx.modes.slice()
      : Object.keys(FALLBACK_MODES).map(function (id) {
          return { id: id, label: FALLBACK_MODES[id] };
        });
    return [{ name: '常用', items: flat }];
  };

  function loadModes() {
    return fetch('modes.json', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var groups = (data && data.groups) || [];
        ctx.modeGroups = groups;
        groups.forEach(function (g) {
          g.items.forEach(function (m) { ctx.modeLabels[m.id] = m.label; });
        });
      })
      .catch(function () { /* 保持内置表 */ });
  }

  layersPanel = new KB.LayersPanel({
    drawer: $('drawer'),
    scrim: $('scrim'),
    list: $('layerList'),
    closeBtn: $('btnDrawerClose'),
    modeBtn: $('modeBtn'),
    opBar: $('opBar'),
    opFill: $('opFill'),
    opText: $('opText'),
    footer: $('layerFooter'),
    multiBtn: $('btnMulti'),
    selInfo: $('selInfo'),
    multiBar: $('multiBar'),
  }, ctx);

  // 一份图层数据喂给所有图层控件：抽屉一个，平板布局里可能还挂着一块常驻的
  // 图层板（模块 type=layerpanel）。谁在编辑态、谁正在拖，各自内部会挡住绘制。
  KB.layerMirrors = KB.layerMirrors || [];
  KB.layersPanel = layersPanel;
  KB.layersLast = null;

  function eachLayers(fn) {
    if (layersPanel) { try { fn(layersPanel); } catch (e) {} }
    var m = KB.layerMirrors || [];
    for (var i = 0; i < m.length; i++) { try { fn(m[i]); } catch (e) {} }
  }
  function setLayerData(msg) {
    KB.layersLast = msg;
    eachLayers(function (p) { p.setData(msg); });
  }

  // 笔刷预设目录：只在编辑态点笔刷板的格子时打开，从左边滑入，和图层相对
  var presetsPanel = new KB.PresetsPanel({
    drawer: $('presetDrawer'),
    scrim: $('scrim'),
    title: $('presetTitle'),
    tags: $('presetTags'),
    grid: $('presetGrid'),
    del: $('btnPresetClear'),
    close: $('btnPresetClose'),
    refresh: $('btnPresetRefresh'),
  }, ctx);
  ctx.closeLayers = function () { if (layersPanel) layersPanel.close(); };
  ctx.pickPreset = function (index, current, cb, title) { presetsPanel.openPick(index, current, cb, title); };

  /* ---------- 模块基托盘：编辑态从下面拖模块上来 ---------- */

  var tray = document.createElement('div');
  tray.className = 'tray';

  var trayTip = document.createElement('div');
  trayTip.className = 'tray-tip';
  trayTip.innerHTML = '<span>点选后点空格放下</span><i>·</i><span>长按拖到指定格</span>';
  tray.appendChild(trayTip);

  var trayList = document.createElement('div');
  trayList.className = 'tray-list';

  tray.appendChild(trayList);
  document.getElementById('app').appendChild(tray);

  // 恢复默认 / 完成 挪到顶栏了：托盘只留一行模块，高度从 112px 降到 66px，
  // 编辑态 board 的可用高度几乎不掉，格子只小 4%（99→95），肉眼基本看不出「被拉远」。
  $('btnReset').addEventListener('click', function () {
    board.reset();
    toast('已恢复标准布局');
  });

  /* ---------- 设置页：模块组预设（按状态分开存） ---------- */

  /* 预设属于状态，不属于账号：手机竖屏、手机横屏、平板横屏、平板竖屏四套东西
     尺寸和布局都不同，所以分四个桶存。v2 的 phone/tablet 迁到 phoneP/tabletL；
     v1 是老的单列表，读到时按 cols/rows 推断归属搬过来。 */
  var PKEY = 'kriboard.presets.v3';
  var PKEY_V2 = 'kriboard.presets.v2';
  var PKEY_OLD = 'kriboard.presets.v1';

  function inferPresetMode(p) {
    if (!p) return 'phoneP';
    if (KB.MODES[p.mode]) return p.mode;
    if (p.mode === 'phone') return 'phoneP';
    if (p.mode === 'tablet') return 'tabletL';
    // 老版本存预设时 cols/rows 一律写 4×8，靠不住；先看模块实际占到的列
    var maxX = 0;
    (Array.isArray(p.items) ? p.items : []).forEach(function (it) {
      if (!it) return;
      maxX = Math.max(maxX, (Number(it.x) || 0) + (Number(it.w) || 1));
    });
    if (maxX > 4) return 'tabletL';
    var cols = Number(p && p.cols) || 0;
    var rows = Number(p && p.rows) || 0;
    if (cols === 12 && rows === 7) return 'tabletL';
    return 'phoneP';
  }

  function blankPresetStore() {
    return { phoneP: [], phoneL: [], tabletL: [], tabletP: [] };
  }

  function storePresetStore(store) {
    try { localStorage.setItem(PKEY, JSON.stringify(store)); } catch (e) { /* 忽略 */ }
  }

  function cleanPresetBucket(arr, key) {
    return (Array.isArray(arr) ? arr : []).filter(function (p) {
      return p && p.id && Array.isArray(p.items);
    }).map(function (p) {
      p.mode = key;
      return p;
    });
  }

  function loadPresetStore() {
    var raw = null;
    try { raw = JSON.parse(localStorage.getItem(PKEY) || 'null'); } catch (e) { raw = null; }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      var store = blankPresetStore();
      KB.MODE_ORDER.forEach(function (k) { store[k] = cleanPresetBucket(raw[k], k); });
      return store;
    }
    // v2 的双桶：phone → phoneP，tablet → tabletL
    var v2 = null;
    try { v2 = JSON.parse(localStorage.getItem(PKEY_V2) || 'null'); } catch (e) { v2 = null; }
    if (v2 && typeof v2 === 'object' && !Array.isArray(v2)) {
      var s2 = blankPresetStore();
      s2.phoneP = cleanPresetBucket(v2.phone, 'phoneP');
      s2.tabletL = cleanPresetBucket(v2.tablet, 'tabletL');
      storePresetStore(s2);
      return s2;
    }
    // 首次升级：把 v1 的单列表按网格尺寸分到桶里
    var old = null;
    try { old = JSON.parse(localStorage.getItem(PKEY_OLD) || 'null'); } catch (e) { old = null; }
    var fresh = blankPresetStore();
    if (Array.isArray(old)) {
      old.forEach(function (p) {
        if (!p || !p.id || !Array.isArray(p.items)) return;
        var k = inferPresetMode(p);
        p.mode = k;
        p.cols = (KB.MODES[k] && KB.MODES[k].cols) || p.cols;
        p.rows = (KB.MODES[k] && KB.MODES[k].rows) || p.rows;
        fresh[k].push(p);
      });
    }
    storePresetStore(fresh);
    return fresh;
  }

  function presetsFor(mode) {
    var store = loadPresetStore();
    return store[mode] || [];
  }

  function storePresetsFor(mode, list) {
    var store = loadPresetStore();
    store[mode] = list || [];
    storePresetStore(store);
  }

  function cloneItems(items) {
    return JSON.parse(JSON.stringify(items || []));
  }

  /* 设备布局是「机器 + 横竖屏」的复合设定：
     在设置里改了机器卡片、还没选方向时，不允许直接关掉设置页；
     要么把方向选完（切到那套状态），要么把机器卡片点回当前设备。 */
  var setPickedDevice = null;
  var dirNeedTimer = 0;
  function currentDeviceKey() {
    var cur = KB.MODES[board.mode] || KB.MODES.phoneP;
    return cur.device;
  }
  function layoutPickIncomplete() {
    return !!(setPickedDevice && setPickedDevice !== currentDeviceKey());
  }
  function flashDirNeed() {
    var el = $('dirNeed');
    if (!el) return;
    try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) {
      try { el.scrollIntoView(); } catch (e2) { /* 忽略 */ }
    }
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
    clearTimeout(dirNeedTimer);
    dirNeedTimer = setTimeout(function () { el.classList.remove('pulse'); }, 900);
  }

  function openSettings() {
    setPickedDevice = currentDeviceKey();
    renderSettings();
    $('settingsPage').classList.add('on');
    if (KB.sfx) KB.sfx.play('page', 0);
  }
  function closeSettings() {
    if (layoutPickIncomplete()) {
      var dev = KB.DEVICES[setPickedDevice];
      toast('还差一步：给「' + (dev ? dev.name : '设备') + '」选横屏还是竖屏');
      flashDirNeed();
      return false;
    }
    $('settingsPage').classList.remove('on');
    setPickedDevice = null;
    if (KB.sfx) KB.sfx.play('page', 1);
    return true;
  }

  function applyPreset(p) {
    // 预设只认自己那套网格：跨设备的一律不落地，免得 4×8 的东西糊到 12×7 上
    if (p && p.mode && p.mode !== board.mode) return;
    // 旧版本留下的模块类型可能已经下线，丢掉再上盘，免得 render 撞空
    var items = cloneItems(p.items).filter(function (it) {
      return it && it.type && KB.REGISTRY[it.type];
    });
    board.layout.items = items;
    // 同设备但尺寸变过（比如手改过存档），按当前网格重排一次
    if (p.cols && (p.cols !== board.cols || p.rows !== board.rows)) board.refit(items);
    board.render();
    board.save();
    var closed = closeSettings();
    if (closed) toast('已应用「' + p.name + '」');
  }

  // 「开发者推荐-套件面板」四态一键铺好：四个方向各写各的核准布局，互不覆盖；当前方向立刻生效。
  function applySuiteAllModes() {
    var all = KB.SUITE_LAYOUTS;
    if (!all) return;
    var ms = board._store() || {};
    var ts = Date.now();
    ['phoneP', 'phoneL', 'tabletL', 'tabletP'].forEach(function (k) {
      var d = all[k];
      if (d) ms[k] = { v: 4, cols: d.cols, rows: d.rows, items: cloneItems(d.items), at: ts };
    });
    board._writeStore(ms);
    board.layout = JSON.parse(JSON.stringify(ms[board.mode] || { v: 4, cols: board.cols, rows: board.rows, items: [] }));
    board.render();
    board.save();
    var closed = closeSettings();
    if (closed) toast('已铺好四种方向的「开发者推荐-套件面板」，当前方向已生效');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () {
        return fallbackCopy(text);
      });
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
      var ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }

  function saveCurrentPreset() {
    var mode = board.mode;
    var m = KB.MODES[mode] || { cols: 4, rows: 8, name: '手机', orientName: '竖屏' };
    var list = presetsFor(mode);
    var used = {};
    list.forEach(function (p) { used[p.name] = 1; });
    var n = 1;
    while (used['预设 ' + n]) n++;
    list.push({
      id: 'p' + Date.now().toString(36),
      name: '预设 ' + n,
      mode: mode,
      cols: m.cols,
      rows: m.rows,
      items: cloneItems(board.layout && board.layout.items),
      at: Date.now(),
    });
    storePresetsFor(mode, list);
    renderSettings();
    toast('已保存「预设 ' + n + '」· ' + m.name + m.orientName + '专用');
  }

  function switchState(k) {
    var m = KB.MODES[k];
    if (!m || board.mode === k) return;
    var go = function () {
      KB.setDeviceMode(k);
      var ok = board.setMode(k);
      if (KB.rebuildTray) KB.rebuildTray();   // 托盘跟着状态换：手机不给图层面板
      if (!board.layout) layoutLoaded = board.load();
      renderSettings();
      closeSettings();
      if (ok) toast('已切到「' + m.name + ' · ' + m.orientName + '」布局');
    };
    if (board.hasModeLayout(k)) go();
    else askConfirm('「' + m.name + ' · ' + m.orientName + '」还没有布局，切过去会按 ' + m.cols + ' × ' + m.rows +
      ' 重新排一套。当前这套会保留。', '切换', go);
  }

  function renderSettings() {
    var body = $('setBody');
    body.innerHTML = '';

    /* 设备布局：先选手机/平板，选中设备后在下面选竖屏/横屏。
       四种状态各存一套布局，切换不会覆盖对方。 */
    var secMode = H('div', 'setsec');
    secMode.appendChild(H('div', 'sh', '设备布局'));
    secMode.appendChild(H('div', 'setlead', '机器和横竖屏是同一项设定：两个都选定，才算确定布局。'));
    var curState = KB.MODES[board.mode] || KB.MODES.phoneP;
    if (!setPickedDevice || !KB.DEVICES[setPickedDevice]) setPickedDevice = curState.device;
    var pickedDevice = setPickedDevice;
    var cardEls = {};
    var mrow = H('div', 'moderow');
    var dirrow = H('div', 'dirrow');
    var needEl = H('div', 'dirneed', '');
    needEl.id = 'dirNeed';
    needEl.setAttribute('role', 'status');
    function paintDeviceLayout() {
      Object.keys(cardEls).forEach(function (dk) {
        cardEls[dk].classList.toggle('on', dk === pickedDevice);
      });
      dirrow.innerHTML = '';
      var dev = KB.DEVICES[pickedDevice];
      if (!dev) return;
      dev.states.forEach(function (k) {
        var m = KB.MODES[k];
        var b = H('button', 'diropt' + (board.mode === k ? ' on' : ''), '');
        b.appendChild(H('span', 'di-name', m.orientName));
        b.appendChild(H('span', 'di-meta', m.cols + ' × ' + m.rows));
        b.addEventListener('click', function () {
          if (board.mode === k) return;
          switchState(k);
        });
        dirrow.appendChild(b);
      });
      var needPick = currentDeviceKey() !== pickedDevice;
      needEl.classList.toggle('on', needPick);
      needEl.textContent = needPick
        ? '还差一步：给「' + dev.name + '」选横屏还是竖屏（点上面两个方向之一完成设定）'
        : '';
      var closeBtn = $('btnSetClose');
      if (closeBtn) {
        closeBtn.classList.toggle('pending', needPick);
        closeBtn.title = needPick ? '还差一步：先选横屏还是竖屏' : '';
      }
    }
    Object.keys(KB.DEVICES).forEach(function (dk) {
      var dev = KB.DEVICES[dk];
      var b = H('button', 'modeopt', '');
      b.appendChild(H('span', 'mo-name', dev.name));
      var metas = dev.states.map(function (k) {
        var mm = KB.MODES[k];
        return mm.orientName + ' ' + mm.cols + '×' + mm.rows;
      });
      b.appendChild(H('span', 'mo-meta', metas.join(' · ')));
      // 先选设备：只切换下方要显示哪一组方向，不马上离开设置页
      b.addEventListener('click', function () {
        if (pickedDevice === dk) return;
        pickedDevice = dk;
        setPickedDevice = dk;
        paintDeviceLayout();
        if (currentDeviceKey() === dk) {
          needEl.classList.remove('pulse');
          if (toastEl.classList.contains('on') && toastEl.textContent.indexOf('还差一步') === 0) {
            clearTimeout(toastTimer);
            toastEl.classList.remove('on');
            document.body.classList.remove('toast-on');
          }
        }
        if (KB.sfx) KB.sfx.play('page', 0);
      });
      cardEls[dk] = b;
      mrow.appendChild(b);
    });
    secMode.appendChild(mrow);
    secMode.appendChild(dirrow);
    secMode.appendChild(needEl);
    paintDeviceLayout();
    if (IN_SHELL) {
      var rotBox = H('div', 'rotwrap');
      rotBox.id = 'rotWrap';
      rotBox.appendChild(H('div', 'rot-title', '画面旋转'));
      var rotRow = H('div', 'rotrow');
      [['none', '跟随设备'], ['cw', '顺时针 90°'], ['ccw', '逆时针 90°']].forEach(function (o) {
        var rb = H('button', 'rotopt', o[1]);
        rb.type = 'button';
        rb.dataset.rot = o[0];
        rb.addEventListener('click', function () { setManualRot(o[0]); });
        rotRow.appendChild(rb);
      });
      rotBox.appendChild(rotRow);
      rotBox.appendChild(H('div', 'rot-hint', '只在画面方向和面板对不上时生效；转完想还原就选「跟随设备」。'));
      secMode.appendChild(rotBox);
    }
    var secTip = '手机分竖屏 4×8 / 横屏 8×4，平板分横屏 12×7 / 竖屏 7×12。' +
      '四种状态各存一套布局，来回切不会互相覆盖。';
    secTip += nativeOrientOk()
      ? 'APP 会按所选状态自动转屏。'
      : (IN_SHELL
        ? '网页端或设备转不动时，用上面或提示条里的「旋转画面」手动转 90°。'
        : '网页端从主地址打开后，转不动可以用「旋转画面」手动转 90°。');
    secMode.appendChild(H('div', 'setempty', secTip));
    body.appendChild(secMode);
    paintRotRow();

    var sec = H('div', 'setsec');
    var curMode = KB.MODES[board.mode] || { name: '手机', orientName: '竖屏', cols: 4, rows: 8 };
    sec.appendChild(H('div', 'sh', '模块组预设 · ' + curMode.name + curMode.orientName + ' ' + curMode.cols + '×' + curMode.rows));
    var list = presetsFor(board.mode);
    // 「开发者推荐」（旧版）与新增的「开发者推荐-套件面板」都写在代码里，跟着版本走、删不掉。
    // 旧的「开发者推荐」和「恢复标准布局」一个字没动，新版套件是额外新增的一份。
    var devDefault = (KB.DEFAULT_LAYOUTS && KB.DEFAULT_LAYOUTS[board.mode]) || KB.DEFAULT_LAYOUT;
    var devPreset = {
      id: '__dev', name: '开发者推荐', builtin: true, mode: board.mode,
      cols: (devDefault && devDefault.cols) || board.cols,
      rows: (devDefault && devDefault.rows) || board.rows,
      items: (devDefault && devDefault.items) || [],
    };
    var suiteDef = (KB.SUITE_LAYOUTS && KB.SUITE_LAYOUTS[board.mode]) || null;
    var suitePreset = {
      id: '__dev_suite', name: '开发者推荐-套件面板', builtin: true, mode: board.mode,
      cols: (suiteDef && suiteDef.cols) || board.cols,
      rows: (suiteDef && suiteDef.rows) || board.rows,
      items: (suiteDef && suiteDef.items) || [],
    };
    var builtinPresets = [devPreset];
    if (suiteDef) builtinPresets.push(suitePreset);
    builtinPresets.concat(list).forEach(function (p) {
      var row = H('div', 'pre');
      var wrap = H('div', 'pw');
      wrap.appendChild(H('div', 'pname', p.name));
      wrap.appendChild(H('div', 'pmeta',
        ((p.items || []).filter(function (it) { return it && it.type; }).length) + ' 个模块 · ' +
        (p.cols || 4) + '×' + (p.rows || 8)));
      row.appendChild(wrap);

      var use = H('button', 'chip', '应用');
      use.addEventListener('click', function () { applyPreset(p); });
      row.appendChild(use);

      if (p.id === '__dev_suite') {
        var useAll = H('button', 'chip', '四态全设');
        useAll.title = '一次把四种方向（手机竖/横、平板横/竖）全部设成套件面板布局';
        useAll.addEventListener('click', function () { applySuiteAllModes(); });
        row.appendChild(useAll);
      }

      if (!p.builtin) {
        var del = H('button', 'chip', '删除');
        del.addEventListener('click', function () {
          askConfirm('删除「' + p.name + '」？', '删除', function () {
            storePresetsFor(board.mode, presetsFor(board.mode).filter(function (x) { return x.id !== p.id; }));
            renderSettings();
            toast('已删除「' + p.name + '」');
          });
        });
        row.appendChild(del);
      }
      sec.appendChild(row);
    });
    if (!list.length) {
      sec.appendChild(H('div', 'setempty',
        '这个状态还没有自己的预设。手机竖屏、手机横屏、平板横屏、平板竖屏各存一份，互不出现。'));
    } else {
      sec.appendChild(H('div', 'setempty',
        '只显示「' + curMode.name + ' · ' + curMode.orientName + '」的预设；其它状态的预设不会出现在这里。'));
    }
    if (suiteDef) {
      sec.appendChild(H('div', 'setempty',
        '「开发者推荐-套件面板」（0.1.0 新 · 尚未发布到 GitHub Releases）以五合一与工具箱+选项为核心。' +
        '点「应用」只铺当前这个方向；点「四态全设」一次把手机竖屏、手机横屏、平板横屏、平板竖屏四套全铺好。'));
    }

    var save = H('button', 'setbtn pri', '保存当前布局为预设');
    save.addEventListener('click', saveCurrentPreset);
    sec.appendChild(save);
    body.appendChild(sec);

    var sec2 = H('div', 'setsec');
    sec2.appendChild(H('div', 'sh', '布局'));
    var reset = H('button', 'setbtn', '恢复标准布局');
    reset.addEventListener('click', function () {
      var m = KB.MODES[board.mode];
      askConfirm('把当前这套恢复成「' + m.name + ' · ' + m.orientName + '」的标准布局？其它状态不动。', '恢复', function () {
        board.reset();
        if (closeSettings()) toast('已恢复标准布局');
      });
    });
    sec2.appendChild(reset);
    sec2.appendChild(H('div', 'setempty', '只重置当前状态这一套；四种状态的存档互相独立。'));
    body.appendChild(sec2);

    /* 网页版：全屏。顶栏那个图标按钮才是主入口，这里留一份同样的开关，
       顺带把 iOS 的「添加到主屏幕」讲清楚——那句话在设置里比在 toast 里有用。 */
    var secD = H('div', 'setsec');
    secD.appendChild(H('div', 'sh', '网页版'));
    var fsBtn = H('button', 'setbtn pri', '');
    function paintFs() {
      if (KB.fs.standalone()) fsBtn.textContent = '已在主屏幕模式（无地址栏）';
      else if (KB.fs.on()) fsBtn.textContent = '退出全屏';
      else if (KB.fs.api()) fsBtn.textContent = '进入全屏';
      else fsBtn.textContent = '全屏：需加到主屏幕';
    }
    paintFs();
    fsBtn.addEventListener('click', function () {
      KB.fs.toggle();
      setTimeout(paintFs, 500);
    });
    secD.appendChild(fsBtn);
    secD.appendChild(H('div', 'setempty',
      '顶栏那个四角箭头的按钮就是全屏。iPhone / iPad 的 Safari 不允许网页自己全屏：' +
      '点底部分享按钮 →「添加到主屏幕」，以后从桌面图标打开就是全屏、没有地址栏，和装了个 App 一样。' +
      'Android 与桌面浏览器点了直接生效。'));
    body.appendChild(secD);

    var sec3 = H('div', 'setsec');
    sec3.appendChild(H('div', 'sh', '外观'));
    var trow = H('div', 'themerow');
    THEMES.forEach(function (t) {
      var b = H('button', 'themebtn' + (curTheme() === t[0] ? ' on' : ''), '');
      b.dataset.t = t[0];
      b.appendChild(document.createElement('i'));
      b.appendChild(document.createTextNode(t[1]));
      b.addEventListener('click', function () { applyTheme(t[0]); renderSettings(); });
      trow.appendChild(b);
    });
    sec3.appendChild(trow);
    sec3.appendChild(H('div', 'setempty', '只换材质，布局和按钮位置都不变。选完立刻生效，不用重连。'));
    body.appendChild(sec3);

    // 性能：模糊类材质是所有绘制里最贵的一档，弱 GPU 上直接换成硬边
    var secP = H('div', 'setsec');
    secP.appendChild(H('div', 'sh', '性能'));
    var prow = H('div', 'rowbtns three');
    [['auto', '自动'], ['eco', '省电'], ['full', '完整']].forEach(function (x) {
      var b = H('button', (KB.perf && KB.perf.mode === x[0]) ? 'on' : '', x[1]);
      b.addEventListener('click', function () {
        if (KB.perf) KB.perf.set(x[0]);
        renderSettings();
      });
      prow.appendChild(b);
    });
    secP.appendChild(prow);
    var pnote = '自动：手指按下时采两秒帧率，持续掉帧才临时换成省电外观，跑顺了自动切回来。';
    if (KB.perf && KB.perf.mode === 'eco') pnote = '省电：关掉所有模糊、光晕和外投影，只在弱 GPU 上才看得出区别。';
    else if (KB.perf && KB.perf.mode === 'full') pnote = '完整：始终保留全部材质，掉帧也不自动简化。';
    else if (KB.perf && KB.perf.eco) pnote = '自动：当前已经切到省电外观（这台机器没能跑满帧），画面会轻一些。';
    secP.appendChild(H('div', 'setempty', pnote));
    body.appendChild(secP);

    var sec4 = H('div', 'setsec');
    sec4.appendChild(H('div', 'sh', '主题色'));
    var hrow = H('div', 'huerow');
    [['blue', '蓝'], ['cyan', '青'], ['violet', '紫'], ['green', '绿'], ['orange', '橙'], ['rose', '玫'], ['steel', '钢']].forEach(function (x) {
      var b = H('button', 'huedot' + (curHue() === x[0] ? ' on' : ''), '');
      b.dataset.h = x[0];
      b.title = x[1];
      b.addEventListener('click', function () { applyHue(x[0]); renderSettings(); });
      hrow.appendChild(b);
    });
    var ih = curHue();
    var isCustom = ih.charAt(0) === '#';
    // 预设也是颜色，滑条要拨到它对应的色相、标签显示它的 hex
    var PRESET_HEX = { blue: '#3daee9', cyan: '#2fd3c5', violet: '#a688f0',
                       green: '#5fce7a', orange: '#f0902e', rose: '#f06a90', steel: '#9aa7b2' };
    var shownHex = isCustom ? ih : (PRESET_HEX[ih] || '#3daee9');

    var pick = H('div', 'huepick');
    var selft = H('button', 'hueself' + (isCustom ? ' on' : ''), '');
    if (isCustom) {
      var sw = document.createElement('i');
      sw.style.background = ih;
      selft.appendChild(sw);
    }
    selft.appendChild(document.createTextNode('自定义'));
    selft.addEventListener('click', function () { pick.classList.toggle('on'); });
    hrow.appendChild(selft);
    sec4.appendChild(hrow);

    var rng = document.createElement('input');
    rng.type = 'range'; rng.min = '0'; rng.max = '360';
    rng.className = 'huerange';
    rng.value = String(hex2hue(shownHex));
    var lab = H('div', 'huelab', shownHex.toUpperCase());
    rng.addEventListener('input', function () {
      var hex = hsl2hex(parseInt(rng.value, 10), 68, 60);
      lab.textContent = hex.toUpperCase();
      applyAccent(hex);        // 拖动时实时预览，不写存储
      // 一旦开始拖，预设色点就不该再亮着
      Array.prototype.forEach.call(document.querySelectorAll('.huedot.on'), function (d) {
        d.classList.remove('on');
      });
      selft.classList.add('on');
    });
    rng.addEventListener('change', function () {
      applyHue(hsl2hex(parseInt(rng.value, 10), 68, 60));
      renderSettings();
      toast('主题色已定');
    });
    pick.appendChild(rng);
    pick.appendChild(lab);
    sec4.appendChild(pick);
    sec4.appendChild(H('div', 'setempty', '按钮高亮、旋钮的弧线和指针、选中的图层行，都跟着这个色走。'));
    body.appendChild(sec4);

    var sec5 = H('div', 'setsec');
    sec5.appendChild(H('div', 'sh', '壁纸'));
    var wrow = H('div', 'wallrow');
    WALLS.forEach(function (w) {
      var b = H('button', 'wallbtn' + (curWall() === w[0] ? ' on' : ''), '');
      b.dataset.w = w[0];
      var i = b.appendChild(document.createElement('i'));
      i.style.background = w[0] === 'none' ? 'linear-gradient(160deg,#2b2f33,#232629)' : w[2];
      b.appendChild(document.createTextNode(w[1]));
      b.addEventListener('click', function () { applyWall(w[0]); renderSettings(); });
      wrow.appendChild(b);
    });
    sec5.appendChild(wrow);
    var fi = document.createElement('input');
    fi.type = 'file'; fi.accept = 'image/*';
    // display:none 的 input 在 WebView 里根本弹不出选择器，只能藏到屏幕外
    fi.style.cssText = 'position:absolute;left:-9999px;top:0;width:1px;height:1px;opacity:0';
    fi.addEventListener('change', function () {
      if (fi.files && fi.files[0]) pickWallpaper(fi.files[0]);
      fi.value = '';
    });
    sec5.appendChild(fi);
    // 第八格：自己挑一张。七个预设 + 一格自定义 = 4×2 排满，
    // 之前「从相册选一张图」是下面一整条按钮，网格就永远缺一格
    var own = curWall().indexOf('data:') === 0;
    var upl = H('button', 'wallbtn' + (own ? ' on own' : ''), '');
    var ui = upl.appendChild(document.createElement('i'));
    ui.className = 'plus';
    if (own) ui.style.backgroundImage = 'url("' + curWall() + '")';
    upl.appendChild(document.createTextNode(own ? '自选' : '自定义'));
    upl.addEventListener('click', function () { fi.click(); });
    wrow.appendChild(upl);

    // 动态壁纸：三张内置（两团光晕慢慢漂移）+ 一格选本地视频。
    // 防烧屏：屏幕大部分面积一直在动，静态高亮只剩面板上那几排按钮
    sec5.appendChild(H('div', 'wallsub', '动态壁纸 · 防烧屏'));
    var arow = H('div', 'wallrow');
    WANIMS.forEach(function (wa) {
      var b = H('button', 'wallbtn' + (curWall() === wa[0] ? ' on' : ''), '');
      b.dataset.w = wa[0];
      var i = b.appendChild(document.createElement('i'));
      i.style.background = wa[2];
      b.appendChild(document.createTextNode(wa[1]));
      b.addEventListener('click', function () { applyWall(wa[0]); renderSettings(); });
      arow.appendChild(b);
    });
    var vi = document.createElement('input');
    vi.type = 'file'; vi.accept = 'video/*';
    vi.style.cssText = 'position:absolute;left:-9999px;top:0;width:1px;height:1px;opacity:0';
    vi.addEventListener('change', function () {
      var f = vi.files && vi.files[0];
      if (f) {
        // 有些安卓机（ColorOS 等）会把 video/* 的请求也交给相册的图片选择器，
        // 选回来的只能是图片——这时别只说一句「请选视频」，直接指路到下面的文件选择
        if (/^image\//i.test(f.type || '') || /\.(jpe?g|png|gif|webp|bmp|heic|heif)$/i.test(f.name || '')) {
          toast('弹出来的是图片选择器，选不到视频：点下面「改用文件选择器选视频」');
        } else {
          pickWallVideo(f);
        }
      }
      vi.value = '';
    });
    sec5.appendChild(vi);
    // 兜底的一路：不写 accept 的 file input。浏览器 / 部分定制系统只要 input 带了 accept
    // 就只把相册图片列出来，去掉 accept 会弹系统文件管理（文档界面），能直接翻到 mp4 等视频文件。
    // APP 里 v71 起的 onShowFileChooser 把「没写 accept」当成任意文件，同样打开文档界面
    var vi2 = document.createElement('input');
    vi2.type = 'file';
    vi2.style.cssText = 'position:absolute;left:-9999px;top:0;width:1px;height:1px;opacity:0';
    vi2.addEventListener('change', function () {
      if (vi2.files && vi2.files[0]) pickWallVideo(vi2.files[0]);
      vi2.value = '';
    });
    sec5.appendChild(vi2);
    var vbtn = H('button', 'wallbtn vidbtn' + (curWall() === 'video' ? ' on' : '') + (vidRec ? ' own' : ''), '');
    var vdi = vbtn.appendChild(document.createElement('i'));
    vdi.className = 'play';
    vbtn.appendChild(document.createTextNode('视频'));
    // 视频壁纸要靠新版 APP 的 onShowFileChooser 弹视频选择器；
    // v71 之前的 APP 在 ColorOS 这类系统上会落到只列图片的相册选择器（v69 及更早直接写死 image/*），
    // 这里先拦住并说明原因
    var avcVid = appVerCode();
    var needNewApk = !!(window.KBNative) && avcVid > 0 && avcVid < 71;
    if (needNewApk) {
      vbtn.addEventListener('click', function () {
        toast('视频壁纸要新版 APK（现在是 v' + avcVid + '）：装上新的 kriboard-beta3.apk（v71）后才能选设备里的视频');
      });
    } else {
      vbtn.addEventListener('click', function () { vi.click(); });
    }
    arow.appendChild(vbtn);
    sec5.appendChild(arow);
    if (needNewApk) {
      var vw = H('div', 'setempty', '当前 APP 还是 v' + avcVid + '：旧版在部分系统上只会弹出相册的图片选择器。要选设备里的视频，请先安装新版 kriboard-beta3.apk（v71）。');
      vw.style.color = 'var(--warn)';
      sec5.appendChild(vw);
    } else {
      var vfb = H('button', 'wallfb', '视频格只列图片 / 选不到视频？改用文件选择器选视频');
      vfb.addEventListener('click', function () { vi2.click(); });
      sec5.appendChild(vfb);
    }
    sec5.appendChild(H('div', 'setempty', (avcVid > 0 ? '当前运行环境：APP ' + appVerLabel() + ' · v' + avcVid : '当前运行环境：浏览器（没有 APP 外壳）') + '。'));

    sec5.appendChild(H('div', 'setempty', '壁纸铺在最底层，玻璃档透过来的就是它。动态壁纸与「面板不透明度」一起用，屏幕上的静态亮块最少，最不容易烧屏。'));
    if (vidRec) {
      var vmb = vidRec.size >= 1048576 ? (vidRec.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(vidRec.size / 1024)) + ' KB';
      sec5.appendChild(H('div', 'setempty', '已存视频壁纸：' + (vidRec.name || '视频') + ' · ' + vmb + '，静音循环播放；再选一个会替换它。'));
    }
    body.appendChild(sec5);

    /* 面板不透明度：拖动中 input 实时生效（能直接看到效果），松手 change 才落盘 */
    var secO = H('div', 'setsec');
    secO.appendChild(H('div', 'sh', '面板不透明度'));
    var opRow = H('div', 'volrow');
    var opNow = curUiOp();
    var opLab = H('div', 'vollab', '不透明度 ' + opNow + '%');
    var opR = document.createElement('input');
    opR.type = 'range';
    opR.className = 'volrange';
    opR.min = String(UIOP_MIN); opR.max = String(UIOP_MAX); opR.step = '5';
    opR.value = String(opNow);
    opR.addEventListener('input', function () {
      var vv = applyUiOp(parseInt(opR.value, 10) || 100, false);
      opLab.textContent = '不透明度 ' + vv + '%';
    });
    opR.addEventListener('change', function () {
      var vv = parseInt(opR.value, 10) || 100;
      applyUiOp(vv, true);
      opLab.textContent = '不透明度 ' + vv + '%';
      toast(vv >= 100 ? '面板不透明度：100%（完全不透明）' : '面板不透明度：' + vv + '%');
    });
    opRow.appendChild(opLab);
    opRow.appendChild(opR);
    secO.appendChild(opRow);
    secO.appendChild(H('div', 'setempty', '只把顶栏、模块和编辑托盘变淡，壁纸从它们里面透出来；设置页、抽屉与弹层保持不透明，保证看得清。取色器、量化拾色器、色板这三块里的颜色不吃这个值，免得壁纸底色把颜色带偏（要淡颜色去下一节单独调）；它们只剩卡片底、描边和读数字跟着变淡。'));
    secO.appendChild(H('div', 'setempty', '防烧屏用法：选一张动态壁纸或视频壁纸，再把这里拉到 70%–80%。动态壁纸配玻璃材质时模糊每帧都要重算，卡的话换「简洁」或「拟物」材质。'));
    body.appendChild(secO);

    /* 颜色模块色彩不透明度：独立一条滑条，只管三块颜色模块里的颜色本体。
       默认 100；降下去能减少大块静止鲜艳颜色的烧屏风险，但会透出壁纸、把颜色带偏，
       所以下面必须跟着醒目黄字写明原因和后果 */
    var secC = H('div', 'setsec');
    secC.appendChild(H('div', 'sh', '颜色模块色彩不透明度'));
    var coRow = H('div', 'volrow');
    var coNow = curColorOp();
    var coLab = H('div', 'vollab', '色彩 ' + coNow + '%');
    var coR = document.createElement('input');
    coR.type = 'range';
    coR.className = 'volrange';
    coR.min = String(CIOP_MIN); coR.max = String(CIOP_MAX); coR.step = '5';
    coR.value = String(coNow);
    coR.addEventListener('input', function () {
      var vv = applyColorOp(parseInt(coR.value, 10) || 100, false);
      coLab.textContent = '色彩 ' + vv + '%';
    });
    coR.addEventListener('change', function () {
      var vv = parseInt(coR.value, 10) || 100;
      applyColorOp(vv, true);
      coLab.textContent = '色彩 ' + vv + '%';
      toast(vv >= 100 ? '色彩不透明度：100%（颜色实色，最准）' : '色彩不透明度：' + vv + '%（颜色会透出壁纸，取色可能偏色）');
    });
    coRow.appendChild(coLab);
    coRow.appendChild(coR);
    secC.appendChild(coRow);
    secC.appendChild(H('div', 'ciopwarn', '⚠ 颜色保持 100% 最准。调低会让壁纸底色透进颜色里，取色会偏；只是担心大块颜色静止烧屏时，再往下调。'));
    secC.appendChild(H('div', 'setempty', '只管取色器、量化拾色器、色板里的颜色本身（色轮、色条、已上色的色块）；卡片底、描边、字母与读数仍跟上一节「面板不透明度」走。'));
    body.appendChild(secC);

    var sec6 = H('div', 'setsec');
    sec6.appendChild(H('div', 'sh', '反馈'));
    var sfxBtn = H('button', 'setbtn', '音效：' + (KB.sfx && KB.sfx.isOn() ? '开' : '关'));

    var volRow = H('div', 'volrow');
    var volLab = H('div', 'vollab', '音量 ' + (KB.sfx ? KB.sfx.volume() : 85) + '%');
    var vol = document.createElement('input');
    vol.type = 'range';
    vol.className = 'volrange';
    vol.min = '0'; vol.max = '100'; vol.step = '5';
    vol.value = String(KB.sfx ? KB.sfx.volume() : 85);
    vol.addEventListener('input', function () {
      var v = parseInt(vol.value, 10) || 0;
      if (KB.sfx) KB.sfx.setVolume(v);
      volLab.textContent = '音量 ' + v + '%';
    });
    vol.addEventListener('change', function () {
      if (KB.sfx) KB.sfx.play('ui');
    });
    volRow.appendChild(volLab);
    volRow.appendChild(vol);
    if (!(KB.sfx && KB.sfx.isOn())) volRow.style.display = 'none';

    sfxBtn.addEventListener('click', function () {
      var v = !(KB.sfx && KB.sfx.isOn());
      if (KB.sfx) KB.sfx.set(v);
      sfxBtn.textContent = '音效：' + (v ? '开' : '关');
      volRow.style.display = v ? '' : 'none';
      if (v && KB.sfx) KB.sfx.play('ui');
      toast(v ? '音效已开' : '音效已关');
    });
    sec6.appendChild(sfxBtn);
    sec6.appendChild(volRow);

    // 拖动音效：兼容层 / 蓝牙耳机这类高延迟环境下，连续音会明显慢半拍
    var dragSfxBtn = H('button', 'setbtn',
      '拖动音效：' + ((KB.sfx && KB.sfx.live) ? '连续' : '抬手响'));
    dragSfxBtn.addEventListener('click', function () {
      var v = !(KB.sfx && KB.sfx.live);
      if (KB.sfx) KB.sfx.setLive(v);
      dragSfxBtn.textContent = '拖动音效：' + (v ? '连续' : '抬手响');
      if (v && KB.sfx) KB.sfx.play('knob', 0.6);
      toast(v ? '拖动音效：连续' : '拖动音效：抬手响一次');
    });
    sec6.appendChild(dragSfxBtn);
    sec6.appendChild(H('div', 'setempty',
      '每种控件一套机械声：键帽按下有厚度，旋钮和滑块的声音跟着数值走，' +
      '图层进组、出组、删除、连上电脑各有各的声。'));
    sec6.appendChild(H('div', 'setempty',
      '「拖动音效」默认连续：拖滑块、拧旋钮都跟着手指一直响。' +
      '如果声音明显慢半拍（安卓兼容层、蓝牙耳机、系统音频缓冲偏大的机器），' +
      '切成「抬手响」，延迟就落在动作结束之后，不会再像拖不准。'));
    body.appendChild(sec6);

    var sec7 = H('div', 'setsec');
    sec7.appendChild(H('div', 'sh', '连接'));
    var dc = H('button', 'setbtn', '断开连接');
    dc.addEventListener('click', function () {
      askConfirm('断开后回到连接页，可以换 Wi-Fi、USB 或蓝牙。', '断开', function () {
        if (window.KBNative && KBNative.openSetup) {
          try { KBNative.openSetup(); return; } catch (e) { /* 降级到刷新 */ }
        }
        location.reload();
      });
    });
    sec7.appendChild(dc);
    sec7.appendChild(H('div', 'setempty', '断开只是离开当前地址，电脑上的 Krita 不受影响。'));
    // 延迟留在「连接」这一节；版本号挪到下面独立的「版本与更新」
    sec7.appendChild(H('div', 'setmeta', '延迟 ' + (($('rtt') && $('rtt').textContent) || '—')));
    body.appendChild(sec7);

    /* 版本与更新：现在装的是哪版、最新版本是什么、有没有更新公告。
       检查结果由后端推送（update 消息）；点「检查更新」会立刻让后端再查一次。 */
    var secU = H('div', 'setsec');
    secU.appendChild(H('div', 'sh', '版本与更新'));
    var vrows = H('div', 'verrows');
    vrows.appendChild(verRow('插件', ctx.plugin || '—'));
    vrows.appendChild(verRow('构建', ($('ver') && $('ver').textContent) || '—'));
    var avc = appVerCode();
    if (avc) vrows.appendChild(verRow('APP', appVerLabel() + ' · v' + avc));
    secU.appendChild(vrows);

    if (!updInfo || updInfo.pending) {
      secU.appendChild(H('div', 'setempty', '正在检查更新…'));
    } else if (!updInfo.ok) {
      secU.appendChild(H('div', 'setempty', '这次没查到更新信息（网络不通）。稍后再点「检查更新」，不影响面板使用。'));
    } else if (updInfo.hasUpdate) {
      var ignNow = isUpdIgnored(updInfo);
      var ucard = H('div', 'updcard ' + (updInfo.kind || 'regular'));
      var utop = H('div', 'updcard-top');
      utop.appendChild(H('span', 'upd-kind ' + (updInfo.kind || 'regular'), kindLabel(updInfo)));
      utop.appendChild(H('b', 'updcard-ver', 'v' + updInfo.latest + (ignNow ? '（已忽略）' : '')));
      ucard.appendChild(utop);
      if (updInfo.summary) ucard.appendChild(H('div', 'updcard-sum', updInfo.summary));
      ucard.appendChild(H('div', 'updcard-note',
        ignNow
          ? '已忽略 v' + updInfo.latest + ' 的自动提醒：重新打开面板不会再弹；等更新的版本发布时会再次提醒，到时也能再忽略。'
          : '当前插件 ' + (updInfo.current || ctx.plugin || '—') + ' 不是最新，电脑端插件与安卓 APP 要一起升级。'));
      secU.appendChild(ucard);
      var urow = H('div', 'rowbtns two');
      var seeBtn = H('button', 'setbtn pri', '查看更新提醒');
      seeBtn.addEventListener('click', function () { showUpd(true); });
      urow.appendChild(seeBtn);
      var ignBtn = H('button', 'setbtn', ignNow ? '取消忽略' : '忽略本次更新');
      ignBtn.addEventListener('click', function () {
        setUpdIgnored(ignNow ? '' : updInfo.latest);
        toast(ignNow ? '已取消忽略；若此版本仍未安装，重开会再提醒' : '已忽略本次更新；下个更新版本发布时会再提醒');
      });
      urow.appendChild(ignBtn);
      secU.appendChild(urow);
    } else {
      secU.appendChild(H('div', 'setempty',
        '已是最新版本（v' + updInfo.latest + '）' +
        (updInfo.checked ? ' · ' + fmtStamp(updInfo.checked) + ' 检查' : '') + '。'));
    }
    var chkBtn = H('button', 'setbtn', updChecking ? '正在检查…' : '检查更新');
    chkBtn.addEventListener('click', function () {
      if (updChecking) return;
      updChecking = true;
      renderSettings();
      link.cmd('update.check', {}, 5000).then(function (ret) {
        if (!ret || !ret.started) {
          updChecking = false;
          toast('这个版本没开更新检查');
          if ($('settingsPage').classList.contains('on')) renderSettings();
        }
      }).catch(function () {
        updChecking = false;
        toast('检查更新失败');
        if ($('settingsPage').classList.contains('on')) renderSettings();
      });
    });
    secU.appendChild(chkBtn);
    body.appendChild(secU);

    /* 官网网址：写在设置里，清清楚楚可复制、可一键打开 */
    var secSite = H('div', 'setsec');
    secSite.appendChild(H('div', 'sh', '官网'));
    var siteBox = H('div', 'siteurlbox');
    siteBox.appendChild(H('div', 'siteurltxt', 'https://zmkk-rwithb.github.io/Kriboard/'));
    secSite.appendChild(siteBox);
    var srow = H('div', 'rowbtns two');
    var cpBtn = H('button', 'setbtn', '复制网址');
    cpBtn.type = 'button';
    cpBtn.addEventListener('click', function () {
      copyText('https://zmkk-rwithb.github.io/Kriboard/').then(function (ok) {
        toast(ok ? '已复制官网网址' : '浏览器拦了自动复制，长按上面那串网址就能复制');
      });
    });
    srow.appendChild(cpBtn);
    var openA = H('a', 'setbtn site-open pri', '打开官网 ↗');
    openA.href = 'https://zmkk-rwithb.github.io/Kriboard/';
    openA.target = '_blank';
    openA.rel = 'noopener';
    srow.appendChild(openA);
    secSite.appendChild(srow);
    secSite.appendChild(H('div', 'setempty',
      '官网里有安装与升级教程、更新公告，以及用户手册与开发者文档。「打开官网」在新标签页打开。'));
    body.appendChild(secSite);
  }

  /* ---------- 全屏 ----------
     按钮放顶栏，不放在设置里：网页版用户第一眼就得看到。
     Android / 桌面浏览器直接申请全屏；iPhone / iPad 的 Safari 没有这个权限，
     点它就给「添加到主屏幕」的指路——那是 iOS 上唯一没有地址栏的形态。 */
  var btnFull = $('btnFull');
  function isStandalone() {
    if (window.navigator.standalone === true) return true;
    try {
      return !!(window.matchMedia && (window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches));
    } catch (e) { return false; }
  }
  function fsApi() {
    var d = document.documentElement;
    return d.requestFullscreen || d.webkitRequestFullscreen || null;
  }
  function fsOn() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }
  function paintFull() {
    if (!btnFull) return;
    btnFull.classList.toggle('on', fsOn());
    btnFull.title = isStandalone() ? '已在主屏幕模式'
      : (fsApi() ? (fsOn() ? '退出全屏' : '进入全屏') : '全屏（需加到主屏幕）');
  }
  var fsHinted = false;
  function toggleFull() {
    if (isStandalone()) { toast('已经在主屏幕模式，没有地址栏'); return; }
    var fn = fsApi();
    if (!fn) {
      // iOS：第一次点给完整路径，之后简短提示，别每次弹一长串
      toast(fsHinted ? '用「添加到主屏幕」才有全屏' : 'Safari：底部「分享」→「添加到主屏幕」');
      fsHinted = true;
      return;
    }
    try {
      if (fsOn()) {
        var ex = document.exitFullscreen || document.webkitExitFullscreen;
        if (ex) ex.call(document);
      } else {
        var p = fn.call(document.documentElement);
        if (p && p.catch) p.catch(function () { toast('这个浏览器不允许网页全屏'); });
      }
    } catch (e) { toast('这个浏览器不允许网页全屏'); }
    setTimeout(paintFull, 400);
  }
  KB.fs = { standalone: isStandalone, api: fsApi, on: fsOn, toggle: toggleFull, paint: paintFull };
  if (btnFull) btnFull.addEventListener('click', toggleFull);
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (t) {
    document.addEventListener(t, paintFull);
  });
  paintFull();

  $('btnSet').addEventListener('click', openSettings);
  $('btnSetClose').addEventListener('click', closeSettings);

// 托盘只放「模块大类」，一屏五个，不用滚动。
  // 编辑面板升级（0.1.0）：每张卡片直接画出这个模块真实的长相（canvas 缩略图），
  // 不再是「名称 + 规格数」的纯文字按钮；点一下选规格（可视化规格卡片），
  // 长按 280ms 拾起后才能拖——快速点按不会误触发拖动。
  // 托盘内容完全跟着后端下发的注册表走。连上之前是空的，
  // welcome 到了重建一次——所以这里必须是可重入的
  // 图层面板最小规格 2×5，手机 4×8 一共才 32 格，塞进去等于把调色区挤没，手机两种方向都不给。
  function trayVisible(type) {
    var m = KB.MODES[board.mode];
    if (type === 'layerpanel' && m && m.device === 'phone') return false;
    return true;
  }

  /* ---------- 预览画布登记：托盘 / 规格面板里的 canvas 随尺寸、主题自动重画 ---------- */
  var _pvRaf = 0;
  function paintStored(cv) {
    KB.paintPreview(cv, cv.dataset.type, +cv.dataset.gw, +cv.dataset.gh);
  }
  function paintPreview(cv, type, gw, gh) {
    cv.dataset.pv = '1'; cv.dataset.type = type; cv.dataset.gw = gw; cv.dataset.gh = gh;
    paintStored(cv);
  }
  function repaintPreviews() {
    _pvRaf = 0;
    var list = document.querySelectorAll('canvas[data-pv]');
    for (var i = 0; i < list.length; i++) {
      var cv = list[i];
      if (cv.isConnected && cv.clientWidth > 0 && cv.clientHeight > 0) paintStored(cv);
    }
  }
  function queueRepaint() {
    if (_pvRaf) return;
    _pvRaf = requestAnimationFrame(repaintPreviews);
  }
  window.addEventListener('resize', queueRepaint);
  var _pvRO = null;
  if (window.ResizeObserver) {
    _pvRO = new ResizeObserver(function (ents) {
      for (var i = 0; i < ents.length; i++) {
        var cv = ents[i].target;
        if (cv.dataset.pv && cv.clientWidth > 0 && cv.clientHeight > 0) paintStored(cv);
      }
    });
  }
  KB.watchPreviewCanvas = function (cv) { if (_pvRO) _pvRO.observe(cv); };
  // 换主题 / 换主色时，预览里的发光弧、高亮描边也跟着换色
  try {
    new MutationObserver(queueRepaint).observe(document.documentElement, {
      attributes: true, attributeFilter: ['data-theme', 'data-hue'],
    });
  } catch (e) {}

  function buildTray(emptyMsg) {
    trayList.innerHTML = '';
    var types = Object.keys(KB.REGISTRY).filter(trayVisible);
    if (!types.length) {
      trayList.appendChild(H('div', 'tray-wait', emptyMsg || '等待后端下发模块…'));
      return;
    }
    // 工具箱+选项是高频套件，提到第 2 位：横屏首屏第 2 张卡、竖屏第一排第 2 格必见，绝不再掉到托盘末尾
    var tIdx = types.indexOf('toolkit');
    if (tIdx > 1) { types.splice(tIdx, 1); types.splice(1, 0, 'toolkit'); }
    types.forEach(function (type) {
      var def = KB.REGISTRY[type];
      var base = def.defaultSize || (def.sizes && def.sizes[0]) || [1, 1];
      addTrayItem(type, base[0], base[1], def.label, def);
    });
    // 竖屏 6 列矩阵：若只差 1~2 格就能凑满整行，用操作提示小格补齐，消除「最后一行孤零零一张卡」
    if (board.mode === 'phoneP') {
      var rem = types.length % 6;
      var lack = rem === 0 ? 0 : (6 - rem);
      if (lack > 0 && lack <= 2) {
        for (var k = 0; k < lack; k++) {
          var note = H('div', 'tray-note');
          if (k === 0) {
            note.appendChild(H('b', null, '点卡再点格'));
            note.appendChild(H('span', null, '点哪格放哪'));
          } else {
            note.appendChild(H('b', null, '长按拖动'));
            note.appendChild(H('span', null, '拖到指定格'));
          }
          note.addEventListener('click', function () {
            toast('两种摆法任选：① 点卡片选好规格，再点面板上的「+」空位；② 长按卡片蓄力拖到目标格');
          });
          trayList.appendChild(note);
        }
      }
    }
    queueRepaint();
  }
  buildTray();
  KB.rebuildTray = buildTray;

  // 托盘滚动后浏览器可能补发一次合成 click，吞掉它免得误响一声或误触按钮
  var _swallowClick = false, _swallowTimer = 0;
  document.addEventListener('click', function (ev) {
    if (!_swallowClick) return;
    _swallowClick = false;
    if (_swallowTimer) { clearTimeout(_swallowTimer); _swallowTimer = 0; }
    if (ev.cancelable) ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);

  /* 「点选规格 → 用户亲手点面板空格」的待放置状态：
     铁律不变——绝不程序自动找空位乱塞！位置要么来自你亲手点的那个空格，要么来自长按拖到的那一格。 */
  var trayPendingDrop = null;

  function clearTrayPending() {
    trayPendingDrop = null;
    var armed = trayList.querySelectorAll('.tray-item.armed');
    for (var i = 0; i < armed.length; i++) armed[i].classList.remove('armed');
  }

  function armTrayPending(type, w, h, el) {
    clearTrayPending();
    trayPendingDrop = { type: type, w: w, h: h, el: el };
    el.classList.add('armed');
    var fullLabel = KB.REGISTRY[type] ? KB.REGISTRY[type].label : type;
    toast('已选「' + fullLabel + '」' + w + '×' + h + '：点面板上一个「+」空位放下，或长按这张卡拖过去');
  }

  // 用户在托盘选好了模块和规格，接着亲手点了面板上的 (cx, cy) 这个空格：就落在这个格子的左上角
  function handleSlotTapForTray(cx, cy) {
    if (!trayPendingDrop) {
      toast('先在下面点一张模块卡选好规格，再点这个空格放下；也可以长按卡片直接拖过来');
      return;
    }
    var p = trayPendingDrop;
    var fullLabel = KB.REGISTRY[p.type] ? KB.REGISTRY[p.type].label : p.type;
    var reason = '';
    if (cx + p.w > board.cols || cy + p.h > board.rows) {
      reason = '从这里往右/往下摆会超出 ' + board.cols + '×' + board.rows + ' 面板边界';
    } else if (!board.canPlace(cx, cy, p.w, p.h, null)) {
      var occ = board.whoAt(cx, cy) || board.whoAt(cx + p.w - 1, cy + p.h - 1);
      reason = occ ? ('会盖到「' + board.labelOf(occ) + '」，这一块位置不够') : '右下方格子已被其它模块占着，位置不够';
    }
    if (reason) {
      toast('放不下 ' + p.w + '×' + p.h + '：' + reason + '（再点另一个空位，或点取消/再点一次卡片取消）');
      if (KB.buzz) KB.buzz(8);
      if (KB.sfx) { try { KB.sfx.play('error'); } catch (e) {} }
      return;
    }
    var it = board.dropAt(p.type, cx, cy, p.w, p.h);
    clearTrayPending();
    if (it) {
      var modEl = board.root.querySelector('.mod[data-id="' + it.id + '"]');
      if (modEl) {
        modEl.classList.add('just-landed');
        window.setTimeout(function () { modEl.classList.remove('just-landed'); }, 560);
      }
      toast('已放上「' + fullLabel + '」：第 ' + (it.x + 1) + ' 列第 ' + (it.y + 1) + ' 行 · ' + it.w + '×' + it.h);
      if (KB.buzz) KB.buzz(14);
      if (KB.sfx) { try { KB.sfx.play('drop'); } catch (e) {} }
    }
  }

  function addTrayItem(type, w, h, label, def) {
    var traySizes = def.sizesFor ? board._sizesOf(def, null) : (def.sizes || []);
    var multi = !def.free && traySizes.length > 1;
    var item = H('div', 'tray-item');
    item.dataset.type = type;
    item.dataset.multi = multi ? '1' : '0';
    var tv = H('div', 'tv');
    var cv = document.createElement('canvas');
    tv.appendChild(cv);
    item.appendChild(tv);
    var meta = H('div', 'tmeta');
    // 托盘窄格里显示「工具箱」三字短名（完整名「工具箱+选项」在规格弹窗与提示里保留）
    meta.appendChild(H('span', 'tn', type === 'toolkit' ? '工具箱' : label));
    var desc = multi ? traySizes.length + ' 种规格' : (def.free ? '自由规格' : w + '×' + h);
    meta.appendChild(H('span', 'td', desc));
    item.appendChild(meta);
    var pick = H('span', 'tpick');
    var prog = H('span', 'tprog');
    item.appendChild(pick);
    item.appendChild(prog);
    trayList.appendChild(item);
    KB.watchPreviewCanvas(cv);
    wireTrayItem({ el: item, type: type, w: w, h: h, multi: multi, cv: cv, pick: pick, sizes: traySizes });
  }

  /* ---------- 可视化规格面板：每张卡片就是该规格下模块的样子 ---------- */

  function shapeWord(w, h) {
    if (w === h) return '方块';
    return w > h ? (w >= h * 3 ? '横条' : '横版') : (h >= w * 3 ? '竖条' : '竖版');
  }

  function specPicker(type, cur, onPick, sizesList) {
    var def = KB.REGISTRY[type];
    var box = document.createElement('div');
    box.appendChild(H('h3', null, def.label + ' · 选一个规格'));
    var grid = H('div', 'specgrid visual');
    var specArr = sizesList || def.sizes || [];
    // 2~4 档规格一行排满（2 档两列、3 档三列、4 档四列），不再 3+1 落单撑高弹层
    if (specArr.length >= 2 && specArr.length <= 4) {
      grid.style.gridTemplateColumns = 'repeat(' + specArr.length + ', minmax(0, 1fr))';
    }
    specArr.forEach(function (s) {
      var on = cur && cur[0] === s[0] && cur[1] === s[1];
      var b = H('button', 'spec-card' + (on ? ' on' : ''));
      b.type = 'button';
      b.dataset.w = s[0]; b.dataset.h = s[1];
      var stage = H('span', 'sc-stage');
      var cv = document.createElement('canvas');
      KB.watchPreviewCanvas(cv);
      stage.appendChild(cv);
      b.appendChild(stage);
      var meta = H('span', 'sc-meta');
      meta.appendChild(H('b', null, s[0] + '×' + s[1]));
      meta.appendChild(H('em', null, shapeWord(s[0], s[1])));
      b.appendChild(meta);
      b.appendChild(H('i', 'sc-ok', '✓'));
      b.addEventListener('click', function () {
        sheet.close();
        // 选完不自动找空位：记住规格，让用户自己长按拖到想放的地方
        if (onPick) onPick(s[0], s[1]);
        if (KB.buzz) KB.buzz(10);
      });
      grid.appendChild(b);
    });
    box.appendChild(grid);
    box.appendChild(H('div', 'hintline', '点一张卡片选好规格后，再点面板上的「+」空位就能放下；也可以长按托盘里的「' + def.label + '」直接拖到指定位置。'));
    sheet.open(box);
    // 面板滑出来之后 canvas 才有真实宽高，下一帧统一画
    requestAnimationFrame(function () {
      var list = grid.querySelectorAll('canvas');
      for (var i = 0; i < list.length; i++) {
        var btn = list[i].parentNode && list[i].parentNode.parentNode;
        if (btn && btn.dataset) paintPreview(list[i], type, +btn.dataset.w, +btn.dataset.h);
      }
    });
  }

  function whyText(r) {
    if (!r) return '这里放不下';
    if (r.reason === 'outside') return '拖到面板外面了';
    if (r.reason === 'blocked') return '这一格被「' + (r.by || '别的模块') + '」占着，换个空位';
    if (r.reason === 'tight') return '这格周围放不下最小号，先清出一块空位';
    return '这里放不下';
  }

  var TRAY_HOLD_MS = 280;

  function wireTrayItem(O) {
    var el = O.el, type = O.type, w = O.w, h = O.h, multi = O.multi, cv = O.cv, pick = O.pick, traySizes = O.sizes || null;
    var pending = null;   // 规格面板里选过、还没拖出去的那一版尺寸
    var press = null;

    function label() { return KB.REGISTRY[type].label; }

    // 托盘小图：多规格没选时用代表比例；选过规格就按选好的比例画，卡片自己跟着变
    function paintCard() {
      var d = pending || KB.trayAspect(type);
      paintPreview(cv, type, d[0], d[1]);
    }
    paintCard();

    function setPending(pw, ph) {
      pending = [pw, ph];
      paintCard();
      pick.textContent = '✓ ' + pw + '×' + ph;
      pick.classList.add('on');
      el.classList.add('picked');
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      window.setTimeout(function () { el.classList.remove('flash'); }, 460);
    }
    function clearPending() {
      if (!pending) return;
      pending = null;
      paintCard();
      pick.classList.remove('on');
      pick.textContent = '';
      el.classList.remove('picked');
    }

    function handleTap() {
      if (multi) {
        specPicker(type, pending, function (sw, sh) {
          setPending(sw, sh);
          armTrayPending(type, sw, sh, el);
        }, traySizes);
      } else {
        // 单规格：点一下进入「待放置」，再点一次取消；位置由用户点空格或长按拖指定
        if (trayPendingDrop && trayPendingDrop.el === el) {
          clearTrayPending();
          clearPending();
          toast('已取消「' + label() + '」的待放置');
          return;
        }
        setPending(w, h);
        armTrayPending(type, w, h, el);
      }
    }

    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    el.addEventListener('pointerdown', function (e) {
      if (e.button != null && e.button !== 0) return;
      if (press) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      el.classList.add('pressing');

      var uw = pending ? pending[0] : w;
      var uh = pending ? pending[1] : h;
      var step0 = board._step();
      var gap = KB.GRID.gap;
      var pointerType = e.pointerType || 'mouse';
      var downX = e.clientX, downY = e.clientY, lx = e.clientX, ly = e.clientY;
      // 托盘可滚动方向：沿这个方向滑手指 = 滚列表（不再被卡片 touch-action:none 卡死）
      var scrollAxis = null;
      var csT = window.getComputedStyle(trayList);
      if ((csT.overflowX === 'auto' || csT.overflowX === 'scroll') && trayList.scrollWidth > trayList.clientWidth + 2) {
        scrollAxis = 'x';
      } else if ((csT.overflowY === 'auto' || csT.overflowY === 'scroll') && trayList.scrollHeight > trayList.clientHeight + 2) {
        scrollAxis = 'y';
      }
      var scrollingTray = false, prevMX = e.clientX, prevMY = e.clientY, trayMoved = false;
      var startT = performance.now();
      var picked = false, dead = false;
      var raf = 0, lastT = 0;
      var ghost = null, gcv = null, hint = null, hcv = null, htag = null;
      var gw = 0, gh = 0, gx = 0, gy = 0, vx = 0, vy = 0, tx = 0, ty = 0, rot = 0;
      var verdict = null;      // 最后一次判定，松手就按它落地，绝不再算一遍
      var fitKey = '', hintKey = '', hintState = '';

      var P = { cancelled: false };
      press = P;

      /* 按住 → 蓄力条走满 → 拾起。中途手指滑走就当没按过 */
      function holdLoop(now) {
        if (dead || picked) return;
        var p = Math.min(1, Math.max(0, (now - startT) / TRAY_HOLD_MS));
        el.style.setProperty('--p', p.toFixed(3));
        if (p >= 0.12) el.classList.add('holding');
        if (p >= 1) { pickUp(); return; }
        raf = requestAnimationFrame(holdLoop);
      }
      raf = requestAnimationFrame(holdLoop);

      function setAnchor(cx, cy) {
        var touch = pointerType !== 'mouse';
        var lift = touch ? 46 : 18;
        tx = cx;
        ty = cy - gh / 2 - lift;
        var vw = window.innerWidth, vh = window.innerHeight;
        tx = Math.max(gw / 2 + 4, Math.min(vw - gw / 2 - 4, tx));
        ty = Math.max(gh / 2 + 6, Math.min(vh - gh / 2 - 6, ty));
      }

      function applyGhost(sc) {
        if (!ghost) return;
        ghost.style.transform = 'translate3d(' + (gx - gw / 2).toFixed(2) + 'px,' + (gy - gh / 2).toFixed(2) + 'px,0) rotate(' + rot.toFixed(2) + 'deg) scale(' + (sc || 1).toFixed(3) + ')';
      }

      function createGhost() {
        // 跟手幽灵用「缩小版」：长边不超过 260px，手机上也看得清全貌又不挡面板
        var cs = Math.max(30, Math.min(Math.max(step0, 52), 260 / Math.max(uw, uh)));
        gw = uw * cs; gh = uh * cs;
        ghost = H('div', 'tray-ghost pick');
        ghost.style.width = gw + 'px';
        ghost.style.height = gh + 'px';
        ghost.appendChild(H('div', 'tg-aura'));
        var inner = H('div', 'tg-in');
        gcv = document.createElement('canvas');
        inner.appendChild(gcv);
        ghost.appendChild(inner);
        document.body.appendChild(ghost);
        KB.paintPreview(gcv, type, uw, uh);
        setAnchor(lx, ly);
        gx = tx; gy = ty;
        applyGhost(1);
        requestAnimationFrame(function () { if (ghost) ghost.classList.remove('pick'); });
      }

      function createHint() {
        hint = document.createElement('div');
        hint.className = 'drop-hint off';
        hcv = document.createElement('canvas'); hcv.className = 'dh-cv';
        htag = H('span', 'dh-size');
        hint.appendChild(hcv);
        hint.appendChild(htag);
        board.root.appendChild(hint);
      }

      // 幽灵小图跟着「最终能落下的规格」变：边缘自动缩一号时看得出来
      function paintGhostFit(rw, rh) {
        var key = rw + 'x' + rh;
        if (key === fitKey) return;
        var first = !fitKey;
        fitKey = key;
        if (gcv) KB.paintPreview(gcv, type, rw, rh);
        if (!first && ghost) {
          ghost.classList.remove('bump'); void ghost.offsetWidth; ghost.classList.add('bump');
        }
      }

      function paintHintBox(rw, rh, ok) {
        var key = (ok ? 'ok|' : 'bad|') + rw + 'x' + rh;
        if (key === hintKey) return;
        hintKey = key;
        var W = Math.max(12, rw * step0 - gap), Hh = Math.max(12, rh * step0 - gap);
        KB.paintPreview(hcv, type, rw, rh, { w: W, h: Hh });
        htag.textContent = rw + '×' + rh;
      }

      function setHintState(st) {
        if (hintState === st) return;
        hintState = st;
        hint.className = 'drop-hint ' + st;
      }

      /* 预览和落地调的是同一个 board.resolveDrop：看到多大的框、框在哪，放下就是什么。
         判定不通过时框变红并抖一下，松手就是一句拒绝，模块不会跑到别的地方去。 */
      function updateDrag(cx, cy) {
        lx = cx; ly = cy;
        if (!picked) return;
        setAnchor(cx, cy);
        var c = board.cellOfPoint(cx, cy);
        var r = c ? board.resolveDrop(type, c.x, c.y, uw, uh)
                  : { ok: false, reason: 'outside' };
        verdict = { cell: c, r: r };
        if (KB.diag) {
          KB.diagFrames.push({
            t: 'move', cx: Math.round(cx), cy: Math.round(cy),
            cellPt: c, cellAt: board.cellAt(cx, cy),
            fit: r.ok ? [r.w, r.h] : [uw, uh],
            ok: !!r.ok, why: r.reason || ''
          });
        }
        if (r.ok) {
          paintGhostFit(r.w, r.h);
          board.place(hint, { x: r.x, y: r.y, w: r.w, h: r.h });
          paintHintBox(r.w, r.h, true);
          setHintState('ok');
        } else if (c) {
          paintGhostFit(uw, uh);
          var hw = Math.max(1, Math.min(uw, board.cols - c.x));
          var hh = Math.max(1, Math.min(uh, board.rows - c.y));
          board.place(hint, { x: c.x, y: c.y, w: hw, h: hh });
          paintHintBox(hw, hh, false);
          setHintState('bad');
        } else {
          paintGhostFit(uw, uh);
          setHintState('off');
        }
      }

      /* 弹簧跟手：幽灵追着手指锚点走（略滞后 + 过冲），速度越快倾斜越大、光晕越亮 */
      function tick(now) {
        if (dead || !picked) return;
        if (!lastT) lastT = now;
        var dt = Math.min(40, Math.max(8, now - lastT)); lastT = now;
        var n = Math.max(1, Math.round(dt / 16.67));
        for (var i = 0; i < n; i++) {
          vx += (tx - gx) * 0.40; vy += (ty - gy) * 0.40;
          vx *= 0.64; vy *= 0.64;
          gx += vx; gy += vy;
        }
        var spd = Math.min(1, Math.sqrt(vx * vx + vy * vy) / 26);
        rot = Math.max(-8, Math.min(8, vx * 0.36));
        applyGhost(1 + spd * 0.05);
        if (ghost) ghost.style.setProperty('--spd', spd.toFixed(3));
        raf = requestAnimationFrame(tick);
      }

      function pickUp() {
        picked = true;
        cancelAnimationFrame(raf);
        el.classList.remove('pressing', 'holding');
        el.classList.add('grabbing');
        el.style.setProperty('--p', 0);
        if (KB.buzz) KB.buzz(12);
        if (KB.sfx) { try { KB.sfx.play('drag'); } catch (err) {} }
        board.setMapping(true);                    // 拖起来才让格子层接收命中
        document.body.classList.add('traydrag');   // 拖的时候面板不许跟着滚，坐标才稳
        createGhost();
        createHint();
        updateDrag(lx, ly);
        lastT = 0;
        raf = requestAnimationFrame(tick);
      }

      function flyingGhost(cx, cy, sc, ms) {
        var g = ghost;
        if (!g) return;
        var sx = gx, sy = gy, sr = rot;
        var t0 = performance.now();
        g.classList.add('flying');
        g.style.setProperty('--spd', 0);
        function frame(now) {
          var p = Math.min(1, (now - t0) / ms);
          var e = 1 - Math.pow(1 - p, 3);
          var x = sx + (cx - sx) * e, y = sy + (cy - sy) * e;
          var s = (1 + (sc - 1) * e) * (1 - 0.05 * Math.sin(p * Math.PI));
          var rt = sr * (1 - e);
          g.style.transform = 'translate3d(' + (x - gw / 2).toFixed(2) + 'px,' + (y - gh / 2).toFixed(2) + 'px,0) rotate(' + rt.toFixed(2) + 'deg) scale(' + s.toFixed(3) + ')';
          g.style.opacity = (1 - 0.8 * e).toFixed(3);
          if (p < 1) requestAnimationFrame(frame);
          else if (g.parentNode) g.parentNode.removeChild(g);
        }
        requestAnimationFrame(frame);
      }

      function abortPress() {
        dead = true;
        cancelAnimationFrame(raf);
        off();
        el.classList.remove('pressing', 'holding');
        el.style.setProperty('--p', 0);
        if (press === P) press = null;
      }

      function off() {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onCancel);
        document.body.classList.remove('traydrag');
        board.setMapping(false);
      }

      function onMove(ev) {
        if (ev.pointerId !== e.pointerId || dead) return;
        lx = ev.clientX; ly = ev.clientY;
        if (!picked) {
          var adx = Math.abs(lx - downX), ady = Math.abs(ly - downY);
          if (scrollingTray) {
            if (scrollAxis === 'x') trayList.scrollLeft -= (lx - prevMX);
            else trayList.scrollTop -= (ly - prevMY);
            prevMX = lx; prevMY = ly;
            trayMoved = true;
            return;
          }
          if (scrollAxis === 'x' && adx > 8 && adx > ady * 1.15) {
            cancelAnimationFrame(raf); raf = 0;
            scrollingTray = true;
            el.classList.remove('pressing', 'holding');
            el.style.setProperty('--p', 0);
            prevMX = lx; prevMY = ly;
            return;
          }
          if (scrollAxis === 'y' && ady > 8 && ady > adx * 1.15) {
            cancelAnimationFrame(raf); raf = 0;
            scrollingTray = true;
            el.classList.remove('pressing', 'holding');
            el.style.setProperty('--p', 0);
            prevMX = lx; prevMY = ly;
            return;
          }
          if (adx + ady > 12) abortPress();
          return;
        }
        updateDrag(lx, ly);
      }

      function onUp(ev) {
        if (ev.pointerId !== e.pointerId) return;
        cancelAnimationFrame(raf);
        off();
        el.classList.remove('pressing', 'holding', 'grabbing');
        el.style.setProperty('--p', 0);
        if (press === P) press = null;
        if (scrollingTray) {
          if (trayMoved) {
            _swallowClick = true;
            if (_swallowTimer) clearTimeout(_swallowTimer);
            _swallowTimer = window.setTimeout(function () { _swallowClick = false; }, 350);
          }
          return;
        }
        if (dead) return;

        if (!picked) {
          // 快速点按：多规格 → 打开可视化规格面板；其余 → 提示长按拖
          handleTap();
          return;
        }

        if (KB.diag) {
          var f = { t: 'up', cx: Math.round(ev.clientX), cy: Math.round(ev.clientY) };
          var c0 = board.cellOfPoint(ev.clientX, ev.clientY);
          var r0 = verdict && verdict.r ? verdict.r : { ok: false, reason: 'outside' };
          f.cellPt = c0;
          f.cellAt = board.cellAt(ev.clientX, ev.clientY);
          f.fit = r0.ok ? [r0.w, r0.h] : [uw, uh];
          f.ok = !!r0.ok;
          f.why = r0.reason || '';
          KB.diagFrames.push(f);
          window.setTimeout(function () { if (KB.diag) diagShow(); }, 80);
        }

        var r = verdict && verdict.r;
        if (r && r.ok && board.dropAt(type, r.x, r.y, r.w, r.h)) {
          if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
          var item = board.layout.items[board.layout.items.length - 1];
          if (item && item.type === type && item.x === r.x && item.y === r.y) {
            var modEl = board.root.querySelector('.mod[data-id="' + item.id + '"]');
            if (modEl) {
              modEl.classList.add('just-landed');
              window.setTimeout(function () { modEl.classList.remove('just-landed'); }, 560);
            }
          }
          // 幽灵飞进落点、边飞边缩，和刚出现的模块接上
          var rb = board.root.getBoundingClientRect();
          var stp = board._step();
          var fx = rb.left + r.x * stp + (r.w * stp - gap) / 2;
          var fy = rb.top + r.y * stp + (r.h * stp - gap) / 2;
          var fs = (r.w * stp - gap) / gw;
          flyingGhost(fx, fy, Math.max(0.32, Math.min(1.7, fs)), 200);
          ghost = null;
          clearPending();
          clearTrayPending();
          toast(label() + ' 落在第 ' + (r.x + 1) + ' 列 第 ' + (r.y + 1) +
            ' 行 · ' + r.w + '×' + r.h);
          if (KB.buzz) KB.buzz(14);
          if (KB.sfx) { try { KB.sfx.play('drop'); } catch (err) {} }
          return;
        }

        // 放不下就明说。绝不「就近找个空位把它塞过去」——那正是它到处乱跑的根源。
        if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
        if (ghost) {
          var gg = ghost;
          ghost = null;
          gg.classList.add('reject');
          window.setTimeout(function () { if (gg.parentNode) gg.parentNode.removeChild(gg); }, 280);
        }
        el.classList.remove('reject'); void el.offsetWidth; el.classList.add('reject');
        window.setTimeout(function () { el.classList.remove('reject'); }, 400);
        toast(whyText(r));
        clearTrayPending();
        if (KB.sfx) { try { KB.sfx.play('error'); } catch (err) {} }
      }

      function onCancel(ev) {
        if (ev.pointerId !== e.pointerId) return;
        scrollingTray = false;
        cancelAnimationFrame(raf);
        off();
        el.classList.remove('pressing', 'holding', 'grabbing');
        el.style.setProperty('--p', 0);
        if (press === P) press = null;
        if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
        if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
      }

      // 和面板里拖模块一样挂 document：手指一滑出托盘项，事件就断在元素边界上了
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
    });
  }

  /* ---------- 单个模块设置 ---------- */

  function moduleSettings(item) {
    var def = KB.REGISTRY[item.type];
    var box = document.createElement('div');
    box.appendChild(H('h3', null, def ? def.label : item.type));

    var info = H('div', 'field');
    info.appendChild(H('label', null, '当前规格'));
    info.appendChild(H('div', 'v', item.w + ' × ' + item.h));
    box.appendChild(info);

    // 自由规格（动作条）：宽高各 1~4 格，直接在面板上调
    if (def && def.free) {
      var mn = def.free.min, mx = def.free.max;
      var fbox = H('div', 'field');
      fbox.appendChild(H('label', null,
        '规格（' + mn[0] + '×' + mn[1] + ' ~ ' + mx[0] + '×' + mx[1] + '）'));
      var steps = H('div', 'steppers');

      function mkStepper(name, axis) {
        var row = H('div', 'stepper');
        row.appendChild(H('span', 'sn', name));
        var minus = H('button', 'chip', '−');
        var val = H('b', 'sv', String(axis === 0 ? item.w : item.h));
        var plus = H('button', 'chip', '＋');
        function go(delta) {
          var nw = axis === 0 ? item.w + delta : item.w;
          var nh = axis === 1 ? item.h + delta : item.h;
          nw = Math.max(mn[0], Math.min(mx[0], nw));
          nh = Math.max(mn[1], Math.min(mx[1], nh));
          if (nw === item.w && nh === item.h) return;
          if (!board.setSpec(item, nw, nh)) { toast('没有空位放下 ' + nw + '×' + nh); return; }
          val.textContent = String(axis === 0 ? item.w : item.h);
          if (KB.buzz) KB.buzz(8);
        }
        minus.addEventListener('click', function () { go(-1); });
        plus.addEventListener('click', function () { go(1); });
        row.appendChild(minus);
        row.appendChild(val);
        row.appendChild(plus);
        return row;
      }

      steps.appendChild(mkStepper('宽', 0));
      steps.appendChild(mkStepper('高', 1));
      fbox.appendChild(steps);
      box.appendChild(fbox);
    }

    // 有多个固定规格才给切换；规格就是「模块基」上的固定尺寸，没有自由拉伸。
    // 用 board 的尺寸表取，而不是 def.sizes —— 量化拾色器要根据通道数过滤掉放不下的那几档
    var specList = (def && !def.free) ? board._sizesOf(def, item) : null;
    if (specList && specList.length > 1) {
      var specField = H('div', 'field');
      specField.appendChild(H('label', null, '规格'));
      var specs = H('div', 'specs');
      specList.forEach(function (s) {
        var on = s[0] === item.w && s[1] === item.h;
        var b = H('button', 'chip' + (on ? ' on' : ''), s[0] + '×' + s[1]);
        b.addEventListener('click', function () {
          if (!board.setSpec(item, s[0], s[1])) {
            toast('没有空位放下 ' + s[0] + '×' + s[1]);
            return;
          }
          sheet.close();
          if (KB.buzz) KB.buzz(10);
        });
        specs.appendChild(b);
      });
      specField.appendChild(specs);
      box.appendChild(specField);
    }

    // 动作条：整条统一换按键大小。不做「单个按钮拖大小」——
    // 编辑态已经有选中 / 点一下换动作 / 长按删，再塞拉伸手柄手指分不清
    if (item.type === 'actions') {
      if (!item.opts) item.opts = {};
      var curCell = KB.actionCell ? KB.actionCell(item) : [1, 1];
      var cf = H('div', 'field');
      cf.appendChild(H('label', null, '按键大小'));
      var crow = H('div', 'specs four');
      [[1, 1], [1, 2], [2, 1], [2, 2]].forEach(function (c) {
        var cs = Math.floor(item.w / c[0]), rs = Math.floor(item.h / c[1]);
        var fits = cs >= 1 && rs >= 1;
        var on = curCell[0] === c[0] && curCell[1] === c[1];
        var b = H('button', 'chip' + (on ? ' on' : ''), c[0] + '×' + c[1]);
        if (!fits) b.classList.add('off');
        b.addEventListener('click', function () {
          if (!fits) {
            toast('面板是 ' + item.w + '×' + item.h + '，放不下 ' + c[0] + '×' + c[1] + ' 的按键');
            return;
          }
          item.opts.cell = [c[0], c[1]];
          board.save();
          board.render();
          sheet.close();
          if (KB.buzz) KB.buzz(10);
        });
        crow.appendChild(b);
      });
      cf.appendChild(crow);
      box.appendChild(cf);
      var capN = Math.floor(item.w / curCell[0]) * Math.floor(item.h / curCell[1]);
      var stored = (item.opts.items && item.opts.items.length) || 0;
      var cellHint = H('div', 'hintline',
        '整条一起换，按钮数跟着变。这个规格能放 ' + capN + ' 个，现在存了 ' + stored + ' 个' +
        (stored > capN ? '，多出来的先收着，换回小按键就回来了' : '') + '。');
      // 这不是警告，别用 hintline 默认的橙色
      cellHint.style.color = 'var(--tx3)';
      box.appendChild(cellHint);
      if (capN < 1) {
        var warn = H('div', 'hintline', '当前面板放不下这个按键，已按 1×1 显示。');
        box.appendChild(warn);
      }
    }

    // 旋钮 / 滑块：绑哪个参数
    if (item.type === 'knob' || item.type === 'slider') {
      var pid = KB.pidOf(item.opts);
      var pfield = H('div', 'field');
      pfield.appendChild(H('label', null, '绑定参数'));
      var plist = H('div', 'params');
      (ctx.paramDefs.length ? ctx.paramDefs : KB.PARAMS).forEach(function (p) {
        var on = p.id === pid;
        var b = H('button', 'chip' + (on ? ' on' : ''), p.label);
        b.addEventListener('click', function () {
          item.opts = item.opts || {};
          item.opts.bind = p.id;
          delete item.opts.min;
          delete item.opts.max;
          delete item.opts.scale;
          delete item.opts.unit;
          delete item.opts.defaultValue;
          // 两种模块都要跟着改名字：之前只改了旋钮，滑块绑完还顶着旧参数的名字
          item.opts.label = p.label;
          board.save();
          board.render();
          sheet.close();
          if (KB.buzz) KB.buzz(10);
        });
        plist.appendChild(b);
      });
      pfield.appendChild(plist);
      box.appendChild(pfield);
      if (!ctx.paramSupported) {
        box.appendChild(H('div', 'hintline', '后端还没重启，暂时只有前三个参数生效。'));
      }
    }

    // 旋钮双击：预设两个最常用的，其余动作走「高级设定」从 Krita 全部动作里挑
    if (item.type === 'knob') {
      if (!item.opts) item.opts = {};
      if (!item.opts.dbl) item.opts.dbl = { kind: 'app', id: 'eraser', label: '橡皮擦' };
      box.appendChild(H('h3', null, '双击动作'));
      var dblRow = H('div', 'dblrow');
      var curDbl = item.opts.dbl;
      [
        [{ kind: 'app', id: 'eraser', label: '橡皮擦' }, '橡皮擦'],
        [{ kind: 'krita', id: 'previous_preset', label: '上一根笔刷' }, '上一根笔刷'],
      ].forEach(function (p) {
        var on = curDbl.kind === p[0].kind && curDbl.id === p[0].id;
        var b = H('button', 'chip' + (on ? ' on' : ''), p[1]);
        b.addEventListener('click', function () {
          item.opts.dbl = p[0];
          board.save();
          var kids = dblRow.querySelectorAll('.chip');
          for (var i = 0; i < kids.length; i++) kids[i].classList.remove('on');
          b.classList.add('on');
          if (KB.buzz) KB.buzz(8);
        });
        dblRow.appendChild(b);
      });
      var advBtn = H('button', 'chip', '高级设定');
      advBtn.addEventListener('click', function () {
        pickAction(item.opts.dbl, function (next) {
          item.opts.dbl = { kind: next.kind || 'krita', id: next.id, label: next.label };
          board.save();
          sheet.close();
          if (KB.buzz) KB.buzz(10);
        });
      });
      dblRow.appendChild(advBtn);
      box.appendChild(dblRow);
      box.appendChild(H('div', 'hintline', '双击旋钮就触发。当前：' + (curDbl.id === 'eraser' ? '橡皮擦' : (curDbl.label || curDbl.id))));
      }

    // 动作条：每个按钮单独重绑、可增可删
    if (item.type === 'actions') {
      // 上限跟着按键规格走：2×2 的面板配 2×2 的键只能放 1 个，
      // 再写死「最多 6 个」就会出现列表里一堆按钮、面板上只看得见一个
      var cellNow = KB.actionCell ? KB.actionCell(item) : [1, 1];
      var capNow = Math.max(1, Math.floor(item.w / cellNow[0]) * Math.floor(item.h / cellNow[1]));
      box.appendChild(H('h3', null, '按钮（当前能放 ' + capNow + ' 个，点「换」重新绑定）'));
      var rows = H('div', 'btnrows');
      var entries = (item.opts && item.opts.items) || [];
      entries.forEach(function (entry, idx) {
        var row = H('div', 'btnrow');
        row.appendChild(H('span', 'bl', (idx + 1) + '. ' + (entry.label || entry.id)));
        var swap = H('button', 'chip', '换');
        swap.addEventListener('click', function () {
          pickAction(entry, function (next) {
            entry.kind = next.kind || 'krita';
            entry.id = next.id;
            entry.label = next.label;
            board.save();
            board.render();
            sheet.close();
          });
        });
        var del = H('button', 'chip danger', '×');
        del.addEventListener('click', function () {
          if (entries.length <= 1) { toast('至少留一个按钮'); return; }
          entries.splice(idx, 1);
          board.save();
          board.render();
          moduleSettings(item);
        });
        row.appendChild(swap);
        row.appendChild(del);
        rows.appendChild(row);
      });
      box.appendChild(rows);

      if (entries.length < capNow) {
        var addBtn = H('button', 'wide', '＋ 添加一个按钮');
        addBtn.addEventListener('click', function () {
          var entry = { kind: 'krita', id: 'edit_undo', label: '撤销' };
          entries.push(entry);
          board.save();
          board.render();
          pickAction(entry, function (next) {
            entry.kind = next.kind || 'krita';
            entry.id = next.id;
            entry.label = next.label;
            board.save();
            board.render();
            sheet.close();
          });
        });
        box.appendChild(addBtn);
      }
    }

    // 取色器：三角 / 宽幅 两种布局 + 4 种色彩模型。形状会被电脑上的设置覆盖，
    // 所以这里不写死，改完存进 opts，下次连上再跟电脑对齐一次。
    if (item.type === 'colorwheel') {
      if (!item.opts) item.opts = {};
      var curPreset = (KB.PICKER_ALIAS || {})[item.opts.preset] || item.opts.preset || 'square';

      box.appendChild(H('h3', null, '形状'));
      var pgrid = H('div', 'pgrid');
      (KB.PICKER_PRESETS || []).forEach(function (p) {
        var btn = H('button', 'pset' + (p.id === curPreset ? ' on' : ''));
        var icon = document.createElement('i');
        icon.className = 'pm';
        icon.setAttribute('data-main', p.main);
        icon.setAttribute('data-sub', p.sub);
        btn.appendChild(icon);
        var em = document.createElement('em');
        em.textContent = p.name;
        btn.appendChild(em);
        btn.addEventListener('click', function () {
          item.opts.preset = p.id;
          var m = board.mounts.get(item.id);
          if (m && m.mod && m.mod.setPreset) m.mod.setPreset(p.id);
          board.save();
          var kids = pgrid.querySelectorAll('.pset');
          for (var i = 0; i < kids.length; i++) kids[i].classList.remove('on');
          btn.classList.add('on');
        });
        pgrid.appendChild(btn);
      });
      box.appendChild(pgrid);

      box.appendChild(H('h3', null, '色彩模型'));
      var mrow = H('div', 'mrow');
      var curModel = item.opts.model || 'hsv';
      (KB.PICKER_MODELS || []).forEach(function (mid) {
        var b = H('button', 'chip' + (mid === curModel ? ' on' : ''),
          (KB.PICKER_MODEL_LABEL || {})[mid] || mid);
        b.addEventListener('click', function () {
          item.opts.model = mid;
          var m = board.mounts.get(item.id);
          if (m && m.mod && m.mod.setModel) m.mod.setModel(mid);
          board.save();
          var kids = mrow.querySelectorAll('.chip');
          for (var i = 0; i < kids.length; i++) kids[i].classList.remove('on');
          b.classList.add('on');
        });
        mrow.appendChild(b);
      });
      box.appendChild(mrow);
      box.appendChild(H('div', 'hintline',
        '手机面板为独立调节显示面板，不与电脑同步。'));

      // 色相环方向：各家 Krita 皮肤/面板可能镜像，给它一个开关
      var dirRow = H('div', 'field');
      dirRow.appendChild(H('label', null, '反转色相环'));
      var dirBtn = H('button', 'chip' + (item.opts.dir === -1 ? ' on' : ''),
        item.opts.dir === -1 ? '已反转' : '正常');
      dirBtn.addEventListener('click', function () {
        item.opts.dir = item.opts.dir === -1 ? 1 : -1;
        dirBtn.textContent = item.opts.dir === -1 ? '已反转' : '正常';
        dirBtn.classList.toggle('on', item.opts.dir === -1);
        var m = board.mounts.get(item.id);
        if (m && m.mod && m.mod.setDir) m.mod.setDir(item.opts.dir);
        board.save();
      });
      dirRow.appendChild(dirBtn);
      box.appendChild(dirRow);

      var rotRow = H('div', 'field');
      rotRow.appendChild(H('label', null, '色环旋转'));
      var rotWrap = H('div', 'v');
      var rotNow = item.opts.rot || 0;
      var rotLbl = H('span', null, rotNow + '°');
      var minus = H('button', 'chip', '−15°');
      var plus = H('button', 'chip', '+15°');
      var apply = function (delta) {
        rotNow = ((rotNow + delta) % 360 + 360) % 360;
        item.opts.rot = rotNow;
        rotLbl.textContent = rotNow + '°';
        var m = board.mounts.get(item.id);
        if (m && m.mod && m.mod.setRot) m.mod.setRot(rotNow);
        board.save();
      };
      minus.addEventListener('click', function () { apply(-15); });
      plus.addEventListener('click', function () { apply(15); });
      rotWrap.appendChild(minus);
      rotWrap.appendChild(rotLbl);
      rotWrap.appendChild(plus);
      rotWrap.style.cssText = 'display:flex;align-items:center;gap:6px';
      rotRow.appendChild(rotWrap);
      box.appendChild(rotRow);
    }

    // 量化拾色器：色彩模型 / 通道深度 / 特性文件，三组都从 Krita 现查
    if (item.type === 'colorbars') colorBarsPanel(box, item);

    // 抓手：只有灵敏度一项
    if (item.type === 'hand') handPanel(box, item);

    // 色板：选色板 / 新建 / 长按删色块
    if (item.type === 'palette') palettePanel(box, item);

    // 五合一套件：取色器形状/模型 + 量化拾色器 + 色带色板 + 快捷笔刷位
    if (item.type === 'five') fivePanel(box, item);
    if (item.type === 'toolkit' && KB.toolkitPanel) KB.toolkitPanel(box, item);

    var delBox = H('div', 'rowbtns');
    var dbtn = H('button', 'danger wide', '删除模块');
    dbtn.addEventListener('click', function () {
      board.removeItem(item.id);
      sheet.close();
    });
    delBox.appendChild(dbtn);
    box.appendChild(delBox);

    sheet.open(box);
  }

  /* ---------- 抓手的设置面板 ---------- */

  // 整体提速一倍：原 [0.5, 0.8, 1, 1.5, 2, 3] 各乘 2
  var HAND_SENS = [1, 1.6, 2, 3, 4, 6];

  function handPanel(box, item) {
    var cur = item.opts.sens != null ? Number(item.opts.sens) : 2;
    var row = H('div', 'field');
    row.appendChild(H('label', null, '灵敏度'));
    var grid = H('div', 'csmodels');
    HAND_SENS.forEach(function (v) {
      var b = H('button', 'chip' + (Math.abs(v - cur) < 0.01 ? ' on' : ''), v + '×');
      b.addEventListener('click', function () {
        item.opts.sens = v;
        Array.prototype.forEach.call(grid.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on');
        var m = board.mounts.get(item.id);
        if (m && m.mod && m.mod.setSens) m.mod.setSens(v);
        board.save();
      });
      grid.appendChild(b);
    });
    row.appendChild(grid);
    box.appendChild(row);
    box.appendChild(H('div', 'hintline',
      '数值越大，同样的手指位移把画布推得越远。×2 是默认：手指走 1 格，画布走 2 格；×1 才是一比一。'));
  }

  /* ---------- 色板的设置面板 ---------- */

function palettePanel(box, item, targetOpt, hooks) {
    if (!item.opts) item.opts = {};
    var opt = targetOpt || item.opts;
    hooks = hooks || {};
    var wrap = H('div');
    box.appendChild(wrap);
    var indepData = null, indepBusy = false, indepErrAt = 0;

    function loadIndep(id, force) {
      if (!id || id === '*hist' || !link.cmd) return;
      var now = Date.now();
      if (indepBusy || (!force && now < indepErrAt)) return;
      if (!force && indepData && indepData.id === id && now - (indepData._at || 0) < 2000) return;
      indepBusy = true;
      link.cmd('pal.get', { id: id }, 3000).then(function (res) {
        indepBusy = false;
        if (res && res.id) {
          res._at = Date.now();
          indepData = res;
          indepErrAt = 0;
          if (wrap.isConnected) mount();
        }
      }).catch(function () {
        indepBusy = false;
        indepErrAt = Date.now() + 15000;   // 老后端尚未重启时不反复发不认识的 op
      });
    }

    function capOf() { return hooks.capOf ? hooks.capOf() : (item.w | 0) * (item.h | 0) * 4; }
    function pal() { return (board._lastState && board._lastState.pal) || null; }
    function curMod() {
      if (hooks.getMod) return hooks.getMod();
      var m = board.mounts.get(item.id);
      return (m && m.mod) || null;
    }

    function mount() {
      wrap.innerHTML = '';
      var p = pal() || { id: '', name: '', n: 0, colors: [], list: [], hist: [] };
      var cap = capOf();

      // 五合一的色带可以独立选色板（independent）：预览和格子都按它自己那份色板显示，
      // 不切电脑全局当前色板；普通色板模块仍走 hooks.viewOf 或全局色板视图。
      var targetId = opt.pal || '*hist';
      if (hooks.independent && opt.palMode !== 'hist' && targetId !== '*hist') loadIndep(targetId);
      var view;
      if (hooks.independent) {
        if (targetId === '*hist' || opt.palMode === 'hist') {
          var hd = (indepData && indepData.id === '*hist') ? indepData : null;
          var harr = hd ? hd.colors : (p.hist || []);
          var hc = hd && hd.n != null ? hd.n : harr.length;
          view = { id: '*hist', name: '历史色彩', count: hc, arr: harr.slice(0, 64), total: Math.min(64, hc), ro: true };
        } else {
          var d = (indepData && indepData.id === targetId) ? indepData : null;
          var sameGlobal = (p.id === targetId);
          var arr = d ? d.colors : (sameGlobal ? (p.colors || []) : []);
          var cnt = d && d.n != null ? d.n : (sameGlobal ? (p.n || arr.length) : arr.length);
          view = {
            id: targetId,
            name: d && d.name ? d.name : (sameGlobal && p.name ? p.name : targetId),
            count: cnt, arr: (arr || []).slice(0, 64), total: Math.min(64, cnt), ro: false,
          };
        }
      } else {
        view = hooks.viewOf ? hooks.viewOf(p, cap) : {
          id: p.id, name: p.name || '—', count: p.n || 0,
          arr: p.colors || [], total: Math.min(64, p.n || 0), ro: p.id === '*hist',
        };
      }

      var cur = H('div', 'field');
      cur.appendChild(H('label', null, hooks.curLabel || '当前色板'));
      var cv = H('div', 'csval');
      cv.appendChild(H('b', null, view.name || '—'));
      cv.appendChild(H('span', null, hooks.capLine
        ? hooks.capLine(p, cap, view)
        : ((p.n || 0) + ' 色 · 这一屏放得下 ' + Math.min(p.n || 0, cap) + ' 个')));
      cur.appendChild(cv);
      wrap.appendChild(cur);

      if ((view.count || 0) > cap) {
        wrap.appendChild(H('div', 'hintline warn', hooks.overflowText
          ? hooks.overflowText(cap)
          : ('色板里的颜色比这一屏多，按先后只显示前 ' + cap + ' 个；想摸到后面的，先在下面删掉前几个。')));
      }

      wrap.appendChild(H('h3', null, hooks.pickTitle || '选择色板'));
      var grid = H('div', 'csmodels');
      var hb = H('button', 'chip' + (view.id === '*hist' ? ' on' : ''), '历史色彩');
      hb.addEventListener('click', function () { pick('*hist'); });
      grid.appendChild(hb);
      (p.list || []).forEach(function (it) {
        var b = H('button', 'chip' + (it.id === view.id ? ' on' : ''), it.name);
        b.addEventListener('click', function () { pick(it.id); });
        grid.appendChild(b);
      });
      wrap.appendChild(grid);

      var nf = H('div', 'field');
      nf.appendChild(H('label', null, '新建色板'));
      var nrow = H('div', 'palnew');
      var inp = document.createElement('input');
      inp.type = 'text';
      inp.placeholder = '新色板的名字';
      inp.maxLength = 20;
      var nbtn = H('button', 'chip', '建');
      nbtn.addEventListener('click', function () {
        var name = String(inp.value || '').trim() || '色板';
        if (hooks.independent) {
          link.send('param.set', { id: 'pal.new', v: { name: name, keepGlobal: true } });
          if (KB.buzz) KB.buzz(10);
          setTimeout(function () {
            link.cmd('pal.get', { id: '*hist' }, 3000).then(function (res) {
              var list = (res && res.list) || [];
              var found = null;
              for (var i = 0; i < list.length; i++) if (list[i].name === name) found = list[i];
              if (found) {
                opt.pal = found.id; opt.palMode = 'pal';
                var m0 = curMod();
                if (m0 && m0.wanted) m0.wanted(found.id);
                board.save();
              }
              loadIndep(found ? found.id : opt.pal, true);
              mount();
            }).catch(function () { mount(); });
          }, 480);
          return;
        }
        link.send('param.set', { id: 'pal.new', v: name });
        opt.pal = '';
        if (KB.buzz) KB.buzz(10);
        setTimeout(function () {
          mount();
          var p2 = pal(), m = curMod();
          if (p2 && p2.id && p2.id !== '*hist' && m && m.wanted) m.wanted(p2.id);
        }, 420);
      });
      nrow.appendChild(inp);
      nrow.appendChild(nbtn);
      nf.appendChild(nrow);
      wrap.appendChild(nf);
      wrap.appendChild(H('div', 'hintline', hooks.newHint ||
        '新建的色板写进 Krita 的 palettes 目录，电脑端下次启动就能在色板面板里看到它。'));

      if (view.ro) {
        wrap.appendChild(H('h3', null, hooks.histTitle || '历史色彩'));
        wrap.appendChild(H('div', 'hintline', hooks.histHint ||
          '最近点用过的颜色，新的在前、自动去重，最多 64 个。这一页只读。'));
      } else {
        wrap.appendChild(H('h3', null, '色块（长按删除）'));
      }

      var eg = H('div', 'paledit');
      var arr = view.arr || [];
      var total = view.total || 0;
      for (var i = 0; i < total; i++) {
        var c = H('i', 'pe' + (i >= cap ? ' off' : ''));
        var rgb = arr[i];
        if (rgb) c.style.backgroundColor = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
        if (!view.ro) bindDel(c, i, view.id);
        eg.appendChild(c);
      }
      if (!total) {
        eg.appendChild(H('div', 'hintline', hooks.emptyHint ||
          '这个色板还是空的——回模块上点一下空白格，把画布当前的色收进来。'));
      }
      wrap.appendChild(eg);
    }

    // 长按删一个色块。删除是就地重排，后面的整体前移一格。
    function bindDel(node, idx, pidTarget) {
      var timer = null;
      node.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        clearTimeout(timer);
        timer = setTimeout(function () {
          timer = null;
          if (hooks.independent && pidTarget && pidTarget !== '*hist') {
            link.send('param.set', { id: 'pal.delto', v: { pal: pidTarget, idx: idx } });
          } else {
            link.send('param.set', { id: 'pal.del', v: idx });
          }
          if (KB.buzz) KB.buzz(26);
          toast('删掉一个色块');
          setTimeout(function () {
            if (hooks.independent && pidTarget) loadIndep(pidTarget, true);
            mount();
          }, 340);
        }, 550);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
        node.addEventListener(ev, function () {
          if (timer) { clearTimeout(timer); timer = null; }
        });
      });
    }

    function pick(id) {
      if (hooks.independent) {
        opt.pal = id;
        opt.palMode = id === '*hist' ? 'hist' : 'pal';
        var m0 = curMod();
        if (m0 && m0.wanted) m0.wanted(id);
        else board.save();
        if (KB.buzz) KB.buzz(8);
        indepData = null;
        mount();
        if (id !== '*hist') loadIndep(id, true);
        return;
      }
      opt.pal = id;
      link.send('param.set', { id: 'pal.sel', v: id });
      board.save();
      var m = curMod();
      if (m && m.wanted) m.wanted(id);
      if (KB.buzz) KB.buzz(8);
      setTimeout(mount, 280);
    }

    mount();
  }

  /* ---------- 量化拾色器的设置面板 ---------- */

  // HSX 在 Krita 里不是独立色彩模型，是 RGB 下换一套滑块算法，
  // 查深度 / 特性文件时要按 RGBA 查
  var CS_REAL = { HSV: 'RGBA', HSL: 'RGBA', HSI: 'RGBA', HSY: 'RGBA' };
  function csRealModel(id) { return CS_REAL[id] || id; }

  function csName(id) {
    var list = (KB.CS_MODELS || []);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return id;
  }

  // 一台 Krita 的模型/深度/特性文件就那些，查一次存着
  var csCatalog = null;
  function loadCsCatalog() {
    if (csCatalog) return Promise.resolve(csCatalog);
    return link.cmd('sys.info').then(function (r) {
      csCatalog = (r && r.catalog) || { models: [], depths: {}, profiles: {} };
      return csCatalog;
    }).catch(function () {
      return { models: [], depths: {}, profiles: {} };
    });
  }

  function colorBarsPanel(box, item, targetOpt, hooks) {
    if (!item.opts) item.opts = {};
    var opt = targetOpt || item.opts;
    hooks = hooks || {};
    var wrap = H('div');
    box.appendChild(wrap);

    function curMod() {
      if (hooks.getMod) return hooks.getMod();
      var m = board.mounts.get(item.id);
      return (m && m.mod) || null;
    }

    function mount() {
      wrap.innerHTML = '';
      var cat = csCatalog || { models: [], depths: {}, profiles: {} };
      var modelId = opt.model || hooks.defaultModel || 'RGBA';
      var real = csRealModel(modelId);
      var depths = (cat.depths && cat.depths[real]) || [];
      if (!depths.length) depths = ['U8'];
      var depth = opt.depth || depths[0];
      var plist = (cat.profiles && cat.profiles[real + '|' + depth]) || [];
      var mrec = curMod();

      var cur = H('div', 'field');
      cur.appendChild(H('label', null, '当前色彩空间'));
      var cv = H('div', 'csval');
      cv.appendChild(H('b', null, csName(modelId)));
      cv.appendChild(H('span', null, depth + ' · ' + (opt.profile || '默认')));
      cur.appendChild(cv);
      wrap.appendChild(cur);

      var followed = opt.link !== false;
      var linkRow = H('div', 'field');
      linkRow.appendChild(H('label', null, '取色空间'));
      var linkBtn = H('button', 'chip' + ((followed || hooks.linkAlwaysOn) ? ' on' : ''),
        hooks.linkLabels ? (followed ? hooks.linkLabels[0] : hooks.linkLabels[1])
          : (followed ? '跟随文档' : '独立设置'));
      linkBtn.addEventListener('click', function () {
        opt.link = opt.link === false;
        var st = board._lastState;
        if (opt.link !== false && st && st.colorsel) {
          var cs = st.colorsel;
          opt.model = (cs.model === 'RGBA' && cs.use_hsx) ? (cs.hsx || 'HSV') : cs.model;
          opt.depth = cs.depth || opt.depth;
          opt.profile = cs.profile || opt.profile;
        }
        if (hooks.onLink) hooks.onLink(opt.link !== false);
        mrec = curMod();
        if (mrec && mrec.update && st) mrec.update(st);
        if (hooks.onRefresh) hooks.onRefresh();
        board.save();
        mount();
      });
      linkRow.appendChild(linkBtn);
      wrap.appendChild(linkRow);

      if (followed) {
        wrap.appendChild(H('div', 'hintline', hooks.followHint ||
          '正跟着文档的色彩空间走。选下面任意一项就切成独立设置。'));
      } else if (hooks.independentHint) {
        wrap.appendChild(H('div', 'hintline', hooks.independentHint));
      }

      wrap.appendChild(H('h3', null, '色彩模型'));
      var mgrid = H('div', 'csmodels');
      (KB.CS_MODELS || []).forEach(function (mm) {
        var b = H('button', 'chip' + (mm.id === modelId ? ' on' : ''), mm.name);
        b.addEventListener('click', function () {
          opt.model = mm.id;
          opt.link = false;
          mrec = curMod();
          if (hooks.onModel) hooks.onModel(mm.id);
          else if (mrec && mrec.setModel) mrec.setModel(mm.id);
          board.save();
          mount();
        });
        mgrid.appendChild(b);
      });
      wrap.appendChild(mgrid);

      wrap.appendChild(H('h3', null, '通道深度'));
      // 深度通常就四个：一行摆完，别让它 3+1 孤零零掉一个下来
      var dgrid = H('div', 'csmodels' + (depths.length === 4 ? ' four' : ''));
      depths.forEach(function (d) {
        var b = H('button', 'chip' + (d === depth ? ' on' : ''), d);
        b.addEventListener('click', function () {
          opt.depth = d;
          opt.link = false;
          if (hooks.onRefresh) hooks.onRefresh();
          else if (mrec && mrec.bars) mrec.bars.paint();
          board.save();
          mount();
        });
        dgrid.appendChild(b);
      });
      wrap.appendChild(dgrid);

      wrap.appendChild(H('h3', null, '特性文件'));
      if (!plist.length) {
        wrap.appendChild(H('div', 'hintline', '这个模型 / 深度没有可选特性文件。'));
      } else {
        var sel = document.createElement('select');
        sel.className = 'csselect';
        plist.forEach(function (n) {
          var o = document.createElement('option');
          o.value = n;
          o.textContent = n;
          if (n === opt.profile) o.selected = true;
          sel.appendChild(o);
        });
        sel.addEventListener('change', function () {
          opt.profile = sel.value;
          opt.link = false;
          if (hooks.onRefresh) hooks.onRefresh();
          else if (mrec && mrec.bars) mrec.bars.paint();
          board.save();
          mount();
        });
        wrap.appendChild(sel);
      }

      wrap.appendChild(H('div', 'hintline', '手机面板为独立调节显示面板，不与电脑同步。'));
    }

    mount();
    loadCsCatalog().then(function () {
      if (document.body.contains(wrap)) mount();
    });
    return { refresh: mount };
  }

  /* ---------- 五合一套件的设置面板 ---------- */

  function fivePanel(box, item) {
    if (!item.opts) item.opts = {};
    var opt = item.opts;
    function curMod() {
      var m = board.mounts.get(item.id);
      return (m && m.mod) || null;
    }
    function curHSV() {
      var m = curMod();
      var c = m && m.current ? m.current() : null;
      return c || { h: 0.08, s: 0.62, v: 0.42 };
    }

    box.appendChild(H('h3', null, '取色器形状'));
    var sgrid = H('div', 'fv-shapegrid');
    var cards = [];
    var modelChips = [];
    var qPanel = null;
    function syncUI() {
      var editable = opt.shape === 'square' || opt.shape === 'wide';
      var cur = curHSV();
      cards.forEach(function (c) {
        var id = c.getAttribute('data-shape');
        c.classList.toggle('on', id === opt.shape);
        var cv = c.querySelector('canvas');
        if (cv && KB.paintFiveMini) KB.paintFiveMini(cv, id, opt.model, cur.h, cur.s, cur.v);
      });
      modelChips.forEach(function (p) {
        p[1].classList.toggle('on', editable && opt.model === p[0]);
        p[1].classList.toggle('off', !editable);
        p[1].disabled = !editable;
      });
    }
    function afterPickerChanged() {
      var m = curMod();
      if (m && m.quantRefresh) m.quantRefresh();
      if (qPanel) qPanel.refresh();
      syncUI();
    }
    (KB.FIVE_SHAPES || [['triangle', '三角'], ['square', '方块'], ['wide', '宽幅'], ['circle', '圆形']]).forEach(function (pair) {
      var id = pair[0], name = pair[1];
      var b = H('button', 'fv-shapecard' + (opt.shape === id ? ' on' : ''));
      b.type = 'button';
      b.setAttribute('data-shape', id);
      var cv = document.createElement('canvas');
      b.appendChild(cv);
      b.appendChild(H('span', null, name));
      b.addEventListener('click', function () {
        if (opt.shape === id) return;
        var m = curMod();
        if (m && m.setShape) m.setShape(id); else opt.shape = id;
        afterPickerChanged();
        board.save();
        if (KB.buzz) KB.buzz(8);
      });
      sgrid.appendChild(b);
      cards.push(b);
    });
    box.appendChild(sgrid);

    box.appendChild(H('h3', null, '取色器模型'));
    var mrow = H('div', 'seg seg4 fv-model-seg');
    var names = KB.FIVE_MODEL_NAMES || { hsv: { name: 'HSV' }, vhsv: { name: 'v-HSV' }, hsl: { name: 'HSL' }, hsy: { name: "HSY'" } };
    (KB.FIVE_MODELS || ['hsv', 'vhsv', 'hsl', 'hsy']).forEach(function (id) {
      var b = H('button', '', names[id] ? names[id].name : id);
      b.type = 'button';
      b.addEventListener('click', function () {
        if (opt.shape !== 'square' && opt.shape !== 'wide') return;
        if (opt.model === id) return;
        var m = curMod();
        if (m && m.setPickerModel) m.setPickerModel(id); else opt.model = id;
        afterPickerChanged();
        board.save();
        if (KB.buzz) KB.buzz(8);
      });
      mrow.appendChild(b);
      modelChips.push([id, b]);
    });
    box.appendChild(mrow);
    box.appendChild(H('div', 'hintline',
      '方块和宽幅可选 HSV / v-HSV / HSL / HSY\'；三角和圆形固定 HSV。量化条默认跟着取色器模型走。'));

    box.appendChild(H('h3', null, '量化拾色器'));
    qPanel = colorBarsPanel(box, item, opt.quant, {
      getMod: curMod,
      linkAlwaysOn: true,
      independentHint: '独立设置时，量化条默认跟着取色器模型走；在下面点任意一个色彩模型就固定用它，点「跟随文档」再切回跟文档。',
      onModel: function (id) {
        var m = curMod();
        if (m && m.setQuantModel) m.setQuantModel(id);
      },
      onRefresh: function () {
        var m = curMod();
        if (m && m.quantRefresh) m.quantRefresh();
      },
    });

    box.appendChild(H('h3', null, '色带与色板'));
    palettePanel(box, item, opt, {
      independent: true,
      getMod: curMod,
      curLabel: '右侧快捷色带色板',
      capOf: function () { return 8; },
      capLine: function (p, cap, view) {
        return view.count + ' 色 · 右侧色带显示前 ' + Math.min(view.count, cap) + ' 个（不影响全局色板）';
      },
      overflowText: function (cap) {
        return '色板里的颜色比色带多，右侧色带只显示前 ' + cap + ' 个。想换后面的，可在下面长按删掉前几个（只动这个色板）。';
      },
      pickTitle: '色带显示哪个色板（只改这一块五合一）',
      newHint: '新建的色板写进 Krita 的 palettes 目录，并直接给这块五合一的色带用；不会把你电脑全局当前色板改掉。',
      histTitle: '历史色彩（只读）',
      histHint: 'Krita 原生历史色彩：最近真正画过的颜色，新的在前、自动去重，最多 64 个；右侧色带只取前 8 个。点色带只会换前景色，不算用过、不会改历史。',
      emptyHint: '这个色板还是空的——回到模块切到色彩页，点右侧色带空白格就能把当前色收进它。',
    });
    box.appendChild(H('div', 'hintline',
      '右侧快捷色带默认读历史色彩；在这里选其它色板，只换这一块五合一的色带。' +
      '在模块上长按右侧色带（0.45 秒）或点左下「···」菜单底部的「色带色板」也能直接换。'));

    box.appendChild(H('h3', null, '快捷笔刷位'));
    var slotsWrap = H('div', 'fv-slotsedit');
    var pdata = null;
    function findThumb(name) {
      var it = (pdata && pdata.items) || [];
      for (var i = 0; i < it.length; i++) if (it[i].name === name) return it[i];
      return null;
    }
    function rebuildSlots() {
      slotsWrap.innerHTML = '';
      for (var i = 0; i < 8; i++) {
        (function (idx) {
          var name = (opt.slots && opt.slots[idx]) || '';
          var btn = H('button', 'fv-slotedit');
          btn.type = 'button';
          var th = H('div', 'se-thumb');
          var it = name ? findThumb(name) : null;
          if (it && it.thumb) {
            var im = document.createElement('img');
            im.src = it.thumb; im.alt = ''; im.decoding = 'async';
            th.appendChild(im);
          } else {
            th.textContent = name ? '✎' : '+';
          }
          btn.appendChild(th);
          var tx = H('div', 'se-txt');
          tx.appendChild(H('span', 'se-k',
            (idx < 4 ? '大小页' : '不透明度页') + ' · 第 ' + ((idx % 4) + 1) + ' 格'));
          tx.appendChild(H('span', 'se-n', name || '未绑定'));
          btn.appendChild(tx);
          if (name) {
            var x = H('span', 'se-x', '×');
            x.title = '清空此位';
            x.addEventListener('click', function (ev) {
              ev.stopPropagation();
              if (opt.slots) delete opt.slots[idx];
              board.save();
              var m = curMod();
              if (m && m.quickChanged) m.quickChanged();
              rebuildSlots();
              if (KB.buzz) KB.buzz(10);
            });
            btn.appendChild(x);
          }
          btn.addEventListener('click', function () {
            if (!ctx.pickPreset) return;
            var title = (idx < 4 ? '大小页' : '不透明度页') + ' · 第 ' + ((idx % 4) + 1) + ' 格';
            ctx.pickPreset(idx, name || null, function (pick) {
              if (!opt.slots) opt.slots = [];
              if (pick === null) delete opt.slots[idx]; else opt.slots[idx] = pick;
              board.save();
              var m = curMod();
              if (m && m.quickChanged) m.quickChanged();
              rebuildSlots();
            }, title);
          });
          slotsWrap.appendChild(btn);
        })(i);
      }
    }
    rebuildSlots();
    box.appendChild(slotsWrap);
    box.appendChild(H('div', 'hintline',
      '点一格直接打开笔刷预设目录更换，点 × 清空。模块里：点已绑定的位直接切换笔刷，点空位或长按 0.6 秒会开同一个目录。'));

    syncUI();
    if (KB.loadPresets) {
      KB.loadPresets(false).then(function (d) {
        pdata = d;
        if (document.body.contains(slotsWrap)) rebuildSlots();
      }).catch(function () {});
    }
  }

  /* ---------- 动作选择器 ---------- */

  // Krita 的动作 id 都带前缀（edit_undo / view_zoom_in / layer_new…），
  // 按前缀归类比一条平铺长列表好找得多。
  var ACTION_GROUPS = [
    ['edit', '编辑'], ['view', '视图'], ['layer', '图层'], ['image', '图像'],
    ['file', '文件'], ['filter', '滤镜'], ['tool', '工具'],
    ['select', '选择'], ['deselect', '选择'], ['brush', '笔刷'],
    ['color', '颜色'], ['palette', '颜色'],
    ['script', '脚本'], ['window', '窗口'], ['settings', '设置'],
    ['format', '格式'], ['help', '帮助'],
  ];

  function actionGroup(id) {
    var s = String(id || '');
    for (var i = 0; i < ACTION_GROUPS.length; i++) {
      var p = ACTION_GROUPS[i][0];
      if (s === p || s.indexOf(p + '_') === 0) return ACTION_GROUPS[i][1];
    }
    return '其他';
  }

  function pickAction(entry, cb) {
    toast('正在取 Krita 动作列表…');
    link.cmd('actions.get', {}, 6000).then(function (list) {
      var box = document.createElement('div');
      box.appendChild(H('h3', null, '绑定动作（' + (list ? list.length : 0) + ' 个）'));

      var input = document.createElement('input');
      input.type = 'text';
      input.placeholder = '搜索，例如 反转 / 图层 / 选区';
      box.appendChild(input);
      box.appendChild(H('div', 'hintline', '不搜索时按分类收起，点分类展开。'));

      var listEl = H('div', 'picker-list');
      box.appendChild(listEl);

      var appRows = [
        { kind: 'app', id: 'focus', label: '专注模式' },
        { kind: 'app', id: 'layers', label: '打开图层' },
      ];

      function rowOf(label, sub, onPick) {
        var row = H('div', 'picker-item');
        row.appendChild(H('div', 'fee', label));
        row.appendChild(H('div', 'ids', sub));
        row.addEventListener('click', onPick);
        return row;
      }

      function draw(kw) {
        listEl.innerHTML = '';
        var hitsApp = appRows.filter(function (a) {
          return !kw || a.label.indexOf(kw) >= 0;
        });
        if (hitsApp.length) {
          var ga = H('div', 'pgroup open');
          var ha = H('button', 'phead');
          ha.appendChild(H('span', 'pn', '应用内'));
          ha.appendChild(H('i', 'pc', hitsApp.length));
          var ba = H('div', 'pbody');
          hitsApp.forEach(function (a) {
            ba.appendChild(rowOf(a.label, '应用', function () {
              cb({ kind: 'app', id: a.id, label: a.label });
              sheet.close();
            }));
          });
          ga.appendChild(ha);
          ga.appendChild(ba);
          ha.addEventListener('click', function () { ga.classList.toggle('open'); });
          listEl.appendChild(ga);
        }

        // 按分类分桶
        var buckets = {}, order = [];
        (list || []).forEach(function (a) {
          if (kw && a.label.indexOf(kw) < 0 && a.id.indexOf(kw) < 0) return;
          var g = actionGroup(a.id);
          if (!buckets[g]) { buckets[g] = []; order.push(g); }
          buckets[g].push(a);
        });
        // 搜索时把所有命中的分类都摊开，不然还得一个个点
        var forceOpen = !!kw;

        order.forEach(function (name) {
          var items = buckets[name];
          var g = H('div', 'pgroup' + (forceOpen || name === '编辑' ? ' open' : ''));
          var head = H('button', 'phead');
          head.appendChild(H('span', 'pn', name));
          head.appendChild(H('i', 'pc', items.length));
          var body = H('div', 'pbody');
          items.slice(0, 120).forEach(function (a) {
            body.appendChild(rowOf(a.label, a.id, function () {
              cb({ kind: 'krita', id: a.id, label: a.label });
              sheet.close();
            }));
          });
          if (items.length > 120) {
            body.appendChild(H('div', 'hintline', '还有 ' + (items.length - 120) + ' 个，搜一下更准'));
          }
          head.addEventListener('click', function () { g.classList.toggle('open'); });
          g.appendChild(head);
          g.appendChild(body);
          listEl.appendChild(g);
        });

        if (!listEl.children.length) {
          listEl.appendChild(H('div', 'hintline', '没有匹配的动作'));
        }
      }

      draw('');
      input.addEventListener('input', function () { draw(input.value.trim()); });
      sheet.open(box);
    }).catch(function (e) {
      toast('拿不到动作列表：' + (e && e.message ? e.message : e));
    });
  }

  /* ---------- 手势：空白处左滑出图层 ---------- */

  var boardEl = $('board');
  var swipe = null;

  boardEl.addEventListener('pointerdown', function (e) {
    if (e.target.closest('[data-drag]') || e.target.closest('.mod') || e.target.closest('.slot')) {
      swipe = null;
      return;
    }
    swipe = { x: e.clientX, y: e.clientY };
  }, true);

  boardEl.addEventListener('pointerup', function (e) {
    if (!swipe) return;
    var dx = e.clientX - swipe.x;
    var dy = e.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dy) > 55 || Math.abs(dx) < 64) return;
    if (dx < 0) {
      layersPanel.open();
      link.cmd('layers.get').catch(function () {});
    } else if (layersPanel.isOpen()) {
      layersPanel.close();
    }
  });

  boardEl.addEventListener('pointercancel', function () { swipe = null; });

  $('btnLayers').addEventListener('click', function () {
    presetsPanel.close();          // 两个抽屉互斥，别叠在一起
    layersPanel.toggle();
    if (layersPanel.isOpen()) link.cmd('layers.get').catch(function () {});
  });

  /* ---------- 连接状态 ---------- */

  var dot = $('dot'), connTxt = $('connTxt'), rttEl = $('rtt');

  /* 首次连接遮罩：没连上之前必须有东西看、有按钮按，不能黑着屏干等 */
  var bootEl = $('boot'), bootMsgEl = $('bootMsg'), bootSubEl = $('bootSub');
  var bootRetry = $('bootRetry'), bootStop = $('bootStop');
  var lostbar = $('lostbar'), lostMsg = $('lostMsg'), lostRetry = $('lostRetry');
  var everConnected = false;

  function bootShow(msg, sub) {
    bootEl.classList.remove('off');
    bootMsgEl.textContent = msg;
    bootSubEl.textContent = sub || '';
  }
  function bootHide() { bootEl.classList.add('off'); }

  link.on('open', function () {
    everConnected = true;
    bootHide();
    lostbar.hidden = true;
  });

  link.on('retry', function (e) {
    var secs = Math.max(1, Math.round((e && e.wait || 0) / 1000));
    if (everConnected) {
      lostMsg.textContent = '连接断了，' + secs + ' 秒后重连…';
      lostbar.hidden = false;
      return;
    }
    bootShow('连不上 Krita，正在重试…',
      '第 ' + (e && e.n || 1) + ' 次 · ' + secs + ' 秒后再试\n' + location.host);
    bootRetry.hidden = true;
    bootStop.hidden = false;
  });

  link.on('close', function (e) {
    if (e && e.manual) {
      bootShow('已停止连接', '检查手机上填的地址，以及电脑上的 Krita 是否开着\n' + location.host);
      bootRetry.hidden = false;
      bootStop.hidden = true;
      return;
    }
    if (everConnected) {
      lostMsg.textContent = '连接断了，正在重连…';
      lostbar.hidden = false;
    }
  });

  bootStop.addEventListener('click', function () { link.abort(); });
  bootRetry.addEventListener('click', function () {
    bootShow('正在连接 Krita…', location.host);
    bootRetry.hidden = true;
    bootStop.hidden = false;
    link.resume();
  });
  lostRetry.addEventListener('click', function () {
    lostbar.hidden = true;
    link.resume();
  });

  // 连上声做 1.2 秒去重：弱网下可能连断连开，不然「叮咚叮咚」会连成一串
  var lastConnSfx = 0;
  link.on('open', function () {
    ctx.connected = true;
    dot.className = 'dot on';
    connTxt.textContent = '已连接';
    // 连上 / 掉线各给一声：手机放在桌上不用看屏幕也知道链路变了
    // （第一次连接时音频上下文还没被手势唤醒，这一声会哑掉，不影响）
    var now = Date.now();
    if (KB.sfx && now - lastConnSfx > 1200) { lastConnSfx = now; KB.sfx.play('connect'); }
  });

  link.on('close', function (e) {
    ctx.connected = false;
    dot.className = 'dot off';
    connTxt.textContent = (e && e.manual) ? '未连接' : '重连中';
    rttEl.textContent = '—';
    // 只在「刚才还连着」这一下响。重连失败、初次连不上都不响 ——
    // 否则关掉 Krita 之后每次重试都报一声掉线，声音会一直响到关掉页面。
    if (KB.sfx && e && e.wasConnected && !e.manual) KB.sfx.play('lost');
  });

  link.on('welcome', function (msg) {
    ctx.modes = msg.modes || [];
    // 插件版本号：新版本提醒拿它和最新 Release 比，设置页也会显示
    ctx.plugin = msg.plugin || '';
    // 后端如果带参数表，旋钮/滑块就能绑到更多项
    if (msg.params && msg.params.length) {
      ctx.paramDefs = msg.params;
      ctx.paramSupported = true;
    }
    // 模块清单以后端为准：连上就重建托盘
    if (msg.registry && KB.applyRegistry(msg.registry)) {
      if (KB.rebuildTray) KB.rebuildTray();
      // 清单到了才认识各个模块 —— 首次连接在这里载入布局，
      // 首启选择页还开着就先别装默认，等用户选完再按对应模式载入
      if (!layoutLoaded && gateEl.hidden) layoutLoaded = board.load();
    } else {
      // 老插件不会带这份清单。说清楚是后端旧了，别让人以为是页面坏了
      if (KB.rebuildTray) KB.rebuildTray('后端没有提供模块清单，请在 Krita 里重新加载 kriboard 插件');
    }
    loadModes().then(function () { eachLayers(function (p) { p.render(); }); });
    // 别指望服务器一定会推图层树，连上就自己拉一次
    link.cmd('layers.get', {}, 5000).then(function (ret) {
      if (!ret || !ret.list) return;
      ctx.layers = ret.list;
      ctx.activeLayer = ret.active;
      setLayerData(ret);
      board.update(state);
    }).catch(function () {});
  });

  link.on('rtt', function (ms) { rttEl.textContent = ms + 'ms'; });

  link.on('state', function (msg) {
    // 前端 js 改过就自己刷新一次：手机是 WebView，切后台再回来不会重新拉
    // 文件，不主动 reload 的话改完界面永远停在旧版。版本号是 PC 那边给的
    // 前端文件时间戳，第一次收到只记下，之后对不上才刷。
    if (msg.ui) {
      if (KB.UI_VER && msg.ui !== KB.UI_VER) { location.reload(); return; }
      KB.UI_VER = msg.ui;
    }
    if (msg.brush) state.brush = msg.brush;
    if (msg.params) state.params = msg.params;
    // 量程是后端每帧按当前笔刷算的：用户在 Krita 里把笔刷设到 3000，
    // 这里收到 [1,3301] 之后滑块/旋钮要立刻换刻度，否则永远卡在握手时的 2000。
    if (msg.range) state.range = msg.range;
    if (msg.color) state.color = msg.color;
    if (msg.doc !== undefined) state.doc = msg.doc;
    // 这三个之前漏在这里了：模块的 update 读 state.colorsel / picker，
    // 但累积对象从来没把它们拼进去，于是「跟随文档」这类逻辑一直是死的。
    if (msg.picker) state.picker = msg.picker;
    if (msg.colorsel) state.colorsel = msg.colorsel;
    if (msg.pal) state.pal = msg.pal;
    if (msg.toolkit) state.toolkit = msg.toolkit;
    if (msg.preset !== undefined) state.preset = msg.preset;
    state.focus = !!msg.focus;
    state.active_layer = msg.active_layer;
    ctx.activeLayer = msg.active_layer;
    eachLayers(function (p) { p.setActive(msg.active_layer); });
    board.update(state);
  });

  link.on('layers', function (msg) {
    ctx.layers = msg.list || [];
    ctx.activeLayer = msg.active;
    setLayerData(msg);
    board.update(state);
  });

  /* ---------- 新版本提醒 ----------
     插件版本落后于 GitHub 最新 Release 时，后端会推 update 消息（国内走 gh-proxy）。
     这里只做两件事：连上后第一次收到就弹一次提醒卡；设置页「版本与更新」里还能再看。 */
  var updEl = $('upd');
  var updInfo = null;         // 最近一次检查结果
  var updAutoShown = '';      // 这次打开页面已经自动弹过的版本
  var updChecking = false;    // 设置页点了「检查更新」，正在等结果
  // 「忽略本次更新」：后端新 op update.ignore 落盘（重开记住、多端同步）；
  // 后端还没重启时先用本机 localStorage 记住，重启后自动并轨到服务端。
  var UPD_IGN_KEY = 'kriboard.updIgnore.v1';
  var updLocalIgnored = '';
  try { updLocalIgnored = localStorage.getItem(UPD_IGN_KEY) || ''; } catch (e) {}
  var updServerIgnore = false;
  var updManualView = false;

  function ignoredTag() { return updServerIgnore ? String((updInfo && updInfo.ignored) || '') : updLocalIgnored; }
  function isUpdIgnored(info) {
    if (!info || !info.ok || !info.hasUpdate || !info.latest) return false;
    var t = ignoredTag();
    return !!t && t.toLowerCase() === String(info.latest).toLowerCase();
  }
  function setUpdIgnored(tag) {
    tag = String(tag || '').replace(/^v/i, '');
    updLocalIgnored = tag;
    try {
      if (tag) localStorage.setItem(UPD_IGN_KEY, tag);
      else localStorage.removeItem(UPD_IGN_KEY);
    } catch (e) {}
    if (tag) hideUpd();
    else updAutoShown = '';
    if ($('settingsPage').classList.contains('on')) renderSettings();
    link.cmd('update.ignore', { tag: tag, clear: !tag }, 4000).then(function (ret) {
      // 只有后端确实回过完整检查结果（带 latest 与 ignored）才切服务端权威；
      // 后端还没查过更新时 ret.info 是 pending，不能拿它把当前卡片信息冲掉。
      if (ret && ret.info && ret.info.latest && 'ignored' in ret.info) {
        updServerIgnore = true;
        updInfo = ret.info;
        if (isUpdIgnored(updInfo) && !updManualView) hideUpd();
      }
      if ($('settingsPage').classList.contains('on')) renderSettings();
    }).catch(function () { /* 老后端未重启：本地 localStorage 这份已经生效 */ });
  }

  function kindLabel(info) {
    if (info && info.kindLabel) return info.kindLabel;
    var k = (info && info.kind) || 'regular';
    return ({ regular: '常规更新', fix: '修复更新', enhance: '增强版' })[k] || '常规更新';
  }

  // 安卓外壳（v69 起）报版本号；桌面浏览器 / 老外壳没有这个方法，返回 0
  function appVerCode() {
    try {
      if (window.KBNative && typeof KBNative.appVersionCode === 'function') {
        return parseInt(KBNative.appVersionCode(), 10) || 0;
      }
    } catch (e) { /* 忽略 */ }
    return 0;
  }

  // APP 版本名：v73（0.1.1-fresh-1231）起外壳直接回真实 versionName；老外壳退回已知代号
  function appVerLabel() {
    try {
      if (window.KBNative && typeof KBNative.appVersionName === 'function') {
        var vn = String(KBNative.appVersionName() || '');
        if (vn) return vn;
      }
    } catch (e) { /* 忽略 */ }
    return appVerCode() === 72 ? '0.1.0-fresh' : 'beta3';
  }

  function fmtStamp(sec) {
    if (!sec) return '';
    var d = new Date(sec * 1000);
    if (isNaN(d.getTime())) return '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function verRow(k, v) {
    var r = H('div', 'verrow');
    r.appendChild(H('span', 'verk', k));
    r.appendChild(H('b', 'verv', v));
    return r;
  }

  function updFill(info) {
    var kind = info.kind || 'regular';
    var kb = $('updKind');
    kb.textContent = kindLabel(info);
    kb.className = 'upd-kind ' + kind;
    $('updVer').textContent = 'v' + (info.latest || '—');
    $('updSum').textContent = info.summary || '这一版没有附带公告。';
    $('updCur').textContent = info.current || ctx.plugin || '—';
    $('updNew').textContent = 'v' + (info.latest || '—');
    var names = (info.assets || []).map(function (a) { return a && a.name; }).filter(Boolean);
    var tip = '电脑端插件与安卓 APP 要一起升级。';
    if (names.length) tip = '本次发布：' + names.join(' · ') + '。' + tip;
    $('updTip').textContent = tip;
    var a = $('updLink');
    if (info.url) { a.href = info.url; a.hidden = false; } else { a.hidden = true; }
    var ign = isUpdIgnored(info);
    $('updTitle').textContent = ign ? '新版本提醒（已忽略自动提醒）' : '发现新版本';
    if ($('updIgnore')) $('updIgnore').textContent = ign ? '取消忽略' : '忽略本次更新';
  }

  function showUpd(manual) {
    if (!updInfo || !updInfo.ok || !updInfo.hasUpdate) return;
    updManualView = !!manual;
    updFill(updInfo);
    updEl.classList.add('on');
  }
  function hideUpd() { updEl.classList.remove('on'); }

  $('updOk').addEventListener('click', hideUpd);
  $('updX').addEventListener('click', hideUpd);
  if ($('updIgnore')) $('updIgnore').addEventListener('click', function () {
    if (!updInfo) return;
    var wasIgn = isUpdIgnored(updInfo);
    setUpdIgnored(wasIgn ? '' : updInfo.latest);
    hideUpd();
    toast(wasIgn ? '已取消忽略；若此版本仍未安装，重开会再提醒' : '已忽略本次更新；下个更新版本发布时会再提醒');
  });
  updEl.addEventListener('click', function (e) { if (e.target === updEl) hideUpd(); });

  link.on('update', function (msg) {
    if (!msg) return;
    updInfo = msg;
    if ('ignored' in msg) updServerIgnore = true;
    updChecking = false;
    if (isUpdIgnored(msg) && updEl.classList.contains('on') && !updManualView) hideUpd();
    if (msg.ok && msg.hasUpdate && !isUpdIgnored(msg) && updAutoShown !== msg.latest) {
      updAutoShown = msg.latest;
      showUpd(false);
    }
    if ($('settingsPage').classList.contains('on')) renderSettings();
  });

  $('btnEdit').addEventListener('click', function () {
    board.setEdit(!board.editing);
  });

  /* ---------- 屏幕常亮（要求安全上下文，http 局域网下会失败） ---------- */

  function keepAwake() {
    if (!('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').catch(function () {});
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') keepAwake();
  });
  keepAwake();

  // 调试钩子：#layers / #edit / #props / #modes 直接打开对应界面，方便截图和现场排查
  var hook = location.hash.replace('#', '');
  if (hook) {
    document.body.classList.add('debug');
    setTimeout(function () {
      if (hook === 'layers') {
        layersPanel.open();
        link.cmd('layers.get').catch(function () {});
      } else if (hook === 'edit') {
        board.setEdit(true);
      } else if (hook === 'tablet') {
        // 平板布局预览：强制切到 12×7，方便大屏截图
        KB.setDeviceMode('tabletL');
        board.setMode('tabletL');
        if (KB.rebuildTray) KB.rebuildTray();
        if (!board.layout) board.load();
      } else if (hook === 'phoneL' || hook === 'tabletP') {
        // 新方向预览：强制切到对应状态
        var hm = hook;
        KB.setDeviceMode(hm);
        board.setMode(hm);
        if (KB.rebuildTray) KB.rebuildTray();
        if (!board.layout) board.load();
      } else if (hook === 'blank') {
        // 空白模块基预览：整片空格 + 托盘，不写进 localStorage
        board.layout = { v: 4, cols: board.cols, rows: board.rows, items: [] };
        board.render();
        board.setEdit(true);
      } else if (hook === 'specs') {
        // 规格预览：所有尺寸摆一遍，方便看竖版滑块、紧凑图层条长什么样
        board.layout = { v: 4, cols: board.cols, rows: board.rows, items: [
          { id: 'sa', type: 'actions', x: 0, y: 0, w: 1, h: 1, opts: { items: [
            { kind: 'krita', id: 'edit_undo', label: '撤销' }] } },
          { id: 's1', type: 'slider', x: 1, y: 0, w: 3, h: 1, opts: { bind: 'brush.opacity', label: '不透明度', unit: '%' } },
          { id: 's2', type: 'slider', x: 0, y: 1, w: 1, h: 4, opts: { bind: 'brush.size', label: '大小', scale: 'log', unit: 'px' } },
          { id: 's3', type: 'colorwheel', x: 1, y: 1, w: 2, h: 2, opts: {} },
          { id: 's4', type: 'slider', x: 3, y: 1, w: 1, h: 2, opts: { bind: 'brush.flow', label: '流量', unit: '%' } },
          { id: 's5', type: 'layerstrip', x: 1, y: 3, w: 2, h: 1, opts: {} },
          { id: 's6', type: 'slider', x: 1, y: 4, w: 2, h: 1, opts: { bind: 'canvas.zoom', label: '画布缩放', unit: '%' } },
          { id: 's7', type: 'layerstrip', x: 3, y: 3, w: 1, h: 1, opts: {} },
        ] };
        board.render();
      } else if (hook === 'metrics') {
        // 布局排查：把真实视口和算出来的格子尺寸写在顶栏上，截图就能看
        setTimeout(function () {
          board.setEdit(true);          // 量编辑态（托盘占位）的真实数字
          setTimeout(function () {
            var b = $('board'), g = $('grid');
            var r = g.getBoundingClientRect();
            var de = document.documentElement;
            connTxt.textContent = 'E vw' + window.innerWidth + ' vh' + window.innerHeight +
              ' b' + b.clientWidth + 'x' + b.clientHeight +
              ' cell' + board.cell +
              ' g' + Math.round(r.width) + 'x' + Math.round(r.height) + '@' + Math.round(r.top) +
              ' scr' + de.scrollHeight + '/' + de.clientHeight;
            connTxt.style.fontSize = '9px';
          }, 120);
        }, 700);
      } else if (hook === 'modes') {
        layersPanel.open();
        link.cmd('layers.get').then(function (ret) {
          if (ret && ret.list && ret.list.length) {
            var l = ret.list[1] || ret.list[0];
            layersPanel.showModes(l);
          }
        }).catch(function () {});
      } else if (hook === 'props') {
        layersPanel.open();
        link.cmd('layers.get').then(function (ret) {
          if (ret && ret.list && ret.list.length) layersPanel.showProps(ret.list[1] || ret.list[0]);
        }).catch(function () {});
      }
    }, 900);
  }

  // 禁掉双指/双击缩放：Android 上 user-scalable=no 常常被忽略，
  // 手一撑在画布上整页就被拉远，控件位置全乱
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (t) {
    document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false });
  });
  document.addEventListener('touchmove', function (e) {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  }, { passive: false });

  // Android 的边缘手势：从屏幕左右边缘开始的横滑，Chrome 会当成历史前进 / 后退，
  // 取色器或抓手拖到边上就把整页带走了。这里在边缘 16px 内先把触摸吃掉，
  // 浏览器判定这次触摸归页面处理，就不会启动 edge-swipe。
  // （pointer 事件不受影响，模块照样能拖。）
  // 注意：Android 系统级的「手势导航」由 SystemUI 在应用层之上拦截，网页拦不住，
  // 那部分只能靠换三键导航或游戏空间的沉浸模式。
  (function guardEdges() {
    var EDGE = 16;
    // 竖着滚的列表放行：它们本来就靠垂直滑动，不会触发水平 edge-swipe，
    // 硬拦反而让贴边的那 16px 滚不动
    var SCROLLERS = '.layer-list,.sheet-body,.picker-list,.modegroups';
    function near(e) {
      var t = e.touches;
      if (!t || t.length !== 1) return false;
      var x = t[0].clientX;
      return x <= EDGE || x >= window.innerWidth - EDGE;
    }
    function inScroller(e) {
      var t = e.target;
      return !!(t && t.closest && t.closest(SCROLLERS));
    }
    function guard(e) {
      if (inScroller(e)) return;
      if (near(e)) e.preventDefault();
    }
    document.addEventListener('touchstart', guard, { passive: false });
    document.addEventListener('touchmove', guard, { passive: false });
  })();

  /* ---------- 性能守护 ----------
     这块面板在弱一点的机器上卡，问题不在 JS：CPU 闲着，帧却掉了。
     真正吃掉帧时间的是「模糊」——旋钮光晕、模块投影、键帽的远阴影、
     玻璃档的 backdrop-filter，一帧要光栅几十上百次。
     所以这里在手指按下后的两秒里采一下帧间隔：持续掉帧就自动切到
     省电外观（去掉所有模糊，保留硬边和描边，看起来只是没那么"亮"），
     连续几次跑满 60 帧再切回去。
     只在指针按下后才挂 rAF，静止时不跑循环，别为了省电反而更费电。 */
  var PERFKEY = 'kriboard.perf.v1';        // auto | eco | full
  var perfPref = 'auto';
  try { perfPref = localStorage.getItem(PERFKEY) || 'auto'; } catch (e) { /* 忽略 */ }
  if (perfPref !== 'eco' && perfPref !== 'full') perfPref = 'auto';
  var ecoOn = false, ecoSlow = 0, ecoFast = 0;

  function applyPerf() {
    var root = document.documentElement;
    var on = perfPref === 'eco' || (perfPref === 'auto' && ecoOn);
    if (on) root.setAttribute('data-perf', 'eco');
    else root.removeAttribute('data-perf');
    if (KB.perf) {
      KB.perf.mode = perfPref;
      KB.perf.eco = on;
    }
  }

  function setPerfPref(p) {
    perfPref = (p === 'eco' || p === 'full') ? p : 'auto';
    ecoOn = false;
    ecoSlow = ecoFast = 0;
    try { localStorage.setItem(PERFKEY, perfPref); } catch (e) { /* 忽略 */ }
    applyPerf();
  }

  KB.perf = { mode: perfPref, eco: false, set: setPerfPref };

  var perfSampling = false;
  function sampleFrame() {
    if (perfSampling || perfPref !== 'auto') return;
    perfSampling = true;
    var frames = 0, slow = 0, last = 0, stopAt = 0;
    function tick(ts) {
      if (!stopAt) stopAt = ts + 1800;
      if (last && ts > last) {
        var dt = ts - last;
        if (dt > 2 && dt < 120) {          // 超过 120ms 当切后台/系统卡顿，不计
          frames++;
          if (dt > 20) slow++;             // 20ms 以下算跟手，超过就是掉帧
        }
      }
      last = ts;
      if (ts >= stopAt || frames >= 110) {
        perfSampling = false;
        if (frames < 18) return;           // 样本太少不做判断
        var ratio = slow / frames;
        if (ratio > 0.3) { ecoSlow++; ecoFast = 0; }
        else if (ratio < 0.08) { ecoFast++; ecoSlow = 0; }
        if (!ecoOn && ecoSlow >= 1) { ecoOn = true; applyPerf(); }
        else if (ecoOn && ecoFast >= 3) { ecoOn = false; applyPerf(); }
        return;
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  document.addEventListener('pointerdown', function () {
    setTimeout(sampleFrame, 40);
  }, { passive: true, capture: true });
  applyPerf();

  /* ---------- 外壳旋转下的长列表滚动 ----------
     平板锁竖屏时，外壳把 iframe 整体转了 90°：视觉上是横屏，可 iframe 内部的
     原生滚动不知道这件事。手指在屏幕上往上推，在内部坐标系里是横向，
     纵向容器（设置页、模块设置面板、图层列表）一动不动——这就是「设置页拖不动」。
     这里在旋转状态下接管 pointer，把手势先换回内部坐标，再自己改 scrollTop。
     抬手即停，不补惯性（滑条惯性没必要，停了就是停了）。
     直连（没旋转）时完全不接管，交给浏览器原生滚，手感最好。 */
  (function panScroll() {
    var SEL = '#setBody,#sheetBody,.layer-list,.picker-list,.modegroups';
    var el = null, pid = null, lx = 0, rot = 0;

    function viewRot() {
      if (window.parent === window) return 0;
      try {
        var f = window.parent.document.getElementById('frame');
        if (!f) return 0;
        var t = window.parent.getComputedStyle(f).transform;
        if (!t || t === 'none') return 0;
        var m = /matrix\(([-\d.]+),\s*([-\d.]+)/.exec(t);
        if (!m) return 0;
        var deg = Math.atan2(parseFloat(m[2]), parseFloat(m[1])) * 180 / Math.PI;
        if (Math.abs(deg) < 0.5) return 0;
        return deg > 0 ? 90 : -90;
      } catch (e) { return 0; }
    }

    document.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;       // 桌面用滚轮，别抢
      if (e.button != null && e.button !== 0) return;
      var tg = e.target;
      if (!tg || !tg.closest) return;
      if (tg.closest('input,.volrange')) return;   // 拖音量条时别跟着滚
      var node = tg.closest(SEL);
      if (!node) return;
      rot = viewRot();
      if (!rot) return;                            // 没旋转：原生滚动更顺
      el = node; pid = e.pointerId; lx = e.clientX;
    }, true);

    document.addEventListener('pointermove', function (e) {
      if (!el || e.pointerId !== pid) return;
      var dx = e.clientX - lx;
      lx = e.clientX;
      var iy = rot === 90 ? -dx : dx;              // 屏幕横向 → 内部纵向
      if (Math.abs(iy) < 0.5) return;
      el.scrollTop -= iy;
    }, { passive: true, capture: true });

    function end(e) {
      if (!el || (e.pointerId != null && e.pointerId !== pid)) return;
      el = null; pid = null;
    }
    document.addEventListener('pointerup', end, true);
    document.addEventListener('pointercancel', end, true);
  })();

  link.connect();
  board.update(state);
})();
