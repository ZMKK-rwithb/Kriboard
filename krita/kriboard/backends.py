"""两种后端：真正驱动 Krita 的，以及本地 mock（用于脱离 Krita 调 UI）。

所有方法都假定自己运行在 GUI 主线程上，由 Pump 保证。
"""

import base64
import json
import os
import re
import sys
import time

try:  # Krita 5.2 是 Qt5，5.3 起是 Qt6
    from PyQt5.QtCore import QTimer
except Exception:  # noqa: BLE001
    try:
        from PyQt6.QtCore import QTimer
    except Exception:  # noqa: BLE001
        QTimer = None

try:
    from krita import Krita, ManagedColor
    from PyQt5.QtCore import QBuffer, QByteArray, QIODevice
    from PyQt5.QtGui import QColor
    IN_KRITA = True
except ImportError:  # 脱离 Krita 运行（开发调试）
    IN_KRITA = False
    ManagedColor = None


# Krita 的混合模式内部 id。不同版本个别 id 可能对不上，
# 写失败时后端会静默跳过，前端靠状态回读自动纠正显示。
BLEND_MODES = [
    ("normal", "正常"),
    ("dissolve", "溶解"),
    ("darken", "变暗"),
    ("multiply", "正片叠底"),
    ("color_burn", "颜色加深"),
    ("lighten", "变亮"),
    ("screen", "滤色"),
    ("color_dodge", "颜色减淡"),
    ("linear_dodge", "线性减淡"),
    ("overlay", "叠加"),
    ("soft_light", "柔光"),
    ("hard_light", "强光"),
    ("difference", "差值"),
    ("exclusion", "排除"),
    ("hue", "色相"),
    ("saturation", "饱和度"),
    ("color", "颜色"),
    ("luminosity", "明度"),
    ("plus", "相加"),
    ("minus", "相减"),
]


def _pm_dataurl(pm):
    """QPixmap → data URL。"""
    ba = QByteArray()
    buf = QBuffer(ba)
    buf.open(QIODevice.WriteOnly)
    pm.save(buf, "PNG")
    buf.close()
    return "data:image/png;base64," + bytes(ba.toBase64()).decode("ascii")


def clamp(v, lo, hi):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return lo
    return lo if v < lo else (hi if v > hi else v)


# Krita 工具栏的笔刷直径滑块默认只到 2000，输入框能敲更大的值。
# 手机端的硬顶 = max(2000, 电脑当前笔刷)：想用大笔刷先在 Krita 里设好，
# 手机只能在这条线以内拖，不会自己把上限越顶越高。
BRUSH_SIZE_MAX = 2000

VERSION = "0.4.2"

# 色板：当前选中的那个、以及最近用过的颜色。都写在 kritarc 里，
# 手机端和电脑端看的是同一份。
PAL_HIST_KEY = "palette.history"
PAL_CUR_KEY = "palette.current"
# 历史色彩只认「真的画下去用过」的颜色：直接跟 Krita 原生「历史色彩」（多功能拾色器
# 旁边那排色块，KisColorHistory）同源。旧版是「选中就记」，kritarc 里攒了一堆没画过
# 的颜色；用这个版本号标记做一次清理迁移。
PAL_HIST_VER_KEY = "palette.history.ver"
PAL_HIST_VER = "2"


def _as_rgb(v):
    """把前端传来的 [r,g,b] 收成 0~255 的整数三元组。"""
    if not isinstance(v, (list, tuple)) or len(v) < 3:
        return None
    try:
        return [max(0, min(255, int(round(float(v[0]))))),
                max(0, min(255, int(round(float(v[1]))))),
                max(0, min(255, int(round(float(v[2])))))]
    except (TypeError, ValueError):
        return None


def _rgb_near(a, b, tol=2):
    """两个 8 位 RGB 是不是同一个色。色彩管理来回一圈会差 1～2，不能死比 ==。"""
    try:
        return max(abs(int(a[0]) - int(b[0])),
                   abs(int(a[1]) - int(b[1])),
                   abs(int(a[2]) - int(b[2]))) <= tol
    except (TypeError, ValueError, IndexError):
        return False


RANGES = {
    "size": [1, BRUSH_SIZE_MAX],
    "opacity": [0, 100],
    "flow": [0, 100],
}

# 手机上的旋钮 / 滑块可以绑这些参数。Krita 的 Python API 只暴露到这一层，
# 再细的笔刷参数没有接口——这里是「能连续调节」的全部。
#
# 两个实测出来的坑（2026-12-01）：
#   * Canvas.zoomLevel() 返回的不是百分比（raw × 0.48 = 实际百分比，48 DPI 基准），
#     而 setZoomLevel() 反而直接吃百分比；更糟的是写入会被视图夹住，
#     设 100% 落在 90% 附近、读回不跟手 —— 所以画布缩放**不放进参数表**，
#     免得做出一个假旋钮。
#   * View.setBrushRotation 只在笔尖本身带旋转动态时才有效，普通像素笔设了也读回 0

PARAMS = [
    {"id": "brush.size", "label": "笔刷大小", "min": 1, "max": BRUSH_SIZE_MAX,
     "scale": "log", "unit": "px"},
    {"id": "brush.opacity", "label": "不透明度", "min": 0, "max": 100,
     "scale": "linear", "unit": "%"},
    {"id": "brush.flow", "label": "流量", "min": 0, "max": 100,
     "scale": "linear", "unit": "%"},
    {"id": "brush.rotation", "label": "笔刷旋转", "min": 0, "max": 360,
     "scale": "linear", "unit": "°", "note": "需要笔尖本身支持旋转"},
    {"id": "canvas.rotation", "label": "画布旋转", "min": 0, "max": 360,
     "scale": "linear", "unit": "°"},
]


# Krita 多功能拾色器（Advanced Color Selector）的形状配置。
#
# 存在 kritarc 的 [advancedColorSelector] colorSelectorConfiguration，
# 格式是 "mainType|subType|mainTypeParameter|subTypeParameter" 四个整数，
# 枚举顺序取自 libs/widgets/KisColorSelectorConfiguration.h（2026-12-01 核对）。
# Krita 的 Python API 有 readSetting / writeSetting，读写的是运行中的
# KSharedConfig，不用等文件落盘，所以能实时跟着电脑上的改动走。
PICKER_GROUP = "advancedColorSelector"
PICKER_KEY = "colorSelectorConfiguration"

PICKER_TYPES = ["ring", "square", "wheel", "triangle", "slider"]

PICKER_PARAMS = [
    "H", "hsvS", "V", "hslS", "L", "SL", "SV", "SV2",
    "hsvSH", "hslSH", "VH", "LH", "SI", "SY", "hsiSH", "hsySH",
    "I", "Y", "IH", "YH", "hsiS", "hsyS", "Hluma",
]

# 手机端能选的色彩模型。Krita 那边这个选项在「拾色器使用独立于图像的色彩空间」
# 勾上之后才出现，手机端只用来决定内部平面/条怎么算，最后仍然发 RGB。
PICKER_MODELS = [
    {"id": "rgb", "label": "RGB / 透明度"},
    {"id": "hsv", "label": "HSV / HSL"},
    {"id": "hsl", "label": "HSL / HSV"},
    {"id": "cmyk", "label": "CMYK / 透明度"},
]


# Krita 量化拾色器（Specific Color Selector）的配置。
#
# 只有这三样写进 kritarc，而且都在根 group 下（源码里 group(QString())），
# 色彩空间本身【不落盘】—— KisSpecificColorSelectorWidget 里的 m_colorSpace
# 只是会话内状态，默认链到当前图层的色彩空间。所以手机端把「文档的色彩空间」
# 当作电脑端的当前值，这才是用户真正看到的那个。
CSEL_PCT_KEY = "SpecificColorSelector/UsePercentage"
CSEL_HSX_KEY = "SpecificColorSelector/HsxMode"
CSEL_USEHSX_KEY = "SpecificColorSelector/UseHsx"
CSEL_HSX_MODES = ["HSV", "HSL", "HSI", "HSY"]

# 模型 id → 手机端短名（拿不到就在这里原样显示 id）
CSEL_MODEL_LABELS = {
    "RGBA": "RGB", "CMYKA": "CMYK", "GRAYA": "灰度",
    "LABA": "Lab", "XYZA": "XYZ", "YCbCrA": "YCrCb",
    "HSLA": "HSL", "HSVA": "HSV", "HSIA": "HSI", "HSYA": "HSY",
    "Luma": "Luma", "LumaF": "LumaF",
}


def _rgb(qcolor):
    return [qcolor.red(), qcolor.green(), qcolor.blue()]


# ---------------------------------------------------------------- 抽象基类

class BaseBackend:
    mock = False

    def snapshot(self):
        raise NotImplementedError

    def layers(self):
        raise NotImplementedError

    def blend_modes(self):
        return [{"id": i, "label": n} for i, n in BLEND_MODES]

    def params(self):
        return [dict(p) for p in PARAMS]

    def param_set(self, pid, value):
        pass

    def param_get(self, pid):
        return None

    def brush_set(self, key, value):
        pass

    def brush_step(self, key, delta):
        pass

    def color_set(self, rgb):
        pass

    def layer_select(self, lid):
        pass

    def layer_set(self, lid, props):
        pass

    def _note_err(self, where):
        import traceback
        self._last_err = "%s\n%s" % (where, traceback.format_exc())

    def layer_op(self, op, lid):
        pass

    def layer_add(self, kind="paintlayer"):
        pass

    def action_trigger(self, aid):
        pass

    def actions(self):
        return []

    def focus(self, on):
        pass

    def info(self):
        return {
            "platform": sys.platform,
            "python": sys.version.split()[0],
            "catalog": self._colorsel_catalog(),
            "colorsel": dict(self._colorsel),
        }

    def _colorsel_catalog(self):
        return {
            "models": ["RGBA", "GRAYA", "CMYKA", "LABA", "XYZA", "YCbCrA"],
            "depths": {
                "RGBA": ["U8", "U16", "F16", "F32"],
                "GRAYA": ["U8", "U16", "F16", "F32"],
                "CMYKA": ["U8", "U16", "F32"],
                "LABA": ["U8", "U16", "F32"],
                "XYZA": ["U8", "U16", "F16", "F32"],
                "YCbCrA": ["U8", "U16", "F32"],
            },
            "profiles": {
                "RGBA|U8": ["sRGB-elle-V2-srgbtrc.icc", "sRGB built-in", "Adobe RGB (1998)"],
                "RGBA|U16": ["sRGB-elle-V2-srgbtrc.icc", "sRGB built-in"],
                "RGBA|F16": ["sRGB-elle-V2-srgbtrc.icc"],
                "RGBA|F32": ["sRGB-elle-V2-srgbtrc.icc"],
                "CMYKA|U8": ["Chemical proof", "Agfa : Swop Standard"],
                "LABA|U8": ["Lab identity built-in"],
                "GRAYA|U8": ["Gray-D50-elle-V2-g10.icc"],
            },
        }

    def diag(self):
        return {}

    def icons(self, names):
        return {}

    def docker_icons(self):
        return []


# ---------------------------------------------------------------- mock

class MockBackend(BaseBackend):
    mock = True

    def __init__(self):
        self._brush = {"size": 24, "opacity": 100, "flow": 100}
        self._params = {
            "brush.size": 24.0, "brush.opacity": 100.0, "brush.flow": 100.0,
            "brush.rotation": 0.0, "canvas.rotation": 0.0,
        }
        self._color = [200, 60, 50]
        self._pan = [0, 0]
        self._size_max = float(BRUSH_SIZE_MAX)
        self._focus = False
        self._rev = 1
        self._active = "1"
        self._picker = {
            "raw": "1|0|7|0", "main": "square", "sub": "ring",
            "mp": "SV2", "sp": "H", "model_raw": "RGBA",
        }
        self._colorsel = {
            "model": "RGBA", "depth": "U8", "profile": "sRGB built-in",
            "pct": False, "hsx": "HSV", "use_hsx": False, "alpha": False, "gamma": 2.2,
        }
        # 色板：和真后端同构，够前端调样式和交互
        self._pal_id = "Default"
        self._pal_store = {
            "Default": [[255, 255, 255], [242, 242, 242], [230, 230, 230], [217, 217, 217],
                        [204, 204, 204], [191, 191, 191], [179, 179, 179], [166, 166, 166],
                        [153, 153, 153], [128, 128, 128], [102, 102, 102], [77, 77, 77],
                        [51, 51, 51], [26, 26, 26], [0, 0, 0]],
            "Web": [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0],
                    [0, 255, 255], [255, 0, 255], [192, 192, 192], [128, 0, 0]],
            "PixelArt 16": [[26, 28, 44], [93, 39, 93], [177, 62, 83], [239, 125, 87],
                            [255, 205, 117], [167, 240, 112], [56, 183, 100], [37, 113, 121],
                            [41, 54, 111], [59, 93, 201], [65, 166, 246], [115, 239, 247],
                            [244, 244, 244], [148, 176, 194], [86, 108, 134], [51, 60, 87]],
        }
        self._pal_hist = [[200, 60, 50], [61, 174, 233]]
        self._layers = [
            {"id": "0", "name": "草稿线稿", "visible": True, "opacity": 100, "mode": "normal", "depth": 0, "group": False},
            {"id": "1", "name": "上色", "visible": True, "opacity": 88, "mode": "normal", "depth": 0, "group": False},
            {"id": "2", "name": "阴影", "visible": True, "opacity": 62, "mode": "multiply", "depth": 0, "group": False},
            {"id": "3", "name": "高光", "visible": True, "opacity": 100, "mode": "screen", "depth": 0, "group": False},
            {"id": "4", "name": "背景", "visible": False, "opacity": 100, "mode": "normal", "depth": 0, "group": False},
        ]

    def snapshot(self):
        return {
            "brush": dict(self._brush),
            "params": dict(self._params),
            "range": {
                "size": [1, int(self._size_max)],
                "opacity": [0, 100],
                "flow": [0, 100],
            },
            "color": list(self._color),
            "focus": self._focus,
            "doc": {"name": "mock.kra", "w": 2480, "h": 3508},
            "layers_rev": self._rev,
            "active_layer": self._active,
            "picker": dict(self._picker),
            "colorsel": dict(self._colorsel),
            "pal": self._pal(),
            "preset": getattr(self, "_preset_cur", None) or "b) Basic-1",
        }

    def _pal(self):
        pid = self._pal_id
        if pid == "*hist":
            colors, name = list(self._pal_hist), "历史色彩"
        else:
            colors = list(self._pal_store.get(pid) or [])
            name = pid
        return {
            "id": pid,
            "name": name,
            "n": len(colors),
            "colors": colors[:64],
            "hist": list(self._pal_hist),
            "list": [{"id": k, "name": k} for k in sorted(self._pal_store.keys())],
        }

    def _preset_index(self):
        """mock 环境给几条假数据，前端布局能在 devserver 里调。"""
        return {
            "tags": ["Paint", "Ink", "Sketch"],
            "items": [
                {"name": "b) Basic-1", "tags": ["Paint", "Sketch"]},
                {"name": "b) 喷枪", "tags": ["Paint"]},
                {"name": "a) Eraser Circle", "tags": ["Ink"]},
            ],
            "cur": getattr(self, "_preset_cur", None),
        }

    def _preset_cmd(self, action, arg):
        if action == "use":
            self._preset_cur = str((arg or {}).get("name") or "")
        return True

    def diag(self):
        return {"presets": self._preset_index()}

    def _pal_cmd(self, act, value):
        if act == "sel":
            pid = str(value or "")
            if pid == "*hist" or pid in self._pal_store:
                self._pal_id = pid
                return True
            return False
        if act == "use":
            rgb = _as_rgb(value)
            if not rgb:
                return False
            # 和真后端一样：选色只改前景色，不记历史
            self.color_set(rgb)
            return True
        pid = self._pal_id
        if act == "add":
            rgb = _as_rgb(value)
            if not rgb or pid == "*hist":
                return False
            self._pal_store.setdefault(pid, []).append(rgb)
            return True
        if act == "del":
            if pid == "*hist":
                return False
            try:
                i = int(value)
            except (TypeError, ValueError):
                return False
            arr = self._pal_store.get(pid) or []
            if i < 0 or i >= len(arr):
                return False
            arr.pop(i)
            return True
        if act == "new":
            name = str(value or "色板")
            self._pal_store[name] = []
            self._pal_id = name
            return True
        return False

    def params(self):
        """和真机一样：笔刷大小那一格的 max 跟着当前量程走。"""
        out = []
        for p in PARAMS:
            q = dict(p)
            if q["id"] == "brush.size":
                q["max"] = int(self._size_max)
            out.append(q)
        return out

    def param_set(self, pid, value):
        if str(pid).startswith("pal."):
            return self._pal_cmd(str(pid)[4:], value)
        # 图层批量/移动、应用内动作也走这条通用通道：
        # server.py 的 op 表不热重载，新开一条 op 就得重启 Krita，
        # 而画布上经常有没保存的东西。
        if str(pid).startswith("layer."):
            return self._layer_cmd(str(pid)[6:], value)
        if str(pid).startswith("app."):
            return self._app_cmd(str(pid)[4:], value)
        if str(pid).startswith("preset."):
            return self._preset_cmd(str(pid)[7:], value)
        if pid not in self._params:
            return False
        try:
            v = float(value)
        except (TypeError, ValueError):
            return False
        lo, hi = 0.0, 3600.0
        for p in PARAMS:
            if p["id"] == pid:
                lo, hi = float(p["min"]), float(p["max"])
                break
        if pid == "brush.size":
            hi = max(hi, float(self._size_max))
        self._params[pid] = round(clamp(v, lo, hi), 1)
        short = pid.split(".")[1] if "." in pid else pid
        if short in self._brush:
            self._brush[short] = int(self._params[pid])
        self._size_max = float(max(BRUSH_SIZE_MAX, self._brush["size"]))
        return True

    def param_get(self, pid):
        return self._params.get(pid)

    def layers(self):
        return {"revision": self._rev, "list": [dict(x) for x in self._layers], "active": self._active}

    def brush_set(self, key, value):
        if key in self._brush:
            # 和真机一样：量程 = max(2000, 当前笔刷)，从手机拖不出去
            if key == "size":
                self._brush["size"] = int(clamp(value, 1, self._size_max))
                return
            lo, hi = RANGES.get(key, [0, 100])
            self._brush[key] = int(clamp(value, lo, hi))

    def brush_step(self, key, delta):
        if key == "pan.x":
            return self.canvas_pan(delta, 0)
        if key == "pan.y":
            return self.canvas_pan(0, delta)
        self.brush_set(key, self._brush.get(key, 0) + delta)

    def color_set(self, rgb):
        # 只改前景色。真机上「用了一次」要等 Krita 画完一笔才认（原生历史色彩），
        # mock 没有笔画，所以选色不记历史；自测时手动调 _pal_hist_note 模拟。
        if rgb and len(rgb) == 3:
            rgb = [int(clamp(c, 0, 255)) for c in rgb]
            self._color = rgb

    def color_set_hsx(self, model, vals):
        """mock 版 HSX→RGB：够把色轮 / 量化拾色器拖出来的颜色落下来。
        真机走 native_color.py 的浮点链路，这里只是让 devserver 行为同构。"""
        import colorsys
        try:
            u = float(vals[0]) % 1.0
            a = clamp(vals[1], 0.0, 1.0)
            b = clamp(vals[2], 0.0, 1.0)
        except (TypeError, ValueError, IndexError):
            return False
        model = str(model or "HSV").upper()
        if model == "HSV":
            rgb = colorsys.hsv_to_rgb(u, a, b)
        elif model == "HSL":
            rgb = colorsys.hls_to_rgb(u, b, a)
        elif model in ("HSI", "HSY"):
            # mock 不细算这两个模型；devserver 只是看交互，HSV 近似足够
            rgb = colorsys.hsv_to_rgb(u, a, b)
        else:
            return False
        self.color_set([int(round(c * 255)) for c in rgb])
        return {"model": model, "rgb": list(self._color)}

    def _pal_hist_note(self, rgb):
        """mock 没有笔画可画，自测/演示时手动调它模拟「用了一次」。"""
        cur = [x for x in self._pal_hist if not _rgb_near(x, rgb)]
        cur.insert(0, list(rgb))
        self._pal_hist = cur[:64]

    def canvas_pan(self, dx, dy):
        self._pan = [self._pan[0] + int(dx or 0), self._pan[1] + int(dy or 0)]
        return True

    def layer_select(self, lid):
        if any(x["id"] == lid for x in self._layers):
            self._active = lid

    def layer_set(self, lid, props):
        for x in self._layers:
            if x["id"] != lid:
                continue
            if "opacity" in props:
                x["opacity"] = int(clamp(props["opacity"], 0, 100))
            if "visible" in props:
                x["visible"] = bool(props["visible"])
            if "mode" in props:
                x["mode"] = props["mode"]
            if "name" in props:
                x["name"] = str(props["name"])[:40]
            self._rev += 1

    def layer_op(self, op, lid):
        if op == "duplicate":
            for x in self._layers:
                if x["id"] == lid:
                    new = dict(x)
                    new["id"] = "%s-copy%d" % (lid, int(time.time() * 1000) % 1000)
                    new["name"] = x["name"] + " 副本"
                    self._layers.insert(self._layers.index(x), new)
                    self._rev += 1
                    break
        elif op == "remove":
            self._layers = [x for x in self._layers if x["id"] != lid]
            self._rev += 1
        elif op in ("raise", "lower"):
            idx = next((i for i, x in enumerate(self._layers) if x["id"] == lid), -1)
            if idx >= 0:
                j = idx - 1 if op == "raise" else idx + 1
                if 0 <= j < len(self._layers):
                    self._layers[idx], self._layers[j] = self._layers[j], self._layers[idx]
                    self._rev += 1

    # -- 图层批量 / 移动、应用内动作（和真机同构，够前端联调） ------

    def _layer_cmd(self, action, arg):
        arg = arg if isinstance(arg, dict) else {}
        ids = [str(x) for x in (arg.get("ids") or [])]
        if action == "move":
            self._layer_move(arg.get("id"), arg.get("above"), arg.get("parent"), bool(arg.get("bottom")))
        elif action == "merge":
            self._layer_merge(ids)
        elif action == "group":
            self._layer_group(ids)
        elif action == "del":
            self._layers = [x for x in self._layers if x["id"] not in ids]
        else:
            return False
        self._rev += 1
        return True

    def _layer_move(self, lid, above_id=None, parent_id=None, bottom=False):
        idx = next((i for i, x in enumerate(self._layers) if x["id"] == lid), -1)
        if idx < 0:
            return
        row = self._layers.pop(idx)
        row["depth"] = 0
        if parent_id:
            p = next((x for x in self._layers if x["id"] == parent_id), None)
            if p is not None:
                row["depth"] = p.get("depth", 0) + 1
        if bottom:
            self._layers.append(row)
            return
        if above_id:
            ai = next((i for i, x in enumerate(self._layers) if x["id"] == above_id), -1)
            if ai >= 0:
                self._layers.insert(ai, row)
                return
        self._layers.append(row)

    def _layer_merge(self, ids):
        keep = None
        for x in self._layers:
            if x["id"] in ids:
                keep = x
        if keep is None:
            return
        self._layers = [x for x in self._layers if x["id"] not in ids or x is keep]
        keep["name"] = keep["name"] + "（合并）"

    def _layer_group(self, ids):
        first = next((i for i, x in enumerate(self._layers) if x["id"] in ids), -1)
        if first < 0:
            return
        base = self._layers[first]
        gid = "g%d" % int(time.time() * 1000 % 100000)
        group = {"id": gid, "name": "组合 %d" % (len(self._layers) + 1),
                 "visible": True, "opacity": 100, "mode": "normal",
                 "depth": base.get("depth", 0), "group": True, "collapsed": False}
        self._layers.insert(first, group)
        for x in self._layers[first + 1:]:
            if x["id"] in ids:
                x["depth"] = group["depth"] + 1
            elif x.get("depth", 0) <= group["depth"]:
                break
        self._active = gid

    def _app_cmd(self, action):
        self._app_last = action
        if action == "eraser":
            self._eraser = not getattr(self, "_eraser", False)
        return True

    def action_trigger(self, aid):
        pass

    def actions(self):
        return [
            {"id": "edit_undo", "label": "撤销"},
            {"id": "edit_redo", "label": "重做"},
            {"id": "view_show_canvas_only", "label": "仅显示画布"},
            {"id": "edit_copy", "label": "拷贝"},
            {"id": "edit_paste", "label": "粘贴"},
        ]

    def layer_add(self, kind="paintlayer"):
        n = len(self._layers) + 1
        new = {
            "id": "n%d" % int(time.time() * 1000 % 100000),
            "name": "图层 %d" % n,
            "visible": True,
            "opacity": 100,
            "mode": "normal",
            "depth": 0,
            "group": False,
        }
        self._layers.insert(0, new)
        self._active = new["id"]
        self._rev += 1

    def focus(self, on):
        self._focus = bool(on)

    def info(self):
        return {
            "platform": sys.platform,
            "python": sys.version.split()[0],
            "mock": True,
            "doc": "mock.kra",
            "catalog": self._colorsel_catalog(),
            "colorsel": dict(self._colorsel),
            "pan": list(self._pan),
        }


# ---------------------------------------------------------------- Krita

class KritaBackend(BaseBackend):
    mock = False

    def __init__(self):
        self._brush = {"size": 24, "opacity": 100, "flow": 100}
        self._color = [0, 0, 0]
        self._color_ok = False
        self._color_native = None
        self._focus = False
        self._dock_state = None
        self._was_max = True
        self._cache_layers = []
        self._cache_rev = 0
        self._cache_at = 0.0
        self._op_unit = 255.0
        # 量程不做跨会话记忆：每次按当前笔刷重算，电脑上把上限调回去，手机跟着回去
        self._size_max = float(BRUSH_SIZE_MAX)
        self._last_err = ""
        self._picker_cache = {}
        self._picker_at = 0.0
        self._csel_cache = {}
        self._csel_at = 0.0
        self._csel_cat = None
        self._pan_cache = (None, None, 0)
        self._pan_diag = None
        self._preset_idx = None
        self._preset_at = 0.0
        self._pal_id = None
        self._pal_idx = None
        self._pal_idx_at = 0.0
        self._pal_cache = {}
        self._pal_hist_val = []
        self._pal_hist_at = 0.0
        # 历史色彩跟 Krita 原生「历史色彩」控件（KisColorHistory）对齐用的状态：
        # _hist_w / _hist_model 是控件和它内部 QStandardItemModel（懒找、缓存）；
        # _hist_has_seen 记「本会话里原生列表非空过」，用来区分「用户点了清空」和「刚重启还是空的」。
        self._hist_w = None
        self._hist_model = None
        self._hist_scan_at = 0.0
        self._hist_has_seen = False
        self._hist_empty_at = 0.0
        # 图层拖动后「一次撤销 / 一次重做」用到的状态（见 _on_edit_undo / _on_edit_redo）
        self._undo_move = None
        self._undo_hook = False
        self._undo_guard = False
        self._redo_move = None
        self._redo_guard = False

    # -- 小工具 ----------------------------------------------------

    def _view(self):
        try:
            win = Krita.instance().activeWindow()
            return win.activeView() if win else None
        except Exception:  # noqa: BLE001
            return None

    def _doc(self):
        v = self._view()
        try:
            return v.document() if v else None
        except Exception:  # noqa: BLE001
            return None

    def _find(self, lid):
        """按 id 找节点。

        id 用的是 Krita 的 uniqueId()，不是树里的下标路径——路径会在
        上下移动、增删图层后整体错位，连点两下就会作用到别的层上。
        纯数字/斜杠的老路径仍然兼容。
        """
        doc = self._doc()
        if doc is None:
            return None
        root = doc.rootNode()
        if root is None:
            return None
        lid = str(lid or "")
        if not lid:
            return None
        if re.fullmatch(r"[0-9/]+", lid):
            node = root
            for part in lid.split("/"):
                try:
                    kids = node.childNodes()
                    node = kids[int(part)]
                except Exception:  # noqa: BLE001
                    return None
            return node
        return self._find_uid(root, lid)

    def _find_uid(self, node, uid):
        try:
            kids = node.childNodes()
        except Exception:  # noqa: BLE001
            return None
        for kid in kids:
            if self._uid(kid) == uid:
                return kid
            hit = self._find_uid(kid, uid)
            if hit is not None:
                return hit
        return None

    def _uid(self, node):
        """稳定的节点 id。str(QUuid) 在 PyQt5 里会带包装，用 toString() 拿纯 uuid。"""
        try:
            u = node.uniqueId()
            try:
                txt = u.toString()
                if txt:
                    return txt
            except Exception:  # noqa: BLE001
                pass
            return str(u)
        except Exception:  # noqa: BLE001
            return ""

    def _node_key(self, node):
        return self._uid(node) or None

    def _walk(self, node, path, depth, out, active, active_key):
        try:
            kids = node.childNodes()
        except Exception:  # noqa: BLE001
            return
        # Krita 的 childNodes() 是自下而上（0 是最底层），但图层面板是最上层排最前。
        # 这里倒着遍历，id 仍然用原始下标，保证跟 _find 对得上。
        for i in range(len(kids) - 1, -1, -1):
            kid = kids[i]
            p = "%s/%d" % (path, i) if path else str(i)
            uid = self._uid(kid) or p
            item = {"id": uid, "path": p, "depth": depth}
            ok = True
            try:
                item["name"] = kid.name()
            except Exception:  # noqa: BLE001
                item["name"] = "?"
                ok = False
            try:
                item["visible"] = bool(kid.visible())
            except Exception:  # noqa: BLE001
                item["visible"] = True
            item["opacity"] = self._read_opacity(kid)
            try:
                item["mode"] = str(kid.blendingMode())
            except Exception:  # noqa: BLE001
                item["mode"] = "normal"
            try:
                # 用类型判断，别用「有没有子节点」：刚建的组是空的，
                # childNodes() 返回空就会被当成普通图层，前端连展开箭头都不给。
                is_grp = str(kid.type()) == "grouplayer"
                if not is_grp:
                    is_grp = bool(kid.childNodes())
                item["group"] = is_grp
            except Exception:  # noqa: BLE001
                item["group"] = False
            for key, meth in (
                ("locked", "locked"),
                ("alpha_locked", "alphaLocked"),
                ("inherit_alpha", "inheritAlpha"),
                ("collapsed", "collapsed"),
            ):
                # 注意要 getattr 再调用，直接写 kid.locked 会在构造元组时就求值，
                # 遇到不支持该方法的节点会直接抛出去，整棵图层树就没了。
                try:
                    fn = getattr(kid, meth, None)
                    item[key] = bool(fn()) if callable(fn) else False
                except Exception:  # noqa: BLE001
                    item[key] = False
            try:
                item["type"] = str(kid.type())
            except Exception:  # noqa: BLE001
                item["type"] = ""
            if ok is False:
                continue

            # PyQt 每次返回的包装对象不一定是同一个，`is` 会比失败，
            # 用 uniqueId 对，退化时再试 == / is
            hit = False
            if active is not None:
                if active_key and self._node_key(kid) == active_key:
                    hit = True
                elif kid is active:
                    hit = True
                else:
                    try:
                        hit = bool(kid == active)
                    except Exception:  # noqa: BLE001
                        hit = False
            if hit:
                item["active"] = True

            out.append(item)
            if item["group"]:
                self._walk(kid, p, depth + 1, out, active, active_key)

    def _read_opacity(self, node):
        """Krita 的 Node.opacity() 返回 0–255，不是 0–1。"""
        try:
            raw = float(node.opacity())
        except Exception:  # noqa: BLE001
            return 100
        if raw > 1.5:
            self._op_unit = 255.0
            return int(round(raw / 2.55))
        self._op_unit = 1.0
        return int(round(raw * 100))

    def _refresh(self, doc=None):
        """改完图层属性必须重建投影，否则 Krita 里数值变了、画布却不重绘。

        注意：Document 上**没有** refresh()，有的是 refreshProjection()。
        """
        d = doc if doc is not None else self._doc()
        if d is None:
            return
        try:
            d.refreshProjection()
            self._last_proj = "ok"
        except Exception as exc:  # noqa: BLE001
            self._last_proj = repr(exc)

    def _set_opacity(self, node, pct):
        """Krita 的 Node.setOpacity() 收的是 0–255 的整数，不是 0–1 的浮点。

        传浮点会抛 TypeError 被吞掉，表现就是「拖了不透明度没反应」。
        """
        pct = int(clamp(pct, 0, 100))
        try:
            node.setOpacity(int(round(pct / 100.0 * 255)))
            return
        except Exception:  # noqa: BLE001
            pass
        try:
            node.setOpacity(pct / 100.0)  # 万一某个版本要 0–1
        except Exception:  # noqa: BLE001
            pass

    def _move_node(self, node, up):
        """Node 上并没有 raiseNode/lowerNode，只能靠父节点重新挂。

        addChildNode(child, above) 是把 child 插到 above 的**上面**。
        """
        parent = node.parentNode()
        if parent is None:
            return False
        try:
            kids = parent.childNodes()
        except Exception:  # noqa: BLE001
            return False
        key = self._node_key(node)
        idx = -1
        for i, k in enumerate(kids):
            if key and self._node_key(k) == key:
                idx = i
                break
            if k is node:
                idx = i
                break
        if idx < 0:
            return False
        if up and idx >= len(kids) - 1:
            return False
        if (not up) and idx == 0:
            return False
        # 上移：插到上一个兄弟的上面；下移：插到「下面那个的下一个」的上面
        target = kids[idx + 1] if up else (kids[idx - 2] if idx - 2 >= 0 else None)
        try:
            parent.removeChildNode(node)
            parent.addChildNode(node, target)
        except Exception:  # noqa: BLE001
            self._note_err("move_node")
            return False
        try:
            doc = self._doc()
            if doc is not None:
                doc.setActiveNode(node)
        except Exception:  # noqa: BLE001
            pass
        return True

    def _collect(self):
        doc = self._doc()
        out = []
        if doc is None:
            return out
        try:
            active = doc.activeNode()
        except Exception:  # noqa: BLE001
            active = None
        active_key = self._node_key(active) if active is not None else None
        try:
            root = doc.rootNode()
        except Exception:  # noqa: BLE001
            return out
        self._walk(root, "", 0, out, active, active_key)
        return out

    # -- 状态 ------------------------------------------------------

    def _canvas(self):
        v = self._view()
        if v is None:
            return None
        try:
            return v.canvas()
        except Exception:  # noqa: BLE001
            return None

    def _read_color(self):
        """读前景色。

        View 上只有 foregroundColor()，返回 ManagedColor（不是 QColor）。
        必须用 colorForCanvas() 转到画布的色彩空间，直接取 components()
        拿到的是前景色自己那个空间里的数值，显示出来会偏色。
        """
        v = self._view()
        if v is None:
            return None
        try:
            mc = v.foregroundColor()
        except Exception:  # noqa: BLE001
            return None
        if mc is None:
            return None
        canvas = self._canvas()
        if canvas is not None:
            try:
                qc = mc.colorForCanvas(canvas)
                if qc is not None and qc.isValid():
                    return [int(qc.red()), int(qc.green()), int(qc.blue())]
            except Exception:  # noqa: BLE001
                pass
        return self._mc_to_rgb(mc)

    def _mc_to_rgb(self, mc):
        """退路：直接从分量算。

        注意 Krita 的 components() 按色彩空间自己的通道顺序返回，
        实测这个 sRGB 空间给的是 **BGRA 不是 RGBA**，所以优先用 componentsOrdered()。
        正路是 _read_color 里的 colorForCanvas()，这里只是兜底。
        """
        if mc is None:
            return None
        comps = None
        try:
            comps = list(mc.componentsOrdered())
        except Exception:  # noqa: BLE001
            comps = None
        if not comps or len(comps) < 3:
            try:
                comps = list(mc.components())
            except Exception:  # noqa: BLE001
                return None
        if not comps or len(comps) < 3:
            return None
        try:
            model = str(mc.colorModel()).upper()
        except Exception:  # noqa: BLE001
            model = ""
        if not model.startswith("RGB"):
            return None
        return [int(round(clamp(c, 0, 1) * 255)) for c in comps[:3]]

    def params(self):
        """参数表；笔刷大小那一条的量程跟实际笔刷走。"""
        out = []
        for p in PARAMS:
            q = dict(p)
            if q["id"] == "brush.size":
                q["max"] = int(self._size_max)
            out.append(q)
        return out

    def _canvas_of(self, v):
        """缩放 / 旋转是 Canvas 的方法，不是 View 的——这里踩过一次，别再想当然。"""
        if v is None:
            return None
        try:
            return v.canvas()
        except Exception:  # noqa: BLE001
            return None

    def _pan_target(self):
        """当前要平移的画布：MDI 里那个活动的子窗口。

        Krita 默认是 MDI —— 一个 QMainWindow 里每个文档一个 QMdiSubWindow，
        切画布根本不换 QMainWindow。所以「窗口里的滚动条」这个范围从根上就错：
        两个画布同时可见时，按跨度挑永远挑到先开的那个，第二个再活跃也没反应。
        """
        try:
            from PyQt5.QtWidgets import QMdiArea

            win = Krita.instance().activeWindow()
            qwin = win.qwindow() if win is not None else None
            if qwin is None:
                return None, None
            area = qwin.findChild(QMdiArea)
            sub = area.activeSubWindow() if area is not None else None
            return qwin, sub
        except Exception:  # noqa: BLE001
            self._note_err("pan:target")
            return None, None

    def _pan_bars(self):
        """Krita 没有平移 API，抓手只能借画布自己的两个滚动条。

        KisCanvas2 内部就是 QWidget + 两个 QScrollBar，setValue 会走它自己的
        valueChanged -> 重绘，比往画布塞合成的中键鼠标事件稳得多（后者要自己
        维护 cursor、按键状态和坐标变换，一错就画歪）。

        范围只取当前活动的那个 MDI 子窗口（见 _pan_target），缓存按子窗口的
        winId 记账：换了画布就重找，同一画布内直接复用。
        """
        qwin, sub = self._pan_target()
        if qwin is None:
            return None, None
        key = int(sub.winId()) if sub is not None else 0
        h, v, k = self._pan_cache
        try:
            if h is not None and v is not None and k == key:
                h.value()
                v.value()
                return h, v
        except Exception:  # noqa: BLE001
            pass
        self._pan_cache = (None, None, 0)
        h = v = None
        try:
            from PyQt5.QtWidgets import QScrollBar

            # Canvas 是 PyKrita 自己包的 QObject，findChildren 返回空；
            # 画布滚动条的 parent 也被包成裸 QWidget，类名筛不出来。
            # 一个画布的两条滚动条 range 跨度是四位数（其余面板列表都在几百
            # 以内），所以在当前子窗口里按跨度挑，visible 优先。
            scope = sub if sub is not None else qwin
            best = {1: None, 2: None}
            span0 = {1: 0, 2: 0}
            best_any = {1: None, 2: None}
            span1 = {1: 0, 2: 0}
            for bar in scope.findChildren(QScrollBar):
                o = bar.orientation()
                if o not in (1, 2):
                    continue
                try:
                    span = bar.maximum() - bar.minimum()
                    vis = bar.isVisible()
                except Exception:  # noqa: BLE001
                    continue
                if span > span1[o]:
                    span1[o] = span
                    best_any[o] = bar
                if vis and span > span0[o]:
                    span0[o] = span
                    best[o] = bar
            h = best[1] or best_any[1]
            v = best[2] or best_any[2]
        except Exception:  # noqa: BLE001
            self._note_err("pan:find")
            return None, None
        self._pan_cache = (h, v, key)
        return h, v

    def _pan_info(self):
        """诊断用：画布滚动条的范围和当前值。"""
        h, v = self._pan_bars()
        out = {"canvas": False, "h": None, "v": None}
        try:
            out["canvas"] = h is not None or v is not None
            if h is not None:
                out["h"] = [h.value(), h.minimum(), h.maximum(), h.pageStep()]
            if v is not None:
                out["v"] = [v.value(), v.minimum(), v.maximum(), v.pageStep()]
        except Exception:  # noqa: BLE001
            pass
        if not out["canvas"]:
            # 没找到就交代清楚：窗口里一共几个滚动条、各自归谁管
            try:
                from PyQt5.QtWidgets import QScrollBar

                win = Krita.instance().activeWindow()
                qwin = win.qwindow() if win is not None else None
                if qwin is None:
                    out["qwin"] = None
                    return out
                bars = qwin.findChildren(QScrollBar)
                out["nbars"] = len(bars)
                info = []
                for b in bars:
                    p = b.parent()
                    pn = p.metaObject().className() if p is not None else "-"
                    info.append([b.orientation(), b.minimum(), b.maximum(),
                                 b.pageStep(), b.isVisible(), pn])
                out["bars"] = info[:12]
            except Exception as exc:  # noqa: BLE001
                out["dump_err"] = "%s: %s" % (type(exc).__name__, exc)
        return out

    def _pan_dump(self):
        """多画布诊断：窗口 / 视图 / 滚动条到底是怎么挂的。"""
        from PyQt5.QtWidgets import QScrollBar

        out = {"wins": [], "bars": []}
        k = Krita.instance()
        try:
            for w in k.windows():
                vs = []
                for v in (w.views() or []):
                    try:
                        d = v.document()
                        vs.append({"doc": d.name() if d else None,
                                   "active": v is w.activeView()})
                    except Exception as exc:  # noqa: BLE001
                        vs.append({"err": "%s: %s" % (type(exc).__name__, exc)})
                out["wins"].append({"active": w is k.activeWindow(), "views": vs})
        except Exception as exc:  # noqa: BLE001
            out["wins_err"] = "%s: %s" % (type(exc).__name__, exc)
        w = k.activeWindow()
        qwin = w.qwindow() if w is not None else None
        if qwin is not None:
            try:
                from PyQt5.QtWidgets import QMdiArea

                area = qwin.findChild(QMdiArea)
                sub = area.activeSubWindow() if area is not None else None
                out["active_sub"] = None if sub is None else {
                    "title": sub.windowTitle(), "winid": int(sub.winId()),
                    "visible": sub.isVisible(),
                }
                if area is not None:
                    out["subs"] = [
                        {"title": s.windowTitle(), "winid": int(s.winId()),
                         "visible": s.isVisible(), "active": s is sub}
                        for s in area.subWindowList()
                    ]
            except Exception as exc:  # noqa: BLE001
                out["sub_err"] = "%s: %s" % (type(exc).__name__, exc)
            for b in qwin.findChildren(QScrollBar):
                try:
                    chain, p, n = [], b.parent(), 0
                    while p is not None and n < 7:
                        chain.append(p.metaObject().className())
                        p = p.parent()
                        n += 1
                    out["bars"].append({
                        "o": b.orientation(), "min": b.minimum(), "max": b.maximum(),
                        "page": b.pageStep(), "vis": b.isVisible(), "chain": chain,
                    })
                except Exception:  # noqa: BLE001
                    pass
        v = self._view()
        try:
            c = v.canvas() if v is not None else None
            out["canvas_names"] = [n for n in dir(c) if not n.startswith("_")][:120] if c is not None else None
        except Exception as exc:  # noqa: BLE001
            out["canvas_err"] = "%s: %s" % (type(exc).__name__, exc)
        return out

    def canvas_pan(self, dx, dy):
        """平移视图，单位是画布控件的屏幕像素。

        抓手语义：手指往右推，画面跟着往右走，所以滚动条值是**减**。
        小数部分由前端自己攒，这里只收整数。
        """
        h, v = self._pan_bars()
        diag = {"dx": dx, "dy": dy, "h": None, "v": None, "after": None,
                "key": self._pan_cache[2]}
        try:
            if h is not None:
                diag["h"] = [h.value(), h.minimum(), h.maximum()]
            if v is not None:
                diag["v"] = [v.value(), v.minimum(), v.maximum()]
        except Exception:  # noqa: BLE001
            pass
        if h is None and v is None:
            diag["none"] = True
            self._pan_diag = diag
            return False
        try:
            dx = int(dx or 0)
            dy = int(dy or 0)
            if dx and h is not None:
                h.setValue(h.value() - dx)
            if dy and v is not None:
                v.setValue(v.value() - dy)
            if h is not None:
                diag["after"] = h.value()
        except Exception:  # noqa: BLE001
            self._pan_cache = (None, None, 0)
            self._note_err("pan:set")
            self._pan_diag = diag
            return False
        self._pan_diag = diag
        return True

    def _read_params(self, v):
        """所有可连续调节参数的当前值。单个读不到就跳过，别拖垮整帧。"""
        got = {
            "brush.size": self._brush["size"],
            "brush.opacity": self._brush["opacity"],
            "brush.flow": self._brush["flow"],
        }
        if v is not None:
            try:
                r = v.brushRotation()
                if r is not None:
                    got["brush.rotation"] = round(float(r) % 360, 1)
            except Exception:  # noqa: BLE001
                pass
        c = self._canvas_of(v)
        if c is not None:
            try:
                got["canvas.rotation"] = round(float(c.rotation()) % 360, 1)
            except Exception:  # noqa: BLE001
                pass
        return got

    def param_set(self, pid, value):
        # 色板走同一条通用通道：server.py 的 op 表不热重载，新开一条 op
        # 就得重启 Krita，而画布上还有没保存的东西。
        if str(pid).startswith("pal."):
            try:
                return self._pal_cmd(str(pid)[4:], value)
            except Exception:  # noqa: BLE001
                self._note_err("param_set:%s" % pid)
                return False
        # 图层批量/移动、应用内动作走同一条通道，理由见 MockBackend 那边
        if str(pid).startswith("layer."):
            return self._layer_cmd(str(pid)[6:], value)
        if str(pid).startswith("app."):
            return self._app_cmd(str(pid)[4:])
        # 笔刷预设：列表/切换。数据量比别的通道大，但 server.py 的 op 表
        # 不热重载，只能借这条通用通道走。
        if str(pid).startswith("preset."):
            return self._preset_cmd(str(pid)[7:], value)
        v = self._view()
        if v is None:
            return False
        try:
            val = float(value)
        except (TypeError, ValueError):
            return False
        try:
            if pid == "brush.size":
                # 硬顶 = max(2000, 电脑当前笔刷)：从手机这边拖不出去。
                # 想用更大的笔刷就在 Krita 里设好，手机读到的上限会跟着抬。
                val = clamp(val, 1, self._size_max)
                v.setBrushSize(val)
                self._brush["size"] = int(val)
            elif pid == "brush.opacity":
                val = clamp(val, 0, 100)
                v.setPaintingOpacity(val / 100.0)
                self._brush["opacity"] = int(round(val))
            elif pid == "brush.flow":
                val = clamp(val, 0, 100)
                v.setPaintingFlow(val / 100.0)
                self._brush["flow"] = int(round(val))
            elif pid == "brush.rotation":
                v.setBrushRotation(val % 360.0)
            elif pid == "canvas.rotation":
                c = self._canvas_of(v)
                if c is None:
                    self._note_err("param_set:no_canvas")
                    return False
                c.setRotation(val % 360.0)
            else:
                return False
        except Exception:  # noqa: BLE001
            self._note_err("param_set:%s" % pid)
            return False
        return True

    def _picker(self):
        """读电脑上多功能拾色器当前的形状 / 色彩模型。"""
        now = time.time()
        if self._picker_at and now - self._picker_at < 0.4:
            return dict(self._picker_cache)
        k = Krita.instance()
        raw = ""
        try:
            raw = k.readSetting(PICKER_GROUP, PICKER_KEY, "") or ""
        except Exception:  # noqa: BLE001
            raw = ""
        main = sub = mp = sp = None
        words = [w.strip() for w in raw.split("|")]
        if len(words) == 4:
            try:
                a, b, c, d = [int(w) for w in words]
            except ValueError:
                a = b = c = d = -1
            if 0 <= a < len(PICKER_TYPES):
                main = PICKER_TYPES[a]
            if 0 <= b < len(PICKER_TYPES):
                sub = PICKER_TYPES[b]
            if 0 <= c < len(PICKER_PARAMS):
                mp = PICKER_PARAMS[c]
            if 0 <= d < len(PICKER_PARAMS):
                sp = PICKER_PARAMS[d]

        # 色彩模型：Krita 各版本 key 名不完全统一，能读到哪个算哪个
        model_raw = ""
        for key in ("colorModel", "colorModelDef", "colorSpace"):
            try:
                v = k.readSetting(PICKER_GROUP, key, "") or ""
            except Exception:  # noqa: BLE001
                v = ""
            if v:
                model_raw = v
                break

        out = {
            "raw": raw,
            "main": main,
            "sub": sub,
            "mp": mp,
            "sp": sp,
            "model_raw": model_raw,
        }
        self._picker_cache = dict(out)
        self._picker_at = now
        return out

    def _colorsel_catalog(self):
        """这台 Krita 支持的全部 模型 / 深度 / 特性文件。

        集合基本不变，算一次就够——profiles() 要按 模型×深度 逐个查，
        全查一遍是几十次调用，绝不能放进每帧的 snapshot 里。
        """
        if self._csel_cat is not None:
            return self._csel_cat
        cat = {"models": [], "depths": {}, "profiles": {}}
        try:
            k = Krita.instance()
            for m in k.colorModels():
                if m == "A":
                    continue        # 纯透明度单通道，单独一档，不算色彩模型
                try:
                    ds = list(k.colorDepths(m))
                except Exception:  # noqa: BLE001
                    ds = []
                cat["models"].append(m)
                cat["depths"][m] = ds
                for d in ds:
                    try:
                        cat["profiles"]["%s|%s" % (m, d)] = list(k.profiles(m, d))
                    except Exception:  # noqa: BLE001
                        pass
        except Exception:  # noqa: BLE001
            pass
        self._csel_cat = cat
        return cat

    # ---------- 色板 ----------

    def _pal_dir(self):
        return os.path.join(os.environ.get("APPDATA") or "", "krita", "palettes")

    def _pal_meta(self, path):
        """读 GPL 头里的名字和列数——重写文件时得原样留着，不然电脑端看着会变。"""
        name, cols = None, 8
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as fh:
                for _ in range(10):
                    line = fh.readline()
                    if not line:
                        break
                    low = line.strip().lower()
                    if low.startswith("name:"):
                        name = line.split(":", 1)[1].strip()
                    elif low.startswith("columns:"):
                        try:
                            cols = int(line.split(":", 1)[1].strip())
                        except ValueError:
                            pass
        except Exception:  # noqa: BLE001
            pass
        return name or os.path.splitext(os.path.basename(path))[0], max(1, cols)

    def _gpl_read(self, path):
        out = []
        rx = re.compile(r"^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s|$)")
        try:
            with open(path, "r", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    s = line.strip()
                    if not s or s.startswith("#"):
                        continue
                    if s.lower().startswith(("gimp palette", "name:", "columns:")):
                        continue
                    m = rx.match(line)
                    if m:
                        out.append([int(m.group(1)), int(m.group(2)), int(m.group(3))])
        except Exception:  # noqa: BLE001
            pass
        return out

    def _pal_index(self):
        """id(文件名去扩展名) → {key, name, file}。

        Krita 的 resources() 只认识启动时扫到的那些；刚在手机上新建的 .gpl
        要等下次启动才进服务器的表，所以磁盘上的文件也一并列进来。
        """
        now = time.time()
        if self._pal_idx is not None and now - self._pal_idx_at < 2.0:
            return self._pal_idx
        out = {}
        try:
            res = Krita.instance().resources("palette")
            keys = list(res.keys())
        except Exception:  # noqa: BLE001
            res, keys = {}, []
        for key in keys:
            try:
                r = res[key]
                fn = str(r.filename() or "")
                stem = os.path.splitext(os.path.basename(fn))[0] or str(key)
                out[stem] = {"key": str(key), "name": str(r.name() or stem), "file": fn}
            except Exception:  # noqa: BLE001
                continue
        try:
            files = os.listdir(self._pal_dir())
        except Exception:  # noqa: BLE001
            files = []
        for fn in files:
            stem, ext = os.path.splitext(fn)
            if ext.lower() not in (".gpl", ".kpl") or stem in out:
                continue
            out[stem] = {"key": None, "name": stem, "file": fn}
        self._pal_idx = out
        self._pal_idx_at = now
        return out

    def _sw_rgb(self, sw):
        try:
            mc = sw.color()
        except Exception:  # noqa: BLE001
            return None
        if mc is None:
            return None
        canvas = self._canvas()
        if canvas is not None:
            try:
                qc = mc.colorForCanvas(canvas)
                if qc is not None and qc.isValid():
                    return [int(qc.red()), int(qc.green()), int(qc.blue())]
            except Exception:  # noqa: BLE001
                pass
        # 色板里可能是 CMYK / Lab 的空间，components() 直接读会偏色，
        # toQString() 给的是 sRGB 的 #RRGGBB，最稳
        try:
            s = str(mc.toQString())
            if s.startswith("#") and len(s) >= 7:
                return [int(s[1:3], 16), int(s[3:5], 16), int(s[5:7], 16)]
        except Exception:  # noqa: BLE001
            pass
        return self._mc_to_rgb(mc)

    def _pal_colors(self, pid, fresh=False):
        idx = self._pal_index()
        ent = idx.get(pid)
        if not ent:
            return []
        key = ent.get("key")
        pal = None
        n = None
        if key:
            try:
                from krita import Palette as _Palette
                pal = _Palette(Krita.instance().resources("palette")[key])
                n = pal.numberOfEntries()
            except Exception:  # noqa: BLE001
                pal = None
        cache = self._pal_cache.get(pid)
        if cache is not None and not fresh and (n is None or cache[0] == n):
            return cache[1]
        colors = None
        if pal is not None and n:
            try:
                got = []
                for i in range(n):
                    sw = pal.colorSetEntryByIndex(i)
                    if sw is None or not sw.isValid():
                        continue
                    rgb = self._sw_rgb(sw)
                    if rgb:
                        got.append(rgb)
                colors = got
            except Exception:  # noqa: BLE001
                colors = None
        if colors is None:
            p = os.path.join(self._pal_dir(), ent["file"])
            colors = self._gpl_read(p) if os.path.exists(p) else []
        self._pal_cache[pid] = (len(colors), colors)
        return colors

    def _gpl_write(self, pid, colors):
        """全量重写 .gpl。

        Palette.save() 在这条链路上是坏的（filename 只有 basename，
        相对路径写不出去，永远返回 False），所以持久化自己来。
        """
        ent = self._pal_index().get(pid)
        if not ent:
            return False
        if not str(ent.get("file") or "").lower().endswith(".gpl"):
            return False
        path = os.path.join(self._pal_dir(), ent["file"])
        if os.path.exists(path):
            name, cols = self._pal_meta(path)
        else:
            name, cols = (ent.get("name") or pid), 8
        lines = ["GIMP Palette", "Name: %s" % name, "Columns: %d" % cols, "#"]
        for c in colors:
            lines.append("%3d %3d %3d" % (int(c[0]), int(c[1]), int(c[2])))
        try:
            with open(path, "w", encoding="utf-8", newline="\n") as fh:
                fh.write("\n".join(lines) + "\n")
        except Exception:  # noqa: BLE001
            self._note_err("pal_write")
            return False
        self._pal_cache.pop(pid, None)
        self._pal_idx = None
        return True

    def _pal_live(self, pid):
        """拿到 Krita 那个活着的 Palette 对象——改了它，电脑上的色板面板当场就变。"""
        ent = self._pal_index().get(pid)
        if not ent or not ent.get("key"):
            return None
        try:
            from krita import Palette as _Palette
            return _Palette(Krita.instance().resources("palette")[ent["key"]])
        except Exception:  # noqa: BLE001
            return None

    def _pal_hist(self):
        now = time.time()
        if self._pal_hist_at and now - self._pal_hist_at < 1.0:
            return list(self._pal_hist_val)
        out = []
        try:
            raw = Krita.instance().readSetting("kriboard", PAL_HIST_KEY, "[]") or "[]"
            arr = json.loads(raw) if isinstance(raw, str) else raw
            for c in (arr or [])[:64]:
                if isinstance(c, (list, tuple)) and len(c) >= 3:
                    out.append([int(c[0]), int(c[1]), int(c[2])])
        except Exception:  # noqa: BLE001
            out = []
        self._pal_hist_val = out
        self._pal_hist_at = now
        return list(out)

    def _pal_hist_store(self, lst):
        """历史色彩唯一的落盘口：收口成 0~255 整数、上限 64、写 kritarc、刷缓存。"""
        out = []
        for c in (lst or [])[:64]:
            try:
                out.append([int(c[0]), int(c[1]), int(c[2])])
            except (TypeError, ValueError, IndexError):
                continue
        try:
            Krita.instance().writeSetting("kriboard", PAL_HIST_KEY, json.dumps(out))
        except Exception:  # noqa: BLE001
            pass
        self._pal_hist_val = out
        self._pal_hist_at = time.time()

    def _hist_widget(self):
        """找「多功能拾色器」docker 里那个 KisColorHistory 控件（找不到返回 None）。"""
        try:
            from PyQt5.QtCore import QObject
        except Exception:  # noqa: BLE001
            return None
        try:
            for d in (Krita.instance().dockers() or []):
                try:
                    if str(d.objectName()) != "ColorSelectorNg":
                        continue
                    dw = d.widget()
                    if dw is None:
                        continue
                    for c in dw.findChildren(QObject):
                        if c.metaObject().className() == "KisColorHistory":
                            return c
                except Exception:  # noqa: BLE001
                    continue
        except Exception:  # noqa: BLE001
            pass
        return None

    def _hist_native(self):
        """读 Krita 原生「历史色彩」当前那排颜色（最近用过的排最前），读不到返回 None。

        那排色块就在多功能拾色器里：KisColorHistory 底下一个 QTableView
        （KisColorPatchesTableView），每格 UserRole 存着 QColor，第 0 格是清空按钮的占位。
        Krita 只在一笔真正画完（KisToolPaint::sigPaintingFinished → sigFGColorUsed，
        且前景色自上次用过之后变过）才往里加色 —— 这就是「用了一次」的定义，吸管/换色不算。
        """
        try:
            from PyQt5.QtCore import Qt
            from PyQt5.QtWidgets import QTableView
        except Exception:  # noqa: BLE001
            return None
        try:
            md = self._hist_model
            if md is None:
                now = time.time()
                if now - self._hist_scan_at < 2.0:
                    return None
                self._hist_scan_at = now
                w = self._hist_widget()
                if w is None:
                    return None
                tvs = w.findChildren(QTableView)
                if not tvs:
                    return None
                md = tvs[0].model()
                if md is None:
                    return None
                self._hist_w = w
                self._hist_model = md
            rows, cols = md.rowCount(), md.columnCount()
            if rows <= 0 or cols <= 0:
                return []
            # 摊平顺序照搬 KisColorPatchesTableView::colorPatchAt：
            # 竖排 = 行优先（row*cols+col），横排 = 列优先（col*rows+row）。
            if rows == 1 or cols == 1:
                order = [(r, c) for r in range(rows) for c in range(cols)]
            else:
                try:
                    wgt = self._hist_w
                    vert = wgt.height() >= wgt.width()
                except Exception:  # noqa: BLE001
                    vert = True
                if vert:
                    order = [(r, c) for r in range(rows) for c in range(cols)]
                else:
                    order = [(r, c) for c in range(cols) for r in range(rows)]
            out = []
            for r, c in order:
                v = md.data(md.index(r, c), Qt.UserRole)
                if v is None:
                    continue
                try:
                    out.append([int(v.red()), int(v.green()), int(v.blue())])
                except Exception:  # noqa: BLE001
                    continue
            return out
        except Exception:  # noqa: BLE001
            # 控件被销毁 / 重建（切窗口、重开 docker）→ 清缓存，2s 后重找
            self._hist_w = None
            self._hist_model = None
            return None

    def _hist_migrate(self):
        """旧版「选中即记」攒下的历史一笔清掉（只做一次）；之后历史只来自真正用过的颜色。"""
        try:
            ver = str(Krita.instance().readSetting("kriboard", PAL_HIST_VER_KEY, "") or "")
            if ver == PAL_HIST_VER:
                return
            Krita.instance().writeSetting("kriboard", PAL_HIST_VER_KEY, PAL_HIST_VER)
        except Exception:  # noqa: BLE001
            return
        self._pal_hist_store([])

    def _hist_sync(self):
        """把 Krita 原生历史色彩同步进 kriboard 的历史（每次 snapshot 调一次，在主线程跑）。

        * 原生列表非空 → 历史 = 原生列表（顺序照抄）+ kritarc 里以前真用过、
          这轮还没重新用到的旧颜色（跨会话保留）；
        * 本会话里见过原生非空、现在却空了 → 用户在 Krita 点了「清空历史色彩」，这边跟着清；
        * 刚重启 Krita 原生本来就是空的 → 不动 kritarc，历史继续显示以前的记录。
        """
        self._hist_migrate()
        cur = self._hist_native()
        if cur is None:
            return
        if not cur:
            # Krita 的 redraw 是先 clear() 再逐格填，12Hz 轮询偶尔会撞上半截空表，
            # 连续空 0.35s 以上才当真。
            now = time.time()
            if not self._hist_empty_at:
                self._hist_empty_at = now
                return
            if now - self._hist_empty_at < 0.35:
                return
        else:
            self._hist_empty_at = 0.0
        if cur:
            self._hist_has_seen = True
            old = self._pal_hist()
            merged = [list(c) for c in cur]
            for c in old:
                if not any(_rgb_near(c, n) for n in cur):
                    merged.append([int(c[0]), int(c[1]), int(c[2])])
            merged = merged[:64]
            if merged != old:
                self._pal_hist_store(merged)
        elif self._hist_has_seen:
            # Krita 那边的「清空历史色彩」被点了
            self._hist_has_seen = False
            if self._pal_hist():
                self._pal_hist_store([])

    def _pal_current(self):
        if self._pal_id:
            return self._pal_id
        saved = ""
        try:
            saved = str(Krita.instance().readSetting("kriboard", PAL_CUR_KEY, "") or "")
        except Exception:  # noqa: BLE001
            saved = ""
        idx = self._pal_index()
        if saved and (saved == "*hist" or saved in idx):
            self._pal_id = saved
        elif "default" in idx:
            # 没选过就落到 Default：Krita 装机自带的那个，认得的人最多
            self._pal_id = "default"
        elif idx:
            self._pal_id = sorted(idx.keys())[0]
        else:
            self._pal_id = "*hist"
        return self._pal_id

    def _pal(self):
        idx = self._pal_index()
        pid = self._pal_current()
        if pid != "*hist" and pid not in idx:
            pid = "*hist" if not idx else sorted(idx.keys())[0]
            self._pal_id = pid
        hist = self._pal_hist()
        if pid == "*hist":
            colors, name = hist, "历史色彩"
        else:
            colors = self._pal_colors(pid)
            name = idx[pid]["name"]
        return {
            "id": pid,
            "name": name,
            "n": len(colors),
            # 手机上一屏最多 4×4 格、每格四块，多推没用
            "colors": colors[:64],
            "hist": hist,
            "list": [{"id": k, "name": v["name"]}
                     for k, v in sorted(idx.items(), key=lambda kv: kv[1]["name"].lower())],
        }

    def _pal_new(self, name):
        d = self._pal_dir()
        base = re.sub(r"[^\w\u4e00-\u9fff-]+", "-", name).strip("-") or "palette"
        stem, n = base, 2
        while os.path.exists(os.path.join(d, stem + ".gpl")):
            stem = "%s-%d" % (base, n)
            n += 1
        path = os.path.join(d, stem + ".gpl")
        try:
            with open(path, "w", encoding="utf-8", newline="\n") as fh:
                fh.write("GIMP Palette\nName: %s\nColumns: 8\n#\n" % name)
        except Exception:  # noqa: BLE001
            self._note_err("pal_new")
            return False
        self._pal_idx = None
        self._pal_id = stem
        try:
            Krita.instance().writeSetting("kriboard", PAL_CUR_KEY, stem)
        except Exception:  # noqa: BLE001
            pass
        return True

    def _pal_cmd(self, act, value):
        if act == "sel":
            pid = str(value or "")
            if pid == "*hist" or pid in self._pal_index():
                self._pal_id = pid
                try:
                    Krita.instance().writeSetting("kriboard", PAL_CUR_KEY, pid)
                except Exception:  # noqa: BLE001
                    pass
                return True
            return False
        if act == "use":
            rgb = _as_rgb(value)
            if not rgb:
                return False
            # 记历史统一交给 color_set：颜色真落到 Krita 上了才记，不重复写两份
            self.color_set(rgb)
            return True
        pid = self._pal_current()
        if act == "add":
            rgb = _as_rgb(value)
            if not rgb or pid == "*hist":
                return False
            colors = self._pal_colors(pid, fresh=True)
            colors.append(rgb)
            self._gpl_write(pid, colors)
            self._pal_live_add(pid, rgb)
            return True
        if act == "del":
            if pid == "*hist":
                return False
            try:
                i = int(value)
            except (TypeError, ValueError):
                return False
            colors = self._pal_colors(pid, fresh=True)
            if i < 0 or i >= len(colors):
                return False
            colors.pop(i)
            self._gpl_write(pid, colors)
            self._pal_live_del(pid, i)
            return True
        if act == "new":
            return self._pal_new(str(value or "色板"))
        return False

    def _pal_live_add(self, pid, rgb):
        pal = self._pal_live(pid)
        if pal is None:
            return False
        try:
            from krita import Swatch as _Swatch
            sw = _Swatch()
            mc = ManagedColor("RGBA", "U8", "sRGB-elle-V2-srgbtrc.icc")
            mc.setComponents([rgb[0] / 255.0, rgb[1] / 255.0, rgb[2] / 255.0, 1.0])
            sw.setColor(mc)
            sw.setName("#%02X%02X%02X" % (rgb[0], rgb[1], rgb[2]))
            pal.addEntry(sw, "")
            return True
        except Exception:  # noqa: BLE001
            return False

    def _pal_live_del(self, pid, i):
        pal = self._pal_live(pid)
        if pal is None:
            return False
        try:
            pal.removeEntry(int(i), "")
            return True
        except Exception:  # noqa: BLE001
            return False

    def _colorsel(self):
        """量化拾色器（Specific Color Selector）在电脑上的当前色彩空间。

        色彩空间本身不写 kritarc（见常量区的注释），所以当前值取文档的——
        Krita 那个面板默认就是链在图层/文档色彩空间上的。
        """
        now = time.time()
        if self._csel_at and now - self._csel_at < 2.0:
            return dict(self._csel_cache)

        out = {
            "model": None, "depth": None, "profile": None,
            "pct": False, "hsx": "HSV", "use_hsx": False, "alpha": False, "gamma": 2.2,
        }
        doc = self._doc()
        if doc is not None:
            # 注意用 getattr：老版本 / 假 Krita 上可能整个属性都没有，
            # 写成 doc.colorModel 会在 try 外面就抛
            for key, name in (("model", "colorModel"), ("depth", "colorDepth"),
                              ("profile", "colorProfile")):
                try:
                    out[key] = getattr(doc, name)()
                except Exception:  # noqa: BLE001
                    pass

        try:
            k = Krita.instance()
        except Exception:  # noqa: BLE001
            k = None

        if k is not None:
            try:
                out["gamma"] = clamp(float(k.readSetting(
                    "advancedColorSelector", "gamma", "2.2") or 2.2), 0.1, 10.0)
            except Exception:  # noqa: BLE001
                pass
            for key, name in (("pct", CSEL_PCT_KEY), ("use_hsx", CSEL_USEHSX_KEY)):
                try:
                    v = k.readSetting("", name, "false") or "false"
                    out[key] = str(v).strip().lower() in ("1", "true", "yes")
                except Exception:  # noqa: BLE001
                    pass
            try:
                idx = int(k.readSetting("", CSEL_HSX_KEY, "0") or 0)
                if 0 <= idx < len(CSEL_HSX_MODES):
                    out["hsx"] = CSEL_HSX_MODES[idx]
            except Exception:  # noqa: BLE001
                pass

        # 刚 reload / 窗口还没就绪时会读不到文档，这种情况别缓存，
        # 否则手机端要空等两秒才等到色彩空间
        if out["model"] is not None:
            self._csel_cache = dict(out)
            self._csel_at = now
        return out

    def _read_max_brush_size(self):
        """读 Krita 配置里的「最大笔刷大小」。

        就是 Settings → Configure Krita → 常规里那个 maximumBrushSize，
        存在 kritarc 里。用户改它就是为了限制笔刷能开多大，手机端必须跟着走，
        不能自己拿 2000 拍脑袋。读不到才退回 2000。
        """
        try:
            raw = Krita.instance().readSetting("", "maximumBrushSize", "")
            n = int(float(raw))
            if n > 0:
                return n
        except Exception:  # noqa: BLE001
            pass
        return BRUSH_SIZE_MAX

    def snapshot(self):
        v = self._view()
        doc = self._doc()
        # 没开文档时别去读笔刷值，读到的是 0，会把手机上的旋钮拽到底
        if v is not None and doc is not None:
            try:
                self._brush["size"] = int(v.brushSize())
            except Exception:  # noqa: BLE001
                pass
            try:
                self._brush["opacity"] = int(round(v.paintingOpacity() * 100))
            except Exception:  # noqa: BLE001
                pass
            try:
                self._brush["flow"] = int(round(v.paintingFlow() * 100))
            except Exception:  # noqa: BLE001
                pass
            try:
                from . import native_color
                self._color_native = native_color.read_color(
                    v.foregroundColor(),
                    self._color_native["hsx"][0] if self._color_native else None)
            except Exception:  # noqa: BLE001
                self._color_native = None
            c = self._read_color()
            if c is not None:
                self._color = c
                self._color_ok = True
                # 换前景色不算用；历史色彩只在 snapshot 末尾跟 Krita 原生历史对（_hist_sync）

        # 上限 = max(Krita 配置的最大笔刷, 当前笔刷)。
        # 不乘 1.1、不落盘：乘系数会让手机每拖一次都把上限顶高一截，最后能滑到上万。
        self._size_max = float(max(self._read_max_brush_size(), self._brush["size"]))
        ranges = {
            "size": [1, int(self._size_max)],
            "opacity": [0, 100],
            "flow": [0, 100],
        }

        layers = self._collect()
        sig = 0
        active_id = None
        for item in layers:
            if item.get("active"):
                active_id = item["id"]
            # 界面显示得出来的东西都要进签名，否则「锁定」这类改动在服务器看来
            # 什么都没变，就不会推新的图层树，手机端也就永远看不到反馈。
            # depth 必须进来：把图层拖进/拖出组时，id、名字、可见性全都没变，
            # 只有缩进层级变了，签名不变的话手机端会认为图层树没动，列表不刷新。
            sig = (sig * 131 + hash((
                item["id"], item["name"], item["visible"], item["opacity"], item["mode"],
                item.get("locked"), item.get("alpha_locked"), item.get("inherit_alpha"),
                item.get("collapsed"), item.get("group"), item.get("depth"),
            ))) & 0xFFFFFFFF
        sig = (sig * 131 + hash(active_id)) & 0xFFFFFFFF
        self._cache_layers = layers
        self._cache_rev = sig
        self._cache_at = time.time()

        # 历史色彩只认 Krita 真正用过的颜色：每帧对一下原生历史色彩控件（见 _hist_sync）
        self._hist_sync()

        return {
            "brush": dict(self._brush),
            "params": self._read_params(v),
            "range": ranges,
            "color": list(self._color),
            "color_ok": self._color_ok,
            # Krita 前景色的实际浮点分量。8 位 color 仅供显示，不能拿它反推色相。
            "color_hsx": list(self._color_native["hsx"]) if self._color_native else None,
            "color_rgbf": list(self._color_native["rgbf"]) if self._color_native else None,
            "native_precise": bool(self._color_native and self._color_native.get("native_precise")),
            "foreground_depth": self._color_native.get("foreground_depth") if self._color_native else None,
            "focus": self._focus,
            "doc": {
                "name": doc.name(),
                "w": doc.width(),
                "h": doc.height(),
            } if doc is not None else None,
            "layers_rev": sig,
            "active_layer": active_id,
            "picker": self._picker(),
            "colorsel": self._colorsel(),
            "pal": self._pal(),
            "preset": self._cur_preset_name(v),
        }

    @staticmethod
    def _cur_preset_name(view):
        """当前笔刷预设名。笔刷板用它点亮对应的格子，取不到就算了。

        Krita 在后台时 activeWindow().activeView() 会是 None，但用户此刻
        多半就在手机上看这一页 —— 所以再翻一遍所有窗口的 views() 兜底。
        """
        try:
            v = view
            if v is None:
                for w in Krita.instance().windows():
                    vs = w.views()
                    if vs:
                        v = vs[0]
                        break
            p = v.currentBrushPreset() if v is not None else None
            return p.name() if p is not None else None
        except Exception:  # noqa: BLE001
            return None

    def layers(self):
        if time.time() - self._cache_at > 2.0:
            self._collect()
        active = None
        items = []
        for item in self._cache_layers:
            row = dict(item)
            if row.get("active"):
                active = row["id"]
            row.pop("active", None)
            items.append(row)
        # 诊断用：把这一版图层树落到临时文件（缩略图之前，避免 base64 撑爆）。
        # 手机端抽屉每拉一次列表就覆盖一次，方便外面直接读结构确认层级。
        try:
            import json as _json
            _dump = os.path.join(os.environ.get("TEMP", "."), "kriboard_layers_dump.json")
            with open(_dump, "w", encoding="utf-8") as _f:
                _json.dump(items, _f, ensure_ascii=False, indent=1)
        except Exception:  # noqa: BLE001
            pass
        return {"revision": self._cache_rev, "list": self._attach_thumbs(items), "active": active}

    def _attach_thumbs(self, items):
        if not IN_KRITA:
            return items
        limit = 24
        for row in items[:limit]:
            node = self._find(row["id"])
            if node is None:
                continue
            try:
                img = node.thumbnail(48, 48)
                if img is None or img.isNull():
                    continue
                ba = QByteArray()
                buf = QBuffer(ba)
                buf.open(QIODevice.WriteOnly)
                img.save(buf, "PNG")
                buf.close()
                row["thumb"] = "data:image/png;base64," + bytes(ba.toBase64()).decode("ascii")
            except Exception:  # noqa: BLE001
                continue
        return items

    # -- 写入 ------------------------------------------------------

    def brush_set(self, key, value):
        v = self._view()
        if v is None:
            return
        try:
            if key == "size":
                v.setBrushSize(int(clamp(value, 1, self._size_max)))
            elif key == "opacity":
                v.setPaintingOpacity(clamp(value, 0, 100) / 100.0)
            elif key == "flow":
                v.setPaintingFlow(clamp(value, 0, 100) / 100.0)
        except Exception:  # noqa: BLE001
            pass

    def brush_step(self, key, delta):
        # 抓手走这条已经注册好的高频增量通道（server.py 的 op 表不热重载，
        # 新增一条 op 就得重启 Krita，而用户手里有没保存的画）。
        # 'pan.x' / 'pan.y' 在这里分流到滚动条，别当成笔刷参数。
        if key == "pan.x":
            return self.canvas_pan(delta, 0)
        if key == "pan.y":
            return self.canvas_pan(0, delta)
        cur = self._brush.get(key, 0)
        self.brush_set(key, cur + delta)

    def color_set(self, rgb):
        # 兼容正在运行、尚未重启的 server：颜色包可通过 rgb 字段携带原生分量。
        if isinstance(rgb, dict):
            return self.color_set_hsx(rgb.get("model"), rgb.get("vals"))
        if not rgb:
            return
        rgb = [int(clamp(c, 0, 255)) for c in rgb]
        v = self._view()
        if v is None:
            return

        ok = False
        canvas = self._canvas()

        # 正路：从 QColor 经画布色彩空间转换，避免直接写分量导致偏色
        if ManagedColor is not None and canvas is not None:
            try:
                v.setForeGroundColor(
                    ManagedColor.fromQColor(QColor(rgb[0], rgb[1], rgb[2]), canvas))
                ok = True
            except Exception:  # noqa: BLE001
                ok = False

        # 退路：改当前 ManagedColor 的分量
        if not ok:
            try:
                mc = v.foregroundColor()
                comps = list(mc.components())
                alpha = comps[3] if len(comps) > 3 else 1.0
                mc.setComponents([rgb[0] / 255.0, rgb[1] / 255.0, rgb[2] / 255.0, alpha])
                v.setForeGroundColor(mc)
                ok = True
            except Exception:  # noqa: BLE001
                ok = False

        if ok:
            self._color = list(rgb)
            self._color_ok = True
            # 这里只改前景色，不记历史：等真的画下一笔，Krita 自己会把它收进历史色彩

    def color_set_hsx(self, model, vals):
        """松手一次：Krita 原生 HSX 分量 → 浮点前景色 → 实际分量验收。"""
        from . import native_color
        model = str(model or "HSV").upper()
        if model not in native_color.HSX_MODELS:
            raise ValueError("不支持的 HSX 模型: %s" % model)
        v = self._view()
        if v is None:
            return False
        old = v.foregroundColor()
        try:
            gamma = float(Krita.instance().readSetting("advancedColorSelector", "gamma", "2.2") or 2.2)
        except Exception:  # noqa: BLE001
            gamma = 2.2
        mc, rgb, document_depth = native_color.make_color(model, vals, old, self._canvas(), gamma)
        v.setForeGroundColor(mc)
        actual = native_color.read_color(v.foregroundColor(), float(vals[0]))
        if not actual:
            raise RuntimeError("Krita 未接受原生颜色")
        # 不支持 F32 的版本明确报错，不能偷偷退回 U8 再宣称精确。
        if not actual.get("native_precise"):
            v.setForeGroundColor(old)
            raise RuntimeError("当前 Krita 未保留浮点前景色，无法保证零量化漂移")
        actual["hue_error_deg"] = ((actual["hsx"][0] - float(vals[0]) + 0.5) % 1.0 - 0.5) * 360.0
        actual["requested_model"] = model
        actual["requested"] = [float(x) for x in vals[:3]]
        actual["document_depth"] = document_depth
        self._color_native = actual
        self._color = list(actual["rgb"])
        self._color_ok = True
        # 松手只是选了色，不算用过；真画下去之后由 _hist_sync 从 Krita 原生历史里同步进来
        return actual

    def layer_select(self, lid):
        node = self._find(lid)
        doc = self._doc()
        if node is None or doc is None:
            return
        try:
            doc.setActiveNode(node)
        except Exception:  # noqa: BLE001
            pass

    def layer_set(self, lid, props):
        node = self._find(lid)
        doc = self._doc()
        if node is None or doc is None:
            return
        changed = False
        try:
            if "opacity" in props:
                self._set_opacity(node, props["opacity"])
                changed = True
            if "visible" in props:
                node.setVisible(bool(props["visible"]))
                changed = True
            if "mode" in props and props["mode"]:
                node.setBlendingMode(str(props["mode"]))
                changed = True
            if "name" in props and props["name"]:
                node.setName(str(props["name"])[:120])
                changed = True
            if "locked" in props:
                node.setLocked(bool(props["locked"]))
                changed = True
            if "alpha_locked" in props:
                node.setAlphaLocked(bool(props["alpha_locked"]))
                changed = True
            if "inherit_alpha" in props:
                node.setInheritAlpha(bool(props["inherit_alpha"]))
                changed = True
            if "collapsed" in props:
                node.setCollapsed(bool(props["collapsed"]))
                changed = True
        except Exception:  # noqa: BLE001
            pass
        if changed:
            self._refresh(doc)
            self._cache_at = 0.0

    def layer_op(self, op, lid):
        node = self._find(lid)
        doc = self._doc()
        if node is None or doc is None:
            return
        try:
            if op == "duplicate":
                new = node.duplicate()
                parent = node.parentNode()
                if parent is not None:
                    parent.addChildNode(new, node)
            elif op == "remove":
                node.remove()
            elif op == "raise":
                self._move_node(node, True)
            elif op == "lower":
                self._move_node(node, False)
            elif op == "merge":
                merged = node.mergeDown()
                if merged is not None:
                    doc.setActiveNode(merged)
        except Exception:  # noqa: BLE001
            self._note_err("layer_op:%s" % op)
        self._refresh(doc)
        self._cache_at = 0.0

    # -- 图层批量 / 移动（走 param.set 的 layer. 前缀） --------------

    def _layer_cmd(self, action, arg):
        arg = arg if isinstance(arg, dict) else {}
        doc = self._doc()
        if doc is None:
            return False
        ids = [str(x) for x in (arg.get("ids") or [])]
        try:
            if action == "move":
                self._layer_move(doc, arg.get("id"), arg.get("above"), arg.get("parent"), bool(arg.get("bottom")))
            elif action == "merge":
                self._layer_merge(doc, ids)
            elif action == "group":
                self._layer_group(doc, ids)
            elif action == "del":
                for lid in ids:
                    node = self._find(lid)
                    if node is not None:
                        node.remove()
            elif action == "setorder":
                # 实验用：按给定 id 列表直接 setChildNodes，看它到底按哪个方向解释。
                parent = doc.rootNode()
                want = []
                for lid in ids:
                    n = self._find(lid)
                    if n is not None:
                        want.append(n)
                parent.setChildNodes(want)
                self._diag = {"sent": [n.name() for n in want],
                              "after_bottom_up": [n.name() for n in parent.childNodes()]}
                return True
            elif action == "pandump":
                # 多画布时抓手只认第一块画布：把窗口/视图/滚动条的归属关系全倒出来。
                self._diag = self._pan_dump()
                return True
            elif action == "activate":
                # 测试用：按名字切画布，验证抓手会不会跟着当前画布走。
                # 注意 setActive() 在 View 上，Document 没有这个方法。
                want = str(arg.get("name") or "")
                idx = arg.get("index")
                self._diag = {"enter": True, "arg": arg}
                w = Krita.instance().activeWindow()
                vs = w.views() if w is not None else []
                names = []
                for n, v in enumerate(vs):
                    try:
                        nm = v.document().name()
                        names.append(nm)
                        hit = (idx is not None and int(idx) == n) or (nm == want)
                        if hit:
                            # PyKrita 的 Window/View 都没有 activate 方法，
                            # 但 Krita 是 MDI，直接让 QMdiArea 换活动子窗口。
                            how = ""
                            try:
                                from PyQt5.QtWidgets import QMdiArea

                                area = w.qwindow().findChild(QMdiArea)
                                subs = area.subWindowList() if area is not None else []
                                if n < len(subs):
                                    area.setActiveSubWindow(subs[n])
                                    how = "setActiveSubWindow"
                                else:
                                    how = "no_sub_%d_of_%d" % (n, len(subs))
                            except Exception as exc1:  # noqa: BLE001
                                how = "%s: %s" % (type(exc1).__name__, exc1)
                            self._diag = {"activated": nm, "index": n, "how": how}
                            return True
                    except Exception:  # noqa: BLE001
                        pass
                self._diag = {"activated": None, "want": want, "idx": idx,
                              "arg": arg, "names": names}
                return False
            elif action == "tools2":
                # 找工具箱里真正的「橡皮擦」工具按钮（不是 bnEraser 那个改预设的）。
                from PyQt5.QtWidgets import QAbstractButton

                w = Krita.instance().activeWindow()
                qw = w.qwindow() if w is not None else None
                hits = []
                for b in (qw.findChildren(QAbstractButton) if qw is not None else []):
                    try:
                        nm = b.objectName() or ""
                        tp = b.toolTip() or ""
                        tx = b.text() or ""
                        blob = (nm + " " + tp + " " + tx).lower()
                        if ("eras" in blob) or ("橡皮" in blob) or ("擦除" in blob):
                            hits.append({
                                "cls": b.metaObject().className(), "obj": nm,
                                "tip": tp[:70], "text": tx[:30], "checked": b.isChecked(),
                            })
                    except Exception:  # noqa: BLE001
                        continue
                self._diag = {"hits": hits}
                return True
            elif action == "tools3":
                # 工具箱按钮到底长什么样：类名 + objectName + toolTip 全列。
                from PyQt5.QtWidgets import QAbstractButton

                w = Krita.instance().activeWindow()
                qw = w.qwindow() if w is not None else None
                rows = []
                for b in (qw.findChildren(QAbstractButton) if qw is not None else []):
                    try:
                        cls = b.metaObject().className()
                        nm = b.objectName() or ""
                        if "toolbox" in cls.lower() or "tool" in nm.lower() or "Tool" in nm:
                            rows.append({"cls": cls, "obj": nm,
                                         "tip": (b.toolTip() or "")[:50]})
                    except Exception:  # noqa: BLE001
                        continue
                self._diag = {"n": len(rows), "rows": rows[:100]}
                return True
            elif action == "acts2":
                # 找「橡皮擦预设」相关的 action：Krita 的 E 键到底是哪一条。
                out = []
                for a in (Krita.instance().actions() or []):
                    try:
                        aid = a.objectName() or ""
                        tx = a.text() or ""
                        blob = (aid + " " + tx).lower()
                        if ("eras" in blob) or ("橡皮" in blob) or ("擦" in blob) \
                                or ("preset" in blob) or ("预设" in blob):
                            out.append({"id": aid, "text": tx[:50]})
                    except Exception:  # noqa: BLE001
                        continue
                self._diag = {"n": len(out), "acts": out[:80]}
                return True
            elif action == "presetnow":
                # 当前笔刷预设名：验证橡皮擦到底是「换预设」还是「改预设」。
                v = self._view()
                out = {"name": None}
                try:
                    p = v.currentBrushPreset() if v is not None else None
                    out["name"] = p.name() if p is not None else None
                except Exception as exc:  # noqa: BLE001
                    out["err"] = "%s: %s" % (type(exc).__name__, exc)
                self._diag = out
                return True
            elif action == "presets2":
                # 预设到底能不能当 Resource 用：类型、元素、方法全倒出来。
                k = Krita.instance()
                out = {}
                try:
                    res = k.resources("preset")
                    out["type"] = str(type(res))
                    out["len"] = len(res) if hasattr(res, "__len__") else None
                    sample = None
                    if isinstance(res, dict):
                        items = list(res.items())[:3]
                        out["sample"] = [(str(a), str(type(b))) for a, b in items]
                        sample = items[0][1] if items else None
                        out["keys"] = [str(a) for a, _ in list(res.items())[:6]]
                    else:
                        seq = list(res)
                        out["sample"] = [str(type(x)) for x in seq[:3]]
                        sample = seq[0] if seq else None
                        out["first"] = str(seq[0]) if seq else None
                    if sample is not None:
                        out["res_dir"] = [n for n in dir(sample) if not n.startswith("_")][:90]
                        try:
                            out["res_name"] = sample.name()
                        except Exception as exc:  # noqa: BLE001
                            out["res_name_err"] = "%s: %s" % (type(exc).__name__, exc)
                except Exception as exc:  # noqa: BLE001
                    out["err"] = "%s: %s" % (type(exc).__name__, exc)
                for fn in ("resourceTags", "resource", "resources"):
                    out[fn] = hasattr(k, fn)
                v = self._view()
                out["view_set_preset"] = hasattr(v, "setCurrentBrushPreset") if v else None
                try:
                    cur = v.currentBrushPreset() if v else None
                    out["cur_name"] = cur.name() if cur else None
                    out["cur_cls"] = str(type(cur))
                except Exception as exc:  # noqa: BLE001
                    out["cur_err"] = "%s: %s" % (type(exc).__name__, exc)
                self._diag = out
                return True
            elif action == "methods":
                # 看看 Node 到底有没有「插到某个位置」的方法。
                node = self._find(arg.get("id")) or doc.rootNode()
                names = []
                for n in dir(node):
                    if n.startswith("_"):
                        continue
                    names.append(n)
                self._diag = {
                    "methods": [n for n in names if any(k in n.lower() for k in ("move", "insert", "raise", "lower", "order", "index", "pos", "child"))],
                    "all": names,
                }
                return True
            elif action == "restypes":
                # resources() 到底有哪些类型、各多少个
                out = {}
                k = Krita.instance()
                try:
                    d = k.resources()
                    out["types"] = {str(kk): len(vv) for kk, vv in d.items()}
                except Exception as exc:  # noqa: BLE001
                    out["err"] = "%s: %s" % (type(exc).__name__, exc)
                try:
                    p = k.resources("preset")
                    out["preset_n"] = len(p)
                    out["preset_names"] = [r.name() for r in p][:40]
                except Exception as exc:  # noqa: BLE001
                    out["preset_err"] = "%s: %s" % (type(exc).__name__, exc)
                self._diag = out
                return True
            elif action == "tools":
                # 所有跟工具切换有关的 action
                out = []
                for a in Krita.instance().actions():
                    try:
                        nm = a.objectName() or ""
                        tx = a.text() or ""
                        if ("KisTool" in nm) or ("tool" in nm.lower()) or ("工具" in tx):
                            out.append({"obj": nm, "text": tx})
                    except Exception:  # noqa: BLE001
                        continue
                self._diag = {"tools": out}
                return True
            elif action == "mergetest":
                # 在临时文档上验证「连吸多个」这条路走不走得通
                k = Krita.instance()
                orig = None
                try:
                    orig = k.activeDocument()
                except Exception:  # noqa: BLE001
                    orig = None
                doc2 = None
                out = {}
                try:
                    doc2 = k.createDocument(64, 64, "kbtmp2", "RGBA", "U8", "sRGB built-in", False)
                except Exception as exc:  # noqa: BLE001
                    self._diag = {"err": "create:%s" % exc}
                    return False
                try:
                    root = doc2.rootNode()
                    for nm in ("A", "B", "C", "D"):
                        nn = doc2.createNode(nm, "paintlayer")
                        root.addChildNode(nn, None)
                    out["before"] = [n.name() for n in root.childNodes()]
                    ids = [self._uid(n) for n in reversed(root.childNodes())
                           if n.name() != "背景"]
                    out["order_top_down"] = ids
                    head = ids[0]
                    p = len(root.childNodes()) - 1
                    steps = []
                    for _ in range(len(ids) - 1):
                        kids = list(root.childNodes())
                        if p < 1 or p >= len(kids):
                            steps.append({"err": "pos", "p": p, "n": len(kids)})
                            break
                        try:
                            ret = bool(kids[p].mergeDown())
                        except Exception as exc:  # noqa: BLE001
                            steps.append({"err": str(exc)})
                            break
                        steps.append({"ret": ret, "p": p, "count": len(root.childNodes())})
                        p -= 1
                    out["steps"] = steps
                    out["after"] = [n.name() for n in root.childNodes()]
                finally:
                    try:
                        doc2.close()
                    except Exception:  # noqa: BLE001
                        pass
                    if orig is not None:
                        try:
                            orig.setActive()
                        except Exception:  # noqa: BLE001
                            pass
                self._diag = out
                return True
            elif action == "buttons":
                # 擦除模式按钮不是 QAction，是 Tool Options 上的 QToolButton，
                # 直接在按钮树里按名字/提示文字捞。
                out = []
                try:
                    from PyQt5.QtWidgets import QAbstractButton
                except Exception as exc:  # noqa: BLE001
                    self._diag = {"err": "import:%s" % exc}
                    return False
                w = Krita.instance().activeWindow()
                qw = w.qwindow() if w is not None else None
                if qw is None:
                    self._diag = {"err": "no qwindow"}
                    return False
                for b in qw.findChildren(QAbstractButton):
                    try:
                        nm = b.objectName() or ""
                        tx = b.text() or ""
                        tp = b.toolTip() or ""
                        blob = (nm + " " + tx + " " + tp).lower()
                        if ("eras" in blob) or ("橡皮" in blob) or ("擦除" in blob):
                            out.append({"cls": type(b).__name__, "obj": nm,
                                        "text": tx, "tip": tp[:80],
                                        "checked": bool(b.isChecked()) if hasattr(b, "isChecked") else None})
                    except Exception:  # noqa: BLE001
                        continue
                self._diag = {"n": len(out), "hits": out}
                return True
            elif action == "clickbtn":
                # 点一下某个按钮（用来验证擦除模式能不能切）
                try:
                    from PyQt5.QtWidgets import QAbstractButton
                except Exception as exc:  # noqa: BLE001
                    self._diag = {"err": "import:%s" % exc}
                    return False
                want = arg.get("obj") or ""
                w = Krita.instance().activeWindow()
                qw = w.qwindow() if w is not None else None
                hit = None
                if qw is not None:
                    for b in qw.findChildren(QAbstractButton):
                        try:
                            if (b.objectName() or "") == want:
                                hit = b
                                break
                        except Exception:  # noqa: BLE001
                            continue
                if hit is None:
                    self._diag = {"err": "not found: %s" % want}
                    return False
                before = bool(hit.isChecked()) if hasattr(hit, "isChecked") else None
                try:
                    hit.click()
                    ok = True
                except Exception as exc:  # noqa: BLE001
                    ok = False
                    self._diag = {"err": "click:%s" % exc}
                after = bool(hit.isChecked()) if hasattr(hit, "isChecked") else None
                self._diag = {"clicked": ok, "before": before, "after": after,
                              "obj": want, "text": hit.text() if hit else None}
                return True
            elif action == "resourcefrom":
                # 从预设名拿到能喂给 setCurrentBrushPreset 的 Resource 对象
                out = {}
                nm = arg.get("name") or "a) Eraser Circle"
                k = Krita.instance()
                # 1) resources(type, True)
                try:
                    r2 = k.resources("preset", True)
                    out["with_hidden_n"] = len(r2)
                    out["with_hidden_t0"] = type(r2[0]).__name__ if r2 else None
                except Exception as exc:  # noqa: BLE001
                    out["with_hidden_err"] = "%s: %s" % (type(exc).__name__, exc)
                # 2) Krita.instance().resource(type, name)
                try:
                    one = k.resource("preset", nm)
                    out["resource_one_t"] = type(one).__name__
                    out["resource_one_name"] = getattr(one, "name", lambda: None)()
                except Exception as exc:  # noqa: BLE001
                    out["resource_one_err"] = "%s: %s" % (type(exc).__name__, exc)
                # 3) Resource(type, name)
                try:
                    from krita import Resource as KRes
                    r3 = KRes("preset", nm)
                    out["ctor_t"] = type(r3).__name__
                    out["ctor_name"] = getattr(r3, "name", lambda: None)()
                    v = self._view()
                    if v is not None:
                        v.setCurrentBrushPreset(r3)
                        after = v.currentBrushPreset()
                        out["ctor_set_ok"] = True
                        out["ctor_after"] = getattr(after, "name", lambda: None)()
                except Exception as exc:  # noqa: BLE001
                    out["ctor_err"] = "%s: %s" % (type(exc).__name__, exc)
                self._diag = out
                return True
            elif action == "trypreset":
                # 试试 setCurrentBrushPreset 到底吃什么类型，测完切回来。
                out = {}
                v = self._view()
                if v is None:
                    self._diag = {"err": "no view"}
                    return False
                cur = None
                try:
                    cur = v.currentBrushPreset()
                    out["cur_type"] = type(cur).__name__
                    out["cur_name"] = getattr(cur, "name", lambda: None)()
                except Exception as exc:  # noqa: BLE001
                    out["cur_err"] = "%s: %s" % (type(exc).__name__, exc)
                nm = arg.get("name")
                if nm:
                    try:
                        v.setCurrentBrushPreset(nm)
                        out["set_str_ok"] = True
                    except Exception as exc:  # noqa: BLE001
                        out["set_str_err"] = "%s: %s" % (type(exc).__name__, exc)
                    try:
                        after = v.currentBrushPreset()
                        out["after_name"] = getattr(after, "name", lambda: None)()
                        out["after_type"] = type(after).__name__
                    except Exception as exc:  # noqa: BLE001
                        out["after_err"] = str(exc)
                if cur is not None:
                    try:
                        v.setCurrentBrushPreset(cur)
                        out["restored"] = True
                    except Exception as exc:  # noqa: BLE001
                        out["restore_err"] = "%s: %s" % (type(exc).__name__, exc)
                self._diag = out
                return True
            elif action == "presets":
                # 列出所有笔刷预设。注意：Krita 5.2 的 resources("preset")
                # 返回的是**字符串**数组（预设名），不是 Resource 对象——
                # 之前按 r.name() 取，直接 AttributeError，所以橡皮一直没切成。
                names = []
                try:
                    for r in Krita.instance().resources("preset"):
                        if isinstance(r, str):
                            names.append(r)
                        else:
                            try:
                                names.append(r.name())
                            except Exception:  # noqa: BLE001
                                continue
                except Exception as exc:  # noqa: BLE001
                    self._diag = {"err": "%s: %s" % (type(exc).__name__, exc)}
                    return False
                hit = [n for n in names if ("eras" in n.lower()) or ("橡皮" in n) or ("擦除" in n) or ("擦掉" in n)]
                self._diag = {"total": len(names), "hits": hit, "names": names}
                return True
            elif action == "erasemode":
                # 擦除模式（Erase Mode）不是 Krita.instance().actions() 里的东西，
                # 它是挂在窗口上的 QAction，得从 QObject 树里扒。
                out = {}
                QAction = None
                for mod, nm in (("PyQt5.QtWidgets", "QAction"), ("PyQt5.QtGui", "QAction")):
                    try:
                        m = __import__(mod, fromlist=[nm])
                        QAction = getattr(m, nm)
                        out["qaction_from"] = mod
                        break
                    except Exception:  # noqa: BLE001
                        continue
                if QAction is None:
                    out["err"] = "no QAction"
                w = Krita.instance().activeWindow()
                qw = w.qwindow() if w is not None else None
                out["has_qwindow"] = qw is not None
                if qw is not None and QAction is not None:
                    acts = qw.findChildren(QAction)
                    out["total"] = len(acts)
                    hits = []
                    for a in acts:
                        try:
                            nm2 = (a.objectName() or "")
                            tx = (a.text() or "")
                            if (("eras" in nm2.lower()) or ("eras" in tx.lower())
                                    or ("橡皮" in tx) or ("擦除" in tx) or ("擦掉" in tx)):
                                hits.append({"obj": nm2, "text": tx, "enabled": bool(a.isEnabled())})
                        except Exception:  # noqa: BLE001
                            continue
                    out["hits"] = hits
                self._diag = out
                return True
            elif action == "tryaction":
                # 按名字直接问 Krita 要 action，确认某个动作到底存不存在
                names = arg.get("names") or []
                out = {}
                k = Krita.instance()
                for nm in names:
                    try:
                        a = k.action(nm)
                        out[nm] = {"exists": a is not None,
                                   "text": (a.text() if a is not None else None),
                                   "enabled": (a.isEnabled() if a is not None else None)}
                    except Exception as exc:  # noqa: BLE001
                        out[nm] = "err:%s: %s" % (type(exc).__name__, exc)
                self._diag = {"actions": out}
                return True
            elif action == "viewmethods":
                # View / 窗口上有没有「临时橡皮擦」相关的方法
                v = self._view()
                out = {}
                if v is not None:
                    out["view_all"] = [n for n in dir(v) if not n.startswith("_")]
                    out["view_eras"] = [n for n in dir(v) if "eras" in n.lower() or "paintmode" in n.lower()]
                w = Krita.instance().activeWindow()
                if w is not None:
                    out["win_eras"] = [n for n in dir(w) if "eras" in n.lower()]
                self._diag = out
                return True
            elif action == "diag":
                # 只读诊断。param.set 走的是 later() 异步队列，回值到不了前端，
                # 所以结果塞进实例字段，用 sys.info 读。
                lid = arg.get("id")
                node = self._find(lid)
                out = {"lid": lid, "found": node is not None}
                if node is None:
                    self._diag = out
                    return False
                root = doc.rootNode()
                p = node.parentNode()
                out["name"] = node.name()
                out["uid"] = self._uid(node)
                out["root_uid"] = self._uid(root)
                out["parent_uid"] = self._uid(p) if p is not None else None
                out["is_root_child"] = bool(p is not None and self._uid(p) == self._uid(root))
                out["siblings"] = [n.name() for n in (p.childNodes() if p is not None else [])]
                out["root_children"] = [n.name() for n in root.childNodes()]
                out["has_remove"] = hasattr(p, "removeChildNode") if p is not None else False
                self._diag = out
                return True
            elif action == "diagmove":
                # 破坏性诊断：把节点摘掉再加回去，每一步的 bool 都吐出来。
                # 加回的位置是原来的位置，效果等于不动。
                lid = arg.get("id")
                node = self._find(lid)
                out = {"lid": lid, "found": node is not None}
                if node is None:
                    self._diag = out
                    return False
                p = node.parentNode()
                root = doc.rootNode()
                out["parent_uid"] = self._uid(p) if p is not None else None
                kids = list(p.childNodes()) if p is not None else []
                out["before"] = [n.name() for n in kids]
                idx = -1
                for i, n in enumerate(kids):
                    if self._uid(n) == self._uid(node):
                        idx = i
                        break
                out["idx"] = idx
                above = kids[idx + 1] if 0 <= idx < len(kids) - 1 else None
                out["above"] = above.name() if above is not None else None
                try:
                    out["removed"] = bool(p.removeChildNode(node))
                except Exception as exc:  # noqa: BLE001
                    out["removed_err"] = "%s: %s" % (type(exc).__name__, exc)
                out["after_remove"] = [n.name() for n in p.childNodes()]
                try:
                    out["added"] = bool(p.addChildNode(node, above))
                except Exception as exc:  # noqa: BLE001
                    out["added_err"] = "%s: %s" % (type(exc).__name__, exc)
                out["after"] = [n.name() for n in p.childNodes()]
                out["root_children"] = [n.name() for n in root.childNodes()]
                self._diag = out
                return True
            else:
                return False
        except Exception:  # noqa: BLE001
            self._note_err("layer_cmd:%s" % action)
            return False
        self._refresh(doc)
        self._cache_at = 0.0
        return True

    def _order_of(self):
        """当前树从上到下的序号，用来判断「谁在上」。"""
        if not self._cache_layers:
            self._collect()
        return {x["id"]: i for i, x in enumerate(self._cache_layers)}

    def _probe_addchild(self):
        """addChildNode(node, above) 的 above 到底指「放在它上面」还是「放到最底」。

        只读结论，全部在临时文档里做，测完关掉不保存。
        """
        k = Krita.instance()
        out = {}
        orig = None
        try:
            orig = k.activeDocument()
        except Exception:  # noqa: BLE001
            orig = None
        doc = None
        try:
            doc = k.createDocument(64, 64, "kbtmp", "RGBA", "U8", "sRGB built-in", False)
        except Exception as exc:  # noqa: BLE001
            return {"err": "create:%s: %s" % (type(exc).__name__, exc)}
        if doc is None:
            return {"err": "create returned None"}
        try:
            root = doc.rootNode()
            a = doc.createNode("A", "paintlayer")
            b = doc.createNode("B", "paintlayer")
            c = doc.createNode("C", "paintlayer")
            root.addChildNode(a, None)
            root.addChildNode(b, None)
            root.addChildNode(c, None)
            out["add_none_twice"] = [n.name() for n in root.childNodes()]
            # addChildNode 对「已经在同一父级」的节点是空操作，必须先从父级摘掉
            had_remove = hasattr(root, "removeChildNode")
            out["has_remove_child"] = had_remove
            if had_remove:
                root.removeChildNode(a)
                root.addChildNode(a, b)
                out["a_above_b"] = [n.name() for n in root.childNodes()]
                kids = root.childNodes()
                if kids:
                    root.removeChildNode(c)
                    root.addChildNode(c, kids[0])
                    out["c_above_bottom"] = [n.name() for n in root.childNodes()]
        except Exception as exc:  # noqa: BLE001
            out["err"] = "%s: %s" % (type(exc).__name__, exc)
        finally:
            try:
                doc.close()
            except Exception:  # noqa: BLE001
                pass
            if orig is not None:
                try:
                    orig.setActive()
                except Exception:  # noqa: BLE001
                    pass
        return out

    # ---- 特殊处理：让「一次撤销」等于「一步回位」 ----
    # Krita 的 Node API 没有「重排到指定位置」的单步命令（三条路都已实测废掉）：
    #   setChildNodes 不按传入顺序排，只把背景挪到最顶，而且不进撤销栈；
    #   addChildNode(node, above) 在 node 还在原处时是空操作；
    #   move_layer_up 只能移动一位。
    # 所以一次图层移动在 Krita 撤销栈里固定是 2 步：先撤「插入」，再撤「移除」，
    # 中间那一步图层看起来是凭空消失的。
    #
    # 这里不改 API，而是给 edit_undo 这个 QAction 挂一个后置槽：
    # 用户按一次 Ctrl+Z（或手机端点一次撤销），Krita 先做完第一步，
    # 槽里立刻补第二刀。两次 undo 在同一个事件循环里跑完，Qt 只在最后重绘一次，
    # 眼睛看到的就是「一下回到原位」。
    #
    # 补刀必须严格判定，否则会把用户的画笔操作一起撤掉：
    # 只有「这一次 undo 刚好把刚才移动的节点从父节点上摘下来」才补第二刀。
    def _install_undo_hook(self):
        if self._undo_hook:
            return
        try:
            app = Krita.instance()
            act = app.action("edit_undo")
            red = app.action("edit_redo")
        except Exception:  # noqa: BLE001
            return
        if act is None:
            return
        try:
            act.triggered.connect(self._on_edit_undo)
            if red is not None:
                red.triggered.connect(self._on_edit_redo)
            self._undo_hook = True
        except Exception:  # noqa: BLE001
            pass

    def _on_edit_undo(self):
        if self._undo_guard:
            return
        snap = self._undo_move
        if not snap:
            return
        # 不设时间窗：快照在第一次撤销后就会被消耗掉（见 _undo_follow），
        # 不会长期残留。判定本身也足够安全——撤销删除 / 移组 / 合并时，
        # 图层都会被放回父节点，_undo_follow 读到的是「还在」，不会误补刀。
        # Krita 自己的撤销是延后执行的：triggered 信号发出时它还没真正撤完，
        # 所以这里不能立刻判断，排到下一拍再看（_undo_follow）。
        if QTimer is not None:
            QTimer.singleShot(0, self._undo_follow)
        else:
            self._undo_follow()

    def _undo_follow(self, tries=0):
        if self._undo_guard:
            return
        snap = self._undo_move
        if not snap:
            return
        node = snap.get("node")
        parent = snap.get("parent")
        if node is None or parent is None:
            self._undo_move = None
            return
        # 判定用完整子节点序列，比「node 在不在」严格得多：
        #   cur == after            → 撤销还没落地，再等一拍
        #   cur == after 去掉 node   → 正是撤掉了这次移动的「插入」，补第二刀
        #   其他                     → 撤的是别的操作（画笔、删除、移组…），直接放弃
        full = snap.get("after") or []
        if not full:
            self._undo_move = None
            return
        try:
            cur = [self._uid(n) for n in parent.childNodes()]
        except Exception:  # noqa: BLE001
            self._undo_move = None
            return
        uid = self._uid(node)
        want = [x for x in full if x != uid]
        if cur == full:
            # 还没落地就再等一拍；等三次还没有，就认为这次撤的不是图层移动
            if tries < 3 and QTimer is not None:
                QTimer.singleShot(16, lambda: self._undo_follow(tries + 1))
            else:
                self._undo_move = None
            return
        if cur != want:
            self._undo_move = None
            return
        self._undo_move = None
        # 两步撤销都做完了，这时栈顶正好停在「移动前」。
        # 记一张重做快照：重做的第一步会把 node 从原父节点上摘掉，靠这个判断要不要补第二刀。
        old = snap.get("old")
        newp = snap.get("parent")
        if old is not None:
            self._redo_move = {
                "node": node,
                "parent": old,
                "new": newp,
                "before": snap.get("before") or [],
                "after": full,
                "at": time.time(),
            }
        self._undo_guard = True
        try:
            act = Krita.instance().action("edit_undo")
            if act is not None:
                act.trigger()
        except Exception:  # noqa: BLE001
            pass
        finally:
            self._undo_guard = False
        self._cache_at = 0.0

    def _on_edit_redo(self):
        if self._redo_guard:
            return
        snap = self._redo_move
        if not snap:
            return
        # 同样不设时间窗，理由见 _on_edit_undo。
        # 跟撤销一样，Krita 的重做也是延后执行，排到下一拍再判断。
        if QTimer is not None:
            QTimer.singleShot(0, self._redo_follow)
        else:
            self._redo_follow()

    def _redo_follow(self, tries=0):
        if self._redo_guard:
            return
        snap = self._redo_move
        if not snap:
            return
        node = snap.get("node")
        old = snap.get("parent")
        if node is None or old is None:
            self._redo_move = None
            return
        # 同样用完整序列判定：
        #   cur == before            → 重做还没落地，再等一拍
        #   cur == before 去掉 node   → 正是重做掉了这次移动的「移除」，补第二刀
        #   其他                     → 重做的不是这次移动，放弃
        base = snap.get("before") or []
        if not base:
            self._redo_move = None
            return
        try:
            cur = [self._uid(n) for n in old.childNodes()]
        except Exception:  # noqa: BLE001
            self._redo_move = None
            return
        uid = self._uid(node)
        want = [x for x in base if x != uid]
        if cur == base:
            if tries < 3 and QTimer is not None:
                QTimer.singleShot(16, lambda: self._redo_follow(tries + 1))
            else:
                self._redo_move = None
            return
        if cur != want:
            self._redo_move = None
            return
        self._redo_move = None
        # 重做两步都做完了，状态又回到「刚移动完」，
        # 重新记一张撤销快照，这样用户能一直一键来回。
        newp = snap.get("new")
        if newp is not None:
            self._undo_move = {
                "node": node,
                "parent": newp,
                "old": old,
                "before": base,
                "after": snap.get("after") or [],
                "at": time.time(),
            }
        self._redo_guard = True
        try:
            act = Krita.instance().action("edit_redo")
            if act is not None:
                act.trigger()
        except Exception:  # noqa: BLE001
            pass
        finally:
            self._redo_guard = False
        self._cache_at = 0.0

    def _layer_move(self, doc, lid, above_id=None, parent_id=None, bottom=False):
        self._install_undo_hook()
        node = self._find(lid)
        if node is None:
            return False
        parent = self._find(parent_id) if parent_id else doc.rootNode()
        if parent is None:
            parent = doc.rootNode()
        # 不能把一个节点塞进它自己或它的子孙里
        p = parent
        while p is not None:
            if self._uid(p) == self._uid(node):
                return False
            p = p.parentNode()
        above = self._find(above_id) if above_id else None
        if above is not None:
            apro = above.parentNode()
            if apro is None or self._uid(apro) != self._uid(parent):
                above = None
            elif self._uid(above) == self._uid(node):
                above = None

        # ---- 特殊处理：快照在真正移动成功之后才记（见下面 if not bottom）----
        # 「拖到最底」那条路径是 2N 步，补一刀也回不去，所以不记快照。
        self._undo_move = None
        self._redo_move = None

        # 单步移动：先把 node 从原处摘下来，再插到 above 上面。
        #
        # 以前这里是「把父节点下所有兄弟全部摘下，再按目标顺序逐个 addChildNode(n, None)
        # 摞回最顶」——因为 addChildNode 的 above 参数在真实文档上会被忽略。
        # 代价是每移动一个图层产生 2N 步撤销（N = 兄弟数），拖一次要按十几下 Ctrl+Z。
        #
        # above 被忽略的真正原因是 node 还在原处：Krita 内部会先 remove 再 insert，
        # 传进去的 above 引用在插入那一刻已经不在 childNodes 里了。
        # 显式 remove 之后再 add，above 就是有效的兄弟节点，整件事只要 2 步撤销。
        if not bottom:
            old = node.parentNode()
            before = [self._uid(n) for n in old.childNodes()] if old is not None else []
            if old is not None:
                try:
                    old.removeChildNode(node)
                except Exception:  # noqa: BLE001
                    return False
            try:
                parent.addChildNode(node, above)
            except Exception:  # noqa: BLE001
                self._note_err("layer_move")
                return False
            # ---- 特殊处理：记下移动前后的完整子节点序列 ----
            # 只记「node 在不在父节点下」不够稳：删除、移组、合并都会让 node 离开，
            # 和「撤销第一步」长得一模一样。所以这里记整串 uid，
            # 只有当前序列精确等于「移动后去掉 node」时，才认定这次撤销撤的是这次移动。
            self._undo_move = {
                "node": node,
                "parent": parent,
                "old": old,
                "before": before,
                "after": [self._uid(n) for n in parent.childNodes()],
                "at": time.time(),
            }
            self._cache_at = 0.0
            return True

        # 拖到最底没有对应 API（addChildNode(node, None) 一律到最顶），
        # 只能重摞一遍。这条路径仍然是 2N 步撤销，但只有「拖到最底」会走到。
        kids = [n for n in parent.childNodes() if self._uid(n) != self._uid(node)]
        kids.insert(0, node)
        # kids 现在是目标「底 -> 顶」的顺序
        for n in kids:
            cur = n.parentNode()
            if cur is not None and self._uid(cur) != self._uid(parent):
                cur.removeChildNode(n)
        for n in kids:
            cur = n.parentNode()
            if cur is not None:
                cur.removeChildNode(n)
            parent.addChildNode(n, None)
        self._cache_at = 0.0
        return True

    def _layer_merge(self, doc, ids):
        order = self._order_of()
        # rows 按从上到下排（order 小 = 靠上）
        rows = sorted([x for x in ids if x in order], key=lambda x: order[x])
        self._diag = {
            "ids": ids,
            "order_n": len(order),
            "rows": rows,
            "in_order": [x for x in ids if x in order],
        }
        if len(rows) < 2:
            return
        # mergeDown() 实测（2026-12-02）：
        #   1) 保留的是**下面那层**，自己（上面那层）被删；
        #   2) 成功了也返回 False；
        #   3) 合并完节点会被重建，uid 全变——不能预先记住一串 id 慢慢找。
        # 所以只能按**位置**做：定位块的最顶在 childNodes() 里的下标 p，
        # 每次把 kids[p] 并下去，p 左移一格，每轮重新读一次树。
        first = self._find(rows[0])
        if first is None:
            return
        parent = first.parentNode()
        if parent is None:
            return
        for lid in rows:
            n = self._find(lid)
            if n is None or self._uid(n.parentNode()) != self._uid(parent):
                return
        kids = list(parent.childNodes())
        p = -1
        for i, n in enumerate(kids):
            if self._uid(n) == rows[0]:   # rows[0] 是 id 字符串，别再套 _uid
                p = i
                break
        self._diag["p"] = p
        if p < 1:
            return
        for _ in range(len(rows) - 1):
            kids = list(parent.childNodes())
            if p < 1 or p >= len(kids):
                self._diag["stop"] = "pos"
                break
            try:
                kids[p].mergeDown()
            except Exception as exc:  # noqa: BLE001
                self._diag["err"] = "%s: %s" % (type(exc).__name__, exc)
                break
            self._diag["after_call"] = len(parent.childNodes())
            p -= 1
        kids2 = list(parent.childNodes())
        if 0 <= p < len(kids2):
            try:
                doc.setActiveNode(kids2[p])
            except Exception:  # noqa: BLE001
                pass

    def _layer_group(self, doc, ids):
        order = self._order_of()
        rows = sorted([x for x in ids if x in order], key=lambda x: order[x])
        nodes = []
        for lid in rows:
            n = self._find(lid)
            if n is not None:
                nodes.append(n)
        if not nodes:
            return
        top = nodes[0]
        parent = top.parentNode()
        if parent is None:
            parent = doc.rootNode()
        group = doc.createGroupLayer("组合 %d" % (len(doc.rootNode().childNodes()) + 1))
        if group is None:
            return
        parent.addChildNode(group, top)
        # 每次 addChildNode(n, None) 都插到组内最上面，所以倒着放才保住顺序。
        # 同样必须先摘掉原父级，否则对同父节点是空操作。
        for n in reversed(nodes):
            op = n.parentNode()
            if op is not None:
                op.removeChildNode(n)
            group.addChildNode(n, None)
        doc.setActiveNode(group)

    # -- 应用内动作（走 param.set 的 app. 前缀） --------------------

    @staticmethod
    def _res_name(r):
        try:
            return str(r.name())
        except Exception:  # noqa: BLE001
            return ""

    def _preset_named(self, want_eraser):
        try:
            res = Krita.instance().resources("preset")
        except Exception:  # noqa: BLE001
            return None
        if not res:
            return None
        for key, r in res.items():
            nm = (str(key) + " " + self._res_name(r)).lower()
            hit = ("eraser" in nm) or ("橡皮" in nm) or ("擦除" in nm)
            if hit == want_eraser:
                return r
        return None

    # -- 笔刷预设 --------------------------------------------------

    @staticmethod
    def _preset_tag_db():
        """Krita 的预设标签不在 Python API 里，只在 resourcecache.sqlite。

        resources(name) -resource_tags- tags(name)，resource_types.name 是
        'paintoppresets'（不是 'preset'）。读不到就返回空，不影响预设本身。
        """
        import os
        import sqlite3

        p = os.path.join(os.environ.get("APPDATA", ""), "krita", "resourcecache.sqlite")
        if not os.path.exists(p):
            return {}, []
        c = None
        try:
            c = sqlite3.connect("file:%s?mode=ro" % p.replace("\\", "/"), uri=True)
            order = []
            for row in c.execute(
                "select t.name from tags t "
                "join resource_types rt on rt.id = t.resource_type_id "
                "where rt.name = 'paintoppresets' and t.active = 1 order by t.id"
            ):
                order.append(str(row[0]))
            m = {}
            for rn, tn in c.execute(
                "select distinct r.name, t.name from resource_tags rt "
                "join tags t on t.id = rt.tag_id "
                "join resources r on r.id = rt.resource_id "
                "join resource_types ty on ty.id = r.resource_type_id "
                "where ty.name = 'paintoppresets' and rt.active = 1"
            ):
                # 同一个 tag 常有多条 resource_tags 记录，distinct 之外再兜一层
                arr = m.setdefault(str(rn), [])
                if str(tn) not in arr:
                    arr.append(str(tn))
            return m, order
        finally:
            if c is not None:
                try:
                    c.close()
                except Exception:  # noqa: BLE001
                    pass

    def _preset_index(self):
        """预设列表：名字 + 标签 + 56px 缩略图，带 5 分钟缓存。

        缩略图优先 Resource.image()（Krita 内存里就有），147 个整包约 200KB。
        """
        now = time.time()
        if self._preset_idx is not None and (now - self._preset_at) < 300:
            return self._preset_idx
        import base64

        res = {}
        try:
            res = Krita.instance().resources("preset") or {}
        except Exception:  # noqa: BLE001
            self._note_err("preset:list")
        tags_map, order = {}, []
        try:
            tags_map, order = self._preset_tag_db()
        except Exception:  # noqa: BLE001
            pass
        items = []
        for key, r in res.items():
            nm = str(key)
            it = {"name": nm, "tags": tags_map.get(nm, [])}
            try:
                img = r.image()
                if img is not None and not img.isNull():
                    from PyQt5.QtCore import QBuffer, QIODevice, Qt

                    small = img.scaled(56, 56, Qt.KeepAspectRatio, Qt.SmoothTransformation)
                    ba = QBuffer()
                    ba.open(QIODevice.WriteOnly)
                    if small.save(ba, "JPEG", 80):
                        it["thumb"] = "data:image/jpeg;base64," + base64.b64encode(
                            bytes(ba.data())).decode("ascii")
                    ba.close()
            except Exception:  # noqa: BLE001
                pass
            items.append(it)
        cur = None
        try:
            v = self._view()
            p = v.currentBrushPreset() if v is not None else None
            cur = p.name() if p is not None else None
        except Exception:  # noqa: BLE001
            pass
        out = {"tags": order, "items": items, "cur": cur}
        self._preset_idx = out
        self._preset_at = now
        return out

    def _preset_use(self, name):
        """按名字切预设。resources('preset') 是 dict[str, Resource]——
        之前误当成字符串数组遍历，才误判这条路不通。"""
        if not name:
            return False
        try:
            res = Krita.instance().resources("preset") or {}
        except Exception:  # noqa: BLE001
            return False
        r = res.get(name)
        if r is None:
            for kk, vv in res.items():
                if str(kk) == name:
                    r = vv
                    break
        if r is None:
            return False
        v = self._view()
        if v is None:
            return False
        try:
            v.setCurrentBrushPreset(r)
        except Exception:  # noqa: BLE001
            self._note_err("preset:use")
            return False
        if self._preset_idx is not None:
            self._preset_idx["cur"] = name
        return True

    def _preset_cmd(self, action, arg):
        arg = arg if isinstance(arg, dict) else {}
        if action == "use":
            return self._preset_use(str(arg.get("name") or ""))
        if action == "list":
            return bool(self._preset_index())
        if action == "refresh":
            self._preset_at = 0.0
            return bool(self._preset_index())
        return False

    def _eraser_button(self):
        """Krita 的「临时橡皮擦」不是 action，也不在 View 上。

        它是 Tool Options 栏上的一个按钮：objectName=bnEraser，
        提示「把预设变成橡皮擦预设 (覆盖原本混合模式)」。
        点一下当前笔就切进擦除模式，再点一下退出——正是「临时」的意思。
        """
        try:
            from PyQt5.QtWidgets import QAbstractButton
        except Exception:  # noqa: BLE001
            return None
        w = Krita.instance().activeWindow()
        qw = w.qwindow() if w is not None else None
        if qw is None:
            return None
        for b in qw.findChildren(QAbstractButton):
            try:
                if (b.objectName() or "") == "bnEraser":
                    return b
            except Exception:  # noqa: BLE001
                continue
        return None

    def _toggle_eraser(self):
        """橡皮擦：切到 Krita 自己那根橡皮预设，再切回来。

        2026-12-02 改口径：之前点 bnEraser（把当前预设临时变成橡皮模式、
        覆盖混合模式），用户的笔刷预设会被改掉，不是「原来那个橡皮擦」。
        Krita 自带的 E 键走的是 eraser_preset_action（切换橡皮擦预设），
        只换预设、不动原预设，这才是要的行为；bnEraser 留作兜底。
        """
        try:
            act = Krita.instance().action("eraser_preset_action")
            if act is not None:
                act.trigger()
                return True
        except Exception:  # noqa: BLE001
            self._note_err("eraser_action")
        btn = self._eraser_button()
        if btn is not None:
            try:
                btn.click()
                return True
            except Exception:  # noqa: BLE001
                self._note_err("eraser_btn")
                return False
        return False

    def _app_cmd(self, action):
        if action == "eraser":
            return self._toggle_eraser()
        if action == "prev_preset":
            try:
                act = Krita.instance().action("previous_preset")
                if act is not None:
                    act.trigger()
                    return True
            except Exception:  # noqa: BLE001
                pass
            return False
        return False

    def action_trigger(self, aid):
        if not aid:
            return
        # 图层拖动的「一次撤销回位」挂到了 edit_undo 的后置槽 _on_edit_undo 上，
        # 手机端点撤销和 Krita 内按 Ctrl+Z 走的是同一条路，这里不再单独拦截。
        try:
            act = Krita.instance().action(str(aid))
            if act is not None:
                act.trigger()
        except Exception:  # noqa: BLE001
            pass

    def layer_add(self, kind="paintlayer"):
        doc = self._doc()
        if doc is None:
            return
        try:
            count = len(doc.rootNode().childNodes()) + 1
            if kind == "grouplayer":
                node = doc.createGroupLayer("组 %d" % count)
            else:
                node = doc.createNode("图层 %d" % count, kind)
            if node is None:
                return
            active = doc.activeNode()
            doc.rootNode().addChildNode(node, active)
            doc.setActiveNode(node)
        except Exception:  # noqa: BLE001
            pass
        self._refresh(doc)
        self._cache_at = 0.0

    def actions(self):
        """枚举 Krita 的全部菜单动作。

        两个坑：
        1. Krita.instance().actions() 在 5.x 里不存在。
        2. 菜单项的 QAction 不是 QMenu 的 QObject 子节点，findChildren 抓不到，
           必须顺着 QMenu.actions() 往子菜单里走。
        """
        try:
            from PyQt5.QtWidgets import QAction
        except ImportError:
            return []

        found, seen = [], set()

        # 这两个的文本是跟着编辑历史走的（"撤销 添加图层" / "重做 绘制直线"），
        # 绑到按钮上会变成一句半截话，固定成动词本身。
        LABEL_FIX = {"edit_undo": "撤销", "edit_redo": "重做"}

        def push(act):
            try:
                aid = act.objectName()
                text = act.text().replace("&", "").strip()
            except Exception:  # noqa: BLE001
                return
            text = re.sub(r"\([A-Za-z]\)$", "", text).strip()
            if aid in LABEL_FIX:
                text = LABEL_FIX[aid]
            if not aid or not text or aid in seen:
                return
            seen.add(aid)
            found.append({"id": aid, "label": text})

        def walk(menu, depth):
            if menu is None or depth > 4:
                return
            try:
                items = menu.actions()
            except Exception:  # noqa: BLE001
                return
            for act in items:
                try:
                    sub = act.menu()
                except Exception:  # noqa: BLE001
                    sub = None
                if sub is not None:
                    walk(sub, depth + 1)  # 子菜单标题本身不是命令，跳过
                else:
                    push(act)

        try:
            win = Krita.instance().activeWindow()
            qwin = win.qwindow() if win else None
            if qwin is None:
                return []
            walk(qwin.menuBar(), 0)
            # 工具栏和 docker 上还有些不在菜单里的动作（笔刷滑动条之类）
            for act in qwin.findChildren(QAction):
                try:
                    if act.menu() is not None:
                        continue
                except Exception:  # noqa: BLE001
                    pass
                push(act)
        except Exception:  # noqa: BLE001
            return []

        # 橡皮擦切换只在工具栏/快捷键里，菜单和 findChildren 都抓不到，
        # 但它是画画时最常用的动作之一，单独补进来。
        for aid, label in (("eraser_preset_action", "切换橡皮擦"),):
            if aid in seen:
                continue
            try:
                if Krita.instance().action(aid) is None:
                    continue
            except Exception:  # noqa: BLE001
                continue
            seen.add(aid)
            found.append({"id": aid, "label": label})

        found.sort(key=lambda x: x["label"])
        return found

    # -- 专注模式 --------------------------------------------------

    def focus(self, on):
        win = Krita.instance().activeWindow() if IN_KRITA else None
        if win is None:
            return
        dockers = []
        try:
            dockers = Krita.instance().dockers()
        except Exception:  # noqa: BLE001
            dockers = []
        if on:
            self._dock_state = {}
            for d in dockers:
                try:
                    self._dock_state[d.objectName()] = d.isVisible()
                    d.setVisible(False)
                except Exception:  # noqa: BLE001
                    pass
            try:
                self._was_max = win.qwindow().isMaximized()
                win.qwindow().showFullScreen()
            except Exception:  # noqa: BLE001
                pass
            self._taskbar(False)
            self._focus = True
        else:
            for d in dockers:
                try:
                    d.setVisible(self._dock_state.get(d.objectName(), True) if self._dock_state else True)
                except Exception:  # noqa: BLE001
                    pass
            try:
                if self._was_max:
                    win.qwindow().showMaximized()
                else:
                    win.qwindow().showNormal()
            except Exception:  # noqa: BLE001
                pass
            self._taskbar(True)
            self._focus = False

    def _taskbar(self, show):
        if not sys.platform.startswith("win"):
            return
        try:
            import ctypes
            user32 = ctypes.windll.user32
            for name in ("Shell_TrayWnd", "Shell_SecondaryTrayWnd"):
                hwnd = user32.FindWindowW(name, None)
                if hwnd:
                    user32.ShowWindow(hwnd, 5 if show else 0)
        except Exception:  # noqa: BLE001
            pass

    def info(self):
        out = {
            "platform": sys.platform,
            "python": sys.version.split()[0],
            "mock": False,
            "doc": None,
        }
        doc = self._doc()
        if doc is not None:
            try:
                out["doc"] = doc.name()
                out["size"] = [doc.width(), doc.height()]
            except Exception:  # noqa: BLE001
                pass
        try:
            out["picker"] = self._picker()
        except Exception as exc:  # noqa: BLE001
            out["picker_err"] = "%s: %s" % (type(exc).__name__, exc)
        t0 = time.time()
        try:
            out["colorsel"] = self._colorsel()
            out["colorsel_ms"] = int((time.time() - t0) * 1000)
        except Exception as exc:  # noqa: BLE001
            out["colorsel_err"] = "%s: %s" % (type(exc).__name__, exc)
        t1 = time.time()
        try:
            out["catalog"] = self._colorsel_catalog()
            out["catalog_ms"] = int((time.time() - t1) * 1000)
        except Exception as exc:  # noqa: BLE001
            out["catalog_err"] = "%s: %s" % (type(exc).__name__, exc)
        t2 = time.time()
        try:
            out["pan"] = self._pan_info()
            out["pan_diag"] = self._pan_diag
            out["pan_ms"] = int((time.time() - t2) * 1000)
        except Exception as exc:  # noqa: BLE001
            out["pan_err"] = "%s: %s" % (type(exc).__name__, exc)
        t3 = time.time()
        try:
            out["pal"] = self._pal()
            out["pal_ms"] = int((time.time() - t3) * 1000)
            idx = self._pal_index()
            out["pal_files"] = sorted(idx.keys())
            out["pal_dir"] = self._pal_dir()
        except Exception as exc:  # noqa: BLE001
            out["pal_err"] = "%s: %s" % (type(exc).__name__, exc)
        # 一次性探测：addChildNode 的 above=None 到底是「最顶」还是「最底」，
        # 决定拖动排序落到列表末尾时该传什么。只读，不改画。
        try:
            if doc is not None:
                out["addchild_doc"] = (doc.rootNode().addChildNode.__doc__ or "").strip()[:400]
        except Exception as exc:  # noqa: BLE001
            out["addchild_err"] = "%s: %s" % (type(exc).__name__, exc)
        out["probe"] = getattr(self, "_probe", None)
        out["diag"] = getattr(self, "_diag", None)
        return out

    def icons(self, names):
        """把 Krita 自己的图标导成 PNG，让手机端用原版图标。

        图标名传错只会拿到空图标，所以前端可以广撒网再挑能用的。
        """
        out = {}
        if not isinstance(names, (list, tuple)):
            return out
        for name in list(names)[:48]:
            try:
                ic = Krita.instance().icon(str(name))
                if ic is None or ic.isNull():
                    continue
                pm = ic.pixmap(48, 48)
                if pm is None or pm.isNull():
                    continue
                ba = QByteArray()
                buf = QBuffer(ba)
                buf.open(QIODevice.WriteOnly)
                pm.save(buf, "PNG")
                buf.close()
                out[str(name)] = "data:image/png;base64," + bytes(ba.toBase64()).decode("ascii")
            except Exception:  # noqa: BLE001
                continue
        return out

    def docker_icons(self):
        """把 Krita 图层面板上那排工具按钮的真实图标抓出来。

        Krita.instance().icon(name) 试了几十个名字全是空的（图标编译在 Qt 资源里），
        但 docker 上的 QToolButton 手里就攥着真正的 QIcon，直接读它的图更可靠。
        """
        out = []
        try:
            from PyQt5.QtWidgets import QToolButton
        except ImportError:
            return out
        try:
            dockers = Krita.instance().dockers()
        except Exception:  # noqa: BLE001
            return out
        for d in dockers or []:
            try:
                name = str(d.objectName())
            except Exception:  # noqa: BLE001
                continue
            if "layer" not in name.lower():
                continue
            try:
                w = d.widget()
            except Exception:  # noqa: BLE001
                w = None
            if w is None:
                out.append({"dock": name, "err": "widget is None"})
                continue
            found = 0
            for btn in w.findChildren(QToolButton):
                found += 1
                row = {"dock": name}
                try:
                    row["name"] = str(btn.objectName() or "")
                    row["tip"] = str(btn.toolTip() or "")
                    row["text"] = str(btn.text() or "")
                except Exception as exc:  # noqa: BLE001
                    row["meta_err"] = repr(exc)
                try:
                    ic = btn.icon()
                    if ic is None:
                        row["err"] = "icon None"
                    elif ic.isNull():
                        row["err"] = "icon null"
                    else:
                        pm = ic.pixmap(48, 48)
                        if pm is None or pm.isNull():
                            row["err"] = "pixmap null"
                        else:
                            row["png"] = _pm_dataurl(pm)
                except Exception as exc:  # noqa: BLE001
                    row["err"] = repr(exc)
                out.append(row)
            if not found:
                out.append({"dock": name, "err": "no QToolButton"})
        return out

    def diag(self):
        """排查用：把取色相关 API 的实际返回摊开，避免靠猜。"""
        v = self._view()
        doc = self._doc()
        out = {
            "version": VERSION,
            "has_view": v is not None,
            "has_doc": doc is not None,
            "op_unit": self._op_unit,
            "size_max": self._size_max,
            "color_ok": self._color_ok,
            "last_err": getattr(self, "_last_err", ""),
            "proj": getattr(self, "_last_proj", ""),
        }
        # 预设面板的数据就从这里拿：sys.diag 是少数几个会等返回值、又足够轻的通道
        try:
            out["presets"] = self._preset_index()
        except Exception as exc:  # noqa: BLE001
            out["presets_err"] = "%s: %s" % (type(exc).__name__, exc)
        # 缩放/旋转的原始读数：zoomLevel() 不是百分比，这里给未换算的原值
        try:
            c = self._canvas_of(v)
            if c is not None:
                out["zoom_raw"] = c.zoomLevel()
                out["rotation_raw"] = c.rotation()
        except Exception:  # noqa: BLE001
            pass
        if v is not None:
            out["read_color"] = self._read_color()
            try:
                from . import native_color
                import importlib
                importlib.reload(native_color)  # 只读诊断始终报告磁盘上的当前实现
                out["native_color"] = native_color.probe(v, self._canvas(), False)
            except Exception as exc:  # noqa: BLE001
                out["native_color_err"] = repr(exc)
            try:
                mc = v.foregroundColor()
                out["mc_type"] = type(mc).__name__
                out["mc_model"] = str(mc.colorModel())
                out["mc_depth"] = str(mc.colorDepth())
                try:
                    out["mc_profile"] = str(mc.colorProfile())
                except Exception:  # noqa: BLE001
                    out["mc_profile"] = "?"
                out["mc_comps"] = [round(float(x), 4) for x in list(mc.components())]
                out["raw_from_comps"] = self._mc_to_rgb(mc)
                canvas = self._canvas()
                out["has_canvas"] = canvas is not None
                if canvas is not None:
                    qc = mc.colorForCanvas(canvas)
                    out["from_canvas"] = [qc.red(), qc.green(), qc.blue()]
            except Exception as exc:  # noqa: BLE001
                out["mc_err"] = repr(exc)
            out["view_color_attrs"] = sorted([a for a in dir(v) if "olor" in a])
            probes = {}
            for name in ("foreGroundColor", "foregroundColor", "backgroundColor"):
                fn = getattr(v, name, None)
                if fn is None:
                    probes[name] = "不存在"
                    continue
                try:
                    c = fn()
                    probes[name] = {
                        "type": type(c).__name__,
                        "rgba": [c.red(), c.green(), c.blue(), c.alpha()],
                        "valid": bool(c.isValid()) if hasattr(c, "isValid") else None,
                        "name": c.name() if hasattr(c, "name") else None,
                    }
                except Exception as exc:  # noqa: BLE001
                    probes[name] = "异常: %r" % (exc,)
            out["probes"] = probes
        try:
            out["krita_attrs"] = sorted([a for a in dir(Krita.instance()) if "olor" in a or "etting" in a])
        except Exception:  # noqa: BLE001
            out["krita_attrs"] = []
        try:
            from PyQt5.QtWidgets import QToolButton
            info = []
            for d in (Krita.instance().dockers() or []):
                item = {"name": str(d.objectName())}
                try:
                    w = d.widget()
                    item["widget"] = type(w).__name__ if w is not None else None
                    if w is not None:
                        item["toolbuttons"] = len(w.findChildren(QToolButton))
                        item["buttons"] = len(w.findChildren(
                            __import__("PyQt5.QtWidgets", fromlist=["QAbstractButton"]).QAbstractButton))
                except Exception as exc:  # noqa: BLE001
                    item["err"] = repr(exc)
                info.append(item)
            out["dockers"] = info
        except Exception as exc:  # noqa: BLE001
            out["dockers"] = "异常: %r" % (exc,)
        if doc is not None:
            try:
                out["doc_color_attrs"] = sorted([a for a in dir(doc) if "olor" in a])
            except Exception:  # noqa: BLE001
                out["doc_color_attrs"] = []
        return out
