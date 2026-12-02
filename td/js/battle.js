'use strict';

const BOARD_X = 0;
const BOARD_Y = 48;
const PANEL_X = MAP_W * TILE;
const PANEL_W = VIEW_W - PANEL_X;
const TARGET_MODES = [
  { key: 'first', name: '首个' },
  { key: 'last', name: '末尾' },
  { key: 'strong', name: '最强' },
  { key: 'close', name: '最近' },
];

const dist2 = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const BOARD_Y_TOP = -10;
const frand = (a, b) => a + Math.random() * (b - a);

// 塔当前的等级属性（3 级分支会覆盖部分属性）
function levelStats(t) {
  const T = TOWERS[t.type];
  const L = T.levels[t.level];
  if (t.branch && t.level === 2) {
    const br = T.branches.find(b => b.key === t.branch);
    if (br) return { ...L, ...br.stats };
  }
  return L;
}

// ---------- 敌人 ----------
class Enemy {
  constructor(battle, spec, ws) {
    const d = ENEMIES[spec.type];
    const mods = ws ? ws.def.mods : [];
    this.battle = battle;
    this.type = spec.type;
    this.def = d;
    this.isBoss = !!d.boss;
    this.maxHp = spec.hp;
    this.hp = spec.hp;
    this.baseSpeed = d.speed * TILE * (mods.includes('swift') ? 1.35 : 1);
    this.armor = (d.armor || 0) + (mods.includes('armored') ? 4 : 0);
    this.magicRes = Math.min(0.8, (d.magicRes || 0) + (mods.includes('warded') ? 0.35 : 0));
    this.physRes = d.physRes || 0;
    this.regen = (d.regen || 0) + (mods.includes('regen') ? 0.015 : 0);
    this.flying = !!d.flying;
    this.scale = d.scale || 1;
    this.radius = 9 * this.scale;
    this.ws = ws;
    if (ws) ws.alive++;
    this.slowAmt = 0;
    this.slowT = 0;
    this.burnDps = 0;
    this.burnT = 0;
    this.stunT = 0;
    this.flash = 0;
    this.t = Math.random() * 10;
    this.abilityT = 0;
    this.sprintT = 0;
    this.sprintCd = frand(2, 4);
    this.hasteT = 0;
    this.hasteAmt = 0;
    this.summoned = 0;
    this.thresholds = [0.75, 0.5, 0.25];
    this.dead = false;
    this.facing = 1;
    this.ox = frand(-4, 4);
    this.oy = frand(-4, 4);
    this.titheTower = null;
    const map = battle.map;
    const entrance = spec.entrance || 0;

    if (this.flying && map.type === 'maze') {
      // 迷宫地图中飞行单位无视迷宫直线飞行，但速度较慢
      const s = map.spawns[entrance % map.spawns.length];
      const [sx, sy] = outsidePoint(s);
      const [ex, ey] = outsidePoint(map.exit);
      this.x = sx;
      this.y = sy;
      this.end = { x: ex, y: ey };
      this.baseSpeed *= 0.7;
      this.mode = 'fly';
    } else if (map.type === 'path') {
      this.route = map.routes[entrance % map.routes.length];
      this.d = 0;
      this.seg = 0;
      this.mode = 'path';
      this.placeOnRoute();
    } else {
      const s = map.spawns[entrance % map.spawns.length];
      [this.x, this.y] = outsidePoint(s);
      this.next = { x: s.x, y: s.y };
      this.dir = OUTWARD[s.side].map(v => -v);
      this.mode = 'maze';
    }
  }

  placeOnRoute() {
    const r = this.route;
    while (this.seg < r.points.length - 2 && r.cum[this.seg + 1] < this.d) this.seg++;
    const a = r.points[this.seg];
    const b = r.points[this.seg + 1];
    const len = r.cum[this.seg + 1] - r.cum[this.seg] || 1;
    const k = clamp((this.d - r.cum[this.seg]) / len, 0, 1);
    const nx = a.x + (b.x - a.x) * k;
    if (Math.abs(nx - this.x) > 0.01) this.facing = nx > this.x ? 1 : -1;
    this.x = nx;
    this.y = a.y + (b.y - a.y) * k;
  }

  get remaining() {
    if (this.mode === 'path') return this.route.length - this.d;
    if (this.mode === 'fly') return Math.hypot(this.end.x - this.x, this.end.y - this.y);
    const b = this.battle;
    if (this.next.out) return Math.hypot(this.next.px - this.x, this.next.py - this.y);
    const f = b.flow[cid(this.next.x, this.next.y)];
    const cx = (this.next.x + 0.5) * TILE;
    const cy = (this.next.y + 0.5) * TILE;
    return (f < 0 ? 99 : f + 1) * TILE + Math.hypot(cx - this.x, cy - this.y);
  }

  get speed() {
    if (this.stunT > 0) return 0;
    let v = this.baseSpeed * (this.slowT > 0 ? 1 - this.slowAmt : 1);
    if (this.sprintT > 0) v *= 2.2;
    if (this.hasteT > 0) v *= 1 + this.hasteAmt;
    return v;
  }

  update(dt) {
    const b = this.battle;
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.stunT = Math.max(0, this.stunT - dt);
    this.hasteT = Math.max(0, this.hasteT - dt);
    if (this.slowT > 0) this.slowT -= dt;
    if (this.burnT > 0) {
      this.burnT -= dt;
      b.damage(this, this.burnDps * dt, 'magic', this.burnSource, true);
      if (this.dead) return;
      if (Math.random() < 0.25) b.particle(this.x + frand(-6, 6), this.y - 4, { vy: -30, color: Math.random() < 0.5 ? '#ff9020' : '#ffd040', life: 0.4, size: 2 });
    }
    if (this.regen > 0 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * this.regen * dt);
    if (this.def.healer) this.updateHealer(dt);
    if (this.def.sprint) this.updateSprint(dt);
    if (this.def.summon) this.updateSummon(dt);
    if (this.def.drum) this.updateDrum(dt);
    if (this.isBoss) this.updateBoss(dt);

    const step = this.speed * dt;
    if (this.mode === 'path') {
      this.d += step;
      if (this.d >= this.route.length) return b.leak(this);
      this.placeOnRoute();
    } else if (this.mode === 'fly') {
      const dx = this.end.x - this.x;
      const dy = this.end.y - this.y;
      const dd = Math.hypot(dx, dy);
      if (dd <= step) return b.leak(this);
      this.x += (dx / dd) * step;
      this.y += (dy / dd) * step;
      if (Math.abs(dx) > 1) this.facing = dx > 0 ? 1 : -1;
    } else {
      this.moveMaze(step);
    }
  }

  moveMaze(step) {
    const b = this.battle;
    let left = step;
    for (let guard = 0; left > 0 && guard < 4; guard++) {
      const tx = this.next.out ? this.next.px : (this.next.x + 0.5) * TILE;
      const ty = this.next.out ? this.next.py : (this.next.y + 0.5) * TILE;
      const dx = tx - this.x;
      const dy = ty - this.y;
      const dd = Math.hypot(dx, dy);
      if (Math.abs(dx) > 0.5) this.facing = dx > 0 ? 1 : -1;
      if (dd > left) {
        this.x += (dx / dd) * left;
        this.y += (dy / dd) * left;
        return;
      }
      this.x = tx;
      this.y = ty;
      left -= dd;
      if (this.next.out) {
        b.leak(this);
        return;
      }
      const cur = this.next;
      const ex = b.map.exit;
      if (cur.x === ex.x && cur.y === ex.y) {
        const [px, py] = outsidePoint(ex);
        this.next = { out: true, px, py };
        continue;
      }
      const nxt = b.flowNext(cur.x, cur.y, this.dir);
      if (!nxt) return;
      this.dir = [nxt.x - cur.x, nxt.y - cur.y];
      this.next = nxt;
    }
  }

  // 冲锋：周期性短暂加速，减速和眩晕可以限制它
  updateSprint(dt) {
    if (this.sprintT > 0) {
      this.sprintT -= dt;
      if (Math.random() < 0.5) this.battle.particle(this.x - this.facing * 8, this.y + 4, { vx: -this.facing * 20, vy: -5, color: '#d8c8a0', life: 0.3, size: 2 });
      return;
    }
    this.sprintCd -= dt;
    if (this.sprintCd <= 0) {
      this.sprintT = 1.2;
      this.sprintCd = 4;
    }
  }

  // 召唤：每隔一段时间召出几只巨鼠，总数有上限
  updateSummon(dt) {
    const s = this.def.summon;
    this.abilityT += dt;
    if (this.abilityT < s.every || this.summoned >= s.max || this.stunT > 0) return;
    this.abilityT = 0;
    this.summoned += s.n;
    this.battle.spawnChildren(this, s.type, s.n, 1.2);
    this.battle.effect({ kind: 'ring', x: this.x, y: this.y, r0: 4, r1: 30, color: '#a060ff', life: 0.5 });
  }

  // 战鼓：让附近的敌人移动更快
  updateDrum(dt) {
    this.drumT = (this.drumT || 0) - dt;
    if (this.drumT > 0) return;
    this.drumT = 0.25;
    const r2 = (this.def.drum.range * TILE) ** 2;
    for (const o of this.battle.enemies) {
      if (o !== this && !o.dead && dist2(o.x, o.y, this.x, this.y) <= r2) {
        o.hasteT = 0.5;
        o.hasteAmt = this.def.drum.haste;
      }
    }
  }

  updateHealer(dt) {
    this.abilityT += dt;
    if (this.abilityT < 2.5) return;
    this.abilityT = 0;
    const b = this.battle;
    const r2 = (1.6 * TILE) ** 2;
    let healed = false;
    for (const o of b.enemies) {
      if (o.dead || o.hp >= o.maxHp || dist2(o.x, o.y, this.x, this.y) > r2) continue;
      o.hp = Math.min(o.maxHp, o.hp + o.maxHp * (o.isBoss ? 0.02 : 0.1));
      healed = true;
      b.particle(o.x, o.y - 6, { vy: -25, color: '#70ff70', life: 0.6, size: 3 });
    }
    if (healed) b.effect({ kind: 'ring', x: this.x, y: this.y, r0: 4, r1: 1.6 * TILE, color: '#60ff60', life: 0.5 });
  }

  updateBoss(dt) {
    const b = this.battle;
    this.abilityT += dt;
    const kind = this.def.boss;
    if (kind === 'brood') {
      while (this.thresholds.length && this.hp / this.maxHp <= this.thresholds[0]) {
        this.thresholds.shift();
        b.spawnChildren(this, 'spider', 4, 1.3);
        b.effect({ kind: 'ring', x: this.x, y: this.y, r0: 6, r1: 50, color: '#c060ff', life: 0.5 });
        Sound.play('roar');
      }
    } else if (kind === 'lich' && this.abilityT > 5) {
      this.abilityT = 0;
      b.spawnChildren(this, 'rat', 2, 1.6);
      b.effect({ kind: 'ring', x: this.x, y: this.y, r0: 6, r1: 40, color: '#a060ff', life: 0.5 });
    } else if (kind === 'dragon' && this.abilityT > 7) {
      this.abilityT = 0;
      const r = 2.6 * TILE;
      for (const t of b.towers) {
        if (t.type === 'wall') continue;
        if (dist2(t.cx, t.cy, this.x, this.y) <= r * r) t.stunT = 2.5;
      }
      b.effect({ kind: 'ring', x: this.x, y: this.y, r0: 10, r1: r, color: '#ff5020', life: 0.7, width: 3 });
      b.shake = 6;
      Sound.play('roar');
    }
  }
}

function outsidePoint(cell) {
  const [ox, oy] = OUTWARD[cell.side];
  return [(cell.x + 0.5 + ox) * TILE, (cell.y + 0.5 + oy) * TILE];
}

// ---------- 防御塔 ----------
class Tower {
  constructor(type, x, y) {
    this.type = type;
    this.x = x;
    this.y = y;
    this.cx = (x + 0.5) * TILE;
    this.cy = (y + 0.5) * TILE;
    this.level = 0;
    this.branch = null;
    this.cd = 0.3;
    this.invested = 0;
    this.kills = 0;
    this.target = 'first';
    this.stunT = 0;
    this.buff = 0;
    this.haste = 0;
    this.tithe = false;
    this.fireT = 0;
    this.stats = null;
  }
}

// ---------- 战斗 ----------
class Battle {
  /**
   * cfg: {
   *   map, mode: 'run'|'endless', waves?, seed, lives, maxLives, startGold, towers: [可用塔],
   *   bonuses, title, onEnd(result), onWaveCleared(num)
   * }
   */
  constructor(cfg) {
    this.cfg = cfg;
    this.map = cfg.map;
    this.isMaze = cfg.map.type === 'maze';
    this.bon = cfg.bonuses;
    this.lives = cfg.lives;
    this.maxLives = cfg.maxLives;
    this.gold = cfg.startGold;
    this.available = cfg.towers.filter(k => !TOWERS[k].mazeOnly || this.isMaze);
    this.towers = [];
    this.grid = new Array(MAP_W * MAP_H).fill(null);
    this.enemies = [];
    this.projectiles = [];
    this.effects = [];
    this.particles = [];
    this.texts = [];
    this.waves = [];
    this.waveCache = new Map();
    this.waveIndex = 0;
    this.totalWaves = cfg.mode === 'endless' ? Infinity : cfg.waves.length;
    this.nextTimer = null;
    this.time = 0;
    this.speed = 1;
    this.paused = false;
    this.state = 'playing';
    this.kills = 0;
    this.skills = { frost: 0, bolt: 0 };
    this.buildDiscount = 1;
    this.leaked = 0;
    this.shake = 0;
    this.selected = null;
    this.build = null;
    this.flow = null;
    this.flowPaths = [];
    if (this.isMaze) this.recomputeFlow();
  }

  getWave(i) {
    if (this.cfg.mode !== 'endless') return this.cfg.waves[i];
    if (!this.waveCache.has(i)) this.waveCache.set(i, generateEndlessWave(this.cfg.seed, i + 1, this.map.spawns.length));
    return this.waveCache.get(i);
  }

  get nextWaveDef() {
    return this.waveIndex < this.totalWaves ? this.getWave(this.waveIndex) : null;
  }

  get spawningDone() {
    return this.waves.every(w => w.done);
  }

  // ---------- 流场（迷宫地图） ----------
  walkable(x, y, extraBlock = -1) {
    const i = cid(x, y);
    return this.map.cells[i].t === T_GROUND && !this.grid[i] && i !== extraBlock;
  }

  computeFlow(extraBlock = -1) {
    return bfsDistances([this.map.exit], (x, y) => this.walkable(x, y, extraBlock));
  }

  recomputeFlow() {
    this.flow = this.computeFlow();
    // 预览路线：从每个入口沿流场走到出口
    this.flowPaths = this.map.spawns.map(s => {
      const pts = [];
      let cur = { x: s.x, y: s.y };
      let dir = OUTWARD[s.side].map(v => -v);
      for (let i = 0; i < 400 && cur; i++) {
        pts.push(cur);
        if (cur.x === this.map.exit.x && cur.y === this.map.exit.y) break;
        const n = this.flowNext(cur.x, cur.y, dir);
        if (n) dir = [n.x - cur.x, n.y - cur.y];
        cur = n;
      }
      return pts;
    });
  }

  flowNext(x, y, dir) {
    const f = this.flow[cid(x, y)];
    if (f <= 0) return null;
    let best = null;
    for (const [dx, dy] of DIR4) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inMap(nx, ny) || this.flow[cid(nx, ny)] !== f - 1) continue;
      // 优先保持当前方向，减少折返
      if (dir && dx === dir[0] && dy === dir[1]) return { x: nx, y: ny };
      if (!best) best = { x: nx, y: ny };
    }
    return best;
  }

  // ---------- 建造 ----------
  towerCost(type) {
    return Math.round(TOWERS[type].cost * this.bon.costMul * (this.buildDiscount || 1));
  }

  upgradeCost(t) {
    const L = TOWERS[t.type].levels[t.level + 1];
    return L ? Math.round(L.cost * this.bon.upgradeMul) : null;
  }

  // 3 级时需要选择分支
  needsBranch(t) {
    const br = TOWERS[t.type].branches;
    return !!br && t.level === 1 && !t.branch;
  }

  sellValue(t) {
    return Math.floor(t.invested * this.bon.sellRate);
  }

  // 返回 null 表示可以建造，否则返回原因
  canBuild(type, x, y) {
    if (!inMap(x, y)) return '超出地图';
    const i = cid(x, y);
    const cell = this.map.cells[i];
    if (this.grid[i]) return '这里已经有塔了';
    if (cell.t !== T_GROUND || cell.gate) return '无法在这里建造';
    if (this.gold < this.towerCost(type)) return '金币不足';
    if (this.isMaze) {
      for (const e of this.enemies) {
        if (e.mode !== 'maze') continue;
        if (Math.floor(e.x / TILE) === x && Math.floor(e.y / TILE) === y) return '有敌人在这里';
        if (!e.next.out && e.next.x === x && e.next.y === y) return '有敌人正在经过';
      }
      const flow = this.computeFlow(i);
      if (this.map.spawns.some(s => flow[cid(s.x, s.y)] < 0)) return '不能完全堵死道路';
      for (const e of this.enemies) {
        if (e.mode === 'maze' && !e.next.out && flow[cid(e.next.x, e.next.y)] < 0) return '不能困住敌人';
      }
    }
    return null;
  }

  placeTower(type, x, y) {
    const why = this.canBuild(type, x, y);
    if (why) {
      this.toast(why, '#ff8080');
      Sound.play('error');
      return false;
    }
    const cost = this.towerCost(type);
    this.gold -= cost;
    this.buildDiscount = 1;
    const t = new Tower(type, x, y);
    t.invested = cost;
    t.rune = this.map.cells[cid(x, y)].rune;
    this.towers.push(t);
    this.grid[cid(x, y)] = t;
    if (this.isMaze) this.recomputeFlow();
    this.refreshTowers();
    Sound.play('build');
    this.burst(t.cx, t.cy + 8, 10, ['#d8c8a0', '#a09070'], 70);
    return true;
  }

  upgradeTower(t, branchIdx = 0) {
    const cost = this.upgradeCost(t);
    if (cost === null) return;
    const br = this.needsBranch(t) ? TOWERS[t.type].branches[branchIdx] : null;
    if (this.needsBranch(t) && !br) return;
    if (this.gold < cost) {
      this.toast('金币不足', '#ff8080');
      Sound.play('error');
      return;
    }
    this.gold -= cost;
    t.invested += cost;
    t.level++;
    if (br) {
      t.branch = br.key;
      if (br.target) t.target = br.target;
    }
    this.refreshTowers();
    Sound.play('upgrade');
    this.burst(t.cx, t.cy, 16, ['#ffe070', '#ffffff'], 110);
    this.effect({ kind: 'ring', x: t.cx, y: t.cy, r0: 4, r1: 26, color: '#ffe070', life: 0.4 });
  }

  sellTower(t) {
    const v = this.sellValue(t);
    this.gold += v;
    if (this.bon.rebuild && t.type !== 'wall') this.buildDiscount = 0.5;
    this.towers = this.towers.filter(o => o !== t);
    this.grid[cid(t.x, t.y)] = null;
    if (this.selected === t) this.selected = null;
    if (this.isMaze) this.recomputeFlow();
    this.refreshTowers();
    Sound.play('sell');
    this.floatText(t.cx, t.cy - 10, `+${v}`, '#ffe070');
  }

  setBonuses(bon) {
    this.bon = bon;
    this.refreshTowers();
  }

  // 重新计算祭坛加成与所有塔的属性
  refreshTowers() {
    const altars = this.towers.filter(t => t.type === 'altar');
    for (const t of this.towers) {
      t.buff = 0;
      t.haste = 0;
      t.tithe = false;
      if (t.type === 'altar' || t.type === 'wall') continue;
      for (const a of altars) {
        const L = levelStats(a);
        const r = L.range * TILE * this.bon.rangeMul + 1;
        if (dist2(a.cx, a.cy, t.cx, t.cy) > r * r) continue;
        t.buff = Math.max(t.buff, L.buff);
        t.haste = Math.max(t.haste, L.haste || 0, this.bon.perks.has('altar_haste') ? 0.15 : 0);
        if (L.tithe || this.bon.perks.has('altar_tithe')) t.tithe = true;
      }
    }
    for (const t of this.towers) t.stats = this.computeStats(t);
  }

  computeStats(t) {
    const T = TOWERS[t.type];
    const L = levelStats(t);
    const P = this.bon.perks;
    const b = this.bon;
    const s = { ...L, air: L.air ?? T.air, kind: T.kind, armorPen: L.armorPen || 0, multi: false, stunChance: L.stunChance || 0, stunDur: L.stunDur || 0, slowDur: 1.6 };
    let dmgMul = 1 + t.buff;
    let rate = (L.rate || 0) * b.rateMul * (1 + t.haste);
    let range = L.range;
    if (t.rune) dmgMul += b.runeBonus;
    if (T.kind === 'physical') dmgMul *= b.physMul;
    if (T.kind === 'magic') dmgMul *= b.magicMul;
    switch (t.type) {
      case 'archer':
        if (P.has('archer_rapid')) rate *= 1.3;
        if (P.has('archer_pierce')) s.armorPen = Math.max(s.armorPen, 6);
        s.multi = P.has('archer_multi');
        break;
      case 'cannon':
        s.splash = L.splash * (P.has('cannon_big') ? 1.4 : 1) * b.splashMul;
        if (P.has('cannon_air')) s.air = true;
        if (P.has('cannon_stun')) { s.stunChance = Math.max(s.stunChance, 0.2); s.stunDur = Math.max(s.stunDur, 0.7); }
        break;
      case 'frost':
        s.slow = Math.min(0.8, (L.slow + (P.has('frost_deep') ? 0.15 : 0)) * b.slowMul);
        s.slowDur = P.has('frost_deep') ? 2.3 : 1.6;
        break;
      case 'fire':
        s.burn = L.burn * (P.has('fire_inferno') ? 2 : 1) * dmgMul;
        if (P.has('fire_spread')) range += 0.5;
        break;
      case 'tesla':
        s.chain = L.chain + (P.has('tesla_chain') ? 2 : 0) + b.extraChain;
        if (P.has('tesla_overload')) { dmgMul *= 1.3; s.stunChance = 1; s.stunDur = Math.max(s.stunDur, 0.3); }
        break;
    }
    s.dmg = (L.dmg || 0) * dmgMul;
    s.rate = rate;
    s.range = range * b.rangeMul * (t.rune ? 1.1 : 1);
    s.rangePx = s.range * TILE;
    return s;
  }

  // ---------- 波次 ----------
  startNextWave() {
    if (this.state !== 'playing' || this.waveIndex >= this.totalWaves) return;
    if (this.nextTimer !== null && this.nextTimer > 0 && this.waveIndex > 0) {
      const bonus = Math.ceil(this.nextTimer * 1.5 * this.bon.earlyMul);
      if (bonus > 0) {
        this.gold += bonus;
        this.toast(`提前召唤 +${bonus} 金币`, '#ffe070');
      }
    }
    const def = this.getWave(this.waveIndex);
    this.waveIndex++;
    this.waves.push({ num: this.waveIndex, def, t: 0, idx: 0, alive: 0, done: false, cleared: false });
    this.nextTimer = null;
    const boss = def.spawns.find(s => s.boss);
    if (boss) {
      this.banner(`首领来袭：${ENEMIES[boss.type].name}`, '#ff6060');
      Sound.play('boss');
    } else {
      this.banner(`第 ${this.waveIndex} 波${def.mods.length ? ' · ' + def.mods.map(m => WAVE_MODS[m].name).join(' ') : ''}`, '#ffffff');
      Sound.play('wave');
    }
  }

  spawn(spec, ws) {
    const d = ENEMIES[spec.type];
    const hp = spec.boss ? d.hp * ws.def.bossHpMul : d.hp * ws.def.hpMul;
    const e = new Enemy(this, { ...spec, hp }, ws);
    this.enemies.push(e);
    return e;
  }

  spawnChildren(parent, type, n, spread) {
    const d = ENEMIES[type];
    const ws = parent.ws;
    const hpMul = ws ? ws.def.hpMul : 1;
    for (let i = 0; i < n; i++) {
      const e = new Enemy(this, { type, hp: d.hp * hpMul, entrance: 0 }, ws);
      e.mode = parent.mode;
      e.x = parent.x;
      e.y = parent.y;
      if (parent.mode === 'path') {
        e.route = parent.route;
        e.seg = 0;
        e.d = Math.max(0, parent.d - i * spread * 6);
        e.placeOnRoute();
      } else if (parent.mode === 'maze') {
        e.next = { ...parent.next };
        e.dir = parent.dir;
        e.x += frand(-6, 6);
        e.y += frand(-6, 6);
      } else {
        e.end = parent.end;
      }
      e.stunT = 0.3 + i * 0.12;
      this.enemies.push(e);
    }
  }

  // ---------- 主更新 ----------
  update(dt) {
    if (this.paused || this.state !== 'playing') return;
    this.time += dt;
    for (const k of SKILL_ORDER) this.skills[k] = Math.max(0, this.skills[k] - dt);
    this.shake = Math.max(0, this.shake - dt * 20);

    for (const ws of this.waves) {
      if (ws.done) continue;
      ws.t += dt;
      const sp = ws.def.spawns;
      while (ws.idx < sp.length && sp[ws.idx].t <= ws.t) this.spawn(sp[ws.idx++], ws);
      if (ws.idx >= sp.length) ws.done = true;
    }
    if (this.nextTimer !== null) {
      this.nextTimer -= dt;
      if (this.nextTimer <= 0) this.startNextWave();
    } else if (this.waveIndex > 0 && this.waveIndex < this.totalWaves && this.spawningDone) {
      this.nextTimer = 14;
    }

    for (const e of this.enemies) if (!e.dead) e.update(dt);
    for (const t of this.towers) this.updateTower(t, dt);
    for (const p of this.projectiles) this.updateProjectile(p, dt);
    this.projectiles = this.projectiles.filter(p => !p.dead);
    this.enemies = this.enemies.filter(e => !e.dead);

    for (const ws of this.waves) {
      if (ws.done && !ws.cleared && ws.alive <= 0) {
        ws.cleared = true;
        this.onWaveCleared(ws);
      }
    }
    this.updateEffects(dt);

    if (this.lives <= 0) {
      this.end(false);
    } else if (this.waveIndex >= this.totalWaves && this.spawningDone && this.enemies.length === 0) {
      this.end(true);
    }
  }

  onWaveCleared(ws) {
    let bonus = Math.round(20 + ws.def.D * 3);
    if (this.bon.interest) bonus += Math.min(25, Math.floor(this.gold * 0.08));
    this.gold += bonus;
    this.toast(`第 ${ws.num} 波完成 +${bonus} 金币`, '#ffe070');
    if (this.cfg.onWaveCleared) this.cfg.onWaveCleared(ws.num, this);
  }

  end(won) {
    if (this.state !== 'playing') return;
    this.state = won ? 'won' : 'lost';
    this.build = null;
    this.selected = null;
    Sound.play(won ? 'victory' : 'defeat');
    const result = { won, lives: Math.max(0, this.lives), kills: this.kills, waves: this.waves.filter(w => w.cleared).length, leaked: this.leaked };
    setTimeout(() => this.cfg.onEnd && this.cfg.onEnd(result, this), 1200);
  }

  // ---------- 塔的攻击 ----------
  inRange(t, e, rangePx) {
    const r = rangePx + e.radius * 0.5;
    return dist2(t.cx, t.cy, e.x, e.y) <= r * r;
  }

  acquire(t, exclude) {
    const s = t.stats;
    let best = null;
    let bestV = 0;
    for (const e of this.enemies) {
      if (e.dead || (e.flying && !s.air) || e === exclude || !this.inRange(t, e, s.rangePx)) continue;
      let v;
      switch (t.target) {
        case 'last': v = e.remaining; break;
        case 'strong': v = e.hp; break;
        case 'close': v = -dist2(t.cx, t.cy, e.x, e.y); break;
        default: v = -e.remaining;
      }
      if (!best || v > bestV) {
        best = e;
        bestV = v;
      }
    }
    return best;
  }

  updateTower(t, dt) {
    t.cd -= dt;
    t.fireT = Math.max(0, t.fireT - dt);
    if (t.stunT > 0) {
      t.stunT -= dt;
      return;
    }
    const s = t.stats;
    if (!s || !s.rate || t.cd > 0) return;
    if (t.type === 'fire') {
      let hit = false;
      for (const e of this.enemies) {
        if (e.dead || (e.flying && !s.air) || !this.inRange(t, e, s.rangePx)) continue;
        hit = true;
        e.burnDps = Math.max(e.burnT > 0 ? e.burnDps : 0, s.burn);
        e.burnT = 2;
        e.burnSource = t;
        this.damage(e, s.dmg, 'magic', t);
      }
      if (hit) {
        t.cd = 1 / s.rate;
        t.fireT = 0.25;
        Sound.play('fire', 0.25);
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * s.rangePx * 0.9;
          this.particle(t.cx + Math.cos(a) * r, t.cy + Math.sin(a) * r, { vy: -40, color: ['#ff6010', '#ff9020', '#ffd040'][i % 3], life: 0.35, size: 3 });
        }
      }
      return;
    }
    const target = this.acquire(t);
    if (!target) return;
    t.cd = 1 / s.rate;
    t.fireT = 0.15;
    switch (t.type) {
      case 'archer': {
        this.projectiles.push({ kind: 'arrow', x: t.cx, y: t.cy - 12, target, speed: 520, dmg: s.dmg, tower: t });
        if (s.multi) {
          const second = this.acquire(t, target);
          if (second) this.projectiles.push({ kind: 'arrow', x: t.cx, y: t.cy - 12, target: second, speed: 520, dmg: s.dmg, tower: t });
        }
        Sound.play('arrow', 0.06);
        break;
      }
      case 'cannon': {
        // 简单预判：瞄准目标在飞行时间后的大致位置
        const dur = 0.6;
        const lead = Math.min(target.speed * dur, 30);
        let tx = target.x;
        let ty = target.y;
        if (target.mode === 'path') {
          const save = { d: target.d, seg: target.seg, x: target.x, y: target.y, facing: target.facing };
          target.d = Math.min(target.route.length, target.d + lead);
          target.placeOnRoute();
          tx = target.x;
          ty = target.y;
          Object.assign(target, save);
        }
        this.projectiles.push({ kind: 'boulder', sx: t.cx, sy: t.cy - 14, tx, ty, x: t.cx, y: t.cy, t: 0, dur, tower: t, air: target.flying, followTarget: target.flying ? target : null });
        Sound.play('boulder', 0.1);
        break;
      }
      case 'frost':
        this.projectiles.push({ kind: 'frost', x: t.cx, y: t.cy - 14, target, speed: 300, tower: t });
        Sound.play('frost', 0.08);
        break;
      case 'tesla':
        this.chainLightning(t, target);
        Sound.play('zap', 0.08);
        break;
    }
  }

  chainLightning(t, first) {
    const s = t.stats;
    const hit = [first];
    const pts = [{ x: t.cx, y: t.cy - 18 }, { x: first.x, y: first.y }];
    let dmg = s.dmg;
    let cur = first;
    this.damage(first, dmg, 'magic', t);
    if (s.stunChance && !first.isBoss) first.stunT = Math.max(first.stunT, s.stunDur);
    for (let i = 1; i < s.chain; i++) {
      let best = null;
      let bd = (1.8 * TILE) ** 2;
      for (const e of this.enemies) {
        if (e.dead || hit.includes(e) || (e.flying && !s.air)) continue;
        const d = dist2(cur.x, cur.y, e.x, e.y);
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      if (!best) break;
      dmg *= 0.85;
      hit.push(best);
      pts.push({ x: best.x, y: best.y });
      this.damage(best, dmg, 'magic', t);
      cur = best;
    }
    this.effect({ kind: 'bolt', pts, life: 0.18 });
  }

  updateProjectile(p, dt) {
    if (p.kind === 'arrow' || p.kind === 'frost') {
      const tg = p.target;
      if (!tg.dead) {
        p.tx = tg.x;
        p.ty = tg.y - (tg.flying ? 10 : 4);
      }
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      const step = p.speed * dt;
      p.angle = Math.atan2(dy, dx);
      if (d <= step + 4) {
        p.dead = true;
        if (p.kind === 'arrow') {
          if (!tg.dead) {
            this.damage(tg, p.dmg, 'physical', p.tower);
            Sound.play('hit', 0.05);
          }
        } else {
          this.frostBurst(p.tx, p.ty, p.tower);
        }
        return;
      }
      p.x += (dx / d) * step;
      p.y += (dy / d) * step;
      if (p.kind === 'frost' && Math.random() < 0.5) this.particle(p.x, p.y, { color: '#c0f0ff', life: 0.25, size: 2 });
    } else if (p.kind === 'boulder') {
      if (p.followTarget && !p.followTarget.dead) {
        p.tx = p.followTarget.x;
        p.ty = p.followTarget.y;
      }
      p.t += dt;
      const k = Math.min(1, p.t / p.dur);
      p.x = p.sx + (p.tx - p.sx) * k;
      p.y = p.sy + (p.ty - p.sy) * k;
      p.h = Math.sin(k * Math.PI) * 40;
      if (k >= 1) {
        p.dead = true;
        this.boulderImpact(p);
      }
    }
  }

  boulderImpact(p) {
    const t = p.tower;
    const s = t.stats || this.computeStats(t);
    const r = s.splash * TILE;
    for (const e of this.enemies) {
      if (e.dead || (e.flying && !s.air) || dist2(e.x, e.y, p.tx, p.ty) > (r + e.radius * 0.5) ** 2) continue;
      this.damage(e, s.dmg, 'physical', t);
      if (s.stunChance && !e.isBoss && Math.random() < s.stunChance) e.stunT = Math.max(e.stunT, s.stunDur);
    }
    this.effect({ kind: 'ring', x: p.tx, y: p.ty, r0: 4, r1: r, color: '#d8b080', life: 0.3, width: 2 });
    this.burst(p.tx, p.ty, 12, ['#a08060', '#806040', '#c0a080'], 120);
    Sound.play('boom', 0.08);
  }

  frostBurst(x, y, t) {
    const s = t.stats || this.computeStats(t);
    const r = s.splash * TILE;
    for (const e of this.enemies) {
      if (e.dead || (e.flying && !s.air) || dist2(e.x, e.y, x, y) > (r + e.radius * 0.5) ** 2) continue;
      const slow = e.isBoss ? s.slow * 0.5 : s.slow;
      if (slow >= e.slowAmt || e.slowT <= 0) e.slowAmt = slow;
      e.slowT = Math.max(e.slowT, s.slowDur);
      this.damage(e, s.dmg, 'magic', t);
      if (s.stunChance && !e.isBoss && Math.random() < s.stunChance) e.stunT = Math.max(e.stunT, s.stunDur);
    }
    this.effect({ kind: 'ring', x, y, r0: 3, r1: r, color: '#a0e8ff', life: 0.3, width: 2 });
    this.burst(x, y, 8, ['#c0f0ff', '#ffffff', '#80d0ff'], 80);
  }

  // ---------- 主动技能 ----------
  skillReady(key) {
    return this.skills[key] <= 0;
  }

  useSkill(key) {
    const def = SKILLS[key];
    if (!def || this.state !== 'playing' || this.paused) return false;
    if (!this.skillReady(key)) {
      this.toast(`${def.name} 冷却中 (${Math.ceil(this.skills[key])}s)`, '#ff8080');
      return false;
    }
    const alive = this.enemies.filter(e => !e.dead);
    if (!alive.length) {
      this.toast('场上没有敌人', '#ff8080');
      return false;
    }
    this.skills[key] = def.cd;
    if (key === 'frost') {
      for (const e of alive) {
        const slow = e.isBoss ? 0.3 : 0.55;
        if (slow >= e.slowAmt || e.slowT <= 0) e.slowAmt = slow;
        e.slowT = Math.max(e.slowT, 4);
        this.burst(e.x, e.y, 4, ['#c0f0ff', '#ffffff'], 60);
      }
      this.effect({ kind: 'ring', x: this.map.exit.x * TILE + 16, y: this.map.exit.y * TILE + 16, r0: 10, r1: 700, color: '#80d8ff', life: 0.7, width: 4 });
      Sound.play('upgrade');
    } else if (key === 'bolt') {
      const D = this.waves.length ? this.waves[this.waves.length - 1].def.D : 1;
      const dmg = 60 + 22 * D;
      alive.sort((a, b) => a.remaining - b.remaining);
      for (const e of alive.slice(0, 5)) {
        this.effect({ kind: 'bolt', pts: [{ x: e.x + frand(-8, 8), y: BOARD_Y_TOP }, { x: e.x, y: e.y }], life: 0.35 });
        this.burst(e.x, e.y, 10, ['#ffe070', '#ffffff'], 130);
        this.damage(e, dmg, 'magic', null);
      }
      this.shake = Math.max(this.shake, 4);
      Sound.play('boom', 0.15);
    }
    return true;
  }

  damage(e, amount, kind, src, silent = false) {
    if (e.dead) return 0;
    let dmg = amount;
    if (kind === 'physical') {
      // 护甲按比例减伤：护甲 4 约减 25%，护甲 9 约减 43%
      const armor = Math.max(0, e.armor - (src && src.stats ? src.stats.armorPen : 0));
      dmg *= 1 - armor / (armor + 12);
      dmg *= 1 - e.physRes;
    } else if (kind === 'magic') {
      dmg *= 1 - e.magicRes;
    }
    if (e.slowT > 0 && this.bon.perks.has('frost_shatter')) dmg *= 1.2;
    if (e.slowT > 0 && e.burnT > 0 && this.bon.perks.has('thermal')) dmg *= 1.25;
    if (e.slowT > 0 && src && src.type === 'tesla' && this.bon.perks.has('tesla_conduct')) dmg *= 1.35;
    e.hp -= dmg;
    if (!silent) e.flash = 0.08;
    if (e.hp <= 0) this.kill(e, src);
    return dmg;
  }

  kill(e, src) {
    if (e.dead) return;
    e.dead = true;
    if (e.ws) e.ws.alive--;
    this.kills++;
    let gold = Math.round(e.def.bounty * this.bon.bountyMul);
    if (src && src.tithe) gold += 2;
    if (e.burnT > 0) gold += this.bon.emberGold || 0;
    if (src) src.kills++;
    this.gold += gold;
    this.floatText(e.x, e.y - 12, `+${gold}`, '#ffe070', e.isBoss ? 13 : 8);
    this.burst(e.x, e.y, e.isBoss ? 50 : 10, ['#c03030', '#801818', '#ff6060'], e.isBoss ? 200 : 90);
    Sound.play('die', 0.05);
    if (e.isBoss) {
      this.shake = 10;
      this.banner(`${e.def.name} 被击败了！`, '#ffd060');
      Sound.play('roar');
    }
    if (e.def.split) this.spawnChildren(e, e.def.split, 3, 1.2);
  }

  leak(e) {
    if (e.dead) return;
    e.dead = true;
    if (e.ws) e.ws.alive--;
    const n = e.def.leak || 1;
    this.lives -= n;
    this.leaked += n;
    this.shake = Math.max(this.shake, 4 + n);
    this.leakFlash = 0.4;
    Sound.play('leak', 0.1);
    const ex = (this.map.exit.x + 0.5) * TILE;
    const ey = (this.map.exit.y + 0.5) * TILE;
    this.floatText(ex, ey - 14, `-${n} 生命`, '#ff5050', 10);
  }

  // ---------- 特效 ----------
  particle(x, y, o = {}) {
    if (this.particles.length > 600) return;
    this.particles.push({ x, y, vx: o.vx ?? frand(-15, 15), vy: o.vy ?? frand(-15, 15), life: o.life || 0.4, max: o.life || 0.4, color: o.color || '#fff', size: o.size || 2, g: o.g || 0 });
  }

  burst(x, y, n, colors, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.7);
      this.particle(x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, color: colors[i % colors.length], life: frand(0.3, 0.6), size: frand(1.5, 3), g: 200 });
    }
  }

  effect(o) {
    this.effects.push({ t: 0, ...o });
  }

  floatText(x, y, str, color = '#fff', size = 8) {
    this.texts.push({ x, y, str, color, size, t: 0, life: 0.9 });
  }

  toast(text, color = '#fff') {
    this.toastMsg = { text, color, t: 0 };
  }

  banner(text, color) {
    this.bannerMsg = { text, color, t: 0 };
  }

  updateEffects(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.g * dt;
      p.vx *= 1 - 2 * dt;
      p.vy *= 1 - 2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const e of this.effects) e.t += dt;
    this.effects = this.effects.filter(e => e.t < e.life);
    for (const t of this.texts) {
      t.t += dt;
      t.y -= 22 * dt;
    }
    this.texts = this.texts.filter(t => t.t < t.life);
    if (this.toastMsg) {
      this.toastMsg.t += dt;
      if (this.toastMsg.t > 2) this.toastMsg = null;
    }
    if (this.bannerMsg) {
      this.bannerMsg.t += dt;
      if (this.bannerMsg.t > 2.2) this.bannerMsg = null;
    }
    this.leakFlash = Math.max(0, (this.leakFlash || 0) - dt);
  }
}
