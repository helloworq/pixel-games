'use strict';

// 地图地形绘制：地面、道路描边、水池/岩浆、障碍物、符文格、出入口
function drawMap(c, map, time = 0) {
  const theme = TERRAIN_THEMES[map.theme] || TERRAIN_THEMES.grass;
  const cells = map.cells;
  const isPath = (x, y) => inMap(x, y) && cells[cid(x, y)].t === T_PATH;
  const isPool = (x, y) => inMap(x, y) && cells[cid(x, y)].t === T_POOL;

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const cell = cells[cid(x, y)];
      const px = x * TILE;
      const py = y * TILE;
      if (cell.t === T_PATH) {
        drawTile(c, theme.path[(x * 7 + y * 3) % theme.path.length], px, py);
      } else {
        drawTile(c, theme.ground[cell.v % theme.ground.length], px, py);
      }
      if (cell.t === T_POOL) {
        const off = Math.floor((time * 6 + x * 5 + y * 3) % TILE);
        const s = theme.pool;
        c.drawImage(Images.tiles, s.x + off, s.y, TILE - off, TILE, px, py, TILE - off, TILE);
        if (off) c.drawImage(Images.tiles, s.x, s.y, off, TILE, px + TILE - off, py, off, TILE);
        c.fillStyle = `rgba(255,255,255,${0.05 + 0.05 * Math.sin(time * 2 + x + y)})`;
        c.fillRect(px, py, TILE, TILE);
        c.fillStyle = 'rgba(0,0,0,0.45)';
        if (!isPool(x, y - 1)) c.fillRect(px, py, TILE, 3);
        if (!isPool(x - 1, y)) c.fillRect(px, py, 2, TILE);
        if (!isPool(x + 1, y)) c.fillRect(px + TILE - 2, py, 2, TILE);
        if (!isPool(x, y + 1)) c.fillRect(px, py + TILE - 1, TILE, 1);
      }
    }
  }

  // 道路边缘描边，让路线更清晰
  c.fillStyle = theme.edge;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (!isPath(x, y)) continue;
      const px = x * TILE;
      const py = y * TILE;
      const open = (nx, ny) => !inMap(nx, ny) || isPath(nx, ny);
      if (!open(x, y - 1)) c.fillRect(px, py, TILE, 2);
      if (!open(x, y + 1)) c.fillRect(px, py + TILE - 2, TILE, 2);
      if (!open(x - 1, y)) c.fillRect(px, py, 2, TILE);
      if (!open(x + 1, y)) c.fillRect(px + TILE - 2, py, 2, TILE);
    }
  }

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const cell = cells[cid(x, y)];
      const px = x * TILE;
      const py = y * TILE;
      if (cell.t === T_BLOCK) {
        c.fillStyle = 'rgba(0,0,0,0.25)';
        c.beginPath();
        c.ellipse(px + 16, py + 27, 12, 4, 0, 0, Math.PI * 2);
        c.fill();
        drawTile(c, theme.obstacles[cell.o % theme.obstacles.length], px, py);
      }
      if (cell.rune) drawRune(c, px + 16, py + 16, time);
    }
  }

  if (theme.tint) {
    c.fillStyle = theme.tint;
    c.fillRect(0, 0, MAP_W * TILE, MAP_H * TILE);
  }

  for (const s of map.spawns) drawSpawnGate(c, s, time);
  drawExitGate(c, map.exit, time);
}

function drawRune(c, x, y, time) {
  const p = 0.55 + 0.3 * Math.sin(time * 3 + x);
  c.save();
  c.globalAlpha = p * 0.5;
  const gr = c.createRadialGradient(x, y, 0, x, y, 15);
  gr.addColorStop(0, 'rgba(200,120,255,0.9)');
  gr.addColorStop(1, 'rgba(200,120,255,0)');
  c.fillStyle = gr;
  c.fillRect(x - 16, y - 16, 32, 32);
  c.globalAlpha = p;
  c.strokeStyle = '#e0b0ff';
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(x, y - 11);
  c.lineTo(x + 11, y);
  c.lineTo(x, y + 11);
  c.lineTo(x - 11, y);
  c.closePath();
  c.stroke();
  c.beginPath();
  c.arc(x, y, 4, 0, Math.PI * 2);
  c.stroke();
  c.restore();
}

function drawSpawnGate(c, s, time) {
  const px = s.x * TILE;
  const py = s.y * TILE;
  c.save();
  const pulse = 1 + Math.sin(time * 4) * 0.06;
  c.translate(px + 16, py + 16);
  c.rotate(time * 0.8);
  c.scale(pulse, pulse);
  c.globalAlpha = 0.85;
  c.drawImage(Images.tiles, SPR.portal.x, SPR.portal.y, TILE, TILE, -16, -16, TILE, TILE);
  c.globalAlpha = 0.55;
  c.drawImage(tintedTile(SPR.portal, '#ff2020'), -16, -16);
  c.restore();
}

function drawExitGate(c, e, time) {
  const px = e.x * TILE + 16;
  const py = e.y * TILE + 16;
  const gr = c.createRadialGradient(px, py, 2, px, py, 18);
  gr.addColorStop(0, `rgba(255,220,120,${0.45 + 0.15 * Math.sin(time * 3)})`);
  gr.addColorStop(1, 'rgba(255,220,120,0)');
  c.fillStyle = gr;
  c.fillRect(px - 18, py - 18, 36, 36);
  c.strokeStyle = 'rgba(255,230,150,0.8)';
  c.lineWidth = 1;
  c.beginPath();
  c.ellipse(px, py + 9, 11, 4, 0, 0, Math.PI * 2);
  c.stroke();
}
