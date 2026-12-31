# -*- coding: utf-8 -*-
"""用户手册内容汇总：供 tools/build_docs.py 调用。"""
from .htmlkit import P, NEW, SOON
from .manual_part1 import build as build_part1
from .manual_modules_a import build as build_mod_a
from .manual_modules_b import build_five, build_toolkit
from .manual_part3 import build as build_part3


def build_manual_args():
    mod_a = build_mod_a()
    subs = list(mod_a["subs"]) + [build_five(), build_toolkit()]
    # 重新按编号语义调整文案：五合一是 6.11，工具箱是 6.12（目录编号由 page.py 自动按位置生成）
    mod_a["subs"] = subs

    chapters = (
        list(build_part1())
        + [mod_a]
        + list(build_part3())
    )

    hero = {
        "title": "Kriboard 使用手册",
        "lead": "写给画画的人看的说明书：怎么装上、怎么连上、十二个模块怎么用、布局怎么摆顺手、卡了怎么排查。"
                "全部按真实代码逐行核对过，不讲黑话，也不藏着掖着。",
        "quick": [
            ("u-install", "第一次安装"),
            ("u-connect", "连不上电脑？"),
            ("u-edit", "怎么摆模块"),
            ("u-mod-five", "五合一全解"),
            ("u-mod-toolkit", "工具箱全解"),
            ("u-mod-layers", "图层进阶"),
            ("u-gestures-all", "手势速查表"),
            ("u-faq", "常见问题 FAQ"),
        ],
        "shots": (
            '<div class="shotrow">'
            '<figure class="docfig"><img src="assets/panel.jpg" alt="Kriboard 面板实拍" loading="lazy">'
            '<figcaption>经典面板实拍：网格严丝合缝，取色、笔刷与图层面板一屏摆下。</figcaption></figure>'
            '<figure class="docfig"><img src="assets/panel-tablet.jpg" alt="平板横屏布局实拍" loading="lazy">'
            '<figcaption>平板横屏 12×7：左侧留给手，右侧 4 列常驻图层面板。</figcaption></figure>'
            '</div>'
        ),
    }

    hot_words = [
        "五合一", "工具箱", "连不上", "USB", "蓝牙连接", "吸色", "长按 2 秒", "历史色", "图层",
        "参数同步", "闪烁", "16.5", "规格", "旋转", "壁纸", "音效", "iOS", "鸿蒙", "Android", "防火墙",
    ]

    foot = (
        '<div class="foot-meta">'
        '<p><strong>Kriboard 使用手册</strong> · 面向普通用户与画画人 · 对应插件线上正式版 0.1.1-fresh-1231（鲜行版 1231 修复版，2026-12-31 发布，前端构建 20261231-152）。</p>'
        '<p>开源许可：Unlicense（公共领域） · 发现问题或想提建议：<a href="https://github.com/ZMKK-rwithb/Kriboard/issues" target="_blank" rel="noopener">GitHub Issues</a></p>'
        '</div>'
    )

    return ("manual", "使用手册 · Kriboard", hero, chapters, hot_words, foot)
