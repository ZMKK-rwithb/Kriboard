# -*- coding: utf-8 -*-
"""开发者文档第 3 卷：第 4 章 后端深潜与 Krita API 踩坑实录。"""
import ast
import os

from .htmlkit import P, UL, OL, H4, T, CO, CODE, CARDS, NEW, DEVTAG, SOON, esc


def extract_toolbox_tables():
    """用 AST 从 backends.py 提取 TOOLBOX_SHORT_NAMES 与 TOOLBOX_GROUP_NAMES，零手抄。"""
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    path = os.path.join(root, "krita", "kriboard", "backends.py")
    with open(path, encoding="utf-8") as f:
        src = f.read()
    tree = ast.parse(src)
    found = {}
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name) and t.id in ("TOOLBOX_SHORT_NAMES", "TOOLBOX_GROUP_NAMES"):
                    found[t.id] = ast.literal_eval(node.value)
    if len(found) != 2:
        raise RuntimeError("未能从 backends.py 提取工具箱常量表")
    short_map = found["TOOLBOX_SHORT_NAMES"]
    grp_map = found["TOOLBOX_GROUP_NAMES"]
    short_rows = [[str(i), "<code>" + esc(k) + "</code>", esc(v)] for i, (k, v) in enumerate(short_map.items(), 1)]
    grp_rows = [["<code>" + esc(k) + "</code>", esc(v)] for k, v in grp_map.items()]
    return len(short_map), short_rows, grp_rows


def build():
    n_tools, short_rows, grp_rows = extract_toolbox_tables()
    assert n_tools == 36, "TOOLBOX_SHORT_NAMES 预期 36 项，实际 %d" % n_tools

    subs = [
        {
            "id": "d-be-color",
            "title": "颜色读写：ManagedColor、foreGroundColor 与原生 HSX 移植",
            "kw": ["ManagedColor", "foreGroundColor", "colorForCanvas", "color_set_hsx", "native_color.py", "KoColorConversions", "color_rgbf", "native_precise"],
            "body": (
                P("颜色看起来就是三个数字 R、G、B，为什么在 Krita 插件里读写一个前景色能写出三条血泪经验？"
                  "因为 Krita 是正经支持 ICC 色彩管理、多种位深和 CMYK/Lab 文档的专业绘画软件，它给 Python 暴露的接口不是给你塞三个整数的。")
                + H4("坑一：ManagedColor 不是 QColor")
                + P("<code>View.foregroundColor()</code> 返回的是一个 <code>ManagedColor</code> 对象。它内部包着色彩空间指针（<code>KoColorSpace</code>）、ICC profile 和一串原始通道字节（<code>components()</code> / <code>data()</code>）。"
                    "如果你拿它直接当 <code>QColor</code> 用、或者天真地调 <code>.red() .green() .blue()</code>，要么报 AttributeError，要么拿到一串不知所云的字节。")
                + CO("warn", "源码注释里的亲身提醒：components() 取出来也可能偏色，要过 colorForCanvas",
                     P("看 <code>backends.py</code> 的 <code>_read_color</code> 方法头注释就写着："
                       "「必须用 <code>colorForCanvas()</code> 转到画布的色彩空间，直接取 components() 拿到的是前景色自己那个空间里的数值，显示出来会偏色。」"
                       "也就是说前景色对象可能绑定在文档某个特性文件或灰度/CMYK 空间上，正确姿势是 <code>mc.colorForCanvas(canvas)</code> 先转成当前画布对应的 <code>QColor</code>，再取 RGB；"
                       "需要高精度同步时则走原生通道拿 0~1 浮点 <code>color_rgbf</code> 和 <code>color_hsx</code>，并用布尔字段 <code>native_precise</code> 告诉前端这一帧的浮点精确通道是否可用。"))
                + H4("坑二：foreGroundColor 的大写 G——写错了 Krita 连屁都不放一个")
                + P("要给 View 写前景色，属性名是 <strong><code>foreGroundColor</code></strong>（<code>fore</code> 小写，中间的 <code>Ground</code> 的 <code>G</code> <strong>大写</strong>，活生生的怪驼峰）。"
                    "如果你在 Python 里凭英语直觉写成 <code>setProperty('foregroundColor', ...)</code> 或者 setattr 小写 g——<strong>不会抛任何异常</strong>。"
                    "PyQt/sip 对不存在的动态属性路径/属性设置常常静默返回 False，结果就是你的代码「执行成功」、日志干干净净、手机上也显示发送成功，只有电脑画布上的颜色死活不变。"
                    "这类 bug 查起来最费时间，因为你总会先怀疑网络丢包、怀疑协议字段没传对，最后拿 Grep 对字符串才发现是一个字母大小写。")
                + H4("坑三：为什么手机调 HSV，电脑算出来的色和桌面选择器差一截")
                + P("如果前端自己写一套网上搜来的 HSV/HSL 转 RGB 公式，再把 RGB 发给 Krita，看起来也能转，但放到 <code>HSI</code>、<code>HSY</code> 上就露馅了："
                    "不同软件对 HSI 的「强度 I 和饱和度 S 几何定义」、对 HSY 的「亮度 Y 权重系数」定义根本不一样。Krita 用的是自己 C++ 文件 <code>KoColorConversions.cpp</code> 里的实现。")
                + UL([
                    "<strong>解法一：逐行移植算法</strong>——项目里的 <code>native_color.py</code> 就是照着 <code>KoColorConversions.cpp</code> 逐行翻译的纯 Python 版 HSV/HSL/HSI/HSY 与 RGB 互转，确保后端参与换算时和 Krita 桌面原生选择器一模一样。",
                    "<strong>解法二：能走原生就走原生</strong>——前端发 <code>color.set</code> 时，如果 <code>args.model ∈ ('HSV','HSL','HSI','HSY')</code> 且 <code>vals</code> 是数组，<code>server.py</code> 直接走 "
                    "<code>p.submit(lambda: b.color_set_hsx(model, vals), wait=True)</code> 调 Krita 原生 HSX 接口，并且<strong>同步等它写完把真实颜色回读回来</strong>。"
                    "这里刻意写死了「异常不静默吞」：出错就抛上去回 <code>ack {ok:false, err:...}</code>，让前端弹错或记日志，绝不假装成功。普通 <code>{rgb:[r,g,b]}</code> 则走 <code>later</code> 异步 <code>b.color_set</code>。",
                    "<strong>顺带一句 color_ok</strong>：不是所有文档模式下前景色都能顺顺当当读写（例如某些特殊色彩空间/通道状态），所以 <code>state</code> 里专门有 <code>color_ok</code> 布尔字段和 <code>foreground_depth</code>，前端看到 <code>color_ok:false</code> 时别把当前色清成纯黑。",
                ])
            ),
        },
        {
            "id": "d-be-history",
            "title": "历史色彩全解密：为什么画过才入史、为什么清空后有时会回来",
            "kw": ["KisColorHistory", "KisColorPatchesTableView", "Qt.UserRole", "sigFGColorUsed", "palette.history.ver", "0.35", "_hist_has_seen", "palette.history"],
            "body": (
                P("历史色彩这个功能用户只觉得是「一排最近画过的颜色小格子」，但在 0.1.0 里，它背后是后端跟 Krita 的 Qt 表格重绘机制斗智斗勇写出来的一整套状态机（代码在 <code>_hist_native</code> / <code>_hist_sync</code>）。"
                  "它也是用户最容易跑来问「你们是不是写 bug 了」的地方——而很多「像 bug 的行为」其实是我们特意为真 bug 打的补丁。")
                + H4("1. 原生历史色到底藏在哪里，怎么按眼睛看到的顺序读出来？")
                + OL([
                    "找到颜色选择器 docker（<code>ColorSelectorNg</code>）里的历史色控件 <strong><code>KisColorHistory</code></strong>，它内部是一个表格视图 <strong><code>KisColorPatchesTableView</code></strong>。拿到它的 <code>model()</code>，用 <strong><code>Qt.UserRole</code></strong> 角色去取每一格的数据——取出来的是 <code>QColor</code>（不是直接显示文本）。",
                    "<strong>第 0 格不是颜色</strong>：Krita 历史表格的第 0 格是「清空历史」按钮的占位，它的 <code>UserRole</code> 取出来是 <code>None</code>。遍历不跳过它，你就会把「清空按钮」算成一个颜色。",
                    "<strong>行优先还是列优先，要看表格宽高</strong>：Krita 历史面板可以横铺也可以竖铺。当表格<strong>高度 ≥ 宽度（偏竖长）</strong>时按<strong>行优先</strong>读，否则（偏横宽）按<strong>列优先</strong>读。不这么判断的话，手机上第 2 个颜色到了电脑上可能是第 5 个，顺序全拧了。",
                    "<strong>控件没找到别放弃，2 秒后再扫一次</strong>：用户把颜色 docker 关了或布局特殊时一时找不到这个 view。找到后缓存引用避免每帧遍历；找不到时每 <strong>2 秒</strong>重新扫一次 docker 控件树。",
                ])
                + H4("2. 为什么「点色不入史」，非得画一笔才入史？")
                + P("在 <code>0.0.2-beta</code> 的 2026-12-16 补丁之前，Kriboard 是「选色/点色就入历史」。听着挺合理，结果用户画一张画，光是调色路上试了十个候选色，历史栏里就塞满了十个<strong>根本没在画布上画过一笔的试色垃圾</strong>，真正想找的「刚才画过那个肤色」早被挤没影了。")
                + P("现在对齐的是 Krita 原生 <strong><code>sigFGColorUsed</code>（前景色被真正使用）信号语义</strong>：只有用户用画笔<strong>真正画了一笔</strong>（且这一笔使用的前景相对画前发生了变化），才记进历史；<strong>用橡皮擦画的不入史</strong>。"
                    "所以手机端 <code>color.set</code>、<code>color_set_hsx</code>、<code>pal.use</code> 都<strong>只改前景色，绝不写历史</strong>——你在五合一色带上点一个历史色想试色，它的位置也不会被你点一下突然跳到队首去，只有你真画一笔它才按规则变动。")
                + P("升级迁移也考虑到了旧用户的存量污染：后端在 <code>kritarc</code> 的 <code>[kriboard]</code> 组下写了一个版本钥匙 <strong><code>palette.history.ver = \"2\"</code></strong>。"
                    "老用户第一次跑新后端时没这个键（或值不是 2），后端会<strong>一次性清掉以前按旧逻辑攒下的脏历史存档</strong>，从干净状态开始记「画过的色」。这是一次性迁移，不是每次启动都清。")
                + H4("3. 持久化与合并去重（存在哪、保留多少）")
                + UL([
                    "<strong>存哪</strong>：历史色数组持久化在 <code>kritarc</code> <code>[kriboard] palette.history</code>，所以关掉 Krita 明天再开还在。",
                    "<strong>怎么合并</strong>：当从原生表格读到的非空列表非空时，<strong>以 Krita 原生顺序为主</strong>，再把 <code>kritarc</code> 里存过但当前原生表没出现的旧颜色补在后面，合并后<strong>截断保留前 64 个</strong>。推给前端的 <code>state.pal.hist</code> 就是这个数组（五合一色带只取前 8 个）。",
                    "<strong>去重容差</strong>：RGB 三个通道两两差值都 <strong>≤ 2</strong> 就视为同一个颜色合并。为什么不是完全相等？因为笔刷抗锯齿、屏幕/画布 ICC 往返、浮点量化回读，同一个色常常差 1 个色阶，不去重的话历史栏会被十几格肉眼分不出差别的「双胞胎色」塞满。",
                ])
                + H4("4. 最硬核的一课：0.35 秒「假清空」鉴别状态机")
                + P("真机调试时出现过一件特别灵异的事：用户只是切了一下窗口，回来发现攒的历史色全没了。查了半天才发现——"
                    "<strong>Krita 刷新历史色面板的内部实现，是先调 <code>clear()</code> 把表格清空，再循环逐格把颜色塞回去</strong>！"
                    "在这个几毫秒到几十毫秒的中间态里，后端一读 <code>model()</code> 看到的就是一张空表。早期后端「见空表就清空持久化存档」，结果把重绘中间态当成了用户点了「清空历史」。")
                + P("现在的解法是加了一个状态标记 <code>_hist_has_seen</code>（<strong>本次 Krita 会话里是否曾经见过非空的原生历史表</strong>），把读表结果分成三种情况处理：")
                + CODE("""# 每次 _hist_sync 检查原生 KisColorPatchesTableView 伪代码：
native = read_native_colors(skip_index_0=True, order_by_aspect=True)

if native 非空:
    _hist_has_seen = True
    _empty_since = None                 # 清空计时器清零
    合并(native 顺序为主, kritarc[palette.history] 旧色补齐)
    按 RGB 三通道差 <= 2 去重，截断前 64 个
    写回 kritarc [kriboard] palette.history

elif _hist_has_seen == True:
    # 情况 B：本会话明明见过颜色，现在突然全空 → 可能是用户清空，也可能是重绘闪空
    开始计时（_empty_since）
    if 连续空白时长 >= 0.35 秒:
        # 只有连续空了 350ms，才相信是用户主动点了「清空历史」
        真正清空 kritarc 持久化历史
        _hist_has_seen = False
    # 若 0.35s 内颜色又填回来了：上面「native 非空」分支会把计时清零，当作无事发生

else:  # _hist_has_seen == False
    # 情况 C：刚重启 Krita，原生表天生是空的，本次会话还没画过画、没见过非空表
    # 绝不清空 kritarc！把上次会话攒的历史色继续显示出来，
    # 等用户开始画新颜色后，新颜色自然通过分支 A 进入并更替。""")
                + CO("why", "为什么有人重启后「清空过的历史色又回来了」？这是保护机制，不是失忆",
                     P("把状态机三段连起来看你就明白用户那句抱怨从哪来了：如果用户昨晚清了历史，但清空后马上重启 Krita，新会话刚启动原生表本来就是空的、"
                       "<code>_hist_has_seen</code> 还是 False（新会话还没见过非空表），后端分不清「新会话还没画」和「用户刚清空」，于是保守地保留 <code>kritarc</code> 跨会话存档。"
                       "<strong>想彻底清空重开：手动清空后在原生面板里确认空了、保持几秒（超过 0.35s 触发真清空）再重启 Krita</strong>。用 0.35 秒的等待换「绝不把 64 个攒了几天的颜色误删」，这笔账太值了。"))
            ),
        },
        {
            "id": "d-be-palfile",
            "title": "色板 .gpl 读写与 Krita 资源快照限制",
            "kw": [".gpl", "Palette.save", "KoColorSet", "addEntry", "resources palette", "palette.current"],
            "body": (
                P("色板模块表面上是「画一堆小色块，点一下就换前景色」，真正折腾的是：<strong>怎么让加色/删色既立刻出现在手机，又立刻出现在电脑当前色板面板，还能存成文件明天还在</strong>。")
                + CO("why", "为什么不直接调 Krita 的 Palette.save()？因为它只拿相对路径写文件，永远返回 False",
                     P("Krita Python API 暴露的色板保存方法（<code>Palette.save()</code> / <code>KoColorSet.save()</code>）有个著名的坑：它内部只拿了一个文件名相对路径去写文件，"
                       "而不是拼上 Krita palettes 资源目录的完整绝对路径。结果在插件运行时的工作目录下根本写不到正确位置，<strong>永远返回 False</strong>。")
                     + P("我们的做法是绕开它：<strong>内存和磁盘双管齐下</strong>。内存里调 <code>KoColorSet.addEntry</code> 加条目，让电脑当前打开的原生色板面板<strong>当场立刻刷新看到新颜色</strong>（不用重启）；"
                         "磁盘上自己按标准 GIMP <code>.gpl</code> 文本格式拼字符串（头写 <code>GIMP Palette</code>、<code>Name: ...</code>、<code>Columns: ...</code>，每行 <code>R G B\\t颜色名</code>），"
                         "用 Python 绝对路径 <code>open(..., 'w', encoding='utf-8')</code> 写进 Krita 的 palettes 资源目录。100% 可靠，格式也是通用色板格式，别的软件都能认。"))
                + T(["命令 / 场景", "后端做的事", "为什么电脑端表现不同"], [
                    ["<code>pal.add</code>（加色）", "写 .gpl 文件 + <code>KoColorSet.addEntry</code> 同步内存", "当前打开的这个色板在内存和磁盘同时更新，<strong>当场可见</strong>"],
                    ["<code>pal.del</code>（删色）", "删指定下标条目并落盘 .gpl，后续下标前移", "当前色板当场更新"],
                    ["<code>pal.new</code>（新建色板）", "新建 .gpl 文件并设为当前色板", "<strong>手机立刻能选能用；电脑原生「色板」下拉列表要重启 Krita 才会出现新名字</strong>"],
                    ["<code>pal.sel</code>（选色板）", "切当前色板（或 <code>*hist</code> 历史视图），写 <code>kritarc [kriboard] palette.current</code>", "持久化记忆，重启 Krita 后自动恢复上次选的那块色板"],
                    ["<code>pal.use</code>（用色）", "只把颜色写入前景色", "不改色板内容，也不入原生历史色"],
                ])
                + P("「新建色板后电脑下拉框要重启才能看到」不是我们的缓存偷懒，而是 Krita 的底层机制："
                    "<code>Krita.instance().resources('palette')</code> 返回的是 Krita <strong>启动那一刻扫描 palettes 目录生成好的资源快照</strong>，"
                    "而 Krita 的 Python API <strong>没有提供重新扫描色板目录的入口</strong>。因为后端给手机返回色板列表时<strong>合并了 palettes 目录的实时磁盘文件扫描</strong>，手机才能绕过这个启动快照限制立刻看到新色板。"
                    "跟用户解释清楚这一点，他们就不会以为新建失败了（用户版 FAQ 第 28 条写的就是这句话）。")
            ),
        },
        {
            "id": "d-be-presets",
            "title": "笔刷预设读取与缩略图缓存",
            "kw": ["resources preset", "dict", "resourcecache.sqlite", "paintoppresets", "distinct", "image()", "56x56", "preset.refresh"],
            "body": (
                P("笔刷预设比色板轻不了多少：Krita 用户动辄装几百根笔刷，如果每 0.1 秒把几百张缩略图渲染一遍推给手机，界面早卡死了。这一节讲预设列表怎么读、标签怎么查、图怎么压。")
                + CO("warn", "resources('preset') 返回的是 dict！遍历它直接拿到的是字符串名字",
                     P("早年写预设列表的人（就是我）顺手写了 <code>for r in res:</code>，以为拿到的每个 <code>r</code> 是一个笔刷 Resource 对象，结果下一行 <code>r.name()</code> 直接炸 <code>AttributeError</code>——"
                       "因为 <code>Krita.instance().resources('preset')</code> 返回的是一个 <strong>Python dict</strong>，key 是预设名字符串，value 才是 <code>Resource</code> 对象！"
                       "直接遍历 dict 拿到的是一串 key。正确写法是 <code>res.values()</code> 遍历对象，或者 <code>res.get(name)</code> 按名字精确取。"))
                + H4("标签（tags）为什么不调 Resource API，而是直接读 SQLite？")
                + P("某些 Krita 版本里 <code>Resource</code> 对象暴露的 tags 接口读不全。后端干脆直读 Krita 自己的资源缓存数据库："
                    "Windows 在 <code>%APPDATA%\\krita\\resourcecache.sqlite</code>，Linux 在 <code>~/.local/share/krita/resourcecache.sqlite</code>。")
                + UL([
                    "先在 <code>resource_types</code> 表里查到类型名 <code>'paintoppresets'</code> 对应的 id；",
                    "再拿这个类型 id 联表查询 <code>tags</code> 与 <code>resource_tags</code>（资源与标签的多对多关联表）；",
                    "<strong>SQL 查询必须加 <code>distinct</code></strong>：资源缓存表里一个笔刷可能有多条重复的关联记录，不加 distinct 查出来的标签数组会重复好几遍，前端按标签筛选时数量翻倍。",
                ])
                + H4("缩略图压缩与 5 分钟缓存：147 张笔刷只要约 290KB")
                + P("每张笔刷缩略图的后端生成流程：调 <code>Resource.image()</code> 拿到 QImage → 缩放成 <strong>56×56</strong> 像素 → 转 <strong>JPEG 质量 80</strong> → base64 编码。"
                    "实测平均一张只有 <strong>约 1.8KB</strong>，一套 147 张笔刷加起来才约 <strong>290KB</strong>，局域网 Wi-Fi 下一眨眼就传完了。")
                + P("前端拿全量列表的方式是发一次 <code>sys.diag</code>，从返回的 <code>presets</code>（结构 <code>{tags, items:[{name, tags, thumb}], cur}</code>）拿到带标签和缩略图的完整清单，"
                    "前端 <code>KB.loadPresets</code> 全局缓存一份，之后打开笔刷目录抽屉、槽位选笔弹窗都直接用缓存滚动渲染，不用每次翻页都找电脑要数据。")
                + P("后端这边的预设索引缓存有效期是 <strong>5 分钟</strong>（防止每 12Hz 或每次点开目录都去扫几百个 Resource 把 Krita 卡一下）。如果用户刚往 Krita 里导入了一批新笔刷想马上看到，"
                    "发 <code>param.set {id:'preset.refresh'}</code>，后端把缓存时间戳 <code>_preset_at</code> 强制清零，下一次访问立刻重建索引。")
            ),
        },
        {
            "id": "d-be-eraser",
            "title": "橡皮擦的三个概念与双击切橡皮",
            "kw": ["app.eraser", "eraser_preset_action", "bnEraser", "previous_preset", "E 键", "橡皮混合模式"],
            "body": (
                P("画手对「橡皮擦」的理解和程序员对「Eraser」这个词的理解，经常不在一个频道上。Krita 里其实同时存在<strong>三个完全不同的「橡皮」概念</strong>，搞混了就会出「按一下橡皮，换回原笔刷发现原笔刷也变成擦除模式了」的惨案。")
                + CARDS([
                    ("概念一：橡皮擦工具（Eraser Tool）", P("工具箱里的一个独立工具（跟画笔工具并列）。切过去你就离开了画笔工具，切回来还要再选笔刷——画手画画时最讨厌来回切工具。")),
                    ("概念二：笔刷预设的「擦除」混合模式", P("笔刷设置（Brush Settings）里把当前笔刷的混合模式改成 Eraser（擦除），或者点工具选项栏里的 <code>bnEraser</code> 按钮。"
                        "橡皮还是那个笔刷形状，但画出来变成擦掉像素。<strong>注意：它会修改当前笔刷预设的擦除状态！</strong>")),
                    ("概念三：临时橡皮预设切换（E 键）", P("Krita 默认键盘 <code>E</code> 绑定的动作 <code>eraser_preset_action</code>。按一下切到专用橡皮预设，再按一下切回<strong>你刚才正在用的那根笔刷</strong>——这才是画手要的「按一下擦两笔、再按一下接着画」。")),
                ])
                + H4("Kriboard 的双击切橡皮怎么选？")
                + P("旋钮双击（或绑定了 <code>app.eraser</code> 的动作）发的是 <code>param.set {id:'app.eraser'}</code>，后端 <code>_toggle_eraser()</code> 优先级非常明确：")
                + OL([
                    "<strong>第一优先：调 <code>Krita.instance().action('eraser_preset_action').trigger()</code></strong>——完全走 Krita 原生 E 键同一条路，切回笔刷干净利落，绝不污染你正在用的画笔预设属性。",
                    "<strong>兜底方案（仅当上面 action 不存在或抛异常时）</strong>：在工具选项里找 <code>objectName == 'bnEraser'</code> 的按钮执行 <code>.click()</code>。"
                    "⚠️ 再强调一遍这个坑：<code>bnEraser</code> 是概念二的「当前笔刷切擦除模式」按钮，用它兜底时它会<strong>改变当前笔刷预设的混合模式</strong>，切回去后原笔刷可能变成擦除模式——所以只能在原生 E 键动作失效时才用。",
                    "另外还有一个姊妹命令 <code>app.prev_preset</code>（调 <code>previous_preset</code> 动作），功能是切回<strong>上一根笔刷预设</strong>（不是切橡皮），别跟 <code>app.eraser</code> 搞混。",
                ])
                + CO("tip", "#75 在这里修掉的小 bug：MockBackend 的 TypeError",
                     P("路由 <code>param_set</code> 调 <code>_app_cmd</code> 时只传一个参数（命令名 <code>action</code>），而旧版 <code>MockBackend._app_cmd</code> 签名写成了多形参形式，"
                       "导致 Mock 模式下一点 <code>app.eraser</code> 就抛 <code>TypeError: takes 2 positional arguments but 3 were given</code>。"
                       "#75 把 Mock 和真机的函数签名对齐成一致的 1 参数，保持两端行为契约相同。"))
            ),
        },
        {
            "id": "d-be-layers-base",
            "title": "图层树遍历：UUID、倒序 childNodes、空组与 revision 为什么含 depth",
            "kw": ["_uid", "UUID", "path", "childNodes", "reversed", "grouplayer", "revision", "depth", "opacity 255"],
            "body": (
                P("图层树是所有图层面板模块（图层条、图层面板、图层抽屉）的地基。地基里每一个看似多此一举的判断，背后都对应一个真机上出过的洋相。")
                + UL([
                    "<strong>主键用 UUID，不用数组下标</strong>：后端 <code>_uid(kid)</code> 取的是 <code>kid.uniqueId().toString()</code>，这是一串跟图层绑定一辈子的 UUID，你移动它、在它上面插十个层，UUID 都不变。"
                    "万一读不到 UUID，<code>_uid</code> 才退回下标路径 <code>path</code>（形如 <code>'0/2/1'</code>）。前端发 <code>layer.select</code>、<code>layer.move</code> 等指令传的 <code>id</code> 优先用 UUID，避免删了一层后下标全错位。",
                    "<strong>childNodes() 是「从下往上」排的，必须倒序</strong>：Krita 内部子节点列表索引 0 是<strong>最底层</strong>，而画手看图层面板的习惯是<strong>最顶层排第一行</strong>。"
                    "所以 <code>_walk</code> 遍历 <code>kids</code> 时写 <code>for i in range(len(kids)-1, -1, -1)</code>——注意它的 <code>path</code> 下标仍然记的是原始 <code>i</code>（这样 <code>_find</code> 按原始下标路径找节点还能对得上），只是把显示顺序翻转成了顶在前。",
                    "<strong>空组判定：type 为主，childNodes 为辅</strong>：源码里写的是 <code>is_grp = (str(kid.type()) == 'grouplayer'); if not is_grp: is_grp = bool(kid.childNodes())</code>。"
                    "为什么先判 <code>type</code>？因为<strong>刚新建的空图层组 <code>childNodes()</code> 是空的</strong>！如果只用「有没有子节点」判断组，空组立刻被误判成普通像素层，前端连个展开箭头都不给它。先判 grouplayer 保证空组也是组，再对非组补查子节点兜底。",
                    "<strong>布尔属性要用 getattr 包住再调</strong>：读 <code>locked / alpha_locked / inherit_alpha / collapsed</code> 这四个字段时，代码分别映射 <code>kid.locked</code>、<code>kid.alphaLocked</code>、<code>kid.inheritAlpha</code>、<code>kid.collapsed</code>，"
                    "并且统一用 <code>fn = getattr(kid, meth, None); item[key] = bool(fn()) if callable(fn) else False</code>（每个再套 try）。源码注释解释了为什么：如果直接在元组里写 <code>kid.locked</code>，构造元组那一刻就求值了，"
                    "遇到不支持该方法的节点类型直接抛异常，<strong>整棵图层树遍历中途夭折</strong>。",
                    "<strong>revision 哈希里为什么特意放 depth</strong>：<code>revision</code> 是对有序图层序列的 <code>id, name, visible, opacity, mode, locked, alpha_locked, inherit_alpha, collapsed, group, depth</code> 以及当前激活层 id 算的滚动哈希。"
                    "设想你把一个图层<strong>从根级拖进一个组</strong>，但它在屏幕上上下位置没变、名字没变、甚至同层下标碰巧也没变——如果不把缩进深度 <code>depth</code> 放进哈希，<code>revision</code> 就不变，服务端就不推新 <code>layers</code> 帧，手机上的图层就永远不往里缩一格！加上 <code>depth</code> 一进组哈希就变，立刻重推。",
                    "<strong>2 秒内存缓存与主动清缓存</strong>：遍历整棵图层树有开销，后端缓存图层收集结果，只有 <code>time.time() - self._cache_at &gt; 2.0</code>（超过 2 秒）才重新 <code>_collect()</code>；主动执行图层写操作时清缓存立即刷新。"
                    "（注意：因为 state 里带 <code>layers_rev</code>，12Hz 心跳只需要对比哈希/版本，不用每帧把全量图层字典塞 state 里。）",
                    "<strong>不透明度 0–255 与 0–100 的换算</strong>：Krita 底层 <code>Node.opacity()</code> / <code>setOpacity()</code> 用的是 <strong>0–255 整数</strong>，Kriboard 面板用的是 <strong>0–100 百分比</strong>。"
                    "写入时 <code>setOpacity(int(round(v * 255 / 100)))</code>，写完<strong>再读回纠一次单位</strong>——因为浮点换算和 Qt 整数取整边界会让你设 50% 读回 49%，反复几次读数就看着像在乱跳。",
                ])
            ),
        },
        {
            "id": "d-be-layers-move",
            "title": "图层移动三连坑与「从底到顶重摞法」",
            "kw": ["layer.move", "removeChildNode", "addChildNode", "above", "setChildNodes", "重摞", "bottom"],
            "body": (
                P("这大概是整个后端最让人怀疑人生的一段代码。如果你只看 Krita Python API 的函数签名，你会以为移动图层就是一行代码的事："
                  "<code>new_parent.addChildNode(node, above_node)</code>。听起来多优雅——插到 <code>above_node</code> 上面不就行了吗？"
                  "真在用户的 <code>.kra</code> 文档里跑起来，你会发现它有三个连环坑，坑坑都能让你调一晚上。")
                + OL([
                    "<strong>坑一：同父直接 addChildNode 是空操作</strong>。如果 <code>node</code> 本来就已经是这个 <code>parent</code> 的孩子，你直接调 <code>parent.addChildNode(node, above)</code> 想调整它在同组里的位置，Krita 内部一看「这孩子已经在我名单里了」直接忽略！"
                    "必须先调 <code>parent.removeChildNode(node)</code> 把它从孩子列表里摘下来，再 <code>addChildNode</code> 挂回去，它才会真的挪动位置。",
                    "<strong>坑二：above 参数在真实 .kra 文档里经常被无视</strong>。实测给 <code>addChildNode(node, above)</code> 传了明确的 <code>above</code> 节点，Krita 经常懒得理你，一律把节点丢到<strong>最顶</strong>——跟你传 <code>above=None</code>（放最顶）效果一模一样。"
                    "那换官方另一个接口 <code>parent.setChildNodes([n1, n2, n3])</code> 按列表顺序排总行吧？也不靠谱，传有序列表进去，实际出来的子节点顺序可能是乱的。",
                    "<strong>坑三：怎么破？只用唯一 100% 听话的两个原语</strong>。既然 <code>removeChildNode(n)</code>（摘掉）和 <code>addChildNode(n, None)</code>（往顶上挂）每次都绝对听话，其他语义都不可靠，那就<strong>只用这两个原语</strong>：把目标顺序数组按<strong>从底到顶</strong>的顺序循环，每一层先摘下来再往顶上摞！",
                ])
                + CODE("""# 「从底到顶重摞法」伪代码（把上面两个 100% 听话的原语组合起来）
# target_bottom_to_top: 期望的最终顺序，索引 0 是最底层，最后一个是最顶层

for node in target_bottom_to_top:          # 先处理最底，最后处理最顶
    if node.parent() is not None:
        node.parent().removeChildNode(node) # 1) 一定先摘下来（否则同父空操作）
    new_parent.addChildNode(node, None)     # 2) 往顶上挂（above=None 放最顶，最可靠）

# 为什么这样对？像往桌上摞盘子：
# 先放最底层盘子 A → 桌上是 [A]
# 再往顶放 B（摘了重挂到顶）→ 变成 [A, B]
# 最后放最顶层 C → 变成 [A, B, C]
# 出来的 childNodes 顺序严丝合缝等于 target_bottom_to_top！""")
                + P("<strong>和前端拖放指示线的配合</strong>：因为 <code>above</code> 参数本身不靠谱，后端 <code>layer.move</code> 的参数设计也就直白了——传目标父级 <code>parent</code> 和参照关系（<code>above</code> 指逻辑上的目标位置参照，"
                    "落到重摞序列里计算；要放到父级最底部时显式传 <code>bottom: 1</code> 走底边边界分支）。前端画拖放提示时，亮线画在<strong>目标行的上方</strong>一条线表示「插到这一行上面」，拖到列表末尾/底部时用 <code>bottom:1</code> 明确表示落到最底，不跟 <code>above=None</code>（放最顶）的默认语义打架。")
            ),
        },
        {
            "id": "d-be-merge-undo",
            "title": "合并图层与一次 Ctrl+Z 撤销回位机制",
            "kw": ["mergeDown", "layer.merge", "QUndoStack", "edit_undo", "QTimer.singleShot", "_undo_follow", "_undo_guard", "补刀"],
            "body": (
                P("合并图层和撤销这两件事，单看都很小，凑在一起就出了两个特别反直觉的现象：一个是「明明合并成功了函数却返回 False」，另一个是「合并完按一次 Ctrl+Z 撤不干净」。")
                + H4("mergeDown() 的两个反直觉真相（以及 #75 修掉的误用）")
                + OL([
                    "<strong>它保留下层、删除本层</strong>：<code>node.mergeDown()</code> 合并的是「本层 + 下面那一层」，合并结果挂在<strong>下面那层</strong>身上，连图层名字都沿用下面那层的名字，原来的上层节点被删掉。"
                    "如果你想当然以为「合并后保留上面这层的名字」，用户图层名突然变成下一层的名字会吓他一跳。",
                    "<strong>它的返回值经常是 False，不能拿来判断成败</strong>！千万不要写 <code>if node.mergeDown():</code>。"
                    "#75 清理前代码就是信了返回值，把明明合并成功的操作当成失败处理，导致后端报错或触发错误的回滚逻辑。"
                    "正确做法是：<strong>调用前后对比该父级的 <code>childNodes()</code> 数量和节点身份</strong>——子节点数减了 1、且被合并的上层节点已经不在 childNodes 里，才说明真合并成功了。",
                ])
                + P("多选合并一组图层（<code>layer.merge {ids:[...]}</code>）时，要求它们是<strong>同父级、连续、非组</strong>图层，执行方式是<strong>从最下面的一对开始循环</strong>调 mergeDown，"
                    "<strong>每合并一对都重新读一次 <code>childNodes()</code></strong>，直到只剩一层——因为每次合并后下层对象引用和节点列表都变了，拿循环开始前抓的旧列表接着用必炸。")
                + H4("为什么合并一次，Ctrl+Z 要按两三下才能回去？")
                + P("在 Krita 的撤销栈（<code>QUndoStack</code>）里，「合并 A 和 B」或「把 A 移进组 G」这种复合操作在底层可能被拆成了<strong>多条撤销命令</strong>：比如第 1 条记录「把 A 从原位置移除」，第 2 条记录「把 A 插进合并结果/新组」。")
                + P("用户在电脑上按一次 Ctrl+Z，Krita 只弹栈顶那一条——只把「插入」撤了，A 变成一个游离在原位置之外的图层，既没回到原顺序也没合回去。用户一脸懵：「我就合并了一层，怎么撤销一下图层飞了？」")
                + H4("解法：挂钩撤销信号 + 下一拍比对序列 + 精准「补第二刀」")
                + P("后端实现了一组钩子（<code>_on_edit_undo</code> 与 <code>_undo_follow</code>），思路听着像人话版「看着点别撤歪了」：")
                + CODE("""# ① 复合操作（合并/编组）完成时，记下「事后期望图层序列」快照 after
#    同时挂钩 Krita 的撤销动作（edit_undo）

# ② 用户按下 Ctrl+Z（或点撤销按钮）→ 触发 _on_edit_undo：
#    注意：撤销信号触发的那一刻，QUndoStack 往往还没真正执行完撤销！
#    这时候立刻读图层树看到的还是撤销前的旧样子。
#    所以绝不在信号回调里立刻判断，而是：
QTimer.singleShot(0, self._undo_follow)    # 推迟到下一轮 Qt 事件循环再查

# ③ _undo_follow 里读当前真实序列 cur，跟 after 比：
if cur == after:
    # 撤销还没落地（或这次撤销跟咱们无关）→ 继续等下一拍观察，不轻举妄动
    pass
elif cur == (after 去掉「刚被插入的那个节点」):
    # 铁证如山：这一刀只撤掉了「插入/新建」那半步！图层正处于游离中间态
    # → 自动补执行第二刀撤销，把剩下的半步也撤掉，图层干净回位
    trigger_undo_once_more()
else:
    # 其他一切情况（画笔笔触、删除图层、普通移动组……不匹配特定模式）
    # → 立刻放弃干预，绝不多按那一刀！""")
                + P("这套机制能安全上线，全靠两条安全阀：")
                + UL([
                    "<strong><code>_undo_guard</code> 重入锁</strong>：我们自动补发第二刀撤销时也会触发撤销信号，如果没有锁，<code>_on_edit_undo</code> 会再次进入并补第三刀、第四刀……直接无限连锁把用户的画撤没。<code>_undo_guard</code> 在自己触发的撤销期间屏蔽钩子重入。",
                    "<strong>快照首次撤销即消费，绝不留时间窗残留</strong>：<code>after</code> 快照在一次撤销处理中立刻被消费清空。不会出现「十分钟前合并过一次，现在按 Ctrl+Z 想撤销一笔画，结果系统以为你还在撤那次合并」的灵异误伤。",
                    "<strong>宁可不帮，绝不乱撤</strong>：除了「cur 恰好等于 after 去掉插入节点」这一种精确匹配的中间态，其他情况一律不插手——因为多撤掉用户刚画的一笔，比让用户多按一次 Ctrl+Z 严重一百倍。",
                ])
            ),
        },
        {
            "id": "d-be-modes",
            "title": "14 组 132 项混合模式的自动化采集",
            "kw": ["modes.json", "132", "14 组", "cmbComposite", "activated", "KisSignalCompressor", "blendingMode"],
            "body": (
                P("Krita 有 132 种混合模式（普通、正片叠底只是冰山一角，还有一堆 HSI/HSL/HSV/HSY 调整、二元逻辑、二次方、取模运算模式），分成 14 个组。"
                  "Krita 的 Python API <strong>没有</strong>一个「返回所有混合模式 id、中文名和分组」的现成接口。前端图层面板那个漂亮的分组混合模式下拉列表，是怎么来的？")
                + P("答案有点「笨」，但特别扎实：写个一次性采集脚本，在真机 Krita 里找到图层面板（Layers docker）的<strong>混合模式下拉框 <code>cmbComposite</code></strong>，像人手一样把 132 个下拉项挨个选一遍，把 Krita 自己生效后的真实内部 id 和中文名抄下来。")
                + H4("为什么不直接 setCurrentIndex(i) 然后读值？三个坑等着你")
                + OL([
                    "<strong>坑一：setCurrentIndex 不发 activated 信号</strong>。Qt 的 <code>QComboBox.setCurrentIndex(i)</code> 只改下拉框当前显示项，发的是 <code>currentIndexChanged</code>；而 Krita 图层面板切混合模式监听的是用户选择信号 <code>activated[int]</code>。"
                    "所以采集时必须 <code>cmbComposite.setCurrentIndex(i)</code> 之后<strong>手动发 <code>cmbComposite.activated[int].emit(i)</code></strong>——这也再次印证了 Krita 控件「setter 不等于用户操作」的铁律。",
                    "<strong>坑二：KisSignalCompressor 有 100ms 左右的延迟</strong>。Krita 为了防止用户疯狂切换下拉框卡死，内部用 <code>KisSignalCompressor</code> 信号压缩器把连续变更合并推迟执行（约 100ms 才真正应用到图层）。"
                    "如果 emit 完信号立刻去读 <code>activeNode().blendingMode()</code>，你读到的还是<strong>上一个模式</strong>，采出来 132 项全错位一格！所以每次选完必须<strong>等约 100ms</strong>再读真实生效的 <code>activeNode().blendingMode()</code>。",
                    "<strong>坑三：采集完要恢复现场并落盘静态库</strong>。132 项全部拿到「中文名 <code>itemText(i)</code> + 真实内部 id（如 <code>normal</code>）+ 分组归属」后，落盘成前端静态文件 <strong><code>web/modes.json</code></strong>（14 组共 132 项）。"
                    "前端图层抽屉的混合模式下拉直接读这个静态 JSON 并按它发 <code>layer.mode</code>，不用每次打开面板都去折腾一遍 Krita 的 <code>cmbComposite</code> 下拉框（要是每次打开都切一遍，用户当前图层的混合模式会被切得乱七八糟还刷满撤销栈）。",
                ])
            ),
        },
        {
            "id": "d-be-pan",
            "title": "画布平移黑科技：在 388 个滚动条里找到当前 MDI 画布那两条",
            "kw": ["canvas.pan", "canvas.sim_hand", "QScrollBar", "KisCanvasController", "388", "span", "activeSubWindow", "winId", "pan.x", "pan.y", "SendInput", "VK_SPACE", "MOUSEEVENTF_ABSOLUTE", "sid", "sim_hand", "看门狗"],
            "body": (
                P("抓手模块（<code>hand</code>）要在手机上用手指拖一下，就把电脑上的画布平移过去。听起来太基础了，结果一查 Krita Python API——<strong>根本没有 <code>view.pan(dx, dy)</code> 这种接口</strong>！"
                  "Krita 的 <code>Canvas</code> 类暴露给 Python 的视口变换主要是缩放（<code>setZoomLevel</code>）和旋转，偏偏就没给平移。")
                + P("那怎么办？只能往 Qt 层往下看：Krita 画布视口在平移时，窗口滚动条（<code>QScrollBar</code>）的值也在跟着变——说明画布平移在 Qt 内部就是由水平、垂直两条滚动条驱动的。于是有了这套「滚动条黑科技」，背后连着闯过四道关：")
                + OL([
                    "<strong>第一关：普通 findChildren 找不到这两条滚动条</strong>。画布滚动条是 <code>KisCanvasController</code> 创建并持有为 <strong>QObject 子级（QObject children）</strong> 的对象，并不是普通 widget 树里随手能 <code>findChildren(QScrollBar)</code> 搜到的子 widget。得按 QObject 对象树去找。",
                    "<strong>第二关：整个主窗口大约有 388 个 QScrollBar！</strong>图层属性面板、工具选项、各个滚动区、历史面板……到处都有滚动条，全局搜出来近四百个，哪两条才是主画布视口的？"
                    "看滚动条的 <strong><code>maximum() - minimum()</code>（滚动范围 span）</strong>：普通小面板列表的滚动范围一般只有几十到几百，而一张几千上万像素的大画布视口，滚动 span 是<strong>四位数（几千以上）</strong>的大块头——按 span 大筛选立刻筛掉九成九的杂鱼。",
                    "<strong>第三关（最关键）：多文档时必须限定在当前 activeSubWindow() 子树里找</strong>。如果只按 span 大在整个 Krita 主窗口里全局找，当用户同时打开了 3 个 <code>.kra</code> 文档（MDI 子窗口叠放）时，3 个文档画布各有 1 对超大滚动条——全局找永远找到<strong>第一个文档</strong>的那两条！"
                    "结果你在第二个文档上拖抓手，第一个文档的视图在动，或者你眼前的画布纹丝不动。正确做法是：先拿 <code>QMdiArea.activeSubWindow()</code>，<strong>只在当前激活子窗口的 QObject 子树内</strong>找 span 够大且 <code>isVisible()</code> 的水平、垂直两条滚动条。",
                    "<strong>第四关：缓存句柄与方向语义</strong>。找到 h/v 两条滚动条后按当前子窗口的 <code>sub.winId()</code> 缓存起来，下次平移先检查缓存是否仍属于当前激活子窗口（切了文档句柄变了就重找）。"
                    "平移调用的是 <code>sb.setValue(sb.value() - d)</code>——注意是<strong>减 d 不是加 d</strong>：因为 <code>dx/dy</code> 正数表示手指往右下推、画布内容跟着手指往右下走（视野往左上移），滚动条 value 自然要反向减。走 Qt 原生滚动条 <code>setValue</code> 路径，画面重绘干净平滑不撕裂。",
                ])
                + H4("新默认路径：模拟空格鼠标（sim_hand，为后续「触控板」方向铺路，模块名现阶段仍叫「抓手」）")
                + P("用户提出想让抓手换一种更接近触控板的方案：对焦在画布上、相当于按住电脑空格键、再模拟移动鼠标来推画布。这条链路完全绕开滚动条，走的是 <strong>Win32 系统级输入注入（<code>SendInput</code>）+ Krita 原生按住空格临时抓手</strong>。协议入口为 <code>canvas.sim_hand</code>，能力通过握手帧 <code>welcome.features.sim_hand</code>（<code>bool(KritaBackend.SIM_HAND_OK)</code>，仅 Windows 为 True）下发。")
                + UL([
                    "<strong>start（对焦 + 按空格，必须在 GUI 主线程）</strong>：<code>_sim_hand_op</code> 用 <code>pump.submit(lambda: b.sim_hand('start', sid=sid), wait=True, timeout=1.5)</code> 提交到主线程：先用 ctypes <code>GetCursorPos</code> 记下原光标位置 <code>_sim_orig_pos</code>，再 <code>Krita.instance().activeWindow().qwindow().activateWindow()/raise_()</code> 激活窗口、对当前画布 <code>qwidget().setFocus(Qt.OtherFocusReason)</code>，把系统光标 <code>SetCursorPos</code> 到画布中心（存为浮点基准 <code>_sim_cx/_sim_cy</code>），最后 <code>SendInput</code> 发送 <code>VK_SPACE</code>（0x20，flags=0）按下。若上一轮还残留按着空格，先干净松开再重来。",
                    "<strong>move（系统级绝对坐标鼠标移动，绕开指针加速）</strong>：前端 <code>simModeRun</code> 下把位移发给 <code>canvas.sim_hand</code>（不走 <code>canvas.pan</code>，因此不进 <code>_pan_later</code> 滚动条合并器）。后端 <code>move</code> 直接在收包线程调 <code>b.sim_hand('move', dx, dy, sid=…)</code>：小数余量累加（<code>_sim_acc_x/_sim_acc_y</code>）取整后更新目标像素 <code>_sim_cx += ix</code>，再发 <code>SendInput</code>，<code>dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK</code>。<strong>为什么不用相对位移</strong>：Windows 默认开启「提高指针精确度」，相对位移按手速有 1×/2× 非线性加速（慢推 1 格、快推突然变 2 格）；绝对坐标投递不吃加减速曲线，而且就算系统合并了中间几帧鼠标消息，终点像素依然精确、不会丢位移。",
                    "<strong>end（顺序严格：先松空格，再还原光标）</strong>：入 GUI 线程先 <code>SendInput</code> 发 <code>VK_SPACE</code> keyup（<code>KEYEVENTF_KEYUP = 0x0002</code>）退出 Krita 临时抓手，再 <code>SetCursorPos</code> 把鼠标放回 <code>_sim_orig_pos</code>。顺序绝不能反——否则鼠标瞬移回原位的那一跳会被还握着空格的抓手当成一大笔画布平移。整个 end 幂等，重复调用安全。",
                    "<strong>会话号 sid 隔离与极快连点兜底</strong>：前端每次按下递增生成 <code>sid</code>（<code>++simSeqCounter</code>），start/move/end 全部携带同一个 <code>sid</code>；后端非 start 包若 <code>sid != self._sim_sid</code> 直接返回 False 不动作——旧会话迟到的 end 绝不会松掉新会话刚按住的空格。前端若 3ms 内就松手（start 的 ack 还没回来），<code>simToken</code> 标 <code>cancelled</code>，等 start 回调一到立刻补发对应 <code>sid</code> 的 end；若 start 返回 False、<code>ok:false</code> 或超时 reject，当次拖动自动把 <code>simModeRun</code> 切回 False 改发 <code>canvas.pan</code>。",
                    "<strong>2.5 秒看门狗（防断网卡死空格）</strong>：后端记录 <code>_sim_last_ts</code>（每次 start/move 更新），在每次 <code>snapshot()</code> 开头调 <code>_sim_watchdog()</code>——若 <code>_sim_space_held</code> 为 True 且距最后活动超过 2.5 秒（手机断网、浏览器切后台、进程卡死），立即执行 <code>sim_hand('end')</code> 松开空格并还原光标。",
                    "<strong>前端模式开关与自动回退</strong>：<code>KB.getHandPanMode()/setHandPanMode()</code> 存 <code>localStorage['kriboard.hand.panMode']</code>，取值 <code>'sim'</code>（默认，界面文字「模拟空格鼠标」）或 <code>'scroll'</code>（「画布直滚」）。<code>useSimNow()</code> 同时要求 <code>panMode === 'sim'</code> 且 <code>KB.features.sim_hand</code> 为真（<code>KB.features</code> 在 <code>welcome</code> 事件里写入）。因此旧后端未重启（握手没有 <code>features</code>）时，即使前端默认 <code>sim</code> 也只会安静走 <code>canvas.pan</code> 直滚。抓手详细设置面板在「灵敏度」「电脑帧率」之后新增「平移方式」一行两个 chip 按钮（<code>data-pmode</code>（值为 sim 或 scroll））供随时切换。",
                ])
                + H4("新默认路径：模拟空格鼠标（sim_hand，为后续「触控板」方向铺路，模块名现阶段仍叫「抓手」）")
                + P("用户提出想让抓手换一种更接近触控板的方案：对焦在画布上、相当于按住电脑空格键、再模拟移动鼠标来推画布。这条链路完全绕开滚动条，走的是 <strong>Win32 系统级输入注入（<code>SendInput</code>）+ Krita 原生按住空格临时抓手</strong>。协议入口为 <code>canvas.sim_hand</code>，能力通过握手帧 <code>welcome.features.sim_hand</code>（<code>bool(KritaBackend.SIM_HAND_OK)</code>，仅 Windows 为 True）下发。")
                + UL([
                    "<strong>start（对焦 + 按空格，必须在 GUI 主线程）</strong>：<code>_sim_hand_op</code> 用 <code>pump.submit(lambda: b.sim_hand('start', sid=sid), wait=True, timeout=1.5)</code> 提交到主线程：先用 ctypes <code>GetCursorPos</code> 记下原光标位置 <code>_sim_orig_pos</code>，再 <code>Krita.instance().activeWindow().qwindow().activateWindow()/raise_()</code> 激活窗口、对当前画布 <code>qwidget().setFocus(Qt.OtherFocusReason)</code>，把系统光标 <code>SetCursorPos</code> 到画布中心（存为浮点基准 <code>_sim_cx/_sim_cy</code>），最后 <code>SendInput</code> 发送 <code>VK_SPACE</code>（0x20，flags=0）按下。若上一轮还残留按着空格，先干净松开再重来。",
                    "<strong>move（系统级绝对坐标鼠标移动，绕开指针加速）</strong>：前端 <code>simModeRun</code> 下把位移发给 <code>canvas.sim_hand</code>（不走 <code>canvas.pan</code>，因此不进 <code>_pan_later</code> 滚动条合并器）。后端 <code>move</code> 直接在收包线程调 <code>b.sim_hand('move', dx, dy, sid=…)</code>：小数余量累加（<code>_sim_acc_x/_sim_acc_y</code>）取整后更新目标像素 <code>_sim_cx += ix</code>，再发 <code>SendInput</code>，<code>dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK</code>。<strong>为什么不用相对位移</strong>：Windows 默认开启「提高指针精确度」，相对位移按手速有 1×/2× 非线性加速（慢推 1 格、快推突然变 2 格）；绝对坐标投递不吃加减速曲线，而且就算系统合并了中间几帧鼠标消息，终点像素依然精确、不会丢位移。",
                    "<strong>end（顺序严格：先松空格，再还原光标）</strong>：入 GUI 线程先 <code>SendInput</code> 发 <code>VK_SPACE</code> keyup（<code>KEYEVENTF_KEYUP = 0x0002</code>）退出 Krita 临时抓手，再 <code>SetCursorPos</code> 把鼠标放回 <code>_sim_orig_pos</code>。顺序绝不能反——否则鼠标瞬移回原位的那一跳会被还握着空格的抓手当成一大笔画布平移。整个 end 幂等，重复调用安全。",
                    "<strong>会话号 sid 隔离与极快连点兜底</strong>：前端每次按下递增生成 <code>sid</code>（<code>++simSeqCounter</code>），start/move/end 全部携带同一个 <code>sid</code>；后端非 start 包若 <code>sid != self._sim_sid</code> 直接返回 False 不动作——旧会话迟到的 end 绝不会松掉新会话刚按住的空格。前端若 3ms 内就松手（start 的 ack 还没回来），<code>simToken</code> 标 <code>cancelled</code>，等 start 回调一到立刻补发对应 <code>sid</code> 的 end；若 start 返回 False、<code>ok:false</code> 或超时 reject，当次拖动自动把 <code>simModeRun</code> 切回 False 改发 <code>canvas.pan</code>。",
                    "<strong>2.5 秒看门狗（防断网卡死空格）</strong>：后端记录 <code>_sim_last_ts</code>（每次 start/move 更新），在每次 <code>snapshot()</code> 开头调 <code>_sim_watchdog()</code>——若 <code>_sim_space_held</code> 为 True 且距最后活动超过 2.5 秒（手机断网、浏览器切后台、进程卡死），立即执行 <code>sim_hand('end')</code> 松开空格并还原光标。",
                    "<strong>前端模式开关与自动回退</strong>：<code>KB.getHandPanMode()/setHandPanMode()</code> 存 <code>localStorage['kriboard.hand.panMode']</code>，取值 <code>'sim'</code>（默认，界面文字「模拟空格鼠标」）或 <code>'scroll'</code>（「画布直滚」）。<code>useSimNow()</code> 同时要求 <code>panMode === 'sim'</code> 且 <code>KB.features.sim_hand</code> 为真（<code>KB.features</code> 在 <code>welcome</code> 事件里写入）。因此旧后端未重启（握手没有 <code>features</code>）时，即使前端默认 <code>sim</code> 也只会安静走 <code>canvas.pan</code> 直滚。抓手详细设置面板在「灵敏度」「电脑帧率」之后新增「平移方式」一行两个 chip 按钮（<code>data-pmode</code>（值为 sim 或 scroll））供随时切换。",
                ])
                + P("至于协议层为什么平移既能发 <code>canvas.pan</code>，也能借 <code>brush.step</code> 传 <code>k='pan.x'</code> / <code>'pan.y'</code>——还是因为老规矩：给 <code>server.py</code> 加新 op 键就得重启 Krita，而当时用户手里有没保存的画，借道已注册的步进通道改 <code>backends.py</code> 里的 <code>brush_step</code> 分流就能先跑起来验证（现在两个通道都已正式支持）。")
                + CO("warn", "「抓手拖着不动、松手才跳一下」复盘与修复（开发构建 20261231-151 → 随 0.1.1-fresh-1231 构建 20261231-152 正式发布）",
                     P("有用户反馈 0.1.0-fresh 抓手不像以前那样持续拖动、松手才反馈。排查确认：<strong>抓手前端 handModule 的发送逻辑与后端 canvas_pan 本身从来没被改成「松手才发」</strong>（跟 1219 逐字节一致），"
                       "真正的元凶是<strong>主线程两头被新加的工具箱快照工作挤爆，导致 Qt 绘制事件被饿死</strong>：")
                     + UL([
                         "<strong>后端 Krita 主线程侧</strong>：0.1.0 给 <code>snapshot()</code>（每 1/12 秒被 <code>pump.submit(..., wait=True)</code> 拉到 GUI 线程执行）新增了 <code>_toolkit_state_safe()</code>——内部缓存 TTL 只有 0.16s，等于<strong>每秒 6 次</strong>在 Krita 主线程上 <code>findChildren(QWidget)</code> + 递归遍历上百个控件并逐个 <code>mapToGlobal</code> / <code>isVisibleTo</code>，哪怕用户面板上根本没放工具箱模块也照跑。"
                         "与此同时，<code>__init__.py</code> 里 8ms 的 <code>QTimer</code> 抽干 <code>Pump</code> 队列（每拍最多连跑 256 个任务）<strong>在 Qt 里优先级高于 QPaintEvent</strong>；抓手持续滑动时每 8ms 来两条 <code>brush.step</code>（pan.x 与 pan.y 分开）→ 队列一直非空 → 滚动条 <code>setValue</code> 排进去的 <code>update()</code> 重绘事件一直被压缩推迟。手指一松开，move 洪水停了、队列排空，Qt 才立刻画出新视口——看上去就成了「松手才跳」。",
                         "<strong>面板前端主线程侧</strong>：换用「开发者推荐-套件面板」预设后，布局里同时挂了 <code>toolkit</code> 和 <code>hand</code>。旧 <code>toolkit.js</code> 的 <code>update()</code> 每次收到 12Hz 的 <code>state</code> 推送<strong>不管快照有没有变都整跑一遍 <code>applySnapshot</code></strong>（全量 <code>reconcileRows</code> 建 schema 字符串 + 每一行所有控件的 <code>rec.paint()</code> + 读 <code>clientWidth</code> 再写内联样式 + <code>querySelectorAll('.tk-icbox')</code> 扫全树图标）——每秒 12 次 DOM/样式重算直接卡住同一主线程上的 <code>pointermove</code> 和 <code>setTimeout(fire, 8)</code>。",
                         "<strong>修复（四管齐下）</strong>：① 前端 <code>handModule.fire()</code> 改为单帧发一条 <code>canvas.pan {dx, dy}</code>（该 op 自 1219 就在 <code>_ops</code> 里，<strong>热刷新即可生效、不用重启 Krita</strong>），不再拆两条 <code>brush.step</code>；"
                         "② 前端 <code>toolkit.js</code> 给 <code>applySnapshot</code> 加 <code>JSON.stringify</code> 内容签名 <code>inst.lastSig</code> 短路（<code>pendingTool</code> 期间与 <code>rebuild</code> 强制不短路），快照没变时零 DOM 开销；"
                         "③ 后端 <code>server.py</code> 新增 <code>Bridge._pan_later(dx, dy)</code> 合帧累加器：<code>canvas.pan</code> 与兼容的 <code>pan.x/pan.y</code> 全部先进累加器，<strong>两次主线程抽干之间收到的位移合并成一次 <code>b.canvas_pan(sx, sy)</code></strong>，且 <code>_push_state</code> 广播时若 <code>toolkit</code> 还是同一份缓存对象（<code>is</code> 判断，O(1)）就省略不推（单发新连接 <code>_push_state(conn)</code> 仍带全量）；"
                         "④ 后端 <code>_toolkit_state()</code> 改为自适应 TTL：面板 2 秒内刚操作过工具箱（<code>_topt_cmd</code> 设 <code>_tk_hot_until</code>）用 <code>0.12s</code> 保证跟手，平时空闲用 <code>0.45s</code>，把 GUI 线程上的 Qt 控件树遍历从约 6 次/秒降到约 2 次/秒。<strong>附带收益（弱网抗抖）</strong>：<code>_pan_later</code> 在入口层按主线程拍子合批，Wi-Fi 抖动后一次性涌来的几十条 pan 消息会被合并成一拍里的一次 <code>canvas_pan</code>，不会瞬间打一串小跳变。",
                       ])
                     + P("验证：纯 Python 单测（Bridge 30 条 pan 合批为 1 次 <code>canvas_pan(50, 40)</code>、非 pan 的 <code>brush.step</code> 不受影响、广播去重与直连全量）全部通过；隔离 mock + 无头 Chrome CDP 9/9 通过——按住抓手拖动 640ms 期间在<strong>松手前</strong>发出 40 次 <code>canvas.pan</code>、0 次 <code>brush.step</code>，同时工具箱 DOM 变更记录为 <strong>0</strong>；内容真变化时正常产生 DOM 更新，同内容再喂 <code>takeRecords()</code> 为 0。"))
                + CO("tip", "历史色彩去重与「重用置顶」（0.1.1-fresh-1231 新增修复）",
                     P("有用户截图反馈：五合一右侧历史色带里同一个橘红色同时占了第 2、3、6 格，占位置还难看，要求「同一个颜色再次选中并使用后提到最上头、下面不再留记录」。"
                       "原因在 Krita 原生 <code>KisColorHistory</code> 模型本身会在换色重画时把新用色插到第 0 格，但<strong>保留更靠下的旧重复项</strong>；而旧 <code>_hist_sync</code> 对原生列表是「顺序照抄」，于是重复色一路同步进 kritarc 和前端。")
                     + UL([
                         "<strong>纯函数合并去重 <code>_merge_hist(cur, old, limit=64)</code>（backends.py 顶部，模块级便于脱离 Krita 单测）</strong>：按顺序遍历 <code>cur</code>（原生列表，最新在前）再遍历 <code>old</code>（kritarc 旧存档），用 <code>_rgb_near(item, m)</code>（默认容差 2，兼容 8 位色彩空间来回换算差 1~2）判断是否已有近似色，<strong>只保留第一次出现的那一份</strong>，其余重复项直接丢弃。",
                         "<strong>为什么「重用必然置顶」</strong>：Krita 的 <code>sigFGColorUsed</code> 只在「当前前景色自上次用过之后变过、且真画完一笔」时才触发并把颜色插进原生模型第 0 格——用户「再次选中之前那个颜色并画一笔」必然满足前景色改变，原生第 0 格就是这个色；经 <code>_merge_hist</code> 保留首次出现后它稳居第 0 格（右侧竖色带 <code>flex-direction: column</code> 的索引 0 即<strong>最上头第 1 格</strong>），下面所有旧重复项同时消失。而「光在色带上点一下不换别色直接画同色」时它本来就在第 0 格，依然满足置顶不重复。",
                         "<strong>三个收口点统一去重，且保证落盘幂等</strong>：<code>_pal_hist_store</code>（kritarc 唯一写入口）内部调 <code>_merge_hist(lst, [])</code>；<code>_pal_hist</code> 从 kritarc 读出后也过一次去重；<code>_hist_sync</code> 先算 <code>merged = _merge_hist(cur, old)</code> 再与 <code>old</code> 比较，<code>merged != old</code> 才写 kritarc——因为 <code>old</code> 本身已去重，所以即使 <code>cur</code> 原生列表永远带重复，<code>merged</code> 也与 <code>old</code> 相等，<strong>首次清理后不再产生任何写盘，绝不会 12Hz 反复写 kritarc</strong>（单测连跑 10 次断言 writeSetting 零增量）。",
                         "<strong>生效范围与不动的边界</strong>：前端 <code>state.pal.hist</code> 与只读接口 <code>pal.get('*hist')</code> 都统一从 <code>_pal_hist()</code> 取数，所以五合一右侧历史色带、色板模块的历史页自动共用去重后的列表。<strong>只清理 Kriboard 自己的历史记录（kritarc 内 JSON），不修改也不写 Krita 原生 KisColorHistory 控件/模型</strong>——用户电脑 Krita 自己的历史色排完全不受干扰。",
                     ]))
            ),
        },
        {
            "id": "d-be-icons-focus",
            "title": "原生图标导出与专注模式",
            "kw": ["KisLayerBox", "QToolButton", "ui.icons", "token", "α", "inherit.png", "focus", "user32.dll", "任务栏"],
            "body": (
                H4("原生图标导出：Krita.instance().icon() 为什么大部分返回空图标")
                + P("第一版想图省事，直接调 <code>Krita.instance().icon(name)</code> 按名字要图标，结果实测<strong>大部分图标名返回的都是空 QIcon</strong>。"
                    "原因是 Krita 的很多按钮图标是按主题资源文件加载后直接 <code>setIcon</code> 到具体按钮控件上的，并没有挂在全局 icon theme 的同名 key 下——你按名字要，它当然两手一摊。")
                + P("最后的办法朴素但百发百中：<strong>直接去看真实界面上那个按钮长什么样</strong>。遍历图层面板图层箱（<code>KisLayerBox</code>）等容器里的 <code>QToolButton</code> 控件，拿按钮身上的 <code>btn.icon().pixmap(48, 48)</code> 导出成 PNG 存到 <code>web/icons/*.png</code>——"
                    "导出来的全是跟 Krita 当前主题 100% 一致的官方原装图标。")
                + T(["图标 token 前缀（ui.icons 用）", "指向什么", "备注"], [
                    ["<code>tool:&lt;工具id&gt;</code>", "工具箱按钮图标", "从原生工具箱按钮 <code>button.icon()</code> 导出（带内存 PNG 缓存，不每轮重编码）"],
                    ["<code>btn:&lt;uid&gt;</code>", "工具选项反射按钮图标", "按当前快照 <code>_tk_wmap</code> 找对应按钮的 icon"],
                    ["<code>tab:&lt;uid&gt;:&lt;i&gt;</code>", "工具选项第 i 个 Tab 图标", "从 <code>QTabWidget.tabIcon(i)</code> 导出"],
                    ["<code>lblpm:&lt;uid&gt;</code>", "无文字 QLabel 的 pixmap 图标", "比如某些只有图标没有文字的参数小图标"],
                ])
                + P("几个特殊图层状态图标有专门处理：<code>visible</code>、<code>layer-visible-off</code>、<code>layer-locked</code>、<code>unlocked</code> 这几个能直接从 Krita 图标名命中；"
                    "锁透明度那个 <code>α</code> 直接画文字字形（清晰又符合 Krita 习惯）；继承透明度（蒙版）的 <code>inherit.png</code> 则是代码自绘的棋盘格 PNG。")
                + H4("专注模式 focus(on)：一键让电脑只剩画布")
                + P("手机点一下顶栏专注按钮，电脑 Krita 的所有侧边 docker、标题栏和 Windows 任务栏瞬间全消失，整块屏幕只剩画布；再按一下，原来开着的面板恢复原样、原来关着的不会乱弹出来。怎么做到的？")
                + UL([
                    "<strong>开（<code>focus(True)</code>）</strong>：① 遍历所有 docker，把每个当前是否可见（<code>isVisible()</code>）记进字典 <code>_dock_state</code>，然后全部 <code>setVisible(False)</code>；"
                    "② 记录主窗口原本是不是最大化（<code>isMaximized()</code>），调 <code>win.qwindow().showFullScreen()</code> 进入无边框全屏；"
                    "③ 调 <code>_taskbar(False)</code>——在 <strong>Windows 下用 <code>ctypes</code> 调 <code>user32.dll</code></strong> 找到系统任务栏窗口句柄把任务栏藏起来（非 Windows 平台直接跳过不报错）；置 <code>self._focus = True</code>。",
                    "<strong>关（<code>focus(False)</code>）</strong>：按 <code>_dock_state</code> 字典把「原本开着的」docker 恢复 <code>setVisible(True)</code>（原本就关着的不会给你乱弹出来）；"
                    "原本最大化则 <code>showMaximized()</code> 否则 <code>showNormal()</code>（而不是无脑恢复全屏前状态）；<code>_taskbar(True)</code> 恢复系统任务栏。",
                    "<strong>前端体验用乐观 UI</strong>：点专注按钮时 <code>ctx.toggleFocus()</code> 不等网络 ack 往返，立刻把前端本地 <code>state.focus</code> 切过去并弹一句 toast「专注模式：画布铺满」或「已恢复原布局」，随后 12Hz 的 <code>state.focus</code> 再来校准。",
                ])
            ),
        },
        {
            "id": "d-be-toolkit",
            "title": "工具箱与工具选项反射采集：弱引用、查活、缓存收敛与跨工具防串页",
            "kw": ["toolkit", "topt.set", "_tk_wmap", "metaObject", "TOOLBOX_SHORT_NAMES", "36 工具", "_toolkit_state_safe", "isVisibleTo", "reconcileRows"],
            "body": (
                P("工具箱 + 工具选项套件（<code>toolkit</code>）是 0.1.0 里跟 Krita Qt 内部打交道最深、也最容易踩到 C++ 对象生命周期雷区的模块。"
                  "它左边要列出 Krita 当前真实加载的所有工具按钮，右边要把当前激活工具顶栏里的 Qt 控件「反射」成手机能渲染的 JSON 控件描述，还要让用户在手机上拨滑条、打勾、选下拉时电脑真跟着变。")
                + CO("warn", "0.1.0 最新修复状态说明（读源码时注意区分是否已重启生效）",
                     P("本节同时收录了 #75 后端清理、#78 小规格滑动修复、以及 <strong>2026-12-24 构建 <code>20261224-145</code> 的「切工具选项串页/叠加」修复</strong>。"
                       "前端 <code>toolkit.js</code> 的修复已经同步安装目录并通过 <code>state.ui</code> 热刷新直接生效（无需重启 Krita）；"
                       "后端 <code>backends.py</code> 的行签名 id 去重与 <code>topt.set</code> 可见性守卫也已同步安装目录，但要等用户下次自然重启 Krita 后由 Python 加载——所以前端自己也做了完全不依赖后端新 id 的兼容防御。"))
                + H4("1. 左栏工具列表怎么来：36 个短名只是显示名，不改真实工具 id")
                + P("后端不是写死一张假工具清单，而是遍历 Krita 主窗口左侧原生工具箱 docker（<code>objectName == 'ToolBox'</code>）分组容器里的所有按钮（<code>_toolbox_ordered_buttons</code>），"
                    "只挑 <code>metaObject().className() == 'KoToolBoxButton'</code> 的真实工具按钮，按所在分组容器和按钮 <code>(y, x)</code> 坐标排好顺序，返回 <code>(button, cname)</code> 元组——"
                    "用户装了第三方工具插件，面板左栏就会多出来；精简掉了某个工具，左栏就少。所以 <strong>tid（工具的 objectName）经常是带斜杠的</strong>，比如渐变工具的 tid 实测就是 <code>KritaFill/KisToolGradient</code>。")
                + P("显示短名优先级：<code>TOOLBOX_SHORT_NAMES.get(tid)</code>（下面这 36 个短名）→ 找不到则用按钮 tooltip 的第一段（<code>tip.split('：', 1)[0]</code>）。"
                    "所有文本都过 <code>_topt_clean_text</code> 清洗：去掉 Qt 快捷键符 <code>&amp;</code>（<code>&amp;&amp;</code> 还原成单个 <code>&amp;</code>）、去 HTML 标签并 unescape 实体、去末尾 <code>（B）</code>/<code>(B)</code> 快捷键括号、合并多余空白。")
                + P("<strong>TOOLBOX_GROUP_NAMES（容器 objectName → 中文组名）</strong>：")
                + T(["cname 容器 objectName", "中文分组名"], grp_rows)
                + P("分组归组时如果 <code>cname</code> 带 <code>/</code> 但没精确命中字典键，就看尾段是否含 <code>Shape / Transform / Fill / View / Select</code> 关键词归到对应组；都不沾边归「其他工具」。"
                    "固定前 6 个优先提示顺序 <code>TOOLBOX_ORDER_HINT</code> 是 <code>['InteractionTool', 'SvgTextTool', 'PathTool', 'KarbonCalligraphyTool', 'KisToolSelectOutline', 'KisToolSelectContiguous']</code>。"
                    "前端 <code>renderTools</code> 再按分组权重 <code>{'基础工具':0,'形状工具':1,'变形工具':2,'填充工具':3,'视图工具':4,'选择工具':5,'其他工具':8}</code>（未列出的组算 6）做<strong>稳定聚簇排序</strong>：同权重的工具保持它原本在 Krita 工具箱里的顺序，肌肉记忆不乱。")
                + P("<strong>TOOLBOX_SHORT_NAMES 完整 " + str(n_tools) + " 项</strong>（本表由 AST 直接从 <code>backends.py</code> 字典提取）：")
                + T(["#", "工具 tid", "手机左栏短名"], short_rows)
                + H4("2. 文本清洗与右栏控件「行/段」打包")
                + P("后端 <code>_toolkit_state()</code> 从 <code>_topt_find_option_root()</code> 找到工具选项 docker（优先 <code>objectName == 'sharedtooldocker'</code>，兜底匹配名字含 tooldocker / tool options / 工具选项的 docker），"
                    "从它的内容 widget（若是 <code>QScrollArea</code> 取其内部 widget）递归展开所有<strong>可见</strong>控件（<code>w.isVisibleTo(inner) and not w.isHidden()</code>）：")
                + UL([
                    "<code>QStackedWidget</code> 只递归 <code>currentWidget()</code>，非当前页不展开；<code>QTabWidget</code>（含 <code>DefaultToolTabbedWidget</code>）输出一条 <code>tabs</code> 分页条，再展开其非 <code>QTabBar</code> 子控件（隐藏页被可见性过滤掉）；",
                    "控件坐标转成相对于 <code>inner</code> 左上角的屏幕视觉坐标 <code>geo = [x, y, w, h]</code>，用「两趟中心点行聚类」（容差 7~10.5px）把同一水平线的标签、滑条、数值按钮、单位后缀聚成一行；纵向靠得近的单选框（同 x ±48、y 间隔 42~46 内）合并成一组 <code>radios</code> 胶囊；",
                    "分段边界（QGroupBox 标题、tabs、grid）单独插入并保持整体 y 排序，最后经 <code>_topt_pack_row</code> 打包成 <code>row / header / tabs / grid</code> 类型的行数组。快照返回 <code>{activeTool, activeLabel, tools, options}</code>，缓存 <strong>0.16 秒</strong>（避免 12Hz 一帧内重复遍历上百个 Qt 控件）。",
                ])
                + H4("3. _topt_cmd 与 _tk_wmap：弱引用、C++ 查活、信号模拟与缓存收敛")
                + P("每次新鲜采集 <code>_toolkit_state</code> 时，都会新建一张 <code>wmap = {}</code> 赋给 <code>self._tk_wmap</code>，把控件的指针地址转成 uid 字符串（<code>'w' + str(int(ptr_of(w)))</code>）并映射到 <code>weakref.ref(w)</code> 弱引用。"
                    "用户操作控件发 <code>topt.set {uid, op, ...}</code> 时，后端按这套流程处理：")
                + OL([
                    "<strong>弱引用与 C++ 查活</strong>：先从 <code>_tk_wmap.get(uid)</code> 拿弱引用并 <code>ref()</code> 解出对象，为 <code>None</code> 直接丢弃。再做 <code>alive(w)</code> 检查——try 调 <code>w.metaObject()</code>，捕获 <code>RuntimeError</code>。"
                    "为什么必须调一下 <code>metaObject()</code>？因为切工具时 Krita 在 C++ 层直接析构了工具选项控件，但 Python 包装壳可能还在（弱引用还没被 GC），对它调 setter 会抛 "
                    "<code>RuntimeError: wrapped C/C++ object ... has been deleted</code>；调一下 <code>metaObject()</code> 就能立刻探出这具「Python 僵尸壳」是否已经没了 C++ 芯。",
                    "<strong>可见性守卫（#145 新增，防写进后台隐藏工具）</strong>：过了 alive 还不够！因为 Krita 对切走的工具选项面板经常<strong>只是 setVisible(False) 藏起来缓存，C++ 对象根本没销毁</strong>——这时 <code>metaObject()</code> 照常返回，控件是活的，但你改的是另一个工具的参数！"
                    "所以新增检查：<code>w.isHidden()</code> 或 <code>not w.isVisibleTo(root_w)</code>（<code>root_w</code> 为当前工具选项根，且 <code>w is not root_w</code>）一律返回 False，不改值也不清缓存。注意用 <code>isVisibleTo</code> 而不是 <code>isVisible()</code>，因为 Krita 主窗口切到后台时 <code>isVisible()</code> 全局为 False，而 <code>isVisibleTo(root_w)</code> 只检查相对工具选项容器的显隐标记，后台依然准确。",
                    "<strong>9 分支 11 个 op 走「用户点击路径」改值</strong>：具体每个分支参数见 <a href=\"#d-proto-paramset\">param.set 字典 ⑥ 节大表</a>。核心原则是能用 <code>click()</code> 就不用裸 setter、文本改完发 <code>editingFinished.emit()</code>、网格选格发 <code>w.clicked.emit(idx)</code>，把 Krita 内部监听链叫醒。",
                    "<strong>成功后统一走闭包 <code>_ok()</code> 收敛缓存</strong>：所有改值成功的分支最后都 <code>return _ok()</code>，<code>_ok()</code> 只干一件事——<code>self._tk_cache = None</code> 然后返回 True。"
                    "这样下一拍 snapshot 采集时缓存失效，重新从真实 Qt 控件读一遍最新状态推给手机。以前代码在八九个地方各自手动改缓存标志，漏一处面板就显示旧值；收敛成一个闭包后想漏都难。",
                ])
                + H4("4. #75 保险丝：_toolkit_state_safe() 保护 12Hz 心跳")
                + P("遍历上百个 Qt 原生控件时，用户恰好在电脑上切工具或开关某个选项面板，Qt 正在 C++ 层析构子控件——遍历到一半手里的控件指针没了，就会抛 RuntimeError。"
                    "而后端 <code>snapshot()</code> 是一个大函数，里面一起生成笔刷、颜色、图层摘要和 toolkit 状态。<strong>如果 toolkit 这一小块抛异常没人接，整个 <code>snapshot()</code> 就失败了，12Hz 状态心跳直接停摆</strong>——用户只是切了个工具，手机整个面板却卡死、颜色图层全不更新！")
                + P("#75 给 <code>snapshot()</code> 里的 toolkit 采集套了一个专用包装函数 <code>_toolkit_state_safe()</code>：try 调 <code>self._toolkit_state()</code>，任何异常只吞在这一层，"
                    "降级返回上一份有效缓存 <code>self._tk_cache</code>（若还没有缓存则返回 <code>{'activeTool':'', 'activeLabel':'', 'tools':[], 'options':[]}</code> 空壳），<strong>绝不让局部 Qt 抖动拖垮全局状态心跳</strong>。")
                + H4("5. #145 跨工具串页/叠加修复：前端旧 DOM 孤儿是怎么来的（2026-12-24）")
                + P("这就是用户发来截图报告的那个 bug：标题已经切到「渐变工具」，下面 5 行渐变选项（形状/重复/抗锯齿阈值/反向/抖动）底下却多出了「位置 / 旋转 / 缩放 / 斜切」胶囊。")
                + P("排查时我用只读 <code>state.get</code> 拉了电脑真实快照——后端当时推过来的渐变工具<strong>只有干净的 5 行，根本没推任何 tabs/radios</strong>！说明多出来的行是<strong>前端 <code>toolkit.js</code> 自己 DOM 没清干净</strong>。查源码一口气找到四个叠在一起的 bug：")
                + T(["#", "旧代码漏洞（工具 → 源码位置）", "后果与修复办法"], [
                    ["1", "<code>reconcileRows</code> 删旧节点循环判断的是 <code>!nextMap[oldKeys[m]]</code>：当 key 还在、只是 <code>schema</code> 变了时，循环里用 <code>buildNodeForOption</code> 造了新节点塞进 <code>nextMap[key]</code> 并插进 DOM，但旧节点因为 <code>nextMap[key]</code> 仍存在而<strong>跳过删除</strong>",
                     "被替换下来的旧节点留在 <code>rbody</code> 里，同时 <code>inst.rowNodes = nextMap</code> 又把它的引用丢了——<strong>变成再也没人能删掉的孤儿 DOM</strong>。修复：先收集新节点数组 <code>wanted</code>，遍历 <code>rbody</code> 所有现存子节点，凡是不在 <code>wanted</code> 里的（<strong>按节点引用判断，不看 key</strong>）一律 <code>removeChild</code>"],
                    ["2", "快速原位更新路径（<code>!activeChanged &amp;&amp; structSig === lastStructSig</code>）直接 return，不检查 DOM 实际子节点",
                     "一旦之前攒了孤儿，同结构 12Hz 心跳永远走快路径把孤儿一直留着。修复：快路径入口加<strong>「rbody.childNodes.length === list.length 且每个下标 === inst.rowNodes[key]」引用一致性校验</strong>，有任何多余节点立即落回全量清理，实现每帧自愈"],
                    ["3", "<code>currentActiveId</code> 是带副作用的 getter：内部发现后端 <code>activeTool === pendingTool</code> 会顺手把 <code>inst.pendingTool = null</code> 清掉；而 <code>applySnapshot</code> 先用它算 <code>prevEff</code>、再算 <code>active</code>",
                     "用户从手机左栏点切工具时，<code>prevEff</code> 拿到的是 <code>pendingTool</code>（新工具 B），<code>currentActiveId(snap)</code> 随后返回 B 并把 pendingTool 清掉，算出来 <code>activeChanged = (B !== B) = false</code>——<strong>永远进不了切工具清锁/回顶分支</strong>！修复：<code>currentActiveId</code> 改成纯读函数；单独跟踪 <code>inst.renderedTool</code>（当前右栏真实渲染的后端工具），跟 <code>snap.activeTool</code> 比较决定是否为真实切工具"],
                    ["4", "后端给 <code>radios</code> 段拼行签名时取 <code>s.get('uid')</code>，但 radios 段只有 <code>items</code> 没有 <code>uid</code>，所有单选行拼出 <code>'radios:None'</code> 得到<strong>同一个哈希 id</strong>；<code>updateValuesOnly</code> 按 <code>rbody.childNodes[i]</code> 下标硬套 <code>snap.options[i]</code>",
                     "不同工具、甚至同一工具的两组单选行 key 完全撞车；孤儿一多下标错位后，<code>updateValuesOnly</code> 还会把 A 行的值刷到 B 行上（看起来就像「选项转移到毫不相干的页面」）。修复：后端签名给 <code>radios</code> 拼所有子项 uid、给 <code>note</code> 拼文本（下次重启生效）；前端 <strong>key 里拼入 schema</strong>（不同模板自然分家，后端旧 id 撞车也不受影响），<code>updateValuesOnly</code> 直接委托 <code>reconcileRows(..., false)</code> 按 key 对号入座"],
                ])
                + P("前端还顺手补了两条让体验更稳的规矩（同样在 <code>20261224-145</code> 起生效）：")
                + UL([
                    "<strong>切工具过渡期不顶旧菜</strong>：用户在手机点新工具时，标题和图标高亮立即乐观切过去，右栏同时清空换成轻量占位「正在切换到「XXX」…」，<strong>不再把上一个工具的可点控件留在新工具标题下面</strong>（防止这几百毫秒里用户误点改错参数）。等后端 <code>activeTool</code> 真正等于目标工具，一次性整棵挂载新工具选项；若 900ms 超时还没切过去（比如工具被禁用导致 select 失败），自动解除 pendingTool 回退渲染服务器真实工具的选项，绝不卡死在空白占位上。",
                    "<strong>切工具清掉未发的节流包与锁</strong>：切工具时除了清 <code>locks</code>、<code>local</code>、<code>lockTimers</code>，还会清掉 <code>numTimers</code> 和 <code>pendingNum</code>（并中止未决的滑条手势 <code>activeSliderAbort</code>）——否则旧工具一个 26ms 节流定时器在切完工具后才触发，带着旧数值发 <code>topt.set</code>，万一 uid 被新工具复用就写到新工具的参数上去了。同工具内的 12Hz 更新则依旧复用 DOM 节点只原位改值，零闪屏。",
                ])
                + P("修复验证没有靠肉眼点点就算完：用无头 Chrome 加载真实 <code>toolkit.js</code> 跑了 12 项自动化测试（精确复刻渐变工具 5 行 + 位置/旋转/缩放/斜切残留胶囊的场景、手工注入孤儿节点测试每帧自愈、80 轮高频混切随机改标签/复用 uid/撞单选 id、切工具清锁与占位回退、同工具 DOM 引用不变验证不闪屏），"
                    "后端 Qt 桩单测验证 <code>radios/note</code> id 去重与隐藏控件写入拦截，再跑 <code>tools/check_plugin.py</code> 13 步离线冒烟，全部通过。全程没重启 Krita，靠 <code>state.ui</code>（layers.js mtime）自动刷新了前端。")
            ),
        },
        {
            "id": "d-be-cleanup75",
            "title": "0.1.0 后端工程清理档案（#75）与热重载边界",
            "kw": ["#75", "代码清理", "sys.reload", "importlib.reload", "MODULE_REGISTRY", "重载边界", "热重载"],
            "body": (
                P("这个项目是边跟用户聊天边快速迭代起来的，前期为了验证 Krita 各种奇葩行为，<code>backends.py</code> 里攒了不少一次性调试后门和「先让它跑起来再说」的写法。"
                  "#75 这一轮做的就是把这些技术欠账一次性还清，同时<strong>不改变用户已经习惯的功能行为</strong>。下面这张清单记录了 #75 到底改了什么、为什么改，方便以后回头看历史时不迷糊。")
                + T(["文件", "#75 改动内容", "解决了什么历史欠账"], [
                    ["<code>backends.py</code>", "① 修 <code>MockBackend</code> <code>_app_cmd</code> 多参导致的 <code>app.*</code> TypeError；② 修 <code>mergeDown</code> 返回值误用（改成对比前后 childNodes 验证）；③ 把 <code>_layer_cmd</code> 拆成 28 行正式路由（只留 move/merge/group/del）+ 独立 <code>_layer_debug_probe</code>（22 个探针仅在 <code>KRIBOARD_LAYER_PROBES=1</code> 时开启）；④ <code>_topt_cmd</code> 清缓存收敛成闭包 <code>_ok()</code>；⑤ 新增 <code>_toolkit_state_safe()</code> 保护 snapshot 里的 toolkit 采集",
                     "调试代码和正式路由混在一团、Mock 与真机签名不一致、合并成功被误判失败、单点 Qt 释放异常拖垮 12Hz 心跳。<code>backends.py</code> 已同步本机 Krita 安装目录且 SHA256 一致"],
                    ["<code>panel.py</code>", "补全四态布局说明文案", "地址小窗里的连接说明停留在旧两态网格时代"],
                    ["<code>MainActivity.java</code>", "菜单提示改为「Kriboard 网页端地址」", "<strong>Java 源码已改，但尚未重新打包 APK</strong>！所以当前手机上的 APK（beta3 / v71）菜单提示仍是旧字样，要等下次发新 APK 才生效——文档里已如实区分这一点"],
                    ["<code>tools/freeze_layout.py</code>", "重写支持四态布局冻结，输出格式 <code>v: 4</code>", "旧冻结脚本只认识旧布局结构，四态下导出的默认布局格式不对"],
                    ["<code>tools/check_plugin.py</code>", "补齐 PyQt5 与 krita 模块桩（<code>install_stubs</code> / <code>install_krita</code> / <code>InlinePump</code>），13 步冒烟全 PASS", "以前改后端想在离线环境验证只能靠手动起 Krita，现在 CPython 离线跑 13 步就能抓低级回归"],
                    ["一次性补丁脚本", "保留在临时目录但未再运行（如 <code>patch_code_cleanup.py</code>）", "<strong>历史一次性补丁脚本绝对不能重跑</strong>——它们做的是字符串硬替换，重跑会把已经拆好的函数再插一遍造成重复定义/语法损坏"],
                ])
                + H4("最重要的一张表：改了什么文件，要不要完全重启 Krita？")
                + P("后端有个 WS 指令 <code>sys.reload</code>（handler 是 <code>self._reload()</code>）。很多人以为「reload 了后端那所有 Python 改动都生效了吧」，这是<strong>大错</strong>。"
                    "<code>_reload()</code> 实际只干三件事：")
                + CODE("""importlib.reload(native_color)
importlib.reload(backends)
self.backend = mod.KritaBackend()   # 新建一个后端实例，换掉 bridge.self.backend 引用""")
                + P("看清楚了吧？它<strong>没有</strong>重载 <code>server.py</code> 本身，也没有换掉下面这些早就绑死了的地方：")
                + T(["你改了什么", "发 sys.reload 管用吗？", "为什么（真实代码引用关系）"], [
                    ["<code>backends.py</code> 里某个已有方法的纯内部实现（如 <code>_topt_cmd</code>、图层遍历内部逻辑）", "部分生效（不完全干净）", "新 <code>self.backend</code> 实例用的是新类方法，但 WS 的 <code>_ops</code> 闭包和 HTTP handler 在启动时捕获了<strong>旧的 <code>b</code> 变量</strong>（旧 backend 实例）！于是出现「这条 op 走新实例、那条 op 还走旧实例」的分裂状态"],
                    ["新增 / 删除 <code>server.py</code> <code>_build_ops</code> 里的 WS op key", "无效", "<code>self._ops</code> 字典不会重新 <code>_build_ops()</code> 构建，新 key 根本不在路由表里"],
                    ["<code>MODULE_REGISTRY</code>（模块注册表 / 新增 Python 侧模块定义）", "无效", "<code>server.py</code> 和 <code>welcome</code> 推送引用的 <code>MODULE_REGISTRY</code> 绑定没有换"],
                    ["<code>panel.py</code> 地址小窗菜单 / <code>Extension</code> 持有的 backend / 菜单动作", "无效", "<code>Extension</code> 实例上的 <code>self.backend</code> 属性仍指向 <strong>reload 之前的旧 KritaBackend 实例</strong>"],
                    ["<code>MainActivity.java</code>（安卓 Java 壳代码）", "完全无关", "Java 在安卓手机里跑，不随电脑 Python 重载；<strong>必须重新打包 APK 并安装</strong>"],
                    ["<code>web/</code> 下的纯前端 JS / CSS / HTML", "不用重启，也不用 sys.reload！", "文件由 HTTP 静态服务现读现发（带 no-store）；改完把安装目录的 <code>web/js/layers.js</code> 的 mtime 更新一下（整数秒要变），下一拍 12Hz <code>state.ui</code> 变了，手机自动 <code>location.reload()</code>"],
                    ["<code>native_color.py</code> 纯函数换算", "基本生效（重载最彻底的一块）", "<code>importlib.reload(native_color)</code> 直接原地更新了模块对象，前提是调用方每次都是 <code>native_color.xxx()</code> 动态查函数而不是启动时 from import 死了旧函数引用"],
                ])
                + CO("danger", "铁律：改后端协议或结构，唯一干净可靠的办法是完全退出 Krita 再启动；开发期绝不为了测试去杀用户正在用的 Krita",
                     P("看到上表你就明白为什么交接规则反复强调：<strong>改 <code>MODULE_REGISTRY</code>、新增 WS op、改 <code>server.py</code> 或结构性后端逻辑，必须完全退出 Krita 进程再重启</strong>。"
                       "而用户画画时 Krita 里往往有没保存的画布——所以开发期严禁用脚本 kill / taskkill Krita。"
                       "想少重启 Krita 扩协议，正确的工程姿势是：写新「写操作」挂进已有的 <code>param.set</code> 新前缀（交给 <code>param_set</code> 分流），写新「读数据」挂进已有的 <code>state</code> 快照或 <code>sys.info</code> 返回字典里，尽量不动 <code>_ops</code> 顶层键；"
                       "前端视觉和交互改动则走 <code>web/</code> + touch <code>layers.js</code> 热刷新，完全零重启。本次修工具选项串页 bug 就是典型示范：前端逻辑修好热刷新当场生效，后端加固同步安装目录留给用户下次自然重启时加载。"))
            ),
        },
    ]

    return [{
        "id": "d-backend",
        "title": "后端深潜与 Krita API 踩坑实录",
        "kw": ["backends.py", "Krita API", "ManagedColor", "mergeDown", "图层", "撤销", "历史色", "色板", "预设", "平移", "topt.set"],
        "intro": P(
            "Kriboard 的后端（主要在 <code>krita/kriboard/backends.py</code> 和 <code>native_color.py</code>）是夹在「手机 Web 面板」和「Krita C++ 内核与 Qt 界面」中间的一层翻译官。"
            "这层翻译官难写的地方在于：Krita 的 Python API 有很多文档里没写的脾气——返回值不可信、属性名大小写怪、setter 不发信号、坐标和顺序反人类、资源是启动快照、C++ 对象说没就没。"
            "这一章每一节都按「遇到什么怪现象 → 为什么会这样 → 最后怎么绕过去 → 你写代码要注意什么」来讲，全部对着源码核实过。"
        ),
        "subs": subs,
    }]
