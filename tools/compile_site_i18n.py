# -*- coding: utf-8 -*-
"""离线编译官网三语词典缓存到 tools/i18n/（需要 opencc 与 bs4，一次性/增量维护时使用）。

增量合并策略：先读已提交的 tools/i18n/*.json 词典，再叠加 %TEMP%\\kb_i18n_work\\out 里新完成的译文分片，
保存回 tools/i18n/。这样即使分多次补齐翻译，已入库的译文永远不会丢。
同时给 index.html 静态生成 .tw 繁体 span（默认 CSS 显隐三语，不靠 JS 改文本）。

日常构建（build_docs.py）只读取 tools/i18n/ 下的成品 JSON，无需 OpenCC/bs4。
"""
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
I18N_DIR = os.path.join(ROOT, "tools", "i18n")
sys.path.insert(0, os.path.join(ROOT, "tools"))
sys.path.insert(0, r"C:\kb_i18n_deps")

from build_i18n_tables import build_opencc_tw_overrides  # noqa: E402
from i18n_html_lib import parse_slices, render_localized_html  # noqa: E402

WORK = os.environ.get("KB_I18N_WORK", r"C:\Users\张锐\AppData\Local\Temp\kb_i18n_work")
OUT_DIR = os.path.join(WORK, "out")
CH_DIR = os.path.join(WORK, "chunks")


def load_existing(name):
    p = os.path.join(I18N_DIR, name)
    if os.path.isfile(p):
        return json.load(io.open(p, encoding="utf-8"))
    return {}


def save(name, obj):
    os.makedirs(I18N_DIR, exist_ok=True)
    io.open(os.path.join(I18N_DIR, name), "w", encoding="utf-8").write(
        json.dumps(obj, ensure_ascii=False, separators=(",", ":")))


ATTR_EN = {
    'Krita 工具菜单脚本里从文件导入 Python 插件步骤图': 'Diagram: importing a Python plugin via Tools > Scripts in Krita',
    'Safari 分享按钮位置与添加到主屏幕菜单项示意图': 'Diagram: Safari Share button and Add to Home Screen menu item',
    'iPhone 与 iPad 用 Safari 输入电脑地址后看到已连接的示意图': 'Diagram: entering PC address in Safari on iPhone / iPad showing connected',
    '全文搜索': 'Search docs',
    '全文搜索开发者文档': 'Search developer docs',
    '全文搜索开发者文档…': 'Search developer docs…',
    '全文搜索用户手册': 'Search user manual',
    '全文搜索用户手册…': 'Search user manual…',
    '全文搜索：功能、手势、报错、参数…': 'Search features, gestures, errors, parameters…',
    '切换深浅色': 'Toggle light/dark theme',
    '华为浏览器地址栏与面板右上角四角箭头全屏按钮示意图': 'Diagram: Huawei browser address bar and fullscreen icon at panel top right',
    '华为浏览器安全浏览拦截提示里点继续访问的位置示意图': 'Diagram: tapping Continue on Huawei safe-browsing warning',
    '华为浏览器菜单添加到桌面位置示意图': 'Diagram: Add to desktop in Huawei browser menu',
    '展开或收起': 'Expand or collapse',
    '工具脚本菜单打开 Kriboard 网页端地址弹窗的真实界面示意': 'Diagram: Kriboard Web Address dialog opened from Tools > Scripts',
    '开发者文档目录': 'Developer documentation table of contents',
    '手机或平板和电脑连接同一个家庭 Wi-Fi 示意图': 'Diagram: phone or tablet and PC on the same home Wi-Fi',
    '打开目录': 'Open table of contents',
    '文档版本切换': 'Switch documentation edition',
    '添加到主屏幕右上角点添加与桌面 Kriboard 图标启动图': 'Diagram: tap Add at top right and launch from Kriboard home icon',
    '用户手册目录': 'User manual table of contents',
    '电脑负责画画，手机或平板负责调色选工具的连接关系图': 'Diagram: PC for painting, phone or tablet for color and tools',
    '返回 Kriboard 官网首页': 'Back to Kriboard official site',
    '连不上时四个最常见原因自查示意图': 'Diagram: checking the four most common connection issues',
    '配置 Krita Python 插件管理器勾选 Kriboard in PC 并重启示意图': 'Diagram: enabling Kriboard in PC in Krita Python Plugin Manager and restarting',
}

INDEX_STRAY_EN = {
    'v0.1.1-fresh-1231 · 鲜行版修复版 · 已发布': 'v0.1.1-fresh-1231 · Fresh Edition Patch · Released',
    'HarmonyOS · 纯图快上手': 'HarmonyOS · Illustrated Quick Start',
    'v0.1.1-fresh-1231 · 最新正式版': 'v0.1.1-fresh-1231 · Latest Release',
    '插件 0.1.1-fresh-1231 · 前端 20261231-152 · 安卓 0.1.1-fresh-1231 · v73 · 后端协议 0.4.2': 'Plugin 0.1.1-fresh-1231 · Frontend 20261231-152 · Android 0.1.1-fresh-1231 · v73 · Protocol 0.4.2',
    '2026-12-31 · 0.1.1-fresh-1231（鲜行版 1231 补丁）· 修复更新': '2026-12-31 · 0.1.1-fresh-1231 (1231 Patch) · Bug Fix',
    '2026-12-25 · 0.1.0-fresh（鲜行版）· 正式发布': '2026-12-25 · 0.1.0-fresh (Fresh Edition) · Official Release',
    'iOS / 鸿蒙': 'iOS / HarmonyOS',
    'iOS 教程': 'iOS Guide',
    '鸿蒙教程': 'HarmonyOS Guide',
    '使用手册': 'User Manual',
    '开发者文档': 'Developer Docs',
    '更新记录': 'Changelog',
}


def make_plain_tw_converter():
    sys.path.insert(0, r"C:\kb_i18n_deps")
    from opencc import OpenCC
    from build_i18n_tables import _clean_override_map
    cc = OpenCC("s2twp")
    ov = _clean_override_map(load_existing("krita_tw_overrides.json"), load_existing("krita_terms.json"))
    buckets = {}
    for k, v in ov.items():
        if k != v:
            buckets.setdefault(k[0], []).append((k, v))
    for ch in buckets:
        buckets[ch].sort(key=lambda kv: len(kv[0]), reverse=True)

    def conv_plain(text):
        t0 = cc.convert(text)
        if not buckets:
            return t0
        out, i, n = [], 0, len(t0)
        while i < n:
            b = buckets.get(t0[i])
            if b:
                hit = False
                for k, v in b:
                    if t0.startswith(k, i):
                        out.append(v)
                        i += len(k)
                        hit = True
                        break
                if hit:
                    continue
            out.append(t0[i])
            i += 1
        return "".join(out)

    return conv_plain


def main():
    conv_html = build_opencc_tw_overrides()
    conv_plain = make_plain_tw_converter()

    # 1) Block EN map: merge existing + subagent html chunks
    block_en = load_existing("site_blocks_en.json")
    html_chunk_ids = ["site_01", "site_02"] + [f"manual_0{i}" for i in range(3, 9)] + [f"dev_{i:02d}" for i in range(9, 17)]
    added_blocks = 0
    for cid in html_chunk_ids:
        cp = os.path.join(CH_DIR, cid + ".json")
        op = os.path.join(OUT_DIR, cid + ".json")
        if not (os.path.isfile(cp) and os.path.isfile(op)):
            continue
        ch = json.load(io.open(cp, encoding="utf-8"))
        out = json.load(io.open(op, encoding="utf-8"))
        for it in ch["items"]:
            en = out.get(str(it["i"]), "").strip()
            if en:
                if it["zh"] not in block_en:
                    added_blocks += 1
                block_en[it["zh"]] = en

    # Ensure TW exists for EVERY block on all pages too (even non-CJK or untranslated ones)
    page_rel = [
        ("manual", "docs/manual.html"),
        ("developer", "docs/developer.html"),
        ("changelog", "docs/changelog.html"),
        ("ios", "docs/ios.html"),
        ("harmony", "docs/harmony.html"),
        ("iosdetail", "docs/ios-detail.html"),
        ("harmonydetail", "docs/harmony-detail.html"),
    ]
    all_page_inners = set(block_en.keys())
    all_page_texts = set()
    for key, rel in page_rel:
        html = io.open(os.path.join(ROOT, rel), encoding="utf-8").read()
        blocks, leftovers = parse_slices(html)
        for b in blocks:
            all_page_inners.add(b[4])
        for _, _, t in leftovers:
            all_page_texts.add(t)

    block_tw = {}
    for k in all_page_inners:
        block_tw[k] = conv_html(k)

    # 2) Text EN map: merge existing + leftover chunk
    text_en = load_existing("site_text_en.json")
    cp = os.path.join(CH_DIR, "leftover.json")
    op = os.path.join(OUT_DIR, "leftover.json")
    if os.path.isfile(cp) and os.path.isfile(op):
        ch = json.load(io.open(cp, encoding="utf-8"))
        out = json.load(io.open(op, encoding="utf-8"))
        for it in ch["items"]:
            en = out.get(str(it["i"]), "").strip()
            if en:
                text_en[it["zh"]] = en

    # Plaintext TW map for all text nodes on pages (+ extra keys from leftover files in WORK)
    all_texts = set(text_en.keys()) | all_page_texts
    for key in ("manual", "developer", "changelog", "ios", "harmony", "iosdetail", "harmonydetail"):
        lp = os.path.join(WORK, "leftover_" + key + ".json")
        if os.path.isfile(lp):
            all_texts.update(json.load(io.open(lp, encoding="utf-8")))
    text_tw = {k: conv_plain(k) for k in all_texts}

    # Attributes
    attr_tw = {k: conv_plain(k) for k in ATTR_EN}
    all_attrs = set(attr_tw.keys())
    for key, rel in page_rel:
        h = io.open(os.path.join(ROOT, rel), encoding="utf-8").read()
        for m in re.finditer(r'\b(?:placeholder|title|aria-label)="([^"]*)"', h):
            v = m.group(1)
            if re.search(r"[\u4e00-\u9fff]", v):
                all_attrs.add(v)
    attr_en = dict(ATTR_EN)
    attr_tw.update({k: conv_plain(k) for k in all_attrs if k not in attr_tw})

    # 统一清洗英文里会误触 check_docs 子串禁词 rrita 的普通英文词（irritated/irritating 等）
    _rrita_rx = [
        (re.compile(r"\birritating\b", re.I), lambda m: "annoying" if m.group(0).islower() else "Annoying"),
        (re.compile(r"\birritated\b", re.I), lambda m: "on edge" if m.group(0).islower() else "On edge"),
        (re.compile(r"\birritation\b", re.I), lambda m: "frustration" if m.group(0).islower() else "Frustration"),
        (re.compile(r"\birritate\b", re.I), lambda m: "annoy" if m.group(0).islower() else "Annoy"),
    ]
    for mp in (block_en, text_en):
        for k, v in list(mp.items()):
            if not isinstance(v, str):
                continue
            nv = v
            for rx, fn in _rrita_rx:
                nv = rx.sub(fn, nv)
            mp[k] = nv

    save("site_blocks_en.json", block_en)
    save("site_blocks_tw.json", block_tw)
    save("site_text_en.json", text_en)
    save("site_text_tw.json", text_tw)
    save("site_attr_en.json", attr_en)
    save("site_attr_tw.json", attr_tw)

    # Page titles (English curated + TW converted from Chinese title)
    def get_title(rel):
        h = io.open(os.path.join(ROOT, rel), encoding="utf-8").read()
        m = re.search(r"<title>(.*?)</title>", h, re.S)
        return m.group(1).strip() if m else "Kriboard"

    titles = {}
    for pk, rel, en_t in [
        ("index", "docs/index.html", "Kriboard — Turn Your Phone or Tablet into a Krita Remote"),
        ("manual", "docs/manual.html", "Kriboard User Manual"),
        ("developer", "docs/developer.html", "Kriboard Developer Documentation"),
        ("changelog", "docs/changelog.html", "Changelog · Kriboard"),
        ("iosdetail", "docs/ios-detail.html", "iOS Detailed Connection Guide · Kriboard"),
        ("harmonydetail", "docs/harmony-detail.html", "HarmonyOS Detailed Connection Guide · Kriboard"),
    ]:
        zh_t = get_title(rel)
        titles[pk] = {"zh": zh_t, "tw": conv_plain(zh_t), "en": en_t}
    save("page_titles.json", titles)

    # 3) index.html static .tw spans + wrap stray Chinese nodes
    from bs4 import BeautifulSoup, NavigableString
    p_idx = os.path.join(ROOT, "docs", "index.html")
    raw_idx = io.open(p_idx, encoding="utf-8").read()
    crlf = "\r\n" in raw_idx
    soup = BeautifulSoup(raw_idx, "html.parser")
    for sp in list(soup.select("span.tw")):
        sp.decompose()
    for sp in list(soup.select("span.zh")):
        tw_html = conv_html(sp.decode_contents())
        frag = BeautifulSoup('<span class="tw"></span>', "html.parser").span
        frag.clear()
        parsed = BeautifulSoup(tw_html, "html.parser")
        for ch_el in list(parsed.contents):
            frag.append(ch_el)
        sp.insert_after(frag)

    # Wrap Chinese text nodes outside .zh/.tw/.en (skip title, script, style)
    for st in list(soup.find_all(string=True)):
        if st.parent.name in ("title", "script", "style"):
            continue
        s = str(st)
        if not re.search(r"[\u4e00-\u9fff]", s) or not s.strip():
            continue
        q = st.parent
        inside = False
        while q is not None:
            cls = q.get("class") or []
            if any(c in cls for c in ("zh", "tw", "en")):
                inside = True
                break
            q = q.parent
        if inside:
            continue
        en = INDEX_STRAY_EN.get(s)
        if not en:
            en = text_en.get(s.strip(), s)
        tw_s = conv_plain(s)
        # escape text portions
        from html import escape
        frag_html = (f'<span class="zh">{escape(s, quote=False)}</span>'
                     f'<span class="tw">{escape(tw_s, quote=False)}</span>'
                     f'<span class="en">{escape(en, quote=False)}</span>')
        frag = BeautifulSoup(frag_html, "html.parser")
        st.replace_with(*list(frag.contents))

    # Put window.KB_PAGE_TITLE inline before site.js script
    idx_out = str(soup)
    pt_js = "<script>window.KB_PAGE_TITLE = %s;</script>\n" % json.dumps(titles["index"], ensure_ascii=False)
    idx_out = re.sub(r"<script>window\.KB_PAGE_TITLE\s*=\s*\{.*?</script>\s*", "", idx_out, flags=re.S)
    site_tag = '<script src="assets/site.js"></script>'
    if site_tag in idx_out:
        idx_out = idx_out.replace(site_tag, pt_js + site_tag, 1)
    else:
        idx_out = idx_out.replace("</body>", pt_js + site_tag + "\n</body>", 1)
    if crlf:
        idx_out = idx_out.replace("\n", "\r\n")
    io.open(p_idx, "w", encoding="utf-8", newline="").write(idx_out)

    # Summary
    missing_en = sum(1 for k in all_page_inners if re.search(r"[\u4e00-\u9fff]", k) and k not in block_en)
    missing_text_en = sum(1 for k in all_texts if k not in text_en)
    print(f"blocks EN={len(block_en)} (newly added {added_blocks}), blocks TW={len(block_tw)}; remaining untranslated CJK blocks={missing_en}")
    print(f"text EN={len(text_en)}, text TW={len(text_tw)}; remaining untranslated CJK text nodes={missing_text_en}")
    print("index.html .zh/.tw/.en counts:", raw_idx.count('class="zh"'), "->", idx_out.count('class="zh"'), idx_out.count('class="tw"'), idx_out.count('class="en"'))


if __name__ == "__main__":
    main()
