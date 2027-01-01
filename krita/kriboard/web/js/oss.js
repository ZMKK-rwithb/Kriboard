/* 设置里的独立页面：开源项目与许可（web/js/oss.js）。
   用户要求单开一页标明用到的开源项目；这里做成盖在设置页上方的独立全屏/侧栏卡片视图，
   自带「返回」与「关闭」，不挤占设置列表篇幅。
   许可证原文放在 web/licenses/ 下，展开时才 fetch（本地离线可用，不占首屏流量）。
   项目名、作者 ID、链接、许可证代号一律打 data-noi18n="1"，防止三语自动翻译把专名翻坏。 */

(function () {
  'use strict';

  var AUDIO_CREDITS = [
  [
    "Wide Button Switch, On.wav",
    "LilMati",
    "https://freesound.org/people/LilMati/sounds/345990/"
  ],
  [
    "Wide Button Switch, Off.wav",
    "LilMati",
    "https://freesound.org/people/LilMati/sounds/345991/"
  ],
  [
    "Tap1.mp3",
    "WhaTThes",
    "https://freesound.org/people/WhaTThes/sounds/387935/"
  ],
  [
    "wrench 02.wav",
    "Anthousai",
    "https://freesound.org/people/Anthousai/sounds/399011/"
  ],
  [
    "Glass Tap",
    "zembacraftworks",
    "https://freesound.org/people/zembacraftworks/sounds/427389/"
  ],
  [
    "log-wood-timber-knock-hit.wav",
    "LeavidenceDesign",
    "https://freesound.org/people/LeavidenceDesign/sounds/522111/"
  ],
  [
    "SW_Kalimba_Layered4_C3.wav",
    "scissorwork",
    "https://freesound.org/people/scissorwork/sounds/625192/"
  ],
  [
    "G4 soft - kalimba",
    "hollandm",
    "https://freesound.org/people/hollandm/sounds/691805/"
  ],
  [
    "Woodblock-soft.wav",
    "hollandm",
    "https://freesound.org/people/hollandm/sounds/692828/"
  ],
  [
    "WD-40 quarter Full - Finger tapping 6 (mono contact mic)",
    "Sadiquecat",
    "https://freesound.org/people/Sadiquecat/sounds/739932/"
  ],
  [
    "Whoosh in",
    "jriches1",
    "https://freesound.org/people/jriches1/sounds/817958/"
  ],
  [
    "Switch-090",
    "Moulaythami",
    "https://freesound.org/people/Moulaythami/sounds/842480/"
  ],
  [
    "UI Keyboard Key Click",
    "Qvantor",
    "https://freesound.org/people/Qvantor/sounds/878241/"
  ],
  [
    "UI Hover Micro Swish",
    "Qvantor",
    "https://freesound.org/people/Qvantor/sounds/878248/"
  ]
];

  /* 文本词条都走 KB.t 三语翻译；长段落拆成独立完整句子，别按词硬切 */
  function t(s) {
    try { return (window.KB && KB.t) ? KB.t(s) : s; }
    catch (e) { return s; }
  }

  function mk(tag, cls, txt, noi18n) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (txt != null && txt !== '') {
      el.textContent = txt;
      if (noi18n) el.setAttribute('data-noi18n', '1');
    }
    return el;
  }

  var openFlag = false;
  var textCache = {};

  function fetchText(path, intoEl) {
    if (textCache[path]) { intoEl.textContent = textCache[path]; return; }
    intoEl.textContent = t('正在加载…');
    fetch(path, { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error('http');
      return r.text();
    }).then(function (txt) {
      textCache[path] = txt;
      if (intoEl.parentNode) intoEl.textContent = txt;
    }).catch(function () {
      if (intoEl.parentNode) intoEl.textContent = t('离线包内文件：') + path;
    });
  }

  function makeCard(opt) {
    var card = mk('div', 'oss-card');
    var top = mk('div', 'oss-top');
    top.appendChild(mk('div', 'oss-name', opt.name, true));
    top.appendChild(mk('span', 'oss-badge ' + (opt.badgeCls || ''), opt.badge, true));
    card.appendChild(top);

    if (opt.author) {
      var am = mk('div', 'oss-author', opt.author, true);
      card.appendChild(am);
    }
    card.appendChild(mk('div', 'oss-desc', t(opt.desc), false));

    var acts = mk('div', 'oss-acts');
    if (opt.url) {
      var a = mk('a', 'oss-link', t('项目主页'), false);
      a.href = opt.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.setAttribute('data-noi18n-href', '1');
      a.appendChild(document.createTextNode(' ↗'));
      // href 属性保留原文，文字部分单独翻译
      a.childNodes[0].textContent = t('项目主页');
      acts.appendChild(a);
    }
    if (opt.licenseFile || opt.notice) {
      var moreLabel = (opt.licenseFile === 'licenses/THIRD_PARTY_NOTICES.txt') ? '授权说明' : '查看许可证';
      var b = mk('button', 'oss-more', t(moreLabel), false);
      b.type = 'button';
      b.addEventListener('click', function () {
        var box = card.querySelector('.oss-lic');
        if (box) {
          var wasOpen = box.classList.contains('on');
          box.classList.toggle('on', !wasOpen);
          b.textContent = wasOpen ? t(moreLabel) : t('收起');
          if (!wasOpen && opt.licenseFile) {
            var pre = box.querySelector('pre');
            if (pre && !pre.textContent) fetchText(opt.licenseFile, pre);
          }
        }
      });
      acts.appendChild(b);
      var box = mk('div', 'oss-lic');
      box.appendChild(mk('pre', 'oss-pre', '', true));
      card.appendChild(acts);
      card.appendChild(box);
    } else {
      card.appendChild(acts);
    }
    return card;
  }

  function render() {
    var body = document.getElementById('ossBody');
    if (!body) return;
    body.innerHTML = '';

    // 1. 本体许可
    var s1 = mk('div', 'setsec oss-sec');
    s1.appendChild(mk('div', 'sh', t('软件本体许可')));
    s1.appendChild(makeCard({
      name: 'Kriboard',
      badge: 'Unlicense',
      author: 'ZMKK-rwithb · github.com/ZMKK-rwithb/Kriboard',
      desc: '本软件本体基于 Unlicense 释入公有领域，可自由使用、修改与分发。',
      url: 'https://github.com/ZMKK-rwithb/Kriboard',
      licenseFile: 'licenses/LICENSE-Kriboard.txt'
    }));
    body.appendChild(s1);

    // 2. UI 参考与材质移植来源
    var s2 = mk('div', 'setsec oss-sec');
    s2.appendChild(mk('div', 'sh', t('界面与液态玻璃参考')));
    var uiList = [
      {
        name: 'yzrt',
        badge: 'GPL-2.0', badgeCls: 'warn',
        author: 'greyd097 · gitee.com/greyd097/yzrt',
        desc: '纯 CSS 液态玻璃质感与按压回弹的视觉灵感来源。因 GPL-2.0 许可传染性，未直接复制其代码。',
        url: 'https://gitee.com/greyd097/yzrt',
        licenseFile: 'licenses/THIRD_PARTY_NOTICES.txt'
      },
      {
        name: 'mochi-compose',
        badge: 'Apache-2.0', badgeCls: 'ok',
        author: 'feice11 · github.com/feice11/mochi-compose',
        desc: '设置页固定采用其 Mochi 安卓风格设计规范（深色 TonalSpot 色板、连续圆角、分组卡片与 tonal 控件）；液态玻璃按压弹簧参数与配方思路亦参考自它。',
        url: 'https://github.com/feice11/mochi-compose',
        licenseFile: 'licenses/Apache-2.0.txt'
      },
      {
        name: 'Glasmio',
        badge: 'Apache-2.0', badgeCls: 'ok',
        author: 'NEORUAA · github.com/NEORUAA/Glasmio',
        desc: 'iOS 液态玻璃圆角与控件尺寸令牌、Clear-to-Tinted 清透度与分组卡片层次参考。',
        url: 'https://github.com/NEORUAA/Glasmio',
        licenseFile: 'licenses/Apache-2.0.txt'
      },
      {
        name: 'Liquid Glass, Ported',
        badge: 'WebGL / Optics', badgeCls: '',
        author: 'liquid.refract.im/launch',
        desc: 'WebGL 液态玻璃光学模型原型（超圆角 SDF、双倒角折射、渐进模糊、按压光晕），经原作者许可由 mochi-compose 移植收录；Kriboard 针对自身界面架构重新实现。',
        url: 'https://liquid.refract.im/launch/',
        licenseFile: 'licenses/THIRD_PARTY_NOTICES.txt'
      },
      {
        name: 'MeiloX',
        badge: 'GPL-3.0', badgeCls: 'warn',
        author: 'MeiloX · github.com/MeiloX/MeiloX',
        desc: 'iOS 风格玻璃浮层与音乐播放交互的视觉参考，未复制其代码。',
        url: 'https://github.com/MeiloX/MeiloX',
        licenseFile: 'licenses/THIRD_PARTY_NOTICES.txt'
      },
      {
        name: 'HyperPods-X',
        badge: 'GPL-3.0', badgeCls: 'warn',
        author: 'YeFeng233 · github.com/YeFeng233/HyperPods-X',
        desc: '双风格控制面板与胶囊分段控制的交互灵感参考，未复制其代码。',
        url: 'https://github.com/YeFeng233/HyperPods-X',
        licenseFile: 'licenses/THIRD_PARTY_NOTICES.txt'
      }
    ];
    uiList.forEach(function (o) { s2.appendChild(makeCard(o)); });
    body.appendChild(s2);

    // 3. 音效素材
    var s3 = mk('div', 'setsec oss-sec');
    s3.appendChild(mk('div', 'sh', t('音效素材与来源')));
    var acCard = mk('div', 'oss-card');
    var acTop = mk('div', 'oss-top');
    acTop.appendChild(mk('div', 'oss-name', 'Freesound', true));
    acTop.appendChild(mk('span', 'oss-badge ok', 'CC0 1.0', true));
    acCard.appendChild(acTop);
    acCard.appendChild(mk('div', 'oss-author', 'freesound.org · Creative Commons Zero 1.0', true));
    acCard.appendChild(mk('div', 'oss-desc', t('全部按键、开关、旋钮与拨琴音效均来自 Freesound 社区的真实录音，源素材均为 CC0 1.0 公有领域授权（已逐条核实），可自由使用与分发。')));

    var acActs = mk('div', 'oss-acts');
    var aLink = mk('a', 'oss-link', t('项目主页') + ' ↗');
    aLink.href = 'https://freesound.org/'; aLink.target = '_blank'; aLink.rel = 'noopener';
    aLink.setAttribute('data-noi18n', '1');
    aLink.textContent = 'freesound.org ↗';
    acActs.appendChild(aLink);
    var licBtn = mk('button', 'oss-more', t('许可证全文'));
    licBtn.type = 'button';
    var credBtn = mk('button', 'oss-more', t('录制者名单'));
    credBtn.type = 'button';
    acActs.appendChild(licBtn);
    acActs.appendChild(credBtn);
    acCard.appendChild(acActs);

    var licBox = mk('div', 'oss-lic');
    licBox.appendChild(mk('pre', 'oss-pre', '', true));
    acCard.appendChild(licBox);
    licBtn.addEventListener('click', function () {
      var was = licBox.classList.contains('on');
      licBox.classList.toggle('on', !was);
      licBtn.textContent = was ? t('许可证全文') : t('收起');
      var pre = licBox.querySelector('pre');
      if (!was && pre && !pre.textContent) fetchText('licenses/CC0-1.0.txt', pre);
    });

    var credBox = mk('div', 'oss-lic');
    var ul = mk('div', 'oss-credits');
    AUDIO_CREDITS.forEach(function (row, idx) {
      var item = mk('div', 'oss-cr-row');
      item.setAttribute('data-noi18n', '1');
      var n = mk('span', 'oss-cr-n', String(idx + 1) + '. ');
      var title = mk('b', '', '“' + row[0] + '”');
      var by = mk('span', '', ' — ' + row[1]);
      var link = mk('a', 'oss-cr-link', ' ↗');
      link.href = row[2]; link.target = '_blank'; link.rel = 'noopener';
      item.appendChild(n); item.appendChild(title); item.appendChild(by); item.appendChild(link);
      ul.appendChild(item);
    });
    credBox.appendChild(ul);
    acCard.appendChild(credBox);
    credBtn.addEventListener('click', function () {
      var was = credBox.classList.contains('on');
      credBox.classList.toggle('on', !was);
      credBtn.textContent = was ? t('录制者名单') : t('收起');
    });

    s3.appendChild(acCard);
    s3.appendChild(mk('div', 'oss-footnote', t('调研过但未采用：sounddictionary.info（条款禁止二次配布音效文件，且界面音效多为电子合成音）、平松音效站 / Adobe Audition DLC / YouTube 音频库（当前网络或登录限制未获取）。')));
    body.appendChild(s3);
  }

  function open() {
    render();
    var p = document.getElementById('ossPage');
    if (!p) return;
    if (window.KB && KB.i18n && KB.i18n.scan) { try { KB.i18n.scan(p); } catch (e) { /* 忽略 */ } }
    openFlag = true;
    p.classList.add('on');
    var b = document.getElementById('ossBody');
    if (b) b.scrollTop = 0;
    if (window.KB && KB.sfx) KB.sfx.play('page', 0);
  }

  function close(silent) {
    var p = document.getElementById('ossPage');
    if (p) p.classList.remove('on');
    var was = openFlag;
    openFlag = false;
    if (was && !silent && window.KB && KB.sfx) KB.sfx.play('page', 1);
    return was;
  }

  function bind() {
    var b1 = document.getElementById('btnOssBack'), b2 = document.getElementById('btnOssDone');
    if (b1) b1.addEventListener('click', function () { close(false); });
    if (b2) b2.addEventListener('click', function () { close(false); });
    document.addEventListener('keydown', function (e) {
      if (openFlag && e.key === 'Escape') { e.stopPropagation(); close(false); }
    }, true);
  }

  window.KB = window.KB || {};
  KB.oss = { open: open, close: close, isOpen: function () { return openFlag; }, version: '1.0' };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
