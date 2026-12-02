'use strict';

const TILE = 32;
const VIEW_W = 640;
const VIEW_H = 360;
const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

function loadImage(src) {
  const img = new Image();
  img.src = src;
  return img;
}

// 横版游戏与塔防游戏共用 game/ 目录下的两张素材图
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

// texture.png：角色帧统一为 50x37。
// 左侧 350x592 区域是 7 列、按行连续排列的主动作；右侧从 x=385 开始、底部从 y=592 开始是补充动作。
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
  slide: { frames: heroRange(24, 5), fps: 14, loop: false },
  attack1: { frames: heroRange(42, 5), fps: 15, loop: false },
  attack2: { frames: heroRange(47, 6), fps: 16, loop: false },
  attack3: { frames: heroRange(53, 6), fps: 15, loop: false },
  airAttack: { frames: heroRange(96, 4), fps: 16, loop: false },
  bow: { frames: [0, 1, 2, 3, 4, 5, 6, 7].map(r => heroRight(r, 5)), fps: 18, loop: false },
  hurt: { frames: [heroBottom(2, 2), heroBottom(2, 3)], fps: 8, loop: false },
  die: { frames: [4, 5, 6, 7, 8, 9].map(c => heroBottom(2, c)), fps: 8, loop: false },
};

// DungeonCrawl 图集：32x32 网格，(行, 列)
const tile = (r, c) => ({ x: c * TILE, y: r * TILE });

const SPR = {
  coin: tile(23, 59),
  potion: tile(25, 2),
  arrow: tile(9, 57),
  key: tile(45, 54),
  chest: tile(45, 43),
  chestOpen: tile(45, 45),
  fireball: tile(43, 9),
  statue: tile(12, 27),
  lava: tile(13, 49),
  portal: [tile(15, 29), tile(15, 30)],
  torch: [tile(18, 57), tile(18, 58), tile(18, 59), tile(18, 60)],
  brazier: [13, 14, 15, 16, 17, 18, 19, 20].map(c => tile(12, c)),
};

const THEMES = {
  stone: { solid: tile(18, 40), bg: tile(13, 22), edge: '#b8bcc4', ambient: 'rgba(6, 6, 22, 0.5)', bgDarken: 0.45, sky: '#0d0d16' },
  moss: { solid: tile(16, 8), bg: tile(13, 25), edge: '#e0a060', ambient: 'rgba(4, 14, 8, 0.52)', bgDarken: 0.45, sky: '#08100a' },
  lair: { solid: tile(16, 16), bg: tile(18, 0), edge: '#8a6a60', ambient: 'rgba(24, 4, 2, 0.45)', bgDarken: 0.35, sky: '#120606' },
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

// 生成单色剪影（受击闪白等），结果按精灵缓存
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

const patternCache = new Map();

function backgroundPattern(c, theme) {
  let p = patternCache.get(theme);
  if (!p) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = TILE;
    const pc = cv.getContext('2d');
    pc.drawImage(Images.tiles, theme.bg.x, theme.bg.y, TILE, TILE, 0, 0, TILE, TILE);
    pc.fillStyle = `rgba(0, 0, 0, ${theme.bgDarken})`;
    pc.fillRect(0, 0, TILE, TILE);
    p = c.createPattern(cv, 'repeat');
    patternCache.set(theme, p);
  }
  return p;
}
