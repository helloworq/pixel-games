'use strict';

// 游戏逻辑层（权威模拟）。只处理状态，不涉及画面、声音、输入设备：
//   - 每个玩家有一个 input 对象，由客户端（或以后的网络层）写入
//   - 逻辑层通过 events 数组通知表现层播放音效、粒子、文字等
// 这样以后可以把同一份代码放到 Node.js 服务器上运行，实现联机。

const GRAVITY = 1500;
const MAX_FALL = 760;
const RUN_SPEED = 150;
const JUMP_SPEED = 520;
const AIR_JUMP_SPEED = 450;
const REACH = 2.8 * TILE;
const TIME_LIMIT = 12 * 60;
const QUAKE_TIME = 120;
const SLOTS = 8;
const EXTRACT_TIME = 2.5;
const TORCH_LIFE = 240;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const approach = (v, t, d) => (v < t ? Math.min(v + d, t) : Math.max(v - d, t));
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function emptyInput() {
  return { left: false, right: false, up: false, down: false, jump: false, attack: false, dig: false, place: false, aim: null, face: 0, pressed: {} };
}

// 轴分离 AABB 与瓦片碰撞（与横版游戏相同的思路）
function moveBody(sim, b, dt) {
  const res = { wall: 0, ceil: false, landed: false };
  const eps = 0.001;
  if (b.vx !== 0) {
    b.x += b.vx * dt;
    const top = Math.floor(b.y / TILE);
    const bottom = Math.floor((b.y + b.h - eps) / TILE);
    const tx = b.vx > 0 ? Math.floor((b.x + b.w - eps) / TILE) : Math.floor(b.x / TILE);
    for (let ty = top; ty <= bottom; ty++) {
      if (!sim.solidAt(tx, ty)) continue;
      b.x = b.vx > 0 ? tx * TILE - b.w : (tx + 1) * TILE;
      res.wall = b.vx > 0 ? 1 : -1;
      b.vx = 0;
      break;
    }
  }
  b.y += b.vy * dt;
  b.onGround = false;
  const left = Math.floor(b.x / TILE);
  const right = Math.floor((b.x + b.w - eps) / TILE);
  if (b.vy > 0) {
    const ty = Math.floor((b.y + b.h - eps) / TILE);
    for (let tx = left; tx <= right; tx++) {
      if (!sim.solidAt(tx, ty)) continue;
      b.y = ty * TILE - b.h;
      res.landed = true;
      res.impact = b.vy;
      b.vy = 0;
      b.onGround = true;
      break;
    }
  } else if (b.vy < 0) {
    const ty = Math.floor(b.y / TILE);
    for (let tx = left; tx <= right; tx++) {
      if (!sim.solidAt(tx, ty)) continue;
      b.y = (ty + 1) * TILE;
      b.vy = 0;
      res.ceil = true;
      break;
    }
  }
  return res;
}

const ATTACKS = {
  1: { anim: 'attack1', active: [2, 3], mul: 1, range: 28, knock: 140 },
  2: { anim: 'attack2', active: [3, 4], mul: 1, range: 30, knock: 160 },
  3: { anim: 'attack3', active: [2, 3, 4], mul: 1.6, range: 34, knock: 260 },
  air: { anim: 'airAttack', active: [1, 2], mul: 1, range: 30, knock: 120 },
};

let swingCounter = 0;

// ---------- 玩家 ----------
class Player {
  constructor(sim, id, name, tx, ty) {
    this.id = id;
    this.name = name;
    this.w = 14;
    this.h = 26;
    this.x = tx * TILE + (TILE - this.w) / 2;
    this.y = (ty + 1) * TILE - this.h;
    this.vx = 0;
    this.vy = 0;
    this.facing = 1;
    this.onGround = false;
    this.maxHp = 10;
    this.hp = 10;
    this.stamina = 100;
    this.hunger = 100;
    this.oil = 100;
    this.weapon = { ...STARTER_WEAPON };
    this.pick = { ...STARTER_PICK };
    this.bow = false;
    this.charm = false;
    this.boots = false;
    this.shield = false;
    this.inv = new Array(SLOTS).fill(null);
    this.slot = 0;
    this.addItem('torch', 3);
    this.addItem('berry', 2);
    this.addItem('oil', 1);
    this.state = 'normal';
    this.stateT = 0;
    this.anim = 'idle';
    this.animT = 0;
    this.invuln = 1;
    this.coyote = 0;
    this.jumpBuf = 0;
    this.airJumps = 0;
    this.flipT = 0;
    this.wasJump = false;
    this.fallTop = this.y;
    this.staminaDelay = 0;
    this.starveT = 0;
    this.placeCd = 0;
    this.useCd = 0;
    this.dig = null;
    this.digging = false;
    this.denyT = 0;
    this.dry = 0;
    this.combo = 0;
    this.queued = false;
    this.swingId = 0;
    this.fired = false;
    this.channel = 0;
    this.dead = false;
    this.extracted = false;
    this.deathCause = '';
    this.score = 0;
    this.stats = { dug: 0, kills: 0, chests: 0 };
    this.input = emptyInput();
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  get active() { return !this.dead && !this.extracted; }
  get staminaMax() { return 40 + 0.6 * this.hunger; }
  get lightRadius() { return 1.4 + 4.4 * (this.oil / 100) + (this.charm ? 1.5 : 0); }

  setAnim(name, restart = false) {
    if (this.anim !== name || restart) {
      this.anim = name;
      this.animT = 0;
    }
  }

  get frameIndex() {
    const a = HERO_ANIMS[this.anim];
    const i = Math.floor(this.animT * a.fps);
    return a.loop ? i % a.frames.length : Math.min(i, a.frames.length - 1);
  }

  get animDone() { return !HERO_ANIMS[this.anim].loop && this.animT >= animDuration(this.anim); }

  setState(s) {
    this.state = s;
    this.stateT = 0;
  }

  // ---------- 背包 ----------
  addItem(id, n) {
    const def = ITEMS[id];
    for (const s of this.inv) {
      if (n <= 0) break;
      if (s && s.id === id && s.n < def.stack) {
        const k = Math.min(n, def.stack - s.n);
        s.n += k;
        n -= k;
      }
    }
    for (let i = 0; i < SLOTS && n > 0; i++) {
      if (this.inv[i]) continue;
      const k = Math.min(n, def.stack);
      this.inv[i] = { id, n: k };
      n -= k;
    }
    return n;
  }

  count(id) {
    return this.inv.reduce((a, s) => a + (s && s.id === id ? s.n : 0), 0);
  }

  take(id, n = 1) {
    const order = [this.slot, ...this.inv.keys()];
    for (const i of order) {
      const s = this.inv[i];
      if (!s || s.id !== id) continue;
      const k = Math.min(n, s.n);
      s.n -= k;
      n -= k;
      if (s.n <= 0) this.inv[i] = null;
      if (n <= 0) return true;
    }
    return n <= 0;
  }

  treasureValue() {
    return this.inv.reduce((a, s) => a + (s && ITEMS[s.id].kind === 'treasure' ? ITEMS[s.id].value * s.n : 0), 0);
  }

  // ---------- 更新 ----------
  update(dt, sim) {
    const inp = this.input;
    const P = inp.pressed;
    this.animT += dt;
    this.stateT += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.placeCd = Math.max(0, this.placeCd - dt);
    this.useCd = Math.max(0, this.useCd - dt);
    this.jumpBuf = Math.max(0, this.jumpBuf - dt);
    this.flipT = Math.max(0, this.flipT - dt);
    this.denyT = Math.max(0, this.denyT - dt);

    if (this.extracted) return;
    if (this.dead) {
      this.vx = approach(this.vx, 0, 400 * dt);
      this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL);
      moveBody(sim, this, dt);
      return;
    }

    this.updateSurvival(dt, sim);

    if (P.select !== undefined) this.slot = clamp(P.select, 0, SLOTS - 1);
    if (P.next) this.slot = (this.slot + 1) % SLOTS;
    if (P.prev) this.slot = (this.slot + SLOTS - 1) % SLOTS;

    const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    if (P.jump) this.jumpBuf = 0.12;
    if (this.onGround) {
      this.coyote = 0.1;
      this.airJumps = this.boots ? 2 : 1;
      this.fallTop = this.y;
    } else {
      this.coyote = Math.max(0, this.coyote - dt);
      this.fallTop = Math.min(this.fallTop, this.y);
    }

    this.digging = false;
    switch (this.state) {
      case 'normal': this.updateNormal(dt, sim, dir); break;
      case 'attack': this.updateAttack(dt, sim, dir); break;
      case 'airAttack': this.updateAirAttack(dt, sim, dir); break;
      case 'bow': this.updateBow(dt, sim); break;
      case 'hurt':
        this.vx = approach(this.vx, 0, 500 * dt);
        if (this.stateT > 0.3) this.setState('normal');
        break;
    }
    if (!this.digging) this.dig = null;
    if (!inp.jump && this.wasJump && this.vy < -150) this.vy *= 0.5;
    this.wasJump = inp.jump;

    this.applyPhysics(dt, sim);
    this.updatePortal(dt, sim, inp);

    if (this.state === 'normal') {
      if (this.digging) this.setAnim('dig');
      else if (this.onGround) this.setAnim(Math.abs(this.vx) > 20 ? 'run' : 'idle');
      else if (this.flipT > 0) this.setAnim('flip');
      else this.setAnim(this.vy < 0 ? 'jump' : 'fall');
    }
  }

  updateSurvival(dt, sim) {
    this.hunger = Math.max(0, this.hunger - dt * (100 / 420));
    this.oil = Math.max(0, this.oil - dt * (100 / 300));
    if (this.hunger <= 0) {
      this.starveT += dt;
      if (this.starveT > 12) {
        this.starveT = 0;
        sim.msg(this, '你饿坏了，快找点吃的！', '#ffa060');
        this.hurt(1, this.cx, sim, '饿死了');
      }
    }
    this.staminaDelay -= dt;
    if (this.staminaDelay <= 0) this.stamina += 24 * dt;
    this.stamina = clamp(this.stamina, 0, this.staminaMax);
  }

  spend(amount) {
    this.stamina = Math.max(0, this.stamina - amount);
    this.staminaDelay = 0.7;
  }

  tryJump(sim) {
    if (this.jumpBuf <= 0) return;
    if (this.coyote > 0) {
      this.vy = -JUMP_SPEED;
      this.coyote = 0;
      this.jumpBuf = 0;
      this.onGround = false;
      sim.sound('jump', this.cx, this.cy);
    } else if (this.airJumps > 0) {
      this.vy = -AIR_JUMP_SPEED;
      this.airJumps--;
      this.jumpBuf = 0;
      this.flipT = 0.35;
      this.fallTop = this.y;
      this.spend(4);
      sim.sound('double', this.cx, this.cy);
      sim.burst(this.cx, this.y + this.h, { n: 8, colors: ['#e8f0ff', '#a8c8ff'], speed: 90, gravity: 0, life: 0.3 });
    }
  }

  updateNormal(dt, sim, dir) {
    const inp = this.input;
    const P = inp.pressed;
    const speed = RUN_SPEED * (this.stamina < 1 ? 0.75 : 1) * (this.hunger <= 0 ? 0.8 : 1);
    this.vx = approach(this.vx, dir * speed, (this.onGround ? 1600 : 1000) * dt);
    if (dir) this.facing = dir;
    this.tryJump(sim);

    if (P.attack) {
      if (inp.face) this.facing = inp.face;
      if (this.onGround) this.startAttack(1, sim);
      else this.startAirAttack(sim);
      return;
    }
    if (inp.dig) this.updateDig(dt, sim);
    if (inp.place && this.placeCd <= 0) this.tryPlace(sim, !!P.place);
    if (P.use && this.useCd <= 0) this.useItem(sim);
    if (P.drop) this.dropSelected(sim);
  }

  // 目标格：有鼠标瞄准时用鼠标位置（需在可达范围内），否则按 上/下/面朝方向
  target(sim, mode) {
    const aim = this.input.aim;
    if (aim) {
      const px = (aim.tx + 0.5) * TILE;
      const py = (aim.ty + 0.5) * TILE;
      if (Math.hypot(px - this.cx, py - this.cy) > REACH) return null;
      return { tx: aim.tx, ty: aim.ty };
    }
    const inp = this.input;
    const col = Math.floor(this.cx / TILE);
    const row = Math.floor(this.cy / TILE);
    const side = inp.left || inp.right;
    // W/S + 方向键：斜向挖掘，方便挖出上下的台阶
    if (inp.up && side && mode === 'dig') return { tx: col + this.facing, ty: row - 1 };
    if (inp.down && side && mode === 'dig') return { tx: col + this.facing, ty: row + 1 };
    if (inp.up) return { tx: col, ty: Math.floor((this.y - 8) / TILE) };
    if (inp.down) return { tx: col, ty: Math.ceil((this.y + this.h) / TILE - 0.001) };
    const tx = col + this.facing;
    if (mode === 'place' && sim.solidAt(tx, row)) return { tx, ty: row - 1 };
    return { tx, ty: row };
  }

  updateDig(dt, sim) {
    const t = this.target(sim, 'dig');
    if (!t) return;
    const chest = sim.chestAt(t.tx, t.ty);
    if (chest) {
      this.digging = true;
      sim.openChest(chest, this);
      return;
    }
    const id = sim.at(t.tx, t.ty);
    const def = BLOCKS[id];
    if (!def.solid) return;
    this.digging = true;
    if (t.tx * TILE + TILE / 2 !== this.cx) {
      const fx = Math.sign(t.tx * TILE + TILE / 2 - this.cx);
      if (fx && Math.abs(t.tx * TILE + TILE / 2 - this.cx) > TILE * 0.6) this.facing = fx;
    }
    if (def.tier > this.pick.level) {
      if (this.denyT <= 0) {
        this.denyT = 1.2;
        sim.sound('clink', this.cx, this.cy);
        sim.msg(this, def.hard === Infinity ? '基岩无法挖开' : `${def.name}太硬了，需要${def.tier >= 2 ? '秘银镐' : '铁镐'}`, '#ffb080');
      }
      return;
    }
    if (!this.dig || this.dig.tx !== t.tx || this.dig.ty !== t.ty) this.dig = { tx: t.tx, ty: t.ty, p: 0 };
    const eff = this.stamina > 1 ? 1 : 0.4;
    this.dig.p += (dt * this.pick.power * eff) / def.hard;
    this.spend(9 * dt);
    this.staminaDelay = 0.7;
    if (Math.random() < 0.25) sim.sound('dig', t.tx * TILE + 16, t.ty * TILE + 16);
    if (this.dig.p >= 1) {
      sim.breakTile(t.tx, t.ty, this);
      this.dig = null;
    }
  }

  tryPlace(sim, explicit) {
    const t = this.target(sim, 'place');
    if (!t) return;
    if (this.count('brick') <= 0) {
      if (explicit) sim.msg(this, '没有可放置的方块（宝藏中可以找到石砖）', '#ccc');
      this.placeCd = 0.3;
      return;
    }
    const why = sim.canPlace(t.tx, t.ty);
    if (why) {
      if (explicit) sim.msg(this, why, '#ccc');
      this.placeCd = 0.15;
      return;
    }
    this.take('brick', 1);
    sim.setTile(t.tx, t.ty, B.BRICK);
    sim.sound('place', t.tx * TILE + 16, t.ty * TILE + 16);
    this.placeCd = 0.16;
  }

  useItem(sim) {
    const s = this.inv[this.slot];
    if (!s) return;
    const def = ITEMS[s.id];
    this.useCd = 0.25;
    switch (s.id) {
      case 'torch': {
        const tx = Math.floor(this.cx / TILE);
        const ty = Math.floor(this.cy / TILE);
        if (sim.torches.some(t => t.x === tx && t.y === ty)) return sim.msg(this, '这里已经有火把了', '#ccc');
        this.take('torch');
        sim.torches.push({ x: tx, y: ty, life: TORCH_LIFE });
        sim.sound('torch', this.cx, this.cy);
        return;
      }
      case 'oil':
        if (this.oil >= 95) return sim.msg(this, '油灯已经满了', '#ccc');
        this.take('oil');
        this.oil = Math.min(100, this.oil + 50);
        sim.sound('drink', this.cx, this.cy);
        sim.text(this.cx, this.y - 6, '灯油 +50', '#ffe070');
        return;
      case 'potion':
        if (this.hp >= this.maxHp) return sim.msg(this, '生命已满', '#ccc');
        this.take('potion');
        this.hp = Math.min(this.maxHp, this.hp + 4);
        sim.sound('heal', this.cx, this.cy);
        sim.text(this.cx, this.y - 6, '生命 +4', '#ff7090');
        sim.burst(this.cx, this.cy, { n: 12, colors: ['#ff7090', '#ffc0d0'], speed: 70, gravity: -80, life: 0.5 });
        return;
      case 'berry':
      case 'meat': {
        if (this.hunger >= 98) return sim.msg(this, '还不饿', '#ccc');
        const amount = s.id === 'meat' ? 60 : 25;
        this.take(s.id);
        this.hunger = Math.min(100, this.hunger + amount);
        sim.sound('eat', this.cx, this.cy);
        sim.text(this.cx, this.y - 6, `饱食 +${amount}`, '#ffb060');
        return;
      }
      case 'bomb':
        this.take('bomb');
        sim.bombs.push({ x: this.cx - 6, y: this.y + 4, w: 12, h: 12, vx: this.facing * 230 + this.vx * 0.5, vy: -260, fuse: 2, owner: this.id, onGround: false });
        sim.sound('fuse', this.cx, this.cy);
        return;
      case 'arrow':
        if (!this.bow) return sim.msg(this, '需要先找到一把弓', '#ccc');
        this.setState('bow');
        this.setAnim('bow', true);
        this.fired = false;
        return;
      case 'brick':
        this.tryPlace(sim, true);
        return;
      default:
        if (def.kind === 'treasure') sim.msg(this, `${def.name}：价值 ${def.value}，撤离后计入分数`, '#ffe070');
    }
  }

  dropSelected(sim) {
    const s = this.inv[this.slot];
    if (!s) return;
    this.inv[this.slot] = null;
    sim.spawnItem(s.id, s.n, this.cx, this.y + 6, this.facing * 160, -200, 1.2);
  }

  startAttack(step, sim) {
    const atk = ATTACKS[step];
    this.setState('attack');
    this.combo = step;
    this.queued = false;
    this.swingId = ++swingCounter;
    this.setAnim(atk.anim, true);
    this.vx = this.facing * 60;
    this.weak = this.stamina < 5;
    this.spend(5);
    sim.sound('slash', this.cx, this.cy);
  }

  updateAttack(dt, sim, dir) {
    const atk = ATTACKS[this.combo];
    const P = this.input.pressed;
    this.vx = approach(this.vx, 0, 700 * dt);
    const fi = this.frameIndex;
    if (P.attack && fi >= 1) this.queued = true;
    if (atk.active.includes(fi)) sim.playerStrike(this, this.attackBox(atk.range), this.weapon.dmg * atk.mul * (this.weak ? 0.5 : 1), atk.knock);
    if (this.jumpBuf > 0 && fi > atk.active[atk.active.length - 1]) {
      this.setState('normal');
      this.tryJump(sim);
      return;
    }
    if (this.animDone) {
      if (this.queued && this.combo < 3) {
        if (dir) this.facing = dir;
        this.startAttack(this.combo + 1, sim);
      } else {
        this.setState('normal');
      }
    }
  }

  startAirAttack(sim) {
    this.setState('airAttack');
    this.swingId = ++swingCounter;
    this.setAnim('airAttack', true);
    this.weak = this.stamina < 5;
    this.spend(5);
    sim.sound('slash', this.cx, this.cy);
  }

  updateAirAttack(dt, sim, dir) {
    const atk = ATTACKS.air;
    this.vx = approach(this.vx, dir * RUN_SPEED * 0.7, 800 * dt);
    if (atk.active.includes(this.frameIndex)) sim.playerStrike(this, this.attackBox(atk.range), this.weapon.dmg * (this.weak ? 0.5 : 1), atk.knock);
    if (this.animDone || this.onGround) this.setState('normal');
  }

  updateBow(dt, sim) {
    this.vx = approach(this.vx, 0, (this.onGround ? 1200 : 400) * dt);
    if (!this.fired && this.frameIndex >= 6) {
      this.fired = true;
      if (this.take('arrow', 1)) {
        sim.projectiles.push({ kind: 'arrow', x: this.cx + this.facing * 10, y: this.y + 10, vx: this.facing * 480, vy: -20, g: 60, dmg: 3 + this.weapon.level, owner: this.id, life: 1.6 });
        sim.sound('shoot', this.cx, this.cy);
      }
    }
    if (this.animDone) this.setState('normal');
  }

  attackBox(range) {
    const y = this.y - 6;
    const h = this.h + 10;
    return this.facing > 0 ? { x: this.cx, y, w: range, h } : { x: this.cx - range, y, w: range, h };
  }

  applyPhysics(dt, sim) {
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL);
    const wasGround = this.onGround;
    const res = moveBody(sim, this, dt);
    if (res.landed && !wasGround) {
      const fall = (this.y - this.fallTop) / TILE;
      if (fall > 6.5) {
        const dmg = Math.ceil((fall - 6.5) / 2.5);
        sim.sound('land', this.cx, this.cy);
        this.hurt(dmg, this.cx, sim, '摔死了', true);
      } else if (res.impact > 350) {
        sim.sound('land', this.cx, this.cy);
        sim.burst(this.cx, this.y + this.h, { n: 5, colors: ['#aaa', '#777'], speed: 50, angle: -Math.PI / 2, spread: Math.PI, life: 0.3 });
      }
      this.fallTop = this.y;
      if (this.state === 'airAttack') this.setState('normal');
    }
    if (sim.touchesLava(this)) {
      if (this.hurt(2, this.cx, sim, '掉进了岩浆')) sim.sound('sizzle', this.cx, this.cy);
      this.vy = -560;
      this.fallTop = this.y;
      this.airJumps = this.boots ? 2 : 1;
    }
  }

  updatePortal(dt, sim, inp) {
    const portal = sim.portals.find(p => overlap(this, sim.portalBox(p)));
    if (!portal || !inp.up || inp.dig || this.state !== 'normal') {
      this.channel = 0;
      this.channelPortal = null;
      return;
    }
    this.channelPortal = portal;
    this.channel += dt;
    if (Math.random() < 0.4) sim.burst(this.cx, this.cy, { n: 1, colors: ['#80c0ff', '#ffffff'], speed: 40, gravity: -60, life: 0.5 });
    if (this.channel >= EXTRACT_TIME) sim.extract(this);
  }

  // 返回 true 表示实际受到伤害
  hurt(dmg, fromX, sim, cause = '被怪物击倒', ignoreInvuln = false) {
    if (!this.active || (this.invuln > 0 && !ignoreInvuln)) return false;
    this.hp = Math.max(0, this.hp - dmg);
    this.channel = 0;
    this.invuln = 1;
    sim.emit({ t: 'hurt', id: this.id });
    sim.burst(this.cx, this.cy, { n: 12, colors: ['#ff4040', '#c01010', '#ff9090'], speed: 140, life: 0.45 });
    sim.text(this.cx, this.y - 4, `-${dmg}`, '#ff5050', 10);
    if (this.hp <= 0) {
      sim.killPlayer(this, cause);
      return true;
    }
    sim.sound('hurt', this.cx, this.cy);
    if (this.state !== 'hurt') {
      this.setState('hurt');
      this.setAnim('hurt', true);
    }
    const d = Math.sign(this.cx - fromX) || -this.facing;
    this.vx = d * 180;
    if (this.vy > -200) this.vy = -200;
    return true;
  }
}

// ---------- 怪物 ----------
let entityCounter = 0;

class Monster {
  constructor(sim, type, tx, ty, opts = {}) {
    const c = MONSTERS[type];
    this.id = ++entityCounter;
    this.type = type;
    this.cfg = c;
    this.w = c.w;
    this.h = c.h;
    this.x = tx * TILE + TILE / 2 - this.w / 2;
    this.y = c.flying ? ty * TILE + (TILE - this.h) / 2 : (ty + 1) * TILE - this.h;
    this.zone = sim.zoneAt(tx, ty);
    this.maxHp = Math.round(c.hp * (1 + 0.22 * this.zone));
    this.hp = this.maxHp;
    this.dmg = c.dmg + (this.zone >= 3 ? 1 : 0);
    this.vx = 0;
    this.vy = 0;
    this.facing = -1;
    this.onGround = false;
    this.t = sim.rng.range(0, 10);
    this.stun = opts.emerge ? 0.6 : 0;
    this.flash = 0;
    this.dead = false;
    this.dormant = !!opts.dormant;
    this.cool = sim.rng.range(0.8, 1.8);
    this.retreat = 0;
    this.lastSwing = -1;
    this.home = { x: this.x, y: this.y };
    this.alerted = false;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  update(dt, sim) {
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt);
    const target = sim.nearestPlayer(this.cx, this.cy);
    const dist = target ? Math.hypot(target.cx - this.cx, target.cy - this.cy) : Infinity;
    if (dist > 24 * TILE) return;
    if (this.dormant) {
      if (dist < 7 * TILE && sim.lineClear(this.cx, this.cy, target.cx, target.cy)) {
        this.dormant = false;
        sim.text(this.cx, this.y - 6, '!', '#ffdd33', 12);
        sim.sound('alert', this.cx, this.cy);
      } else {
        return;
      }
    }
    if (this.stun > 0) {
      this.stun -= dt;
      if (this.cfg.flying) {
        this.vx *= Math.max(0, 1 - 4 * dt);
        this.vy *= Math.max(0, 1 - 4 * dt);
        if (this.cfg.phase) this.freeMove(dt);
        else moveBody(sim, this, dt);
      } else {
        this.vx = approach(this.vx, 0, 500 * dt);
        this.gravityMove(dt, sim);
      }
      this.checkHazards(sim);
      return;
    }
    switch (this.cfg.ai) {
      case 'patrol': this.updatePatrol(dt, sim); break;
      case 'hopper': this.updateHopper(dt, sim, target); break;
      case 'chaser': this.updateChaser(dt, sim, target, dist); break;
      case 'swooper': this.updateSwooper(dt, sim, target, dist); break;
      case 'shooter': this.updateShooter(dt, sim, target, dist); break;
      case 'ghost': this.updateGhost(dt, sim, target); break;
    }
    this.checkHazards(sim);
  }

  freeMove(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
  }

  gravityMove(dt, sim) {
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL);
    return moveBody(sim, this, dt);
  }

  checkHazards(sim) {
    if (this.dead) return;
    if (!this.cfg.flying && sim.touchesLava(this)) {
      sim.burst(this.cx, this.cy, { n: 14, colors: ['#ff8020', '#ffd040', '#555'], speed: 140, life: 0.5 });
      sim.sound('sizzle', this.cx, this.cy);
      sim.killMonster(this, null, false);
    }
  }

  ledgeAhead(sim) {
    if (!this.onGround) return false;
    const ax = this.facing > 0 ? this.x + this.w + 2 : this.x - 2;
    return !sim.solidPx(ax, this.y + this.h + 4);
  }

  updatePatrol(dt, sim) {
    if (this.ledgeAhead(sim)) this.facing *= -1;
    this.vx = this.facing * this.cfg.speed;
    const res = this.gravityMove(dt, sim);
    if (res.wall) this.facing = -res.wall;
  }

  updateHopper(dt, sim, p) {
    if (this.onGround) {
      this.vx = approach(this.vx, 0, 800 * dt);
      this.cool -= dt;
      if (this.cool <= 0) {
        if (p && Math.abs(p.cx - this.cx) < 6 * TILE && Math.abs(p.cy - this.cy) < 3 * TILE) this.facing = Math.sign(p.cx - this.cx) || this.facing;
        const ax = this.facing > 0 ? this.x + this.w + 8 : this.x - 8;
        if (sim.solidPx(ax, this.y + this.h - 4) && sim.solidPx(ax, this.y - 20)) this.facing *= -1;
        this.vy = -380;
        this.vx = this.facing * this.cfg.speed;
        this.cool = sim.rng.range(0.9, 1.5);
      }
    }
    const res = this.gravityMove(dt, sim);
    if (res.wall) this.vx = 0;
  }

  updateChaser(dt, sim, p, dist) {
    const c = this.cfg;
    const sees = p && dist < c.sight * TILE && Math.abs(p.cy - this.cy) < 3 * TILE && sim.lineClear(this.cx, this.cy, p.cx, p.cy);
    if (sees && !this.alerted) {
      this.alerted = true;
      sim.text(this.cx, this.y - 6, '!', '#ffdd33', 12);
    }
    if (!sees) this.alerted = false;
    let speed = c.speed;
    if (sees) {
      if (Math.abs(p.cx - this.cx) > 6) this.facing = Math.sign(p.cx - this.cx);
      speed = c.chase;
    }
    if (this.ledgeAhead(sim)) {
      if (sees && p.y > this.y) speed = c.chase;
      else if (sees) speed = 0;
      else this.facing *= -1;
    }
    this.vx = approach(this.vx, this.facing * speed, 600 * dt);
    const res = this.gravityMove(dt, sim);
    if (res.wall) {
      if (sees && c.jumper && this.onGround) this.vy = -470;
      else if (!sees) this.facing = -res.wall;
    }
    if (sees && c.jumper && this.onGround && p.y + p.h < this.y - 20 && Math.abs(p.cx - this.cx) < 60) this.vy = -500;
  }

  updateSwooper(dt, sim, p, dist) {
    this.retreat = Math.max(0, this.retreat - dt);
    const s = this.cfg.speed;
    let ax;
    let ay;
    const sees = p && dist < 7 * TILE && sim.lineClear(this.cx, this.cy, p.cx, p.cy);
    if (this.retreat > 0 && p) {
      ax = -Math.sign(p.cx - this.cx) * s;
      ay = -s;
    } else if (sees) {
      ax = ((p.cx - this.cx) / dist) * s;
      ay = ((p.cy - this.cy) / dist) * s + Math.sin(this.t * 9) * 50;
      this.facing = Math.sign(p.cx - this.cx) || this.facing;
    } else {
      ax = Math.sin(this.t * 0.8) * 40;
      ay = Math.sin(this.t * 3) * 30;
    }
    this.vx = approach(this.vx, ax, 320 * dt);
    this.vy = approach(this.vy, ay, 320 * dt);
    const res = moveBody(sim, this, dt);
    if (res.wall) this.vx = -this.vx;
  }

  updateShooter(dt, sim, p, dist) {
    const sees = p && dist < 9 * TILE && sim.lineClear(this.cx, this.cy, p.cx, p.cy);
    const s = this.cfg.speed;
    let tx = this.home.x + Math.sin(this.t * 0.7) * 30;
    let ty = this.home.y + Math.sin(this.t * 2) * 8;
    if (sees) {
      this.facing = Math.sign(p.cx - this.cx) || this.facing;
      tx = p.cx - Math.sign(p.cx - this.cx || 1) * 3.5 * TILE - this.w / 2;
      ty = p.cy - 1.5 * TILE + Math.sin(this.t * 2.2) * 10;
      this.cool -= dt;
      if (this.cool <= 0) {
        this.cool = sim.rng.range(1.8, 2.6);
        const a = Math.atan2(p.cy - this.cy, p.cx - this.cx);
        sim.projectiles.push({ kind: 'fire', x: this.cx, y: this.cy, vx: Math.cos(a) * 150, vy: Math.sin(a) * 150, g: 0, dmg: this.dmg, owner: 0, life: 4 });
        this.flash = 0.08;
        sim.sound('fire', this.cx, this.cy);
      }
    }
    this.vx = approach(this.vx, clamp((tx - this.x) * 1.5, -s, s), 220 * dt);
    this.vy = approach(this.vy, clamp((ty - this.y) * 1.5, -s, s), 220 * dt);
    moveBody(sim, this, dt);
  }

  // 幽魂可以穿墙，缓慢地飘向玩家
  updateGhost(dt, sim, p) {
    if (!p) return;
    const dx = p.cx - this.cx;
    const dy = p.cy - this.cy;
    const d = Math.hypot(dx, dy) || 1;
    const s = this.cfg.speed * (1 + 0.15 * Math.sin(this.t * 2));
    this.vx = approach(this.vx, (dx / d) * s, 120 * dt);
    this.vy = approach(this.vy, (dy / d) * s, 120 * dt);
    this.facing = Math.sign(dx) || this.facing;
    this.freeMove(dt);
    this.x = clamp(this.x, 2 * TILE, (sim.W - 2) * TILE - this.w);
    this.y = clamp(this.y, 2 * TILE, (sim.H - 2) * TILE - this.h);
  }

  takeHit(dmg, dir, knock, sim, attacker) {
    if (this.dead) return false;
    this.dormant = false;
    this.hp -= dmg;
    this.flash = 0.12;
    sim.burst(this.cx, this.cy, { n: 8, colors: ['#ff6060', '#a01818', '#ffffff'], speed: 120, life: 0.4, angle: dir > 0 ? 0 : Math.PI, spread: Math.PI * 0.9 });
    sim.text(this.cx, this.y - 4, `${Math.round(dmg)}`, dmg >= 4 ? '#ffb030' : '#ffffff', dmg >= 4 ? 11 : 9);
    sim.sound('hit', this.cx, this.cy);
    const k = this.cfg.heavy ? 0.3 : 1;
    this.stun = this.cfg.heavy ? 0.12 : 0.28;
    this.vx = dir * knock * k;
    this.vy = this.cfg.flying ? -40 : -150 * k;
    this.facing = -dir;
    if (this.hp <= 0) sim.killMonster(this, attacker, true);
    return true;
  }
}

// ---------- 世界 ----------
class Sim {
  constructor(seed, opts = {}) {
    this.seed = seed;
    this.opts = { pvp: false, timeLimit: TIME_LIMIT, ...opts };
    const w = generateWorld(seed);
    this.W = w.W;
    this.H = w.H;
    this.tiles = w.tiles;
    this.zone = w.zone;
    this.spawnInfo = w;
    this.rng = deriveRng(seed, 'sim');
    this.time = 0;
    this.timeLimit = this.opts.timeLimit;
    this.players = [];
    this.monsters = [];
    this.items = [];
    this.projectiles = [];
    this.bombs = [];
    this.chests = w.chests.map(c => ({ ...c, opened: false }));
    this.torches = w.torches.map(t => ({ x: t.x, y: t.y, life: t.permanent ? Infinity : TORCH_LIFE }));
    this.portals = [w.startPortal, ...w.exits];
    this.events = [];
    this.over = false;
    this.quakeT = 0;
    this.quakeWarned = false;
    for (const n of w.nests) this.monsters.push(new Monster(this, n.type, n.tx, n.ty, { dormant: true }));
  }

  addPlayer(id, name) {
    const s = this.spawnInfo.playerSpawn;
    const p = new Player(this, id, name, s.x - (this.players.length % 2), s.y);
    this.players.push(p);
    return p;
  }

  player(id) { return this.players.find(p => p.id === id); }

  // ---------- 地形 ----------
  at(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) return B.BEDROCK;
    return this.tiles[ty * this.W + tx];
  }

  solidAt(tx, ty) { return isSolid(this.at(tx, ty)); }
  solidPx(px, py) { return this.solidAt(Math.floor(px / TILE), Math.floor(py / TILE)); }

  zoneAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) return 3;
    return this.zone[ty * this.W + tx];
  }

  setTile(tx, ty, t) {
    this.tiles[ty * this.W + tx] = t;
    this.emit({ t: 'tile', x: tx, y: ty });
  }

  touchesLava(b) {
    const l = Math.floor((b.x + 2) / TILE);
    const r = Math.floor((b.x + b.w - 2) / TILE);
    const t = Math.floor((b.y + b.h * 0.4) / TILE);
    const bt = Math.floor((b.y + b.h - 1) / TILE);
    for (let ty = t; ty <= bt; ty++) for (let tx = l; tx <= r; tx++) if (this.at(tx, ty) === B.LAVA) return true;
    return false;
  }

  // 两点之间是否没有实心方块阻挡
  lineClear(x0, y0, x1, y1) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(d / (TILE / 3));
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      if (this.solidPx(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k)) return false;
    }
    return true;
  }

  canPlace(tx, ty) {
    const t = this.at(tx, ty);
    if (t !== B.AIR && t !== B.LAVA) return '这里不能放置';
    const box = { x: tx * TILE, y: ty * TILE, w: TILE, h: TILE };
    const blockers = [...this.players.filter(p => p.active), ...this.monsters, ...this.chests.map(c => ({ x: c.tx * TILE, y: c.ty * TILE, w: TILE, h: TILE }))];
    if (blockers.some(b => overlap(box, b))) return '有东西挡住了';
    if (this.portals.some(p => overlap(box, this.portalBox(p)))) return '不能堵住传送门';
    if (this.torches.some(c => c.x === tx && c.y === ty)) return '这里有火把';
    return null;
  }

  portalBox(p) {
    return { x: p.tx * TILE + 4, y: (p.ty - 1) * TILE + 4, w: TILE - 8, h: TILE * 2 - 4 };
  }

  chestAt(tx, ty) {
    return this.chests.find(c => !c.opened && c.tx === tx && c.ty === ty);
  }

  // ---------- 事件 ----------
  emit(e) { this.events.push(e); }
  sound(name, x, y) { this.emit({ t: 'sound', name, x, y }); }
  burst(x, y, o) { this.emit({ t: 'burst', x, y, ...o }); }
  text(x, y, str, color = '#fff', size = 9) { this.emit({ t: 'text', x, y, str, color, size }); }
  msg(p, text, color = '#fff') { this.emit({ t: 'msg', id: p.id, text, color }); }

  // ---------- 掉落 ----------
  pickLoot(r, z, filter = () => true) {
    const pool = LOOT.filter(l => (l.z || 0) <= z && filter(ITEMS[l.id]));
    const l = r.weighted(pool, x => x.w * (x.z ? 1 + (z - x.z) * 0.35 : 1));
    return { id: l.id, n: r.int(l.n[0], l.n[1]) };
  }

  dropLoot(r, z, px, py, filter) {
    const it = this.pickLoot(r, z, filter);
    this.spawnItem(it.id, it.n, px, py, r.range(-60, 60), r.range(-260, -160));
  }

  spawnItem(id, n, px, py, vx = 0, vy = 0, delay = 0.35) {
    this.items.push({ id, n, x: px - 7, y: py - 7, w: 14, h: 14, vx, vy, age: -delay + 0.35, onGround: false, notice: 0 });
  }

  breakTile(tx, ty, player, byBomb = false) {
    const t = this.at(tx, ty);
    const def = BLOCKS[t];
    this.setTile(tx, ty, B.AIR);
    const px = tx * TILE + TILE / 2;
    const py = ty * TILE + TILE / 2;
    this.burst(px, py, { n: byBomb ? 4 : 10, colors: [def.color, '#00000080', '#ffffff40'], speed: 110, life: 0.45, size: 3 });
    if (!byBomb) this.sound('break', px, py);
    if (player) player.stats.dug++;
    const z = this.zoneAt(tx, ty);
    const r = deriveRng(this.seed, 'dig', tx, ty);
    if (t === B.GOLD) {
      this.spawnItem('coin', r.int(3, 8), px, py, r.range(-50, 50), -200);
      if (r.chance(0.12)) this.dropLoot(r, z, px, py, d => d.kind === 'treasure');
      return;
    }
    if (t === B.GEM) {
      this.dropLoot(r, Math.min(3, z + 1), px, py, d => d.kind === 'treasure' && d.value >= 80);
      return;
    }
    if (!def.natural) return;
    const roll = r.next();
    const far = Math.hypot(tx - this.spawnInfo.spawn.x, ty - this.spawnInfo.spawn.y) > SAFE_RADIUS;
    if (far && roll < DIG_MONSTER_CHANCE[z]) {
      const pool = MONSTER_ORDER.filter(m => MONSTERS[m].z <= z);
      const type = r.weighted(pool, m => MONSTERS[m].w8);
      this.monsters.push(new Monster(this, type, tx, ty, { emerge: true }));
      this.burst(px, py, { n: 16, colors: ['#a040ff', '#602080', '#ffffff'], speed: 120, life: 0.5 });
      this.sound('emerge', px, py);
      return;
    }
    const pity = player && player.dry >= PITY_DIGS;
    if (roll < DIG_MONSTER_CHANCE[z] + DIG_ITEM_CHANCE[z] || pity) {
      this.dropLoot(pity ? this.rng : r, z, px, py);
      if (player) player.dry = 0;
      this.sound('loot', px, py);
    } else if (player) {
      player.dry++;
    }
  }

  openChest(chest, player) {
    if (chest.opened) return;
    chest.opened = true;
    const r = deriveRng(this.seed, 'chest', chest.tx, chest.ty);
    const px = chest.tx * TILE + TILE / 2;
    const py = chest.ty * TILE + TILE / 2;
    this.dropLoot(r, chest.zone, px, py, d => d.kind === 'treasure');
    const n = chest.zone >= 2 ? 4 : 3;
    for (let i = 0; i < n; i++) this.dropLoot(r, chest.zone, px, py);
    this.sound('chest', px, py);
    this.burst(px, py, { n: 22, colors: ['#ffe070', '#ffffff', '#ffb020'], speed: 140, life: 0.6, gravity: 200 });
    if (player) player.stats.chests++;
  }

  // ---------- 战斗 ----------
  nearestPlayer(x, y) {
    let best = null;
    let bd = Infinity;
    for (const p of this.players) {
      if (!p.active) continue;
      const d = (p.cx - x) ** 2 + (p.cy - y) ** 2;
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  playerStrike(p, box, dmg, knock) {
    for (const m of this.monsters) {
      if (m.dead || m.lastSwing === p.swingId || !overlap(box, m)) continue;
      m.lastSwing = p.swingId;
      m.takeHit(dmg, p.facing, knock, this, p);
    }
    for (const c of this.chests) {
      if (!c.opened && overlap(box, { x: c.tx * TILE + 4, y: c.ty * TILE + 10, w: 24, h: 22 })) this.openChest(c, p);
    }
    if (this.opts.pvp) {
      for (const o of this.players) {
        if (o === p || !o.active || o.lastSwing === p.swingId || !overlap(box, o)) continue;
        o.lastSwing = p.swingId;
        o.hurt(Math.max(1, Math.round(dmg / 2)), p.cx, this, `被 ${p.name} 击倒`);
      }
    }
  }

  killMonster(m, attacker, drops) {
    if (m.dead) return;
    m.dead = true;
    this.burst(m.cx, m.cy, { n: 18, colors: ['#c03030', '#801818', '#ff6060'], speed: 150, life: 0.6, size: 3 });
    this.sound('enemyDie', m.cx, m.cy);
    if (attacker) attacker.stats.kills++;
    if (drops && this.rng.chance(m.cfg.drop)) this.dropLoot(this.rng, m.zone, m.cx, m.cy);
  }

  killPlayer(p, cause) {
    if (!p.active) return;
    p.dead = true;
    p.deathCause = cause;
    p.lostValue = p.treasureValue();
    p.setState('dead');
    p.setAnim('die', true);
    p.vy = -200;
    // 身上的物品散落在原地，联机时其他玩家可以捡走
    p.inv.forEach((s, i) => {
      if (!s) return;
      this.spawnItem(s.id, s.n, p.cx, p.cy, Math.cos(i * 0.8) * 120, -180 - (i % 3) * 40, 1);
      p.inv[i] = null;
    });
    this.sound('die', p.cx, p.cy);
    this.emit({ t: 'dead', id: p.id, cause });
  }

  extract(p) {
    if (!p.active) return;
    p.extracted = true;
    p.score = p.treasureValue();
    this.sound('extract', p.cx, p.cy);
    this.burst(p.cx, p.cy, { n: 40, colors: ['#80c0ff', '#ffffff', '#ffe060'], speed: 200, gravity: 0, life: 0.8 });
    this.emit({ t: 'extracted', id: p.id, score: p.score });
  }

  explode(b) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const r = 2.3;
    const owner = this.player(b.owner);
    const tx0 = Math.floor(cx / TILE);
    const ty0 = Math.floor(cy / TILE);
    for (let ty = ty0 - 3; ty <= ty0 + 3; ty++) {
      for (let tx = tx0 - 3; tx <= tx0 + 3; tx++) {
        if (Math.hypot(tx + 0.5 - cx / TILE, ty + 0.5 - cy / TILE) > r) continue;
        const t = this.at(tx, ty);
        if (isSolid(t) && BLOCKS[t].tier <= 1) this.breakTile(tx, ty, owner, true);
        const chest = this.chestAt(tx, ty);
        if (chest) this.openChest(chest, owner);
      }
    }
    const R = 2.8 * TILE;
    for (const m of this.monsters) {
      if (!m.dead && Math.hypot(m.cx - cx, m.cy - cy) < R) m.takeHit(8, Math.sign(m.cx - cx) || 1, 300, this, owner);
    }
    for (const p of this.players) {
      if (p.active && Math.hypot(p.cx - cx, p.cy - cy) < R) p.hurt(4, cx, this, '被炸弹炸死了', true);
    }
    this.sound('boom', cx, cy);
    this.burst(cx, cy, { n: 40, colors: ['#ff9020', '#ffd040', '#ff4010', '#555'], speed: 260, life: 0.7, size: 3 });
    this.emit({ t: 'shake', amount: 10, x: cx, y: cy });
    this.emit({ t: 'flash', x: cx, y: cy, r: 5, life: 0.5 });
  }

  // ---------- 主循环 ----------
  step(dt) {
    if (this.over) return;
    this.time += dt;
    for (const p of this.players) p.update(dt, this);
    for (const m of this.monsters) if (!m.dead) m.update(dt, this);
    this.updateProjectiles(dt);
    this.updateBombs(dt);
    this.updateItems(dt);
    this.updateTorches(dt);
    this.collide();
    this.monsters = this.monsters.filter(m => !m.dead);
    this.updateCollapse(dt);
    for (const p of this.players) p.input.pressed = {};
    if (this.players.length && this.players.every(p => !p.active)) {
      this.over = true;
      this.emit({ t: 'over' });
    }
  }

  updateProjectiles(dt) {
    for (const pr of this.projectiles) {
      pr.life -= dt;
      pr.vy += pr.g * dt;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      if (pr.life <= 0 || this.solidPx(pr.x, pr.y)) {
        pr.dead = true;
        this.burst(pr.x, pr.y, { n: 6, colors: pr.kind === 'fire' ? ['#ff9020', '#ffd040'] : ['#c8a070', '#888'], speed: 80, life: 0.3 });
        continue;
      }
      const box = { x: pr.x - 4, y: pr.y - 4, w: 8, h: 8 };
      if (pr.kind === 'arrow') {
        const m = this.monsters.find(e => !e.dead && overlap(box, e));
        if (m) {
          pr.dead = true;
          m.takeHit(pr.dmg, Math.sign(pr.vx), 90, this, this.player(pr.owner));
          continue;
        }
        if (this.opts.pvp) {
          const o = this.players.find(p => p.id !== pr.owner && p.active && overlap(box, p));
          if (o) {
            pr.dead = true;
            o.hurt(Math.max(1, Math.round(pr.dmg / 2)), pr.x, this, '被箭射倒');
          }
        }
      } else {
        const p = this.players.find(e => e.active && overlap(box, e));
        if (p && p.hurt(pr.dmg, pr.x, this, '被魔眼烧死了')) pr.dead = true;
      }
    }
    this.projectiles = this.projectiles.filter(p => !p.dead);
  }

  updateBombs(dt) {
    for (const b of this.bombs) {
      b.fuse -= dt;
      b.vy = Math.min(b.vy + GRAVITY * dt, MAX_FALL);
      const pvx = b.vx;
      const res = moveBody(this, b, dt);
      if (res.wall) b.vx = -pvx * 0.4;
      if (res.landed) {
        b.vy = res.impact > 200 ? -res.impact * 0.35 : 0;
        b.vx *= 0.6;
      }
      if (b.fuse <= 0) {
        b.dead = true;
        this.explode(b);
      }
    }
    this.bombs = this.bombs.filter(b => !b.dead);
  }

  updateItems(dt) {
    for (const it of this.items) {
      it.age += dt;
      it.notice = Math.max(0, it.notice - dt);
      it.vy = Math.min(it.vy + GRAVITY * 0.8 * dt, MAX_FALL);
      const pvx = it.vx;
      const res = moveBody(this, it, dt);
      if (res.wall) it.vx = -pvx * 0.4;
      if (it.onGround) it.vx = approach(it.vx, 0, 400 * dt);
      if (this.touchesLava(it)) {
        it.dead = true;
        this.burst(it.x + 7, it.y + 7, { n: 8, colors: ['#ff8020', '#555'], speed: 80, life: 0.4 });
        this.sound('sizzle', it.x, it.y);
      }
    }
    for (const p of this.players) {
      if (!p.active) continue;
      for (const it of this.items) if (!it.dead && it.age > 0.35 && overlap(p, it)) this.pickup(p, it);
    }
    this.items = this.items.filter(it => !it.dead && it.n > 0);
  }

  pickup(p, it) {
    const def = ITEMS[it.id];
    if (def.kind === 'equip') {
      const cur = def.slot === 'weapon' ? p.weapon.level : def.slot === 'pick' ? p.pick.level : p[def.slot] ? 1 : 0;
      if (def.level <= cur) {
        if (it.notice <= 0) {
          it.notice = 3;
          this.msg(p, `已经有更好的装备，${def.name} 留在原地`, '#aaa');
        }
        return;
      }
      if (def.slot === 'weapon') p.weapon = { name: def.name, icon: def.icon, dmg: def.dmg, level: def.level };
      else if (def.slot === 'pick') p.pick = { name: def.name, icon: def.icon, tint: def.tint, power: def.power, level: def.level };
      else {
        p[def.slot] = true;
        if (def.slot === 'shield') {
          p.maxHp += 4;
          p.hp += 4;
        }
      }
      it.dead = true;
      this.sound('equip', p.cx, p.cy);
      this.emit({ t: 'banner', id: p.id, title: `获得 ${def.name}`, sub: def.desc });
      return;
    }
    const left = p.addItem(it.id, it.n);
    if (left === it.n) {
      if (it.notice <= 0) {
        it.notice = 3;
        this.msg(p, '背包满了（丢弃选中的物品可以腾出空位）', '#ff9090');
      }
      return;
    }
    const got = it.n - left;
    it.n = left;
    if (left <= 0) it.dead = true;
    this.sound(def.kind === 'treasure' ? 'treasure' : 'pickup', p.cx, p.cy);
    const label = def.kind === 'treasure' ? `${def.name} +${def.value * got}` : `${def.name} ×${got}`;
    this.text(p.cx, p.y - 8, label, def.kind === 'treasure' ? '#ffe070' : '#d0e8ff', 8);
  }

  updateTorches(dt) {
    for (const t of this.torches) {
      t.life -= dt;
      if (this.solidAt(t.x, t.y)) t.life = 0;
    }
    const out = this.torches.filter(t => t.life <= 0);
    for (const t of out) this.burst(t.x * TILE + 16, t.y * TILE + 10, { n: 6, colors: ['#666', '#999'], speed: 30, gravity: -40, life: 0.8 });
    if (out.length) this.torches = this.torches.filter(t => t.life > 0);
  }

  collide() {
    for (const m of this.monsters) {
      if (m.dead || m.dormant || m.stun > 0.3) continue;
      for (const p of this.players) {
        if (!p.active || !overlap(p, m)) continue;
        if (p.hurt(m.dmg, m.cx, this, `被${m.cfg.name}击倒`) && m.cfg.ai === 'swooper') m.retreat = 1.2;
      }
    }
  }

  get timeLeft() { return Math.max(0, this.timeLimit - this.time); }

  updateCollapse(dt) {
    const left = this.timeLeft;
    if (left <= QUAKE_TIME) {
      if (!this.quakeWarned) {
        this.quakeWarned = true;
        this.emit({ t: 'quake', warn: true });
      }
      this.quakeT -= dt;
      if (this.quakeT <= 0) {
        this.quakeT = this.rng.range(2.5, 5);
        this.emit({ t: 'quake' });
      }
    }
    if (left <= 0) {
      for (const p of this.players) if (p.active) this.killPlayer(p, '被坍塌的矿洞掩埋');
    }
  }
}
