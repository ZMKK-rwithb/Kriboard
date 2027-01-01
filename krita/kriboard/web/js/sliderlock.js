/* 设置页滑条防误触对焦锁（web/js/sliderlock.js · v2 真机 touchstart 版）
   用户原话要求：在设置页面往上下滑时，手指碰到滑条不能把滑条数值改成一开始碰到它的位置；
   只有明确想左右滑的时候，才允许改变滑条数值。

   为什么 v1 在真机上失效：v1 只在 pointerdown 上 preventDefault，而 Android Chrome / WebView
   的原生 <input type="range"> 是通过 touchstart / touchmove 原生触控管线处理的，取消 pointerdown
   拦不住原生 range 在落指瞬间把 thumb 跳到触点。

   v2 三重保险：
   1) 在 document capture 阶段监听 touchstart（{ passive:false }）并 preventDefault + stopPropagation。
      按 DOM Touch 规范，touchstart 被取消后，这次触控序列的原生默认行为（含原生 range 跳值、
      滚动、click 合成）全部被浏览器取消——原生 range 根本收不到这次触控。
   2) 自己接管手势方向判定：
      - 按下后处于「待定」状态（死区 8px），一碰不会改任何数值；
      - 手指先纵向走（|dy| 占优）→ 进入「滚页面」模式：直接 1:1 滚设置页 .setbody.scrollTop（带轻微惯性），
        滑条数值从头到尾保持原值；
      - 手指先横向走（|dx| 占优）→ 进入「滑滑条」模式：滑块点亮白环对焦态（.kb-sliding），
        按「当前值 + 锁定后相对位移」平滑增减（绝不跳到触点 X 的位置），松手时只发一次 change 保存；
      - 原地轻点没滑动的，松手也不改值（只有明确左右滑才会改数值，完全符合用户意图）。
   3) 捕获阶段 input/change 看门狗：只要不是我们自己的代码写入而原生控件想把数值改掉
      （比如某些老旧 WebView 怪癖），立即把 el.value 恢复成按下前的值并拦截事件——设置页的
      标签读数、实时预览、保存回调一个字都不会收到变化。 */

(function () {
  'use strict';

  var SLOP = 8;
  var gesture = null;
  var byCode = false;

  function emitInput(el) {
    byCode = true;
    try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { /* 忽略 */ }
    byCode = false;
  }
  function emitChange(el) {
    byCode = true;
    try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) { /* 忽略 */ }
    byCode = false;
  }

  /* 看门狗：非我方写入的数值变化一律恢复并吞掉（只在手势进行中启用） */
  document.addEventListener('input', function (e) {
    if (gesture && e.target === gesture.el && !byCode) {
      try { e.stopImmediatePropagation(); } catch (err) {}
      if (e.preventDefault) e.preventDefault();
      gesture.el.value = gesture.lastGood;
    }
  }, true);
  document.addEventListener('change', function (e) {
    if (gesture && e.target === gesture.el && !byCode) {
      try { e.stopImmediatePropagation(); } catch (err) {}
      if (e.preventDefault) e.preventDefault();
      gesture.el.value = gesture.lastGood;
    }
  }, true);

  function isSettingRange(t) {
    return t && t.tagName === 'INPUT' && t.type === 'range' && t.closest && !!t.closest('.setpage');
  }

  function begin(el, cx, cy, id) {
    if (gesture) return false;
    var sc = el.closest('.setbody') || el.parentElement;
    gesture = {
      el: el, id: id,
      val0: Number(el.value) || 0,
      lastGood: el.value,
      min: Number(el.min || 0), max: Number(el.max || 100), step: Number(el.step || 1) || 1,
      sx: cx, sy: cy,
      lockX: 0, lockY: 0,
      valAtLock: Number(el.value) || 0,
      scroll0: sc ? sc.scrollTop : 0,
      sc: sc,
      mode: 'pending',
      lastY: cy, lastT: (window.performance && performance.now) ? performance.now() : Date.now(),
      vy: 0
    };
    attachTouchMove();
    return true;
  }

  function moveTo(cx, cy, evObj) {
    if (!gesture) return;
    var dx = cx - gesture.sx, dy = cy - gesture.sy;
    var adx = Math.abs(dx), ady = Math.abs(dy);

    if (gesture.mode === 'pending') {
      if (ady >= SLOP && ady >= adx * 0.95) {
        gesture.mode = 'scroll';
        gesture.lockY = cy;
        gesture.scroll0 = gesture.sc ? gesture.sc.scrollTop : 0;
        gesture.lastY = cy;
        gesture.lastT = (window.performance && performance.now) ? performance.now() : Date.now();
      } else if (adx >= SLOP && adx > ady) {
        gesture.mode = 'slide';
        gesture.lockX = cx;
        gesture.valAtLock = Number(gesture.el.value) || gesture.val0;
        gesture.el.classList.add('kb-sliding');
      }
    }

    if (gesture.mode === 'scroll') {
      if (gesture.sc) gesture.sc.scrollTop = gesture.scroll0 - (cy - gesture.lockY);
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      var dt = Math.max(1, now - gesture.lastT);
      gesture.vy = 0.7 * gesture.vy + 0.3 * ((cy - gesture.lastY) / dt);
      gesture.lastY = cy; gesture.lastT = now;
      if (evObj && evObj.cancelable) evObj.preventDefault();
    } else if (gesture.mode === 'slide') {
      var r = gesture.el.getBoundingClientRect();
      var w = Math.max(40, r.width - 24);
      var next = gesture.valAtLock + ((cx - gesture.lockX) / w) * (gesture.max - gesture.min);
      next = Math.max(gesture.min, Math.min(gesture.max, next));
      var stepped = gesture.min + Math.round((next - gesture.min) / gesture.step) * gesture.step;
      stepped = Math.round(stepped * 1000) / 1000;
      if (Number(gesture.el.value) !== stepped) {
        gesture.el.value = String(stepped);
        emitInput(gesture.el);
      }
      if (evObj && evObj.cancelable) evObj.preventDefault();
    }
  }

  var touchLisOn = false;
  function attachTouchMove() {
    if (touchLisOn) return;
    touchLisOn = true;
    document.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    document.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
    document.addEventListener('touchcancel', onTouchCancel, { passive: false, capture: true });
  }
  function detachTouchMove() {
    if (!touchLisOn) return;
    touchLisOn = false;
    document.removeEventListener('touchmove', onTouchMove, true);
    document.removeEventListener('touchend', onTouchEnd, true);
    document.removeEventListener('touchcancel', onTouchCancel, true);
  }

  function endGesture(cancelled, cancelledByTouch) {
    if (!gesture) return;
    var el = gesture.el, mode = gesture.mode, sc = gesture.sc, vy = gesture.vy;
    var lastGood = gesture.lastGood;
    gesture = null;
    detachTouchMove();
    el.classList.remove('kb-sliding');

    // 无论哪种结束，只要不是横向滑模式，强制把数值确保回原始值（看门狗双保险）
    if (mode !== 'slide') el.value = lastGood;

    if (cancelled || cancelledByTouch) return;
    if (mode === 'slide') {
      emitChange(el);
    } else if (mode === 'scroll' && sc) {
      // 小幅顺滑惯性滚动，让设置页像原生一样跟手
      var vel = vy; // px/ms，手指向上滑 vel 为负 → scrollTop 继续增加
      if (Math.abs(vel) > 0.25) {
        var startScroll = sc.scrollTop, startAt = (window.performance && performance.now) ? performance.now() : Date.now();
        var stepAnim = function () {
          var now = (window.performance && performance.now) ? performance.now() : Date.now();
          var dt = now - startAt;
          if (dt > 260 || gesture) { return; }
          var remain = vel * 160 * Math.exp(-dt / 90);
          sc.scrollTop = startScroll + remain;
          if (Math.abs(remain) > 0.5) requestAnimationFrame(stepAnim);
        };
        requestAnimationFrame(stepAnim);
      }
    }
  }

  function findTouch(list, id) {
    if (!list) return null;
    for (var i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
    return null;
  }

  /* ---------- 真机触控：touchstart / touchmove / touchend（非被动，拦截原生） ---------- */
  document.addEventListener('touchstart', function (e) {
    var t = e.target;
    if (!isSettingRange(t)) return;
    if (e.touches && e.touches.length > 1) {
      // 第二根手指上来：取消当前滑条手势，恢复数值
      if (gesture) endGesture(true);
      return;
    }
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    var touch = e.changedTouches[0];
    begin(t, touch.clientX, touch.clientY, touch.identifier);
  }, { passive: false, capture: true });

  function onTouchMove(e) {
    if (!gesture) { detachTouchMove(); return; }
    if (e.cancelable) e.preventDefault();
    var tc = findTouch(e.changedTouches, gesture.id) || findTouch(e.touches, gesture.id);
    if (!tc) return;
    moveTo(tc.clientX, tc.clientY, e);
  }

  function onTouchEnd(e) {
    if (!gesture) { detachTouchMove(); return; }
    if (findTouch(e.changedTouches, gesture.id)) endGesture(false, false);
  }

  function onTouchCancel() {
    if (gesture) endGesture(true, false);
    else detachTouchMove();
  }

  /* ---------- 鼠标（桌面浏览器 / Krita 内置） ---------- */
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'mouse') return; // 触摸统一由上面的 TouchEvent 管线接管，避免双触发
    if (!isSettingRange(e.target)) return;
    if (e.button !== 0) return;
    if (e.cancelable) e.preventDefault();
    e.stopPropagation();
    begin(e.target, e.clientX, e.clientY, 'mouse');
  }, true);

  document.addEventListener('mousedown', function (e) {
    if (isSettingRange(e.target) && gesture) {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  window.addEventListener('pointermove', function (e) {
    if (!gesture || gesture.id !== 'mouse') return;
    moveTo(e.clientX, e.clientY, e);
  }, true);

  window.addEventListener('pointerup', function (e) {
    if (!gesture || gesture.id !== 'mouse') return;
    endGesture(false, false);
  }, true);

  window.addEventListener('blur', function () { if (gesture) endGesture(true, false); });
})();
