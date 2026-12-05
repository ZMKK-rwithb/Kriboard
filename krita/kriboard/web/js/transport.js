/* 与 Krita 插件的连接层：WebSocket、自动重连、延迟测量、发送节流 */

(function () {
  'use strict';

  function Throttle(intervalMs, sender) {
    this.ms = intervalMs;
    this.sender = sender;
    this.last = 0;
    this.timer = null;
    this.value = undefined;
    this.dirty = false;
  }

  // 高频流：最多每 ms 发一次，且永远发最新值，不排队。
  Throttle.prototype.push = function (value) {
    this.value = value;
    this.dirty = true;
    var now = Date.now();
    if (now - this.last >= this.ms) {
      this._fire();
    } else if (!this.timer) {
      var self = this;
      this.timer = setTimeout(function () { self.timer = null; self._fire(); }, this.ms - (now - this.last));
    }
  };

  Throttle.prototype._fire = function () {
    if (!this.dirty) return;
    this.dirty = false;
    this.last = Date.now();
    this.sender(this.value);
  };

  Throttle.prototype.flush = function () {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.dirty) this._fire();
  };

  function Link() {
    this.ws = null;
    this.handlers = {};
    this.seq = 1;
    this.pending = new Map();
    this.rtt = 0;
    this.connected = false;
    this.mock = false;
    this.modes = null;
    this.lastPing = 0;
    this.retry = 0;
    this.manualClose = false;
    this.retryTimer = null;
    this.openTimer = null;
  }

  Link.prototype.on = function (type, fn) {
    (this.handlers[type] = this.handlers[type] || []).push(fn);
    return this;
  };

  Link.prototype.emit = function (type, data) {
    var list = this.handlers[type] || [];
    for (var i = 0; i < list.length; i++) {
      try { list[i](data); } catch (e) { console.error(e); }
    }
  };

  Link.prototype.connect = function () {
    var self = this;
    var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    var url = proto + '//' + location.host + '/ws';
    clearTimeout(this.retryTimer);
    clearTimeout(this.openTimer);
    var ws;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      this._retry();
      return;
    }
    this.ws = ws;
    // 6 秒还没握手就主动关掉：地址不对时浏览器可能一直挂在 CONNECTING，
    // 不主动断的话调用方永远等不到 close，用户只能干瞪眼
    this.openTimer = setTimeout(function () {
      if (!self.connected && self.ws && self.ws.readyState !== 1) {
        try { self.ws.close(); } catch (e) { /* 忽略 */ }
      }
    }, 6000);
    ws.onopen = function () {
      if (self.ws !== ws) return;      // 上一轮遗留的连接，晚到的 open 不算数
      clearTimeout(self.openTimer);
      self.connected = true;
      self.retry = 0;
      self.send('hello', {});
      self.emit('open', {});
      self._pingLoop();
    };
    ws.onclose = function () {
      if (self.ws !== ws) return;      // 同上，别让旧连接的 close 把新连接的状态打掉
      clearTimeout(self.openTimer);
      // 只有「刚才还连着」这一下才算掉线。重连失败的每一次 onclose 都不算 ——
      // 否则 Krita 一关，每隔 0.4~3 秒就报一次掉线，声音会一直响下去。
      var was = self.connected;
      self.connected = false;
      self.emit('close', { manual: self.manualClose, wasConnected: was });
      if (!self.manualClose) self._retry();
    };
    ws.onerror = function () { /* onclose 会接手 */ };
    ws.onmessage = function (ev) {
      var msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || !msg.t) return;
      if (msg.t === 'pong') {
        if (msg.ts) self.rtt = Math.max(0, Date.now() - msg.ts);
        self.emit('rtt', self.rtt);
        return;
      }
      if (msg.t === 'welcome') { self.mock = !!msg.mock; self.modes = msg.modes || []; }
      if (msg.t === 'ack' && msg.id != null) {
        var waiter = self.pending.get(msg.id);
        if (waiter) {
          self.pending.delete(msg.id);
          msg.ok ? waiter.resolve(msg.ret) : waiter.reject(new Error(msg.err || '失败'));
        }
        return;
      }
      self.emit(msg.t, msg);
    };
  };

  Link.prototype._retry = function () {
    var self = this;
    if (this.manualClose) return;
    this.retry = Math.min(this.retry + 1, 8);
    var wait = Math.min(400 * this.retry, 3000);
    this.emit('retry', { wait: wait, n: this.retry });
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(function () {
      if (!self.connected && !self.manualClose) self.connect();
    }, wait);
  };

  // 用户主动掐断：不再重试，也不再等那个 6 秒超时
  Link.prototype.abort = function () {
    this.manualClose = true;
    this.retry = 0;
    clearTimeout(this.retryTimer);
    clearTimeout(this.openTimer);
    var ws = this.ws;
    this.ws = null;
    this.connected = false;
    if (ws) { try { ws.close(); } catch (e) { /* 忽略 */ } }
    this.emit('close', { manual: true, wasConnected: false });
  };

  Link.prototype.resume = function () {
    this.manualClose = false;
    this.retry = 0;
    this.connect();
  };

  Link.prototype._pingLoop = function () {
    var self = this;
    if (this._ping) clearInterval(this._ping);
    this._ping = setInterval(function () {
      if (self.connected) self.send('ping', { ts: Date.now() });
    }, 2000);
  };

  // 高频、可丢、不需要回执
  Link.prototype.send = function (op, args) {
    if (!this.connected || !this.ws) return false;
    try {
      this.ws.send(JSON.stringify({ op: op, args: args || {} }));
      return true;
    } catch (e) { return false; }
  };

  // 需要回执的指令
  Link.prototype.cmd = function (op, args, timeoutMs) {
    var self = this;
    return new Promise(function (resolve, reject) {
      if (!self.connected) return reject(new Error('未连接'));
      var id = self.seq++;
      var timer = setTimeout(function () {
        self.pending.delete(id);
        reject(new Error('超时'));
      }, timeoutMs || 4000);
      self.pending.set(id, {
        resolve: function (v) { clearTimeout(timer); resolve(v); },
        reject: function (e) { clearTimeout(timer); reject(e); },
      });
      try {
        self.ws.send(JSON.stringify({ op: op, id: id, args: args || {} }));
      } catch (e) {
        clearTimeout(timer);
        self.pending.delete(id);
        reject(e);
      }
    });
  };

  window.KB = window.KB || {};
  window.KB.Link = Link;
  window.KB.Throttle = Throttle;
})();
