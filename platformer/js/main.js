'use strict';

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const view = document.createElement('canvas');
view.width = VIEW_W;
view.height = VIEW_H;
const g = view.getContext('2d');
const lightCanvas = document.createElement('canvas');
lightCanvas.width = VIEW_W;
lightCanvas.height = VIEW_H;
const lg = lightCanvas.getContext('2d');

const vignette = (() => {
  const cv = document.createElement('canvas');
  cv.width = VIEW_W;
  cv.height = VIEW_H;
  const c = cv.getContext('2d');
  const gr = c.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.35, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.62);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(1, 'rgba(0,0,0,0.55)');
  c.fillStyle = gr;
  c.fillRect(0, 0, VIEW_W, VIEW_H);
  return cv;
})();

let screenScale = 1;
let screenX = 0;
let screenY = 0;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  screenScale = Math.min(canvas.width / VIEW_W, canvas.height / VIEW_H);
  screenX = Math.floor((canvas.width - VIEW_W * screenScale) / 2);
  screenY = Math.floor((canvas.height - VIEW_H * screenScale) / 2);
}

const STEP = 1 / 60;
const ENEMY_CHARS = { s: 'slime', r: 'rat', k: 'skeleton', g: 'goblin', o: 'ogre', e: 'eye', b: 'bat', B: 'dragon' };
const BEST_KEY = 'dungeon-adventurer-best';
const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];

function loadBest() {
  try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; }
}

function fillRoundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
  c.fill();
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const Game = {
  state: 'loading',
  stateT: 0,
  time: 0,
  error: null,
  levelIndex: 0,
  level: null,
  player: null,
  enemies: [],
  projectiles: [],
  pickups: [],
  chests: [],
  checkpoints: [],
  decor: [],
  portal: null,
  cam: { x: 0, y: 0 },
  rcam: { x: 0, y: 0 },
  shake: 0,
  hitstop: 0,
  score: 0,
  lives: 3,
  kills: 0,
  hasKey: false,
  needsKey: false,
  respawn: { x: 1, y: 1 },
  boss: null,
  banner: null,
  toastMsg: null,
  deathT: 0,
  levelTime: 0,
  totalTime: 0,
  fade: 0,
  lockHintT: -10,
  clearInfo: null,
  best: loadBest(),

  newGame() {
    this.score = 0;
    this.lives = 3;
    this.kills = 0;
    this.totalTime = 0;
    this.player = null;
    this.loadLevel(0);
  },

  loadLevel(index) {
    this.levelIndex = index;
    const lvl = (this.level = new Level(LEVELS[index]));
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.chests = [];
    this.checkpoints = [];
    this.decor = [];
    this.portal = null;
    this.boss = null;
    this.hasKey = false;
    this.levelTime = 0;
    this.deathT = 0;
    this.toastMsg = null;
    FX.clear();

    let start = { x: 1, y: 1 };
    let portalAt = null;
    let hasBoss = false;
    for (const s of lvl.spawns) {
      const px = s.x * TILE + TILE / 2;
      const py = s.y * TILE + TILE / 2;
      switch (s.ch) {
        case 'P': start = { x: s.x, y: s.y }; break;
        case 'c': this.pickups.push(new Pickup('coin', px, py)); break;
        case 'h': this.pickups.push(new Pickup('potion', px, py)); break;
        case 'a': this.pickups.push(new Pickup('arrows', px, py)); break;
        case 'K': this.pickups.push(new Pickup('key', px, py)); break;
        case 'T': this.chests.push(new Chest(s.x, s.y)); break;
        case 'S': this.checkpoints.push(new Checkpoint(s.x, s.y)); break;
        case 't': this.decor.push(new Decor('torch', s.x, s.y)); break;
        case 'f': this.decor.push(new Decor('brazier', s.x, s.y)); break;
        case 'X': portalAt = s; break;
        default:
          if (ENEMY_CHARS[s.ch]) {
            const e = new Enemy(ENEMY_CHARS[s.ch], s.x, s.y);
            if (e.cfg.ai === 'boss') hasBoss = true;
            this.enemies.push(e);
          }
      }
    }
    this.needsKey = lvl.spawns.some(s => s.ch === 'K');
    if (portalAt) this.portal = new Portal(portalAt.x, portalAt.y, !hasBoss);
    this.respawn = start;
    if (!this.player) this.player = new Player(start.x, start.y);
    else {
      this.player.hp = this.player.maxHp;
      this.player.spawn(start.x, start.y);
    }
    this.updateCamera(0, true);
    this.state = 'playing';
    this.stateT = 0;
    this.fade = 1;
    this.showBanner(lvl.name, hasBoss ? '击败炎龙，开启传送门' : '找到钥匙，解除传送门的封印', 3.2);
  },

  showBanner(title, sub, dur = 2.5) {
    this.banner = { title, sub, t: 0, dur };
  },

  toast(text, dur = 2) {
    this.toastMsg = { text, t: 0, dur };
  },

  saveBest() {
    if (this.score > this.best) {
      this.best = this.score;
      try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* 本地存储不可用时忽略 */ }
    }
  },

  // ---------- 更新 ----------
  update(dt) {
    this.time += dt;
    this.stateT += dt;
    if (Input.pressed('mute')) this.toast(Sound.toggleMute() ? '已静音' : '声音已开启', 1.2);

    switch (this.state) {
      case 'title':
        if (Input.pressed('start') || Input.pressed('jump')) {
          Sound.play('select');
          this.newGame();
        }
        break;
      case 'playing':
        if (Input.pressed('pause')) {
          this.state = 'paused';
          Sound.play('select');
          break;
        }
        this.updatePlaying(dt);
        break;
      case 'paused':
        if (Input.pressed('pause') || Input.pressed('start')) {
          this.state = 'playing';
          Sound.play('select');
        }
        break;
      case 'levelClear':
        this.tickUI(dt);
        this.updateAmbient(dt);
        FX.update(dt);
        if (this.stateT > 3.2) {
          if (this.levelIndex + 1 < LEVELS.length) {
            this.loadLevel(this.levelIndex + 1);
          } else {
            this.state = 'victory';
            this.stateT = 0;
            this.saveBest();
            Sound.play('victory');
          }
        }
        break;
      case 'gameover':
      case 'victory':
        this.tickUI(dt);
        if (this.stateT > 1 && (Input.pressed('start') || Input.pressed('jump'))) {
          Sound.play('select');
          this.state = 'title';
          this.stateT = 0;
        }
        break;
    }
  },

  tickUI(dt) {
    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.t > this.banner.dur) this.banner = null;
    }
    if (this.toastMsg) {
      this.toastMsg.t += dt;
      if (this.toastMsg.t > this.toastMsg.dur) this.toastMsg = null;
    }
    this.fade = Math.max(0, this.fade - dt * 2);
  },

  updateAmbient(dt) {
    for (const d of this.decor) d.update(dt);
    for (const c of this.checkpoints) c.update(dt);
    if (this.portal) this.portal.update(dt);
  },

  updatePlaying(dt) {
    this.tickUI(dt);
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      return;
    }
    this.levelTime += dt;
    this.totalTime += dt;
    const p = this.player;
    p.update(dt, this);
    for (const e of this.enemies) e.update(dt, this);
    for (const pr of this.projectiles) pr.update(dt, this);
    for (const it of this.pickups) it.update(dt, this);
    this.updateAmbient(dt);
    this.handleCollisions();
    this.enemies = this.enemies.filter(e => !e.dead);
    this.projectiles = this.projectiles.filter(pr => !pr.dead);
    this.pickups = this.pickups.filter(it => !it.dead);
    FX.update(dt);
    this.updateCamera(dt);
    this.shake = Math.max(0, this.shake - dt * 25);
    if (!p.alive) {
      this.deathT += dt;
      if (this.deathT > 2.2) this.afterDeath();
    }
  },

  handleCollisions() {
    const p = this.player;
    if (p.alive) {
      if (touchesLava(this.level, p)) {
        p.hurt(1, p.cx, this);
        if (p.alive) {
          p.setState('normal');
          p.vy = -640;
          p.canDouble = true;
          Sound.play('sizzle');
          FX.burst(p.cx, p.y + p.h, { count: 16, colors: ['#ff8020', '#ffd040', '#ff4010'], speed: 150, angle: -Math.PI / 2, spread: 1.6, life: 0.5 });
        }
      }
      if (p.alive && p.y > this.level.pxH + 60) {
        if (p.hp <= 2) p.die(this);
        else {
          p.hp -= 2;
          p.spawn(this.respawn.x, this.respawn.y);
          Sound.play('hurt');
          this.toast('坠入深渊！生命 -2');
        }
      }
      for (const e of this.enemies) {
        if (e.dead || !overlap(p, e) || e.mode === 'sleep') continue;
        if (p.hurt(e.cfg.dmg, e.cx, this) && e.cfg.ai === 'swooper') e.retreat = 1.2;
      }
      for (const pr of this.projectiles) {
        if (pr.dead || pr.owner !== 'enemy' || !overlap(p, pr.box)) continue;
        if (p.hurt(pr.dmg, pr.x, this) && pr.kind === 'fire') pr.kill(this, false);
      }
      for (const it of this.pickups) {
        if (!it.dead && (!it.physics || it.age > 0.3) && overlap(p, it)) this.collect(it);
      }
      for (const c of this.checkpoints) {
        if (!c.active && overlap(p, c)) this.activateCheckpoint(c);
      }
      const portal = this.portal;
      if (portal && portal.active && portal.appear >= 1 && overlap(p, portal)) {
        if (this.needsKey && !this.hasKey) {
          if (this.time - this.lockHintT > 2.5) {
            this.lockHintT = this.time;
            this.toast('传送门被封印了，需要找到钥匙');
            Sound.play('empty');
          }
        } else {
          this.completeLevel();
        }
      }
    }

    for (const pr of this.projectiles) {
      if (pr.dead || pr.owner !== 'player') continue;
      const b = pr.box;
      for (const e of this.enemies) {
        if (!e.dead && overlap(b, e)) {
          e.takeHit(pr.dmg, Math.sign(pr.vx), 90, this);
          pr.kill(this);
          break;
        }
      }
      if (pr.dead) continue;
      for (const c of this.chests) {
        if (!c.opened && overlap(b, c)) {
          c.open(this);
          pr.kill(this);
          break;
        }
      }
    }
  },

  playerStrike(box, dmg, knock, swingId, dir) {
    let hit = false;
    for (const e of this.enemies) {
      if (e.dead || e.lastSwing === swingId || !overlap(box, e)) continue;
      e.lastSwing = swingId;
      if (e.takeHit(dmg, dir, knock, this)) hit = true;
    }
    for (const c of this.chests) {
      if (!c.opened && overlap(box, c)) c.open(this);
    }
    for (const pr of this.projectiles) {
      if (pr.dead || pr.owner !== 'enemy' || pr.kind !== 'fire' || !overlap(box, pr.box)) continue;
      pr.kill(this, false);
      this.score += 5;
      Sound.play('parry');
      FX.text(pr.x, pr.y - 6, '格挡！', '#80e0ff', 9);
    }
    if (hit) {
      this.hitstop = Math.max(this.hitstop, 0.045);
      this.shake = Math.max(this.shake, 3);
    }
  },

  collect(it) {
    const p = this.player;
    it.dead = true;
    switch (it.kind) {
      case 'coin':
        this.score += 10;
        Sound.play('coin');
        FX.burst(it.cx, it.cy, { count: 5, colors: ['#ffe070', '#fff'], speed: 60, life: 0.3, gravity: 0 });
        FX.text(it.cx, it.y - 2, '+10', '#ffe070', 8);
        break;
      case 'potion':
        if (p.hp < p.maxHp) {
          p.hp = Math.min(p.maxHp, p.hp + 2);
          FX.text(it.cx, it.y - 2, '生命 +2', '#ff7090', 9);
        } else {
          this.score += 50;
          FX.text(it.cx, it.y - 2, '+50', '#ffe070', 9);
        }
        Sound.play('heal');
        FX.burst(it.cx, it.cy, { count: 12, colors: ['#ff7090', '#ffc0d0'], speed: 80, life: 0.5, gravity: -80 });
        break;
      case 'arrows':
        p.arrows += 5;
        Sound.play('coin');
        FX.text(it.cx, it.y - 2, '箭矢 +5', '#d0e8ff', 9);
        break;
      case 'key':
        this.hasKey = true;
        Sound.play('key');
        FX.burst(it.cx, it.cy, { count: 24, colors: ['#ffe070', '#fff', '#ffb020'], speed: 160, life: 0.7, gravity: 0 });
        this.showBanner('获得钥匙', '传送门的封印已解除', 2.2);
        break;
    }
  },

  activateCheckpoint(c) {
    c.active = true;
    this.respawn = { x: c.tx, y: c.ty };
    const p = this.player;
    p.hp = Math.min(p.maxHp, p.hp + 2);
    Sound.play('checkpoint');
    FX.burst(c.x + 16, c.y + 20, { count: 20, colors: ['#80e0ff', '#ffffff'], speed: 120, life: 0.6, gravity: -50 });
    this.toast('检查点已激活 · 生命 +2');
  },

  completeLevel() {
    if (this.state !== 'playing') return;
    const p = this.player;
    const timeBonus = Math.max(0, Math.round((240 - this.levelTime) * 2));
    this.clearInfo = { bonus: 500 + timeBonus, time: this.levelTime, last: this.levelIndex + 1 >= LEVELS.length };
    this.score += this.clearInfo.bonus;
    this.state = 'levelClear';
    this.stateT = 0;
    Sound.play('portal');
    FX.burst(p.cx, p.cy, { count: 40, colors: ['#80c0ff', '#ffffff', '#ffe060'], speed: 200, life: 0.9, gravity: 0 });
  },

  onPlayerDeath() {
    this.deathT = 0;
    this.shake = Math.max(this.shake, 8);
  },

  afterDeath() {
    this.lives--;
    if (this.lives <= 0) {
      this.state = 'gameover';
      this.stateT = 0;
      this.saveBest();
      Sound.play('gameover');
      return;
    }
    const p = this.player;
    p.hp = p.maxHp;
    p.arrows = Math.max(p.arrows, 5);
    p.spawn(this.respawn.x, this.respawn.y);
    this.deathT = 0;
    this.fade = 1;
    this.projectiles = [];
    // 首领战失败后，炎龙恢复满血并重新入睡
    const b = this.boss;
    if (b && !b.dead) {
      b.hp = b.maxHp;
      b.enraged = false;
      b.x = b.home.x;
      b.y = b.home.y;
      b.vx = b.vy = 0;
      b.setMode('sleep');
      this.boss = null;
    }
    this.updateCamera(0, true);
    this.toast(`剩余生命 ×${this.lives}`);
  },

  onEnemyKilled(e) {
    this.kills++;
    this.score += e.cfg.score;
    Sound.play('enemyDie');
    FX.burst(e.cx, e.cy, { count: e.cfg.ai === 'boss' ? 80 : 22, colors: e.cfg.blood, speed: e.cfg.ai === 'boss' ? 300 : 170, life: 0.7, size: 3 });
    FX.burst(e.cx, e.cy, { count: 8, colors: ['#666', '#999'], speed: 50, life: 0.8, gravity: -40, size: 4 });
    FX.text(e.cx, e.y - 8, `+${e.cfg.score}`, '#ffe070', 9);
    if (e.cfg.ai === 'boss') {
      this.onBossDefeated(e);
      return;
    }
    const r = Math.random();
    if (r < 0.12) this.pickups.push(new Pickup('potion', e.cx, e.cy, rand(-40, 40), -260, true));
    else if (r < 0.26) this.pickups.push(new Pickup('arrows', e.cx, e.cy, rand(-40, 40), -260, true));
    else if (r < 0.7) this.pickups.push(new Pickup('coin', e.cx, e.cy, rand(-60, 60), -300, true));
  },

  onBossAwake(e) {
    this.boss = e;
    this.showBanner('炎龙', '地牢深处的主宰苏醒了！', 2.2);
    Sound.play('roar');
    this.shake = 12;
  },

  onBossEnrage(e) {
    this.showBanner('炎龙 狂暴化！', '攻击变得更加猛烈', 1.8);
    Sound.play('roar');
    this.shake = 10;
    for (const dx of [-120, 120]) {
      const tx = clamp(Math.floor((e.cx + dx) / TILE), 1, this.level.w - 2);
      const bat = new Enemy('bat', tx, Math.max(2, Math.floor(e.y / TILE) - 3));
      this.enemies.push(bat);
      FX.burst(bat.cx, bat.cy, { count: 16, colors: ['#a040ff', '#ffffff'], speed: 120, life: 0.5, gravity: 0 });
    }
  },

  onBossSlam(e) {
    this.shake = 12;
    Sound.play('slam');
    const y = e.y + e.h;
    FX.burst(e.cx, y, { count: 30, colors: ['#888', '#bbb', '#ff9020'], speed: 220, angle: -Math.PI / 2, spread: Math.PI, life: 0.6 });
    const speed = e.enraged ? 260 : 200;
    this.spawnShock(e.x - 4, y, -1, speed);
    this.spawnShock(e.x + e.w + 4, y, 1, speed);
  },

  onBossDefeated(e) {
    this.boss = null;
    this.hitstop = 0.25;
    this.shake = 18;
    Sound.play('roar');
    for (let i = 0; i < 6; i++) {
      FX.burst(e.cx + rand(-30, 30), e.cy + rand(-30, 30), { count: 20, colors: ['#ff8020', '#ffd040', '#ff4010', '#fff'], speed: 250, life: 0.9, size: 3 });
    }
    for (const other of this.enemies) if (!other.dead && other !== e) other.kill(this);
    for (let i = 0; i < 12; i++) this.pickups.push(new Pickup('coin', e.cx, e.cy, rand(-160, 160), rand(-450, -250), true));
    this.projectiles = this.projectiles.filter(pr => pr.owner === 'player');
    if (this.portal) this.portal.active = true;
    this.showBanner('炎龙 被击败了！', '传送门已开启', 3);
  },

  spawnArrow(x, y, dir) {
    this.projectiles.push(new Projectile({ x, y, vx: dir * 430, vy: 0, gravity: 30, owner: 'player', dmg: 2, kind: 'arrow', r: 4, life: 2 }));
    Sound.play('shoot');
  },

  spawnFireball(x, y, vx, vy, { size = 1, gravity = 0, dmg = 1, splash = false } = {}) {
    this.projectiles.push(new Projectile({ x, y, vx, vy, gravity, dmg, size, splash, kind: 'fire', owner: 'enemy', r: 4 + 4 * size, life: 4 }));
    Sound.play('fire');
  },

  spawnShock(x, y, dir, speed) {
    this.projectiles.push(new Projectile({ x, y, vx: dir * speed, vy: 0, kind: 'shock', owner: 'enemy', dmg: 1, r: 6, life: 1.8 }));
  },

  spawnFlame(x, y) {
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (!this.level.isGround(tx, ty)) return;
    this.projectiles.push(new Projectile({ x, y: ty * TILE, vx: 0, vy: 0, kind: 'shock', owner: 'enemy', dmg: 1, r: 6, life: 1.1 }));
  },

  updateCamera(dt, snap = false) {
    const p = this.player;
    const L = this.level;
    const tx = clamp(p.cx + p.facing * 40 - VIEW_W / 2, 0, Math.max(0, L.pxW - VIEW_W));
    const ty = clamp(p.cy - VIEW_H * 0.5, 0, Math.max(0, L.pxH - VIEW_H));
    if (snap) {
      this.cam.x = tx;
      this.cam.y = ty;
      return;
    }
    this.cam.x += (tx - this.cam.x) * (1 - Math.exp(-dt * 5));
    this.cam.y += (ty - this.cam.y) * (1 - Math.exp(-dt * 4));
  },

  // ---------- 绘制 ----------
  render() {
    g.imageSmoothingEnabled = false;
    if (this.state === 'loading' || this.state === 'title') this.drawTitleScene();
    else this.drawWorld();

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view, screenX, screenY, VIEW_W * screenScale, VIEW_H * screenScale);
    ctx.setTransform(screenScale, 0, 0, screenScale, screenX, screenY);
    this.drawUI(ctx);
  },

  drawBackground(theme, cam) {
    g.fillStyle = theme.sky;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    g.save();
    g.translate(-(((cam.x * 0.5) % TILE) + TILE), -(((cam.y * 0.5) % TILE) + TILE));
    g.fillStyle = backgroundPattern(g, theme);
    g.fillRect(0, 0, VIEW_W + TILE * 2, VIEW_H + TILE * 2);
    g.restore();
  },

  drawWorld() {
    const L = this.level;
    const sh = this.shake;
    const cam = (this.rcam = {
      x: Math.round(this.cam.x + (Math.random() - 0.5) * sh),
      y: Math.round(this.cam.y + (Math.random() - 0.5) * sh),
    });
    this.drawBackground(L.theme, cam);
    for (const d of this.decor) d.draw(g, cam);
    for (const c of this.checkpoints) c.draw(g, cam);
    if (this.portal) this.portal.draw(g, cam, this);
    L.draw(g, cam, this.time);
    for (const c of this.chests) c.draw(g, cam);
    for (const it of this.pickups) it.draw(g, cam);
    for (const e of this.enemies) e.draw(g, cam);
    if (this.state !== 'levelClear') this.player.draw(g, cam);
    for (const pr of this.projectiles) pr.draw(g, cam);
    FX.draw(g, cam);
    this.drawLighting(cam, L.theme.ambient, this.collectLights(cam));
  },

  collectLights(cam) {
    const lights = [];
    const p = this.player;
    lights.push({ x: p.cx, y: p.cy, r: 150, a: 0.92 });
    for (const d of this.decor) lights.push(d.light);
    for (const c of this.checkpoints) if (c.active) lights.push({ x: c.x + 16, y: c.y + 30, r: 70, a: 0.8, color: 'rgba(80,200,255,0.18)' });
    const portal = this.portal;
    if (portal && portal.appear > 0) lights.push({ x: portal.x + portal.w / 2, y: portal.y + portal.h / 2, r: 100 * portal.appear, a: 0.9, color: 'rgba(80,140,255,0.25)' });
    for (const pr of this.projectiles) if (pr.kind !== 'arrow') lights.push({ x: pr.x, y: pr.y, r: 55, a: 0.8, color: 'rgba(255,120,30,0.28)' });
    for (const it of this.pickups) if (it.kind === 'key') lights.push({ x: it.cx, y: it.cy, r: 50, a: 0.7, color: 'rgba(255,220,80,0.2)' });
    for (const e of this.enemies) if (e.enraged) lights.push({ x: e.cx, y: e.cy, r: 90, a: 0.6, color: 'rgba(255,60,20,0.2)' });
    for (const l of this.level.visibleLavaSurfaces(cam)) lights.push({ x: l.x, y: l.y, r: 60, a: 0.75, color: 'rgba(255,90,20,0.16)' });
    return lights;
  },

  drawLighting(cam, ambient, lights) {
    lg.globalCompositeOperation = 'source-over';
    lg.clearRect(0, 0, VIEW_W, VIEW_H);
    lg.fillStyle = ambient;
    lg.fillRect(0, 0, VIEW_W, VIEW_H);
    lg.globalCompositeOperation = 'destination-out';
    const visible = [];
    for (const l of lights) {
      const x = l.x - cam.x;
      const y = l.y - cam.y;
      if (x < -l.r || x > VIEW_W + l.r || y < -l.r || y > VIEW_H + l.r) continue;
      visible.push({ ...l, x, y });
      const gr = lg.createRadialGradient(x, y, 0, x, y, l.r);
      gr.addColorStop(0, `rgba(0,0,0,${l.a})`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      lg.fillStyle = gr;
      lg.fillRect(x - l.r, y - l.r, l.r * 2, l.r * 2);
    }
    g.drawImage(lightCanvas, 0, 0);
    g.globalCompositeOperation = 'lighter';
    for (const l of visible) {
      if (!l.color) continue;
      const r = l.r * 0.8;
      const gr = g.createRadialGradient(l.x, l.y, 0, l.x, l.y, r);
      gr.addColorStop(0, l.color);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(l.x - r, l.y - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = 'source-over';
    g.drawImage(vignette, 0, 0);
  },

  drawTitleScene() {
    const theme = THEMES.stone;
    const cam = { x: this.time * 12, y: 0 };
    g.fillStyle = '#000';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    if (this.state === 'loading') return;
    this.drawBackground(theme, cam);
    const floorY = VIEW_H - 64;
    for (let x = 0; x < VIEW_W; x += TILE) {
      drawTile(g, theme.solid, x, floorY);
      drawTile(g, theme.solid, x, floorY + TILE);
      g.fillStyle = 'rgba(0,0,0,0.38)';
      g.fillRect(x, floorY + TILE, TILE, TILE);
    }
    g.fillStyle = theme.edge;
    g.fillRect(0, floorY, VIEW_W, 2);

    const flameFrame = Math.floor(this.time * 12) % SPR.brazier.length;
    const torchFrame = Math.floor(this.time * 8) % SPR.torch.length;
    for (const x of [96, 512]) drawTile(g, SPR.brazier[flameFrame], x, floorY - TILE);
    for (const x of [40, 200, 408, 568]) drawTile(g, SPR.torch[torchFrame], x, 150);

    // 主角待机动画放大 3 倍
    const anim = HERO_ANIMS.idle;
    const f = anim.frames[Math.floor(this.time * anim.fps) % anim.frames.length];
    g.drawImage(Images.hero, f.x, f.y, HERO_FW, HERO_FH, VIEW_W / 2 - 72, floorY - 111 + 3, HERO_FW * 3, HERO_FH * 3);

    const bob = Math.abs(Math.sin(this.time * 3)) * 4;
    g.save();
    g.translate(180, floorY + 2);
    g.drawImage(Images.tiles, ENEMY_TYPES.slime.spr.x, ENEMY_TYPES.slime.spr.y, TILE, TILE, -24, -48 - bob, 48, 48);
    g.restore();
    g.drawImage(Images.tiles, ENEMY_TYPES.skeleton.spr.x, ENEMY_TYPES.skeleton.spr.y, TILE, TILE, 420, floorY - 62, 64, 64);
    g.drawImage(Images.tiles, ENEMY_TYPES.eye.spr.x, ENEMY_TYPES.eye.spr.y, TILE, TILE, 520, 200 + Math.sin(this.time * 2) * 8, 40, 40);

    const lights = [
      { x: VIEW_W / 2, y: floorY - 50, r: 190, a: 0.95 },
      ...[96, 512].map(x => ({ x: x + 16, y: floorY - 20, r: 140, a: 0.95, color: 'rgba(255,140,40,0.28)' })),
      ...[40, 200, 408, 568].map(x => ({ x: x + 16, y: 158, r: 90, a: 0.85, color: 'rgba(255,150,50,0.2)' })),
    ];
    this.drawLighting({ x: 0, y: 0 }, 'rgba(6,6,22,0.6)', lights);
  },

  drawHeart(c, x, y, fill) {
    const px = 2;
    for (let r = 0; r < HEART.length; r++) {
      for (let col = 0; col < HEART[r].length; col++) {
        if (HEART[r][col] !== 'X') continue;
        const full = fill === 2 || (fill === 1 && col < 4);
        c.fillStyle = full ? (r === 1 && col === 1 ? '#ffb0b0' : '#e8283c') : '#3a1a20';
        c.fillRect(x + col * px, y + r * px, px, px);
      }
    }
  },

  drawUI(c) {
    if (this.state === 'loading') {
      drawText(c, this.error || '加载中…', VIEW_W / 2, VIEW_H / 2, { size: 14, align: 'center', color: this.error ? '#ff6060' : '#fff' });
      return;
    }
    if (this.state === 'title') {
      this.drawTitleUI(c);
      return;
    }
    this.drawHUD(c);
    FX.drawTexts(c, this.rcam);
    this.drawBossBar(c);
    if (this.levelIndex === 0 && this.levelTime < 12 && this.state === 'playing') this.drawHints(c);
    this.drawBanner(c);
    if (this.toastMsg) {
      const t = this.toastMsg;
      c.globalAlpha = Math.min(1, t.t * 6, (t.dur - t.t) * 3);
      c.fillStyle = 'rgba(0,0,0,0.6)';
      c.font = `bold 11px ${FONT}`;
      const w = c.measureText(t.text).width + 24;
      fillRoundRect(c, VIEW_W / 2 - w / 2, 262, w, 22, 6);
      drawText(c, t.text, VIEW_W / 2, 277, { size: 11, align: 'center' });
      c.globalAlpha = 1;
    }
    if (this.fade > 0) {
      c.fillStyle = `rgba(0,0,0,${this.fade})`;
      c.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (this.state === 'paused') this.drawPause(c);
    else if (this.state === 'levelClear') this.drawLevelClear(c);
    else if (this.state === 'gameover') this.drawGameOver(c);
    else if (this.state === 'victory') this.drawVictory(c);
  },

  drawHUD(c) {
    const p = this.player;
    c.fillStyle = 'rgba(0,0,0,0.5)';
    fillRoundRect(c, 6, 6, 152, 46, 6);
    for (let i = 0; i < p.maxHp / 2; i++) {
      const v = p.hp - i * 2;
      this.drawHeart(c, 13 + i * 18, 12, v >= 2 ? 2 : v === 1 ? 1 : 0);
    }
    if (this.needsKey) {
      c.globalAlpha = this.hasKey ? 1 : 0.25;
      drawTile(c, SPR.key, 130, 6, 24);
      c.globalAlpha = 1;
    }
    c.save();
    c.translate(20, 38);
    c.rotate(-Math.PI / 4);
    c.drawImage(Images.tiles, SPR.arrow.x, SPR.arrow.y, TILE, TILE, -10, -10, 20, 20);
    c.restore();
    drawText(c, `×${p.arrows}`, 30, 43, { size: 10 });
    drawTile(c, SPR.coin, 66, 30, 16);
    drawText(c, `${this.score}`, 85, 43, { size: 10, color: '#ffe070' });

    c.fillStyle = 'rgba(0,0,0,0.5)';
    fillRoundRect(c, VIEW_W - 166, 6, 160, 34, 6);
    drawText(c, this.level.name, VIEW_W - 14, 20, { size: 10, align: 'right', color: '#e8d8b0' });
    drawText(c, `生命 ×${this.lives}    ${formatTime(this.totalTime)}`, VIEW_W - 14, 34, { size: 9, align: 'right', color: '#bbb' });
  },

  drawBossBar(c) {
    const b = this.boss;
    if (!b || b.dead || b.mode === 'sleep') return;
    const w = 300;
    const x = VIEW_W / 2 - w / 2;
    const y = VIEW_H - 26;
    drawText(c, b.enraged ? '炎龙（狂暴）' : '炎龙', x, y - 5, { size: 10, color: b.enraged ? '#ff6040' : '#ffd0a0' });
    c.fillStyle = 'rgba(0,0,0,0.7)';
    c.fillRect(x - 2, y - 2, w + 4, 12);
    c.fillStyle = '#501010';
    c.fillRect(x, y, w, 8);
    c.fillStyle = b.enraged ? '#ff4020' : '#d02838';
    c.fillRect(x, y, Math.ceil(w * Math.max(0, b.hp) / b.maxHp), 8);
    c.fillStyle = 'rgba(255,255,255,0.25)';
    c.fillRect(x, y, Math.ceil(w * Math.max(0, b.hp) / b.maxHp), 2);
  },

  drawHints(c) {
    const a = Math.min(1, (12 - this.levelTime) / 1.5);
    c.globalAlpha = a;
    c.fillStyle = 'rgba(0,0,0,0.55)';
    if (TouchControls.isTouch) {
      fillRoundRect(c, VIEW_W / 2 - 150, 150, 300, 34, 6);
      drawText(c, '左下摇杆移动（下推 + 跳 穿过平台）', VIEW_W / 2, 164, { size: 9, align: 'center' });
      drawText(c, '跳：可二段跳　砍：连按三连斩　射：射箭　滑：滑铲闪避', VIEW_W / 2, 178, { size: 9, align: 'center', color: '#ccc' });
    } else {
      fillRoundRect(c, VIEW_W / 2 - 230, VIEW_H - 44, 460, 34, 6);
      drawText(c, 'A/D 移动   K/空格 跳跃（空中再按二段跳）   J 攻击（连按三连斩）', VIEW_W / 2, VIEW_H - 30, { size: 9, align: 'center' });
      drawText(c, 'I 射箭   L/Shift 滑铲（无敌闪避）   S+跳跃 穿过平台   P 暂停', VIEW_W / 2, VIEW_H - 16, { size: 9, align: 'center', color: '#ccc' });
    }
    c.globalAlpha = 1;
  },

  drawBanner(c) {
    const b = this.banner;
    if (!b) return;
    const a = Math.min(1, b.t * 4, (b.dur - b.t) * 2.5);
    c.globalAlpha = Math.max(0, a);
    const gr = c.createLinearGradient(0, 0, VIEW_W, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(0.5, 'rgba(0,0,0,0.65)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gr;
    c.fillRect(0, 92, VIEW_W, 52);
    drawText(c, b.title, VIEW_W / 2, 118, { size: 20, align: 'center', color: '#ffd980' });
    if (b.sub) drawText(c, b.sub, VIEW_W / 2, 136, { size: 10, align: 'center', color: '#ddd' });
    c.globalAlpha = 1;
  },

  drawOverlay(c, alpha = 0.65) {
    c.fillStyle = `rgba(0,0,0,${alpha})`;
    c.fillRect(0, 0, VIEW_W, VIEW_H);
  },

  drawControls(c, y) {
    const rows = TouchControls.isTouch ? [
      ['移动', '左下摇杆', '跳跃', '「跳」（空中再按二段跳）'],
      ['攻击', '「砍」（连按三连斩）', '射箭', '「射」'],
      ['滑铲', '「滑」（无敌闪避）', '下跳', '摇杆下推 + 跳'],
      ['暂停', '顶部「暂停」', '静音', '顶部「声音」'],
    ] : [
      ['移动', 'A / D 或 ← / →', '跳跃', 'K / 空格 / W（二段跳）'],
      ['攻击', 'J / Z（连按三连斩）', '射箭', 'I / X'],
      ['滑铲', 'L / C / Shift（无敌）', '下跳', 'S + 跳跃（单向平台）'],
      ['暂停', 'P / Esc', '静音', 'M'],
    ];
    rows.forEach((r, i) => {
      const yy = y + i * 16;
      drawText(c, r[0], 150, yy, { size: 10, color: '#ffd980' });
      drawText(c, r[1], 182, yy, { size: 10, color: '#ddd', weight: 'normal' });
      drawText(c, r[2], 350, yy, { size: 10, color: '#ffd980' });
      drawText(c, r[3], 382, yy, { size: 10, color: '#ddd', weight: 'normal' });
    });
  },

  drawTitleUI(c) {
    const pulse = 1 + Math.sin(this.time * 2) * 0.02;
    c.save();
    c.translate(VIEW_W / 2, 62);
    c.scale(pulse, pulse);
    drawText(c, '地牢冒险者', 0, 0, { size: 40, align: 'center', color: '#ffcf5a', shadow: '#5a1a08' });
    c.restore();
    drawText(c, 'D U N G E O N   A D V E N T U R E R', VIEW_W / 2, 84, { size: 9, align: 'center', color: '#c8b898' });
    c.fillStyle = 'rgba(0,0,0,0.55)';
    fillRoundRect(c, 136, 94, 368, 72, 6);
    this.drawControls(c, 111);
    if (Math.floor(this.time * 2) % 2 === 0) drawText(c, TouchControls.isTouch ? '点击屏幕开始冒险' : '按 Enter 或 空格 开始冒险', VIEW_W / 2, 186, { size: 13, align: 'center' });
    drawText(c, `最高分 ${this.best}`, VIEW_W / 2, 200, { size: 9, align: 'center', color: '#ffe070' });
  },

  drawPause(c) {
    this.drawOverlay(c);
    drawText(c, '暂停', VIEW_W / 2, 110, { size: 28, align: 'center', color: '#ffd980' });
    this.drawControls(c, 150);
    drawText(c, TouchControls.isTouch ? '点击屏幕继续' : '按 P / Esc / Enter 继续', VIEW_W / 2, 240, { size: 11, align: 'center', color: '#ccc' });
  },

  drawLevelClear(c) {
    const a = Math.min(1, this.stateT * 2);
    c.globalAlpha = a;
    this.drawOverlay(c, 0.55);
    drawText(c, `${this.level.name.split(' · ')[0]} 通关！`, VIEW_W / 2, 130, { size: 26, align: 'center', color: '#ffd980' });
    const info = this.clearInfo;
    drawText(c, `用时 ${formatTime(info.time)}    通关奖励 +${info.bonus}`, VIEW_W / 2, 160, { size: 11, align: 'center' });
    drawText(c, `总分 ${this.score}`, VIEW_W / 2, 180, { size: 12, align: 'center', color: '#ffe070' });
    drawText(c, info.last ? '……' : '正在前往下一层……', VIEW_W / 2, 210, { size: 10, align: 'center', color: '#aaa' });
    c.globalAlpha = Math.max(0, (this.stateT - 2.6) * 2);
    c.fillStyle = '#000';
    c.fillRect(0, 0, VIEW_W, VIEW_H);
    c.globalAlpha = 1;
  },

  drawGameOver(c) {
    this.drawOverlay(c, Math.min(0.75, this.stateT));
    drawText(c, '游戏结束', VIEW_W / 2, 140, { size: 30, align: 'center', color: '#ff5050' });
    drawText(c, `得分 ${this.score}    击败敌人 ${this.kills}`, VIEW_W / 2, 172, { size: 11, align: 'center' });
    drawText(c, `最高分 ${this.best}`, VIEW_W / 2, 190, { size: 10, align: 'center', color: '#ffe070' });
    if (this.stateT > 1 && Math.floor(this.time * 2) % 2 === 0) drawText(c, TouchControls.isTouch ? '点击屏幕返回标题' : '按 Enter 返回标题', VIEW_W / 2, 222, { size: 11, align: 'center', color: '#ccc' });
  },

  drawVictory(c) {
    this.drawOverlay(c, 0.85);
    drawText(c, '胜利！', VIEW_W / 2, 110, { size: 34, align: 'center', color: '#ffd980' });
    drawText(c, '你击败了炎龙，成功逃离了地牢！', VIEW_W / 2, 140, { size: 12, align: 'center' });
    drawText(c, `最终得分 ${this.score}`, VIEW_W / 2, 172, { size: 14, align: 'center', color: '#ffe070' });
    drawText(c, `击败敌人 ${this.kills}    总用时 ${formatTime(this.totalTime)}    剩余生命 ${this.lives}`, VIEW_W / 2, 194, { size: 10, align: 'center', color: '#ccc' });
    drawText(c, `最高分 ${this.best}`, VIEW_W / 2, 212, { size: 10, align: 'center', color: '#ffe070' });
    if (this.stateT > 1 && Math.floor(this.time * 2) % 2 === 0) drawText(c, TouchControls.isTouch ? '点击屏幕返回标题' : '按 Enter 返回标题', VIEW_W / 2, 244, { size: 11, align: 'center', color: '#ccc' });
  },
};

// ---------- 启动 ----------
Input.init();
TouchControls.setupPage();
const touchPad = TouchControls.createPad({
  stick: { left: 'left', right: 'right', up: null, down: 'down' },
  buttons: [
    { action: 'jump', label: '跳', x: 4, y: 6, size: 20, primary: true },
    { action: 'attack', label: '砍', x: 27, y: 4, size: 17, primary: true },
    { action: 'shoot', label: '射', x: 5, y: 30, size: 14 },
    { action: 'dash', label: '滑', x: 25, y: 25, size: 14 },
  ],
  top: [{ action: 'pause', label: '暂停' }, { action: 'mute', label: '声音' }],
  onDown: a => Input.press(a),
  onUp: a => Input.release(a),
});
// 点击屏幕：开始游戏 / 暂停后继续 / 返回标题
canvas.addEventListener('pointerdown', e => {
  Sound.unlock();
  if (['title', 'paused', 'gameover', 'victory'].includes(Game.state)) {
    e.preventDefault();
    Input.press('start');
    setTimeout(() => Input.release('start'), 60);
  }
});
resize();
window.addEventListener('resize', resize);
window.addEventListener('blur', () => {
  if (Game.state === 'playing') Game.state = 'paused';
});

imagesReady()
  .then(() => {
    Game.state = 'title';
    Game.stateT = 0;
  })
  .catch(err => {
    Game.error = `${err.message}（请确认 platformer 文件夹位于 game 目录内）`;
  });

let lastTime = performance.now();
let accumulator = 0;

function frame(now) {
  accumulator += Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  while (accumulator >= STEP) {
    Game.update(STEP);
    Input.endStep();
    accumulator -= STEP;
  }
  Game.render();
  touchPad.setVisible(Game.state === 'playing');
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
