"""脱离 Krita 单独跑桥接服务，用 mock 后端调 UI。

用法：
    python tools/devserver.py            # 默认 0.0.0.0:8765
    python tools/devserver.py --port 9000
"""

import argparse
import os
import sys
import threading
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "krita"))

from kriboard.server import Bridge, Pump, lan_ip  # noqa: E402
from kriboard.backends import MockBackend  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--host", default="0.0.0.0")
    args = ap.parse_args()

    web = os.path.join(ROOT, "krita", "kriboard", "web")
    if not os.path.isdir(web):
        print("找不到 web 目录:", web)
        return 1

    pump = Pump()
    backend = MockBackend()
    bridge = Bridge(backend, pump, web, port=args.port, host=args.host)

    def drain_loop():
        while True:
            pump.drain()
            time.sleep(0.008)

    threading.Thread(target=drain_loop, daemon=True).start()

    port = bridge.start()
    print("")
    print("  kriboard (演示模式)")
    print("  ------------------------------------")
    print("  本机:   http://127.0.0.1:%d" % port)
    print("  手机:   http://%s:%d" % (lan_ip(), port))
    print("  ------------------------------------")
    print("  手机和电脑要在同一个 Wi-Fi 下。Ctrl+C 退出。")
    print("")

    try:
        while True:
            time.sleep(0.5)
    except KeyboardInterrupt:
        bridge.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
