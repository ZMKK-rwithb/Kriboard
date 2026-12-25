"""Krita 内置的「连接地址」面板。

早先这一项只是弹一条 6 秒就消失的浮动消息：地址还没抄完就没了，步骤也没地方写。
现在换成一个能关能开的小窗口——地址大字可选、一键复制、一键在本机打开，
下面把手机端要做什么按顺序写清楚。菜单里再点一次就是收起。
"""

import traceback

from PyQt5.QtCore import Qt, QUrl
from PyQt5.QtGui import QDesktopServices
from PyQt5.QtWidgets import (
    QApplication,
    QDialog,
    QFrame,
    QHBoxLayout,
    QLabel,
    QPushButton,
    QVBoxLayout,
)

STEPS = (
    "1. 手机 / 平板和这台电脑连同一个 Wi‑Fi，别用访客网络。\n"
    "2. 浏览器地址栏直接输入上面这一串，http:// 可以省掉，浏览器会自己补；\n"
    "    别用 127.0.0.1 —— 那只指手机自己。\n"
    "3. 第一次打开会让你依次选「手机 / 平板」和横竖屏方向（四态各自存一套布局），之后在「设置 → 设备布局」随时换。\n"
    "4. iPhone / iPad：Safari 底部「分享」→「添加到主屏幕」，以后从桌面图标打开\n"
    "    就是全屏、没有地址栏。Android / 鸿蒙：顶栏四角箭头直接进全屏。"
)


def short_url(url):
    """去掉协议头：浏览器地址栏里真正要敲的就是 192.168.1.23:8765 这一段。"""
    for p in ("http://", "https://"):
        if url.startswith(p):
            return url[len(p):]
    return url


def _bump(font, delta):
    """按点数放大/缩小；字体是用像素设的（pointSize 为 -1）就原样返回。"""
    ps = font.pointSize()
    if ps > 0:
        font.setPointSize(max(7, ps + delta))
    return font


class AddressPanel(QDialog):
    def __init__(self, url, parent=None):
        super().__init__(parent)
        self.setWindowTitle("Kriboard · 网页端地址")
        # Tool：不占任务栏、跟着 Krita 主窗口走；置顶免得切回画布就被挡住。
        # 直接给一套完整标志，不在 Dialog 的基础上叠加，免得两种窗口类型打架。
        self.setWindowFlags(
            Qt.Tool | Qt.WindowTitleHint | Qt.WindowCloseButtonHint | Qt.WindowStaysOnTopHint
        )
        self.setModal(False)
        self.setMinimumWidth(440)
        self._url = url

        root = QVBoxLayout(self)
        root.setContentsMargins(18, 16, 18, 14)
        root.setSpacing(9)

        title = QLabel("用手机接管这个 Krita 面板")
        title.setFont(_bump(title.font(), 3))
        root.addWidget(title)

        sub = QLabel("两个设备连同一个 Wi‑Fi。浏览器地址栏直接敲下面这一串，http:// 不用打。")
        sub.setWordWrap(True)
        root.addWidget(sub)

        self._urlLab = QLabel(short_url(url))
        self._urlLab.setWordWrap(True)
        self._urlLab.setFont(_bump(self._urlLab.font(), 2))
        self._urlLab.setTextInteractionFlags(
            Qt.TextSelectableByMouse | Qt.TextSelectableByKeyboard
        )
        self._urlLab.setStyleSheet(
            "padding:9px 11px;border-radius:6px;background:rgba(255,255,255,.06)"
        )
        root.addWidget(self._urlLab)

        row = QHBoxLayout()
        row.setSpacing(8)
        copyBtn = QPushButton("复制地址")
        copyBtn.clicked.connect(self._copy)
        row.addWidget(copyBtn)
        openBtn = QPushButton("在电脑上打开")
        openBtn.clicked.connect(self._open_local)
        row.addWidget(openBtn)
        row.addStretch(1)
        closeBtn = QPushButton("收起")
        closeBtn.clicked.connect(self.hide)
        row.addWidget(closeBtn)
        root.addLayout(row)

        line = QFrame()
        line.setFrameShape(QFrame.HLine)
        line.setFrameShadow(QFrame.Plain)
        line.setStyleSheet("color:rgba(255,255,255,.12)")
        root.addWidget(line)

        steps = QLabel(STEPS)
        steps.setWordWrap(True)
        steps.setFont(_bump(steps.font(), -1))
        root.addWidget(steps)

        self._tip = QLabel("")
        self._tip.setStyleSheet("color:#7fb2e5")
        self._tip.setVisible(False)
        root.addWidget(self._tip)

    # ---- 对外 ----

    def set_url(self, url):
        self._url = url
        self._urlLab.setText(short_url(url))

    def url(self):
        return self._url

    # ---- 交互 ----

    def _copy(self):
        try:
            cb = QApplication.clipboard()
            if cb is not None:
                short = short_url(self._url)
                cb.setText(short)
                self._tip.setText("已复制：" + short + "  —— 直接粘到浏览器地址栏")
                self._tip.setVisible(True)
        except Exception:  # noqa: BLE001
            traceback.print_exc()

    def _open_local(self):
        try:
            QDesktopServices.openUrl(QUrl(self._url))
        except Exception:  # noqa: BLE001
            traceback.print_exc()
