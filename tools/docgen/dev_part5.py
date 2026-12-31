# -*- coding: utf-8 -*-
"""开发者文档第 5 卷：第 6~10 章（音效、安卓工程、外壳与设置、测试调试、维护发布）。"""
from .htmlkit import P, UL, OL, H4, T, CO, CODE, CARDS, NEW, DEVTAG, SOON, esc


def build():
    ch6 = {
        "id": "d-audio",
        "title": "音效工程：Web Audio 现场合成与「拨星星」",
        "kw": ["音效", "Web Audio", "WaveShaper", "软削波", "DynamicsCompressor", "thock", "拨星星", "STAR", "sfx.js", "抬手响"],
        "intro": P(
            "Kriboard 的所有声音——按钮的机械键帽咔哒声、开关切换声、连接成功的和弦、调色时像踩星星一样的细碎星光音——"
            "全部由 <code>web/js/sfx.js</code> 用 <strong>Web Audio API 现场用代码合成</strong>。插件包里没有一个 <code>.mp3</code> 或 <code>.wav</code> 文件。"
            "这一章讲这套音效系统背后的工程取舍，也讲一段被用户连续否了三次才磨出来的音色故事——全项目最浪漫的一段代码。"
        ),
        "subs": [
            {
                "id": "d-audio-why",
                "title": "为什么零采样文件用代码合成，以及 AudioContext 初始化与解锁",
                "kw": ["Web Audio", "零采样", "latencyHint", "interactive", "suspended", "resume", "解锁"],
                "body": (
                    P("给软件配音效，最偷懒的做法是去网上下载一套免费音效包，剪成 20 个 mp3 塞进包里调 <code>audio.play()</code>。"
                      "我们没那么干，坚持全部用代码合成振荡器和噪声，原因有三条，条条都很实在：")
                    + CARDS([
                        ("① 零版权风险", P("网络上下载的「免费音效包」授权条款五花八门，有的禁止商用、有的要求署名、有的根本说不清来源。自己用正弦波和噪声公式算出来的波形，版权干干净净 100% 属于项目自己（Unlicense）。")),
                        ("② 零包体与加载负担", P("19 个事件音色加一套连续星音，如果用 mp3 存，怎么也得几百 KB 到 1MB；用代码合成，整个 <code>sfx.js</code> 不到 20KB，插件 zip 和每次手机加载都快，还不怕 HTTP 解码音频卡顿。")),
                        ("③ 参数能跟着手指连续变", P("固定 mp3 只能原样播放；代码合成可以传参数——比如旋钮音效的中心频率随归一化位置 <code>p</code>（0~1）变化（<code>2600 + p*1800</code>），越往右拧音调越高。闭着眼睛拧旋钮，光靠耳朵就能听出刻度走到哪了——这是采样文件做不到的事。")),
                    ])
                    + H4("AudioContext 初始化与 iOS 解锁：两个不写就会「哑巴」的细节")
                    + UL([
                        "<strong>创建时指定 <code>{ latencyHint: 'interactive' }</code></strong>：浏览器默认的延迟提示是 <code>'balanced'</code>，在手机上经常给 100ms 以上的音频输出缓冲——手指点一下按钮，隔了一眨眼声音才「啪」地响起来，听起来特别不跟手。传 <code>'interactive'</code> 告诉浏览器「这是实时交互音效，给我最小缓冲区」。同时代码套了 <code>try/catch</code>：万一老旧 WebView 不支持带参数构造器抛异常，就退回普通无参 <code>new AudioContext()</code>（兼容 <code>webkitAudioContext</code>）保证至少能出声。",
                        "<strong><code>suspended</code> 状态必须在用户手势里 resume() 解锁</strong>：iOS Safari 和很多安卓浏览器有自动播放策略，页面刚加载出来时 <code>AudioContext.state</code> 是 <code>'suspended'</code>（挂着起不了声）。"
                        "如果不处理，用户打开面板按半天按钮一点声都没有，直到某次系统碰巧放行。所以 <code>sfx.js</code> 在每次用户触摸/点击手势里检测 <code>ctx.state === 'suspended'</code> 并调用 <code>ctx.resume()</code> 解锁——第一次摸屏幕之后音频引擎才真正点火。",
                        "<strong>iOS 静音拨片与系统限制</strong>：在 iPhone 上，机身侧面那个物理<strong>静音拨片（露出橙色）</strong>会把网页 AudioContext 的声音一起静音（WebKit 把网页音频归类为「随铃声音量」而非媒体音）。"
                        "所以用户问「为什么 iPhone 没声音」，第一件事永远是让他看一眼静音拨片，再看 <code>kriboard.sfx.v1</code> 开关。",
                    ])
                ),
            },
            {
                "id": "d-audio-limiter",
                "title": "为什么不用 DynamicsCompressor 而用软削波 WaveShaper",
                "kw": ["DynamicsCompressor", "补偿增益", "1.63", "12dB", "100ms", "WaveShaper", "tanh", "0.928", "6.1"],
                "body": (
                    P("学过一点音频的人都知道，加音效最怕多个声音叠在一起峰值超过 1.0 造成数字削波（爆音/破音）。教科书上的标准答案是挂一个 <code>DynamicsCompressorNode</code>（动态压缩器/限幅器）当总线保护。"
                      "我们一开始也是这么干的——直到用户在真机上听了听，说「每次第一下声音怎么那么轻，而且整体音量怪怪的」。查源码和 Chrome 行为才发现，自带压缩器有两个谁都想不到的坑。")
                    + CO("warn", "DynamicsCompressor 的两宗罪：暗改你的音量（×1.63 补偿增益）+ 吃掉第一声（头 100ms 压约 12dB）",
                         OL([
                             "<strong>自带补偿增益（Makeup Gain）让音量公式失效</strong>：在 Chrome 的实现里，<code>DynamicsCompressorNode</code> 内部有一套自动补偿增益算法——即使你把阈值设成 -14dB、压缩比设 6:1，它内部还会额外乘一个大约 <strong>×1.63</strong> 的补偿增益（为了让压缩后整体响度听起来不变小）。"
                             "问题是它的增益计算跟输入电平和阈值动态相关，不是一个你能精确预知的常数——结果你辛辛苦苦算好的「主音电平 0.020、键帽电平 0.1」，经过它一乘全乱套，音量比设计值响出一大截，谁盖过谁完全失控。",
                             "<strong>冷启动头 100ms 把第一声压掉约 12dB</strong>：压缩器的包络检测器在刚创建/一段时间没声音冷启动后的<strong>头约 100ms</strong> 内还没进入正常工作状态，会把这期间进来的第一个瞬态声音压低大约 <strong>12 分贝</strong>（12dB 听起来几乎响度减半还多）！"
                             "用户体验就是：<strong>每次打开面板、或者隔了一会儿再点第一下按钮，第一声永远是哑的、闷的</strong>；紧接着点第二下第三下突然恢复正常响度——听起来像面板「刚睡醒反应迟钝」。",
                         ]))
                    + H4("替代方案：无状态软削波（Soft Clipping WaveShaper）")
                    + P("既然动态压缩器靠「时间状态（包络检测）」工作会吃掉起音，我们就用一个<strong>没有任何时间状态、纯粹按输入瞬时值做数学映射</strong>的 <code>WaveShaperNode</code>。映射曲线分两段：")
                    + CODE("""// 软削波曲线思路（WaveShaper 预生成曲线表，oversample = '2x'）
function softCurve(x) {
    var ax = Math.abs(x);
    if (ax < 0.7) {
        return x;                          // |x| < 0.7 完全线性直通：小信号零失真、起音 100% 饱满保留！
    }
    // 超过 0.7 的部分用 tanh（双曲正切）平滑压弯收住尖峰，不做硬截断：
    // 在 0.7 处保持连续过渡，幅度永远压在 0.928 以内（< 1.0 绝不触发数字削波破音）
    var over = ax - 0.7;
    var y = 0.7 + 0.228 * Math.tanh(over / 0.228);   // 0.7 + 0.228 = 0.928 上限，tanh 渐近平滑逼近
    return x >= 0 ? y : -y;
}
// 节点设置：shaper.oversample = '2x'（2 倍超采样）""")
                    + UL([
                        "<strong>为什么 <code>|x| &lt; 0.7</code> 保持完全线性</strong>：正常单个键帽音的电平本来就落在 0.7 以下，曲线在这一段斜率严格为 1（原样输出）——既不削弱音量，也不削掉声音最清脆的最初几毫秒起音。只有多个音效叠加瞬时冲高超过 0.7 时，<code>tanh</code> 才把尖峰温柔地弯下来。",
                        "<strong>为什么上限定在 <code>0.928</code> 而不是 1.0</strong>：留一点余量给 D/A 转换器和系统混音，确保输出任何情况下都严格小于 1.0，绝不出现数字削波带来的毛刺破音。",
                        "<strong>为什么必须开 <code>oversample = '2x'</code></strong>：非线性映射（tanh）会产生高频谐波，在采样率边缘会发生「混叠（aliasing）」折回可闻频段变成刺耳的金属杂音。开 2 倍超采样先内部翻倍采样率再算曲线、最后再降回来，能大幅压低混叠失真。",
                        "<strong>「无状态」是灵魂</strong>：它不记忆过去 100ms 发生过什么，第 1 毫秒和第 1000 毫秒来的信号只要幅度一样，输出就一样大——「第一声是哑的」问题从此根除。",
                    ])
                    + H4("总音量系数为什么是 6.1，默认音量为什么是 85？")
                    + P("总线主增益公式是 <code>gainValue = vol / 100 * 6.1</code>，其中 <code>vol</code> 默认 <strong>85</strong>（存在 <code>kriboard.sfx.vol</code>），此时 <code>gainValue ≈ 5.19</code>。")
                    + P("<code>6.1</code> 不是拍脑袋写的。最初交付版系数只有 <strong>1.275</strong>——我们在电脑耳机/桌面音箱上听着挺合适就交付了，用户拿手机<strong>外放小喇叭</strong>一听，说「声音有点小，外放听不清」。"
                        "后来结合手机扬声器峰值承受能力，再考虑到去掉 DynamicsCompressor 后不再吃它内部那一套压限衰减、补偿系数也不用倒扣了，把扬声器可承受的响度往上抬了约 <strong>2.5 倍</strong>，跟原系数与去限幅补偿综合算下来得到 <code>6.1</code>——在默认 85% 音量下，手机外放清晰响亮，软削波又保证不会破音。")
                ),
            },
            {
                "id": "d-audio-thock",
                "title": "键帽机械感配方 thock 与 19 个 MAP 音色全表",
                "kw": ["thock", "键帽", "MAP", "19 个音色", "带通噪声", "Convolver", "12ms 去重", "rnd(0.045)"],
                "body": (
                    P("画画面板最高频的声音是「点按钮」。我们希望它听起来不像廉价的电子「滴——」，而像按下一颗质量很好的机械键盘键帽（行话叫 <strong>thock</strong>，那种闷闷脆脆、干净利落的感觉）。要调出机械键帽的质感，单靠一个蜂鸣正弦波是不够的，得把声音拆成「物理撞击的几个层次」来拼。")
                    + H4("机械键帽的双层结构 + 房间空气感配方（以标准 actions 音色为例）")
                    + T(["组成层", "合成参数", "模拟什么物理过程 / 为什么好听"], [
                        ["<strong>① 低频体音「咚」（给厚度）</strong>", "正弦波 <code>sine</code> 频率从 <strong>190Hz 指数快速滑到 96Hz</strong>，持续 <strong>0.07s</strong>", "模拟手指把键帽一路按到底、键帽撞在定位板/硅胶垫上的那一下低频「肉感」震动。下滑音高让声音有「沉下去落定」的重量感，不会飘"],
                        ["<strong>② 高频触点「咔」（给脆边）</strong>", "一段持续 <strong>0.016s</strong>（16 毫秒）的噪声，过<strong>带通滤波（bandpass）</strong>，中心频率约 <strong>2600Hz</strong>", "模拟键帽碰到开关触点的瞬间塑料/金属接触面「咔」的一下极短摩擦脆响。16ms 非常短，只留清脆边缘不留尾巴，干净利落"],
                        ["<strong>③ 房间空气感（极小比例混响）</strong>", "程序生成 <strong>0.05s</strong> 指数衰减低通噪声脉冲响应（生成时过一阶低通，衰减系数 <strong>0.42</strong>），喂给 <code>ConvolverNode</code> 当房间脉冲响应 IR，以 <strong>发送比例 0.09</strong>（9%）混入总线", "纯干音在数字电路里发出来会有点「塑料贴耳、干巴巴」，加一点点极短极轻的房间反射尾巴，耳朵会觉得这个声音是「发生在你面前桌面上」的真实物体，而不是耳机里的合成蜂鸣——发送量刻意压得很小（0.09），绝不会听着像在山洞里发闷有回音"],
                    ])
                    + H4("防「机关枪效应」与防回包重复触发")
                    + UL([
                        "<strong>音高微扰 <code>1 + rnd(0.045)</code></strong>：每次发声给音高乘一个 ±4.5% 左右的随机浮动系数。为什么？人耳对完全一模一样的声音连续重复极其敏感——同一个 190Hz 精确不变地敲十下，听起来像机关枪或收音机故障；而真人拿手指连敲十下键帽，每一下力度和接触位置都有细微差别，加 ±4.5% 随机偏移后听起来就是活生生的手指敲击。",
                        "<strong>同类 12ms 去重、异类可叠加</strong>：<code>play(name, ...)</code> 入口维护每种音效的上次触发时间，<strong>同类型音效在 12ms 内被重复调用会被直接忽略</strong>——这是专门防 Kriboard 12Hz 状态回包/多次事件绑定导致同一个操作在几毫秒内触发两次 <code>play</code>（双重播放会让声音相位叠加爆响一下）。但<strong>不同类的音效允许自然叠加</strong>：你拧旋钮同时触发了刻度「咔」和落点「咚」，两层声音互不干扰地叠在一起。",
                    ])
                    + H4("MAP 全部 19 个具名音色配方表")
                    + P("源码 <code>sfx.js</code> 的 <code>MAP</code> 对象里精确定义了下面 <strong>19 个</strong>具名键（另加一套给连续拖动专用的 <code>STAR</code>「拨星星」音色，见下一节）。"
                        "可以留意里面的小巧思：上下进组的音高方向是反的、开关亮暗频率是反的、抽屉开关扫频方向也是反的——用耳朵方向感帮你确认动作方向，不用低头看字。")
                    + T(["MAP 键名", "用途 / 触发场景", "合成配方与小巧思（精确参数）"], [
                        ["<code>actions</code>", "动作条按钮（标准键帽 thock）", "标准低频 sine 190→96Hz（0.07s）+ 2600Hz 带通噪声咔（0.016s）+ 0.09 房间 IR，全量输出"],
                        ["<code>ui</code>", "顶栏按钮、设置项等轻 UI 点击", "同 thock 骨架，但音量系数 <strong>0.6</strong>、音高倍率 <strong>pitch = 1.36</strong>（更轻、更亮一档，不抢动作按钮的风头）"],
                        ["<code>hand</code>", "抓手模块点按", "闷抓感：sine <strong>150→82Hz</strong> 更低频 + 低通滤波 <strong>900Hz</strong> 噪声（把尖锐高频全滤掉，听起来像手掌按住桌面布料拖动）"],
                        ["<code>knob</code>", "旋钮刻度转动（参数 <code>p</code> ∈ 0~1 为归一化位置）", "极短刻度咔：带通噪声中心频率 <code>2600 + p*1800</code> Hz + 三角波 <code>1200 + p*900</code> Hz。<strong>音高随数值升高而升高</strong>，越拧越大声越亮"],
                        ["<code>slider</code>", "普通滑块拖动（参数 <code>p</code>）", "摩擦沙沙声：滤波频率 <code>1500 + p*2600</code> Hz，滑块位置越高滤波越开、音色越亮（模拟摩擦阻尼材质随速度变音高）"],
                        ["<code>colorwheel</code>", "<strong>只在编辑态点选/操作色轮模块时播一次</strong>", "<strong>900→1600Hz</strong> 短噪声扫频。注意：手指在色轮上<strong>连续拖动取色不敲这个</strong>！连续取色走的是下一节的 STAR 星音，别在 move 里调 play('colorwheel')"],
                        ["<code>layerstrip</code>", "图层条点按", "软软的「啵」：<strong>430→290Hz</strong> sine 滑音 + 一声轻咔（柔和的水泡感，不像硬按钮那么冲）"],
                        ["<code>palette</code>", "色板点色块", "像敲小瓷砖：<strong>760→1080Hz</strong> 上行音 + <strong>3200Hz</strong> 高频小咔（清亮、短促、带一点陶瓷质感）"],
                        ["<code>brushboard</code>", "笔刷板切笔", "像抽出一支笔的两声上行：三角波 <strong>700Hz</strong> 响一下，隔 <strong>35ms</strong> 再响一声 <strong>1050Hz</strong>（纯五度上行关系），再配一声轻咔"],
                        ["<code>page</code>", "抽屉 / 面板 打开与关闭", "一声「嗖」扫频：<strong>打开时 900→2300Hz 向上扫</strong>，<strong>关闭时 2300→900Hz 向下扫</strong>。方向反相设计，闭着眼听声音方向就知道面板是开了还是关了"],
                        ["<code>drag</code>", "编辑态拎起模块起拖", "上扬感：噪声/音高 <strong>700→1900Hz</strong> 上扫 + <strong>240→330Hz</strong> 低频抬升（把东西「拎起来离地」的听觉隐喻）"],
                        ["<code>drop</code>", "模块落格 / 换位成功", "更沉一档的标准键帽：<strong>pitch = 0.78</strong>（比 actions 低约 22%），落地更扎实有分量"],
                        ["<code>into</code>", "图层拖进组", "<strong>两声上行：520Hz → 780Hz</strong>（音往上走，对应图层「往上收进组里」）"],
                        ["<code>outof</code>", "图层拖出组", "<strong>两声下行：700Hz → 470Hz</strong>（与 into 方向相反，一进一出绝不听混）"],
                        ["<code>del</code>", "删除操作", "下坠闷响：<strong>420→180Hz</strong> 快速下行音 + 低通噪声（像东西掉下去没了的声音）"],
                        ["<code>toggle</code>", "开关切换（带 on/off 状态）", "按下弹起两声咔：<strong>开的时候 3000 / 3800Hz</strong>（偏亮高频，听着像灯亮了），<strong>关的时候 2200 / 2600Hz</strong>（偏暗低频）"],
                        ["<code>connect</code>", "连接成功", "三音上行和弦：<strong>523Hz（C5）/ 659Hz（E5）/ 784Hz（G5）</strong>，间隔 <strong>70ms</strong> 依次响起——C 大三和弦分解上行，听着就让人心情一亮「连上了！」"],
                        ["<code>lost</code>", "掉线 / 连接丢失", "两音下行失落感：<strong>520→390Hz</strong>（与 connect 的上行形成情绪对比）"],
                        ["<code>error</code>", "操作被拒绝 / 放置失败 / 错误", "低沉双频「嗡」：<strong>150Hz 与 157Hz 两个方波同时发声</strong>。两个频率只差 7Hz，会产生 <strong>7Hz 的差频拍频（beating）</strong>，听起来像老式蜂鸣器在「嗡嗡」震动报警，但因为频率只有 150Hz 左右，闷而不刺耳"],
                    ])
                ),
            },
            {
                "id": "d-audio-star",
                "title": "连续取色音效 STAR「拨星星」：四代演进与精确参数",
                "kw": ["STAR", "拨星星", "392Hz", "587Hz", "11°", "0.03 圈", "1.8s 混响", "25ms", "0.020", "800Hz"],
                "body": (
                    P("这一节没有干巴巴的 bug 修复，是一个关于「画画的时候听觉该是什么样」的打磨故事，值得慢慢看。")
                    + H4("需求：想让颜色「流动」的时候手上有声音，但连着三版都被否了")
                    + P("你在色相环上一圈一圈转颜色、或在通道条上推着滑条调色的时候，眼睛盯着颜色变化，如果手边有一点点细微的听觉陪伴，调色的沉浸感会很好——这是初衷。听起来很简单对不对？结果连着做了四版才做对：")
                    + T(["版本", "技术方案", "用户/试听的评价（为什么被否）"], [
                        ["第一版", "<strong>60ms 定时器</strong>敲带音高的短音，<strong>音高跟着色相 h 变化</strong>", "一耳朵听出来：「像吹气泡 + 像有人在弹音阶」！红色是 do、蓝色是 la，调色盘变成了八音盒——画画的人正在构思画面情绪，耳朵里却在放儿歌旋律，严重出戏！"],
                        ["第二版", "拉一条<strong>常驻带通滤波噪声带</strong>，滤波频率随色相连续变化", "「像暴风雨、像电视机雪花噪声」！持续不断的白噪声嗡鸣在耳边刷存在感，调两分钟颜色脑仁嗡嗡响，吵得人心烦意乱"],
                        ["第三版", "拉<strong>两条常驻正弦波</strong>持续振荡", "「不符合审美」——两条纯净正弦波叠在一起太像实验室里的信号发生器测试音或电子报警蜂鸣了，冷冰冰没有一点人情味"],
                        ["第四版（定稿）", "<strong>一颗一颗地「拨星星」</strong>：不看表定时敲，按手指走过的颜色距离拨一颗固定音高的柔音，加暖混响让尾音前后相连", "源码注释里写的意境原话：<strong>「像踩在星辰沙滩上，一脚一颗，柔和、不亮、不刺耳」</strong>——用户终于点头了"],
                    ])
                    + H4("第四版 STAR 精确参数全表（每一个数字都是磨出来的）")
                    + T(["设计维度", "精确参数与做法", "为什么这么调"], [
                        ["<strong>音高固定，绝不随色相变调</strong>", "主音永远固定 <strong>392Hz（G4，音名 G）</strong>，叠一个很轻的 <strong>784Hz（高八度 G5）</strong> 泛音，泛音衰减极快（时间常数 <code>tau = 0.03s</code>），只负责「点亮」音色边缘", "砍掉第一版「随色相变调」就出戏的根：既然音高永远是同一个 G4，就不会形成音阶旋律，大脑不会把它当音乐听，只会当成一个温柔的环境标点"],
                        ["<strong>按「手指走过的距离」触发，不按定时器</strong>", "色相每转过约 <strong>11°</strong>（源码步进 <code>0.03</code> 圈，<code>0.03 × 360° = 10.8°</code>）拨响一颗；S/V 明度饱和度方向每变化 <strong>3%</strong> 也拨一颗", "第二版常驻噪声之所以像暴风雨，是因为「哪怕你手指停住了，声音还在那响」。改成按距离触发：<strong>手动声音才有，手停声音就停</strong>——因果完全绑在手指上，而且绕一圈 360° 大约拨 33 颗，自然离散成小颗粒"],
                        ["<strong>限流与密集降载</strong>", "最短触发间隔 <code>gap = 95ms</code>（最快每秒约 10 颗）；如果相邻两颗触发间隔 <code>&lt; 130ms</code> 视为「密集快速拖动」，自动<strong>降低这一颗的音量且不加额外星闪音</strong>", "防止你手指狂搓色轮时声音密成暴雨机关枪；快速扫过时主动收敛，慢下来细调时才清晰地一颗一颗显现"],
                        ["<strong>包络：5ms 起音 + 0.12s 时间常数指数衰减</strong>", "起音（attack）<strong>5ms</strong>（不是 0ms 硬起——0ms 起音会有「啪」的爆音点击声）；随后按 <code>e^(-t/tau)</code> 以 <code>tau = 0.12s</code> 指数衰减（约 <code>0.83s</code> 降到 −60dB 听不见）", "因为衰减尾巴有约 0.8 秒长，当你以每秒 3~6 颗的速度慢慢转色轮时，<strong>前一颗星还没完全消失，下一颗星已经进来了</strong>——几个余音自然叠在一起，听感上「前后连绵不断」，完全不像一颗颗断开的珠子！5ms 柔起音又保证了拨动瞬间不刺耳"],
                        ["<strong>专属「星尘混响」（1.8s 暖混响总线）</strong>", "独立的 <code>Convolver</code> 混响发送总线：IR 长度 <strong>1.8 秒</strong>，带 <strong>25ms 预延迟（pre-delay）</strong>，生成 IR 时过一阶低通把高频压到约 <strong>1.8kHz</strong>，指数衰减系数 <code>0.38</code> 左右，混响发送比例 <strong>0.75</strong>（主音能量的 75% 送进混响）。实测混响后 <strong>0.5 秒处的尾音比峰值低约 28dB</strong>", "25ms 预延迟让主音的瞬态先干净到达耳朵、空间感随后跟上（声音不会糊成一团）；一阶低通压到 1.8kHz 意味着混响尾巴是<strong>暖融融的柔光余晖</strong>，不是「嘶嘶嘶」的金属噪声；0.5s 低 28dB 说明空间余韵悠长却绝不浑浊。注意它用的是独立的星尘混响总线，跟键帽那个 0.05s 小房间 IR 分开走"],
                        ["<strong>「星光一闪」彩蛋（30% 概率纯五度）</strong>", "每拨响一颗主星，有 <strong>30% 的概率</strong>在 <strong>45~75ms</strong> 之后悄悄补一颗极轻的纯五度星音 <strong>587Hz（D5）</strong>", "392Hz（G）和 587Hz（D）在音乐里正好差一个纯五度（最协和、最像星空空灵感的音程关系）。30% 随机概率 + 随机 45~75ms 微延迟，就像夜空里大多数星星安安静静亮着，偶尔有一颗星特别亮地闪了一下——而不是死板地每次都双音齐发"],
                        ["<strong>频段严格锁死在 800Hz 及以下</strong>", "三个用到的频率：<strong>392Hz</strong>（主音 G4）、<strong>587Hz</strong>（星闪 D5）、<strong>784Hz</strong>（泛音 G5）——<strong>全部 ≤ 800Hz</strong>", "刻意回避 2kHz 以上的所有高频亮频段！人耳对 2kHz~5kHz 最敏感、连续听最容易烦躁（警报声、指甲刮黑板都在这个区间）。全压在 800Hz 以下的中低频段，暖、圆、柔，连续拖十分钟色轮也不吵耳朵"],
                        ["<strong>电平极轻，甘当背景</strong>", "单颗主音基础电平只有 <strong><code>0.020</code></strong>，比标准键帽短音低约 <strong>18dB</strong>", "键帽、落点才是操作反馈的主角；星星只是背景里温柔细碎的星光陪伴，绝不能喧宾夺主盖住按钮声"],
                        ["<strong>应用范围（两个地方共用同一套 STAR）</strong>", "① 色相环（<code>colorwheel</code>）连续拖动；② 量化拾色器 <code>ColorBars</code> 通道拖动", "<code>ColorBars</code> 源码注释原话：「通道条：不再用短音了，拖动时和色相环走同一套『拨星星』」——以前通道条拖动敲短音也会有颗粒噪音感，统一换成 STAR 后整个调色体验听觉一致了"],
                    ])
                ),
            },
            {
                "id": "d-audio-setting",
                "title": "音效开关、音量滑条、「抬手响」降级与平台边界",
                "kw": ["kriboard.sfx.v1", "kriboard.sfx.vol", "kriboard.dragsfx.v2", "抬手响", "蓝牙耳机", "卓易通", "navigator.vibrate", "静音拨片"],
                "body": (
                    P("音效做得再美，也得尊重使用者的耳朵和场合。设置页「反馈」区里给音效留了三行控制加一个震动封装，每行背后都有明确的行为约定和真实平台限制。")
                    + T(["设置项 / 存储键", "取值与默认值", "交互行为细节"], [
                        ["音效总开关 <code>kriboard.sfx.v1</code>", "字符串 <code>'0'</code> 表示关；缺省或其他值表示开（<strong>默认开</strong>）", "关掉后所有 <code>sfx.play</code> 直接静默返回；设置页里关掉音效时会<strong>隐藏音量行</strong>（音量关了你再拉音量条也没声，留着纯属干扰）"],
                        ["音量 <code>kriboard.sfx.vol</code>", "0–100 整数，步进 <strong>5</strong>，默认 <strong>85</strong>", "拖动音量滑条实时更新增益 <code>vol/100*6.1</code>；<strong>松手时播一声 <code>'ui'</code> 音效试听</strong>——光拉条看不见响度，松手让你立刻听到「现在这么响」"],
                        ["拖动音效模式 <code>kriboard.dragsfx.v2</code>", "仅字符串 <code>'0'</code> 表示「抬手响」；无值或其他表示「连续」（<strong>默认连续</strong>）", "控制连续拖动类音效（STAR 星音、旋钮刻度咔、滑条摩擦声）是边拖边响还是只在抬手时响一声"],
                    ])
                    + CO("why", "为什么要专门做一个「抬手响」降级？治的是「追魂慢半拍音」",
                         P("STAR 星音、旋钮咔哒、滑条摩擦这些连续音效，本身已经做了 5ms 快起音和限流，在本机扬声器上听起来是即时的。问题出在<strong>声音离开手机主板之后的传输链路</strong>："))
                    + UL([
                        "<strong>蓝牙耳机（SBC / AAC 编码传输）</strong>：蓝牙音频编码本身就要把声音攒成帧打包再无线发出去，耳机端解码缓冲后通常有 <strong>150~300ms</strong> 的固定延迟，差一点的耳机更高。",
                        "<strong>鸿蒙卓易通 / 出境易兼容层</strong>：非原生安卓环境里，音频输出要经过一层兼容转译（安卓 AudioTrack → 转译层 → 鸿蒙 NEXT 音频栈），多出来的软件混音缓冲同样让延迟上百毫秒。",
                        "<strong>「追魂音」怎么产生的</strong>：你手指连续拖了 2 秒（产生了 20 颗星星音），如果这些声音被底层系统「排队缓存」了——你手指已经在第 2 秒停了，但系统队列里还堵着第 1.2 秒到第 2.0 秒之间的十几颗音符没播完，它们只能一个接一个按原来的节奏慢慢播出来！结果手指早停了，耳边还在「叮、叮、叮」响个不停，像有东西追在你后面。",
                        "<strong>切到「抬手响」怎么根治</strong>：拖动过程中<strong>干脆不往音频队列里塞音符</strong>（从源头不产生积压），只在手势结束（pointerup）时响一声清脆反馈。延迟再大也只会表现为「松手后过 150ms 响一声」，绝不会出现手停了声音还在那追你的现象。用户手册 FAQ 第 36 条就是让用户遇到慢半拍时去切这个开关。",
                    ])
                    + H4("震动 KB.buzz(ms) 与平台边界（别指望 iPhone 震）")
                    + P("前端震动统一走 <code>KB.buzz(ms)</code>（封装在 <code>main.js</code>），内部调用 <code>navigator.vibrate(ms)</code> 并做了节流防高频调用（拖滑条时每帧都震会把手机震麻也费电）。"
                        "现实边界要心里有数：")
                    + UL([
                        "<strong>iPhone（iOS / iPadOS）不支持网页震动</strong>：苹果从未给 Safari 开放 <code>navigator.vibrate</code> 接口——在 iPhone 上 <code>navigator.vibrate</code> 是 undefined，<code>KB.buzz</code> 静默无效，<strong>永远不会震，这是系统限制不是我们没写好</strong>。",
                        "<strong>部分国产安卓 ROM 默认拦截</strong>：MIUI/ColorOS/OriginOS 等系统有「触摸振动 / 系统触感反馈」总开关，系统设置里关掉它，网页调 <code>navigator.vibrate</code> 也会被静默吞掉。",
                        "<strong>iOS 网页音频还有静音拨片</strong>：再次提醒（因为这是音效反馈第一大 FAQ）——iPhone 侧面静音拨片拨到静音（露橙色）时，AudioContext 的声音出不来，先把拨片拨回去、并在屏幕上点一下完成 AudioContext resume 解锁。",
                    ])
                ),
            },
        ],
    }

    ch7 = {
        "id": "d-android",
        "title": "安卓 APK 工程、打包流水线与连接壳",
        "kw": ["安卓", "APK", "WebView", "MainActivity", "build.sh", "aapt2", "adb reverse", "zip", "ZipInfo", "plugin_importer"],
        "intro": P(
            "安卓 APK 在 Kriboard 里的角色前面说过：它是一个<strong>薄壳</strong>，本身几乎不带界面资源，把电脑插件发来的网页装进 WebView 里跑，再补上浏览器给不了的原生连接和系统能力。"
            "这一章讲安卓壳本身、三条连接通道的 Java 实现、不用 Gradle 手工打 APK 的 7 步流水线，以及 Krita 插件 zip 打包那些让无数人安装失败的细节。"
        ),
        "subs": [
            {
                "id": "d-android-shell",
                "title": "纯 WebView 薄壳：为什么不打包前端 assets、KBNative 桥与屏幕常亮",
                "kw": ["WebView", "LOAD_NO_CACHE", "FLAG_KEEP_SCREEN_ON", "SharedPreferences", "KBNative", "assets"],
                "body": (
                    P("如果你解压现在的正式版 APK（<code>kriboard-0.1.1-fresh-1231.apk</code>）看里面的 <code>assets/</code> 目录——<strong>它是空的</strong>，里面没有一行 HTML、JS 或 CSS。这不是打包漏了，而是刻意这么设计的。")
                    + CO("why", "为什么 APK 里坚持一个前端文件都不打包？",
                         P("如果把 HTML/JS 打进 APK 的 <code>assets/</code> 里，那用户每次我们改一个模块颜色、加一个五合一按钮，都<strong>必须重新下载安装一次 APK</strong>。"
                           "而现在前端全部由电脑上的 Krita 插件 HTTP 服务实时发出来：WebView 加载的是电脑 IP 上的 <code>http://192.168.x.x:8765/</code> 页面。"
                           "只要电脑插件升级了，手机打开 APK 自动就是最新界面。APK 里只装 Java 写的原生壳逻辑、原生连接页和原生图标——这就是「薄壳」二字最实在的兑现。"))
                    + T(["WebView / 窗口设置项", "源码配置值", "为什么必须这么配"], [
                        ["缓存模式 <code>WebSettings.setCacheMode</code>", "<code>LOAD_NO_CACHE</code>", "不读 WebView 磁盘/内存网页缓存，每次都去电脑插件 HTTP 服务拿最新页面——配合后端的 <code>Cache-Control: no-store</code> 双保险，专治「电脑代码改了七八版，手机界面一点没变」的 WebView 缓存顽疾"],
                        ["窗口 Flag", "<code>WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON</code>", "画画时用户手在数位板/画布上画，几分钟不碰手机——如果手机系统 30 秒无触摸就自动息屏锁屏，WebSocket 一断面板就黑了。加上 KEEP_SCREEN_ON 让屏幕常亮不自动熄屏"],
                        ["全屏 WebView", "隐藏系统标题栏/状态栏沉浸式布局，整屏就是一个 WebView", "面板本身有自己的顶栏（连接状态、全屏、设置、图层、编辑），系统状态栏能省则省，把纵向高度留给画布模块"],
                    ])
                    + H4("SharedPreferences 持久化的两个键与 JS 桥 KBNative")
                    + P("安卓原生层用 <code>SharedPreferences</code> 存两个键：<code>addr</code>（上次成功连上的电脑地址，例如 <code>192.168.1.115:8765</code>，下次打开自动填进连接框）和 <code>orient</code>（用户选择的方向偏好）。")
                    + P("Java 通过 <code>webView.addJavascriptInterface(bridgeObj, \"KBNative\")</code> 向网页注入了一个原生桥对象，前端通过 <code>window.KBNative</code> 是否存在（以及具体方法是否存在）来判断「我现在跑在新版 APK 壳里，还是纯浏览器/旧版 APK 里」。它暴露 <strong>3 个方法</strong>：")
                    + T(["KBNative 方法签名", "Java 侧干什么", "前端哪里用它判断"], [
                        ["<code>openSetup()</code>", "关闭/离开当前 WebView 面板页，切回 Java 写的原生连接设置页（蓝牙连接 / 有线连接 / 无线地址 三按钮页）", "设置页第 12 区「连接 → 断开连接」：确认后如果 <code>window.KBNative && KBNative.openSetup</code> 存在，优先调它回原生连接页；纯网页没有它才走 <code>location.reload()</code>"],
                        ["<code>setOrientation(state)</code>", "原生调用 Activity 的屏幕方向锁定 API（横屏状态转横屏、竖屏状态转竖屏），不依赖系统「自动旋转」开关是否打开", "四态切换与第 1 区设备布局；检测到这个方法存在时，外壳强制把 CSS 手动旋转 <code>manual</code> 清为 <code>'none'</code>，防止原生转了 90° CSS 又转 90°"],
                        ["<code>appVersionCode()</code>", "返回 APK 的 <code>versionCode</code> 整数（当前线上包为 <code>71</code>）", "两处关键用途：① 判断 <code>versionCode >= 71</code> 决定能否使用新的 <code>ACTION_OPEN_DOCUMENT</code> 视频文件选择桥（旧 APK 提示升级）；② 设置页「版本与更新」里显示 <code>beta3 · v71</code> 和判断 native 桥能力"],
                    ])
                    + P("为什么前端调桥方法前都要先判断 <code>window.KBNative && typeof KBNative.xxx === 'function'</code>？因为同一个前端代码要同时服务三种宿主：新版 APK（三个桥都有）、旧版 APK v70 及以下（可能没有 <code>setOrientation</code> 或新版文件选择桥）以及纯手机浏览器（完全没有 <code>KBNative</code>）。做好特性检测，一套代码在哪都能优雅降级，而不是一刀切要求所有人装新 APK。")
                ),
            },
            {
                "id": "d-android-conn",
                "title": "三条连接通道的原生实现、USB adb reverse 与 WebView 防崩溃",
                "kw": ["蓝牙连接", "192.168", "32 线程", "400ms", "USB", "adb reverse", "CREATE_NO_WINDOW", "_find_adb", "WebView destroy"],
                "body": (
                    P("手机要连上电脑上的 Kriboard，本质都是连到电脑局域网 IP 的 8765 端口跑 HTTP + WebSocket。麻烦的是不同网络环境差别太大：有的用户 Wi-Fi 路由器开了 AP 隔离，有的用户电脑没 Wi-Fi 只有网线，于是 APK 原生连接页给了三个按钮。")
                    + H4("按钮一：蓝牙连接（实质是「蓝牙网络共享 PAN + 局域网扫描」）")
                    + P("名字虽然叫「蓝牙连接」，但<strong>数据并不是走蓝牙串口传的</strong>——真正传 HTTP/WebSocket 的还是 TCP/IP！原理是手机的「蓝牙网络共享」（Bluetooth PAN）功能：开启后电脑通过蓝牙跟手机组成了一个小的局域网，双方在这个网段里互有 IP，面板照常走 192.168 网段通信。")
                    + UL([
                        "<strong>扫描前提：手机本机 IP 必须形如 <code>192.168.x.x</code></strong>：代码先取手机本机 IP，只有当它以 <code>192.168.</code> 开头时，才自动扫描这个 <code>/24</code> 子网的 <code>.1</code> 到 <code>.254</code>（共 254 个地址）的 8765 TCP 端口。",
                        "<strong>扫描并发参数（精确数值）</strong>：<strong>32 线程</strong>线程池并发去连 TCP、每个 IP 单次连接超时 <strong>400ms</strong>、整个扫描<strong>最多等 12 秒</strong>。哪个 IP 的 8765 能连上（连上后校验是不是 Kriboard 服务），找到电脑主机就立刻自动加载面板。",
                        "<strong>为什么 10.x / 172.16~31.x 网段不自动扫？</strong>：如果手机分到的是 <code>10.x.x.x</code> 或 <code>172.16~31.x.x</code> 私网段，代码<strong>直接跳过自动扫描</strong>，提示用户手动输入 IP。"
                        "原因很朴素：这些网段掩码往往很大（一个 10.x 企业/校园网段可能有 6 万多个地址！），盲扫大网段既慢得像扫雷、又会触发校园网/公司内网的端口扫描安全告警。限定 <code>192.168.0.0/24</code>（家用路由器和蓝牙共享最常见的段）既安全又能几秒内扫完。",
                    ])
                    + H4("按钮二：有线连接（USB）——WebView 访问 127.0.0.1，电脑后台 adb reverse 搭桥")
                    + P("USB 有线是三条路里延迟最低、最稳的一条（实测往返 RTT 约 <strong>6ms</strong>，Wi-Fi 通常 20~40ms）。但实现方式跟很多人想的不一样：<strong>APK 里没有内置 adb 客户端</strong>，它是这么分工的：")
                    + OL([
                        "<strong>Java 壳只干一件简单事</strong>：直接把 WebView 加载地址设为 <code>127.0.0.1:8765</code>（手机本机环回地址）——让手机 WebView 以为服务器就在手机自己身上。",
                        "<strong>真正架桥的是电脑上的 Kriboard Python 后端</strong>：电脑后端每 <strong>12 秒</strong>在后台检查并执行一次 <code>adb reverse tcp:&lt;port&gt; tcp:&lt;port&gt;</code>。这条 adb 命令的意思是：「adb 守护进程（在手机上）收到访问手机 tcp:8765 的连接，请通过 USB 线转发回电脑主机的 tcp:8765」。于是手机 WebView 连 <code>127.0.0.1:8765</code> 的流量就被 USB 数据线原封不动地送到了电脑 Krita！",
                        "<strong>为什么先 <code>adb reverse --list</code> 查重？</strong>：如果每 12 秒无脑执行一次 <code>adb reverse</code> 重新绑定映射，某些安卓版本会在重绑瞬间断开已建立的映射连接，导致面板<strong>每 12 秒规律性闪断重连一次</strong>！所以脚本先跑 <code>adb reverse --list</code> 查看当前已有映射，发现目标映射已经存在就<strong>不重复执行</strong>，只在缺失时才建立。",
                        "<strong>Windows 防弹黑框：CREATE_NO_WINDOW</strong>：Python 每 12 秒在后台用 <code>subprocess</code> 拉起 <code>adb.exe</code>（它是 Windows 控制台程序），如果不加 <code>creationflags=subprocess.CREATE_NO_WINDOW</code> 标志，用户画画时<strong>每过 12 秒桌面上就会「唰」地弹出一个黑色 cmd 窗口闪一下再关掉</strong>——能把你逼疯。加上这个标志子进程完全不创建可见控制台窗口。",
                        "<strong><code>_find_adb</code> 查找 adb.exe 的顺序</strong>：① 系统环境变量 <code>PATH</code> 里找；② 找 <code>%LOCALAPPDATA%\\Android\\Sdk\\platform-tools\\adb.exe</code>（Android Studio 默认 SDK 安装位置）；③ 其他常见 Android SDK 安装路径。找不到 adb、或者手机没开「USB 调试」、或者没点过手机上弹出的「允许 USB 调试（RSA 指纹授权）」对话框，reverse 都建不起来（首次插线请在手机屏幕上点允许 USB 调试）。",
                        "<strong>鸿蒙 NEXT 为什么不支持 USB 模式</strong>：纯血鸿蒙 HarmonyOS NEXT 底层不再是 AOSP，没有标准 AOSP 的 adbd 守护进程协议（普通安卓 SDK 的 <code>adb</code> 连不上它），所以 USB 有线模式是标准安卓专属能力，NEXT 用户走华为浏览器连 Wi-Fi IP 即可。",
                    ])
                    + H4("按钮三：手动无线地址连接（自动清洗输入）")
                    + P("用户在输入框里手填地址时，Java 会自动做字符串清洗：剥掉用户顺手打上的开头 <code>http://</code> 或 <code>https://</code>；如果没写端口号自动补上 <code>:8765</code>（用户写了 8766 就尊重 8766）；再把清洗后的地址存进 <code>SharedPreferences['addr']</code>，下次打开直接预填。"
                        "所以文档教用户「直接输 <code>192.168.1.102:8765</code>，不用打 http:// 也不用加 /app.html」，就算他多打了 http:// 壳也能兜住。")
                    + H4("12 秒超时错误页与 WebView 销毁防崩溃（Java 源码注释点名的坑）")
                    + UL([
                        "<strong>12 秒加载超时保护</strong>：WebView 开始加载后 <strong>12 秒</strong>还没成功进入面板，不让你对着空白转圈干等——切到原生错误提示页，给三个清楚出口：<strong>「重试 / 换地址 / 取消」</strong>。",
                        "<strong>主框架 HTTP 404 / 500 也进错误页</strong>：拦截主框架（<code>WebViewClient</code> 里区分主框架与子资源）返回的 404、500 错误码，不给用户甩一屏英文浏览器默认报错。",
                        CO("warn", "千万不要在 WebViewClient 回调栈里直接调用 webView.destroy()！",
                           P("这是安卓 WebView 开发里非常经典的原生崩溃坑：在处理错误回调（例如 <code>onReceivedError</code> / <code>shouldOverrideUrlLoading</code> 等 WebViewClient 回调）的执行栈内部直接调 <code>webView.destroy()</code>，"
                             "此时 WebView 的 C++ 底层（Chromium native 层）还在执行当前这次回调调用帧里，你把它脚下的对象析构销毁了，函数返回时 native 栈访问已释放内存——<strong>直接触发安卓原生层 crash（闪退，不是 Java try/catch 能接住的异常）</strong>。")
                           + P("正确做法（源码就是这么写的）：要销毁或重建 WebView 时，用 <code>webView.post(...)</code>（或 Handler post）<strong>把销毁动作投递到主线程消息队列的下一轮</strong>再执行——等当前 WebViewClient 回调栈完整退出、native 层回到消息循环空闲处后再安全销毁。")),
                    ])
                ),
            },
            {
                "id": "d-android-build",
                "title": "android/build.sh 无 Gradle 手工打包 7 步全流程",
                "kw": ["build.sh", "无 Gradle", "aapt2", "C:\\kb_build", "JAVA_HOME", "javac", "d8", "zipalign", "keytool", "apksigner"],
                "body": (
                    P("仓库里打安卓包不用 Gradle（Gradle 要下几百 MB 的 wrapper 和依赖、配置慢又吃内存），作者写了一个 bash 脚本 <code>android/build.sh</code> 直接调本机 Android SDK 的原生命令行工具链，7 步手工打出一个签名 APK。")
                    + CO("warn", "跑之前先看环境与红线（本文档阶段绝不去执行打包）",
                         P("① 这是 <strong>bash 脚本</strong>，必须在 <strong>Git Bash</strong>（Git for Windows / MinGit 自带的 <code>bash.exe</code>）里运行，<strong>不能直接拖进 PowerShell 里跑</strong>；"
                           "② 脚本开头硬编码了构建环境路径：SDK 根 <code>/d/AndroidBuild/sdk</code>、build-tools 版本 <strong><code>34.0.0</code></strong>、平台 <code>platforms/android-34/android.jar</code>、JDK <code>/d/AndroidBuild/jdk-17.0.21.1+2</code>（即 JDK <code>17.0.21.1+2</code>）——换台电脑路径不同要先改脚本开头常量或用 <code>Test-Path</code> 确认目录存在；"
                           "③ <strong>本阶段是文档与指定 bug 修复任务，完全不需要重打 APK</strong>。另外已知现状：<code>MainActivity.java</code> 里安卓连接页上的 Krita 菜单提示文字已在源码中改成「Kriboard 网页端地址」，"
                           "<strong>但还没有重新打 APK</strong>——当前线上和手机上的 APK 仍是 v71 旧提示字样，要等下次正式发 APK 时才生效。"))
                    + H4("两个最折磨人的路径坑（脚本专门为它们做了绕行设计）")
                    + CO("why", "为什么工作目录是 C:\\kb_build 而不是项目目录？为什么 JAVA_HOME 要写反斜杠？",
                         UL([
                             "<strong>坑一：Google aapt2 处理不了中文路径</strong>。我们的仓库路径是 <code>D:\\agent工作区\\kriboard</code>——里面有两个中文字「工作区」！"
                             "谷歌的 <code>aapt2</code>（安卓资源编译/链接器，C++ 写的）在 Windows 下处理含非 ASCII 字符的路径时编码转换有 bug，会报错或直接找不到资源文件崩溃。"
                             "所以脚本的工作目录硬设在纯英文路径 <code>/c/kb_build</code>（即 <code>C:\\kb_build</code>）：每次构建先 <code>rm -rf /c/kb_build</code> 清干净，在 <code>C:\\kb_build</code> 下操作，只从仓库把必要的 <code>res/</code>、<code>java/</code>（<code>MainActivity.java</code>）和 <code>AndroidManifest.xml</code> 拷进去，并建一个<strong>空的 <code>assets/</code> 目录</strong>（再次呼应薄壳：APK 不打包前端资源）。",
                             "<strong>坑二：JAVA_HOME 斜杠风格——bash 认 /d/...，Windows .bat 只认 D:\\...</strong>。在 Git Bash 里日常写路径都是 MSYS 风格 <code>/d/AndroidBuild/jdk-17.0.21.1+2</code>，这个路径喂给 <code>javac</code> 或直接 bash 调用没问题；"
                             "但第 4 步的 <code>d8.bat</code> 和第 7 步的 <code>apksigner.bat</code> 后缀是 <strong><code>.bat</code></strong>——它们是由 Windows 的 <code>cmd.exe</code> 解释执行的批处理文件，<code>cmd.exe</code> 根本不认 <code>/d/...</code> 这种挂载盘路径！"
                             "所以脚本里专门区分两套写法：shell 内部用 <code>/d/AndroidBuild/...</code>，而传给 <code>d8.bat</code> 和 <code>apksigner.bat</code> 子进程的环境变量必须写成 "
                             "<strong><code>JAVA_HOME='D:\\AndroidBuild\\jdk-17.0.21.1+2'</code></strong>（盘符加冒号、反斜杠分隔的 Windows 风格），否则 .bat 里找 <code>%JAVA_HOME%\\bin\\java.exe</code> 会直接报找不到路径。",
                         ]))
                    + H4("7 步构建流程大表")
                    + T(["步骤", "调用的命令与关键参数", "产物 / 作用与注意点"], [
                        ["1. 资源编译", "<code>aapt2 compile</code>（编译 <code>res/</code> 下资源文件）", "把 png/xml 等资源逐个编译成 <code>.flat</code> 中间二进制格式"],
                        ["2. 资源链接", "<code>aapt2 link</code>：链接编译后的资源、<code>AndroidManifest.xml</code> 和 <code>platforms/android-34/android.jar</code>，带参数 <strong><code>--auto-add-overlay</code></strong>", "生成包含编译资源和 Manifest 的未签名基础 APK 包（里面已经有资源表 resources.arsc 了，但还没有 Java 字节码 dex）。"],
                        ["3. Java 编译", "<code>javac -source 8 -target 8 -encoding UTF-8</code>，classpath 指向 <code>android.jar</code>", "编译 <code>MainActivity.java</code> 和第 2 步 aapt2 生成的 <code>R.java</code> 为 <code>.class</code> 字节码。限定 Java 8 语法/目标版本（<code>-source 8 -target 8</code>）确保后面 d8 能转，<code>-encoding UTF-8</code> 防 Windows 默认 GBK 把 Java 里的中文提示字符串编乱码"],
                        ["4. DEX 转换", "<code>d8.bat --min-api 21</code>（传入 Windows 风格 JAVA_HOME）", "把全部 <code>.class</code> 字节码转换成安卓 Dalvik/ART 虚拟机执行的 <strong><code>classes.dex</code></strong>。<code>--min-api 21</code> 表示最低支持 Android 5.0（API 21）"],
                        ["5. 塞入 classes.dex", "用 <strong>Python <code>zipfile</code></strong> 以 <code>ZIP_DEFLATED</code> 压缩方式把 <code>classes.dex</code> 写进第 2 步生成的未签名 APK zip 包", "因为 <code>aapt2 link</code> 只打包了 res 和 Manifest 不含 dex，要用 zipfile 把 dex 塞进包根路径 <code>classes.dex</code>（脚本顺序是在 zipalign 之前写入）"],
                        ["6. 字节对齐", "<code>zipalign -f 4</code>", "把 APK zip 内未压缩数据的起始位置对齐到 <strong>4 字节边界</strong>（<code>-f</code> 表示覆盖已有输出文件）。安卓系统 mmap 直接内存映射读取未压缩资源时要求对齐；用 apksigner v2+ 签名方案时<strong>未对齐的包过不了签名校验</strong>"],
                        ["7. 签名与验证", "<code>keytool</code>（首次自建 keystore）→ <code>apksigner.bat sign</code> → <code>apksigner verify</code>", "签名后输出到仓库固定路径 <strong><code>android/kriboard.apk</code></strong>，并用 <code>apksigner verify</code> 校验签名有效性确保安装不会报「安装包未正确签名」"],
                    ])
                    + H4("自建签名 keystore 参数（首次运行自动生成）与输出文件命名坑")
                    + T(["keystore 参数项", "精确值"], [
                        ["文件路径", "<code>android/keystore/kriboard.jks</code>（<code>keystore/</code> 已写进 <code>.gitignore</code>，<strong>不会提交到公开仓库</strong>——所以换台干净电脑 clone 下来首次跑 build.sh 时 jks 不存在，脚本自动用 keytool 新建一个）"],
                        ["别名 alias", "<code>kriboard</code>"],
                        ["密钥算法与有效期", "RSA <strong>2048</strong> 位，有效期 <strong>10000</strong> 天"],
                        ["keystore 密码 & key 密码", "两个密码相同，固定为 <code>kriboard</code>（本地自签名测试包约定口令，不是保密商业证书——千万别把这个口令当成银行密码复用）"],
                        ["证书主题 dname", "<code>CN=kriboard, OU=dev, O=dev, L=x, S=x, C=CN</code>"],
                    ])
                    + CO("warn", "输出文件名差异 & .gitignore：别拿错包、别丢签名一致性",
                         UL([
                             "脚本固定输出的文件叫 <code>android/kriboard.apk</code>；而发布到 GitHub Releases 和官网下载按钮引用的正式附件名是 <strong><code>kriboard-0.1.1-fresh-1231.apk</code></strong>——发 Release 时要把 <code>kriboard.apk</code> <strong>复制并改名成 <code>kriboard-0.1.1-fresh-1231.apk</code></strong> 再上传（APP 内更新提醒和官网下载链接认的是这个文件名）。",
                             "<code>.gitignore</code> 忽略了 <code>android/*.apk</code>，仓库 <code>android/</code> 目录下可能堆着以前测试留下的好几个历史 APK——在文件夹里手动翻包时看清文件大小、修改时间和 <code>versionCode</code>，别顺手拿了上周的测试包发出去。",
                             "<strong>覆盖安装与签名一致</strong>：安卓只允许「相同签名证书」的 APK 覆盖安装。换电脑或删了 <code>keystore/kriboard.jks</code> 重建后签名变了，老用户直接覆盖安装会报「签名冲突」装不上，必须先卸载旧 APK 再装新的（卸载前提醒用户导出或记住自定义配置）。发版时要保持 keystore 一致。",
                         ]))
                ),
            },
            {
                "id": "d-android-zip",
                "title": "插件 zip 打包规范（导入失败的 90% 原因都在这里）",
                "kw": ["zip", "Kriboard-in-PC", "kriboard.desktop", "ZipInfo", "plugin_importer", "pykrita", "导入插件"],
                "body": (
                    P("安卓包讲完了，讲电脑插件 zip——这个才是普通用户最先接触、也最容易装错的东西。Kriboard 在 GitHub Releases 上的电脑插件包命名规则是：")
                    + P("<strong><code>Kriboard-in-PC-&lt;version&gt;.zip</code></strong>，例如线上正式版 <code>Kriboard-in-PC-0.0.2-beta-enhance-1219.zip</code>（&lt;version&gt; 对应 <code>__init__.py</code> 里的 <code>PLUGIN_VERSION</code>）。")
                    + H4("铁律一：zip 根目录必须直接是 kriboard/ 和 kriboard.desktop 平级")
                    + CODE("""# ✅ 正确的 zip 内部结构（根目录打开直接就是这两样，不多一层目录）
Kriboard-in-PC-0.0.2-beta-enhance-1219.zip
├── kriboard/                  ← 插件包目录（里面有 __init__.py、server.py、backends.py、web/ ...）
│   ├── __init__.py
│   ├── server.py
│   └── ...
└── kriboard.desktop           ← 插件声明文件，与 kriboard/ 文件夹【平级】

# ❌ 常见错误打包法：多套一层同名外壳文件夹
Bad.zip
└── Kriboard-in-PC-0.0.2-beta-enhance-1219/    ← 多了这一层，全完蛋
    ├── kriboard/
    └── kriboard.desktop""")
                    + P("为什么不能多套那一层？因为 Krita 的「从文件导入 Python 插件」会把 zip 直接解压到 <code>pykrita/</code> 目录下。"
                        "多套一层后解压出来的路径变成了 <code>pykrita/Kriboard-in-PC-xxx/kriboard/__init__.py</code>，而 Krita 去 <code>pykrita/</code> 下找 <code>kriboard.desktop</code> 和 <code>kriboard/</code> 时找不到——插件列表里根本不出现，用户还以为插件坏了。")
                    + H4("铁律二：必须写入显式目录项 ZipInfo（12-16 补丁血泪史）")
                    + CO("why", "0.0.2-beta 的 12-16 补丁专门修过这个 bug：为什么「有的压缩软件打的包能装，有的装上目录是乱的」？",
                         P("很多标准 zip 格式允许「只存文件条目、不显式存目录条目」（目录由解压软件根据文件路径里的斜杠临时推断创建）。Linux/macOS 上很多命令行解压工具会顺手帮你建目录，"
                           "但 <strong>Krita 自己的插件导入器 <code>plugin_importer</code> 不是这么干的</strong>——它在解压 zip 之前，是<strong>先扫描 zip 里所有以 <code>/</code> 结尾的显式目录条目（ZipInfo 目录项）来创建目录结构</strong>的！")
                         + P("如果你用某个只写文件条目、不写目录条目的打包工具或脚本压 zip，Krita 的导入器在目录树不完整的情况下解压文件，就会出现目录没建出来、文件落错位置、甚至导入中途报错失败的诡异现象——"
                             "这就是 0.0.2-beta 在 12-16 紧急出补丁修复的「zip 缺目录项导入失败」历史事故。所以<strong>打插件 zip 时，每个目录（包括所有嵌套子目录）都要显式写一个 ZipInfo 目录条目</strong>，100% 兼容 Krita 导入器。"))
                    + P("仓库里目前<strong>没有独立的 zip 打包脚本</strong>（<code>packaging/</code> 目录下只有一个 <code>安装说明.txt</code>），发 zip 时用下面这段 Python 标准库代码现打即可（注意用正斜杠 <code>/</code> 做 zip 内路径分隔符）：")
                    + CODE("""import os, zipfile

def make_plugin_zip(src_pkg_dir, desktop_file, out_zip):
    # src_pkg_dir: .../krita/kriboard（包名是 kriboard），desktop_file: .../kriboard.desktop
    base_dir = os.path.dirname(os.path.abspath(src_pkg_dir))  # kriboard 的父目录
    with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        # 1) 先写根级目录项与桌面文件
        d0 = zipfile.ZipInfo('kriboard/')
        d0.external_attr = (0o40755 << 16) | 0x10   # Unix 目录权限 + DOS 目录属性位，跨平台更稳
        zf.writestr(d0, b'')
        zf.write(desktop_file, 'kriboard.desktop')

        # 2) 遍历包内所有目录：每个目录都显式写目录条目 ZipInfo（name 以 '/' 结尾）
        for root, dirs, files in os.walk(src_pkg_dir):
            dirs.sort()
            # 跳过 Python 缓存目录与 .pyc（避免把本机 CPython 版本的字节码缓存塞进 zip）
            dirs[:] = [d for d in dirs if d != '__pycache__']
            rel_root = os.path.relpath(root, base_dir).replace(os.sep, '/')
            if rel_root != 'kriboard':
                zi = zipfile.ZipInfo(rel_root + '/')
                zi.external_attr = (0o40755 << 16) | 0x10
                zf.writestr(zi, b'')
            for fn in sorted(files):
                if fn.endswith(('.pyc', '.pyo')):
                    continue
                full = os.path.join(root, fn)
                arc = 'kriboard/' + os.path.relpath(full, src_pkg_dir).replace(os.sep, '/')
                zf.write(full, arc)""")
                    + H4("两种安装方式与 pykrita 路径、插件显示名")
                    + T(["安装方式", "具体步骤", "注意事项"], [
                        ["方式一：Krita 自带导入器（推荐给普通用户）", "Krita 菜单：<strong>工具 → 脚本 → 从文件导入 Python 插件…</strong>，选中 <code>Kriboard-in-PC-*.zip</code> → 导入完成后<strong>完全退出 Krita 并重新启动</strong> → 到「设置 → 配置 Krita → Python 插件管理器」里确认勾选 <strong>Kriboard in PC</strong>", "导入后必须重启 Krita 插件管理器才加载新 Python 包；「启用插件」与「打开面板地址」是两个地方（后者在 <strong>工具 → 脚本 → Kriboard 网页端地址</strong>），别混"],
                        ["方式二：手动解压到 pykrita（开发者最常用）", "解压 zip 使 <code>pykrita/</code> 下直接平级出现 <code>kriboard/</code> 文件夹与 <code>kriboard.desktop</code>。Windows 路径：<code>%APPDATA%\\krita\\pykrita\\</code>（完整如 <code>C:\\Users\\&lt;你&gt;\\AppData\\Roaming\\krita\\pykrita\\</code>）；Linux 路径：<code>~/.local/share/krita/pykrita/</code>", "手动覆盖已安装插件文件时<strong>必须先完全退出 Krita</strong>（Windows 下 Krita 运行中会锁住部分 .py/pyd 文件，且 Python 已加载旧模块在内存里）；覆盖后完全重启 Krita 生效。勾选名是 <strong>Kriboard in PC</strong>"],
                    ])
                ),
            },
        ],
    }

    ch8 = {
        "id": "d-shell-settings",
        "title": "网页外壳、跨平台适配与设置页 13 区实现",
        "kw": ["web/index.html", "iframe", "apple-mobile-web-app-capable", "手动旋转", "modeGate", "顶栏", "设置 13 区", "ACTION_OPEN_DOCUMENT"],
        "body": (
            P("面板不是只有一个 <code>app.html</code> 文件。手机浏览器或 APK 的 WebView 打开时，最外面还套了一层薄薄的「外壳页」<code>web/index.html</code>，"
              "真正画模块的面板装在它里面的 iframe（<code>app.html</code>）里。为什么要分两层？外壳管「方向怎么转、缓存怎么穿、iOS 怎么全屏」，内层面板管「模块和交互」，职责切开才不会互相搅成一团。")
            + P("这一章把外壳机制、首进选方向的 <code>#modeGate</code>、顶栏每个按钮的 id，以及设置页<strong>全部 14 个分区</strong>的内部实现、存储键与提示原文逐区列清楚——以后你想查任何一个设置开关存在哪个 localStorage 键、受哪段逻辑控制，直接来查这一章。")),
        "subs": [
            {
                "id": "d-shell-index",
                "title": "外壳 index.html 双层架构、iOS 全屏四件套、防缓存三件套与手动旋转",
                "kw": ["index.html", "iframe", "app.html", "apple-mobile-web-app-capable", "black-translucent", "VER", "activeRot", "postMessage"],
                "body": (
                    H4("1. 为什么用 index.html 外壳 + iframe src=\"app.html\" 双层结构")
                    + UL([
                        "<strong>把「转屏」和「面板内部坐标」解耦</strong>：外壳层负责决定整个画面要不要用 CSS 旋转 90°（给 iframe 加 <code>transform: rotate(...)</code>），而 iframe 里面的面板页面 <code>app.html</code> 活在自己的未旋转局部坐标系里。"
                        "模块在 <code>app.html</code> 内部只管按正常的上下左右逻辑写代码和算布局，不用每个滑条都自己去换算「我现在屏幕朝哪边」——只有像 <code>wireKitScroll</code> 这种读屏幕位移 <code>clientX/clientY</code> 的地方才做坐标逆变换。",
                        "<strong>原生桥与网页版同壳共存</strong>：APK 里 <code>KBNative.setOrientation</code> 原生转屏时，外壳只需要关掉 CSS 旋转让原生层接管；纯网页里原生转屏不可用时，外壳用 CSS 旋转兜底。内层 <code>app.html</code> 几乎不用关心宿主差异。",
                    ])
                    + H4("2. iOS 全屏四件套：为什么只能从「添加到主屏幕」图标打开才真全屏？")
                    + P("<code>web/index.html</code> 的 <code>&lt;head&gt;</code> 里配齐了苹果专用的四个标签（属性名和值都是精确原文）：")
                    + CODE("""<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Kriboard">
<link rel="apple-touch-icon" href="...">   <!-- apple-touch-icon 图标 -->""")
                    + P("HTML 注释里有一句原话把原理说透了：<strong>「iOS 只认带 apple- 前缀的这个：从主屏幕图标启动时去掉地址栏和工具栏」</strong>。")
                    + P("在 iOS 上，Safari、Chrome、Edge、Firefox <strong>全部强制使用苹果 WebKit 内核</strong>，苹果在 iOS 的 WebKit 里没有给普通网页开放标准全屏 API（iPhone 网页调 <code>requestFullscreen</code> 要么 undefined 要么拒绝）——所以手机上那个全屏按钮在 iPhone 上点下去，只能弹出指引告诉用户去「添加到主屏幕」，不是按钮坏了。")
                    + P("真正的全流程是：① 用 <strong>Safari</strong> 打开面板地址；② 点底部/顶部工具栏的<strong>「分享」按钮</strong>；③ 往下滑选<strong>「添加到主屏幕」</strong>（名称默认就是 meta 里的 <code>Kriboard</code>）；"
                        "④ <strong>关掉 Safari 标签页，回到 iPhone 桌面点刚生成的 Kriboard 图标启动</strong>——这时 iOS 系统读到页面加载了 <code>apple-mobile-web-app-capable=yes</code>，才会用独立的 Web App 进程窗口打开它：没有 Safari 地址栏、没有底部前进后退工具栏，状态栏透明融入背景（<code>black-translucent</code>），这就是 iOS 上的 100% 真全屏（代码里检测为 <code>window.navigator.standalone === true</code>）。"
                        "<strong>如果你只是添加到主屏幕却还在 Safari 标签里打开，照样有地址栏</strong>——必须从桌面图标点开！")
                    + H4("3. 防缓存三件套：VER 版本参数 + Date.now() 随机串 + 后端 no-store")
                    + P("外壳源码注释里写着一段血泪背景：以前平板或主屏幕书签把旧面板页面死死缓存住——<strong>「改了七八版界面上一点变化都没有」</strong>，用户明明升级了插件，手机打开还是三个月前的界面，作者背了好多锅。")
                    + P("现在三道防线一起上，把浏览器/WebView 缓存旧 HTML 和旧 JS 的路彻底堵死：")
                    + OL([
                        "<strong>外壳 <code>var VER</code> + 毫秒随机串拼 iframe URL</strong>：<code>web/index.html:33</code> 定义 <code>var VER = '20261231-152';</code>（线上 0.1.1-fresh-1231 正式包内即 <code>20261231-152</code>），外壳加载 iframe 的代码（第 133 行）写的是："
                        "<code>frame.src = 'app.html?v=' + VER + '&amp;r=' + Date.now();</code>。<code>?v=</code> 版本号负责版本变更标识，<code>&amp;r=时间戳</code> 每次打开外壳都换一个<strong>全新的毫秒随机查询串</strong>——对浏览器来说每次打开都是一个从未见过的 URL，想拿本地旧缓存都匹配不上。",
                        "<strong><code>app.html</code> 内 15 处资源 <code>?v=</code> 同步构建号</strong>：外壳把 <code>app.html</code> 拉成最新的还不够，如果 <code>app.html</code> 里引用的 <code>toolkit.js</code> 还是旧 <code>?v=旧号</code>，JS 文件照样吃缓存！"
                        "所以每次构建升号都把 <code>app.html</code> 里 1 个 CSS <code>?v=</code>、1 个 <code>&lt;span id=\"ver\"&gt;</code> 显示文本、13 个 JS <code>?v=</code> 全部同步成同一个构建号（例如全局精确替换旧构建号 → <code>20261224-147</code>（先断言 <code>app.html</code> 15 处、<code>index.html</code> 1 处））。",
                        "<strong>后端 HTTP 响应头 <code>Cache-Control: no-store</code> + APK WebView <code>LOAD_NO_CACHE</code></strong>：服务端明确告诉浏览器「不要存这份响应」，APK 壳再在 WebSettings 里关掉缓存模式——三层叠加之后，配合 <code>state.ui</code>（layers.js mtime 变化）触发的 <code>location.reload()</code>，前端改动在局域网里最快 1 秒内就能在手机上跑起来。",
                    ])
                    + H4("4. 手动旋转 activeRot() 逻辑与外壳 ↔ iframe 双向消息协议")
                    + P("纯网页在安卓浏览器或 iOS Safari 里，如果用户系统锁了屏幕方向（比如躺床上手机竖着锁死，但面板选了「手机横屏」），原生层 <code>KBNative</code> 不存在没法帮他转屏，只靠一句「请横过手机」用户会被锁死在竖屏裁切画面里。外壳的手动 CSS 旋转就是这条兜底路。")
                    + CODE("""// web/index.html 里的方向判定（逐行对应源码逻辑）
stateOrient = modeToOrient(read('kriboard.device.v2', ''))  // phoneP/tabletP → 'portrait'，phoneL/tabletL → 'landscape'
// 兼容旧键 kriboard.device.v1：'tablet' → landscape，'phone' → portrait
manual = normManual(read('kriboard.manualrot.v1', 'none'))  // 只允许 'none' | 'cw' | 'ccw'

// 原生自动转屏可用（新版 APK 有 KBNative.setOrientation）时，强制清掉 CSS 手动旋转，防两套转屏互掐：
if (nativeOrient && manual !== 'none') { manual = 'none'; write(MANUAL_KEY, 'none'); }

function vpOrient() { return window.innerHeight > window.innerWidth ? 'portrait' : 'landscape'; }
function activeRot() {
    if (manual === 'none' || !stateOrient) return 'none';
    // 关键：只有当【当前视口方向】与【面板四态目标方向】不一致时才转 90°！
    // 如果用户后来自己把设备横过来了、视口方向已经和 stateOrient 一致，就不转，避免把正的又转歪
    return (vpOrient() === stateOrient) ? 'none' : manual;
}""")
                    + P("旋转时 <code>layout()</code> 怎么改 iframe 样式（不写死 100vw×100vh 是因为转 90° 后宽高要互换）：")
                    + UL([
                        "<strong>不需要旋转（<code>rot === 'none'</code>）</strong>：<code>frame.removeAttribute('style')</code> 清掉全部内联样式，iframe 回到 CSS 默认的铺满视口布局。",
                        "<strong>需要旋转（<code>rot === 'cw' | 'ccw'</code>）</strong>：设 <code>position:fixed; top:0; left:0</code>，<strong>宽设成视口高 <code>vh px</code>、高设成视口宽 <code>vw px</code></strong>（让 iframe 内部先按横屏尺寸自然排版），<code>transformOrigin: 'top left'</code>，"
                        "顺时针 cw 用 <code>transform: translateX(vw px) rotate(90deg)</code>，逆时针 ccw 用 <code>transform: translateY(vh px) rotate(-90deg)</code>，再加 <code>willChange: 'transform'</code> 走 GPU 合成层平滑旋转。",
                        "监听窗口 <code>resize</code> 立即 <code>layout()</code>，监听 <code>orientationchange</code> 延迟 60ms 再 <code>layout()</code>（等手机旋转动画结束后拿到新的 innerWidth/innerHeight 再算尺寸）。",
                    ])
                    + P("<strong>外壳与 iframe 之间的双向 postMessage 约定</strong>（所有消息都带标志位 <code>kriboard: true</code> 用于过滤无关消息）：")
                    + T(["方向", "消息体（精确字段）", "接收方做什么"], [
                        ["外壳 → 内层 iframe", "<code>{ kriboard: true, type: 'rot', value: manual, active: !!active }</code>", "每次 <code>layout()</code> 调 <code>tellFrame(rot !== 'none')</code> 发出。<strong>注意 <code>value</code> 传的是 <code>manual</code> 字符串（<code>'none'/'cw'/'ccw'</code>）不是角度数字</strong>；<code>active</code> 是布尔表示当前是否正被 CSS 旋转。内层面板收到后据此调整自身布局尺寸/滚动方向感知"],
                        ["内层 iframe → 外壳", "<code>{ kriboard: true, type: 'state', mode: 'phoneL', orient: 'landscape' }</code>", "内层面板切了四态之一时通知外壳：外壳更新 <code>stateOrient</code>（优先 <code>modeToOrient(d.mode)</code>，兜底看 <code>d.orient</code>）；若存在原生桥 <code>KBNative.setOrientation</code> 则调 <code>KBNative.setOrientation(d.mode)</code> 让安卓原生层转屏；最后调外壳 <code>layout()</code>"],
                        ["内层 iframe → 外壳", "<code>{ kriboard: true, type: 'manualrot', value: 'cw' }</code>", "内层设置页「画面旋转」按钮请求手动旋转：外壳 <code>manual = normManual(d.value)</code>，持久化写 <code>kriboard.manualrot.v1</code>，然后 <code>layout()</code> 重排"],
                    ])
                    + CO("tip", "CDP 测试提醒：iframe 被 CSS 旋转后，getBoundingClientRect 坐标跟屏幕坐标不在一个系里！",
                         P("当外壳给 <code>#frame</code> 加了 <code>rotate(90deg)</code> 时，你在 iframe 内部用 JS 读元素的 <code>getBoundingClientRect()</code>，拿到的是<strong>iframe 内部未旋转局部坐标系</strong>的矩形；"
                           "如果你在顶层外壳页面或测试脚本里拿这个矩形中心点直接 <code>Input.dispatchMouseEvent</code> 去点屏幕坐标，点到的位置会偏 90°！")
                         + P("正确换算：用顶层窗口的 <code>new DOMMatrix(getComputedStyle(frame).transform)</code> 把 iframe 内的局部点先乘矩阵变换到顶层坐标，再加上 iframe 相对顶层视口的偏移（或直接在外壳层做一次坐标映射）；"
                             "如果测的是没开旋转的 <code>app.html</code> 或 <code>docs/</code> 静态说明页，直接用 <code>center(sel)</code> 的矩形中心坐标即可。"))
                ),
            },
            {
                "id": "d-shell-modes-gate",
                "title": "首进选四态 #modeGate、旋转提示条与顶栏 #bar 元素全表",
                "kw": ["modeGate", "kriboard.device.v2", "rotateTip", "#bar", "#dot", "#rtt", "#ver", "#btnReset", "#btnEdit", "presetDrawer"],
                "body": (
                    H4("1. 首次进入的门 #modeGate 与旋转提示 #rotateTip")
                    + P("第一次用一个干净的浏览器打开面板时，不会直接给你看默认面板，而是先弹出全屏方向选择门 <code>#modeGate</code>，走<strong>两步选择</strong>：第一步选「手机 / 平板」，第二步选「竖屏 / 横屏」。")
                    + UL([
                        "两步没选齐时提示「还差一步…」；两步都选齐后拼出四态键（手机+竖屏 = <code>phoneP</code>，手机+横屏 = <code>phoneL</code>，平板+横屏 = <code>tabletL</code>，平板+竖屏 = <code>tabletP</code>），写入 localStorage <strong><code>kriboard.device.v2</code></strong>，隐藏 <code>#modeGate</code> 并加载该四态布局。",
                        "旧版单键 <code>kriboard.device.v1</code>（值 <code>'phone'</code> 或 <code>'tablet'</code>）自动迁移：<code>phone</code> → <code>phoneP</code>，<code>tablet</code> → <code>tabletL</code>。",
                        CO("warn", "CDP 自动化测试最常踩的坑：干净 profile 打开面板一直卡在选择门，board 根本没初始化！",
                           P("如果你写无头浏览器脚本，新开了一个干净的临时 Chrome profile（localStorage 是空的），直接 <code>Page.navigate</code> 打开面板 URL——"
                             "你会发现 <code>#modeGate</code> 一直挡在屏幕上，面板<strong>不会发 <code>GET /layout</code>，也不会执行 <code>Board.load()</code></strong>，你去找 <code>KB.board.layout</code> 永远是空的！")
                           + P("解决办法二选一：① 模拟真实用户用 <code>Input.dispatchMouseEvent</code> 把「设备」和「方向」两步卡片点完；"
                               "② 在页面初始化脚本（<code>Page.addScriptToEvaluateOnNewDocument</code> 或导航后）先写入 localStorage——"
                               "<strong>注意 localStorage 存的是字符串，如果代码读 JSON 要存带引号的 JSON 串</strong>（例如 <code>localStorage.setItem('kriboard.device.v2', '\"phoneP\"')</code>，以源码 <code>readMode</code> 读写格式为准），并手动隐藏 <code>#modeGate</code> 再触发布局加载。还要轮询等 <code>KB.REGISTRY</code> 非空。")),
                    ])
                    + P("屏幕顶部方向提示条 <code>#rotateTip</code>：当检测到手势/视口方向与所选四态对不上、或者需要提醒用户当前旋转方式时显示，带「旋转画面」按钮（<code>#rotateTipGo</code>）和关闭按钮（<code>#rotateTipClose</code>）。用户点关闭后写入 <code>kriboard.rotatetip.v1</code> 记忆，以后不再反复弹这条提示烦人。")
                    + H4("2. 顶栏 #bar 元素 id 与行为对照表")
                    + P("顶栏分左侧品牌状态区 <code>.brand</code> 和右侧按钮区，每个元素的 DOM id 如下（写自动化脚本或改顶栏时按 id 找最准）：")
                    + T(["元素 id / 类名", "外观与文字", "行为与细节"], [
                        ["<code>#dot</code>", "连接状态圆点", "颜色随连接状态变化：已连接 / 重连中 / 未连接"],
                        ["<code>#connTxt</code>", "状态文字", "断线自动重连时显示「<strong>重连中</strong>」；多次重连失败仍连不上显示「<strong>未连接</strong>」"],
                        ["<code>#rtt</code>", "往返延迟毫秒数（如 <code>18 ms</code>）", "收 <code>ping/pong</code> 心跳计算的链路 RTT 显示在这里（<code>link.on('rtt', ...)</code> 更新文本）"],
                        ["<code>#ver</code>", "构建号胶囊（11px 粗体小字，显示如 <code>20261231-152</code>）", "显示当前前端构建号——用户报 bug 截图里看一眼这串数字就知道他跑的是哪一版前端"],
                        ["<code>#btnReset</code>", "「重置」按钮（类 <code>.only-edit</code>）", "<strong>只在编辑态显示</strong>：靠 CSS 配合 <code>body.editing</code> 控制显隐，非编辑态隐藏防止手滑一点把摆好的布局重置了。点击走恢复标准布局确认流程"],
                        ["<code>#btnFull</code>", "全屏按钮（四角箭头 SVG）", "安卓、鸿蒙、桌面浏览器直接调全屏 API 切换；<strong>iOS 上点击弹出「请用 Safari 分享 → 添加到主屏幕」指引</strong>（<code>KB.fs</code> 封装全屏状态与操作）"],
                        ["<code>#btnSet</code>", "设置按钮（⚙ 齿轮图标）", "打开设置页（14 个分区那一大页，<code>renderSettings</code> 渲染）"],
                        ["<code>#btnLayers</code>", "「图层」按钮", "打开/收起图层抽屉。<strong>与笔刷预设目录互斥</strong>：打开图层抽屉时如果笔刷目录正开着会先关掉它——两个大抽屉从同侧/同空间弹出，叠在一起既挡视线又容易误点"],
                        ["<code>#btnEdit</code>", "「编辑」按钮 → 编辑态变「<strong>完成</strong>」并加 <code>.on</code> 类", "切换 <code>body.editing</code> class 与按钮文案（由 <code>ctx.onEditChange</code> 同步维护）。非编辑态显示「编辑」，进入编辑态显示高亮的「完成」，点它退出编辑态恢复「编辑」"],
                    ])
                    + H4("3. 笔刷预设抽屉 #presetDrawer 与编辑态 ctx 回调")
                    + P("笔刷目录抽屉 <code>#presetDrawer</code> 顶部有三个按钮：<code>#btnPresetClear</code>「清空」（筛选搜索框文本，不是删预设文件！）、<code>#btnPresetRefresh</code>「刷新」（调 <code>KB.loadPresets(true)</code> 强制重新拉列表，必要时配合后端 <code>preset.refresh</code> 清索引缓存）、"
                        "<code>#btnPresetClose</code>「关闭」收起抽屉。预设数据由 <code>KB.loadPresets(force)</code>（<code>main.js</code>）通过 <code>link.cmd('sys.diag')</code> 向电脑同步请求 <code>presets</code>（<code>{tags, items:[{name, tags, thumb}], cur}</code>）并全局缓存一份，重复打开抽屉直接用缓存秒开。")
                    + P("基座 <code>Board</code> 在编辑态用到 <code>main.js</code> 传给它的 <code>ctx</code> 上三个关键回调：")
                    + UL([
                        "<code>onModuleTap: function (item) { moduleSettings(item); }</code>：已选中模块再被轻点、且模块自己的 <code>tap()</code> 返回 false 时调用——打开该模块的详细设置面板。",
                        "<code>onSlotTap</code>：点中某个空槽位时 toast 提示原文 <code>'从下面把模块拖到空格里'</code>（告诉新用户空格子该从哪弄模块来）。",
                        "<code>onEditChange</code>：切换 <code>#btnEdit</code> 的文字（编辑 / 完成）和 <code>body.editing</code> class。",
                    ])
                ),
            },
            {
                "id": "d-shell-settings13",
                "title": "设置页 14 个分区逐区全解：内部控件、常量、存储键与接口",
                "kw": ["设置页", "13 区", "THEMES", "HUES", "presets.v3", "__dev", "aurora", "80MB", "uiop", "ciop", "verRow"],
                "body": (
                    P("设置页（点 <code>#btnSet</code> 打开）按固定顺序排了 <strong>14 个分区</strong>（代码在 <code>main.js</code> 的 <code>renderSettings</code> 一带）。")
                    + P("用户手册第 9 章已经教普通用户「每一项点了有什么效果」；下面这张开发者全表把每一区的<strong>标题模板、内部常量/控件分支、精确 localStorage 键与原生接口、提示原文</strong>全部列全——维护时改哪个开关对应哪段逻辑、存在哪个键，照表查就行，不用去几千行 <code>main.js</code> 里大海捞针。")
                    + T(["区号与分区标题", "内部控件、常量与行为分支", "存储键 / 接口与提示原文"], [
                        ["<strong>第 1 区 · 设备布局</strong>",
                         "① 两步选择卡（手机/平板 + 竖屏/横屏），没选齐提示「还差一步…」，选齐应用四态网格；<br>②「画面旋转」三按钮：<code>跟随设备</code>（<code>none</code>）/ <code>顺时针 90°</code>（<code>cw</code>）/ <code>逆时针 90°</code>（<code>ccw</code>）。<strong>仅在网页外壳（IN_SHELL）且非原生自动转屏环境下显示</strong>；若 APK 提供 <code>KBNative.setOrientation</code> 原生桥，外壳强制把 manual 清为 <code>'none'</code> 防双旋转；<br>③ 关联顶部旋转提示条 <code>#rotateTip</code>（按钮 <code>#rotateTipGo</code> / <code>#rotateTipClose</code>）",
                         "存 <code>kriboard.device.v2</code>、<code>kriboard.manualrot.v1</code>（关闭提示记 <code>kriboard.rotatetip.v1</code>）。提示原文：「只在画面方向和面板对不上时生效；转完想还原就选『跟随设备』。」"],
                        ["<strong>第 2 区 · 模块组预设 · &lt;当前态名+方向名+宽×高&gt;</strong>（标题动态生成，如「模块组预设 · 手机竖屏 4×8」）",
                         "① 第一行旧内置预设「开发者推荐」：id 为 <code>'__dev'</code>、<code>builtin: true</code> 不可删——行右侧显示「N 个模块 · W×H」和「应用」按钮（没有删除按钮），它和第 3 区「恢复标准布局」的 <code>board.reset()</code> 用的是<strong>同一份 <code>KB.DEFAULT_LAYOUTS</code></strong>；<br>①b <strong>第二行新增内置预设「开发者推荐-套件面板」（0.1.0 新 · 已发布到 GitHub Releases（0.1.0-fresh 鲜行版））</strong>：id 为 <code>'__dev_suite'</code>、<code>builtin: true</code>，数据来自 <code>modules.js</code> 里定稿的 <code>KB.SUITE_LAYOUTS</code>（按开发者手机/平板四态实机截图逐格核准，以五合一 + 工具箱+选项为核心）。点「应用」调原 <code>applyPreset(p)</code> 只套当前方向；旁边多一个<strong>「四态全设」</strong>按钮调 <code>applySuiteAllModes()</code>：把四套布局以 <code>{v:4, cols, rows, items, at}</code> 写进 <code>board._store()</code> 四态桶并 <code>_writeStore</code>，当前方向立即 <code>render + save</code>（连带推送远端备份）并关设置页；<br>② 用户自建预设行：每行有「应用」和「删除」按钮，删除走 <code>askConfirm('删除「…」？')</code> 二次确认；<br>③ 底部按钮「保存当前布局为预设」：自动按序号递增命名「预设 N」。<br>预设内容只存模块摆放 <code>type/x/y/w/h</code> 与绑定参数 <code>opts</code>，<strong>不存画笔实时大小/流量/颜色</strong>（应用预设不会改你当前笔刷参数）；保存和应用时过滤已下线老模块 id",
                         "存 <code>kriboard.presets.v3</code>（<strong>按四态分开存，互不显示</strong>）。空列表提示原文：「这个状态还没有自己的预设。手机竖屏、手机横屏、平板横屏、平板竖屏各存一份，互不出现。」有列表时提示原文（态名动态变）：「只显示『手机 · 竖屏』的预设；其它状态的预设不会出现在这里。」"],
                        ["<strong>第 3 区 · 布局</strong>",
                         "一个「恢复标准布局」按钮：点击弹确认框（按钮文字「恢复」），确认后执行 <code>board.reset()</code> 恢复当前这一态的默认布局，toast 提示「已恢复标准布局」",
                         "接口 <code>board.reset()</code>（只动当前态 <code>board.mode</code>，不影响其它三态）。确认框原文模板：「把当前这套恢复成『&lt;当前态名 · 方向名&gt;』的标准布局？其它状态不动。」附注原文：「只重置当前状态这一套；四种状态的存档互相独立。」"],
                        ["<strong>第 4 区 · 网页版</strong>",
                         "一个全屏切换大按钮 + 下方 iOS 添加主屏幕说明文字（仅 iOS 标签页需要看）。按钮文案按四种状态动态切换（<code>KB.fs</code>）：① 已在主屏幕 PWA 模式（<code>navigator.standalone === true</code> 或 display-mode standalone）→ <code>已在主屏幕模式（无地址栏）</code>；② <code>document.fullscreenElement</code> 存在 → <code>退出全屏</code>；③ 支持 <code>document.documentElement.requestFullscreen()</code>（安卓/鸿蒙/桌面）→ <code>进入全屏</code>；④ iOS Safari 普通标签页（不支持全屏 API 且非 standalone）→ <code>全屏：需加到主屏幕</code>",
                         "调用 <code>KB.fs.toggle()</code>（底层 <code>requestFullscreen</code> / <code>exitFullscreen</code> 兼容 webkit 前缀）；附说明引导 iOS 用户「Safari 底部分享按钮 → 添加到主屏幕」"],
                        ["<strong>第 5 区 · 外观</strong>",
                         "材质主题四选一胶囊，常量 <code>THEMES = [['instr','拟物'], ['plain','简洁'], ['glass','磨砂'], ['liquid','液态']]</code>（默认 <code>instr</code>）。旧版「铝」材质已删除（老存档若存了铝会自动回退）",
                         "存 <code>kriboard.theme.v2</code>，作用到根节点 <code>data-theme</code> 属性切换整套 CSS 变量与材质贴图渐变"],
                        ["<strong>第 6 区 · 性能</strong>",
                         "三档：<code>自动(auto)</code>（默认）/ <code>省电(eco)</code> / <code>完整(full)</code>。<br>① <strong>auto</strong>：<strong>仅在指针按下交互期间</strong>才挂载 <code>requestAnimationFrame</code> 循环采样帧率（滚动 2 秒窗口；手指不碰屏幕时 rAF 完全不跑，零额外耗电）——若持续掉帧（平均 FPS 低于阈值）就<strong>临时切换成省电材质渲染</strong>让滑动先顺起来，交互结束状态恢复后自动切回原材质；<br>② <strong>eco</strong>：关掉所有 CSS <code>blur</code> 模糊、光晕、外投影（box-shadow 模糊扩散），只留干净硬边描边；<br>③ <strong>full</strong>：始终保留全部材质视觉特效，掉帧也不主动简化",
                         "存 <code>kriboard.perf.v1</code>（<code>KB.perf = { mode, eco, set }</code>）。特别适合鸿蒙卓易通兼容层或低端旧平板：省电档去掉模糊和阴影能省掉大量 GPU 合成开销"],
                        ["<strong>第 7 区 · 主题色</strong>",
                         "预设色表常量 <code>HUES</code> 精确 7 项（见下方专表）+ 一条<strong>自定义色相滑条</strong>（0~360° 自定义 HSL 色相）。<br>染色规则：强调色只作用于按钮、选中态、高亮边框等 UI 强调元素，<strong>不改画布和颜色模块的真实颜色</strong>；在简洁材质（<code>plain</code>）下染色用边框 <code>rgba(强调色, .26)</code>（26% 透明度）+ 底色洗色 <code>rgba(强调色, .09)</code>（9% 透明度），干净不刺眼",
                         "存 <code>kriboard.hue.v1</code>（默认 <code>blue</code>），改根节点 <code>--ac</code>、<code>--acd</code> 等 CSS 变量"],
                        ["<strong>第 8 区 · 壁纸</strong>",
                         "① 静态壁纸 4×2 八格：7 个固定内置项 <code>无(none)</code>、<code>晨雾(dawn)</code>、<code>暮山(dusk)</code>、<code>苔原(moss)</code>、<code>墨(ink)</code>、<code>琥珀(amber)</code>、<code>岩(slate)</code> + 第 8 格「自选图片」（canvas 等比缩到<strong>宽 1440px</strong> 导出 <strong>JPEG q0.86</strong> dataURL 存 localStorage，约 200~400KB 远低于 5MB 配额）；<br>②「动态壁纸 · 防烧屏」区块：3 个内置柔光 <code>极光 aurora</code> / <code>余烬 ember</code> / <code>潮汐 tide</code>——在背景容器 <code>#wall</code> 里放<strong>两团大半径柔光渐变圆斑用纯 CSS transform 慢速漂移缩放</strong>（只走 GPU 合成层 transform，不触发 layout 重排），让 OLED 像素亮度微动防烧屏；<br>③「视频」按钮 + 底部兜底「改用文件选择器选视频」：上限 <strong>80MB</strong>（超了提示太大），<code>&lt;video muted loop playsinline webkit-playsinline&gt;</code> 静音循环内联播放；Blob 存 IndexedDB，重开页面自动读回 Blob URL；写库失败本次用内存 Blob URL 照常播并提示降级；<code>visibilitychange</code> 切后台自动 <code>pause()</code> 释放解码器、回前台恢复播放。<br>④ APK 原生选视频：<code>versionCode &gt;= 71</code> 走原生 <code>ACTION_OPEN_DOCUMENT</code>（MIME <code>video/*</code>）",
                         "静态配置与自选 dataURL 存 <code>kriboard.wall.v1</code>；视频 Blob 存 IndexedDB <code>kriboard-wall</code> v1 store <code>media</code>。选文件兜底提示：「这次可用，刷新后需重选」。<br><strong>为什么用 ACTION_OPEN_DOCUMENT 而不是 ACTION_GET_CONTENT</strong>：OPPO ColorOS 等国产 ROM 会把 GET_CONTENT 强行劫持成「相册图片选择器」，用户只能选照片选不到 mp4；ACTION_OPEN_DOCUMENT 打开系统文档选择器/文件管理器才稳定显示视频。<code>versionCode &lt; 71</code> 的旧 APK（v70 及以下）不支持该桥，提示用户升级 APK 后再用原生选视频"],
                        ["<strong>第 9 区 · 面板不透明度</strong>",
                         "滑条范围 <strong>20%–100%</strong>、步进 <strong>5%</strong>、默认 <strong>100%</strong>。只淡<strong>卡片底、卡片描边、顶栏、编辑托盘，以及颜色模块的卡片底/描边/通道字母/读数/色板空格占位</strong>——<strong>不动颜色本体，也不动弹窗和抽屉</strong>（抽屉弹窗永远保持实色好读字）",
                         "存 <code>kriboard.uiop.v1</code>（根节点 <code>--uiop</code> / data 属性控制）。100% 时恢复默认无透明样式"],
                        ["<strong>第 10 区 · 颜色模块色彩不透明度</strong>",
                         "滑条同样 <strong>20%–100%</strong>、步进 <strong>5%</strong>、默认 <strong>100%</strong>。只淡三处颜色本体：<strong>取色器画布（colorwheel）、量化色条渐变（ColorBars）、色板已上色色块</strong>。下方配<strong>醒目黄字警告</strong>（粗体黄字 + 淡黄底 + 黄边条）<br>⚠️ CSS 细节坑：拟物材质（<code>instr</code>）下部分卡片底用了不透明的 <code>--mat-img</code> 贴图渐变会盖住半透明底色，透明材质下需要让背景贴图 <code>background-image: none</code> 才透得出来",
                         "存 <code>kriboard.ciop.v1</code>（100% 时从 localStorage removeItem 并移除 <code>data-ciop</code> 属性，非 100% 设 <code>data-ciop</code> 和 <code>--ciop</code>）。黄字警告核心含义：默认实色是为防壁纸透色导致偏色，调低会让颜色变淡透出壁纸偏色；只有大面积鲜艳颜色久停有 OLED 烧屏顾虑时才下调，防烧屏优先用动态壁纸+面板不透明度"],
                        ["<strong>第 11 区 · 反馈</strong>",
                         "三行音效设置 + 震动：<br>①「音效：开/关」；②「音量 N%」（0–100 步 5 默认 85，关音效时隐藏音量行，松手播 <code>'ui'</code> 试听）；③「拖动音效：连续/抬手响」；<br>④ 震动走 <code>KB.buzz(ms)</code>",
                         "存 <code>kriboard.sfx.v1</code>（'0' 关）、<code>kriboard.sfx.vol</code>、<code>kriboard.dragsfx.v2</code>（'0' 抬手响）。<code>KB.buzz</code> 封装 <code>navigator.vibrate(ms)</code>（带节流，iOS 不支持）"],
                        ["<strong>第 12 区 · 连接</strong>",
                         "「断开连接」按钮：点击先弹 <code>askConfirm</code>，确认后分两条路：<br>① 存在 <code>window.KBNative.openSetup</code>（跑在 APK 壳里）→ 调 <code>KBNative.openSetup()</code> 切回 Java 原生三按钮连接页（蓝牙连接 / 有线连接 / 无线地址），换电脑或换连接方式；<br>② 纯网页浏览器（无 KBNative）→ 执行 <code>location.reload()</code> 重新加载当前 URL 重连当前 IP:端口（纯网页没有原生连接页可回，想换 IP 要在浏览器地址栏改地址或换书签）<br>下方 <code>setmeta</code> 行直接读顶栏 <code>#rtt</code> 文本显示当前网络延迟",
                         "弹确认原文：「断开后回到连接页，可以换 Wi-Fi、USB 或蓝牙。」确认按钮文字「断开」；断开只是离开当前地址回连接页，<strong>电脑上的 Krita 完全不受影响</strong>"],
                        ["<strong>第 13 区 · 版本与更新</strong>",
                         "① 三行版本信息（<code>verRow</code> 渲染）：<code>插件</code> = <code>ctx.plugin</code>（welcome 推来的 <code>PLUGIN_VERSION</code>）；<code>构建</code> = 顶栏 <code>#ver</code> 文本（当前 <code>20261231-152</code>）；<code>APP</code> = 仅当 <code>appVerCode()</code> 非空（在 APK 里）显示 <code>appVerLabel() + ' · v' + code</code>（v73 起 <code>KBNative.appVersionName()</code> 回真实 versionName，如 <code>0.1.1-fresh-1231 · v73</code>；旧壳无此桥方法时 v72 回退显示 <code>0.1.0-fresh</code>、其余回退 <code>beta3</code>）；<br>② 更新状态四态机（下方列 CODE/列表详述）；③ 更新卡含性质标签（<code>常规更新</code> 蓝 / <code>修复更新</code> 绿 / <code>增强版</code> 金）",
                         "手动「检查更新」按钮发 WS <code>{op:'update.check'}</code> 唤醒后端立刻查。有新版且未被忽略时，版本卡下方两列按钮：<strong>「查看更新提醒」</strong>（<code>showUpd(true)</code> 手动打开提醒卡）与<strong>「忽略本次更新」/「取消忽略」</strong>（调 <code>setUpdIgnored</code>）。更新卡 <code>#upd</code> 底部新增 <code>#updIgnore</code> 按钮（<code>app.html</code> 里 <code>.upd-ignore-btn</code>，与 <code>#updOk</code> 并排）。官网网址另在设置最底部第 14 区提供"],
                        ["<strong>第 14 区 · 官网</strong>",
                         "显示官网完整网址 <code>https://zmkk-rwithb.github.io/Kriboard/</code>（<code>.siteurlbox / .siteurltxt</code>，<code>user-select:all</code>），下面两列按钮「复制网址」（<code>copyText()</code>）与「打开官网 ↗」（<code>&lt;a target='_blank' rel='noopener'&gt;</code>）",
                         "无独立存储键；详见本节下方「官网网址区」说明"],
                    ])
                    + H4("第 7 区 HUES 七色精确色值")
                    + T(["键名", "色值 HEX", "显示观感"], [
                        ["<code>blue</code>（默认）", "<code>#4a9eff</code>", "清爽亮蓝（Kriboard 招牌主色）"],
                        ["<code>cyan</code>", "<code>#2fd3c5</code>", "青绿 / 湖水青"],
                        ["<code>violet</code>", "<code>#a688f0</code>", "柔紫罗兰"],
                        ["<code>green</code>", "<code>#5fce7a</code>", "翠绿"],
                        ["<code>orange</code>", "<code>#f0902e</code>", "暖橙"],
                        ["<code>rose</code>", "<code>#f06a90</code>", "玫红粉"],
                        ["<code>steel</code>", "<code>#9aa7b2</code>", "低饱和冷灰钢色（最素净不抢色）"],
                    ])
                    + H4("官网网址区（设置最底部「官网」，0.1.0 新）与「忽略本次更新」机制")
                    + P("<strong>官网网址</strong>：紧跟在「版本与更新」区块之后，固定加一块 <code>官网</code> 分组（<code>.siteurlbox</code> + <code>.siteurltxt</code> 显示 <code>https://zmkk-rwithb.github.io/Kriboard/</code>，带 <code>user-select: all</code> 方便长按全选；下面两列按钮是「复制网址」和 <code>&lt;a target='_blank' rel='noopener'&gt;打开官网 ↗&lt;/a&gt;</code>）。复制走 <code>copyText()</code>：优先 <code>navigator.clipboard.writeText</code>，失败或非 HTTPS 安全上下文（局域网 http 打开面板时 clipboard 常常不可用）自动回退到隐藏 <code>&lt;textarea&gt;</code> + <code>document.execCommand('copy')</code>，并用 toast 报告结果。")
                    + P("<strong>忽略本次更新（本地内置逻辑，与发布动作完全无关）</strong>：后端 <code>updatecheck.py</code> 新增四个纯函数：<code>prefs_path()</code>（默认 <code>~/.kriboard/update_prefs.json</code>，可用环境变量 <code>KRIBOARD_UPDATE_PREFS</code> 覆盖以便测试隔离）、<code>load_ignored()</code>、<code>save_ignored(tag)</code>（写 <code>.tmp</code> 后 <code>os.replace</code> 原子替换，容忍文件损坏返回空串）、<code>apply_ignore(info, ignored=None)</code>。其中 <code>apply_ignore</code> 的设计要点是<strong>保留 <code>hasUpdate</code> 原始事实</strong>（最新 Release 确实比当前插件新就是 true），另外附上 <code>ignored</code>（被忽略的纯版本号）与 <code>muted</code>（<code>hasUpdate and ignored and latest.lower()==ignored.lower()</code>）。因此用户忽略 v1 后重开不弹；等 v2 发布时 <code>latest=v2 ≠ ignored=v1</code>，<code>muted</code> 自动变回 false 再次提醒，v2 同样可再忽略。")
                    + P("<strong>前端 localStorage → 服务端持久化的双保险桥接</strong>：后端重启后，<code>_update_loop</code>、<code>_greet</code> 与 <code>update_snapshot()</code> 都过一遍 <code>apply_ignore</code>，推给前端的 <code>update</code> 消息里带 <code>ignored</code> 字段；前端收到含 <code>'ignored' in msg</code> 的消息即切 <code>updServerIgnore = true</code> 以服务端为权威。<strong>在后端尚未重启时</strong>（面板早已收到热刷新），前端先写本机 <code>localStorage['kriboard.updIgnore.v1']</code>，同时异步 <code>link.cmd('update.ignore', {tag, clear})</code>——旧后端不认识该 op 会 reject，前端 <code>.catch</code> 静默保留本地忽略照样生效；新后端写盘成功且返回带 <code>latest</code> 与 <code>ignored</code> 的完整 <code>info</code> 时才切到服务端权威（防止后端还没查过更新时返回的 pending 快照把当前更新卡片信息冲掉）。两处 UI 都有入口：提醒卡底部 <code>#updIgnore</code> 与设置「版本与更新」里的「忽略本次更新 / 取消忽略」按钮，取消忽略会把 <code>updAutoShown</code> 清回空串让同一版本也能再提醒。")
                    + H4("官网网址区（设置最底部「官网」，0.1.0 新）与「忽略本次更新」机制")
                    + P("<strong>官网网址</strong>：紧跟在「版本与更新」区块之后，固定加一块 <code>官网</code> 分组（<code>.siteurlbox</code> + <code>.siteurltxt</code> 显示 <code>https://zmkk-rwithb.github.io/Kriboard/</code>，带 <code>user-select: all</code> 方便长按全选；下面两列按钮是「复制网址」和 <code>&lt;a target='_blank' rel='noopener'&gt;打开官网 ↗&lt;/a&gt;</code>）。复制走 <code>copyText()</code>：优先 <code>navigator.clipboard.writeText</code>，失败或非 HTTPS 安全上下文（局域网 http 打开面板时 clipboard 常常不可用）自动回退到隐藏 <code>&lt;textarea&gt;</code> + <code>document.execCommand('copy')</code>，并用 toast 报告结果。")
                    + P("<strong>忽略本次更新（本地内置逻辑，与发布动作完全无关）</strong>：后端 <code>updatecheck.py</code> 新增四个纯函数：<code>prefs_path()</code>（默认 <code>~/.kriboard/update_prefs.json</code>，可用环境变量 <code>KRIBOARD_UPDATE_PREFS</code> 覆盖以便测试隔离）、<code>load_ignored()</code>、<code>save_ignored(tag)</code>（写 <code>.tmp</code> 后 <code>os.replace</code> 原子替换，容忍文件损坏返回空串）、<code>apply_ignore(info, ignored=None)</code>。其中 <code>apply_ignore</code> 的设计要点是<strong>保留 <code>hasUpdate</code> 原始事实</strong>（最新 Release 确实比当前插件新就是 true），另外附上 <code>ignored</code>（被忽略的纯版本号）与 <code>muted</code>（<code>hasUpdate and ignored and latest.lower()==ignored.lower()</code>）。因此用户忽略 v1 后重开不弹；等 v2 发布时 <code>latest=v2 ≠ ignored=v1</code>，<code>muted</code> 自动变回 false 再次提醒，v2 同样可再忽略。")
                    + P("<strong>前端 localStorage → 服务端持久化的双保险桥接</strong>：后端重启后，<code>_update_loop</code>、<code>_greet</code> 与 <code>update_snapshot()</code> 都过一遍 <code>apply_ignore</code>，推给前端的 <code>update</code> 消息里带 <code>ignored</code> 字段；前端收到含 <code>'ignored' in msg</code> 的消息即切 <code>updServerIgnore = true</code> 以服务端为权威。<strong>在后端尚未重启时</strong>（面板早已收到热刷新），前端先写本机 <code>localStorage['kriboard.updIgnore.v1']</code>，同时异步 <code>link.cmd('update.ignore', {tag, clear})</code>——旧后端不认识该 op 会 reject，前端 <code>.catch</code> 静默保留本地忽略照样生效；新后端写盘成功且返回带 <code>latest</code> 与 <code>ignored</code> 的完整 <code>info</code> 时才切到服务端权威（防止后端还没查过更新时返回的 pending 快照把当前更新卡片信息冲掉）。两处 UI 都有入口：提醒卡底部 <code>#updIgnore</code> 与设置「版本与更新」里的「忽略本次更新 / 取消忽略」按钮，取消忽略会把 <code>updAutoShown</code> 清回空串让同一版本也能再提醒。")
                    + H4("官网网址区（设置最底部「官网」，0.1.0 新）与「忽略本次更新」机制")
                    + P("<strong>官网网址</strong>：紧跟在「版本与更新」区块之后，固定加一块 <code>官网</code> 分组（<code>.siteurlbox</code> + <code>.siteurltxt</code> 显示 <code>https://zmkk-rwithb.github.io/Kriboard/</code>，带 <code>user-select: all</code> 方便长按全选；下面两列按钮是「复制网址」和 <code>&lt;a target='_blank' rel='noopener'&gt;打开官网 ↗&lt;/a&gt;</code>）。复制走 <code>copyText()</code>：优先 <code>navigator.clipboard.writeText</code>，失败或非 HTTPS 安全上下文（局域网 http 打开面板时 clipboard 常常不可用）自动回退到隐藏 <code>&lt;textarea&gt;</code> + <code>document.execCommand('copy')</code>，并用 toast 报告结果。")
                    + P("<strong>忽略本次更新（本地内置逻辑，与发布动作完全无关）</strong>：后端 <code>updatecheck.py</code> 新增四个纯函数：<code>prefs_path()</code>（默认 <code>~/.kriboard/update_prefs.json</code>，可用环境变量 <code>KRIBOARD_UPDATE_PREFS</code> 覆盖以便测试隔离）、<code>load_ignored()</code>、<code>save_ignored(tag)</code>（写 <code>.tmp</code> 后 <code>os.replace</code> 原子替换，容忍文件损坏返回空串）、<code>apply_ignore(info, ignored=None)</code>。其中 <code>apply_ignore</code> 的设计要点是<strong>保留 <code>hasUpdate</code> 原始事实</strong>（最新 Release 确实比当前插件新就是 true），另外附上 <code>ignored</code>（被忽略的纯版本号）与 <code>muted</code>（<code>hasUpdate and ignored and latest.lower()==ignored.lower()</code>）。因此用户忽略 v1 后重开不弹；等 v2 发布时 <code>latest=v2 ≠ ignored=v1</code>，<code>muted</code> 自动变回 false 再次提醒，v2 同样可再忽略。")
                    + P("<strong>前端 localStorage → 服务端持久化的双保险桥接</strong>：后端重启后，<code>_update_loop</code>、<code>_greet</code> 与 <code>update_snapshot()</code> 都过一遍 <code>apply_ignore</code>，推给前端的 <code>update</code> 消息里带 <code>ignored</code> 字段；前端收到含 <code>'ignored' in msg</code> 的消息即切 <code>updServerIgnore = true</code> 以服务端为权威。<strong>在后端尚未重启时</strong>（面板早已收到热刷新），前端先写本机 <code>localStorage['kriboard.updIgnore.v1']</code>，同时异步 <code>link.cmd('update.ignore', {tag, clear})</code>——旧后端不认识该 op 会 reject，前端 <code>.catch</code> 静默保留本地忽略照样生效；新后端写盘成功且返回带 <code>latest</code> 与 <code>ignored</code> 的完整 <code>info</code> 时才切到服务端权威（防止后端还没查过更新时返回的 pending 快照把当前更新卡片信息冲掉）。两处 UI 都有入口：提醒卡底部 <code>#updIgnore</code> 与设置「版本与更新」里的「忽略本次更新 / 取消忽略」按钮，取消忽略会把 <code>updAutoShown</code> 清回空串让同一版本也能再提醒。")
                    + H4("第 13 区更新状态四态机与 updatecheck.py 后台检查细节")
                    + CODE("""// 设置页第 13 区更新状态判断顺序（伪代码）
if (!updInfo || updInfo 状态为 'pending') {
    显示「正在检查更新…」
} else if (!updInfo.ok) {
    // 三路请求都没查到（断外网 / GitHub 被墙超时）
    显示「这次没查到更新信息（网络不通）。稍后再点「检查更新」，不影响面板使用。」
} else if (updInfo.hasUpdate) {
    ignNow = isUpdIgnored(updInfo)   // 当前版本号 === 被忽略的版本号
    显示更新卡：性质标签 + 'v' + 最新版本号 + (ignNow ? '（已忽略）' : '') + 精简摘要
              + (ignNow ? 已忽略说明文案 : '当前插件 X 不是最新…一起升级')
              + 两列按钮：「查看更新提醒」(showUpd(true))、「忽略本次更新」/「取消忽略」(setUpdIgnored)
} else {  // updInfo.ok && !updInfo.hasUpdate
    显示「已是最新版本 vX」+ 手动「检查更新」按钮
}""")
                    + UL([
                        "<strong>忽略本次更新的自动提醒判定</strong>：<code>link.on('update')</code> 里只有 <code>msg.ok &amp;&amp; msg.hasUpdate &amp;&amp; !isUpdIgnored(msg) &amp;&amp; updAutoShown !== msg.latest</code> 才自动弹卡（<code>showUpd(false)</code>）；<code>isUpdIgnored(msg)</code> 时如果卡正开着且不是手动点开的（<code>!updManualView</code>）还会顺手收起。手动点「查看更新提醒」<code>showUpd(true)</code> 不受忽略限制，随时能回看详情，卡标题会显示「新版本提醒（已忽略自动提醒）」，底部按钮变成「取消忽略」。",
                        "<strong>忽略本次更新的自动提醒判定</strong>：<code>link.on('update')</code> 里只有 <code>msg.ok &amp;&amp; msg.hasUpdate &amp;&amp; !isUpdIgnored(msg) &amp;&amp; updAutoShown !== msg.latest</code> 才自动弹卡（<code>showUpd(false)</code>）；<code>isUpdIgnored(msg)</code> 时如果卡正开着且不是手动点开的（<code>!updManualView</code>）还会顺手收起。手动点「查看更新提醒」<code>showUpd(true)</code> 不受忽略限制，随时能回看详情，卡标题会显示「新版本提醒（已忽略自动提醒）」，底部按钮变成「取消忽略」。",
                        "<strong>忽略本次更新的自动提醒判定</strong>：<code>link.on('update')</code> 里只有 <code>msg.ok &amp;&amp; msg.hasUpdate &amp;&amp; !isUpdIgnored(msg) &amp;&amp; updAutoShown !== msg.latest</code> 才自动弹卡（<code>showUpd(false)</code>）；<code>isUpdIgnored(msg)</code> 时如果卡正开着且不是手动点开的（<code>!updManualView</code>）还会顺手收起。手动点「查看更新提醒」<code>showUpd(true)</code> 不受忽略限制，随时能回看详情，卡标题会显示「新版本提醒（已忽略自动提醒）」，底部按钮变成「取消忽略」。",
                        "<strong>后台线程与频率</strong>：<code>updatecheck.py</code> 在独立后台守护线程里每 <strong>30 分钟</strong>自动查一次 GitHub 最新 Release（不阻塞 Krita 主线程，网络超时抛异常只记状态绝不崩插件）。",
                        "<strong>三路网络兜底顺序</strong>：① <strong>GitHub API 经 gh-proxy 加速镜像</strong>（照顾国内访问 api.github.com 慢/超时）；② <strong>GitHub 官方 API 直连</strong>；③ <strong>Releases Atom 订阅源（<code>releases.atom</code>）解析兜底</strong>（GitHub 网页域名的 atom feed 有时在 API 被限流 403 时仍然能拿到）。三条路都失败才置 <code>ok:false</code>。",
                        "<strong>彻底关闭更新检查</strong>：启动 Krita 前设环境变量 <strong><code>KRIBOARD_UPDATE=0</code></strong>，后台检查线程完全不启动、不外发任何请求（隐私敏感或完全离线环境用）。",
                        "<strong>Release 正文前两行固定约定（维护者发版必守）</strong>：<code>updatecheck.py</code> 用正则解析 Release 描述正文开头两行：<code>更新性质：…</code> 和 <code>精简公告：…</code>（详见 <a href=\"#d-maint-update\">维护与发布约定一章</a>）。",
                    ])
                ),
            },
        ],
    }
    ch9 = {
        "id": "d-testing",
        "title": "测试、调试与无头浏览器自动化实战",
        "kw": ["测试", "Mock", "check_plugin.py", "smoke.py", "CDP", "cdp_lib.mjs", "pathToFileURL", "无头 Chrome", "文档验收"],
        "intro": P(
            "Kriboard 横跨 Python 插件、Qt 控件树、WebSocket 协议和移动 WebView 手势四层。一旦代码出 bug，最忌讳的就是「打开真机 Krita，拿用户正在画的画布乱点一通试试」——"
            "那样轻则把用户的笔刷改乱、图层合并撤不回来，重则把没保存的画弄崩。"
            "这一章教你怎么把测试分层：<strong>能在纯 Python 桩里测的绝不碰真 Krita，能在独立无头 Chrome 里测静态页/离线页面的绝不连真机 8765</strong>。"
        ),
        "subs": [
            {
                "id": "d-test-offline",
                "title": "离线测试三件套：Mock devserver、Qt 桩冒烟 check_plugin 与布局冻结",
                "kw": ["devserver.py", "MockBackend", "check_plugin.py", "install_stubs", "InlinePump", "smoke.py 危险", "freeze_layout.py"],
                "body": (
                    CO("danger", "头号红线警告：严禁对正在使用的真机 Krita 运行 python tools/smoke.py！",
                       P("<code>tools/smoke.py</code> 是项目早期写的一个<strong>直连真机后端（127.0.0.1:8765）做冒烟测试</strong>的脚本——它会在真实的 Krita 文档上执行修改笔刷参数、创建图层、删除图层、改属性等真实写操作！"
                         "它不是「跑完自动清理的假测试」，跑在真机上会直接弄脏甚至破坏用户当前打开的画。")
                       + P("同样禁止的行为还有：在脚本里 kill / taskkill / 重启用户的 Krita 进程；用 CDP 连真机面板乱点工具参数或画布；向真机 WS 发送会改文档的 <code>layer.*</code>、<code>param.set</code> 写入命令或会劫持鼠标的光标吸色 <code>action.trigger</code>。"
                           "离线测试完全可以替代它们，而且跑得更快、结果可重复。"))
                    + H4("1. 前端纯界面/布局开发：MockBackend + tools/devserver.py")
                    + P("当你只想调模块在网格里长什么样、编辑态选中制和托盘拖放手感、设置面板布局，根本不需要 Krita 参与——直接跑 Mock 开发服务器 <code>python tools/devserver.py</code>。")
                    + UL([
                        "后端用的是 <code>backends.py</code> 里的 <code>MockBackend</code>：内置假文档（例如默认测试画布信息）、假图层树（<code>check.kra</code> 假图层）、假笔刷参数和假前景色，全部在内存里模拟增删改，不碰任何真 Krita 进程。",
                        "Mock 模式下 <code>/layout</code> 读写的是独立的 <strong><code>layout-dev.json</code></strong>，跟你真机的 <code>~/.kriboard/layout.json</code> 完全分开——怎么摆布局都不会污染正式配置。",
                        "直接用电脑上的 Chrome/Edge 打开 <code>http://127.0.0.1:&lt;端口&gt;/app.html</code>（或外面再套外壳 <code>/index.html</code>），配合 Chrome DevTools 的手机触屏模拟模式就能调四态布局、CSS 主题和模块尺寸。",
                        "<strong>Mock 测不了的东西</strong>：MockBackend 的 <code>action_trigger</code> 是空函数（不会真弹吸管或执行 Krita 动作），也没有真 Qt 控件（toolkit 右栏选项要靠假 snapshot 数据喂）。要测「前端有没有发对消息」，在测试里 hook <code>ctx.link.send</code> 把发出的 <code>{op, args}</code> 记录到数组里断言，比看界面猜可靠得多。",
                    ])
                    + H4("2. 后端 Python 逻辑离线冒烟：tools/check_plugin.py（Qt 桩 13 步）")
                    + P("<code>tools/check_plugin.py</code> 是验证后端代码改完有没有写坏 Python 语法的「最低成本安全网」。它不需要 Krita 运行，在普通 CPython 解释器里跑完 <strong>13 步</strong>全链路（当前实测全 PASS）：")
                    + OL([
                        "调用 <code>install_stubs()</code> 伪造 <code>PyQt5</code> 模块树（信号类有 <code>connect</code> / <code>emit</code>，<code>QTimer.singleShot</code>、<code>QColor</code>、<code>QBuffer</code> 等桩类），再调 <code>install_krita()</code> 伪造 <code>krita</code> 模块（<code>Krita.instance()</code>、<code>Extension</code>、<code>ManagedColor</code>、假图层节点与假 View）——把它们塞进 <code>sys.modules</code>；",
                        "用 <strong><code>free_port()</code> 现场挑一个系统空闲随机端口</strong>赋给环境变量 <code>KRIBOARD_PORT</code>（不是死端口，更绝不会是 8765——源码第 580 行就是 <code>os.environ['KRIBOARD_PORT'] = str(free_port())</code>）；",
                        "导入插件包 <code>import kriboard</code>（断言 <code>kriboard.AVAILABLE</code>），调 <code>ext.setup()</code>，启动桥服务 <code>ext.bridge.start()</code>；",
                        "因为离线环境没有真 Qt 事件循环来抽干主线程泵，测试把泵换成同步直调桩 <strong><code>InlinePump</code></strong>（它的 <code>submit(self, fn, wait=False, timeout=0.5)</code> 直接 <code>return fn()</code> 当场同步执行）。"
                        "<strong>注意源码第 611-614 行的一个关键动作</strong>：换掉泵之后必须执行 <code>ext.bridge._ops = ext.bridge._build_ops()</code> <strong>重建指令表</strong>——因为 <code>_ops</code> 字典里的 lambda 闭包在最初构建时捕获的是旧 pump 变量，不换 <code>_ops</code> 的话闭包还拿着旧泵，测试就卡住不返回了。",
                        "然后像真实客户端一样跑完 13 步：① 导入插件包；② 调 <code>setup()</code>；③ 启动服务；④ HTTP GET 首页返回 200 含 kriboard；⑤ WebSocket 握手与指令（返回参数元数据）；⑥ 读状态快照；⑦ 改笔刷大小；⑧ 读图层树；⑨ 改图层属性；⑩ 改前景色（还核对原生写次数统计）；⑪ <code>param.set</code> 6 个纯参数（含 <code>canvas.zoom</code> 画面大小的写入读回、超量程夹取后读回真实值）外加 <code>pal.get</code> 与 <code>update.ignore</code> 写读往返断言（测试用独立临时 <code>KRIBOARD_UPDATE_PREFS</code>，不碰真实用户目录）；⑫ 专注模式开关；⑬ 手动关闭服务。",
                    ])
                    + P("<strong>怎么把隔离做得更干净（强烈建议照做）</strong>：在命令行或外层包装脚本里跑 <code>check_plugin.py</code> 时，临时把环境变量 <code>HOME</code>、<code>USERPROFILE</code>、<code>APPDATA</code> 指向一个新建的临时目录（跑完可删），"
                        "这样即使测试里的 Mock/桩代码试图写 <code>~/.kriboard/</code> 或 Krita 配置文件，写进的也是临时目录，绝对碰不到你真实用户目录下的配置和 <code>layout.json</code>。跑离线回归脚本时统一用 <code>python -X utf8</code>（Windows 防 GBK 中文乱码）。")
                    + H4("3. 布局冻结工具 tools/freeze_layout.py 与手动纯只读探查")
                    + P("<code>tools/freeze_layout.py</code> 在 #75 被重写成支持<strong>四态</strong>：把你在真机上精心摆好的手机竖屏/横屏、平板横屏/竖屏四套布局冻结导出为带 <code>\"v\": 4</code> 格式标识的布局文件/内置常量，方便作为新的默认布局表或推荐预设入库。")
                    + P("另外，如果你只是想确认线上插件现在广播的状态字段对不对（像排查工具选项串页时确认后端到底推了几行），可以写<strong>纯只读</strong>的 WS 客户端（标准库 socket 完成 RFC 6455 握手即可）：只接收服务端主动推的 <code>welcome</code> / <code>state</code> 广播帧，或者只发 <code>{'op':'state.get','id':'ro1','args':{}}</code> 收对应 <code>ack.ret</code>。"
                        "<code>state.get</code> 在后端只是调 <code>b.snapshot()</code> 读状态返回字典，<strong>不改画布、不改笔刷、不改图层、不发动作</strong>——只要严格保证脚本里不出现 <code>param.set</code>、<code>action.trigger</code> 等写 op，就是零副作用的安全观察窗。")
                ),
            },
            {
                "id": "d-test-cdp",
                "title": "无头 Chrome CDP 自动化实战：cdp_lib.mjs 用法与避坑",
                "kw": ["CDP", "cdp_lib.mjs", "launch", "ev", "shot", "CDP_PORT", "9387", "pathToFileURL", "dispatchTouchEvent", "DOMMatrix"],
                "body": (
                    P("很多前端和交互 bug（比如 #78 滑不动、#145 DOM 孤儿残留、文档站搜索框浮层）用 Node 跑纯字符串断言根本测不出来——必须在真实的 Chromium 渲染引擎里把 DOM 画出来、跑事件循环、派发给真实点击和滚动。"
                      "仓库里已经备好了一个轻量 CDP（Chrome DevTools Protocol）辅助库 <code>tools/cdp_lib.mjs</code>：不依赖 Playwright/Puppeteer（不用 npm install 下几百 MB 浏览器），直接用 Node 原生 WebSocket 连本机 Chrome 的远程调试端口。")
                    + H4("1. 环境与启动参数（先对一遍能省半小时报错）")
                    + T(["检查项", "本机当前实测 / 库内默认值", "使用建议"], [
                        ["Chrome 可执行文件", "<code>tools/cdp_lib.mjs:6</code> 写死常量 <code>C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe</code>（本机已确认存在）", "如果换电脑路径不同，先在 PowerShell 用 <code>Test-Path</code> 检查；不在的话查 <code>C:\\Program Files (x86)\\...</code> 或 <code>$env:LOCALAPPDATA\\Google\\Chrome\\Application\\chrome.exe</code>，改库里的 <code>CHROME</code> 常量即可"],
                        ["Node 版本", "本机为 <strong>v22.x</strong>（v22 直接自带全局 <code>fetch</code> 和全局 <code>WebSocket</code>）", "Node 22+ 直接 <code>node script.mjs</code>；如果是 Node 20 或更早报 <code>WebSocket is not defined</code>，加参数运行：<code>node --experimental-websocket script.mjs</code>"],
                        ["CDP 调试端口", "库内默认 <code>Number(process.env.CDP_PORT || 9361)</code>（<strong>默认端口是 9361</strong>）", "同时跑多个测试或怕本机 9361 被占时，PowerShell 里先执行 <code>$env:CDP_PORT = '9387'</code>（文档/工具箱测试可用 9387、9388 等独立端口），<strong>绝对不要用 8765</strong>"],
                        ["启动参数与临时 profile", "库内 <code>launch()</code> 自动创建临时目录 <code>mkdtempSync(path.join(tmpdir(), 'kb_prof_'))</code> 作为 <code>--user-data-dir</code>，并传 <code>--headless=new</code>、<code>--no-first-run</code>、<code>--no-default-browser-check</code>、<code>--hide-scrollbars</code>，固定调用 <code>Runtime.enable</code> 和 <code>Page.enable</code>，并设视口尺寸", "每次 <code>launch</code> 都是<strong>全新干净 localStorage</strong> 的独立浏览器实例，测试之间互不污染。跑完调 <code>close()</code> 只杀这次启动的 Chrome 进程，临时 profile 文件夹 <code>kb_prof_*</code> 留在 %TEMP%，脚本最后可自行 <code>fs.rmSync</code> 清理自己产生的目录"],
                    ])
                    + H4("2. tools/cdp_lib.mjs 全部导出函数清单与语义")
                    + T(["导出名", "函数签名 / 类型", "功能与返回值（读源码核准）"], [
                        ["<code>launch</code>", "<code>launch(width=1440, height=900, url='about:blank')</code>", "启动无头 Chrome、连上第一个 type 为 <code>'page'</code> 标签页的 WebSocket、开启 Runtime 与 Page 域并设置设备视口，最后若 url 非 about:blank 执行 <code>Page.navigate</code>。最多轮询 60 次（每次 250ms）等调试端口就绪"],
                        ["<code>send</code>", "<code>send(method, params={})</code>", "底层发送任意 CDP 命令（自增消息 id 配对 Promise，收到响应 resolve <code>m.result</code>、错误 reject）。例如 <code>send('Emulation.setDeviceMetricsOverride', {...})</code>、<code>send('Input.dispatchKeyEvent', {...})</code>"],
                        ["<code>ev</code>", "<code>ev(expr)</code>", "最常用的求值函数：执行 <code>Runtime.evaluate</code>（<code>returnByValue: true, awaitPromise: true</code>）——<strong>支持直接传 async 异步表达式并 await 到结果</strong>。若页面抛 JS 异常（<code>exceptionDetails</code> 存在）会直接 throw 带错误描述的异常；正常返回 JS 值的结构化拷贝"],
                        ["<code>shot</code>", "<code>shot(name)</code>", "调用 <code>Page.captureScreenshot</code>（png 格式）把截图存到 <code>%TEMP%\\&lt;name&gt;</code>（库里导出常量 <code>OUT = tmpdir()</code>），返回保存后的完整文件路径"],
                        ["<code>mouse</code>", "<code>mouse(type, x, y, buttons=1)</code>", "发 <code>Input.dispatchMouseEvent</code>（type 如 <code>mouseMoved</code> / <code>mousePressed</code> / <code>mouseReleased</code>）"],
                        ["<code>clickAt</code>", "<code>clickAt(x, y)</code>", "在屏幕坐标 (x, y) 依次执行 mouseMoved(buttons=0) → mousePressed(buttons=1) → mouseReleased(buttons=0)，随后 sleep 120ms 等事件处理完"],
                        ["<code>drag</code>", "<code>drag(x1, y1, x2, y2, steps=12, holdMs=0)</code>", "模拟拖动：移动到起点按下，可选按住 holdMs 毫秒，然后分 steps 步移动（每步间隔 sleep 16ms），最后松开并 sleep 200ms"],
                        ["<code>center</code>", "<code>center(sel)</code>", "传 CSS 选择器字符串，返回该元素 <code>getBoundingClientRect()</code> 的中心点 <code>[x, y]</code>——和 <code>clickAt</code>/<code>drag</code> 配合最好使"],
                        ["<code>close</code>", "<code>close()</code>", "关闭 CDP 测试 Chrome（杀掉 <code>launch</code> 启动的那个 chrome 子进程句柄），<strong>绝不影响用户自己桌面开着的 Chrome 或 Krita</strong>"],
                        ["<code>errors</code>", "导出的数组（<code>export const errors = []</code>）", "自动收集整个测试期间页面运行异常：监听 <code>Runtime.exceptionThrown</code> 推入 <code>'EXC: ...'</code>，监听 <code>Runtime.consoleAPICalled</code> 里 <code>type==='error'</code> 推入 <code>'CONSOLE: ...'</code>。测试结束断言 <code>errors.length === 0</code> 来抓隐藏 JS 报错"],
                        ["<code>sleep</code> / <code>OUT</code>", "<code>sleep(ms)</code>（Promise 延时）、<code>OUT</code>（系统临时目录字符串）", "测试里等动画/节流/重连时常用 <code>await sleep(400)</code>"],
                    ])
                    + H4("3. 中文路径与 import 铁律（Windows 特有坑，务必照抄写法）")
                    + P("本项目路径是 <code>D:\\agent工作区\\kriboard</code>——带中文！在 Windows 的 Node ESM 里，直接写裸路径字符串 <code>import 'D:\\agent工作区\\...'</code> 或者在 <code>file://</code> URL 里手拼未编码中文，极容易报 <code>ERR_UNSUPPORTED_ESM_URL_SCHEME</code>、协议错误或编码不匹配。")
                    + CODE("""import { pathToFileURL } from 'node:url';
import path from 'node:path';

// ① import 中文目录下的 .mjs 工具库：必须用 pathToFileURL(...).href 动态 import
const cdpUrl = pathToFileURL('D:\\\\agent工作区\\\\kriboard\\\\tools\\\\cdp_lib.mjs').href;
const { launch, ev, shot, close, errors } = await import(cdpUrl);

// ② 打开本地中文目录下的 HTML 文件：同样用 pathToFileURL 生成编码正确的 file:/// URL
const docsDir = 'D:\\\\agent工作区\\\\kriboard\\\\docs';
const pageUrl = name => pathToFileURL(path.join(docsDir, name)).href;
await launch(1440, 900, pageUrl('manual.html'));""")
                    + P("测试脚本放在 <code>%TEMP%</code> 目录里（项目规则：别把一次性测试脚本扔仓库根目录）时，用上面的绝对路径转 URL 再 import 就能找到库。所有 Python 读写也走 <code>-X utf8</code>。")
                    + H4("4. 测「Krita 面板 Web 页」与「文档静态页」的区别与专属坑（知识储备）")
                    + UL([
                        "<strong>本项目文档验收只测 <code>docs/</code> 静态说明页</strong>：它们不连 Krita、不发 WebSocket，直接 <code>file://</code> 或本地临时 HTTP 端口（例如 8912/8913，绝不占 8765）打开就能测，对真机零影响。",
                        "<strong>如果以后你要写脚本测 Krita 面板页面本身（非文档页）</strong>，记住这几条前人经验：① 干净 profile 首进会卡在 <code>#modeGate</code> 选方向门，需预写 <code>kriboard.device.v2</code> 或模拟点完两步；"
                        "② <code>board.layout</code> 要等 <code>welcome</code> 把 <code>KB.REGISTRY</code> 下发后才初始化，测试必须轮询等待；③ 测拖拽改布局时要<strong>拦截 <code>fetch('layout')</code>（或 POST /layout）并覆写 <code>KB.board.save</code>/<code>_pushRemote</code></strong>，防止测试拖动把硬盘 <code>~/.kriboard/layout.json</code> 改掉；"
                        "④ 面板在 iframe 被外壳旋转时，屏幕点击坐标要过 CSS 旋转矩阵换算；⑤ 测触摸手势优先用 <code>Input.dispatchTouchEvent</code>（<code>touchStart</code>/<code>touchMove</code>/<code>touchEnd</code>，<code>touchPoints</code> 带 x/y/radiusX/radiusY）而不是鼠标事件，更接近真实 WebView 触摸序列。",
                        "<strong>清理测试进程的安全做法</strong>：永远只调库的 <code>close()</code> 关它自己拉起的 Chrome 句柄；如果测试异常中断残留在后台，只杀命令行参数里包含你这次专属的 <code>--user-data-dir=...kb_prof_</code> 的进程，<strong>绝不用通配符杀光所有 chrome.exe 或 krita.exe</strong>。",
                    ])
                    + P("顺带分享一个 2026-12-24 实操中遇到的 Windows 环境小坑：某些 PowerShell 会话里敲 <code>python</code> 命中的是 <code>%LOCALAPPDATA%\\Microsoft\\WindowsApps\\python.exe</code>（微软商店占位符，执行返回退出码 9009 什么都不干），"
                        "如果碰到 9009，先用 <code>py -3</code>（Python Launcher）或直接调用真实解释器全路径（如 <code>C:\\Users\\&lt;你&gt;\\AppData\\Local\\Programs\\Python\\Python313\\python.exe</code>）运行脚本，不要误以为是脚本本身坏了。")
                ),
            },
            {
                "id": "d-test-docs",
                "title": "说明文档专用自动化验收清单（交付前逐项实测）",
                "kw": ["文档验收", "DOC_INDEX", "检索隔离", "u-", "d-", "目录树", "主题切换", "移动端抽屉", "截图"],
                "body": (
                    P("说明文档是给别人「查着用」的，生成出来 HTML 能打开、标签闭合不算完——搜索能不能搜到、两套索引会不会串、目录树能不能折叠跳转、手机上目录抽屉打不打得开、深色模式丑不丑，都必须用真实浏览器验。"
                      "下面这张清单是说明文档每次大改后必跑的验收基线，本次交付已按这份清单逐项实测通过。")
                    + T(["验收维度", "具体断言点", "预期通过标准"], [
                        ["双册节点与索引完全隔离", "解析两页内联的 <code>window.DOC_INDEX</code>，检查所有条目 <code>id</code> 前缀；检查 DOM 里所有 <code>&lt;section id=\"...\"&gt;</code> 的前缀与两册 id 交集", "<code>manual.html</code> 索引 ≥50 条且全部 <code>u-</code> 开头、section 全 <code>u-</code>；<code>developer.html</code> 索引 ≥60 条且全部 <code>d-</code> 开头、section 全 <code>d-</code>；两册 id 集合交集为空集"],
                        ["用户版全文检索工作", "桌面 1440×900 打开 <code>manual.html</code>，顶栏 <code>.top-search</code> 输入「五合一」并派发 <code>input</code> 事件，等防抖后读 <code>.search-results</code>", "搜索浮层展开并出现包含「五合一」的结果项；输入开发者专有符号（如 <code>Qt.UserRole</code>）不会从别的册子借来内容（只检索自身 80 条 <code>u-</code> 索引）"],
                        ["开发者版全文检索工作", "打开 <code>developer.html</code>，搜 <code>mergeDown</code> 或 <code>KisColorPatchesTableView</code>", "浮层出现相关小节结果（如合并/历史色小节）且带高亮 <code>&lt;mark&gt;</code>；<code>window.DOC_INDEX</code> 里不含任何 <code>u-</code> id"],
                        ["检索交互与键盘可达性", "方向键上下切换选中结果、Enter 跳转到目标小节、Esc 关闭浮层/清空、无结果时显示热词按钮（<code>window.DOC_HOT</code>）；<code>Ctrl/Cmd+K</code> 或 <code>/</code> 唤起搜索", "全部符合 <code>scripts.py</code> 约定行为；跳转后页面滚动到目标位置（<code>__kbJump</code> 定位在顶栏下方约 76px 处并触发 <code>.flash-target</code> 闪高亮）"],
                        ["目录树折叠/展开与 scrollspy", "点击 <code>#treeExpandAll</code>、<code>#treeCollapseAll</code>，点击带 <code>.tcaret</code> 小三角的父级目录行", "收起全部后二级子目录收起（<code>.collapsed</code>），展开全部后全部展开；点击目录链接跳转对应 <code>#id</code> 并自动展开其祖先目录、<code>.active</code> 高亮正确"],
                        ["深浅色主题切换与持久化", "点击 <code>#themeBtn</code> 记录切换前后 <code>document.documentElement.getAttribute('data-theme')</code> 与 <code>localStorage['kriboard.docs.theme']</code>", "切换前后主题属性确实改变，localStorage 记忆键写入新主题，再切一次能切回"],
                        ["顶栏互切与站内外链（file:// 实测）", "在 <code>file://</code> 协议下真实点击/导航顶栏互切链接（<code>manual.html ↔ developer.html</code>），检查顶栏 <code>.aud-switch a.on</code> 高亮与 <code>index.html</code>、<code>changelog.html</code> 链接", "<code>file://</code> 下同目录 <code>href=\"developer.html\"</code> 能直接打开本地开发者文档，且高亮胶囊切到对应页；两页都有去首页和更新记录的链接；无任何外部字体 CDN 依赖（样式字体全部系统本地回退）"],
                        ["手机竖屏 390×844 响应式抽屉", "用 <code>Emulation.setDeviceMetricsOverride</code>（width 390, height 844, deviceScaleFactor 2, mobile true）测 <code>manual.html</code> 和 <code>developer.html</code>", "<code>#menuBtn</code> 可见可点，点击后 <code>body</code> 加上 <code>nav-open</code> 目录抽屉滑出；点击遮罩 <code>#scrim</code> 后移除 <code>nav-open</code> 抽屉收起；正文无横向溢出"],
                        ["旧页与官网联动", "打开 <code>index.html</code> 与 <code>changelog.html</code>、<code>harmony.html</code>、<code>ios.html</code>", "<code>index.html</code> 保留 <code>id=\"updates\"</code> 锚点，含指向 <code>manual.html</code> 和 <code>developer.html</code> 的入口，正式版下载链接仍在，桌面与手机宽度排版无挤压；<code>changelog.html</code> 顶部有 0.1.0 已发布卡并链接两套文档"],
                        ["零 JS 运行异常与亲眼审图", "汇总 CDP 库收集的 <code>errors</code> 数组；并用 Read 工具查看保存的几张截图（桌面用户版、开发者版搜索结果、手机抽屉/正文、官网首页）", "<code>errors.length === 0</code>；<strong>必须肉眼看过截图</strong>确认没有文字重叠、按钮挤爆、表格撑破卡片、遮罩错位或配色难看的地方（只看 DOM 断言过不看截图不算完）"],
                    ])
                ),
            },
        ],
    }

    ch10 = {
        "id": "d-maintain",
        "title": "版本、更新检查、发布约定与长期文档维护",
        "kw": ["版本号", "PLUGIN_VERSION", "VER", "versionCode", "updatecheck.py", "Release 约定", "DOC_RULES", "check_docs.py", "Unlicense"],
        "intro": P(
            "代码写完只是上半场，「不让用户装错版本、不让文档随着功能迭代慢慢变成谎言」是下半场。Kriboard 的版本号散在 Python、HTML、Android Manifest 三个地方，"
            "更新提醒靠一套特定的 Release 正文约定驱动，文档则有用户亲自立下的长期硬规矩。这一章把维护者（包括未来的你自己和接手的 AI）要守的规则一次写全。"
        ),
        "subs": [
            {
                "id": "d-maint-versions",
                "title": "版本号精确位置、构建号升号方法与 0.1.0 已发布现状",
                "kw": ["PLUGIN_VERSION", "20261224-145", "20261219-134", "versionCode", "beta3", "kriboard-0.1.1-fresh-1231.apk", "0.1.0 已发布"],
                "body": (
                    P("项目里「版本」其实分三层，用户问「你这是什么版本」时可能指其中任何一个，所以设置页「版本与更新」特意把三行分开显示（插件 / 构建 / APP）。发版或大改本地构建时，下面这几处必须对齐：")
                    + T(["版本层", "精确文件与位置", "当前值（区分线上与本地）与用途"], [
                        ["Python 插件版本号", "<code>krita/kriboard/__init__.py</code> 第 32 行附近：<code>PLUGIN_VERSION = \"...\"</code>", "<strong>当前线上正式版为 <code>\"0.1.1-fresh-1231\"</code></strong>（2026-12-31 发布，<code>server.py</code> 导入它做更新比较基准）。决定：① 面板「插件」版本与更新提醒比较；② 插件 zip 文件名 <code>Kriboard-in-PC-&lt;version&gt;.zip</code>；③ <code>welcome</code> 帧的 <code>plugin</code> 字段"],
                        ["前端构建号", "① <code>krita/kriboard/web/app.html</code> 共 <strong>15 处</strong>：1 个 CSS <code>&lt;link href=\"css/app.css?v=...\"&gt;</code> + <code>&lt;span id=\"ver\"&gt;</code> 文本 + 13 个 <code>&lt;script src=\"js/...?v=...\"&gt;</code>；<br>② <code>krita/kriboard/web/index.html</code> 第 33 行附近：<code>var VER = '...';</code>", "<strong>当前线上正式包与仓库构建号均为 <code>20261231-152</code></strong>（0.1.0-fresh 包内为 20261231-152）。升号最稳的做法是用脚本把旧构建号字符串精确全局替换为新构建号（先断言旧串出现次数符合预期：app.html 15 次、index.html 1 次），一处不漏"],
                        ["安卓 APK 原生版本", "<code>android/AndroidManifest.xml</code> 的 <code>android:versionCode</code> 与 <code>android:versionName</code>", "当前线上 APK 为 <code>versionCode=\"73\"</code>、<code>versionName=\"0.1.1-fresh-1231\"</code>（面板显示 <code>0.1.1-fresh-1231 · v73</code>，桥函数 <code>KBNative.appVersionCode()</code> 返回 73，<code>KBNative.appVersionName()</code> 返回 versionName）"],
                        ["APK 文件名（最容易拿错的点）", "打包脚本固定输出 vs Releases 正式附件名", "<code>android/build.sh</code> 固定输出 <code>android/kriboard.apk</code>；GitHub Releases 正式附件和官网下载按钮指向的是 <strong><code>kriboard-0.1.1-fresh-1231.apk</code></strong>！打包后要复制改名为 <code>kriboard-0.1.1-fresh-1231.apk</code> 再上传（同名替换 Release 资产时先 DELETE 旧 asset 再上传新文件，不能直接覆盖）"],
                    ])
                    + CO("tip", "发布状态与版本比较纪律（当前正式版 0.1.1-fresh-1231）",
                         P("线上 GitHub Releases 当前最新正式版为 <strong><code>0.1.1-fresh-1231</code></strong>（2026-12-31 发布，tag <code>v0.1.1-fresh-1231</code>，修复更新），电脑 zip 为 <code>Kriboard-in-PC-0.1.1-fresh-1231.zip</code>，安卓为 <code>kriboard-0.1.1-fresh-1231.apk</code>（versionCode 73）。前一正式版 <code>0.1.0-fresh</code>（2026-12-25）与更早的 <code>1219</code> 等历史记录全部保留在 <code>CHANGELOG.md</code> 和 <code>docs/changelog.html</code> 中，绝不删改历史。")
                         + UL([
                             "<strong>后缀数字版本的比较坑（0.1.1-fresh-1231 专门修过）</strong>：旧 <code>version_key</code> 遇到非 beta、非 enhance 的后缀（如 <code>fresh-1231</code>）会一律落到 <code>(core, 4, 0)</code>，导致 <code>0.1.0-fresh-1231</code> 与 <code>0.1.0-fresh</code> 键相同、<code>is_newer</code> 为 False；而且更新检查跑在<strong>用户电脑尚未升级的旧插件进程</strong>里，旧 <code>updatecheck.py</code> 同样只认 core 版本号变大（或纯 <code>-数字</code>）。所以本次补丁命名为 <strong><code>0.1.1-fresh-1231</code></strong>：既保留 <code>-fresh-1231</code> 后缀与「修复更新」（<code>classify</code> 见末尾 <code>-数字</code> 判 <code>fix</code>）语义，又让旧脚本算出的 <code>(0,1,1)</code> 核心版本严格大于 <code>(0,1,0)</code>——已用 <code>v0.1.0-fresh</code> tag 里的旧 <code>updatecheck.py</code> 实测 <code>is_newer</code> 返回 True。新 <code>updatecheck.py</code> 同时补了末尾 <code>-(\\d+)$</code> 识别为 <code>(core, 4, N)</code>，以后同核心继续发 <code>-1232</code> 也能正常递增比较。",
                             "<strong>命名与资产规则</strong>：tag 带 <code>v</code> 前缀（如 <code>v0.1.1-fresh-1231</code>）；电脑附件名 <code>Kriboard-in-PC-&lt;version&gt;.zip</code>；安卓附件名 <code>kriboard-&lt;versionName&gt;.apk</code>；<code>versionCode</code> 每次发版严格 +1（本版 73），<code>versionName</code> 跟插件版本一致。替换 Release 同名资产必须先 DELETE 旧 asset 再 POST 上传新文件，上传后通过 GitHub 直连和 gh-proxy 加速链分别下载比对 <code>sha256</code>。",
                             "<strong>发版授权纪律</strong>：只有在用户明确下令发布某个版本时才执行 git commit、git push、打 tag、建 Release、上线 Pages；平时所有改动只在本地进行和本地验收。",
                         ]))
                ),
            },
            {
                "id": "d-maint-update",
                "title": "更新检查机制、Release 正文约定与「APK 与插件升级」沟通规则",
                "kw": ["updatecheck.py", "更新性质", "精简公告", "Release", "gh-proxy", "kind", "APK 与插件同时升级", "DOC_RULES"],
                "body": (
                    H4("1. 后端更新检查器（updatecheck.py）如何给前端喂数据")
                    + P("后端后台守护线程每 <strong>30 分钟</strong>查一次 GitHub 最新 Release，并把结果缓存在服务端（前端发 <code>update.get</code> 立即读缓存快照，发 <code>update.check</code> 唤醒后台线程立刻再查一次，结果通过 <code>{t:'update'}</code> 帧推给所有连着的客户端）。")
                    + P("三路网络请求按顺序兜底（前一条超时或失败自动换下一条）：<strong>gh-proxy 镜像加速的 GitHub API → GitHub 官方 API 直连 → Releases Atom feed（<code>releases.atom</code>）解析</strong>。"
                        "设环境变量 <code>KRIBOARD_UPDATE=0</code> 可彻底关闭更新线程。前端每次打开页面后，如果收到 <code>hasUpdate == true</code> 的 <code>update</code> 推送且满足提醒条件，会弹出更新提醒卡；"
                        "<strong>同一个新版本号每次打开页面只自动弹一次</strong>（用户点「知道了」关掉后，本次页面会话不再自动弹；手动点「查看更新提醒」随时能看）。<br><strong>0.1.0 新增「忽略本次更新」</strong>：点提醒卡上的「忽略本次更新」或设置里的同名按钮后，当前这个版本号会被记进 <code>update_prefs.json</code>（前端同步记 localStorage），此后关掉重开面板不再自动弹这个版本；<strong>等下一个更新的版本号发布时自动恢复提醒，新版本同样可以再忽略</strong>；想恢复旧版本的提醒就在设置里点「取消忽略」。")
                    + H4("2. 维护者发 Release 时必须遵守的正文前两行格式")
                    + CO("warn", "Release 正文开头这两行不是装饰，是手机端弹窗读取的「数据接口」",
                         P("<code>updatecheck.py</code> 不靠人肉猜摘要，它用正则直接解析 Release 描述正文开头的两行固定字段。你发布正式版时，正文第一、第二行请一字不差按这个格式写（两行之间不要插空行或其它字）：")
                         + CODE("更新性质：修复更新\n精简公告：一句话（≤220 字）说清这版改了什么，并带上「插件与安卓 APP 需同时升级」")
                         + P("第一行「更新性质」三个可选值：<strong><code>常规更新</code> / <code>修复更新</code> / <code>增强版</code></strong>（对应前端弹卡性质标签，颜色分别为蓝 / 绿 / 金）。第二行「精简公告」是给手机小弹窗看的短摘要（建议控制在 220 字以内，带上升级提示），弹窗下方再放完整更新说明或 Release 链接供展开看。"))
                    + H4("性质版本号语义与缺省自动推断规则")
                    + T(["更新性质标签", "版本号命名规律（用户设定）", "Release 正文没写「更新性质：」那行时的代码自动兜底判定"], [
                        ["<strong>常规更新</strong>", "次版本号递进，如 <code>0.0.2 → 0.0.3</code>", "兜底规则最后一条：既不是数字尾也不是含 enhance 的，一律归为「常规更新」"],
                        ["<strong>修复更新</strong>", "在现有版本上挂数字后缀微调/修 bug，如 <code>0.0.2-beta-enhance-1219</code> 的 <code>-1219</code> 这种 <code>-数字</code> 尾", "<strong>优先判定</strong>：版本号末尾带 <code>-数字</code> 后缀（正则匹配末尾 <code>-\\d+</code>）直接判为「修复更新」"],
                        ["<strong>增强版</strong>", "在现有框架理念下的体验增强，带 <code>enhance</code> 后缀（不带 <code>-数字</code> 尾），如 <code>0.0.2-beta-enhance</code>", "版本号里含 <code>enhance</code> 且<strong>没有</strong> <code>-数字</code> 尾巴 → 判为「增强版」"],
                    ])
                    + P("如果正文也没写「精简公告：…」那行，公告文本退回取 Release 正文的首段文字——所以就算你忘了写第二行，也别把正文第一段写成「asdf」之类的占位符，把它写成一句能直接给用户看的正经摘要。没有写这两行虽然不至于报错，但手机弹窗里的标签和短摘要就没有精心排版过的漂亮了。")
                    + H4("3. 发布文案与「APK 与插件同时升级」沟通规范（用户拍板过口味）")
                    + P("长期经验卡片 <code>kriboard-release-communication</code> 里专门记了一条用户的口味红线：<strong>更新公告（Release 说明、官网更新卡）要正式、克制、分条陈述</strong>。"
                        "旧版用口语化、感叹式的宣传腔（例如「几十秒就下完！」「超爽大更新！」）被用户明确否定过，评价是「太随便、AI 味重」。")
                    + UL([
                        "<strong>公告与文档文风分工</strong>：写 Release 公告 / 更新卡文案时用陈述句，按「版本号、面板、手机横屏、编辑态、观感与修复、升级步骤」分条讲清客观改动，少用感叹号与夸张形容词；写说明文档正文（manual / developer）时则按本规则讲人话、讲为什么和踩坑，像懂行的朋友解释——两个场合两种口吻，别弄反。",
                        "<strong>为什么发布说明每次都要强调「APK 与 PC 插件需同时升级」？</strong>：因为四态外壳与方向旋转桥接逻辑在安卓端，APK 壳太旧而只换插件时，面板要的方向/桥能力旧 APK 给不了，会导致面板方向和可操作区域对不上；同时签名一致的 APK 支持直接覆盖安装不用卸载重摆。",
                        "<strong>技术上什么改动必须升 APK、什么只升插件 zip 就行（开发者心里要有这本账）</strong>：",
                    ])
                    + T(["改动类型", "只更新电脑插件 zip（前端刷新/重启 Krita）够吗？", "原因"], [
                        ["五合一颜色几何、工具箱交互、编辑托盘、CSS 主题、音效合成、设置项等纯 <code>web/</code> 前端改动", "<strong>够！不用重装 APK</strong>", "APK 的 <code>assets/</code> 是空的，所有界面都是 WebView 从电脑插件 HTTP 现拉的——插件更新 + 重启 Krita + 手机重开/刷新即生效"],
                        ["<code>backends.py</code>、<code>server.py</code> 等 Python 后端逻辑修改", "<strong>够，但要完全重启电脑 Krita</strong>", "Python 代码在电脑插件里跑，不重启 Krita 旧模块还驻留内存"],
                        ["新增/修改 Java 原生桥方法（<code>KBNative</code> 新方法）、改 <code>AndroidManifest.xml</code>（方向声明、权限、versionCode 升号）", "<strong>不够，必须升级 APK</strong>", "Java 代码和 Manifest 打包在手机 APK 里，改电脑 Python 一万次手机上也长不出新 Java 方法"],
                        ["文件选择桥（如 v71 的 <code>ACTION_OPEN_DOCUMENT</code> 视频选择）", "<strong>必须升到对应 versionCode 的 APK</strong>", "前端用 <code>appVersionCode()</code> 检查 <code>versionCode &gt;= 71</code>，旧 APK 只能弹提示引导升级 APK"],
                        ["<code>MainActivity.java</code> 里的原生连接页提示文案（如菜单路径提示改「Kriboard 网页端地址」）", "<strong>必须重打并安装新 APK 才变</strong>", "文案硬编码在 Java 原生布局逻辑里——已随 0.1.1-fresh-1231（v73）重新打包发布，新版 APK 已是新提示"],
                    ])
                    + P("另外维护旧经验卡片时留意时间差：<code>kriboard-release-communication</code> 卡片是 12-18 写的，里面举例写的 versionName 是 <code>beta2</code>、APK 名 <code>kriboard-beta2.apk</code>；"
                        "那是当时的版本，<strong>现在线上正式版已是 <code>0.1.1-fresh-1231</code> / <code>versionCode 73</code> / <code>kriboard-0.1.1-fresh-1231.apk</code>（更早依次用过 beta3/v71 与 0.1.0-fresh/v72）</strong>。发新版时 versionCode 严格递增，versionName 与 APK 附件名按当前正式命名序列对齐，"
                        "官网首页下载链接、更新弹窗链接同步检查；替换 GitHub Release 同名资产必须先 DELETE 旧 asset 再 POST 上传新文件（同名不能直接覆盖），上传后分别通过 gh-proxy 加速链接和 GitHub 直连下载回来比对 <code>sha256</code> 确认字节一致。")
                ),
            },
            {
                "id": "d-maint-docflow",
                "title": "长期文档同步规则落地说明（改源不改生成物 + check_docs 守门）",
                "kw": ["DOC_RULES.md", "check_docs.py", "build_docs.py", "文档先行", "双独立页面", "改源不改生成物"],
                "body": (
                    P("Kriboard 以前出过一个很伤信任的循环：代码已经改了四五版——模块数从 10 个变成 12 个、菜单挪到了「工具 → 脚本 → Kriboard 网页端地址」、历史色改成了画过才入史、预设长按改成 2 秒——"
                      "官网说明文档却还停留在旧版：写 10 个模块、写错菜单路径、写错参数和推送频率。用户照着文档操作发现处处对不上，比没有文档还糟心；再早一版 DeepSeek 写的文档还全是冷冰冰的公文条目，没人愿意看。")
                    + P("因此用户立下了一条<strong>跨会话长期有效的硬规矩</strong>（同时写进了仓库规则、<code>.trae/rules/project_rules.md</code> 和专门的 <a href=\"DOC_RULES.md\">docs/DOC_RULES.md</a>，里面还有独立详细的维护规范，改文档前必读）：")
                    + CO("danger", "文档长期硬规矩（每次新增功能或修改已有功能都必须执行）",
                         OL([
                             "<strong>先同步写好/更新对应的两套文档内容源</strong>：面向普通用户的行为变化改 <strong>用户版内容源</strong>，协议/架构/实现/参数机制变化改 <strong>开发者版内容源</strong>（一般两者都要改）。",
                             "<strong>跑构建生成 HTML</strong>：执行 <code>python -X utf8 tools/build_docs.py</code> 生成 <code>docs/manual.html</code> 和 <code>docs/developer.html</code>。",
                             "<strong>跑自动校验必须全部 PASS</strong>：执行 <code>python -X utf8 tools/check_docs.py</code>，全部检查通过（退出码 0）<strong>才算这个功能/改动的开发工作真正完成</strong>——代码先改完丢着、文档「以后再补」是不允许的完成状态。",
                         ]))
                    + H4("1. 双独立页面铁律与内容源文件地图（千万别手改生成出来的 HTML！）")
                    + T(["分册", "产物 HTML", "节点 id 前缀与检索", "内容源文件（要改文字改这些！）"], [
                        ["用户版（默认打开）", "<code>docs/manual.html</code>", "所有节点和检索索引 id 以 <code>u-</code> 开头；独立三级目录树与全文检索；给画手看：怎么装、怎么连、怎么摆、每个模块怎么用、坏了怎么修", "<code>tools/docgen/manual_part1.py</code>（1~5 章，<code>build()</code> 返 list）、<code>manual_modules_a.py</code>（第 6 章前 10 个模块，<code>build()</code> 返单个 dict）、<code>manual_modules_b.py</code>（五合一 <code>build_five()</code> 与工具箱 <code>build_toolkit()</code> 两个 dict，排在 6.11、6.12）、<code>manual_part3.py</code>（7~12 章含平台、FAQ、许可存储附录），汇总入口 <code>manual_content.py</code> 的 <code>build_manual_args()</code>"],
                        ["开发者版", "<code>docs/developer.html</code>", "所有节点和检索索引 id 以 <code>d-</code> 开头；独立三级目录树与全文检索；给开发者看：架构、协议、API 踩坑、前端公式状态机、音效、APK、测试发布", "<code>tools/docgen/dev_part1.py</code>（第 1、2 章，<code>build()</code> 返 2 个章的 list）、<code>dev_part2.py</code>（协议卷 1 章）、<code>dev_part3.py</code>（后端卷 1 章）、<code>dev_part4.py</code>（前端卷 1 章）、<code>dev_part5.py</code>（音效/安卓/外壳设置/测试/维护 5 章），汇总入口 <code>developer_content.py</code> 的 <code>build_developer_args()</code>"],
                        ["公共框架", "（内联进两份 HTML 的 CSS/JS）", "<code>page.py</code> 有<strong>硬断言</strong>：<code>site='manual'</code> 只要有一个节点 id 不以 <code>u-</code> 开头就抛 AssertionError；<code>developer</code> 同理强制 <code>d-</code>，从框架层杜绝交叉污染", "<code>tools/docgen/styles.py</code>（<code>DOC_CSS</code>：亮暗双主题、58px 顶栏、292px 侧栏、卡片/表格/提示框样式、响应式抽屉、打印样式）、<code>scripts.py</code>（<code>DOC_JS</code>：主题切换、目录树、scrollspy、<code>__kbJump</code>、全文检索加权与键盘导航、代码复制按钮）、<code>page.py</code>（组装章节/面包屑/自动编号/内联 <code>window.DOC_INDEX</code>）、<code>htmlkit.py</code>（<code>P/UL/OL/H4/T/CO/CODE/CARDS/NEW/DEVTAG/SOON/FIG/K/esc</code> 助手）"],
                    ])
                    + CO("tip", "为什么不能直接手改 docs/manual.html 或 developer.html？",
                         P("因为这两份 HTML 是<strong>每次运行 <code>build_docs.py</code> 被完整覆盖重写的生成物</strong>！你手改进去的一大段文字，下次任何人（包括你自己两周后）跑一次构建命令就全没了。"
                           "永远去改 <code>tools/docgen/</code> 下对应的 Python 内容源文件，再跑构建生成 HTML——这样内容源永远可追踪、可复用、索引和目录树自动生成不会跟正文对不上。"))
                    + H4("2. 命令速查与增量验证习惯")
                    + CODE("""# 完整构建两套文档（开发期若只改用户版也可加 --manual 只生成用户版）
python -X utf8 tools/build_docs.py
python -X utf8 tools/build_docs.py --manual

# 跑全套文档自动校验（存在性/体量、双册前缀与索引隔离、跨页+页内锚点、图片资源、
# AST 协议覆盖、关键防错事实、全局错词/错仓库 URL、官网 #updates 与下载链接、长期规则文件）
python -X utf8 tools/check_docs.py""")
                    + UL([
                        "每写完一个 <code>dev_partN.py</code> 或 <code>manual_*.py</code>，立刻跑一次 <code>python -m py_compile &lt;文件&gt;</code> 验证语法，别攒五个文件几千行再一起调括号；",
                        "Windows 下统一用 <code>python -X utf8</code> 运行构建脚本（避免默认 GBK 编码读写中文报错）；在 Shell 里改内容源字符串时，用<strong>精确唯一短锚点</strong>先确认存在再替换，不要在命令行里拼复杂引号正则（复杂多行脚本写到 <code>%TEMP%\\xxx.py</code> 再执行）；",
                        "<strong>同一文件不要并发发起多个编辑</strong>（并发读改写会互相覆盖丢段落），不同文件可以并行写。",
                    ])
                    + H4("3. 「新增一个模块」需要同步改哪些地方（完整 Checklist）")
                    + OL([
                        "<strong>后端协议与注册表</strong>：在 <code>server.py</code> 的 <code>MODULE_REGISTRY</code>（以及后端配套数据）注册模块 <code>type</code>、中文名、可选 <code>sizes</code>、<code>defaultSize</code> 与默认 opts 原型（若加新 WS op，同步改 <code>server.py</code> <code>_build_ops</code>）。",
                        "<strong>前端挂载与预览</strong>：写模块挂载函数并挂到 <code>KB.MOUNTS['新type']</code>（或加进 <code>modules.js</code> 的 <code>MOUNTS</code>），在 <code>app.html</code> 按顺序引入 JS（若新增 JS 文件，记得更新 <code>app.html</code> 里的构建号计数预期和 <code>dev_part5</code> 中「15 处」说明），在 <code>preview.js</code> 的 <code>KB.paintPreview</code> 里补上它的真实外观绘制（否则编辑托盘里它画不出来）；按需在 <code>modules.js</code> 的 <code>applyRegistry</code> 里补旧后端兜底项。",
                        "<strong>用户手册内容源</strong>：在 <code>manual_modules_a.py</code> 模块总表和 <code>manual_modules_b.py</code> / 新模块源文件里加它的全解小节（用法、规格、手势、详细设置、常见坑），更新模块总数「12 个」的所有出现处（含 FAQ、版本对比表、<code>index.html</code> 中英双语与 <code>README.md</code>）和 <code>manual_content.py</code> 汇总；有专属协议细节可互链到 <code>manual.html</code> 锚点（开发者页引用户页写 <code>manual.html#u-xxx</code>）。",
                        "<strong>开发者文档内容源</strong>：在 <code>dev_part4.py</code> <code>d-fe-registry</code> 模块清单和默认布局数里补上它，在对应前端/后端章写清它的几何/状态机/协议字段；在 <code>d-map-pitfalls</code> 表补它的专属坑（新加的内部锚点必须指向已存在的 id，<code>build_docs.py</code> 和 <code>check_docs.py</code> 都会查死链）；<strong>若开发者版新增了顶层 WS op</strong>：记得同步在 <code>dev_part2.py</code> 的 <code>OP_CN</code> 字典补该 key 的中文用途与 args 说明，并把 <code>assert len(raw) == 33</code> 调整为新预期数、同步更新 <code>docs/PROTOCOL.md</code>——"
                        "<strong><code>dev_part2.py</code> 故意写了 <code>len(raw)==33</code> 和 <code>key in OP_CN</code> 硬断言，就是逼你在加 op 时不许漏写中文说明和 PROTOCOL</strong>（fail-fast 防呆设计）！",
                        "<strong>校验与记录</strong>：若 <code>tools/check_docs.py</code> 里有写死的模块数/关键小节 id 断言，同步更新它；在 <code>docs/changelog.html</code> 顶部「已发布」开发动态卡补一条更新记录（未正式发布前绝不改根目录 <code>CHANGELOG.md</code> 伪装已发布）；最后依次跑 <code>build_docs.py</code> → <code>check_docs.py</code> → 浏览器打开确认渲染与搜索正常，全绿才算完。",
                    ])
                    + H4("4. 「修改已有功能行为」最小同步清单")
                    + P("哪怕只是改一个长按毫秒数、改一个默认预设值、改一个提示文案：先查用户手册里搜这个旧数值/旧文案的所有出处（<code>manual_*.py</code> 与 FAQ 表），再查开发者文档（<code>dev_part*.py</code>）和 <code>PROTOCOL.md</code>，"
                        "把两边一起改成源码里的真实新值；如果旧行为有用户已经习惯的老用户，可以在 FAQ 里补一句「老版本是怎样、新版从哪个构建号开始改成这样」——像我们给 #78（<code>20261223-144</code>）和 #145（<code>20261224-145</code>）做的那样写清构建号，用户对照顶栏一眼就知道自己该不该升级。")
                ),
            },
            {
                "id": "d-maint-links",
                "title": "官方 URL、许可证边界与隐私安全模型总结",
                "kw": ["官网", "GitHub", "Releases", "Unlicense", "GPL-3.0", "隐私", "无云服务器", "KRIBOARD_UPDATE"],
                "body": (
                    H4("1. 官方 URL 唯一正确汇总表（写链接时一字不差，别写错用户名）")
                    + T(["用途", "唯一正确地址", "注意事项"], [
                        ["官网首页（GitHub Pages 根）", "<code>https://zmkk-rwithb.github.io/Kriboard/</code>", "对应仓库 <code>docs/</code> 目录（GitHub Pages 源是 <code>docs/</code>，不是仓库里那个废弃草稿 <code>site/</code>）"],
                        ["官网更新页锚点（APP 更新卡「官网更新页」用）", "<code>https://zmkk-rwithb.github.io/Kriboard/#updates</code>", "依赖 <code>docs/index.html</code> 里存在 <code>id=\"updates\"</code> 的元素，<strong>永远保留这个 id</strong>"],
                        ["用户手册在线地址", "<code>https://zmkk-rwithb.github.io/Kriboard/manual.html</code>", "给用户看的默认说明文档；本地仓库文件 <code>docs/manual.html</code>"],
                        ["开发者文档在线地址", "<code>https://zmkk-rwithb.github.io/Kriboard/developer.html</code>", "给开发者/二次开发看的参考；本地仓库文件 <code>docs/developer.html</code>"],
                        ["GitHub 仓库主页", "<code>https://github.com/ZMKK-rwithb/Kriboard</code>", "仓库 owner 是 <code>ZMKK-rwithb</code>（大写 ZMKK），仓库名 <code>Kriboard</code>（大写 K，小写 riboard）——旧文档里出现过把仓库名拼错成 <code>rr...</code> 开头的错误链接，已列入 check_docs 全局禁词"],
                        ["GitHub Releases 下载页", "<code>https://github.com/ZMKK-rwithb/Kriboard/releases</code>", "线上最新正式版为 <code>v0.1.1-fresh-1231</code> 标签对应发布；电脑 zip 附件 <code>Kriboard-in-PC-0.1.1-fresh-1231.zip</code>，安卓附件 <code>kriboard-0.1.1-fresh-1231.apk</code>"],
                        ["问题反馈 Issues", "<code>https://github.com/ZMKK-rwithb/Kriboard/issues</code>", "用户手册页脚和文档反馈链接指向这里"],
                    ])
                    + P("（下载加速链接里可能看到 <code>gh-proxy</code> 之类的第三方镜像前缀，那是加速代理不是项目仓库本身，文档里写正式仓库地址时只认上面这几个。）")
                    + H4("2. 许可证精确表述：项目自身 Unlicense 与 Krita GPL-3.0 宿主边界")
                    + P("根目录 <code>LICENSE</code> 文件使用的是 <strong>Unlicense（公共领域许可证）</strong>：你可以自由使用、复制、修改、分发、商业使用甚至闭源再发布 Kriboard 自身的代码，不强制署名、没有任何 Copyleft 收费限制——对个人画手、工作室、二次创作者都极其友好。")
                    + CO("tip", "唯一需要知道的法律边界：import krita 运行期链入 Krita 进程（GPL-3.0）",
                         P("Krita 宿主软件本身是 GPL-3.0 许可的。Kriboard 的后端 Python 文件里有 <code>import krita</code>、直接调用 Krita 的 Python API，"
                           "在 Krita 启动插件时这段代码会在<strong>运行期加载进 Krita 的进程空间</strong>里运行（另外工具选项反射用的 PyQt 也随 Krita 附带）。"
                           "标准理解是：Kriboard 项目自身的源码按 Unlicense 自由开放；但如果你要把这段直接调用 Krita API 的胶水代码单独抽出来、做成与 Krita 紧密静态/派生链接的独立商业分发产品，"
                           "需要自行留意 GPL-3.0 对派生作品的传染边界。对用户正常下载安装到 Krita 里免费使用、修改、分享 zip 完全没有任何影响。"))
                    + H4("3. 隐私与数据安全模型：数据都在哪，哪些会出电脑？")
                    + T(["数据类别", "存放在哪里", "会不会发到外部互联网？（诚实回答）"], [
                        ["你的画布像素、画作内容", "只在你自己的 Krita 进程与电脑硬盘里（缩略图也仅在内网 WebSocket 发给已连上的你自己的面板设备，最大 48×48）", "<strong>绝不主动上传到任何云服务器</strong>。Kriboard 架构里根本没有「云端后端服务器」，就是电脑插件局域网直连手机"],
                        ["面板模块布局与模块 opts", "手机浏览器 localStorage（<code>kriboard.layout.v4</code>）+ 电脑硬盘 <code>~/.kriboard/layout.json</code> 双写备份", "只在你的手机和你的电脑之间通过局域网 HTTP <code>/layout</code> 传输，不上外网"],
                        ["壁纸图片与视频文件", "自选图片压成 dataURL 存手机 localStorage（<code>kriboard.wall.v1</code>），视频 Blob 存手机 IndexedDB（<code>kriboard-wall</code>）", "完全留在手机本机存储，不经过电脑也不上传云端"],
                        ["历史颜色与当前色板选择", "写在电脑 Krita 自己的配置文件 <code>kritarc</code> 的 <code>[kriboard]</code> 组（<code>palette.history</code>、<code>palette.history.ver</code>、<code>palette.current</code>）以及标准 .gpl 色板文件里", "只存在电脑本地，跟 Krita 原生配置同等隐私级别"],
                        ["主题、音效、性能、方向等偏好", "手机浏览器 localStorage（各 <code>kriboard.*</code> 键）", "只存在本机浏览器；清除网站数据/卸载 WebView 数据会重置这些本地偏好（布局在电脑有备份可恢复）"],
                        ["<strong>唯一会访问外网的请求：版本更新检查</strong>", "后台每 30 分钟由电脑插件向 GitHub Releases（经 gh-proxy 镜像或 GitHub 直连或 Atom feed）发起只读 GET 查询最新版本号", "只读查询公开版本信息，<strong>不上传你的画作、配置或个人信息</strong>（gh-proxy 是公开第三方加速代理，介意它中转可设 <code>KRIBOARD_UPDATE=0</code> 彻底关掉整个更新检查线程，或直连 GitHub）。除此之外软件没有任何遥测统计/广告 SDK"],
                    ])
                    + P("局域网直连的安全边界前面协议章也强调过：WebSocket 和 HTTP 监听 <code>0.0.0.0</code> 无密码，所以只在可信 Wi-Fi 用、别把端口映射到公网——你的数据不出去，但也别随便放陌生人连进来改你的图层。")
                ),
            },
        ],
    }

    return [ch6, ch7, ch8, ch9, ch10]
