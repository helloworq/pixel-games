'use strict';

const TILE = 32;
const VIEW_W = 640;
const VIEW_H = 360;
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

const tile = (r, c) => ({ x: c * TILE, y: r * TILE });

// texture.png：角色帧 50x37（与横版游戏相同的切分方式）
const HERO_FW = 50;
const HERO_FH = 37;
const heroMain = i => ({ x: (i % 7) * HERO_FW, y: Math.floor(i / 7) * HERO_FH });
const heroRange = (start, n) => Array.from({ length: n }, (_, k) => heroMain(start + k));
const heroRight = (r, c) => ({ x: 385 + c * HERO_FW, y: r * HERO_FH });
const heroBottom = (r, c) => ({ x: c * HERO_FW, y: 592 + r * HERO_FH });

const HERO_ANIMS = {
  idle: { frames: heroRange(38, 4), fps: 6, loop: true },
  run: { frames: heroRange(8, 6), fps: 12, loop: true },
  jump: { frames: heroRange(16, 2), fps: 10, loop: false },
  flip: { frames: heroRange(18, 4), fps: 18, loop: true },
  fall: { frames: heroRange(22, 2), fps: 8, loop: true },
  dig: { frames: heroRange(42, 5), fps: 14, loop: true },
  attack1: { frames: heroRange(42, 5), fps: 16, loop: false },
  attack2: { frames: heroRange(47, 6), fps: 18, loop: false },
  attack3: { frames: heroRange(53, 6), fps: 16, loop: false },
  airAttack: { frames: heroRange(96, 4), fps: 16, loop: false },
  bow: { frames: [0, 1, 2, 3, 4, 5, 6, 7].map(r => heroRight(r, 5)), fps: 20, loop: false },
  hurt: { frames: [heroBottom(2, 2), heroBottom(2, 3)], fps: 8, loop: false },
  die: { frames: [4, 5, 6, 7, 8, 9].map(c => heroBottom(2, c)), fps: 8, loop: false },
};

// 动画时长（秒），供逻辑层判断动作是否结束
const animDuration = name => HERO_ANIMS[name].frames.length / HERO_ANIMS[name].fps;

const SPR = {
  portal: [tile(15, 29), tile(15, 30)],
  torch: [tile(18, 57), tile(18, 58), tile(18, 59), tile(18, 60)],
  chest: tile(45, 43),
  chestOpen: tile(45, 45),
  arrow: tile(9, 57),
  fireball: tile(43, 9),
  skull: tile(46, 32),
  coin: tile(23, 59),
  gem: tile(43, 18),
  heart: tile(25, 2),
};

// 浏览器环境才加载图片；逻辑层（sim.js 等）不依赖图片，便于以后在 Node.js 服务器上运行
const Images = typeof Image === 'undefined' ? {} : {
  hero: Object.assign(new Image(), { src: '../texture.png' }),
  tiles: Object.assign(new Image(), { src: '../DungeonCrawl_ProjectUtumnoTileset.png' }),
};

function imagesReady() {
  return Promise.all(Object.values(Images).map(img => new Promise((resolve, reject) => {
    if (img.complete && img.naturalWidth) return resolve();
    img.addEventListener('load', resolve, { once: true });
    img.addEventListener('error', () => reject(new Error(`图片加载失败：${img.src}`)), { once: true });
  })));
}

function drawTile(c, s, dx, dy, size = TILE) {
  c.drawImage(Images.tiles, s.x, s.y, TILE, TILE, dx, dy, size, size);
}

const tintCache = new Map();

// 生成着色后的瓦片：alpha=1 为纯色剪影（受击闪白），小于 1 为叠色（装备品质）
function tintedTile(s, color, alpha = 1) {
  const key = `${s.x},${s.y},${color},${alpha}`;
  let cv = tintCache.get(key);
  if (!cv) {
    cv = document.createElement('canvas');
    cv.width = cv.height = TILE;
    const c = cv.getContext('2d');
    c.drawImage(Images.tiles, s.x, s.y, TILE, TILE, 0, 0, TILE, TILE);
    c.globalCompositeOperation = 'source-atop';
    c.globalAlpha = alpha;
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
