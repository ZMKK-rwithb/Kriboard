"""kriboard —— 用手机接管 Krita 的面板。

插件加载后会在后台起一个局域网服务，手机浏览器打开提示的地址即可使用。
"""

import os
import time
import traceback


def _plog(msg):
    """面板打不开时，界面上不会报错，所以另留一份日志在临时目录里方便排查。"""
    try:
        path = os.path.join(os.environ.get("TEMP") or os.environ.get("TMP") or ".", "kriboard-panel.log")
        with open(path, "a", encoding="utf-8") as f:
            f.write("%s %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), msg))
    except Exception:  # noqa: BLE001
        pass

try:
    from krita import Krita, Extension
    from PyQt5.QtCore import QTimer, Qt
    from PyQt5.QtGui import QIcon
    AVAILABLE = True
except ImportError:  # 允许在 Krita 外被 import（开发/测试用）
    Krita = None
    Extension = object
    QTimer = None
    Qt = None
    QIcon = None
    AVAILABLE = False

PLUGIN_VERSION = "0.2.0-fresh"


class KriboardExtension(Extension):
    def __init__(self, parent):
        super().__init__(parent)
        self.bridge = None
        self.pump = None
        self.backend = None
        self._drain = None
        self._booted = False
        self._panel = None

    # Krita 在插件启用时调用
    def setup(self):
        if not AVAILABLE:
            return
        try:
            from .server import Bridge, Pump, lan_ip
            from .backends import KritaBackend
        except Exception:  # noqa: BLE001
            traceback.print_exc()
            return

        self.pump = Pump()
        self.backend = KritaBackend()

        # 主线程抽干队列：Krita API 只能在这里被调用。
        # 必须用 Qt.PreciseTimer：Windows 默认 CoarseTimer 会把 8ms 圆整到 15.625ms 系统粗刻度
        # （实测只跑 ~64 次/秒），画布平移帧率就被锁死在 60 帧左右上不去。
        # 抽干周期跟随电脑显示器刷新率（QScreen.refreshRate()）：120Hz→8ms、165Hz→6ms、60Hz→17ms，
        # 用户在 Windows 里改电脑刷新率后 1 秒内自动同步。
        self._drain = QTimer()
        self._drain.setTimerType(Qt.PreciseTimer)
        self._drain.setInterval(self._drain_interval_ms())
        self._drain.timeout.connect(self._on_drain_tick)
        self._last_drain_hz_check = time.time()
        self._drain.start()

        web = os.path.join(os.path.dirname(__file__), "web")
        port = int(os.environ.get("KRIBOARD_PORT", "8765"))
        self.bridge = Bridge(self.backend, self.pump, web, port=port)
        QTimer.singleShot(1200, self._boot)

    def _pc_screen_hz(self):
        try:
            win = Krita.instance().activeWindow() if Krita is not None else None
            qwin = win.qwindow() if win is not None else None
            scr = qwin.screen() if qwin is not None else None
            if scr is not None:
                hz = float(scr.refreshRate())
                if 20.0 <= hz <= 600.0:
                    return hz
        except Exception:  # noqa: BLE001
            pass
        return 0.0

    def _drain_interval_ms(self):
        hz = self._pc_screen_hz()
        if hz > 0:
            return max(2, int(round(1000.0 / hz)))
        return 8

    def _on_drain_tick(self):
        if self.pump is not None:
            self.pump.drain()
        now = time.time()
        if now - self._last_drain_hz_check >= 1.0:
            self._last_drain_hz_check = now
            want = self._drain_interval_ms()
            if self._drain is not None and self._drain.interval() != want:
                self._drain.setInterval(want)

    def _boot(self):
        try:
            port = self.bridge.start()
            self._booted = True
            # 不自动浮出提示，免得每次开 Krita 都弹；需要地址时点菜单
            print("[kriboard] http://%s:%d" % (self._local_ip(), port))
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    # Krita 为每个窗口调用一次，用来挂菜单项
    def createActions(self, window):
        try:
            action = window.createAction("kriboard_address", "Kriboard 网页端地址")
            action.triggered.connect(lambda: self._show_panel(window))
            focus = window.createAction("kriboard_focus", "Kriboard 专注模式")
            focus.triggered.connect(self._toggle_focus)
        except Exception:  # noqa: BLE001
            _plog("createActions failed: " + traceback.format_exc())

    def _local_ip(self):
        from .server import lan_ip
        return lan_ip()

    def _parent_widget(self, window):
        """Krita 的 Window.qwindow() 在不同版本上返回 QWindow 或 QWidget，
        QDialog 只吃 QWidget，所以这里探一下，不是就退回无父窗口。"""
        try:
            from PyQt5.QtWidgets import QWidget
            q = window.qwindow() if window is not None else None
            if isinstance(q, QWidget):
                return q
            _plog("qwindow is not QWidget: %r" % type(q))
        except Exception:  # noqa: BLE001
            _plog("parent probe failed: " + traceback.format_exc())
        return None

    def _show_panel(self, window):
        """开/收「网页端地址」面板。同一块窗口留着复用，再点一次就收起来。"""
        if self.bridge is None:
            _plog("bridge is None, skip")
            return
        try:
            url = "http://%s:%d" % (self._local_ip(), self.bridge.port)
        except Exception:  # noqa: BLE001
            url = "http://127.0.0.1:%d" % getattr(self.bridge, "port", 8765)
        try:
            from .panel import AddressPanel
        except Exception:  # noqa: BLE001
            _plog("import panel failed: " + traceback.format_exc())
            return
        if self._panel is None:
            parent = self._parent_widget(window)
            try:
                self._panel = AddressPanel(url, parent)
                _plog("panel created, parent=%s" % type(parent).__name__)
            except Exception:  # noqa: BLE001
                _plog("create failed: " + traceback.format_exc())
                self._panel = None
                return
        else:
            self._panel.set_url(url)
        if self._panel.isVisible():
            self._panel.hide()
            _plog("panel hidden")
        else:
            self._panel.show()
            self._panel.raise_()
            self._panel.activateWindow()
            _plog("panel shown, visible=%s size=%s" % (self._panel.isVisible(), self._panel.size()))

    def _toggle_focus(self):
        if self.backend is None:
            return
        on = not getattr(self.backend, "_focus", False)
        self.pump.submit(lambda: self.backend.focus(on))

    def teardown(self):
        try:
            if self._panel is not None:
                self._panel.close()
                self._panel = None
            if self._drain is not None:
                self._drain.stop()
            if self.bridge is not None:
                self.bridge.stop()
        except Exception:  # noqa: BLE001
            traceback.print_exc()


if AVAILABLE:
    try:
        Krita.instance().addExtension(KriboardExtension(Krita.instance()))
    except Exception:  # noqa: BLE001
        traceback.print_exc()
