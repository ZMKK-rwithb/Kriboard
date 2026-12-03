"""协议冒烟测试：不装 Krita 也能验证桥接服务。python tools/smoke.py"""

import base64
import json
import os
import socket
import struct
import sys
import time
import urllib.request

PORT = int(os.environ.get("KB_PORT", "8765"))
HOST = "127.0.0.1"

# 量程上限只认 backends 里那一个定义，别再写死数字（写死过 1000，改成 2000 之后这条就过期了）
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "krita"))
from kriboard.backends import BRUSH_SIZE_MAX  # noqa: E402


def check_http():
    with urllib.request.urlopen("http://%s:%d/" % (HOST, PORT), timeout=5) as resp:
        body = resp.read()
        assert resp.status == 200, resp.status
        assert b"kriboard" in body, body[:200]
    for path in ("/js/main.js", "/css/app.css", "/js/board.js"):
        with urllib.request.urlopen("http://%s:%d%s" % (HOST, PORT, path), timeout=5) as r:
            assert r.status == 200, path
    print("[ok] 静态资源正常")


class WS:
    def __init__(self, host, port):
        self.s = socket.create_connection((host, port), timeout=6)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            "GET /ws HTTP/1.1\r\nHost: %s:%d\r\nUpgrade: websocket\r\n"
            "Connection: Upgrade\r\nSec-WebSocket-Key: %s\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n" % (host, port, key)
        )
        self.s.sendall(req.encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.s.recv(4096)
            if not chunk:
                raise RuntimeError("握手失败")
            buf += chunk
        head, _, rest = buf.partition(b"\r\n\r\n")
        assert b"101" in head.split(b"\r\n")[0], head[:120]
        self.buf = rest

    def _read(self, n):
        while len(self.buf) < n:
            chunk = self.s.recv(65536)
            if not chunk:
                raise ConnectionError
            self.buf += chunk
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def recv(self):
        hdr = self._read(2)
        op = hdr[0] & 0x0F
        ln = hdr[1] & 0x7F
        if ln == 126:
            ln = struct.unpack(">H", self._read(2))[0]
        elif ln == 127:
            ln = struct.unpack(">Q", self._read(8))[0]
        data = self._read(ln) if ln else b""
        return op, data

    def send(self, obj):
        payload = json.dumps(obj).encode()
        mask = os.urandom(4)
        n = len(payload)
        if n < 126:
            head = struct.pack("!BB", 0x81, 0x80 | n)
        else:
            head = struct.pack("!BBH", 0x81, 0x80 | 126, n)
        masked = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
        self.s.sendall(head + mask + masked)

    def wait(self, kind, timeout=4.0):
        end = time.time() + timeout
        while time.time() < end:
            self.s.settimeout(max(0.1, end - time.time()))
            op, data = self.recv()
            if op != 0x1:
                continue
            msg = json.loads(data.decode())
            if msg.get("t") == kind:
                return msg
        raise TimeoutError("没等到 %s" % kind)


def expect(ws, fn, timeout=3.0):
    """状态是 8Hz 推送的，缓冲区里可能还有旧值，要一直读到条件成立为止。"""
    end = time.time() + timeout
    last = None
    while time.time() < end:
        last = ws.wait("state")
        if fn(last):
            return last
    raise AssertionError("状态没变: %s" % last)


def main():
    check_http()
    ws = WS(HOST, PORT)
    welcome = ws.wait("welcome")
    print("[ok] welcome: mock=%s modes=%d" % (welcome.get("mock"), len(welcome.get("modes") or [])))

    st = ws.wait("state")
    assert "brush" in st and "color" in st, st
    print("[ok] state: brush=%s color=%s" % (st["brush"], st["color"]))

    ws.send({"op": "brush.size.set", "args": {"v": 137}})
    ws.send({"op": "color.set", "args": {"rgb": [12, 200, 90]}})
    st = expect(ws, lambda s: s["brush"]["size"] == 137 and s["color"] == [12, 200, 90])
    print("[ok] 命令生效: size=%s" % st["brush"]["size"])

    ws.send({"op": "brush.size.set", "args": {"v": 900}})
    st = expect(ws, lambda s: s["brush"]["size"] == 900)
    assert st["range"]["size"][1] >= BRUSH_SIZE_MAX, st["range"]
    # 量程必须跟着笔刷走：设到 3000，上限要自己顶上去（手机滑块靠这个刻度）
    ws.send({"op": "brush.size.set", "args": {"v": 3000}})
    st = expect(ws, lambda s: s["brush"]["size"] == 3000 and s["range"]["size"][1] > 3000)
    print("[ok] 量程自动放大: size=%s range=%s" % (st["brush"]["size"], st["range"]["size"]))

    # 任意参数通道：绑旋钮/滑块靠它，必须真的写进去再读回来
    ws.send({"op": "params.get", "id": 60, "args": {}})
    table = ws.wait("ack")["ret"]
    ids = [p["id"] for p in table]
    assert "canvas.rotation" in ids and "brush.rotation" in ids, ids
    assert "canvas.zoom" not in ids, "canvas.zoom 写入不可靠，不该还挂在参数表里"
    ws.send({"op": "param.set", "id": 61, "args": {"id": "brush.rotation", "v": 90}})
    assert ws.wait("ack")["ok"], "px"
    ws.send({"op": "param.set", "id": 62, "args": {"id": "canvas.rotation", "v": 120}})
    assert ws.wait("ack")["ok"], "rotate"
    st = expect(ws, lambda s: (s.get("params") or {}).get("brush.rotation") == 90)
    assert abs((st["params"] or {}).get("canvas.rotation", 0) - 120) < 1.5, st["params"]
    print("[ok] 参数通道 %d 项: %s" % (len(ids), "、".join(ids)))

    ws.send({"op": "layers.get", "id": 7, "args": {}})
    ack = ws.wait("ack")
    assert ack["ok"], ack
    before = len(ack["ret"]["list"])
    print("[ok] 图层列表: %d 个" % before)

    ws.send({"op": "layer.add", "id": 8, "args": {"kind": "paintlayer"}})
    assert ws.wait("ack")["ok"]
    time.sleep(0.3)
    ws.send({"op": "layers.get", "id": 9, "args": {}})
    ret = ws.wait("ack")["ret"]
    assert len(ret["list"]) == before + 1, ret["list"]
    new_id = ret["list"][0]["id"]
    print("[ok] 新建图层: %s" % ret["list"][0]["name"])

    ws.send({"op": "layer.opacity", "id": 10, "args": {"id": new_id, "v": 40}})
    ws.wait("ack")
    time.sleep(0.3)
    ws.send({"op": "layers.get", "id": 11, "args": {}})
    rows = ws.wait("ack")["ret"]["list"]
    target = [r for r in rows if r["id"] == new_id][0]
    assert target["opacity"] == 40, target
    print("[ok] 图层不透明度写入生效")

    ws.send({"op": "layer.mode", "id": 12, "args": {"id": new_id, "v": "multiply"}})
    ws.wait("ack")
    time.sleep(0.3)
    ws.send({"op": "layers.get", "id": 13, "args": {}})
    rows = ws.wait("ack")["ret"]["list"]
    assert [r for r in rows if r["id"] == new_id][0]["mode"] == "multiply"
    print("[ok] 混合模式写入生效")

    ws.send({"op": "focus.set", "id": 14, "args": {"on": True}})
    ws.wait("ack")
    expect(ws, lambda s: s["focus"] is True)
    print("[ok] 专注模式开关")

    ws.send({"op": "ping", "args": {"ts": int(time.time() * 1000)}})
    pong = ws.wait("pong")
    assert pong.get("id") is None
    print("[ok] ping/pong 正常")

    ws.send({"op": "nope", "id": 99, "args": {}})
    bad = ws.wait("ack")
    assert bad["ok"] is False
    print("[ok] 未知指令正确报错")

    print("\n全部通过。")


if __name__ == "__main__":
    sys.exit(main())
