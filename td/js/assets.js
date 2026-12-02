'use strict';

const TILE = 32;
const VIEW_W = 768;
const VIEW_H = 432;
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

function loadImage(src) {
  const img = new Image();
  img.src = src;
  return img;
}

// 塔防与横版游戏共用 game/ 目录下的两张素材图
const Images = {
  hero: loadImage('../texture.png'),
  tiles: loadImage('../DungeonCrawl_ProjectUtumnoTileset.png'),
};

function imagesReady() {
  return Promise.all(Object.values(Images).map(img => new Promise((resolve, reject) => {
    if (img.complete && img.naturalWidth) return resolve();
    img.addEventListener('load', resolve, { once: true });
    img.addEventListener('error', () => reject(new Error(`图片加载失败：${img.src}`)), { once: true });
  })));
}

const tile = (r, c) => ({ x: c * TILE, y: r * TILE });

// texture.png 角色帧（50x37），用作守卫出口的英雄
const HERO_FW = 50;
const HERO_FH = 37;
const heroMain = i => ({ x: (i % 7) * HERO_FW, y: Math.floor(i / 7) * HERO_FH });
const heroRange = (start, n) => Array.from({ length: n }, (_, k) => heroMain(start + k));
const heroBottom = (r, c) => ({ x: c * HERO_FW, y: 592 + r * HERO_FH });
const HERO_ANIMS = {
  idle: { frames: heroRange(38, 4), fps: 6, loop: true },
  attack: { frames: heroRange(42, 5).concat(heroRange(47, 6)), fps: 14, loop: true },
  hurt: { frames: [heroBottom(2, 2), heroBottom(2, 3)], fps: 8, loop: false },
  die: { frames: [4, 5, 6, 7, 8, 9].map(c => heroBottom(2, c)), fps: 8, loop: false },
};

const SPR = {
  coin: tile(23, 59),
  gem: tile(20, 2),
  heart: tile(25, 2),
  arrow: tile(9, 57),
  fireball: tile(43, 9),
  ice: tile(46, 42),
  boulder: tile(45, 42),
  portal: tile(15, 29),
  sword: tile(28, 20),
  skull: tile(9, 32),
  question: tile(1, 2),
  shop: tile(15, 43),
  chest: tile(45, 43),
  brazier: [13, 14, 15, 16, 17, 18, 19, 20].map(c => tile(12, c)),
  lock: tile(45, 54),
};

const TERRAIN_THEMES = {
  grass: {
    name: '荒野',
    ground: [tile(15, 0), tile(15, 2), tile(15, 4), tile(13, 3)],
    path: [tile(13, 16), tile(13, 19)],
    obstacles: [tile(18, 12), tile(18, 14), tile(18, 16), tile(45, 42)],
    pool: tile(19, 27),
    edge: 'rgba(70, 50, 20, 0.7)',
    tint: null,
  },
  cave: {
    name: '洞窟',
    ground: [tile(14, 0), tile(14, 3)],
    path: [tile(14, 17), tile(14, 19)],
    obstacles: [tile(17, 8), tile(16, 16), tile(45, 42)],
    pool: tile(19, 8),
    edge: 'rgba(0, 0, 0, 0.6)',
    tint: 'rgba(10, 20, 40, 0.12)',
  },
  hell: {
    name: '炼狱',
    ground: [tile(13, 7), tile(13, 10)],
    path: [tile(12, 59)],
    obstacles: [tile(16, 16), tile(45, 42)],
    pool: tile(13, 49),
    edge: 'rgba(0, 0, 0, 0.65)',
    tint: 'rgba(255, 60, 0, 0.07)',
  },
};

function drawTile(c, s, dx, dy, size = TILE, flip = false) {
  if (!flip) {
    c.drawImage(Images.tiles, s.x, s.y, TILE, TILE, dx, dy, size, size);
    return;
  }
  c.save();
  c.translate(dx + size, dy);
  c.scale(-1, 1);
  c.drawImage(Images.tiles, s.x, s.y, TILE, TILE, 0, 0, size, size);
  c.restore();
}

const tintCache = new Map();

function tintedTile(s, color) {
  const key = `${s.x},${s.y},${color}`;
  let cv = tintCache.get(key);
  if (!cv) {
    cv = document.createElement('canvas');
    cv.width = cv.height = TILE;
    const c = cv.getContext('2d');
    c.drawImage(Images.tiles, s.x, s.y, TILE, TILE, 0, 0, TILE, TILE);
    c.globalCompositeOperation = 'source-atop';
    c.fillStyle = color;
    c.fillRect(0, 0, TILE, TILE);
    tintCache.set(key, cv);
  }
  return cv;
}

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

// 按宽度自动换行，返回占用的行数
function drawWrapped(c, str, x, y, maxW, lineH, o = {}) {
  c.font = `${o.weight || 'normal'} ${o.size || 9}px ${FONT}`;
  const lines = [];
  let line = '';
  for (const ch of str) {
    if (ch === '\n') {
      lines.push(line);
      line = '';
      continue;
    }
    if (c.measureText(line + ch).width > maxW && line) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => drawText(c, l, x, y + i * lineH, { weight: 'normal', size: 9, ...o }));
  return lines.length;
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

function strokeRoundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
  c.stroke();
}
