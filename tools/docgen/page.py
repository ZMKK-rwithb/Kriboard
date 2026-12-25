# -*- coding: utf-8 -*-
"""把「章节树」渲染成完整自包含 HTML，并同步产出侧栏多级目录与检索索引。"""
import html
import json
import re
from html.parser import HTMLParser


def esc(s):
    return html.escape(str(s), quote=True)


class TextExtractor(HTMLParser):
    _BLOCK = {"p", "div", "li", "ul", "ol", "tr", "td", "th", "br", "h3", "h4", "pre", "section", "figcaption"}

    def __init__(self):
        super().__init__()
        self.parts = []
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("style", "script"):
            self._skip += 1
        elif tag in self._BLOCK:
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in ("style", "script"):
            self._skip = max(0, self._skip - 1)
        elif tag in self._BLOCK:
            self.parts.append(" ")

    def handle_data(self, data):
        if not self._skip:
            self.parts.append(data)


def plain_text(html_str):
    p = TextExtractor()
    p.feed(html_str or "")
    s = "".join(p.parts)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def plain_title(html_str):
    return plain_text(re.sub(r"<span[^>]*class=\"[^\"]*pill[^\"]*\"[^>]*>.*?</span>", "", html_str or "", flags=re.S))


def render(site, title_full, hero, chapters, hot_words, foot_html):
    """
    site: 'manual' 或 'developer'
    chapters: [{id, title(可含html徽标), intro?, body?, kw?, subs?}]
    所有 id 必须以 u- (manual) 或 d- (developer) 开头，保证两套索引完全隔离。
    """
    prefix = "u-" if site == "manual" else "d-"
    flat = []   # 按文档流平铺的节点: {node, id, no, title_text, title_html, crumb, depth}

    def walk(nodes, depth, parent_nos, parent_titles):
        for idx, n in enumerate(nodes, 1):
            nos = parent_nos + [idx]
            no_str = ".".join(str(x) for x in nos)
            tid = n["id"]
            assert tid.startswith(prefix), "节点 id %r 未带前缀 %s" % (tid, prefix)
            assert not tid.startswith("d-") if site == "manual" else not tid.startswith("u-"), "跨受众 id 污染: %s" % tid
            title_html = n["title"]
            title_text = plain_title(title_html)
            crumb = " › ".join(parent_titles + [title_text])
            flat.append({
                "node": n, "id": tid, "no": no_str, "depth": depth,
                "title_html": title_html, "title_text": title_text,
                "crumb_parent": " › ".join(parent_titles),
                "crumb": crumb,
            })
            subs = n.get("subs") or []
            if subs:
                walk(subs, depth + 1, nos, parent_titles + [title_text])

    walk(chapters, 1, [], [])

    # 目录树 HTML
    def build_tree(nodes, depth, parent_nos):
        items = []
        for idx, n in enumerate(nodes, 1):
            nos = parent_nos + [idx]
            no_str = ".".join(str(x) for x in nos)
            subs = n.get("subs") or []
            has_subs = bool(subs)
            collapsed = " collapsed" if (depth >= 1 and has_subs) else ""
            # 默认一级全展开、二级折叠：既一屏能看全主干，又不至于几千像素长目录
            caret = '<button type="button" class="tcaret" aria-label="展开或收起"></button>' if has_subs else '<span class="tcaret leaf"></span>'
            li = [
                '<li class="titem lvl-%d%s">' % (depth, collapsed),
                '<div class="trow">', caret,
                '<a class="tlink" href="#%s"><span class="tno">%s</span><span class="ttxt">%s</span></a>' % (n["id"], no_str, n["title"]),
                "</div>",
            ]
            if has_subs:
                li.append('<ul class="tlist tchildren">')
                li.append(build_tree(subs, depth + 1, nos))
                li.append("</ul>")
            li.append("</li>")
            items.append("".join(li))
        return "".join(items)

    tree_html = build_tree(chapters, 1, [])

    # 正文 section 平铺渲染，底部附上一节 / 下一节
    sec_parts = []
    for i, rec in enumerate(flat):
        n = rec["node"]
        depth = rec["depth"]
        lvl_cls = min(depth, 3)
        htag = {1: "h2", 2: "h3"}.get(depth, "h4")
        body_html = n.get("intro", "") + n.get("body", "")
        crumb_line = '<div class="crumbs">%s</div>' % esc(rec["crumb_parent"]) if rec["crumb_parent"] else ""
        inner = [
            '<section class="doc-sec lvl-%d" id="%s" data-no="%s">' % (lvl_cls, rec["id"], rec["no"]),
            crumb_line,
            '<%s class="stitle"><span class="sno">%s</span><span class="stxt">%s</span></%s>' % (
                htag, rec["no"], rec["title_html"], htag
            ),
            '<div class="sec-body">%s</div>' % body_html,
        ]
        # 上一节 / 下一节（跨层级顺着文档流走，只给非纯容器小节或所有小节都加，便于顺序阅读）
        content_recs = [r for r in flat if (r["node"].get("intro", "") + r["node"].get("body", "")).strip()]
        cur_pos = next((k for k, r in enumerate(content_recs) if r["id"] == rec["id"]), -1)
        prev_rec = content_recs[cur_pos - 1] if (body_html.strip() and cur_pos > 0) else None
        next_rec = content_recs[cur_pos + 1] if (body_html.strip() and 0 <= cur_pos + 1 < len(content_recs)) else None
        # 避免上一节卡片指向刚读完的父容器：仅当父容器本身有实质内容时才有意义，简单直接给相邻节即可
        nav = ['<div class="sec-nav">']
        if prev_rec:
            nav.append(
                '<a class="sn-card prev" href="#%s"><span class="sn-dir">← 上一节</span><span class="sn-title">%s</span></a>'
                % (prev_rec["id"], esc(prev_rec["no"] + " " + prev_rec["title_text"]))
            )
        else:
            nav.append("<span></span>")
        if next_rec:
            nav.append(
                '<a class="sn-card next" href="#%s"><span class="sn-dir">下一节 →</span><span class="sn-title">%s</span></a>'
                % (next_rec["id"], esc(next_rec["no"] + " " + next_rec["title_text"]))
            )
        nav.append("</div>")
        # 只给有实质正文的节加底部导航，避免连续子节之间上下卡重复刷屏：按「同层级的下一个兄弟」挑更有用
        inner.append("".join(nav) if body_html.strip() else "")
        inner.append("</section>")
        sec_parts.append("".join(inner))

    # 检索索引：每个 section 一条（有正文或标题都算， crumbs 不含自身标题避免重复计算）
    doc_index = []
    for order, rec in enumerate(flat):
        n = rec["node"]
        body_html = n.get("intro", "") + n.get("body", "")
        text = plain_text(body_html)
        if len(text) > 5000:
            text = text[:5000]
        kws = list(n.get("kw") or [])
        kws.extend(re.findall(r"[A-Za-z_][A-Za-z0-9_.-]*", rec["title_text"]))
        doc_index.append({
            "id": rec["id"],
            "title": "%s %s" % (rec["no"], rec["title_text"]),
            "crumb": rec["crumb_parent"] or "Kriboard 文档",
            "text": text,
            "kw": " ".join(kws),
            "order": order,
        })

    other_href = "developer.html" if site == "manual" else "manual.html"
    m_on = " on" if site == "manual" else ""
    d_on = " on" if site == "developer" else ""
    m_on_cls = "on" if site == "manual" else ""
    d_on_cls = "on" if site == "developer" else ""
    site_label = "使用手册（用户版）" if site == "manual" else "开发者文档"
    doc_kind = "用户手册" if site == "manual" else "开发者文档"
    hot_js = json.dumps(hot_words, ensure_ascii=False).replace("</", "<\\/")
    idx_js = json.dumps(doc_index, ensure_ascii=False).replace("</", "<\\/")

    # 直接注入样式和脚本（避免包导入路径假设）
    from .styles import DOC_CSS
    from .scripts import DOC_JS
    doc = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Kriboard __KIND__：把 Krita 面板搬到手机与平板上的完整说明与参考。">
<title>__TITLE__</title>
<link rel="icon" href="assets/icon.jpg">
<style>__CSS__</style>
<script>(function(){try{var t=localStorage.getItem('kriboard.docs.theme');if(t!=='dark'&&t!=='light'){t=(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light';}document.documentElement.setAttribute('data-theme',t);}catch(e){}})();</script>
</head>
<body class="__SITE__">
<header class="topbar">
  <button type="button" id="menuBtn" class="icon-btn" aria-label="打开目录">☰ <span>目录</span></button>
  <div class="brand">
    <a href="index.html" title="返回 Kriboard 官网首页" style="display:flex;align-items:center;gap:9px;text-decoration:none;">
      <img src="assets/icon.jpg" alt="Kriboard">
      <span class="brand-name">Kriboard</span>
    </a>
    <span class="brand-sub">__KIND__</span>
  </div>
  <nav class="aud-switch" aria-label="文档版本切换">
    <a class="__M_ON" href="manual.html">用户手册</a>
    <a class="__D_ON" href="developer.html">开发者文档</a>
  </nav>
  <div class="top-search-wrap search-box-wrap">
    <span class="search-ico">⌕</span>
    <input type="search" class="top-search js-doc-search" placeholder="全文搜索：功能、手势、报错、参数…" aria-label="全文搜索">
    <span class="search-kbd">Ctrl K</span>
  </div>
  <div class="top-spacer"></div>
  <nav class="top-links">
    <a href="index.html">官网首页</a>
    <a href="changelog.html">更新记录</a>
    <a href="__OTHER__">切换到__OTHER_KIND__</a>
  </nav>
  <button type="button" id="themeBtn" class="icon-btn" title="切换深浅色">☾</button>
</header>

<div class="scrim" id="scrim"></div>
<div class="layout">
  <aside class="sidebar" aria-label="__DOC_KIND__目录">
    <div class="side-head">
      <div class="side-search-wrap search-box-wrap">
        <span class="search-ico">⌕</span>
        <input type="search" id="sideSearch" class="side-search js-doc-search" placeholder="全文搜索__DOC_KIND__…" aria-label="全文搜索__DOC_KIND__">
      </div>
      <div class="tree-tools">
        <span class="tree-caption">__KIND__目录</span>
        <div class="tree-btns">
          <button type="button" id="treeExpandAll">展开全部</button>
          <button type="button" id="treeCollapseAll">收起</button>
        </div>
      </div>
    </div>
    <nav class="tree-scroll" id="treeScroll">
      <ul class="tlist">__TREE__</ul>
    </nav>
    <div class="side-foot">
      <a href="__OTHER__">__SWITCH_TEXT__ →</a>
      <a href="https://github.com/ZMKK-rwithb/Kriboard" target="_blank" rel="noopener">GitHub ↗</a>
    </div>
  </aside>
  <main class="main" id="mainContent">
    <div class="content-inner">
      <div class="hero">
        <span class="hero-badge">Kriboard · __SITE_TAG__</span>
        <h1>__HERO_TITLE__</h1>
        <p class="hero-lead">__HERO_LEAD__</p>
        <div class="hero-quick">__HERO_QUICK__</div>
        __HERO_SHOTS__
      </div>
      __SECTIONS__
      <footer class="page-foot">__FOOT__</footer>
    </div>
  </main>
</div>
<script>window.DOC_INDEX = __IDX_JS__;
window.DOC_HOT = __HOT_JS__;</script>
<script>__JS__</script>
</body>
</html>
"""
    other_kind = "开发者文档" if site == "manual" else "使用手册"
    switch_text = "给开发者看：打开开发者文档" if site == "manual" else "找怎么点怎么划：回用户手册"
    replacements = {
        "__DOC_KIND__": doc_kind,
        "__KIND__": doc_kind,
        "__TITLE__": esc(title_full),
        "__SITE__": site,
        "__CSS__": DOC_CSS,
        "__JS__": DOC_JS,
        "__M_ON": m_on_cls,
        "__D_ON": d_on_cls,
        "__OTHER__": other_href,
        "__OTHER_KIND__": other_kind,
        "__SWITCH_TEXT__": switch_text,
        "__TREE__": tree_html,
        "__SITE_TAG__": "使用手册" if site == "manual" else "Developer Reference",
        "__HERO_TITLE__": hero["title"],
        "__HERO_LEAD__": hero["lead"],
        "__HERO_QUICK__": "".join(
            '<a class="qchip" href="#%s">%s</a>' % (hid, esc(label)) for hid, label in hero.get("quick", [])
        ),
        "__HERO_SHOTS__": hero.get("shots", ""),
        "__SECTIONS__": "\n".join(sec_parts),
        "__FOOT__": foot_html,
        "__IDX_JS__": idx_js,
        "__HOT_JS__": hot_js,
    }
    for k, v in replacements.items():
        doc = doc.replace(k, v)
    return doc, [r["id"] for r in flat], doc_index
