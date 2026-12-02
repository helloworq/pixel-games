'use strict';

class Projectile {
  constructor(o) {
    Object.assign(this, { x: 0, y: 0, vx: 0, vy: 0, r: 4, gravity: 0, owner: 'enemy', dmg: 1, kind: 'fire', life: 4, size: 1, splash: false, dead: false, t: 0 }, o);
  }

  get box() { return { x: this.x - this.r, y: this.y - this.r, w: this.r * 2, h: this.r * 2 }; }

  update(dt, game) {
    this.t += dt;
    this.life -= dt;
    if (this.life <= 0) { this.dead = true; return; }
    const lvl = game.level;
    this.vy += this.gravity * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    if (this.kind === 'shock') {
      // 沿地面推进的冲击波，脚下没有地面或撞墙即消散
      if (!lvl.groundAtPx(this.x, this.y + 4) || lvl.solidAtPx(this.x + Math.sign(this.vx) * 6, this.y - 6)) this.kill(game, false);
      if (Math.random() < 0.8) FX.burst(this.x, this.y, { count: 1, colors: ['#ff9020', '#ffd040', '#ff4010'], speed: 60, angle: -Math.PI / 2, spread: 1, gravity: -60, life: 0.4, size: 3 });
      return;
    }
    if (this.kind === 'fire' && Math.random() < 0.5) {
      FX.particles.push({ x: this.x, y: this.y, vx: rand(-15, 15), vy: rand(-25, 0), life: 0.3, max: 0.3, size: 2 * this.size + 1, color: pick(['#ff9020', '#ffd040', '#ff5010']), gravity: -40, drag: 1 });
    }
    if (lvl.solidAtPx(this.x, this.y) || (this.vy > 0 && lvl.groundAtPx(this.x, this.y + this.r) && this.kind === 'fire' && this.gravity > 0)) {
      this.kill(game, true);
    } else if (this.y > lvl.pxH + 50) {
      this.dead = true;
    }
  }

  kill(game, impact) {
    if (this.dead) return;
    this.dead = true;
    if (this.kind === 'arrow') {
      FX.burst(this.x, this.y, { count: 5, colors: ['#c8a070', '#888'], speed: 80, life: 0.3 });
    } else {
      FX.burst(this.x, this.y, { count: 10 * this.size, colors: ['#ff9020', '#ffd040', '#ff4010'], speed: 120, life: 0.4, gravity: 100 });
      if (impact && this.splash) game.spawnFlame(this.x, this.y + this.r);
    }
  }

  draw(g, cam) {
    const x = Math.round(this.x - cam.x);
    const y = Math.round(this.y - cam.y);
    if (this.kind === 'arrow') {
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(this.vy, this.vx));
      g.drawImage(Images.tiles, SPR.arrow.x, SPR.arrow.y, TILE, TILE, -20, -15, TILE, TILE);
      g.restore();
    } else if (this.kind === 'fire') {
      const s = TILE * this.size;
      g.save();
      g.translate(x, y);
      // 原图火球朝左下方 (135°) 飞行
      g.rotate(Math.atan2(this.vy, this.vx) - Math.PI * 0.75);
      g.drawImage(Images.tiles, SPR.fireball.x, SPR.fireball.y, TILE, TILE, -s * 0.45, -s * 0.55, s, s);
      g.restore();
    } else if (this.kind === 'shock') {
      const h = 14 + Math.sin(this.t * 30) * 3;
      const grad = g.createLinearGradient(0, y - h, 0, y);
      grad.addColorStop(0, 'rgba(255,220,80,0)');
      grad.addColorStop(1, 'rgba(255,120,20,0.9)');
      g.fillStyle = grad;
      g.fillRect(x - 6, y - h, 12, h);
      g.fillStyle = '#fff2b0';
      g.fillRect(x - 3, y - 4, 6, 4);
    }
  }
}

const PICKUP_SPR = { coin: SPR.coin, potion: SPR.potion, arrows: SPR.arrow, key: SPR.key };

class Pickup {
  constructor(kind, x, y, vx = 0, vy = 0, physics = false) {
    this.kind = kind;
    this.w = 14;
    this.h = 14;
    this.x = x - this.w / 2;
    this.y = y - this.h / 2;
    this.vx = vx;
    this.vy = vy;
    this.physics = physics;
    this.t = Math.random() * 6;
    this.age = 0;
    this.dead = false;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  update(dt, game) {
    this.t += dt;
    this.age += dt;
    const p = game.player;
    if (this.kind === 'coin' && p.alive && this.age > 0.4) {
      const dx = p.cx - this.cx;
      const dy = p.cy - this.cy;
      const d = Math.hypot(dx, dy);
      if (d < 48) {
        this.physics = false;
        this.x += (dx / d) * 260 * dt;
        this.y += (dy / d) * 260 * dt;
        return;
      }
    }
    if (this.physics) {
      this.vy = Math.min(this.vy + GRAVITY * 0.8 * dt, MAX_FALL);
      const res = moveBody(game.level, this, dt);
      if (res.wall) this.vx = -this.vx * 0.5;
      if (this.onGround) this.vx = approach(this.vx, 0, 400 * dt);
      if (this.y > game.level.pxH + 40) this.dead = true;
    }
  }

  draw(g, cam) {
    const bob = this.physics && !this.onGround ? 0 : Math.sin(this.t * 3) * 2;
    const x = Math.round(this.cx - cam.x);
    const y = Math.round(this.cy - cam.y + bob);
    const s = PICKUP_SPR[this.kind];
    if (this.kind === 'arrows') {
      g.save();
      g.translate(x, y);
      g.rotate(-Math.PI / 4);
      g.drawImage(Images.tiles, s.x, s.y, TILE, TILE, -16, -19, TILE, TILE);
      g.drawImage(Images.tiles, s.x, s.y, TILE, TILE, -16, -13, TILE, TILE);
      g.restore();
      return;
    }
    const size = this.kind === 'coin' ? 18 : 24;
    if (this.kind === 'key') {
      g.globalAlpha = 0.35 + 0.2 * Math.sin(this.t * 4);
      g.fillStyle = '#ffe070';
      g.beginPath();
      g.arc(x, y, 11, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    g.drawImage(Images.tiles, s.x, s.y, TILE, TILE, x - size / 2, y - size / 2, size, size);
  }
}

class Chest {
  constructor(tx, ty) {
    this.kind = 'chest';
    this.w = 24;
    this.h = 20;
    this.x = tx * TILE + 4;
    this.y = (ty + 1) * TILE - this.h;
    this.opened = false;
  }

  open(game) {
    if (this.opened) return;
    this.opened = true;
    Sound.play('chest');
    const cx = this.x + this.w / 2;
    const cy = this.y;
    FX.burst(cx, cy, { count: 20, colors: ['#ffe070', '#fff', '#ffb020'], speed: 140, life: 0.6, gravity: 200 });
    for (let i = 0; i < 6; i++) game.pickups.push(new Pickup('coin', cx, cy, rand(-110, 110), rand(-380, -220), true));
    game.pickups.push(new Pickup(Math.random() < 0.5 ? 'potion' : 'arrows', cx, cy, rand(-60, 60), -360, true));
    game.score += 50;
  }

  draw(g, cam) {
    const s = this.opened ? SPR.chestOpen : SPR.chest;
    drawTile(g, s, Math.round(this.x + this.w / 2 - TILE / 2 - cam.x), Math.round(this.y + this.h - TILE - cam.y));
  }
}

class Checkpoint {
  constructor(tx, ty) {
    this.kind = 'checkpoint';
    this.tx = tx;
    this.ty = ty;
    this.x = tx * TILE;
    this.y = (ty - 1) * TILE;
    this.w = TILE;
    this.h = TILE * 2;
    this.active = false;
    this.t = 0;
  }

  update(dt) { this.t += dt; }

  draw(g, cam) {
    const x = this.x - cam.x;
    const y = this.y + TILE - cam.y;
    if (this.active) {
      g.globalAlpha = 0.35 + 0.15 * Math.sin(this.t * 3);
      g.fillStyle = '#80e0ff';
      g.beginPath();
      g.ellipse(x + 16, y + 30, 16, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
      if (Math.random() < 0.2) FX.particles.push({ x: this.x + rand(6, 26), y: this.y + TILE * 2 - 4, vx: 0, vy: -rand(20, 50), life: 0.8, max: 0.8, size: 2, color: '#a0f0ff', gravity: 0, drag: 0 });
    }
    drawTile(g, SPR.statue, x, y);
    if (!this.active) {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x + 4, y + 2, 24, 30);
    }
  }
}

class Portal {
  constructor(tx, ty, active) {
    this.kind = 'portal';
    this.x = tx * TILE + 4;
    this.y = (ty - 1) * TILE + 8;
    this.w = TILE - 8;
    this.h = TILE * 2 - 8;
    this.active = active;
    this.t = 0;
    this.appear = active ? 1 : 0;
  }

  update(dt) {
    this.t += dt;
    if (this.active) this.appear = Math.min(1, this.appear + dt * 1.5);
  }

  draw(g, cam, game) {
    if (this.appear <= 0) return;
    const cx = Math.round(this.x + this.w / 2 - cam.x);
    const cy = Math.round(this.y + this.h / 2 - cam.y);
    const locked = game.needsKey && !game.hasKey;
    const s = 44 * this.appear * (1 + Math.sin(this.t * 3) * 0.04);
    g.save();
    g.translate(cx, cy);
    g.scale(1, 1.35);
    if (locked) g.globalAlpha = 0.45;
    g.drawImage(Images.tiles, SPR.portal[0].x, SPR.portal[0].y, TILE, TILE, -s / 2, -s / 2, s, s);
    g.globalAlpha = (locked ? 0.2 : 0.5) + 0.3 * Math.sin(this.t * 4);
    g.drawImage(Images.tiles, SPR.portal[1].x, SPR.portal[1].y, TILE, TILE, -s / 2, -s / 2, s, s);
    g.restore();
    g.globalAlpha = 1;
    if (locked) drawTile(g, SPR.key, cx - 10, cy - 10, 20);
    else if (Math.random() < 0.3) FX.particles.push({ x: this.x + this.w / 2 + rand(-12, 12), y: this.y + this.h / 2 + rand(-20, 20), vx: 0, vy: -rand(10, 40), life: 0.6, max: 0.6, size: 2, color: pick(['#80c0ff', '#ffffff', '#ffe060']), gravity: 0, drag: 0 });
  }
}

class Decor {
  constructor(kind, tx, ty) {
    this.kind = kind;
    this.x = tx * TILE;
    this.y = ty * TILE;
    this.t = Math.random() * 10;
  }

  update(dt) { this.t += dt; }

  get light() {
    const flick = 0.9 + Math.sin(this.t * 13) * 0.05 + Math.sin(this.t * 7.3) * 0.05;
    return this.kind === 'torch'
      ? { x: this.x + 16, y: this.y + 8, r: 85 * flick, a: 0.85, color: 'rgba(255,150,50,0.22)' }
      : { x: this.x + 16, y: this.y + 10, r: 110 * flick, a: 0.95, color: 'rgba(255,140,40,0.25)' };
  }

  draw(g, cam) {
    const frames = this.kind === 'torch' ? SPR.torch : SPR.brazier;
    const f = frames[Math.floor(this.t * (this.kind === 'torch' ? 8 : 12)) % frames.length];
    drawTile(g, f, Math.round(this.x - cam.x), Math.round(this.y - cam.y));
  }
}
