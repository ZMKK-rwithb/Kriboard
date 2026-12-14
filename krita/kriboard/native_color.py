"""Krita 原生 HSX 前台色：保持浮点分量，不先塞进文档的 U8 RGB 网格。

HSV/HSL/HSI/HSY 均按 KoColorConversions.cpp 的算法，在 Krita 的 GUI 线程执行；
"""
import math

try:
    from krita import ManagedColor
    from PyQt5.QtGui import QColor
except ImportError:
    from PyQt6.QtGui import QColor

HSX_MODELS = ("HSV", "HSL", "HSI", "HSY")


def _unit(x, fallback=0.0):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return fallback
    return max(0.0, min(1.0, x))


def _hsv_rgb(h, s, v):
    """KoColorConversions.cpp::HSVToRGB，输入 H 为 0~1。"""
    h = (h * 360.0) % 360.0
    if s < 1e-6:
        return (v, v, v)
    h /= 60.0
    i = int(math.floor(h))
    f = h - i
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    return ((v, t, p), (q, v, p), (p, v, t),
            (p, q, v), (t, p, v), (v, p, q))[i % 6]


def _hsl_rgb(h, s, l):
    """KoColorConversions.cpp::HSLToRGB，输入均为 0~1。"""
    h = (h * 360.0) % 360.0
    m2 = l * (1 + s) if l <= 0.5 else l + s - l * s
    m1 = 2 * l - m2
    def channel(hue):
        hue = (hue + 360.0) % 360.0
        if hue < 60: return m1 + (m2 - m1) * hue / 60.0
        if hue < 180: return m2
        if hue < 240: return m1 + (m2 - m1) * (240 - hue) / 60.0
        return m1
    return channel(h + 120), channel(h), channel(h - 120)


def _delinearize_srgb(q):
    q = max(0.0, q)
    return 12.92 * q if q <= 0.0031308 else 1.055 * q ** (1 / 2.4) - 0.055


def _hsy_rgb(h, s, y, weights):
    # Krita KoColorConversions.cpp：在 hue 对应的纯色三角形上求 chroma，
    # 再按该色的最大 luma 算出饱和度修正。HSI 就是三个权重均为 1/3。
    h = h % 1.0
    R, G, B = weights
    sector = int(h * 6.0)
    x = 1.0 - abs((h * 6.0) % 2.0 - 1.0)
    pure = ((1.0, x, 0.0), (x, 1.0, 0.0), (0.0, 1.0, x),
            (0.0, x, 1.0), (x, 0.0, 1.0), (1.0, 0.0, x))[sector % 6]
    luma = R * pure[0] + G * pure[1] + B * pure[2]
    luma_a = (y / luma * 0.5) if y <= luma else ((y - luma) / (1.0 - luma) * 0.5 + 0.5)
    chroma = s * (2.0 * luma_a if y <= luma else 2.0 - 2.0 * luma_a)
    r, g, b = [q * chroma for q in pure]
    m = y - (R * r + G * g + B * b)
    return (max(0.0, r + m), max(0.0, g + m), max(0.0, b + m))


def make_color(model, vals, old, canvas=None, gamma=2.2):
    """返回 (ManagedColor, 实际浮点 RGB)；不对 RGB 做任何 8/16 位取整。"""
    v = [_unit(x) for x in (vals or [])[:3]]
    if len(v) != 3:
        raise ValueError("HSX 需要 h/s/v 三个分量")
    if model == "HSV":
        rgb = _hsv_rgb(v[0], v[1], v[2])
    elif model == "HSL":
        rgb = _hsl_rgb(v[0], v[1], v[2])
    elif model == "HSI":
        rgb = _hsy_rgb(v[0], v[1], v[2], (1 / 3.0,) * 3)
    elif model == "HSY":
        # Krita HSY：Y 先按 gamma 转到线性，再按 luma 权重换算，
        # 非线性 sRGB 前景色最后按官方 profile 的 sRGB TRC 编码回来。
        linear = _hsy_rgb(v[0], v[1], v[2] ** gamma, (0.2126, 0.7152, 0.0722))
        rgb = tuple(_delinearize_srgb(q) for q in linear)
    else:
        raise ValueError("不是 HSX 模型: %s" % model)
    profile = ""
    depth = ""
    try:
        profile = str(old.colorProfile())
        depth = str(old.colorDepth())
    except Exception:
        pass
    # 前景色本身用 F32 保存，画笔落到 U8 文档时才由 Krita 按原流程量化。
    mc = ManagedColor("RGBA", "F32", profile)
    # 不经 QColor：Qt5 的 RGBF 内部仍是 16 位，极低明度会再次量化。
    # 当前 Krita 5 实测 setComponents()/componentsOrdered() 都按 RGBA 展示顺序。
    mc.setComponents([rgb[0], rgb[1], rgb[2], 1.0])
    return mc, list(rgb), depth


def read_color(mc, previous_h=None):
    """用 Krita 实际保存的浮点分量反解，绝不用 8 位显示色反解。"""
    rgb = [float(x) for x in mc.componentsOrdered()[:3]]
    model = str(mc.colorModel())
    depth = str(mc.colorDepth())
    if not model.startswith("RGB") or len(rgb) < 3:
        return None
    # Krita KoColorConversions.cpp::RGBToHSV 的浮点公式；不经 QColor 中转。
    r, g, b = rgb
    mx, mn = max(rgb), min(rgb)
    v = mx
    s = (mx - mn) / mx if mx > 1e-6 else 0.0
    delta = mx - mn
    if s < 1e-6:
        # 与 Krita 的拾色器一致：RGB 无彩色时 H 不可观测，保留上一次 H。
        h = (previous_h % 1.0) if previous_h is not None else 0.0
    elif r == mx:
        h = ((g - b) / delta * 60.0) % 360.0 / 360.0
    elif g == mx:
        h = (2.0 + (b - r) / delta) / 6.0
    else:
        h = (4.0 + (r - g) / delta) / 6.0
    return {
        "rgb": [round(q * 255) for q in rgb],
        "rgbf": rgb,
        "hsx_model": "HSV",
        "hsx": [h, s, v],
        "native_precise": depth in ("F16", "F32"),
        "foreground_depth": depth,
    }


def probe(view, canvas=None, apply=False):
    """真实 Krita 内的小样本；apply=True 时设置后还原原来的前景色。"""
    old = view.foregroundColor()
    out = {"qcolor_hsv_f": hasattr(QColor(), "setHsvF"),
           "qcolor_rgb_f": hasattr(QColor(), "setRgbF"),
           "managed_ordered": hasattr(old, "componentsOrdered"),
           "before": read_color(old)}
    if not apply:
        return out
    samples = [(239.4, 0.80, 0.06), (240.1, 0.95, 0.02), (251.3, 0.65, 0.10)]
    out["samples"] = []
    for h, s, v in samples:
        mc, rgb, docdepth = make_color("HSV", [h / 360.0, s, v], old, canvas)
        view.setForeGroundColor(mc)
        got = read_color(view.foregroundColor())
        got["requested"] = [h / 360.0, s, v]
        got["hue_error_deg"] = ((got["hsx"][0] - h / 360.0 + 0.5) % 1.0 - 0.5) * 360
        got["document_depth_before"] = docdepth
        out["samples"].append(got)
    view.setForeGroundColor(old)
    out["restored"] = read_color(view.foregroundColor())
    return out
