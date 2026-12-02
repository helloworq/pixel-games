'use strict';

const SOLID = '#';
const PLATFORM = '=';
const LAVA = '~';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const approach = (v, target, delta) => (v < target ? Math.min(v + delta, target) : Math.max(v - delta, target));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

class Level {
  constructor(def) {
    this.name = def.name;
    this.theme = THEMES[def.theme];
    this.h = def.map.length;
    this.w = Math.max(...def.map.map(r => r.length));
    this.tiles = new Array(this.w * this.h).fill(' ');
    this.spawns = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const ch = def.map[y][x] || ' ';
        if (ch === SOLID || ch === PLATFORM || ch === LAVA) this.tiles[y * this.w + x] = ch;
        else if (ch !== ' ') this.spawns.push({ ch, x, y });
      }
    }
    this.pxW = this.w * TILE;
    this.pxH = this.h * TILE;
  }

  // 左右与顶部边界视为墙，底部为深渊
  at(tx, ty) {
    if (tx < 0 || tx >= this.w || ty < 0) return SOLID;
    if (ty >= this.h) return ' ';
    return this.tiles[ty * this.w + tx];
  }

  isSolid(tx, ty) { return this.at(tx, ty) === SOLID; }
  isGround(tx, ty) { const t = this.at(tx, ty); return t === SOLID || t === PLATFORM; }
  isLava(tx, ty) { return this.at(tx, ty) === LAVA; }
  solidAtPx(px, py) { return this.isSolid(Math.floor(px / TILE), Math.floor(py / TILE)); }
  groundAtPx(px, py) { return this.isGround(Math.floor(px / TILE), Math.floor(py / TILE)); }

  draw(g, cam, time) {
    const x0 = Math.max(0, Math.floor(cam.x / TILE));
    const x1 = Math.min(this.w - 1, Math.floor((cam.x + VIEW_W) / TILE));
    const y0 = Math.max(0, Math.floor(cam.y / TILE));
    const y1 = Math.min(this.h - 1, Math.floor((cam.y + VIEW_H) / TILE));
    const th = this.theme;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.tiles[ty * this.w + tx];
        if (t === ' ') continue;
        const sx = tx * TILE - cam.x;
        const sy = ty * TILE - cam.y;
        if (t === SOLID) {
          drawTile(g, th.solid, sx, sy);
          const openTop = !this.isSolid(tx, ty - 1);
          if (openTop) {
            g.fillStyle = th.edge;
            g.fillRect(sx, sy, TILE, 2);
            g.fillStyle = 'rgba(0,0,0,0.35)';
            g.fillRect(sx, sy + 2, TILE, 1);
          } else {
            g.fillStyle = 'rgba(0,0,0,0.38)';
            g.fillRect(sx, sy, TILE, TILE);
          }
          if (!this.isSolid(tx - 1, ty)) { g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(sx, sy, 1, TILE); }
          if (!this.isSolid(tx + 1, ty)) { g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(sx + TILE - 2, sy, 2, TILE); }
        } else if (t === PLATFORM) {
          g.fillStyle = '#5a3a20';
          g.fillRect(sx, sy, TILE, 9);
          g.fillStyle = '#9a6a3a';
          g.fillRect(sx, sy + 1, TILE, 3);
          g.fillStyle = '#c89a60';
          g.fillRect(sx, sy, TILE, 1);
          g.fillStyle = '#2a180c';
          g.fillRect(sx, sy + 9, TILE, 2);
          g.fillRect(sx + ((tx * 13) % 2 ? 15 : 7), sy + 1, 1, 8);
          g.fillStyle = '#d8c090';
          g.fillRect(sx + 3, sy + 5, 1, 1);
          g.fillRect(sx + 28, sy + 5, 1, 1);
          if (!this.isGround(tx - 1, ty) || !this.isGround(tx + 1, ty)) {
            // 平台两端的支撑木
            g.fillStyle = '#3a2412';
            const bx = this.isGround(tx - 1, ty) ? sx + TILE - 6 : sx + 2;
            g.fillRect(bx, sy + 11, 4, 8);
          }
        } else if (t === LAVA) {
          const surface = !this.isLava(tx, ty - 1);
          const off = Math.floor((time * 10 + tx * 7) % TILE);
          g.drawImage(Images.tiles, SPR.lava.x + off, SPR.lava.y, TILE - off, TILE, sx, sy, TILE - off, TILE);
          if (off) g.drawImage(Images.tiles, SPR.lava.x, SPR.lava.y, off, TILE, sx + TILE - off, sy, off, TILE);
          g.fillStyle = `rgba(255,180,40,${0.12 + 0.1 * Math.sin(time * 3 + tx)})`;
          g.fillRect(sx, sy, TILE, TILE);
          if (surface) {
            g.fillStyle = '#ffd36a';
            for (let i = 0; i < TILE; i += 4) {
              const h = 2 + Math.round(Math.sin(time * 4 + (tx * TILE + i) * 0.3) * 1.5);
              g.fillRect(sx + i, sy, 4, h);
            }
          }
        }
      }
    }
  }

  // 视野内的岩浆表面，用于光照
  visibleLavaSurfaces(cam) {
    const out = [];
    const x0 = Math.max(0, Math.floor(cam.x / TILE));
    const x1 = Math.min(this.w - 1, Math.floor((cam.x + VIEW_W) / TILE));
    const y0 = Math.max(0, Math.floor(cam.y / TILE));
    const y1 = Math.min(this.h - 1, Math.floor((cam.y + VIEW_H) / TILE));
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (this.isLava(tx, ty) && !this.isLava(tx, ty - 1)) out.push({ x: tx * TILE + TILE / 2, y: ty * TILE });
      }
    }
    return out;
  }
}

// 轴分离的 AABB 与瓦片碰撞。body 需要 x, y, w, h, vx, vy；可选 dropThrough 用于穿越单向平台
function moveBody(level, b, dt) {
  const res = { wall: 0, ceil: false, landed: false };
  const eps = 0.001;
  if (b.vx !== 0) {
    b.x += b.vx * dt;
    const top = Math.floor(b.y / TILE);
    const bottom = Math.floor((b.y + b.h - eps) / TILE);
    if (b.vx > 0) {
      const tx = Math.floor((b.x + b.w - eps) / TILE);
      for (let ty = top; ty <= bottom; ty++) {
        if (level.isSolid(tx, ty)) { b.x = tx * TILE - b.w; res.wall = 1; break; }
      }
    } else {
      const tx = Math.floor(b.x / TILE);
      for (let ty = top; ty <= bottom; ty++) {
        if (level.isSolid(tx, ty)) { b.x = (tx + 1) * TILE; res.wall = -1; break; }
      }
    }
    if (res.wall) b.vx = 0;
  }

  const prevBottom = b.y + b.h;
  b.y += b.vy * dt;
  b.onGround = false;
  const left = Math.floor(b.x / TILE);
  const right = Math.floor((b.x + b.w - eps) / TILE);
  if (b.vy > 0) {
    const ty = Math.floor((b.y + b.h - eps) / TILE);
    for (let tx = left; tx <= right; tx++) {
      const t = level.at(tx, ty);
      if (t === SOLID || (t === PLATFORM && !b.dropThrough && prevBottom <= ty * TILE + 1)) {
        b.y = ty * TILE - b.h;
        b.vy = 0;
        b.onGround = true;
        b.groundTile = t;
        res.landed = true;
        break;
      }
    }
  } else if (b.vy < 0) {
    const ty = Math.floor(b.y / TILE);
    for (let tx = left; tx <= right; tx++) {
      if (level.isSolid(tx, ty)) { b.y = (ty + 1) * TILE; b.vy = 0; res.ceil = true; break; }
    }
  }
  return res;
}

function touchesLava(level, b) {
  const l = Math.floor((b.x + 2) / TILE);
  const r = Math.floor((b.x + b.w - 2) / TILE);
  const t = Math.floor((b.y + b.h * 0.5) / TILE);
  const bt = Math.floor((b.y + b.h - 2) / TILE);
  for (let ty = t; ty <= bt; ty++) {
    for (let tx = l; tx <= r; tx++) if (level.isLava(tx, ty)) return true;
  }
  return false;
}

// ---------- 特效 ----------
const FX = {
  particles: [],
  texts: [],

  clear() {
    this.particles.length = 0;
    this.texts.length = 0;
  },

  burst(x, y, o = {}) {
    const { count = 10, colors = ['#fff'], speed = 120, life = 0.5, size = 2, gravity = 400, angle = 0, spread = Math.PI * 2, drag = 1.5, glow = false } = o;
    for (let i = 0; i < count; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const s = speed * (0.35 + Math.random() * 0.65);
      const l = life * (0.6 + Math.random() * 0.4);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: l, max: l, size: size * (0.6 + Math.random() * 0.6), color: pick(colors), gravity, drag, glow });
    }
  },

  text(x, y, str, color = '#fff', size = 9) {
    this.texts.push({ x, y, str, color, size, t: 0, life: 0.9 });
  },

  update(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.gravity * dt;
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const t of this.texts) {
      t.t += dt;
      t.y -= 30 * dt;
    }
    this.texts = this.texts.filter(t => t.t < t.life);
  },

  draw(g, cam) {
    for (const p of this.particles) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      const s = Math.max(1, Math.round(p.size));
      g.fillRect(Math.round(p.x - cam.x - s / 2), Math.round(p.y - cam.y - s / 2), s, s);
    }
    g.globalAlpha = 1;
  },

  drawTexts(c, cam) {
    for (const t of this.texts) {
      const a = 1 - Math.max(0, (t.t - t.life * 0.6) / (t.life * 0.4));
      const pop = t.t < 0.1 ? 1 + (0.1 - t.t) * 4 : 1;
      c.globalAlpha = a;
      drawText(c, t.str, t.x - cam.x, t.y - cam.y, { size: t.size * pop, color: t.color, align: 'center' });
    }
    c.globalAlpha = 1;
  },
};

function drawText(c, str, x, y, o = {}) {
  const { size = 10, color = '#fff', align = 'left', weight = 'bold', shadow = 'rgba(0,0,0,0.85)', baseline = 'alphabetic' } = o;
  c.font = `${weight} ${size}px ${FONT}`;
  c.textAlign = align;
  c.textBaseline = baseline;
  if (shadow) {
    c.fillStyle = shadow;
    c.fillText(str, x + 0.8, y + 0.8);
  }
  c.fillStyle = color;
  c.fillText(str, x, y);
}

// ---------- 输入 ----------
const Input = {
  bindings: {
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    KeyS: 'down', ArrowDown: 'down',
    KeyW: 'jump', ArrowUp: 'jump', KeyK: 'jump', Space: 'jump',
    KeyJ: 'attack', KeyZ: 'attack',
    KeyI: 'shoot', KeyX: 'shoot',
    KeyL: 'dash', KeyC: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash',
    KeyP: 'pause', Escape: 'pause',
    Enter: 'start', NumpadEnter: 'start',
    KeyM: 'mute',
  },
  held: new Set(),
  keysDown: new Set(),
  pressedSet: new Set(),
  releasedSet: new Set(),

  init() {
    window.addEventListener('keydown', e => {
      Sound.unlock();
      this.keysDown.add(e.code);
      const act = this.bindings[e.code];
      if (!act) return;
      e.preventDefault();
      if (!this.held.has(act)) this.pressedSet.add(act);
      this.held.add(act);
    });
    window.addEventListener('keyup', e => {
      const act = this.bindings[e.code];
      if (!act) return;
      e.preventDefault();
      // 同一动作可能绑定多个按键，只有全部松开才算释放
      const stillHeld = Object.entries(this.bindings).some(([code, a]) => a === act && code !== e.code && this.keysDown.has(code));
      this.keysDown.delete(e.code);
      if (!stillHeld) {
        this.held.delete(act);
        this.releasedSet.add(act);
      }
    });
    window.addEventListener('blur', () => {
      this.held.clear();
      this.keysDown.clear();
    });
  },

  isDown(a) { return this.held.has(a); },
  pressed(a) { return this.pressedSet.has(a); },
  released(a) { return this.releasedSet.has(a); },
  // 供触屏虚拟按键调用
  press(a) {
    if (!this.held.has(a)) this.pressedSet.add(a);
    this.held.add(a);
  },
  release(a) {
    if (!this.held.has(a)) return;
    this.held.delete(a);
    this.releasedSet.add(a);
  },
  endStep() {
    this.pressedSet.clear();
    this.releasedSet.clear();
  },
};
