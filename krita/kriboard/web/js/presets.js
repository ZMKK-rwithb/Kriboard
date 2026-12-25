/* 笔刷预设目录：只在编辑态、点笔刷板某个格子时打开。
   标签是电脑端资源库里的 tag，网格是 56px 缩略图，点一根就把这个槽绑上去。 */

(function () {
  'use strict';

  var H = KB.H;

  function PresetPicker(dom, ctx) {
    this.drawer = dom.drawer;
    this.scrim = dom.scrim;
    this.titleEl = dom.title;
    this.tagsEl = dom.tags;
    this.gridEl = dom.grid;
    this.delBtn = dom.del;
    this.ctx = ctx;

    this.open_ = false;
    this.busy = false;
    this.data = null;
    this.tags = [];
    this.items = [];
    this.live = null;      // 电脑当前正在用的预设
    this.current = null;   // 这个格子已经绑的预设
    this.tag = '';
    this.cb = null;
    this.slot = -1;

    var self = this;
    dom.close.addEventListener('click', function () { self.cancel(); });
    dom.refresh.addEventListener('click', function () { self.reload(true); });
    dom.del.addEventListener('click', function () { self.clear(); });
    // 触摸打开时浏览器会在 pointerup 之后补一个合成 click，落点正好是刚变活的遮罩，
    // 抽屉会被自己关掉。开头 400ms 内不认遮罩的关闭。
    dom.scrim.addEventListener('click', function () {
      if (!self.open_) return;
      if (Date.now() - (self.openedAt || 0) < 400) return;
      self.close();
    });
  }

  PresetPicker.prototype.openPick = function (slot, current, cb, title) {
    this.slot = slot;
    this.cb = cb;
    this.current = current || null;
    this.titleEl.textContent = title || ('第 ' + (slot + 1) + ' 格');
    this.delBtn.style.display = current ? '' : 'none';
    if (this.ctx.closeLayers) this.ctx.closeLayers();
    this.openedAt = Date.now();
    this.open_ = true;
    this.drawer.classList.add('on');
    this.scrim.classList.add('on');
    if (KB.buzz) KB.buzz(8);
    if (this.data) this.adopt(this.data);
    else this.reload(false);
  };

  PresetPicker.prototype.close = function () {
    this.open_ = false;
    this.drawer.classList.remove('on');
    this.scrim.classList.remove('on');
    this.cb = null;
  };

  PresetPicker.prototype.cancel = function () {
    this.close();
  };

  PresetPicker.prototype.clear = function () {
    var cb = this.cb;
    this.close();
    if (cb) cb(null);
    if (KB.buzz) KB.buzz(20);
  };

  PresetPicker.prototype.adopt = function (data) {
    this.data = data;
    this.tags = data.tags || [];
    this.items = data.items || [];
    this.live = data.cur || null;
    if (this.tag && this.tags.indexOf(this.tag) < 0) this.tag = '';
    this.renderTags();
    this.renderGrid();
  };

  PresetPicker.prototype.reload = function (force) {
    var self = this;
    if (this.busy) return;
    this.busy = true;
    this.gridEl.innerHTML = '<div class="pempty">读取中…</div>';
    KB.loadPresets(force).then(function (data) {
      self.busy = false;
      self.adopt(data);
    }).catch(function () {
      self.busy = false;
      self.gridEl.innerHTML = '<div class="pempty">读取失败，点右上角刷新重试</div>';
    });
  };

  PresetPicker.prototype.renderTags = function () {
    var self = this;
    this.tagsEl.innerHTML = '';
    var list = [''].concat(this.tags);
    list.forEach(function (t) {
      var b = H('button', 'chip' + (self.tag === t ? ' on' : ''), t || '全部');
      b.addEventListener('click', function () {
        if (self.tag === t) return;
        self.tag = t;
        self.renderTags();
        self.renderGrid();
        var on = self.tagsEl.querySelector('.chip.on');
        if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });
        if (KB.buzz) KB.buzz(6);
      });
      self.tagsEl.appendChild(b);
    });
  };

  PresetPicker.prototype.renderGrid = function () {
    var self = this;
    this.gridEl.innerHTML = '';
    var list = this.items.filter(function (it) {
      if (!self.tag) return true;
      return (it.tags || []).indexOf(self.tag) >= 0;
    });
    if (!list.length) {
      this.gridEl.innerHTML = '<div class="pempty">这个标签下没有预设</div>';
      return;
    }
    list.forEach(function (it) {
      var cls = 'pitem';
      if (it.name === self.current) cls += ' on';
      else if (it.name === self.live) cls += ' live';
      var b = H('div', cls);
      b.setAttribute('data-n', it.name);
      if (it.thumb) {
        var im = document.createElement('img');
        im.src = it.thumb;
        im.alt = '';
        im.decoding = 'async';
        b.appendChild(im);
      } else {
        b.appendChild(H('div', 'pthumb-ph'));
      }
      b.appendChild(H('span', 'pnm', it.name));
      b.addEventListener('click', function () { self.use(it); });
      self.gridEl.appendChild(b);
    });
  };

  PresetPicker.prototype.use = function (it) {
    var cb = this.cb;
    this.close();
    if (cb) cb(it.name);
    if (KB.buzz) KB.buzz(14);
    if (KB.sfx) KB.sfx.play('brushboard');
  };

  KB.PresetPicker = PresetPicker;
  KB.PresetsPanel = PresetPicker;
})();
