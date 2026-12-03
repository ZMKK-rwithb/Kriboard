"""把一份布局存档固化成出厂默认（写进 modules.js 的 KB.DEFAULT_LAYOUT）。

用法：
    python tools/freeze_layout.py                      # 读 ~/.kriboard/layout.json
    python tools/freeze_layout.py path/to/layout.json  # 读指定文件
    python tools/freeze_layout.py --dry                # 只打印，不改文件

新装的人第一次打开、localStorage 和 PC 存档都空时，看到的就是这份布局。
"""

import argparse
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGET = os.path.join(ROOT, "krita", "kriboard", "web", "js", "modules.js")
MARK = "var DEFAULT_LAYOUT = {"


def default_path():
    return os.path.join(os.path.expanduser("~"), ".kriboard", "layout.json")


def load_items(path):
    with open(path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    items = data.get("items")
    if not isinstance(items, list) or not items:
        raise SystemExit("存档里没有 items")
    clean = []
    for it in items:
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


def render(items):
    lines = [
        MARK,
        "    v: 2, cols: 4, rows: 8,",
        "    items: [",
    ]
    for it in items:
        dump = json.dumps(it, ensure_ascii=False)
        lines.append("      %s," % dump)
    lines.append("    ],")
    lines.append("  };")
    return "\n".join(lines)


def replace_block(src, block):
    start = src.find(MARK)
    if start < 0:
        raise SystemExit("modules.js 里找不到 DEFAULT_LAYOUT")
    i = src.find("{", start)
    depth = 0
    end = -1
    while i < len(src):
        ch = src[i]
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                end = i + 1
                break
        i += 1
    if end < 0:
        raise SystemExit("DEFAULT_LAYOUT 的括号没配上")
    # 连着后面的分号一起去掉
    tail = end
    while tail < len(src) and src[tail] in " \t\r\n":
        tail += 1
    if tail < len(src) and src[tail] == ";":
        tail += 1
    return src[:start] + block + src[tail:]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("path", nargs="?", default=None)
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    path = args.path or default_path()
    if not os.path.isfile(path):
        raise SystemExit("找不到存档：%s" % path)
    items = load_items(path)
    block = render(items)
    print("存档：%s" % path)
    print("模块：%d 个 -> %s" % (len(items), "、".join(sorted({i["type"] for i in items}))))
    if args.dry:
        print(block)
        return 0
    with open(TARGET, "r", encoding="utf-8") as fh:
        src = fh.read()
    src = replace_block(src, block)
    with open(TARGET, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(src)
    print("已写入 %s" % TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
