"""kriboard 桥接服务 —— 纯标准库实现的 HTTP + WebSocket。

两条硬约束：
1. 只用标准库，因为 Krita 内置的 Python 不能保证能 pip 装东西。
2. 所有对 Krita 的调用都通过 Pump 甩到 GUI 线程执行，socket 线程永远不碰 Krita。
"""

import base64
import hashlib
import json
import os
import queue
import socket
import shutil
import struct
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    from . import updatecheck
except ImportError:  # 脱离包单独 import（调试脚本）时退回绝对导入
    import updatecheck


def _plugin_version():
    """当前插件版本号：以 __init__.py 的 PLUGIN_VERSION 为准，新版本检查拿它做比较。"""
    try:
        from . import PLUGIN_VERSION
        return PLUGIN_VERSION
    except Exception:  # noqa: BLE001
        return ""


# -- 有线连接（USB）-------------------------------------------------

def _find_adb():
    """找 adb：PATH 优先，再扫几个常见安装位置。"""
    p = shutil.which("adb")
    if p:
        return p
    exe = "adb.exe" if os.name == "nt" else "adb"
    bases = [
        os.path.expandvars(r"%LOCALAPPDATA%\Android\Sdk\platform-tools"),
        os.path.expandvars(r"%USERPROFILE%\AppData\Local\Android\Sdk\platform-tools"),
        r"D:\AndroidBuild\sdk\platform-tools",
        r"C:\platform-tools",
        "/usr/lib/android-sdk/platform-tools",
        os.path.expanduser("~/Android/Sdk/platform-tools"),
    ]
    for b in bases:
        c = os.path.join(b, exe)
        if os.path.isfile(c):
            return c
    return None



WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".woff2": "font/woff2",
}


# ---------------------------------------------------------------- 模块清单
# 手机端有哪些模块、叫什么名字、能摆成多大、默认参数是什么，全部由这里决定。
# 前端只保留每个模块的「画法」（canvas 绘制代码，没法从后端传），
# 清单本身只有这一个来源——加模块、改规格、换默认值都不用重打 APK。

MODULE_REGISTRY = [
    {
        "type": "actions", "label": "动作条",
        "free": {"min": [1, 1], "max": [4, 4]}, "defaultSize": [1, 1],
        # cell 是整条动作条统一的按键规格：1×1 / 1×2 / 2×1 / 2×2。
        # 不给单个按钮做拖拽拉伸——编辑态已经有选中、换动作、长按删三种手势，
        # 再加拉伸手柄就分不清是按还是拉了。整条换规格，按钮永远对齐格子。
        "make": {"items": [
            {"kind": "krita", "id": "edit_undo", "label": "撤销"},
            {"kind": "krita", "id": "edit_redo", "label": "重做"},
            {"kind": "app", "id": "layers", "label": "图层"},
            {"kind": "app", "id": "focus", "label": "专注"},
        ], "cell": [1, 1]},
    },
    {
        "type": "hand", "label": "抓手",
        "free": {"min": [1, 1], "max": [4, 4]}, "defaultSize": [1, 1],
        "make": {"sens": 2, "sens2": True},
    },
    {
        "type": "knob", "label": "旋钮",
        "sizes": [[2, 2]],
        "make": {"bind": "brush.size", "label": "大小", "scale": "log", "defaultValue": 24},
    },
    {
        "type": "slider", "label": "滑块",
        "sizes": [[4, 1], [3, 1], [2, 1], [1, 4], [1, 3], [1, 2]],
        "make": {"bind": "brush.flow", "label": "流量", "unit": "%"},
    },
    {
        "type": "colorwheel", "label": "取色器",
        # 竖向也要有档：不然后往下拖只能跳成 4×4（顺带变宽），
        # 3×4 / 2×3 就是 4×3 / 3×2 的竖版，圆环按 min(w,h) 撑满，不留空档。
        "sizes": [[4, 4], [4, 3], [4, 2], [3, 4], [3, 3], [3, 2], [2, 4], [2, 3], [2, 2]],
        "make": {},
    },
    {
        "type": "colorbars", "label": "量化拾色器",
        # 实际可用规格还要看几条通道，那个由前端的 sizesFor 按 opts 算
        "sizes": [[2, 1], [3, 1], [4, 1], [2, 2], [3, 2], [4, 2]],
        "defaultSize": [4, 1],
        "make": {"model": "HSV", "depth": "U8", "link": False},
    },
    {
        "type": "layerstrip", "label": "图层条",
        "sizes": [[4, 1], [3, 1], [2, 1]],
        "make": {},
    },
    {
        # 整块图层控件：和抽屉里那套是同一个 LayersPanel，只是常驻在格子里。
        # 平板 12×7：4×7 正好占满右侧一条，高度够放七八行图层。
        "type": "layerpanel", "label": "图层面板",
        "sizes": [[4, 7], [4, 6], [4, 5], [3, 7], [3, 6], [3, 5]],
        "defaultSize": [4, 7],
        "make": {},
    },
    {
        "type": "palette", "label": "色板",
        "free": {"min": [1, 1], "max": [4, 4]}, "defaultSize": [1, 1],
        # pal 为空表示「跟着 Krita 当前选中的色板走」，连上后自动认
        "make": {"pal": None},
    },
    {
        "type": "brushboard", "label": "笔刷板",
        "free": {"min": [1, 1], "max": [4, 4]}, "defaultSize": [1, 1],
        "make": {"slots": []},
    },
    {
        # 五合一：左轨 0.5×4（颜色球 / 大小轨 / 不透明度轨）+ 右侧 3.5×4
        # （顶部 3.5×1 常驻量化拾色器 + 下方 3.5×3 三页：色彩 / 大小 / 不透明度）。
        # 只在 4×4 一档，所有子配置都挂在 opts 里随布局保存。
        "type": "five", "label": "五合一",
        "sizes": [[4, 4]], "defaultSize": [4, 4],
        "make": {
            "page": "color", "shape": "square", "model": "hsv",
            "pal": "*hist", "palMode": "hist",
            "quant": {"model": "HSV", "depth": "U8", "link": False, "pct": False, "auto": True},
            "sizePresets": [2, 5, 10, 20, 50, 100, 200, 500, 1000],
            "opPresets": [10, 20, 40, 50, 65, 75, 85, 95, 100],
            "slots": [],
        },
    },
    {
        # 工具箱 + 工具选项套件：左侧像素自适应原生图标工具箱 + 右侧当前工具选项。
        # 具体可选档位由前端 toolkit.sizesFor 按四态下发（手机竖屏 4×4/3×4/4×3/3×3，
        # 手机横屏 4×4/4×3/5×3/6×3，平板 4..6 × 3..7）；这里的 sizes 只是清单兜底展示。
        "type": "toolkit", "label": "工具箱+选项", "sizes": [[4, 4], [3, 4], [4, 3], [3, 3]], "defaultSize": [4, 4],
        "make": {"labels": False, "cols": 3, "groupLabels": False, "compact": False, "groupFilter": "all"},
    },
]

# ---------------------------------------------------------------- 主线程调度

class Pump:
    """把后台线程的调用转交给主线程执行。

    Krita 的 API 只能在 GUI 线程碰。socket 线程里读一下 activeDocument()
    就可能让 Krita 卡死或者随机崩，所以这里做了个队列 + 定时器抽干。
    """

    def __init__(self):
        self._q = queue.Queue()
        self._running = True

    def stop(self):
        self._running = False

    def submit(self, fn, wait=False, timeout=0.5):
        """wait=True 时阻塞等结果（用于读状态），否则只排队不等待。"""
        if not wait:
            if self._running:
                self._q.put((fn, None))
            return None
        waiter = threading.Event()
        box = {}
        self._q.put((fn, (waiter, box)))
        if not waiter.wait(timeout):
            raise TimeoutError("主线程忙")
        if "err" in box:
            raise box["err"]
        return box.get("ret")

    def drain(self):
        """必须在主线程周期调用。

        只处理本轮抽干开始前已经在队列里的任务（按进入时的长度封顶）：
        绝不在同一个 drain 循环里接着消费「执行过程中刚塞进来的新任务」——否则
        高频回调一旦自续排回队列，drain 就不退出，Qt 绘制事件一直被饿住。
        """
        limit = min(256, self._q.qsize())
        for _ in range(limit):
            try:
                fn, waiter = self._q.get_nowait()
            except queue.Empty:
                return
            if waiter is None:
                try:
                    fn()
                except Exception:
                    pass
                continue
            w, box = waiter
            try:
                box["ret"] = fn()
            except Exception as exc:  # noqa: BLE001
                box["err"] = exc
            finally:
                w.set()


# ---------------------------------------------------------------- WebSocket

def _read_exact(fp, n):
    buf = b""
    while len(buf) < n:
        chunk = fp.read(n - len(buf))
        if not chunk:
            raise ConnectionError("连接已关闭")
        buf += chunk
    return buf


def ws_recv(fp):
    hdr = _read_exact(fp, 2)
    op = hdr[0] & 0x0F
    masked = hdr[1] & 0x80
    length = hdr[1] & 0x7F
    if length == 126:
        length = struct.unpack(">H", _read_exact(fp, 2))[0]
    elif length == 127:
        length = struct.unpack(">Q", _read_exact(fp, 8))[0]
    mask = _read_exact(fp, 4) if masked else b"\0\0\0\0"
    data = _read_exact(fp, length) if length else b""
    if masked:
        data = bytes(b ^ mask[i & 3] for i, b in enumerate(data))
    return op, data


def ws_send(fh, op, payload):
    if isinstance(payload, str):
        payload = payload.encode("utf-8")
    n = len(payload)
    if n < 126:
        head = struct.pack("!BB", 0x80 | op, n)
    elif n < 65536:
        head = struct.pack("!BBH", 0x80 | op, 126, n)
    else:
        head = struct.pack("!BBQ", 0x80 | op, 127, n)
    fh.write(head + payload)
    fh.flush()


class Connection:
    def __init__(self, handler):
        self._wf = handler.wfile
        self._lock = threading.Lock()
        self.alive = True

    def send(self, obj):
        if not self.alive:
            return
        payload = json.dumps(obj, separators=(",", ":"))
        with self._lock:
            try:
                ws_send(self._wf, 0x1, payload)
            except Exception:  # noqa: BLE001
                self.alive = False


# ---------------------------------------------------------------- 桥接

class Bridge:
    def __init__(self, backend, pump, web_root, port=8765, host="0.0.0.0", state_hz=12, plugin_version=None):
        self.backend = backend
        self.pump = pump
        self.web_root = os.path.abspath(web_root)
        self.port = port
        self.host = host
        self.interval = 1.0 / max(1, state_hz)
        self.clients = set()
        self._clients_lock = threading.Lock()
        self._httpd = None
        self._threads = []
        self._running = False
        self._last_layers_rev = None
        # 抓手平移合帧累加器：把两次主线程抽干之间收到的全部 pan 位移合并成一次 canvas_pan，
        # 避免 8ms QTimer 在一帧里连做几十次滚动条 setValue 把 QPaintEvent 一直往后压。
        self._pan_lock = threading.Lock()
        self._pan_dx = 0
        self._pan_dy = 0
        self._pan_sched = False
        self._last_tk_obj = None
        self._ops = self._build_ops()
        # 布局落盘在 PC 上：手机换端口/IP、清缓存、换浏览器都不会把摆好的模块弄丢
        self._layout_path = self._pick_layout_path(backend)
        # 新版本检查：插件版本落后于 GitHub 最新 Release 时，把结果推给移动端提醒
        self.plugin_version = plugin_version if plugin_version is not None else _plugin_version()
        self.update_enabled = (os.environ.get("KRIBOARD_UPDATE") or "1") != "0"
        try:
            self.update_interval = max(30.0, float(os.environ.get("KRIBOARD_UPDATE_INTERVAL") or 1800))
        except ValueError:
            self.update_interval = 1800.0
        try:
            self.update_timeout = max(1.0, float(os.environ.get("KRIBOARD_UPDATE_TIMEOUT") or 5.0))
        except ValueError:
            self.update_timeout = 5.0
        self._update_info = None
        self._update_wake = threading.Event()

    @staticmethod
    def _pick_layout_path(backend):
        home = os.path.expanduser("~")
        folder = os.path.join(home, ".kriboard")
        try:
            os.makedirs(folder, exist_ok=True)
        except OSError:
            return None
        # devserver 的 mock 单独一份，跑测试不会把真机布局冲掉
        name = "layout-dev.json" if backend.__class__.__name__ == "MockBackend" else "layout.json"
        return os.path.join(folder, name)

    def read_layout(self):
        path = self._layout_path
        if not path or not os.path.isfile(path):
            return None
        try:
            with open(path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) else None

    def write_layout(self, data):
        path = self._layout_path
        if not path:
            return False
        tmp = path + ".tmp"
        try:
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump(data, fh, ensure_ascii=False)
            os.replace(tmp, path)
        except OSError:
            return False
        return True

    # -- 生命周期 --------------------------------------------------

    def start(self):
        if self._running:
            return self.port
        last_err = None
        for offset in range(12):
            port = self.port + offset
            try:
                self._httpd = _Server((self.host, port), _Handler)
                break
            except OSError as exc:
                last_err = exc
                self._httpd = None
        if self._httpd is None:
            raise last_err or OSError("端口不可用")
        self.port = self._httpd.server_address[1]
        self._httpd.bridge = self
        self._running = True

        self._threads = [
            threading.Thread(target=self._httpd.serve_forever, kwargs={"poll_interval": 0.2}, daemon=True),
            threading.Thread(target=self._push_loop, daemon=True),
        ]
        if self.update_enabled:
            self._threads.append(threading.Thread(target=self._update_loop, daemon=True))
        for t in self._threads:
            t.start()
        self._watch_usb()
        return self.port

    # -- 有线连接 --------------------------------------------------

    def _watch_usb(self):
        """手机插上就自动建端口转发，让 App 的 127.0.0.1:8765 直达电脑。"""
        threading.Thread(target=self._usb_loop, daemon=True).start()

    def _usb_loop(self):
        adb = _find_adb()
        if not adb:
            return
        want = "tcp:%d" % self.port
        # Windows 上每次 spawn adb 都会弹一个控制台窗口，必须隐藏
        flags = 0x08000000 if os.name == "nt" else 0
        while self._running:
            try:
                out = subprocess.run([adb, "reverse", "--list"], capture_output=True,
                                     text=True, timeout=5, creationflags=flags)
                if want not in (out.stdout or ""):
                    subprocess.run([adb, "reverse", want, want], capture_output=True,
                                   timeout=8, creationflags=flags)
            except Exception:  # noqa: BLE001
                pass
            time.sleep(12)

    def stop(self):
        self._running = False
        self._update_wake.set()
        if self._httpd:
            try:
                self._httpd.shutdown()
                self._httpd.server_close()
            except Exception:  # noqa: BLE001
                pass
            self._httpd = None
        self.pump.stop()

    # -- 客户端管理 ------------------------------------------------

    def add(self, conn):
        with self._clients_lock:
            self.clients.add(conn)
        self._greet(conn)

    def remove(self, conn):
        with self._clients_lock:
            self.clients.discard(conn)

    def broadcast(self, obj):
        with self._clients_lock:
            targets = list(self.clients)
        for c in targets:
            if c.alive:
                c.send(obj)
            else:
                self.remove(c)

    def _greet(self, conn):
        try:
            modes = self.backend.blend_modes()
        except Exception:  # noqa: BLE001
            modes = []
        try:
            params = self.backend.params()
        except Exception:  # noqa: BLE001
            params = []
        conn.send({
            "t": "welcome",
            "ver": 1,
            "mock": bool(getattr(self.backend, "mock", False)),
            "port": self.port,
            "plugin": self.plugin_version,
            "features": {"sim_hand": bool(getattr(self.backend, "SIM_HAND_OK", False))},
            "modes": modes,
            "params": params,
            "registry": MODULE_REGISTRY,
        })
        # 新连接必须无条件拿一次完整图层树。
        # 之前只在 revision 变化时推，导致后连上的手机永远收到空列表。
        self._send_layers(conn)
        self._push_state(conn)
        # 已经查到过新版本信息就顺手补一份，不用等下一轮检查
        if self._update_info is not None:
            conn.send(dict(updatecheck.apply_ignore(self._update_info), t="update"))

    # -- 新版本检查 --------------------------------------------------

    def _update_loop(self):
        """后台查 GitHub 最新 Release：插件版本落后就推 update 消息提醒移动端。
        每半小时一轮；设置页点「检查更新」时 _update_wake 会把它立刻叫醒。"""
        self._update_wake.wait(1.5)
        while self._running:
            self._update_wake.clear()
            try:
                info = updatecheck.check(self.plugin_version, timeout=self.update_timeout)
            except Exception:  # noqa: BLE001
                info = None
            if info is None:
                info = {"ok": False, "current": self.plugin_version, "checked": int(time.time())}
            if not self._running:
                break
            # 每轮都推：update.check 唤醒后的那一轮哪怕是同一份结果，
            # 界面也在等这条消息把「正在检查…」收尾
            info = updatecheck.apply_ignore(info)
            self._update_info = info
            self.broadcast(dict(info, t="update"))
            self._update_wake.wait(self.update_interval)

    def update_snapshot(self):
        """给设置页用的当前检查结果；还没查完时标 pending。"""
        if self._update_info is not None:
            return updatecheck.apply_ignore(self._update_info)
        return updatecheck.apply_ignore({"ok": False, "pending": True, "current": self.plugin_version})

    def _send_layers(self, conn=None):
        try:
            layers = self.pump.submit(self.backend.layers, wait=True, timeout=1.2)
        except Exception:  # noqa: BLE001
            layers = None
        if not layers:
            return
        payload = {"t": "layers"}
        payload.update(layers)
        if conn is not None:
            conn.send(payload)
        else:
            self.broadcast(payload)

    # -- 状态推送 --------------------------------------------------

    def _push_state(self, conn=None):
        try:
            snap = self.pump.submit(self.backend.snapshot, wait=True, timeout=0.6)
        except Exception:  # noqa: BLE001
            return
        if snap is None:
            return
        rev = snap.get("layers_rev")
        if rev != self._last_layers_rev:
            self._last_layers_rev = rev
            if conn is not None:
                self._send_layers(conn)
            else:
                self._send_layers()
        payload = {"t": "state"}
        payload.update(snap)
        # 周期广播里 toolkit 占体积大头：如果返回的还是同一份缓存对象（_tk_cache 没重建），
        # 就不重复塞进广播，前端 state.toolkit 会保留上一份，配合前端签名短路零 DOM 开销。
        # 单发新连接（conn 非 None）时必须带上，保证刚连上的面板立刻拿到完整工具箱。
        tk_obj = snap.get("toolkit")
        if conn is None and tk_obj is not None:
            if tk_obj is self._last_tk_obj:
                payload.pop("toolkit", None)
            else:
                self._last_tk_obj = tk_obj
        # 前端 js 的时间戳当版本号：手机装的是 WebView，切后台再回来不会重新
        # 拉文件，改完界面等于没生效。前端比对到数字变了就自己 reload 一次。
        try:
            payload["ui"] = int(os.path.getmtime(os.path.join(self.web_root, "js", "layers.js")))
        except Exception:  # noqa: BLE001
            pass
        if conn is not None:
            conn.send(payload)
        else:
            self.broadcast(payload)

    def _push_loop(self):
        while self._running:
            time.sleep(self.interval)
            with self._clients_lock:
                empty = not self.clients
            if empty:
                self._last_layers_rev = None
                continue
            self._push_state()

    # -- 指令分发 --------------------------------------------------

    def _sim_hand_op(self, a):
        b, p = self.backend, self.pump
        phase = a.get("phase")
        sid = a.get("sid")
        if phase == "start":
            return p.submit(lambda: b.sim_hand("start", sid=sid), wait=True, timeout=1.5)
        if phase == "end":
            return p.submit(lambda: b.sim_hand("end", sid=sid), wait=False)
        return b.sim_hand("move", a.get("dx"), a.get("dy"), sid=sid)

    def _build_ops(self):
        b, p = self.backend, self.pump

        def later(fn):
            p.submit(fn)

        def brush(key):
            return lambda a: later(lambda: b.brush_set(key, a.get("v")))

        def color_set(a):
            model = a.get("model")
            if model in ("HSV", "HSL", "HSI", "HSY") and isinstance(a.get("vals"), list):
                # 只发一次最终值，等 Krita 实际回读；异常不能静默吞掉。
                return p.submit(lambda: b.color_set_hsx(model, a.get("vals")), wait=True)
            return later(lambda: b.color_set(a.get("rgb")))

        def layer_set(props_from):
            return lambda a: later(lambda: b.layer_set(a.get("id"), props_from(a)))

        def brush_step(a):
            # 兼容老前端发来的 pan.x / pan.y：并进同一个合帧累加器，按主线程拍子合并成一次滚动
            k = a.get("k")
            if k == "pan.x":
                self._pan_later(a.get("d", 0), 0)
                return
            if k == "pan.y":
                self._pan_later(0, a.get("d", 0))
                return
            later(lambda: b.brush_step(k, a.get("d", 0)))

        return {
            "state.get": lambda a: p.submit(b.snapshot, wait=True),
            "layers.get": lambda a: p.submit(b.layers, wait=True),
            "actions.get": lambda a: p.submit(b.actions, wait=True),
            "brush.size.set": brush("size"),
            "brush.opacity.set": brush("opacity"),
            "brush.flow.set": brush("flow"),
            # 通用参数通道：旋钮/滑块绑什么，就走这里写什么
            "param.set": lambda a: later(lambda: b.param_set(a.get("id"), a.get("v"))),
            "params.get": lambda a: p.submit(b.params, wait=True),
            "brush.step": brush_step,
            "color.set": color_set,
            # 抓手：整块拖动 → 画布滚动条。高频、不等回值；x/y 同帧合并，多次网络帧也按拍子合批
            "canvas.pan": lambda a: self._pan_later(a.get("dx"), a.get("dy")),
            # 抓手「模拟空格+鼠标」：start 同步在主线程对焦画布并按下 Space，后续 move 在同一条 TCP 上按序直接调用 Win32 鼠标移动
            "canvas.sim_hand": lambda a: self._sim_hand_op(a),
            "canvas.paninfo": lambda a: p.submit(b._pan_info, wait=True),
            "layer.select": lambda a: later(lambda: b.layer_select(a.get("id"))),
            "layer.opacity": layer_set(lambda a: {"opacity": a.get("v")}),
            "layer.visible": layer_set(lambda a: {"visible": a.get("v")}),
            "layer.mode": layer_set(lambda a: {"mode": a.get("v")}),
            "layer.rename": layer_set(lambda a: {"name": a.get("v")}),
            "layer.locked": layer_set(lambda a: {"locked": a.get("v")}),
            "layer.alpha": layer_set(lambda a: {"alpha_locked": a.get("v")}),
            "layer.inherit": layer_set(lambda a: {"inherit_alpha": a.get("v")}),
            "layer.collapse": layer_set(lambda a: {"collapsed": a.get("v")}),
            "layer.op": lambda a: later(lambda: b.layer_op(a.get("op"), a.get("id"))),
            "layer.add": lambda a: later(lambda: b.layer_add(a.get("kind") or "paintlayer")),
            "action.trigger": lambda a: later(lambda: b.action_trigger(a.get("id"))),
            "focus.set": lambda a: later(lambda: b.focus(bool(a.get("on")))),
            "sys.info": lambda a: p.submit(b.info, wait=True),
            "sys.diag": lambda a: p.submit(b.diag, wait=True),
            "sys.reload": lambda a: self._reload(),
            "sys.layers": lambda a: p.submit(b.layers, wait=True),
            "ui.icons": lambda a: p.submit((lambda: b.icons(a.get("names") or [])), wait=True),
            "ui.docker_icons": lambda a: p.submit(b.docker_icons, wait=True),
            "update.get": lambda a: self.update_snapshot(),
            "update.check": lambda a: self._wake_update(),
            "update.ignore": lambda a: self._update_ignore(a),
            "pal.get": lambda a: p.submit(lambda: b.palette_info(a.get("id")), wait=True, timeout=1.5),
        }

    def _pan_later(self, dx, dy):
        """把手势拖动里密集的 pan 位移按主线程拍子合批。

        8ms QTimer 抽干队列的优先级高于 Qt 绘制事件（QPaintEvent）：如果每次网络抖动后
        一个 tick 连做几十次 scrollbar.setValue，每次都会 post 一次画布 update，
        主线程一直忙着消费定时器队列，画布要等到手指松开、队列清空才真正重绘。
        这里把两次抽干之间收到的位移加在一起，一个拍子只执行一次 canvas_pan。
        """
        try:
            dx = int(dx or 0)
            dy = int(dy or 0)
        except (TypeError, ValueError):
            return
        if not dx and not dy:
            return
        b = self.backend
        with self._pan_lock:
            self._pan_dx += dx
            self._pan_dy += dy
            if self._pan_sched:
                return
            self._pan_sched = True

        def run():
            # _pan_sched 在执行 canvas_pan 期间一直保持 True：这期间到达的位移只累加、
            # 不再往队列塞新 run，保证一次只落一小步并尽快返回，让 Qt 每拍都能真正重绘画布。
            try:
                with self._pan_lock:
                    sx, sy = self._pan_dx, self._pan_dy
                    self._pan_dx = 0
                    self._pan_dy = 0
                if sx or sy:
                    b.canvas_pan(sx, sy)
            finally:
                with self._pan_lock:
                    more = bool(self._pan_dx or self._pan_dy)
                    self._pan_sched = more
                if more:
                    # 执行期间刚攒下的余量留到下一次定时器拍子再抽（drain 入口快照不会当拍接力）
                    self.pump.submit(run)

        self.pump.submit(run)

    def _wake_update(self):
        if self.update_enabled and self._running:
            self._update_wake.set()
            return {"started": True}
        return {"started": False}

    def _update_ignore(self, a):
        """忽略 / 取消忽略某一个版本：只记版本号，绝不做任何发布或推送动作。
        忽略后立刻给所有在线面板广播带 ignored/muted 的 update 消息。"""
        a = a if isinstance(a, dict) else {}
        clear = bool(a.get("clear")) or a.get("ignore") is False or a.get("ignore") == 0
        tag = "" if clear else updatecheck.normalize(str(a.get("tag") or (self._update_info or {}).get("latest") or ""))
        if not clear and not tag:
            return {"ok": False, "err": "没有可忽略的版本号"}
        saved = updatecheck.save_ignored(tag)
        if self._update_info is not None:
            self._update_info = updatecheck.apply_ignore(self._update_info, ignored=tag if saved else None)
            self.broadcast(dict(self._update_info, t="update"))
        return {"ok": saved, "ignored": updatecheck.load_ignored(), "info": self.update_snapshot()}

    def _reload(self):
        """热重载后端模块，改完代码不用关 Krita（避免丢未保存的画）。"""
        import importlib

        from . import backends as mod
        from . import native_color

        importlib.reload(native_color)
        importlib.reload(mod)
        self.pump.submit(lambda: None, wait=True)
        self.backend = mod.KritaBackend()
        self._ops = self._build_ops()
        self._last_layers_rev = None
        return {"reloaded": True, "version": getattr(mod, "VERSION", "?")}

    def handle(self, conn, msg):
        op = msg.get("op")
        mid = msg.get("id")
        args = msg.get("args") or {}
        if op == "ping":
            conn.send({"t": "pong", "id": mid, "ts": args.get("ts")})
            return
        if op == "hello":
            self._greet(conn)
            return
        fn = self._ops.get(op)
        if fn is None:
            conn.send({"t": "ack", "id": mid, "ok": False, "err": "未知指令 %s" % op})
            return
        try:
            ret = fn(args)
        except Exception as exc:  # noqa: BLE001
            conn.send({"t": "ack", "id": mid, "ok": False, "err": str(exc)})
            return
        if mid is not None:
            conn.send({"t": "ack", "id": mid, "ok": True, "ret": ret})


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    # Windows 上 SO_REUSEADDR 会允许两个进程绑同一个端口，导致请求被随机分走。
    # 这里必须关掉，端口被占就走 8766、8767… 的正常回退。
    allow_reuse_address = False


class _Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "kriboard"

    def log_message(self, *args):
        pass

    def do_HEAD(self):
        self._static(head=True)

    def do_GET(self):
        try:
            if "websocket" in (self.headers.get("Upgrade") or "").lower():
                return self._ws()
            if self.path.split("?")[0].split("#")[0] == "/layout":
                return self._layout_get()
            return self._static()
        except (ConnectionError, OSError):
            self.close_connection = True

    def do_POST(self):
        try:
            if self.path.split("?")[0].split("#")[0] == "/layout":
                return self._layout_put()
            return self._plain(404, "找不到 %s" % self.path)
        except (ConnectionError, OSError):
            self.close_connection = True

    # -- 布局存档 --------------------------------------------------

    def _layout_get(self):
        data = self.server.bridge.read_layout()
        body = json.dumps(data if data else {}, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _layout_put(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            n = 0
        if n <= 0 or n > 2 * 1024 * 1024:
            return self._plain(400, "长度不对")
        raw = self.rfile.read(n)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return self._plain(400, "不是 JSON")
        if not isinstance(data, dict) or not isinstance(data.get("items"), list):
            return self._plain(400, "缺 items")
        if not self.server.bridge.write_layout(data):
            return self._plain(500, "写不进去")
        self._plain(200, "ok")

    # -- 静态文件 --------------------------------------------------

    def _static(self, head=False):
        bridge = self.server.bridge
        path = self.path.split("?")[0].split("#")[0]
        if path in ("", "/"):
            path = "/index.html"
        rel = os.path.normpath(path.lstrip("/")).replace("\\", "/")
        full = os.path.abspath(os.path.join(bridge.web_root, rel))
        if not full.startswith(bridge.web_root):
            return self._plain(403, "禁止访问")
        if not os.path.isfile(full):
            return self._plain(404, "找不到 %s" % path)
        with open(full, "rb") as fh:
            body = fh.read()
        ext = os.path.splitext(full)[1].lower()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not head:
            self.wfile.write(body)

    def _plain(self, code, text):
        body = text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # -- WebSocket -------------------------------------------------

    def _ws(self):
        key = self.headers.get("Sec-WebSocket-Key", "")
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        self.wfile.write((
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Sec-WebSocket-Accept: %s\r\n\r\n" % accept
        ).encode())
        self.wfile.flush()

        bridge = self.server.bridge
        conn = Connection(self)
        bridge.add(conn)
        try:
            while conn.alive:
                op, data = ws_recv(self.rfile)
                if op == 0x8:
                    break
                if op == 0x9:
                    ws_send(self.wfile, 0xA, data)
                    continue
                if op == 0xA:
                    continue
                if op in (0x1, 0x0) and data:
                    try:
                        msg = json.loads(data.decode("utf-8"))
                    except Exception:  # noqa: BLE001
                        continue
                    if isinstance(msg, dict):
                        bridge.handle(conn, msg)
        except (ConnectionError, OSError):
            pass
        finally:
            bridge.remove(conn)
            self.close_connection = True


def lan_ip():
    """猜一个局域网地址，用于提示手机该访问什么。"""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:  # noqa: BLE001
        return "127.0.0.1"
    finally:
        s.close()
