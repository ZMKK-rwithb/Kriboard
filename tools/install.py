"""把 kriboard 插件装进 Krita 的 pykrita 目录。

用法：
    python tools/install.py          # 安装/覆盖
    python tools/install.py --dry    # 只看会写到哪里
"""

import argparse
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(os.path.dirname(HERE), "krita", "kriboard")


def pykrita_dir():
    home = os.path.expanduser("~")
    if sys.platform.startswith("win"):
        base = os.environ.get("APPDATA") or os.path.join(home, "AppData", "Roaming")
        return os.path.join(base, "krita", "pykrita")
    if sys.platform == "darwin":
        return os.path.join(home, "Library", "Application Support", "krita", "pykrita")
    return os.path.join(home, ".local", "share", "krita", "pykrita")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    if not os.path.isdir(SRC):
        print("找不到插件源码:", SRC)
        return 1

    dest = pykrita_dir()
    target = os.path.join(dest, "kriboard")

    print("源:  ", SRC)
    print("目标:", target)
    if args.dry:
        return 0

    os.makedirs(dest, exist_ok=True)
    if os.path.isdir(target):
        shutil.rmtree(target)
    shutil.copytree(SRC, target)

    # 部分 Krita 版本会在 pykrita 根目录找 .desktop
    desktop_src = os.path.join(SRC, "kriboard.desktop")
    if os.path.isfile(desktop_src):
        shutil.copy2(desktop_src, os.path.join(dest, "kriboard.desktop"))

    print("")
    print("装好了。接下来：")
    print("  1. 重启 Krita")
    print("  2. 设置 → 配置 Krita → Python 插件管理器 → 勾选 kriboard → 确定")
    print("  3. 画面右上角会浮出手机要访问的地址")
    print("  4. 也可以从 工具 → 脚本 → kriboard 面板地址 再看一次")
    return 0


if __name__ == "__main__":
    sys.exit(main())
