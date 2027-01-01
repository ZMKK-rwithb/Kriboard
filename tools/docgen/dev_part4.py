# -*- coding: utf-8 -*-
"""开发者文档第 4 卷：第 5 章 前端架构、交互状态机与手感工程。"""
from .htmlkit import P, UL, OL, H4, T, CO, CODE, CARDS, NEW, DEVTAG, esc


def build():
    ch = {
        "id": "d-frontend",
        "title": "前端架构、交互状态机与手感工程",
        "kw": ["前端", "board.js", "main.js", "toolkit.js", "five.js", "编辑态", "选中制", "手势", "入站锁", "椭圆网格", "三角形"],
        "intro": P(
            "如果把后端比作 Kriboard 的手和脚（真正去拧 Krita 的参数），前端就是它的脸和神经末梢。"
            "画画是个对手感极度挑剔的活儿：滑条跳一下、数字闪一下、拖个模块自己弹个窗、想滑列表却改了值——任何一个小毛病都会让画手立刻暴躁卸载。"
            "这一章把前端模块怎么注册挂载、布局怎么存、编辑托盘和选中制状态机怎么写、触屏 Pointer Events 有哪些阴间规则、"
            "以及五合一的几何与同步逻辑全部摊开讲。里面好几条规则都是用户在真机旁边盯着屏幕一句一句纠正出来的，我们会把「为什么改成这样」的演进史也一起写上。"
        ),
        "subs": [
            {
                "id": "d-fe-registry",
                "title": "模块注册表、挂载生命周期与四态默认布局",
                "kw": ["MODULE_REGISTRY", "MOUNTS", "REGISTRY", "applyRegistry", "Board.load", "welcome", "四态", "phoneP", "tabletL", "palette"],
                "body": (
                    P("前端的模块系统有一个核心设计：<strong>后端下发「有哪些模块类型、叫什么名字、允许什么尺寸、默认 opts 长什么样」，前端负责「怎么把这个模块画出来、怎么响应手指」</strong>。"
                      "两边通过一个字符串 <code>type</code>（如 <code>five</code>、<code>toolkit</code>）对上号。")
                    + H4("1. 注册表是怎么合出来的：MOUNTS、welcome.registry 与 applyRegistry")
                    + P("先看 <code>modules.js</code> 里的真实代码结构（别看文件名以为所有模块都塞在 <code>modules.js</code> 里，它是注册总线）：")
                    + UL([
                        "<code>modules.js</code> 内部定义了一张挂载函数表 <code>MOUNTS</code>，包含 <strong>11 个内置挂载器</strong>："
                        "<code>actions</code>（动作条）、<code>hand</code>（抓手）、<code>knob</code>（旋钮）、<code>slider</code>（滑块）、<code>colorwheel</code>（独立取色器）、<code>colorbars</code>（量化拾色器）、"
                        "<code>layerstrip</code>（图层条）、<code>layerpanel</code>（图层面板）、<code>palette</code>（色板）、<code>brushboard</code>（笔刷板），外加桥接到 <code>KB.mountToolkit</code> 的 <code>toolkit</code>。",
                        "模块文件加载顺序要注意：<code>modules.js</code> 先把 <code>KB.MOUNTS = MOUNTS</code>、<code>KB.REGISTRY = REGISTRY</code> 挂到全局；随后加载的 <code>five.js</code> 执行 "
                        "<code>KB.MOUNTS.five = fiveModule</code>（同时导出 <code>KB.fiveModule</code>）。因为 <code>KB.MOUNTS</code> 和 <code>modules.js</code> 闭包里的 <code>MOUNTS</code> 是<strong>同一个对象引用</strong>，"
                        "所以 <code>five.js</code> 后执行也能直接写进这张表——<code>modules.js:1191</code> 的注释专门解释了这一点。最终连同 <code>five</code> 在内一共 <strong>12 个已注册模块</strong>。",
                        "<code>toolkit.js</code> 加载后调用 <code>KB.MOUNTS.toolkit = function (box, ctx, item) { return toolkitModule(box, ctx, item); }</code>（并把 <code>KB.mountToolkit</code> 指向它），<code>modules.js</code> 里预留的桥接函数运行时就能调到真正的实现。",
                    ])
                    + P("当 WebSocket 收到 <code>welcome</code> 帧时，服务端把它的 <code>MODULE_REGISTRY</code> 数组放进 <code>registry</code> 字段发下来，前端调用 <strong><code>applyRegistry(list)</code></strong> 合并出正式的 <code>KB.REGISTRY</code>。这个函数里有几条非常实用的保护逻辑，改注册表前一定要懂：")
                    + UL([
                        "<strong>前端不认识的 type 直接丢掉</strong>：<code>if (!m || !m.type || !MOUNTS[m.type]) continue;</code>。"
                        "比如电脑后端升级了新模块、但手机页面还缓存着旧 JS，如果不拦这一下，手机拿到不认识的模块类型去 mount 会直接报错白屏——丢掉不认识的，至少其余模块还能正常用。",
                        "<strong>每个实例的默认 opts 深拷贝，而且必须用 IIFE 关住</strong>：后端下发的 <code>m.make</code> 是默认配置原型，前端用 "
                        "<code>(function (proto) { return function () { return JSON.parse(JSON.stringify(proto)); }; })(m.make)</code> 包成一个工厂函数，每次新建模块返回一份全新的深拷贝 JSON，改实例 A 的 <code>opts</code> 绝不会串到实例 B。",
                        CO("warn", "源码注释里的真 bug：var 循环闭包让 7 个 make 全指向最后一个模块",
                           P("<code>modules.js:1226</code> 原注释：「必须用 IIFE 把 proto 关进去——var 在循环里是函数作用域，七个 make 会全都指向最后一个模块的默认值。」"
                             "如果你哪天把这段 IIFE 重构掉、直接在 <code>for (var i...)</code> 循环里写 <code>def.make = function(){ return clone(m.make); }</code>，"
                             "循环结束后 <code>m</code> 指向最后一个模块，结果所有模块新建出来全是最后一个模块的默认参数！这就是 JS 经典 <code>var</code> 闭包陷阱。")),
                        "<strong>DERIVED 派生规则覆盖</strong>：有些模块的可选尺寸不是固定死列表，要看当前 opts。比如 <code>colorbars</code> 的 <code>sizesFor(item)</code> 看当前模型通道数——CMYK 4 通道必须至少 2 格高（<code>2×2 / 3×2 / 4×2</code>），其余 1~3 通道是 <code>2×1 / 3×1 / 4×1</code>；<code>toolkit</code> 也有自己的 <code>sizesFor</code>。",
                        "<strong>给旧后端留前端兜底</strong>：万一连上的电脑插件比较旧、<code>welcome.registry</code> 里没下发某些新模块，<code>applyRegistry</code> 还会用前端自带的常量兜底补齐："
                        "<code>layerpanel</code>（默认 <code>[4,7]</code>，sizes 含 4×7/4×6/4×5/3×7/3×6/3×5/2×6/2×5 等 8 档，防止平板布局右边空出 4×7 大洞）、<code>five</code>（<code>[[4,4]]</code> + <code>FIVE_MAKE</code>）、<code>toolkit</code>（默认 <code>4×4</code>，标签「工具箱+选项」）。",
                        "<strong>palette 并没有下线</strong>：早期注释里曾写「色板已下线」，那是过时注释——<code>MOUNTS</code> 里明确有 <code>palette: paletteModule</code>，12 个模块里它堂堂正正在列。",
                    ])
                    + H4("2. 模块定义契约与挂载生命周期")
                    + P("一个注册进 <code>KB.REGISTRY</code> 的模块定义对象 <code>def</code> 主要包含：<code>{type/label, mount(el, item, ctx), sizes 或 free, defaultSize, sizesFor?, make?, tap?}</code>。"
                        "其中布局里的每个模块实例 <code>item</code> 形如 <code>{id, type, x, y, w, h, opts}</code>。")
                    + P("挂载时（<code>Board</code> 渲染网格格子）：创建外层 <code>.mod</code> 容器元素，把 <code>def.mount(el, item, ctx)</code> 调用起来。"
                        "模块函数内部在 <code>el</code> 里建自己的 DOM 并绑事件，<strong>返回一个实例句柄对象</strong>，标准接口是 "
                        "<code>{ update(state), resize?(), rebuild?(), tap?(), refreshOpts?(), destroy() }</code>（有槽位逻辑的模块还有内部槽位处理函数配合基座调用）。")
                    + UL([
                        "<strong><code>update(state)</code></strong>：每次 12Hz 收到 <code>state</code> 或拿到新数据时调用，负责把服务器状态画到已有 DOM 上。好的实现只改值不重建 DOM（防闪屏）——五合一、工具箱都是这么做的。",
                        "<strong><code>tap()</code></strong>：编辑态选中制下「第二次点按已选中模块」时由基座回调。返回 <code>true</code> 表示模块自己处理了这次点击（比如笔刷板点在某个格子上打开了选笔目录、五合一按在快捷笔刷格上打开了 <code>openSlotPicker</code>），基座就不再弹详细设置；返回 <code>false</code>（<strong><code>toolkit.tap()</code> 恒返回 <code>false</code></strong>）则交给基座打开 <code>moduleSettings</code>。",
                        "<strong><code>rebuild()</code></strong>：详细设置面板里改完外观/规格选项后调用（如 <code>toolkitPanel</code> 的 <code>saveAndApply</code> 从 <code>KB.board.mounts.get(item.id)</code> 找到挂载实例调 <code>m.mod.rebuild()</code>），让模块在不关设置面板的情况下立即按新 opts 重建外观。",
                        "<strong><code>destroy()</code></strong>：模块被删除、换规格重挂载或整个布局重渲染前调用——<strong>必须把定时器（<code>lockTimers / numTimers / lpTimer</code>）、<code>requestAnimationFrame</code>、<code>document</code> 上的 capture 事件监听、<code>ResizeObserver</code> 全部解绑清理掉</strong>。"
                        "像 <code>toolkit.js</code> 专门维护了 <code>inst._cleanups</code> 数组，在 <code>destroy</code> 里逐个执行解绑——因为 <code>wireKitScroll</code> 是在 <code>document</code> 上挂的全局监听，不清理的话每拖一次工具箱模块到网格里就多挂一套全局滚动监听，几分钟后滑一下屏幕触发十遍回调。",
                        "<strong>重挂载合并的 overlays 保留</strong>：改尺寸手柄拖动中规格变了需要重建内部内容时，基座会保留外层上的编辑控件覆盖层（<code>.mod-del</code>、<code>mod-rz</code>、<code>mod-grip</code>、<code>mod-size</code> 以及 <code>.on/.bad/.sel</code> 状态类），销毁旧内容、重跑 <code>mount</code>、塞回覆盖层并用 <code>_lastState</code> 立即 <code>update</code>。指针捕获挂在最外层 <code>el</code> 上，所以重挂载内部 DOM 不会打断当前这次拖拽。",
                    ])
                    + H4("3. 四态网格参数与默认布局（12 个模块的全家福）")
                    + P("当前模块类型一共 12 种：<code>actions</code> 动作条、<code>hand</code> 抓手、<code>knob</code> 旋钮、<code>slider</code> 滑块、"
                        "<code>colorwheel</code> 独立取色器、<code>colorbars</code> 量化拾色器、<code>layerstrip</code> 图层条、<code>layerpanel</code> 图层面板、<code>palette</code> 色板、"
                        "<code>brushboard</code> 笔刷板、" + "<strong><code>five</code> 五合一（4×4）</strong>、" + "<strong><code>toolkit</code> 工具箱+选项</strong>（后两个是 0.1.0 新套件）。"
                        "面板不是只有一套 4×8 网格，而是有四种「设备 × 屏幕方向」状态（四态），每态有独立的列行数和默认布局常量：")
                    + T(["模式键 mode", "中文名", "列 × 行（总格）", "默认布局常量与模块数", "布局特色"], [
                        ["<code>phoneP</code>", "手机竖屏", "<code>4 × 8</code>（32 格）", "<code>DEFAULT_LAYOUT</code>（11 个模块）", "默认主力状态。默认排布包括动作条、滑条、旋钮×2、笔刷板、3×3 取色器、色板、抓手、量化条、底部动作条、图层条"],
                        ["<code>phoneL</code>", "手机横屏", "<code>8 × 4</code>（32 格）", "<code>PHONE_LAND_LAYOUT</code>（11 个模块）", "<strong>左侧 44px 竖轨放状态栏与按钮（文字竖排）</strong>，不让顶栏横贯顶部压缩宝贵的 4 行高度；编辑态托盘贴到<strong>右侧两列竖排</strong>，也不占底部高度"],
                        ["<code>tabletL</code>", "平板横屏", "<code>12 × 7</code>（84 格）", "<code>TABLET_LAYOUT</code>（13 个模块）", "<strong>右侧常驻一块 4×7 的 <code>layerpanel</code> 图层面板</strong>（x=8, y=0, w=4, h=7），其余 8 列摆五合一/取色、旋钮、滑条、笔刷板等"],
                        ["<code>tabletP</code>", "平板竖屏", "<code>7 × 12</code>（84 格）", "<code>TABLET_PORTRAIT_LAYOUT</code>（13 个模块）", "7 列竖屏排布（顶部可摆 4×4 主取色器 + 旋钮列，下面接量化条、笔刷板、动作条等）"],
                    ])
                    + UL([
                        "<strong>格子最小边长 40px</strong>：小于 40px 手指根本点不准。在矮屏或超宽屏窗口里，如果按当前格宽算出的总高度超出了视口高度，<strong>面板整体允许纵向滚动</strong>，绝不硬把格子压成扁片变形。",
                        "<strong><code>Board.load()</code> 必须等 <code>welcome.registry</code></strong>：再强调一次（因为测试脚本和二次开发最容易在这里翻车）——页面加载时 <code>KB.REGISTRY</code> 是空的，"
                        "如果 HTML 一加载就调 <code>Board.load()</code> 去挂载模块，<code>findDef(type)</code> 全部找不到，结果就是一个模块都不渲染。正确时机是 <code>welcome</code> 把 <code>registry</code> 合并进 <code>KB.REGISTRY</code> 之后再初始化布局（无头测试里要轮询等 <code>KB.REGISTRY</code> 非空）。",
                        "<strong>老模块过滤迁移</strong>：加载历史版本布局（<code>v1/v2/v3</code>）时，会自动迁移到 <code>v4</code> 结构，并过滤掉已经删除/不再存在的模块 id 与类型，避免老存档把新面板卡死。",
                    ])
                ),
            },
            {
                "id": "d-fe-storage",
                "title": "本地存储键与 PC 布局双写策略（换 IP 不丢布局的秘密）",
                "kw": ["localStorage", "IndexedDB", "kriboard.layout.v4", "POST /layout", "origin", "remoteAt", "_touched", "layout.json"],
                "body": (
                    P("面板里所有「只在手机/平板本地生效、不需要电脑同步管」的偏好，都存在浏览器 <code>localStorage</code> 里；"
                      "视频壁纸这种几 MB 到几十 MB 的二进制 Blob 存不下 localStorage（配额一般只有 5MB），单独放在 <strong>IndexedDB</strong>；"
                      "而用户精心摆好的模块布局，则是<strong>本机 localStorage 和电脑硬盘双写</strong>——为什么要这么麻烦？因为 <code>localStorage</code> 按源隔离，电脑换个 IP 或换个端口，浏览器就把它当成另一个网站了！")
                    + H4("1. 布局存成什么样：kriboard.layout.v4")
                    + CODE("""{
  "v": 4,
  "modes": {
    "phoneP":   { "items": [ { "id": "...", "type": "knob", "x": 0, "y": 1, "w": 2, "h": 2, "opts": { ... } }, ... ], "at": 1798089000000 },
    "phoneL":   { "items": [ ... ], "at": 1798089000000 },
    "tabletL":  { "items": [ ... ], "at": 1798089000000 },
    "tabletP":  { "items": [ ... ], "at": 1798089000000 }
  }
}""")
                    + P("注意主键名是 <strong><code>kriboard.layout.v4</code></strong>（旧资料里写的 <code>kriboard.layout.v3</code> 已过时；<code>v1/v2/v3</code> 是历史遗留键，加载时会做迁移读取并过滤已下线模块）。"
                        "四态各自存自己的 <code>items</code> 和最后保存时间戳 <code>at</code>——你在手机竖屏摆的布局和横屏摆的布局互不覆盖，切到哪个态就恢复哪套。")
                    + H4("2. localStorage 全部活跃键表（调试直接拿这张表查 Application → Local Storage）")
                    + T(["存储键字面量", "数据内容与结构", "默认值 / 说明"], [
                        ["<code>kriboard.layout.v4</code>", "四态布局主键 <code>{v:4, modes:{...}}</code>", "当前活跃布局；历史 <code>layout.v1/v2/v3</code> 仅迁移读取"],
                        ["<code>kriboard.device.v2</code>", "当前选中的四态键：<code>'phoneP' | 'phoneL' | 'tabletL' | 'tabletP'</code>", "旧 <code>kriboard.device.v1</code>（<code>'phone'/'tablet'</code>）自动迁移为 <code>phoneP</code> / <code>tabletL</code>"],
                        ["<code>kriboard.presets.v3</code>", "用户自建「模块组预设」列表，<strong>按四态分开存</strong>（每态独立一份）", "旧 <code>presets.v1 / v2</code> 为历史键；A 状态存的预设不会串到 B 状态"],
                        ["<code>kriboard.theme.v2</code>", "材质主题：<code>'instr'</code>（拟物）/ <code>'plain'</code>（简洁）/ <code>'glass'</code>（磨砂）/ <code>'liquid'</code>（液态）", "自 0.2.0-fresh 起未手动选过时默认 <code>liquid</code>；旧「铝」材质已删除"],
                        ["<code>kriboard.hue.v1</code>", "主题强调色（预设色名或自定义色相值）", "默认 <code>'blue'</code>"],
                        ["<code>kriboard.wall.v1</code>", "壁纸配置与自选静态图片 dataURL", "自选图压到宽 1440px、JPEG 质量 0.86，约 200~400KB"],
                        ["<code>kriboard.uiop.v1</code>", "面板不透明度（20–100）", "默认 100；设为 100 时移除属性走默认样式"],
                        ["<code>kriboard.ciop.v1</code>", "颜色模块「色彩不透明度」（20–100）", "默认 100；专门控制颜色本体透明度，与面板透明度解耦"],
                        ["<code>kriboard.perf.v1</code>", "性能档位：<code>'auto' | 'eco' | 'full'</code>", "默认 <code>'auto'</code>"],
                        ["<code>kriboard.manualrot.v1</code>", "网页外壳手动 CSS 旋转：<code>'none' | 'cw' | 'ccw'</code>", "在带 <code>KBNative.setOrientation</code> 的 APK 内强制写 <code>'none'</code>（防双旋转互掐）"],
                        ["<code>kriboard.rotatetip.v1</code>", "顶部「画面方向提示条」是否已被用户关闭", "关过后记住不再反复弹"],
                        ["<code>kriboard.sfx.v1</code>", "音效总开关字符串", "<strong>仅 <code>'0'</code> 表示关</strong>，缺省或其他值表示开（默认开）"],
                        ["<code>kriboard.sfx.vol</code>", "音效音量数字 0–100", "默认 <code>85</code>，步进 5"],
                        ["<code>kriboard.dragsfx.v2</code>", "拖动音效模式", "仅 <code>'0'</code> 表示「抬手响」，无值或其他表示「连续」（默认连续）"],
                        ["<code>kriboard.docs.theme</code>", "<strong>说明文档网站</strong>（manual.html / developer.html）的深浅色主题", "只在文档页用，跟 Krita 面板无关，别混"],
                    ])
                    + P("模块自身的参数存在布局项 <code>item.opts</code> 里，跟着 <code>kriboard.layout.v4</code> 一起保存：比如五合一的 "
                        "<code>opts.shape</code>、<code>opts.model</code>、<code>opts.page</code>、<code>opts.sizePresets</code>、<code>opts.opPresets</code>、<code>opts.slots</code>、<code>opts.quant</code>、<code>opts.pal</code>、<code>opts.palMode</code>；"
                        "工具箱的 <code>opts.cols</code>、<code>opts.labels</code>、<code>opts.groupLabels</code>、<code>opts.groupFilter</code>、<code>opts.compact</code> 等。"
                        "（小提醒：五合一<b>不</b>把历史色数组存进 <code>opts</code>，历史色永远来自后端的 <code>state.pal.hist</code>。）")
                    + H4("3. IndexedDB 存大媒体：kriboard-wall")
                    + P("自选静态壁纸 dataURL 约 200~400KB 还能塞进 localStorage，但视频壁纸动不动就几 MB 甚至几十 MB，塞 localStorage 直接爆配额抛 <code>QuotaExceededError</code>。"
                        "所以视频存到 <strong>IndexedDB</strong>：数据库名 <code>kriboard-wall</code>，版本 <code>1</code>，对象存储（object store）名 <code>media</code>。存的是视频二进制 Blob，重开页面自动读出来转成 Blob URL 恢复 <code>&lt;video&gt;</code> 源；"
                        "读写失败有兜底降级提示（「这次可用，刷新后需重选」）。另外用户从电脑上传视频有 <strong>80MB</strong> 大小上限校验（后面设置页一节细讲）。")
                    + H4("4. PC 布局双写：为什么换 IP、换端口甚至换手机都不丢布局？")
                    + P("痛点场景太常见了：用户今天在 <code>192.168.1.102:8765</code> 上把面板摆得舒舒服服，明天路由器 DHCP 给电脑分了个新 IP <code>192.168.1.108</code>，或者 8765 被占插件自动顺延到了 8766——"
                        "浏览器看 origin（协议 + IP + 端口三元组）变了，认定这是个全新网站，<code>localStorage</code> 里空空如也。如果只靠 localStorage，用户刚摆的十几个模块位置全没了，骂人的心都有。")
                    + P("Kriboard 用「本地秒写 + 远端防抖落盘 + 打开时按时间戳择优合并」解决：")
                    + OL([
                        "<strong>保存 <code>Board.save()</code></strong>：每次改布局，<strong>立刻同步写本机 <code>localStorage</code></strong>（保证离线可用、下次秒开），然后启动一个 <strong>400ms 防抖定时器</strong>向电脑发 <code>POST /layout</code> 把布局 JSON 写到电脑硬盘 <code>~/.kriboard/layout.json</code>（Mock 模式写 <code>layout-dev.json</code>）。"
                        "防抖的意义是：你连续拖动调整 10 次模块位置，1 秒内连续改十次只发最后一次 POST，不拿写盘请求轰炸电脑。后端写盘是原子的（临时文件 + rename），且拒绝超过 2MB 或非约定结构的载荷。",
                        "<strong>读取 <code>Board.load()</code></strong>：打开页面<strong>先用本地 <code>localStorage</code> 立刻渲染第一帧</strong>（绝不白屏等网络），同时后台发 <code>GET /layout</code> 拉电脑备份。硬盘上还没有备份文件时后端返回 <code>{}</code>（HTTP 200）。",
                        "<strong>合并条件卡得很严</strong>：对当前这一态，只有满足 <code>remoteAt &gt; localAt</code>（电脑上的备份时间戳比本机保存的时间戳更新）<strong>并且</strong> <code>!_touched</code>（本次页面会话里用户还没手动改过布局）时，才用电脑那份覆盖当前态。"
                        "<code>_touched</code> 是一个内存标志位：只要用户在本次会话里动过一下布局，就立刻置 true。",
                    ])
                    + CO("why", "为什么要同时有 remoteAt > localAt 和 !_touched 两道锁？",
                         P("设想两个场景：① 你换了台手机（或清了缓存的新浏览器）连电脑，本地没有存档（localAt 为 0 或很旧），电脑上有你昨晚在平板摆的最新布局（remoteAt 大），<code>remoteAt &gt; localAt</code> 成立——自动同步过来，爽；"
                           "② 你今天在手机上刚拖动完模块（立刻写了 localStorage 且 <code>at</code> 是最新的、<code>_touched=true</code>），但刚才那个 400ms 防抖的 POST 还在路上没飞到电脑硬盘，"
                           "这时另一个请求把电脑上一份 2 分钟前的旧布局 <code>GET</code> 回来了——如果有 <code>_touched</code> 挡着，这份旧远端就盖不掉你刚摆的布局。"
                           "两道锁一起上，既能让新设备找回布局，又绝不会让慢半拍的网络回包把用户刚摆好的位置回滚。"))
                    + P("顺带提一个细节：「恢复标准布局」（<code>board.reset()</code>）只重置当前态的模块摆位（跟设置页内置的 <code>__dev</code> 标准表同源），<strong>并不会把你已经改过的五合一九宫格预设数值恢复出厂</strong>——"
                        "因为预设值存在具体模块实例的 <code>opts.sizePresets</code> 里。想重置预设数字，照着默认值长按 2 秒写回即可（默认值在 <a href=\"#d-fe-geo\">几何与参数系统</a>一节列全了）。")
                ),
            },
            {
                "id": "d-fe-tray",
                "title": "新版可视化编辑托盘与跟手拖放工程",
                "kw": ["编辑托盘", "paintPreview", "长按拖动", "点空格放置", "trayPendingDrop", "abortPress", "ghost", "verdict", "flyingGhost", "just-landed"],
                "body": (
                    P("0.1.0 之前的编辑托盘是什么样？一排灰扑扑的方块，上面写着「旋钮 2×2」「滑块 2×1」——用户想摆个面板，光看文字根本想象不出来摆出来长什么样，拖进去不满意还得删了重来。"
                      "0.1.0 把这套托盘整个重做了一遍（#61~#65），核心代码在 <code>main.js:1742</code> 起的托盘逻辑和专门的绘制器 <code>web/js/preview.js</code> 里。")
                    + H4("1. 托盘卡片画的是「真外观」，规格选择也是画出来的")
                    + P("预览绘制器导出 <strong><code>KB.paintPreview(canvas, type, w, h, optsObj)</code></strong>（定义在 <code>preview.js</code>，同文件还导出网格宽高比换算 <code>KB.trayAspect</code>）。"
                        "它在 canvas 上把模块当前材质主题（拟物/磨砂等）下的真实外观画出来：圆角卡片、色轮颜色、旋钮刻度线、平头滑条、五合一的左轨圆球与九宫格、工具箱的图标格……全部画出来。"
                        "主题换了、规格档位换了，预览图立刻重画。设置面板里的预览图（如五合一的 <code>KB.paintFiveMini</code>、工具箱的 <code>paintPv</code>）也是这条线。")
                    + H4("1.5 构建 20261224-146：紧凑化重排与「不自动乱塞」前提下的双路径放置")
                    + P("用户给了两张真机截图（手机横屏 2400×1080、手机竖屏 1080×2400，dpr=3 折算下来 CSS 视口是 <strong>800×360</strong> 和 <strong>360×800</strong>）指出两个痛点：① 横屏编辑态在托盘里看不到「工具箱+选项」；② 这种排列方式太臃肿，想要更好的展示与操作效果。")
                    + P("排查下来根因非常具体，值得写进踩坑史：")
                    + UL([
                        "<strong>横屏第 11 项滚不到的真正原因</strong>：旧版 <code>body[data-mode='phoneL']</code> 的 <code>#app</code> 是三列网格（<code>44px 竖轨 | 1fr 面板 | auto 托盘</code>），托盘在右侧固定 <code>repeat(2, 68px)</code> 两列、每行高 66px。过滤掉手机不提供的图层面板后还剩 11 个模块，排成 6 行（最后一项跨两列）总高约 <code>6×66 + 5×5 = 421px</code>，而 360px 高的横屏视口扣掉边距后托盘可视高度只有约 350px，第 6 行的「工具箱+选项」（排在数组最后一位）铁定在屏幕外。"
                        "更糟的是，每张 <code>.tray-item</code> 都是 <code>touch-action:none</code> 且在 <code>pointerdown</code> 里调 <code>e.preventDefault()</code> + <code>setPointerCapture</code>，旧代码手指移动超 12px 只执行 <code>abortPress()</code> 取消蓄力、<strong>从不驱动 <code>trayList</code> 滚动</strong>——手指按在卡片上怎么滑列表都纹丝不动，卡片又铺满了托盘宽度没留空白缝。结果用户想滚也滚不下去。",
                        "<strong>托盘臃肿与落单</strong>：每张卡底部还摊一行「自由规格 / N 种规格」灰色小字（<code>.td</code>），卡片高 66~78px；竖屏用 flex-wrap 5 列居中，11 个模块排成 5+5+1，最后一张孤零零居中在正中间，整个托盘占掉近 250px 纵向高度，上方 4×8 网格被挤扁。",
                    ])
                    + P("针对这两个问题的结构改法（全部纯前端热刷新生效）：")
                    + T(["模式", "新托盘布局与 CSS 要点", "工具箱可见性保障"], [
                        ["<strong>手机横屏（phoneL）</strong>",
                         "新增 <code>body.editing[data-mode='phoneL'] #app</code> 改成两行两列网格（<code>44px minmax(0,1fr)</code> × <code>minmax(0,1fr) auto</code>，区域 <code>'bar board' / 'bar tray'</code>）：左竖轨照旧通高，托盘从右侧列挪到<strong>底部一整行</strong>。托盘列表 <code>display:flex; flex-wrap:nowrap; overflow-x:auto; touch-action:none</code>，小卡 <code>flex:0 0 62px; height:48px</code>，整条约 57px 高；非编辑态 <code>#app</code> 三列规则原样不动，正常画画零影响。",
                         "800px 视口扣左轨和边距后内宽约 744px，11 张卡含 4px 缝隙总宽 <code>11×62 + 10×4 = 722px</code>，<strong>一排刚好全放下、连滑都不用滑</strong>；窄横屏（如 640px 宽）则由下面的横滑滚动负责。"],
                        ["<strong>手机竖屏（phoneP）</strong>",
                         "<code>body[data-mode='phoneP'] .tray-list</code> 改成 <code>grid-template-columns: repeat(6, minmax(0,1fr))</code>，卡片高 50px、名称 9.5px，<code>.td</code> 规格灰字全局隐藏（改由左上角蓝点 <code>.tray-item[data-multi='1']:not(.picked)::after</code> 提示多规格），托盘总高降到约 130px（比原来省一半），网格格子随之变大。",
                         "<code>buildTray()</code> 里把 <code>toolkit</code> 显式移到 <code>types</code> 数组第 2 位（索引 1，紧跟动作条）；竖屏第一排第 2 格就是它，横屏第 2 张卡也是它。竖屏若 <code>types.length % 6</code> 只差 1~2 格凑满整行，自动追加 <code>.tray-note</code> 提示小卡（不是 <code>.tray-item</code>）把 6×2 矩阵补齐 12 格，消除落单。"],
                    ])
                    + P("操作链路的改动，这里要特别说明一段<strong>曾经走过的弯路（自纠记录）</strong>：我们第一版为了省事写了 <code>autoPlaceFromTray()</code>「点一下自动找第一个空位塞进去」，CDP 都测绿了；但回头核对本文档旧稿时发现<strong>用户早已明确拍板否决过自动塞空位</strong>，用户原话是 <strong>「还是原来的点击选择规模，长按拖动放置」</strong>——理由是画手面板有肌肉记忆，自动把模块扔到左下角落缝里十次有九次要重新拖。我们立刻把自动找空位函数删掉回滚，改成了既守住这条铁律、又更省事的做法：")
                    + UL([
                        "<strong>第 1 步点卡片只进入「待放置」（arm）</strong>：<code>handleTap()</code> 对多规格模块照旧弹 <code>specPicker</code>（同时把 2~4 档规格的 <code>gridTemplateColumns</code> 设为等分列一行排满，消灭 3+1 落单），选定后调 <code>setPending</code>（右上角 <code>.tpick</code> 显示 <code>✓ w×h</code> 蓝标）并调 <code>armTrayPending(type, w, h, el)</code> 加上 <code>.armed</code> 蓝色外框高亮，记入全局单例 <code>trayPendingDrop</code>。<strong>此时网格上一个模块都不会新增</strong>；再点一次同一张单规格卡或退出编辑态（<code>onEditChange(false)</code> 调 <code>clearTrayPending()</code>）即可取消。",
                        "<strong>第 2 步路径 A：亲手点面板上的「+」空位落下</strong>：<code>board.js</code> 里每个空位 <code>.slot</code> 本来就有 <code>click</code> 监听调 <code>ctx.onSlotTap()</code>（以前只会弹一句「从下面把模块拖到空格里」）。现在 <code>board.js</code> 把该空位的列行坐标传给 <code>onSlotTap(sx, sy)</code>，转发给 <code>handleSlotTapForTray(cx, cy)</code>：没有待放置卡片时照旧给操作指引；有待放置时检查 <code>canPlace(cx, cy, w, h)</code>（要求严格放下所选 <code>w×h</code>、左上对齐你点的这一格），放不下就明说越界还是会盖到谁，<strong>保持待放置不丢</strong>；放得下则 <code>board.dropAt</code> 落在这一格、播 <code>.just-landed</code> 高亮并 <code>clearTrayPending()</code>（一次点选只落一个，不连发）。位置 100% 是用户亲手点的格子，完全符合「绝不自动乱塞」。",
                        "<strong>踩坑实录：JS 的 var 循环闭包陷阱</strong>：第一次给 <code>.slot</code> 传坐标时写了 <code>for (...) { var cx = x, cy = y; ...addEventListener('click', ... cx, cy) }</code>——结果 CDP 实测点任何空格都不落模块！原因是 <code>var</code> 只有函数作用域没有块级作用域，16 个闭包共享同一个 <code>cx, cy</code>，循环结束后它们全等于最后一轮的值 <code>(7, 3)</code>，点哪儿都被当成右下角导致越界拒绝。改成 IIFE <code>(function(sx, sy, slotEl){ ... })(x, y, el)</code> 把坐标按值锁进参数后立刻全绿。这个坑在凡是用 <code>var</code> 写循环绑定事件的代码里都通用，特此记下。",
                        "<strong>第 2 步路径 B：长按蓄力拖动放置（原样保留并加强）</strong>：<code>TRAY_HOLD_MS = 280</code> 不变，蓄力满后照旧创建幽灵块、走原有 <code>verdict</code> / <code>resolveDrop</code> 判定、200ms 飞入动画与拒绝红抖。拖动结束（无论成败）也会顺手 <code>clearTrayPending()</code> 清掉高亮，不残留状态。",
                        "<strong>托盘滚动与长按的手势分界</strong>：<code>pointerdown</code> 时用 <code>getComputedStyle(trayList)</code> 和 <code>scrollWidth / clientWidth</code> 判断真实可滚轴 <code>scrollAxis</code>（横排 nowrap 横向溢出就是 <code>'x'</code>，竖向溢出是 <code>'y'</code>）。在 <code>onMove</code> 里尚未起拖（<code>!picked</code>）时：沿滚动轴位移超 <strong>8px</strong> 且主轴占优（大于副轴 1.15 倍），就取消蓄力 <code>raf</code>、清 <code>.pressing/.holding</code>、进入 <code>scrollingTray</code> 状态，后续移动直接 <code>trayList.scrollLeft -= (lx - prevMX)</code>（或 scrollTop）驱动列表<strong>跟手滚动、松手即停无惯性</strong>，并在 <code>onUp</code> 里用捕获阶段的单次 click 拦截器吞掉浏览器补发的合成 click（防止响一声误音效）。未起拖但手指斜向乱滑总位移超 12px 才走原来的 <code>abortPress()</code>。",
                        "<strong>toast 与提示文案防遮挡</strong>：新增 <code>body.editing .toast</code> 上移规则（phoneL 底部偏移 68px、phoneP 132px），编辑态弹出的 toast 出现在托盘上方，不再盖住正在点的模块卡；<code>trayTip</code> 文案同步改为「点选后点空格放下 · 长按拖到指定格」，<code>specPicker</code> 底部提示同步改写。",
                    ])
                    + H4("3. 拖拽中的幽灵块、绿红提示与「合法规格退一步」")
                    + UL([
                        "<strong>锁滚动与状态类</strong>：正式起拖后给拖拽元素加 <code>.dragging</code> / <code>.grabbing</code> class，给 <code>body</code> 加 <code>traydrag</code> 类——防止拖着模块时整个面板页面跟着上下滚。",
                        "<strong>跟手渲染</strong>：创建半透明跟手幽灵块 <code>ghost</code>（透明度随进度渐变，如 <code>g.style.opacity = (1 - 0.8*e)</code>）和落点提示框 <code>hint</code>，用 <code>requestAnimationFrame</code> 驱动 tick 更新位置，跟手流畅不吃触摸事件频率。",
                        "<strong>坐标换算与合法性判定 <code>verdict</code></strong>：用 <code>board.cellOfPoint(x, y)</code> 把屏幕坐标换算成网格列行 (x, y)，再交给 <code>verdict</code> 判断放置 (x, y, w, h) 能不能放。",
                        "<strong>空间不够时按合法规格「退一步」，绝不自由拉伸</strong>：比如你想拖一个 4×4 的模块放到右下角，结果右下角空位只剩 3 格宽、4 格高——直接画大红叉告诉用户「放不下」体验很硬；"
                        "退而求其次<strong>把格子拉伸成 3×4 的非标比例</strong>也不行（模块内部是按固定档位排版的，拉成怪比例会留出难看的空白边，用户明确否决过「非常难绷的新规格」）。"
                        "Kriboard 的做法是：查这个模块设计好的<strong>合法规格档位表</strong>，退一步找一个最接近且放得下的合法尺寸（例如降到 4×3 或 3×3），幽灵块跟着实时缩小并给出提示。放得下画<strong>绿框</strong>，实在连最小档都放不下画<strong>红框</strong>并附原因 <code>reason</code>。",
                    ])
                    + H4("4. 松手时的仪式感：成了怎么飞入，败了怎么反馈")
                    + T(["结果", "动画与视觉反馈", "音效 / 震动 / 文案"], [
                        ["<strong>放置成功</strong>（<code>r.ok</code> 且 <code>board.dropAt(type, r.x, r.y, r.w, r.h)</code> 返回成功）",
                         "① 新落定的模块加 <code>.just-landed</code> 播 <strong>560ms</strong> 落地弹性动画；② 同时跑 <strong><code>flyingGhost</code> 200ms</strong> 幽灵块飞入落点动画：插值缓动用<strong>三次方缓出 <code>ease(p) = 1 - (1-p)^3</code></strong>（起步快、减速稳落位），边飞边从手指尺寸缩到目标格真实宽高、旋转角度回正 0°、透明度淡出——像模块被「吸」进槽里",
                         "toast 报精确落点：「&lt;模块名称&gt; 落在第 X 列 第 Y 行 · W×H」；<code>KB.buzz(14)</code> 震 14ms + 播 <code>sfx.play('drop')</code> 木块落格声"],
                        ["<strong>放置失败</strong>（空间不足 / 非法位置松手）",
                         "① 跟手幽灵块加 <code>.reject</code> 播 <strong>280ms</strong> 消散动画；② 托盘里的原卡片加 <code>.reject</code> 播 <strong>400ms</strong> 抖动动画（告诉你「就是它没放进去」）",
                         "toast 显示 <code>whyText(r)</code> 翻译成人话的具体原因；播 <code>sfx.play('error')</code>（两声低闷木块轻叩声）"],
                    ])
                    + CO("danger", "放置失败的两条「绝不」铁律与 pointercancel 规矩",
                         UL([
                             "<strong>绝不就近把模块硬塞进别的空位</strong>：用户指哪就是哪，塞到旁边格子里用户会找不到模块去哪了；",
                             "<strong>绝不为了放下新模块把已有模块挤走或挤变形</strong>：老模块是用户摆好的，不能被新来的一挤全部错位。放不下就红框 + 明确原因 toast 告诉用户先清出空间。",
                             "<strong>收到 <code>pointercancel</code>（系统手势抢占、来电、多指误触等）只清理临时 DOM 和 class，绝不执行放置</strong>——cancel 的意思是「这次手势作废」，不是「松手确认」。",
                         ]))
                ),
            },
            {
                "id": "d-fe-select-fsm",
                "title": "编辑态选中制状态机与智能互换",
                "kw": ["选中制", "wasSel", "moved < 6", "tap", "onModuleTap", "swapInto", "swapAny", "removeItem", "手柄改尺寸"],
                "body": (
                    P("编辑态为什么点一下模块只是亮个框、不弹设置？第一次用的人八成会觉得「这界面是不是卡了，点模块怎么没反应」。"
                      "其实这是用户专门拍板打磨出来的<strong>「选中制」</strong>——目的就是让你在面板上连续挪动好几个模块时，不会因为手指粗点一下就蹦出一个大设置窗口糊脸。")
                    + H4("1. 核心状态机：6px 位移分界 + d.wasSel 记忆「按下前选没选中」")
                    + P("整个已放置模块的编辑态交互（主要在 <code>board.js</code>）只看两个变量：")
                    + UL([
                        "<strong>位移阈值 <code>moved &lt; 6px</code></strong>：按下到抬手的总位移小于 6px 算「点按（tap）」，大于等于 6px 算「拖动（drag）」。",
                        "<strong><code>d.wasSel</code>（pointerdown 那一瞬间它是不是已经有 <code>.sel</code> 类）</strong>：注意判断的是<strong>按下前</strong>的状态，不是抬起时的状态——否则第一下按下就给它加了 <code>.sel</code>，抬起时永远看它是选中的，就永远弹设置了。",
                    ])
                    + P("进入编辑态时默认选中第一个模块（方便用户立刻看到手柄长什么样）；点面板空白虚线格取消所有选中；只有处于 <code>.mod.sel</code> 选中态的模块才显示右下角改尺寸手柄和外置删除钮。")
                    + CODE("""编辑态手指按下模块 (pointerdown)：
  记录 d = { wasSel: el.classList.contains('sel'), sx, sy, ox:item.x, oy:item.y, moved:0, ... }

手指移动 (pointermove)：
  更新 d.moved = hypot(dx, dy)
  若 d.moved >= 6 且还没进入拖动 → 正式进入拖动分支（加拖动样式、算落点预览）……

手指抬起 (pointerup) 状态转移：
  ├─【分支 A：d.moved < 6，属于点按】
  │    ├─ d.wasSel == false（按下前没选中）
  │    │     → 清掉其它模块的 .sel，只给当前模块加 .sel
  │    │     → 直接 return！不弹任何窗口（这就是「第一下只是亮框」）
  │    │
  │    └─ d.wasSel == true（按下前已经选中了）
  │          → 1) 先播模块对应音效 sfx.play(item.type)
  │          → 2) 调模块自己的 mm.mod.tap()（若实现了）：
  │                ├─ 返回 true：模块已自处理（如笔刷板点在格上开选笔目录、五合一按在槽位上开 openSlotPicker）→ 结束，不弹详细设置
  │                └─ 返回 false / 未实现（旋钮、动作条、工具箱整体等）：调基座回调 onModuleTap(item) → moduleSettings(item) 打开详细设置面板
  │
  └─【分支 B：d.moved >= 6，属于拖动】
       ├─ 落点合法 → 放下到新位置，保存布局
       └─ 落点被挡（!d.ok）→ 依次尝试 swapInto(item, d.ox, d.oy) || swapAny(item, d.ox, d.oy)
             ├─ 互换成功：播 'drop' 音效 + render() + save()
             └─ 两个都 false：toast 提示放不下原因，被拖模块恢复原位不动""")
                    + H4("2. 智能互换：swapInto 与 swapAny 怎么分工")
                    + P("你拖模块 A 去压模块 B，如果直接拒绝对用户说「放不下」，那面板摆满了想换个位置还得先删掉一个模块，非常反人类。所以做了两层智能换位：")
                    + UL([
                        "<strong><code>swapInto</code>（精确/同尺寸优先）</strong>：处理同尺寸或精确落入等直接互换的情况；",
                        "<strong><code>swapAny</code>（不同尺寸也能换）</strong>：条件是① 目标落点<strong>只挡住了唯一一个模块</strong>（不能一拖过去同时压了三个小模块）；② 把那个挡路的模块 B 放回你拖动的模块原来的位置 <code>(d.ox, d.oy)</code> 时，B 自己的 w×h 在那个位置<strong>能完整放下、不跟周围别的模块重叠</strong>。"
                        "两个条件都满足，两家才交换位置。比如 2×2 旋钮和 4×1 量化条能不能换？看 4×1 放到原来 2×2 的位置宽度够不够、会不挡到隔壁模块——放不下就不换，绝不硬塞。",
                    ])
                    + H4("3. 删除模块的双入口差异（为什么一个弹确认一个直接删）")
                    + P("看源码你会发现两个删模块入口的行为不一样，这不是漏写了确认框，而是刻意的交互分层：")
                    + T(["删除入口", "源码位置", "行为", "为什么这样设计"], [
                        ["<strong>详细设置面板最末尾的红色「删除模块」按钮</strong>", "<code>main.js:2588-2592</code>（通用面板尾部统一挂的 <code>button.danger.wide</code>）",
                         "<code>board.removeItem(item.id); sheet.close();</code> ——<strong>直接删除并关掉面板，不再弹二次确认</strong>",
                         "用户已经经历了「进编辑态 → 选中模块 → 再点开详细设置 → 专门滑到最底部找红色危险按钮」四步明确操作，意图极其明确，再弹一次确认纯属啰嗦"],
                        ["<strong>模块右上角外置角标 ×（<code>.mod-del</code>）</strong>", "<code>board.js:596-610</code>",
                         "先调 <code>self.ctx.confirm('删除「' + (def.label || item.type) + '」这个模块？', '删除', cb)</code> 弹确认层，用户点了「删除」才 <code>removeItem</code>；仅当没接 <code>ctx.confirm</code> 时兜底直接删",
                         "外置 × 就在模块角上、拖模块时手指离它很近，误碰风险高，必须多问一句。<code>ctx.confirm</code> 就是 <code>main.js</code> 里的 <code>askConfirm</code>，弹层 <code>.cfm</code> 是 <code>position:fixed; z-index:70</code> 的半透明黑遮罩 + 290px 居中卡片（高于选中模块的 z-index 9 和大部分抽屉），确认按钮红底"],
                    ])
                    + H4("4. 右下角改尺寸交互彻底重写（构建 20261225-150：去反人类手感）")
                    + P("用户原话：「编辑态下的改变模块尺寸的右下角的那个按钮操作起来太反人类了，重写这个逻辑」。复盘旧 <code>_startResize</code> 有三个根源级反人类设计，这次全部连根拔掉：")
                    + OL([
                        "<strong>病根①：右下角 30×30 像素隐形热区劫持触控</strong>（旧 <code>_wire</code> 里 <code>e.pointerType !== 'mouse' &amp;&amp; clientX &gt; rb.right-30 &amp;&amp; clientY &gt; rb.bottom-30</code> 直接进 resize）。用户想挪模块、或点右下角附近按钮（笔刷板「+」除外特判过，其它全中招）都被强抢去改尺寸。<strong>现已整段删除</strong>——右下角内部怎么按都是正常点选/搬家，只有看得见的 <code>.mod-rz</code> 手柄负责改尺寸。",
                        "<strong>病根②：一个手柄四向乱跳边（<code>vDir</code> 首动定边）</strong>：手指捏着右下角往上推，旧逻辑从<strong>顶边</strong>往外长，把模块 <code>y</code> 往上推跑，手感完全失控。<strong>现在固定左上角 <code>(o.x, o.y)</code> 永远不动，只改右边缘宽度 <code>w</code> 和下边缘高度 <code>h</code></strong>。",
                        "<strong>病根③：拖动中每跳一格就 <code>_remountItem</code> 销毁重建模块 DOM</strong>（闪烁、滑块/滚动内部状态丢失），松手 <code>setSpec</code> 里放不下还会 <code>_firstFree</code> 把模块挪到别的空格。现在<strong>拖动全程 <code>item</code> 一个字段都不改、模块 DOM 完全不重建</strong>，只移动挂在 <code>board.root</code> 上的轻量预览框 <code>.mod-resize-ghost</code>；<code>_remountItem</code> 死函数已删除。",
                    ])
                    + UL([
                        "<strong>手柄几何</strong>：只在选中模块 <code>.mod.sel</code> 上显示（编辑态默认选中第一个模块）。视觉是 <strong>24×24px</strong> 蓝边圆角手柄块（带斜向防滑纹，按下变实心主题色），CSS 伪元素 <code>::before</code> 把真实命中圈扩到 <strong>44×44px</strong>（<code>inset:-10px</code>）；贴最右列 <code>.edge-r</code> / 最下行 <code>.edge-b</code> 时内收到 <code>-5px</code>，只压自己角上、不伸到邻居身上。",
                        "<strong>轻量预览框与大号气泡</strong>：<code>.mod-resize-ghost</code> 用与 <code>place()</code> 相同的 <code>left/top = o.x*step</code>、<code>width = w*step - GAP</code> 定位，实时显示将变成的几格。大号气泡 <code>.mrg-bubble</code> 放在预览框上方（<code>o.y &lt; 1</code> 顶行没地方时翻到下方 <code>.bubble-below</code>），<strong>远离右下角的手指</strong>，上面写 <code>W × H</code>，下面写「松手生效」或被挡住原因。",
                        "<strong>规格吸附规则</strong>：<code>free</code> 模块在 <code>min..max</code> 与 <code>cols-o.x / rows-o.y</code> 边界内按格步长取整；固定规格模块从 <code>_sizesOf(def, item)</code> 里过滤能放进网格的档，打分取最小 <code>|w-rawW| + |h-rawH| + 0.45×主拖轴对面轴偏移</code>（横着拖时略偏向保持原高、竖着拖偏向保持原宽，减少斜向跳档），平分再比离原尺寸变化量与面积。",
                        "<strong>碰撞处理与 lastGood 落点</strong>：每次移动用 <code>canPlace(o.x, o.y, w, h, item.id)</code> 判定。放得下就更新 <code>lastGood = {w, h}</code>；放不下（压到邻居）时预览框加 <code>.bad</code> 变红，气泡写明<strong>「被『某某模块』挡住」</strong>。松手若最后停在被挡位置：自动落到拖动过程中最后一个放得下的 <code>lastGood</code>（若已不同于原尺寸则提交并 toast 说明；若一直贴着墙没进过合法新尺寸则保持原尺寸并提示放不下）。<strong>绝不用 setSpec 的 _firstFree 把模块偷偷搬去别处，也不挤走任何邻居</strong>。",
                        "<strong>提交、轻点与取消</strong>：位移 ≥5px 才算拖动（过滤微抖），松手一次性写 <code>item.w/h</code> → <code>render()</code> → <code>save()</code> → 重新 <code>select(item.id)</code>；<strong>轻点一下手柄（没拖动）</strong>直接调 <code>ctx.onModuleTap(item)</code> 打开模块规格面板，面板顶部就是规格步进器与规格胶囊，懒得拖也能一键选档。监听挂在 <code>document</code> capture 阶段并<strong>过滤非本次 pointerId</strong>（另一只手乱点不影响缩放），<code>pointercancel</code> / <code>window blur</code> 只清理预览不提交。",
                    ])
                ),
            },
            {
                "id": "d-fe-touch",
                "title": "触屏 Pointer Events 底层避坑课",
                "kw": ["Pointer Events", "setPointerCapture", "e.target", "touch-action", "passive", "pointercancel", "合成 click", "400ms"],
                "body": (
                    P("写桌面网页鼠标交互，<code>click</code> 一把梭就完事了；写手机触屏面板，如果你只监听 <code>click</code>，滑条拖不动、长按松手乱跳转、刚弹出的菜单瞬间消失这三大邪门事会轮番上门。"
                      "Kriboard 全站自定义手势统一走 Pointer Events（鼠标、触屏、触控笔一套代码），但踩平了下面几条浏览器底层规则后才稳定下来。")
                    + H4("规则一：setPointerCapture 之后，e.target 不再是你的按钮/格子！")
                    + P("为了在手指滑出滑条轨道甚至滑出屏幕边缘时还能继续收到 <code>pointermove</code>，自定义滑条通常会在 <code>pointerdown</code> 里调 "
                        "<code>track.setPointerCapture(e.pointerId)</code>。")
                    + CO("warn", "被坑惨的知识点：pointer capture 会把后续事件的 e.target 强制改成捕获元素",
                         P("一旦 <code>el</code> 捕获了指针，浏览器之后派发的 <code>pointermove</code> 和 <code>pointerup</code> 事件里，"
                           "<code>e.target</code> <strong>全部被强制改写成捕获元素 <code>el</code>（最外层容器）</strong>，不再是手指此刻正下方的子元素！")
                         + P("后果：如果你在 <code>pointerup</code> 里写 <code>e.target.closest('.brush-cell')</code> 想知道用户最后松手点在了哪个笔刷格上——<strong>永远返回 null</strong>，因为 <code>e.target</code> 早变成外层大框了，离那个 <code>.brush-cell</code> 十万八千里。")
                         + P("<strong>源码的正确解法</strong>：在 <code>pointerdown</code> 按下的那一瞬间（这时还没 capture，<code>e.target</code> 还是真实子元素），把格子索引先存进闭包变量（例如笔刷板的 <code>downIdx</code>、五合一快捷笔刷位的 <code>downSlot</code>），"
                             "后续 move/up/tap 逻辑直接用 <code>downIdx</code>/<code>downSlot</code> 判断，绝不在 up 时依赖 <code>e.target</code>。如果确实需要知道手指当前滑到了哪个子元素上，用 <code>document.elementFromPoint(e.clientX, e.clientY)</code> 按屏幕坐标反查。"))
                    + H4("规则二：touch-action 在 pointerdown 时锁定，中途改 CSS 没用")
                    + P("浏览器决定「这根手指的滑动是归页面滚动、还是归 JS 自定义手势」的时机，是在 <code>pointerdown</code> 发生的瞬间根据当时生效的 CSS <code>touch-action</code> 算好的。")
                    + P("所以你在 <code>pointermove</code> 回调里看到手指开始竖滑了，临时写 <code>el.style.touchAction = 'none'</code> 想拦住页面滚动——<strong>完全没用</strong>，本次手势的 touch-action 早就锁死了。"
                        "必须在 CSS 样式表（或按下之前）就设好对应区域允许的方向，例如工具箱两栏 CSS 写死 <code>touch-action:none</code>，再由 JS 协调器决定谁来滚。")
                    + H4("规则三：touchmove 监听默认是 passive 的，想 preventDefault 必须显式声明")
                    + P("现代 Chromium/Safari 为了滚动帧率，给 <code>document</code>、<code>window</code>、<code>body</code> 等节点上的 <code>touchstart</code>/<code>touchmove</code> 监听器默认开启 <code>passive: true</code>。"
                        "你在这种监听器里调 <code>e.preventDefault()</code> 不会生效，控制台还会刷一行黄字警告 <code>Unable to preventDefault inside passive event listener invocation</code>。"
                        "凡是需要拦截原生滚动的自定义 <code>touchmove</code>，必须写成 <code>addEventListener('touchmove', fn, { passive: false })</code>。")
                    + H4("规则四：pointercancel 是「作废回滚」，绝不是「松手提交」")
                    + P("当浏览器把这次手势抢走交给系统（例如下拉通知栏、手势导航划出、来电弹窗、多指冲突）时会发 <code>pointercancel</code> 而不是 <code>pointerup</code>。")
                    + P("所有自定义滑条、拖拽、长按计时器收到 <code>pointercancel</code> 时必须：<strong>清理定时器、释放捕获、去掉拖动临时 class、回滚或丢弃未提交临时状态，不触发 tap / click、不提交最终落点</strong>。"
                        "把它当 pointerup 处理，就会出现「用户只是下拉看了一眼时间，回来发现模块被扔到了屏幕顶部」的灵异事故。")
                    + H4("规则五：长按/拖动刚打开的弹窗，要有 400ms「防合成 click」保护")
                    + P("手指在触屏上完成一次 tap（或长按松手）后，浏览器为了兼容老网页，会在几十毫秒后补发一串兼容事件，最后补一个合成 <code>click</code>。")
                    + P("想象你长按一个色块想打开颜色选择弹窗，<code>pointerup</code> 时弹窗打开了；紧接着浏览器把那次松手补发的 <code>click</code> 发出来，正好落在刚打开弹窗后面的半透明遮罩（或刚创建的关闭按钮）上——"
                        "弹窗刚冒出来零点一秒「啪」一下自己关掉了！用户看着就像「点它怎么闪一下就没了」。"
                        "所以像 <code>PresetPicker</code> 这类由长按/拖动打开的浮层，<strong>打开后的前 400ms 内忽略遮罩上的 click 事件</strong>，专门等这波合成 click 过去。同样地，长按已经触发过动作的元素（如颜色球），点按逻辑要在 <code>pointerup</code> 里用 <code>wasFired === false</code> 自己判，不要再绑原生 <code>click</code> 防止长按后补一次 click 乱切页。")
                    + H4("全项目「长按毫秒与容差」参数谱系表（写手势判断别拍脑袋写个统一值）")
                    + P("早期项目有个笼统的通用长按规则（300ms + 12px 容差），后来不同场景被手指手感分别调校成了各自的数值。<strong>写代码和查文档时一律按下面具体场景的毫秒数来，别说「长按一下」</strong>：")
                    + T(["场景", "长按时长", "位移容差 / 特殊取消条件", "触发动作"], [
                        ["早期通用长按（历史沿革）", "300ms", "12px", "早期默认基准，后续被各模块专属值替代"],
                        ["五合一颜色球吸色", "<strong>500ms</strong>（<code>BALL_HOLD_MS=500</code>）", "<strong>12px</strong>（欧氏平方 &gt; 144 取消）；第二根手指按下也取消", "触发电脑端 Krita 吸色动作（带 SVG 进度环，详见 <a href=\"#d-fe-sync\">同步与吸色一节</a>）"],
                        ["五合一预设九宫格覆盖", "<strong>2000ms</strong>（<code>HOLD_MS=2000</code>，即 2 秒）", "<strong>&gt; 8px</strong>、提前松手、<code>pointercancel</code> 任一发生即取消", "把当前大小/不透明度写入该预设格，本次抬手不再触发单击取值"],
                        ["五合一快捷笔刷长按开目录", "<strong>600ms</strong>（0.6 秒）", "常规位移容差，移动视为手势取消", "对空位或已绑定位打开 <code>openSlotPicker</code> 选笔目录（点按已绑定位是直接切笔刷！）"],
                        ["色板色块长按删除", "<strong>550ms</strong>", "位移超容差取消", "触发色板颜色删除（<code>pal.del</code>）"],
                        ["工具箱左栏看工具名气泡", "<strong>450ms</strong>（0.45 秒）", "<strong>&gt; 8px</strong> 取消并收起气泡", "弹出该工具中文名小气泡 tooltip（不执行切工具）"],
                        ["五合一 S/O 左轨「点按切页 vs 拖动改值」", "不按时间，按<strong>位移 <code>&lt;4px</code> vs <code>&gt;=4px</code></strong>", "位移 &lt;4px 是纯点按：只切页不改值、恢复原先 lock 状态；≥4px 按相对位移 <code>startT + dy/trackH</code> 改值", "兼顾「只想切到大小页看看预设」和「直接在左轨搓大小」两种意图"],
                    ])
                ),
            },
            {
                "id": "d-fe-scroll",
                "title": "嵌套滑条与页面滚动：Toolkit #78 小规格滑不动修复全案 + #145 串页修复",
                "kw": ["#78", "wireKitScroll", "touch-action", "preventDefault", "30ms click", "方向锁", "#145", "reconcileRows"],
                "body": (
                    P("这一节是 Kriboard 交互工程里最值得反复读的两个复盘：#78（2026-12-23，构建 <code>20261223-144</code>，解决 Toolkit 在 4×3 小规格下左右两栏滑不动、滑完第一次点按钮没反应）"
                      "和 #145（2026-12-24，构建 <code>20261224-145</code>，解决切工具后旧工具选项残留在新工具页面叠加）。它们一个改「手指手势怎么跟页面滚动相处」，一个改「列表 DOM 怎么跟状态快照相处」，放在一起看正好互补。")
                    + H4("一、#78 的病症与四层病根")
                    + P("工具箱模块最小规格是 4×3（宽 4 格、高只有 3 格）。在 4×3 里，左栏 36 个工具图标一屏最多显示十几个，右栏像画笔工具那种十几项参数（半径、不透明度、流量、间距、笔刷设置……）一屏只能露一半。"
                        "当时用户实测发现：在手机上用手指去滑这两栏，要么滑不动，要么手指落在滑条上想往下翻列表结果把滑条值改了，最诡异的是——<strong>滑一下列表停下来，马上轻点一个按钮，第一次按没反应，非得点第二下</strong>。")
                    + CO("warn", "先纠一个事实（查源码为准）：Toolkit 两栏的 CSS 不是 touch-action:pan-y，而是 touch-action:none + JS 1:1 改 scrollTop！",
                         P("有些早期复盘草稿写过「内部滚动容器恢复 touch-action:pan-y 交给原生惯性滚动」，但打开当前 <code>app.css:2951-2954</code> 和 <code>3017-3020</code> 看，两行真实 CSS 都是：")
                         + CODE(".tk-left  { overflow-y:auto; overflow-x:hidden; touch-action:none; -webkit-overflow-scrolling:auto; overscroll-behavior:contain; ... }\n"
                                ".tk-rbody { overflow-y:auto; overflow-x:hidden; touch-action:none; -webkit-overflow-scrolling:auto; overscroll-behavior:contain; ... }")
                         + P("为什么不改回 <code>pan-y</code>？因为用户有明确的<strong>「不加松手惯性、抬手即停」</strong>硬偏好，而且原生惯性滚动一旦启动，中途手指横拨滑条、系统发 <code>pointercancel</code> 时会跟自研横向手势疯狂打架（浏览器接管惯性后 JS 很难干净夺回控制权）。"
                             "所以最终定稿是：<strong>CSS 保持 <code>touch-action:none</code> 从源头禁掉浏览器原生触摸滚动，由 toolkit 自己的 document capture 协调器跟手 1:1 改 <code>scrollTop</code></strong>，想停就停，零惯性。"))
                    + P("在这个前提下，当年滑不动和丢点击的病根叠了四层：")
                    + OL([
                        "<strong>全局 touch-action 禁令误伤内部滚动</strong>：面板为了防拖模块时页面乱跑，写了全局规则 <code>.mod, .mod * { touch-action: none }</code>。这让浏览器不再给 toolkit 内部列表做原生触摸滚动，而模块又没有自己的内部滚动手势，结果手指怎么滑都纹丝不动。",
                        "<strong>滑条手势与列表翻页抢方向</strong>：右栏密密麻麻全是滑条轨道。手指想往下翻列表，指尖落在某条滑条上，滑条监听器一见 <code>pointerdown</code> 就开始跳值/进入拖动，列表永远收不到滚动意图——「想翻页结果把透明度从 100 搓成了 23」就是这么来的。",
                        "<strong>坑中之坑：pointermove 里调 preventDefault() 会把整段触摸序列标记为「已消费」</strong>。Chromium 看到你在 pointer 序列里消费了移动事件，就认为「这次手势 JS 全包了，不是 tap」，于是即使后来手指停住抬起，也<strong>不再为这个 tap 合成 <code>click</code> 事件</strong>！"
                        "用户看到的表象是：手指刚滑完列表（或上一下发生过 move preventDefault），紧接着第一次点按钮，只收到 pointerdown/up 却收不到 click，按钮当然没反应；等第二下再点，没有前序滑动手势了才正常。",
                        "<strong>粗暴的「时间窗吞 click」矫枉过正</strong>：为了治滑动后惯性残留 click 误触按钮，早期代码加了一个「滚动后 250ms / 500ms 内吞掉所有 click」的时间窗。结果副作用更大——用户滑完列表手很快紧接着点按钮，<strong>每次第一下都在时间窗里被当成残留 click 吞掉了</strong>。",
                    ])
                    + H4("二、五步修法与 wireKitScroll 协调器真实实现")
                    + OL([
                        "<strong>容器 CSS 保持 touch-action:none + overflow-y:auto + overscroll-behavior:contain</strong>：页面滚动到顶/到底不会链式带动外层面板；鼠标滚轮和桌面鼠标按住拖不受影响（鼠标路径不走这套触摸手势拦截）。",
                        "<strong>在 document capture 阶段挂统一协调器 <code>wireKitScroll()</code></strong>（用捕获参数 <code>true</code>，保证在按钮、滑条自己的业务 handler 运行之前先拦截判断）。状态对象 <code>g</code> 的 <code>g.mode</code> 有三种：<code>'pending'</code>（刚按下还没定方向）、<code>'scroll'</code>（锁定为翻页滚动）、<code>'control'</code>（让位给滑条/控件自己处理）。"
                        "按下瞬间记录起点 <code>(sx, sy)</code>、上次点 <code>(lx, ly)</code> 和时间戳 <code>ts</code>，并读一次<strong>外壳 iframe 的 CSS 旋转角度 <code>shellRotDeg()</code></strong>——因为外壳手动旋转 90° 时，手指在屏幕上「往右滑」在模块内部坐标系里可能是「往下滚」，代码用 <code>toLocalDelta(dx, dy, rot)</code> 把屏幕位移矩阵换算回模块内部坐标（dx·cosθ + dy·sinθ, −dx·sinθ + dy·cosθ）再判断方向！",
                        "<strong>8px 点按容差 + 右栏方向锁</strong>：位移 <code>Math.hypot(dx, dy) &lt; 8</code> 时仍在点按抖动容差内，原样放行不动任何东西（跟长按容差一致）。超过 8px 时：左栏没有横向滑条手势，任意方向超阈值都进入 <code>scroll</code>；右栏只有 <code>|loc.y| >= |loc.x|</code>（纵向占优）才进 <code>scroll</code>，横向占优直接转 <code>control</code> 把 <code>g</code> 置 null 交还给滑条。",
                        "<strong>进入 scroll 时只做 <code>e.stopPropagation()</code>，绝不对 pointermove 调 preventDefault()</strong>：<code>touch-action:none</code> 已经在源头禁掉了原生滚动，capture 阶段 <code>stopPropagation()</code> 挡住业务层的按钮/滑条回调就够了，不需要惊动 Chromium 的「手势已消费」标记。随后跟手执行 <code>g.scEl.scrollTop -= cur.y</code>（注意是减，手指往上推 cur.y 为负，scrollTop 增大往下翻——内容跟着手指走），<code>updateFades()</code> 更新底部渐隐遮罩。同时取消工具图标的长按气泡计时器（<code>btn._clearLp()</code>）并收起已弹气泡、若起手压在滑条上则调 <code>inst.activeSliderAbort()</code> 让滑条干净退出未决状态、清掉按钮残留的 <code>.tap</code> 高亮。",
                        "<strong>滚动残余 click 用「手势状态窗」拦截，不用固定毫秒时间窗</strong>：只有「一次真正滚动过的手势 <code>pointerup</code> 结束 → 下一次任意手指 <code>pointerdown</code> 按下之前」这段窗口里，document capture 上的 <code>onSwallowClick</code> 才拦截并销毁本次手势残余的合成 click（拦截一次立即自毁 <code>disarmClickGuard()</code>）。"
                        "而 <code>onDown</code> 的<strong>第一行代码就是 <code>if (swallowClick) disarmClickGuard()</code></strong>——只要用户再次按下了手指，立刻撤掉拦截器，这次全新的点击意图 100% 放行！另配一个 1000ms 纯兜底定时器防监听器泄漏，正常流程根本走不到它。",
                    ])
                    + H4("三、30ms 原生 click 兜底：精确时序（为什么既不会丢也不会点两次）")
                    + P("还有最后一类漏网情况：有些原地轻点确实因为浏览器手势状态异常没合成出原生 <code>click</code>。完全不管它会偶发丢点，无脑补一个 <code>click()</code> 又怕原生 click 也来了导致触发两次——像切换开关、单选钮、切页按钮被点两下等于<strong>没变</strong>，比没反应还气人。解法是用 30ms 时间差做「二选一」：")
                    + CODE("""触发条件：g.mode != 'scroll'（原地轻点没进入滚动），且 e.type === 'pointerup'，
         按住时长 < 360ms，tapTarget 仍在 DOM 里，且能找到按钮类祖先：
         clickEl = tapTarget.closest('.tk-tl, .tk-ck, .tk-bt, .tk-cb, .tk-rp')

t = 0ms 时：
  1. 设共享标志 done = false
  2. 在 document 上挂一次性捕获监听器 onNativeClick（监听真实原生 click）：
       一旦原生 click 到达且 done == false → 立刻把 done 置 true 并移除自己（绝不阻止这次原生 click 的业务执行）
  3. 启动 30ms setTimeout 定时器：
       ├─ 若 done == true（说明 t ≤ 30ms 内浏览器已经派发了原生 click，按钮已经执行过一次了）
       │     → 直接 return，什么都不做！绝不点第二次！
       └─ 若 done == false（30ms 都过去了原生 click 还没影，确认浏览器吞掉了 click）
             → 把 done 置 true、移除 onNativeClick，然后手动执行一次 clickEl.click() 补上激活""")
                    + P("对比一下两种做法你就明白为什么这个 30ms 方案好：旧做法是「<code>pointerup</code> 里无脑 setTimeout 或直接补 click」，原生 click 一到就触发两次；"
                        "30ms 方案是<strong>原生到了就只算原生那一次，原生没到我们才补那一次</strong>，两条路径汇合到同一个按钮的原生 click handler，业务代码完全不用改。")
                    + P("滑条本身的配套方向锁（在 <code>buildSlider</code> 的 <code>track</code> 事件里）跟协调器配合：轨道 <code>pointerdown</code> <strong>只记起点、设 capture，不立即跳值也不加锁</strong>——这样手指落在滑条上竖滑翻页时数值纹丝不动；"
                        "在未决（<code>!sDecided</code>）状态若出现 <code>|dy| &gt; 9 且 |dy| &gt; |dx|*1.2</code> 的明显竖滑，就调 <code>abortSlider()</code> 交给列表滚动（<strong>abort 只释放捕获与状态，不把服务器回写值刷进 local</strong>，否则屏幕上数字会闪一下）；"
                        "横向移动 <code>|dx| &gt;= 4</code> 确认横向意图后才 <code>sDecided = true</code> 进入调值（此时才在滑条 move 里 <code>preventDefault</code> 防横向页面拖拽），纯轻点在 <code>pointerup</code> 抬手时才 <code>applyAtClientX(endX, true)</code> 跳值。视觉上下边缘加了 <code>.tk-sfade</code> 渐隐遮罩提示「下面还有内容」。"
                        "真机 CDP 验收时 22 项断言全 PASS，测试改的 17 项工具参数全部恢复原值，布局文件哈希未变。")
                    + H4("四、#145 切工具串页/叠加修复：reconcileRows 与状态同步契约（2026-12-24）")
                    + P("就在 #78 修好滑动没几天，用户在真机上发现了另一个问题：在工具箱里来回切工具，右栏会多出一些不属于当前工具的控件（例如渐变工具下面多出「位置/旋转/缩放/斜切」单选胶囊），或者别的工具的选项串到了这一页。"
                        "后端可见性守卫、行签名去重那部分已在 <a href=\"#d-be-toolkit\">后端工具箱一节</a>讲透（且要等 Krita 下次自然重启才加载）；这一节专门把<strong>纯前端修复</strong>讲清楚——因为前端靠 <code>state.ui</code> 热刷新当场就生效了，跟正在跑的后端老代码配合也绝不会串。")
                    + P("前端 <code>toolkit.js</code> 现在的状态维护契约是这样的（直接对着现行代码写，以后改这里别再退回旧逻辑）：")
                    + UL([
                        "<strong><code>currentActiveId(snap)</code> 是纯函数</strong>：只在 <code>pendingTool</code> 存在且未超 900ms 锁时返回 <code>inst.pendingTool</code>，否则返回 <code>snap.activeTool</code>——绝不在读取函数里顺手清空 <code>inst.pendingTool</code>。清理 <code>pendingTool</code> 统一只在 <code>applySnapshot</code> 开头做，且条件是「后端 <code>snap.activeTool</code> 已等于目标工具」或「900ms 超时到期」。",
                        "<strong>切工具过渡只放占位，不显示旧工具可点行</strong>：<code>selectTool(tid)</code> 设置 <code>pendingTool</code> 并乐观更新标题和高亮后，立即调 <code>showWaitingOptions(tid, ...)</code>，把右栏换成一句 <code>.tk-empty</code>「正在切换到「XXX」…」。"
                        "在 <code>applySnapshot</code> 里只要 <code>inst.pendingTool</code> 还没被后端确认（<code>snap.activeTool !== inst.pendingTool</code>），就算 12Hz 推来旧工具的状态或 <code>pullOnce</code> 拉回来的还是旧工具快照，右栏也保持占位不动，绝不把旧工具参数画在新工具标题下面。",
                        "<strong>用 <code>inst.renderedTool</code> 追踪「右栏真实渲染的是哪个后端工具」</strong>：当后端确认的 <code>snap.activeTool</code> 跟 <code>inst.renderedTool</code> 不同（或刚从 <code>'__waiting__...'</code> 占位出来）时，执行真正的一次性切工具重置：<code>resetRightState()</code> 清掉 <code>locks</code>、<code>local</code>、<code>lockTimers</code>、<code>numTimers</code>、<code>pendingNum</code> 并中止未决滑条，<code>rbody.scrollTop = 0</code>，然后调用 <strong><code>reconcileRows(snap.options || [], true)</code></strong>——<code>true</code> 这个参数名副其实地<strong>强制清空旧映射与容器、整棵 DOM 重新挂载</strong>，不跨工具复用任何旧节点（彻底免疫 Qt 指针地址被新工具复用的问题）。",
                        "<strong>同一工具刷新走 <code>reconcileRows(snap.options || [], false)</code></strong>：第二参数 false 表示只增量协调、不整棵重建，手指正放在滑条上浏览时 12Hz 心跳不会拆 DOM 闪屏、不会抢焦点。",
                        "<strong><code>reconcileRows</code> 内部怎么保证「永不残留孤儿节点」</strong>：① 每个条目的 <code>key</code> 由 <code>baseKey + '@' + schema</code> 组成（<code>rowSchema</code> 还补上了 <code>radios</code> 子项 label），模板/标签变化时自动分配新 key，即使后端还是旧版发撞车的 <code>radios:None</code> 行 id 也互不干扰；"
                        "② 先生成目标节点列表 <code>wanted</code> 与新映射 <code>nextMap</code>（同 key 复用、不同 schema 新建）；③ <strong>清理时遍历 <code>rbody</code> 全部现存子节点，按「节点引用是否在 wanted 中」判断去留</strong>——不在的一律 <code>removeChild</code>（历史遗留孤儿也能一并清掉），再把 wanted 按顺序 <code>insertBefore</code> 摆好；"
                        "④ 同结构快速原位路径在 return 前，先验证 <code>rbody.childNodes.length === list.length</code> 且<strong>每个下标的 DOM 节点 === inst.rowNodes[key]</strong>，只要多出一个野节点就落回全量清理——所以哪怕外部往 <code>rbody</code> 里塞了脏节点，下一帧 12Hz 也会自动清干净。",
                        "<strong>updateValuesOnly 不再按下标硬套</strong>：以前锁到期回调（700ms 定时器）和 <code>repaintLocal()</code> 调用的 <code>updateValuesOnly(snap)</code> 是循环 <code>updateNodeInPlace(rbody.childNodes[i], snap.options[i])</code>——一旦右栏因为孤儿节点比预期多了一行，后面所有下标全部错位，把第 5 个参数的数值/文字刷到第 3 行控件上（这就是「工具选项转移到毫不相干页面上」观感的一半来源）。现在 <code>updateValuesOnly</code> 直接委托 <code>reconcileRows(snap.options, false)</code> 按稳定 key 对号入座。",
                        "<strong>切换/重建后收尾</strong>：除占位等待分支外，每次应用新工具选项后照常 <code>requestIcons(collectOptionIcons(...))</code> 批量拉原生图标并 <code>hydrateIconsIn(root)</code> 填图；<code>rebuild()</code>（设置面板改 opts 触发）会把 <code>lastStructSig</code> 清空再重跑当前快照，同样走上述无泄漏协调，不会叠行。",
                    ])
                    + P("这套前端逻辑不依赖后端是否已经重启加载新版 <code>backends.py</code>——哪怕后端还发着旧的重名 <code>o.id</code>，前端自己也能把每一个模块的选项分得清清楚楚。真机验收时我们没动用户一根画布线，"
                        "用的是纯本地 Chrome 挂载真实 <code>toolkit.js</code> 跑 80 轮随机切工具与孤儿注入压力测试，12 项全 PASS 后才同步安装目录热刷新。")
                    + H4("五、#146 工具箱本体自适应：左栏像素列宽与右栏瘦滑条（构建 20261224-146）")
                    + P("在真机竖屏 4×4 截图里，除了托盘臃肿，工具箱左栏本身也挤：旧版 CSS 写死 <code>.tk { grid-template-columns: 1fr 3fr }</code>（左栏固定 25%），360px 宽的手机上 4×4 模块宽仅约 310px，左栏只有约 78px；而 <code>applyOptsClasses()</code> 算格子边长时用 <code>cellPx = Math.max(22, ...)</code> 保底 22px，"
                        "3 列格子加上缝隙和内边距需要 <code>3×22 + 2×2 + 6 = 76px</code> 起步，稍微窄一点就溢出左栏，图标看着东倒西歪。")
                    + UL([
                        "<strong>用像素反推左栏宽，断掉比例死循环</strong>：新 <code>applyOptsClasses()</code> 先读模块总宽 <code>W = root.clientWidth</code>，决定实际列数 <code>effCols</code>（用户没手动 <code>layoutTouched</code> 且 <code>W &lt; 230</code> 时默认自动降到 2 列，否则用 <code>o.cols</code>），再按 CSS 实际的 <code>gap: 2px; padding: 3px</code> 精确算出左栏像素宽 <code>leftPx = effCols × cellPx + (effCols−1)×2 + 6</code>，直接内联写 <code>root.style.gridTemplateColumns = leftPx + 'px minmax(0, 1fr)'</code>。"
                        "默认 3 列时 <code>cellPx=30</code>（<code>leftPx=100px</code>），2 列时 <code>cellPx=28</code>（<code>64px</code>），1 列纯图标 <code>cellPx=32</code>（<code>38px</code>），「图标+名称」单列模式则取 <code>clamp(round(W×0.36), 92, 134)px</code>。同时把底部渐隐层 <code>.tk-sfade.l / .r</code> 的宽度和 left 也改成跟随 <code>leftPx</code>（不再写死 25%）。因为只改内联样式和 CSS 变量 <code>--tk-cols / --tk-cell / --tk-icsz</code>，<strong>不动左栏 DOM 也不重置 <code>lastToolStruct</code></strong>，不会触发 ResizeObserver 重建循环。",
                        "<strong>手机规格档位分四态扩充</strong>：<code>toolkit.js</code> 把原来的 <code>PHONE_SIZES</code> 拆成 <code>PHONE_P_SIZES = [[4,4],[3,4],[4,3],[3,3]]</code> 与 <code>PHONE_L_SIZES = [[4,4],[4,3],[5,3],[6,3]]</code>（挂在 <code>KB.toolkitSizes.phoneP / phoneL</code> 并保留 <code>.phone</code> 兼容键），<code>modules.js</code> 的 <code>DERIVED.toolkit.sizesFor</code> 按 <code>board.mode</code> 取对应数组。由于规格只在前端 <code>sizesFor</code> 生效，<strong>不重启 Krita 加载新版 <code>server.py</code> 也能立刻用上新档位</strong>（<code>server.py</code> 注册表里的 <code>sizes</code> 同步更新只是给清单兜底）。",
                        "<strong>设置面板补齐「1 列图标」</strong>：<code>toolkitPanel</code> 的「左栏工具箱排布」从 3 个按钮扩为 4 个（3 列纯图标 / 2 列纯图标 / 1 列图标 / 图标+名称），把之前藏起来的 <code>cols=1, labels=false</code>（约 38px 窄图标轨）开放给用户；<code>preview.js</code> 的 <code>drawToolkit</code> 也修掉了默认参数 <code>opts={}</code> 时把预览画成单列文字列表的偏差，改为默认画 3 列图标网格并按比例画左栏宽。",
                        "<strong>右栏滑条瘦身不减触控</strong>：CSS 把 <code>.tk-sl-tr</code> 的 <code>::before</code> 轨道和 <code>.tk-sl-fl</code> 填充高度从 20px 减到 <strong>12px</strong>（top 5px 居中），触控容器 <code>.tk-sl-tr</code> 高度保持 22px、平头手柄 <code>.tk-sl-th</code> 保持 20px 高垂直居中（top 1px）；<code>.tk-rbody</code>、<code>.tk-row</code>（margin 3px）、<code>.tk-ck</code>（min-height 25px）、<code>.tk-cb</code>（min-height 27px）与 header 同步收紧。<code>.tk.compact</code> 在此基础上再降一档。",
                        "<strong>CDP 隔离实测数字（20261224-146 那轮）</strong>：在 <code>127.0.0.1:8896</code> 独立回环 mock <code>devserver</code>（重定向临时 HOME，绝不用 8765、绝不碰真机布局）上用无头 Chrome 跑四态测试：800×360 横屏 11 张卡一排全见、选规格后<strong>零自动放置</strong>、点越界格 (7,0) 拒绝保持待放置、点指定格 (4,0) 精确落在 (4,0)、640 窄屏卡片上横滑滚动列表不误放、长按拖拽落 (4,0)、左栏按钮<strong>逐对两两碰撞检测 overlap=0 且 scrollWidth ≤ clientWidth</strong>、笔刷滑条轨道实测 12px 且 4×4 内一屏 ≥4 行完整滑条——<strong>27/27 全部 PASS、0 控制台报错</strong>，前后比对用户真实 <code>~/.kriboard/layout.json</code> 的 SHA256 分毫未变。",
                        "<strong>参考点 3×3 九宫格修复（构建 20261225-150）</strong>：真机只读 <code>state.get</code> 实测发现「选择形状工具」9 个参考点按钮的 <code>tip</code> 全为空串、<code>obj</code> 不在旧名单里，恒成立特征只有 <code>anchor=True &amp;&amp; checkable=True &amp;&amp; exclusive=True</code>，且中心按钮 <code>icon=false</code>。旧后端漏收后把它们拆成 3 行（每行各带一个互斥 <code>btns</code> seg + 一个复选框），并统一打标签「参照点变形」，前端对无图标按钮回退渲染两行文字块撑歪中间行，且 3 个 seg 各自互斥导致前端本地互斥只能清同行。",
                        "<strong>双端修复（前端热刷新立即生效，后端下次重启彻底产出干净结构）</strong>：后端把 checkable 且 exclusive 的锚点按钮收进单个 seg（anchorGrid:true, exclusive:true, cols:3），按 y 聚 3 行再按 x 排，附 ancPos:0..8，复选框行排在后面。前端 buildBtns 对 anchorGrid 分流到 buildAnchorGrid：40×40px 方格 3×3 网格 + 自绘点位 SVG（圆点 currentColor，绝不渲染文字），构建末尾先调一次 rec.paint() 初始化高亮与「当前：xx」；点击跨整个 3×3 做 lockUid 互斥后发 sendSet(uid, 'btn', {checked:true})。",
                        "<strong>旧后端热刷新即时兼容</strong>：reconcileRows 入口第一行先跑 normalizeAnchorOptions(options)——识别连续含 isLegacyAncBtnSeg（btns 2~3 项、每项 checkable 且 exclusive 且标签为参照点变形）的行，把按钮拼成单个 anchorGrid seg，复选框抽成独立行排在方阵后面，行 id 由首尾 uid 生成保证 12Hz 原位复用；rowSchema 的 btns 加 anchorGrid 标记。",
                        "<strong>换色板浮层滑不动的 CSS 坑</strong>：全局 .mod,.mod *{touch-action:none} 把 .fv-pallist 里的 .fv-pal-opt 按钮也设成 none；浏览器触摸滚动取命中按钮与滚动容器之间 touch-action 的交集，按钮 none 即禁掉原生滚动。修复：对弹层及内部所有子元素（带 .mod 前缀提权）统一 touch-action:pan-y !important 并加 overscroll-behavior:contain。",
                        "<strong>长按弹色板菜单被抬手 click 误关/误选的坑</strong>：菜单弹出位置盖住色带，长按 0.45s 菜单出现后手指抬起时的合成 click 落到菜单行按钮上直接选中并关掉菜单。三重防护：strip pointerdown 调 setPointerCapture 让 click 回 strip 被 stripHoldFired 吞掉；记录 palOpenedAt；菜单项 click 与 onDocDown 在打开后 260ms 内忽略。",
                        "<strong>左栏工具范围支持多选（构建 20261224-148）</strong>：<code>opts.groupFilter</code> 允许三种形态：字符串 <code>'all'</code>（不限分组，默认）、<strong>历史兼容的单组名字符串</strong>（如 <code>'基础工具'</code>，旧版单选存档直接读不用迁移）、以及<strong>多选组名数组</strong>（如 <code>['基础工具','形状工具']</code>）。顶层纯函数 <code>normGroupFilter(gf)</code> 统一归一（<code>null</code> 表示全部、非空数组表示过滤集合，空数组也归 null），挂在 <code>KB.toolkitNormFilter</code>；<code>sortGroupNames</code> 按 <code>GROUPS</code> 规范顺序排序，保证用户先点哪组后点哪组都写出稳定顺序。",
                        "<strong>renderTools 过滤与 DOM 结构签名</strong>：把 <code>gfList</code> 转查表 <code>gfMap</code> 判断 <code>raw[i].group</code>；分组标题开关放宽为 <code>groupHdrOn = o.groupLabels === true</code>（子集也能按用户开关显示组名，未开组名时跨组仍有 <code>.tk-gsep</code> 分隔线）。<strong>关键坑</strong>：<code>struct</code>（<code>lastToolStruct</code> 比较键）里拼的必须是排序后 <code>gfList.join('\u0001')</code> 生成的稳定字符串 <code>gfKey</code>——如果漏掉多选集合或顺序不稳定，切换分组后 <code>struct</code> 没变，左栏 DOM 就不会重建。",
                        "<strong>多选交互闭环（toolkitPanel）</strong>：总开关 <code>.master-chip</code> 写 <code>'all'</code>；分组胶囊在 <code>.fgrid</code>（3 列网格，6 组 3×2，每组带 <code>.fck</code> 勾选框 + 短名 + 实时统计的组内工具数 <code>.fg-n</code>）里点选：全部模式下点某组先单选该组（<code>[g]</code>），已有数组时点未选组累加、点已选组移除，<strong>移除到空自动回 <code>'all'</code></strong>，手动勾满全部 6 组也等价归一为 <code>'all'</code>。面板顶部 <code>.tkp-count</code> 实时显示「全部 · 共 N 个工具」或「已选 N 组 · M 个工具」。每次改动走 <code>saveAndApply()</code>：刷新面板状态 + <code>board.save()</code> 持久化 + 调模块 <code>m.mod.rebuild()</code> 立即生效 + <code>paintPv()</code> 重画预览，纯前端改动不需要重启 Krita。",
                    ])
                ),
            },
            {
                "id": "d-fe-sync",
                "title": "参数同步与防闪烁：出站实时、入站 700ms 锁",
                "kw": ["700ms", "SYNC_DELAY", "locks", "入站锁", "出站实时", "Throttle", "吸色", "sample_screen_color_real_canvas", "locks.color=0"],
                "body": (
                    P("如果你用过一些半吊子的远程控制面板，一定体验过这种绝望：手指拖着滑条明明已经很用力往右推了，屏幕上那个数字却跟喝醉了似的往左跳一下、再往右跳一下。"
                        "这不是触摸不灵，而是<strong>「本机手指位置」和「电脑慢半拍回传过来的旧数值」在打架</strong>。Kriboard 用「出站实时 + 入站锁」这套规矩根治了它，而这套规矩的方向还曾经被写反过一次。")
                    + CO("why", "演进史：「电脑端一直在同步，锁的是 Kriboard 这一侧接收」——用户亲自纠正的产品逻辑",
                         P("开发中途，AI（豆包）一度把「防闪烁」理解成了「等用户松手再一次性把值发给电脑」。代码改完自己跑了一下模拟觉得挺稳，拿给用户看，用户当场就发现不对："
                           "拖笔刷大小时电脑上的预览笔圈和笔触死活不变，非得手指抬起来电脑才「啪」地跳个大小——画画的人抬手前必须看到笔刷多大，这完全反画画直觉。")
                         + P("用户当时的原话精神是：<strong>「电脑端一直在同步（实时画出来），对于 Kriboard 才是接收在松手之后（接收才锁）」</strong>。"
                             "意思是：你的手指在手机上调参数，<strong>发往电脑的方向（出站）一刻都不能断、必须实时跟着手走</strong>，这样电脑画布实时变化；"
                             "会捣乱的只是<strong>电脑传回来的方向（入站）</strong>——因为电脑 12Hz 广播回来的状态包可能是 100ms 前你手指还在半路时的旧值，如果不过滤，它就会把你正在拖的本地滑条往回拽。"
                             "最终定稿就是下面这个「锁只锁入站，永不锁出站」模型。"))
                    + H4("1. 核心参数与锁对象")
                    + UL([
                        "<strong>常量 <code>SYNC_DELAY = 700</code>（700ms）</strong>：从「松手（或点选落定）那一刻」起算，再过多 700ms 才重新接收该项参数的服务器入站回包。为什么是松手后 700ms 而不是松手立刻解锁？因为松手时最后一包刚发出去，电脑执行 + 下一拍 12Hz 回包还在路上（延迟 20~80ms 很正常，网络差或画布卡时更久），立刻解锁会让「松手前最后几帧在途旧包」照样把数值拽跳一下。等 700ms，足够让所有在途旧包彻底死透，而 0.7 秒对使用者来说几乎无感。",
                        "<strong>五合一锁对象 <code>locks = { size: 0, opacity: 0, color: 0, preset: 0 }</code></strong>：四个 key 分别存「该项入站锁的到期时间戳（毫秒）」。当前时间 <code>Date.now()</code> 小于 <code>locks[kind]</code> 就处于锁定中，入站 <code>state</code> 里的对应值不覆盖本机显示；到期（或值小于当前时间）则自然恢复接收。",
                        "<strong>工具箱右栏是逐控件 uid 粒度的锁</strong>：因为工具选项有几十个控件，你只拖「大小」滑条时，旁边的「不透明度」如果恰好是用户在电脑上改的，应该照常同步——所以 <code>toolkit.js</code> 用的是 <code>inst.locks[uid] = Date.now() + LOCK_MS</code>（<code>LOCK_MS = 700</code>），"
                        "配 <code>inst.local[uid]</code> 存本地乐观值（value / checked / cur / color / text / sel），渲染时统一过 <code>eff(uid, field, serverVal)</code>：锁内优先读 <code>local[uid]</code> 覆盖层，锁外读 <code>serverVal</code>。每个 uid 配一个 <code>lockTimers[uid]</code>（<code>LOCK_MS + 60</code>ms 后触发）到点清掉锁和本地暂存并刷新显示。",
                    ])
                    + H4("2. 出站（手机 → 电脑）：实时节流发送，松手 flush 尾包")
                    + P("出站路径从手指按下那一刻就是通的，用 <code>KB.Throttle</code> 节流器发送：")
                    + UL([
                        "五合一大小/颜色等连续量通过 <code>sizeSender</code> 等 <code>KB.Throttle(20)</code>（20ms 级节流，每秒约 50 次上限）源源不断发给电脑，积压时只留最新值丢掉中间过期值；",
                        "工具箱右栏数值滑条 <code>sendNumThrottled</code> 以约 <strong>26ms</strong> 间隔下发（每秒约 38 次）：距上次发送已超过 26ms 立即发；不到 26ms 则把最新值记在 <code>inst.pendingNum[uid]</code> 并挂一个 <code>26 - (now - last)</code>ms 的补发定时器（同一 uid 已有定时器就不重复挂）。",
                        "<strong>松手时 <code>flush</code> 补尾包</strong>：节流器意味着最后一次 move 的值可能还压在待发送队列里没发出去——松手时必须立即把最新值 flush 发出去，保证电脑最终停在你手指松开的位置，而不是倒数第二帧的位置。",
                    ])
                    + H4("3. 五合一左轨 S/O 滑条的「点按 vs 拖动」锁细节")
                    + P("左轨 S/O 滑条跟页面切换绑在一起（按 S 轨切到大小页、按 O 轨切到不透明度页），所以这里最容易把「切页」和「调值」搞混。它的规矩非常细：")
                    + UL([
                        "<strong>位移 &lt; 4px 算纯点按</strong>：只把下方详细页切到对应页（S → <code>size</code>，O → <code>opacity</code>），<strong>绝不修改当前数值</strong>！你想切到大小页看看九宫格预设，不想把笔刷从 2.0 一下跳到手指碰到的 45。",
                        "<strong>纯点按恢复原来的 lock 状态，不误上 700ms 锁</strong>：因为没改任何值，没必要锁入站；而且如果之前已经有别的锁计时，也不能因为一个纯切页把旧计时状态搞乱。",
                        "<strong>位移 ≥ 4px 算拖动调值</strong>：按<strong>相对位移比例</strong> <code>startT + dy / trackH</code> 计算新值（注意是拿手指起点的轨道位置 <code>startT</code> 加上手指相对位移比例，不是 <code>dy_from_track_top / trackH</code> 绝对位置映射）——"
                        "这样哪怕你手指按在轨道偏下方的位置开始往上推，数值也是从你当前笔刷大小平滑开始变，绝不会在按下去瞬间猛跳到轨道下半部对应的数值。",
                        "<strong>拖动过数值后松手</strong>：依次执行 <code>flush</code> 发尾包 → <code>locks[kind] = Date.now() + 700</code> 上 700ms 入站锁 → <code>buzz(8)</code> 轻震 8ms + 播音效收尾反馈。",
                    ])
                    + H4("4. 联动特例：兄弟取色同步与长按颜色球吸色清锁")
                    + P("<strong>兄弟取色模块本机先变</strong>：屏幕上同时有独立取色器和五合一（或色轮和量化条）时，你在其中一个上调色，另一个不能等 12Hz 网络回包才变色——那会有肉眼可见的延迟。"
                        "所以本机的 <code>localColor</code> 立即驱动所有兄弟取色模块变色，同时给颜色入站加短暂的 0.7s 锁，挡住电脑在途旧色包防止互相拽。")
                    + P("<strong>长按颜色球吸色前必须 <code>locks.color = 0</code></strong>：这是真机踩出来的典型坑——用户刚在五合一里拖了一下颜色（<code>locks.color</code> 正处于 700ms 锁定期内），紧接着长按颜色球吸色，结果电脑吸回来的新颜色通过 <code>state</code> 推回手机时，<strong>被颜色入站锁当成「慢半拍的旧包」给挡掉了</strong>！用户看手机上颜色没变，以为吸色没成功。"
                        "所以现在 <code>startEyedropper()</code> 第一件事就是把颜色锁清零（<code>locks.color = 0</code>），确保吸色结果一到面板立刻显示。完整吸色链路参数如下：")
                    + T(["项目", "真实实现与选型理由"], [
                        ["触发动作 id", "发送 WS <code>action.trigger {id: 'sample_screen_color_real_canvas'}</code>（Krita 自带动作「拾取屏幕颜色（拾取画布实际颜色）」）。底层 <code>action_trigger</code> 就是 <code>Krita.instance().action(aid).trigger()</code>，<strong>纯前端 + 现有协议即可触发，不需要改 Python</strong>"],
                        ["为什么不用其它候选 action", "备选 <code>sample_screen_color</code> 是纯屏幕吸管；不选工具箱的拾色器工具（<code>KisToolColorSampler</code>，且不带前缀查 action 是 null）是因为它触发后会<strong>一直停在拾色器工具上</strong>，吸完不自动回原笔刷。"
                        "而 <code>sample_screen_color_real_canvas</code> 光标在画布上取画布真实像素色（不受显示器 ICC/缩放插值干扰）、在画布外取屏幕色，<strong>点选一次后自动回原笔刷</strong>，按 Esc 可取消"],
                        ["手势与反馈", "长按 500ms（位移 &gt; 12px 取消）蓄力，外圈画干净的 SVG 进度环 <code>.fv-ballring</code>（viewBox 0 0 100 100，r=48），<strong>不加外发光/闪光</strong>。走满执行 <code>locks.color = 0</code> → 发动作 → <code>buzz(18)</code> + 音效 + toast「吸色：在电脑画布或屏幕上点选颜色，Esc 取消」"],
                        ["点按切页防冲突", "颜色球点按在 <code>pointerup</code> 里自判 <code>wasFired === false</code> 才 <code>setPage('color')</code>，不绑 <code>click</code>——否则长按吸色结束松手补发的 click 会误把页面切走"],
                        ["防误触与清理", "触发前清颜色锁；编辑态下 <code>.editing .mod-five .fv</code> 已 <code>pointer-events:none</code>，事件内再兜一层 <code>if (ctx.editing) return</code>；<code>destroy()</code> 清理所有 timer 与 rAF"],
                        ["重要提醒（写给写测试的人）", "它触发的是<strong>电脑 Krita 的吸色状态</strong>，接下来要用鼠标在电脑屏幕/画布上点颜色（不是在手机屏幕上吸！）。MockBackend 的 <code>action_trigger</code> 是空函数不会真弹吸管；真机测试绝不能乱发吸色 <code>action.trigger</code>（会在用户屏幕上弹全屏吸管遮罩劫持下一次点击）"],
                    ])
                    + P("最后看一句官方提示词原文，可以作证这套同步哲学在工具箱里也是完全一致的——工具箱详细设置第 4 组「右栏选项行距」下方的提示写的就是：<strong>「参数实时下发电脑；Kriboard 本机在拖动/点选后锁定 0.7 秒再接收入站，调节全程不闪烁。」</strong> 一句话把「出站实时、入站锁 0.7s」说得明明白白。")
                ),
            },
            {
                "id": "d-fe-geo",
                "title": "取色几何、色彩模型公式与五合一参数系统",
                "kw": ["五合一", "椭圆网格", "rIn", "重心混色", "VHS_K", "HSY'", "normSize", "sizeStepFor", "DEF_SIZE_PRESETS", "slots", "fivePanel"],
                "body": (
                    P("这一节是前端几何与数值规则的「数学底稿 + 参数宪法」，写五合一（<code>five.js</code>）或者想改它的映射公式、预设精度、色带模式时，把这一节放在手边照着对，基本不会写错。")
                    + H4("0. 两条视觉与交互铁律（比公式还先记）")
                    + UL([
                        "<strong>平头窄手柄嵌在宽轨道里</strong>：五合一左轨 S/O、工具选项数值滑条、量化拾色器统一用 <code>ColorBars</code> 同款<strong>白色平头竖条窄手柄</strong>嵌在宽轨道里，靠轨道与手柄的宽窄差、上下渐变层次做出仪器推子质感——<strong>不用圆头滑球，也不用跨轨道的胶囊横块</strong>。",
                        "<strong>禁一切廉价闪光/外发光</strong>：点快捷笔刷、选中颜色球、长按蓄力环都不要加蓝色外发光、呼吸光或切换后闪白。高亮只用干净的描边、底色、柔光圈或进度环。",
                    ])
                    + H4("1. 五合一精确格数版图（单位全部是面板网格「格」，整块固定 4×4 不可改档）")
                    + T(["分区", "精确尺寸（宽 × 高）", "内部结构与功能"], [
                        ["左轨整体", "<code>0.5 × 4</code>", "常驻最左列，三段从上到下严丝合缝拼满 4 格高（0.5 + 1.75 + 1.75 = 4.0）。当前激活页对应的元素高亮（色彩页球亮、大小页 S 亮、不透明度页 O 亮）"],
                        ["左轨① 颜色球", "<code>0.5 × 0.5</code>", "严格半格乘半格！显示当前前景色；点按切到色彩页 <code>'color'</code>；长按 0.5s 触发电脑吸色。用户专门纠正过尺寸，不许画成圆胖大球挤占下面滑条高度"],
                        ["左轨② S 轨", "<code>0.5 × 1.75</code>", "整条 0.5 宽全部可触控。点按/按下切到 <code>'size'</code> 页；拖动映射调<strong>笔刷大小</strong>（对数刻度）。字母 <code>S</code> 下方显示当前值读数（如 <code>24</code> 或 <code>16.5</code>）"],
                        ["左轨③ O 轨", "<code>0.5 × 1.75</code>", "点按/按下切到 <code>'opacity'</code> 页；拖动调<strong>不透明度</strong>（0–100 整数，线性）。字母 <code>O</code> 下方显示百分比读数（如 <code>100%</code>）"],
                        ["右侧顶部常驻量化条", "<code>3.5 × 1</code>", "直接复用 <code>KB.ColorBars</code> 绘制。<strong>钉死在顶部</strong>，切下面三页都不消失、不重建，调大小/预设时也能直接拉 H/S/V 等通道"],
                        ["右下色彩页 <code>'color'</code>（默认页）", "<code>3.5 × 3</code> = 左 <code>3×3</code> + 右 <code>0.5×3</code>", "左边 <code>3×3</code> 是主取色器（三角/方块/宽幅/圆形，平铺在 <code>pick</code> 容器内）；右边 <code>0.5×3</code> 是<strong>色带</strong>：<strong>8 条横向色块竖排成「一列」</strong>（每条约 <code>0.5 × 0.375</code> 格），不是 8 根竖长条！色彩页底部在 <code>pick</code> 容器内有 <code>shapeBtn</code>（形状按钮，点开 <code>fv-shapemenu</code>）和 <code>modelBtn</code>（文字显示当前模型名如 HSV，点开 <code>fv-modelmenu</code>）"],
                        ["右下大小页 <code>'size'</code> / 不透明度页 <code>'opacity'</code>", "<code>3.5 × 3</code> = 左 <code>0.5×3</code> + 右 <code>3×3</code>", "<strong>没有标题横条</strong>（当前值看左轨 S/O 下方读数，或看右下九宫格里与当前值相等的高亮格）。左 <code>0.5×3</code> 控制列从上到下：<code>＋</code>(0.5×0.5) → <strong>4 个快捷笔刷位</strong>(各 0.5×0.5) → <code>－</code>(0.5×0.5)（0.5+2.0+0.5=3.0 格）；右 <code>3×3</code> 是九宫格预设（每格 1×1）"],
                    ])
                    + H4("2. 宽幅形状的底边避让")
                    + P("宽幅（<code>wide</code>）上方是一条横向色相条，下方是宽矩形 S/V 方块，左下角和右下角还要放「形状 / 模型」两个按钮。如果方块一路画到底部，按钮就会压在方块上，手指点按钮边缘会变成取色、点方块底部会点到按钮。")
                    + P("精确排版常数：横向色相条高度 <code>S * 0.115</code>（S 为可用边长像素），色相条与主方块间距 <code>S * 0.035</code>，主方块底部留出余量 <strong><code>bottomPad = S * 0.135</code></strong>——"
                        "主方块底边停在归一化高度 <strong><code>0.865</code></strong>（1 − 0.135 = 0.865）的位置，把底部 0.135 条带完整留给按钮，色相条 + 间距则占顶部 0.15，中间留给渐变主方块的比例最大且互不遮挡。")
                    + H4("3. 圆形取色：Procreate Disc 椭圆网格映射（正向 + 解析逆映射 4 条公式）")
                    + P("用户明确要求圆形模仿 <strong>Procreate 的圆盘（Disc）</strong>：圆盘必须<strong>完整覆盖整个 S×V 方块的色彩范围</strong>——S=100%、V=100% 的纯色要能取到，S=0、V=100 的纯白也要能取到，而且渐变过渡干净光滑。")
                    + T(["方案", "问题出在哪"], [
                        ["错误做法一：把正方形渐变直接裁成圆（或圆外 clamp 回方块）", "圆周一圈几乎全是高饱和色，正方形四个角（纯白、纯黑、纯色）被切在圆外根本取不到，旋钮还会飞到外接正方形四个角去"],
                        ["错误做法二：<code>max(|x|, |y|)</code> 分段径向缩放", "语义上角点能贴上圆边了，但分段函数在正方形的<strong>对角线（45° 方向）不可导</strong>——画出来的圆盘上有 4 条从圆心射向四角的折痕和明暗带，用户嫌「不干净」"],
                    ])
                    + P("定稿采用的是数学上光滑可微的<strong>椭圆网格映射（Elliptical Grid Mapping）</strong>。设方块内部归一化坐标 <code>u, v ∈ [-1, 1]</code>（<code>u</code> 对应横向 S、<code>v</code> 对应纵向 V），圆盘归一化坐标 <code>(x, y)</code>（单位圆半径 1）：")
                    + CODE("""// 正向：方块 (u, v) → 圆盘 (x, y)，用于在圆盘上生成渐变纹理（把每个圆盘点逆映射回 S/V 取色）
x = u * sqrt(1 - v*v / 2)
y = v * sqrt(1 - u*u / 2)

// 逆向（解析解）：手指圆盘坐标 (x, y) → 方块 (u, v)，拖动圆盘时求 S/V 用它
u = 0.5 * ( sqrt(2 + x*x - y*y + 2*sqrt(2)*x) - sqrt(2 + x*x - y*y - 2*sqrt(2)*x) )
v = 0.5 * ( sqrt(2 - x*x + y*y + 2*sqrt(2)*y) - sqrt(2 - x*x + y*y - 2*sqrt(2)*y) )""")
                    + UL([
                        "<strong>圆盘各点语义（直接背下来）</strong>：圆心是 <code>S=50%, V=50%</code>；盘边左上 45° 方向是纯白（<code>S=0, V=100</code>）；上中（正上方）是 <code>S=50%, V=100%</code>；盘边右上 45° 方向是当前色相纯色（<code>S=100%, V=100%</code>）；右中（正右方）是 <code>S=100%, V=50%</code>；正下方/左下到底部弧是黑色（<code>V=0</code>）。整体<strong>左右调饱和度 S（左灰白、右鲜艳），上下调明度 V（上亮、下暗）</strong>。",
                        "<strong>手指出圆边了怎么办</strong>：对方位的极径做<strong>径向归一化把坐标钳到单位圆边上</strong>（把 <code>(x, y)</code> 除以 <code>max(1, hypot(x, y))</code>），旋钮贴着圆盘边缘继续顺滑响应，不会飞出方框也不会突然失灵。",
                        "<strong>绘制细节</strong>：离屏纹理分辨率取 <code>min(384, max(96, 边长 * dpr))</code> 兼顾清晰度与重绘速度；背景 <code>alpha=0</code> 让卡片底色透出来；圆盘边缘画一圈细暗描边 + 内侧细高光，深浅壁纸下都看得清边界。",
                    ])
                    + H4("4. 三角取色：rIn 几何、重心混 RGB 反解与防飘针")
                    + P("三角形状（<code>triangle</code>）最容易画错两个地方：一是尺寸算小了（画出来又瘦又小跟桌面 Krita 差一截），二是底边附近拖两下<strong>色相自己慢慢飘走了</strong>。")
                    + CODE("""// 1) 几何尺寸（colorwheel.js）
rIn = (sub.kind === 'ring') ? (sub.R - sub.w) : Math.min(W, H) / 2   // 内切圆半径（色相环内半径）
// 等边三角形内接在该内圆中：重心与圆心重合 → 顶点在圆心正上方 rIn 处，底边在圆心下方 rIn/2 处
th = Math.min(rIn * 1.5, H - pad * 2)    // 总高 = rIn + rIn/2 = 1.5 * rIn
tw = th * 1.1547                         // 底宽 = th * (2/√3 ≈ 1.1547)；若超出 W-pad*2 则收窄 tw 并反算 th = tw/1.1547
ax = w / 2 - tw / 2                      // 包围盒左上角 x（水平居中）
ay = h / 2 - rIn                         // 包围盒左上角 y（圆心 h/2 上方 rIn 处）
// 扁模块兜底钳位：if (ay + th > h - pad) ay = h - pad - th; if (ay < pad) ay = pad""")
                    + P("<strong>当年的尺寸踩坑注释（源码原话记录）</strong>：以前三角是按「内接正方形再缩一圈」算边长的，画出来又瘦又小，比 Krita 原版小一大截。改成「顶点贴内圆顶、底边落在圆心下方 <code>rIn/2</code>」的标准内接等边三角后，色域面积才和 Krita 桌面原版一致（重心到顶点距离是到边距离的两倍，所以上 rIn、下 rIn/2）。")
                    + P("<strong>触点反解为什么先混 RGB 再反解 HSV，而不直接把横坐标当 S？</strong> 因为三角形的三个顶点对应的是<strong>纯色 (S100/V100)、白色 (S0/V100)、黑色 (V0)</strong>，"
                        "在底边附近颜色是白和黑的线性插值。代码先用 <code>_xyToUV</code> 把触点映射为权重 <code>uv</code>（三角行归一化：<code>x 行宽 wid = y</code>，<code>tu = (x - 0.5*(1-y)) / wid</code>，返回 <code>[clamp01(tu), clamp01(1-y)]</code>），然后在 <code>assignMain</code> 里按三顶点重心权重混出 RGB：")
                    + CODE("""// assignMain 三角分支（与源码一致的公式与注释逻辑）
var pure = hsv2rgb(self.h, 1, 1);       // 当前色相的纯色顶点 RGB
var wA = uv[1];                        // 纯色权重（越靠顶点 uv[1] 越接近 1）
var wC = uv[0] * (1 - uv[1]);          // 白色权重（越靠白角越大）
var wB = 1 - wA - wC;                  // 黑色权重（乘 0 所以 RGB 相加时省略）
var r  = wA * pure[0] + wC * 255;
var gg = wA * pure[1] + wC * 255;
var bb = wA * pure[2] + wC * 255;
var hsv = rgb2hsv(r, gg, bb);          // 混出真实三角面上的 RGB 后再反解回 HSV

// 防飘针关键：只有「色度足够 + 亮度够亮 +（足够纯 或 色相变化很小）」才允许更新色相 self.h！
if (chromaOf(hsv) >= CHROMA_MIN) {
    var dh = Math.abs(hueDiff(hsv[0], self.h));       // 与原色相角度差
    var bright = Math.max(r, gg, bb) >= 96;           // 亮度必须够亮（非暗部底边）
    if (bright && (chromaOf(hsv) >= 0.40 || dh <= 12)) {
        self.h = hsv[0];
        self._hTouchedAt = Date.now();
        self._planeDirty = true;
    }
}
self.s = clamp01(hsv[1]);              // S、V 每次都正常更新
self.v = clamp01(hsv[2]);""")
                    + CO("why", "为什么底边那里死也不许更新色相？——「那里 RGB 差 1 就是十几度」",
                         P("三角底边连接的是<strong>白角和黑角</strong>，中间那一段是各种深浅的灰色。灰色几乎是接近 <code>R≈G≈B</code> 的（色度 chroma 极低），"
                           "在低色度下反算 HSV 的 H 分量时，<code>max(r,g,b) - min(r,g,b)</code> 趋近于 0——此时 <code>R</code> 比 <code>G</code> 大 1 个整数色阶，反解出来的色相可能从 0° 直接蹦到 15°！"))
                    + P("源码注释写得特别形象：「暗部（三角靠底边）一律不拿反推的色相改针：那里 RGB 差 1 就是十几度，每挪一像素把针往反推值上拽一下，看起来就是针在慢慢飘。」"
                        "所以必须同时满足：① <code>chromaOf(hsv) &gt;= CHROMA_MIN</code>（色度下限门槛），② <code>Math.max(r,gg,bb) &gt;= 96</code>（不在暗部），③ 要么本身颜色很纯（<code>chromaOf &gt;= 0.40</code>）要么反推色相跟原色相相差不超过 12°（<code>dh &lt;= 12</code>，防止横向移动时跳变），才更新色相环上的针。"
                        "同样的「低色度不信反解色相」哲学也用在方块/宽幅的 <code>applyCh</code> 里：平面拖动传 <code>keepHue = true</code>，只在 <code>chromaOf(hsv) &gt;= 0.12</code> 时才更新色相——手指在平面里上下拖饱和度/明度时，色相绝不被反解噪声带跑。")
                    + H4("5. 四种色彩模型公式与「第三根条恒标 V」小彩蛋")
                    + P("五合一色彩模型顺序 <code>MODEL_ORDER = ['hsv', 'vhsv', 'hsl', 'hsy']</code>，显示名依次是 <code>HSV</code>、<code>v-HSV</code>、<code>HSL</code>、<code>HSY'</code>（注意 HSY 后面有个撇号！）。"
                        "内部真源状态永远是标准 HSV 三元组 <code>(h, s, v)</code>（<code>h, s, v ∈ [0,1]</code>），所以切形状、切模型都<strong>不会改变当前颜色本身</strong>，只是换观察坐标系。")
                    + T(["模型 id / 显示名", "精确换算规则（源码函数与常数）"], [
                        ["<code>hsv</code> / <code>HSV</code>", "标准 HSV，直接对应内部 <code>(h, s, v)</code>。横轴 S、纵轴 V"],
                        ["<code>vhsv</code> / <code>v-HSV</code>", "Krita 感知均匀变体（Valero v-HSV）。常量 <code>VHS_K = 1.8</code>：<code>hsvToModelCoords</code> 把饱和度映射为 <code>s_model = s^1.8</code>（源码内部字段名第二个是 <code>t</code> 装这个转换后 S 分量），反算 <code>s = s_model^(1/1.8)</code>。效果：低饱和区拉伸出更多行程，同一颜色旋钮更靠左，调灰调更细腻"],
                        ["<code>hsl</code> / <code>HSL</code>", "标准 HSL 转换 <code>rgb01ToHsl01</code> / <code>hsl2rgb01</code>。注意第三条分量是<strong>明度 L</strong> 不是 HSV 的 V：顶行白、中间 L=50% 纯色、底黑"],
                        ["<code>hsy</code> / <code>HSY'</code>", "带撇号的 Luma 版本 HSY'（与 Krita 同源）：① RGB 三通道先做 sRGB <strong>线性化</strong> <code>lin01(c) = c &lt;= 0.04045 ? c/12.92 : ((c + 0.055)/1.055)^2.4</code>；② 用 <strong>Rec.709 权重 <code>0.2126, 0.7152, 0.0722</code></strong> 加权求和得线性亮度 Y（<code>weightedFromRGB01</code>）；③ 对 Y 做 <code>Y^(1/2.2)</code> gamma 编码得到显示分量 <code>y'</code>。反向先把 <code>y'</code> 做 <code>y^2.2</code> 还原线性亮度，再过 <code>gamma01(c) = c &lt;= 0.0031308 ? c*12.92 : 1.055*c^(1/2.4) - 0.055</code> 转回 sRGB"],
                    ])
                    + UL([
                        "<strong>形状与模型的组合限制和记忆</strong>：<code>square</code>（方块）和 <code>wide</code>（宽幅）可选全部 4 种模型；<code>triangle</code>（三角）和 <code>circle</code>（圆形）<strong>固定用 HSV</strong>（模型按钮静态显示 <code>HSV</code> 不可选）。"
                        "记忆逻辑：当切到三角/圆形时，不覆盖 <code>opt.model</code> 里记住的上次非 HSV 模型，等切回方块/宽幅时自动恢复上次那个模型（跟默认/当前显示 HSV 不冲突）。",
                        "<strong>顶部常驻量化条第三根条恒标字母 V 的小细节</strong>：源码里顶部常驻量化拾色器（ColorBars）第三根通道条的字母标签<strong>始终写 <code>V</code></strong>——哪怕在 HSL 模型下它实际调的是 L，在 HSY' 下实际调的是 Y'，标签也沿用 V（这是刻意对齐参考 App 的样子，用户和二次开发者看到别以为标签写错了）。",
                    ])
                    + H4("6. 笔刷大小：对数刻度、20 为界小数规则与四档步进")
                    + CODE("""// 对数映射（DEF_SIZE_MIN = 1，DEF_SIZE_MAX = 2000，sizeMax 动态跟随后端最大笔刷）
sizeToT(val)   = Math.log(clamp(val, min, max)) / Math.log(max / Math.max(0.0001, min))   // min=1 时即 ln(v)/ln(max)
sizeFromT(t)   = clamp(Math.exp(t * Math.log(max / min)) * min, min, max)                  // min=1 时即 exp(t*ln(max))

// 精度规范 normSize（用户拍板的「20 为界」铁律，前端操控层规则）：
normSize(val) = (val < 20) ? (Math.round(val * 100) / 100)   // < 20：保留两位小数 round2（16.5、3.25 都行）
                           : Math.round(val)                 // >= 20：强制四舍五入取整！

// 预设标签格式化 fmtPresetSize：
//   < 10 的整数显示一位小数（2 → '2.0'、5 → '5.0'）；10 以上整数直接显示整数（10、1000）；
//   非整数照原值显示。

// ＋ / － 微调步进 sizeStepFor（按「当前值」所在区间取步长，跨档后下一次按新档算）：
//   当前值 < 5    → 步长 0.1     （例如 4.9 + 0.1 = 5.0；再按一下 5.0 进入 <20 档 → 5.5）
//   当前值 < 20   → 步长 0.5     （反向 5.0 − 0.5 = 4.5，再按 − 进入 <5 档 → 4.4）
//   当前值 < 100  → 步长 1
//   当前值 >= 100 → 步长 5
//   不透明度：固定步长 1（0–100 整数），到上下限按钮变淡禁用不越界；大小上限取 sizeMax（后端推来的 Krita 最大笔刷设置，默认 2000，会随设置和当前笔刷抬升）""")
                    + CO("why", "为什么后端存真小数（round(v,2)），前端却以 20 为界取整？",
                         P("因为这两个地方管的不是一回事："))
                    + UL([
                        "<strong>后端同步层管「保真」</strong>：电脑 Krita 上的笔刷大小可能就是 16.5。如果后端读回或写入时用 <code>int()</code> 截断，16.5 传到手机就变成 16——用户明确否定过这个丢精度的做法，所以后端快照和 <code>param.set</code> 一律保留 <code>round(val, 2)</code> 两位小数的真值，<code>View.setBrushSize</code> 接收真浮点。",
                        "<strong>前端操控层管「手感」</strong>：在 Kriboard 上用滑条/步进调节时，画细节的小笔刷（20 以下）差 0.1~0.5 很明显，所以允许 <code>round2</code> 两位小数精细控制；铺背景的大笔刷（20 及以上）调到 356.27 没有任何绘画意义、读数还晃眼睛，所以 <strong>20 及以上强制 <code>Math.round</code> 取整</strong>。用户拍板过：20 以下保留小数、20 以上强制取整，五合一、旋钮、滑块绑 <code>brush.size</code> 都遵循这一条。",
                    ])
                    + H4("7. 九宫格预设：默认值、为什么不含 0 与长按 2 秒覆盖")
                    + UL([
                        "<strong>默认大小预设</strong> <code>DEF_SIZE_PRESETS = [2, 5, 10, 20, 50, 100, 200, 500, 1000]</code>（存于模块 <code>opt.sizePresets</code>）；"
                        "<strong>默认不透明度预设</strong> <code>DEF_OP_PRESETS = [10, 20, 40, 50, 65, 75, 85, 95, 100]</code>（存于 <code>opt.opPresets</code>）。"
                        "不透明度默认列表<strong>故意不含 0</strong>——把不透明度一下按到 0，笔刷就完全画不出任何东西了，新手很容易以为「笔刷坏了 / 软件 bug」，所以最小预设从 10% 起（用户真想手动拖到 0 仍然可以用滑条拖到 0）。",
                        "加载时 <code>valid9</code> 校验是否为长度 9 的合法正数数组，损坏或不是 9 个就回退默认数组。",
                        "<strong>单击</strong>：把当前参数设为该格的值；当前参数数值等于某格时该格静态高亮（按数值相等判定，不看字符串格式，如 2 与 2.0 视为相等）。",
                        "<strong>长按 2 秒覆盖（<code>HOLD_MS = 2000</code>）</strong>：按住期间格子底部进度条 <code>.fv-lpbar</code> 从左往右走满 2 秒并亮外框；"
                        "只要手指位移 <strong>&gt; 8px</strong>、提前松手或收到 <code>pointercancel</code> 任一发生立即取消蓄力；满 2 秒把<strong>当前笔刷大小（round2 两位小数）或不透明度（Math.round 整数）写入该格</strong>，轻震 + toast「已覆盖：当前值 → 预设」，并设标志位让<strong>本次抬手不再触发单击取值</strong>（防止刚覆盖完又把值读一遍/高亮闪一下）。",
                        "<strong>首次切入提示</strong>：用户第一次切入大小页或不透明度页时弹一次 toast 原文：<code>单击预设取值 · 长按 2 秒把当前值覆盖进这一格</code>。",
                        CO("warn", "详细设置里没有九宫格数字手输框！别在文档里教用户去找",
                           P("很多人以为改预设数字要去 ⚙ 详细设置里敲数字——<code>fivePanel</code> 里<strong>根本没有</strong>九宫格数字输入框（这是定稿事实，用户手册也已明确写清）。"
                             "改预设的唯一正规姿势是：在模块上用滑条/＋－把笔刷调到目标值，然后长按那一格 2 秒存进去。想恢复默认 9 个数就照上面数组手动覆盖回 9 格。")),
                    ])
                    + H4("8. 快捷笔刷位（8 槽）与右侧色带（8 格）")
                    + UL([
                        "<strong>快捷笔刷位 8 个，存在 <code>opts.slots</code>（下标 0..7）</strong>——注意字段名是 <code>slots</code> 不是早期试样稿的 <code>quick</code>！"
                        "大小页左列 4 个位用 <code>slots[0..3]</code>；不透明度页左列 4 个位用 <code>slots[4..7]</code>（代码里 <code>offset = 4</code>）。大小页和不透明度页的 4 个笔刷位<strong>完全独立</strong>，可以大小页放勾线组、不透明度页放厚涂组（虽然页名叫大小/不透明度，里面槽位绑定的仍然是笔刷预设，方便两页各放一组常用笔）。",
                        "<strong>普通态点按</strong>：点<strong>已绑定</strong>的格子发 <code>preset.use {name: 预设名}</code> 切 Krita 笔刷预设，<strong>只切预设本身，没有笔后闪光、不外发光，也不额外强改大小</strong>（切过去笔刷用预设自带的大小）；点<strong>空位</strong>或<strong>长按 0.6 秒（600ms）</strong>打开选笔目录 <code>openSlotPicker</code>。",
                        "<strong>编辑态 tap() 拦截</strong>：五合一被选中后再点它时，基座调它的 <code>tap()</code>：若按下位置 <code>downSlot &gt;= 0</code>（手指按在某个快捷笔刷格上），调 <code>openSlotPicker(slot)</code> 打开选笔目录并<strong>返回 true</strong>（拦截成功，不再弹模块详细设置）；若 <code>downSlot &lt; 0</code>（按在边框/非槽位空白区），返回 false 让基座打开详细设置。",
                        "<strong>右侧色带 8 格由 <code>opt.palMode</code> 决定来源</strong>："
                        "<code>'hist'</code>（默认）读 <code>(state.pal.hist || []).slice(0, 8)</code> 原生历史色，标记 <code>ro: true</code>（只读）——点色<strong>只发 <code>pal.use</code> 换前景色</strong>，不提队首、不改顺序、不往历史塞颜色；"
                        "<code>'pal'</code> 显示指定普通色板的前 8 个颜色——点已有色块发 <code>pal.use</code> 用色；点空白格：支持 <code>pal.get</code> 时发 <code>pal.addto {pal: opt.pal, rgb}</code> 把当前前景色写进<strong>色带正在显示的这个色板</strong>（兼容模式退回 <code>pal.add</code>）。",
                        "<strong>色板来源三条路都能切（0.1.0 新，构建 20261225-150 加入；构建 20261225-150 修复列表滑动与长按抬手误选）</strong>：① 模块上<strong>长按右侧色带 0.45 秒</strong>（位移 &gt;10px 取消；松手用 <code>stripHoldFired</code> 标志吞掉随后的 click，不误吸一格色）弹出 <code>.fv-palmenu</code> 浮层（列出「历史色彩」+ <code>state.pal.list</code> 全部色板，带前 3 色预览点和 ✓，点完 <code>saveOpts()</code> 存布局）；② 左下 <code>···</code> 形状菜单底部的 <code>.fv-shape-palbtn</code>「色带色板：xxx ›」入口打开同一弹层；③ 详细设置 <code>fivePanel</code>「色带与色板」（<code>palettePanel</code> 传 <code>independent: true</code>）。三者最终都把 <code>opt.pal</code> 与 <code>opt.palMode</code> 存进模块自己的 <code>opts</code>。",
                        "<strong>独立色板不抢全局的实现（<code>palGetOK</code> 三态 + <code>palCache</code>）</strong>：<code>palGetOK</code> 初始 <code>null</code>。进入色板模式时调 <code>ctx.link.cmd('pal.get', {id: opt.pal}, 3000)</code>（带 <code>palFetching</code> 防重入、1.5s 最小间隔与 15s 失败退避；<code>applyState</code> 里每 2.5s 空闲补刷一次）——成功则置 <code>palGetOK = true</code>，把返回的 <code>{id, name, n, colors, ro}</code> 存进模块私有 <code>palCache</code> 画色带；若返回的 <code>res.id</code> 与请求不同（原色板已删除，后端回落到现有色板），把 <code>opt.pal</code> 自动修正到真实存在的 id。<strong>全程不发 <code>pal.sel</code>、不改 <code>state.pal.id</code></strong>，所以能和色板模块、Krita 原生色板各自独立显示不同色板。",
                        "<strong>后端尚未重启时的平滑回退</strong>：<code>pal.get</code> 只有后端加载新 <code>server.py</code>（重启 Krita）后才有；旧后端收到会回 <code>ack {ok:false, err:'未知指令 pal.get'}</code>。前端 <code>.catch</code> 在首次失败（<code>palGetOK === null</code>）时把 <code>palGetOK</code> 置为 <code>false</code>，退回旧逻辑（<code>stripList</code> 读全局 <code>state.pal.colors</code>、<code>applyState</code> 里用 <code>wantSent</code> 防循环地补发一次 <code>pal.sel</code>）。面板重载后 <code>palGetOK</code> 回到 <code>null</code> 自动重试新接口。详细设置里的预览缓存 <code>indepData</code> 同理带失败冷却，且 <code>pick</code> 在 independent 模式下不调 <code>pal.sel</code>；色块删除走 <code>pal.delto</code>，新建色板发 <code>pal.new {name, keepGlobal:true}</code> 后用 <code>pal.get</code> 的 <code>list</code> 找到新色板 id 并 <code>wanted(id)</code>。",

                    ])
                    + H4("9. fivePanel 详细设置面板 6 个区块（含源码提示原文）")
                    + P("打开五合一详细设置（<code>main.js</code> 的 <code>fivePanel(box, item)</code>，约 2928–3129 行），从上到下固定是这 6 块：")
                    + OL([
                        "<strong>① 取色器形状</strong>：4 张带 canvas 实时缩略预览的卡（用 <code>KB.paintFiveMini</code> 画），点选改 <code>opt.shape</code>（triangle / square / wide / circle）。",
                        "<strong>② 取色器模型</strong>：4 个胶囊 <code>HSV / v-HSV / HSL / HSY'</code>。当当前形状不是方块/宽幅时按钮加 <code>.off</code> 置灰不可点。提示原文：「方块和宽幅可选 HSV / v-HSV / HSL / HSY'；三角和圆形固定 HSV。量化条默认跟着取色器模型走。」",
                        "<strong>③ 量化拾色器</strong>：内部直接调用 <code>colorBarsPanel</code> 配置五合一的 <code>opt.quant</code>（顶部常驻 3.5×1 量化条的独立参数）。调用 <code>setQuantModel</code> 时会设 <code>link=false, auto=false</code>。提示原文：「独立设置时，量化条默认跟着取色器模型走；在下面点任意一个色彩模型就固定用它，点『跟随文档』再切回跟文档。」"
                        "也就是说顶部量化条默认联动五合一的模型，但你可以单独把它固定成 RGB 或 CMYK。",
                        "<strong>④ 色带与色板</strong>：调用 <code>palettePanel</code> 时传 <code>independent: true</code>、<code>curLabel: '右侧快捷色带色板'</code>、<code>capOf = 8</code>——预览与计数按目标色板独立读取（<code>pal.get</code> 结果缓存到 <code>indepData</code>），选中标签写「只改这一块五合一」，加删色走 <code>pal.addto / pal.delto</code>，新建色板带 <code>keepGlobal: true</code>，不再往全局发 <code>pal.sel</code>。",
                        "<strong>⑤ 快捷笔刷位</strong>：8 行卡片，标签分别是「大小页 · 第 N 格」「不透明度页 · 第 N 格」。每行显示笔刷缩略图（未绑显示 <code>✎</code> 或 <code>+</code>）、笔刷名或「未绑定」、已绑定时右侧显示 <code>×</code> 清空按钮；点整行打开选笔目录。提示原文：「点一格直接打开笔刷预设目录更换，点 × 清空。模块里：点已绑定的位直接切换笔刷，点空位或长按 0.6 秒会开同一个目录。」",
                        "<strong>⑥ 删除模块</strong>：末尾红色按钮，直接 <code>removeItem</code> 删模块并关面板（前面删除双入口一节解释过原因）。",
                    ])
                ),
            },
            {
                "id": "d-fe-sample-diff",
                "title": "试样稿 docs/wuheyi/ 到真机最终版的差异对照",
                "kw": ["wuheyi", "试样稿", "kriboard_wuheyi_v1", "quick", "opts.slots", "opt.page", "试样差异"],
                "body": (
                    P("在仓库的 <code>docs/wuheyi/</code> 下放着两份特殊文件：<code>index.html</code>（五合一独立 HTML 手感试样页）和 <code>五合一-规格说明.md</code>（v3 试样稿，标注日期 2026-12-21）。"
                        "它们是五合一接入插件<strong>之前</strong>用来先定排版、验证滑条手感的「原型沙盘」——不连 Krita、旁边带一块模拟画布让你用鼠标画几笔试大小，状态存在 localStorage 键 <code>kriboard_wuheyi_v1</code> 里。")
                    + CO("warn", "重要声明：试样页原样保留只为不 404 和体验早期手感，它不是正式功能规格书！",
                         P("<code>docs/wuheyi/</code> 目录按规定<strong>一字节都不改、不删也不挪</strong>（外部可能有人收藏了试样链接）。"
                           "但从试样接入真机 Krita 后，用户在真机旁边又改了好几处核心规则——如果你照着试样稿或试样页的代码去理解正式版五合一，会在历史色、预设精度、滑块样式、字段名上写出完全错误的代码。"
                           "<strong>一切以插件里的 <code>five.js</code> 为准。</strong>下面这张对照表比常见的 7 行摘要更全，连试样稿正文里后来改掉的小细节也一并列出来。"))
                    + T(["维度", "早期试样稿 / wuheyi 试样页的做法", "真机最终实现（five.js + 后端）——以此为准"], [
                        ["历史色更新时机与排序", "试样稿 §4.3 写「点按取色提到队首」「拖动结束抬手时入史」——点一下颜色就把它挪到第一格，调完色松手就进历史", "对齐 Krita 原生 <code>KisColorHistory</code> 与 <code>sigFGColorUsed</code>：后端读原生表并维护；<strong>只有非橡皮画笔真画完一笔才入史</strong>。点色带色块只发 <code>pal.use</code> 换前景色，<strong>不提队首、不改顺序、不入史</strong>"],
                        ["历史色容量与持久化位置", "试样只存 8 格 <code>history[8]</code> 在 localStorage <code>kriboard_wuheyi_v1</code>，超过 8 个挤掉队尾，默认给 8 个写死示例色", "后端持久化在 <code>kritarc</code> 的 <code>[kriboard] palette.history</code>，容量维护上限 <strong>64</strong> 色（RGB 差 ≤2 去重、防 0.35s 假清空），通过 <code>state.pal.hist</code> 推送，模块色带只取前 <strong>8</strong> 个展示"],
                        ["模块 opts 里是否存历史色", "试样稿 §7 持久化清单里写了 <code>history</code>（<code>history: Array(8)</code>）存进本地状态", "真机模块 <code>opts</code> <strong>不存 <code>history</code> 数组</strong>！历史色永远来自后端 <code>state.pal.hist</code>，不随模块布局走"],
                        ["快捷笔刷存储字段", "试样稿叫 <code>quick: Array(8)</code>（存笔刷名或索引）", "真机字段名是 <strong><code>opts.slots</code></strong>（下标 0..7，大小页 0..3、不透明度页 4..7）"],
                        ["当前页字段名", "试样稿状态字段叫 <code>panel</code>（<code>'color'|'size'|'opacity'</code>）", "真机叫 <strong><code>opt.page</code></strong>（同样三个取值），默认 <code>'color'</code>"],
                        ["点快捷笔刷的效果", "试样里点已占用格切笔刷时<strong>会顺手套一个预设默认大小 / 不透明度</strong>（试样给 8 支示例笔刷各配了写死的默认大小）", "真机<strong>只发 <code>preset.use</code> 切 Krita 笔刷预设</strong>，不额外篡改当前大小/不透明度——笔刷预设自己在 Krita 里是什么大小就是什么大小"],
                        ["预设长按时长沿革", "更早讨论阶段曾讨论过 3 秒方案；v3 试样稿 §5.2 已改为 2.0 秒", "真机定稿 <code>HOLD_MS = 2000</code>（<strong>2 秒</strong>）。注意别误传「试样稿写的是 3 秒」，3 秒只是早期口头讨论值"],
                        ["预设/大小数值精度（重点差异！）", "试样稿 §5.2 与 §6.1 写的是：大小「20 以下保留到 <strong>0.1</strong>（一位小数）」，预设覆盖「大小保留到 0.1」；非整数显示保留 1 位（如 <code>12.5</code>）", "真机 <code>normSize</code> 是 <strong>20 以下保留两位小数 <code>round2</code>（<code>Math.round(v*100)/100</code>）</strong>——<code>3.25</code>、<code>16.5</code> 都能精确存和调；预设长按写入大小同样用 <code>round2</code>；显示非整数照原值显示，只有小于 10 的整数补一位小数成 <code>2.0 / 5.0</code>"],
                        ["左轨滑条手柄样式", "试样稿 §2 写：轨道是「胶囊形，自下而上填充」，滑块是「<strong>跨过轨道的横胶囊</strong>」", "后来用户拍板改为 <strong>ColorBars 同款白色平头窄手柄嵌在宽轨道里</strong>（平头竖条嵌宽轨，带上下层次），不是跨轨道横胶囊"],
                        ["高亮视觉（外发光 vs 干净描边）", "试样稿 §3 写左轨激活高亮为「<strong>蓝白描边 + 微光</strong>」", "真机明确<strong>禁外发光、禁闪光</strong>，高亮改用干净的内描边/底色/颜色球柔光圈，切笔刷无任何笔后闪光"],
                        ["左下形状切换按钮样式与文案", "试样稿写左下角是一个「<strong>···</strong>」按钮（点开四个形状缩略图），右下角模型标签", "真机在 <code>pick</code> 容器内底部是 <code>shapeBtn</code>（形状按钮，点开 <code>fv-shapemenu</code>）与 <code>modelBtn</code>（直接显示当前模型名，点开 <code>fv-modelmenu</code>）两个明确控件；宽幅底边收在 <code>0.865</code>（留 <code>bottomPad = S*0.135</code>）避开它们"],
                        ["HSY' 编码细节描述", "试样稿 §4.2 概述写「线性 sRGB 求亮度，再按 sRGB 曲线编码，显示值带 2.2 gamma」，表述有点混", "真机 <code>five.js</code> 精确为：sRGB 分段 <code>lin01</code>（阈值 0.04045、12.92、2.4）线性化 → Rec.709（0.2126/0.7152/0.0722）求 Y → <code>Y^(1/2.2)</code> 得 Y'；反算 <code>y^2.2</code> 后用 sRGB 分段 <code>gamma01</code>（阈值 0.0031308）回 sRGB"],
                        ["色彩/预设同步方式", "纯本机 <code>localStorage</code>（键 <code>kriboard_wuheyi_v1</code>）保存，刷新试样页自己恢复，旁边配一块内置模拟画布画几笔测试", "真实 WebSocket 连电脑 Krita：<strong>出站实时节流下发（电脑画布实时跟手）+ 入站松手后锁 700ms 防回跳</strong>；没有内置模拟画布（直接看电脑真画布），也没有试样的「重置试样」按钮"],
                        ["笔刷缩略图来源", "试样内置铅笔、勾线、平涂、水彩、马克、喷枪、厚涂、橡皮 8 支假笔刷，缩略图按预设数值画粗细示意", "真机缩略图来自 Krita 真实 <code>Resource.image()</code> 生成的 56×56 JPEG（经 <code>sys.diag</code> 预设索引缓存），未绑定位显示 <code>✎</code> 或 <code>+</code>"],
                        ["参数设置项存放位置", "试样稿结尾草案写「<code>opts</code> 持久化：<code>sizePresets</code>、<code>opPresets</code>、<code>quick</code>、<code>shape</code>、<code>model</code>、<code>history</code>」", "真机落进模块 <code>opts</code> 的是 <code>sizePresets</code>、<code>opPresets</code>、<strong><code>slots</code></strong>、<code>shape</code>、<code>model</code>、<code>page</code>、<code>quant</code>、<code>pal</code>、<code>palMode</code>；历史色归后端管不存 opts"],
                    ])
                ),
            },
            {
                "id": "d-fe-uitaste",
                "title": "UI 与交互审美铁律（用户拍板汇总）",
                "kw": ["UI 铁律", "审美", "平头手柄", "无闪光", "不透明度解耦", "横屏竖轨", "合法档位", "警告短文案"],
                "body": (
                    P("这一节不是技术难点，而是「保命清单」。如果你以后接手改 Kriboard 的界面，觉得自己审美很好想把滑条换成漂亮的圆球、给按钮加一圈炫酷的霓虹光晕、或者加个方便偷懒的自由拉伸——"
                      "<strong>请先看完下面这 8 条用户已经明确拍板否决过的东西</strong>。这些规则每一条背后都有用户原话反馈，改回去等于直接踩雷。")
                    + T(["#", "铁律（必须遵守）", "为什么用户要求这样改 / 背景故事"], [
                        ["1", "<strong>平头窄手柄，不要圆头滑球，也不要跨轨道横胶囊</strong>：所有参数调节滑条用量化拾色器 ColorBars 同款白色平头竖条窄手柄嵌在宽轨道里",
                         "圆头滑球太像网页默认 <code>&lt;input type=range&gt;</code> 皮肤，而且占轨道视觉重心、看着玩具感；平头窄手柄像真实乐器/调音台推子或专业绘画软件的仪器推子，上下层次清楚，宽轨道方便点、窄手柄精确读位置（经验卡片 <code>kriboard-param-slider-flat-thumb</code>）"],
                        ["2", "<strong>工具列表默认纯图标紧凑多列网格（3 列），图标后面不加一长串文字</strong>",
                         "画手认工具靠的是每天看了几百遍的图标形状，跟看 Krita 原生工具箱一样一眼定位。图标后面挂「套索工具（L）」之类一长串字，一屏只能看四五个工具还得上下狂滚。需要看名字用长按 0.45s 气泡或详细设置切单列带文字（<code>kriboard-toolbox-pure-icon-grid</code>）"],
                        ["3", "<strong>不加廉价外发光、呼吸光、切换后闪光</strong>：按钮高亮用干净描边/底色，颜色球光圈要克制",
                         "Kriboard 是长时间盯着画画的工作台，不是游戏特效皮肤。每次点一下笔刷或选个颜色就蓝光大闪一下，在暗色画布旁边极其刺眼、分散注意力，用户直接评价「显得廉价、多余碍眼」（源码里五合一快捷笔刷专门去掉了笔后闪光）"],
                        ["4", "<strong>模块改尺寸只走合法规格档位，右下角只留一个固定左上角的手柄</strong>：不要自由拉伸、不要四向乱跳边、不要隐形热区",
                         "自由拉伸会拖出「2×2 的横滑条」怪胎规格。而旧版「右下角 30×30 隐形热区 + 往上推从顶边长的四向手柄」被用户痛批反人类——2026-12-24（构建 20261225-150）重写为：只认看得见的 24px 手柄（44px 命中圈）、固定左上锚点、拖动只出 ghost 预览与大号气泡、碰撞红框写明原因、松手落到最近放得下的 lastGood、轻点直接开规格面板（<code>kriboard-module-free-resize</code>）"],
                        ["5", "<strong>滑条不加松手阻尼惯性</strong>：手指拖着跟手，抬手立刻停住",
                         "浏览器列表滑动有惯性是为了浏览文本，但参数滑条和面板控件加惯性会导致「手都停了，数值还在往前滑」，调精确值要反复刹车。用户明确要求不要画蛇添足的松手滑行惯性（<code>kriboard-no-added-slide-inertia</code>）"],
                        ["6", "<strong>面板不透明度与颜色不透明度必须解耦</strong>：面板透明度只淡卡片底/顶栏/描边/读数，颜色本体默认 100% 实色；色彩透明度单独一条滑条（增强版起界面精简掉提示框，只留滑条）",
                         "如果把取色器整块设 opacity，壁纸底色会透上来——你看着色轮上选的是这个绿，其实混了底下红色壁纸的色，画到画布上发现颜色不对！所以颜色本体默认绝不透明；但大块鲜艳静止颜色久停有 OLED 烧屏风险，因此另设一条 20–100（默认 100）的「颜色模块色彩不透明度」（<code>kriboard.ciop.v1</code>）；增强版起按用户「相信用户智力、删光提示词」的要求删去界面黄框与长说明，防偏色道理集中写在用户手册 7.3。<br><strong>文案规矩（<code>kriboard-warning-copy-short</code>）</strong>：警告只写一两句通俗短话点明原因和后果（如「调低会让颜色变淡偏色，准确取色请保持 100%」），不要写三大段免责法律长文，没人看"],
                        ["7", "<strong>手机横屏 phoneL 状态栏走左侧 44px 竖轨，编辑托盘贴右侧两列</strong>",
                         "手机横屏最缺的是<strong>高度</strong>（本来就只有 4 行格子），如果顶栏横贯屏幕顶部、托盘再横在底部占两行，真正留给放模块的高度只剩一半，格子直接挤成薄片。左侧 44px 竖轨竖排文字、右侧两列竖排托盘把纵向空间完整留给画布模块（<code>kriboard-phone-landscape-rail</code>）"],
                        ["8", "<strong>方向翻转：原生转屏优先，手动翻转兜底，绝不锁死让用户干瞪眼</strong>",
                         "旧 APK 的 AndroidManifest 写死 portrait 时，选了横屏状态画面旋转了但手机还竖着，布局直接被裁掉；只弹一句「请旋转设备」在系统锁定屏幕方向的用户那里等于死局——用户系统就是锁旋转的，转不了！所以 APK 要主动调原生桥转屏，纯网页必须提供手动顺/逆时针旋转 90° 入口（<code>kriboard-mobile-orientation-auto-or-manual</code>）"],
                    ])
                    + H4("构建 20261224-148：设置弹层 UI 体系重构（治「按钮一坨一坨」与选中态失灵）")
                    + P("用户截图抓包工具箱设置面板：每个分组套一个厚黑卡片、卡片里塞 3+1 掉行的大黑键帽按钮，中间夹黑色说明补丁框，而且看不出哪颗按钮被选中。这次不只做表面换皮，而是从控件选型与 CSS 优先级两个根上重构，参考了 Material 3（Segmented button vs Filter chips 的分工）、Apple HIG（分段控件等宽、设置页左标签右控件列表行）、NN/g（渐进披露，长说明收敛减负）。")
                    + T(["旧病灶（为什么丑、难用）", "根因与重构做法"], [
                        ["<strong>选中态全部失灵</strong>：点了按钮看起来没反应、不知道选了哪个", "纯 CSS 优先级事故：<code>[data-theme='instr'] .specs .chip</code>（优先级 0,3,0，在文件后段）与 <code>[data-theme='instr'] .chip.on</code>（同 0,3,0）同级后写胜出，把选中态底色/描边/投影全盖回灰键帽；主设置页 <code>.rowbtns button.on</code>（0,2,1）同样被后写的 <code>[data-theme='instr'] .rowbtns button</code> 盖掉。修复：在 <code>app.css</code> 末尾用更高优先级（带父级如 <code>.sheet .specs .chip.on</code>、<code>[data-theme='instr'] .specs .chip.on</code>）+ 对关键背景属性显式声明，选中态统一为主题色淡填充 + <code>var(--ac)</code> 描边 + 白字粗体，四种材质主题一致生效。今后加主题覆盖规则严禁裸写覆盖 <code>.on</code> 的同权选择器。"],
                        ["<strong>3 个一排第 4 个掉行居中（孤儿坨）</strong>", "<code>.specs / .params / .csmodels</code> 原来是 <code>flex-wrap + justify-content:center</code> 再写死每项 33.33% 宽，4 个必然 3+1 居中。<code>toolkitPanel</code> 的「左栏工具箱排布」和五合一「取色器模型」改用连体式分段控件 <code>.seg</code>（<code>flex:1 1 0</code> 等宽 4 段一行）；<code>.specs / .params / .dblrow</code> 改 CSS Grid 等宽列（<code>.params</code> 固定 2 列，6 参数正好 3×2），并用 <code>:has(> :nth-child(N):last-child)</code> 按实际档位数量自适应：2 档 2 列、4 档 4 列、8 档 4 列（4×2），彻底消灭零头行。色板名长短不一的 <code>.csmodels</code> 改<strong>左对齐自适应胶囊</strong>（<code>justify-content:flex-start; border-radius:17px</code>），不居中乱飘。"],
                        ["<strong>多选单选混用分不清</strong>", "互斥档位（排布、显示/隐藏、标准/紧凑行距）用单选 <code>.seg</code>；多选过滤（左栏工具范围）用带勾选框 <code>.fck</code> 与工具计数的 <code>.fchip</code>，并加「可多选」小标签与实时汇总计数，信息调度一目了然。"],
                        ["<strong>厚卡片套按钮、黑框说明抢视线</strong>", "拟物主题 <code>[data-theme='instr'] .sheet .field</code> 给每个字段套了 <code>--cap-soft</code> 键帽底图与投影，<code>.sheet .hintline</code> 又套黑底内阴影凹槽。现统一收口为：外层 <code>.field</code> 背景透明、去投影、细线底边分隔的列表行；普通 <code>.hintline</code> 透明无底纯灰小字，只有 <code>.hintline.warn</code> 保留黄条警示。输入框、步进器凹槽、色板托盘内部仍保留容器底，层次靠内容和控件本身而不是叠砖。"],
                    ])
                    + CO("tip", "改 UI 前的通用自检三连问",
                         P("① 这个高亮/特效会不会在画画的时候晃用户的眼睛、挡住颜色判断？② 这个默认值/尺寸档位会不会产生一种奇怪的空档比例或让用户找不到原来的肌肉记忆位置？"
                           "③ 用户系统方向锁住、手指粗、设备是 iPhone/鸿蒙 NEXT 时，这条路还走得通吗？三个问题都过了，再动手写 CSS。"))
                ),
            },
        ],
    }
    return [ch]
