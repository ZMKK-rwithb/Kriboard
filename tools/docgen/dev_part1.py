# -*- coding: utf-8 -*-
"""开发者文档第 1 卷：第 1 章 整体架构与设计哲学、第 2 章 全书踩坑索引。"""
from .htmlkit import P, UL, OL, H4, T, CO, CODE, CARDS, NEW, DEVTAG, SOON, K, esc


def build():
    ch1 = {
        "id": "d-arch",
        "title": "整体架构与设计哲学 " + NEW("0.1.0 开发主线"),
        "kw": ["架构", "WebView", "薄壳", "Pump", "主线程", "RFC 6455", "ThreadingHTTPServer", "MockBackend", "文件地图"],
        "intro": P(
            "Kriboard 不是一个装在手机上的「远程桌面截图软件」，也不是 Krita 官方那种深度内嵌插件界面。"
            "你可以把它想成三块拼在一起的东西：<strong>Krita 里的一段 Python 插件（顺便开了个 HTTP + WebSocket 服务）</strong>、"
            "<strong>一套跑在浏览器里的纯 HTML/JS 面板</strong>、再加上一个可选的<strong>安卓 WebView 薄壳 APK</strong>。"
            "这一章先把这副骨架拆开讲清楚，后面每一章的协议、踩坑和手感工程才有地方挂。"
        ),
        "body": (
            CO("tip", "当前版本状态（0.1.1-fresh-1231 线上正式版）",
               P("本文对应当前线上正式版 <strong><code>0.1.1-fresh-1231</code>（鲜行版 1231 修复更新，2026-12-31 发布，tag <code>v0.1.1-fresh-1231</code>）</strong>，前端构建 <code>20261231-152</code>，配套安卓包 <code>kriboard-0.1.1-fresh-1231.apk</code>（versionCode 73）。"
                 "0.1.0 主线两大套件（五合一、工具箱+选项）自 2026-12-25 的 <code>0.1.0-fresh</code> 起正式发布到 GitHub Releases；<code>0.1.1-fresh-1231</code> 在此基础上带来抓手平移跟手与弱网合帧优化、历史色彩去重置顶，以及更新版本比较对 <code>-fresh-日期</code> 后缀的兼容修复。"
                 "读这份文档时看到 " + str(NEW()) + " 徽标，表示该特性属于 0.1.0 / 0.1.1 新引入的正式能力。"))
        ),
        "subs": [
            {
                "id": "d-arch-why",
                "title": "为什么选「Web 面板 + 薄壳」而不是原生 iOS/Android 大 App",
                "kw": ["架构选型", "薄壳", "WebView", "Safari", "鸿蒙 NEXT", "热更新"],
                "body": (
                    P("第一次听到这个项目的人常会问：既然要调 Krita，为什么不像正经商业软件那样写个原生 iOS App 加一个原生 Android App？"
                      "答案很现实——<strong>面板 UI 只是画手摆在旁边顺手点的东西，真正值钱的是「离 Krita 多近、迭代有多快」</strong>。"
                      "如果我们把界面写死在原生客户端里，每改一个滑条样式、每加一个五合一的页签，用户都得重新下载安装一次 App；iOS 用户还得先过苹果那道签名关。")
                    + CARDS([
                        ("iPhone 零安装、零签名", P("iOS 上 Safari 直接打开 <code>http://电脑IP:端口</code> 就能用，甚至不用装任何 App。"
                            "唯一能称得上「全屏」的方式是 Safari「分享 → 添加到主屏幕」后从图标启动——那是浏览器自己的网页能力，不靠我们写原生壳。")),
                        ("鸿蒙 NEXT 装不了 APK 也能救", P("纯血鸿蒙 NEXT 根本不吃普通安卓 APK。但它的华为浏览器是 Chromium 内核，直接开网页就能全屏、能添加到桌面。"
                            "如果面板逻辑绑死在 APK 里，NEXT 用户直接被判死刑；走 Web 前端则只是换一种打开方式。")),
                        ("一套代码通吃手机、平板和旧电脑副屏", P("手机竖屏 4×8、横屏 8×4、平板横屏 12×7、平板竖屏 7×12，甚至 Windows 笔记本再开个小窗口当副屏，跑的全是同一份 HTML/JS/CSS。")),
                        ("前端迭代快到不用重打 APK", P("模块代码在插件目录的 <code>web/</code> 下，由插件的 HTTP 服务直接发给客户端。改了 JS，后端在状态包里推一个文件时间戳，手机面板下一拍自己 reload，立刻看到新版。")),
                        ("APK 只是补原生能力的「薄壳」", P("APK 存在的理由只有几个网页沙盒给不了的东西：USB <code>adb reverse</code> 转发、蓝牙共享网段扫描、强制锁定横竖屏、原生菜单跳转和 <code>ACTION_OPEN_DOCUMENT</code> 文件选择。")),
                    ])
                    + CO("why", "那代价是什么？我们认了哪些浏览器限制？",
                         P("浏览器沙盒不是许愿池。iOS 网页拿不到 <code>requestFullscreen</code>（Safari、Chrome、Edge 在 iOS 上全是 WebKit，谁都没有）、"
                           "拿不到 <code>navigator.vibrate</code>（所以 iPhone 永远不震）、静音拨片会把网页音效一起静音、切后台会冻结 WebSocket。"
                           "纯网页也做不了 USB adb 和蓝牙子网扫描。正因为清楚这些边界，我们才没硬写「全平台原生统一大 App」，而是让网页负责所有能统一的部分，"
                           "让薄薄的 APK 去补那些只有原生层才能干的事。<strong>改 UI 不用重打 APK，补硬件桥才动 Java</strong>——这就是薄壳哲学的核心。"))
                ),
            },
            {
                "id": "d-arch-dataflow",
                "title": "一次手指滑动的完整旅程（端到端数据流）",
                "kw": ["数据流", "Throttle", "20ms", "Pump", "wait=True", "later", "入站锁", "700ms"],
                "body": (
                    P("拿「手指在五合一的大小滑条上从左滑到右」举例，这一下拖动背后跑了下面这一整条链路。"
                      "看懂这张图，你就明白为什么 Kriboard 拖起来跟手、又不会把 Krita 主线程堵死：")
                    + CODE("""手指触摸屏幕 (pointerdown / pointermove)
   │
   ├─► ① 前端模块本地立即重画（不等人回包！滑条位置/读数当场变）
   │      └─ 本机调节锁 locks[kind] = 到期时间（松手后再延 700ms），挡住电脑慢半拍的旧回包
   │
   ├─► ② KB.Throttle(20) 节流：只留最新值，约每 20ms 最多发一帧（toolkit 右栏滑条约 26ms）
   │      └─ 高频拖动帧不带 id：{op:'param.set', args:{id:'brush.size', v:16.5}}  ← 不等 ack、不重试
   │           │
   │           ▼  WebSocket (ws://IP:端口/ws) 文本帧，UTF-8 JSON
   │   ③ server.py 收帧线程（RFC 6455 解帧）
   │      └─ 解析出 handler，不自己调 Krita API！而是包装成闭包 fn 丢进主线程泵：
   │           p.submit(fn, wait=False)   ← _build_ops 里的 later(...) 就是这个
   │                 │
   │                 ▼  Krita GUI 主线程（QTimer 泵循环逐个 drain 队列）
   │             ④ KritaBackend.param_set('brush.size', 16.5)
   │                → View.setBrushSize(16.5)（真笔刷 API 只在主线程跑！）
   │
   ├─► ⑤ 后台 12Hz 定时心跳（每秒 12 次）：调 snapshot() 汇总笔刷/颜色/色板/toolkit 等状态
   │      └─ 广播 {t:'state', ..., ui:<layers.js mtime>} 给所有已连客户端
   │           │
   │           ▼
   └─► ⑥ 前端收到 state：滑条还在 700ms 入站锁内 → 忽略本机正在调的那一项回包（保持手感不回跳）；
          松手时 flush 尾包保证最终值一定送达；满 700ms 解锁后，电脑真实状态接管显示。""" )
                    + CO("why", "为什么不在每个 pointermove 里同步 wait=True 等 Krita 画完再动？",
                         P("听起来「同步等结果」最严谨对不对？真这么干手指会卡成 PPT。鼠标/手指的 <code>pointermove</code> 一秒能来几十上百次，"
                           "而 Krita 画一笔复杂笔刷（湿边、纹理、4K 画布）在主线程里可能要花 20~40ms。如果你在滑动回调里同步阻塞等它返回，"
                           "每次延迟都会线性叠加：第 10 次移动还在等第 3 次的回包，手指已经停了，面板还在追着两秒前的轨迹跑——俗称「拖影」和「松手后继续自走」。"
                           "Kriboard 的做法正好反过来：<strong>本地显示永远先行，网络只发最新意图，中间过期帧直接丢掉</strong>。状态最终一定会收敛到最新值，因为最后一次一定是最新的。"))
                    + P("当然，不是所有指令都能「发完就不管」。读列表（拉图层、拉预设、拉动作）和需要立刻回读校验的操作（比如 <code>color.set</code> 走 HSX 色彩模型）"
                        "用的是带 <code>id</code> 的请求帧，前端 <code>link.cmd(op, args)</code> 返回一个 Promise，等收到 <code>ack {id, ok, ret}</code> 才 resolve。"
                        "关于 <code>later</code> 的 ack 到底代表什么，后面 <a href=\"#d-proto-frame\">协议帧格式一节</a>还会专门敲黑板。")
                ),
            },
            {
                "id": "d-arch-three-laws",
                "title": "三条核心架构原则",
                "kw": ["主线程", "Pump", "最终一致", "差分推送", "revision", "48px"],
                "body": (
                    P("整个仓库几千行代码，绕来绕去其实就守这三条规矩。你要改代码，先想想会不会撞上这三条：")
                    + OL([
                        "<strong>原则一：Krita API 只在主 GUI 线程跑，全部经 <code>Pump</code> 排队。</strong><br>"
                        "WebSocket 收帧跑在自己的网络线程里，但 Qt 和 Krita 的 GUI/图层/笔刷对象有自己的线程亲和性——在非主线程直接调 "
                        "<code>Node.setOpacity</code> 或 <code>View.setBrushSize</code>，轻的话静默无效，重的话直接 Segmentation fault 把 Krita 崩给用户看。"
                        "所以网络线程只负责解析 JSON 和收发字节，干活全通过 <code>p.submit(fn, wait=...)</code> 交给 Krita 主线程执行。"
                        "<code>wait=True</code> 会阻塞到主线程跑完并拿返回值；<code>later(fn)</code>（即 <code>p.submit(fn)</code>，<code>wait=False</code>）只入队就立刻返回。",
                        "<strong>原则二：高频指令可丢，状态最终一致。</strong><br>"
                        "滑条拖到一半的第 1、2、3、4 个中间值没有任何保留价值，用户要的是第 99 个值。前端 <code>KB.Throttle(20)</code> 在积压时直接覆盖待发送值只发最新的；"
                        "不带 <code>id</code> 的拖动帧服务端不回 ack，前端也不重试。队列里永远不会堆着一堆过期坐标等松手后慢慢消化。",
                        "<strong>原则三：状态差分推送，图层按 <code>revision</code> 增量。</strong><br>"
                        "<code>state</code> 固定每秒 12 次（<code>state_hz = 12</code>），只带笔刷参数、颜色、色板、toolkit 等轻量字典。"
                        "图层树只在 <code>revision</code> 哈希变化时才推 <code>layers</code> 帧，而且只给每个图层带一张 <strong>48×48</strong> 的 PNG 缩略图。"
                        "为什么死活不推整张画布图像流？三个原因：局域网 Wi-Fi 带宽扛不住持续刷 4K 画布；手机解码大图发热发烫掉电飞快；图像编码/解码/传输的延迟会挡住真正要紧的操控响应。"
                        "想看画成什么样，抬头看电脑显示器（或平板旁的真画布）就行，面板的本职是<strong>控制</strong>，不是替代显示器。",
                    ])
                ),
            },
            {
                "id": "d-arch-nolib",
                "title": "零第三方依赖后端：为什么手写 RFC 6455 WebSocket",
                "kw": ["RFC 6455", "ThreadingHTTPServer", "no-store", "8765", "8776", "allow_reuse_address"],
                "body": (
                    P("打开 <code>krita/kriboard/server.py</code>，你会发现里面没有 <code>import websockets</code>，也没有 <code>aiohttp</code> 或 Flask，"
                      "WebSocket 握手、掩码解包、分帧拼包全是拿标准库 <code>hashlib</code>、<code>base64</code>、<code>struct</code>、<code>socket</code> 手写的，协议标识版本串是 <code>0.4.2</code>。")
                    + CO("why", "明明 pip 一行就能装 websockets，为什么要自己手写？",
                         P("因为这段 Python 跑在<strong>Krita 安装包内置的嵌入式 Python</strong> 里，不在你系统的 Python 环境里！"
                           "用户装 Krita 只是下载了一个官方安装包，里面没有 pip、没有虚拟环境、也不会去 PyPI 下包。"
                           "如果 Kriboard 依赖第三方库，十个用户里九个会在启动时报 <code>ModuleNotFoundError</code>。"
                           "坚持只用标准库的结果是：整个插件 zip 压完只有两百多 KB，解压到 <code>pykrita/</code> 下就能跑，Mac/Linux/Windows 都不用配环境。"))
                    + UL([
                        "<strong>HTTP 与 WS 同端口</strong>：底层是标准库 <code>http.server.ThreadingHTTPServer</code>，普通 GET 走静态文件或 <code>/layout</code>，带 <code>Upgrade: websocket</code> 的连接在握手后切换到 WS 收帧循环。",
                        "<strong>端口与避让</strong>：默认监听 <code>0.0.0.0:8765</code>，可用环境变量 <code>KRIBOARD_PORT</code> 改起始端口。如果端口被占，自动 +1 重试，最多试 12 个（默认即 8765~8776）。所以手机连不上时先看一眼地址小窗——端口可能已经顺延成 8766 了。",
                        "<strong>为什么故意写 <code>allow_reuse_address = False</code></strong>：Windows 下开了 <code>SO_REUSEADDR</code> 会出现两个进程绑定同一端口、请求被另一个僵尸进程随机抢走的现象。关掉它虽然让「端口还没完全释放时立刻重启」多等一拍，但换来的是绝不会把状态推给错误的进程。",
                        "<strong>防缓存与防穿越</strong>：所有 HTTP 响应带 <code>Cache-Control: no-store</code>（治平板和主屏幕书签死抱旧 JS 不放的毛病）；静态文件路径做了规范化并检查必须落在 <code>web/</code> 根目录内，拒绝 <code>..</code> 目录穿越。",
                        "<strong>安全边界</strong>：监听 <code>0.0.0.0</code> 意味着局域网里任何设备只要知道 IP 和端口就能连上并改笔刷、操作图层——<strong>协议本身没有密码鉴权</strong>。这是刻意为「家里 Wi-Fi 直连即开即用」做的取舍，所以文档反复强调：只在可信局域网用，<strong>千万别在路由器上做 8765 公网端口映射</strong>。",
                    ])
                ),
            },
            {
                "id": "d-arch-mock",
                "title": "不装 Krita 也能开发：MockBackend 与离线桩测试",
                "kw": ["MockBackend", "devserver", "layout-dev.json", "check_plugin.py", "install_stubs", "InlinePump"],
                "body": (
                    P("写前端面板样式和布局时，如果每改一行 CSS 都要打开 Krita、连手机、戳屏幕，一天下来光等软件启动就疯了。"
                      "仓库里备了两层离线环境，让你在没有 Krita 的普通电脑（甚至 CI 环境）里照样写前端、跑后端冒烟：")
                    + T(["工具 / 机制", "它是怎么工作的", "适合拿来干什么 / 注意点"], [
                        ["<code>MockBackend</code> + <code>tools/devserver.py</code>",
                         "用 Python 假数据模拟 Krita 后端（假文档、假图层、假笔刷、假颜色），不连真 Krita。布局写到独立的 <code>layout-dev.json</code>，不碰真机的 <code>layout.json</code>。",
                         "浏览器直接开 <code>http://127.0.0.1:端口/app.html</code> 调布局、看模块外观、调颜色几何。注意 Mock 的 <code>action_trigger</code> 是空函数，测长按吸色这类动作要 hook 前端的 <code>ctx.link.send</code> 看有没有发出对的消息。"],
                        ["<code>tools/check_plugin.py</code> 的 Qt 桩",
                         "提供 <code>install_stubs()</code>（伪造 PyQt5 的类、信号 <code>connect/emit</code>、<code>QTimer.singleShot</code> 等）和 <code>install_krita()</code>（伪造 <code>krita</code> 模块与 <code>ManagedColor</code>、图层节点 <code>FakeNode</code> 等），再用 <code>InlinePump</code>（<code>submit(fn)</code> 当场同步执行 fn）替代真 Qt 事件循环泵。",
                         "在纯 CPython 里把插件完整加载、起服务、握手 WS、读状态、改笔刷、读图层、改图层属性、改前景色、走 <code>param.set</code> 等 13 步跑一遍。运行时改 <code>KRIBOARD_PORT</code> 为独立空闲端口，并隔离 <code>HOME</code>/<code>APPDATA</code>，绝不打真机 8765。"],
                    ])
                    + CO("warn", "Mock 与真机不一致的地方，别以为测过 Mock 就等于测过 Krita",
                         P("#75 清理时刚修过一个典型例子：<code>MockBackend</code> 的 <code>_app_cmd</code> 签名以前多写了一两个形参，而真实路由调用处只传 "
                           "<code>action</code> 一个参数（载荷在 <code>v</code> 里但 <code>_app_cmd</code> 不接），结果真机/模拟里一触发 <code>app.eraser</code> 就抛 "
                           "<code>TypeError: takes 2 positional arguments but 3 were given</code>。同样，Qt 桩不会真的模拟 Krita C++ 内部信号压缩器（如混合模式下拉框不发信号）、"
                           "也不会模拟 MDI 滚动条树——那些真机特有的坑还是得靠读 Krita 源码和真机验证，只是本文档写作阶段严禁拿真机画布做试验。"))
                ),
            },
            {
                "id": "d-arch-filemap",
                "title": "仓库与插件文件职责地图",
                "kw": ["目录结构", "文件清单", "web/js", "backends.py", "server.py", "tools"],
                "body": (
                    P("下面这张表按磁盘上真实存在的文件逐个列（<code>web/js/</code> 共 13 个 JS，Python 侧 7 个入口/模块文件）。"
                      "职责说明对照了各文件实际挂载的 <code>KB.*</code> 导出对象和模块注册代码，不是凭文件名猜的。改东西之前先来这里找该去哪个文件下手。")
                    + H4("插件 Python 部分（krita/kriboard/）")
                    + T(["文件", "真实职责与改动注意点"], [
                        ["<code>__init__.py</code>", "插件入口元信息与版本号定义（<code>PLUGIN_VERSION</code> 在第 32 行，线上为 <code>0.0.2-beta-enhance-1219</code>），负责 <code>.desktop</code> 注册与可用性检查。"],
                        ["<code>server.py</code>", "网络与框架核心：<code>ThreadingHTTPServer</code>、手写 RFC 6455 WS、<code>_build_ops()</code> 指令字典、<code>Pump</code> 主线程队列、12Hz 状态广播（含 <code>ui</code> mtime）、<code>/layout</code> 读写、<code>MODULE_REGISTRY</code> 下发、<code>sys.reload</code> 实现。"],
                        ["<code>backends.py</code>", "最厚的一块：后端硬件抽象与真机 Krita API 实现。<code>KritaBackend</code> 与 <code>MockBackend</code> 都在这，包含参数/颜色/原生历史色/色板 .gpl/笔刷预设/图层树与移动合并撤销/混合模式采集/滚动条平移/专注模式/工具箱反射（<code>_toolkit_state</code>、<code>_topt_cmd</code>）以及工具短名常量表。"],
                        ["<code>native_color.py</code>", "按 Krita 源码 <code>KoColorConversions.cpp</code> 逐行移植的纯 Python 色彩换算（HSV/HSL/HSI/HSY ↔ RGB），保证手机算色和桌面原生选择器一致。"],
                        ["<code>panel.py</code>", "非模态置顶地址小窗（<code>AddressPanel</code>）与菜单动作：显示大字连接地址、复制按钮、连接说明，以及专注模式入口；内含四态布局说明。"],
                        ["<code>updatecheck.py</code>", "后台每 30 分钟轮询 GitHub Releases 更新（gh-proxy → API → Atom 三路兜底，<code>KRIBOARD_UPDATE=0</code> 可关），解析 Release 开头两行的「更新性质」「精简公告」，推送 <code>update</code> 消息。"],
                        ["<code>kriboard.desktop</code>", "Krita Python 插件描述文件。必须与 <code>kriboard/</code> 文件夹<strong>平级</strong>放在 <code>pykrita/</code> 下，显示名 <strong>Kriboard in PC</strong>。zip 打包时目录层级错就装不上。"],
                    ])
                    + H4("前端 JS 部分（krita/kriboard/web/js/，共 13 个文件）")
                    + T(["文件", "挂载的关键对象与职责"], [
                        ["<code>transport.js</code>", "WebSocket 连接封装与重连、<code>link.send</code>（无 id 即发即忘）与 <code>link.cmd</code>（带 id 等 ack 返回 Promise）、<code>ping</code> 心跳测 RTT。"],
                        ["<code>modules.js</code>", "内置模块注册表与默认布局大本营：导出 <code>KB.REGISTRY</code>、<code>KB.MOUNTS</code>、<code>KB.applyRegistry</code>（把服务端 <code>welcome.registry</code> 合并进本地注册表）、<code>KB.DEFAULT_LAYOUT</code> 与 <code>KB.DEFAULT_LAYOUTS</code>（四态默认布局）、<code>KB.findDef</code>、<code>KB.actionCell</code> 等。action/hand/knob/slider/colorwheel/colorbars/palette/brushboard/layerstrip 等模块定义在这里。"],
                        ["<code>board.js</code>", "网格画布引擎 <code>KB.Board</code>：四态定义 <code>KB.MODES</code>/<code>KB.MODE_ORDER</code>/<code>KB.DEVICES</code>、格子几何 <code>KB.GRID</code>、模块挂载与重挂载、规格档位吸附、选中制状态机、手柄改尺寸、拖动/智能互换、碰撞判定、本地与 PC 布局存取。"],
                        ["<code>five.js</code>", "五合一模块（<code>five</code>，4×4）：导出 <code>KB.fiveModule</code>、<code>KB.paintFiveMini</code>（设置面板迷你预览）、<code>KB.FIVE_SHAPES</code>、<code>KB.FIVE_MODELS</code>、<code>KB.FIVE_MODEL_NAMES</code>。包含左轨球/S/O、4 形状取色与公式、预设长按覆盖、快捷笔刷槽与同步锁。"],
                        ["<code>toolkit.js</code>", "工具箱 + 工具选项套件（<code>toolkit</code>）：<code>KB.MOUNTS.toolkit</code>（即 <code>KB.mountToolkit</code>）、<code>KB.toolkitPanel</code>、<code>KB.toolkitSizes</code>。左栏原生图标网格与分组过滤、右栏 Qt 选项反射控件渲染与 <code>reconcileRows</code>、#78 滚动方向锁协调器、# 切工具串页修复都在这。"],
                        ["<code>knob.js</code>", "旋钮模块实现（拖动旋转调参、双击切橡皮等手势、标签随绑定参数刷新）。"],
                        ["<code>colorwheel.js</code>", "独立取色器（<code>colorwheel</code>）与取色几何基础：三角/方块等平面映射、三角 <code>rIn</code> 几何与重心反解、HSV/HSL 基础互转工具。"],
                        ["<code>colorbars.js</code>", "量化拾色器（<code>colorbars</code>）与色彩模型库：导出 <code>KB.ColorBars</code>、<code>KB.CS_MODELS</code>（11 个模型定义）、<code>KB.csChans</code>、<code>KB.csToRGB</code>、<code>KB.csFromRGB</code>、<code>KB.csFmt</code>、<code>KB.setHsyGamma</code>。五合一顶部常驻拾色器也复用这套。"],
                        ["<code>layers.js</code>", "图层界面 <code>KB.LayersPanel</code>（<code>layerpanel</code> 常驻面板与抽屉共用）：图层行渲染、缩略图与图标、多选、混合模式 14 组列表、图层操作按钮。它的 <strong>mtime</strong> 被后端当作整个前端的 <code>ui</code> 版本号，touch 它就会触发全端热刷新。"],
                        ["<code>presets.js</code>", "笔刷预设选择器 <code>KB.PresetPicker</code>（别名 <code>KB.PresetsPanel</code>）：顶栏笔刷目录抽屉和槽位选笔弹层用的预设网格与标签筛选。"],
                        ["<code>preview.js</code>", "编辑托盘与设置面板的模块外观预览绘制器：导出 <code>KB.paintPreview</code>（在 canvas 上画出模块真实缩略外观，随主题/规格重画）与 <code>KB.trayAspect</code>。"],
                        ["<code>sfx.js</code>", "Web Audio 真实录音音效引擎 <code>KB.sfx</code>：预解码本地 <code>audio/*.mp3</code>（20 个 CC0 固定音效）为 AudioBuffer、跳过编码器前导静音、固定单样本确定性播放（不随机轮换）、软削波保护、19 个 MAP 事件音、「拨星星」卡林巴连续取色音与暖混响、音量与「抬手响」开关存储。"],
                        ["<code>liquid.js</code>", "液态玻璃 WebGL2 光学折射引擎 <code>KB.lglass</code>：超圆角 SDF 双倒角折射、13-tap mip 渐进模糊、两趟离屏嵌套玻璃合成、按压弹簧与触点高斯光晕、小范围指尖微光光斑、相邻按钮 smin 液相融接、全模块统一 WebGL 玻璃；固定清透配方，全材质始终满血运行，仅在不支持 WebGL2 时退回 CSS 玻璃。"],
                        ["<code>sliderlock.js</code>", "设置页滑条防误触对焦锁：方向锁区分滚页/横滑，纵向滚动不改滑条数值，横向对焦高亮并按相对位移调值。"],
                        ["<code>oss.js</code>", "设置里的「开源项目与许可」独立专页模块 <code>KB.oss</code>：渲染本体/UI 参考/音效三组卡片与 14 位实际使用音效录制者名单，懒加载 <code>licenses/</code> 下许可证全文。"],
                        ["<code>main.js</code>", "面板总装胶水（最大，约 160KB）：顶栏按钮与抽屉、连接流程、设置页 15 个分区、编辑托盘长按拖放与 <code>KB.paintPreview</code> 联动、五合一详细设置 <code>fivePanel</code>、<code>KB.buzz</code> 震动、<code>KB.loadPresets</code> 缓存、<code>KB.layersPanel</code> 抽屉、<code>KB.fs</code> 全屏、<code>KB.perf</code> 性能档、<code>KB.UI_VER</code> 热刷新比对、<code>KB.board</code>/<code>KB.link</code> 调试句柄。"],
                    ])
                    + H4("web 根目录、安卓壳、官网与工具目录")
                    + UL([
                        "<strong><code>web/app.html</code></strong>：真正的面板页面（含 18 处构建号引用：1 处 CSS <code>?v=</code>、<code>&lt;span id=&quot;ver&quot;&gt;</code>、16 处 JS <code>?v=</code>，含新增的 <code>liquid.js</code> 与 <code>oss.js</code>）。<strong><code>web/index.html</code></strong>：外壳页，用 iframe 嵌 <code>app.html</code>，负责 iOS 全屏 meta、手动 90° 旋转和 <code>var VER</code> 防缓存随机参数。<code>app110.html</code>/<code>app113.html</code> 是历史留存副本，不要当主入口改。",
                        "<strong><code>web/audio/</code></strong>：20 个 CC0 1.0 固定音效 mp3（约 70 KB，每个操作固定一个样本不随机）；<strong><code>web/licenses/</code></strong>：开源与音效许可证原文（Apache-2.0、CC0-1.0、Unlicense、THIRD_PARTY_NOTICES、AUDIO_CREDITS），随 zip 自动打包并由 <code>_static</code> 直接提供。<strong><code>web/modes.json</code></strong>：14 组共 132 项混合模式静态库，由后端自动采集脚本从 Krita 真实下拉框导出，供图层模块直接读取而不用每次现问 Krita。<strong><code>web/icons/</code></strong>：从 Krita 原生控件导出缓存的图标 PNG。",
                        "<strong><code>android/</code></strong>：<code>MainActivity.java</code>、<code>AndroidManifest.xml</code>、无 Gradle 打包脚本 <code>build.sh</code> 与签名 keystore 目录（keystore 已进 <code>.gitignore</code> 不入库）。",
                        "<strong><code>docs/</code></strong>：GitHub Pages 源目录（注意仓库根的 <code>site/</code> 是早期废弃草稿，别改错地方）。含 <code>index.html</code>（官网首页，<code>#updates</code> 锚点被 APP 引用）、<code>manual.html</code>（用户版，id 全 <code>u-</code>）、<code>developer.html</code>（本文，id 全 <code>d-</code>）、<code>changelog.html</code>、<code>harmony.html</code>、<code>ios.html</code>、<code>PROTOCOL.md</code>、<code>DOC_RULES.md</code>、连接指南与 <code>assets/</code> 图片。<code>docs/wuheyi/</code> 是五合一早期试样页与试样稿，为保留历史外链原样保留，不作正式规格依据。",
                        "<strong><code>tools/</code></strong>：<code>build_docs.py</code>、<code>docgen/</code>（两套文档的 Python 生成器源码）、<code>check_docs.py</code>（文档守门校验）、<code>check_plugin.py</code>（离线 Qt 桩 13 步冒烟）、<code>devserver.py</code>（Mock 前端开发服务）、<code>freeze_layout.py</code>（四态布局冻结 <code>v:4</code>）、<code>cdp_lib.mjs</code>（无头 Chrome CDP 测试库）。<strong><code>tools/smoke.py</code> 是早期直接打真机 8765 改画布/图层的脚本，日常严禁对真机运行</strong>。",
                    ])
                ),
            },
        ],
    }

    ch2_rows = [
        ("View 设颜色死活不变、也不报错", "<code>foreGroundColor</code> 中间是大写 G；sip 属性名写错成 <code>foregroundColor</code> 时静默失败不抛异常", "<a href=\"#d-be-color\">颜色读写：大小写与 ManagedColor →</a>"),
        ("前景色直接当 QColor 用全读 0 / 类型报错", "Krita <code>View.foregroundColor()</code> 返回的是 <code>ManagedColor</code>（含 KoColorSpace 与原始字节），不是 QColor", "<a href=\"#d-be-color\">ManagedColor 正确转换方式 →</a>"),
        ("HSV/HSL 算色和桌面选择器对不上", "网上通用公式和 Krita <code>KoColorConversions.cpp</code> 的 HSY 权重、HSI 几何定义不一致", "<a href=\"#d-be-color\">按 KoColorConversions.cpp 移植 →</a>"),
        ("历史色「点一下就进」「清空后又回来」", "原生历史是「非橡皮真画一笔才入史」；清空列表前 Qt 有 0.35s 内的假空表重绘窗口", "<a href=\"#d-be-history\">历史色状态机与防假清 →</a>"),
        ("<code>Palette.save()</code> 永远返回 False", "Krita Python 的 Palette.save 只拿相对路径导致写盘失败；要用 KoColorSet 写盘 + 自写 .gpl 兜底", "<a href=\"#d-be-palfile\">色板 .gpl 读写 →</a>"),
        ("手机新建了色板，电脑下拉框里没有", "Krita 只在启动时扫描一次 palettes 目录（<code>resources(\"palette\")</code> 是启动快照），Python 无 reload 入口", "<a href=\"#d-be-palfile\">色板下拉快照限制 →</a>"),
        ("遍历 <code>resources(\"preset\")</code> 报 AttributeError", "它返回的是 dict，直接 <code>for r in res</code> 拿到的是字符串键名不是 Resource", "<a href=\"#d-be-presets\">预设索引必须遍历 .values() →</a>"),
        ("按一下橡皮擦，原笔刷变不回擦除混合模式", "<code>bnEraser</code> 按钮改的是当前笔刷预设的擦除模式；原生 E 键是 <code>eraser_preset_action</code>", "<a href=\"#d-be-eraser\">橡皮擦的三个概念 →</a>"),
        ("Mock 模式点橡皮擦抛 TypeError", "<code>MockBackend._app_cmd</code> 签名多写了形参，而路由统一只传 action 一个参数（#75 已修）", "<a href=\"#d-be-eraser\">#75 Mock 签名对齐 →</a>"),
        ("图层拖进组再拖出来，位置没变缩进不更新", "图层 <code>revision</code> 哈希如果没算 <code>depth</code>，跨级移动但同级下标不变时不会触发重推", "<a href=\"#d-be-layers-base\">revision 为什么必须含 depth →</a>"),
        ("空图层组被当成普通像素层", "只判 <code>type()==grouplayer</code> 不够稳，还需补查 <code>childNodes()</code>；遍历 <code>childNodes</code> 本身是底→顶序要 <code>reversed</code>", "<a href=\"#d-be-layers-base\">UUID、倒序与空组 →</a>"),
        ("图层移动后总是跑到最顶上，<code>above</code> 不生效", "真实 .kra 文档里 <code>addChildNode(node, above)</code> 的 above 常被忽略，同父重复 add 还是空操作", "<a href=\"#d-be-layers-move\">先摘再挂、从底到顶重摞法 →</a>"),
        ("图层移动把同一层挂了两次 / 顺序乱", "同父未 <code>removeChildNode</code> 直接 add 是空操作或乱序；必须先从旧父摘除再往新位置挂", "<a href=\"#d-be-layers-move\">移动三连坑 →</a>"),
        ("合并图层后接口返回 False 以为失败了", "<code>mergeDown()</code> 语义是保留下层删本层，返回值常是 False；#75 前误信返回值误报失败", "<a href=\"#d-be-merge-undo\">mergeDown 真相与结果比对 →</a>"),
        ("多选合并图层顺序乱了 / 撤销一下只撤了一半", "合并会往撤销栈塞两条记录；要从最下一对开始循环重读子节点，撤销靠下一拍序列比对补第二刀", "<a href=\"#d-be-merge-undo\">一次 Ctrl+Z 撤销回位机制 →</a>"),
        ("后台改混合模式下拉框 index 界面变了画布没变", "只调 <code>setCurrentIndex</code> 不发用户激活信号，还有 <code>KisSignalCompressor</code> 延迟 100ms", "<a href=\"#d-be-modes\">activated.emit + 等压缩器 →</a>"),
        ("多文档时平移画布只推得动第一个文档", "在全局找滚动条会搜到别的 MDI 窗口；必须限定在当前 <code>QMdiArea.activeSubWindow()</code> 子树内找", "<a href=\"#d-be-pan\">388 个滚动条里找对那两条 →</a>"),
        ("<code>Krita.instance().icon(name)</code> 大量返回空图标", "很多工具箱图标不在通用 icon theme 名下；要从 KisLayerBox 等真实 QToolButton 抠 <code>btn.icon()</code>", "<a href=\"#d-be-icons-focus\">原生图标导出 →</a>"),
        ("工具选项偶发 RuntimeError 把整个面板拖死", "切工具时 Qt 控件 C++ 对象被析构，Python 壳调 <code>metaObject()</code> 抛错；没包保护会中断 12Hz snapshot", "<a href=\"#d-be-toolkit\">弱引用查活与 _toolkit_state_safe →</a>"),
        ("Qt setter 设了值，Krita 就是不认", "很多 Krita 参数只在用户点击/信号链里更新：要走 <code>click()</code>、<code>editingFinished.emit()</code>、<code>w.clicked.emit(idx)</code>", "<a href=\"#d-be-toolkit\">为什么模拟点击而非只调 setter →</a>"),
        ("切工具后新滑条莫名锁死或选项串页", "Qt 复用旧控件指针地址导致 uid 相同；且旧版前端 <code>reconcileRows</code> 换 schema 时旧节点没被删，攒成孤儿叠加", "<a href=\"#d-be-toolkit\">uid 复用与 #145 串页修复 →</a>"),
        ("toolkit 所有单选行 id 全都一样", "旧版 <code>_topt_pack_row</code> 给 radios 段拼 <code>s.get('uid')</code>，而 radios 段只有 items 没有 uid（拼出 <code>radios:None</code>）", "<a href=\"#d-be-toolkit\">行签名 id 去重修复 →</a>"),
        ("<code>topt.set</code> 偶发改到切走的工具参数", "Krita 把切走的工具选项控件隐藏缓存而非销毁，<code>alive(w)</code> 仍为 True；迟到节流包会写进隐藏控件", "<a href=\"#d-be-toolkit\">可见性守卫 isVisibleTo(root) →</a>"),
        ("手机拖滑条越拖越慢、松手还在自己跑", "在 move 里同步 <code>wait=True</code> 或重试中间帧，导致主线程队列积压过期坐标；应 Throttle 只留最新值且不带 id", "<a href=\"#d-arch-dataflow\">端到端数据流与 Throttle →</a>"),
        ("<code>ack ok:true</code> 到了画布却还没变", "<code>later</code> 异步 ack 只代表「已塞进 Pump 队列」，不代表主线程已经执行完", "<a href=\"#d-proto-frame\">id/ack 与 later 异步真相 →</a>"),
        ("布局初始化后一个模块都不渲染", "<code>Board.load()</code> 在 WS <code>welcome</code> 下发 <code>registry</code>（<code>KB.REGISTRY</code>）之前跑了", "<a href=\"#d-fe-registry\">注册表下发与挂载时机 →</a>"),
        ("改完手机面板代码，手机上一点变化都没有", "WebView / 主屏幕书签死缓存 + <code>state.ui</code> 是 layers.js 的整数秒 mtime，同一秒内连续 touch 整数部分不变", "<a href=\"#d-shell-index\">VER/no-store/ui mtime 三件套 →</a>"),
        ("换了个 IP 或端口重连，手机布局丢了", "localStorage 按 origin（协议+IP+端口）隔离；需靠后端 <code>POST /layout</code> 落盘 + <code>remoteAt &gt; localAt</code> 恢复", "<a href=\"#d-fe-storage\">PC 布局双写策略 →</a>"),
        ("横屏手机只提示「请旋转设备」，用户锁旋转卡死", "系统锁方向时提示转设备等于把用户锁死；必须有手动顺/逆时针旋转 90° 入口，有原生桥时防双旋转互掐", "<a href=\"#d-shell-index\">外壳手动旋转 activeRot →</a>"),
        ("把圆形取色器做成「方块裁圆」或分段径向缩放", "裁圆取不到四角 S100/V100 纯色；<code>max(|x|,|y|)</code> 分段径向映射在 45° 对角线有折痕——要用椭圆网格映射", "<a href=\"#d-fe-geo\">Procreate 椭圆网格映射 →</a>"),
        ("三角形取色器又瘦又小 / 底边色相漂到别的色", "误按「内接正方形缩一圈」算 rIn；底边靠近黑色低色度区直接外推 h 会色相漂移，需重心混 RGB 再反解加色度门槛", "<a href=\"#d-fe-geo\">三角几何与防色相漂移 →</a>"),
        ("电脑前景色 16.5 到手机变 16，或 500 大小带小数", "后端若 int 截断会丢小数；前端全范围取整又违背大笔刷手感——后端 round(v,2)，前端以 20 为界取整", "<a href=\"#d-fe-geo\">笔刷大小精度与 20 取整 →</a>"),
        ("刚调完颜色长按颜色球吸色，吸回来的色不变", "本机颜色入站锁 <code>locks.color</code>（700ms）还没到期，把吸色结果回包挡在门外了；吸色前必须 <code>locks.color = 0</code>", "<a href=\"#d-fe-sync\">入站锁与吸色清锁 →</a>"),
        ("一度把出站也改成松手才发，电脑画布不跟手", "用户拍板的语义是「电脑端一直实时同步，Kriboard 是接收在松手后」——锁只能锁入站，不能锁出站", "<a href=\"#d-fe-sync\">同步演进史（用户亲自把关） →</a>"),
        ("pointer capture 之后 <code>e.target.closest()</code> 找不到原按钮", "指针捕获后 <code>e.target</code> 变成捕获外层元素；要在 down 时自记 <code>downIdx</code>/<code>downSlot</code> 或 elementFromPoint", "<a href=\"#d-fe-touch\">Pointer Events 底层三律 →</a>"),
        ("滑动途中改 <code>touch-action</code> 完全没用 / preventDefault 无效", "<code>touch-action</code> 在 pointerdown 时锁定；<code>touchmove</code> 监听默认 passive 必须显式 <code>{passive:false}</code>", "<a href=\"#d-fe-touch\">触控三律与 400ms 防合成点击 →</a>"),
        ("Toolkit 小规格滑不动、滑完第一次轻点没反应（#78）", "<code>pointermove</code> 上多余 <code>preventDefault</code> 让 Chromium 标记手势已消费不再合成 click；不能用固定时间窗吞 click 误伤下次点击", "<a href=\"#d-fe-scroll\">30ms 原生 click 兜底与手势状态窗 →</a>"),
        ("切工具后右栏多出「位置/旋转/缩放/斜切」胶囊叠加（#145）", "前端 <code>reconcileRows</code> 同 key 换 schema 时只更新 nextMap 引用不删旧节点，且 activeChanged 因 pendingTool 副作用恒 false", "<a href=\"#d-fe-scroll\">reconcileRows 引用清理修复全案 →</a>"),
        ("音效第一下特别轻/哑，后面几下又偏响", "<code>DynamicsCompressor</code> 头 100ms 压缩约 12dB，且 Chrome 默认补偿增益约 ×1.63 导致音量算不准", "<a href=\"#d-audio-limiter\">软削波 WaveShaper 替代方案 →</a>"),
        ("拔星星连续取色音在蓝牙/兼容层上越拖越慢半拍", "连续触发音在系统大音频缓冲下排队积压；提供「抬手响」降级键 <code>kriboard.dragsfx.v2</code>", "<a href=\"#d-audio-setting\">抬手响降级原理 →</a>"),
        ("APK 在 aapt2 阶段崩溃、JAVA_HOME 找不到", "项目路径含中文触发 aapt2 崩溃，需复制到 <code>C:\\kb_build</code>；<code>.bat</code> 要 Windows 反斜杠 JAVA_HOME；打包要在 Git Bash 跑", "<a href=\"#d-android-build\">build.sh 七步与路径坑 →</a>"),
        ("插件 zip 导入 Krita 失败或目录层级不对", "多套了一层外层目录；或 Python zipfile 没写显式目录条目 <code>ZipInfo</code>，Krita plugin_importer 靠目录项建目录", "<a href=\"#d-android-zip\">zip 平级结构与目录项规范 →</a>"),
        ("WebView 报错回调里直接 destroy 导致原生崩溃", "在 WebView 回调栈内销毁自身触发 C++ 重入崩溃，必须用 <code>post</code> 把 destroy 放到下一轮消息循环", "<a href=\"#d-android-conn\">安卓连接与错误页安全 →</a>"),
        ("8765 连不上、手机上显示的端口变成 8766", "端口占用自动 +1 避让（最多试 12 个到 8776），且 <code>allow_reuse_address=False</code> 防双进程抢端口；去看地址小窗实际端口", "<a href=\"#d-arch-nolib\">端口顺延与防抢绑定 →</a>"),
        ("改了 <code>backends.py</code> 发 <code>sys.reload</code> 后部分行为还是旧的", "<code>sys.reload</code> 只新建 KritaBackend 换 <code>self.backend</code>，<code>MODULE_REGISTRY</code>、<code>_ops</code>、HTTP handler、Extension 旧引用都没换", "<a href=\"#d-be-cleanup75\">热重载边界与重启对照表 →</a>"),
        ("在 GitHub 仓库里搜 22 个图层调试命令想调它们", "那 22 个是一次性探针不是公开 API（含真改图层的 mergetest/diagmove），默认关闭需 <code>KRIBOARD_LAYER_PROBES=1</code>", "<a href=\"#d-proto-paramset\">layer.* 正式 4 命令与探针隔离 →</a>"),
        ("跑 <code>python tools/smoke.py</code> 把真机文档图层改了", "smoke.py 是早期直连 8765 对真实 Krita 做改参/建删图层的冒烟脚本，不是离线测试！离线要用 check_plugin.py", "<a href=\"#d-test-offline\">离线测试与真机保护红线 →</a>"),
    ]

    ch2 = {
        "id": "d-map-pitfalls",
        "title": "全书踩坑索引：40+ 个最反直觉的坑一页速查",
        "kw": ["踩坑索引", "速查表", "反直觉", "坑", "静默失败", "避坑"],
        "intro": P(
            "这一章不给新机制，专门当「字典目录」用。下面这 47 个坑全是项目一路走过来真踩过、真被用户抓包过、或者对着源码逐行核实出来的反直觉现场。"
            "改代码前、调 bug 查到怀疑人生时，先来这张表扫一眼有没有你的症状——最后一列直接跳去对应章节看完整故事和源码级解法。"
        ),
        "body": T(["坑名 / 现象", "真正原因（一句话说透）", "正确解法与跳转"], ch2_rows, ["26%", "37%", "37%"])
        + CO("tip", "为什么这张表值得放在第 2 章而不是附录？",
             P("因为这个项目最贵的经验不是「怎么写一个按钮」，而是那些<strong>你按常理推断绝对不会错、但 Krita 和浏览器偏偏就不按常理来</strong>的地方。"
               "比如 setter 不发信号、mergeDown 返回 False、foreGroundColor 大写 G、rgba 模型只有 3 个通道——提前花十分钟扫一遍，能省掉你好几个通宵。")),
    }

    return [ch1, ch2]
