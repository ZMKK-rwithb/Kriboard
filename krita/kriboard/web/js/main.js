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
     预设是几段渐变，自定义是压缩过的 dataURL。
     dataURL 直接进 localStorage：先缩到 1440 宽、JPEG .86，一张 200~400KB */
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
  function curWall() {
    try { return localStorage.getItem(WALLKEY) || 'none'; } catch (e) { return 'none'; }
  }
  function wallCss(id) {
    if (!id || id === 'none') return 'none';
    if (id.indexOf('data:') === 0) return 'url("' + id + '")';
    for (var i = 0; i < WALLS.length; i++) if (WALLS[i][0] === id) return WALLS[i][2];
    return 'none';
  }
  function applyWall(id) {
    var root = document.documentElement;
    document.body.style.setProperty('--wall', wallCss(id));
    if (!id || id === 'none') root.removeAttribute('data-wall');
    else root.setAttribute('data-wall', '1');
    try { localStorage.setItem(WALLKEY, id || 'none'); } catch (e) { /* 忽略 */ }
  }
  applyWall(curWall());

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

  /* ---------- 反馈 ---------- */

  var toastEl = $('toast'), toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 1800);
  }

  KB.haptics = true;
  KB.buzz = function (ms) {
    if (!KB.haptics) return;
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

  var sheetEl = $('sheet'), sheetBody = $('sheetBody');
  var sheet = {
    open: function (node) {
      sheetBody.innerHTML = '';
      sheetBody.appendChild(node);
      sheetEl.classList.add('on');
    },
    close: function () { sheetEl.classList.remove('on'); },
  };
  sheetEl.querySelector('.sheet-grip').addEventListener('click', function () { sheet.close(); });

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
    onSlotTap: function () { toast('从下面把模块拖到空格里'); },
    onEditChange: function (on) {
      $('btnEdit').classList.toggle('on', on);
      $('btnEdit').textContent = on ? '完成' : '编辑';
      document.body.classList.toggle('editing', on);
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
  // 清单来自后端，这一下多半是空转（REGISTRY 还没到），真正的首次载入在 welcome 里
  var layoutLoaded = board.load();
  KB.board = board;   // 调试入口：控制台 / 截图脚本里能直接摆布局
  KB.link = link;     // 同上：直接发指令、看握手状态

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
  ctx.pickPreset = function (index, current, cb) { presetsPanel.openPick(index, current, cb); };

  /* ---------- 模块基托盘：编辑态从下面拖模块上来 ---------- */

  var tray = document.createElement('div');
  tray.className = 'tray';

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

  /* ---------- 设置页：模块组预设 ---------- */

  var PKEY = 'kriboard.presets.v1';

  function loadPresets() {
    try {
      var list = JSON.parse(localStorage.getItem(PKEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }
  function storePresets(list) {
    try { localStorage.setItem(PKEY, JSON.stringify(list)); } catch (e) { /* 忽略 */ }
  }
  function cloneItems(items) {
    return JSON.parse(JSON.stringify(items || []));
  }

  function openSettings() {
    renderSettings();
    $('settingsPage').classList.add('on');
    if (KB.sfx) KB.sfx.play('page', 0);
  }
  function closeSettings() {
    $('settingsPage').classList.remove('on');
    if (KB.sfx) KB.sfx.play('page', 1);
  }

  function applyPreset(p) {
    // 旧版本留下的模块类型可能已经下线，丢掉再上盘，免得 render 撞空
    var items = cloneItems(p.items).filter(function (it) {
      return it && it.type && KB.REGISTRY[it.type];
    });
    board.layout.items = items;
    board.render();
    board.save();
    closeSettings();
    toast('已应用「' + p.name + '」');
  }

  function saveCurrentPreset() {
    var list = loadPresets();
    var used = {};
    list.forEach(function (p) { used[p.name] = 1; });
    var n = 1;
    while (used['预设 ' + n]) n++;
    list.push({
      id: 'p' + Date.now().toString(36),
      name: '预设 ' + n,
      cols: (board.layout && board.layout.cols) || 4,
      rows: (board.layout && board.layout.rows) || 8,
      items: cloneItems(board.layout && board.layout.items),
      at: Date.now(),
    });
    storePresets(list);
    renderSettings();
    toast('已保存「预设 ' + n + '」');
  }

  function renderSettings() {
    var body = $('setBody');
    body.innerHTML = '';

    var sec = H('div', 'setsec');
    sec.appendChild(H('div', 'sh', '模块组预设'));
    var list = loadPresets();
    // 「开发者推荐」写在代码里，跟着版本走，删不掉；「恢复标准布局」用的也是同一份
    var devPreset = {
      id: '__dev', name: '开发者推荐', builtin: true,
      cols: (KB.DEFAULT_LAYOUT && KB.DEFAULT_LAYOUT.cols) || 4,
      rows: (KB.DEFAULT_LAYOUT && KB.DEFAULT_LAYOUT.rows) || 8,
      items: (KB.DEFAULT_LAYOUT && KB.DEFAULT_LAYOUT.items) || [],
    };
    [devPreset].concat(list).forEach(function (p) {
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

      if (!p.builtin) {
        var del = H('button', 'chip', '删除');
        del.addEventListener('click', function () {
          askConfirm('删除「' + p.name + '」？', '删除', function () {
            storePresets(loadPresets().filter(function (x) { return x.id !== p.id; }));
            renderSettings();
            toast('已删除「' + p.name + '」');
          });
        });
        row.appendChild(del);
      }
      sec.appendChild(row);
    });

    var save = H('button', 'setbtn pri', '保存当前布局为预设');
    save.addEventListener('click', saveCurrentPreset);
    sec.appendChild(save);
    body.appendChild(sec);

    var sec2 = H('div', 'setsec');
    sec2.appendChild(H('div', 'sh', '布局'));
    var reset = H('button', 'setbtn', '恢复标准布局');
    reset.addEventListener('click', function () {
      board.reset();
      closeSettings();
      toast('已恢复标准布局');
    });
    sec2.appendChild(reset);
    body.appendChild(sec2);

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
    sec5.appendChild(H('div', 'setempty', '壁纸铺在最底层，玻璃档透过来的就是它。'));
    body.appendChild(sec5);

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
    sec6.appendChild(H('div', 'setempty',
      '每种控件一套机械声：键帽按下有厚度，旋钮和滑块的声音跟着数值走，' +
      '图层进组、出组、删除、连上电脑各有各的声。'));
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
    // 版本号和延迟从顶栏挪到这里：排查时才看，不该在主界面上占位置
    sec7.appendChild(H('div', 'setmeta',
      '版本 ' + (($('ver') && $('ver').textContent) || '—') +
      ' · 延迟 ' + (($('rtt') && $('rtt').textContent) || '—')));
    body.appendChild(sec7);
  }

  $('btnSet').addEventListener('click', openSettings);
  $('btnSetClose').addEventListener('click', closeSettings);

  // 托盘只放「模块大类」，一屏五个，不用滚动。
  // 早先把「模块 × 规格」全铺成一条横向列表，可列表项带着 touch-action:none，
  // 手指按在项上根本滑不动——后面的规格既看不到也摸不到。
  // 托盘内容完全跟着后端下发的注册表走。连上之前是空的，
  // welcome 到了重建一次——所以这里必须是可重入的
  function buildTray(emptyMsg) {
    trayList.innerHTML = '';
    var types = Object.keys(KB.REGISTRY);
    if (!types.length) {
      trayList.appendChild(H('div', 'tray-wait', emptyMsg || '等待后端下发模块…'));
      return;
    }
    types.forEach(function (type) {
      var def = KB.REGISTRY[type];
      var base = def.defaultSize || (def.sizes && def.sizes[0]) || [1, 1];
      addTrayItem(type, base[0], base[1], def.label, def);
    });
  }
  buildTray();
  KB.rebuildTray = buildTray;

  function addTrayItem(type, w, h, label, def) {
    var multi = !def.free && def.sizes && def.sizes.length > 1;
    var item = H('div', 'tray-item');
    item.dataset.type = type;
    item.appendChild(H('span', 'tn', label));
    item.appendChild(H('span', 'td', multi ? def.sizes.length + ' 种规格' : w + '×' + h));
    trayList.appendChild(item);
    wireTrayItem(item, type, w, h, multi);
  }

  // 多规格的模块：点一下先选规格，选完直接放到第一个空位
  function specPicker(type) {
    var def = KB.REGISTRY[type];
    var box = document.createElement('div');
    box.appendChild(H('h3', null, def.label + ' · 选一个规格'));
    var grid = H('div', 'specgrid');
    (def.sizes || []).forEach(function (s) {
      var b = H('button', 'chip big', s[0] + '×' + s[1]);
      b.addEventListener('click', function () {
        var placed = board.addType(type, s[0], s[1]);
        sheet.close();
        if (placed) {
          toast('已放置 ' + def.label + ' ' + s[0] + '×' + s[1]);
        } else {
          toast('空位不够，先挪走点东西吧');
        }
        if (KB.buzz) KB.buzz(10);
      });
      grid.appendChild(b);
    });
    box.appendChild(grid);
    box.appendChild(H('div', 'hintline', '也可以直接长按托盘里的「' + def.label + '」拖到空格上。'));
    sheet.open(box);
  }

  function wireTrayItem(el, type, w, h, multi) {
    el.addEventListener('pointerdown', function (e) {
      if (e.button != null && e.button !== 0) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      el.classList.add('grabbing');

      var step = board._step();
      var ghost = document.createElement('div');
      ghost.className = 'ghost';
      ghost.textContent = KB.REGISTRY[type].label + ' ' + w + '×' + h;
      ghost.style.width = Math.max(56, w * step - KB.GRID.gap) + 'px';
      ghost.style.height = Math.max(30, h * step - KB.GRID.gap) + 'px';
      document.body.appendChild(ghost);

      var hint = document.createElement('div');
      hint.className = 'drop-hint';
      board.root.appendChild(hint);

      var moved = false;

      function placeGhost(x, y) {
        ghost.style.left = x + 'px';
        ghost.style.top = y + 'px';
      }
      placeGhost(e.clientX - 26, e.clientY - 26);

      function onMove(ev) {
        if (!moved && KB.sfx) KB.sfx.play('drag');   // 第一次动起来才响
        moved = true;
        placeGhost(ev.clientX - 26, ev.clientY - 26);
        if (!board.inBoard(ev.clientX, ev.clientY)) {
          hint.className = 'drop-hint off';
          return;
        }
        var c = board.cellAt(ev.clientX, ev.clientY);
        var x = Math.max(0, Math.min(KB.GRID.cols - w, c.x));
        var y = Math.max(0, Math.min(KB.GRID.rows - h, c.y));
        var ok = board.canPlace(x, y, w, h, null);
        board.place(hint, { x: x, y: y, w: w, h: h });
        hint.className = 'drop-hint' + (ok ? ' ok' : ' bad');
      }

      function onUp(ev) {
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        el.classList.remove('grabbing');
        ghost.remove();
        hint.remove();
        if (!moved) {
          // 点一下：多规格的先让他选，单规格的直接丢到第一个空位
          if (multi) {
            specPicker(type);
            return;
          }
          var placed = board.addType(type, w, h);
          if (placed) toast('已放置 ' + KB.REGISTRY[type].label + ' ' + w + '×' + h);
          else toast('没有这么大的空位了');
          return;
        }
        if (!board.inBoard(ev.clientX, ev.clientY)) return;
        var c = board.cellAt(ev.clientX, ev.clientY);
        var x = Math.max(0, Math.min(KB.GRID.cols - w, c.x));
        var y = Math.max(0, Math.min(KB.GRID.rows - h, c.y));
        if (board.canPlace(x, y, w, h, null)) {
          board.addAt(type, w, h, x, y);
          if (KB.buzz) KB.buzz(12);
          if (KB.sfx) KB.sfx.play('drop');
        } else {
          toast('这里放不下 ' + w + '×' + h);
          if (KB.sfx) KB.sfx.play('error');
        }
      }

      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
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
      var crow = H('div', 'specs');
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

  function palettePanel(box, item) {
    if (!item.opts) item.opts = {};
    var opt = item.opts;
    var wrap = H('div');
    box.appendChild(wrap);

    function capOf() { return (item.w | 0) * (item.h | 0) * 4; }
    function pal() { return (board._lastState && board._lastState.pal) || null; }

    function mount() {
      wrap.innerHTML = '';
      var p = pal() || { id: '', name: '', n: 0, colors: [], list: [], hist: [] };

      var cur = H('div', 'field');
      cur.appendChild(H('label', null, '当前色板'));
      var cv = H('div', 'csval');
      cv.appendChild(H('b', null, p.name || '—'));
      cv.appendChild(H('span', null,
        (p.n || 0) + ' 色 · 这一屏放得下 ' + Math.min(p.n || 0, capOf()) + ' 个'));
      cur.appendChild(cv);
      wrap.appendChild(cur);

      if ((p.n || 0) > capOf()) {
        wrap.appendChild(H('div', 'hintline',
          '色板里的颜色比这一屏多，按先后只显示前 ' + capOf() + ' 个；想摸到后面的，先在下面删掉前几个。'));
      }

      wrap.appendChild(H('h3', null, '选择色板'));
      var grid = H('div', 'csmodels');
      var hb = H('button', 'chip' + (p.id === '*hist' ? ' on' : ''), '历史色彩');
      hb.addEventListener('click', function () { pick('*hist'); });
      grid.appendChild(hb);
      (p.list || []).forEach(function (it) {
        var b = H('button', 'chip' + (it.id === p.id ? ' on' : ''), it.name);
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
        link.send('param.set', { id: 'pal.new', v: name });
        opt.pal = '';
        if (KB.buzz) KB.buzz(10);
        setTimeout(mount, 420);
      });
      nrow.appendChild(inp);
      nrow.appendChild(nbtn);
      nf.appendChild(nrow);
      wrap.appendChild(nf);
      wrap.appendChild(H('div', 'hintline',
        '新建的色板写进 Krita 的 palettes 目录，电脑端下次启动就能在色板面板里看到它。'));

      if (p.id === '*hist') {
        wrap.appendChild(H('h3', null, '历史色彩'));
        wrap.appendChild(H('div', 'hintline',
          '最近点用过的颜色，新的在前、自动去重，最多 64 个。这一页只读。'));
      } else {
        wrap.appendChild(H('h3', null, '色块（长按删除）'));
      }

      var eg = H('div', 'paledit');
      var arr = p.colors || [];
      var total = Math.min(64, p.n || 0);
      for (var i = 0; i < total; i++) {
        var c = H('i', 'pe' + (i >= capOf() ? ' off' : ''));
        var rgb = arr[i];
        if (rgb) c.style.backgroundColor = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
        if (p.id !== '*hist') bindDel(c, i);
        eg.appendChild(c);
      }
      if (!total) {
        eg.appendChild(H('div', 'hintline',
          '这个色板还是空的——回模块上点一下空白格，把画布当前的色收进来。'));
      }
      wrap.appendChild(eg);
    }

    // 长按删一个色块。删除是就地重排，后面的整体前移一格。
    function bindDel(node, idx) {
      var timer = null;
      node.addEventListener('pointerdown', function (e) {
        e.stopPropagation();
        clearTimeout(timer);
        timer = setTimeout(function () {
          timer = null;
          link.send('param.set', { id: 'pal.del', v: idx });
          if (KB.buzz) KB.buzz(26);
          toast('删掉一个色块');
          setTimeout(mount, 340);
        }, 550);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) {
        node.addEventListener(ev, function () {
          if (timer) { clearTimeout(timer); timer = null; }
        });
      });
    }

    function pick(id) {
      opt.pal = id;
      link.send('param.set', { id: 'pal.sel', v: id });
      board.save();
      var m = board.mounts.get(item.id);
      if (m && m.mod && m.mod.wanted) m.mod.wanted(id);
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

  function colorBarsPanel(box, item) {
    if (!item.opts) item.opts = {};
    var opt = item.opts;
    var wrap = H('div');
    box.appendChild(wrap);

    function mount() {
      wrap.innerHTML = '';
      var cat = csCatalog || { models: [], depths: {}, profiles: {} };
      var modelId = opt.model || 'RGBA';
      var real = csRealModel(modelId);
      var depths = (cat.depths && cat.depths[real]) || [];
      if (!depths.length) depths = ['U8'];
      var depth = opt.depth || depths[0];
      var plist = (cat.profiles && cat.profiles[real + '|' + depth]) || [];
      var mod = board.mounts.get(item.id);

      var cur = H('div', 'field');
      cur.appendChild(H('label', null, '当前色彩空间'));
      var cv = H('div', 'csval');
      cv.appendChild(H('b', null, csName(modelId)));
      cv.appendChild(H('span', null, depth + ' · ' + (opt.profile || '默认')));
      cur.appendChild(cv);
      wrap.appendChild(cur);

      var linkRow = H('div', 'field');
      linkRow.appendChild(H('label', null, '取色空间'));
      var linkBtn = H('button', 'chip' + (opt.link !== false ? ' on' : ''),
        opt.link !== false ? '跟随文档' : '独立设置');
      linkBtn.addEventListener('click', function () {
        opt.link = opt.link === false;
        var st = board._lastState;
        if (opt.link !== false && st && st.colorsel) {
          var cs = st.colorsel;
          opt.model = (cs.model === 'RGBA' && cs.use_hsx) ? (cs.hsx || 'HSV') : cs.model;
          opt.depth = cs.depth || opt.depth;
          opt.profile = cs.profile || opt.profile;
        }
        if (mod && mod.mod && mod.mod.update && st) mod.mod.update(st);
        board.save();
        mount();
      });
      linkRow.appendChild(linkBtn);
      wrap.appendChild(linkRow);

      if (opt.link !== false) {
        wrap.appendChild(H('div', 'hintline',
          '正跟着文档的色彩空间走。选下面任意一项就切成独立设置。'));
      }

      wrap.appendChild(H('h3', null, '色彩模型'));
      var mgrid = H('div', 'csmodels');
      (KB.CS_MODELS || []).forEach(function (mm) {
        var b = H('button', 'chip' + (mm.id === modelId ? ' on' : ''), mm.name);
        b.addEventListener('click', function () {
          opt.model = mm.id;
          opt.link = false;
          if (mod && mod.mod && mod.mod.setModel) mod.mod.setModel(mm.id);
          board.save();
          mount();
        });
        mgrid.appendChild(b);
      });
      wrap.appendChild(mgrid);

      wrap.appendChild(H('h3', null, '通道深度'));
      var dgrid = H('div', 'csmodels');
      depths.forEach(function (d) {
        var b = H('button', 'chip' + (d === depth ? ' on' : ''), d);
        b.addEventListener('click', function () {
          opt.depth = d;
          opt.link = false;
          if (mod && mod.mod && mod.mod.bars) mod.mod.bars.paint();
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
    // 后端如果带参数表，旋钮/滑块就能绑到更多项
    if (msg.params && msg.params.length) {
      ctx.paramDefs = msg.params;
      ctx.paramSupported = true;
    }
    // 模块清单以后端为准：连上就重建托盘
    if (msg.registry && KB.applyRegistry(msg.registry)) {
      if (KB.rebuildTray) KB.rebuildTray();
      // 清单到了才认识各个模块 —— 首次连接在这里载入布局，
      // 重连不再重载（layoutLoaded 只在第一次成功时为 true）
      if (!layoutLoaded) layoutLoaded = board.load();
    } else {
      // 老插件不会带这份清单。说清楚是后端旧了，别让人以为是页面坏了
      if (KB.rebuildTray) KB.rebuildTray('后端没有提供模块清单，请在 Krita 里重新加载 kriboard 插件');
    }
    loadModes().then(function () { if (layersPanel) layersPanel.render(); });
    // 别指望服务器一定会推图层树，连上就自己拉一次
    link.cmd('layers.get', {}, 5000).then(function (ret) {
      if (!ret || !ret.list) return;
      ctx.layers = ret.list;
      ctx.activeLayer = ret.active;
      layersPanel.setData(ret);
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
    if (msg.preset !== undefined) state.preset = msg.preset;
    state.focus = !!msg.focus;
    state.active_layer = msg.active_layer;
    ctx.activeLayer = msg.active_layer;
    layersPanel.setActive(msg.active_layer);
    board.update(state);
  });

  link.on('layers', function (msg) {
    ctx.layers = msg.list || [];
    ctx.activeLayer = msg.active;
    layersPanel.setData(msg);
    board.update(state);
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
      } else if (hook === 'blank') {
        // 空白模块基预览：32 个空格 + 托盘，不写进 localStorage
        board.layout = { v: 2, cols: 4, rows: 8, items: [] };
        board.render();
        board.setEdit(true);
      } else if (hook === 'specs') {
        // 规格预览：所有尺寸摆一遍，方便看竖版滑块、紧凑图层条长什么样
        board.layout = { v: 2, cols: 4, rows: 8, items: [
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

  link.connect();
  board.update(state);
})();
