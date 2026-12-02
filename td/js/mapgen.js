'use strict';

// 地图生成：
//   路线型 —— 随机途经点 + 柏林噪声代价的 A* 串联，路径不允许自我贴边；可选第二入口在中段汇合
//   迷宫型 —— 元胞自动机生成岩石/水池团块，BFS 校验连通，玩家自行用塔围出迷宫
// 每种都会多次尝试并打分，选出第一张合格（或分数最高）的地图。

const MAP_W = 20;
const MAP_H = 12;
const T_GROUND = 0;
const T_PATH = 1;
const T_BLOCK = 2;
const T_POOL = 3;
const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const OUTWARD = { L: [-1, 0], R: [1, 0], T: [0, -1], B: [0, 1] };

const inMap = (x, y) => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
const cid = (x, y) => y * MAP_W + x;
const isEdge = (x, y) => x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1;
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function astar(start, isGoal, heuristic, passable, cost, goalBypass = false) {
  const N = MAP_W * MAP_H;
  const g = new Float64Array(N).fill(Infinity);
  const f = new Float64Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const s = cid(start.x, start.y);
  g[s] = 0;
  f[s] = heuristic(start.x, start.y);
  const open = [s];
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[bi]]) bi = i;
    const cur = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % MAP_W;
    const cy = (cur / MAP_W) | 0;
    if (cur !== s && isGoal(cx, cy)) {
      const out = [];
      for (let k = cur; k !== s; k = came[k]) out.push({ x: k % MAP_W, y: (k / MAP_W) | 0 });
      return out.reverse();
    }
    for (const [dx, dy] of DIR4) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inMap(nx, ny)) continue;
      const n = cid(nx, ny);
      if (closed[n]) continue;
      if (!passable(nx, ny) && !(goalBypass && isGoal(nx, ny))) continue;
      const ng = g[cur] + cost(nx, ny);
      if (ng < g[n]) {
        g[n] = ng;
        came[n] = cur;
        f[n] = ng + heuristic(nx, ny);
        open.push(n);
      }
    }
  }
  return null;
}

// 多源 BFS，返回每格到最近目标的步数（不可达为 -1）
function bfsDistances(targets, walkable) {
  const dist = new Int32Array(MAP_W * MAP_H).fill(-1);
  const q = [];
  for (const t of targets) {
    dist[cid(t.x, t.y)] = 0;
    q.push(cid(t.x, t.y));
  }
  for (let h = 0; h < q.length; h++) {
    const cur = q[h];
    const cx = cur % MAP_W;
    const cy = (cur / MAP_W) | 0;
    for (const [dx, dy] of DIR4) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inMap(nx, ny)) continue;
      const n = cid(nx, ny);
      if (dist[n] !== -1 || !walkable(nx, ny)) continue;
      dist[n] = dist[cur] + 1;
      q.push(n);
    }
  }
  return dist;
}

function edgeCell(side, rng) {
  switch (side) {
    case 'L': return { x: 0, y: rng.int(2, MAP_H - 3), side };
    case 'R': return { x: MAP_W - 1, y: rng.int(2, MAP_H - 3), side };
    case 'T': return { x: rng.int(3, MAP_W - 4), y: 0, side };
    default: return { x: rng.int(3, MAP_W - 4), y: MAP_H - 1, side: 'B' };
  }
}

function makeCells() {
  return Array.from({ length: MAP_W * MAP_H }, () => ({ t: T_GROUND, v: 0, o: 0, rune: false, gate: false, cov: 0 }));
}

// ---------- 路线型 ----------

function layoutPath(rng, entrances) {
  const sides = rng.pick([['L', 'R'], ['L', 'R'], ['L', 'R'], ['L', 'R'], ['T', 'R'], ['B', 'R'], ['L', 'T'], ['L', 'B'], ['T', 'B'], ['B', 'T']]);
  const start = edgeCell(sides[0], rng);
  const end = edgeCell(sides[1], rng);
  if (manhattan(start, end) < 8) return null;

  const k = rng.int(3, 5);
  const pts = [];
  for (let t = 0; t < 300 && pts.length < k; t++) {
    const p = { x: rng.int(2, MAP_W - 3), y: rng.int(2, MAP_H - 3) };
    if ([...pts, start, end].every(q => manhattan(p, q) >= 5)) pts.push(p);
  }
  // 按在 起点→终点 方向上的投影排序，加一点抖动避免过于规整
  const ax = end.x - start.x;
  const ay = end.y - start.y;
  const proj = p => ((p.x - start.x) * ax + (p.y - start.y) * ay) / Math.hypot(ax, ay);
  pts.forEach(p => { p.key = proj(p) + rng.range(-2.5, 2.5); });
  pts.sort((a, b) => a.key - b.key);

  const noise = new ValueNoise(rng.int(1, 2147483646));
  const cost = (x, y) => 1 + 7 * noise.fbm(x * 0.3, y * 0.3, 2);
  const onPath = new Uint8Array(MAP_W * MAP_H);
  const path = [{ x: start.x, y: start.y }];
  onPath[cid(start.x, start.y)] = 1;

  const touchesPath = (x, y, allow) => DIR4.some(([dx, dy]) => {
    const nx = x + dx;
    const ny = y + dy;
    return inMap(nx, ny) && onPath[cid(nx, ny)] && !(allow && nx === allow.x && ny === allow.y);
  });

  for (const t of [...pts, end]) {
    const last = t === end;
    if (!last && (onPath[cid(t.x, t.y)] || touchesPath(t.x, t.y))) continue;
    const head = path[path.length - 1];
    const passable = (x, y) => {
      if (onPath[cid(x, y)]) return false;
      if (isEdge(x, y) && !(last && x === end.x && y === end.y)) return false;
      return !touchesPath(x, y, head);
    };
    const seg = astar(head, (x, y) => x === t.x && y === t.y, (x, y) => Math.abs(x - t.x) + Math.abs(y - t.y), passable, cost);
    if (!seg) {
      if (last) return null;
      continue;
    }
    for (const c of seg) {
      path.push(c);
      onPath[cid(c.x, c.y)] = 1;
    }
  }

  const routes = [{ cells: path, side: start.side }];

  if (entrances >= 2) {
    const sideOptions = ['L', 'T', 'B'].filter(s => s !== sides[1]);
    let start2 = null;
    for (let t = 0; t < 30 && !start2; t++) {
      const c = edgeCell(rng.pick(sideOptions), rng);
      if (!onPath[cid(c.x, c.y)] && !touchesPath(c.x, c.y) && manhattan(c, start) >= 6) start2 = c;
    }
    if (!start2) return null;
    const pathIndex = new Map(path.map((c, i) => [cid(c.x, c.y), i]));
    const lo = Math.floor(path.length * 0.3);
    const hi = Math.floor(path.length * 0.7);
    const isGoal = (x, y) => {
      const i = pathIndex.get(cid(x, y));
      return i !== undefined && i >= lo && i <= hi;
    };
    const passable = (x, y) => {
      if (onPath[cid(x, y)] || isEdge(x, y)) return false;
      return DIR4.every(([dx, dy]) => {
        const nx = x + dx;
        const ny = y + dy;
        return !inMap(nx, ny) || !onPath[cid(nx, ny)] || isGoal(nx, ny);
      });
    };
    const seg = astar(start2, isGoal, () => 0, passable, cost, true);
    if (!seg || seg.length < 6) return null;
    const junction = seg[seg.length - 1];
    const branchCells = [{ x: start2.x, y: start2.y }, ...seg.slice(0, -1)];
    for (const c of branchCells) onPath[cid(c.x, c.y)] = 1;
    routes.push({ cells: [...branchCells, ...path.slice(pathIndex.get(cid(junction.x, junction.y)))], side: start2.side });
  }

  return { routes, onPath, start, end };
}

function countTurns(cells) {
  let turns = 0;
  for (let i = 2; i < cells.length; i++) {
    const d1x = cells[i - 1].x - cells[i - 2].x;
    const d1y = cells[i - 1].y - cells[i - 2].y;
    const d2x = cells[i].x - cells[i - 1].x;
    const d2y = cells[i].y - cells[i - 1].y;
    if (d1x !== d2x || d1y !== d2y) turns++;
  }
  return turns;
}

// 计算每个非路径格在 2.5 格半径内能覆盖多少路面
function computeCoverage(cells, onPath) {
  const pathCells = [];
  for (let i = 0; i < onPath.length; i++) if (onPath[i]) pathCells.push({ x: i % MAP_W, y: (i / MAP_W) | 0 });
  let hot = 0;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const c = cells[cid(x, y)];
      if (onPath[cid(x, y)]) continue;
      let cov = 0;
      for (const p of pathCells) if ((p.x - x) ** 2 + (p.y - y) ** 2 <= 6.25) cov++;
      c.cov = cov;
      if (cov >= 10) hot++;
    }
  }
  return hot;
}

function scorePathLayout(L) {
  const main = L.routes[0].cells;
  const len = main.length;
  const turns = countTurns(main);
  const hot = computeCoverage(makeCells(), L.onPath);
  const ok = len >= 34 && len <= 72 && turns >= 6 && hot >= 8;
  const value = Math.min(len, 60) + turns * 2 + hot - Math.max(0, len - 72) * 3;
  return { ok, value, len, turns, hot };
}

function fallbackPathLayout() {
  const onPath = new Uint8Array(MAP_W * MAP_H);
  const cells = [];
  const pts = [[0, 2], [4, 2], [4, 9], [9, 9], [9, 2], [14, 2], [14, 9], [19, 9]];
  for (let i = 0; i < pts.length - 1; i++) {
    let [x, y] = pts[i];
    const [tx, ty] = pts[i + 1];
    while (x !== tx || y !== ty) {
      if (!cells.length || cells[cells.length - 1].x !== x || cells[cells.length - 1].y !== y) cells.push({ x, y });
      x += Math.sign(tx - x);
      y += Math.sign(ty - y);
    }
  }
  cells.push({ x: 19, y: 9 });
  cells.forEach(c => { onPath[cid(c.x, c.y)] = 1; });
  return { routes: [{ cells, side: 'L' }], onPath, start: { x: 0, y: 2, side: 'L' }, end: { x: 19, y: 9, side: 'R' } };
}

// 由格子序列生成像素折线（含棋盘外的进出点），坐标相对棋盘左上角
function routePolyline(cells, inSide, outSide) {
  const pts = cells.map(c => ({ x: (c.x + 0.5) * TILE, y: (c.y + 0.5) * TILE }));
  const [ix, iy] = OUTWARD[inSide];
  const [ox, oy] = OUTWARD[outSide];
  pts.unshift({ x: pts[0].x + ix * TILE, y: pts[0].y + iy * TILE });
  const lp = pts[pts.length - 1];
  pts.push({ x: lp.x + ox * TILE, y: lp.y + oy * TILE });
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { points: pts, cum, length: cum[cum.length - 1] };
}

function generatePathMap(seed, opts = {}) {
  const entrances = opts.entrances || 1;
  let best = null;
  for (let attempt = 0; attempt < 80; attempt++) {
    const L = layoutPath(deriveRng(seed, 'path', entrances, attempt), entrances);
    if (!L) continue;
    const score = scorePathLayout(L);
    if (!best || score.value > best.score.value) best = { L, score };
    if (score.ok) break;
  }
  if (!best) {
    const L = fallbackPathLayout();
    best = { L, score: scorePathLayout(L) };
  }
  const { L } = best;
  const cells = makeCells();
  for (let i = 0; i < cells.length; i++) if (L.onPath[i]) cells[i].t = T_PATH;
  computeCoverage(cells, L.onPath);
  const rng = deriveRng(seed, 'path-deco', entrances);
  decorateGround(cells, rng, opts.theme, (x, y) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) if (inMap(x + dx, y + dy) && L.onPath[cid(x + dx, y + dy)]) return false;
    }
    return true;
  });
  placeRunes(cells, rng, c => c.t === T_GROUND && c.cov >= 7);

  const routes = L.routes.map(r => ({ cells: r.cells, side: r.side, ...routePolyline(r.cells, r.side, L.end.side) }));
  return {
    type: 'path',
    seed,
    theme: opts.theme || 'grass',
    entrances,
    cells,
    routes,
    spawns: L.routes.map(r => ({ x: r.cells[0].x, y: r.cells[0].y, side: r.side })),
    exit: { x: L.end.x, y: L.end.y, side: L.end.side },
    score: best.score,
  };
}

// ---------- 迷宫型 ----------

function layoutMaze(rng, entrances) {
  const N = MAP_W * MAP_H;
  let rock = new Uint8Array(N);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 2; x < MAP_W - 2; x++) rock[cid(x, y)] = rng.chance(0.4) ? 1 : 0;
  }
  // 元胞自动机平滑；越界视为空地，避免岩石全部堆积在边缘
  for (let it = 0; it < 2; it++) {
    const next = new Uint8Array(N);
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((dx || dy) && inMap(x + dx, y + dy)) n += rock[cid(x + dx, y + dy)];
          }
        }
        next[cid(x, y)] = n >= 5 || (rock[cid(x, y)] && n >= 3) ? 1 : 0;
      }
    }
    rock = next;
  }
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) if (x < 2 || x > MAP_W - 3) rock[cid(x, y)] = 0;
  }
  // 额外撒一些小石柱，让中部也有可利用的地形
  for (let i = rng.int(3, 6); i > 0; i--) {
    const x = rng.int(4, MAP_W - 5);
    const y = rng.int(1, MAP_H - 2);
    rock[cid(x, y)] = 1;
    if (rng.chance(0.5)) rock[cid(x + rng.pick([-1, 1]), y)] = 1;
    else rock[cid(x, y + rng.pick([-1, 1]))] = 1;
  }

  const spawns = [{ x: 0, y: rng.int(2, MAP_H - 3), side: 'L' }];
  if (entrances >= 2) {
    for (let t = 0; t < 20 && spawns.length < 2; t++) {
      const side = rng.pick(['L', 'T', 'B']);
      const c = side === 'L' ? { x: 0, y: rng.int(1, MAP_H - 2), side } : { x: rng.int(1, 6), y: side === 'T' ? 0 : MAP_H - 1, side };
      if (manhattan(c, spawns[0]) >= 5) spawns.push(c);
    }
    if (spawns.length < 2) return null;
  }
  const exit = { x: MAP_W - 1, y: rng.int(2, MAP_H - 3), side: 'R' };
  for (const g of [...spawns, exit]) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -2; dx <= 2; dx++) if (inMap(g.x + dx, g.y + dy)) rock[cid(g.x + dx, g.y + dy)] = 0;
    }
  }

  let rocks = 0;
  for (let i = 0; i < N; i++) rocks += rock[i];
  const ratio = rocks / N;
  if (ratio < 0.12 || ratio > 0.32) return null;
  const dist = bfsDistances([exit], (x, y) => !rock[cid(x, y)]);
  if (spawns.some(s => dist[cid(s.x, s.y)] < 0)) return null;
  // 不可达的空地也填成岩石，避免出现无意义的封闭区域
  for (let i = 0; i < N; i++) if (!rock[i] && dist[i] < 0) rock[i] = 1;
  const pathLen = Math.min(...spawns.map(s => dist[cid(s.x, s.y)]));
  return { rock, spawns, exit, pathLen, ratio };
}

function generateMazeMap(seed, opts = {}) {
  const entrances = opts.entrances || 1;
  let best = null;
  for (let attempt = 0; attempt < 80; attempt++) {
    const L = layoutMaze(deriveRng(seed, 'maze', entrances, attempt), entrances);
    if (!L) continue;
    const ok = L.pathLen >= MAP_W + 3;
    const value = L.pathLen - Math.abs(L.ratio - 0.2) * 40 + (ok ? 100 : 0);
    if (!best || value > best.value) best = { L, value, ok };
    if (ok) break;
  }
  if (!best) {
    const rock = new Uint8Array(MAP_W * MAP_H);
    best = { L: { rock, spawns: [{ x: 0, y: 5, side: 'L' }], exit: { x: MAP_W - 1, y: 6, side: 'R' }, pathLen: 20, ratio: 0 }, ok: false };
  }
  const { L } = best;
  const cells = makeCells();
  const rng = deriveRng(seed, 'maze-deco', entrances);
  decorateGround(cells, rng, opts.theme, () => false);
  const poolNoise = new ValueNoise(rng.int(1, 2147483646));
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (!L.rock[cid(x, y)]) continue;
      const c = cells[cid(x, y)];
      c.t = poolNoise.fbm(x * 0.22, y * 0.22, 2) > 0.58 ? T_POOL : T_BLOCK;
      c.o = rng.int(0, 99);
    }
  }
  for (const g of [...L.spawns, L.exit]) cells[cid(g.x, g.y)].gate = true;
  placeRunes(cells, rng, (c, x, y) => c.t === T_GROUND && !c.gate && x > 1 && x < MAP_W - 2);
  return {
    type: 'maze',
    seed,
    theme: opts.theme || 'grass',
    entrances,
    cells,
    routes: [],
    spawns: L.spawns,
    exit: L.exit,
    score: { ok: best.ok, len: L.pathLen, rock: Math.round(L.ratio * 100) },
  };
}

// ---------- 装饰 ----------

function decorateGround(cells, rng, themeName, canObstacle) {
  const theme = TERRAIN_THEMES[themeName || 'grass'];
  const nv = new ValueNoise(rng.int(1, 2147483646));
  const no = new ValueNoise(rng.int(1, 2147483646));
  const np = new ValueNoise(rng.int(1, 2147483646));
  const base = theme.ground.length - (theme.ground.length > 3 ? 1 : 0);
  let blocked = 0;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const c = cells[cid(x, y)];
      c.v = Math.min(base - 1, Math.floor(nv.fbm(x * 0.2, y * 0.2, 2) * base * 1.2));
      if (theme.ground.length > 3 && rng.chance(0.06)) c.v = 3;
      if (c.t !== T_GROUND || !canObstacle(x, y) || blocked > MAP_W * MAP_H * 0.14) continue;
      if (np.fbm(x * 0.3, y * 0.3, 2) > 0.74) {
        c.t = T_POOL;
        blocked++;
      } else if (no.fbm(x * 0.35 + 7, y * 0.35 + 3, 2) > 0.66) {
        c.t = T_BLOCK;
        c.o = rng.int(0, 99);
        blocked++;
      }
    }
  }
}

function placeRunes(cells, rng, eligible) {
  const cand = [];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) if (eligible(cells[cid(x, y)], x, y)) cand.push(cells[cid(x, y)]);
  }
  rng.sample(cand, rng.int(2, 3)).forEach(c => { c.rune = true; });
}

function generateMap(type, seed, opts) {
  return type === 'maze' ? generateMazeMap(seed, opts) : generatePathMap(seed, opts);
}
