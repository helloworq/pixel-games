'use strict';

const GRAVITY = 1500;
const MAX_FALL = 640;
const RUN_SPEED = 165;
const JUMP_SPEED = 560;
const DOUBLE_JUMP_SPEED = 470;
const SLIDE_SPEED = 330;

// active：造成伤害的帧序号
const ATTACKS = {
  1: { anim: 'attack1', active: [2, 3], dmg: 1, range: 30, knock: 140, lunge: 70 },
  2: { anim: 'attack2', active: [3, 4], dmg: 1, range: 32, knock: 160, lunge: 90 },
  3: { anim: 'attack3', active: [2, 3, 4], dmg: 2, range: 38, knock: 300, lunge: 140 },
  air: { anim: 'airAttack', active: [1, 2], dmg: 1, range: 32, knock: 140, lunge: 0 },
};

let swingCounter = 0;

class Player {
  constructor(tx, ty) {
    this.w = 14;
    this.h = 28;
    this.maxHp = 6;
    this.hp = this.maxHp;
    this.arrows = 10;
    this.spawn(tx, ty);
  }

  spawn(tx, ty) {
    this.x = tx * TILE + (TILE - this.w) / 2;
    this.y = (ty + 1) * TILE - this.h;
    this.vx = 0;
    this.vy = 0;
    this.facing = 1;
    this.onGround = false;
    this.groundTile = null;
    this.state = 'normal';
    this.stateT = 0;
    this.anim = 'idle';
    this.animT = 0;
    this.coyote = 0;
    this.jumpBuf = 0;
    this.canDouble = true;
    this.airAttackUsed = false;
    this.flipT = 0;
    this.dropT = 0;
    this.invuln = 1.2;
    this.slideCd = 0;
    this.combo = 0;
    this.queued = false;
    this.swingId = 0;
    this.fired = false;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  get alive() { return this.state !== 'dead'; }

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

  get animDone() {
    const a = HERO_ANIMS[this.anim];
    return !a.loop && this.animT * a.fps >= a.frames.length;
  }

  setState(s) {
    this.state = s;
    this.stateT = 0;
  }

  update(dt, game) {
    this.animT += dt;
    this.stateT += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.slideCd = Math.max(0, this.slideCd - dt);
    this.jumpBuf = Math.max(0, this.jumpBuf - dt);
    this.flipT = Math.max(0, this.flipT - dt);
    this.dropT = Math.max(0, this.dropT - dt);

    if (this.state === 'dead') {
      this.vx = approach(this.vx, 0, 400 * dt);
      this.applyPhysics(dt, game);
      return;
    }

    const dir = (Input.isDown('right') ? 1 : 0) - (Input.isDown('left') ? 1 : 0);
    if (Input.pressed('jump')) this.jumpBuf = 0.12;
    if (this.onGround) {
      this.coyote = 0.1;
      this.canDouble = true;
      this.airAttackUsed = false;
    } else {
      this.coyote = Math.max(0, this.coyote - dt);
    }

    switch (this.state) {
      case 'normal': this.updateNormal(dt, dir, game); break;
      case 'attack': this.updateAttack(dt, dir, game); break;
      case 'airAttack': this.updateAirAttack(dt, dir, game); break;
      case 'bow': this.updateBow(dt, dir, game); break;
      case 'slide': this.updateSlide(dt, game); break;
      case 'hurt':
        this.vx = approach(this.vx, 0, 500 * dt);
        if (this.stateT > 0.35) this.setState('normal');
        break;
    }

    this.applyPhysics(dt, game);

    if (this.state === 'normal') {
      if (this.onGround) this.setAnim(Math.abs(this.vx) > 20 ? 'run' : 'idle');
      else if (this.flipT > 0) this.setAnim('flip');
      else if (this.vy < 0) this.setAnim('jump');
      else this.setAnim('fall');
    }
  }

  applyPhysics(dt, game) {
    this.vy = Math.min(this.vy + GRAVITY * dt, MAX_FALL);
    this.dropThrough = this.dropT > 0;
    const wasGround = this.onGround;
    const fallSpeed = this.vy;
    const res = moveBody(game.level, this, dt);
    this.hitWall = res.wall;
    if (!wasGround && this.onGround && this.alive) {
      if (fallSpeed > 300) {
        FX.burst(this.cx, this.y + this.h, { count: 6, colors: ['#bbb', '#888'], speed: 70, angle: -Math.PI / 2, spread: Math.PI, gravity: 200, life: 0.35 });
        Sound.play('land');
      }
      if (this.state === 'airAttack') this.setState('normal');
    }
  }

  tryJump() {
    if (this.jumpBuf <= 0) return false;
    if (Input.isDown('down') && this.onGround && this.groundTile === PLATFORM) {
      this.dropT = 0.25;
      this.jumpBuf = 0;
      this.onGround = false;
      return false;
    }
    if (this.coyote > 0) {
      this.vy = -JUMP_SPEED;
      this.coyote = 0;
      this.jumpBuf = 0;
      this.onGround = false;
      Sound.play('jump');
      FX.burst(this.cx, this.y + this.h, { count: 5, colors: ['#ccc', '#999'], speed: 60, angle: -Math.PI / 2, spread: Math.PI, gravity: 100, life: 0.3 });
      return true;
    }
    if (this.canDouble) {
      this.vy = -DOUBLE_JUMP_SPEED;
      this.canDouble = false;
      this.airAttackUsed = false;
      this.flipT = 0.35;
      this.jumpBuf = 0;
      Sound.play('double');
      FX.burst(this.cx, this.y + this.h, { count: 10, colors: ['#e8f0ff', '#a8c8ff'], speed: 110, angle: Math.PI / 2, spread: Math.PI * 0.8, gravity: 0, life: 0.3 });
      return true;
    }
    return false;
  }

  updateNormal(dt, dir, game) {
    const accel = this.onGround ? 1800 : 1100;
    this.vx = approach(this.vx, dir * RUN_SPEED, accel * dt);
    if (dir) this.facing = dir;
    this.tryJump();
    if (Input.released('jump') && this.vy < -150) this.vy *= 0.5;

    if (Input.pressed('attack')) {
      if (this.onGround) this.startAttack(1);
      else if (!this.airAttackUsed) this.startAirAttack();
    } else if (Input.pressed('shoot')) {
      this.startBow(game);
    } else if (Input.pressed('dash') && this.onGround && this.slideCd <= 0) {
      this.startSlide();
    }
  }

  startAttack(step) {
    const atk = ATTACKS[step];
    this.setState('attack');
    this.combo = step;
    this.queued = false;
    this.swingId = ++swingCounter;
    this.setAnim(atk.anim, true);
    this.vx = this.facing * atk.lunge;
    Sound.play('slash');
  }

  updateAttack(dt, dir, game) {
    const atk = ATTACKS[this.combo];
    this.vx = approach(this.vx, 0, 700 * dt);
    const fi = this.frameIndex;
    if (Input.pressed('attack') && fi >= 1) this.queued = true;
    if (atk.active.includes(fi)) game.playerStrike(this.attackBox(atk.range), atk.dmg, atk.knock, this.swingId, this.facing);

    if (Input.pressed('dash') && this.onGround && this.slideCd <= 0) {
      if (dir) this.facing = dir;
      this.startSlide();
      return;
    }
    if (this.jumpBuf > 0 && fi > atk.active[atk.active.length - 1]) {
      this.setState('normal');
      this.tryJump();
      return;
    }
    if (this.animDone) {
      if (this.queued && this.combo < 3) {
        if (dir) this.facing = dir;
        this.startAttack(this.combo + 1);
      } else {
        this.setState('normal');
      }
    }
  }

  startAirAttack() {
    this.setState('airAttack');
    this.airAttackUsed = true;
    this.swingId = ++swingCounter;
    this.setAnim('airAttack', true);
    this.vy = Math.min(this.vy, 30);
    Sound.play('slash');
  }

  updateAirAttack(dt, dir, game) {
    const atk = ATTACKS.air;
    this.vx = approach(this.vx, dir * RUN_SPEED * 0.7, 800 * dt);
    if (atk.active.includes(this.frameIndex)) game.playerStrike(this.attackBox(atk.range), atk.dmg, atk.knock, this.swingId, this.facing);
    if (this.jumpBuf > 0 && this.canDouble && this.frameIndex >= 3) {
      this.setState('normal');
      this.tryJump();
      return;
    }
    if (this.animDone) this.setState('normal');
  }

  startBow(game) {
    if (this.arrows <= 0) {
      Sound.play('empty');
      FX.text(this.cx, this.y - 6, '没有箭了', '#ccc', 8);
      return;
    }
    this.setState('bow');
    this.fired = false;
    this.setAnim('bow', true);
  }

  updateBow(dt, dir, game) {
    if (this.stateT < 0.12 && dir) this.facing = dir;
    this.vx = approach(this.vx, 0, (this.onGround ? 1200 : 400) * dt);
    if (!this.onGround && this.vy > 40) this.vy = 40;
    if (!this.fired && this.frameIndex >= 6) {
      this.fired = true;
      this.arrows--;
      game.spawnArrow(this.cx + this.facing * 12, this.y + 12, this.facing);
    }
    if (this.animDone) this.setState('normal');
  }

  startSlide() {
    this.setState('slide');
    this.setAnim('slide', true);
    this.vx = this.facing * SLIDE_SPEED;
    this.slideCd = 0.55;
    this.invuln = Math.max(this.invuln, 0.32);
    Sound.play('dash');
  }

  updateSlide(dt, game) {
    this.vx = approach(this.vx, this.facing * 90, 520 * dt);
    if (this.onGround && Math.random() < 0.6) {
      FX.particles.push({ x: this.cx - this.facing * 6, y: this.y + this.h - 1, vx: -this.facing * rand(10, 50), vy: -rand(10, 40), life: 0.3, max: 0.3, size: 2, color: '#aaa', gravity: 100, drag: 2 });
    }
    if (this.stateT > 0.38 || this.hitWall) this.setState('normal');
  }

  attackBox(range) {
    const y = this.y - 8;
    const h = this.h + 12;
    return this.facing > 0 ? { x: this.cx, y, w: range, h } : { x: this.cx - range, y, w: range, h };
  }

  // 返回 true 表示实际受到了伤害
  hurt(dmg, fromX, game) {
    if (this.invuln > 0 || !this.alive) return false;
    this.hp = Math.max(0, this.hp - dmg);
    game.shake = Math.max(game.shake, 7);
    game.hitstop = 0.07;
    FX.burst(this.cx, this.cy, { count: 14, colors: ['#ff4040', '#c01010', '#ff9090'], speed: 160, life: 0.5 });
    FX.text(this.cx, this.y - 4, `-${dmg}`, '#ff5050', 10);
    if (this.hp <= 0) {
      this.die(game);
      return true;
    }
    Sound.play('hurt');
    this.setState('hurt');
    this.setAnim('hurt', true);
    const d = Math.sign(this.cx - fromX) || -this.facing;
    this.vx = d * 200;
    this.vy = -240;
    this.invuln = 1.1;
    return true;
  }

  die(game) {
    this.hp = 0;
    this.setState('dead');
    this.setAnim('die', true);
    this.vy = -200;
    Sound.play('die');
    game.onPlayerDeath();
  }

  draw(g, cam) {
    if (this.invuln > 0 && this.alive && this.state !== 'slide' && Math.floor(this.invuln * 20) % 2 === 0) return;
    const f = HERO_ANIMS[this.anim].frames[this.frameIndex];
    const dx = Math.round(this.cx - cam.x);
    const dy = Math.round(this.y + this.h - cam.y);
    g.save();
    g.translate(dx, dy);
    if (this.facing < 0) g.scale(-1, 1);
    g.drawImage(Images.hero, f.x, f.y, HERO_FW, HERO_FH, -24, -37, HERO_FW, HERO_FH);
    g.restore();
  }
}
