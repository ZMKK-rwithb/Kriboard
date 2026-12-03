"""kriboard —— 用手机接管 Krita 的面板。

插件加载后会在后台起一个局域网服务，手机浏览器打开提示的地址即可使用。
"""

import os
import traceback

try:
    from krita import Krita, Extension
    from PyQt5.QtCore import QTimer
    from PyQt5.QtGui import QIcon
    AVAILABLE = True
except ImportError:  # 允许在 Krita 外被 import（开发/测试用）
    Krita = None
    Extension = object
    QTimer = None
    QIcon = None
    AVAILABLE = False

PLUGIN_VERSION = "0.0.1-beta2"


class KriboardExtension(Extension):
    def __init__(self, parent):
        super().__init__(parent)
        self.bridge = None
        self.pump = None
        self.backend = None
        self._drain = None
        self._booted = False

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

        # 主线程抽干队列：Krita API 只能在这里被调用
        self._drain = QTimer()
        self._drain.setInterval(8)
        self._drain.timeout.connect(self.pump.drain)
        self._drain.start()

        web = os.path.join(os.path.dirname(__file__), "web")
        port = int(os.environ.get("KRIBOARD_PORT", "8765"))
        self.bridge = Bridge(self.backend, self.pump, web, port=port)
        QTimer.singleShot(1200, self._boot)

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
            action = window.createAction("kriboard_address", "Kriboard in PC 面板地址")
            action.triggered.connect(self._announce)
            focus = window.createAction("kriboard_focus", "Kriboard in PC 专注模式")
            focus.triggered.connect(self._toggle_focus)
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    def _local_ip(self):
        from .server import lan_ip
        return lan_ip()

    def _announce(self):
        if not self._booted or self.bridge is None:
            return
        url = "http://%s:%d" % (self._local_ip(), self.bridge.port)
        try:
            win = Krita.instance().activeWindow()
            view = win.activeView() if win else None
            if view is not None:
                view.showFloatingMessage("Kriboard in PC · %s" % url, QIcon(), 6000, 1)
        except Exception:  # noqa: BLE001
            pass
        print("[kriboard] 手机打开: %s" % url)

    def _toggle_focus(self):
        if self.backend is None:
            return
        on = not getattr(self.backend, "_focus", False)
        self.pump.submit(lambda: self.backend.focus(on))

    def teardown(self):
        try:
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
