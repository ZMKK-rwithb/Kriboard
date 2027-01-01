# -*- coding: utf-8 -*-
"""生成 Kriboard 官网说明文档（docs/manual.html 用户版；docs/developer.html 开发者版就绪后一并生成）。

用法：
    python tools/build_docs.py            # 生成存在的分册
    python tools/build_docs.py --manual   # 只生成用户手册
"""
import io
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))

from docgen.page import render  # noqa: E402
from site_i18n_build import inject_doc_i18n, write_mobile_static_variants, update_static_i18n_page, ensure_index_static_tri_lang  # noqa: E402

# 兼容旧站内锚点：旧版 manual.html 曾是 10 个一级平铺锚点（index.html 等页面可能用得到），
# 在页面顶部放隐藏锚点别名，保证旧链接跳转不丢位置。
LEGACY_ANCHOR_MAP = {
    "connect": "u-connect",
    "ui": "u-grid-bar",
    "modules": "u-modules",
    "layout": "u-edit",
    "layers": "u-mod-layers",
    "settings": "u-settings",
    "gestures": "u-gestures-all",
    "perf": "u-perf",
    "tech": "u-legal",
    "limits": "u-faq-conn",
}


def check_internal_links(html_text, label):
    ids = set(re.findall(r'\bid="([^"]+)"', html_text))
    hrefs = re.findall(r'href="#([^"]+)"', html_text)
    missing = sorted(set(h for h in hrefs if h and h not in ids))
    if missing:
        raise SystemExit("%s 内部锚点缺失: %s" % (label, ", ".join(missing)))
    return len(hrefs)


def write_manual():
    from docgen.manual_content import build_manual_args

    args = build_manual_args()
    html_text, ids, index_items = render(*args)
    # 在 body 起始后注入旧锚点兼容空锚点，避免页内搜索计数干扰
    anchors = "".join('<span id="%s" class="legacy-anchor"></span>' % k for k in LEGACY_ANCHOR_MAP)
    html_text = html_text.replace("<body>", "<body>" + anchors, 1)
    # 旧锚点本身也是 id，再补一次跳转映射在 JS 启动前同步跳到新章节
    map_js = "<script>(function(){var m=%s,h=location.hash.slice(1);if(m[h]){location.replace('#'+m[h]);}})();</script>" % (
        __import__("json").dumps(LEGACY_ANCHOR_MAP, ensure_ascii=False).replace("</", "<\\/"),
    )
    html_text = html_text.replace("</body>", map_js + "</body>", 1)
    html_text = inject_doc_i18n(html_text, "manual")

    nlinks = check_internal_links(html_text, "manual.html")
    out = os.path.join(ROOT, "docs", "manual.html")
    io.open(out, "w", encoding="utf-8", newline="\n").write(html_text)
    print("wrote %s: %.1f KB, ids=%d, index_items=%d, internal_hrefs=%d"
          % (out, os.path.getsize(out) / 1024.0, len(ids), len(index_items), nlinks))


def write_mobile_guides():
    from docgen.start_page import build_ios_page_html, build_harmony_page_html

    out_map = write_mobile_static_variants(build_ios_page_html(), build_harmony_page_html())
    for label in sorted(out_map):
        text = out_map[label]
        # 纯静态图解页铁律：零 JS、零设备切换器（语言间只有纯 <a> 链接）
        assert "<script" not in text.lower(), f"{label} must have zero <script>"
        nlinks = check_internal_links(text, label)
        out = os.path.join(ROOT, "docs", label)
        io.open(out, "w", encoding="utf-8", newline="\n").write(text)
        print("wrote %s: %.1f KB, internal_hrefs=%d"
              % (out, os.path.getsize(out) / 1024.0, nlinks))


def write_static_site_i18n():
    for fn in ("changelog.html", "ios-detail.html", "harmony-detail.html"):
        update_static_i18n_page(fn)
        print("injected i18n into docs/%s" % fn)
    ensure_index_static_tri_lang()


def write_developer():
    try:
        from docgen.developer_content import build_developer_args  # noqa
    except ImportError:
        print("skip developer.html (developer_content.py 尚未编写)")
        return False
    args = build_developer_args()
    html_text, ids, index_items = render(*args)
    html_text = inject_doc_i18n(html_text, "developer")
    nlinks = check_internal_links(html_text, "developer.html")
    out = os.path.join(ROOT, "docs", "developer.html")
    io.open(out, "w", encoding="utf-8", newline="\n").write(html_text)
    print("wrote %s: %.1f KB, ids=%d, index_items=%d, internal_hrefs=%d"
          % (out, os.path.getsize(out) / 1024.0, len(ids), len(index_items), nlinks))
    return True


if __name__ == "__main__":
    only_manual = "--manual" in sys.argv
    write_manual()
    if not only_manual:
        write_developer()
        write_mobile_guides()
        write_static_site_i18n()
