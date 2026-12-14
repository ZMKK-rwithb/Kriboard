/* 图层抽屉：对齐 Krita 图层面板的结构。
   顶部混合模式 + 不透明度滑条，中间带眼睛/缩略图/锁/α/继承的图层行，
   底部新建、组、复制、下移、上移、属性、删除。
   20261205-63：面板改成「装不下就纵向滚动」，见 app.css #board。
   20261205-64：旋钮改成转圈拧，见 knob.js。
   20261205-65：量化拾色器回包不再反解色相，见 colorbars.js。
   20261205-66：只有真掉线才响「掉线」音，重连期间静音，见 transport.js。
   20261205-67：动作条按键可换成 1×2 / 2×1 / 2×2，整条统一，见 modules.js。
   20261205-68：色相环改用连续音，不再一颗一颗敲，见 sfx.js。
   20261205-69：删掉「铝」档，液态玻璃重做成透底 + 折射亮边，顶栏和设置页布局整理，见 app.css。
   20261205-70：模块设置面板重做——标题栏、每行一个格子、等宽选项网格、说明带底色，见 app.css。
   20261205-71：色相环连续音从噪声带改成两条正弦（基音 + 纯五度），不再像暴风雨，见 sfx.js。
   20261205-72：色相环改成「拨星星」——音高固定、按手指走多远一颗一颗拨、带星尘混响；量化拾色器用同一套音色，见 sfx.js。
   20261205-73：两块拾色器同机同帧同步，见 board.js / colorwheel.js / colorbars.js。
   20261205-74：量化拾色器边拖边写 Krita（12ms 节流），手机那一帧仍然先变，见 colorbars.js。
   20261205-75：两块拾色器改传 {rgb,h,s,v}，低明度下色相不再从 RGB 反推，抖动画质回归问题解决，见 colorbars.js / colorwheel.js。
   20261205-76：色准优先——拖动中一个包都不发，松手才发最终颜色，回包只认领不复算，见 modules.js / colorbars.js / colorwheel.js。
   20261205-77：松手后的回包按「谁是我自己那颗」认领（颜色管理偏移也算），暗部一律不从 RGB 猜色相，见 board.js。
   20261205-78：试验性的 RGB 挪格方案已在 v79 撤回，不作为最终修复。
   20261205-79：松手直接发送 HSX 浮点，Krita 前景色用 F32 保存并按实际分量回读；HSI/HSY 换成官方换算。 */

(function () {
  'use strict';

  var H = KB.H;

  // 图标是从 Krita 图层面板上原样导出的 PNG（见 backends.docker_icons）
  // 注意别叫 img：行内 var img = document.createElement('img') 会把同名函数提升遮蔽掉
  function kicon(name, size) {
    return '<img class="kico" src="icons/' + name + '.png" width="' + (size || 18) + '" height="' + (size || 18) + '" alt="">';
  }

  var ALPHA = '<span style="font-size:14px;line-height:1">&#945;</span>';
  var INHERIT = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M7 17V7h9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12.5 3.5L16.5 7l-4 3.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

  // α 和继承这两个图标按名字取不到（Krita 编译在资源里），保留自绘
  function glyph(role, fallback) {
    return fallback;
  }

  var ICON_FOR_OP = {
    add: 'add', group: 'folder', duplicate: 'duplicate', lower: 'lower',
    raise: 'raise', props: 'props', remove: 'del',
  };

  function LayersPanel(dom, ctx) {
    this.drawer = dom.drawer;
    this.scrim = dom.scrim;
    this.listEl = dom.list;
    this.modeBtn = dom.modeBtn;
    this.opBar = dom.opBar;
    this.opFill = dom.opFill;
    this.opText = dom.opText;
    this.multiBtn = dom.multiBtn;
    this.selInfo = dom.selInfo;
    this.multiBar = dom.multiBar;
    this.ctx = ctx;
    this.data = { list: [], active: null };
    this.open_ = false;
    this._opDrag = false;
    this.multi = false;
    this.picked = [];
    this._suppressClick = false;

    var self = this;
    this.scrim.addEventListener('click', function () { self.close(); });
    dom.closeBtn.addEventListener('click', function () { self.close(); });

    this.modeBtn.addEventListener('click', function () {
      var l = self.activeLayer();
      if (l) self.showModes(l);
    });

    this._bindOpacity();
    this._bindFooter(dom.footer);
    this._bindMulti();
    this._bindDrag();
  }

  LayersPanel.prototype.isOpen = function () { return this.open_; };

  // 抽屉打开、或者面板上还挂着常驻的图层板（KB.layerMirrors）时，自己拉列表。
  // 服务器推送不一定跟得上：Krita 桌面端把图层拖进组走的是 Krita 自己的操作，
  // 推送链路有时到不了手机；轮询就完全绕开这条链路，最多一秒多就补上。
  // 两个都没人看的时候自然停表，不留空转。
  LayersPanel.prototype.ensurePoll = function () {
    if (this._poll) return;
    var self = this;
    this._poll = setInterval(function () {
      var mirrors = (window.KB && KB.layerMirrors) || [];
      if (!self.open_ && !mirrors.length) {
        clearInterval(self._poll); self._poll = null; return;
      }
      // 正在拖的时候不能拉：列表一重建，手里的行就没了
      if (self.listEl && self.listEl.querySelector('.layer.dragging')) return;
      if (self.ctx && self.ctx.link) self.ctx.link.cmd('layers.get').catch(function () {});
    }, 1200);
  };

  LayersPanel.prototype.open = function () {
    this.open_ = true;
    this.drawer.classList.add('on');
    this.scrim.classList.add('on');
    if (KB.buzz) KB.buzz(10);
    if (KB.sfx) KB.sfx.play('page', 0);
    this.ensurePoll();
  };

  LayersPanel.prototype.close = function () {
    this.open_ = false;
    if (this._poll) { clearInterval(this._poll); this._poll = null; }
    this.drawer.classList.remove('on');
    this.scrim.classList.remove('on');
    if (KB.sfx) KB.sfx.play('page', 1);
  };

  LayersPanel.prototype.toggle = function () {
    this.open_ ? this.close() : this.open();
  };

  // 按 id 从「当前」数据里取，别用建行时闭包里的旧对象
  LayersPanel.prototype.getLayer = function (id) {
    var list = this.data.list || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  };

  LayersPanel.prototype.activeLayer = function () {
    var a = this.data.active;
    for (var i = 0; i < this.data.list.length; i++) {
      if (this.data.list[i].id === a) return this.data.list[i];
    }
    return null;
  };

  /* ---------------- 顶部：混合模式 + 不透明度 ---------------- */

  LayersPanel.prototype._bindOpacity = function () {
    var self = this;
    this._sender = new KB.Throttle(12, function (v) {
      var l = self.activeLayer();
      if (l) self.ctx.link.send('layer.opacity', { id: l.id, v: v });
    });

    function apply(e) {
      if (!self.activeLayer()) return;
      var r = self.opBar.getBoundingClientRect();
      var f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      var v = Math.round(f * 100);
      self.opFill.style.width = v + '%';
      self.opText.textContent = '不透明度: ' + v + '%';
      var cur = self.activeLayer();
      if (cur) cur.opacity = v;
      self._sender.push(v);
    }

    this.opBar.addEventListener('pointerdown', function (e) {
      self._opDrag = true;
      try { self.opBar.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      apply(e);
      e.preventDefault();
    });
    this.opBar.addEventListener('pointermove', function (e) {
      if (!self._opDrag) return;
      apply(e);
      e.preventDefault();
    });
    this.opBar.addEventListener('pointerup', function () {
      if (!self._opDrag) return;
      self._opDrag = false;
      self._sender.flush();
      if (KB.buzz) KB.buzz(8);
    });
  };

  LayersPanel.prototype._paintTop = function () {
    var l = this.activeLayer();
    if (!l) {
      this.modeBtn.textContent = '—';
      this.opFill.style.width = '0%';
      this.opText.textContent = '不透明度: —';
      return;
    }
    this.modeBtn.textContent = this.ctx.modeLabel(l.mode);
    this.opFill.style.width = l.opacity + '%';
    this.opText.textContent = '不透明度: ' + l.opacity + '%';
  };

  /* ---------------- 列表 ---------------- */

  LayersPanel.prototype.setData = function (data) {
    if (!data || !data.list) return;
    this.data = data;
    // 图层被删掉 / 换了之后，多选里不能留着已经不存在的 id
    if (this.multi && this.picked.length) {
      var ids = data.list.map(function (x) { return x.id; });
      this.picked = this.picked.filter(function (x) { return ids.indexOf(x) >= 0; });
      this._paintSel();
    }
    this.render();
  };

  /* ---------------- 多选 ---------------- */

  LayersPanel.prototype._bindMulti = function () {
    var self = this;
    this.multiBtn.addEventListener('click', function () {
      self.setMulti(!self.multi);
      if (KB.buzz) KB.buzz(10);
    });
    if (this.multiBar) {
      var btns = this.multiBar.querySelectorAll('button');
      for (var i = 0; i < btns.length; i++) {
        (function (b) {
          b.addEventListener('click', function () { self._batch(b.getAttribute('data-mop')); });
        })(btns[i]);
      }
    }
  };

  LayersPanel.prototype.setMulti = function (on, silent) {
    this.multi = !!on;
    this.picked = [];
    this.drawer.classList.toggle('multi', this.multi);
    this.multiBtn.textContent = this.multi ? '\u2713' : '多选';
    this._paintSel();
    this.render();
    // 批量动作做完自己已经响过了，退出多选时别再补一声
    if (!silent && KB.sfx) KB.sfx.play('toggle', this.multi ? 1 : 0);
  };

  LayersPanel.prototype._paintSel = function () {
    if (!this.selInfo) return;
    this.selInfo.textContent = this.picked.length
      ? ('已选择 ' + this.picked.length + ' 项')
      : '点图层勾选';
  };

  LayersPanel.prototype._togglePick = function (id) {
    var i = this.picked.indexOf(id);
    if (i >= 0) this.picked.splice(i, 1);
    else this.picked.push(id);
    this._paintSel();
    this.render();
    if (KB.buzz) KB.buzz(6);
    if (KB.sfx) KB.sfx.play('toggle', i >= 0 ? 0 : 1);
  };

  // 批量动作走 param.set 的 layer. 前缀，不新增 op —— server.py 不热重载
  LayersPanel.prototype._batch = function (op) {
    var ids = this.picked.slice();
    if (!ids.length) { this.ctx.toast('先勾选图层'); return; }
    if (op === 'merge' && ids.length < 2) { this.ctx.toast('合并至少要两个图层'); return; }
    var cmd = { group: 'layer.group', merge: 'layer.merge', del: 'layer.del' }[op];
    if (!cmd) return;
    if (KB.buzz) KB.buzz(12);
    if (KB.sfx) KB.sfx.play(op === 'del' ? 'del' : 'drop');
    this.ctx.link.send('param.set', { id: cmd, v: { ids: ids } });
    this.setMulti(false, true);
  };

  // 双指捏合 = 合并。手指盖住的这一段图层会先挤在一起，松手就按 Ctrl+E 那样并掉。
  // 多选态合所有勾选的；两指只碰到一行时退回「当前层 + 它下面一层」。
  LayersPanel.prototype._pinchMerge = function (rangeIds) {
    var ids = [];
    if (rangeIds && rangeIds.length >= 2) {
      ids = rangeIds.slice();
    } else if (this.multi && this.picked.length >= 2) {
      ids = this.picked.slice();
    } else {
      var list = this.data.list || [];
      var act = -1;
      for (var i = 0; i < list.length; i++) if (list[i].id === this.data.active) { act = i; break; }
      if (act >= 0 && act + 1 < list.length) {
        var a = list[act], b = list[act + 1];
        if (!a.group && !b.group && (b.depth || 0) === (a.depth || 0)) ids = [a.id, b.id];
      }
    }
    if (ids.length < 2) { this.ctx.toast('捏合合并：至少要有两层'); return; }
    if (KB.buzz) KB.buzz(16);
    this.ctx.link.send('param.set', { id: 'layer.merge', v: { ids: ids } });
    this.ctx.toast('合并 ' + ids.length + ' 层');
    if (this.multi) this.setMulti(false);
  };

  // state 里也带 active_layer，选中变化时用它同步高亮。
  // 服务器只在图层属性变化时才推整棵树，所以光等 layers 消息高亮是不会动的。
  LayersPanel.prototype.setActive = function (id) {
    if (!id || id === this.data.active) return;
    // 刚在手机上点的图层，后端要过一个 GUI 队列才真的切过去，
    // 这中间推回来的 active_layer 还是旧的，照着它渲染会让选中态闪回。
    var mine = this._activeAt;
    if (mine && mine.id !== id && Date.now() - mine.at < 500) return;
    this.data.active = id;
    var top = this.listEl.scrollTop;
    this.render();
    this.listEl.scrollTop = top;
  };

  // 折叠的组：深度大于它的子孙不要
  LayersPanel.prototype._visibleRows = function () {
    var out = [];
    var hideBelow = -1;
    (this.data.list || []).forEach(function (layer) {
      var d = layer.depth || 0;
      if (hideBelow >= 0 && d > hideBelow) return;
      hideBelow = -1;
      out.push(layer);
      if (layer.group && layer.collapsed) hideBelow = d;
    });
    return out;
  };

  LayersPanel.prototype.render = function (flip) {
    var self = this;
    var vis = this._visibleRows();
    this._paintTop();

    if (!vis.length) {
      this._sig = '';
      this.listEl.innerHTML = '';
      var empty = H('div', 'dhint', this.ctx.connected ? '这张画还没有图层' : '还没连上 Krita');
      empty.style.padding = '40px 14px';
      this.listEl.appendChild(empty);
      return;
    }

    // 签名里必须带 depth 和 group：把图层拖进/拖出组时顺序没变，
    // 只有缩进和「是不是组」变了。只按 id 判断的话会走 _sync 复用旧行，
    // 缩进停在旧值、组的展开箭头也长不出来。
    var sig = vis.map(function (l) {
      return l.id + ':' + (l.depth || 0) + (l.group ? 'g' : '');
    }).join('|');
    // 结构没变就不要重建 DOM —— 整块替换会让缩略图重新解码，
    // 每次状态推送都闪一下，这就是「操作时页面一闪一闪」的原因。
    if (sig === this._sig && this.listEl.children.length === vis.length) {
      this._sync(vis);
      return;
    }
    // 拖动松手后要「滑」到新位置：先记下每行的旧 y，重建完再倒着补一段动画
    var before = flip ? this._snapTops() : null;
    this._sig = sig;
    var frag = document.createDocumentFragment();
    vis.forEach(function (layer) {
      frag.appendChild(self._row(layer, self.data.active, layer.depth || 0));
    });
    this.listEl.innerHTML = '';
    this.listEl.appendChild(frag);
    if (before) this._playFlip(before);
  };

  // 旧位置快照，key 用图层 id —— 不能用下标，顺序已经变了
  LayersPanel.prototype._snapTops = function () {
    var m = {};
    var kids = this.listEl.children;
    for (var i = 0; i < kids.length; i++) {
      if (kids[i]._lid) m[kids[i]._lid] = kids[i].getBoundingClientRect().top;
    }
    return m;
  };

  LayersPanel.prototype._playFlip = function (before) {
    var kids = this.listEl.children;
    for (var i = 0; i < kids.length; i++) {
      var r = kids[i];
      if (!r._lid || before[r._lid] == null) continue;
      var d = before[r._lid] - r.getBoundingClientRect().top;
      if (!d) continue;
      r.style.transition = 'none';
      r.style.transform = 'translateY(' + d + 'px)';
      (function (row) {
        requestAnimationFrame(function () {
          row.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
          row.style.transform = '';
          setTimeout(function () { row.style.transition = ''; }, 260);
        });
      })(r);
    }
  };

  // 原地更新已有行
  LayersPanel.prototype._sync = function (vis) {
    var active = this.data.active;
    var picked = this.picked || [];
    for (var i = 0; i < vis.length; i++) {
      var layer = vis[i];
      var row = this.listEl.children[i];
      if (!row || !row._refs) continue;
      var r = row._refs;

      if ((row.classList.contains('active')) !== (layer.id === active)) {
        row.classList.toggle('active', layer.id === active);
      }
      // 多选：勾上的是浅蓝，第一项深蓝
      var on = picked.indexOf(layer.id) >= 0;
      if (row.classList.contains('picked') !== on) row.classList.toggle('picked', on);
      var prime = on && picked[0] === layer.id;
      if (row.classList.contains('prime') !== prime) row.classList.toggle('prime', prime);
      row._depth = layer.depth || 0;
      row.classList.toggle('grp', !!layer.group);

      var eyeName = layer.visible ? 'eye-on' : 'eye-off';
      if (r.eye.getAttribute('data-i') !== eyeName) {
        r.eye.setAttribute('data-i', eyeName);
        r.eye.innerHTML = kicon(eyeName);
        r.eye.classList.toggle('on', !!layer.visible);
      }
      if (r.caret) {
        var c = layer.collapsed ? '\u25B8' : '\u25BE';
        if (r.caret.textContent !== c) r.caret.textContent = c;
      }
      if (r.nm.textContent !== (layer.name || '（未命名）')) {
        r.nm.textContent = layer.name || '（未命名）';
      }
      r.nm.style.opacity = layer.visible ? '' : '.45';
      var sub = this.ctx.modeLabel(layer.mode) + ' · ' + layer.opacity + '%';
      if (r.sub.textContent !== sub) r.sub.textContent = sub;
      if (r.thumb) {
        var timg = r.thumb.firstChild;
        if (timg && layer.thumb && timg.getAttribute('src') !== layer.thumb) {
          timg.setAttribute('src', layer.thumb);
        }
      }

      var lockName = layer.locked ? 'lock-on' : 'lock-off';
      if (r.lock.getAttribute('data-i') !== lockName) {
        r.lock.setAttribute('data-i', lockName);
        r.lock.innerHTML = kicon(lockName, 15);
        r.lock.classList.toggle('on', !!layer.locked);
      }
      r.alpha.classList.toggle('on', !!layer.inherit_alpha);
      r.inh.classList.toggle('on', !!layer.alpha_locked);
    }
  };

  LayersPanel.prototype._row = function (layer, active, depth) {
    var ctx = this.ctx;
    var self = this;
    var row = H('div', 'layer' + (layer.id === active ? ' active' : '') + (layer.group ? ' grp' : ''));
    row.style.paddingLeft = (6 + depth * 13) + 'px';
    row._lid = layer.id;
    row._depth = depth || 0;
    var pickAt = (this.picked || []).indexOf(layer.id);
    if (pickAt >= 0) {
      row.classList.add('picked');
      if (pickAt === 0) row.classList.add('prime');
    }

    // 多选勾选框：非多选态被 CSS 隐藏，不占布局
    var chk = H('button', 'chk');
    chk.setAttribute('data-nosfx', '1');
    chk.addEventListener('click', function (e) {
      e.stopPropagation();
      if (self.multi) self._togglePick(layer.id);
    });
    row.appendChild(chk);

    // 先本地翻转再发指令：服务器那边要等下一次状态回读才知道变了，
    // 不这么做的话按一下会有半秒「没反应」，而且连续点会连发同一个值。
    function toggle(key, op) {
      // 一定要重新取：服务器每推一次新图层树，data 里的对象就换了一批，
      // 而 _sync 复用的是同一批 DOM 节点、闭包还指着旧对象，直接用会读到过期的值。
      var cur = self.getLayer(layer.id);
      if (!cur) return;
      cur[key] = !cur[key];
      self.render();
      ctx.link.send(op, { id: cur.id, v: cur[key] });
      if (KB.buzz) KB.buzz(10);
      // 开关音：打开亮、关闭暗。按钮上挂了 data-nosfx，通用「按钮咔」不会再来一下
      if (KB.sfx) KB.sfx.play('toggle', cur[key] ? 1 : 0);
    }

    var meta = null;
    var eye = H('button', 'eye' + (layer.visible ? ' on' : ''));
    eye.setAttribute('data-i', layer.visible ? 'eye-on' : 'eye-off');
    eye.setAttribute('data-nosfx', '1');
    eye.innerHTML = kicon(layer.visible ? 'eye-on' : 'eye-off');
    eye.addEventListener('click', function (e) {
      e.stopPropagation();
      toggle('visible', 'layer.visible');
    });
    row.appendChild(eye);

    if (layer.group) {
      var caret = H('button', 'caret', layer.collapsed ? '▸' : '▾');
      caret.setAttribute('data-nosfx', '1');
      caret.addEventListener('click', function (e) {
        e.stopPropagation();
        toggle('collapsed', 'layer.collapse');
      });
      row.appendChild(caret);
    } else {
      row.appendChild(H('span', 'caret-gap'));
    }

    var thumb = H('div', 'thumb');
    if (layer.thumb) {
      var timg = document.createElement('img');
      timg.src = layer.thumb;
      thumb.appendChild(timg);
    }
    row.appendChild(thumb);

    meta = H('div', 'meta');
    var nm = H('div', 'nm', layer.name || '（未命名）');
    if (!layer.visible) nm.style.opacity = '.45';
    meta.appendChild(nm);
    meta.appendChild(H('div', 'sub', ctx.modeLabel(layer.mode) + ' · ' + layer.opacity + '%'));
    row.appendChild(meta);

    // 顺序对齐 Krita：锁 → α → 继承(棋盘格)
    var lock = H('button', 'ico' + (layer.locked ? ' on' : ''));
    lock.setAttribute('data-i', layer.locked ? 'lock-on' : 'lock-off');
    lock.setAttribute('data-nosfx', '1');
    lock.innerHTML = kicon(layer.locked ? 'lock-on' : 'lock-off', 15);
    lock.addEventListener('click', function (e) {
      e.stopPropagation();
      toggle('locked', 'layer.locked');
    });
    row.appendChild(lock);

    // 注意：Krita 里 **α 代表「继承透明度」**，**棋盘格代表「锁定透明度」**，
    // 和直觉相反。实测：按 α → Krita 棋盘格亮；按棋盘格 → Krita α 亮。
    var alpha = H('button', 'ico alpha' + (layer.inherit_alpha ? ' on' : ''));
    alpha.setAttribute('data-nosfx', '1');
    alpha.innerHTML = ALPHA;
    alpha.title = '继承透明度';
    alpha.addEventListener('click', function (e) {
      e.stopPropagation();
      toggle('inherit_alpha', 'layer.inherit');
    });
    row.appendChild(alpha);

    var inh = H('button', 'ico inherit' + (layer.alpha_locked ? ' on' : ''));
    inh.setAttribute('data-nosfx', '1');
    inh.innerHTML = kicon('inherit', 15);
    inh.title = '锁定透明度';
    inh.addEventListener('click', function (e) {
      e.stopPropagation();
      toggle('alpha_locked', 'layer.alpha');
    });
    row.appendChild(inh);

    row._refs = { eye: eye, caret: row.querySelector('.caret'), thumb: thumb,
                  nm: nm, sub: meta.lastChild, lock: lock, alpha: alpha, inh: inh };

    row.addEventListener('click', function () {
      if (self._suppressClick) return;
      if (self.multi) { self._togglePick(layer.id); return; }
      self._activeAt = { id: layer.id, at: Date.now() };
      self.setActive(layer.id);
      ctx.link.send('layer.select', { id: layer.id });
      if (KB.buzz) KB.buzz(6);
      if (KB.sfx) KB.sfx.play('layerstrip');
    });

    return row;
  };

  /* ---------------- 底部工具条 ---------------- */

  LayersPanel.prototype._bindFooter = function (bar) {
    var self = this;
    var acts = bar.querySelectorAll('button');
    for (var i = 0; i < acts.length; i++) {
      (function (btn) {
        var icon = ICON_FOR_OP[btn.getAttribute('data-op')];
        if (icon) {
          var label = btn.textContent;      // 先取文字，改完 innerHTML 就没了
          btn.innerHTML = kicon(icon, 20);
          btn.classList.add('icononly');
          btn.setAttribute('aria-label', label);
          btn.title = label;
        }
        btn.addEventListener('click', function () {
          var op = btn.getAttribute('data-op');
          var l = self.activeLayer();
          if (KB.buzz) KB.buzz(12);
          if (op === 'add') { self.ctx.link.send('layer.add', { kind: 'paintlayer' }); return; }
          if (op === 'group') { self.ctx.link.send('layer.add', { kind: 'grouplayer' }); return; }
          if (!l) { self.ctx.toast('先选一个图层'); return; }
          if (op === 'props') { self.showProps(l); return; }
          if (op === 'remove' && KB.sfx) KB.sfx.play('del');
          self.ctx.link.send('layer.op', { op: op, id: l.id });
        });
      })(acts[i]);
    }
  };

  /* ---------------- 长按拖动排序 ---------------- */

  // 380ms 长按才起拖：短按留给「选中」，横向/纵向一滑就取消，不影响列表滚动。
  // 起拖后把行提到 fixed 层跟着手指跑，原位置留一个等高空档，松手再整体重排。
  LayersPanel.prototype._bindDrag = function () {
    var self = this;
    var timer = null, row = null, startY = 0, startX = 0;
    var dragging = false, dragId = null, ph = null, line = null, grabDy = 0;
    var spot = null, wasParent = null;

    function cancelPress() {
      if (timer) { clearTimeout(timer); timer = null; }
      row = null;
    }

    function lineEl() {
      // render() 会清空列表，指示线得跟着重建
      if (!line || line.parentNode !== self.listEl) {
        line = H('div', 'dropline');
        self.listEl.appendChild(line);
      }
      return line;
    }

    function startDrag(r) {
      // 不能用 fixed：.drawer 自己带 transform，fixed 会以它为基准，行就跑偏了。
      // 改成相对 .layer-list 的 absolute，坐标全用内容坐标。
      var rect = r.getBoundingClientRect();
      var listRect = self.listEl.getBoundingClientRect();
      dragging = true;
      dragId = r._lid;
      wasParent = parentOf(r);   // 松手时靠它判断是「进组」还是「出组」
      grabDy = startY - rect.top;
      r.classList.add('dragging');
      r.style.position = 'absolute';
      r.style.left = '6px';
      r.style.right = '6px';
      r.style.top = (rect.top - listRect.top + self.listEl.scrollTop) + 'px';
      r.style.margin = '0';
      r.style.pointerEvents = 'none';
      ph = H('div', 'layer-ph');
      ph.style.height = rect.height + 'px';
      self.listEl.insertBefore(ph, r);
      self.listEl.classList.add('dragmode');
      if (KB.buzz) KB.buzz(16);
      if (KB.sfx) KB.sfx.play('drag');
    }

    function rowsForDrop() {
      var out = [];
      var kids = self.listEl.children;
      for (var i = 0; i < kids.length; i++) {
        if (kids[i]._lid && kids[i]._lid !== dragId) out.push(kids[i]);
      }
      return out;
    }

    // 用 depth 往上找父级：depth 是连续的，第一个 depth-1 的行就是它的组
    function parentOf(r) {
      var d = r._depth || 0;
      if (!d) return null;
      var p = r.previousElementSibling;
      while (p) {
        if (p._lid && (p._depth || 0) === d - 1) return p._lid;
        p = p.previousElementSibling;
      }
      return null;
    }

    function nextSibling(r) {
      var d = r._depth || 0;
      var n = r.nextElementSibling;
      while (n) {
        if (n._lid) {
          var nd = n._depth || 0;
          if (nd === d) return n._lid;
          if (nd < d) return null;
        }
        n = n.nextElementSibling;
      }
      return null;
    }

    function isCollapsed(r) {
      var c = r.querySelector('.caret');
      return !!(c && c.textContent === '\u25B8');
    }

    function computeSpot(y) {
      var rows = rowsForDrop();
      if (!rows.length) return null;
      var listTop = self.listEl.getBoundingClientRect().top - self.listEl.scrollTop;
      var rel = y - listTop;
      for (var i = 0; i < rows.length; i++) {
        var t = rows[i].offsetTop, h = rows[i].offsetHeight;
        // 组的下半段必须当场判成「进组」，不能先按中线挑一个目标行再判断。
        // 先挑目标行的话，手指刚过组的中线，目标就跳到下一行（空组后面
        // 通常紧跟一个根级图层），「进组」分支永远走不到——表现就是
        // 拖到组上没高亮、松手也没进去。
        // 上界一定要卡在行底：只写 rel > t + h/2 的话，组只要在列表第一行，
        // 手指拖到列表任何位置都还落在这个组的下半段里，永远判「进组」，
        // 拖出去就再也做不到。
        if (rows[i].classList.contains('grp') && rel > t + h * 0.5 && rel < t + h) {
          return { above: null, parent: rows[i]._lid, at: rows[i], after: true, into: true };
        }
        if (rel < t + h * 0.5) {
          return { above: rows[i]._lid, parent: parentOf(rows[i]), at: rows[i], after: false };
        }
      }
      // 落到最下面 = 真的最底（后端用「从底往上重新摞」实现，能表达最底）
      var last = rows[rows.length - 1];
      return { above: null, bottom: true, parent: parentOf(last), at: last, after: true };
    }

    function paintLine(s) {
      var el = lineEl();
      // 拖到组的下半段时整行描边，明确告诉用户「松手会放进这个组」，
      // 只画一条横线的话看不出来是插到组前面还是塞进组里。
      var kids = self.listEl.children;
      for (var i = 0; i < kids.length; i++) {
        if (kids[i]._intoOn) {
          kids[i]._intoOn = false;
          kids[i].style.boxShadow = '';
          kids[i].classList.remove('into-hint');
        }
      }
      if (s && s.into && s.at) {
        s.at._intoOn = true;
        s.at.style.boxShadow = 'inset 0 0 0 2px var(--acc, #4aa3ff)';
        s.at.classList.add('into-hint');
      }
      if (!s || !s.at) { el.classList.remove('on'); return; }
      var top = s.after ? (s.at.offsetTop + s.at.offsetHeight) : s.at.offsetTop;
      el.style.top = top + 'px';
      el.classList.add('on');
    }

    function onDown(e) {
      if (e.button != null && e.button !== 0) return;
      if (self.multi) return;          // 多选态只勾选，不拖动
      var r = e.target.closest ? e.target.closest('.layer') : null;
      if (!r || !r._lid) return;
      if (e.target.closest('button')) return;
      cancelPress();
      row = r; startY = e.clientY; startX = e.clientX;
      // 300ms 起拖、12px 容差：原来是 380ms/8px，真机上手指压一下的抖动就超过
      // 8px，长按必然在计时到点前被 cancelPress 掉，表现成「按一下只选中、拖不动」。
      timer = setTimeout(function () {
        timer = null;
        if (!row) return;
        startDrag(row);
        spot = computeSpot(startY);
        paintLine(spot);
      }, 300);
    }

    function onMove(e) {
      if (timer) {
        // 起拖前允许一点抖动，超了才当成「用户想滚列表」
        if (Math.abs(e.clientY - startY) > 12 || Math.abs(e.clientX - startX) > 12) cancelPress();
        return;
      }
      if (!dragging) return;
      e.preventDefault();
      var el = self.listEl.querySelector('.layer.dragging');
      if (el) {
        var listRect = self.listEl.getBoundingClientRect();
        el.style.top = (e.clientY - listRect.top + self.listEl.scrollTop - grabDy) + 'px';
      }
      spot = computeSpot(e.clientY);
      paintLine(spot);
    }

    function onUp(e) {
      cancelPress();
      if (!dragging) return;
      // 浏览器抢走手势（当成滚动/缩放）时是 pointercancel，不是用户松手。
      // 这时候不能提交，否则图层会被挪到一个用户根本没看见的位置。
      var cancelled = !!(e && e.type === 'pointercancel');
      dragging = false;
      var el = self.listEl.querySelector('.layer.dragging');
      if (el) {
        el.classList.remove('dragging');
        el.style.position = '';
        el.style.left = '';
        el.style.right = '';
        el.style.width = '';
        el.style.top = '';
        el.style.margin = '';
        el.style.pointerEvents = '';
      }
      if (ph && ph.parentNode) ph.parentNode.removeChild(ph);
      ph = null;
      self.listEl.classList.remove('dragmode');
      if (line) line.classList.remove('on');
      // 拖动结束浏览器还会补一个 click，别让它把图层又选中一遍
      self._suppressClick = true;
      setTimeout(function () { self._suppressClick = false; }, 80);

      var at = spot;
      spot = null;
      paintLine(null);   // 顺手清掉组高亮，免得残留到新列表上
      if (cancelled || !at) { self.render(); return; }
      self._localMove(dragId, at);
      self.render(true);
      self.ctx.link.send('param.set', {
        id: 'layer.move',
        v: { id: dragId, above: at.above || null, parent: at.parent || null, bottom: at.bottom ? 1 : 0 },
      });
      if (KB.buzz) KB.buzz(10);
      // 进组 / 出组 / 平级挪位，三种落点三种声音：闭着眼也知道图层去了哪
      if (KB.sfx) {
        var into = at.parent && at.parent !== wasParent;
        var outof = !at.parent && wasParent;
        KB.sfx.play(into ? 'into' : outof ? 'outof' : 'drop');
      }
    }

    this.listEl.addEventListener('pointerdown', onDown);
    // 长按用来起拖，不能让系统再弹「复制/粘贴」菜单把它顶掉
    this.listEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    // move/up 必须挂在 window 上：手指拖出列表边界再松手时，pointerup 的
    // target 不在 listEl 里，事件根本不冒泡过来，拖动状态就卡死在那儿，
    // 下一帧 render 复位 —— 看起来就是「长按完自己弹回去」。
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    // 双指捏合 -> 合并。跟长按拖动互斥：两指一落就取消长按。
    // 两指盖住的这一段行会像被捏住一样叠起来，松手就把它们并掉。
    var pinch = null;
    function clearPinchRows() {
      var rows = self.listEl.querySelectorAll('.layer.inpinch');
      for (var i = 0; i < rows.length; i++) {
        rows[i].classList.remove('inpinch');
        rows[i].style.transform = '';
        rows[i].style.zIndex = '';
        rows[i].style.opacity = '';
      }
    }
    function rowsBetween(y0, y1) {
      var top = Math.min(y0, y1), bot = Math.max(y0, y1);
      var out = [];
      var nodes = self.listEl.querySelectorAll('.layer');
      for (var i = 0; i < nodes.length; i++) {
        var r = nodes[i].getBoundingClientRect();
        if (r.bottom > top && r.top < bot) out.push(nodes[i]);
      }
      return out;
    }
    this.listEl.addEventListener('touchstart', function (e) {
      if (!e.touches || e.touches.length !== 2) return;
      cancelPress();
      if (dragging) return;
      var t0 = e.touches[0], t1 = e.touches[1];
      var rows = rowsBetween(t0.clientY, t1.clientY).filter(function (el) {
        // 组不能直接参与合并（后端只并同级叶层），留着会把整段卡住
        var list = self.data.list || [];
        for (var i = 0; i < list.length; i++) if (list[i].id === el._lid) return !list[i].group;
        return true;
      });
      // 只取与第一行同深度的连续段：跨进组里/出组时后端会因为是不同父级直接拒绝
      var run = [], baseDepth = null;
      for (var ri = 0; ri < rows.length; ri++) {
        var lid = rows[ri]._lid, lv = null, llist = self.data.list || [];
        for (var li = 0; li < llist.length; li++) if (llist[li].id === lid) { lv = llist[li]; break; }
        if (!lv) continue;
        var dep = lv.depth || 0;
        if (baseDepth == null) baseDepth = dep;
        if (dep !== baseDepth) break;
        run.push(rows[ri]);
      }
      rows = run;
      pinch = {
        d0: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
        done: false, rows: rows, ratio: 1,
        rowH: rows.length ? (rows[0].offsetHeight || 50) : 50,
      };
      // 两指之间的行先叠起来，跟着指距越捏越紧，让「这段要被合并」看得见
      if (rows.length > 1) {
        for (var i = 0; i < rows.length; i++) {
          rows[i].classList.add('inpinch');
          rows[i].style.zIndex = String(20 - i);
        }
      }
      self.listEl.classList.add('pinching');
    }, { passive: true });

    this.listEl.addEventListener('touchmove', function (e) {
      // 已经长按起拖：手指的位移必须归拖动逻辑，否则浏览器把它当成列表滚动，
      // 直接 pointercancel 掉整条指针序列 —— 手机上就是「长按松手前一动就废」。
      if (dragging) { if (e.cancelable) e.preventDefault(); return; }
      if (!pinch || pinch.done || !e.touches || e.touches.length !== 2) return;
      var t0 = e.touches[0], t1 = e.touches[1];
      var d = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      if (pinch.d0 < 26) return;
      // 行距跟着指距走：捏到多紧就叠多紧，松手才真正合并
      var ratio = Math.max(0.1, Math.min(1, d / pinch.d0));
      pinch.ratio = ratio;
      if (pinch.rows.length > 1) {
        for (var i = 1; i < pinch.rows.length; i++) {
          var off = -i * pinch.rowH * (1 - ratio) * 0.92;
          pinch.rows[i].style.transform = 'translateY(' + off.toFixed(1) + 'px)';
          // 压到底下的层同步变暗，一眼能看出「这几层叠成一份了」
          pinch.rows[i].style.opacity = String(Math.max(0.35, 1 - i * 0.22 * (1 - ratio) * 2));
        }
      }
      if (ratio < 0.64 && e.cancelable) e.preventDefault();
    }, { passive: false });

    this.listEl.addEventListener('touchend', function (e) {
      if (!e.touches || e.touches.length < 2) {
        var p = pinch;
        // 松手那一刻才合并：捏的过程只是把这几个图层压到一起
        // 只盖住一行时也放行，交给 _pinchMerge 退回「当前层 + 下一层」
        if (p && !p.done && p.ratio < 0.64 && p.rows.length >= 1) {
          p.done = true;
          var ids = [];
          p.rows.forEach(function (el) { if (el._lid) ids.push(el._lid); });
          self.listEl.classList.remove('pinching');
          self._pinchMerge(ids);
        }
        pinch = null;
        clearPinchRows();
        self.listEl.classList.remove('pinching');
      }
    });
    this.listEl.addEventListener('touchcancel', function () {
      pinch = null;
      clearPinchRows();
      self.listEl.classList.remove('pinching');
    });
  };

  // 松手先本地重排，不等后端回包 —— 等的话要 100ms 才动，手感是「卡一下」
  LayersPanel.prototype._localMove = function (id, spot) {
    var list = (this.data.list || []).slice();
    var i = -1;
    for (var k = 0; k < list.length; k++) if (list[k].id === id) { i = k; break; }
    if (i < 0) return;
    var d0 = list[i].depth || 0;
    // 拖组要连子孙一起搬，否则子层会留在原地变孤儿
    var block = [list[i]];
    for (var j = i + 1; j < list.length; j++) {
      if ((list[j].depth || 0) <= d0) break;
      block.push(list[j]);
    }
    for (var b = 0; b < block.length; b++) {
      var at = list.indexOf(block[b]);
      if (at >= 0) list.splice(at, 1);
    }
    var pDepth = 0;
    if (spot.parent) {
      for (var m = 0; m < list.length; m++) {
        if (list[m].id === spot.parent) { pDepth = (list[m].depth || 0) + 1; break; }
      }
    }
    var delta = pDepth - d0;
    if (delta) {
      for (var n = 0; n < block.length; n++) block[n].depth = (block[n].depth || 0) + delta;
    }
    var ins = list.length;
    if (spot.into && spot.parent) {
      // 进组：本地预览要插在组行正下方第一格。落到列表末尾的话，
      // 松手那一瞬间会看到「图层跑到最底、缩进还特别深」，要等服务器
      // 回读才纠正——看起来就像归属关系错了。
      var gi = -1;
      for (var q3 = 0; q3 < list.length; q3++) if (list[q3].id === spot.parent) { gi = q3; break; }
      ins = gi >= 0 ? gi + 1 : list.length;
    } else if (spot.bottom) {
      ins = list.length;
      if (spot.parent) {
        var pi = -1;
        for (var q2 = 0; q2 < list.length; q2++) if (list[q2].id === spot.parent) { pi = q2; break; }
        if (pi >= 0) {
          var pd = (list[pi].depth || 0) + 1;
          ins = pi + 1;
          while (ins < list.length && (list[ins].depth || 0) >= pd) ins++;
        }
      }
    } else if (spot.above) {
      for (var q = 0; q < list.length; q++) if (list[q].id === spot.above) { ins = q; break; }
    }
    list.splice.apply(list, [ins, 0].concat(block));
    this.data.list = list;
  };

  /* ---------------- 弹层 ---------------- */

  LayersPanel.prototype.showModes = function (layer) {
    var ctx = this.ctx;
    var groups = ctx.pickModes();

    var box = document.createElement('div');
    box.appendChild(H('h3', null, '混合模式'));

    var search = document.createElement('input');
    search.type = 'text';
    search.className = 'searchin';
    search.placeholder = '搜索，共 ' + groups.reduce(function (n, g) { return n + g.items.length; }, 0) + ' 个';
    box.appendChild(search);

    var wrap = H('div', 'modegroups');
    box.appendChild(wrap);

    function paint(kw) {
      wrap.innerHTML = '';
      var any = false;
      groups.forEach(function (g) {
        var items = g.items.filter(function (m) {
          if (!kw) return true;
          return (m.label || '').toLowerCase().indexOf(kw) >= 0 ||
                 (m.id || '').toLowerCase().indexOf(kw) >= 0;
        });
        if (!items.length) return;
        any = true;
        wrap.appendChild(H('div', 'grouphd', g.name));
        var grid = H('div', 'modes');
        items.forEach(function (m) {
          var btn = H('div', 'mode' + (m.id === layer.mode ? ' on' : ''), m.label);
          btn.addEventListener('click', function () {
            ctx.link.send('layer.mode', { id: layer.id, v: m.id });
            ctx.sheet.close();
            if (KB.buzz) KB.buzz(10);
          });
          grid.appendChild(btn);
        });
        wrap.appendChild(grid);
      });
      if (!any) wrap.appendChild(H('div', 'dhint', '没有匹配的模式'));
    }

    search.addEventListener('input', function () {
      paint(search.value.trim().toLowerCase());
    });
    paint('');
    ctx.sheet.open(box);
    if (KB.buzz) KB.buzz(6);
  };

  LayersPanel.prototype.showProps = function (layer) {
    var ctx = this.ctx;
    var box = document.createElement('div');

    var nameField = H('div', 'field');
    nameField.appendChild(H('label', null, '名称'));
    var input = document.createElement('input');
    input.type = 'text';
    input.value = layer.name || '';
    input.addEventListener('change', function () {
      ctx.link.send('layer.rename', { id: layer.id, v: input.value });
    });
    nameField.appendChild(input);
    box.appendChild(nameField);

    var info = H('div', 'field');
    info.appendChild(H('label', null, '不透明度'));
    info.appendChild(H('div', 'v', layer.opacity + '%'));
    box.appendChild(info);

    var info2 = H('div', 'field');
    info2.appendChild(H('label', null, '混合模式'));
    info2.appendChild(H('div', 'v', ctx.modeLabel(layer.mode)));
    box.appendChild(info2);

    box.appendChild(H('h3', null, '开关'));
    var toggles = H('div', 'rowbtns');
    [['锁定图层', 'layer.locked', 'locked'], ['锁定透明度', 'layer.alpha', 'alpha_locked'],
     ['继承透明度', 'layer.inherit', 'inherit_alpha']].forEach(function (spec) {
      var b = H('button', spec[2] == 'locked' ? '' : '', spec[0]);
      if (layer[spec[2]]) b.style.color = '#4a9eff';
      b.addEventListener('click', function () {
        ctx.link.send(spec[1], { id: layer.id, v: !layer[spec[2]] });
        if (KB.buzz) KB.buzz(12);
      });
      toggles.appendChild(b);
    });
    box.appendChild(toggles);

    box.appendChild(H('h3', null, '操作'));
    var ops = H('div', 'rowbtns');
    [['上移', 'raise', ''], ['下移', 'lower', ''], ['复制', 'duplicate', ''],
     ['合并', 'merge', ''], ['删除', 'remove', 'danger']].forEach(function (spec) {
      var b = H('button', spec[2], spec[0]);
      b.addEventListener('click', function () {
        ctx.link.send('layer.op', { op: spec[1], id: layer.id });
        if (spec[1] === 'remove') ctx.sheet.close();
        if (KB.buzz) KB.buzz(12);
      });
      ops.appendChild(b);
    });
    box.appendChild(ops);

    ctx.sheet.open(box);
  };

  window.KB = window.KB || {};
  KB.LayersPanel = LayersPanel;
})();
