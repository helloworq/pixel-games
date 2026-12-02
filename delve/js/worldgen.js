'use strict';

// 地图生成：出生点在地图内部，越远越危险、越富有。
//   1. 以出生点为中心，按（加噪声扰动的）距离划分 4 个区域，决定方块材质
//   2. 元胞自动机生成天然洞穴，随机游走的“蠕虫”挖出长隧道
//   3. 噪声决定矿脉、岩浆池与藏在岩层里的岩浆
//   4. 放置预制房间：出生点、撤离传送门、宝库、怪物巢穴
//   5. BFS 校验出口可达（晶岩、基岩视为不可通过），不合格就换种子重试

const WORLD_W = 120;
const WORLD_H = 90;
const ZONE_RADIUS = [15, 29, 43];
const SAFE_RADIUS = 6;

const zoneOf = d => (d < ZONE_RADIUS[0] ? 0 : d < ZONE_RADIUS[1] ? 1 : d < ZONE_RADIUS[2] ? 2 : 3);

function generateWorld(seed) {
  let world = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    world = tryGenerateWorld(seed, attempt);
    if (world.valid) break;
  }
  return world;
}

function tryGenerateWorld(seed, attempt) {
  const W = WORLD_W;
  const H = WORLD_H;
  const rng = deriveRng(seed, 'world', attempt);
  const tiles = new Uint8Array(W * H);
  const zone = new Uint8Array(W * H);
  const idx = (x, y) => y * W + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const noise = () => new ValueNoise(rng.int(1, 2147483646));
  const nZone = noise();
  const nMat = noise();
  const nOre = noise();
  const nGem = noise();
  const nLava = noise();

  const spawn = { x: rng.int(Math.floor(W * 0.38), Math.floor(W * 0.62)), y: rng.int(Math.floor(H * 0.38), Math.floor(H * 0.6)) };
  const distTo = (x, y) => Math.hypot(x - spawn.x, (y - spawn.y) * 1.15);

  // 1. 材质
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = distTo(x, y) + (nZone.fbm(x * 0.06, y * 0.06, 2) - 0.5) * 12;
      const z = zoneOf(d);
      const m = nMat.fbm(x * 0.11, y * 0.11, 3);
      let t;
      if (z === 0) t = m > 0.62 ? B.STONE : B.DIRT;
      else if (z === 1) t = m < 0.32 ? B.DIRT : m > 0.7 ? B.GRANITE : B.STONE;
      else if (z === 2) t = m > 0.52 ? B.GRANITE : B.STONE;
      else t = m > 0.66 ? B.CRYSTAL : m < 0.28 ? B.STONE : B.GRANITE;
      tiles[idx(x, y)] = t;
      zone[idx(x, y)] = z;
    }
  }

  // 2. 洞穴：元胞自动机
  let open = new Uint8Array(W * H);
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) open[idx(x, y)] = rng.chance(0.43) ? 1 : 0;
  }
  for (let it = 0; it < 4; it++) {
    const next = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && open[idx(x + dx, y + dy)]) n++;
        }
        next[idx(x, y)] = n >= 5 || (open[idx(x, y)] && n >= 4) ? 1 : 0;
      }
    }
    open = next;
  }
  for (let i = 0; i < W * H; i++) {
    const x = i % W;
    const y = (i / W) | 0;
    if (open[i] && distTo(x, y) > SAFE_RADIUS + 1) tiles[i] = B.AIR;
  }

  // 蠕虫隧道
  const carve = (cx, cy, r, t = B.AIR) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if (inside(x, y) && (x - cx) ** 2 + (y - cy) ** 2 <= r * r) tiles[idx(x, y)] = t;
      }
    }
  };
  const worms = rng.int(8, 12);
  for (let k = 0; k < worms; k++) {
    let x = rng.range(4, W - 4);
    let y = rng.range(4, H - 4);
    let a = rng.range(0, Math.PI * 2);
    const len = rng.int(30, 80);
    const r = rng.range(0.7, 1.4);
    for (let s = 0; s < len; s++) {
      if (distTo(x, y) > SAFE_RADIUS + 2) carve(x, y, r);
      a += rng.range(-0.35, 0.35);
      x = Math.max(3, Math.min(W - 4, x + Math.cos(a)));
      y = Math.max(3, Math.min(H - 4, y + Math.sin(a) * 0.75));
    }
  }

  // 3. 矿脉与岩浆
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      const t = tiles[i];
      const z = zone[i];
      if (t === B.AIR) continue;
      if ((t === B.STONE || t === B.DIRT || t === B.GRANITE) && nOre.fbm(x * 0.22, y * 0.22, 2) > 0.73) tiles[i] = B.GOLD;
      else if (z >= 1 && (t === B.GRANITE || t === B.STONE) && nGem.fbm(x * 0.25, y * 0.25, 2) > 0.79) tiles[i] = B.GEM;
      else if (z === 3 && nLava.fbm(x * 0.2, y * 0.2, 2) > 0.76) tiles[i] = B.LAVA;
    }
  }
  // 洞穴底部的岩浆池
  for (let y = 1; y < H - 1; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      if (zone[i] < 2 || tiles[i] !== B.AIR) continue;
      if (isSolid(tiles[idx(x, y + 1)]) && nLava.fbm(x * 0.15 + 9, y * 0.15, 2) > 0.6) tiles[i] = B.LAVA;
    }
  }

  // 边界基岩
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) tiles[idx(x, y)] = B.BEDROCK;
  }

  // 4. 预制房间
  const rects = [];
  const fits = (x0, y0, x1, y1) => x0 >= 3 && y0 >= 3 && x1 < W - 3 && y1 < H - 3
    && !rects.some(r => x0 <= r[2] + 2 && x1 >= r[0] - 2 && y0 <= r[3] + 2 && y1 >= r[1] - 2);
  const fill = (x0, y0, x1, y1, t) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tiles[idx(x, y)] = t;
  };

  // 出生点：一个小石室，玩家需要自己挖出去
  const sx = spawn.x;
  const sy = spawn.y;
  fill(sx - 5, sy - 3, sx + 5, sy + 2, B.STONE);
  fill(sx - 4, sy - 2, sx + 4, sy, B.AIR);
  fill(sx + 2, sy + 1, sx + 4, sy + 1, B.BEDROCK);
  rects.push([sx - 5, sy - 3, sx + 5, sy + 2]);
  const startPortal = { tx: sx + 3, ty: sy, start: true };
  const playerSpawn = { x: sx - 2, y: sy };
  const torches = [{ x: sx, y: sy - 2, permanent: true }];

  // 撤离传送门：分布在三个方向的远处
  const exits = [];
  const base = rng.range(0, Math.PI * 2);
  for (let k = 0; k < 3; k++) {
    for (let tries = 0; tries < 20; tries++) {
      const a = base + (k * Math.PI * 2) / 3 + rng.range(-0.5, 0.5);
      const dist = rng.range(34, 46);
      const x = Math.round(Math.max(7, Math.min(W - 8, sx + Math.cos(a) * dist)));
      const y = Math.round(Math.max(7, Math.min(H - 7, sy + Math.sin(a) * dist * 0.75)));
      if (distTo(x, y) < 26 || !fits(x - 3, y - 3, x + 3, y + 1)) continue;
      fill(x - 3, y - 3, x + 3, y + 1, B.STONE);
      fill(x - 2, y - 2, x + 2, y, B.AIR);
      fill(x - 3, y + 1, x + 3, y + 1, B.BEDROCK);
      rects.push([x - 3, y - 3, x + 3, y + 1]);
      exits.push({ tx: x, ty: y, start: false });
      break;
    }
  }

  // 宝库：宝库石墙围成的密室，里面有宝箱
  const chests = [];
  const vaultCount = rng.int(5, 7);
  for (let k = 0, tries = 0; k < vaultCount && tries < 300; tries++) {
    const x0 = rng.int(4, W - 11);
    const y0 = rng.int(4, H - 9);
    const z = zone[idx(x0 + 3, y0 + 2)];
    if (z < 1 || !fits(x0, y0, x0 + 6, y0 + 4)) continue;
    fill(x0, y0, x0 + 6, y0 + 4, B.VAULT);
    fill(x0 + 1, y0 + 1, x0 + 5, y0 + 3, B.AIR);
    rects.push([x0, y0, x0 + 6, y0 + 4]);
    chests.push({ tx: x0 + 3, ty: y0 + 3, zone: z });
    if (rng.chance(0.5)) chests.push({ tx: x0 + (rng.chance(0.5) ? 1 : 5), ty: y0 + 3, zone: z });
    k++;
  }

  // 怪物巢穴：较大的洞室，里面有沉睡的怪物
  const nests = [];
  const nestCount = rng.int(3, 4);
  for (let k = 0, tries = 0; k < nestCount && tries < 300; tries++) {
    const cx = rng.int(8, W - 9);
    const cy = rng.int(6, H - 7);
    const z = zone[idx(cx, cy)];
    if (z < 2 || !fits(cx - 6, cy - 3, cx + 6, cy + 3)) continue;
    for (let y = cy - 3; y <= cy + 3; y++) {
      for (let x = cx - 6; x <= cx + 6; x++) {
        const inEllipse = ((x - cx) / 6) ** 2 + ((y - cy) / 3) ** 2;
        if (inEllipse <= 1) tiles[idx(x, y)] = y >= cy + 2 ? B.STONE : B.AIR;
      }
    }
    rects.push([cx - 6, cy - 3, cx + 6, cy + 3]);
    const pool = MONSTER_ORDER.filter(m => MONSTERS[m].z <= z && MONSTERS[m].z >= 1);
    const n = rng.int(3, 4);
    for (let i = 0; i < n; i++) nests.push({ type: rng.pick(pool), tx: cx - 3 + i * 2, ty: cy + 1 });
    chests.push({ tx: cx, ty: cy + 1, zone: Math.min(3, z + 1) });
    k++;
  }

  // 5. 校验：出口必须能在不挖晶岩、基岩的情况下到达
  const passable = t => t !== B.BEDROCK && t !== B.CRYSTAL;
  const seen = new Uint8Array(W * H);
  const q = [idx(playerSpawn.x, playerSpawn.y)];
  seen[q[0]] = 1;
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    const x = c % W;
    const y = (c / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = idx(x + dx, y + dy);
      if (!inside(x + dx, y + dy) || seen[n] || !passable(tiles[n])) continue;
      seen[n] = 1;
      q.push(n);
    }
  }
  const valid = exits.length === 3 && exits.every(e => seen[idx(e.tx, e.ty)]) && chests.length >= 4;

  return {
    W, H, tiles, zone, spawn, playerSpawn, startPortal, exits, chests, nests, torches, valid,
  };
}
