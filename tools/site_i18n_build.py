# -*- coding: utf-8 -*-
"""构建期把预计算好的三语词典注入 HTML（纯标准库，不依赖 bs4 / OpenCC）。

词典缓存位于 tools/i18n/（由 tools/compile_site_i18n.py 离线生成并提交）：
  - site_blocks_en.json / site_blocks_tw.json : { 块 innerHTML 原文: 英文/繁体 innerHTML }
  - site_text_en.json / site_text_tw.json     : { 零散文本节点原文: 英文/繁体译文 }
  - site_attr_en.json / site_attr_tw.json     : { title/placeholder/aria-label 原文: 译文 }
  - page_titles.json                         : { "manual": {"zh":...,"tw":...,"en":...}, ... }
"""
import io
import json
import os
import re

from i18n_html_lib import add_data_kbi, render_localized_html, parse_slices

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")
ASSETS = os.path.join(DOCS, "assets")
I18N_DIR = os.path.join(ROOT, "tools", "i18n")

_CACHE = {}

LANGSW_CSS = (
    ".langsw{display:inline-flex;gap:2px;align-items:center;border:1px solid var(--line,var(--line2,#333));"
    "border-radius:99px;padding:2px;margin:0 6px;background:var(--card,transparent);flex:none}"
    ".langsw button{border:0;background:transparent;color:var(--tx3,var(--muted,#999));font-size:12px;"
    "padding:3px 8px;border-radius:99px;cursor:pointer;font-family:inherit;line-height:1.4}"
    ".langsw button.on{background:var(--accent,#4a9eff);color:#fff}"
    ".langsw button:hover:not(.on){color:var(--accent,#4a9eff)}"
)


def _load_cache(name, default):
    if name not in _CACHE:
        p = os.path.join(I18N_DIR, name)
        if os.path.isfile(p):
            _CACHE[name] = json.load(io.open(p, encoding="utf-8"))
        else:
            _CACHE[name] = default
    return _CACHE[name]


def _page_payload(page_key, title_info, en_arr, tw_arr, text_keys, attr_keys):
    t_en = _load_cache("site_text_en.json", {})
    t_tw = _load_cache("site_text_tw.json", {})
    a_en = _load_cache("site_attr_en.json", {})
    a_tw = _load_cache("site_attr_tw.json", {})

    text_en_sub = {k: t_en[k] for k in text_keys if k in t_en}
    text_tw_sub = {k: t_tw[k] for k in text_keys if k in t_tw}
    # 复制按钮由 JS 运行时动态创建（源码静态 HTML 里没有），必须把它的文案键无条件放进运行时映射
    for ck in ('复制', '已复制', '已复制 ✓', '复制代码'):
        if ck in t_en:
            text_en_sub[ck] = t_en[ck]
        if ck in t_tw:
            text_tw_sub[ck] = t_tw[ck]
    attr_en_sub = {k: a_en[k] for k in attr_keys if k in a_en}
    attr_tw_sub = {k: a_tw[k] for k in attr_keys if k in a_tw}

    def _attr_dquotes_to_single(obj):
        def walk(x):
            if isinstance(x, str):
                return re.sub(r"(<[^<>]+>)", lambda m: re.sub(r"([\w:-]+)=\"([^\"]*)\"", r"\1='\2'", m.group(1)), x)
            if isinstance(x, list):
                return [walk(v) for v in x]
            if isinstance(x, dict):
                return {k: walk(v) for k, v in x.items()}
            return x
        return walk(obj)

    def safe_json(obj, compact=False):
        txt = json.dumps(_attr_dquotes_to_single(obj), ensure_ascii=False, separators=(",", ":") if compact else None)
        return re.sub(r"</script", r"<\/script", txt, flags=re.I)

    js = (
        "window.KB_PAGE_TITLE = %s;\n"
        "window.KB_PAGE_I18N = %s;\n"
        "window.KB_PAGE_TEXT_I18N = %s;\n"
        "window.KB_PAGE_ATTR_I18N = %s;\n"
    ) % (
        safe_json(title_info),
        safe_json({"en": en_arr, "tw": tw_arr}, compact=True),
        safe_json({"en": text_en_sub, "tw": text_tw_sub}, compact=True),
        safe_json({"en": attr_en_sub, "tw": attr_tw_sub}, compact=True),
    )
    return js


def _attr_keys_in_html(html):
    keys = set()
    for m in re.finditer(r'\b(?:placeholder|title|aria-label)="([^"]*)"', html):
        v = m.group(1)
        if re.search(r"[\u4e00-\u9fff]", v):
            keys.add(v)
    return keys


def inject_doc_i18n(html_text, page_key):
    """给 manual.html / developer.html 注入内联三语词典与内联 site.js（默认 DOM 保持中文不变）。"""
    titles = _load_cache("page_titles.json", {})
    title_info = titles.get(page_key, {})
    tagged, inners = add_data_kbi(html_text)
    b_en = _load_cache("site_blocks_en.json", {})
    b_tw = _load_cache("site_blocks_tw.json", {})
    en_arr = [b_en.get(x, "") for x in inners]
    tw_arr = [b_tw.get(x, "") for x in inners]

    _, leftovers = parse_slices(tagged)
    text_keys = set(t for _, _, t in leftovers)
    attr_keys = _attr_keys_in_html(tagged)

    payload_js = _page_payload(page_key, title_info, en_arr, tw_arr, text_keys, attr_keys)
    site_js = io.open(os.path.join(ASSETS, "site.js"), encoding="utf-8").read()
    # 防止内联脚本里意外出现 </script>
    site_js_safe = re.sub(r"</script", r"<\\/script", site_js, flags=re.I)

    # 注入样式
    if ".langsw{" not in tagged:
        if "</style>" in tagged:
            tagged = tagged.replace("</style>", LANGSW_CSS + "\n</style>", 1)
        else:
            tagged = tagged.replace("</head>", "<style>" + LANGSW_CSS + "</style></head>", 1)

    # 用 data-i18n-html="1" 标记说明内容区属性供 JS 判断？不必：site.js 通过 [data-kbi] 和 textMap 自动工作。
    inline_block = "<script>" + payload_js + site_js_safe + "</script>"
    # 插在 </body> 前（此时 window.DOC_INDEX 与主脚本均已定义）
    tagged = tagged.replace("</body>", inline_block + "\n</body>", 1)
    return tagged


def update_static_i18n_page(rel_filename):
    """处理 docs/ 下静态 HTML（changelog / ios-detail / harmony-detail）：
    打 data-kbi、生成外部 assets/i18n_<base>.js 数据文件、确保 <script src="assets/site.js"> 前引用它。
    幂等可重复执行。
    """
    base = rel_filename.replace(".html", "")
    path = os.path.join(DOCS, rel_filename)
    html = io.open(path, encoding="utf-8").read()

    titles = _load_cache("page_titles.json", {})
    title_info = titles.get(base, {})

    tagged, inners = add_data_kbi(html)
    b_en = _load_cache("site_blocks_en.json", {})
    b_tw = _load_cache("site_blocks_tw.json", {})
    en_arr = [b_en.get(x, "") for x in inners]
    tw_arr = [b_tw.get(x, "") for x in inners]
    _, leftovers = parse_slices(tagged)
    text_keys = set(t for _, _, t in leftovers)
    attr_keys = _attr_keys_in_html(tagged)
    payload_js = _page_payload(base, title_info, en_arr, tw_arr, text_keys, attr_keys)

    data_rel = f"assets/i18n_{base}.js"
    data_path = os.path.join(ASSETS, f"i18n_{base}.js")
    io.open(data_path, "w", encoding="utf-8", newline="\n").write("// 由 tools/site_i18n_build.py 生成\n" + payload_js)

    tag_script = f'<script src="{data_rel}"></script>'
    tagged = tagged.replace(tag_script + "\n", "")
    tagged = tagged.replace(tag_script, "")
    site_tag = '<script src="assets/site.js"></script>'
    if site_tag in tagged:
        tagged = tagged.replace(site_tag, tag_script + "\n" + site_tag, 1)
    elif "</body>" in tagged:
        tagged = tagged.replace("</body>", tag_script + "\n" + site_tag + "\n</body>", 1)
    io.open(path, "w", encoding="utf-8", newline="\n").write(tagged)


def ensure_index_static_tri_lang():
    """把 docs/index.html 里的 .zh 元素自动补齐 .tw 繁体 span，并把 13 处未包 span 的中文包成 zh/tw/en 三语 span。"""
    # 此步骤由 tools/compile_site_i18n.py 离线完成并写入 index.html（需要 OpenCC 与英文对照），
    # 在 build_docs.py 里只保证 <script src="assets/site.js"> 存在。
    p = os.path.join(DOCS, "index.html")
    html = io.open(p, encoding="utf-8").read()
    if '<script src="assets/site.js"></script>' not in html and "</body>" in html:
        html = html.replace("</body>", '<script src="assets/site.js"></script>\n</body>', 1)
        io.open(p, "w", encoding="utf-8", newline="\n").write(html)


LANG_LINKS_STYLE = "font-size:12px;margin-left:10px;white-space:nowrap;"


def write_mobile_static_variants(ios_html, harmony_html):
    """基于新生成的 ios.html / harmony.html 输出 4 个零 JS 本地化静态页，并给全部 6 个页注入纯 HTML 语言链接。

    全部只用标准库渲染，返回 {文件名: html字符串} 映射供 build_docs 落盘与校验。
    """
    b_en = _load_cache("site_blocks_en.json", {})
    b_tw = _load_cache("site_blocks_tw.json", {})
    t_en = _load_cache("site_text_en.json", {})
    t_tw = _load_cache("site_text_tw.json", {})
    a_en = _load_cache("site_attr_en.json", {})
    a_tw = _load_cache("site_attr_tw.json", {})

    families = [
        ("ios", "ios.html", ios_html),
        ("harmony", "harmony.html", harmony_html),
    ]

    def lang_links_html(fam, cur):
        links = []
        labels = [("", "简体"), ("-tw", "繁體"), ("-en", "English")]
        for suf, label in labels:
            href = fam + suf + ".html"
            active = (suf == cur)
            st = ("font-weight:700;color:#9cc5ff;" if active else "color:#8ea2c0;") + "text-decoration:none;margin-left:10px;font-size:12px;"
            links.append(f'<a href="{href}" data-keep-href style="{st}">{label}</a>')
        return '<span style="white-space:nowrap;margin-left:8px;">' + "".join(links) + "</span>"

    out_map = {}
    for fam, base_file, src_html in families:
        for suf, lang_code, is_en in [("", "zh-CN", False), ("-tw", "zh-TW", False), ("-en", "en", True)]:
            if suf == "":
                out_html = src_html
            else:
                b_map = b_en if is_en else b_tw
                t_map = t_en if is_en else t_tw
                a_map = a_en if is_en else a_tw
                out_html = render_localized_html(src_html, b_map, t_map, a_map)
                out_html = out_html.replace('lang="zh-CN"', f'lang="{lang_code}"', 1)
            # 跨平台链接（如「去鸿蒙专用教程」「iOS 图解教程」nav）跟随当前语言版本
            if suf != "":
                for other_fam in ("ios", "harmony"):
                    out_html = out_html.replace(f'href="{other_fam}.html"', f'href="{other_fam}{suf}.html"')
                    out_html = out_html.replace(f'href="./{other_fam}.html"', f'href="./{other_fam}{suf}.html"')
            # 注入纯 HTML 语言链接：放在导航 </nav> 前（start_page 模板里有 </nav>）
            ll = lang_links_html(fam, suf)
            if "</nav>" in out_html:
                out_html = out_html.replace("</nav>", ll + "</nav>", 1)
            else:
                out_html = out_html.replace("<body>", "<body>" + ll, 1)
            out_map[f"{fam}{suf}.html"] = out_html
    return out_map
