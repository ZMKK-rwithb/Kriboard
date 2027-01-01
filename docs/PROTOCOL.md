# Kriboard 协议参考（WebSocket + HTTP）

> **新版双文档入口（带全文检索与完整踩坑解释，推荐优先看这两册）：**
> - **开发者网页文档**（协议全表、后端 API 踩坑、前端状态机与打包维护）：[developer.html](developer.html) · 在线版 <https://zmkk-rwithb.github.io/Kriboard/developer.html>
> - **普通用户手册**（怎么装、怎么连、12 个模块怎么用、44 条 FAQ）：[manual.html](manual.html) · 在线版 <https://zmkk-rwithb.github.io/Kriboard/manual.html>
>
> 本 Markdown 保留给习惯在 GitHub 仓库里直接看纯文本协议的开发者，协议指令表与关键字段已按当前源码主线（本地构建 20261225-150）核对，与 `developer.html` 保持同步。源码里新增顶层 op 后，`python -X utf8 tools/check_docs.py` 会用 AST 核对这些 key 是否都写进了本文档与 `developer.html`。

WebSocket，`ws://<ip>:<port>/ws`，全部是 JSON 文本帧。HTTP 与 WebSocket 共用同一个端口（默认 `8765`，被占用时依次往后顺延）。

## 客户端 → 服务端

```json
{"op":"brush.size.set","id":12,"args":{"v":24}}
```

带 `id` 的会收到 `ack`；不带 `id` 的用于高频指令（滑块、色轮），没有回执，也不重试。

### `ack` 的异步真相（外部开发者最容易踩的坑）

带 `id` 的请求一定会收到回执 `ack`，但 **`ack` 里的 `ok:true` 不一定代表 Krita 已经执行完了这条指令**。后端有两种执行模式：

- **同步（`p.submit(fn, wait=True)`）**：网络线程把任务交给主线程泵后**阻塞等它跑完**，把 `fn()` 的返回值放进 `ack.ret` 才回包。适合读数据（`state.get`、`layers.get`、`sys.layers`、`sys.info`、`sys.diag`、`params.get`、`actions.get`）以及必须回读确认的 `color_set_hsx`（`color.set` 的 HSX 分支）。
- **异步（`later(...)`，即 `p.submit(fn)` 默认 `wait=False`）**：只把任务塞进 Krita 主线程执行队列就立刻返回。所以给 `param.set`、`brush.size.set`、`brush.opacity.set`、`brush.flow.set`、`brush.step`、各 `layer.*` 写指令、以及 `color.set` 的 RGB 分支带上 `id` 时，收到的 **`ack` 只代表「指令已成功提交进队列」，不代表「已在 Krita 里执行完毕」**。Krita 主线程正忙着渲染大图时，队列里排在前面的活可能还没干。想知道真实落地结果，请读随后 12Hz 推送的 `state` 快照，**不要把异步 ack 当成同步完成回调用**。

### 随协议同端口提供的 HTTP 接口

- `GET /layout`：读服务端布局备份 JSON（无存档返回 `{}`），响应带 `Cache-Control: no-store`。
- `POST /layout`：写布局备份。请求体必须是 JSON 对象且含 `items` 数组（长度上限 2 MB），否则返回 400；写入电脑端 `~/.kriboard/layout.json`（原子替换 `.tmp`）。Mock 模式写 `layout-dev.json`。
- 其它 `GET`：走静态文件分发（`index.html` 外壳、`app.html` 面板本体、`js/`、`assets/` 等），带禁缓存头保证刷新拿到新前端；请求头带 `Upgrade: websocket` 的 `GET` 升级为 WebSocket 连接。

## 服务端 → 客户端

| t | 说明 |
|---|---|
| `welcome` | 握手后第一条。`{mock, port, modes:[{id,label}], params:[{id,label,min,max,scale,unit}]}` |
| `state` | **12Hz** 状态推送（每秒 12 次，源码 `state_hz = 12`，见下） |
| `layers` | 图层结构变化时推送 |
| `ack` | 指令回执 `{id, ok, ret/err}` |
| `pong` | 心跳回显 `{t:"pong", ts}`，客户端算 RTT |
| `update` | 后台检查 GitHub 更新有结果时推送，或收到 `update.ignore` 时广播（`ok`、`hasUpdate`、`latest`、`kind`、`summary`、`url`，以及忽略字段 `ignored` 与 `muted`） |

`state` 载荷：

```json
{"t":"state",
 "brush":{"size":24.0,"opacity":100,"flow":100},
 "params":{"brush.size":24.0,"brush.opacity":100,"brush.flow":100,
           "brush.rotation":0,"canvas.rotation":0,"canvas.zoom":133.3},
 "range":{"size":[1,2000],"opacity":[0,100],"flow":[0,100],"zoom":[5,3200]},
 "color":[200,60,50],
 "color_ok":true,
 "focus":false,
 "doc":{"name":"x.kra","w":2480,"h":3508},
 "layers_rev":1234567,
 "active_layer":"{uuid-...}",
 "ui":1798089305}
```

`params` 是**可绑定参数的当前值**（共 6 个：`brush.size`、`brush.opacity`、`brush.flow`、`brush.rotation`、`canvas.rotation`、`canvas.zoom`），`welcome.params` 是**参数表**（量程 / 单位 / 刻度）。手机上的旋钮 / 滑块绑哪个 id，就从 `welcome.params` 取量程、从 `state.params` 取值。

**`canvas.zoom`（画面大小）的换算（0.1.0 重新加回，需重启 Krita 加载新后端）**：量程 `5%–3200%`、对数刻度、单位 `%`。Krita 的 `Canvas.setZoomLevel` 内部调 `KoZoomController::setZoom(0, v)`，**吃的是倍率**（Krita 自己的 `zoomTo100()` 传 `1.0`），所以后端写入 `setZoomLevel(clamp(pct,5,3200)/100.0)`；而 `Canvas.zoomLevel()` 返回的是视图倍率 × (文档 DPI / 72)，所以后端读取用 `raw * 7200.0 / doc.resolution()` 换算成界面百分比放进 `state.params["canvas.zoom"]`。若 Krita 视图把缩放夹到上下限，读回的就是被夹后的真实值，前端滑块如实跟随。旧注释里的「raw × 0.48」只是 `72/150` 在 150 DPI 文档下的巧合。

**笔刷大小精度与上限**：后端写 `brush.size` 用 `round(clamp(float(v), 1, self._size_max), 2)`，**支持保留两位小数的大小**（如 `16.35`）。上限 `_size_max` 不是死 2000：每帧 `snapshot()` 计算 `max(_read_max_brush_size(), 当前笔刷大小)`，其中 `_read_max_brush_size()` 读 Krita 设置 `maximumBrushSize`（默认 2000）。用户改大「最大笔刷大小」或当前笔刷本身超 2000 时，量程会自动抬升（乘系数顶高上限的做法已被放弃，避免越拖越大），不会出现调不过去的情况。

`color_ok` 为 `false` 表示后端没能读到前景色（此时 `color` 是缓存值），
说明取色通路有问题，先用 `sys.diag` 看具体是哪一步。

`layers` 载荷：

```json
{"t":"layers","revision":1234567,"active":"0/1",
 "list":[{"id":"0/1","name":"上色","visible":true,"opacity":88,
          "mode":"normal","depth":0,"group":false,"collapsed":false,
          "locked":false,"alpha_locked":false,"inherit_alpha":false,
          "type":"paintlayer","thumb":"data:image/png;base64,..."}]}
```

`revision` 一变服务端才重推整棵树，避免每秒传一堆缩略图。补充两个打包细节：每行实际还带 `path`（原始下标路径字符串）字段；`active` 激活层 id 放在**帧顶层**而不在每行里（后端打包前会把行内的 `active` 摘出来汇总）；`thumb` 缩略图只给**列表前 24 层**生成 48×48 PNG dataURL，再往下不附带 `thumb`，前端用类型图标兜底。图层 `id` 首选 UUID，下标路径兼容保留。

## 指令表

| op | 执行模式 | args | 说明 |
|---|---|---|---|
| `state.get` | 同步 wait=True | — | 同步拉取完整状态快照 `b.snapshot()`（含 toolkit），返回真实状态字典 |
| `layers.get` | 同步 wait=True | — | 同步获取图层树 `b.layers()`，返回 `{revision, list, active}` |
| `actions.get` | 同步 wait=True | — | 同步获取 Krita 可执行动作列表 `b.actions()`（`[{id, label}]`，动作条/高级选动作用） |
| `brush.size.set` | 异步 later 入队 | `v` | 快捷改笔刷大小 `b.brush_set('size', v)`，异步入队；上限同 _size_max |
| `brush.opacity.set` | 异步 later 入队 | `v` | 快捷改笔刷不透明度 `b.brush_set('opacity', v)`（0~100） |
| `brush.flow.set` | 异步 later 入队 | `v` | 快捷改笔刷流量 `b.brush_set('flow', v)`（0~100） |
| `param.set` | 异步 later 入队 | `id`, `v` | **最核心通用参数通道** `b.param_set(id, v)`：6 个纯参数（含 `canvas.zoom`）+ `pal.*`（含 `pal.addto`/`pal.delto`）/ `preset.*` / `layer.*` / `app.*` / `topt.*` 全走这里 |
| `params.get` | 同步 wait=True | — | 同步获取参数元数据列表 `b.params()`（`[{id, label, min, max, scale, unit}]`） |
| `brush.step` | 异步 later 入队 | `k`, `d`（默认 0） | 步进调节 `b.brush_step(k, d)`；借道高频已注册 op，`k` 为 `pan.x`/`pan.y` 时平移画布滚动条（免加新 op 免重启） |
| `color.set` | 条件分流（HSX 同步 / rgb 异步） | `model`+`vals` 或 `rgb` | **双通道**：`model ∈ HSV/HSL/HSI/HSY` 且 `vals` 为 list → 同步 `b.color_set_hsx` 并回读真实色；否则异步 `later` 调 `b.color_set(rgb)` |
| `canvas.pan` | 异步 later 入队 | `dx`, `dy` | 抓手「画布直滚」平移画布 `b.canvas_pan(dx, dy)`（操作当前 MDI 子窗口的两条滚动条） |
| `canvas.sim_hand` | start 同步 `pump.submit(wait=True)` / end 异步 `pump.submit` / move 直调后端 | `phase`（`start`/`move`/`end`）, `dx`, `dy`, `sid` | 抓手「模拟空格鼠标」平移（`_sim_hand_op` → `b.sim_hand`）：`start` 在 GUI 主线程激活 Krita 窗口并把焦点交给当前画布、把鼠标移到画布中心内安全点，再用 Win32 `SendInput` 按住 `VK_SPACE`（空格）；`move` 用 `MOUSEEVENTF_ABSOLUTE` 绝对坐标精确移动系统鼠标（避开 Windows「提高指针精确度」速度加速）；`end` 先松空格再把鼠标 `SetCursorPos` 还原回按下前原位。`sid` 为递增会话号，不匹配的旧 `move`/`end` 直接忽略；超过 2.5 秒无 `move` 由看门狗自动松开并还原光标。仅 Windows 支持（`SIM_HAND_OK`），`welcome.features.sim_hand` 为 `true` 时前端默认走此模式，否则自动回退 `canvas.pan` |
| `canvas.paninfo` | 同步 wait=True | — | 同步获取画布滚动条诊断信息 `b._pan_info`（调试平移用） |
| `layer.select` | 异步 later 入队 | `id` | 选中图层 `b.layer_select(id)`（id 推荐 UUID，兼容 path） |
| `layer.opacity` | 异步 later 入队 | `id`, `v` | 设置图层不透明度（内部走 `layer_set` 写 `opacity`） |
| `layer.visible` | 异步 later 入队 | `id`, `v` | 设置图层可见性（`visible` 布尔） |
| `layer.mode` | 异步 later 入队 | `id`, `v` | 设置图层混合模式（`mode` 内部字符串如 `normal`） |
| `layer.rename` | 异步 later 入队 | `id`, `v` | 重命名图层（`name` 字符串） |
| `layer.locked` | 异步 later 入队 | `id`, `v` | 锁定/解锁图层位置与编辑（`locked`） |
| `layer.alpha` | 异步 later 入队 | `id`, `v` | 锁定/解锁透明度（`alpha_locked`，锁 α） |
| `layer.inherit` | 异步 later 入队 | `id`, `v` | 设置继承透明度（`inherit_alpha`，蒙版式 α 继承） |
| `layer.collapse` | 异步 later 入队 | `id`, `v` | 折叠/展开图层组（`collapsed`） |
| `layer.op` | 异步 later 入队 | `op`, `id` | 图层单步操作 `b.layer_op(op, id)`：`op` ∈ `raise / lower / duplicate / merge / remove` |
| `layer.add` | 异步 later 入队 | `kind`（可选） | 新建图层 `b.layer_add(kind or 'paintlayer')`：`kind` 为 `paintlayer` 或 `grouplayer` |
| `action.trigger` | 异步 later 入队 | `id` | 触发 Krita 动作 `b.action_trigger(id)`（底层 `Krita.instance().action(str(id)).trigger()`；撤销 id 用 `edit_undo`，与 Ctrl+Z 同路） |
| `focus.set` | 异步 later 入队 | `on` | 开关电脑端专注模式 `b.focus(bool(on))`（隐藏 docker/最大化/藏任务栏） |
| `sys.info` | 同步 wait=True | — | 同步获取系统与色彩空间目录 `b.info()`（含 `catalog: {models, depths, profiles}`） |
| `sys.diag` | 同步 wait=True | — | 同步获取诊断与笔刷预设全量列表 `b.diag()`（含 `presets: {tags, items:[{name, tags, thumb}], cur}`） |
| `sys.reload` | 框架内部方法 | — | 服务端内部方法 `self._reload()`：reload `native_color` 与 `backends` 并新建 KritaBackend（**有限热重载**，边界见后文警告） |
| `sys.layers` | 同步 wait=True | — | 同步获取图层列表 `p.submit(b.layers, wait=True)`——**与 `layers.get` 绑同一个后端方法**，但在字典里是独立一行 key，旧 PROTOCOL 曾漏掉它 |
| `ui.icons` | 同步 wait=True | `names`（token 列表） | 批量同步导出原生图标 PNG dataURL `b.icons(names)`；token 形如 `tool:&lt;id&gt;`、`btn:&lt;uid&gt;`、`tab:&lt;uid&gt;:&lt;i&gt;`、`lblpm:&lt;uid&gt;` |
| `ui.docker_icons` | 同步 wait=True | — | 同步获取 docker 面板图标集 `b.docker_icons()` |
| `update.get` | 框架内部方法 | — | 框架内部方法：同步读当前更新检查缓存快照 `self.update_snapshot()` |
| `update.check` | 框架内部方法 | — | 唤醒后台更新线程立刻查一次 GitHub Releases `self._wake_update()` |
| `update.ignore` | 同步调用 `self._update_ignore(a)`（立即广播 `update`） | `tag`（版本号）或 `clear: true` | 内置「忽略本次更新」（只做本地记录，不做任何发布/推送）：把被忽略的纯版本号原子写入 `~/.kriboard/update_prefs.json`（可用环境变量 `KRIBOARD_UPDATE_PREFS` 覆盖路径），返回 `{ok, ignored, info}`，并向所有在线面板广播带 `ignored`/`muted` 的 `update` 消息 |
| `pal.get` | 同步 wait=True | `id`（色板 id 或 `*hist`） | 同步按指定色板 id 只读颜色 `b.palette_info(id)`，返回 `{id, name, n, colors(前64), ro, list}`；**不修改全局 `_pal_id`、不写 kritarc**，供五合一色带等模块独立显示各自色板 |
| `ping` | 框架即时回复（不在 _build_ops） | `{ts}`（可选） | 心跳测 RTT：服务端立即回 `pong`（`{t:'pong', ts}`），顶栏据此算延迟 |
| `hello` | 框架重握手（不在 _build_ops） | `{}` | 重新握手：服务端重发 `welcome` + `state`，断线重连拉齐全量状态用 |

**抓手为什么走 `brush.step`**：`server.py` 的 op 表不热重载，新加一条 op 得重启 Krita，而画布上常有没保存的东西。所以抓手的位移借了 `brush.step` 这条已注册的高频增量通道，后端按 `k` 分流到画布滚动条。`canvas.pan` 是正式入口，重启后可用，两者行为一致。

**平移是怎么实现的**：Krita 没有平移 API。画布 widget 是 `KisOpenGLCanvas2`，真正的滚动条是 `KisCanvasController` 建的 QObject 子级、不在 widget 树里（`Canvas.findChildren` 返回空，parent 也被包成裸 QWidget）。全窗口 388 个 `QScrollBar` 里只能靠「调速范围跨度」认人——画布那两条是一千多的四位数，其它面板都远小于这个数。拿到后 `setValue(value - d)` 就完成平移，走 Krita 自己的 `valueChanged → 重绘`。

## param.set 子命令总览（按当前源码路由核对）

为什么大半控制都走 `param.set {id, v}`？因为 `server.py` 的 `_build_ops` 字典改动后**必须完全重启 Krita** 才生效（op 表在进程内构建一次），而 `param.set` 内部只是调 `KritaBackend.param_set(id, v)` 按 `id` 分发到 `backends.py` 里的处理函数——改 `backends.py` 只需热重载后端模块或重启加载新类，不用动 op 表。

下表是 `param_set` 全部分支的总览（带 `id` 发包时，除特别注明同步返回外，内部均走队列异步执行，ack 只代表入队）：

| 分类 | id 精确清单 | v 载荷与说明 |
|---|---|---|
| 纯参数（6 个） | `brush.flow`、`brush.opacity`、`brush.rotation`、`brush.size`、`canvas.rotation`、`canvas.zoom` | 大小 `round(v,2)` 两位小数、上限 `_size_max` 动态跟随 `maximumBrushSize`（默认 2000）；opacity / flow 取整 0–100；角度 0–360；`canvas.zoom` 吃百分比（内部除以 100 转倍率调 `setZoomLevel`），clamp 到 5–3200 |
| `pal.*` 色板（7 个） | `pal.add`、`pal.del`、`pal.new`、`pal.sel`、`pal.use`、`pal.addto`、`pal.delto` | 见 `state.pal` 一节表格；`pal.use` 只换前景色不入历史；`addto`/`delto` 只操作指定色板不切全局 |
| `preset.*` 预设（3 个） | `preset.use`、`preset.list`、`preset.refresh` | `use` 传 `{name:"预设名"}` 切预设；`list` 确保索引已建；`refresh` 清缓存重建 |
| `layer.*` 正式（4 个） | `layer.move`、`layer.merge`、`layer.group`、`layer.del` | `move` 载荷 `{id, above, parent, bottom?}`；其余三个传 `{ids:[...]}`，合并从最下面一对起循环 `mergeDown` |
| `app.*` 应用（2 个） | `app.eraser`、`app.prev_preset` | 内部 `_app_cmd(action)` **只收 action 一个参数**（不传 v）。`app.eraser` 优先触发 `eraser_preset_action`（等同键盘 E 切专用橡皮预设，不污染原笔刷），兜底才点 `bnEraser`；`app.prev_preset` 触发 `previous_preset` |
| `topt.*` 工具箱选项（2 个） | `topt.select`、`topt.set` | 见下一节专门说明 |

### 默认关闭的图层调试探针（22 个）

`layer.*` 名下还有 22 个历史调试探针：`setorder`、`pandump`、`activate`、`tools2`、`tools3`、`acts2`、`presetnow`、`presets2`、`methods`、`restypes`、`tools`、`mergetest`、`buttons`、`clickbtn`、`resourcefrom`、`trypreset`、`presets`、`erasemode`、`tryaction`、`viewmethods`、`diag`、`diagmove`。

它们**默认禁用**，必须在启动 Krita 前设置环境变量 `KRIBOARD_LAYER_PROBES=1` 才会放行。其中 `diagmove` 会真移动图层、`mergetest` 会真合并图层、`trypreset` 会真切笔刷、`clickbtn` 会点原生按钮——**它们是内部排障工具，不是公开 API，二次开发脚本一律只用上面 4 个正式 `layer.*` 命令**。（上文历史章节里提到的 `layer.probe` 等早期实测探针同理，现网默认不放行。）

### `topt.select` 与 `topt.set`（工具箱与工具选项）

- **`topt.select`**：参数 `v` 可以是字典 `{id: "..."}` 或纯字符串 `"..."`（工具 id 即按钮 `objectName`）。后端优先在工具箱里找 `objectName` 匹配的按钮执行 `.click()`，找不到再兜底 `Krita.instance().action(tid).trigger()`，成功后清工具箱快照缓存 `_tk_cache = None`。**建议直接回传 `state.toolkit.tools[i].id` 原值**，不要自己硬猜不带斜杠的短 id（例如渐变工具实测 objectName 是 `KritaFill/KisToolGradient`）。
- **`topt.set`**：参数 `v` 是 `{uid, op, ...}`。后端用 `uid` 去弱引用表 `_tk_wmap` 查 Qt 控件，先做安全检查：`w` 存在且 C++ 对象还活着（`metaObject()` 不抛异常），并且**可见性守卫**要求控件本身未 `isHidden()` 且 `isVisibleTo(root_w)`（`root_w` 为当前工具选项面板根控件）——不可见的旧工具控件一律拒绝写入并返回 False，防止串页误改。通过后清 `_tk_cache` 返回 True，下一帧快照回读真实状态推给手机。

`topt.set` 支持的 `op` 类型字符串全表（注意 `num/slider`、`check/group` 是并列别名，实际能发的字符串一共 11 个）：

| `op` 字符串 | v 里其它参数 | 后端对 Qt 控件执行的操作 |
|---|---|---|
| `num`、`slider` | `v` 数值 | 要求 `QSpinBox` / `QDoubleSpinBox`：`QDoubleSpinBox` 按 `min(decimals(), 6)` 四舍五入并 clamp 到上下限后 `setValue`；`QSpinBox` 取整 clamp 后 `setValue` |
| `check`、`group` | `v` 布尔 | `QGroupBox` 状态不同才 `setChecked`；单选钮（`QRadioButton` 或 `autoExclusive`）只在 `v=True` 且未选中时 `click()`；普通复选框状态不同时 `click()`（用 click 走完整信号槽链） |
| `btn` | 可选 `menuIdx`（索引或路径 list）、可选 `checked`（布尔） | 有 `menuIdx` 沿菜单 `actions()` 找启用的 QAction `trigger()`；无 `menuIdx` 时有 `checked` 且可勾选则切换勾选，否则直接 `.click()` |
| `combo` | `text`（字符串）或 `idx`（整数） | 要求 `QComboBox`：可编辑且传了 `text` 则 `setEditText`；否则 `idx` clamp 后只在索引变化时 `setCurrentIndex` |
| `tabs` | `idx`（整数） | clamp 页码后 `setCurrentIndex` 切 Tab |
| `text` | `v` 字符串 | `w.setText(str(v))` 并**手动 `w.editingFinished.emit()`**——很多 Krita 文本参数只在结束编辑信号里落盘 |
| `color` | `'#rrggbb'` 或 `'rrggbb'` | 转 `QColor` 后 `w.setProperty('color', qc)` 并 `repaint()`（存在 Qt 动态属性 `color` 里） |
| `pickcolor` | 无 | `w.click()` 弹 Krita 原生颜色对话框（C++ 类 `KoColor` 不便从 Python 走 QVariant 直塞） |
| `grid` | `r`、`c`（默认 0） | `w.model().index(r, c)` 取索引，先 `setCurrentIndex(idx)` 再 `w.clicked.emit(idx)` 模拟点格子 |

## 图层 id

用 Krita 的 `uniqueId()`（`{uuid}` 形式的字符串）。

**不能用树里的下标路径**：上下移动、增删图层都会让路径整体错位，
用户连点两下「上移」时第二下就会作用到别的图层上。
纯数字/斜杠的老路径仍然兼容，`_find` 会自动识别。

`revision` 覆盖了界面上能看见的全部字段（名称、可见、不透明度、混合模式、
锁定、α、继承、折叠、是否组、当前选中），任何一项变化都会重推图层树——
漏掉任何一项，手机端就永远看不到那个开关的反馈。

## state.picker — 电脑上拾色器的形状

`state` 和 `welcome` 里会带一份当前「多功能拾色器」的配置，手机端据此同步形状：

```json
{"raw":"1|0|7|0","main":"square","sub":"ring","mp":"SV2","sp":"H","model_raw":""}
```

- `raw`：`kritarc` 里 `[advancedColorSelector] colorSelectorConfiguration` 的原值，
  格式 `mainType|subType|mainTypeParameter|subTypeParameter`（四个整数）。
- `main` / `sub`：`ring` / `square` / `wheel` / `triangle` / `slider`。
- `mp` / `sp`：通道参数名，如 `H` / `SV` / `SV2` / `hslSH` / `VH`。
- 前端只在 `raw` 变化时重新匹配布局，用户手动选的形状不会被同一条配置反复覆盖。
## state.colorsel — 量化拾色器所用的色彩空间

`state` 每帧带一份。它就是 Krita「量化拾色器」（Specific Color Selector）当前用的色彩空间，
手机端新建的「量化拾色器」模块默认跟着它走。

```json
{"model":"RGBA","depth":"U8","profile":"sRGB-elle-V2-srgbtrc.icc","pct":false,"hsx":"HSV","use_hsx":false,"alpha":false}
```

- `model` / `depth` / `profile`：直接取当前**文档**的 `colorModel() / colorDepth() / colorProfile()`。
  Krita 那个面板的色彩空间只是会话内状态、不写 `kritarc`，默认链在文档/图层上，所以文档的就是它显示的。
- `hsx` / `use_hsx`：`[SpecificColorSelector] UseHsx` 与 `HsxMode`（`HSV` / `HSL` / `HSI` / `HSY`）。
  HSX 不是独立色彩模型，是 RGB 下换一套滑块算法。
- `pct`：`[SpecificColorSelector] UsePercentage`，8/16 位深度时数值是否按百分比显示。

## state 其它关键字段：精确颜色、toolkit 与 ui 热刷新

| 字段 | 内容 | 使用要点 |
|---|---|---|
| `color_hsx` | 原生 HSX 浮点回读值 | 配合原生 HSX 链路做精确色相/饱和度/明度对齐 |
| `color_rgbf` | 原生 RGB 0~1 浮点三元组 | 绕开 8-bit 整数量化误差，颜色滑条精细同步用 |
| `native_precise` | 布尔：原生浮点精确颜色通道本次是否可用 | 为 `false` 时前端退回普通 `color` 显示，不报错死刷 |
| `color_ok` | 布尔：前景色读取是否正常 | 无文档或特殊色彩模式下可能为 `false`；`sys.diag` 可展开各读取候选函数返回值排查 |
| `foreground_depth` | 前景色位深标识 | 配合色彩深度显示与数值换算 |
| `preset` | 当前笔刷预设名（`View.currentBrushPreset().name()`） | 笔刷板与五合一快捷笔刷位点亮当前正在用的笔刷 |
| `toolkit` | 工具箱与工具选项快照 `{activeTool, activeLabel, tools, options}` | `activeTool` 是按钮 `objectName`（可能带分组斜杠，如 `KritaFill/KisToolGradient`）；`options` 是反射出来的当前工具选项行/段列表，前端只在切换工具或结构签名变化时重建 DOM，避免旧工具行残留串页 |
| `ui` | 前端热刷新令牌：`int(os.path.getmtime(web_root + '/js/layers.js'))` 整数秒 | 前端首次记下 `KB.UI_VER`，之后发现 `msg.ui` 变了立即 `location.reload()` 拉新页面。**注意**：因为是 `int()` 整秒，同一秒内连 touch 两次整数 mtime 不变就不会触发刷新，部署脚本需保证 mtime 至少 +2 秒 |

## catalog — 可选的模型 / 深度 / 特性文件

只在 `sys.info` 的返回里，不进每帧的 `state`（几十组 ICC，每帧推太浪费）。

```json
{
  "models": ["CMYKA","YCbCrA","XYZA","LABA","RGBA","GRAYA"],
  "depths": {"RGBA":["U16","F32","U8","F16"], "CMYKA":["U16","F32","U8"]},
  "profiles": {"RGBA|U8":["sRGB-elle-V2-srgbtrc.icc","sRGB built-in"], "CMYKA|U8":["Agfa : Swop Standard"]}
}
```

- `models` / `depths` 来自 `Krita.instance().colorModels()` / `colorDepths()`，`profiles` 按 `模型|深度` 分组。
- 后端算一次就缓存在实例上（`_csel_cat`），手机端也只在第一次打开设置面板时拉一次。

## state.pal — 色板

手机上的色板模块读的就是 Krita 自己的 `.gpl` 色板，增删会写回文件，电脑端的色板面板当场能看到。

```json
{
  "id": "default",
  "name": "Default",
  "n": 120,
  "colors": [[255,255,255],[242,242,242]],
  "hist": [[200,60,50],[61,174,233]],
  "list": [{"id":"default","name":"Default"},{"id":"web","name":"Web"}]
}
```

- `id` 是 `.gpl` 的文件名去掉扩展名；`*hist` 是虚拟色板「历史色彩」，只读。
- `colors` **只推前 64 个**——4×4 模块一屏最多 64 块，多的推了也用不上。要摸到后面的，先删前面几个。
- `n` 是色板里颜色总数，用来显示「这一屏放得下几个」。
- `hist` 存在 `kritarc` 的 `[kriboard] palette.history`，新的在前、自动去重（±2 容差）、上限 64。
- `list` 里同时有 `Krita.instance().resources("palette")` 认识的色板和磁盘上新出现还没被扫到的（刚在手机上新建设的那种）。

**历史色彩只认「真正用过一次」的颜色**：直接跟 Krita 原生「历史色彩」同源——多功能拾色器旁边那排色块
（`KisColorHistory`）。Krita 只在**一笔画完**（`KisToolPaint::sigPaintingFinished` →
`KisCanvasResourceProvider::slotPainting` → `sigFGColorUsed`）且前景色自上次用过之后变过时才往里加色
（橡皮擦模式跳过）。后端不自己判断「用过」，只读它：

| 环节 | 做什么 |
|---|---|
| 读原生列表 | `snapshot()` → `_hist_sync()` → `_hist_native()`：找 `ColorSelectorNg` docker 里的 `KisColorHistory` 控件，读它那个 `KisColorPatchesTableView` 的 `QStandardItemModel`（每格 `UserRole` 存 QColor，第 0 格是清空按钮占位）；读不到控件就什么都不动 |
| 合并落盘 | `hist` = 原生列表（顺序照抄）+ `kritarc` 里以前真用过、这轮还没出现的旧颜色，上限 64；有变化才写 `palette.history` |
| 清空 | 本会话里原生非空过、后来空了（连续空 ≥0.35s 才当真）→ 用户在 Krita 点了「清空历史色彩」，这边跟着清 |
| 重启 | Krita 重启后原生列表是空的 → 不动 `kritarc`，`hist` 继续显示以前的记录，直到又用新颜色 |
| 迁移 | `palette.history.ver` 不是 `"2"` → 先清一次旧版「选中即记」攒下的历史（只做一次） |

- 选色入口 `color_set` / `color_set_hsx`（以及 `pal.use`）**只改前景色，不写历史**。
- `pal.use` 的效果就是换前景色；画下去之后由 Krita 自己收进历史色彩，下一帧 `snapshot()` 同步过来。
- 去重带容差：三个通道差都 ≤2 算同一个色（色彩管理来回一趟会差 1～2，死比 `==` 会攒出一堆近似色）。

**写操作走 `param.set`**，`id` 以 `pal.` 开头，后端会分流到色板处理器：

| id | v | 作用 |
|---|---|---|
| `pal.sel` | `"default"` / `"*hist"` | 换当前色板，同时写进 `kritarc` 的 `palette.current` |
| `pal.use` | `[r,g,b]` | 设为前景色（不算用过；真画了才进历史） |
| `pal.add` | `[r,g,b]` | 追加到当前色板末尾（写文件 + 打进 Krita 的活对象） |
| `pal.del` | `8` | 删掉第 8 个，后面的整体前移 |
| `pal.new` | `"名字"` 或 `{name, keepGlobal:true}` | 字符串：在 palettes 目录建 `.gpl` 并切过去；对象带 `keepGlobal`：建好后不改全局 `_pal_id`、不写 kritarc |
| `pal.addto` | `{pal:"色板id", rgb:[r,g,b]}` | 把颜色追加到**指定色板**末尾（写文件 + 更新内存活对象），不改全局当前色板 |
| `pal.delto` | `{pal:"色板id", idx:下标}` | 从**指定色板**删除第 `idx` 个色块（`"*hist"` 只读拒绝），不改全局当前色板 |

**按 id 只读某块色板的颜色**：发 WS `{"op":"pal.get","args":{"id":"色板id"}}`（`*hist` 读历史色彩），返回 `{id, name, n, colors, ro, list}`。它不会切换全局色板，因此五合一右侧色带和色板模块可以同时各显示不同色板、互不干扰。

**为什么要自己写文件**：`krita.Palette.save()` 在这条链路上永远返回 `False`——它内部的 filename 只有 basename（`default.gpl`），`QFile` 按相对路径写不出去。所以持久化走自己的 `.gpl` 序列化。

**新建的色板电脑端要重启才认**：`resources("palette")` 是 Krita 启动时扫出来的表，没有 Python 侧的 reload 入口，`QFileSystemWatcher` 也没盯这个目录（实测改了 `.gpl` 内容、加了新文件，`numberOfEntries()` 都不变）。但已经存在的色板改内容会当场反映——`addEntry` / `removeEntry` 打在同一个 `KoColorSet` 上，色板面板读的就是它。

## param.set 的 `layer.*` / `app.*` 通道

图层批量操作和「应用内动作」都不新开 op —— `server.py` 的 op 表不热重载，加一条就得重启 Krita，而画布上经常有没保存的东西。统一走已有的 `param.set`，按 `id` 前缀分流。

```json
{ "op": "param.set", "args": { "id": "layer.move", "v": { "id": "3f2a…", "above": "9c1b…", "parent": null } } }
```

| id | v | 作用 |
|---|---|---|
| `layer.move` | `{id, above, parent}` | 把图层挪到 `parent` 下的 `above` **之上**；`parent=null` 是根节点 |
| `layer.merge` | `{ids:[…]}` | 按文档顺序从上到下合并，从最下面那对开始 `mergeDown` |
| `layer.group` | `{ids:[…]}` | 新建 `组合 N`，把选中的塞进去，顺序保持 |
| `layer.del` | `{ids:[…]}` | 批量删除 |
| `app.eraser` | `1` | 临时橡皮擦：切到第一根橡皮预设，再调一次切回原来那根 |
| `app.prev_preset` | `1` | 触发 `previous_preset` |

**Krita 的两个硬限制（2026-12-02 实测，探针是 `param.set {id:'layer.probe'}`，结果在 `sys.info().probe`）**

1. `Node.addChildNode(node, above)` 对**已经在同一父级**的节点是**空操作**。要移动必须先 `oldParent.removeChildNode(node)`，再 `newParent.addChildNode(node, above)`。不先摘掉，拖了等于没拖。
2. `above` 的语义是「放在这个节点**上面**」，`above=null` 是**最顶**。Krita 没有「放到某节点下面」的接口，所以「拖到列表最底」实际只能落到最后一行之上（倒数第二格）。前端指示线跟着画在上面，不画在最底部。
3. `Node.mergeDown()` 返回 **bool 不是节点**，合并后要用 id 重新找目标；它只认「并到下一层」，所以多选合并要从最下面那一对开始往上滚。

**临时橡皮擦为什么不用 action**：`actions.get` 返回的 307 个动作里没有任何 eraser 相关项（Krita 没把工具栏那个擦除模式暴露成 action）。实现改成切笔刷预设：`View.currentBrushPreset()` 记下当前，`Krita.instance().resources("preset")` 里找名字含 `eraser` / `橡皮` / `擦除` 的第一根切过去，再触发一次切回记下的那根。

## 图层移动 / 合并 / 擦除模式：2026-12-02 真机实测补充

上面那张表里的用法不变，但下面几条是**在真实文档上踩出来的**，跟临时文档的结论不一样。

**`addChildNode(node, above)` 的 above 在真实文档上会被忽略**

临时文档（`createDocument`）里它认 above，正常插入到 above 之上；`11、3.kra` 这种真文档里它一律把节点塞到最顶，above 形同虚设。`setChildNodes(nodes)` 也不能用——它会把整棵树重排，传进去的第一个元素跑到最顶，其余顺序也乱。

唯一稳定的行为是 `addChildNode(node, None)` = 放到最顶。所以 `layer.move` 的实现是：按目标顺序**从底到顶**，逐个 `removeChildNode` + `addChildNode(n, None)` 重摞。图层多的时候 undo 会变成好几条，但位置是准的。

`layer.move` 因此多了一个 `bottom` 字段：

```json
{ "op": "param.set", "args": { "id": "layer.move", "v": { "id": "…", "bottom": 1, "parent": null } } }
```

Krita 没有「放到某节点下面」的接口，`above=null` 是「最顶」；要「真正的最底」只能靠重摞，`bottom:1` 就是干这个的。

**`mergeDown()` 的真实语义**

- 保留的是**下面那层**，调用它的那层被删掉（跟名字给人的直觉相反）。
- 成功了也返回 `False`，不能拿返回值判断成败。
- 合并后节点会被重建，uid 全变，所以不能预先记住一串 id 依次找。

`layer.merge` 改成按位置做：定位选中块最顶在 `parent.childNodes()` 里的下标 `p`，每次 `kids[p].mergeDown()`，然后 `p -= 1`，每轮重新读一次树。几个都能合，3 个就是两次，4 个三次。

**「临时橡皮擦」= 点 `bnEraser` 按钮**

Krita 的擦除模式（当前笔临时变橡皮，再点一次恢复）不是 action，也不在 `View` 上：`Krita.instance().actions()` 的 307 条里搜不到，`activeWindow()` 的 600 个 QAction 里也没有。它是 Tool Options 里的一个 `QPushButton`：

```python
w = Krita.instance().activeWindow()
for b in w.qwindow().findChildren(QAbstractButton):
    if b.objectName() == "bnEraser":
        b.click()          # 切进/切出擦除模式
```

toolTip 是「把预设变成橡皮擦预设 (覆盖原本混合模式)」。

顺带记一下走不通的那条路：这个版本的 `Krita.instance().resources("preset")` 返回的是**字符串数组**（不是 Resource 对象），`setCurrentBrushPreset()` 只接受 Resource，`Resource` 又不能从 Python 实例化，所以「按名字切到某根橡皮预设」根本做不到。

## 前端触摸拖动：pointercancel 是手机专属杀手（2026-12-02 -31）

任何"长按 + 拖动"的列表交互，只要容器是 `touch-action:auto`（默认），浏览器会在
手指移动十几像素后把手势判成滚动，发 `pointercancel` 终止整条 pointer 序列。
`pointerup` 永远等不到，拖动逻辑中途死亡。

三条必须同时成立：

1. **起拖后拦 touchmove**：`if (dragging && e.cancelable) e.preventDefault()`，
   监听必须是 `{passive:false}`。这是唯一能在手势中途夺回控制权的办法。
2. **别指望中途改 touch-action**：该属性在 pointerdown 瞬间锁定，`startDrag()` 里
   再加 `touch-action:none` 对当前手势无效。
3. **pointercancel ≠ 松手**：必须单独处理成回滚，不能提交移动结果，否则图层会被
   挪到用户没看见的位置。

另：长按阈值 380ms/8px 在真机上不可用（压手指的自然抖动就超 8px），改成 300ms/12px。

## 抓手平移的作用域：必须是「当前 MDI 子窗口」（2026-12-02 backends 0.4.2）

Krita 一个 QMainWindow 里可以并排/层叠多个 QMdiSubWindow，每个文档一个。
平移靠画布自带的两个 QScrollBar，找它们时**不能**在 qwin 全局按 span 挑：
两块画布都 visible 时，先开的那块 span 更大，永远赢，导致抓手只动第一个画布。

正确做法：
1. qwin.findChild(QMdiArea).activeSubWindow() 拿当前画布；
2. 只在它的子树里 findChildren(QScrollBar)，按 span + visible 挑 h/v；
3. 缓存按 sub.winId() 记账，切画布就失效重找；
4. 没有 QMdiArea（非 MDI）时退回全窗口。

切画布：Qt 侧 QMdiArea.setActiveSubWindow()，PyKrita 的 Document/View/Window
都没有 activate 类方法。

## 橡皮擦：认清 eraser_preset_action vs bnEraser（2026-12-02）

Krita 里跟橡皮擦有关的东西有三个，语义完全不同：

- `eraser_preset_action`（文本「切换橡皮擦预设」）—— E 键走的这条。切到橡皮
  预设再切回，原预设不变。**这才是「橡皮擦」。**
- `erase_action` / bnEraser 按钮（「把预设变成橡皮擦预设 (覆盖原本混合模式)」）
  —— 把当前预设临时改成橡皮模式，会污染用户笔刷。**不要拿它当临时橡皮。**
- `Temporary eraser` —— 另一条 action，用途不同。

结论：app.eraser 必须走 `Krita.instance().action("eraser_preset_action").trigger()`；
bnEraser 只作兜底。验证方式：读 `View.currentBrushPreset().name()`，切前切后
必须是两根不同的预设，第二次切回原名。

## 笔刷预设面板（2026-12-02）

新增 `preset.*` 通道，挂在 `param.set` 上（server.py 的 op 表不热重载，加新 op 得重启 Krita）：

- `param.set {id:"preset.use", v:{name:"b) Basic-3 Flow"}}` —— 切预设。
- `param.set {id:"preset.list", v:1}` —— 确保预设索引已建立，返回布尔值（`preset.*` 正式 action 共 3 个）。
- `param.set {id:"preset.refresh", v:1}` —— 丢掉 5 分钟缓存，下次访问强制重建索引。
- 列表走 `sys.diag` 的 `presets` 字段：`{tags:[...], items:[{name, tags, thumb}], cur}`。

### 预设 API 的坑

`Krita.instance().resources("preset")` 返回的是 **dict[str, Resource]**，147 项，key 是预设名。
早期误判成「字符串数组」是因为直接 `for r in res` 迭代拿到 key 去调 `r.name()`。

- `Resource.name()/image()/filename()/type()`
- `View.setCurrentBrushPreset(Resource)` 存在；`View.currentBrushPreset()` 读当前。
- 没有 `Krita.instance().resourceTags`。

### 标签只在 SQLite 里

`%APPDATA%\krita\resourcecache.sqlite`（不是 resource.db，那个不存在）：

- `resource_types`：预设的类型名是 **`paintoppresets`**（不是 `preset`）
- `tags(resource_type_id, name, active)` + `resource_tags(resource_id, tag_id, active)`
- 同一条 resource_tags 常有重复行，必须 `select distinct` + 再去一次重，否则标签会翻倍。

### 缩略图

`Resource.image()` 缩放到 56×56（KeepAspectRatio + Smooth），走 QBuffer 存 JPEG q80 转 base64。
147 张全有图，平均 1.8KB，整包约 290KB；首次构建 ~50ms，前端走 sys.diag 一次拉完。

### 前端

- 左侧抽屉 `#presetDrawer.drawer.left`，`translateX(-102%)` → 0，和右边图层抽屉相对。
- 动作条按钮：`pickAction` 的「应用内」多了「笔刷预设」，`entry.id === 'presets'` → `ctx.openPresets()`。
- 两个抽屉互斥：开预设先 `closeLayers()`，点顶栏「图层」先 `presetsPanel.close()`。
- 标签条 `.ptags` 横向滚动，选中项 `scrollIntoView({inline:'center'})`。

## 笔刷板模块（2026-12-02，替换上一版的「笔刷预设」抽屉）

用户口径：预设抽屉太繁杂，改成模块。像色板一样一格四分，每小块绑一根快捷笔刷；
尺寸 1×1 到 4×4；原来那个预设界面降级为编辑态的选笔目录。

### 后端

`snapshot()` 多了 `preset` 字段（`View.currentBrushPreset().name()`），给笔刷板点亮当前笔刷用；
Mock 同步给了个假名字。其余复用上一版的 `preset.use` / `sys.diag.presets`。

### 模块

- 注册表新增 `brushboard`，`free: {min:[1,1], max:[4,4]}`，默认 2×2。
- 槽位编号行优先：单位格 u 的第 k 个角 = u*4 + k，值存 `opts.slots` 稀疏数组。
- 1×1 = 4 槽、2×2 = 16 槽、4×4 = 64 槽。改尺寸不丢已绑的槽（超出范围的留着，缩回来还在）。
- 普通态点格子 = `param.set {id:'preset.use'}`；编辑态点格子 = 打开目录选一根绑上去；
  目录里的「清空」把这格置空。

### 编辑态点击怎么接进去

`board._wire` 的 pointerup 里 `moved < 6` 时先问模块：`mod.tap()` 返回 true 就不开模块设置面板。
坑：`setPointerCapture` 之后 `e.target` 变成外层 `el`，拿不到子格 —— 所以模块自己在 pointerdown
时记下 `downIdx`，`tap()` 读这个值。

### 布局坑（重要）

`.bb` 是 `display:grid`，只写了 `grid-template-columns` 时行高是 auto，`.bbu` 里的 `img`
会把行撑到 min-content，4×4 的槽变成 48×76，溢出模块。
必须写 `grid-auto-rows: minmax(0,1fr)` + `.bbu` 的 `grid-template-columns/rows` 都用 `minmax(0,1fr)`，
槽才回到 48×48。

### 目录（原抽屉）

`PresetsPanel` 改名 `PresetPicker`：`openPick(slot, current, cb)` 打开，标题显示「第 N 格」，
点预设回调名字并关闭，点「清空」回调 null。高亮两种：`.on` = 这格绑的，`.live` = 电脑当前用的。
动作条里的「笔刷预设」入口已撤掉（旧配置点了会 toast 提示改成模块了）。

### 实测

- 1×1：99×99 模块、4 槽 45×45；2×2：204×204、16 槽 47×47；4×4：414×414、64 槽 48×48。
- 编辑态点第 9 格（空）→ 目录标题「第 9 格」、清空隐藏 → 选一根 → 槽 8 有图、slots[8] 写入。
- 点已绑格 → 「第 1 格」、清空出现、目录里 `.on` 1 个 → 清空 → 槽回 `+`、slots[0] 变 null。
- 普通态点格子能发 preset.use（真机预设因 Krita 窗口不在前台，cur 读回 null，属于环境态）。
- check_plugin 13 步、smoke 全过。前端 20261202-34，后端 0.4.2。

### 补丁：编辑态点不了笔刷板格子（2026-12-02）

三个坑叠在一起，缺一个都点不开：

1. `.editing .mod > *{pointer-events:none}` 是给「整块模块可拖」用的，笔刷板的 `.bb` 也被关掉，
   事件 target 直接落到 `.mod` 上，模块拿不到格子。加 `.editing .mod-brushboard > *{pointer-events:auto}`
   例外，事件照常冒泡到 `.mod`，拖动不受影响。
2. board 在 pointerdown 里 `el.setPointerCapture()`，浏览器立刻对原来的 `.bbs` 发一串
   `pointerout`/`pointerleave`。模块原来监听 `pointerleave` 取消按下，于是 `downIdx` 被清成 -1，
   `tap()` 返回 false，弹出的是模块设置面板。去掉 `pointerleave`，滑出靠 moved 阈值兜。
3. 触摸打开抽屉后，浏览器补一个合成 click，落点正好是刚 `pointer-events:auto` 的遮罩，
   抽屉自己关掉、`cb` 也被清空，于是「选了一根但没绑上」。`openPick` 记 `openedAt`，
   遮罩 click 在 400ms 内不生效。

### 默认尺寸

抓手、色板、笔刷板都改成 `defaultSize: [1, 1]` —— 从托盘拖出来先给最小规格，
用户自己往上调，能看见最小在哪。

实测：编辑态触摸点第 10 格 → 抽屉「第 10 格」147 项；选一根 → slots 写入 + 缩略图出现；
编辑态从格子上起手拖 → 模块移动且不弹目录；普通态点格子 → 只切笔刷。

### 补丁：删除把手压住格子 + 删除前确认（2026-12-02）

用户截图指出笔刷板 2×2 时右上角的红「×」正好压住第 4 格，要求「每次删除之前都提示是否删除」。

**把手外置**：`.mod-del` / `.mod-rz` 原来 `top:3;right:3`（20px），在 45px 的格子里吃掉小半格。
改成 `top:-11;right:-11`（22px），挂在模块边框外面；配套 `.editing .mod{overflow:visible}`，
否则会被 `.mod` 的 `overflow:hidden` 裁掉。普通态仍 `overflow:hidden`，圆角不受影响。
实测 2×2：模块 [30,50,182,182]，× [200,40,22]，与第 4 格无重叠。

**删除确认**：新增 `#confirm` 全屏确认层（`.cfm` / `.cfm-box` / `.cfm-btns`，z-index 70），
`main.js` 的 `askConfirm(msg, okText, onOk)` 挂到 `ctx.confirm`。`board.js` 的 `.mod-del` click
改成先问：「删除「笔刷板」这个模块？」，取消层点外部也等于取消。`ctx.confirm` 没接上时退回直接删。

实测触摸：点 × → 弹层；取消 → 模块仍在；再点 × → 删除 → 模块消失、layout.items 归零。

### 补丁：手柄改成「只有选中的模块才带」（2026-12-02）

上一版把手柄挪到模块外，结果 6px 的格距放不下 22px 的叉——压在隔壁模块上，比压自己还难看。

改成选中制：

- `.mod-del` / `.mod-rz` / `.mod-grip` 只在 `body.editing .mod.sel` 下显示，进编辑态默认选中第一个模块，
  点哪个模块就把手柄挪到哪个，点空格子取消选中。选中的模块 `z-index:9`，手柄不会被邻居盖住。
- 手柄缩到 16px、外移 6px（正好等于格距），视觉上只贴着模块边框，不碰邻居。
  触摸区用 `::before` 撑到 28px。
- `select()` 统一管 sel 类，`render()` 末尾重新挂一次，拖完/改完尺寸不会丢。
- 编辑态第一次点模块只做选中，第二次点才开模块设置面板（`wasSel` 记在 drag 上），
  免得一碰就弹面板。笔刷板的 tap 钩子（点格子开选笔目录）优先于这条。

实测（CDP 真触摸，5 个模块）：进编辑只有动作条带手柄；点抓手→手柄转移且设置面板不弹；
再点抓手→面板弹出；点笔刷板格子→手柄转移+目录打开；点空格→手柄全部收起。全程 `overlap: []`。

### 补丁：动作条选不中 + 笔刷板先选中再进（2026-12-02）

选中制带来两处漏网：

**动作条选不中**：按钮铺满整块，没有空白可点；`.act` 的 pointerdown 又 `stopPropagation`，
board 根本收不到。改在 `bindOne` 里处理：pointerdown 先算 `wasSelAtDown`、再 `KB.board.select(item.id)`，
未选中就直接 return（不启动长按删除、不弹换动作）；已选中才照旧走长按/换动作。
click 里也加同一道判断（`!wasSelAtDown` 只清标记返回）。

**笔刷板点格子直接进目录**：`board.js` 的 pointerup 里把 `if (!d.wasSel) return;` 提到 tap 钩子之前，
第一次点格子只选中，选中后再点才开选笔目录。

实测（真机 8765，动作条 4 个按钮 + 笔刷板 2×2）：
点动作按钮第一次 → `sel:ac`、面板不弹；第二次 → 面板弹出；未选中点笔刷板格子 → `sel:bb`、目录不弹；
再点 → 目录打开。全程无报错。

### 取色器：9 种形状收成 2 种（2026-12-02）

用户拿 Krita 的多功能拾色器截图，要求删掉那排形状缩略图，只留两种。

`colorwheel.js` 的 `PRESETS` 从 9 条（三角/方块/圆盘 × 环/顶条/侧条）收成两条：

- `triangle` 三角：外环 + 三角，顶点纯色、左下黑、右下白，和 Krita 的三角拾色器一致。
- `wide` 宽幅：顶部色相条 + 铺满的方块。`_geo()` 里新增 `main === 'wide'` 分支，
  不做内接正方形，副区以外的矩形全给它，所以 4×2、3×2 这类宽扁模块也是满的。

配套改动：

- 老布局 id 通过 `PRESET_ALIAS` 折到新 id（`ring-triangle→triangle`，其余→`wide`），
  存在 opts 里的旧值不会失效。
- `applyRemote()` 简化为「三角→三角，其余→宽幅」。
- 取色器的 `sizes` 增加 4×3、4×2、3×2，宽幅形状才有意义。
- 设置面板的形状图标新增 `.pm[data-main="wide"]`（顶条 + 一整块渐变）。
- **形状不再跟电脑同步**：`colorModule.update()` 里删掉 applyRemote 调用。
  面板上本来就写着「手机面板为独立调节显示面板，不与电脑同步」，
  但旧代码还会被 `state.picker` 覆盖——用户选完三角，一连接就变回宽幅。
  现在电脑换形状只推字段，不动手机这边的选择。

实测 430×932@2x：4×4 三角模块 414×414、4×2 宽幅 414×204，两种都正常出图；
面板形状只剩「三角 / 宽幅」，图标对应正确。

### 补丁：保留方块 + 三角按原版重算（2026-12-02）

**方块回来了**：上一版把 9 种收成 2 种时把「环 + 方」一起删了，用户要它。现在三种：

- 三角：外环 + 三角
- 方块：外环 + 方块（原来默认那个）
- 宽幅：顶条 + 铺满的方块

老 id 映射相应调整：`ring-square → square`，`bar-square / side-square → wide`，
`ring-wheel → square`，其余 → wide。

**三角的几何重算**：之前三角是从「环内接正方形再缩一圈」里取，
出来宽高比 0.92、底边只有内圆直径的 0.6，又瘦又小，和 Krita 原版差一截。

改成按内圆算等边三角形：

```
rIn = R - ringW
高 = 1.5 * rIn           // 顶点贴内圆顶，底边落在圆心下方 rIn/2
底 = 高 * 2/√3 ≈ 1.155  // 等边
```

4×4 模块实测：环外径 205、环宽 33、内径 172，三角 298×258，宽高比 1.15，
顶点正好贴内圆，底边在圆心下方 —— 和 Krita 截图的比例对上了。

### 取色器现在的三种形状（2026-12-02）

| id | 名字 | 结构 |
| --- | --- | --- |
| triangle | 三角 | 外环 + 等边三角（顶点纯色、左下黑、右下白） |
| square | 方块 | 外环 + 方块 |
| wide | 宽幅 | 顶条 + 铺满的矩形，宽扁模块也满 |

形状只听手机的，电脑配置不覆盖。

### 补丁：默认方块 + 三角标记映射 + 去锯齿（2026-12-02）

**默认形状改成方块**：`Picker` 构造里 `preset = PRESET_BY_ID.square`，
设置面板无 preset 时也高亮方块。新拖出来的取色器就是「环 + 方」。

**三角标记飘走**：`_curUV()` 的三角分支第二分量原来直接返回 `v`，
但三角的纵向位置是 `1-y = s*v`（画的时候 wA = 1-y、wC = tu*y，反解得 y = 1-sv）。
结果 s 越小标记越往高处飘，拖到三角下半部时白圈会跑到上半部甚至三角外面。
改成 `[v(1-s)/(1-sv), s*v]`。实测四个 s/v 组合往返一致，
触摸三角内三点 u=0.35/0.5/0.6，标记落点与手指完全重合。

**锯齿**：`_paintPlane()` 原来固定 64×64，三角斜边放大四五倍后台阶明显。
改成按显示尺寸取纹理（`min(384, max(96, 显示边长×dpr))`），三角外像素从黑色不透明
改成全透明（裁剪边缘不再露黑牙）。同样缩放下三角顶点和斜边都平了。

### 捏合合并：从「两层」扩到「手指盖住多少层就合多少层」（2026-12-02）

旧逻辑只有两种：多选态合勾选的，否则固定合「当前层 + 下一层」，所以三指以上的
捏合永远只能并两层。现在改成按位置取层：

1. `touchstart` 两指落下时，用两指的 clientY 区间筛 `#layerList .layer`，
   `r.bottom > top && r.top < bot` 的行全部算进本次捏合范围；
   组行（`group:true`）和「与第一行 depth 不同」的行会被剔掉 —— 后端 `_layer_merge`
   要求同父、连续，跨组传过去只会静默 return。
2. 捏的过程中这些行加 `.inpinch`，按指距实时叠压：
   `translateY(-i * rowH * (1-ratio) * 0.92)`，同时 `opacity` 递减，
   看起来就是这几层被手指捏在一起。
3. 松手时如果指距比 < 0.64，把这批行的 `_lid` 按 DOM 顺序发
   `param.set {id:'layer.merge', v:{ids}}`，一次并掉；不够阈值就复原。
4. 两指只盖住一行时退回原行为（当前层 + 下一层），只盖住空白不动。

后端不用改：`_layer_merge` 本来就是循环 `mergeDown()`，支持任意层数。
多选合并走 `_batch` → `layer.merge`，和捏合是同一条通道，所以「多选几个再合并」
与「捏合这几个」结果一致。

实测（devserver mock）：3 层捏合 → 11→9、9→7 连续成功；4 层捏合 → 5→2，
toast「合并 4 层」；捏到 0.8 松手层数不变、`.inpinch` 和 transform 全部清干净；
两指压在一行内 → 合并 2 层。

### 设置页 + 模块组预设（2026-12-02）

顶栏 `#btnReset` 右边加了齿轮 `#btnSet`，打开全屏 `#settingsPage`（`z-index:70`，
`position:fixed`，自己带滚动，不挤 board 的高度）。

- **模块组预设**：`localStorage['kriboard.presets.v1']`，每项
  `{id,name,cols,rows,items,at}`，`items` 就是 `board.layout.items` 的深拷贝。
  「保存当前布局为预设」自动命名「预设 N」；「应用」把 items 灌回 `board.layout`
  后 `render()+save()`；「删除」走 `askConfirm` 确认层。
  应用时会过滤掉 `KB.REGISTRY` 里已经下线的模块类型，避免旧预设把 render 撞崩。
- **布局**：同一页放了「恢复标准布局」（`board.reset()`），编辑态顶栏的「重置」保留。

预设只存布局和每个模块的 `opts`，不存画布/笔刷的实时状态。

### 布局存档搬到 PC：换端口/IP/清缓存都不回默认（2026-12-02）

之前布局只写 `localStorage['kriboard.layout.v2']`。手机访问的 origin 是
`http://<PC-IP>:<port>`，一旦端口漂移（7634 被占会 +1 到 7635）、PC 的 IP 变了
（DHCP 续租）或者浏览器清了数据，origin 一变 localStorage 就是空的，页面只能
落到 `KB.DEFAULT_LAYOUT` —— 表现就是「每次重连都回预设模板」。

现在改成双写：

- `Board.save()` 先写 localStorage，再 400ms 防抖 `POST /layout`，
  同时把 `at = Date.now()` 写进布局对象，作为最后改动时间。
- `Board.load()` 先用 localStorage 立即渲染，再 `GET /layout`；
  只有 `远端.at > 本地.at` 且用户还没动过（`_touched` 未设）时才覆盖并回填 localStorage。
- 服务端 `Bridge` 把存档写到 `~/.kriboard/layout.json`（原子替换 `.tmp`）；
  `MockBackend` 用 `layout-dev.json`，跑 devserver 不会冲掉真机布局。
- `GET /layout` 无存档返回 `{}`；`POST /layout` 要求 `{items:[...]}`，否则 400。

`server.py` 改了，**必须重启 Krita** 才生效（op 表与 HTTP handler 都不热重载）。
重启后第一次摆好布局会写盘，之后换端口、换 IP、清缓存都会从 PC 捞回来。

### 连接过程可见、可中断 + APK 加载层（2026-12-03）

之前页面打开到第一次连上之间只有深色背景，`Link._retry()` 无限重试、没有取消入口，
地址打错时只能关标签页。

网页端：

- `index.html` 最前面放 `#boot` 遮罩（`z-index:90`），打开即有「kriboard / 正在连接 Krita…」。
- `transport.js` 加 `abort()` / `resume()`：abort 置 `manualClose`、清 `retryTimer` 和
  `openTimer`、关 ws，之后不再自连；resume 复位重来。
- `connect()` 加 6 秒握手超时：`readyState !== OPEN` 就主动 close，避免浏览器一直挂在
  CONNECTING、`onclose` 永远不来。
- `_retry` 事件带 `{wait, n}`，遮罩显示「连不上 Krita，正在重试… / 第 N 次 · X 秒后再试 / 地址」，
  底部「停止」；停止后变「已停止连接」+「重试」。
- 连过一次之后再掉线不走全屏遮罩，只在顶部压一条 `.lostbar`（「连接断了，X 秒后重连…」+ 重连），
  不挡着继续看板子。

APK 端（`android/java/.../MainActivity.java`）：

- `load()` 先盖一层 `buildLoading()`（「正在连接 / http://addr/ / 提示 / 取消」），
  `onPageFinished` 才 `hideLoading()`。
- 12 秒 `postDelayed` 超时：`web.stopLoading()` + `showError(addr, "等了 12 秒没有响应")`。
- 「取消」→ `cancelLoad()`：停加载、销毁 WebView、进错误页（重试 / 换一个地址）。
- 加 `onReceivedHttpError`：主框架 404/500 也直接进错误页，不再显示一张空白网页。
- `showError` 只 `hideLoading()` + `removeAllViews()`，不在 WebView 自己的回调栈里 destroy。

用 `aapt2 + javac + d8 + zipalign + apksigner` 重打（工具链在 `D:\AndroidBuild`，
工作目录 `C:\kb_build`，aapt2 不认中文路径）。签名沿用 `keystore/kriboard.jks`。
APK 只是 WebView 容器，页面仍从插件实时取（`LOAD_NO_CACHE`），以后改前端不用重装 APK。
