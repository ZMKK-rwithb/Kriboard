# -*- coding: utf-8 -*-
"""两套文档共用的内联 CSS（无外部依赖，file:// 与 http(s) 都能直接用）。"""

DOC_CSS = r"""
:root {
  --bg: #f6f7f9;
  --bg-soft: #eef0f4;
  --card: #ffffff;
  --card-2: #f9fafb;
  --ink: #1c2330;
  --ink-2: #3d4759;
  --ink-3: #6b768a;
  --line: #e3e6ec;
  --line-strong: #cfd5e0;
  --ac: #3b82f6;
  --ac-strong: #2563eb;
  --ac-soft: rgba(59, 130, 246, .11);
  --ac-line: rgba(59, 130, 246, .32);
  --purple: #7c5cff;
  --purple-soft: rgba(124, 92, 255, .10);
  --green: #16a34a;
  --green-soft: rgba(22, 163, 74, .10);
  --amber: #d97706;
  --amber-soft: rgba(217, 119, 6, .11);
  --red: #dc2626;
  --red-soft: rgba(220, 38, 38, .09);
  --code-bg: #f2f4f8;
  --code-ink: #253048;
  --shadow: 0 1px 2px rgba(16, 24, 40, .04), 0 4px 16px rgba(16, 24, 40, .05);
  --shadow-pop: 0 10px 34px rgba(15, 23, 42, .16), 0 2px 8px rgba(15, 23, 42, .08);
  --top-h: 58px;
  color-scheme: light;
}
html[data-theme="dark"] {
  --bg: #11151d;
  --bg-soft: #181d28;
  --card: #171c26;
  --card-2: #1d2431;
  --ink: #e7ebf3;
  --ink-2: #c1c9d8;
  --ink-3: #8d98ad;
  --line: #283042;
  --line-strong: #374158;
  --ac: #60a5fa;
  --ac-strong: #3b82f6;
  --ac-soft: rgba(96, 165, 250, .14);
  --ac-line: rgba(96, 165, 250, .34);
  --purple: #a78bfa;
  --purple-soft: rgba(167, 139, 250, .14);
  --green: #4ade80;
  --green-soft: rgba(74, 222, 128, .12);
  --amber: #fbbf24;
  --amber-soft: rgba(251, 191, 36, .13);
  --red: #f87171;
  --red-soft: rgba(248, 113, 113, .13);
  --code-bg: #111722;
  --code-ink: #dbe4f5;
  --shadow: 0 1px 2px rgba(0, 0, 0, .25), 0 4px 16px rgba(0, 0, 0, .18);
  --shadow-pop: 0 12px 38px rgba(0, 0, 0, .5);
  color-scheme: dark;
}
* { box-sizing: border-box; }
body { padding-top: var(--top-h); }
html { scroll-behavior: auto; -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
  font-size: 15.5px;
  line-height: 1.78;
  word-break: break-word;
}
a { color: var(--ac-strong); text-decoration: none; }
a:hover { text-decoration: underline; }
html[data-theme="dark"] a { color: var(--ac); }

/* ---- 顶栏 ---- */
.topbar {
  position: fixed; top: 0; left: 0; right: 0; z-index: 60;
  height: var(--top-h);
  display: flex; align-items: center; gap: 14px;
  padding: 0 20px;
  background: var(--card);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--line);
}
.brand { display: flex; align-items: center; gap: 10px; min-width: 0; flex-shrink: 0; }
.brand img { width: 32px; height: 32px; border-radius: 8px; display: block; }
.brand-name { font-weight: 700; font-size: 17px; letter-spacing: .2px; color: var(--ink); white-space: nowrap; }
.brand-sub { font-size: 12px; color: var(--ink-3); font-weight: 500; margin-left: 2px; white-space: nowrap; }
.aud-switch {
  display: flex; align-items: center; gap: 3px;
  background: var(--bg-soft); border: 1px solid var(--line);
  padding: 3px; border-radius: 10px; flex-shrink: 0;
}
.aud-switch a {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 4px 12px; border-radius: 7px;
  font-size: 13px; font-weight: 600; color: var(--ink-3);
  white-space: nowrap; text-decoration: none !important;
  transition: background .15s, color .15s;
}
.aud-switch a.on { background: var(--card); color: var(--ac-strong); box-shadow: var(--shadow); }
html[data-theme="dark"] .aud-switch a.on { color: var(--ac); }
.top-spacer { flex: 1; min-width: 4px; }
.top-links { display: flex; align-items: center; gap: 14px; font-size: 13.5px; white-space: nowrap; flex-shrink: 0; }
.top-links a { color: var(--ink-2); font-weight: 500; }
.top-links a:hover { color: var(--ac-strong); }
.icon-btn {
  flex-shrink: 0; white-space: nowrap;
  appearance: none; border: 1px solid var(--line); background: var(--card);
  color: var(--ink-2); border-radius: 9px; height: 34px; min-width: 34px; padding: 0 10px;
  font-size: 14px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
}
.icon-btn:hover { border-color: var(--line-strong); background: var(--card-2); }
#menuBtn { display: none; }

/* 顶栏宽屏搜索框 */
.top-search-wrap { position: relative; width: min(430px, 36vw); }
.top-search {
  width: 100%; height: 36px; border-radius: 10px;
  border: 1px solid var(--line); background: var(--bg-soft);
  color: var(--ink); font-size: 13.5px; padding: 0 74px 0 34px;
  outline: none; transition: border-color .15s, background .15s;
}
.top-search:focus, .side-search:focus { border-color: var(--ac); background: var(--card); box-shadow: 0 0 0 3px var(--ac-soft); }
.search-ico { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--ink-3); font-size: 14px; pointer-events: none; }
.search-kbd {
  position: absolute; right: 9px; top: 50%; transform: translateY(-50%);
  font-size: 11px; color: var(--ink-3); background: var(--card);
  border: 1px solid var(--line); border-radius: 5px; padding: 1px 6px; pointer-events: none;
}

/* ---- 布局与侧栏 ---- */
.layout { display: grid; grid-template-columns: 292px minmax(0, 1fr); min-height: calc(100vh - var(--top-h)); }
.sidebar {
  position: sticky; top: var(--top-h);
  height: calc(100vh - var(--top-h));
  border-right: 1px solid var(--line);
  background: var(--card);
  display: flex; flex-direction: column;
  min-height: 0; z-index: 45;
}
.side-head { padding: 12px 14px 10px; border-bottom: 1px solid var(--line); flex-shrink: 0; }
.side-search-wrap { position: relative; display: none; }
.side-search {
  width: 100%; height: 36px; border-radius: 9px;
  border: 1px solid var(--line); background: var(--bg-soft);
  color: var(--ink); font-size: 13.5px; padding: 0 12px 0 32px; outline: none;
}
.side-search-wrap .search-ico { font-size: 13px; }
.tree-tools { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; }
.tree-caption { font-size: 12px; color: var(--ink-3); font-weight: 600; letter-spacing: .4px; }
.tree-btns { display: flex; gap: 6px; }
.tree-btns button {
  border: 1px solid var(--line); background: var(--bg); color: var(--ink-3);
  font-size: 11.5px; border-radius: 6px; padding: 2px 8px; cursor: pointer;
}
.tree-btns button:hover { color: var(--ac-strong); border-color: var(--ac-line); }
.tree-scroll { flex: 1; overflow-y: auto; padding: 8px 10px 26px; overscroll-behavior: contain; }
.tree-scroll::-webkit-scrollbar { width: 7px; }
.tree-scroll::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 4px; }
.tlist { list-style: none; margin: 0; padding: 0; }
.tlist .tlist { margin-left: 12px; padding-left: 8px; border-left: 1px solid var(--line); }
.titem { position: relative; margin: 1px 0; }
.trow { display: flex; align-items: center; border-radius: 7px; transition: background .12s; }
.trow:hover { background: var(--bg-soft); }
.tcaret {
  width: 22px; height: 30px; flex-shrink: 0; border: 0; background: none;
  color: var(--ink-3); font-size: 11px; cursor: pointer; padding: 0;
  display: inline-flex; align-items: center; justify-content: center;
}
.tcaret::before { content: "▸"; display: inline-block; transition: transform .15s; }
.titem:not(.collapsed) > .trow .tcaret::before { transform: rotate(90deg); }
.tcaret.leaf { visibility: hidden; pointer-events: none; }
.tlink {
  flex: 1; min-width: 0; padding: 5px 8px 5px 2px;
  font-size: 13.5px; line-height: 1.45; color: var(--ink-2);
  display: flex; align-items: baseline; gap: 6px;
}
.tlink:hover { text-decoration: none; color: var(--ink); }
.tno { font-size: 11px; color: var(--ink-3); font-family: ui-monospace, Consolas, monospace; flex-shrink: 0; }
.ttxt { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.titem.lvl-1 > .trow .tlink { font-weight: 650; color: var(--ink); font-size: 13.5px; padding-top: 7px; padding-bottom: 7px; }
.titem.lvl-1 { margin-top: 5px; }
.titem.lvl-2 > .trow .tlink { font-size: 13px; }
.titem.lvl-3 > .trow .tlink { font-size: 12.5px; color: var(--ink-3); }
.titem.active > .trow { background: var(--ac-soft); }
.titem.active > .trow .tlink, .titem.active > .trow .tno { color: var(--ac-strong); font-weight: 600; }
html[data-theme="dark"] .titem.active > .trow .tlink, html[data-theme="dark"] .titem.active > .trow .tno { color: var(--ac); }
.titem.active { position: relative; }
.titem.collapsed > .tchildren { display: none; }

.side-foot { padding: 10px 14px; border-top: 1px solid var(--line); font-size: 12px; color: var(--ink-3); flex-shrink: 0; display: flex; justify-content: space-between; gap: 8px; }
.side-foot a { color: var(--ink-3); }
.scrim { display: none; position: fixed; inset: var(--top-h) 0 0 0; background: rgba(10, 15, 28, .45); z-index: 42; }

/* ---- 正文 ---- */
.main { min-width: 0; padding: 26px 38px 70px; }
.content-inner { max-width: 880px; margin: 0 auto; }
.hero {
  background: var(--card); border: 1px solid var(--line); border-radius: 16px;
  padding: 26px 28px 22px; box-shadow: var(--shadow); margin-bottom: 30px;
}
.hero-badge {
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 999px;
  background: var(--ac-soft); color: var(--ac-strong); margin-bottom: 12px;
}
html[data-theme="dark"] .hero-badge { color: var(--ac); }
.hero h1 { margin: 0 0 10px; font-size: 30px; line-height: 1.28; letter-spacing: -.4px; }
.hero-lead { margin: 0 0 16px; font-size: 15.5px; color: var(--ink-2); line-height: 1.8; }
.hero-quick { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0 4px; }
.qchip {
  border: 1px solid var(--line); background: var(--bg); color: var(--ink-2);
  border-radius: 999px; padding: 5px 12px; font-size: 12.5px; cursor: pointer; font-family: inherit;
  transition: all .15s;
}
.qchip:hover { border-color: var(--ac-line); color: var(--ac-strong); background: var(--ac-soft); text-decoration: none; }
.hero-shots { display: grid; grid-template-columns: 1fr 1.5fr; gap: 14px; margin-top: 20px; align-items: start; }
.hero-shots figure { margin: 0; background: var(--card-2); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
.hero-shots img { width: 100%; height: clamp(220px, 26vw, 310px); display: block; object-fit: contain; background: #0d1017; }
.hero-shots figcaption { font-size: 12px; color: var(--ink-3); padding: 7px 11px; }

.doc-sec { scroll-margin-top: calc(var(--top-h) + 20px); margin: 0 0 18px; }
.doc-sec.lvl-1 {
  background: var(--card); border: 1px solid var(--line);
  border-radius: 15px; padding: 22px 26px 20px; box-shadow: var(--shadow);
  margin-top: 34px; margin-bottom: 18px;
}
.doc-sec.lvl-1:first-of-type { margin-top: 0; }
.doc-sec.lvl-2, .doc-sec.lvl-3 {
  background: var(--card); border: 1px solid var(--line);
  border-radius: 13px; padding: 18px 22px 16px;
  margin: 0 0 14px;
}
.doc-sec.lvl-1 { margin-top: 28px; }
h2.stitle, h3.stitle, h4.stitle { margin: 0 0 12px; line-height: 1.4; color: var(--ink); font-weight: 700; letter-spacing: -.15px; }
h2.stitle { font-size: 22px; display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; padding-bottom: 10px; border-bottom: 1px solid var(--line); }
h3.stitle { font-size: 18.5px; display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
h4.stitle { font-size: 16px; }
.sno { font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: .74em; color: var(--ac-strong); font-weight: 700; flex-shrink: 0; }
html[data-theme="dark"] .sno { color: var(--ac); }
.crumbs { font-size: 12px; color: var(--ink-3); margin: 0 0 6px; }
.sec-body p { margin: 9px 0; }
.sec-body p:first-child { margin-top: 4px; }
.sec-body p:last-child { margin-bottom: 4px; }
.sec-body strong { color: var(--ink); font-weight: 650; }
.sec-body h4.sub-h { margin: 18px 0 8px; font-size: 15.5px; color: var(--ink); }
.sec-body ul, .sec-body ol { margin: 8px 0; padding-left: 22px; }
.sec-body li { margin: 5px 0; }
.sec-body li::marker { color: var(--ac); }
.sec-body code {
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: .88em; background: var(--code-bg); color: var(--code-ink);
  padding: 1.5px 6px; border-radius: 5px; border: 1px solid var(--line);
  word-break: break-all;
}
pre {
  background: var(--code-bg); border: 1px solid var(--line); border-radius: 10px;
  padding: 13px 15px; overflow-x: auto; margin: 11px 0; line-height: 1.6;
  position: relative;
}
pre code { background: none; border: 0; padding: 0; font-size: 13px; color: var(--code-ink); word-break: normal; white-space: pre; }
pre .copy-code {
  position: absolute; right: 8px; top: 8px; font-size: 11px;
  border: 1px solid var(--line-strong); background: var(--card); color: var(--ink-3);
  border-radius: 6px; padding: 2px 8px; cursor: pointer; opacity: .85;
}
pre .copy-code:hover { color: var(--ac-strong); border-color: var(--ac); }
kbd {
  display: inline-block; font-family: ui-monospace, Consolas, monospace; font-size: .85em;
  padding: 1px 6px; border-radius: 5px; border: 1px solid var(--line-strong);
  border-bottom-width: 2px; background: var(--card-2); color: var(--ink); line-height: 1.45;
}
.twrap { overflow-x: auto; margin: 12px 0; border: 1px solid var(--line); border-radius: 10px; }
table.dt { width: 100%; border-collapse: collapse; font-size: 13.5px; line-height: 1.58; background: var(--card); }
table.dt th {
  text-align: left; font-weight: 650; color: var(--ink);
  background: var(--bg-soft); padding: 9px 12px; border-bottom: 1px solid var(--line-strong);
  white-space: nowrap;
}
table.dt td { padding: 8px 12px; border-bottom: 1px solid var(--line); vertical-align: top; color: var(--ink-2); }
table.dt td:first-child { color: var(--ink); font-weight: 500; }
table.dt tr:last-child td { border-bottom: 0; }
table.dt tbody tr:hover td { background: var(--card-2); }

.co { border-radius: 11px; padding: 12px 15px; margin: 13px 0; border: 1px solid var(--line); border-left-width: 4px; font-size: 14.5px; }
.co .co-t { font-weight: 700; margin: 0 0 4px; display: flex; align-items: center; gap: 6px; font-size: 14px; }
.co p { margin: 4px 0 !important; }
.co.tip { background: var(--ac-soft); border-color: var(--ac-line); border-left-color: var(--ac); }
.co.tip .co-t { color: var(--ac-strong); }
.co.why { background: var(--purple-soft); border-color: rgba(124,92,255,.28); border-left-color: var(--purple); }
.co.why .co-t { color: var(--purple); }
.co.warn { background: var(--amber-soft); border-color: rgba(217,119,6,.3); border-left-color: var(--amber); }
.co.warn .co-t { color: var(--amber); }
.co.danger { background: var(--red-soft); border-color: rgba(220,38,38,.3); border-left-color: var(--red); }
.co.danger .co-t { color: var(--red); }
html[data-theme="dark"] .co.tip .co-t { color: var(--ac); }

.pill { display: inline-block; font-size: 11.5px; font-weight: 600; border-radius: 999px; padding: 1px 9px; vertical-align: middle; margin-left: 6px; white-space: nowrap; }
.pill.new { background: var(--green-soft); color: var(--green); border: 1px solid rgba(22,163,74,.25); }
.pill.dev { background: var(--purple-soft); color: var(--purple); }
.pill.soon { background: var(--amber-soft); color: var(--amber); }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 12px 0; }
.minicard { background: var(--card-2); border: 1px solid var(--line); border-radius: 11px; padding: 12px 14px; }
.minicard .mc-t { font-weight: 700; font-size: 14px; margin-bottom: 4px; color: var(--ink); }
.minicard .mc-b { font-size: 13.5px; color: var(--ink-2); line-height: 1.65; }
figure.docfig { margin: 14px 0; background: var(--card-2); border: 1px solid var(--line); border-radius: 11px; overflow: hidden; text-align: center; }
figure.docfig img { width: 100%; height: clamp(220px, 46vw, 480px); display: block; margin: 0 auto; object-fit: contain; background: #0d1017; }
figure.docfig figcaption { font-size: 12.5px; color: var(--ink-3); padding: 8px 12px; border-top: 1px solid var(--line); text-align: left; }

.flash-target { animation: kbFlash 2.4s ease-out; }
@keyframes kbFlash {
  0% { box-shadow: 0 0 0 4px var(--ac), 0 0 0 10px var(--ac-soft); }
  100% { box-shadow: 0 0 0 0 transparent, 0 0 0 0 transparent; }
}
mark { background: rgba(250, 204, 21, .42); color: inherit; border-radius: 3px; padding: 0 2px; }
html[data-theme="dark"] mark { background: rgba(250, 204, 21, .3); color: #fff; }

/* 上一节 / 下一节 */
.sec-nav { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 16px; }
.sn-card {
  display: block; border: 1px solid var(--line); border-radius: 10px; padding: 10px 13px;
  background: var(--card-2); text-decoration: none !important; color: var(--ink) !important;
  transition: border-color .15s;
}
.sn-card:hover { border-color: var(--ac); }
.sn-card.next { text-align: right; }
.sn-dir { display: block; font-size: 11.5px; color: var(--ink-3); margin-bottom: 2px; }
.sn-title { display: block; font-size: 13px; font-weight: 600; color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 搜索结果浮层 */
.search-box-wrap { position: relative; }
.search-results {
  position: absolute; left: 0; right: 0; top: calc(100% + 8px);
  width: min(660px, calc(100vw - 24px));
  background: var(--card); border: 1px solid var(--line-strong); border-radius: 13px;
  box-shadow: var(--shadow-pop); z-index: 120; overflow: hidden;
  max-height: min(68vh, 620px); display: flex; flex-direction: column;
}
.sr-bar { display: flex; justify-content: space-between; align-items: center; padding: 9px 14px; border-bottom: 1px solid var(--line); font-size: 12px; color: var(--ink-3); background: var(--card-2); }
.sr-list { overflow-y: auto; padding: 5px; }
.sr-item { display: block; padding: 9px 11px; border-radius: 8px; text-decoration: none !important; color: var(--ink) !important; cursor: pointer; }
.sr-item:hover, .sr-item.sel { background: var(--ac-soft); }
.sr-crumb { font-size: 11.5px; color: var(--ink-3); margin-bottom: 2px; }
.sr-title { font-size: 14px; font-weight: 650; color: var(--ink); line-height: 1.45; }
.sr-snip { font-size: 12.5px; color: var(--ink-2); line-height: 1.55; margin-top: 3px; }
.sr-empty { padding: 20px 16px; font-size: 13.5px; color: var(--ink-2); }
.sr-tags { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 10px; }
.sr-tags button { border: 1px solid var(--line); background: var(--bg-soft); color: var(--ink-2); border-radius: 999px; padding: 3px 10px; font-size: 12px; cursor: pointer; }
.sr-tags button:hover { border-color: var(--ac); color: var(--ac-strong); }

.page-foot { margin-top: 36px; padding: 20px 6px 0; border-top: 1px solid var(--line); font-size: 13px; color: var(--ink-3); line-height: 1.8; }
.page-foot a { color: var(--ink-2); }

@media (max-width: 1180px) {
  .top-search-wrap { display: none; }
  .side-search-wrap { display: block; }
}
@media (max-width: 960px) {
  .topbar { padding: 0 12px; gap: 9px; }
  #menuBtn { display: inline-flex; flex-shrink: 0; white-space: nowrap; }
  .brand-sub { display: none; }
  .brand-name { font-size: 15.5px; }
  .top-links { display: none; }
  .aud-switch a { padding: 4px 9px; font-size: 12px; }
  .layout { display: block; }
  .sidebar {
    position: fixed; left: 0; top: var(--top-h); bottom: 0; height: auto;
    width: min(320px, 86vw); transform: translateX(-104%);
    transition: transform .22s ease; box-shadow: var(--shadow-pop);
  }
  body.nav-open .sidebar { transform: translateX(0); }
  body.nav-open .scrim { display: block; }
  .main { padding: 16px 13px 56px; }
  .hero { padding: 20px 17px 16px; border-radius: 13px; }
  .hero h1 { font-size: 24px; }
  .hero-shots { grid-template-columns: 1fr; }
  .hero-shots img { height: clamp(200px, 56vw, 270px); }
  figure.docfig img { height: clamp(200px, 62vw, 360px); }
  .doc-sec.lvl-1, .doc-sec.lvl-2, .doc-sec.lvl-3 { padding: 16px 15px 14px; border-radius: 12px; }
  h2.stitle { font-size: 19.5px; }
  h3.stitle { font-size: 17px; }
  .grid2, .sec-nav { grid-template-columns: 1fr; }
  .search-results { position: fixed; left: 10px; right: 10px; width: auto; top: calc(var(--top-h) + 52px); max-height: 70vh; }
}
@media (max-width: 640px) {
  .topbar { padding: 0 10px; gap: 8px; }
  #menuBtn { width: 36px; padding: 0; }
  #menuBtn span { display: none; }
  .aud-switch a { padding: 4px 8px; font-size: 12px; }
}
@media (max-width: 380px) {
  .brand { display: none; }
}
@media print {
  .topbar, .sidebar, .scrim, .sec-nav, .copy-code { display: none !important; }
  .layout { display: block; }
  .doc-sec { break-inside: avoid; box-shadow: none !important; border-color: #ccc; }
  body { background: #fff; color: #000; }
}
"""
