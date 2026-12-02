'use strict';

// face：精灵原图朝向（1 = 朝右，-1 = 朝左）
const ENEMY_TYPES = {
  slime: { name: '史莱姆', spr: tile(9, 43), w: 22, h: 18, hp: 2, speed: 90, dmg: 1, score: 20, ai: 'hopper', face: 1, blood: ['#ffd84a', '#c9a020', '#fff1a0'] },
  rat: { name: '巨鼠', spr: tile(1, 12), w: 20, h: 20, hp: 1, speed: 85, dmg: 1, score: 15, ai: 'patrol', face: 1, blood: ['#a08070', '#704030', '#d03030'] },
  skeleton: { name: '骷髅', spr: tile(8, 9), w: 16, h: 28, hp: 3, speed: 38, chase: 95, sight: 170, dmg: 1, score: 40, ai: 'chaser', face: -1, blood: ['#eeeeee', '#bbbbbb', '#888888'] },
  goblin: { name: '哥布林', spr: tile(9, 45), w: 16, h: 26, hp: 3, speed: 50, chase: 115, sight: 220, dmg: 1, score: 50, ai: 'chaser', jumper: true, face: -1, blood: ['#40a040', '#206020', '#c03030'] },
  ogre: { name: '食人魔', spr: tile(2, 41), w: 24, h: 30, hp: 8, speed: 28, chase: 62, sight: 200, dmg: 2, score: 120, ai: 'chaser', heavy: true, face: 1, blood: ['#d0a080', '#a06040', '#c02020'] },
  eye: { name: '魔眼', spr: tile(1, 46), w: 20, h: 20, hp: 2, speed: 55, dmg: 1, score: 60, ai: 'flyer', face: 1, blood: ['#ff4040', '#a00000', '#ffffff'] },
  bat: { name: '骨翼蝠', spr: tile(8, 17), w: 22, h: 16, hp: 1, speed: 105, dmg: 1, score: 30, ai: 'swooper', face: 1, blood: ['#dddddd', '#999999', '#c03030'] },
  dragon: { name: '炎龙', spr: tile(9, 54), w: 48, h: 44, hp: 40, speed: 50, dmg: 2, score: 2000, ai: 'boss', face: -1, scale: 2, heavy: true, blood: ['#ff4060', '#a01030', '#ffb020'] },
};

class Enemy {
  constructor(type, tx, ty) {
    const c = ENEMY_TYPES[type];
    this.type = type;
    this.cfg = c;
    this.w = c.w;
    this.h = c.h;
    this.x = tx * TILE + TILE / 2 - this.w / 2;
    this.y = (ty + 1) * TILE - this.h;
    this.vx = 0;
    this.vy = 0;
    this.hp = c.hp;
    this.maxHp = c.hp;
    this.facing = -1;
    this.onGround = false;
    this.home = { x: this.x, y: this.y };
    this.t = Math.random() * 10;
    this.stun = 0;
    this.flash = 0;
    this.dead = false;
    this.lastSwing = -1;
    this.cool = rand(0.8, 1.8);
    this.alerted = false;
    this.retreat = 0;
    // 首领状态机
    this.mode = c.ai === 'boss' ? 'sleep' : 'idle';
    this.modeT = 0;
    this.shots = 0;
    this.enraged = false;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  get flying() { return this.cfg.ai === 'flyer' || this.cfg.ai === 'swooper'; }

  update(dt, game) {
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.stun = Math.max(0, this.stun - dt);
    const lvl = game.level;

    if (this.stun > 0) {
      if (this.flying) {
        this.vx *= Math.max(0, 1 - 4 * dt);
        this.vy *= Math.max(0, 1 - 4 * dt);
        moveBody(lvl, this, dt);
      } else {
        this.vx = approach(this.vx, 0, 500 * dt);
        this.gravityMove(dt, lvl);
      }
      this.checkHazards(game);
      return;
    }

    switch (this.cfg.ai) {
      case 'patrol': this.updatePatrol(dt, game, this.cfg.speed); break;
      case 'hopper': this.updateHopper(dt, game); break;
      case 'chaser': this.updateChaser(dt, game); break;
      case 'flyer': this.updateFlyer(dt, game); break;
      case 'swooper': this.updateSwooper(dt, game); break;
      case 'boss': this.updateBoss(dt, game); break;
    }
    this.checkHazards(game);
  }

  gravityMove(dt, lvl) {
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL);
    return moveBody(lvl, this, dt);
  }

  checkHazards(game) {
    if (this.dead) return;
    if (this.y > game.level.pxH + 40 || (!this.flying && touchesLava(game.level, this))) {
      FX.burst(this.cx, this.cy, { count: 16, colors: ['#ff8020', '#ffd040', '#555'], speed: 160, life: 0.6 });
      Sound.play('sizzle');
      this.kill(game);
    }
  }

  ledgeAhead(lvl) {
    if (!this.onGround) return false;
    const ax = this.facing > 0 ? this.x + this.w + 2 : this.x - 2;
    return !lvl.groundAtPx(ax, this.y + this.h + 4);
  }

  updatePatrol(dt, game, speed) {
    const lvl = game.level;
    if (this.ledgeAhead(lvl)) this.facing *= -1;
    this.vx = this.facing * speed;
    const res = this.gravityMove(dt, lvl);
    if (res.wall) this.facing = -res.wall;
  }

  updateHopper(dt, game) {
    const lvl = game.level;
    const p = game.player;
    if (this.onGround) {
      this.vx = approach(this.vx, 0, 800 * dt);
      this.cool -= dt;
      if (this.cool <= 0) {
        const dx = p.cx - this.cx;
        if (p.alive && Math.abs(dx) < 180 && Math.abs(p.cy - this.cy) < 80) this.facing = Math.sign(dx) || this.facing;
        const ax = this.facing > 0 ? this.x + this.w + 8 : this.x - 8;
        if (!lvl.groundAtPx(ax, this.y + this.h + 4) || lvl.solidAtPx(ax, this.y + this.h - 4)) this.facing *= -1;
        this.vy = -260;
        this.vx = this.facing * this.cfg.speed;
        this.cool = rand(0.9, 1.5);
      }
    }
    const res = this.gravityMove(dt, lvl);
    if (res.wall) {
      this.facing = -res.wall;
      this.vx = this.facing * 40;
    }
  }

  updateChaser(dt, game) {
    const lvl = game.level;
    const p = game.player;
    const c = this.cfg;
    const dx = p.cx - this.cx;
    const sees = p.alive && Math.abs(dx) < c.sight && Math.abs(p.cy - this.cy) < 72;
    if (sees && !this.alerted) {
      this.alerted = true;
      FX.text(this.cx, this.y - 6, '!', '#ffdd33', 12);
    }
    if (!sees) this.alerted = false;

    let speed = c.speed;
    if (sees) {
      if (Math.abs(dx) > 6) this.facing = Math.sign(dx);
      speed = c.chase;
    }
    if (this.ledgeAhead(lvl)) {
      if (sees) speed = 0;
      else this.facing *= -1;
    }
    this.vx = approach(this.vx, this.facing * speed, 600 * dt);
    const res = this.gravityMove(dt, lvl);
    if (res.wall) {
      if (sees && c.jumper && this.onGround) this.vy = -430;
      else if (!sees) this.facing = -res.wall;
    }
    if (sees && c.jumper && this.onGround && p.y + p.h < this.y - 20 && Math.abs(dx) < 60) this.vy = -470;
  }

  updateFlyer(dt, game) {
    const p = game.player;
    const dx = p.cx - this.cx;
    const dy = p.cy - this.cy;
    const dist = Math.hypot(dx, dy);
    const near = p.alive && dist < 250;
    let tx = this.home.x + Math.sin(this.t * 0.7) * 30;
    let ty = this.home.y + Math.sin(this.t * 2) * 10;
    if (near) {
      tx = p.cx - Math.sign(dx || 1) * 100 - this.w / 2;
      ty = p.y - 36 + Math.sin(this.t * 2.2) * 10;
      this.facing = Math.sign(dx) || this.facing;
    }
    const s = this.cfg.speed;
    this.vx = approach(this.vx, clamp((tx - this.x) * 1.5, -s, s), 220 * dt);
    this.vy = approach(this.vy, clamp((ty - this.y) * 1.5, -s, s), 220 * dt);
    moveBody(game.level, this, dt);
    this.cool -= dt;
    if (near && this.cool <= 0) {
      this.cool = rand(2.0, 2.8);
      const a = Math.atan2(dy, dx);
      game.spawnFireball(this.cx, this.cy, Math.cos(a) * 140, Math.sin(a) * 140, { size: 0.6, gravity: 0, dmg: 1 });
      this.flash = 0.08;
    }
  }

  updateSwooper(dt, game) {
    const p = game.player;
    const dx = p.cx - this.cx;
    const dy = p.cy - this.cy;
    const dist = Math.hypot(dx, dy);
    this.retreat = Math.max(0, this.retreat - dt);
    let ax;
    let ay;
    const s = this.cfg.speed;
    if (this.retreat > 0) {
      ax = -Math.sign(dx) * s;
      ay = -s;
    } else if (p.alive && dist < 210) {
      ax = (dx / dist) * s;
      ay = (dy / dist) * s + Math.sin(this.t * 9) * 50;
      this.facing = Math.sign(dx) || this.facing;
    } else {
      ax = clamp(this.home.x - this.x, -40, 40);
      ay = clamp(this.home.y - this.y, -40, 40) + Math.sin(this.t * 5) * 30;
    }
    this.vx = approach(this.vx, ax, 320 * dt);
    this.vy = approach(this.vy, ay, 320 * dt);
    moveBody(game.level, this, dt);
  }

  updateBoss(dt, game) {
    const lvl = game.level;
    const p = game.player;
    const dx = p.cx - this.cx;
    this.modeT += dt;
    const fast = this.enraged ? 1.5 : 1;

    switch (this.mode) {
      case 'sleep':
        if (p.alive && Math.abs(dx) < 330) {
          this.mode = 'roar';
          this.modeT = 0;
          game.onBossAwake(this);
        }
        break;
      case 'roar':
        this.vx = 0;
        if (this.modeT > 1.2) this.setMode('walk');
        break;
      case 'walk':
        if (Math.abs(dx) > 10) this.facing = Math.sign(dx);
        this.vx = approach(this.vx, this.facing * this.cfg.speed * fast, 300 * dt);
        if (this.modeT > (this.enraged ? 1.1 : 1.8)) this.setMode(Math.random() < 0.55 ? 'fire' : 'windup');
        break;
      case 'fire': {
        this.vx = approach(this.vx, 0, 600 * dt);
        if (Math.abs(dx) > 10) this.facing = Math.sign(dx);
        const total = this.enraged ? 5 : 3;
        const interval = 0.28;
        if (this.shots < total && this.modeT > 0.35 + this.shots * interval) {
          this.shots++;
          const sp = rand(150, 260) * (Math.abs(dx) > 200 ? 1.25 : 0.85);
          game.spawnFireball(this.cx + this.facing * 26, this.y + 12, this.facing * sp, -rand(220, 360), { size: 1, gravity: 600, dmg: 1, splash: true });
          this.flash = 0.05;
        }
        if (this.modeT > 0.5 + total * interval + 0.4) this.setMode('walk');
        break;
      }
      case 'windup':
        this.vx = approach(this.vx, 0, 800 * dt);
        if (this.modeT > (this.enraged ? 0.35 : 0.55)) {
          this.mode = 'leap';
          this.modeT = 0;
          this.vy = -600;
          this.vx = clamp(dx / 1.0, -280, 280);
          this.facing = Math.sign(dx) || this.facing;
          Sound.play('jump');
        }
        break;
      case 'leap':
        if (this.onGround && this.modeT > 0.1) {
          game.onBossSlam(this);
          this.vx = 0;
          this.setMode('recover');
        }
        break;
      case 'recover':
        this.vx = approach(this.vx, 0, 800 * dt);
        if (this.modeT > (this.enraged ? 0.4 : 0.8)) this.setMode('walk');
        break;
    }

    const res = this.gravityMove(dt, lvl);
    if (res.wall && this.mode === 'walk') this.facing = -res.wall;
  }

  setMode(m) {
    this.mode = m;
    this.modeT = 0;
    this.shots = 0;
  }

  takeHit(dmg, dir, knock, game) {
    if (this.dead || (this.cfg.ai === 'boss' && (this.mode === 'sleep' || this.mode === 'roar'))) return false;
    this.hp -= dmg;
    this.flash = 0.12;
    FX.burst(this.cx, this.cy, { count: 8, colors: this.cfg.blood, speed: 140, life: 0.45, angle: dir > 0 ? 0 : Math.PI, spread: Math.PI * 0.9 });
    FX.text(this.cx, this.y - 4, `${dmg}`, dmg > 1 ? '#ffb030' : '#ffffff', dmg > 1 ? 12 : 10);
    Sound.play('hit');
    if (this.cfg.ai !== 'boss') {
      const k = this.cfg.heavy ? 0.35 : 1;
      this.stun = this.cfg.heavy ? 0.12 : 0.28;
      this.vx = dir * knock * k;
      this.vy = this.flying ? -60 : -150 * k;
      this.facing = -dir;
    } else if (!this.enraged && this.hp <= this.maxHp / 2) {
      this.enraged = true;
      game.onBossEnrage(this);
    }
    if (this.hp <= 0) this.kill(game);
    return true;
  }

  kill(game) {
    if (this.dead) return;
    this.dead = true;
    game.onEnemyKilled(this);
  }

  draw(g, cam) {
    const c = this.cfg;
    const size = TILE * (c.scale || 1);
    let sx = this.cx - cam.x;
    let sy = this.y + this.h - cam.y;
    let kx = 1;
    let ky = 1;
    if (c.ai === 'hopper') {
      if (this.onGround && this.cool < 0.25) { kx = 1.18; ky = 0.8; }
      else if (!this.onGround) { kx = 0.88; ky = 1.14; }
    } else if (this.flying) {
      sy += Math.sin(this.t * 6) * 2;
    } else if (c.ai === 'boss') {
      if (this.mode === 'windup') { kx = 1.12; ky = 0.86; }
      else if (this.mode === 'roar') { kx = 1 + Math.sin(this.t * 40) * 0.03; }
      else if (Math.abs(this.vx) > 5 && this.onGround) sy -= Math.abs(Math.sin(this.t * 6)) * 3;
    } else if (Math.abs(this.vx) > 5 && this.onGround) {
      sy -= Math.abs(Math.sin(this.t * 12)) * 2;
    }
    const flip = this.facing !== c.face;
    g.save();
    g.translate(Math.round(sx), Math.round(sy));
    g.scale(flip ? -kx : kx, ky);
    const pad = c.scale ? 4 : 2;
    if (this.flash > 0) {
      g.drawImage(tintedTile(c.spr, '#ffffff'), 0, 0, TILE, TILE, -size / 2, -size + pad, size, size);
    } else {
      g.drawImage(Images.tiles, c.spr.x, c.spr.y, TILE, TILE, -size / 2, -size + pad, size, size);
      if (this.enraged) {
        g.globalAlpha = 0.25 + 0.15 * Math.sin(this.t * 10);
        g.drawImage(tintedTile(c.spr, '#ff3000'), 0, 0, TILE, TILE, -size / 2, -size + pad, size, size);
        g.globalAlpha = 1;
      }
    }
    g.restore();

    if (c.ai !== 'boss' && this.hp < this.maxHp) {
      const bw = 20;
      const bx = Math.round(this.cx - cam.x - bw / 2);
      const by = Math.round(this.y - cam.y - 8);
      g.fillStyle = 'rgba(0,0,0,0.7)';
      g.fillRect(bx - 1, by - 1, bw + 2, 4);
      g.fillStyle = '#e03030';
      g.fillRect(bx, by, Math.ceil(bw * this.hp / this.maxHp), 2);
    }
  }
}
