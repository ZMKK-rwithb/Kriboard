# -*- coding: utf-8 -*-
"""生成前端三语词典 krita/kriboard/web/js/i18n_dict.js。

数据源均提交在 tools/i18n/ 下，可在没有 Krita .mo 或 OpenCC 的环境中重建：
  - ui_en.json             面板 UI 中文 -> 英文（人工/译者精翻校对）
  - extra_ui.json          额外补充词条 { "中文": {"en": "...", "tw": "可选覆盖"} }（模板外的零散词）
  - krita_terms.json       Krita 官方 zh_CN -> {en, tw} 术语映射（从本机 krita.mo / zh_TW krita.mo 提取）
  - tw_tables.json         繁体运行时兜底表 {chars, phrases}（OpenCC 多音字消歧短语 + 台湾惯用词 + 单字表）
  - krita_tw_overrides.json Krita 官方繁体与 OpenCC 默认不同的短语覆盖（重置->重設、撤銷->復原等）

tw（繁體）字段由本脚本生成：OpenCC s2twp + Krita 官方繁体短语覆盖。
用法：python -X utf8 tools/build_i18n_tables.py
若需重新从 OpenCC 计算 tw_tables / 覆盖表，加 --refresh-tw（需要 opencc 包）。
"""
import ast
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
I18N_DIR = os.path.join(ROOT, "tools", "i18n")


def load_json(name, default=None):
    p = os.path.join(I18N_DIR, name)
    if not os.path.isfile(p):
        return default
    with io.open(p, encoding="utf-8") as f:
        return json.load(f)


def save_json(name, obj):
    p = os.path.join(I18N_DIR, name)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with io.open(p, "w", encoding="utf-8") as f:
        f.write(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))


def _clean_override_map(ov_raw, kt_map):
    ov = dict(ov_raw or {})
    official_tws = set(r["tw"] for r in kt_map.values() if isinstance(r, dict) and r.get("tw"))
    for k in list(ov.keys()):
        # 规则1：带标点/换行或过短的键不要
        if len(k) < 2 or re.search(r"[:：\n\r()（）<>]", k):
            del ov[k]
            continue
        # 规则2：官方繁体术语本身绝不被改写
        if k in official_tws:
            del ov[k]
            continue
        # 规则3（防后缀污染）：若 k 是任一官方繁体术语的子串（如 明度 是 不透明度 的子串），删掉防止误伤官方词内部
        if any(k in t for t in official_tws if len(t) >= 3):
            del ov[k]
            continue
    ov["不透光度"] = "不透明度"
    ov["畫筆"] = "筆刷"
    return ov


def build_opencc_tw_overrides():
    """用 OpenCC s2twp + Krita 官方繁体术语覆盖离线计算繁体译文。"""
    for cand in (r"C:\kb_i18n_deps", ""):
        if cand and os.path.isdir(cand) and cand not in sys.path:
            sys.path.insert(0, cand)
    from opencc import OpenCC  # noqa
    cc = OpenCC("s2twp")
    ov = _clean_override_map(load_json("krita_tw_overrides.json", {}) or {}, load_json("krita_terms.json", {}) or {})
    buckets = {}
    for k, v in ov.items():
        if k and v and k != v:
            buckets.setdefault(k[0], []).append((k, v))
    for ch in buckets:
        buckets[ch].sort(key=lambda kv: len(kv[0]), reverse=True)

    def apply_ov_once(t):
        if not t or not buckets:
            return t
        out = []
        i = 0
        n = len(t)
        while i < n:
            b = buckets.get(t[i])
            if b:
                hit = False
                for k, v in b:
                    if t.startswith(k, i):
                        out.append(v)
                        i += len(k)
                        hit = True
                        break
                if hit:
                    continue
            out.append(t[i])
            i += 1
        return "".join(out)

    def conv(text):
        # 只转换非 <...> 标签片段，保护 HTML 属性与标签名
        parts = re.split(r"(<[^>]+>)", text)
        out = []
        in_code = False
        for part in parts:
            if part.startswith("<") and part.endswith(">"):
                low = part.lower()
                if low.startswith("<code"):
                    in_code = True
                elif low.startswith("</code"):
                    in_code = False
                out.append(part)
            else:
                if not part:
                    out.append(part)
                    continue
                if in_code:
                    out.append(part)
                else:
                    t = apply_ov_once(cc.convert(part))
                    out.append(t)
        return "".join(out)

    return conv


def extract_backend_ui_labels():
    """从 backends.py AST 提取 PARAMS / MODULE_REGISTRY 等会下发给前端的标签，纳入 UI 词典。"""
    labels = set()
    bp = os.path.join(ROOT, "krita", "kriboard", "backends.py")
    tree = ast.parse(io.open(bp, encoding="utf-8").read())
    for node in tree.body:
        targets = []
        if isinstance(node, ast.Assign):
            targets = [t.id for t in node.targets if isinstance(t, ast.Name)]
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            targets = [node.target.id]
        if not any(t in ("PARAMS", "MODULE_REGISTRY", "PARAM_BINDINGS", "SLIDER_PARAMS") for t in targets):
            continue
        try:
            val = ast.literal_eval(node.value)
        except Exception:
            continue
        for item in val if isinstance(val, list) else []:
            if isinstance(item, dict):
                for k in ("label", "name"):
                    if isinstance(item.get(k), str) and re.search(r"[\u4e00-\u9fff]", item[k]):
                        labels.add(item[k])
    return sorted(labels)


def main():
    ui_en = load_json("ui_en.json", {}) or {}
    extra = load_json("extra_ui.json", {}) or {}
    krita_terms = load_json("krita_terms.json", {}) or {}

    # 收集所有需要带 tw 的简体词条：ui_en keys + extra keys + backends 标签
    all_ui_keys = set(ui_en.keys()) | set(extra.keys()) | set(extract_backend_ui_labels())
    for k in extra:
        if extra[k].get("en"):
            ui_en.setdefault(k, extra[k]["en"])

    conv = build_opencc_tw_overrides()
    ui = {}
    for k in sorted(all_ui_keys):
        rec_extra = extra.get(k, {})
        tw = rec_extra.get("tw") or conv(k)
        en = ui_en.get(k, "")
        ui[k] = [en, tw]

    # Krita 官方术语表前端只需要 en/tw（去掉冗余 cn 字段减小体积）
    kt_out = {}
    for cn, rec in krita_terms.items():
        if isinstance(rec, dict) and rec.get("en") and rec.get("tw") and len(cn) <= 14:
            kt_out[cn] = [rec["en"], rec["tw"]]

    tables = load_json("tw_tables.json", None)
    if tables is None:
        raise SystemExit("缺少 tools/i18n/tw_tables.json（请先加 --refresh-tw 生成一次）")
    # 清理运行时兜底短语表：凡 OpenCC 台湾惯用词与 Krita 官方繁体冲突的（如 不透明度->不透光度），统一改回 Krita 官方叫法
    ov_map = load_json("krita_tw_overrides.json", {}) or {}
    ov_keys = sorted(ov_map.keys(), key=len, reverse=True)
    ph_clean = dict(tables["phrases"])
    for pk, pv in list(ph_clean.items()):
        # single pass on phrases values too
        res = []
        ii = 0
        while ii < len(pv):
            b = ov_map.get(pv[ii])
            hit = False
            for ok in ov_keys:
                if pv.startswith(ok, ii):
                    res.append(ov_map[ok])
                    ii += len(ok)
                    hit = True
                    break
            if not hit:
                res.append(pv[ii])
                ii += 1
        ph_clean[pk] = "".join(res)
    for extra_k, extra_v in ov_map.items():
        # 也允许直接用简体形查兜底（把简体 key 对应到目标繁体）
        pass
    ph_clean["不透明度"] = "不透明度"
    tables = dict(tables, phrases=ph_clean)

    out_js = (
        "/* 由 tools/build_i18n_tables.py 生成，请勿手改。源数据在 tools/i18n/。 */\n"
        "window.KB_I18N_UI = " + json.dumps(ui, ensure_ascii=False, separators=(",", ":")) + ";\n"
        "window.KB_I18N_KRITA = " + json.dumps(kt_out, ensure_ascii=False, separators=(",", ":")) + ";\n"
        "window.KB_I18N_TWCHARS = " + json.dumps(tables["chars"], ensure_ascii=False, separators=(",", ":")) + ";\n"
        "window.KB_I18N_TWPHRASES = " + json.dumps(tables["phrases"], ensure_ascii=False, separators=(",", ":")) + ";\n"
    )
    dest = os.path.join(ROOT, "krita", "kriboard", "web", "js", "i18n_dict.js")
    with io.open(dest, "w", encoding="utf-8", newline="\n") as f:
        f.write(out_js)
    print(f"wrote {dest}: UI entries={len(ui)} (with EN={sum(1 for v in ui.values() if v[0])}), Krita terms={len(kt_out)}, size={len(out_js.encode('utf-8'))//1024} KB")


if __name__ == "__main__":
    if "--refresh-tw" in sys.argv:
        # 一次性生成 tw_tables.json 与 krita_tw_overrides.json
        for cand in (r"C:\kb_i18n_deps", ""):
            if cand and os.path.isdir(cand) and cand not in sys.path:
                sys.path.insert(0, cand)
        from opencc import OpenCC
        cc_twp = OpenCC("s2twp")
        cc_s2t = OpenCC("s2t")

        # chars: U+3400..U+9FFF 中 s2t 会变化的字
        chars = {}
        for code in list(range(0x4E00, 0xA000)):
            ch = chr(code)
            t = cc_s2t.convert(ch)
            if t and t != ch:
                chars[ch] = t

        # phrases: TWPhrases 全部台湾惯用词 + STPhrases 里含多音/易混字的关键短语
        dict_dir = os.path.join(os.path.dirname(__import__("opencc").__file__), "dictionary")
        tw_p = {}
        with io.open(os.path.join(dict_dir, "TWPhrases.txt"), encoding="utf-8") as f:
            for line in f:
                parts = line.strip().split("\t")
                if len(parts) >= 2:
                    if len(parts[0]) <= 6 and cc_s2t.convert(parts[0]) != parts[1].split(" ")[0]:
                        tw_p[parts[0]] = parts[1].split(" ")[0]

        poly = set("发干重长乐地得和只了着过还都点种差中好为行少空正反前后朝听说见贵贱脏分鲜露宿暴泊当称数尽济错量弯曲宁便强盛藏累参奇模盖舍传担挑教倒弹调板系姑扎抹粘松散决斗牛钻划距离曾孙卡脏朴血魄划切薄叶角假甲槛")
        st_p = {}
        st_p_path = os.path.join(dict_dir, "STPhrases.txt")
        with io.open(st_p_path, encoding="utf-8") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) < 2:
                    continue
                k, v = parts[0], parts[1]
                if 2 <= len(k) <= 4 and any(ch in poly for ch in k):
                    vv = v.split(" ")[0] if " " in v else v
                    if "".join(cc_s2t.convert(ch) for ch in k) != vv:
                        st_p[k] = vv

        phrases = dict(st_p)
        phrases.update(tw_p)
        save_json("tw_tables.json", {"chars": chars, "phrases": phrases})
        print(f"tw_tables.json saved: chars={len(chars)}, phrases={len(phrases)}")

        # krita_tw_overrides.json（若尚未存在则从 krita_terms.json 派生）
        if not os.path.isfile(os.path.join(I18N_DIR, "krita_tw_overrides.json")):
            kt = load_json("krita_terms.json", {}) or {}
            clean_ov = {}
            for cn, rec in kt.items():
                tw = rec["tw"]
                if not (2 <= len(cn) <= 4) or not (2 <= len(tw) <= 4):
                    continue
                if not re.search(r"[\u4e00-\u9fff]", cn) or not re.search(r"[\u4e00-\u9fff]", tw):
                    continue
                oc_out = cc_twp.convert(cn)
                if oc_out != tw and len(oc_out) == len(tw) and tw not in ("色彩",):
                    clean_ov[oc_out] = tw
            clean_ov["撤銷"] = "復原"
            clean_ov["重置"] = "重設"
            clean_ov["蒙版"] = "遮罩"
            save_json("krita_tw_overrides.json", clean_ov)
            print(f"krita_tw_overrides.json saved: {len(clean_ov)}")
    main()
