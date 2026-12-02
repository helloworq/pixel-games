'use strict';

const HEART_PIX = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];
const LEVEL_COLORS = ['#9a9a9a', '#58b4ff', '#ffd040'];

function drawHeartIcon(c, x, y, px = 2) {
  for (let r = 0; r < HEART_PIX.length; r++) {
    for (let col = 0; col < HEART_PIX[r].length; col++) {
      if (HEART_PIX[r][col] !== 'X') continue;
      c.fillStyle = r === 1 && col === 1 ? '#ffb0b0' : '#e8283c';
      c.fillRect(x + col * px, y + r * px, px, px);
    }
  }
}

class BattleUI {
  constructor(battle, hooks) {
    this.b = battle;
    this.hooks = hooks;
    this.buttons = [];
    this.mouse = { x: -1, y: -1 };
    this.hoverCell = null;
    this.tooltip = null;
    this.shift = false;
  }

  // ---------- 输入 ----------
  buttonAt(x, y) {
    for (let i = this.buttons.length - 1; i >= 0; i--) {
      const bt = this.buttons[i];
      if (x >= bt.x && y >= bt.y && x < bt.x + bt.w && y < bt.y + bt.h) return bt;
    }
    return null;
  }

  onMouseMove(x, y) {
    this.mouse = { x, y };
    const bx = x - BOARD_X;
    const by = y - BOARD_Y;
    this.hoverCell = bx >= 0 && by >= 0 && bx < MAP_W * TILE && by < MAP_H * TILE ? { x: Math.floor(bx / TILE), y: Math.floor(by / TILE) } : null;
  }

  onMouseDown(x, y, button, shift, touch = false) {
    const b = this.b;
    this.onMouseMove(x, y);
    if (button === 2) {
      b.build = null;
      b.selected = null;
      return;
    }
    const bt = this.buttonAt(x, y);
    if (bt) {
      if (bt.enabled === false) {
        Sound.play('error');
        return;
      }
      Sound.play('click');
      bt.onClick();
      return;
    }
    if (b.state !== 'playing') return;
    const c = this.hoverCell;
    if (!c) return;
    if (b.build) {
      // 触屏没有悬停预览：第一次点击显示射程预览，再点同一格才建造（石墙便宜，直接建造）
      if (touch && b.build !== 'wall') {
        const p = this.pending;
        if (!p || p.x !== c.x || p.y !== c.y || p.type !== b.build) {
          this.pending = { x: c.x, y: c.y, type: b.build };
          const why = b.canBuild(b.build, c.x, c.y);
          b.toast(why || '再点一次确认建造', why ? '#ff8080' : '#c8e0ff');
          return;
        }
      }
      this.pending = null;
      const ok = b.placeTower(b.build, c.x, c.y);
      if (ok && !shift && b.build !== 'wall') b.build = null;
      return;
    }
    this.pending = null;
    const t = b.grid[cid(c.x, c.y)];
    b.selected = t || null;
  }

  onKey(code, shift) {
    const b = this.b;
    if (code === 'Escape') {
      if (b.build || b.selected) {
        b.build = null;
        b.selected = null;
      } else {
        this.hooks.onMenu();
      }
      return;
    }
    if (b.state !== 'playing') return;
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (m) {
      if (b.selected && b.needsBranch(b.selected)) {
        b.upgradeTower(b.selected, Number(m[1]) - 1);
        return;
      }
      const k = b.available[Number(m[1]) - 1];
      if (k) this.selectBuild(k);
      return;
    }
    switch (code) {
      case 'Space': this.callWave(); break;
      case 'KeyF': this.cycleSpeed(); break;
      case 'KeyP': b.paused = !b.paused; break;
      case 'KeyQ': b.useSkill('frost'); break;
      case 'KeyW': b.useSkill('bolt'); break;
      case 'KeyU':
        if (b.selected && b.needsBranch(b.selected)) b.toast('请按 1 / 2 选择进化分支', '#ffd980');
        else if (b.selected) b.upgradeTower(b.selected);
        break;
      case 'KeyT': if (b.selected) this.cycleTarget(b.selected); break;
      case 'Delete':
      case 'Backspace':
      case 'KeyX':
        if (b.selected) b.sellTower(b.selected);
        break;
      case 'KeyM':
        this.hooks.toast(Sound.toggleMute() ? '已静音' : '声音已开启');
        break;
    }
  }

  selectBuild(k) {
    const b = this.b;
    b.selected = null;
    if (b.build === k) {
      b.build = null;
      return;
    }
    if (b.gold < b.towerCost(k)) {
      b.toast('金币不足', '#ff8080');
      Sound.play('error');
      return;
    }
    b.build = k;
  }

  callWave() {
    const b = this.b;
    if (b.waveIndex >= b.totalWaves) return;
    if (b.waveIndex > 0 && !b.spawningDone) {
      b.toast('当前波次还在出怪', '#ccc');
      return;
    }
    b.startNextWave();
  }

  cycleSpeed() {
    const b = this.b;
    b.speed = b.speed >= 3 ? 1 : b.speed + 1;
  }

  cycleTarget(t) {
    const i = TARGET_MODES.findIndex(m => m.key === t.target);
    t.target = TARGET_MODES[(i + 1) % TARGET_MODES.length].key;
  }

  addButton(x, y, w, h, onClick, o = {}) {
    const bt = { x, y, w, h, onClick, ...o };
    this.buttons.push(bt);
    const hov = this.mouse.x >= x && this.mouse.y >= y && this.mouse.x < x + w && this.mouse.y < y + h;
    bt.hover = hov;
    return bt;
  }

  drawButton(c, bt, label, o = {}) {
    const { color = '#3a3a52', active = false, size = 10, textColor = '#fff' } = o;
    const enabled = bt.enabled !== false;
    c.fillStyle = !enabled ? '#2a2a33' : active ? '#6a5a20' : bt.hover ? '#4e4e70' : color;
    fillRoundRect(c, bt.x, bt.y, bt.w, bt.h, 4);
    c.strokeStyle = active ? '#ffd060' : bt.hover && enabled ? '#9a9ac0' : '#55556a';
    c.lineWidth = 1;
    strokeRoundRect(c, bt.x + 0.5, bt.y + 0.5, bt.w - 1, bt.h - 1, 4);
    if (label) drawText(c, label, bt.x + bt.w / 2, bt.y + bt.h / 2 + 1, { size, align: 'center', baseline: 'middle', color: enabled ? textColor : '#777' });
  }

  // ---------- 绘制 ----------
  render(c) {
    const b = this.b;
    this.buttons = [];
    this.tooltip = null;
    const time = b.time;
    const sx = b.shake ? frand(-b.shake, b.shake) * 0.5 : 0;
    const sy = b.shake ? frand(-b.shake, b.shake) * 0.5 : 0;

    c.save();
    c.translate(BOARD_X + sx, BOARD_Y + sy);
    c.beginPath();
    c.rect(0, 0, MAP_W * TILE, MAP_H * TILE);
    c.clip();
    drawMap(c, b.map, performance.now() / 1000);
    if (b.isMaze) this.drawFlowPaths(c, time);
    this.drawRanges(c);
    const towers = b.towers.slice().sort((p, q) => p.y - q.y);
    for (const t of towers) this.drawTower(c, t, time);
    this.drawGhost(c);
    const ground = b.enemies.filter(e => !e.flying).sort((p, q) => p.y - q.y);
    for (const e of ground) this.drawEnemy(c, e);
    for (const p of b.projectiles) this.drawProjectile(c, p);
    for (const e of b.enemies) if (e.flying) this.drawEnemy(c, e);
    this.drawEffects(c);
    if (b.leakFlash > 0) {
      const ex = (b.map.exit.x + 0.5) * TILE;
      const ey = (b.map.exit.y + 0.5) * TILE;
      const gr = c.createRadialGradient(ex, ey, 4, ex, ey, 90);
      gr.addColorStop(0, `rgba(255,30,30,${b.leakFlash})`);
      gr.addColorStop(1, 'rgba(255,30,30,0)');
      c.fillStyle = gr;
      c.fillRect(ex - 90, ey - 90, 180, 180);
    }
    c.restore();

    this.drawBossBar(c);
    this.drawMessages(c);
    this.drawTopBar(c);
    this.drawPanel(c);
    if (this.tooltip) this.drawTooltip(c, this.tooltip);
    if (b.paused && b.state === 'playing') {
      c.fillStyle = 'rgba(0,0,0,0.45)';
      c.fillRect(BOARD_X, BOARD_Y, MAP_W * TILE, MAP_H * TILE);
      drawText(c, '已暂停', BOARD_X + MAP_W * TILE / 2, BOARD_Y + 180, { size: 26, align: 'center', color: '#ffd980' });
      drawText(c, '按 P 继续', BOARD_X + MAP_W * TILE / 2, BOARD_Y + 204, { size: 11, align: 'center', color: '#ccc' });
    }
    if (b.state !== 'playing') {
      c.fillStyle = 'rgba(0,0,0,0.5)';
      c.fillRect(0, 0, VIEW_W, VIEW_H);
      drawText(c, b.state === 'won' ? '胜利！' : '防线失守…', VIEW_W / 2, VIEW_H / 2, { size: 30, align: 'center', color: b.state === 'won' ? '#ffd980' : '#ff6060' });
    }
  }

  drawFlowPaths(c, time) {
    const b = this.b;
    c.save();
    c.setLineDash([4, 6]);
    c.lineDashOffset = -time * 20;
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(255,90,90,0.45)';
    for (const pts of b.flowPaths) {
      if (pts.length < 2) continue;
      c.beginPath();
      pts.forEach((p, i) => {
        const x = (p.x + 0.5) * TILE;
        const y = (p.y + 0.5) * TILE;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      });
      c.stroke();
    }
    c.restore();
  }

  drawRangeCircle(c, x, y, r, color = 'rgba(255,255,255,0.12)', stroke = 'rgba(255,255,255,0.5)') {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = stroke;
    c.lineWidth = 1;
    c.stroke();
  }

  drawRanges(c) {
    const b = this.b;
    const hoverT = !b.build && this.hoverCell ? b.grid[cid(this.hoverCell.x, this.hoverCell.y)] : null;
    for (const t of [b.selected, hoverT !== b.selected ? hoverT : null]) {
      if (!t || !t.stats || t.type === 'wall') continue;
      const r = t.type === 'altar' ? levelStats(t).range * TILE * b.bon.rangeMul : t.stats.rangePx;
      this.drawRangeCircle(c, t.cx, t.cy, r, t.type === 'altar' ? 'rgba(255,220,80,0.12)' : undefined);
      if (t.type === 'altar') {
        for (const o of b.towers) {
          if (o.buff > 0 && dist2(o.cx, o.cy, t.cx, t.cy) <= (r + 1) ** 2) {
            c.strokeStyle = 'rgba(255,220,80,0.7)';
            c.strokeRect(o.x * TILE + 2, o.y * TILE + 2, TILE - 4, TILE - 4);
          }
        }
      }
    }
  }

  drawGhost(c) {
    const b = this.b;
    const h = this.hoverCell;
    if (!b.build || !h) return;
    const why = b.canBuild(b.build, h.x, h.y);
    const x = h.x * TILE;
    const y = h.y * TILE;
    const tmp = new Tower(b.build, h.x, h.y);
    tmp.rune = b.map.cells[cid(h.x, h.y)].rune;
    const s = b.computeStats(tmp);
    if (b.build !== 'wall') {
      const r = b.build === 'altar' ? s.range * TILE : s.rangePx;
      this.drawRangeCircle(c, x + 16, y + 16, r, why ? 'rgba(255,60,60,0.12)' : 'rgba(120,255,120,0.12)', why ? 'rgba(255,80,80,0.6)' : 'rgba(140,255,140,0.6)');
    }
    c.fillStyle = why ? 'rgba(255,40,40,0.35)' : 'rgba(80,255,80,0.25)';
    c.fillRect(x, y, TILE, TILE);
    c.globalAlpha = 0.65;
    drawTile(c, TOWERS[b.build].spr, x, y - 4);
    c.globalAlpha = 1;
    if (why && why !== '金币不足') drawText(c, why, x + 16, y - 6, { size: 9, align: 'center', color: '#ff9090' });
  }

  drawTower(c, t, time) {
    const T = TOWERS[t.type];
    const x = t.x * TILE;
    const y = t.y * TILE;
    if (t.type === 'wall') {
      drawTile(c, T.spr, x, y);
      return;
    }
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath();
    c.ellipse(x + 16, y + 27, 13, 5, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = LEVEL_COLORS[t.level];
    c.lineWidth = t.level === 2 ? 2 : 1.5;
    c.beginPath();
    c.ellipse(x + 16, y + 27, 13, 5, 0, 0, Math.PI * 2);
    c.stroke();
    if (t.level === 2) {
      const gr = c.createRadialGradient(x + 16, y + 16, 2, x + 16, y + 16, 22);
      gr.addColorStop(0, `rgba(255,210,80,${0.18 + 0.08 * Math.sin(time * 3)})`);
      gr.addColorStop(1, 'rgba(255,210,80,0)');
      c.fillStyle = gr;
      c.fillRect(x - 6, y - 6, 44, 44);
    }
    let spr = T.spr;
    if (T.anim) spr = T.anim[Math.floor(time * (t.type === 'fire' ? 12 : 3) + t.x * 3) % T.anim.length];
    const size = 32 + t.level * 2;
    const lift = t.fireT > 0 && t.type !== 'fire' ? 1 : 0;
    if (t.stunT > 0) c.globalAlpha = 0.55;
    c.drawImage(Images.tiles, spr.x, spr.y, TILE, TILE, x + 16 - size / 2, y + 28 - size - lift, size, size);
    c.globalAlpha = 1;
    if (t.type === 'tesla' && t.fireT > 0) {
      c.fillStyle = 'rgba(180,240,255,0.5)';
      c.beginPath();
      c.arc(x + 16, y + 4, 6, 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i <= t.level; i++) {
      c.fillStyle = LEVEL_COLORS[t.level];
      c.fillRect(x + 16 - t.level * 3 + i * 6 - 2, y + 29, 4, 2);
    }
    if (t.stunT > 0) drawText(c, 'zZ', x + 24, y + 4, { size: 9, color: '#ffb080' });
    if (this.b.selected === t) {
      c.strokeStyle = '#ffffff';
      c.lineWidth = 1;
      c.setLineDash([3, 3]);
      c.strokeRect(x + 1.5, y + 1.5, TILE - 3, TILE - 3);
      c.setLineDash([]);
    }
  }

  drawEnemy(c, e) {
    const d = e.def;
    const s = TILE * e.scale;
    const ground = !e.flying;
    const x = Math.round(e.x + (e.mode === 'path' ? e.ox : 0));
    const yFeet = e.y + (e.mode === 'path' ? e.oy : 0) + s * 0.3;
    const bob = ground ? Math.abs(Math.sin(e.t * 9)) * 2 * (e.speed > 0 ? 1 : 0) : 0;
    const flyLift = e.flying ? 14 + Math.sin(e.t * 5) * 3 : 0;
    c.fillStyle = e.flying ? 'rgba(0,0,0,0.2)' : 'rgba(0,0,0,0.3)';
    c.beginPath();
    c.ellipse(x, yFeet - 2, s * 0.32, s * 0.1, 0, 0, Math.PI * 2);
    c.fill();
    const top = Math.round(yFeet - s - bob - flyLift);
    const flip = e.facing !== (d.face || 1);
    c.save();
    c.translate(x, top);
    if (flip) c.scale(-1, 1);
    if (e.flash > 0) {
      c.drawImage(tintedTile(d.spr, '#ffffff'), 0, 0, TILE, TILE, -s / 2, 0, s, s);
    } else {
      if (d.physRes) c.globalAlpha = 0.6;
      c.drawImage(Images.tiles, d.spr.x, d.spr.y, TILE, TILE, -s / 2, 0, s, s);
      c.globalAlpha = 1;
      if (e.hasteT > 0 || e.sprintT > 0) {
        c.globalAlpha = 0.35;
        c.drawImage(tintedTile(d.spr, '#ffd040'), 0, 0, TILE, TILE, -s / 2, 0, s, s);
        c.globalAlpha = 1;
      }
      if (e.slowT > 0) {
        c.globalAlpha = 0.45;
        c.drawImage(tintedTile(d.spr, '#60c8ff'), 0, 0, TILE, TILE, -s / 2, 0, s, s);
        c.globalAlpha = 1;
      }
    }
    c.restore();
    if (e.stunT > 0) {
      for (let i = 0; i < 3; i++) {
        const a = e.t * 6 + (i * Math.PI * 2) / 3;
        c.fillStyle = '#ffe060';
        c.fillRect(x + Math.cos(a) * 8 - 1, top + 2 + Math.sin(a) * 3, 3, 3);
      }
    }
    if (!e.isBoss && e.hp < e.maxHp) {
      const w = Math.round(18 * Math.max(1, e.scale));
      const bx = x - w / 2;
      const by = top - 3;
      c.fillStyle = 'rgba(0,0,0,0.7)';
      c.fillRect(bx - 1, by - 1, w + 2, 4);
      c.fillStyle = e.hp / e.maxHp > 0.5 ? '#50d050' : e.hp / e.maxHp > 0.25 ? '#e0c030' : '#e03030';
      c.fillRect(bx, by, Math.max(1, Math.ceil(w * e.hp / e.maxHp)), 2);
    }
  }

  drawProjectile(c, p) {
    if (p.kind === 'arrow') {
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.angle || 0);
      c.drawImage(Images.tiles, SPR.arrow.x, SPR.arrow.y, TILE, TILE, -18, -15, TILE, TILE);
      c.restore();
    } else if (p.kind === 'frost') {
      c.drawImage(Images.tiles, SPR.ice.x, SPR.ice.y, TILE, TILE, p.x - 9, p.y - 9, 18, 18);
    } else if (p.kind === 'boulder') {
      const k = p.t / p.dur;
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.beginPath();
      c.ellipse(p.x, p.y, 6 - p.h * 0.05, 3, 0, 0, Math.PI * 2);
      c.fill();
      const size = 16 + Math.sin(k * Math.PI) * 6;
      c.drawImage(Images.tiles, SPR.boulder.x, SPR.boulder.y, TILE, TILE, p.x - size / 2, p.y - p.h - size / 2, size, size);
    }
  }

  drawEffects(c) {
    const b = this.b;
    for (const e of b.effects) {
      const k = e.t / e.life;
      if (e.kind === 'ring') {
        c.globalAlpha = 1 - k;
        c.strokeStyle = e.color;
        c.lineWidth = e.width || 1.5;
        c.beginPath();
        c.arc(e.x, e.y, e.r0 + (e.r1 - e.r0) * k, 0, Math.PI * 2);
        c.stroke();
      } else if (e.kind === 'bolt') {
        c.globalAlpha = 1 - k;
        for (const [w, col] of [[4, 'rgba(120,200,255,0.5)'], [1.5, '#ffffff']]) {
          c.strokeStyle = col;
          c.lineWidth = w;
          c.beginPath();
          for (let i = 0; i < e.pts.length - 1; i++) {
            const a = e.pts[i];
            const bb = e.pts[i + 1];
            if (i === 0) c.moveTo(a.x, a.y);
            const n = 4;
            for (let j = 1; j <= n; j++) {
              const jx = j < n ? frand(-5, 5) : 0;
              const jy = j < n ? frand(-5, 5) : 0;
              c.lineTo(a.x + (bb.x - a.x) * (j / n) + jx, a.y + (bb.y - a.y) * (j / n) + jy);
            }
          }
          c.stroke();
        }
      }
    }
    c.globalAlpha = 1;
    for (const p of b.particles) {
      c.globalAlpha = Math.max(0, p.life / p.max);
      c.fillStyle = p.color;
      const s = Math.max(1, Math.round(p.size));
      c.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
    }
    c.globalAlpha = 1;
    for (const t of b.texts) {
      c.globalAlpha = 1 - Math.max(0, (t.t - t.life * 0.6) / (t.life * 0.4));
      drawText(c, t.str, t.x, t.y, { size: t.size, align: 'center', color: t.color });
    }
    c.globalAlpha = 1;
  }

  drawBossBar(c) {
    const boss = this.b.enemies.find(e => e.isBoss && !e.dead);
    if (!boss) return;
    const w = 300;
    const x = BOARD_X + (MAP_W * TILE - w) / 2;
    const y = BOARD_Y + 8;
    c.fillStyle = 'rgba(0,0,0,0.65)';
    fillRoundRect(c, x - 8, y - 4, w + 16, 26, 4);
    drawText(c, boss.def.name, x, y + 7, { size: 10, color: '#ffb0a0' });
    drawText(c, `${Math.ceil(boss.hp)} / ${Math.ceil(boss.maxHp)}`, x + w, y + 7, { size: 9, align: 'right', color: '#ddd' });
    c.fillStyle = '#401010';
    c.fillRect(x, y + 11, w, 6);
    c.fillStyle = '#e03040';
    c.fillRect(x, y + 11, Math.ceil(w * Math.max(0, boss.hp) / boss.maxHp), 6);
  }

  drawMessages(c) {
    const b = this.b;
    const cx = BOARD_X + MAP_W * TILE / 2;
    if (b.bannerMsg) {
      const m = b.bannerMsg;
      const a = Math.min(1, m.t * 5, (2.2 - m.t) * 2);
      c.globalAlpha = Math.max(0, a);
      const gr = c.createLinearGradient(BOARD_X, 0, BOARD_X + MAP_W * TILE, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.5, 'rgba(0,0,0,0.6)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gr;
      c.fillRect(BOARD_X, BOARD_Y + 150, MAP_W * TILE, 40);
      drawText(c, m.text, cx, BOARD_Y + 176, { size: 18, align: 'center', color: m.color });
      c.globalAlpha = 1;
    }
    if (b.toastMsg) {
      const m = b.toastMsg;
      c.globalAlpha = Math.max(0, Math.min(1, m.t * 6, (2 - m.t) * 3));
      c.font = `bold 11px ${FONT}`;
      const w = c.measureText(m.text).width + 24;
      c.fillStyle = 'rgba(0,0,0,0.7)';
      fillRoundRect(c, cx - w / 2, BOARD_Y + MAP_H * TILE - 34, w, 22, 6);
      drawText(c, m.text, cx, BOARD_Y + MAP_H * TILE - 19, { size: 11, align: 'center', color: m.color });
      c.globalAlpha = 1;
    }
  }

  drawTopBar(c) {
    const b = this.b;
    const gr = c.createLinearGradient(0, 0, 0, BOARD_Y);
    gr.addColorStop(0, '#24243a');
    gr.addColorStop(1, '#18182a');
    c.fillStyle = gr;
    c.fillRect(0, 0, VIEW_W, BOARD_Y);
    c.fillStyle = '#44445e';
    c.fillRect(0, BOARD_Y - 1, VIEW_W, 1);

    drawHeartIcon(c, 10, 12, 3);
    drawText(c, `${Math.max(0, b.lives)}`, 36, 29, { size: 15, color: b.lives <= 5 ? '#ff6060' : '#fff' });
    drawTile(c, SPR.coin, 70, 6, 28);
    drawText(c, `${b.gold}`, 98, 29, { size: 15, color: '#ffe070' });

    const total = b.totalWaves === Infinity ? '' : ` / ${b.totalWaves}`;
    drawText(c, `波次 ${b.waveIndex}${total}`, 160, 21, { size: 12 });
    let status = '准备阶段';
    if (b.nextTimer !== null) status = `下一波 ${Math.ceil(b.nextTimer)} 秒`;
    else if (b.waveIndex > 0 && !b.spawningDone) status = '敌人来袭中';
    else if (b.waveIndex >= b.totalWaves) status = '最后一波';
    drawText(c, status, 160, 38, { size: 9, color: '#aaa' });

    const next = b.nextWaveDef;
    if (next) {
      let x = 262;
      drawText(c, '下一波', x, 21, { size: 9, color: '#aaa' });
      drawText(c, next.mods.map(m => WAVE_MODS[m].name).join(' ') || '', x, 38, { size: 9, color: next.mods.length ? WAVE_MODS[next.mods[0]].color : '#aaa' });
      x += 42;
      const entries = Object.entries(next.preview).slice(0, 3);
      for (const [type, n] of entries) {
        const e = ENEMIES[type];
        const bt = this.addButton(x, 6, 50, 36, () => {});
        bt.enabled = true;
        bt.onClick = () => {};
        drawTile(c, e.spr, x, 8, 28);
        drawText(c, `×${n}`, x + 30, 30, { size: 10 });
        if (bt.hover) this.tooltip = { x: x, y: BOARD_Y + 4, lines: this.enemyTooltip(type, next) };
        x += 50;
      }
    }

    SKILL_ORDER.forEach((k, i) => {
      const sk = SKILLS[k];
      const cd = b.skills[k];
      const sb = this.addButton(466 + i * 34, 8, 30, 32, () => b.useSkill(k), { enabled: b.state === 'playing' });
      this.drawButton(c, sb, sk.key, { size: 12, color: cd > 0 ? '#2a2a3a' : '#3a4a6a' });
      if (cd > 0) drawText(c, `${Math.ceil(cd)}`, 466 + i * 34 + 15, 29, { size: 9, align: 'center', color: '#aaa' });
      if (sb.hover) this.tooltip = { x: 466 + i * 34 - 100, y: BOARD_Y + 4, w: 210, lines: [{ text: `${sk.name} (${sk.key})  冷却 ${sk.cd} 秒`, size: 11, color: sk.color }, { text: sk.desc, wrap: true }] };
    });

    const canCall = b.state === 'playing' && b.waveIndex < b.totalWaves && (b.waveIndex === 0 || b.spawningDone);
    let label = b.waveIndex === 0 ? '开始 ▶' : '下一波 ▶';
    if (b.nextTimer !== null && b.waveIndex > 0) label = `下一波 +${Math.ceil(b.nextTimer * 1.5 * b.bon.earlyMul)}`;
    const startBt = this.addButton(572, 8, 80, 32, () => this.callWave(), { enabled: canCall });
    this.drawButton(c, startBt, label, { color: b.waveIndex === 0 ? '#3a6a3a' : '#3a3a52', size: 11 });
    const spBt = this.addButton(656, 8, 40, 32, () => this.cycleSpeed());
    this.drawButton(c, spBt, `×${b.speed}`, { active: b.speed > 1, size: 11 });
    const psBt = this.addButton(700, 8, 30, 32, () => { b.paused = !b.paused; });
    this.drawButton(c, psBt, b.paused ? '▶' : 'Ⅱ', { active: b.paused, size: 11 });
    const mnBt = this.addButton(734, 8, 30, 32, () => this.hooks.onMenu());
    this.drawButton(c, mnBt, '☰', { size: 12 });
  }

  enemyTooltip(type, wave) {
    const e = ENEMIES[type];
    const lines = [{ text: e.name, size: 11, color: '#ffd980' }];
    const hp = e.boss ? e.hp * wave.bossHpMul : e.hp * wave.hpMul;
    lines.push({ text: `生命 ${Math.round(hp)}   速度 ${e.speed}` });
    const tags = [];
    if (e.armor) tags.push(`护甲 ${e.armor}`);
    if (e.magicRes) tags.push(`魔抗 ${Math.round(e.magicRes * 100)}%`);
    if (e.flying) tags.push('飞行');
    if (e.healer) tags.push('治疗同伴');
    if (e.split) tags.push('死亡分裂');
    if (e.regen) tags.push('再生');
    if (e.physRes) tags.push(`物抗 ${Math.round(e.physRes * 100)}%`);
    if (e.sprint) tags.push('周期冲锋');
    if (e.summon) tags.push('召唤巨鼠');
    if (e.drum) tags.push('战鼓：加速附近敌人');
    if (e.boss === 'brood') tags.push('受伤时孵化毒蛛');
    if (e.boss === 'lich') tags.push('召唤巨鼠');
    if (e.boss === 'dragon') tags.push('龙威：定身附近的塔');
    if (tags.length) lines.push({ text: tags.join(' · '), color: '#9cf' });
    for (const m of wave.mods) lines.push({ text: `${WAVE_MODS[m].name}：${WAVE_MODS[m].desc}`, color: WAVE_MODS[m].color });
    return lines;
  }

  drawPanel(c) {
    const b = this.b;
    c.fillStyle = '#1c1c2c';
    c.fillRect(PANEL_X, BOARD_Y, PANEL_W, VIEW_H - BOARD_Y);
    c.fillStyle = '#44445e';
    c.fillRect(PANEL_X, BOARD_Y, 1, VIEW_H - BOARD_Y);
    if (b.selected) this.drawTowerInfo(c, b.selected);
    else this.drawBuildList(c);
  }

  drawBuildList(c) {
    const b = this.b;
    drawText(c, '建造', PANEL_X + 8, BOARD_Y + 16, { size: 11, color: '#ffd980' });
    drawText(c, TouchControls.isTouch ? '点两下格子建造' : '数字键快捷选择', PANEL_X + PANEL_W - 6, BOARD_Y + 16, { size: 8, align: 'right', color: '#888' });
    b.available.forEach((k, i) => {
      const T = TOWERS[k];
      const cost = b.towerCost(k);
      const y = BOARD_Y + 24 + i * 44;
      const bt = this.addButton(PANEL_X + 4, y, PANEL_W - 8, 40, () => this.selectBuild(k));
      this.drawButton(c, bt, '', { active: b.build === k });
      drawTile(c, T.spr, PANEL_X + 8, y + 4, 32);
      drawText(c, T.name, PANEL_X + 44, y + 17, { size: 10 });
      drawTile(c, SPR.coin, PANEL_X + 42, y + 21, 16);
      drawText(c, `${cost}`, PANEL_X + 58, y + 33, { size: 10, color: b.gold >= cost ? '#ffe070' : '#ff7070' });
      drawText(c, `${i + 1}`, PANEL_X + PANEL_W - 10, y + 13, { size: 8, align: 'right', color: '#777' });
      if (bt.hover) this.tooltip = { x: PANEL_X - 216, y, w: 210, lines: this.towerTooltip(k) };
    });
    const hintY = BOARD_Y + 24 + b.available.length * 44 + 14;
    const hints = b.isMaze
      ? ['迷宫地图：用塔围出', '更长的路线。不能完全', '堵死道路。', '飞行单位直线飞行。']
      : ['路线地图：沿道路两侧', '建造防御塔。', '紫色符文格：塔伤害', `+${Math.round(b.bon.runeBonus * 100)}%，射程 +10%。`];
    hints.forEach((h, i) => drawText(c, h, PANEL_X + 8, hintY + i * 13, { size: 8, color: '#8a8aa0', weight: 'normal' }));
  }

  towerTooltip(k) {
    const b = this.b;
    const T = TOWERS[k];
    const lines = [{ text: `${T.name}   ${b.towerCost(k)} 金币`, size: 11, color: '#ffd980' }, { text: T.desc, wrap: true }];
    if (k !== 'wall') {
      const s = b.computeStats(new Tower(k, 0, 0));
      lines.push({ text: this.statSummary(k, s), color: '#9cf', wrap: true });
    }
    if (T.branches) lines.push({ text: `3 级可进化：${T.branches.map(o => o.name).join(' / ')}`, color: '#c0a0ff', wrap: true });
    const perks = [...b.bon.perks].filter(p => PERKS[p] && PERKS[p].tower === k);
    for (const p of perks) lines.push({ text: `★ ${PERKS[p].name}：${PERKS[p].desc}`, color: '#ffb060', wrap: true });
    return lines;
  }

  statSummary(k, s) {
    const parts = [];
    if (k === 'altar') {
      parts.push(`伤害加成 +${Math.round(s.buff * 100)}%`, `范围 ${s.range.toFixed(1)}`);
      return parts.join('  ');
    }
    parts.push(`伤害 ${Math.round(s.dmg)}`, `攻速 ${s.rate.toFixed(2)}/秒`, `射程 ${s.range.toFixed(1)}`);
    if (s.splash) parts.push(`溅射 ${s.splash.toFixed(1)}`);
    if (s.slow) parts.push(`减速 ${Math.round(s.slow * 100)}%`);
    if (s.burn) parts.push(`燃烧 ${Math.round(s.burn)}/秒`);
    if (s.chain) parts.push(`弹射 ${s.chain}`);
    if (s.stunChance) parts.push(`眩晕 ${Math.round(s.stunChance * 100)}%`);
    if (s.armorPen) parts.push(`穿甲 ${s.armorPen}`);
    if (!s.air) parts.push('仅地面');
    return parts.join('  ');
  }

  drawTowerInfo(c, t) {
    const b = this.b;
    const T = TOWERS[t.type];
    const s = t.stats;
    const x = PANEL_X + 8;
    let y = BOARD_Y + 8;
    drawTile(c, T.spr, x, y, 32);
    drawText(c, T.name, x + 38, y + 14, { size: 11, color: '#ffd980' });
    const brName = t.branch ? ` · ${T.branches.find(o => o.key === t.branch).name}` : '';
    drawText(c, t.type === 'wall' ? '' : `等级 ${t.level + 1}${brName}`, x + 38, y + 28, { size: 9, color: LEVEL_COLORS[t.level] });
    y += 46;
    const lines = [];
    if (t.type === 'altar') {
      lines.push(`伤害加成 +${Math.round(s.buff * 100)}%`, `范围 ${s.range.toFixed(1)} 格`);
      if (b.bon.perks.has('altar_haste')) lines.push('附加攻速 +15%');
      if (b.bon.perks.has('altar_tithe')) lines.push('击杀额外 +2 金币');
    } else if (t.type !== 'wall') {
      lines.push(`伤害 ${Math.round(s.dmg)}${T.kind === 'magic' ? '（魔法）' : '（物理）'}`, `攻速 ${s.rate.toFixed(2)} / 秒`, `射程 ${s.range.toFixed(1)} 格`);
      if (s.splash) lines.push(`溅射 ${s.splash.toFixed(1)} 格`);
      if (s.slow) lines.push(`减速 ${Math.round(s.slow * 100)}%`);
      if (s.burn) lines.push(`燃烧 ${Math.round(s.burn)} / 秒`);
      if (s.chain) lines.push(`弹射 ${s.chain} 次`);
      if (s.stunChance) lines.push(`眩晕 ${Math.round(s.stunChance * 100)}%`);
      if (s.armorPen) lines.push(`穿甲 ${s.armorPen}`);
      if (!s.air) lines.push('无法攻击空中');
      if (t.buff) lines.push(`祭坛加成 +${Math.round(t.buff * 100)}%`);
      if (t.rune) lines.push(`符文格 +${Math.round(b.bon.runeBonus * 100)}%`);
      lines.push(`击杀 ${t.kills}`);
    } else {
      lines.push('阻挡敌人的道路');
    }
    lines.forEach((l, i) => drawText(c, l, x, y + i * 14, { size: 9, color: '#ddd', weight: 'normal' }));

    let by = VIEW_H - 4 - 34 * 4;
    if (t.type !== 'wall') {
      const up = b.upgradeCost(t);
      if (b.needsBranch(t)) {
        drawText(c, '选择进化分支 (1/2)', x, by - 40, { size: 9, color: '#ffd980' });
        TOWERS[t.type].branches.forEach((br, i) => {
          const y2 = by - 34 + i * 34;
          const brBt = this.addButton(PANEL_X + 4, y2 + 0, PANEL_W - 8, 30, () => b.upgradeTower(t, i), { enabled: b.gold >= up });
          this.drawButton(c, brBt, `${i + 1} ${br.name}  ${up}`, { color: '#3a5a3a', size: 10 });
          if (brBt.hover) {
            const next = b.computeStats(Object.assign(new Tower(t.type, t.x, t.y), { level: 2, branch: br.key, rune: t.rune, buff: t.buff, haste: t.haste }));
            this.tooltip = { x: PANEL_X - 216, y: y2, w: 210, lines: [{ text: `${br.name}（3 级）`, color: '#ffd980', size: 11 }, { text: br.desc, wrap: true }, { text: this.statSummary(t.type, next), color: '#9cf', wrap: true }] };
          }
        });
      } else {
        const upBt = this.addButton(PANEL_X + 4, by, PANEL_W - 8, 30, () => b.upgradeTower(t), { enabled: up !== null && b.gold >= up });
        this.drawButton(c, upBt, up === null ? '已满级' : `升级  ${up} 金币 (U)`, { color: '#3a5a3a', size: 10 });
        if (upBt.hover && up !== null) {
          const next = b.computeStats(Object.assign(new Tower(t.type, t.x, t.y), { level: t.level + 1, rune: t.rune, buff: t.buff, haste: t.haste }));
          this.tooltip = { x: PANEL_X - 216, y: by, w: 210, lines: [{ text: `升级到 ${t.level + 2} 级`, color: '#ffd980', size: 11 }, { text: this.statSummary(t.type, next), color: '#9cf', wrap: true }] };
        }
      }
      by += 34;
      if (t.type !== 'altar') {
        const mode = TARGET_MODES.find(m => m.key === t.target);
        const tgBt = this.addButton(PANEL_X + 4, by, PANEL_W - 8, 30, () => this.cycleTarget(t));
        this.drawButton(c, tgBt, `目标：${mode.name} (T)`, { size: 10 });
      }
    }
    by = VIEW_H - 4 - 34 * 2;
    const sellBt = this.addButton(PANEL_X + 4, by, PANEL_W - 8, 30, () => b.sellTower(t));
    this.drawButton(c, sellBt, `出售  +${b.sellValue(t)} (X)`, { color: '#5a3a3a', size: 10 });
    by += 34;
    const backBt = this.addButton(PANEL_X + 4, by, PANEL_W - 8, 30, () => { b.selected = null; });
    this.drawButton(c, backBt, '返回', { size: 10 });
  }

  drawTooltip(c, tip) {
    const w = tip.w || 200;
    const pad = 8;
    const rows = [];
    c.font = `normal 9px ${FONT}`;
    for (const l of tip.lines) {
      const size = l.size || 9;
      if (!l.wrap) {
        rows.push({ ...l, size });
        continue;
      }
      c.font = `normal ${size}px ${FONT}`;
      let line = '';
      for (const ch of l.text) {
        if (c.measureText(line + ch).width > w - pad * 2 && line) {
          rows.push({ ...l, text: line, size });
          line = ch;
        } else {
          line += ch;
        }
      }
      if (line) rows.push({ ...l, text: line, size });
    }
    const h = rows.reduce((a, r) => a + r.size + 5, 0) + pad * 2 - 4;
    const x = clamp(tip.x, 2, VIEW_W - w - 2);
    const y = clamp(tip.y, BOARD_Y + 2, VIEW_H - h - 2);
    c.fillStyle = 'rgba(14,14,24,0.94)';
    fillRoundRect(c, x, y, w, h, 5);
    c.strokeStyle = '#6a6a90';
    strokeRoundRect(c, x + 0.5, y + 0.5, w - 1, h - 1, 5);
    let yy = y + pad;
    for (const r of rows) {
      yy += r.size;
      drawText(c, r.text, x + pad, yy, { size: r.size, color: r.color || '#ddd', weight: r.size > 9 ? 'bold' : 'normal' });
      yy += 5;
    }
  }
}
