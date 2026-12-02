'use strict';

const ZONE_BG = [tile(14, 3), tile(14, 0), tile(13, 22), tile(14, 45)];
const ZONE_NAMES = ['浅层矿道', '岩层', '深岩层', '晶渊'];
const HEART_PIX = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];

// 表现层：相机、光照遮罩、粒子、HUD。localId 指定本机控制的玩家
class View {
  constructor(sim, localId) {
    this.sim = sim;
    this.localId = localId;
    this.vision = new Vision(sim);
    this.cam = { x: 0, y: 0 };
    this.shake = 0;
    this.particles = [];
    this.texts = [];
    this.toastMsg = null;
    this.bannerMsg = null;
    this.hurtFlash = 0;
    this.time = 0;
    this.mapOpen = false;
    this.bgCache = ZONE_BG.map(s => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = TILE;
      const c = cv.getContext('2d');
      c.drawImage(Images.tiles, s.x, s.y, TILE, TILE, 0, 0, TILE, TILE);
      c.fillStyle = 'rgba(0,0,0,0.62)';
      c.fillRect(0, 0, TILE, TILE);
      return cv;
    });
    this.dark = document.createElement('canvas');
    this.darkCtx = this.dark.getContext('2d');
    this.darkImg = null;
    this.mini = document.createElement('canvas');
    this.mini.width = sim.W;
    this.mini.height = sim.H;
    this.miniCtx = this.mini.getContext('2d');
    this.miniImg = this.miniCtx.createImageData(sim.W, sim.H);
    this.miniT = 0;
    // 缩放档位：每档下方块边长都是整数像素，避免出现接缝；最后一档为能看到整张地图的“全图”
    const fit = Math.min(VIEW_W / (sim.W * TILE), VIEW_H / (sim.H * TILE));
    this.zoomLevels = [1, 0.75, 0.5, 0.375, 0.25].filter(z => z > fit * 1.05).concat([fit]);
    this.zoomIndex = 0;
    this.zoom = 1;
    this.center = { x: 0, y: 0 };
    const p = this.player;
    if (p) this.snapCamera();
  }

  get player() { return this.sim.player(this.localId); }

  get zoomTarget() { return this.zoomLevels[this.zoomIndex]; }

  // step：+1 拉远，-1 拉近；cycle：循环切换
  changeZoom(step, cycle = false) {
    const n = this.zoomLevels.length;
    const next = cycle ? (this.zoomIndex + 1) % n : clamp(this.zoomIndex + step, 0, n - 1);
    if (next === this.zoomIndex) return;
    this.zoomIndex = next;
    const full = next === n - 1;
    this.toast(full ? (TouchControls.isTouch ? '视野：全图（双指捏合调整）' : '视野：全图（Z / - / + / Ctrl+滚轮 调整）') : `视野：${Math.round(this.zoomTarget * 100)}%`, '#c8e0ff');
  }

  snapCamera() {
    this.zoom = this.zoomTarget;
    const t = this.cameraTarget();
    this.center.x = t.x;
    this.center.y = t.y;
    this.syncCam();
  }

  // 镜头以中心点表示，再根据当前缩放推出左上角，缩放时画面围绕玩家平滑变化
  syncCam() {
    this.cam.x = this.center.x - VIEW_W / this.zoom / 2;
    this.cam.y = this.center.y - VIEW_H / this.zoom / 2;
  }

  cameraTarget() {
    const p = this.player;
    const sim = this.sim;
    const spanW = VIEW_W / this.zoom;
    const spanH = VIEW_H / this.zoom;
    const fit = (c, span, world) => (span >= world ? world / 2 : clamp(c, span / 2, world - span / 2));
    return {
      x: fit(p.cx + p.facing * 24, spanW, sim.W * TILE),
      y: fit(p.cy, spanH, sim.H * TILE),
    };
  }

  // ---------- 事件 ----------
  handleEvents(events) {
    const p = this.player;
    for (const e of events) {
      switch (e.t) {
        case 'sound': {
          const d = p ? Math.hypot(e.x - p.cx, e.y - p.cy) / TILE : 0;
          if (d < 16) Sound.play(e.name, 1 - d / 18);
          break;
        }
        case 'burst':
          if (this.onScreen(e.x, e.y, 64)) this.burst(e);
          break;
        case 'text':
          if (this.onScreen(e.x, e.y, 32)) this.texts.push({ ...e, age: 0, life: 0.9 });
          break;
        case 'shake': {
          const d = p ? Math.hypot(e.x - p.cx, e.y - p.cy) / TILE : 0;
          this.shake = Math.max(this.shake, e.amount * clamp(1 - d / 14, 0, 1));
          if (e.x !== undefined) this.vision.addFlash(e.x, e.y, 5, 0.5);
          break;
        }
        case 'flash':
          this.vision.addFlash(e.x, e.y, e.r, e.life);
          break;
        case 'msg':
          if (e.id === this.localId) this.toast(e.text, e.color);
          break;
        case 'banner':
          if (e.id === this.localId) this.banner(e.title, e.sub);
          break;
        case 'hurt':
          if (e.id === this.localId) this.hurtFlash = 0.35;
          break;
        case 'quake':
          this.shake = Math.max(this.shake, 6);
          Sound.play('quake', 0.8, 1);
          if (e.warn) {
            this.banner('矿洞开始坍塌！', '只剩 2 分钟，尽快找到传送门撤离');
            Sound.play('warn');
          }
          for (let i = 0; i < 20; i++) {
            this.particles.push({ x: this.cam.x + Math.random() * VIEW_W / this.zoom, y: this.cam.y - 4, vx: 0, vy: 40 + Math.random() * 60, life: 1.5, max: 1.5, size: 2, color: '#8a7a6a', g: 200 });
          }
          break;
      }
    }
  }

  onScreen(x, y, m) {
    return x > this.cam.x - m && x < this.cam.x + VIEW_W / this.zoom + m && y > this.cam.y - m && y < this.cam.y + VIEW_H / this.zoom + m;
  }

  burst(o) {
    const { x, y, n = 10, colors = ['#fff'], speed = 100, life = 0.5, size = 2, gravity = 400, angle = 0, spread = Math.PI * 2 } = o;
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const s = speed * (0.35 + Math.random() * 0.65);
      const l = life * (0.6 + Math.random() * 0.4);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: l, max: l, size: size * (0.6 + Math.random() * 0.6), color: colors[i % colors.length], g: gravity });
    }
  }

  toast(text, color = '#fff') {
    this.toastMsg = { text, color, t: 0 };
  }

  banner(title, sub = '') {
    this.bannerMsg = { title, sub, t: 0 };
  }

  // ---------- 更新 ----------
  update(dt) {
    this.time += dt;
    this.vision.update(dt);
    if (this.player) {
      const zt = this.zoomTarget;
      this.zoom = Math.abs(zt - this.zoom) < 0.002 ? zt : this.zoom + (zt - this.zoom) * (1 - Math.exp(-dt * 12));
      const t = this.cameraTarget();
      const k = 1 - Math.exp(-dt * 6);
      this.center.x += (t.x - this.center.x) * k;
      this.center.y += (t.y - this.center.y) * k;
      this.syncCam();
    }
    this.shake = Math.max(0, this.shake - dt * 18);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    for (const p of this.particles) {
      p.life -= dt;
      p.vy += p.g * dt;
      p.vx *= 1 - 1.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter(p => p.life > 0);
    if (this.particles.length > 800) this.particles.splice(0, this.particles.length - 800);
    for (const t of this.texts) {
      t.age += dt;
      t.y -= 24 * dt;
    }
    this.texts = this.texts.filter(t => t.age < t.life);
    if (this.toastMsg && (this.toastMsg.t += dt) > 2.4) this.toastMsg = null;
    if (this.bannerMsg && (this.bannerMsg.t += dt) > 3) this.bannerMsg = null;
    this.miniT -= dt;
  }

  // ---------- 世界绘制 ----------
  render(g) {
    const sim = this.sim;
    const z = this.zoom;
    // 镜头位置对齐到屏幕整像素，避免方块边缘闪烁
    const cam = {
      x: Math.round((this.cam.x + (Math.random() - 0.5) * this.shake) * z) / z,
      y: Math.round((this.cam.y + (Math.random() - 0.5) * this.shake) * z) / z,
    };
    this.rcam = cam;
    const spanW = VIEW_W / z;
    const spanH = VIEW_H / z;
    const rect = { x0: cam.x, y0: cam.y, x1: cam.x + spanW, y1: cam.y + spanH };
    this.vision.compute(rect, this.time);
    const V = this.vision;
    const visible = (x, y) => V.levelAt(x, y) > 0.12;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    g.setTransform(z, 0, 0, z, 0, 0);
    const tx0 = Math.max(0, Math.floor(cam.x / TILE));
    const tx1 = Math.min(sim.W - 1, Math.floor((cam.x + spanW) / TILE));
    const ty0 = Math.max(0, Math.floor(cam.y / TILE));
    const ty1 = Math.min(sim.H - 1, Math.floor((cam.y + spanH) / TILE));
    this.drawTiles(g, cam, tx0, tx1, ty0, ty1);
    this.drawCracks(g, cam);

    for (const t of sim.torches) {
      if (!V.seen[t.y * sim.W + t.x]) continue;
      const f = SPR.torch[Math.floor(this.time * 8 + t.x) % SPR.torch.length];
      g.globalAlpha = Math.min(1, t.life / 20) * 0.8 + 0.2;
      drawTile(g, f, t.x * TILE - cam.x, t.y * TILE - cam.y);
      g.globalAlpha = 1;
    }
    for (const p of sim.portals) if (V.seen[p.ty * sim.W + p.tx]) this.drawPortal(g, cam, p);
    for (const c of sim.chests) {
      if (!V.seen[c.ty * sim.W + c.tx]) continue;
      drawTile(g, c.opened ? SPR.chestOpen : SPR.chest, c.tx * TILE - cam.x, c.ty * TILE - cam.y);
    }
    for (const it of sim.items) if (visible(it.x + 7, it.y + 7)) this.drawItem(g, cam, it);
    for (const b of sim.bombs) this.drawBomb(g, cam, b);
    for (const m of sim.monsters) if (visible(m.cx, m.cy)) this.drawMonster(g, cam, m);
    for (const pr of sim.projectiles) if (visible(pr.x, pr.y) || pr.kind === 'fire') this.drawProjectile(g, cam, pr);
    for (const p of sim.players) if (!p.extracted && (p.id === this.localId || visible(p.cx, p.cy))) this.drawPlayer(g, cam, p);
    for (const p of this.particles) {
      g.globalAlpha = clamp(p.life / p.max, 0, 1);
      g.fillStyle = p.color;
      const s = Math.max(1, Math.round(p.size));
      g.fillRect(Math.round(p.x - cam.x - s / 2), Math.round(p.y - cam.y - s / 2), s, s);
    }
    g.globalAlpha = 1;
    this.drawDarkness(g, cam, tx0, tx1, ty0, ty1);
    this.drawGlows(g, cam, rect);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  drawTiles(g, cam, tx0, tx1, ty0, ty1) {
    const sim = this.sim;
    const V = this.vision;
    const W = sim.W;
    // 缩放动画的中间帧里方块边长不是整像素，稍微放大一点覆盖缝隙
    const ov = this.zoom === this.zoomTarget ? 0 : 0.6 / this.zoom;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const i = ty * W + tx;
        if (!V.seen[i]) continue;
        const t = sim.tiles[i];
        const sx = tx * TILE - cam.x;
        const sy = ty * TILE - cam.y;
        if (t === B.AIR || t === B.LAVA) {
          g.drawImage(this.bgCache[sim.zone[i]], sx, sy, TILE + ov, TILE + ov);
          if (t === B.LAVA) this.drawLava(g, tx, ty, sx, sy);
          continue;
        }
        const def = BLOCKS[t];
        drawTile(g, def.spr, sx, sy, TILE + ov);
        if (def.ore) {
          const glint = 0.75 + 0.25 * Math.sin(this.time * 3 + tx * 1.7 + ty);
          g.globalAlpha = glint;
          g.drawImage(Images.tiles, def.ore.x, def.ore.y, TILE, TILE, sx + 7, sy + 7, 18, 18);
          g.globalAlpha = 1;
        }
        if (!sim.solidAt(tx, ty - 1)) {
          g.fillStyle = 'rgba(255,255,255,0.14)';
          g.fillRect(sx, sy, TILE, 2);
        }
        if (!sim.solidAt(tx, ty + 1)) {
          g.fillStyle = 'rgba(0,0,0,0.4)';
          g.fillRect(sx, sy + TILE - 3, TILE, 3);
        }
        if (!sim.solidAt(tx - 1, ty)) {
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.fillRect(sx, sy, 2, TILE);
        }
        if (!sim.solidAt(tx + 1, ty)) {
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.fillRect(sx + TILE - 2, sy, 2, TILE);
        }
      }
    }
  }

  drawLava(g, tx, ty, sx, sy) {
    const s = BLOCKS[B.LAVA].spr;
    const off = Math.floor((this.time * 8 + tx * 7) % TILE);
    g.drawImage(Images.tiles, s.x + off, s.y, TILE - off, TILE, sx, sy, TILE - off, TILE);
    if (off) g.drawImage(Images.tiles, s.x, s.y, off, TILE, sx + TILE - off, sy, off, TILE);
    if (this.sim.at(tx, ty - 1) !== B.LAVA) {
      g.fillStyle = '#ffd36a';
      for (let i = 0; i < TILE; i += 4) g.fillRect(sx + i, sy, 4, 2 + Math.round(Math.sin(this.time * 4 + (tx * TILE + i) * 0.3) * 1.5));
    }
  }

  drawCracks(g, cam) {
    for (const p of this.sim.players) {
      if (!p.dig) continue;
      const x = p.dig.tx * TILE - cam.x;
      const y = p.dig.ty * TILE - cam.y;
      const k = clamp(p.dig.p, 0, 1);
      g.strokeStyle = 'rgba(0,0,0,0.75)';
      g.lineWidth = 1.5;
      g.beginPath();
      const lines = Math.ceil(k * 6);
      for (let i = 0; i < lines; i++) {
        const a = i * 2.39996;
        const len = 6 + k * 10;
        g.moveTo(x + 16, y + 16);
        g.lineTo(x + 16 + Math.cos(a) * len, y + 16 + Math.sin(a) * len);
        g.lineTo(x + 16 + Math.cos(a + 0.4) * len * 1.3, y + 16 + Math.sin(a + 0.4) * len * 1.3);
      }
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.6)';
      g.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
    }
  }

  drawPortal(g, cam, p) {
    const cx = p.tx * TILE + 16 - cam.x;
    const cy = p.ty * TILE - cam.y;
    const s = 40 * (1 + Math.sin(this.time * 3) * 0.04);
    g.save();
    g.translate(cx, cy);
    g.scale(1, 1.4);
    g.drawImage(Images.tiles, SPR.portal[0].x, SPR.portal[0].y, TILE, TILE, -s / 2, -s / 2, s, s);
    g.globalAlpha = 0.5 + 0.3 * Math.sin(this.time * 4);
    g.drawImage(Images.tiles, SPR.portal[1].x, SPR.portal[1].y, TILE, TILE, -s / 2, -s / 2, s, s);
    g.restore();
    g.globalAlpha = 1;
    drawText(g, p.start ? '入口' : '出口', cx, cy - 34, { size: 8, align: 'center', color: '#a0d0ff' });
  }

  drawItem(g, cam, it) {
    const def = ITEMS[it.id];
    const bob = it.onGround ? Math.sin(this.time * 3 + it.x) * 2 : 0;
    const x = Math.round(it.x + 7 - cam.x);
    const y = Math.round(it.y + 7 - cam.y + bob);
    if (def.kind === 'treasure' || def.kind === 'equip') {
      g.globalAlpha = 0.3 + 0.15 * Math.sin(this.time * 4 + it.x);
      g.fillStyle = def.kind === 'equip' ? '#80c0ff' : '#ffe070';
      g.beginPath();
      g.arc(x, y, 11, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    const icon = def.tint ? tintedTile(def.icon, def.tint, 0.45) : null;
    if (icon) g.drawImage(icon, x - 11, y - 11, 22, 22);
    else g.drawImage(Images.tiles, def.icon.x, def.icon.y, TILE, TILE, x - 11, y - 11, 22, 22);
    if (it.n > 1) drawText(g, `${it.n}`, x + 9, y + 10, { size: 7, align: 'right' });
  }

  drawBomb(g, cam, b) {
    const x = b.x + 6 - cam.x;
    const y = b.y + 6 - cam.y;
    g.fillStyle = '#222';
    g.beginPath();
    g.arc(x, y, 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#555';
    g.fillRect(x - 3, y - 4, 2, 2);
    if (Math.floor(b.fuse * (b.fuse < 0.8 ? 12 : 5)) % 2 === 0) {
      g.fillStyle = '#ffd040';
      g.fillRect(x + 2, y - 9, 3, 3);
    }
  }

  drawMonster(g, cam, m) {
    const c = m.cfg;
    const size = TILE * (c.heavy ? 1.15 : 1);
    let sy = m.y + m.h - cam.y;
    let kx = 1;
    let ky = 1;
    if (c.ai === 'hopper') {
      if (m.onGround && m.cool < 0.25) { kx = 1.18; ky = 0.8; } else if (!m.onGround) { kx = 0.88; ky = 1.14; }
    } else if (c.flying) {
      sy += Math.sin(m.t * 6) * 2;
    } else if (Math.abs(m.vx) > 5 && m.onGround) {
      sy -= Math.abs(Math.sin(m.t * 12)) * 2;
    }
    const flip = m.facing !== c.face;
    g.save();
    g.translate(Math.round(m.cx - cam.x), Math.round(sy));
    g.scale(flip ? -kx : kx, ky);
    if (c.phase) g.globalAlpha = 0.65 + 0.2 * Math.sin(m.t * 3);
    const pad = c.flying ? (size - m.h) / 2 : 2;
    if (m.flash > 0) g.drawImage(tintedTile(c.spr, '#ffffff'), 0, 0, TILE, TILE, -size / 2, -size + pad, size, size);
    else g.drawImage(Images.tiles, c.spr.x, c.spr.y, TILE, TILE, -size / 2, -size + pad, size, size);
    g.restore();
    if (m.dormant) drawText(g, 'z', m.cx - cam.x + 8, m.y - cam.y - 2 + Math.sin(m.t * 2) * 2, { size: 9, color: '#aac' });
    if (m.hp < m.maxHp) {
      const bw = 20;
      const bx = Math.round(m.cx - cam.x - bw / 2);
      const by = Math.round(m.y - cam.y - 6);
      g.fillStyle = 'rgba(0,0,0,0.7)';
      g.fillRect(bx - 1, by - 1, bw + 2, 4);
      g.fillStyle = '#e03030';
      g.fillRect(bx, by, Math.ceil(bw * m.hp / m.maxHp), 2);
    }
  }

  drawProjectile(g, cam, pr) {
    const x = Math.round(pr.x - cam.x);
    const y = Math.round(pr.y - cam.y);
    g.save();
    g.translate(x, y);
    if (pr.kind === 'arrow') {
      g.rotate(Math.atan2(pr.vy, pr.vx));
      g.drawImage(Images.tiles, SPR.arrow.x, SPR.arrow.y, TILE, TILE, -20, -15, TILE, TILE);
    } else {
      g.rotate(Math.atan2(pr.vy, pr.vx) - Math.PI * 0.75);
      g.drawImage(Images.tiles, SPR.fireball.x, SPR.fireball.y, TILE, TILE, -10, -12, 22, 22);
    }
    g.restore();
  }

  drawPlayer(g, cam, p) {
    if (p.invuln > 0 && !p.dead && Math.floor(p.invuln * 20) % 2 === 0) return;
    const f = HERO_ANIMS[p.anim].frames[p.frameIndex];
    g.save();
    g.translate(Math.round(p.cx - cam.x), Math.round(p.y + p.h - cam.y));
    if (p.facing < 0) g.scale(-1, 1);
    g.drawImage(Images.hero, f.x, f.y, HERO_FW, HERO_FH, -24, -37, HERO_FW, HERO_FH);
    g.restore();
    if (this.sim.players.length > 1) drawText(g, p.name, p.cx - cam.x, p.y - cam.y - 12, { size: 8, align: 'center', color: p.id === this.localId ? '#ffe070' : '#9cf' });
    if (p.channel > 0) {
      const k = p.channel / EXTRACT_TIME;
      g.strokeStyle = '#80c0ff';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(p.cx - cam.x, p.cy - cam.y, 20, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
      g.stroke();
    }
  }

  // 平滑光照：每格一个像素的小画布，开启插值放大到屏幕
  drawDarkness(g, cam, tx0, tx1, ty0, ty1) {
    const sim = this.sim;
    const V = this.vision;
    const bx = tx0 - 1;
    const by = ty0 - 1;
    const cols = tx1 - tx0 + 3;
    const rows = ty1 - ty0 + 3;
    if (this.dark.width !== cols || this.dark.height !== rows) {
      this.dark.width = cols;
      this.dark.height = rows;
      this.darkImg = this.darkCtx.createImageData(cols, rows);
    }
    const d = this.darkImg.data;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const tx = bx + c;
        const ty = by + r;
        let a = 255;
        if (tx >= 0 && ty >= 0 && tx < sim.W && ty < sim.H) {
          const i = ty * sim.W + tx;
          if (V.seen[i]) a = Math.round(clamp(0.84 - V.level[i] * 1.1, 0, 0.84) * 255);
        }
        const k = (r * cols + c) * 4;
        d[k] = 4;
        d[k + 1] = 3;
        d[k + 2] = 8;
        d[k + 3] = a;
      }
    }
    this.darkCtx.putImageData(this.darkImg, 0, 0);
    g.save();
    g.imageSmoothingEnabled = true;
    g.drawImage(this.dark, bx * TILE - cam.x, by * TILE - cam.y, cols * TILE, rows * TILE);
    g.restore();
  }

  drawGlows(g, cam, rect) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const spanW = rect.x1 - rect.x0;
    const spanH = rect.y1 - rect.y0;
    for (const l of this.vision.lights) {
      if (!l.glow) continue;
      const x = l.x - cam.x;
      const y = l.y - cam.y;
      const r = l.r * TILE * 0.75;
      if (x < -r || y < -r || x > spanW + r || y > spanH + r) continue;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, l.glow);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.restore();
  }

  // ---------- HUD（在屏幕坐标中绘制，文字更清晰） ----------
  // 世界坐标 → 屏幕坐标
  sx(x) { return (x - (this.rcam || this.cam).x) * this.zoom; }
  sy(y) { return (y - (this.rcam || this.cam).y) * this.zoom; }

  renderUI(c) {
    const p = this.player;
    const sim = this.sim;
    const z = this.zoom;
    if (z > 0.45) {
      for (const t of this.texts) {
        c.globalAlpha = 1 - Math.max(0, (t.age - t.life * 0.6) / (t.life * 0.4));
        drawText(c, t.str, this.sx(t.x), this.sy(t.y), { size: t.size * Math.max(0.8, z), align: 'center', color: t.color });
      }
      c.globalAlpha = 1;
    }
    if (this.hurtFlash > 0) {
      const gr = c.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.3, VIEW_W / 2, VIEW_H / 2, VIEW_W * 0.6);
      gr.addColorStop(0, 'rgba(255,0,0,0)');
      gr.addColorStop(1, `rgba(200,0,0,${this.hurtFlash})`);
      c.fillStyle = gr;
      c.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    if (!p) return;
    if (z < 0.6) this.drawZoomMarkers(c, p);
    this.drawExitMarkers(c, p);
    this.drawStatus(c, p);
    this.drawTopRight(c, p);
    this.drawHotbar(c, p);
    this.drawPrompts(c, p);
    this.drawMessages(c);
    if (this.mapOpen) this.drawBigMap(c, p);
  }

  // 缩小视野时，玩家与传送门太小，额外画出标记（传送门位置本来就显示在小地图上，不会泄露地形）
  drawZoomMarkers(c, p) {
    const sim = this.sim;
    for (const pt of sim.portals) {
      const x = this.sx(pt.tx * TILE + 16);
      const y = this.sy(pt.ty * TILE);
      c.strokeStyle = pt.start ? '#80c0ff' : '#40ffff';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(x, y, 6, 0, Math.PI * 2);
      c.stroke();
      drawText(c, pt.start ? '入口' : '出口', x, y - 9, { size: 8, align: 'center', color: '#a0e0ff' });
    }
    if (p.active) {
      const x = this.sx(p.cx);
      const y = this.sy(p.y) - 4;
      const bob = Math.sin(this.time * 6) * 2;
      c.fillStyle = '#ffe070';
      c.beginPath();
      c.moveTo(x, y + bob);
      c.lineTo(x - 5, y - 7 + bob);
      c.lineTo(x + 5, y - 7 + bob);
      c.closePath();
      c.fill();
      c.strokeStyle = '#000';
      c.lineWidth = 1;
      c.stroke();
    }
  }

  drawBar(c, x, y, w, v, max, color, label) {
    c.fillStyle = 'rgba(0,0,0,0.6)';
    c.fillRect(x - 1, y - 1, w + 2, 7);
    c.fillStyle = '#2a2a36';
    c.fillRect(x, y, w, 5);
    c.fillStyle = color;
    c.fillRect(x, y, Math.max(0, Math.round(w * v / max)), 5);
    drawText(c, label, x - 4, y + 5, { size: 7, align: 'right', color: '#ccc', weight: 'normal' });
  }

  drawStatus(c, p) {
    c.fillStyle = 'rgba(0,0,0,0.5)';
    fillRoundRect(c, 4, 4, 140, 56, 5);
    const hearts = Math.ceil(p.maxHp / 2);
    for (let i = 0; i < hearts; i++) {
      const v = p.hp - i * 2;
      const fill = v >= 2 ? 2 : v === 1 ? 1 : 0;
      const hx = 10 + i * 17;
      for (let r = 0; r < HEART_PIX.length; r++) {
        for (let col = 0; col < 7; col++) {
          if (HEART_PIX[r][col] !== 'X') continue;
          const full = fill === 2 || (fill === 1 && col < 4);
          c.fillStyle = full ? (r === 1 && col === 1 ? '#ffb0b0' : '#e8283c') : '#3a1a20';
          c.fillRect(hx + col * 2, 9 + r * 2, 2, 2);
        }
      }
    }
    const lowHunger = p.hunger < 20 && Math.floor(this.time * 3) % 2 === 0;
    const lowOil = p.oil < 15 && Math.floor(this.time * 3) % 2 === 0;
    this.drawBar(c, 36, 26, 100, p.stamina, 100, p.stamina < 10 ? '#a06030' : '#60d060', '体力');
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.fillRect(36 + Math.round(100 * p.staminaMax / 100), 25, 1, 7);
    this.drawBar(c, 36, 37, 100, p.hunger, 100, lowHunger ? '#ff4020' : '#e09040', '饱食');
    this.drawBar(c, 36, 48, 100, p.oil, 100, lowOil ? '#ff4020' : '#ffd860', '灯油');
  }

  drawTopRight(c, p) {
    const sim = this.sim;
    const left = sim.timeLeft;
    const m = Math.floor(left / 60);
    const s = Math.floor(left % 60);
    const urgent = left <= QUAKE_TIME;
    const x = VIEW_W - 4;
    c.fillStyle = 'rgba(0,0,0,0.5)';
    fillRoundRect(c, VIEW_W - 106, 4, 102, 112, 5);
    drawText(c, `${m}:${String(s).padStart(2, '0')}`, x - 6, 22, { size: 15, align: 'right', color: urgent && Math.floor(this.time * 2) % 2 === 0 ? '#ff4040' : urgent ? '#ffa0a0' : '#fff' });
    drawText(c, '剩余时间', VIEW_W - 100, 20, { size: 7, color: '#999', weight: 'normal' });
    drawTile(c, SPR.coin, VIEW_W - 102, 24, 16);
    drawText(c, `${p.treasureValue()}`, x - 6, 37, { size: 11, align: 'right', color: '#ffe070' });
    // 小地图
    if (this.miniT <= 0) this.refreshMinimap();
    const mw = 94;
    const mh = Math.round(mw * sim.H / sim.W);
    const mx = VIEW_W - 100;
    const my = 44;
    c.imageSmoothingEnabled = false;
    c.drawImage(this.mini, mx, my, mw, mh);
    c.strokeStyle = '#555';
    c.strokeRect(mx - 0.5, my - 0.5, mw + 1, mh + 1);
    const k = mw / sim.W;
    for (const pt of sim.portals) {
      c.fillStyle = pt.start ? '#80c0ff' : '#40ffff';
      c.fillRect(mx + pt.tx * k - 1.5, my + pt.ty * k - 1.5, 3, 3);
    }
    if (Math.floor(this.time * 3) % 3 !== 0) {
      c.fillStyle = '#ffffff';
      c.fillRect(mx + (p.cx / TILE) * k - 1.5, my + (p.cy / TILE) * k - 1.5, 3, 3);
    }
    const zone = sim.zoneAt(Math.floor(p.cx / TILE), Math.floor(p.cy / TILE));
    drawText(c, ZONE_NAMES[zone], VIEW_W - 100, my + mh + 9, { size: 7, color: ['#c8b898', '#b0b0b0', '#a0a0c0', '#80e0ff'][zone], weight: 'normal' });
    drawText(c, `${TouchControls.isTouch ? '' : 'Z '}视野 ${this.zoomIndex === this.zoomLevels.length - 1 ? '全图' : Math.round(this.zoomTarget * 100) + '%'}`, x - 6, my + mh + 9, { size: 7, align: 'right', color: '#777', weight: 'normal' });
  }

  refreshMinimap() {
    this.miniT = 0.25;
    const sim = this.sim;
    const d = this.miniImg.data;
    const seen = this.vision.seen;
    const torchSet = new Set(sim.torches.map(t => t.y * sim.W + t.x));
    for (let i = 0; i < sim.W * sim.H; i++) {
      let r = 0;
      let gg = 0;
      let b = 0;
      if (seen[i]) {
        const t = sim.tiles[i];
        if (torchSet.has(i)) [r, gg, b] = [255, 200, 80];
        else if (t === B.AIR) [r, gg, b] = [58, 52, 48];
        else if (t === B.LAVA) [r, gg, b] = [255, 90, 20];
        else if (t === B.GOLD) [r, gg, b] = [200, 160, 40];
        else if (t === B.GEM) [r, gg, b] = [60, 200, 200];
        else if (t === B.BRICK) [r, gg, b] = [170, 100, 50];
        else if (t === B.VAULT) [r, gg, b] = [150, 150, 150];
        else if (t === B.BEDROCK) [r, gg, b] = [20, 20, 26];
        else [r, gg, b] = [110, 96, 84];
      }
      d[i * 4] = r;
      d[i * 4 + 1] = gg;
      d[i * 4 + 2] = b;
      d[i * 4 + 3] = 255;
    }
    for (const ch of sim.chests) {
      const i = ch.ty * sim.W + ch.tx;
      if (seen[i] && !ch.opened) d.set([255, 230, 80, 255], i * 4);
    }
    this.miniCtx.putImageData(this.miniImg, 0, 0);
  }

  drawBigMap(c, p) {
    const sim = this.sim;
    if (this.miniT <= 0) this.refreshMinimap();
    c.fillStyle = 'rgba(0,0,0,0.8)';
    c.fillRect(0, 0, VIEW_W, VIEW_H);
    const k = Math.min((VIEW_W - 40) / sim.W, (VIEW_H - 50) / sim.H);
    const w = sim.W * k;
    const h = sim.H * k;
    const x = (VIEW_W - w) / 2;
    const y = 30;
    c.imageSmoothingEnabled = false;
    c.drawImage(this.mini, x, y, w, h);
    c.strokeStyle = '#777';
    c.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    for (const pt of sim.portals) {
      c.fillStyle = pt.start ? '#80c0ff' : '#40ffff';
      c.beginPath();
      c.arc(x + (pt.tx + 0.5) * k, y + pt.ty * k, 4, 0, Math.PI * 2);
      c.fill();
      drawText(c, pt.start ? '入口' : '出口', x + (pt.tx + 0.5) * k, y + pt.ty * k - 7, { size: 8, align: 'center', color: '#a0e0ff' });
    }
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(x + (p.cx / TILE) * k, y + (p.cy / TILE) * k, 3, 0, Math.PI * 2);
    c.fill();
    drawText(c, TouchControls.isTouch ? '地图（点「地图」关闭）' : '地图（Tab 关闭）', VIEW_W / 2, 20, { size: 11, align: 'center', color: '#ffd980' });
    drawText(c, '白点：你　蓝点：传送门　黄点：未打开的宝箱　橙点：火把', VIEW_W / 2, VIEW_H - 8, { size: 8, align: 'center', color: '#aaa', weight: 'normal' });
  }

  drawExitMarkers(c, p) {
    for (const pt of this.sim.portals) {
      const px = pt.tx * TILE + 16;
      const py = pt.ty * TILE;
      const sx = this.sx(px);
      const sy = this.sy(py);
      if (sx > 20 && sx < VIEW_W - 20 && sy > 20 && sy < VIEW_H - 20) continue;
      const a = Math.atan2(py - p.cy, px - p.cx);
      const ex = VIEW_W / 2 + Math.cos(a) * (VIEW_W / 2 - 28);
      const ey = VIEW_H / 2 + Math.sin(a) * (VIEW_H / 2 - 28);
      const ix = clamp(ex, 70, VIEW_W - 118);
      const iy = clamp(ey, 70, VIEW_H - 52);
      c.save();
      c.translate(ix, iy);
      c.rotate(a);
      c.fillStyle = pt.start ? 'rgba(128,192,255,0.75)' : 'rgba(64,255,255,0.8)';
      c.beginPath();
      c.moveTo(9, 0);
      c.lineTo(-5, -6);
      c.lineTo(-5, 6);
      c.closePath();
      c.fill();
      c.restore();
      const dist = Math.round(Math.hypot(px - p.cx, py - p.cy) / TILE);
      drawText(c, `${pt.start ? '入口' : '出口'} ${dist}m`, ix, iy + 16, { size: 7, align: 'center', color: '#a0e0ff' });
    }
  }

  hotbarSlotAt(x, y) {
    const s = 28;
    const gap = 2;
    const w = SLOTS * s + (SLOTS - 1) * gap;
    const x0 = (VIEW_W - w) / 2;
    const y0 = VIEW_H - s - 6;
    if (y < y0 - 2 || y > y0 + s + 4 || x < x0 || x > x0 + w) return -1;
    return clamp(Math.floor((x - x0) / (s + gap)), 0, SLOTS - 1);
  }

  drawHotbar(c, p) {
    const n = SLOTS;
    const s = 28;
    const gap = 2;
    const w = n * s + (n - 1) * gap;
    const x0 = (VIEW_W - w) / 2;
    const y0 = VIEW_H - s - 6;
    // 装备
    c.fillStyle = 'rgba(0,0,0,0.5)';
    fillRoundRect(c, x0 - 66, y0, 62, s, 4);
    drawTile(c, p.weapon.icon, x0 - 64, y0 + 2, 24);
    const pickIcon = p.pick.tint ? tintedTile(p.pick.icon, p.pick.tint, 0.45) : null;
    if (pickIcon) c.drawImage(pickIcon, x0 - 36, y0 + 2, 24, 24);
    else drawTile(c, p.pick.icon, x0 - 36, y0 + 2, 24);
    const extras = ['bow', 'charm', 'boots', 'shield'].filter(k => p[k]);
    extras.forEach((k, i) => drawTile(c, ITEMS[k].icon, x0 - 66 + i * 15, y0 - 15, 14));
    for (let i = 0; i < n; i++) {
      const x = x0 + i * (s + gap);
      const sel = i === p.slot;
      c.fillStyle = sel ? 'rgba(90,70,20,0.85)' : 'rgba(0,0,0,0.55)';
      fillRoundRect(c, x, y0, s, s, 4);
      c.strokeStyle = sel ? '#ffd060' : '#555';
      c.lineWidth = sel ? 1.5 : 1;
      c.strokeRect(x + 0.5, y0 + 0.5, s - 1, s - 1);
      const it = p.inv[i];
      if (it) {
        drawTile(c, ITEMS[it.id].icon, x + 3, y0 + 2, 22);
        if (it.n > 1) drawText(c, `${it.n}`, x + s - 2, y0 + s - 3, { size: 8, align: 'right' });
      }
      drawText(c, `${i + 1}`, x + 2, y0 + 8, { size: 6, color: '#888', weight: 'normal' });
    }
    const cur = p.inv[p.slot];
    if (cur) {
      const def = ITEMS[cur.id];
      const hint = TouchControls.isTouch
        ? (def.kind === 'block' ? '按「放」或「垫」放置' : '再点一下使用')
        : (def.kind === 'block' ? 'U 放置' : def.kind === 'ammo' ? 'I 射击' : 'I 使用');
      const label = def.kind === 'treasure' ? `${def.name}　价值 ${def.value}` : `${def.name}　${hint}`;
      drawText(c, label, VIEW_W / 2, y0 - 5, { size: 9, align: 'center', color: def.kind === 'treasure' ? '#ffe070' : '#ddd' });
    }
  }

  drawPrompts(c, p) {
    const sim = this.sim;
    const portal = sim.portals.find(pt => overlap(p, sim.portalBox(pt)));
    if (portal && p.active) {
      drawText(c, p.channel > 0 ? `撤离中… ${Math.ceil(EXTRACT_TIME - p.channel)}` : `${TouchControls.isTouch ? '摇杆上推不放' : '按住 W'} 撤离（带走价值 ${p.treasureValue()} 的宝藏）`, this.sx(p.cx), this.sy(p.y) - 18, { size: 9, align: 'center', color: '#a0e0ff' });
    }
    if (p.oil <= 0 && !this.oilWarned) this.toast('灯油耗尽了，视野变得很小', '#ffd860');
    this.oilWarned = p.oil <= 0;
    if (p.hunger <= 0 && !this.hungerWarned) this.toast('饿坏了：体力上限降低，生命会慢慢流失', '#ffa060');
    this.hungerWarned = p.hunger <= 0;
  }

  drawMessages(c) {
    if (this.bannerMsg) {
      const b = this.bannerMsg;
      c.globalAlpha = Math.max(0, Math.min(1, b.t * 4, (3 - b.t) * 2));
      const gr = c.createLinearGradient(0, 0, VIEW_W, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.5, 'rgba(0,0,0,0.7)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr;
      c.fillRect(0, 96, VIEW_W, 46);
      drawText(c, b.title, VIEW_W / 2, 120, { size: 17, align: 'center', color: '#ffd980' });
      if (b.sub) drawText(c, b.sub, VIEW_W / 2, 136, { size: 9, align: 'center', color: '#ddd' });
      c.globalAlpha = 1;
    }
    if (this.toastMsg) {
      const m = this.toastMsg;
      c.globalAlpha = Math.max(0, Math.min(1, m.t * 6, (2.4 - m.t) * 3));
      c.font = `bold 10px ${FONT}`;
      const w = c.measureText(m.text).width + 20;
      c.fillStyle = 'rgba(0,0,0,0.7)';
      fillRoundRect(c, VIEW_W / 2 - w / 2, VIEW_H - 78, w, 18, 5);
      drawText(c, m.text, VIEW_W / 2, VIEW_H - 65, { size: 10, align: 'center', color: m.color });
      c.globalAlpha = 1;
    }
  }
}
