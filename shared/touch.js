'use strict';

// 三个游戏共用的触屏支持：
//   - TouchControls.isTouch：是否为触屏设备
//   - TouchControls.setupPage()：竖屏提示、首次触摸自动全屏并锁定横屏、禁止页面缩放与滚动
//   - TouchControls.createPad(opts)：虚拟摇杆 + 按键（DOM 叠加层，支持多点触控）
const TouchControls = (() => {
  // 以“主要指针是手指且支持触摸”判断：手机、平板为触屏；带触摸屏的笔记本仍按键鼠设备处理
  const isTouch = (typeof window !== 'undefined') && navigator.maxTouchPoints > 0
    && (!window.matchMedia || window.matchMedia('(pointer: coarse)').matches);

  const CSS = `
    .tc-root { position: fixed; inset: 0; pointer-events: none; z-index: 50; touch-action: none;
      -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; display: none;
      font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif; }
    .tc-root.show { display: block; }
    .tc-stick { position: absolute; pointer-events: auto; touch-action: none; border-radius: 50%;
      background: radial-gradient(rgba(255,255,255,0.10), rgba(255,255,255,0.04)); border: 2px solid rgba(255,255,255,0.22); }
    .tc-knob { position: absolute; left: 50%; top: 50%; width: 42%; height: 42%; margin: -21% 0 0 -21%; border-radius: 50%;
      background: radial-gradient(rgba(255,240,200,0.55), rgba(255,220,150,0.25)); border: 2px solid rgba(255,230,170,0.6);
      transition: transform 0.05s; }
    .tc-btn { position: absolute; pointer-events: auto; touch-action: none; border-radius: 50%; display: flex;
      align-items: center; justify-content: center; color: rgba(255,255,255,0.9); font-weight: bold;
      background: radial-gradient(rgba(60,55,80,0.55), rgba(20,18,30,0.45)); border: 2px solid rgba(255,255,255,0.28);
      text-shadow: 0 1px 2px #000; box-sizing: border-box; }
    .tc-btn.on { background: radial-gradient(rgba(255,210,110,0.7), rgba(140,100,30,0.55)); border-color: rgba(255,225,150,0.9); }
    .tc-btn.primary { border-color: rgba(255,210,120,0.55); }
    .tc-top { position: absolute; top: 1.5vh; left: 50%; transform: translateX(-50%); display: flex; gap: 1.2vh; pointer-events: none; }
    .tc-top .tc-btn { position: relative; border-radius: 1.2vh; min-width: 8vh; height: 7vh; padding: 0 1.4vh; font-size: 3vh; }
    .tc-rotate { position: fixed; inset: 0; z-index: 100; display: none; align-items: center; justify-content: center; flex-direction: column;
      background: #0c0b12; color: #ffd980; font: bold 20px "Microsoft YaHei", sans-serif; text-align: center; gap: 14px; }
    .tc-rotate span { font-size: 56px; display: inline-block; animation: tc-rot 1.6s ease-in-out infinite; }
    @keyframes tc-rot { 0%, 30% { transform: rotate(0); } 60%, 100% { transform: rotate(-90deg); } }
    @media (orientation: portrait) and (pointer: coarse) { .tc-rotate { display: flex; } }
  `;

  let styled = false;
  function injectStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function setupPage() {
    injectStyle();
    const rot = document.createElement('div');
    rot.className = 'tc-rotate';
    rot.innerHTML = '<span>📱</span>请把手机横过来玩';
    document.body.appendChild(rot);
    if (!isTouch) return;
    // 阻止双击缩放、双指缩放页面、下拉刷新等浏览器手势
    document.documentElement.style.touchAction = 'none';
    document.body.style.overscrollBehavior = 'none';
    document.addEventListener('gesturestart', e => e.preventDefault());
    document.addEventListener('dblclick', e => e.preventDefault());
    // 首次触摸时尝试全屏并锁定横屏（安卓浏览器支持；iOS 需要“添加到主屏幕”）
    const goFull = () => {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req && !document.fullscreenElement && !document.webkitFullscreenElement) {
        try {
          const r = req.call(el, { navigationUI: 'hide' });
          if (r && r.then) {
            r.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
          }
        } catch { /* 不支持全屏时忽略 */ }
      }
    };
    window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') goFull(); }, { once: true, capture: true });
  }

  /**
   * opts:
   *   stick:   { left, right, up, down }  摇杆四个方向对应的动作名（null 表示不使用）
   *   buttons: [{ action, label, x, y, size, primary }]  x / y 为距离右下角的偏移，单位 vh
   *   top:     [{ action, label }]  顶部中间的小按钮
   *   onDown(action) / onUp(action)
   */
  function createPad(opts) {
    injectStyle();
    const root = document.createElement('div');
    root.className = 'tc-root';
    document.body.appendChild(root);
    const held = new Set();
    const down = a => {
      if (!a || held.has(a)) return;
      held.add(a);
      opts.onDown(a);
    };
    const up = a => {
      if (!a || !held.has(a)) return;
      held.delete(a);
      opts.onUp(a);
    };

    // ---------- 摇杆 ----------
    if (opts.stick) {
      const size = opts.stickSize || 34;
      const stick = document.createElement('div');
      stick.className = 'tc-stick';
      Object.assign(stick.style, { width: `${size}vh`, height: `${size}vh`, left: '5vh', bottom: '6vh' });
      const knob = document.createElement('div');
      knob.className = 'tc-knob';
      stick.appendChild(knob);
      root.appendChild(stick);
      let pid = null;
      let dirs = new Set();
      const setDirs = next => {
        for (const d of dirs) if (!next.has(d)) up(opts.stick[d]);
        for (const d of next) if (!dirs.has(d)) down(opts.stick[d]);
        dirs = next;
      };
      const move = e => {
        const r = stick.getBoundingClientRect();
        const rad = r.width / 2;
        let dx = (e.clientX - (r.left + rad)) / rad;
        let dy = (e.clientY - (r.top + rad)) / rad;
        const mag = Math.hypot(dx, dy);
        if (mag > 1) {
          dx /= mag;
          dy /= mag;
        }
        knob.style.transform = `translate(${dx * rad * 0.6}px, ${dy * rad * 0.6}px)`;
        const next = new Set();
        if (mag > 0.25) {
          if (dx > 0.38) next.add('right');
          if (dx < -0.38) next.add('left');
          // 上下需要推得更明显，避免左右移动时误触
          if (dy > 0.55) next.add('down');
          if (dy < -0.55) next.add('up');
        }
        for (const d of [...next]) if (!opts.stick[d]) next.delete(d);
        setDirs(next);
      };
      const end = e => {
        if (e.pointerId !== pid) return;
        pid = null;
        knob.style.transform = '';
        setDirs(new Set());
      };
      stick.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (pid !== null) return;
        pid = e.pointerId;
        try { stick.setPointerCapture(pid); } catch { /* 合成事件等情况下没有可捕获的指针 */ }
        move(e);
      });
      stick.addEventListener('pointermove', e => { if (e.pointerId === pid) move(e); });
      stick.addEventListener('pointerup', end);
      stick.addEventListener('pointercancel', end);
      stick.addEventListener('lostpointercapture', end);
    }

    // ---------- 按键 ----------
    const makeBtn = (b, parent, positioned) => {
      const el = document.createElement('div');
      el.className = `tc-btn${b.primary ? ' primary' : ''}`;
      el.textContent = b.label;
      if (positioned) {
        const size = b.size || 14;
        Object.assign(el.style, {
          width: `${size}vh`, height: `${size}vh`, right: `${b.x}vh`, bottom: `${b.y}vh`, fontSize: `${size * 0.3}vh`,
        });
      }
      let pid = null;
      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        if (pid !== null) return;
        pid = e.pointerId;
        try { el.setPointerCapture(pid); } catch { /* 合成事件等情况下没有可捕获的指针 */ }
        el.classList.add('on');
        down(b.action);
      });
      const end = e => {
        if (e.pointerId !== pid) return;
        pid = null;
        el.classList.remove('on');
        up(b.action);
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', end);
      parent.appendChild(el);
      return el;
    };
    for (const b of opts.buttons || []) makeBtn(b, root, true);
    const labels = {};
    if (opts.top && opts.top.length) {
      const bar = document.createElement('div');
      bar.className = 'tc-top';
      root.appendChild(bar);
      for (const b of opts.top) labels[b.action] = makeBtn(b, bar, false);
    }

    let visible = false;
    return {
      root,
      get visible() { return visible; },
      setVisible(v) {
        v = !!v && isTouch;
        if (v === visible) return;
        visible = v;
        root.classList.toggle('show', v);
        if (!v) for (const a of [...held]) up(a);
      },
      setLabel(action, text) {
        if (labels[action] && labels[action].textContent !== text) labels[action].textContent = text;
      },
    };
  }

  return { isTouch, setupPage, createPad };
})();
