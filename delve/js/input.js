'use strict';

const KEYMAP = {
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  Space: 'jump', KeyK: 'jump',
  KeyJ: 'attack',
  KeyL: 'dig',
  KeyU: 'place',
  KeyO: 'pillar',
  KeyI: 'use',
  KeyQ: 'prev', KeyE: 'next',
  KeyG: 'drop',
  Tab: 'map',
  KeyP: 'pause', Escape: 'pause',
  KeyM: 'mute',
  KeyZ: 'zoom', Minus: 'zoomOut', NumpadSubtract: 'zoomOut', Equal: 'zoomIn', NumpadAdd: 'zoomIn',
  Digit1: 'slot0', Digit2: 'slot1', Digit3: 'slot2', Digit4: 'slot3',
  Digit5: 'slot4', Digit6: 'slot5', Digit7: 'slot6', Digit8: 'slot7',
};

const Input = {
  held: new Set(),
  codes: new Set(),
  pressed: new Set(),
  mouse: { x: 0, y: 0, left: false, right: false, leftPressed: false, rightPressed: false, wheel: 0, zoomWheel: 0, active: false, touchId: null },
  touches: new Map(),
  pinch: null,
  slotTap: null,
  view: null,

  init(canvas, toView) {
    window.addEventListener('keydown', e => {
      if (e.target && e.target.tagName === 'INPUT') return;
      Sound.unlock();
      const act = KEYMAP[e.code];
      if (!act) return;
      e.preventDefault();
      if (!this.codes.has(e.code)) this.pressed.add(act);
      this.codes.add(e.code);
      this.held.add(act);
    });
    window.addEventListener('keyup', e => {
      const act = KEYMAP[e.code];
      if (!act) return;
      this.codes.delete(e.code);
      if (![...this.codes].some(c => KEYMAP[c] === act)) this.held.delete(act);
    });
    window.addEventListener('blur', () => {
      this.held.clear();
      this.codes.clear();
      this.touches.clear();
      this.pinch = null;
      this.mouse.left = this.mouse.right = false;
    });

    // 鼠标与触摸统一使用 Pointer 事件
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') {
        this.touchMove(e, toView);
        return;
      }
      Object.assign(this.mouse, toView(e));
      this.mouse.active = true;
    });
    canvas.addEventListener('pointerdown', e => {
      Sound.unlock();
      if (e.pointerType === 'touch') {
        e.preventDefault();
        this.touchDown(e, toView, canvas);
        return;
      }
      Object.assign(this.mouse, toView(e));
      this.mouse.active = true;
      if (e.button === 0 && this.tapHotbar(this.mouse.x, this.mouse.y)) return;
      if (e.button === 0) {
        this.mouse.left = true;
        this.mouse.leftPressed = true;
      } else if (e.button === 2) {
        this.mouse.right = true;
        this.mouse.rightPressed = true;
      }
    });
    const touchEnd = e => {
      if (e.pointerType === 'touch') this.touchUp(e);
    };
    canvas.addEventListener('pointerup', touchEnd);
    canvas.addEventListener('pointercancel', touchEnd);
    window.addEventListener('pointerup', e => {
      if (e.pointerType === 'touch') return;
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      // Ctrl + 滚轮缩放视野，普通滚轮切换物品
      if (e.ctrlKey) this.mouse.zoomWheel += Math.sign(e.deltaY);
      else this.mouse.wheel += Math.sign(e.deltaY);
    }, { passive: false });
    // 阻止浏览器自身的 Ctrl+滚轮 / Ctrl+加减 页面缩放
    window.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    window.addEventListener('keydown', e => {
      if (e.ctrlKey && ['Minus', 'Equal', 'NumpadAdd', 'NumpadSubtract'].includes(e.code)) e.preventDefault();
    });
  },

  // 点击物品栏：选中该格；再次点击已选中的格子则使用物品
  tapHotbar(x, y) {
    const v = this.view;
    if (!v || App.state !== 'playing') return false;
    const slot = v.hotbarSlotAt(x, y);
    if (slot < 0) return false;
    this.slotTap = slot;
    return true;
  },

  // ---------- 触摸：单指点按方块挖掘 / 点空处攻击，双指捏合缩放视野 ----------
  touchDown(e, toView, canvas) {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
    const p = toView(e);
    this.touches.set(e.pointerId, p);
    if (this.touches.size === 1) {
      if (this.tapHotbar(p.x, p.y)) return;
      Object.assign(this.mouse, { x: p.x, y: p.y });
      this.mouse.left = true;
      this.mouse.leftPressed = true;
      this.mouse.touchId = e.pointerId;
    } else if (this.touches.size === 2) {
      this.mouse.left = false;
      this.mouse.touchId = null;
      const [a, b] = [...this.touches.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
    }
  },

  touchMove(e, toView) {
    if (!this.touches.has(e.pointerId)) return;
    const p = toView(e);
    Object.assign(this.touches.get(e.pointerId), p);
    if (this.pinch && this.touches.size >= 2) {
      const [a, b] = [...this.touches.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > this.pinch.d * 1.3) {
        this.view.changeZoom(-1);
        this.pinch.d = d;
      } else if (d < this.pinch.d / 1.3) {
        this.view.changeZoom(1);
        this.pinch.d = d;
      }
    } else if (e.pointerId === this.mouse.touchId) {
      this.mouse.x = p.x;
      this.mouse.y = p.y;
    }
  },

  touchUp(e) {
    this.touches.delete(e.pointerId);
    if (e.pointerId === this.mouse.touchId) {
      this.mouse.left = false;
      this.mouse.touchId = null;
    }
    if (this.touches.size < 2) this.pinch = null;
  },

  // 供触屏虚拟按键调用
  press(a) {
    if (!this.held.has(a)) this.pressed.add(a);
    this.held.add(a);
  },

  release(a) {
    this.held.delete(a);
  },

  isDown(a) { return this.held.has(a); },

  take(a) {
    const had = this.pressed.has(a);
    this.pressed.delete(a);
    return had;
  },

  endFrame() {
    this.pressed.clear();
    this.mouse.leftPressed = false;
    this.mouse.rightPressed = false;
    this.mouse.wheel = 0;
    this.mouse.zoomWheel = 0;
  },

  // 视野缩放（纯表现层，不进入逻辑层）
  applyView(view) {
    if (this.take('zoom')) view.changeZoom(0, true);
    if (this.take('zoomOut')) view.changeZoom(1);
    if (this.take('zoomIn')) view.changeZoom(-1);
    const zw = this.mouse.zoomWheel;
    if (zw) view.changeZoom(zw > 0 ? 1 : -1);
  },

  // 把本帧的键盘、鼠标、触摸状态写入玩家的 input（逻辑层只认这个结构）
  apply(player, view) {
    const inp = player.input;
    const P = inp.pressed;
    inp.left = this.isDown('left');
    inp.right = this.isDown('right');
    inp.up = this.isDown('up');
    inp.down = this.isDown('down');
    inp.jump = this.isDown('jump');
    inp.dig = this.isDown('dig');
    inp.place = this.isDown('place');
    inp.aim = null;
    inp.face = 0;
    if (this.take('jump')) P.jump = true;
    if (this.take('attack')) P.attack = true;
    if (this.take('use')) P.use = true;
    if (this.take('drop')) P.drop = true;
    if (this.take('place')) P.place = true;
    if (this.take('prev')) P.prev = true;
    if (this.take('next')) P.next = true;
    for (let i = 0; i < SLOTS; i++) if (this.take(`slot${i}`)) P.select = i;
    if (this.slotTap !== null) {
      if (this.slotTap === player.slot) P.use = true;
      else P.select = this.slotTap;
      this.slotTap = null;
    }
    // 垫砖攀爬：落地时自动起跳，空中在脚下放砖，按住即可一路向上
    const pillarPressed = this.take('pillar');
    if (this.isDown('pillar')) {
      inp.place = true;
      inp.down = true;
      // 一直保持跳跃键按住，避免“短按小跳”把起跳高度减半
      inp.jump = true;
      if (player.onGround) P.jump = true;
      if (pillarPressed && player.count('brick') <= 0) view.toast('没有石砖（宝藏中可以找到）', '#ccc');
    }
    const m = this.mouse;
    if (m.wheel > 0) P.next = true;
    if (m.wheel < 0) P.prev = true;
    if (m.left || m.right) {
      const cam = view.cam;
      const wx = cam.x + m.x / view.zoom;
      const wy = cam.y + m.y / view.zoom;
      const aim = { tx: Math.floor(wx / TILE), ty: Math.floor(wy / TILE) };
      const sim = view.sim;
      if (m.left) {
        const diggable = sim.solidAt(aim.tx, aim.ty) || sim.chestAt(aim.tx, aim.ty);
        const inReach = Math.hypot(wx - player.cx, wy - player.cy) <= REACH + TILE / 2;
        if (diggable && inReach) {
          inp.dig = true;
          inp.aim = aim;
        } else if (m.leftPressed) {
          P.attack = true;
          inp.face = wx > player.cx ? 1 : -1;
        }
      } else if (m.right) {
        inp.place = true;
        inp.aim = aim;
        if (m.rightPressed) P.place = true;
      }
    }
  },
};
