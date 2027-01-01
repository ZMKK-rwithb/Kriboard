# -*- coding: utf-8 -*-
"""开发者文档第 2 卷：第 3 章 通信协议完整参考（WebSocket + HTTP）。协议表用 AST 现场解析 server.py。"""
import ast
import os

from .htmlkit import P, UL, OL, H4, T, CO, CODE, CARDS, NEW, DEVTAG, esc


def extract_ws_ops():
    """从 krita/kriboard/server.py 的 _build_ops 字典现场提取 (key, mode, expr)，保证表永远跟源码一致。"""
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    srv_path = os.path.join(root, "krita", "kriboard", "server.py")
    with open(srv_path, encoding="utf-8") as f:
        src = f.read()
    tree = ast.parse(src)
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name == "_build_ops":
            for sub in ast.walk(node):
                if isinstance(sub, ast.Return) and isinstance(sub.value, ast.Dict):
                    rows = []
                    for k_node, v_node in zip(sub.value.keys, sub.value.values):
                        key = ast.literal_eval(k_node)
                        expr = ast.get_source_segment(src, v_node).replace("\n", " ")
                        if key == "color.set":
                            mode = "条件分流（HSX 同步 / rgb 异步）"
                        elif "wait=True" in expr:
                            mode = "同步 wait=True"
                        elif "later(" in expr or "layer_set(" in expr or "brush(" in expr:
                            mode = "异步 later 入队"
                        else:
                            mode = "框架内部方法"
                        rows.append((key, mode, expr))
                    return rows
    raise RuntimeError("未找到 _build_ops 的 return 字典")


# 36 个 op 的中文说明与 args 载荷说明（中文描述允许带 <code> 标签）
OP_CN = {
    "state.get": ("—", "同步拉取完整状态快照 <code>b.snapshot()</code>（含 toolkit），返回真实状态字典"),
    "layers.get": ("—", "同步获取图层树 <code>b.layers()</code>，返回 <code>{revision, list, active}</code>"),
    "actions.get": ("—", "同步获取 Krita 可执行动作列表 <code>b.actions()</code>（<code>[{id, label}]</code>，动作条/高级选动作用）"),
    "brush.size.set": ("<code>v</code>", "快捷改笔刷大小 <code>b.brush_set('size', v)</code>，异步入队；上限同 _size_max"),
    "brush.opacity.set": ("<code>v</code>", "快捷改笔刷不透明度 <code>b.brush_set('opacity', v)</code>（0~100）"),
    "brush.flow.set": ("<code>v</code>", "快捷改笔刷流量 <code>b.brush_set('flow', v)</code>（0~100）"),
    "param.set": ("<code>id</code>, <code>v</code>", "<strong>最核心通用参数通道</strong> <code>b.param_set(id, v)</code>：6 个纯参数 + <code>pal.* / preset.* / layer.* / app.* / topt.*</code> 全走这里"),
    "params.get": ("—", "同步获取参数元数据列表 <code>b.params()</code>（<code>[{id, label, min, max, scale, unit}]</code>）"),
    "brush.step": ("<code>k</code>, <code>d</code>（默认 0）", "步进调节 <code>b.brush_step(k, d)</code>；借道高频已注册 op，<code>k</code> 为 <code>pan.x</code>/<code>pan.y</code> 时平移画布滚动条（免加新 op 免重启）"),
    "color.set": ("<code>model</code>+<code>vals</code> 或 <code>rgb</code>", "<strong>双通道</strong>：<code>model ∈ HSV/HSL/HSI/HSY</code> 且 <code>vals</code> 为 list → 同步 <code>b.color_set_hsx</code> 并回读真实色；否则异步 <code>later</code> 调 <code>b.color_set(rgb)</code>"),
    "canvas.pan": ("<code>dx</code>, <code>dy</code>", "抓手「画布直滚」平移：Bridge 先经 <code>_pan_later</code> 把同一拍内的多条 dx/dy 累加合批，再统一调一次 <code>b.canvas_pan(sx, sy)</code>（操作当前 MDI 子窗口的两条滚动条）"),
    "canvas.sim_hand": ("<code>phase</code>（start/move/end）, <code>dx</code>, <code>dy</code>, <code>sid</code>", "抓手「模拟空格鼠标」平移（由 <code>_sim_hand_op</code> 分发）：<code>start</code> 同步进 GUI 主线程（pump wait=True, timeout=1.5s）对焦当前画布、移光标到画布中心、按住 VK_SPACE，返回 <code>{ok, sim, center, space_sent}</code>；<code>move</code> 在收包线程直调 <code>b.sim_hand('move', dx, dy, sid=…)</code> 发系统级绝对坐标鼠标位移；<code>end</code> 入 GUI 线程松开空格并还原光标原位。<code>sid</code> 会话号不一致的旧 move/end 一律忽略"),
    "canvas.paninfo": ("—", "同步获取画布滚动条诊断信息 <code>b._pan_info</code>（调试平移用）"),
    "layer.select": ("<code>id</code>", "选中图层 <code>b.layer_select(id)</code>（id 推荐 UUID，兼容 path）"),
    "layer.opacity": ("<code>id</code>, <code>v</code>", "设置图层不透明度（内部走 <code>layer_set</code> 写 <code>opacity</code>）"),
    "layer.visible": ("<code>id</code>, <code>v</code>", "设置图层可见性（<code>visible</code> 布尔）"),
    "layer.mode": ("<code>id</code>, <code>v</code>", "设置图层混合模式（<code>mode</code> 内部字符串如 <code>normal</code>）"),
    "layer.rename": ("<code>id</code>, <code>v</code>", "重命名图层（<code>name</code> 字符串）"),
    "layer.locked": ("<code>id</code>, <code>v</code>", "锁定/解锁图层位置与编辑（<code>locked</code>）"),
    "layer.alpha": ("<code>id</code>, <code>v</code>", "锁定/解锁透明度（<code>alpha_locked</code>，锁 α）"),
    "layer.inherit": ("<code>id</code>, <code>v</code>", "设置继承透明度（<code>inherit_alpha</code>，蒙版式 α 继承）"),
    "layer.collapse": ("<code>id</code>, <code>v</code>", "折叠/展开图层组（<code>collapsed</code>）"),
    "layer.op": ("<code>op</code>, <code>id</code>", "图层单步操作 <code>b.layer_op(op, id)</code>：<code>op</code> ∈ <code>raise / lower / duplicate / merge / remove</code>"),
    "layer.add": ("<code>kind</code>（可选）", "新建图层 <code>b.layer_add(kind or 'paintlayer')</code>：<code>kind</code> 为 <code>paintlayer</code> 或 <code>grouplayer</code>"),
    "action.trigger": ("<code>id</code>", "触发 Krita 动作 <code>b.action_trigger(id)</code>（底层 <code>Krita.instance().action(str(id)).trigger()</code>；撤销 id 用 <code>edit_undo</code>，与 Ctrl+Z 同路）"),
    "focus.set": ("<code>on</code>", "开关电脑端专注模式 <code>b.focus(bool(on))</code>（隐藏 docker/最大化/藏任务栏）"),
    "sys.info": ("—", "同步获取系统与色彩空间目录 <code>b.info()</code>（含 <code>catalog: {models, depths, profiles}</code>）"),
    "sys.diag": ("—", "同步获取诊断与笔刷预设全量列表 <code>b.diag()</code>（含 <code>presets: {tags, items:[{name, tags, thumb}], cur}</code>）"),
    "sys.reload": ("—", "服务端内部方法 <code>self._reload()</code>：reload <code>native_color</code> 与 <code>backends</code> 并新建 KritaBackend（<strong>有限热重载</strong>，边界见后文警告）"),
    "sys.layers": ("—", "同步获取图层列表 <code>p.submit(b.layers, wait=True)</code>——<strong>与 <code>layers.get</code> 绑同一个后端方法</strong>，但在字典里是独立一行 key，旧 PROTOCOL 曾漏掉它"),
    "ui.icons": ("<code>names</code>（token 列表）", "批量同步导出原生图标 PNG dataURL <code>b.icons(names)</code>；token 形如 <code>tool:&lt;id&gt;</code>、<code>btn:&lt;uid&gt;</code>、<code>tab:&lt;uid&gt;:&lt;i&gt;</code>、<code>lblpm:&lt;uid&gt;</code>"),
    "ui.docker_icons": ("—", "同步获取 docker 面板图标集 <code>b.docker_icons()</code>"),
    "update.get": ("—", "框架内部方法：同步读当前更新检查缓存快照 <code>self.update_snapshot()</code>"),
    "update.check": ("—", "框架内部方法：唤醒后台更新线程立刻查一次 GitHub Releases <code>self._wake_update()</code>"),
    "update.ignore": ("<code>tag</code>（版本号），或 <code>clear:true</code> 取消忽略", "内置「忽略本次更新」（<strong>只记录版本号，绝不做任何发布动作</strong>）：<code>self._update_ignore(a)</code> 把被忽略的纯版本号原子写入 <code>~/.kriboard/update_prefs.json</code>，刷新缓存与 <code>updatecheck.apply_ignore</code> 算出的 <code>ignored</code>/<code>muted</code> 字段，并立即广播 <code>{t:'update'}</code> 给所有在线面板"),
    "pal.get": ("<code>id</code>（色板 id，或 <code>'*hist'</code>）", "同步按指定色板 id 只读取颜色 <code>b.palette_info(id)</code>，返回 <code>{id, name, n, colors(前64), ro, list}</code>。<strong>绝不改全局 <code>_pal_id</code>、不写 kritarc</strong>——五合一右侧色带与色板模块靠它各看各的色板、互不抢色板"),
}


def build_ops_rows():
    raw = extract_ws_ops()
    assert len(raw) == 36, "预期 _build_ops 有 36 个键，AST 实际提取到 %d 个" % len(raw)
    out = []
    for i, (key, mode, expr) in enumerate(raw, 1):
        assert key in OP_CN, "OP_CN 缺少指令中文说明: " + key
        args, desc = OP_CN[key]
        out.append([
            str(i),
            "<code>" + esc(key) + "</code>",
            esc(mode),
            args,
            desc,
            "<code>" + esc(expr) + "</code>",
        ])
    out.append([
        str(len(raw) + 1), "<code>ping</code>", "框架即时回复", "无（可带 <code>ts</code>）",
        "心跳/测链路延迟，服务端回 <code>pong</code>（<code>{t:'pong', ts}</code>），前端算 RTT 显示在顶栏 <code>#rtt</code>", "框架内处理（不在 _build_ops 字典里）",
    ])
    out.append([
        str(len(raw) + 2), "<code>hello</code>", "框架握手重连", "无",
        "客户端主动重新握手，服务端重发 <code>welcome</code> + <code>state</code>（断线重连恢复全量状态用）", "框架内处理（不在 _build_ops 字典里）",
    ])
    return out


def build():
    ops_table = T(
        ["#", "指令名 op", "执行模式", "args 字段", "用途与后端调用", "源码 handler 表达式"],
        build_ops_rows(),
        ["4%", "14%", "14%", "14%", "31%", "23%"],
    )

    ch = {
        "id": "d-protocol",
        "title": "通信协议完整参考（WebSocket + HTTP）",
        "kw": ["WebSocket", "HTTP", "协议", "op", "param.set", "state", "welcome", "layers", "CS_MODELS", "topt.set", "12Hz"],
        "intro": P(
            "这一章是给想自己写客户端、写脚本连 Kriboard，或者排查「我发了包电脑怎么没反应」的人看的完整协议字典。"
            "传输层只有一个端口（默认 <code>8765</code>）：普通 HTTP 请求走静态文件和 <code>/layout</code> 备份，"
            "带 WebSocket 升级的 <code>/ws</code> 路径走双向 JSON 消息。下面 36 个 <code>_build_ops</code> 指令不是手抄的，"
            "而是构建文档时用 Python <code>ast</code> 模块现场解析 <code>server.py</code> 字典生成的——以后源码加 op，重跑构建表自动更新，"
            "<code>check_docs.py</code> 也会拿同一份 AST 键集合逐 key 核对文档和 <code>PROTOCOL.md</code>，漏一个就报错。"
        ),
        "subs": [
            {
                "id": "d-proto-frame",
                "title": "连接握手、JSON 帧格式、id/ack 与 later 的异步真相",
                "kw": ["握手", "ws://", "JSON", "id", "ack", "later", "ping", "pong", "hello", "RTT"],
                "body": (
                    P("WebSocket 地址是 <code>ws://&lt;电脑IP&gt;:&lt;端口&gt;/ws</code>（例如 <code>ws://192.168.1.102:8765/ws</code>）。"
                      "所有业务消息都是 UTF-8 JSON 文本帧。连上 TCP 并完成 HTTP Upgrade 握手后，服务端会<strong>立刻主动推两条消息</strong>："
                      "<code>welcome</code>（模块注册表、参数元数据、四态定义、版本号等）和初始 <code>state</code>（全量状态快照），不需要客户端先发什么暗号。")
                    + H4("客户端 → 服务端：两种发法")
                    + CODE("""// 1) 带 id 的请求帧：服务端处理完一定回一条 ack，前端 link.cmd() 靠 id 配对 Promise
{"op": "state.get", "id": 42, "args": {}}

// 2) 不带 id 的高频帧：服务端不回 ack，直接执行或入队，前端发完就走
{"op": "param.set", "args": {"id": "brush.size", "v": 16.5}}""")
                    + H4("服务端 → 客户端：回执与主动推送帧")
                    + T(["帧 <code>t</code>", "触发时机 / 频率", "结构与要点"], [
                        ["<code>welcome</code>", "WS 握手成功立即推；收到 <code>hello</code> 也重发", "<code>{t:'welcome', mock, port, plugin, modes, params, registry}</code>。<code>registry</code> 是模块注册表，<strong>前端必须等它落到 <code>KB.REGISTRY</code> 才能跑 <code>Board.load()</code></strong>"],
                        ["<code>state</code>", "初始一次 + 运行期 <strong>12Hz</strong>（每秒 12 次）", "笔刷、颜色、色板、预设、toolkit、UI 时间戳等轻量快照，字段详见 <a href=\"#d-proto-push\">下一节全字段字典</a>"],
                        ["<code>layers</code>", "仅当图层 <code>revision</code> 哈希变化时", "<code>{t:'layers', revision, list, active}</code>；静止时一帧都不推"],
                        ["<code>ack</code>", "仅回复带 <code>id</code> 的请求", "<code>{t:'ack', id:原id, ok:true/false, ret:返回值}</code> 或失败时 <code>{t:'ack', id, ok:false, err:'错误信息'}</code>"],
                        ["<code>pong</code>", "收到客户端 <code>ping</code> 后回", "<code>{t:'pong', ts}</code>；前端用当前时间减 ts 算往返延迟 RTT 显示在顶栏 <code>#rtt</code>"],
                        ["<code>update</code>", "后台更新检查有结果时推送", "更新信息字典（<code>version</code>、更新性质 <code>kind</code>、摘要、<code>hasUpdate</code>、<code>ok</code> 等）"],
                    ])
                    + CO("warn", "最大的误会：「收到 ack ok:true，Krita 是不是已经改完了？」——不是！",
                         P("看服务端 handler 表达式里有没有 <code>wait=True</code> 就能区分："))
                    + UL([
                        "<strong>同步（<code>p.submit(fn, wait=True)</code>）</strong>：网络线程把任务交给主线程泵后<strong>真的阻塞等它跑完</strong>，拿到 <code>fn()</code> 的真实返回值放进 <code>ack.ret</code> 才回包。"
                        "适合读数据（<code>state.get</code>、<code>layers.get</code>、<code>sys.info</code>、<code>sys.diag</code>）以及必须回读确认的 <code>color_set_hsx</code>。",
                        "<strong>异步（<code>later(fn)</code>，即 <code>p.submit(fn)</code> 默认 <code>wait=False</code>）</strong>：只把 <code>fn</code> 塞进 Krita 主线程执行队列就立刻返回，随后发出 <code>ack ok:true</code>。"
                        "所以如果你给 <code>brush.size.set</code> 或 <code>param.set</code> 带上 <code>id</code>，收到的 <code>ack</code> <strong>只代表「排队成功」，不代表画布已经画完</strong>。"
                        "Krita 主线程正忙着渲染大图时，队列里排在你前面的任务可能还没执行。要知道真实落地结果，应该看随后的 12Hz <code>state</code> 广播，而不是把异步 ack 当成同步完成回调。",
                    ])
                    + P("<strong>断线重连怎么做</strong>：前端 <code>transport.js</code> 负责自动重连，重连握手成功后发 <code>hello</code>（或直接收服务端握手后主动推的 <code>welcome</code>），"
                        "拿到新的 <code>registry</code> 和初始 <code>state</code> 覆盖本地缓存状态即可。重连期间用户拖动的无 <code>id</code> 帧发不出去就丢掉了——这正是「高频可丢、状态最终一致」设计的一部分，重连后靠 12Hz 状态重新对齐。")
                ),
            },
            {
                "id": "d-proto-ops",
                "title": "全部 38 个客户端指令对照表（36 个 _build_ops + ping / hello）",
                "kw": ["38 个指令", "36 个 op", "sys.layers", "color.set", "brush.step", "action.trigger", "AST"],
                "body": (
                    P("下表由 <code>tools/docgen/dev_part2.py</code> 在每次运行 <code>build_docs.py</code> 时读取 <code>server.py</code> 现场生成。"
                      "前 33 行来自 <code>_build_ops</code> 字典的 key 与源码表达式，第 34、35 行是框架层单独截获处理的 <code>ping</code> 和 <code>hello</code>（所以你在 <code>_build_ops</code> 里找不到它们）。")
                    + ops_table
                    + H4("查这张表时最容易看岔的几行，单独拎出来说")
                    + UL([
                        "<strong><code>layers.get</code> 与 <code>sys.layers</code> 是双胞胎</strong>：两者 handler 一模一样，都是 <code>p.submit(b.layers, wait=True)</code>。"
                        "<code>sys.layers</code> 是历史遗留/内部兼容用的别名 key，但在 <code>_build_ops</code> 字典里它确实占独立一行，外部开发者查表时应该认识它（旧版 PROTOCOL 就因为只按功能列清单漏掉了它）。",
                        "<strong><code>color.set</code> 不是简单的「异步写颜色」</strong>：它的表达式是一个辅助函数名 <code>color_set</code>，函数内部判断 "
                        "<code>model in ('HSV','HSL','HSI','HSY') and isinstance(a.get('vals'), list)</code>：满足就走 <code>p.submit(..., wait=True)</code> 调 "
                        "<code>b.color_set_hsx(model, vals)</code> 并回读精确结果（异常不静默吞，直接回 <code>ack ok:false</code> 带 <code>err</code>）；不满足就走 <code>later(lambda: b.color_set(a.get('rgb')))</code> 异步写 RGB。",
                        "<strong><code>action.trigger</code> 撤销别乱造 op</strong>：协议里没有单独的 <code>edit.undo</code> op，撤销就是发 <code>action.trigger</code> 传 "
                        "<code>{id: 'edit_undo'}</code>，底层走 Krita 的 <code>edit_undo</code> QAction，跟用户在键盘按 Ctrl+Z 同一条路（这对合并图层「一次 Ctrl+Z 回位」很关键，见 <a href=\"#d-be-merge-undo\">撤销补刀机制</a>）。",
                        "<strong><code>brush.step</code> 除了调笔刷参数还能平移画布（兼容保留）</strong>：因为给 <code>_build_ops</code> 加新 key 就必须改 <code>server.py</code> 并完全重启 Krita，"
                        "当年做抓手平移时不想让用户为加一个 op 重启丢掉未保存的画，就借用了这个已注册的步进通道：<code>k</code> 传 <code>'pan.x'</code> 或 <code>'pan.y'</code> 时后端分流去操作滚动条。"
                        "当前仓库本地源码（20261231-151）里前端 <code>handModule</code> 已改走单条 <code>canvas.pan {dx, dy}</code>（1219 起就有该 op），后端把 <code>brush.step</code> 的 <code>pan.x/pan.y</code> 与 <code>canvas.pan</code> 统一送进 <code>Bridge._pan_later</code> 合帧累加器（非 pan 的 <code>brush.step</code> 照旧走 <code>b.brush_step</code>），避免两次 8ms 抽干之间堆进几十次 scrollbar.setValue 把画布 QPaintEvent 挤到松手后才画。",
                    ])
                ),
            },
            {
                "id": "d-proto-push",
                "title": "服务端主动推送帧全字段字典（welcome / state / layers / update）",
                "kw": ["welcome", "state", "12Hz", "state_hz", "ui mtime", "layers", "revision", "thumb", "update"],
                "body": (
                    H4("1. welcome 帧（连接初始化契约）")
                    + T(["字段", "类型与内容", "前端怎么用 / 注意"], [
                        ["<code>mock</code>", "布尔", "当前是不是 MockBackend（<code>devserver.py</code> 假数据模式为 true）"],
                        ["<code>port</code>", "整数", "服务端实际监听的端口（可能从 8765 顺延到了 8766）"],
                        ["<code>plugin</code>", "字符串", "<code>PLUGIN_VERSION</code>，当前为 <code>0.0.2-beta-enhance-1219</code>"],
                        ["<code>modes</code>", "对象", "四态网格定义（手机竖/横、平板横/竖的列数行数等）"],
                        ["<code>params</code>", "数组", "参数元数据 <code>[{id, label, min, max, scale, unit}]</code>，初始化旋钮/滑块量程用"],
                        ["<code>registry</code>", "对象/数组", "<strong>服务端 <code>MODULE_REGISTRY</code> 模块注册表</strong>。前端 <code>KB.applyRegistry</code> 合并进 <code>KB.REGISTRY</code> 后必须重渲染布局；<strong>在收到它之前调 <code>Board.load()</code> 会一个模块都画不出来</strong>"],
                    ])
                    + H4("2. state 帧（12Hz 心跳快照）")
                    + CO("warn", "频率是 12Hz（state_hz = 12），不是旧稿写的每秒 8 次",
                         P("旧版 <code>PROTOCOL.md</code> 把状态推送频率写成了每秒 8 次，那是早期数值，源码里 <code>Bridge</code> 默认参数早已是 <code>state_hz=12</code>。"
                           "为什么不是越高越好？因为人眼对数值跳动 12fps 已经很顺，而「滑条跟不跟手」主要靠手指按下瞬间的<strong>前端本地渲染</strong>，网络 state 只负责事后校准。"
                           "把频率继续往上加，只会多耗 CPU 去序列化 toolkit 的几十个 Qt 控件，对手感收益很小。"))
                    + T(["字段名", "含义与结构", "来源与坑点提示"], [
                        ["<code>brush</code>", "当前笔刷参数字典（<code>size</code>、<code>opacity</code>、<code>flow</code>、<code>rotation</code> 等，size 保留两位小数）", "<code>View</code> 当前笔刷值；注意 Krita 笔刷旋转需笔尖支持旋转动态才读得到非零值"],
                        ["<code>params</code>", "6 个纯参数当前值字典（<code>brush.size</code>、<code>brush.opacity</code>、<code>brush.flow</code>、<code>brush.rotation</code>、<code>canvas.rotation</code>、<code>canvas.zoom</code>）", "供绑定了 <code>param.id</code> 的旋钮/滑块读值；其中 <code>canvas.zoom</code> 是已换算成界面百分比的画面缩放值"],
                        ["<code>range</code>", "参数当前量程范围（例如 <code>size: [1, _size_max]</code>、<code>zoom: [5, 3200]</code>）", "前端 <code>readRange</code> 用 <code>pid.split('.')[1]</code> 作键查这里（<code>canvas.zoom</code> → <code>range.zoom</code>），查不到才退回 <code>PARAMS</code> 里的 min/max"],
                        ["<code>color</code>", "前景色（十六进制或 RGB 显示色）", "经画布色彩空间转换后的安全显示色"],
                        ["<code>color_ok</code>", "布尔：当前前景色通道是否可正常读取", "某些特殊文档色彩模式/无文档状态下可能为 false，前端据此不报错死刷"],
                        ["<code>color_hsx</code>", "原生 HSX 浮点回读值", "来自原生精确通道，给 HSV/HSL 类滑块做精确对齐"],
                        ["<code>color_rgbf</code>", "原生 RGB 0~1 浮点三元组", "绕开 8-bit 量化误差，高精度同步用"],
                        ["<code>native_precise</code>", "布尔：原生浮点精确通道本次是否可用", "不可用时前端退回普通 <code>color</code> 显示"],
                        ["<code>foreground_depth</code>", "前景色位深字符串/标识", "配合色彩深度显示与换算"],
                        ["<code>focus</code>", "布尔：电脑端是否处于专注模式", "前端顶栏全屏/专注状态同步；前端点击时用乐观 UI 先切"],
                        ["<code>doc</code>", "当前文档信息（名字、宽、高等）", "无打开文档时为空或默认占位"],
                        ["<code>layers_rev</code>", "当前图层树 <code>revision</code> 哈希值", "前端比对 revision 判断要不要主动拉或应用新 <code>layers</code>"],
                        ["<code>active_layer</code>", "当前激活图层的 id（UUID）", "图层高亮用"],
                        ["<code>picker</code>", "电脑多功能拾色器（Advanced Color Selector）配置快照：<code>{raw, main, sub, mp, sp, model_raw}</code>，其中 <code>raw</code> 形如 <code>'1|0|7|0'</code>", "读自 <code>kritarc</code> <code>[advancedColorSelector] colorSelectorConfiguration</code>。<strong>只作参考，手机取色模块用什么形状由模块自己的 opts 决定，不强制跟电脑 picker 走</strong>"],
                        ["<code>colorsel</code>", "前景色选择器配置：<code>{model, depth, profile, pct, hsx, use_hsx, alpha, gamma}</code>", "<code>model/depth/profile</code> 读自当前文档色彩空间，<code>hsx/use_hsx/pct</code> 读自 <code>kritarc</code> <code>[SpecificColorSelector]</code> 的 <code>UseHsx / HsxMode / UsePercentage</code>"],
                        ["<code>pal</code>", "色板与历史色快照：<code>{list, cur, colors, n, hist}</code>（<code>colors</code> 是当前色板前 64 色，<code>n</code> 是总色数，<code>hist</code> 是原生历史色数组）", "色板超过 64 色时 4×4 模块（一格四分最多 64 格）也只摆前 64 格，剩余靠 <code>n</code> 知道总数"],
                        ["<code>preset</code>", "当前笔刷预设名", "笔刷板高亮当前预设用"],
                        ["<code>toolkit</code>", "工具箱快照：<code>{activeTool, activeLabel, tools, options}</code>", "<code>activeTool</code> 是当前工具按钮的 objectName（例如 <code>KritaFill/KisToolGradient</code>，注意带分组斜杠前缀），<code>tools</code> 是左栏工具数组，<code>options</code> 是右栏反射行/段列表"],
                        ["<code>ui</code>", "前端热刷新令牌：<code>int(os.path.getmtime(web_root + '/js/layers.js'))</code>", "<strong>整数秒</strong>的文件修改时间！前端比对 <code>msg.ui !== KB.UI_VER</code> 不同就 <code>location.reload()</code>（见下方专框）"],
                    ])
                    + CO("why", "state.ui 热刷新机制：为什么 touch 的是 layers.js，而且不能在同一秒内连 touch 两次？",
                         P("<code>server.py</code> 每帧在状态包里塞的 <code>payload['ui']</code> 不是随手写的版本字符串，而是 "
                           "<code>web/js/layers.js</code> 文件 mtime 的<strong>整数秒</strong>（<code>int(os.path.getmtime(...))</code>）。"
                           "前端第一次收到只记下来（<code>KB.UI_VER</code>），以后哪次发现 <code>msg.ui</code> 跟它不等，立刻 <code>location.reload()</code> 重新拉页面，"
                           "配合 HTTP 的 <code>Cache-Control: no-store</code> 和新 <code>?v=构建号</code> 就把最新 JS/CSS 全拉下来了。")
                         + P("<strong>这里有个实操踩坑点</strong>：因为它是 <code>int()</code> 取整到秒的，如果你在 <strong>同一秒内连续 touch 两次</strong>，"
                             "mtime 小数部分变了但整数部分没变，手机端比对发现 <code>ui</code> 没变就<strong>不会刷新</strong>！"
                             "（本项目在 2026-12-24 热部署 <code>toolkit.js</code> 时专门处理过这一点：部署脚本把 layers.js 的 mtime 设成 <code>max(当前时间+2, 旧mtime+2)</code>，保证整数秒一定跳变。）"))
                    + H4("3. layers 帧（增量图层列表）")
                    + P("结构是 <code>{t:'layers', revision, list, active}</code>。只有 <code>revision</code> 滚动哈希变了才推。"
                        "这里给你纠一个连旧资料都写含糊的细节——<strong>线上每行图层对象的字段数不是固定 15 个</strong>：")
                    + UL([
                        "<strong>13 个固定字段</strong>：<code>id</code>（<code>node.uniqueId().toString()</code> 的 UUID，读不到才退回 <code>path</code> 下标路径）、<code>path</code>（如 <code>'0/2'</code> 原始下标路径）、<code>depth</code>（从 0 起的缩进深度）、"
                        "<code>name</code>、<code>visible</code>、<code>opacity</code>（0–100 百分比整数）、<code>mode</code>（混合模式内部串如 <code>normal</code>）、<code>group</code>（布尔是否组）、"
                        "<code>locked</code>、<code>alpha_locked</code>、<code>inherit_alpha</code>、<code>collapsed</code>、<code>type</code>（如 <code>paintlayer</code>/<code>grouplayer</code>）。",
                        "<strong><code>active</code> 不在每行里</strong>：后端遍历收集时确实会给激活行临时打 <code>item['active']=True</code>，但 <code>layers()</code> 打包返回前会把它 <code>row.pop('active', None)</code> 摘出来，"
                        "汇总成帧顶层的 <code>active</code>（激活层 id 字符串）。所以拿每行的 <code>row.active</code> 是 undefined，要拿外层 <code>msg.active</code>。",
                        "<strong><code>thumb</code> 只给前 24 层挂</strong>：<code>_attach_thumbs</code> 里写死了 <code>limit = 24</code>，只给列表前 24 层调 <code>node.thumbnail(48, 48)</code> 转成 48×48 PNG dataURL 填进 <code>row['thumb']</code>，"
                        "再往下的行不附带 <code>thumb</code>（省掉一次几十上百次 Qt 缩略图渲染，手机端对没 thumb 的行用占位/类型图标兜底即可）。",
                    ])
                    + P("<strong>调试小窍门</strong>：后端每次执行 <code>layers()</code> 都会顺手往 <code>%TEMP%\\kriboard_layers_dump.json</code> 写一份图层列表 JSON"
                        "（特意在挂 base64 缩略图之前落盘，避免文件被图片撑爆）。排查图层顺序/层级对不对时，直接打开这个文件看比抓 WS 包清爽多了。")
                    + H4("4. update 帧（更新检查推送）")
                    + P("后台 <code>updatecheck.py</code> 每 30 分钟或收到 <code>update.check</code> 后做一次 GitHub Releases 检查，结果变化时推送 <code>{t:'update', ...}</code>，"
                        "关键字段有 <code>ok</code>（本次是否查到）、<code>hasUpdate</code>（是否有比当前插件版本更新的 Release）、版本号、<code>kind</code>（更新性质：<code>修复更新</code>/<code>增强版</code>/常规等标签）、摘要与公告文本、Release 链接。"
                        "前端设置页「版本与更新」和更新弹卡都读这份快照；同一版本每次打开页面只自动弹一次提醒。")
                ),
            },
            {
                "id": "d-proto-colorsel",
                "title": "色彩空间三件套：picker、colorsel、catalog 与量化拾色器 11 模型",
                "kw": ["picker", "colorsel", "catalog", "CS_MODELS", "CS_REAL", "RGBA", "YCrCb", "color_set_hsx", "HSX"],
                "body": (
                    P("刚接触 Kriboard 色彩代码的人最容易晕的一件事就是：为什么已经有 <code>picker</code> 了，还要一个 <code>colorsel</code>，还有个 <code>CS_MODELS</code>？"
                      "因为它们分别对应 Krita 里<strong>三个不同的界面控件</strong>，互不是一回事：")
                    + T(["名字", "对应 Krita 的哪个东西", "数据从哪来 / 管什么"], [
                        ["<code>picker</code>", "桌面上的<strong>高级/多功能拾色器</strong>（Advanced Color Selector，能画圆环三角大盘的那个 docker）", "读 <code>kritarc</code> 的 <code>[advancedColorSelector]</code> 配置串，拆成 <code>main/sub/mp/sp/model_raw</code>。告诉前端电脑上的大盘是什么形状配置，<strong>但手机模块不强制跟着它变形状</strong>"],
                        ["<code>colorsel</code>", "桌面上的<strong>特定颜色选择器 / 前景色选择器</strong>（SpecificColorSelector，一排 H/S/V 或 R/G/B 滑条 + 通道下拉）", "模型/位深/ICC 读自当前文档，HSX 模式和百分比开关读自 <code>kritarc [SpecificColorSelector]</code>（<code>UseHsx</code>、<code>HsxMode</code>、<code>UsePercentage</code>）。五合一顶部常驻量化拾色器在「跟随文档」时就看它的 <code>model</code> 和 <code>use_hsx</code>/<code>hsx</code>"],
                        ["<code>catalog</code>", "Krita 支持的<strong>色彩模型、位深、ICC 特性文件总目录</strong>", "前端发一次 <code>sys.info</code> 拿 <code>ret.catalog</code> 缓存在 <code>csCatalog</code>（只查一次，运行期不会变），结构 <code>{models, depths:{model:[...]}, profiles:{'model|depth':[...]}}</code>。后端来自 <code>Krita.instance().colorModels()</code> 和 <code>colorDepths()</code>，缓存在 <code>self._csel_cat</code>"],
                    ])
                    + H4("CS_MODELS 精确 11 项（colorbars.js 定义，量化拾色器专用）")
                    + P("注意：这套 11 模型跟五合一画布取色区底部的「4 色彩模型」（hsv / v-HSV / hsl / HSY'）<strong>不是同一套列表</strong>！"
                        "前者是 Krita 原生通道模型枚举，后者是五合一平面取色器的内部算法映射，别混为一谈。")
                    + T(["#", "id", "显示名 name", "通道 chans 数组", "hsx 索引", "备注与坑"], [
                        ["1", "<code>RGBA</code>", "<code>RGB</code>", "<code>['R','G','B']</code>", "0", "<strong>虽然 id 叫 RGBA，却只有 3 条通道，不含 A！</strong>因为 Krita 原生把 Alpha 拆成独立滑条"],
                        ["2", "<code>HSV</code>", "<code>HSV</code>", "<code>['H','S','V']</code>", "0", "HSX 模式 0"],
                        ["3", "<code>HSL</code>", "<code>HSL</code>", "<code>['H','S','L']</code>", "1", "HSX 模式 1"],
                        ["4", "<code>HSI</code>", "<code>HSI</code>", "<code>['H','S','I']</code>", "2", "HSX 模式 2"],
                        ["5", "<code>HSY</code>", "<code>HSY</code>", "<code>['H','S','Y']</code>", "3", "HSX 模式 3"],
                        ["6", "<code>CMYKA</code>", "<code>CMYK</code>", "<code>['C','M','Y','K']</code>", "—", "<strong>唯一 4 通道的模型</strong>，模块可选规格因此变成 <code>2×2 / 3×2 / 4×2</code>（要 2 格高放 4 行）"],
                        ["7", "<code>GRAYA</code>", "<code>灰度</code>", "<code>['Gray']</code>", "—", "单条灰度通道"],
                        ["8", "<code>LABA</code>", "<code>Lab</code>", "<code>['L','a','b']</code>", "—", "Lab 三通道"],
                        ["9", "<code>XYZA</code>", "<code>XYZ</code>", "<code>['X','Y','Z']</code>", "—", "XYZ 三通道"],
                        ["10", "<code>YCbCrA</code>", "<code>YCrCb</code>", "<code>['Y','Cb','Cr']</code>", "—", "<strong>源码显示名原文就是拼写颠倒的 <code>'YCrCb'</code></strong>（id 和通道顺序是 YCbCr）。界面上显示 YCrCb 不是文档写错，别顺手「修正」导致测试或文案不一致"],
                        ["11", "<code>A</code>", "<code>透明度</code>", "<code>['A']</code>", "—", "单条透明度滑条。用户想拉不透明度通道时，让他在色彩模型里选这个"],
                    ])
                    + UL([
                        "<strong>规格跟通道数挂钩</strong>：<code>chansOf(model).length &gt;= 4</code>（只有 CMYK）给 <code>2×2, 3×2, 4×2</code>；小于 4 通道给 <code>2×1, 3×1, 4×1</code>（默认 <code>4×1</code>）。",
                        "<strong>HSX 不是独立色彩空间，是 RGB 空间下的滑块算法</strong>：在 Krita 里 HSV/HSL/HSI/HSY 属于 <code>SpecificColorSelector</code> 的 <code>HsxMode</code>，底层色彩空间还是 RGB。所以前端查位深和 ICC 列表时用 <strong><code>CS_REAL</code></strong> 映射表把这四个名字都映射成 <code>'RGBA'</code>，再去 <code>catalog.depths['RGBA']</code> 和 <code>catalog.profiles['RGBA|'+depth]</code> 查；只有真正发 <code>color.set</code> 时才带上真实模型名走原生 <code>color_set_hsx</code>。",
                        "<strong><code>link</code> 的默认值反直觉</strong>：<code>colorbars</code> 默认 <code>opts</code> 是 <code>{model:'HSV', depth:'U8', link:false, pct:false}</code>，但代码判断「是否跟随文档」写的是 <code>opt.link !== false</code>。"
                        "意思是显式写了 <code>link:false</code> 的新拖出模块是「独立设置」，而用户一旦在详细设置里点「跟随文档」或手动选任意模型/位深（会写 <code>link=false</code>），状态立刻清晰切换。另外<strong>没有单独的「百分比开关」按钮</strong>，百分比跟随 <code>state.colorsel.pct</code>（Krita 的 UsePercentage）和 <code>opt.pct</code>。",
                    ])
                ),
            },
            {
                "id": "d-proto-paramset",
                "title": "核心枢纽 param.set 全子命令字典",
                "kw": ["param.set", "brush.size", "pal.add", "preset.use", "layer.move", "layer.merge", "探针", "app.eraser", "topt.select", "topt.set"],
                "body": (
                    P("如果协议里只能留一个写接口，那一定是 <code>param.set</code>。它接收 <code>{id, v}</code>，由 <code>KritaBackend.param_set</code> 按 <code>id</code> 前缀分发。"
                      "为什么大半个面板都挤在这一个 op 里？因为<strong>往 <code>param.set</code> 里加子命令只需要改 <code>backends.py</code>，不用动 <code>server.py</code> 的 <code>_build_ops</code> 字典</strong>，"
                      "减少因新增顶层 op 被迫重启 Krita 的次数。")
                    + H4("① 6 个纯参数 id（param_set 直接认识的精确列表）")
                    + P("参数表 <code>PARAMS</code> 里现在共 6 项：<code>brush.size</code>、<code>brush.opacity</code>、<code>brush.flow</code>、<code>brush.rotation</code>、<code>canvas.rotation</code>，以及 0.1.0 重新加回的 <code>canvas.zoom</code>（label <strong>画面大小</strong>，<code>min:5, max:3200, scale:'log', unit:'%'</code>）。")
                    + T(["参数 id", "范围与精度处理（源码原文语义）", "量程 scale / 单位 / 坑点"], [
                        ["<code>brush.size</code>", "<code>val = round(clamp(float(v), 1, self._size_max), 2)</code>，写缓存后 <code>View.setBrushSize(float(val))</code>，<strong>真浮点两位小数</strong>（16.5 就是 16.5）",
                         "量程 <code>scale:'log', unit:'px'</code>。上限 <code>_size_max</code> 不是死 2000：每帧 snapshot 更新 <code>max(self._read_max_brush_size(), self._brush['size'])</code>，"
                         "<code>_read_max_brush_size()</code> 读 Krita 设置 <code>readSetting('', 'maximumBrushSize', '')</code>（默认 2000）。用户改成 5000 或当前笔刷超 2000，上限自动抬升"],
                        ["<code>brush.opacity</code>", "<code>int(clamp(v, 0, 100))</code> 整数百分比（内部写 <code>setPaintingOpacity(v/100.0)</code>）", "<code>scale:'linear', unit:'%'</code>"],
                        ["<code>brush.flow</code>", "<code>int(clamp(v, 0, 100))</code> 整数百分比", "<code>scale:'linear', unit:'%'</code>"],
                        ["<code>brush.rotation</code>", "浮点角度，0–360", "<code>unit:'°'</code>，<strong>需要笔刷预设笔尖本身支持旋转动态</strong>才有效，普通像素笔设了读回仍是 0（源码注释明确写了这个限制）"],
                        ["<code>canvas.rotation</code>", "浮点角度，0–360（读回做 <code>% 360</code> 并保留 1 位小数）", "<code>unit:'°'</code>，旋转画布视图角度"],
                        ["<code>canvas.zoom</code>", "<strong>写入</strong>：<code>pct = clamp(val, 5, 3200)</code> 后调 <code>c.setZoomLevel(pct / 100.0)</code>（<strong>传倍率</strong>，100% 传 1.0）；<strong>读取</strong>（<code>_read_params</code>）：<code>zoom_pct_from_raw(c.zoomLevel(), self._doc_dpi())</code> = <code>round(raw * 7200 / dpi, 1)</code>，<code>_doc_dpi()</code> 读 <code>doc.resolution()</code>（2 秒缓存，读不到回落 72）", "<code>scale:'log', unit:'%'</code>，量程 <code>5%–3200%</code>（对数刻度下 100% 落在中段附近）。前端滑块在松手后的 12Hz <code>state.params['canvas.zoom']</code> 里读回真实缩放：Krita 自己夹到上限时滑块也如实跟随，不做假数"],
                    ])
                    + CO("why", "canvas.zoom 为什么曾被砍掉，这次又是怎么真正修好的（反汇编 + 真机只读实证）",
                         P("2026-12-01 旧注释写「<code>zoomLevel()</code> 返回的不是百分比（raw × 0.48 = 实际百分比），而 <code>setZoomLevel()</code> 反而直接吃百分比，设 100 落在 90 附近」——两端单位恰好理解反了，<code>0.48</code> 只是 <code>72/150</code> 在 150 DPI 文档上的巧合，换 DPI 就算错。")
                         + UL([
                             "<strong>反汇编 <code>libkritalibkis.dll</code> 得到的真实调用</strong>：<code>Canvas::setZoomLevel(double v)</code> 把 <code>mode</code> 写死为 <code>0</code>（对应字符串 <code>'%1%'</code>）后调 <code>KoZoomController::setZoom(mode=0, zoom=v)</code>；而 Krita 自己的 <code>KisZoomManager::zoomTo100()</code> 调的就是 <code>setZoom(0, 1.0)</code>——<strong>所以写入吃的是倍率，1.0 就是 100%</strong>！旧版传 100 等于要 10000%（100 倍）缩放，被 <code>KoZoomController</code> 按量程夹到上限，看上去才像「设了不跟手」。",
                             "<strong>读取端的真实公式</strong>：<code>Canvas::zoomLevel()</code> 调 <code>KisView::zoomManager()</code> → <code>KisZoomManager::zoom()</code> → <code>KoZoomHandler::zoom(&x, &y)</code>，返回 <code>m_zoomX</code> = 视图变换倍率 × (文档 DPI / 72)。",
                             "<strong>真机只读实测对照（零写入画布）</strong>：在正在运行的 Krita 上同时读取 <code>sys.diag</code> 的 <code>zoom_raw</code> 与 Windows UI Automation 只读状态栏缩放框文字：状态栏显示 <strong><code>133.3%</code></strong> 时 <code>zoom_raw = 2.7777779102325457</code>。验算 <code>2.777778 × 72 / 150 × 100 = 133.33%</code>（当前文档 150 DPI，<code>doc.resolution()</code> 正好给出 150）。",
                             "<strong>配套测试同步</strong>：<code>tools/check_plugin.py</code> 的 <code>_FakeCanvas</code> 已改为按真实单位建模（存倍率、按 150 DPI 返回 <code>factor * dpi/72</code>、按量程 5%–3200% 夹取），第 11 步专门验证传 150 后读回约 150%、传 99999 被夹后读回 3200%。",
                         ]))
                    + H4("② pal.* 色板命令（5 个基础 action + 2 个指定色板写入 action，_pal_cmd）")
                    + T(["id", "v 载荷", "行为与细节"], [
                        ["<code>pal.add</code>", "<code>[r, g, b]</code>", "把颜色加到当前色板末尾：自写标准 <code>.gpl</code> 文本落盘 + 同时调内存 <code>KoColorSet.addEntry</code>，电脑当前色板面板<strong>当场可见</strong>不用重启"],
                        ["<code>pal.del</code>", "整数下标 <code>idx</code>", "删除当前色板第 idx 个色块，后续下标前移"],
                        ["<code>pal.new</code>", "色板名字字符串，或 <code>{name, keepGlobal:true}</code>", "字符串走原逻辑：新建 <code>.gpl</code> 并切为全局当前色板。<code>{keepGlobal:true}</code> 给五合一独立色带用：建好后<strong>不改 <code>_pal_id</code>、不改 kritarc</strong>，新色板只给该五合一色带用。<strong>电脑原生色板下拉列表要重启 Krita 才见新名字</strong>"],
                        ["<code>pal.addto</code>", "<code>{pal: 色板id, rgb: [r,g,b]}</code>", "向<strong>指定色板</strong>（而不是全局当前色板）追加颜色：写 .gpl + 打进内存 Palette 活对象。供五合一色带显示指定色板时点空白格收色"],
                        ["<code>pal.delto</code>", "<code>{pal: 色板id, idx: 下标}</code>", "删除<strong>指定色板</strong>的第 idx 个色块（<code>'*hist'</code> 只读拒绝），不碰全局色板"],

                        ["<code>pal.sel</code>", "色板 id 或 <code>'*hist'</code>", "切换当前色板或历史色板视图，写入 <code>kritarc</code> <code>[kriboard] palette.current</code>，重启后记住"],
                        ["<code>pal.use</code>", "<code>[r, g, b]</code>", "<strong>只换前景色，不入历史色彩</strong>（历史色只认真实画到画布上的非橡皮笔画）"],
                    ])
                    + H4("③ preset.* 笔刷预设命令（3 个 action，_preset_cmd）")
                    + T(["id", "v 载荷", "行为与细节"], [
                        ["<code>preset.use</code>", "<code>{name: '预设名'}</code>", "按资源名找到 <code>Resource</code> 对象，调 <code>View.setCurrentBrushPreset(resource)</code> 切换当前笔刷预设"],
                        ["<code>preset.list</code>", "无 / 任意", "确保笔刷预设索引已建立，返回布尔值"],
                        ["<code>preset.refresh</code>", "无 / 任意", "把 <code>self._preset_at</code> 清成 <code>0</code>，下次访问强制重建预设索引（平时索引缓存 5 分钟防卡）"],
                    ])
                    + H4("④ layer.* 图层命令（4 个正式 action + 22 个默认关闭的调试探针）")
                    + P("#75 清理把以前几百行、混杂 26 个调试后门的 <code>_layer_cmd</code> 拆成了干净的 28 行正式路由（只放下面 4 个正式 action）和独立的 <code>_layer_debug_probe</code>（收编 22 个探针）。")
                    + T(["id", "v 载荷", "行为与细节"], [
                        ["<code>layer.move</code>", "<code>{id, above, parent, bottom?}</code>", "移动图层到父级 <code>parent</code>（None 为根）、<code>above</code> 图层之上（<code>above:null</code> 放最顶）；传 <code>bottom:1</code> 落到该父级最底。内部走「先摘再挂、从底到顶重摞」"],
                        ["<code>layer.merge</code>", "<code>{ids: [...]}</code>", "合并指定的一组图层：要求同父级连续非组层，从最下面一对开始循环调 <code>mergeDown</code>（每次重读 childNodes）直到合并完"],
                        ["<code>layer.group</code>", "<code>{ids: [...]}</code>", "把多个图层编进一个新建的图层组"],
                        ["<code>layer.del</code>", "<code>{ids: [...]}</code>", "批量删除指定 id 的图层"],
                    ])
                    + CO("danger", "22 个图层调试探针：默认禁用，就算打开了也千万别在真机文档上乱调",
                         P("这 22 个探针是 <code>setorder, pandump, activate, tools2, tools3, acts2, presetnow, presets2, methods, restypes, tools, mergetest, buttons, clickbtn, resourcefrom, trypreset, presets, erasemode, tryaction, viewmethods, diag, diagmove</code>。"
                           "它们必须启动 Krita 前设置环境变量 <code>KRIBOARD_LAYER_PROBES=1</code> 才会放行。"
                           "其中 <code>diagmove</code> 会真移动图层、<code>mergetest</code> 会真合并图层、<code>trypreset</code> 会真切笔刷预设、<code>clickbtn</code> 会点原生按钮——"
                           "<strong>它们不是公开 API，普通脚本和二次开发一律只用上面那 4 个正式 layer.* 命令</strong>。"))
                    + H4("⑤ app.* 应用级命令（2 个 action，_app_cmd(action) 只收 1 个参数）")
                    + UL([
                        "<code>param.set {id:'app.eraser', v:1}</code>：切换橡皮擦。第一优先调 <code>eraser_preset_action.trigger()</code>（等同按键盘 E 键，临时切专用橡皮预设，再按一次切回原笔刷，不污染笔刷）；"
                        "只有 action 不存在或抛异常才兜底找 Tool Options 里 <code>bnEraser</code> 按钮 <code>.click()</code>（后者会改当前笔刷的擦除混合模式，慎用）。",
                        "<code>param.set {id:'app.prev_preset', v:1}</code>：触发 Krita 内置 <code>previous_preset</code> 动作切回上一根笔刷预设。",
                        "注意路由给 <code>_app_cmd</code> 只传 <code>action</code> 一个参数，载荷在 <code>v</code> 里但函数不接——#75 就是靠把 MockBackend 多写的形参删掉修好了 TypeError。",
                    ])
                    + H4("⑥ topt.* 工具箱与工具选项命令（2 个 id）")
                    + P("<code>topt.select</code>：参数 <code>v</code> 可以是 <code>{id: 'KisToolBrush'}</code> 字典或纯字符串 <code>'KisToolBrush'</code>，调 <code>_toolbox_select(tid)</code> 在工具箱找 <code>objectName</code> 匹配的按钮执行 <code>click()</code>，找不到再兜底 <code>Krita.instance().action(tid).trigger()</code>，成功后清 <code>_tk_cache = None</code>。<br>"
                        "工具按钮的 <code>objectName</code> 不一定是不带斜杠的短 id——例如渐变工具实测 objectName 是 <code>'KritaFill/KisToolGradient'</code>。前端左栏直接用后端 <code>tools[i].id</code> 原样回传最稳，不要自己硬编码猜工具 id。")
                    + P("<code>topt.set</code>：参数 <code>v</code> 是 <code>{uid, op, ...}</code>。后端用 <code>uid</code> 去 <code>self._tk_wmap</code>（<code>uid → weakref.ref(QWidget)</code>）查出控件弱引用，"
                        "先做三道安全检查再动手：<code>w is not None</code> → <code>alive(w)</code>（try 调 <code>w.metaObject()</code> 防 C++ 已析构的 RuntimeError）→ "
                        "<strong>可见性守卫（#145 新增）</strong>：<code>w</code> 必须未 <code>isHidden()</code> 且 <code>w.isVisibleTo(root_w)</code>（其中 <code>root_w = self._topt_find_option_root()</code>），否则直接返回 False。"
                        "全部成功后走统一闭包 <code>_ok()</code>（把 <code>self._tk_cache = None</code> 并返回 True），下一拍 snapshot 立刻重读真实控件状态推回手机。")
                    + T(["分支", "op 字符串", "v 里的参数", "后端对 Qt 控件执行的操作"], [
                        ["1", "<code>num</code>, <code>slider</code>", "数值字段 <code>v</code>", "要求 <code>w</code> 是 <code>QSpinBox</code> 或 <code>QDoubleSpinBox</code>。转 float；QDoubleSpinBox 按 <code>min(decimals(), 6)</code> 四舍五入后 clamp 到 <code>minimum()~maximum()</code> 调 <code>setValue</code>；QSpinBox 取整 clamp 后 <code>setValue</code>"],
                        ["2", "<code>check</code>, <code>group</code>", "<code>v</code> 布尔", "<code>QGroupBox</code>：状态不同则 <code>setChecked(want)</code>；单选钮（<code>QRadioButton</code> 或 <code>autoExclusive()</code>）：仅 <code>want=True</code> 且未选中时 <code>click()</code>（单选不能点取消）；普通复选框：<code>isChecked() != want</code> 才 <code>click()</code>（用 click 走完整信号槽链通知 Krita！）"],
                        ["3", "<code>btn</code>", "可选 <code>menuIdx</code>（int 或路径 list）、可选 <code>checked</code>（bool）", "传了 <code>menuIdx</code>：沿 <code>w.menu().actions()</code> 按索引/路径逐层找 QAction，<code>act.isEnabled()</code> 才 <code>act.trigger()</code>；没传 menuIdx：有 <code>checked</code> 且 <code>w.isCheckable()</code> 则按目标切换，否则直接 <code>w.click()</code>"],
                        ["4", "<code>combo</code>", "<code>text</code>（可编辑下拉文本）或 <code>idx</code>（也兼容读 v）", "要求 <code>QComboBox</code>：传了 <code>text</code> 且 <code>isEditable()</code> 则 <code>setEditText(text)</code>；否则 idx clamp 到 <code>0..count()-1</code>，<strong>只在索引变化时才 setCurrentIndex</strong> 减少多余信号"],
                        ["5", "<code>tabs</code>", "<code>idx</code>（也兼容读 v）", "clamp 到有效页码后调 <code>w.setCurrentIndex(idx)</code> 切 Tab 页"],
                        ["6", "<code>text</code>", "<code>v</code> 字符串", "<code>w.setText(str(v or ''))</code> 并<strong>手动发 <code>w.editingFinished.emit()</code></strong>——很多 Krita 文本参数只在结束编辑信号里才落盘，只 setText 它根本不认"],
                        ["7", "<code>color</code>", "<code>'#rrggbb'</code> 或 <code>'rrggbb'</code>", "自动补 <code>#</code> 转 <code>QColor</code>，<code>isValid()</code> 后 <code>w.setProperty('color', qc)</code>，成功再 <code>w.repaint()</code>（Krita 颜色控件存在 Qt 动态属性 color 里）"],
                        ["8", "<code>pickcolor</code>", "无", "直接 <code>w.click()</code> 弹 Krita 原生颜色对话框（<code>KoColor</code> 是 C++ 类，不好直接当 QVariant 从 Python 塞进去）"],
                        ["9", "<code>grid</code>", "<code>{r, c}</code>（默认 0,0）", "取 <code>mdl = w.model()</code>，<code>mdl.index(r, c)</code> 得 idx，先 <code>w.setCurrentIndex(idx)</code> 再发射 <code>w.clicked.emit(idx)</code> 模拟用户点击该格"],
                    ])
                    + CO("why", "为什么 topt.set 这么喜欢 click() / emit()，而不是直接调 Qt setter？",
                         P("因为这是 Krita，不是普通的 Qt 小工具。Krita 的工具选项面板大量控件背后连的是 Krita 自己的信号槽和状态机，有些监听的是 <code>clicked</code>、"
                           "<code>toggled</code>、<code>activated</code> 或 <code>editingFinished</code>，而不是 Qt 属性变化本身。你直接 <code>setChecked</code> / <code>setCurrentIndex</code>，"
                           "控件上的勾是变了，Krita 内部变量却还在睡大觉——表现就是「面板上勾打上了，画布画出来完全没变」。走用户点击/信号路径虽然绕一点，但每一次修改都货真价实。"))
                ),
            },
            {
                "id": "d-proto-http",
                "title": "HTTP 接口与本地安全模型",
                "kw": ["HTTP", "GET /layout", "POST /layout", "layout.json", "no-store", "目录穿越", "0.0.0.0", "安全"],
                "body": (
                    P("HTTP 和 WebSocket 共用同一个 <code>ThreadingHTTPServer</code>、同一个端口。HTTP 只干两件事：发前端静态文件、存取布局备份。")
                    + T(["方法 / 路径", "请求与响应", "规则与实现细节"], [
                        ["<code>GET /</code> 或静态路径（<code>/app.html</code>、<code>/js/...</code>、<code>/css/...</code>）", "从插件目录 <code>web/</code> 下返回对应文件", "统一带 <code>Cache-Control: no-store</code> 禁止缓存；路径先规范化再检查解析后的绝对路径必须以 <code>web_root</code> 开头（<code>full.startswith(bridge.web_root)</code>），防 <code>..</code> 越界读电脑任意文件"],
                        ["<code>GET /layout</code>", "返回 <code>~/.kriboard/layout.json</code> 的 JSON 内容；Mock 模式读 <code>layout-dev.json</code>", "文件不存在时<strong>返回空对象 <code>{}</code>（HTTP 200）</strong>，不是 404——前端靠解析对象是否非空判断有没有 PC 备份"],
                        ["<code>POST /layout</code>", "请求体为 JSON 对象，含 <code>items</code> 列表或四态 <code>modes</code> 结构（带时间戳等元数据）", "① 必须是合法 JSON 对象；② 含 <code>items</code> 或 <code>modes</code>；③ 体积 <strong>≤ 2MB</strong>；④ <strong>原子写盘</strong>：先写同目录临时文件再 rename 覆盖，断电/中途崩溃也不会留下写了一半的坏 JSON"],
                    ])
                    + CO("warn", "安全模型：给自家人开门，别把门开给全世界",
                         P("为了做到「装好插件不用配账号密码、手机扫码或输 IP 就能连」，Kriboard 监听的是 <code>0.0.0.0</code>，<strong>没有任何密码或 token 鉴权</strong>。"
                           "任何连上同一个 Wi-Fi 的人，只要能访问你的 8765 端口，就能连上 WS 触发动作、改笔刷、甚至调用 <code>layer.del</code> 删图层！"
                           "所以：① 只在可信的家庭/工作室局域网使用；② <strong>绝对不要在路由器上做公网端口映射把 8765 暴露到互联网</strong>；③ 咖啡馆/公司公共 Wi-Fi 上用完随手关掉地址面板或拔掉网络；"
                           "④ Windows 首次弹出防火墙询问时，只允许「专用网络」通过，不要勾「公用网络」。"))
                ),
            },
        ],
    }
    return [ch]
