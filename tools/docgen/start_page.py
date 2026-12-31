"""生成两个完全独立的纯静态图解页：docs/ios.html 与 docs/harmony.html。

- docs/ios.html 只讲 iPhone / iPad（零鸿蒙步骤、零设备切换器、零 JS）；
- docs/harmony.html 只讲华为 / 鸿蒙（零 iOS 步骤、零设备切换器、零 JS）；
- 原长篇参考文保留在静态页 docs/ios-detail.html 与 docs/harmony-detail.html。
"""
import html

_FONT = '"PingFang SC","HarmonyOS Sans SC","Hiragino Sans GB","Microsoft YaHei",system-ui,sans-serif'
_UID = [0]


def _uid(prefix="mk"):
    _UID[0] += 1
    return "%s%d" % (prefix, _UID[0])


def esc(s):
    return html.escape(str(s), quote=True)


def T(x, y, txt, size=22, fill="#FFFFFF", weight=600, anchor="start", opacity=1.0):
    return ('<text x="%s" y="%s" font-family="%s" font-size="%s" fill="%s" font-weight="%s" '
            'text-anchor="%s" opacity="%s">%s</text>' % (x, y, _FONT, size, fill, weight, anchor, opacity, esc(txt)))


def R(x, y, w, h, rx=10, fill="#1E2736", stroke="none", sw=0, opacity=1.0):
    return '<rect x="%s" y="%s" width="%s" height="%s" rx="%s" fill="%s" stroke="%s" stroke-width="%s" opacity="%s"/>' % (
        x, y, w, h, rx, fill, stroke, sw, opacity)


def C(cx, cy, r, fill="none", stroke="none", sw=0):
    return '<circle cx="%s" cy="%s" r="%s" fill="%s" stroke="%s" stroke-width="%s"/>' % (cx, cy, r, fill, stroke, sw)


def LINE(x1, y1, x2, y2, stroke="#4A9EFF", sw=3, dash="", marker_end=""):
    da = (' stroke-dasharray="%s"' % dash) if dash else ""
    me = (' marker-end="url(#%s)"' % marker_end) if marker_end else ""
    return '<line x1="%s" y1="%s" x2="%s" y2="%s" stroke="%s" stroke-width="%s" stroke-linecap="round"%s%s/>' % (
        x1, y1, x2, y2, stroke, sw, da, me)


def PATH(d, stroke="#FF6B4A", sw=5, fill="none", marker_end="", dash=""):
    me = (' marker-end="url(#%s)"' % marker_end) if marker_end else ""
    da = (' stroke-dasharray="%s"' % dash) if dash else ""
    return '<path d="%s" stroke="%s" stroke-width="%s" fill="%s" stroke-linecap="round" stroke-linejoin="round"%s%s/>' % (
        d, stroke, sw, fill, da, me)


class SvgBuilder:
    def __init__(self, w, h, label):
        self.w = w
        self.h = h
        self.label = label
        self.mid = _uid("ar")
        self.parts = []

    def add(self, s):
        self.parts.append(s)

    def text(self, x, y, txt, size=22, fill="#fff", weight=600, anchor="start", opacity=1.0):
        self.parts.append(T(x, y, txt, size, fill, weight, anchor, opacity))

    def rect(self, x, y, w, h, rx=10, fill="#1E2736", stroke="none", sw=0):
        self.parts.append(R(x, y, w, h, rx, fill, stroke, sw))

    def circle(self, cx, cy, r, fill="none", stroke="none", sw=0):
        self.parts.append(C(cx, cy, r, fill, stroke, sw))

    def line(self, x1, y1, x2, y2, stroke="#4A9EFF", sw=3, dash="", arrow=False):
        self.parts.append(LINE(x1, y1, x2, y2, stroke, sw, dash, self.mid if arrow else ""))

    def arrow(self, d, color="#FF6B4A", sw=5, dash=""):
        self.parts.append(PATH(d, color, sw, "none", self.mid, dash))

    def ring(self, x, y, w, h, label=None, lx=None, ly=None, rx=12):
        """红笔标注框 + 可选小标签。"""
        self.rect(x, y, w, h, rx, "rgba(255,112,67,0.10)", "#FF6B4A", 4)
        if label:
            tx = x if lx is None else lx
            ty = (y - 10) if ly is None else ly
            tw = max(120, len(label) * 21 + 24)
            self.rect(tx, ty - 27, tw, 36, 18, "#FF6B4A", "none", 0)
            self.text(tx + 12, ty - 1, label, 20, "#FFFFFF", 700)

    def badge(self, n, cx, cy):
        self.circle(cx, cy, 21, "#FF6B4A", "#FFFFFF", 3)
        self.text(cx, cy + 8, str(n), 23, "#FFFFFF", 800, "middle")

    def render(self):
        defs = ('<defs><marker id="%s" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" '
                'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#FF6B4A"/></marker></defs>' % self.mid)
        return ('<svg class="illus-svg" viewBox="0 0 %d %d" role="img" aria-label="%s" xmlns="http://www.w3.org/2000/svg">'
                '%s%s</svg>' % (self.w, self.h, esc(self.label), defs, "".join(self.parts)))


def panel_mini(sb, x, y, w, h, title=True):
    """画一个迷你 Kriboard 面板缩略外观。"""
    sb.rect(x, y, w, h, 14, "#141C28", "#3B4E6B", 2)
    if title:
        sb.circle(x + 22, y + 22, 6, "#4CD98A")
        sb.text(x + 36, y + 29, "已连接", 17, "#9CE6B8", 600)
    # H/S/V 三条彩条
    sb.rect(x + 64, y + 44, w - 120, 18, 4, "#F43B3B")
    sb.rect(x + 64, y + 66, w - 120, 16, 4, "#43D97A")
    sb.rect(x + 64, y + 86, w - 120, 16, 4, "#3D9BFF")
    # 色环
    cx, cy, r = x + 64 + (w - 120) * 0.42, y + 112 + (h - 120) * 0.35, min((w - 120) * 0.26, (h - 120) * 0.34)
    sb.circle(cx, cy, r, "none", "#FF4B6B", 11)
    sb.circle(cx, cy, max(8, r - 12), "#E8954B")
    # 左轨 S/O
    sb.rect(x + 18, y + 52, 26, h - 70, 8, "#243145")
    # 右侧色带
    cols = ["#FF6B4A", "#4CD98A", "#4A9EFF", "#F5C542", "#B57BFF", "#FFFFFF"]
    for i, c in enumerate(cols):
        sb.rect(x + w - 34, y + 46 + i * 24, 20, 19, 4, c)


def svg_overview():
    sb = SvgBuilder(620, 336, "电脑负责画画，手机或平板负责调色选工具的连接关系图")
    # 电脑显示器
    sb.rect(20, 30, 246, 174, 12, "#1B2534", "#556B8D", 3)
    sb.rect(32, 44, 222, 138, 6, "#2B3B4F")
    sb.circle(128, 106, 40, "#F3A65A")
    sb.circle(114, 96, 8, "#223047")
    sb.circle(142, 96, 8, "#223047")
    sb.add(PATH("M112,122 Q128,134 144,122", "#223047", 4))
    sb.rect(212, 54, 40, 110, 6, "#1A2332")
    sb.circle(232, 76, 10, "#FF6B6B")
    sb.circle(232, 104, 10, "#4CD98A")
    sb.circle(232, 132, 10, "#4A9EFF")
    sb.rect(120, 204, 46, 20, 4, "#44546E")
    sb.rect(80, 224, 126, 8, 4, "#44546E")

    # Wi-Fi 中间
    sb.add(PATH("M286,70 Q310,48 334,70", "#4CD98A", 5))
    sb.add(PATH("M276,54 Q310,22 344,54", "#4CD98A", 5))
    sb.circle(310, 84, 6, "#4CD98A")
    sb.line(272, 110, 348, 110, "#FF6B4A", 4, "", True)
    sb.line(348, 128, 272, 128, "#FF6B4A", 4, "", True)
    sb.text(310, 176, "同一Wi-Fi", 18, "#7CC2FF", 700, "middle")
    sb.text(310, 202, "不花流量", 16, "#9FB3CE", 500, "middle")

    # 平板/手机
    sb.rect(368, 30, 232, 210, 20, "#101722", "#7E90AA", 4)
    panel_mini(sb, 380, 42, 208, 186, True)

    sb.text(143, 282, "电脑：画在这里画", 23, "#FFFFFF", 700, "middle")
    sb.text(143, 310, "Krita + Kriboard 插件", 18, "#9FB3CE", 500, "middle")
    sb.text(484, 282, "手机/平板：调色遥控台", 22, "#FFFFFF", 700, "middle")
    sb.text(484, 310, "调色、改大小、管图层", 18, "#9FB3CE", 500, "middle")
    return sb.render()


def svg_import_menu():
    sb = SvgBuilder(620, 364, "Krita 工具菜单脚本里从文件导入 Python 插件步骤图")
    sb.rect(20, 20, 580, 46, 8, "#222B39", "#38465E", 2)
    x = 42
    for m in ["文件", "编辑", "图像", "图层"]:
        sb.text(x, 51, m, 22, "#B8C6DC", 500)
        x += 80
    sb.rect(x - 12, 25, 70, 36, 6, "#3A2C26")
    sb.text(x, 51, "工具", 23, "#FFB097", 700)
    sb.ring(x - 14, 23, 74, 40)
    x += 92
    for m in ["设置", "帮助"]:
        sb.text(x, 51, m, 22, "#B8C6DC", 500)
        x += 80

    # 工具下拉菜单
    sb.rect(24, 74, 172, 212, 8, "#1D2533", "#4A5B76", 2)
    items = ["新建 / 撤销等", "脚本", "选项…"]
    for i, it in enumerate(items):
        yy = 82 + i * 44
        if i == 1:
            sb.rect(30, yy, 160, 40, 6, "#2D4D73")
            sb.text(44, yy + 28, "脚本", 22, "#FFFFFF", 700)
            sb.text(176, yy + 28, "▶", 20, "#FFFFFF", 700, "end")
        else:
            sb.text(44, yy + 28, it, 18, "#8E9EB8", 500)

    # 脚本二级菜单
    sb.rect(198, 104, 304, 180, 10, "#232E3F", "#6C85AD", 2)
    sb.text(216, 140, "运行脚本…", 20, "#A9B8D0", 500)
    sb.text(216, 188, "从文件导入 Python 插件…", 21, "#FFFFFF", 700)
    sb.text(216, 236, "管理脚本…", 20, "#A9B8D0", 500)
    sb.line(204, 160, 496, 160, "#344259", 1.5)
    sb.ring(204, 156, 292, 46)

    # badge + label 在右方留白，互不遮挡
    sb.badge(1, 540, 148)
    sb.line(526, 164, 504, 174, "#FF6B4A", 4, "", True)

    sb.rect(24, 306, 572, 44, 10, "#182C26", "#2C5C46", 1.5)
    sb.text(310, 335, "下载到的 .zip 压缩包不用解压！直接选它导入就行", 21, "#7BE7B2", 600, "middle")
    return sb.render()


def svg_enable_plugin():
    sb = SvgBuilder(620, 374, "配置 Krita Python 插件管理器勾选 Kriboard in PC 并重启示意图")
    sb.rect(28, 22, 564, 250, 12, "#202A38", "#586C8C", 2.5)
    sb.rect(28, 22, 564, 40, 12, "#2C384B")
    sb.rect(28, 44, 564, 18, 0, "#2C384B")
    sb.text(46, 50, "配置 Krita · Python 插件管理器", 21, "#E4EDFA", 600)
    sb.text(560, 50, "×", 24, "#B8C6DC", 600, "end")

    sb.text(50, 90, "可用插件列表（勾选要启用的插件）", 19, "#A9B8D0", 500)
    sb.rect(46, 102, 528, 44, 6, "#283446")
    sb.text(96, 132, "其它插件（不用管）", 20, "#7F8FA8", 400)
    sb.rect(62, 114, 20, 20, 4, "none", "#6C7E99", 2)

    # Kriboard in PC row highlighted
    sb.rect(46, 154, 528, 50, 8, "#263B59")
    sb.rect(62, 167, 24, 24, 5, "#4A9EFF", "#8CC5FF", 2)
    sb.text(74, 187, "✓", 22, "#FFFFFF", 800, "middle")
    sb.text(98, 188, "Kriboard in PC", 25, "#FFFFFF", 700)
    sb.ring(50, 150, 520, 58)
    sb.badge(1, 582, 152)

    # bottom buttons（标签放在按钮左侧，不压上面卡片）
    sb.rect(430, 222, 128, 38, 8, "#2F7BFF")
    sb.text(494, 249, "确定", 22, "#FFFFFF", 700, "middle")
    sb.ring(426, 218, 136, 46)
    sb.text(412, 249, "② 点「确定」", 20, "#FF8F73", 700, "end")

    # big warning card
    sb.rect(24, 294, 572, 68, 12, "#2E2415", "#E8A93E", 2)
    sb.text(44, 324, "③ 装完必须把 Krita 整个关掉再重新打开！", 23, "#FFD166", 800)
    sb.text(44, 350, "只关掉一张画布不算关闭程序；关掉重开插件才会启动", 19, "#F6E3C2", 500)
    return sb.render()


def svg_address_panel():
    """1:1 按 panel.py AddressPanel 画。"""
    sb = SvgBuilder(620, 408, "工具脚本菜单打开 Kriboard 网页端地址弹窗的真实界面示意")
    sb.rect(40, 22, 540, 316, 12, "#222B39", "#6A809F", 2.5)
    sb.rect(40, 22, 540, 42, 12, "#2E3A4C")
    sb.rect(40, 46, 540, 18, 0, "#2E3A4C")
    sb.text(58, 52, "Kriboard · 网页端地址", 21, "#DCE7F7", 600)
    sb.text(558, 52, "×", 24, "#B8C6DC", 500, "end")

    sb.text(66, 100, "用手机接管这个 Krita 面板", 26, "#FFFFFF", 700)
    sb.text(66, 132, "两个设备连同一个 Wi-Fi", 19, "#B8C6DC", 400)

    # tag above right of URL box（副标题在左，标签在右，互不重叠）
    sb.rect(424, 108, 140, 34, 17, "#FF6B4A")
    sb.text(494, 132, "就抄这一串", 20, "#FFFFFF", 700, "middle")
    sb.line(494, 142, 494, 156, "#FF6B4A", 4, "", True)

    # URL box
    sb.rect(66, 160, 488, 64, 10, "#1A2230", "#FF6B4A", 4)
    sb.text(310, 205, "192.168.1.23:8765", 40, "#FFFFFF", 800, "middle")

    # three real buttons
    sb.rect(66, 244, 116, 40, 8, "#3A475C")
    sb.text(124, 271, "复制地址", 19, "#E5EEFB", 500, "middle")
    sb.rect(194, 244, 148, 40, 8, "#3A475C")
    sb.text(268, 271, "在电脑上打开", 19, "#E5EEFB", 500, "middle")
    sb.rect(354, 244, 90, 40, 8, "#3A475C")
    sb.text(399, 271, "收起", 19, "#E5EEFB", 500, "middle")

    # extra helpful note inside popup bottom space (clean)
    sb.text(66, 318, "上面显示的若是 8766 等别的端口，照抄窗口里的就行", 18, "#8CC5FF", 500)

    # menu path bar below popup（独立一行不压窗口边框）
    sb.rect(24, 354, 572, 42, 9, "#17293E", "#2C4F7A", 1.5)
    sb.text(310, 382, "菜单路径：工具 → 脚本 → Kriboard 网页端地址", 20, "#8CCBFF", 700, "middle")
    return sb.render()


def svg_wifi():
    sb = SvgBuilder(620, 290, "手机或平板和电脑连接同一个家庭 Wi-Fi 示意图")
    # router
    sb.rect(254, 96, 112, 46, 10, "#2B3A50", "#7A93B8", 2)
    sb.circle(280, 119, 5, "#4CD98A")
    sb.circle(300, 119, 5, "#4CD98A")
    sb.line(278, 96, 270, 66, "#7A93B8", 4)
    sb.line(342, 96, 350, 66, "#7A93B8", 4)
    sb.add(PATH("M276,52 Q310,24 344,52", "#4CD98A", 5))
    sb.add(PATH("M286,64 Q310,44 334,64", "#4CD98A", 5))
    sb.text(310, 168, "家里的同一个 Wi-Fi", 21, "#7BE7B2", 700, "middle")

    # PC left
    sb.rect(32, 52, 130, 92, 10, "#1D2838", "#5D7497", 2.5)
    sb.rect(42, 62, 110, 66, 5, "#2C3F5A")
    sb.text(97, 104, "电脑", 24, "#FFFFFF", 700, "middle")
    sb.text(97, 170, "连这个 Wi-Fi", 19, "#9FB3CE", 500, "middle")
    sb.line(162, 112, 252, 118, "#4CD98A", 4, "6 5")
    sb.text(208, 98, "✓", 28, "#4CD98A", 800, "middle")

    # Mobile right
    sb.rect(458, 36, 82, 124, 14, "#15202E", "#7E90AA", 3)
    sb.rect(466, 50, 66, 92, 6, "#1E3550")
    sb.text(499, 104, "平板", 20, "#FFFFFF", 700, "middle")
    sb.line(368, 118, 458, 108, "#4CD98A", 4, "6 5")
    sb.text(410, 98, "✓", 28, "#4CD98A", 800, "middle")
    sb.text(499, 190, "也连同一个 Wi-Fi", 19, "#9FB3CE", 500, "middle")

    # Bad examples bottom
    sb.rect(24, 206, 572, 72, 10, "#261A20", "#7D3848", 1.5)
    sb.text(42, 236, "✗ 不要输 127.0.0.1（那指的是手机自己，永远打不开）", 20, "#FF9B9B", 600)
    sb.text(42, 264, "✗ 手机别开着 5G 流量硬连；宿舍 / 酒店别开「访客网络」", 20, "#FFC4C4", 500)
    return sb.render()


def svg_ios_safari():
    sb = SvgBuilder(620, 468, "iPhone 与 iPad 用 Safari 输入电脑地址后看到已连接的示意图")
    sb.rect(96, 12, 428, 446, 30, "#0B0F17", "#8B9BB4", 4)
    sb.rect(112, 28, 396, 416, 20, "#131B27")

    # Safari address bar
    sb.rect(128, 46, 364, 48, 24, "#273244", "#FF6B4A", 3.5)
    sb.text(310, 78, "192.168.1.23:8765", 25, "#FFFFFF", 700, "middle")
    sb.badge(1, 528, 70)
    sb.text(310, 124, "① 点上面地址栏，敲入这串数字", 20, "#FFB4A0", 700, "middle")

    # mini panel showing connected green text（去掉多余装饰小胶囊，文字完整显示）
    sb.rect(126, 140, 368, 136, 12, "#192534", "#33496B", 2)
    sb.circle(154, 170, 8, "#4CD98A")
    sb.text(172, 179, "已连接 · 6ms", 25, "#7BF2A6", 700)
    sb.rect(136, 196, 330, 18, 5, "#E85D4A")
    sb.circle(186, 244, 18, "#E88A4A")
    sb.circle(236, 244, 18, "#3D9BFF")
    sb.circle(286, 244, 18, "#4CD98A")
    sb.ring(130, 148, 232, 46)
    sb.text(310, 300, "看到这行绿色「已连接」就成功了！", 22, "#7BF2A6", 700, "middle")

    # keyboard simplified（下方留出说明行空间，不压按键）
    sb.rect(126, 316, 368, 84, 10, "#232D3D")
    for r in range(2):
        for c in range(6):
            kx = 138 + c * 42
            ky = 324 + r * 30
            sb.rect(kx, ky, 34, 24, 4, "#3B4960")
    sb.rect(396, 344, 88, 40, 8, "#2F7BFF")
    sb.text(440, 371, "前往", 21, "#FFFFFF", 700, "middle")
    sb.ring(392, 340, 96, 48)
    sb.text(310, 434, "② 输完点右下角蓝色「前往」打开面板", 21, "#FFB4A0", 700, "middle")
    return sb.render()


def svg_ios_share():
    sb = SvgBuilder(620, 480, "Safari 分享按钮位置与添加到主屏幕菜单项示意图")
    # phone screen showing bottom toolbar
    sb.rect(20, 20, 240, 232, 24, "#101722", "#7E90AA", 3)
    panel_mini(sb, 30, 30, 220, 164, False)
    sb.rect(30, 200, 220, 40, 8, "#222E40")
    sb.text(58, 228, "‹", 28, "#8FB4E8", 700, "middle")
    sb.text(100, 228, "›", 28, "#8FB4E8", 700, "middle")
    sx, sy = 146, 222
    sb.rect(sx - 12, sy - 8, 24, 18, 4, "none", "#8FB4E8", 2)
    sb.add(PATH("M146,216 L146,202 M139,208 L146,201 L153,208", "#8FB4E8", 2.5))
    sb.text(236, 227, "⊞", 22, "#8FB4E8", 700, "middle")
    sb.circle(146, 217, 26, "none", "#FF6B4A", 4)

    # label pill top-right + clean arrow corridor between phone(ends 260) & cards(start 320)
    sb.rect(320, 14, 282, 44, 22, "#FF6B4A")
    sb.text(461, 43, "① 点 Safari 的「分享」", 22, "#FFFFFF", 700, "middle")
    sb.arrow("M326,58 Q286,110 168,204")

    # iPad position note right
    sb.rect(318, 72, 284, 84, 10, "#192436", "#2D4366", 1.5)
    sb.text(332, 98, "iPad 按钮在屏幕右上角", 20, "#FFD166", 700)
    sb.text(332, 124, "（地址栏右边方框箭头），", 17, "#D6E2F3", 500)
    sb.text(332, 146, "底部找不到就看右上角。", 17, "#D6E2F3", 500)

    # share icon legend card (上下两行，图标不挤文字)
    sb.rect(318, 170, 284, 80, 10, "#192436", "#2D4366", 1.5)
    sb.text(332, 196, "分享图标长这样：", 18, "#B8C6DC", 500)
    sb.rect(336, 206, 24, 20, 4, "none", "#8CCBFF", 2.5)
    sb.add(PATH("M348,214 L348,200 M341,207 L348,200 L355,207", "#8CCBFF", 3))
    sb.text(374, 225, "方框加一个向上箭头", 19, "#8CCBFF", 600)

    # share sheet bottom
    sb.rect(24, 284, 572, 182, 18, "#202B3B", "#5C7396", 2.5)
    sb.text(46, 318, "分享菜单（往下稍微滑一点）", 20, "#B8C6DC", 500)
    sb.rect(44, 330, 40, 40, 9, "#3A8EF6")
    sb.text(64, 357, "传", 20, "#FFFFFF", 600, "middle")
    sb.text(98, 358, "隔空投送 / 信息…", 21, "#C7D4E8", 500)

    sb.rect(44, 386, 40, 40, 9, "#FFFFFF")
    sb.rect(53, 395, 22, 22, 4, "none", "#222B38", 2)
    sb.add(PATH("M64,401 L64,412 M58.5,406.5 L69.5,406.5", "#222B38", 2.5))
    sb.text(98, 415, "添加到主屏幕", 25, "#FFFFFF", 700)
    sb.text(570, 415, "›", 24, "#B8C6DC", 600, "end")
    sb.ring(38, 380, 544, 52)
    sb.badge(2, 584, 380)
    return sb.render()


def svg_ios_add():
    sb = SvgBuilder(620, 330, "添加到主屏幕右上角点添加与桌面 Kriboard 图标启动图")
    # dialog card left
    sb.rect(24, 26, 332, 246, 20, "#222D3E", "#6B82A6", 2.5)
    sb.rect(24, 26, 332, 48, 20, "#2D3A4F")
    sb.rect(24, 50, 332, 24, 0, "#2D3A4F")
    sb.text(44, 58, "取消", 20, "#8CCBFF", 500)
    sb.text(190, 58, "添加到主屏幕", 21, "#FFFFFF", 700, "middle")
    sb.text(334, 58, "添加", 23, "#4DA3FF", 700, "end")
    sb.ring(284, 30, 64, 40)
    sb.badge(1, 356, 28)

    sb.rect(152, 90, 76, 76, 18, "#0F1B2D")
    sb.add(PATH("M174,138 Q190,110 206,138", "#4A9EFF", 5))
    sb.add(PATH("M174,148 Q190,120 206,148", "#2F6BFF", 4))
    sb.rect(48, 182, 284, 44, 9, "#161E2B", "#465B7C", 1.5)
    sb.text(190, 212, "Kriboard", 22, "#FFFFFF", 600, "middle")
    sb.text(190, 250, "名字保持默认 Kriboard 不用改", 18, "#B8C6DC", 500, "middle")

    # clean arrow in the gap (gap is 356..434 = 78px)
    sb.line(368, 150, 420, 150, "#FF6B4A", 6, "", True)

    # phone home screen right
    sb.rect(434, 26, 164, 246, 26, "#101826", "#7E90AA", 3)
    sb.rect(446, 42, 140, 214, 18, "#1B2B47")
    sb.rect(476, 68, 80, 80, 20, "#0D1A2E", "#4A9EFF", 2)
    sb.add(PATH("M494,116 Q516,84 538,116", "#4A9EFF", 6))
    sb.add(PATH("M494,128 Q516,96 538,128", "#2F6BFF", 5))
    sb.circle(516, 108, 48, "none", "#FF6B4A", 4)
    sb.text(516, 180, "Kriboard", 19, "#FFFFFF", 600, "middle")
    sb.text(516, 224, "以后点它启动", 18, "#FFD166", 600, "middle")

    sb.text(310, 310, "以后每次点桌面图标打开＝全屏无地址栏", 22, "#FFD166", 700, "middle")
    return sb.render()


def svg_hm_browser():
    sb = SvgBuilder(620, 412, "华为浏览器地址栏与面板右上角四角箭头全屏按钮示意图")
    sb.rect(66, 12, 488, 350, 26, "#101722", "#8B9BB4", 4)
    sb.rect(82, 28, 456, 318, 18, "#141D2A")

    sb.rect(98, 44, 424, 50, 25, "#253246", "#FF6B4A", 3.5)
    sb.text(310, 78, "192.168.1.23:8765", 26, "#FFFFFF", 700, "middle")

    sb.rect(94, 106, 432, 246, 14, "#1B2738")
    sb.circle(120, 136, 7, "#4CD98A")
    sb.text(134, 144, "已连接 · 5ms", 20, "#7BF2A6", 600)
    sb.rect(466, 112, 54, 48, 10, "#28384F")
    sb.add(PATH("M480,122 L473,122 L473,129 M504,122 L511,122 L511,129 M480,150 L473,150 L473,143 M504,150 L511,150 L511,143",
                "#FFFFFF", 3.5))
    sb.ring(458, 104, 70, 64)
    panel_mini(sb, 104, 168, 412, 168, False)

    sb.badge(1, 66, 69)
    sb.badge(2, 548, 104)
    sb.text(310, 398, "② 点右上角「四角箭头」立刻全屏", 24, "#7BE7B2", 700, "middle")
    return sb.render()


def svg_hm_safe():
    sb = SvgBuilder(620, 322, "华为浏览器安全浏览拦截提示里点继续访问的位置示意图")
    sb.rect(46, 18, 528, 294, 16, "#202A39", "#6C82A6", 2.5)
    sb.circle(310, 62, 26, "#2E2414", "#FFB84D", 3)
    sb.text(310, 73, "!", 30, "#FFB84D", 800, "middle")
    sb.text(310, 114, "安全浏览提示 / 非安全连接", 25, "#FFE2B0", 700, "middle")
    sb.text(310, 150, "这是浏览器把家里的局域网地址认错了，别慌", 19, "#C9D6EA", 500, "middle")

    # two separate buttons so 详情 never covered
    sb.rect(106, 178, 132, 48, 24, "#2B384C")
    sb.text(172, 210, "详情 ›", 21, "#B8C6DC", 500, "middle")

    sb.rect(262, 178, 256, 48, 24, "#2F7BFF")
    sb.text(390, 210, "继续访问", 23, "#FFFFFF", 700, "middle")
    sb.ring(256, 172, 268, 60)
    sb.badge(1, 526, 172)

    sb.text(310, 260, "点「继续访问」（有的叫「仍要打开」）就能进", 19, "#FFB4A0", 700, "middle")
    sb.text(310, 294, "前提：确认地址是你家电脑 192.168 开头那串；画不上公网", 17, "#9FB3CE", 500, "middle")
    return sb.render()


def svg_hm_desk():
    sb = SvgBuilder(620, 300, "华为浏览器菜单添加到桌面位置示意图")
    sb.rect(40, 18, 340, 222, 16, "#202B3B", "#5C7396", 2.5)
    sb.text(62, 52, "浏览器菜单", 19, "#B8C6DC", 500)
    items = [("书签 / 收藏", False), ("添加到桌面", True), ("分享网页", False)]
    for i, (t, on) in enumerate(items):
        yy = 64 + i * 54
        sb.rect(56, yy, 308, 44, 10, "#2B405E" if on else "#253040")
        sb.text(78, yy + 30, t, 22, "#FFFFFF" if on else "#C4D1E5", 700 if on else 500)
        if on:
            sb.text(352, yy + 30, "›", 22, "#8CCBFF", 600, "end")
            sb.ring(52, yy - 4, 316, 52)

    # short clean arrow in gap
    sb.line(384, 112, 414, 112, "#FF6B4A", 5, "", True)

    sb.rect(420, 18, 182, 222, 12, "#172536", "#2D4F7A", 1.5)
    sb.text(511, 56, "点完以后", 20, "#8CCBFF", 700, "middle")
    sb.rect(473, 76, 76, 76, 18, "#0F1B2D")
    sb.add(PATH("M489,124 Q511,94 533,124", "#4A9EFF", 5))
    sb.text(511, 176, "桌面就有", 18, "#E5EEFB", 600, "middle")
    sb.text(511, 204, "Kriboard 图标", 17, "#E5EEFB", 500, "middle")

    sb.rect(24, 256, 572, 34, 8, "#1A2738")
    sb.text(310, 279, "提示：部分机型菜单叫「添加至桌面」，意思一样", 18, "#B8C6DC", 500, "middle")
    return sb.render()


def svg_trouble4():
    sb = SvgBuilder(620, 330, "连不上时四个最常见原因自查示意图")
    # 2x2 cards
    cards = [
        (20, 16, "① 别输 127", "输入 127 只指手机自己", "✗ 127.0.0.1", "✓ 弹窗里那串 192…"),
        (316, 16, "② 同一个 Wi-Fi", "手机关掉流量开关试试", "手机开流量直连", "和电脑同一路由器 Wi-Fi"),
        (20, 172, "③ 防火墙要点允许", "弹窗点过取消会被拦住", "点了「取消」", "重启 Krita → 点「允许」"),
        (316, 172, "④ 让电脑自己先试", "最快分清是谁的问题", "手机端干着急", "点窗口「在电脑上打开」"),
    ]
    for x, y, title, sub, bad, good in cards:
        sb.rect(x, y, 284, 140, 12, "#1B2534", "#3B5072", 2)
        sb.text(x + 16, y + 32, title, 22, "#FFFFFF", 700)
        sb.text(x + 16, y + 58, sub, 17, "#A9B8D0", 500)
        sb.text(x + 16, y + 90, bad, 18, "#FF9494", 600)
        sb.text(x + 16, y + 120, good, 19, "#7BE7B2", 700)
    return sb.render()


CSS = r"""
:root{--sc-card:#141d2b;--sc-line:rgba(255,255,255,.1);--sc-blue:#4a9eff}
body{background:#0d131d}
.sp-wrap{max-width:880px;margin:0 auto;padding:0 16px 64px}
.sp-hero{padding:34px 18px 26px;text-align:center}
.sp-hero h1{font-size:clamp(26px,5.4vw,40px);line-height:1.28;margin:12px 0 12px;letter-spacing:-.5px}
.sp-hero .lead{font-size:17px;line-height:1.75;color:#c7d6ec;max-width:680px;margin:0 auto}
.sp-kicker{display:inline-block;padding:5px 14px;border-radius:99px;background:rgba(74,158,255,.14);border:1px solid rgba(74,158,255,.3);color:#8cc5ff;font-size:13px;font-weight:600}
.sp-bar{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin:20px 0 22px}
.sp-bar a{display:inline-block;padding:9px 14px;border-radius:99px;background:#172131;border:1px solid var(--sc-line);color:#c8d8ef;font-size:14px;text-decoration:none}
.sp-banner{display:flex;align-items:center;gap:12px;margin:34px 0 14px;padding:12px 16px;border-radius:14px;background:linear-gradient(90deg,#182d4a,#152032);border:1px solid rgba(74,158,255,.28);scroll-margin-top:16px}
.sp-banner .n{flex:0 0 auto;padding:4px 12px;border-radius:8px;background:#2f7bff;color:#fff;font-size:13px;font-weight:700}
.sp-banner h2{margin:0;font-size:20px;color:#fff}
.sp-card{margin:0 0 20px;padding:20px 18px 18px;border-radius:20px;background:var(--sc-card);border:1px solid var(--sc-line);scroll-margin-top:20px}
.sp-h{display:flex;align-items:center;gap:14px;margin-bottom:10px}
.sp-num{flex:0 0 auto;width:44px;height:44px;border-radius:50%;background:var(--sc-blue);color:#fff;font-size:23px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(74,158,255,.35)}
.sp-h h3{margin:0;font-size:21px;line-height:1.35;color:#fff}
.blist{list-style:none;padding:0;margin:8px 0 12px}
.blist li{position:relative;padding-left:24px;margin:9px 0;font-size:17px;line-height:1.7;color:#d6e2f3}
.blist li::before{content:"";position:absolute;left:4px;top:12px;width:8px;height:8px;border-radius:50%;background:var(--sc-blue)}
.blist li b{color:#fff}
.tap{display:inline-block;padding:1px 9px;margin:0 2px;border-radius:7px;background:#28364b;border:1px solid rgba(255,255,255,.24);color:#fff;font-weight:700;font-size:.92em;line-height:1.55;box-shadow:0 2px 0 rgba(0,0,0,.45);white-space:nowrap}
.url-code{display:inline-block;padding:3px 10px;border-radius:8px;background:#0d1828;border:1px solid rgba(74,158,255,.4);color:#8cc5ff;font-weight:700;font-size:17px;letter-spacing:.3px}
.fig-box{margin-top:12px;border-radius:16px;background:#0b111b;border:1px solid rgba(255,255,255,.09);overflow:hidden;padding:6px}
.illus-svg{display:block;width:100%;height:auto}
.fig-cap{font-size:13.5px;color:#9fb3ce;line-height:1.6;margin:10px 4px 0;text-align:center}
.note-card{margin:12px 0 0;padding:14px 16px;border-radius:14px;line-height:1.65;font-size:16px}
.note-card.gold{background:rgba(255,209,102,.09);border:1px solid rgba(255,209,102,.32);color:#ffe7b3}
.note-card.blue{background:rgba(74,158,255,.1);border:1px solid rgba(74,158,255,.28);color:#cde5ff}
.help-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}
.help-mini{background:#131c2a;border:1px solid var(--sc-line);border-radius:14px;padding:14px}
.help-mini h4{margin:0 0 6px;font-size:16px;color:#fff}
.help-mini p{margin:0;font-size:14.5px;color:#c7d6ec;line-height:1.65}
.sp-foot{margin-top:34px;padding:22px 18px;border-radius:18px;background:#121a27;border:1px solid var(--sc-line);text-align:center;font-size:14.5px;line-height:1.9;color:#b8c6dc}
.sp-foot a{color:#8cc5ff;text-decoration:none;font-weight:600}
@media(max-width:560px){
  .sp-card{padding:16px 14px 14px;border-radius:16px}
  .sp-h h3{font-size:19px}
  .blist li{font-size:16px}
  .help-grid{grid-template-columns:1fr}
}
"""


def _nav(active):
    a_ios = ' class="on"' if active == "ios" else ""
    a_hm = ' class="on"' if active == "harmony" else ""
    return (
        '<nav><div class="navin">'
        '<a href="index.html" style="display:flex;align-items:center;gap:10px;text-decoration:none;color:inherit">'
        '<img class="navlogo" src="assets/icon.jpg" alt="Kriboard"><span class="navname">Kriboard</span></a>'
        '<div class="navlinks">'
        '<a href="index.html">首页</a>'
        '<a href="ios.html"' + a_ios + '>iOS 图解教程</a>'
        '<a href="harmony.html"' + a_hm + '>鸿蒙图解教程</a>'
        '<a href="manual.html">使用手册</a>'
        '<a href="developer.html">开发文档</a>'
        '<a href="changelog.html">更新记录</a>'
        '</div></div></nav>'
    )


def _pc_steps(pic_import, pic_enable, pic_addr, pic_wifi):
    return """
  <div class="sp-banner" id="step-pc"><span class="n">第一部分</span><h2>先在电脑上准备（4 小步）</h2></div>

  <section class="sp-card">
    <div class="sp-h"><div class="sp-num">1</div><h3>下载电脑插件，不用解压直接放进 Krita</h3></div>
    <ul class="blist">
      <li>在 <a href="index.html" style="color:#8cc5ff;font-weight:700">官网首页</a> 点蓝色按钮<span class="tap">下载 Krita 插件</span>，会下载到一个 <b>.zip</b> 压缩包。</li>
      <li>打开电脑的 Krita，点最上面菜单<span class="tap">工具</span> → <span class="tap">脚本</span> → <span class="tap">从文件导入 Python 插件…</span>，选中刚下载的那个 zip 文件。</li>
    </ul>
    <div class="fig-box">__PIC_IMPORT__</div>
  </section>

  <section class="sp-card">
    <div class="sp-h"><div class="sp-num">2</div><h3>打勾「Kriboard in PC」，然后把 Krita 关掉重开</h3></div>
    <ul class="blist">
      <li>点 Krita 顶部菜单<span class="tap">设置</span> → <span class="tap">配置 Krita…</span>，左边列表拉到下面找到<span class="tap">Python 插件管理器</span>。</li>
      <li>在列表里找到 <b>Kriboard in PC</b>，<b>把它左边的小方框打勾</b>，点右下角<span class="tap">确定</span>。</li>
      <li><b>最关键的一步：把 Krita 整个程序关掉，再双击图标重新打开。</b>只点叉关掉一张画布不算关，插件要重启 Krita 才会醒。</li>
    </ul>
    <div class="fig-box">__PIC_ENABLE__</div>
  </section>

  <section class="sp-card">
    <div class="sp-h"><div class="sp-num">3</div><h3>打开地址小窗口，抄下里面那串数字</h3></div>
    <ul class="blist">
      <li>Krita 重启好后，再点菜单<span class="tap">工具</span> → <span class="tap">脚本</span> → <span class="tap">Kriboard 网页端地址</span>，会弹出下图这个叫「Kriboard · 网页端地址」的小窗口。</li>
      <li>把窗口中间灰框里那串数字（长得像 <span class="url-code">192.168.1.23:8765</span>）抄在手机备忘录或纸上。</li>
      <li><b>http:// 不用打</b>；最后那个数字如果是 8766 而不是 8765，<b>以你窗口里显示的数字为准</b>，原样抄。</li>
    </ul>
    <div class="fig-box">__PIC_ADDR__</div>
  </section>

  <section class="sp-card">
    <div class="sp-h"><div class="sp-num">4</div><h3>手机和电脑连「同一个 Wi-Fi」</h3></div>
    <ul class="blist">
      <li>看看你的设备，Wi-Fi 名字要和这台电脑连的是<b>同一个家里的 Wi-Fi</b>。一个路由器的 2.4G 和 5G 信号混着连也没关系。</li>
      <li>如果电脑弹出蓝框问「是否允许 Python / Krita 访问网络」，点<span class="tap">允许访问</span>。不小心点了取消也没关系，重开一次 Krita 再点允许。</li>
    </ul>
    <div class="fig-box">__PIC_WIFI__</div>
    <p class="fig-cap">电脑部分到这儿就全部做完了！<b>这个小窗口放一边就行</b>，不用关。</p>
  </section>
""".replace("__PIC_IMPORT__", pic_import).replace("__PIC_ENABLE__", pic_enable) \
  .replace("__PIC_ADDR__", pic_addr).replace("__PIC_WIFI__", pic_wifi)


def _after_and_trouble(pic_trouble, app_name):
    after = """
  <div class="sp-banner" id="step-first"><span class="n">第三部分</span><h2>连上以后怎么用（最简单的 3 个动作）</h2></div>

  <section class="sp-card">
    <ul class="blist">
      <li><b>第一次进来会问「先选一种握法」</b>：手机就点<span class="tap">手机</span>，平板就点<span class="tap">平板</span>；然后横着拿选<span class="tap">横屏</span>、竖着拿选<span class="tap">竖屏</span>。选错也没事，点右上角<span class="tap">⚙</span> → <b>设备布局</b> 随时换，每种方向各存一套。</li>
      <li><b>最常用的操作就一句话</b>：手指在色环或颜色格上点一下，电脑上的前景色就变；拧旋钮或推滑块调笔刷大小，右边就能切图层。<b>画本身还是在电脑屏幕上画</b>。</li>
      <li><b>想把面板排成自己喜欢的样子</b>：点右上角<span class="tap">编辑</span>，拖动模块挪位置、拖右下角蓝色手柄改大小、从下面托盘加新模块；改完再点一次右上角<span class="tap">完成</span>。</li>
    </ul>
    <div class="note-card blue">
      "<b>新套件一键铺好：</b>现在官网下载的正式版就是 <code>0.1.1-fresh-1231</code>（鲜行版系列），已经自带<strong>五合一</strong>、<strong>工具箱+选项</strong>两大套件！想快速体验：点右上角<span class=\"tap\">⚙</span> → <b>模块组预设</b> → 找到<b>「开发者推荐-套件面板」</b>，点<span class=\"tap\">应用</span>只铺当前方向，或点<span class=\"tap\">四态全设</span>一次把竖屏横屏都排好。"
    </div>
  </section>

  <div class="sp-banner" id="step-trouble"><span class="n">第四部分</span><h2>如果打不开？只看这 4 条，按顺序试</h2></div>

  <section class="sp-card">
    <div class="fig-box" style="margin-top:0">__PIC_TROUBLE__</div>
    <div class="help-grid">
      <div class="help-mini"><h4>1. 检查开头是不是 192.168</h4><p>如果输入的是 <b>127.0.0.1</b> 永远打不开——那串数字只代表这台设备自己。回去看电脑弹窗里 <b>192.168</b> 开头的那串，连最后 <b>:数字</b> 一起输全。</p></div>
      <div class="help-mini"><h4>2. 关掉「蜂窝数据 / 流量」试下</h4><p>有的手机 Wi-Fi 弱会偷偷切流量。下拉控制中心把<b>流量（蜂窝数据）关掉</b>，确认 Wi-Fi 图标亮着，再刷新一次页面。</p></div>
      <div class="help-mini"><h4>3. 别从微信里点开链接</h4><p>微信内置浏览器常把家里局域网地址拦死。退回桌面，用 <b>__APP__</b> 手动把那串数字敲进地址栏。</p></div>
      <div class="help-mini"><h4>4. 让电脑自己先开一次（最灵）</h4><p>在电脑那个「Kriboard · 网页端地址」小窗口里点<span class="tap">在电脑上打开</span>：<b>电脑自己能打开</b> → 多半是 Wi-Fi 不一样或防火墙没点允许；<b>电脑自己也打不开</b> → 回第 2 步确认插件打勾、Krita 彻底重开过。</p></div>
    </div>
  </section>
""".replace("__PIC_TROUBLE__", pic_trouble).replace("__APP__", app_name)
    return after


def _shell(title, desc, nav_active, hero_html, body_html, foot_html):
    return """<!DOCTYPE html>
<html lang="zh-CN" data-lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>__TITLE__</title>
<meta name="description" content="__DESC__">
<link rel="icon" href="assets/icon.jpg">
<link rel="stylesheet" href="assets/site.css">
<style>__CSS__</style>
</head>
<body>
__NAV__
<header class="sp-hero">
  <div class="sp-wrap" style="padding-bottom:0">__HERO__</div>
</header>
<main class="sp-wrap">
__BODY__
  __FOOT__
</main>
</body>
</html>
""".replace("__TITLE__", title).replace("__DESC__", desc).replace("__CSS__", CSS) \
  .replace("__NAV__", _nav(nav_active)).replace("__HERO__", hero_html) \
  .replace("__BODY__", body_html).replace("__FOOT__", foot_html)


def build_ios_page_html():
    """docs/ios.html —— 纯 iPhone / iPad 零基础图解页（独立页面，不含任何鸿蒙步骤与切换器）。"""
    pic_overview = svg_overview()
    pic_import = svg_import_menu()
    pic_enable = svg_enable_plugin()
    pic_addr = svg_address_panel()
    pic_wifi = svg_wifi()
    pic_ios_safari = svg_ios_safari()
    pic_ios_share = svg_ios_share()
    pic_ios_add = svg_ios_add()
    pic_trouble = svg_trouble4()

    hero = (
        '<span class="sp-kicker">仅适用于 iPhone / iPad · 用自带 Safari</span>'
        '<h1>iPhone / iPad 看图上手</h1>'
        '<p class="lead">不用装 App、不用越狱。在电脑上勾好插件开关，用 Safari 输一次地址、放到桌面，你的 iPhone / iPad 就是电脑 Krita 的全屏调色盘。</p>'
        '<div class="sp-bar">'
        '<a href="#step-pc">① 电脑上准备</a><a href="#step-ios">② iPhone/iPad 怎么弄</a>'
        '<a href="#step-first">③ 进去怎么用</a><a href="#step-trouble">④ 连不上看这 4 条</a>'
        '</div>'
        '<div class="fig-box">' + pic_overview + '</div>'
        '<p class="fig-cap">一句话记住：靠<b>家里同一个 Wi-Fi</b> 连着电脑。画和笔刷都在电脑里，不上传任何网站。</p>'
    )
    ios_steps = (
        '<div class="sp-banner" id="step-ios"><span class="n">第二部分</span><h2>在你的 iPhone / iPad 上操作</h2></div>'
        """
  <section class="sp-card" id="sec-ios">
    <div class="sp-h"><div class="sp-num">5</div><h3>用蓝色指南针 Safari，输入那串数字</h3></div>
    <ul class="blist">
      <li>打开<b>系统自带的 Safari</b>（蓝底白色指南针图标）。<b>别从微信聊天里点开</b>，微信里的浏览器打不开这种家里地址。</li>
      <li>点最上面的地址栏，把第 3 步抄下的那串（例如 <span class="url-code">192.168.1.23:8765</span>）输进去，点右下角<span class="tap">前往</span>。<b>只输数字、点和冒号</b>，后面别加汉字。</li>
      <li>看到左上角出现<span class="tap">● 已连接</span>绿字就成功了！先随便用手指点一下面板上的按钮（苹果规定网页要先摸一下屏幕才出声）。</li>
    </ul>
    <div class="fig-box">__SAFARI__</div>
  </section>

  <section class="sp-card">
    <div class="sp-h"><div class="sp-num">6</div><h3>点「分享」，往下滑找「添加到主屏幕」</h3></div>
    <ul class="blist">
      <li>点 Safari 工具栏上的<span class="tap">分享</span>（就是<b>一个方框加一个向上箭头</b>）。iPhone 它在屏幕<b>最底下</b>；iPad 多数在屏幕<b>最右上角</b>地址栏旁边。</li>
      <li>在弹出来的菜单里用手指往下滑一点，找到<b>「添加到主屏幕」</b>（有的系统写「添加至主屏幕」），点这一行。</li>
    </ul>
    <div class="fig-box">__SHARE__</div>
    <div class="note-card gold"><b>为什么要多这一步？</b>是<b>苹果的规定</b>：iPhone / iPad 不允许网页直接把浏览器地址栏变没（换 Chrome 也一样）。从桌面图标打开就能全屏——就这一次麻烦，以后天天省事。</div>
  </section>

  <section class="sp-card">
    <div class="sp-h"><div class="sp-num">7</div><h3>点右上角「添加」，以后从桌面图标进</h3></div>
    <ul class="blist">
      <li>弹出来的窗口里名字保持 <b>Kriboard</b> 不用改，直接点右上角蓝色的<span class="tap">添加</span>。</li>
      <li>回到桌面，找到深色 <b>Kriboard</b> 图标。<b>以后每次画画都点这个图标打开</b>：没有浏览器地址栏，跟装了个 App 一样。</li>
      <li>不小心从 Safari 里打开了带地址栏的版本也没关系，退回桌面点图标进就行。</li>
    </ul>
    <div class="fig-box">__ADD__</div>
  </section>
""".replace("__SAFARI__", pic_ios_safari).replace("__SHARE__", pic_ios_share).replace("__ADD__", pic_ios_add)
    )
    foot = (
        '<div>想看系统版本要求、iPad 台前调度或更多排查细节？<a href="ios-detail.html">iOS 进阶参考说明</a></div>'
        '<div><a href="manual.html">完整用户手册</a> · <a href="index.html">返回官网首页</a></div>'
        '<div style="color:#7f8fa8">用的是华为 / 鸿蒙手机或平板？<a href="harmony.html">去鸿蒙专用图解教程 →</a></div>'
    )
    body = _pc_steps(pic_import, pic_enable, pic_addr, pic_wifi) + ios_steps + _after_and_trouble(pic_trouble, "Safari")
    return _shell(
        "iPhone / iPad 零基础图解上手 · Kriboard",
        "给 iPhone / iPad 画画人看的纯图快上手教程：不用装 App，Safari 输地址、添加到主屏幕全屏，跟着 9 张红圈标注图一步步点就行。",
        "ios", hero, body, foot,
    )


def build_harmony_page_html():
    """docs/harmony.html —— 纯鸿蒙零基础图解页（独立页面，不含任何 iOS 步骤与切换器）。"""
    pic_overview = svg_overview()
    pic_import = svg_import_menu()
    pic_enable = svg_enable_plugin()
    pic_addr = svg_address_panel()
    pic_wifi = svg_wifi()
    pic_hm_browser = svg_hm_browser()
    pic_hm_safe = svg_hm_safe()
    pic_hm_desk = svg_hm_desk()
    pic_trouble = svg_trouble4()

    hero = (
        '<span class="sp-kicker">华为 / 鸿蒙专用 · 用自带华为浏览器</span>'
        '<h1>华为 / 鸿蒙看图上手</h1>'
        '<p class="lead">不用装 APK、不用开卓易通。在电脑上勾好插件开关，用自带的华为浏览器输一次地址，点一下就能全屏当调色盘用。</p>'
        '<div class="sp-bar">'
        '<a href="#step-pc">① 电脑上准备</a><a href="#step-hm">② 华为/鸿蒙怎么弄</a>'
        '<a href="#step-first">③ 进去怎么用</a><a href="#step-trouble">④ 连不上看这 4 条</a>'
        '</div>'
        '<div class="fig-box">' + pic_overview + '</div>'
        '<p class="fig-cap">一句话记住：靠<b>家里同一个 Wi-Fi</b> 连着电脑。画和笔刷都在电脑里，不上传任何网站。</p>'
    )
    hm_steps = (
        '<div class="sp-banner" id="step-hm"><span class="n">第二部分</span><h2>在你的华为 / 鸿蒙设备上操作</h2></div>'
        """
  <section class="sp-card" id="sec-hm">
    <div class="sp-h"><div class="sp-num">5</div><h3>用自带的「华为浏览器」输入那串数字</h3></div>
    <ul class="blist">
      <li>打开华为自带的<b>「华为浏览器」</b>（地球图标那个）。<b>不要用微信/QQ 里直接打开链接</b>，它们会拦家里局域网的地址。</li>
      <li>点地址栏输入你抄的那串（例如 <span class="url-code">192.168.1.23:8765</span>）后点前往。看到左上角绿字<b>「已连接」</b>，点面板右上角那个<b>四个小箭头朝外的图标</b>（四角箭头全屏按钮），画面立刻满屏，没有地址栏！</li>
      <li><b>纯血鸿蒙 NEXT 也一样：不用去找 APK 安装包，也不用装「卓易通」。</b>自带浏览器开网页最快最顺、还不发热（隔一层卓易通跑安卓包反而容易卡、声音慢半拍）。</li>
    </ul>
    <div class="fig-box">__BROWSER__</div>
  </section>

  <section class="sp-card">
    <div class="sp-h"><div class="sp-num">6</div><h3>如果弹出「安全浏览风险」拦截，别怕</h3></div>
    <ul class="blist">
      <li>有的华为浏览器自带「云安全检测」，会把自家电脑的 <span class="url-code">192.168…</span> 网址当成陌生网址提示风险。<b>这不是病毒，你的画也没有传出去</b>——它只是认生。</li>
      <li>确认地址是你家电脑弹窗里那串 <b>192.168 开头</b>的，点页面上的<span class="tap">继续访问</span>（有的藏在<span class="tap">详情</span>里面，叫「继续访问 / 仍要打开」）就能正常进去。</li>
      <li>如果它死活不给「继续访问」的小字：退出来打开华为浏览器的<span class="tap">设置</span>，在搜索框搜<span class="tap">安全</span>，把「安全浏览」临时关掉，再重新打开一次地址就行。</li>
    </ul>
    <div class="fig-box">__SAFE__</div>
  </section>

  <section class="sp-card">
    <div class="sp-h"><div class="sp-num">7</div><h3>顺手放到桌面，以后点图标直达（可选）</h3></div>
    <ul class="blist">
      <li>在华为浏览器里直接就能全屏——第 5 步点「四角箭头」就已经满屏了。把图标放到桌面只是为了以后点一下就能打开，找起来方便。</li>
      <li>在华为浏览器里点底部的菜单栏（或右上角菜单按钮），找到<span class="tap">添加到桌面</span>（有的叫「添加至桌面」），点一下，桌面就多了一个 Kriboard 图标，以后点它直接进来。</li>
    </ul>
    <div class="fig-box">__DESK__</div>
  </section>
""".replace("__BROWSER__", pic_hm_browser).replace("__SAFE__", pic_hm_safe).replace("__DESK__", pic_hm_desk)
    )
    foot = (
        '<div>用的是带卓易通的老鸿蒙、麒麟平板调档或 USB 线连接？<a href="harmony-detail.html">鸿蒙进阶参考说明</a></div>'
        '<div><a href="manual.html">完整用户手册</a> · <a href="index.html">返回官网首页</a></div>'
        '<div style="color:#7f8fa8">用的是苹果 iPhone / iPad？<a href="ios.html">去 iOS 专用图解教程 →</a></div>'
    )
    body = _pc_steps(pic_import, pic_enable, pic_addr, pic_wifi) + hm_steps + _after_and_trouble(pic_trouble, "华为浏览器")
    return _shell(
        "华为 / 鸿蒙零基础图解上手 · Kriboard",
        "给华为 / 鸿蒙手机与平板画画人看的纯图快上手教程：用自带华为浏览器输地址、一键全屏，跟着 9 张红圈标注图一步步点就行。",
        "harmony", hero, body, foot,
    )
