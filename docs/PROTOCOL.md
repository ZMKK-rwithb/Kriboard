# kriboard 协议

WebSocket，`ws://<ip>:<port>/ws`，全部是 JSON 文本帧。

## 客户端 → 服务端

```json
{"op":"brush.size.set","id":12,"args":{"v":24}}
```

带 `id` 的会收到 `ack`；不带 `id` 的用于高频指令（滑块、色轮），没有回执，也不重试。

## 服务端 → 客户端

| t | 说明 |
|---|---|
| `welcome` | 握手后第一条。`{mock, port, modes:[{id,label}], params:[{id,label,min,max,scale,unit}]}` |
| `state` | 8Hz 状态推送（见下） |
| `layers` | 图层结构变化时推送 |
| `ack` | 指令回执 `{id, ok, ret/err}` |
| `pong` | 心跳回显，客户端算 RTT |

`state` 载荷：

```json
{"t":"state",
 "brush":{"size":24,"opacity":100,"flow":100},
 "params":{"brush.size":24,"brush.opacity":100,"brush.flow":100,
           "brush.rotation":0,"canvas.zoom":100,"canvas.rotation":0},
 "range":{"size":[1,2000],"opacity":[0,100],"flow":[0,100]},
 "color":[200,60,50],
 "focus":false,
 "doc":{"name":"x.kra","w":2480,"h":3508},
 "layers_rev":1234567,
 "active_layer":"0/1"}
```

`params` 是**可绑定参数的当前值**，`welcome.params` 是**参数表**（量程/单位/刻度）。
手机上的旋钮/滑块绑哪个 id，就从 `welcome.params` 取量程、从 `state.params` 取值。
`range` 只留给老的 `brush.size/opacity/flow` 三条指令用，新代码读 `params`。

`range` 是给老通道 `brush.size/opacity/flow` 留的兼容量程，新代码一律读 `params`。
`BRUSH_SIZE_MAX` 改了，量程会跟着走；后端检测到实际笔刷比量程还大时也会自动放大上限，
不会出现调不过去的情况。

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

`revision` 一变服务端才重推整棵树，避免每秒传一堆缩略图。

## 指令表

| op | args | 说明 |
|---|---|---|
| `ping` | `{ts}` | 心跳 |
| `hello` | `{}` | 重新握手，触发 welcome + state |
| `state.get` | `{}` | 主动取一次状态 |
| `layers.get` | `{}` | 取图层树 |
| `actions.get` | `{}` | 取全部菜单动作 `[{id,label}]` |
| `brush.size.set` | `{v}` | 笔刷直径，像素 |
| `brush.opacity.set` | `{v}` | 0–100 |
| `brush.flow.set` | `{v}` | 0–100 |
| `param.set` | `{id,v}` | 通用参数写入，`id` 见 `welcome.params` |
| `params.get` | `{}` | 取参数表 |
| `brush.step` | `{k,d}` | 相对步进（给实体快捷键用）。`k` 传 `pan.x` / `pan.y` 时走画布平移，不碰笔刷 |
| `color.set` | `{rgb:[r,g,b]}` | 设前景色 |
| `layer.select` | `{id}` | 选中图层 |
| `layer.opacity` | `{id,v}` | 0–100 |
| `layer.visible` | `{id,v}` | 布尔 |
| `layer.mode` | `{id,v}` | 混合模式 id |
| `layer.rename` | `{id,v}` | 改名 |
| `layer.locked` | `{id,v}` | 锁定 |
| `layer.alpha` | `{id,v}` | 透明度锁定（α） |
| `layer.inherit` | `{id,v}` | 继承透明度 |
| `layer.collapse` | `{id,v}` | 组展开/折叠 |
| `layer.op` | `{op,id}` | `raise` / `lower` / `duplicate` / `merge` / `remove` |
| `layer.add` | `{kind}` | `paintlayer` 或 `grouplayer` |
| `action.trigger` | `{id}` | 触发任意 Krita 菜单动作 |
| `focus.set` | `{on}` | 专注模式：全屏 + 隐藏 docker + 藏任务栏 |
| `sys.info` | `{}` | 平台 / Python / 文档信息 |
| `sys.diag` | `{}` | 取色 API 排查：把每个候选函数的实际返回摊开 |
| `sys.reload` | `{}` | 热重载后端模块，改完代码不用关 Krita |
| `canvas.pan` | `{dx,dy}` | 平移画布，单位是屏幕像素。正数 = 手指往右下推，内容跟着走 |

**抓手为什么走 `brush.step`**：`server.py` 的 op 表不热重载，新加一条 op 得重启 Krita，而画布上常有没保存的东西。所以抓手的位移借了 `brush.step` 这条已注册的高频增量通道，后端按 `k` 分流到画布滚动条。`canvas.pan` 是正式入口，重启后可用，两者行为一致。

**平移是怎么实现的**：Krita 没有平移 API。画布 widget 是 `KisOpenGLCanvas2`，真正的滚动条是 `KisCanvasController` 建的 QObject 子级、不在 widget 树里（`Canvas.findChildren` 返回空，parent 也被包成裸 QWidget）。全窗口 388 个 `QScrollBar` 里只能靠「调速范围跨度」认人——画布那两条是一千多的四位数，其它面板都远小于这个数。拿到后 `setValue(value - d)` 就完成平移，走 Krita 自己的 `valueChanged → 重绘`。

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
| `pal.new` | `"名字"` | 在 palettes 目录建一个 `.gpl`，并切过去 |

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
- `param.set {id:"preset.refresh", v:1}` —— 丢掉 5 分钟缓存，下次 diag 重建。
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
