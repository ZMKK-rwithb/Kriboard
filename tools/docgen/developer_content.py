# -*- coding: utf-8 -*-
"""开发者文档内容汇总：供 tools/build_docs.py 调用。"""
from .dev_part1 import build as b1
from .dev_part2 import build as b2
from .dev_part3 import build as b3
from .dev_part4 import build as b4
from .dev_part5 import build as b5


def build_developer_args():
    chapters = list(b1()) + list(b2()) + list(b3()) + list(b4()) + list(b5())
    assert len(chapters) == 10, "开发者版预期 10 个一级章，实际 %d" % len(chapters)

    id_list = []

    def collect(nodes):
        for n in nodes:
            tid = n["id"]
            assert tid.startswith("d-"), "开发者版节点 id 必须以 d- 开头: %r" % tid
            id_list.append(tid)
            collect(n.get("subs") or [])

    collect(chapters)
    dup = sorted({x for x in id_list if id_list.count(x) > 1})
    assert not dup, "开发者版节点 id 重复: %s" % ", ".join(dup)
    id_set = set(id_list)

    quick = [
        ("d-arch", "整体架构"),
        ("d-protocol", "协议全表"),
        ("d-proto-paramset", "param.set 字典"),
        ("d-backend", "后端踩坑实录"),
        ("d-frontend", "前端交互工程"),
        ("d-audio", "真实音效"),
        ("d-android", "APK 打包"),
        ("d-maintain", "维护与发版"),
    ]
    for qid, _ in quick:
        assert qid in id_set, "hero quick 锚点不存在: " + qid

    hero = {
        "title": "Kriboard 开发者文档",
        "lead": (
            "写给要改源码、查 WebSocket/HTTP 协议、做二次开发，或者单纯好奇「这玩意儿底层到底怎么实现的」的人。"
            "协议表和 36 工具表用 AST 现场从 server.py、backends.py 解析生成；踩坑实录全部来自真机调试现场和源码注释，"
            "讲清楚为什么这样设计、哪些地方反直觉、怎么改才不会再踩一遍——不说客套话，也不写公文腔。"
        ),
        "quick": quick,
        "shots": "",
    }

    hot_words = [
        "WebSocket", "param.set", "topt.set", "图层移动", "mergeDown", "撤销", "历史色",
        "KisColorHistory", "foreGroundColor", "Pump", "12Hz", "入站锁", "椭圆网格", "拨星星",
        "软削波", "build.sh", "adb reverse", "zip 目录项", "Mock", "check_docs", "串页", "Unlicense",
    ]

    foot = (
        '<div class="foot-meta">'
        '<p><strong>Kriboard 开发者文档</strong> · 面向开发者与二次创作者 · 对应源码主线：线上正式插件 '
        '<code>0.1.1-fresh-1231</code>（鲜行版 1231 修复更新，2026-12-31 正式发布）· 当前线上前端构建 <code>20261231-152</code>。'
        '0.1.0 主线自 0.1.0-fresh（2026-12-25）起已发布；本文同时收录 2027-01-01 已发布的 0.2.0-fresh（构建 20270101-161，1.0.0 正式版前的低调阶段更新）的三语 i18n、设置精简、WebGL2 液态玻璃材质、真实录音音效、抓手模拟空格鼠标与开源许可专页等实现，官网下载已对应 0.2.0-fresh。</p>'
        '<p>开源许可：Unlicense（公共领域；Krita 宿主 API 边界见正文说明） · 仓库：'
        '<a href="https://github.com/ZMKK-rwithb/Kriboard" target="_blank" rel="noopener">GitHub - ZMKK-rwithb/Kriboard</a>'
        ' · 普通用户请看 <a href="manual.html">使用手册（用户版）</a></p>'
        '</div>'
    )

    return ("developer", "开发者文档 · Kriboard", hero, chapters, hot_words, foot)
