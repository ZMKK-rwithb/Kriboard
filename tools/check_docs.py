# -*- coding: utf-8 -*-
"""Kriboard 文档自动校验守门员。

用法：
    python -X utf8 tools/check_docs.py

任何一项检查失败都会收集全部问题一次性列出，并以退出码 1 结束；
全部通过时打印各组 [PASS] 与 ALL DOCS CHECKS PASSED，退出码为 0。
维护规范见 docs/DOC_RULES.md。
"""
import ast
import glob
import io
import json
import os
import re
import sys
from urllib.parse import unquote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")


def read_text(path):
    with io.open(path, encoding="utf-8") as f:
        return f.read()


def strip_code_blocks(html_text):
    s = re.sub(r"<script\b[^>]*>.*?</script>", "", html_text, flags=re.S | re.I)
    s = re.sub(r"<style\b[^>]*>.*?</style>", "", s, flags=re.S | re.I)
    return s


def extract_ids(html_text):
    return set(re.findall(r'\bid="([^"]+)"', html_text))


def extract_section_ids(html_text):
    body = strip_code_blocks(html_text)
    return re.findall(r'<section\b[^>]*\bid="([^"]+)"', body)


def extract_doc_index(html_text):
    m = re.search(r"window\.DOC_INDEX\s*=\s*(\[.*?\]);\s*\nwindow\.DOC_HOT", html_text, flags=re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(1))
    except Exception as e:
        raise ValueError("DOC_INDEX JSON 解析失败: %s" % e)


def has_on_topbar_link(html_text, target):
    body = strip_code_blocks(html_text)
    tags = re.findall(r'<a\b[^>]*href="%s"[^>]*>' % re.escape(target), body)
    for tag in tags:
        m = re.search(r'class="([^"]*)"', tag)
        if m and "on" in m.group(1).split():
            return True
    return False


def extract_ops():
    """用 AST 从 krita/kriboard/server.py 的 _build_ops 提取全部 op key。"""
    srv_path = os.path.join(ROOT, "krita", "kriboard", "server.py")
    src = read_text(srv_path)
    tree = ast.parse(src)
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name == "_build_ops":
            for sub in ast.walk(node):
                if isinstance(sub, ast.Return) and isinstance(sub.value, ast.Dict):
                    keys = []
                    for k_node in sub.value.keys:
                        k = ast.literal_eval(k_node)
                        if k not in keys:
                            keys.append(k)
                    return keys
    raise RuntimeError("未能在 server.py 的 _build_ops 中找到 return 字典")


SITE_HTML_NAMES = ["manual.html", "developer.html", "index.html", "changelog.html", "harmony.html", "ios.html", "ios-tw.html", "ios-en.html", "harmony-tw.html", "harmony-en.html", "ios-detail.html", "harmony-detail.html"]


def group_files(errors):
    required = [
        "docs/index.html", "docs/changelog.html", "docs/harmony.html", "docs/ios.html", "docs/ios-tw.html", "docs/ios-en.html", "docs/harmony-tw.html", "docs/harmony-en.html", "docs/ios-detail.html", "docs/harmony-detail.html",
        "docs/DOC_RULES.md", "docs/PROTOCOL.md", "docs/网页版连接指南.md", "README.md",
    ]
    for rel in required:
        if not os.path.isfile(os.path.join(ROOT, rel)):
            errors.append("缺少必需文件：%s" % rel)
    big = [("docs/manual.html", 200 * 1024), ("docs/developer.html", 200 * 1024)]
    for rel, min_size in big:
        p = os.path.join(ROOT, rel)
        if not os.path.isfile(p):
            errors.append("缺少文件：%s" % rel)
        else:
            sz = os.path.getsize(p)
            if sz <= min_size:
                errors.append("%s 体积仅 %.1f KB，低于下限 %.0f KB（疑似旧简版文档回退，请先跑 build_docs.py）"
                              % (rel, sz / 1024.0, min_size / 1024.0))
    src_files = [
        "tools/docgen/manual_part1.py", "tools/docgen/manual_modules_a.py",
        "tools/docgen/manual_modules_b.py", "tools/docgen/manual_part3.py",
        "tools/docgen/manual_content.py", "tools/docgen/developer_content.py",
        "tools/docgen/dev_part1.py", "tools/docgen/dev_part2.py", "tools/docgen/dev_part3.py",
        "tools/docgen/dev_part4.py", "tools/docgen/dev_part5.py",
        "tools/docgen/page.py", "tools/docgen/styles.py", "tools/docgen/scripts.py",
        "tools/docgen/start_page.py",
        "tools/build_i18n_tables.py", "tools/site_i18n_build.py", "tools/i18n_html_lib.py",
        "tools/i18n/ui_en.json", "tools/i18n/extra_ui.json", "tools/i18n/krita_terms.json",
        "tools/i18n/site_blocks_en.json", "tools/i18n/site_blocks_tw.json",
        "tools/i18n/site_text_en.json", "tools/i18n/site_text_tw.json",
    ]
    for rel in src_files:
        if not os.path.isfile(os.path.join(ROOT, rel)):
            errors.append("缺少文档生成器内容源：%s" % rel)


def group_isolation(errors, texts):
    manual = texts.get("docs/manual.html")
    dev = texts.get("docs/developer.html")
    if manual is None or dev is None:
        errors.append("manual.html 或 developer.html 未读取到，跳过双册隔离检查")
        return
    m_idx = d_idx = None
    try:
        m_idx = extract_doc_index(manual)
    except Exception as e:
        errors.append("manual.html: %s" % e)
    try:
        d_idx = extract_doc_index(dev)
    except Exception as e:
        errors.append("developer.html: %s" % e)

    m_ids = set()
    d_ids = set()
    if m_idx is not None:
        if len(m_idx) < 50:
            errors.append("manual.html DOC_INDEX 只有 %d 条（要求 >= 50）" % len(m_idx))
        bad = [x.get("id") for x in m_idx if not str(x.get("id", "")).startswith("u-")]
        if bad:
            errors.append("manual.html DOC_INDEX 含非 u- 开头 id：%s" % bad[:10])
        m_ids = set(str(x.get("id")) for x in m_idx)
    if d_idx is not None:
        if len(d_idx) < 60:
            errors.append("developer.html DOC_INDEX 只有 %d 条（要求 >= 60）" % len(d_idx))
        bad = [x.get("id") for x in d_idx if not str(x.get("id", "")).startswith("d-")]
        if bad:
            errors.append("developer.html DOC_INDEX 含非 d- 开头 id：%s" % bad[:10])
        d_ids = set(str(x.get("id")) for x in d_idx)

    m_secs = extract_section_ids(manual)
    d_secs = extract_section_ids(dev)
    m_sec_bad = [s for s in m_secs if not s.startswith("u-")]
    d_sec_bad = [s for s in d_secs if not s.startswith("d-")]
    if m_sec_bad:
        errors.append("manual.html <section> 含非 u- 开头 id：%s" % m_sec_bad[:10])
    if d_sec_bad:
        errors.append("developer.html <section> 含非 d- 开头 id：%s" % d_sec_bad[:10])

    overlap = (m_ids | set(m_secs)) & (d_ids | set(d_secs))
    if overlap:
        errors.append("两册 id 集合存在交集（未完全隔离）：%s" % sorted(overlap)[:10])

    for label, txt, other in [
        ("manual.html", manual, "developer.html"),
        ("developer.html", dev, "manual.html"),
    ]:
        if 'href="%s"' % other not in txt:
            errors.append('%s 缺少顶栏互切链接 href="%s"' % (label, other))
        for nav in ("index.html", "changelog.html"):
            if 'href="%s"' % nav not in txt:
                errors.append('%s 缺少站内导航链接 href="%s"' % (label, nav))
        if "miaoda.feishu.cn" in txt:
            errors.append("%s 仍包含外部字体 CDN 域名引用" % label)
    if not has_on_topbar_link(manual, "manual.html"):
        errors.append('manual.html 顶栏当前页链接缺少 class="on" 高亮（href="manual.html"）')
    if not has_on_topbar_link(dev, "developer.html"):
        errors.append('developer.html 顶栏当前页链接缺少 class="on" 高亮（href="developer.html"）')


def group_links(errors, texts):
    id_cache = {}

    def ids_of(rel_path, html_text=None):
        norm = os.path.normcase(os.path.abspath(rel_path))
        if norm not in id_cache:
            if html_text is None:
                html_text = read_text(rel_path)
            id_cache[norm] = extract_ids(html_text)
        return id_cache[norm]

    for name in SITE_HTML_NAMES:
        rel = "docs/" + name
        html_text = texts.get(rel)
        if html_text is None:
            continue
        fpath = os.path.join(DOCS, name)
        own_ids = ids_of(fpath, html_text)
        body = strip_code_blocks(html_text)
        hrefs = [m.group(1) for m in re.finditer(r'<a\b[^>]*\bhref=["\']([^"\']*)["\']', body, flags=re.I)]
        for href in hrefs:
            href = href.strip()
            if not href or href.startswith(("http://", "https://", "mailto:", "tel:", "javascript:", "data:", "//")):
                continue
            path_part, _, frag = href.partition("#")
            path_part = path_part.split("?", 1)[0]
            frag = unquote(frag)
            if not path_part:
                if frag and frag not in own_ids:
                    errors.append('%s 页内锚点缺失：href="%s"（本页无 id="%s"）' % (name, href, frag))
                continue
            target_path = os.path.normpath(os.path.join(DOCS, unquote(path_part)))
            if not os.path.isfile(target_path):
                errors.append('%s 相对链接目标文件不存在：href="%s"' % (name, href))
                continue
            if frag and target_path.lower().endswith((".html", ".htm")):
                t_ids = ids_of(target_path)
                if frag not in t_ids:
                    errors.append('%s 跨页锚点目标不存在：href="%s"（%s 中无 id="%s"）'
                                  % (name, href, os.path.basename(target_path), frag))


def group_protocol(errors, texts):
    try:
        ops = extract_ops()
    except Exception as e:
        errors.append("AST 提取 server.py _build_ops 失败：%s" % e)
        return
    if len(ops) < 30:
        errors.append("_build_ops 只提取到 %d 个 op（预期 33 个，至少 >= 30），请检查 AST 解析" % len(ops))
    dev = texts.get("docs/developer.html", "")
    proto = texts.get("docs/PROTOCOL.md", "")
    for k in ops:
        if k not in dev:
            errors.append("协议 op `%s` 未出现在 developer.html 中（新增 op 请同步开发者文档）" % k)
        if k not in proto:
            errors.append("协议 op `%s` 未出现在 docs/PROTOCOL.md 中（新增 op 请同步 PROTOCOL）" % k)
    for k in ("ping", "hello"):
        if k not in dev:
            errors.append("developer.html 缺少框架消息 `%s` 的说明" % k)
        if k not in proto:
            errors.append("docs/PROTOCOL.md 缺少框架消息 `%s` 的说明" % k)


def group_facts(errors, texts):
    dev = texts.get("docs/developer.html", "")
    manual = texts.get("docs/manual.html", "")
    if dev:
        for label, choices in [
            ("12Hz 推送频率（12Hz / 12 Hz / state_hz = 12）", ["12Hz", "12 Hz", "state_hz = 12", "state_hz=12"]),
            ("Krita 前景色方法 foreGroundColor", ["foreGroundColor"]),
            ("Krita 颜色历史 KisColorHistory", ["KisColorHistory"]),
            ("Krita 颜色设置入口 color_set_hsx", ["color_set_hsx"]),
            ("颜色历史版本号（palette.history.ver 或 0.35）", ["palette.history.ver", "0.35"]),
            ("工具选项写入指令 topt.set", ["topt.set"]),
            ("图层向下合并 mergeDown", ["mergeDown"]),
            ("色彩模型表 CS_MODELS", ["CS_MODELS"]),
        ]:
            if not any(c in dev for c in choices):
                errors.append("developer.html 缺少关键事实关键词：%s" % label)
        if "8Hz" in dev:
            errors.append("developer.html 出现了裸 '8Hz'（旧推送频率错误易误导；提历史纠错请写「旧稿写的每秒 8 次」）")
        for m in ["RGBA", "HSV", "HSL", "HSI", "HSY", "CMYKA", "GRAYA", "LABA", "XYZA", "YCbCrA"]:
            if m not in dev:
                errors.append("developer.html 缺少量化色彩模型 id：%s" % m)
        if not re.search(r"\bA\b", dev):
            errors.append("developer.html 缺少量化色彩模型 id：A")
    if manual:
        for kw in ["五合一", "工具箱", "长按 2 秒", "0.5 秒", "添加到主屏幕", "Unlicense"]:
            if kw not in manual:
                errors.append("manual.html 缺少用户关键事实关键词：%s" % kw)
        if "0.1.1-fresh-1231" not in manual:
            errors.append("manual.html 缺少 0.1.1-fresh-1231 正式版标识")
        if "尚未发布到 GitHub Releases" in manual:
            errors.append("manual.html 仍含过时的 0.1.0「尚未发布到 GitHub Releases」旧说明")
        for anchor in ("u-ios", "u-harmony", "u-mod-five", "u-mod-toolkit"):
            if 'id="%s"' % anchor not in manual:
                errors.append('manual.html 缺少必需锚点 id="%s"' % anchor)


def scan_forbidden_in_text(rel_label, txt, errors):
    for pat, desc in [
        (r"rriboard", "旧错拼词 rriboard"),
        (r"riiboard", "旧错拼词 riiboard"),
        (r"rrita", "Krita 旧错拼词 rrita"),
        (r"zmrr-rwithb", "错误 GitHub 用户名"),
        (r"zmrr", "错误前缀 ZMrr"),
        (r"miaoda\.feishu\.cn", "外部飞书字体域名"),
    ]:
        if re.search(pat, txt, flags=re.I):
            errors.append("%s 含禁词：%s（大小写不敏感匹配 %s）" % (rel_label, desc, pat))
    if "APr" in txt:
        errors.append("%s 含禁词：APr（旧鸿蒙页错字残留）" % rel_label)
    m = re.search(r"工具\s*→\s*Kriboard", txt)
    if m:
        line_no = txt[:m.start()].count("\n") + 1
        errors.append("%s 第 %d 行菜单路径漏了「脚本」：正确写法为「工具 → 脚本 → Kriboard 网页端地址」"
                      % (rel_label, line_no))
    for raw_url in re.findall(r'https?://github\.com/([^\s"\'<>)\]]+)', txt):
        parts = raw_url.split("/")
        owner = parts[0] if parts else ""
        repo = parts[1] if len(parts) > 1 else ""
        if "kriboard" in repo.lower():
            if owner.lower() != "zmkk-rwithb" or repo.lower() != "kriboard":
                errors.append("%s 含错误的 GitHub 仓库链接：github.com/%s（正确为 github.com/ZMKK-rwithb/Kriboard）"
                              % (rel_label, raw_url))
        elif "zmrr" in owner.lower() or "kriboard" in owner.lower() and owner.lower() != "zmkk-rwithb":
            errors.append("%s 含可疑 GitHub 仓库链接：github.com/%s" % (rel_label, raw_url))


def group_forbidden(errors):
    targets = []
    for pat in ("*.html", "*.md"):
        targets.extend(sorted(glob.glob(os.path.join(DOCS, pat))))
    targets.append(os.path.join(ROOT, "README.md"))
    for p in targets:
        if not os.path.isfile(p):
            continue
        rel_label = os.path.relpath(p, ROOT).replace("\\", "/")
        scan_forbidden_in_text(rel_label, read_text(p), errors)


def group_site_special(errors, texts):
    idx = texts.get("docs/index.html")
    if idx is not None:
        if 'id="updates"' not in idx:
            errors.append('index.html 缺少 id="updates" 锚点（APP 更新弹窗跳转依赖它，绝不能删）')
        for h in ('href="manual.html"', 'href="developer.html"'):
            if h not in idx:
                errors.append("index.html 缺少链接 %s" % h)
        for ver_need in ("v0.2.0-fresh", "Kriboard-in-PC-0.2.0-fresh.zip", "kriboard-0.2.0-fresh.apk"):
            if ver_need not in idx:
                errors.append("index.html 缺少当前正式版下载标识：" + ver_need)
        if "Kriboard-in-PC-0.0.2-beta-enhance-1219.zip" in idx:
            errors.append("index.html 下载按钮仍指向旧版 1219 zip")
        if "releases/download/v0.1.0-fresh/" in idx:
            errors.append("index.html 存在仍指向 0.1.0-fresh 旧下载地址的链接")
        for bad in ("10 种模块", "10 种 ", "十个模块逐个", "10 module"):
            if bad in idx:
                errors.append("index.html 仍含过时模块数宣传语：%r（当前主线为 12 种模块）" % bad)

    chg = texts.get("docs/changelog.html")
    if chg is not None:
        for kw in ("0.0.2-beta-enhance-1219", "0.1.1-fresh-1231", "0.2.0-fresh", "常规更新"):
            if kw not in chg:
                errors.append("changelog.html 缺少版本标识：%s" % kw)
        if "尚未发布到 GitHub Releases" in chg:
            errors.append("changelog.html 仍含过时的 0.1.0「尚未发布到 GitHub Releases」旧说明")
        for h in ('href="manual.html"', 'href="developer.html"'):
            if h not in chg:
                errors.append("changelog.html 缺少双文档入口链接 %s" % h)


def group_images(errors):
    for p in sorted(glob.glob(os.path.join(DOCS, "*.html"))):
        body = strip_code_blocks(read_text(p))
        name = os.path.basename(p)
        for tag in re.findall(r"<img\b[^>]*>", body, flags=re.I):
            m = re.search(r'src=["\']([^"\']*)["\']', tag, flags=re.I)
            if not m:
                continue
            src = m.group(1).strip()
            if not src or src.startswith(("http://", "https://", "data:", "//")):
                continue
            local_rel = unquote(src.split("#", 1)[0].split("?", 1)[0])
            target = os.path.normpath(os.path.join(DOCS, local_rel))
            if not os.path.isfile(target):
                errors.append('%s 本地图片不存在：<img src="%s">' % (name, src))


def group_rules_docs(errors, texts):
    rules = texts.get("docs/DOC_RULES.md", "")
    if rules:
        for kw in ("manual.html", "developer.html", "tools/check_docs.py", "tools/build_docs.py"):
            if kw not in rules:
                errors.append("docs/DOC_RULES.md 缺少关键字面量：%s" % kw)
        if "人味" not in rules and "讲人话" not in rules:
            errors.append("docs/DOC_RULES.md 缺少人味文风要求说明")
        if not ("先同步" in rules and "再算" in rules):
            errors.append("docs/DOC_RULES.md 缺少「先同步两套文档、跑过校验再算功能完成」的硬规矩")
    readme = texts.get("README.md", "")
    if readme:
        for kw in ("docs/manual.html", "docs/developer.html"):
            if kw not in readme:
                errors.append("README.md 未链接到 %s" % kw)


def main():
    errors = []
    groups = [
        ("1. 文件存在、体量下限与生成器源文件", lambda: group_files(errors)),
        ("2. 双册独立隔离、u-/d- 索引前缀与顶栏高亮互切", None),
        ("3. 全部 HTML 页内与跨页相对链接/锚点完整性", None),
        ("4. WebSocket 协议 op 覆盖（AST 交叉核对源码）", None),
        ("5. 关键源码事实与防回退断言", None),
        ("6. 全局错字、漏层菜单路径与错误 GitHub URL 禁词", None),
        ("7. 官网首页 index.html 与更新页 changelog.html 专项", None),
        ("8. 本地图片资源存在性", lambda: group_images(errors)),
        ("9. DOC_RULES.md 与 README.md 长期规则入口", None),
    ]

    texts = {}
    for rel in ["docs/manual.html", "docs/developer.html", "docs/index.html", "docs/changelog.html",
                "docs/harmony.html", "docs/ios.html", "docs/ios-detail.html", "docs/harmony-detail.html", "docs/PROTOCOL.md", "docs/DOC_RULES.md", "README.md"]:
        p = os.path.join(ROOT, rel)
        if os.path.isfile(p):
            texts[rel] = read_text(p)

    lazy = {
        1: lambda: group_isolation(errors, texts),
        2: lambda: group_links(errors, texts),
        3: lambda: group_protocol(errors, texts),
        4: lambda: group_facts(errors, texts),
        5: lambda: group_forbidden(errors),
        6: lambda: group_site_special(errors, texts),
        8: lambda: group_rules_docs(errors, texts),
    }

    passed_groups = 0
    for i, (label, fn) in enumerate(groups):
        before = len(errors)
        if fn is not None:
            fn()
        else:
            lazy[i]()
        added = len(errors) - before
        if added == 0:
            passed_groups += 1
            print("[PASS] %s" % label)
        else:
            print("[FAIL] %s（%d 项问题）" % (label, added))

    print("-" * 68)
    if errors:
        print("详细问题清单（共 %d 项）：" % len(errors))
        for i, e in enumerate(errors, 1):
            print("  %d. %s" % (i, e))
        print("[FAIL] %d 项文档检查未通过" % len(errors))
        return 1
    print("分组通过：%d/%d" % (passed_groups, len(groups)))
    print("ALL DOCS CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
