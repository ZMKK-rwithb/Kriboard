"""用假的 krita / PyQt5 环境把插件完整跑一遍，提前抓出加载错误。

    python tools/check_plugin.py

它会：导入插件包 → 调用 Extension.setup() → 起真实的服务 → 走一遍 HTTP 和 WebSocket。
不碰真的 Krita，也不改你的任何文件。
"""

import json
import os
import socket
import struct
import sys
import threading
import time
import types
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "krita"))


# ---------------------------------------------------------------- 假 PyQt5

class _FakeQTimer:
    def __init__(self, *_a, **_k):
        self.timeout = _SIGNAL()

    def setInterval(self, _ms):
        pass

    def start(self):
        pass

    def stop(self):
        pass

    @staticmethod
    def singleShot(_ms, fn):
        fn()


class _SIGNAL:
    def __init__(self):
        self._slots = []

    def connect(self, fn):
        self._slots.append(fn)

    def emit(self, *a):
        for fn in self._slots:
            fn(*a)


class _FakeQColor:
    def __init__(self, r=0, g=0, b=0, *_a):
        self._r, self._g, self._b = r, g, b

    def red(self):
        return self._r

    def green(self):
        return self._g

    def blue(self):
        return self._b

    def isValid(self):
        return True


class _FakeQByteArray:
    def toBase64(self):
        return b""


class _FakeQBuffer:
    def __init__(self, *_a):
        pass

    def open(self, *_a):
        pass

    def close(self):
        pass


def install_stubs():
    qtcore = types.ModuleType("PyQt5.QtCore")
    qtcore.QTimer = _FakeQTimer
    qtcore.QBuffer = _FakeQBuffer
    qtcore.QByteArray = _FakeQByteArray
    qtcore.QIODevice = types.SimpleNamespace(WriteOnly=1)

    # ---- 通用 Qt 符号占位（假环境下没有真实 Qt 控件树，工具箱反射遍历空树即可）----
    class _QtNamespace(object):
        def __getattr__(self, _name):
            return 0

    qtcore.Qt = _QtNamespace()
    qtcore.pyqtSignal = lambda *a, **k: _SIGNAL()
    qtcore.QObject = type("QObject", (object,), {
        "objectName": lambda self: "",
        "metaObject": lambda self: self,
        "inherits": lambda self, _n: False,
    })

    class _QPoint(object):
        def __init__(self, x=0, y=0):
            self._x, self._y = x, y

        def x(self):
            return self._x

        def y(self):
            return self._y

    qtcore.QPoint = _QPoint

    def _make_qtype(name):
        def __init__(self, *a, **k):
            pass

        def __getattr__(self, _attr):
            return lambda *a, **k: None

        return type(name, (object,), {"__init__": __init__, "__getattr__": __getattr__})

    qtgui = types.ModuleType("PyQt5.QtGui")
    qtgui.QColor = _FakeQColor
    qtgui.QIcon = type("QIcon", (object,), {
        "__init__": lambda self, *a, **k: None,
        "isNull": lambda self: True,
        "cacheKey": lambda self: 0,
        "pixmap": lambda self, *a, **k: None,
        "availableSizes": lambda self: [],
    })
    for _n in ("QPixmap", "QKeySequence", "QFont", "QPainter"):
        setattr(qtgui, _n, _make_qtype(_n))

    qtwidgets = types.ModuleType("PyQt5.QtWidgets")

    class _FakeQApplication(object):
        @staticmethod
        def instance():
            return None

        @staticmethod
        def allWidgets():
            return []

        @staticmethod
        def topLevelWidgets():
            return []

        @staticmethod
        def activeWindow():
            return None

    qtwidgets.QApplication = _FakeQApplication
    for _n in (
        "QWidget", "QAbstractButton", "QPushButton", "QToolButton", "QLabel", "QLineEdit",
        "QSpinBox", "QDoubleSpinBox", "QComboBox", "QSlider", "QCheckBox", "QRadioButton",
        "QGroupBox", "QTabWidget", "QTabBar", "QFrame", "QAbstractItemView", "QStackedWidget",
        "QScrollArea", "QMainWindow", "QDialog", "QVBoxLayout", "QHBoxLayout", "QLayout",
    ):
        setattr(qtwidgets, _n, _make_qtype(_n))

    pyqt5 = types.ModuleType("PyQt5")
    pyqt5.__path__ = []   # 声明成包，后续 import PyQt5.QtWidgets 才能命中 sys.modules
    pyqt5.QtCore = qtcore
    pyqt5.QtGui = qtgui
    pyqt5.QtWidgets = qtwidgets
    sys.modules["PyQt5"] = pyqt5
    sys.modules["PyQt5.QtCore"] = qtcore
    sys.modules["PyQt5.QtGui"] = qtgui
    sys.modules["PyQt5.QtWidgets"] = qtwidgets


# ---------------------------------------------------------------- 假 Krita

class FakeNode:
    def __init__(self, name, children=None, opacity=1.0, visible=True, mode="normal"):
        self._name = name
        self._children = children or []
        self._opacity = opacity
        self._visible = visible
        self._mode = mode
        self._parent = None
        for c in self._children:
            c._parent = self

    def childNodes(self):
        return self._children

    def parentNode(self):
        return self._parent

    def name(self):
        return self._name

    def setName(self, v):
        self._name = v

    def opacity(self):
        return self._opacity

    def setOpacity(self, v):
        self._opacity = v

    def visible(self):
        return self._visible

    def setVisible(self, v):
        self._visible = v

    def blendingMode(self):
        return self._mode

    def setBlendingMode(self, v):
        self._mode = v

    def thumbnail(self, *_a):
        raise RuntimeError("不打桩缩略图")

    def duplicate(self):
        return FakeNode(self._name + " 副本")

    def locked(self):
        return False

    def setLocked(self, v):
        pass

    def alphaLocked(self):
        return False

    def setAlphaLocked(self, v):
        pass

    def inheritAlpha(self):
        return False

    def setInheritAlpha(self, v):
        pass

    def collapsed(self):
        return False

    def setCollapsed(self, v):
        pass

    def type(self):
        return "paintlayer"

    def mergeDown(self):
        return self

    def remove(self):
        if self._parent:
            self._parent._children.remove(self)

    def raiseNode(self):
        pass

    def lowerNode(self):
        pass


class FakeDoc:
    def resolution(self):
        return 150

    def __init__(self):
        self._root = FakeNode("root", [
            FakeNode("线稿"),
            FakeNode("上色", opacity=0.88),
            FakeNode("阴影", mode="multiply"),
        ])
        self._active = self._root.childNodes()[1]

    def rootNode(self):
        return self._root

    def activeNode(self):
        return self._active

    def setActiveNode(self, n):
        self._active = n

    def name(self):
        return "check.kra"

    def width(self):
        return 2480

    def height(self):
        return 3508

    def refresh(self):
        pass

    def refreshProjection(self):
        """真机上改完图层属性必须调它，桩也要有，否则 _refresh() 每条都算失败。"""
        pass

    def createNode(self, name, _kind):
        return FakeNode(name)


class _FakeCanvas:
    """View.canvas() 的占位对象（按 2026-12-24 反汇编核准的真实单位建模）。

    真机 setZoomLevel(v) 吃倍率（1.0 = 100%，Krita 的 zoomTo100 就传 1.0），
    并由 KoZoomController 夹取倍率范围；zoomLevel() 返回 factor * (dpi / 72)。
    这里故意按 150 DPI 建模，专门抓「把百分比 100 直接塞给 setZoomLevel」的旧错误。
    """

    def __init__(self):
        self._factor = 1.0
        self._dpi = 150.0
        self._rotation = 0.0

    def zoomLevel(self):
        return self._factor * (self._dpi / 72.0)

    def setZoomLevel(self, v):
        self._factor = max(0.05, min(32.0, float(v)))

    def rotation(self):
        return self._rotation

    def setRotation(self, v):
        self._rotation = float(v) % 360.0


# 记录取色主路径被真正走到过几次。退路也能算出同样的颜色，
# 所以只靠断言看不出主路径有没有被覆盖。
PATH_HITS = {"colorForCanvas": 0, "fromQColor": 0}


class FakeManagedColor:
    """模拟 Krita 的 ManagedColor：分量是 0–1 归一化的。

    关键：**故意按 BGRA 存**。真机上 components() 在这个 sRGB 空间返回的就是
    BGRA 而不是 RGBA，谁拿它当 RGBA 用就会红蓝互换（2026-12-01 踩过）。
    这个桩把坑保留下来，自检才能抓住回归。
    """

    def __init__(self, r=0, g=0, b=0, a=1.0):
        self._c = [b / 255.0, g / 255.0, r / 255.0, a]

    def components(self):
        return list(self._c)              # BGRA，和真机一致

    def componentsOrdered(self):
        c = self._c
        return [c[2], c[1], c[0], c[3]]   # RGBA

    def setComponents(self, values):
        self._c = list(values)

    def colorModel(self):
        return "RGBA"

    def colorDepth(self):
        return "U8"

    def colorForCanvas(self, canvas=None):
        PATH_HITS["colorForCanvas"] += 1
        r, g, b, _a = self.componentsOrdered()
        return _FakeQColor(round(r * 255), round(g * 255), round(b * 255))

    @staticmethod
    def fromQColor(qc, canvas=None):
        PATH_HITS["fromQColor"] += 1
        return FakeManagedColor(qc.red(), qc.green(), qc.blue())


class FakeView:
    def __init__(self):
        self._doc = FakeDoc()
        self._size = 24
        self._opacity = 1.0
        self._flow = 1.0
        self._fg = FakeManagedColor(200, 60, 50)

    def document(self):
        return self._doc

    def brushSize(self):
        return self._size

    def setBrushSize(self, v):
        self._size = v

    def paintingOpacity(self):
        return self._opacity

    def setPaintingOpacity(self, v):
        self._opacity = v

    def paintingFlow(self):
        return self._flow

    def setPaintingFlow(self, v):
        self._flow = v

    # 下面四个是「任意参数」通道要用的，真机上都是 View 的方法
    def brushRotation(self):
        return getattr(self, "_brush_rot", 0.0)

    def setBrushRotation(self, v):
        self._brush_rot = float(v) % 360.0

    def zoomLevel(self):
        return getattr(self, "_zoom", 1.0)

    def setZoomLevel(self, v):
        self._zoom = float(v)

    def rotation(self):
        return getattr(self, "_canvas_rot", 0.0)

    def setRotation(self, v):
        self._canvas_rot = float(v) % 360.0

    def foregroundColor(self):
        return self._fg

    def setForeGroundColor(self, mc):
        self._fg = mc

    def canvas(self):
        # 必须返回同一个实例：每次 new 一个的话，setZoomLevel / setRotation 写进去就丢
        if getattr(self, "_cv", None) is None:
            self._cv = _FakeCanvas()
        return self._cv

    def showFloatingMessage(self, *_a):
        pass


class FakeWindow:
    def __init__(self):
        self._view = FakeView()

    def activeView(self):
        return self._view

    def createAction(self, aid, text):
        class A:
            def triggered(self):
                pass

            def connect(self, *_a):
                pass
        return A()

    def qwindow(self):
        return types.SimpleNamespace(
            showFullScreen=lambda: None,
            showNormal=lambda: None,
            showMaximized=lambda: None,
            isMaximized=lambda: True,
        )


class FakeKrita:
    def __init__(self):
        self.window = FakeWindow()
        self.extension = None

    def addExtension(self, ext):
        self.extension = ext

    def activeWindow(self):
        return self.window

    def dockers(self):
        return []

    def action(self, _aid):
        return None

    def actions(self):
        return {}


def install_krita():
    inst = FakeKrita()
    mod = types.ModuleType("krita")

    class Extension:
        def __init__(self, parent):
            self.parent = parent

        def setup(self):
            pass

        def createActions(self, window):
            pass

    mod.Krita = types.SimpleNamespace(instance=lambda: inst)
    mod.Extension = Extension
    mod.ManagedColor = FakeManagedColor
    sys.modules["krita"] = mod
    return inst


# ---------------------------------------------------------------- WS 客户端

class WS:
    def __init__(self, host, port):
        self.s = socket.create_connection((host, port), timeout=6)
        import base64
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((
            "GET /ws HTTP/1.1\r\nHost: %s:%d\r\nUpgrade: websocket\r\n"
            "Connection: Upgrade\r\nSec-WebSocket-Key: %s\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n" % (host, port, key)
        ).encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.s.recv(4096)
        assert b"101" in buf.split(b"\r\n")[0]
        self.buf = buf.split(b"\r\n\r\n", 1)[1]

    def _read(self, n):
        while len(self.buf) < n:
            self.buf += self.s.recv(65536)
        out, self.buf = self.buf[:n], self.buf[n:]
        return out

    def recv(self):
        h = self._read(2)
        ln = h[1] & 0x7F
        if ln == 126:
            ln = struct.unpack(">H", self._read(2))[0]
        elif ln == 127:
            ln = struct.unpack(">Q", self._read(8))[0]
        return json.loads(self._read(ln).decode()) if ln else {}

    def send(self, obj):
        p = json.dumps(obj).encode()
        mask = os.urandom(4)
        head = struct.pack("!BB", 0x81, 0x80 | len(p)) if len(p) < 126 else struct.pack("!BBH", 0x81, 0x80 | 126, len(p))
        self.s.sendall(head + mask + bytes(b ^ mask[i & 3] for i, b in enumerate(p)))

    def wait(self, kind, timeout=5.0):
        end = time.time() + timeout
        while time.time() < end:
            self.s.settimeout(max(0.1, end - time.time()))
            m = self.recv()
            if m.get("t") == kind:
                return m
        raise TimeoutError(kind)


# ---------------------------------------------------------------- 主流程

def free_port():
    import socket as _s
    sk = _s.socket()
    sk.bind(("127.0.0.1", 0))
    port = sk.getsockname()[1]
    sk.close()
    return port


def expect(ws, fn, timeout=3.0):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        last = ws.wait("state")
        if fn(last):
            return last
    raise AssertionError("状态没变: %s" % last)


def main():
    install_stubs()
    inst = install_krita()
    os.environ["KRIBOARD_PORT"] = str(free_port())
    import tempfile as _tf
    os.environ["KRIBOARD_UPDATE_PREFS"] = os.path.join(
        _tf.mkdtemp(prefix="kb_cp_prefs_"), "update_prefs.json")

    print("1) 导入插件包 …", end=" ")
    import kriboard  # noqa: E402
    assert kriboard.AVAILABLE, "插件判定为不可用，说明 __init__.py 的 import 有问题"
    ext = inst.extension
    assert ext is not None, "没有注册 Extension"
    print("ok")

    print("2) 调用 setup() …", end=" ")
    ext.setup()
    assert ext.bridge is not None and ext.backend is not None, "setup 没建好组件"
    print("ok（端口 %d）" % ext.bridge.port)

    print("3) 启动服务 …", end=" ")
    port = ext.bridge.start()
    ext._booted = True
    print("ok")

    # 没有真的 Qt 事件循环，主线程队列没法抽干。
    # 用同步直调版的 Pump 替换掉，只验证链路，不验证线程调度。
    class InlinePump(object):
        def stop(self):
            pass

        def drain(self):
            pass

        def submit(self, fn, wait=False, timeout=0.5):
            return fn()

    ext.pump = InlinePump()
    ext.bridge.pump = ext.pump
    # 指令表里的闭包捕获的是旧的 pump，换掉之后要重建
    ext.bridge._ops = ext.bridge._build_ops()

    print("4) HTTP 首页 …", end=" ")
    with urllib.request.urlopen("http://127.0.0.1:%d/" % port, timeout=5) as r:
        assert r.status == 200 and b"kriboard" in r.read()
    print("ok")

    print("5) WebSocket 握手 …", end=" ")
    ws = WS("127.0.0.1", port)
    welcome = ws.wait("welcome")
    assert welcome["mock"] is False, "不该是 mock 后端"
    print("ok（模式 %d 个）" % len(welcome.get("modes") or []))

    print("6) 读状态 …", end=" ")
    st = ws.wait("state")
    assert st["doc"] and st["doc"]["w"] == 2480, st.get("doc")
    assert st["brush"]["size"] == 24, st["brush"]
    assert st["color"] == [200, 60, 50], st["color"]
    print("ok（%s %dx%d）" % (st["doc"]["name"], st["doc"]["w"], st["doc"]["h"]))

    print("7) 改笔刷大小 …", end=" ")
    ws.send({"op": "brush.size.set", "args": {"v": 880}})
    st = expect(ws, lambda m: m["brush"]["size"] == 880)
    print("ok（880）")

    print("8) 读图层树 …", end=" ")
    ws.send({"op": "layers.get", "id": 3, "args": {}})
    ack = ws.wait("ack")
    assert ack["ok"], ack
    names = [x["name"] for x in ack["ret"]["list"]]
    assert names == ["阴影", "上色", "线稿"], names  # 顶层在前
    print("ok（%s）" % " / ".join(names))

    print("9) 图层属性 …", end=" ")
    ws.send({"op": "layer.opacity", "id": 4, "args": {"id": "1", "v": 35}})
    ws.wait("ack")
    time.sleep(0.4)
    ws.send({"op": "layers.get", "id": 5, "args": {}})
    rows = ws.wait("ack")["ret"]["list"]
    assert rows[1]["opacity"] == 35, rows[1]
    print("ok")

    print("10) 改前景色 …", end=" ")
    ws.send({"op": "color.set", "args": {"rgb": [10, 20, 30]}})
    time.sleep(0.4)
    st = ws.wait("state")
    assert st["color"] == [10, 20, 30], st["color"]
    # 退路（components）也能凑出同样的数字，所以必须直接确认主路径被走到过
    assert PATH_HITS["colorForCanvas"] > 0, "读前景色没走 colorForCanvas 主路径"
    assert PATH_HITS["fromQColor"] > 0, "写前景色没走 fromQColor 主路径"
    print("ok（主路径 读%d次 / 写%d次）" % (PATH_HITS["colorForCanvas"], PATH_HITS["fromQColor"]))

    print("11) 任意参数通道 …", end=" ")
    # 旋钮/滑块绑「笔刷旋转」「画布旋转」时必须真的写进去，不能只在前端转圈。
    # canvas.zoom（画面大小）：写百分比 150 必须经倍率换算成 1.5，读回也是约 150%。
    ws.send({"op": "param.set", "id": 60, "args": {"id": "brush.rotation", "v": 45}})
    assert ws.wait("ack")["ok"], "param.set 失败"
    ws.send({"op": "param.set", "id": 61, "args": {"id": "canvas.rotation", "v": 30}})
    assert ws.wait("ack")["ok"], "param.set 失败"
    ws.send({"op": "param.set", "id": 63, "args": {"id": "canvas.zoom", "v": 150}})
    assert ws.wait("ack")["ok"], "canvas.zoom param.set 失败"
    time.sleep(0.4)
    st = ws.wait("state")
    got = st.get("params") or {}
    assert abs(got.get("brush.rotation", 0) - 45) < 0.6, got
    assert abs(got.get("canvas.rotation", 0) - 30) < 0.6, got
    assert abs(got.get("canvas.zoom", 0) - 150) < 1.5, got
    # 超出视图量程时被夹住，读回也必须是真实被夹后的值（不做假旋钮）
    ws.send({"op": "param.set", "id": 64, "args": {"id": "canvas.zoom", "v": 99999}})
    assert ws.wait("ack")["ok"], "canvas.zoom clamp param.set 失败"
    time.sleep(0.4)
    got = ws.wait("state").get("params") or {}
    assert abs(got.get("canvas.zoom", 0) - 3200) < 2.0, got
    ws.send({"op": "param.set", "id": 65, "args": {"id": "canvas.zoom", "v": 100}})
    assert ws.wait("ack")["ok"]
    time.sleep(0.3)
    ws.send({"op": "params.get", "id": 62, "args": {}})
    table = ws.wait("ack")["ret"]
    ids = [p["id"] for p in table]
    assert "brush.size" in ids and "canvas.rotation" in ids and "canvas.zoom" in ids, ids
    # pal.get 按 id 读任意色板，不切全局色板；addto/delto 也只动目标色板
    ws.send({"op": "pal.get", "id": 66, "args": {"id": "*hist"}})
    pk = ws.wait("ack")["ret"]
    assert pk["id"] == "*hist" and pk["ro"], pk
    ws.send({"op": "update.ignore", "id": 67, "args": {"tag": "9.9.9"}})
    ir = ws.wait("ack")["ret"]
    assert ir.get("ok") and ir.get("ignored") == "9.9.9", ir
    ws.send({"op": "update.ignore", "id": 68, "args": {"clear": True}})
    ir2 = ws.wait("ack")["ret"]
    assert ir2.get("ok") and ir2.get("ignored") == "", ir2
    print("ok（%d 个参数：%s）" % (len(ids), "、".join(ids)))

    print("12) 专注模式开关 …", end=" ")
    ws.send({"op": "focus.set", "id": 6, "args": {"on": True}})
    ws.wait("ack")
    time.sleep(0.4)
    assert ws.wait("state")["focus"] is True
    ws.send({"op": "focus.set", "id": 7, "args": {"on": False}})
    ws.wait("ack")
    print("ok")

    print("13) 手动关服务 …", end=" ")
    ext.teardown()
    print("ok")

    print("\n插件可以在 Krita 里正常加载，上面每一步都过了。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
