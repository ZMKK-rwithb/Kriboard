"""把布局存档固化成出厂默认（写进 modules.js 的四套默认布局常量）。

用法：
    python tools/freeze_layout.py                        # 读 ~/.kriboard/layout.json，冻结当前 mode 那一套
    python tools/freeze_layout.py --mode all             # 存档里有的四套状态一次全部冻结
    python tools/freeze_layout.py --mode tabletL         # 只冻结平板横屏（写 TABLET_LAYOUT）
    python tools/freeze_layout.py path/to/layout.json --dry
    python tools/freeze_layout.py --target /tmp/m.js     # 指定写入哪个 modules.js（测试副本用）

四态网格固定对应：phoneP→DEFAULT_LAYOUT(4×8)、phoneL→PHONE_LAND_LAYOUT(8×4)、
tabletL→TABLET_LAYOUT(12×7)、tabletP→TABLET_PORTRAIT_LAYOUT(7×12)，版本字段一律写 v: 4。
新装的人第一次打开、localStorage 和 PC 存档都空时，看到的就是这份布局。
"""

import argparse
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGET = os.path.join(ROOT, "krita", "kriboard", "web", "js", "modules.js")

# mode -> (变量声明前缀, cols, rows)
MODE_SPECS = {
    "phoneP": ("var DEFAULT_LAYOUT = {", 4, 8),
    "phoneL": ("var PHONE_LAND_LAYOUT = {", 8, 4),
    "tabletL": ("var TABLET_LAYOUT = {", 12, 7),
    "tabletP": ("var TABLET_PORTRAIT_LAYOUT = {", 7, 12),
}
OLD_ALIAS = {"phone": "phoneP", "tablet": "tabletL"}


def default_path():
    return os.path.join(os.path.expanduser("~"), ".kriboard", "layout.json")


def infer_mode(obj):
    m = obj.get("mode") if isinstance(obj, dict) else None
    if m in OLD_ALIAS:
        m = OLD_ALIAS[m]
    if m in MODE_SPECS:
        return m
    cols = int(obj.get("cols") or 0)
    rows = int(obj.get("rows") or 0)
    for k, (_mark, c, r) in MODE_SPECS.items():
        if cols == c and rows == r:
            return k
    mx = 0
    for it in obj.get("items") or []:
        if isinstance(it, dict):
            mx = max(mx, int(it.get("x") or 0) + int(it.get("w") or 1))
    return "tabletL" if mx > 4 or cols >= 7 else "phoneP"


def clean_items(raw_items):
    clean = []
    for it in raw_items or []:
        if not isinstance(it, dict) or not it.get("type"):
            continue
        clean.append({
            "id": it.get("id") or "",
            "type": it["type"],
            "x": int(it.get("x", 0)),
            "y": int(it.get("y", 0)),
            "w": int(it.get("w", 1)),
            "h": int(it.get("h", 1)),
            "opts": it.get("opts") or {},
        })
    if not clean:
        raise SystemExit("过滤后一个模块都不剩")
    return clean


def load_modes(path):
    """返回 ({mode: [clean_item...]}, 当前默认 mode)。"""
    with open(path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict):
        raise SystemExit("存档顶层不是对象")

    buckets = {}
    raw_modes = data.get("modes")
    if isinstance(raw_modes, dict):
        # 同一桶只收一次，显式四态 key 优先于旧的 phone/tablet 别名
        for is_new in (True, False):
            for k, v in raw_modes.items():
                if not isinstance(v, dict) or not isinstance(v.get("items"), list):
                    continue
                dst = k if k in MODE_SPECS else OLD_ALIAS.get(k)
                if not dst or (is_new and k not in MODE_SPECS) or (not is_new and k in MODE_SPECS):
                    continue
                if dst in buckets:
                    continue
                buckets[dst] = clean_items(v["items"])
        cur = data.get("mode")
        cur = OLD_ALIAS.get(cur, cur) if cur else None
        if cur not in buckets:
            cur = next((k for k in MODE_SPECS if k in buckets), None)
        default_mode = cur
    elif isinstance(data.get("items"), list):
        cur = infer_mode(data)
        buckets[cur] = clean_items(data["items"])
        default_mode = cur
    else:
        raise SystemExit("存档里没有 modes 或 items")

    if not buckets:
        raise SystemExit("存档里没有可用布局桶")
    return buckets, default_mode


def render(items, mode):
    mark, cols, rows = MODE_SPECS[mode]
    lines = [
        mark,
        "    v: 4, cols: %d, rows: %d," % (cols, rows),
        "    items: [",
    ]
    for it in items:
        dump = json.dumps(it, ensure_ascii=False)
        lines.append("      %s," % dump)
    lines.append("    ],")
    lines.append("  };")
    return "\n".join(lines)


def _find_matching_brace(src, open_idx):
    """从 src[open_idx] == '{' 起找配对的 '}'，跳过字符串字面量内的花括号。"""
    depth = 0
    i = open_idx
    quote = None
    while i < len(src):
        ch = src[i]
        if quote is not None:
            if ch == "\\":
                i += 2
                continue
            if ch == quote:
                quote = None
        else:
            if ch in ('"', "'"):
                quote = ch
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    return i + 1
        i += 1
    return -1


def replace_block(src, block, mark):
    start = src.find(mark)
    if start < 0:
        raise SystemExit("modules.js 里找不到 %s" % mark)
    i = src.find("{", start)
    end = _find_matching_brace(src, i)
    if end < 0:
        raise SystemExit("%s 的括号没配上" % mark)
    tail = end
    while tail < len(src) and src[tail] in " \t\r\n":
        tail += 1
    if tail < len(src) and src[tail] == ";":
        tail += 1
    return src[:start] + block + src[tail:]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("path", nargs="?", default=None)
    ap.add_argument("--mode", default=None,
                    help="phoneP / phoneL / tabletL / tabletP / all（默认取存档里的当前 mode）")
    ap.add_argument("--target", default=TARGET, help="目标 modules.js 路径（默认仓库内文件）")
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    path = args.path or default_path()
    if not os.path.isfile(path):
        raise SystemExit("找不到存档：%s" % path)
    buckets, default_mode = load_modes(path)
    wanted = args.mode or default_mode
    if wanted == "all":
        modes = [m for m in MODE_SPECS if m in buckets]
        skipped = [m for m in MODE_SPECS if m not in buckets]
        if skipped:
            print("存档未包含、跳过不动的状态：%s" % "、".join(skipped))
    else:
        modes = [OLD_ALIAS.get(wanted, wanted)]
    for m in modes:
        if m not in MODE_SPECS:
            raise SystemExit("未知状态 %s（可选 phoneP/phoneL/tabletL/tabletP/all）" % m)
        if m not in buckets:
            raise SystemExit("存档里没有 %s 这一状态的布局（现有：%s）" % (m, "、".join(sorted(buckets))))

    with open(args.target, "r", encoding="utf-8") as fh:
        src = fh.read()

    changed = False
    for m in modes:
        items = buckets[m]
        block = render(items, m)
        print("%s：%d 个模块 -> %s" % (m, len(items), "、".join(sorted({i["type"] for i in items}))))
        if args.dry:
            print(block)
        src = replace_block(src, block, MODE_SPECS[m][0])
        changed = True

    if args.dry or not changed:
        return 0
    with open(args.target, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(src)
    print("已写入 %s" % args.target)
    return 0


if __name__ == "__main__":
    sys.exit(main())
