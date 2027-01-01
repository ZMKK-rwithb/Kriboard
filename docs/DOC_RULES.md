# Kriboard 文档维护长期规则（DOC_RULES）

> 适用范围：所有改 Kriboard 代码、写 Kriboard 文档的人与 AI 工具（豆包、Trae、其他 IDE 代理等）。
> 这份文件不是摆设：它和根目录 `.trae/rules/project_rules.md`、`tools/check_docs.py` 是一套组合约束。

---

## 1. 为什么有这个规矩

以前吃过太多次亏：代码改了好几版，官网说明还停在老黄历——模块数对不上（页面写 10 个，实际已经加到了 12 个）、菜单名少一层「脚本」让人在 Krita 里翻半天找不到入口、推送频率和笔刷上限写错、甚至鸿蒙专页里把产品名和仓库地址拼错。

更让人头疼的是旧版文档的文风：整篇都是冷冰冰的条目堆叠，告诉你「是什么」，不告诉你「为什么这么设计、按下去会发生什么、踩坑了怎么办」。画手看了一头雾水，开发者照着抄也踩雷。

所以定下了几条雷打不动的长期规矩：**文档分两套各写各的、改内容改生成器源、代码和文档一起交付、说人话、不吹牛说未发布的功能已经能下载。**

---

## 2. 双独立页面铁律

说明文档是**两套完全独立的 HTML**，各有自己的多级可折叠目录树和全文检索索引，顶栏有胶囊按钮互相切换，并都能跳回 `index.html`（官网首页）和 `changelog.html`（更新记录）：

| 页面文件 | 给谁看 | 写什么 / 不写什么 | id 与索引前缀 |
| --- | --- | --- | --- |
| `docs/manual.html` | **普通用户、画手**（默认打开的用户版） | 怎么安装启用、怎么连上电脑、怎么摆面板、12 个模块各自怎么用、手势怎么做、坏了怎么排查。不要把满屏 Python 类名、Qt 信号、AST 术语塞给画手；非提不可的专业词要用大白话翻译一句。 | 全部 `u-` 开头（如 `u-mod-five`） |
| `docs/developer.html` | **改代码、做插件、查协议的开发者** | 整体架构、WebSocket/HTTP 全协议表、`param.set` 子命令、后端 Krita API 踩坑实录、前端状态机与几何公式、音效合成、安卓 APK 打包、测试与发布流程。 | 全部 `d-` 开头（如 `d-protocol`） |

两条硬要求：
- **两套索引必须完全隔离**：用户版里搜不到开发者版的章节 id，反之亦然；两页的节点 id 集合交集必须为空，各自检索只搜自己内嵌的 `window.DOC_INDEX`。
- **纯本地静态可离线打开**：两页 CSS/JS 全部内联，不引用任何外部字体 CDN（尤其不许再引旧版外部飞书字体域名），图片一律走相对路径 `assets/...`，双击文件用 `file://` 打开时目录树、检索、互切链接都必须能正常工作。

---

## 3. 内容源与构建命令（改源不改生成物）

`docs/manual.html` 和 `docs/developer.html` 都是**生成出来的产物**。直接手改 HTML 一时爽，下次一跑构建就全部覆盖白干。所以**改内容一律改 `tools/docgen/` 下的 Python 源文件**。

### 3.1 用户版内容源
- `tools/docgen/manual_part1.py`：第 1～5 章（入门、连接、界面与网格、编辑布局、手势等）
- `tools/docgen/manual_modules_a.py`：第 6 章前段模块与模块总表（`build_modules_a` 等）
- `tools/docgen/manual_modules_b.py`：五合一套件（`build_five`）与工具箱+工具选项套件（`build_toolkit`）
- `tools/docgen/manual_part3.py`：第 7～12 章（iOS、鸿蒙、设置、性能、常见问题、许可等）
- `tools/docgen/manual_content.py`：把上面几卷汇总成 `build_manual_args()`

### 3.2 开发者版内容源
- `tools/docgen/dev_part1.py`：架构总览、目录地图与 47 条踩坑表
- `tools/docgen/dev_part2.py`：通信协议全表（用 AST 现场解析 `krita/kriboard/server.py` 的 `_build_ops`，源码加了 op 表会自动跟着长）与 `param.set` 子命令、状态字段
- `tools/docgen/dev_part3.py`：后端实现（`backends.py`、`server.py` 等）与 Krita API 细节、36 工具短名表
- `tools/docgen/dev_part4.py`：前端实现（网格几何、手势状态机、参数同步防闪烁、工具箱渲染修复等）
- `tools/docgen/dev_part5.py`：音效合成、安卓 APK 打包、外壳与设置、测试体系、维护与发布
- `tools/docgen/developer_content.py`：把五卷汇总成 `build_developer_args()`，并在汇总时断言 id 全为 `d-` 且不重复

### 3.3 框架样式与交互骨架
- `tools/docgen/styles.py`（配色与深浅色 CSS）、`tools/docgen/scripts.py`（目录树折叠、检索浮层、键盘快捷键、主题切换）、`tools/docgen/page.py`（整页拼装）、`tools/docgen/htmlkit.py`（`P / UL / CO / NEW` 等 HTML 小助手）。

### 3.4 构建与校验命令
在仓库根目录运行（Windows PowerShell 下统一加 `-X utf8` 防止中文编码炸掉）：

```powershell
python -X utf8 tools/build_docs.py            # 生成 manual.html 和 developer.html
python -X utf8 tools/build_docs.py --manual   # 只重新生成用户版 manual.html
python -X utf8 tools/check_docs.py            # 跑全部 9 组自动校验，全 PASS 退出码才是 0
```

---

## 4. 长期硬规矩：先同步两套文档，再算功能完成

以后**每次新增功能、删掉功能、修改交互行为 / 默认值 / 快捷键 / 协议字段 / 菜单路径 / 模块数量**，都必须：

1. **先同步修改对应的内容源**：普通用户能感知到的变化改 `manual_*` / `manual_modules_*`，协议、后端接口、内部实现变化改 `dev_part*`，两边都沾边的**两边都要改**（用户版讲清怎么用和什么现象，开发者版讲清协议字段和实现原理）。
2. **跑构建**：`python -X utf8 tools/build_docs.py`。
3. **跑守门员**：`python -X utf8 tools/check_docs.py` 全部通过（退出码 0）。

只有这三步都做完，这个功能的开发工作才**再算完成**。**不允许「代码先合并、文档以后补」**——「以后补」在这个项目里已经证明等于永远不补。`tools/check_docs.py` 会用 AST 现场核对 `server.py` 里的全部 op，源码加了新指令而文档没写，校验脚本会直接报出缺了哪个 key。

面向完全不懂技术的画画人，iOS 与鸿蒙是**两套完全独立的纯静态图解页**：简体主页面为 `docs/ios.html`（只讲 iPhone/iPad）与 `docs/harmony.html`（只讲华为/鸿蒙），并各有两张纯静态语言姐妹页 `ios-tw.html` / `ios-en.html` 与 `harmony-tw.html` / `harmony-en.html`。这 6 张页面**全部零 `<script>`、零设备切换器、不交叉显示对方平台步骤**（语言之间只用顶部纯 `<a href>` 链接互切，链接带 `data-keep-href`）。简体内容源都在 `tools/docgen/start_page.py`，`tw` 与 `en` 静态页由 `tools/site_i18n_build.py` 的 `write_mobile_static_variants()` 在构建时从词典渲染并自动把跨平台链接指向同语言版本，由 `tools/build_docs.py` 统一生成，**禁止手改这 6 个生成出来的 HTML**。官网首页的 `site.js` 会按当前识别语言把指向 `ios.html` / `harmony.html` 的引导链接自动改写成对应语言版。原有的长篇参考文保留为静态页 `docs/ios-detail.html` 与 `docs/harmony-detail.html`（供查系统分支、卓易通、USB 细节等进阶问题）。菜单路径与「Kriboard · 网页端地址」弹窗界面必须与 `panel.py` 一致；尚未发布的新功能如实标注版本状态（不要写成线上已能下载，也不要在 manual/changelog 里硬塞禁词串触发守门误报）。

除上述页面外，改到相关内容时也要顺手核对：`docs/index.html`（注意中英双语 `<span class="zh">` / `<span class="en">` 两处同步改）、`docs/changelog.html`、`docs/harmony.html`、`docs/ios.html`、`docs/PROTOCOL.md`、`docs/网页版连接指南.md` 和根目录 `README.md`。

---

## 5. 文风与人味指南（正反例对比）

用户明确说过：不要旧 DeepSeek 那种没人味的公文腔和 AI 八股。我们要写的是**「懂行的朋友坐在旁边手把手教你用」**的语气。

**写作四要素：**
1. **讲人话**：短句优先，能用「点一下」就别写「执行单次触发操作」，非用不可的技术词当场用大白话解释。
2. **讲为什么这样设计**：好设计背后都有原因，说出来用户才不会跟面板较劲。
3. **写踩坑和反直觉点**：哪里容易误触、为什么第一次点没反应、iOS 和安卓差在哪、为什么会发热，直接告诉读者。
4. **写清具体数字和位置**：多少毫秒、长按几秒、在第几行菜单、提示语原话是什么、文件在哪个目录，给具体数字，别写「稍等片刻」「适当调整」。

**正例（有场景、有原因、有做法）：**
> 为什么第一次点模块只是亮框、不弹设置窗？因为手指粗，或者连续挪好几个模块位置的时候，点一下就弹窗会非常烦。所以编辑模式用的是选中制：第一下选中亮框，再点一下才开设置。想退出编辑，点右上角「完成」或者按返回键都行。

**反例（公文腔，禁止这么写）：**
> 该模块采用选中触发机制以实现交互解耦，支持多维度参数配置与智能化网格管理，为用户提供高效便捷的使用体验。

避免使用的套话黑名单（见到就删）：「赋能」「抓手」「闭环」「解耦」（非解释代码函数名时）、「多维度」「智能化管理」「旨在」「综上所述」「值得注意的是」「高效便捷」「进一步提升」「用户可根据实际需求进行配置」。

菜单路径要写全层级：打开地址小窗的标准路径是 **`工具 → 脚本 → Kriboard 网页端地址`**，别漏「脚本 →」那一层；而在 Krita 里启用插件是另一回事，要去 **`设置 → 配置 Krita → Python 插件管理器`** 勾选 `Kriboard in PC`。这两步在文档里要分开讲清楚，别混成一步。

---

## 6. 未发布版本诚实标注与正式发布切换规则（当前线上版本：0.2.0-fresh）

线上正式版和本地开发版必须分清楚，绝不能把还没发布的代码写成「现在去 Releases 下载就能用到」，也不能在新版已经发布后还留着「未发布」旧话：

- **当前线上已发布版本**：**`0.2.0-fresh`**（2027-01-01 发布，tag `v0.2.0-fresh`，性质 `regular` 常规更新，插件 zip `Kriboard-in-PC-0.2.0-fresh.zip`，前端构建 `20270101-161`；安卓 APK `kriboard-0.2.0-fresh.apk` versionCode 74 / versionName `0.2.0-fresh`）。按作者规划，它是 **1.0.0 正式版之前的低调阶段更新**（供已安装老用户软件内更新或官网下载，不做社媒宣发）。上一版本 `0.1.1-fresh-1231`（2026-12-31 修复更新）与首发 `0.1.0-fresh`（2026-12-25）保留在历史记录中。
- **开发期未发布**：未来新版本在正式 push 并发布 Release 之前，文档里一律标注「0.1.0 新」之类字样与「尚未发布到 GitHub Releases」，首页下载按钮继续指向当时已发布的线上正式版。
- **发版切换纪律**：一旦用户明确下令发布新版本，必须把全站与手册里的「未发布」口径切换为已发布正式口径（`PLUGIN_VERSION`、APK `versionCode`/`versionName` 与文件名、前端构建号、`index.html` 下载链接与正式公告、`changelog.html`、`CHANGELOG.md`、`README.md`、`packaging/安装说明.txt`、docgen 与 `start_page.py`），同步更新 `tools/check_docs.py` 的版本断言，并在 `CHANGELOG.md` 与 `index.html` 保留历史正式版记录。
- 官网首页的 `id="updates"` 锚点**绝不能删或改名**——APP 里的更新提醒卡「官网更新页」按钮依赖 `https://zmkk-rwithb.github.io/Kriboard/#updates` 跳转过来。
- **官网首页 `#updates` 只保留指定的精简卡片（当前为两张：`0.2.0-fresh` 常规更新卡 + `0.1.1-fresh-1231` 修复卡）**：这两张卡下面不再堆任何其它历史版本卡片或旧功能宫格（`.loggrid` 等），底部只留一条跳 `changelog.html` 的「查看完整历史更新记录 →」链接；更早版本完整历史统一维护在 `docs/changelog.html`。以后发新版时如需换卡，保持首页卡片精简（最多这两张一类的主线卡），历史条目写进 `docs/changelog.html`。

---

## 7. Git 与发布红线

文档维护同样受项目最高优先级硬约束（详见 `.trae/rules/project_rules.md`）：

- 默认所有新改动**只在本地进行和本地验收**；只有在用户**明确下令发布某个版本**时才执行 git commit/push、打 tag、建 Release 或上线 Pages（`0.1.0-fresh` 于 2026-12-25、`0.1.1-fresh-1231` 于 2026-12-31、`0.2.0-fresh` 于 2027-01-01 经用户明确指令发布）。
- **未获用户当次明确发布指令时，严禁 `git commit`、`git push`、打 tag、建 GitHub Release、推 GitHub Pages**，也严禁用任何在线 HTML 发布工具或第三方托管服务上线网页。
- 本地验收方式：直接双击打开 `docs/manual.html`、`docs/developer.html`、`docs/index.html` 等文件（`file://` 离线协议），或用无头浏览器（CDP）开独立临时配置目录做自动化点击和截图检查，**不要去连正在运行的 Krita 实例乱点画布或面板**。
- 严禁杀掉或重启用户正在运行的 Krita 进程。


---

## 8. 三语与地区自动识别长期规则（简体中文 / 繁體中文 / English）

自 `0.2.0-fresh`（2027-01-01 已发布）起，**软件面板与官网全部页面支持简体、繁体、英文三种语言**，默认按地区自动识别，也可手动切换。

1. **自动识别规则（面板与官网必须一致）**：
   - 首选语言标签 `zh-TW / zh-HK / zh-MO / zh-Hant`（或含 `hant`）→ **繁体 `tw`**；
   - 首选语言标签 `zh-CN / zh-SG / zh-Hans` → **简体 `zh`**；
   - 泛 `zh` 标签：语言列表含繁体标签或时区为 `Asia/Taipei`、`Asia/Hong_Kong`、`Asia/Macau` → `tw`，否则 → `zh`；
   - 首选非中文但列表含繁体标签、或时区在港澳台 → `tw`；
   - **其余非中文地区用户全部归英文 `en`**。
2. **软件面板维护铁律**：
   - 面板三语源数据在 `tools/i18n/`（`ui_en.json` 主词条、`extra_ui.json` 补充词条，`krita_terms.json` Krita 官方术语、`tw_tables.json` 繁体兜底表、`krita_tw_overrides.json` 官方繁体词覆盖）。修改 `web/js` 或 `app.html` 后运行 `python -X utf8 tools/build_i18n_tables.py` 重新生成 `web/js/i18n_dict.js`。
   - **新加中文 UI 文案时，必须在 `tools/i18n/ui_en.json` 或 `extra_ui.json` 里补上英文译文**（中文 key 放简体原文，`en` 用 Krita 官方英文术语）；繁体 `tw` 由构建脚本用 OpenCC `s2twp` + Krita 官方繁体词表自动生成，**手改 `i18n_dict.js` 无效（会被下次构建覆盖）**。
   - **Krita 官方术语优先**：繁体术语以 Krita 官方 `zh_TW` 语言包为准（如「不透明度」不能变成「不透光度」，撤销用「復原」，重置用「重設」，笔刷用「筆刷」）；覆盖表禁止把官方繁体术语本身或它的子串当替换键（防止「明度：→光度：」这种后缀污染），且覆盖一律单遍最长匹配。
   - 语言按钮等需要保持原生名字的控件加 `data-noi18n="1"`，避免被翻译扫描器改写。
   - 设置页文案**保持精简**：只放标题、控件标签、短按钮名和必要状态读数，不再往设置里塞大段说教提示或黄字警告框（用户明确要求「相信用户的智力」，道理写进用户手册即可）。
3. **官网维护铁律**：
   - 官网运行时统一在 `docs/assets/site.js`（构建手册/开发者文档时会自动内联进 HTML 保证离线双击可用），样式在 `docs/assets/site.css`（`.langsw` 胶囊与 `data-lang` 显隐规则）。
   - 手册/开发者文档生成器源仍在 `tools/docgen/`，改完跑 `python -X utf8 tools/build_docs.py`：它会自动给叶块打 `data-kbi`、内联 `tools/i18n/` 里的预计算词典和 `site.js`。
   - 如果改了 `tools/docgen/` 手册正文块或新增了页面文案：先把新增中文块的英文翻译补进 `tools/i18n/site_blocks_en.json` 或 `site_text_en.json`（注意英文译文里别出现 `（含连续重复 r 子串的英文词）` / `（含连续重复 r 子串的英文词）` 这类含连续 r-r-i-t-a 子串的单词，会被防 Krita 错拼的子串检查误伤；HTML 属性双引号由构建器自动转单引号写内联 JSON），然后跑 `python -X utf8 tools/build_docs.py`（`tw` 缓存需要 OpenCC 时用 `tools/compile_site_i18n.py` 离线刷新后一并提交；若没改块只改面板 UI，直接 `build_docs.py` 即可）。
   - 离线词典编译器 `tools/compile_site_i18n.py` 依赖 OpenCC 与 BeautifulSoup 做一次性离线预计算，其产物 `tools/i18n/*.json` 已提交入库；日常 `build_docs.py` 只用标准库读这些 JSON 缓存，不要求其他机器装 OpenCC。
