'use strict';

// 视野与光照（表现层）。
// level：本帧每个格子的亮度（0..1），只在视野附近计算
// seen：是否曾经被照亮过（战争迷雾的“记忆”），用于地图与小地图
class Vision {
  constructor(sim) {
    this.sim = sim;
    this.W = sim.W;
    this.H = sim.H;
    this.seen = new Uint8Array(sim.W * sim.H);
    this.level = new Float32Array(sim.W * sim.H);
    this.touched = [];
    this.lights = [];
    this.flashes = [];
  }

  addFlash(x, y, r, life) {
    this.flashes.push({ x, y, r, life, max: life });
  }

  update(dt) {
    for (const f of this.flashes) f.life -= dt;
    this.flashes = this.flashes.filter(f => f.life > 0);
  }

  // reveal：能否照亮从未见过的格子。油灯、火把、爆炸可以；岩浆、传送门等环境光只能照亮已探索过的区域，
  // 否则缩小视野后会暴露整张地图的岩浆与出口周围的地形
  gather(rect, time) {
    const sim = this.sim;
    const out = [];
    const near = (x, y, r) => x > rect.x0 - r && x < rect.x1 + r && y > rect.y0 - r && y < rect.y1 + r;
    for (const p of sim.players) {
      if (!p.active) continue;
      out.push({ x: p.cx, y: p.cy - 4, r: p.lightRadius, i: 1, reveal: true, glow: 'rgba(255,190,110,0.16)' });
    }
    for (const t of sim.torches) {
      const px = t.x * TILE + 16;
      const py = t.y * TILE + 12;
      const fade = Math.min(1, t.life / 20);
      const flick = 0.93 + Math.sin(time * 13 + t.x) * 0.04 + Math.sin(time * 7.3 + t.y) * 0.03;
      const r = 6 * fade * flick;
      if (r > 0.3 && near(px, py, r * TILE)) out.push({ x: px, y: py, r, i: 1, reveal: true, glow: 'rgba(255,150,50,0.22)' });
    }
    for (const p of sim.portals) {
      const px = p.tx * TILE + 16;
      const py = p.ty * TILE;
      if (near(px, py, 4 * TILE) && this.seen[p.ty * this.W + p.tx]) out.push({ x: px, y: py, r: 3.4, i: 0.8, glow: 'rgba(90,150,255,0.25)' });
    }
    for (const pr of sim.projectiles) if (pr.kind === 'fire') out.push({ x: pr.x, y: pr.y, r: 2.2, i: 0.8, glow: 'rgba(255,120,30,0.3)' });
    for (const b of sim.bombs) out.push({ x: b.x + 6, y: b.y + 6, r: 1.6, i: 0.6, reveal: true, glow: 'rgba(255,200,80,0.25)' });
    for (const f of this.flashes) out.push({ x: f.x, y: f.y, r: f.r * (f.life / f.max), i: 1, reveal: true, glow: 'rgba(255,160,60,0.4)' });
    return out;
  }

  // rect：像素坐标的可视范围
  compute(rect, time) {
    const { level, touched } = this;
    for (let k = 0; k < touched.length; k++) level[touched[k]] = 0;
    touched.length = 0;
    this.lights = this.gather(rect, time);
    for (const l of this.lights) this.cast(l);
    // 岩浆自身发出微光，不考虑遮挡
    const sim = this.sim;
    const tx0 = Math.max(0, Math.floor(rect.x0 / TILE) - 2);
    const tx1 = Math.min(sim.W - 1, Math.floor(rect.x1 / TILE) + 2);
    const ty0 = Math.max(0, Math.floor(rect.y0 / TILE) - 2);
    const ty1 = Math.min(sim.H - 1, Math.floor(rect.y1 / TILE) + 2);
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (sim.tiles[ty * sim.W + tx] !== B.LAVA) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const d = Math.hypot(dx, dy);
            if (d <= 2) this.light(tx + dx, ty + dy, 0.6 * (1 - d / 2.6), false);
          }
        }
      }
    }
  }

  light(tx, ty, v, reveal = true) {
    if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H || v <= 0) return;
    const i = ty * this.W + tx;
    if (!reveal && !this.seen[i]) return;
    if (this.level[i] === 0) this.touched.push(i);
    if (v > this.level[i]) this.level[i] = v;
    if (v > 0.05) this.seen[i] = 1;
  }

  cast(l) {
    const cx = l.x / TILE;
    const cy = l.y / TILE;
    const r = l.r;
    for (let ty = Math.floor(cy - r); ty <= Math.ceil(cy + r); ty++) {
      for (let tx = Math.floor(cx - r); tx <= Math.ceil(cx + r); tx++) {
        const d = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy);
        if (d > r) continue;
        if (!this.clear(cx, cy, tx, ty)) continue;
        this.light(tx, ty, l.i * Math.min(1, (1 - d / r) * 1.8), !!l.reveal);
      }
    }
  }

  // 从光源到目标格之间是否被实心方块阻挡（目标格本身是实心的也会被照亮）
  clear(cx, cy, tx, ty) {
    const ex = tx + 0.5;
    const ey = ty + 0.5;
    const d = Math.hypot(ex - cx, ey - cy);
    const steps = Math.ceil(d * 3);
    const sx = Math.floor(cx);
    const sy = Math.floor(cy);
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      const ix = Math.floor(cx + (ex - cx) * k);
      const iy = Math.floor(cy + (ey - cy) * k);
      if (ix === tx && iy === ty) return true;
      if ((ix !== sx || iy !== sy) && this.sim.solidAt(ix, iy)) return false;
    }
    return true;
  }

  levelAt(px, py) {
    const tx = Math.floor(px / TILE);
    const ty = Math.floor(py / TILE);
    if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) return 0;
    return this.level[ty * this.W + tx];
  }
}
