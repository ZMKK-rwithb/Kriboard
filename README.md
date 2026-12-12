# Kriboard

> 说明站 / Docs site：<https://zmkk-rwithb.github.io/Kriboard/>
> 下载 / Downloads：<https://github.com/ZMKK-rwithb/Kriboard/releases>

把 Krita 的面板搬到手机上，让电脑屏幕只剩画布。

现在包含：**取色器**（9 种形状 / 4 种色彩模型）、**旋钮与滑块**、**图层抽屉**（多选、拖动排序、拖进 / 拖出组）、**笔刷板**、**可自定义的 4×8 模块网格**，以及**蓝牙 / 无线 / 有线**三种连接方式。

---

## 先试用，不装 Krita

```bash
python tools/devserver.py
```

终端会打印两个地址，手机用浏览器打开「手机」那一行（要和电脑同一个 Wi-Fi）。
这时后端是 mock，界面能完整操作，只是不会真的改 Krita。

同一个地址在电脑浏览器里也能开，方便改样式。

---

## 装进 Krita

```bash
python tools/install.py
```

然后：

1. 重启 Krita
2. `设置 → 配置 Krita → Python 插件管理器`，勾选 **kriboard**，确定
   （装的时候脚本已经把它写进 `kritarc` 的 `[python] enable_kriboard=true`，通常不用再勾）
3. 画面里会浮出手机要访问的地址，例如 `http://192.168.0.100:8765`
4. 找不到地址了？`工具 → 脚本 → kriboard 面板地址`

改完插件想验证会不会加载失败，不用开 Krita：

```bash
python tools/check_plugin.py
```

它用假的 Krita / PyQt5 把 `setup()` 到 WebSocket 全链路跑一遍，会告诉你哪一步断了。

Windows 防火墙第一次会弹窗，要允许专用网络访问，否则手机连不上。

卸载：删掉 `%APPDATA%\krita\pykrita\kriboard` 和同目录的 `kriboard.desktop`。

---

## 装到手机上：APK

`android/kriboard-beta1.apk` 已经打好并签名，直接用。

1. 把 apk 传到手机（数据线拷、微信/QQ 发文件都行）
2. 手机上点开安装，如果提示「未知来源」，允许一次
3. **蓝牙（推荐，不用路由器）**：先和电脑配对，手机开「蓝牙网络共享」，电脑在蓝牙设置里加入这个网络——两边必须在同一个网络里，点「蓝牙连接」会自动扫 192.168 网段
4. 无线：填电脑地址（`192.168.0.100:8765`），之后自动记住
5. 有线：数据线连电脑，手机开「USB 调试」，点「有线连接（USB）」

它是原生 WebView 壳，比浏览器好在：没有地址栏、屏幕不会自动熄灭、
全屏沉浸（导航栏也藏掉）、连不上时给的是重试页而不是浏览器的错误页。

**它不打包前端资源**，页面还是由 Krita 插件现发，所以改 UI 不用重新打 APK。

重新构建：

```bash
bash android/build.sh
```

不用 Gradle——这台机器上没有 Gradle 也没有外网，脚本直接用
`aapt2 + javac + d8 + zipalign + apksigner` 手动串起来，构建在 `C:/kb_build`
下进行（aapt2 不认中文路径）。

---

## 图层

对齐 Krita 图层面板：

- **顶部**：当前图层的混合模式 + 不透明度滑条
- **每行**：可见性、缩略图、名称、混合模式·不透明度，右侧 **锁 → α → 继承（棋盘格）**
  —— 顺序和图标都跟 Krita 一致
- **组**：有展开/折叠箭头，子层缩进
- **底部**：新建、组、复制、下移、上移、属性、删除（合并也在属性里），图标取自 Krita

混合模式**不是手写的**，是从 Krita 图层面板的下拉框里导出来的完整清单：
132 个模式、14 个分组（常用 / 变亮 / 变暗 / 负片 / 颜色混合 / 二元逻辑 / HSI·HSL·HSV·HSY /
取模运算 / 二次方 / 数学运算 / 其他），带搜索。存在 `web/modes.json`。

导出的办法（Krita 升级后要重导就照这个来）：`cmbComposite` 的 model 里只有文本没有 id，
`setCurrentIndex` 也不会触发应用——必须 `setCurrentIndex(i)` **再** `activated[int].emit(i)`，
因为 Krita 的槽读的是控件自己的 currentIndex。又因为有 `KisSignalCompressor` 合并信号，
emit 之后要等约 100ms 才能从 `activeNode().blendingMode()` 读到结果。

**顺序和 Krita 一致：顶层排在最上面。** Krita 的 `childNodes()` 是自下而上的，
后端遍历时倒着走，id 仍然用原始下标，所以 `_find` 不会错位。

缩略图是 Krita 现成的 48px 图，随图层树一起推。

### 图标是原版的

`web/icons/*.png` 不是画的，是从你机器上跑着的 Krita 里**直接导出来的**：

```python
# 遍历 KisLayerBox 的 QToolButton，读它手里的 QIcon
for btn in docker.widget().findChildren(QToolButton):
    btn.icon().pixmap(48, 48).save(buf, "PNG")
```

`Krita.instance().icon("visible")` 这种按名字取的路子基本取不到东西
（图标编译在 Qt 资源里，磁盘上只有 app 图标），但 docker 上的按钮本身就攥着真的 QIcon。

眼睛、锁是 `Krita.instance().icon(name)` 里少数能命中的（`visible` / `layer-visible-off` / `layer-locked` / `unlocked`）。
**α** 是文字字形；**继承透明度**按 Krita 的样子画成棋盘格（`icons/inherit.png`）——
这两个按名字取不到，Krita 是在绘制时直接画的。

Krita 升级换了图标想重导一遍，见 `backends.docker_icons()`，指令是 `ui.docker_icons`。

---

## 手机上怎么用

| 操作 | 效果 |
|---|---|
| 转色相环 | 改色相，每 18° 震一下 |
| 点色环内方块 | 改饱和度 / 明度 |
| 按住旋钮转圈 | 顺时针变大、逆时针变小，转满一圈走完整个量程，每 5% 震一下 |
| 双击旋钮 | 回到默认值 |
| 空白处左滑 | 滑出图层抽屉 |
| 点图层行 | 选中并打开属性（不透明度 / 混合模式 / 上移下移复制删除） |
| 点眼睛 | 切换可见 |
| 长按任意模块 | 进编辑模式 |
| 编辑模式拖动模块 | 移到别的空格；放不下就弹回原位 |
| 编辑模式点模块 | 开设置：换规格、换绑定参数、删模块 |
| 底部托盘拖到空格 | 放置新模块；点一下 = 丢到第一个空位 |
| 动作条按钮（编辑模式点） | 重新绑定成 Krita 里任意一个菜单动作 |

布局存在手机浏览器的 localStorage 里（`kriboard.layout.v2`），换手机就没了。「恢复默认」可以重置。

---

## 模块基：4 × 8 的刚性面板

界面就是一块 **4 列 × 8 行**的「模块基」，正常比例下整块一次看全；短屏装不下时整块纵向滚动，不会裁掉任何一行。
32 个格子里空着的那部分显示成虚线框 + 加号——这就是面板本来的样子，不是提示。

模块只能占整数个格子，**尺寸由模块自己的规格决定，不能自由拉伸**：

| 模块 | 规格 |
|---|---|
| 动作条 | **自由** 1×1 ~ 4×4，从托盘拖入时是 1×1，放好后再调宽高；按键可整条统一换 1×2 / 2×1 / 2×2 |
| 旋钮 | 2×2 |
| 滑块 | 4×1 / 3×1 / 2×1 / 1×4 / 1×3 / 1×2（宽为 1 时自动变竖版） |
| 取色器 | 4×4 / 3×3 / 2×2 |
| 图层条 | 4×1 / 3×1 / 2×1（2 格宽自动用紧凑排版） |

规则是「一格一格算」：模块的 `w/h` 直接就是占了几格，网格固定 4 列 × 8 行，不会自己长高。
放不下的位置直接拒绝并弹回原位，不做推挤——面板是刚性的，模块不会互相挤开。

格子边长取「按宽算」和「按高算」里小的那个，但最低 40px：低于 40px 手指点不准，
所以短屏（横屏、折叠屏外屏、分屏）不再把面板压扁，而是让整个面板纵向滚动；
横屏编辑态的托盘也会收成一行横滑，把高度让给面板。

旋钮是转圈拧的：按住盘面绕圆心转，顺时针变大、逆时针变小，转 360° 走完整个量程（`knob.js` 的 `sensitivity`）。
用的是转过的角度、不是「手指指到几度」，所以按在盘面任何位置都不会跳值；
指尖压在盘心数字上时先不认角度（死区），等划出死区再重新对表，避免半径小的时候 1px 抖动变成几十度。

### 旋钮 / 滑块能绑哪些参数

绑定表由后端下发（`backends.PARAMS`），目前是 Krita Python API 能连续调节的全部：

`brush.size` 笔刷大小、`brush.opacity` 不透明度、`brush.flow` 流量、
`brush.rotation` 笔刷旋转、`canvas.zoom` 画布缩放、`canvas.rotation` 画布旋转。

在模块设置里点一下就能换绑，量程和单位跟着参数走。

### 托盘与规格预览

编辑模式下底部是模块托盘，每一项是「模块 × 规格」。拖动时跟手一个半透明方块，
落点有虚线预览，绿色可放、红色不可放。调试入口：

- `#blank` 空白模块基（32 个空格 + 托盘）
- `#specs` 所有规格摆一遍
- `#metrics` 顶栏显示真实视口、算出来的格子边长、是否横向溢出

---

## 为什么是浏览器而不是 APK

插件本身起了个 HTTP + WebSocket 服务，页面就放在 `krita/kriboard/web/`。
好处是改一行刷新就生效，不用等打包；坏处是浏览器限制了几件事：

- **屏幕常亮**（Wake Lock）要求安全上下文，`http://192.168.x.x` 不算，所以这条现在会静默失败。真要落地得给局域网挂个证书，或者后面换成 WebView 壳。
- 不能装成 PWA，地址栏会占几十像素。全屏后可以接受，但不理想。

后面要打包成 APK 的话，这套前端可以直接塞进 WebView 或 Capacitor，逻辑不用改。

---

## 结构

```
krita/kriboard/
  __init__.py        Krita 插件入口：起服务、挂菜单、主线程定时器
  server.py          HTTP + WebSocket（纯标准库）+ 主线程调度器
  backends.py        KritaBackend / MockBackend
  web/               手机端界面
    js/board.js      模块基：4×8 刚性网格、空格渲染、拖放落位、规格校验
    js/modules.js    模块注册表（规格制度）+ 各种模块的渲染
    js/knob.js       旋钮
    js/colorwheel.js 取色器
    js/layers.js     图层抽屉
    js/main.js       粘合
tools/
  devserver.py       脱离 Krita 跑 mock
  smoke.py           协议冒烟测试
  check_plugin.py    用假 Krita 跑一遍完整加载链路（不用开 Krita）
  install.py         装进 pykrita
docs/PROTOCOL.md     指令协议
```

### 量程由后端给，前端不猜

`state` 里带一个 `range`：

```json
"range": {"size":[1,2000],"opacity":[0,100],"flow":[0,100]}
```

旋钮收到就按这个重设量程。想改手机上手感，只改 `backends.py` 里的 `BRUSH_SIZE_MAX`，
不用碰前端。

### 两个关键设计

**所有 Krita 调用都在 GUI 线程。** socket 线程里碰一次 `activeDocument()`，Krita 就可能卡死或随机崩。所以中间放了一个 `Pump`：后台线程把函数塞进队列，主线程用 8ms 的定时器抽干。读状态走同步等待，写指令直接排队不等。

**指令按「可丢」设计。** 拖一次滑块一秒会产生几十条消息，全部排队就会越拖越滞后。前端用 `Throttle` 只保留最新值，后端拿到就执行，不保证顺序也不重试。

---

## 已知限制

- **笔刷参数只覆盖大小 / 不透明度 / 流量。** Krita 的 Python API 就暴露这一层，笔刷编辑器里那些细粒度参数没有接口。
- **前景色走 `View.foregroundColor()`，返回 `ManagedColor` 不是 `QColor`**，分量是 0–1 归一化的。
  写成 `foreGroundColor()`（中间大写 G）会静默失败；拿 QColor 的方式去读 `ManagedColor` 也会失败。
  非 RGB 文档（CMYK 等）目前读不出颜色，`state.color_ok` 会是 `false`。
- **图层 opacity 是 0–255 不是 0–1**，写入后会读回校验，单位不对自动换另一种再试。
- **混合模式的 id 可能对不上。** Krita 各版本的内部 id 有差异，写失败会静默跳过，界面靠状态回读自动纠正显示。
- **图层 id 用的是路径**（如 `0/2`），图层结构一变就会错位，下一轮状态刷新会自动修正。
- **没有图像流。** 手机上看不到画布缩略图。图层缩略图是有的（48px PNG base64，随图层树一起推）。
- **专注模式**会隐藏所有 docker 并让 Krita 全屏，同时调 `user32.dll` 藏 Windows 任务栏。退出时按记录的状态恢复。

---

## 许可证

[Unlicense](LICENSE) —— 我放弃这个项目的全部版权和相关权利，把它贡献给公共领域。
随便抄、随便改、随便卖、随便闭源分发，不用署名，不用问我。

唯一要说清的一点：项目通过 `import krita` 调用 Krita 的 Python API，
这部分接口的使用本身仍受 Krita 自身的 GPL-3.0 约束。
本项目自己的代码不受此限。
