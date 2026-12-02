'use strict';

// 冒险模式（Roguelike）的局外状态：章节节点图、奖励、商店、事件、存档

const SAVE_KEY = 'td-roguelike-run';
const META_KEY = 'td-meta';
const ACT_LAYERS = 6;

const Storage = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch { /* 隐私模式等情况下忽略 */ }
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch { /* 忽略 */ }
  },
};

function loadMeta() {
  return Object.assign({ runs: 0, wins: 0, bestAct: 0, asc: 0, endless: { path: 0, maze: 0 } }, Storage.get(META_KEY, {}));
}

function saveMeta(meta) {
  Storage.set(META_KEY, meta);
}

function newRun(seed, asc = 0) {
  const lives = ascensionEffects(asc).startLives;
  return {
    version: 1,
    seed,
    asc,
    act: 0,
    pos: null,
    visited: [],
    lives,
    maxLives: lives,
    gems: 30,
    unlocked: [...STARTING_TOWERS],
    perks: [],
    relics: [],
    seenEvents: [],
    shopBought: {},
    done: {},
    stats: { battles: 0, kills: 0, elites: 0 },
  };
}

function saveRun(run) {
  Storage.set(SAVE_KEY, run);
}

function loadRun() {
  const r = Storage.get(SAVE_KEY, null);
  return r && r.version === 1 ? r : null;
}

function clearRun() {
  Storage.remove(SAVE_KEY);
}

// ---------- 章节节点图 ----------
function generateActMap(seed, act) {
  const rng = deriveRng(seed, 'actmap', act);
  const layers = [];
  for (let L = 0; L < ACT_LAYERS; L++) {
    const last = L === ACT_LAYERS - 1;
    const n = last ? 1 : L === 0 ? rng.int(2, 3) : rng.int(2, 4);
    const arr = [];
    for (let i = 0; i < n; i++) {
      let type;
      if (last) type = 'boss';
      else if (L === 0) type = 'battle';
      else if (L === ACT_LAYERS - 2) type = 'rest';
      else {
        type = rng.weighted(['battle', 'elite', 'event', 'shop', 'rest'], k => ({
          battle: 40, elite: L >= 2 ? 16 : 0, event: 24, shop: 12, rest: L >= 2 ? 6 : 0,
        })[k]);
      }
      arr.push({ id: `${L}-${i}`, layer: L, index: i, type, x: last ? 0.5 : (i + 1) / (n + 1) + rng.range(-0.035, 0.035), next: [] });
    }
    layers.push(arr);
  }
  // 每章至少有一个商店
  const mids = layers.slice(1, ACT_LAYERS - 2).flat();
  if (!mids.some(n => n.type === 'shop')) {
    const cand = mids.filter(n => n.type !== 'elite');
    rng.pick(cand.length ? cand : mids).type = 'shop';
  }

  for (let L = 0; L < ACT_LAYERS - 1; L++) {
    const A = layers[L];
    const B = layers[L + 1];
    const byDist = x => B.slice().sort((p, q) => Math.abs(p.x - x) - Math.abs(q.x - x));
    for (const a of A) {
      const s = byDist(a.x);
      a.next.push(s[0].id);
      if (s[1] && rng.chance(0.45)) a.next.push(s[1].id);
    }
    for (const b of B) {
      if (A.some(a => a.next.includes(b.id))) continue;
      A.slice().sort((p, q) => Math.abs(p.x - b.x) - Math.abs(q.x - b.x))[0].next.push(b.id);
    }
  }
  const nodes = {};
  for (const n of layers.flat()) nodes[n.id] = n;
  return { act, layers, nodes };
}

function availableNodes(run, actMap) {
  if (run.pos === null) return actMap.layers[0].map(n => n.id);
  return actMap.nodes[run.pos].next.slice();
}

// ---------- 战斗配置 ----------
function battleSetup(run, node) {
  const act = run.act;
  const key = `${act}:${node.id}`;
  const rng = deriveRng(run.seed, 'battle', key);
  // 首领战固定使用路线地图
  const type = node.type === 'boss' ? 'path' : rng.chance(0.58) ? 'path' : 'maze';
  let entrances = 1;
  if (node.type !== 'boss' && (rng.chance(act * 0.25) || (node.type === 'elite' && rng.chance(0.4)))) entrances = 2;
  const map = generateMap(type, `${run.seed}|${key}`, { theme: RUN_ACTS[act].theme, entrances });
  const asc = ascensionEffects(run.asc || 0);
  const waves = generateBattleWaves(run.seed, key, { act, layer: node.layer, kind: node.type, entrances: map.spawns.length, asc: run.asc || 0 });
  const bonuses = computeBonuses(run.relics, run.perks);
  const baseGold = 200 + act * 100 + (type === 'maze' ? 80 : 0);
  return { map, waves, bonuses, startGold: Math.round(baseGold * asc.goldMul) + bonuses.startGold };
}

// ---------- 奖励 ----------
function cardInfo(card) {
  if (card.kind === 'unlock') {
    const T = TOWERS[card.key];
    return { icon: T.spr, title: `解锁：${T.name}`, desc: T.desc, tag: '新防御塔', color: '#80ff80' };
  }
  if (card.kind === 'perk') {
    const P = PERKS[card.key];
    return { icon: TOWERS[P.tower].spr, title: `强化：${P.name}`, desc: P.desc, tag: TOWERS[P.tower].name, color: '#ffb060' };
  }
  const R = RELICS[card.key];
  return { icon: R.icon, title: R.name, desc: R.desc, tag: '遗物', color: '#c0a0ff' };
}

function cardPool(run, kinds = ['unlock', 'perk', 'relic']) {
  const pool = [];
  if (kinds.includes('unlock')) {
    for (const k of TOWER_ORDER) if (!run.unlocked.includes(k)) pool.push({ kind: 'unlock', key: k, w: 3 });
  }
  if (kinds.includes('perk')) {
    for (const [k, p] of Object.entries(PERKS)) {
      if (!run.perks.includes(k) && run.unlocked.includes(p.tower) && (!p.also || run.unlocked.includes(p.also))) pool.push({ kind: 'perk', key: k, w: 2 });
    }
  }
  if (kinds.includes('relic')) {
    for (const k of Object.keys(RELICS)) if (!run.relics.includes(k)) pool.push({ kind: 'relic', key: k, w: 1.2 });
  }
  return pool;
}

function drawCards(rng, pool, n) {
  const out = [];
  const left = pool.slice();
  while (out.length < n && left.length) {
    const c = rng.weighted(left, x => x.w);
    out.push({ kind: c.kind, key: c.key });
    left.splice(left.indexOf(c), 1);
  }
  return out;
}

function battleRewards(run, node) {
  const rng = deriveRng(run.seed, 'reward', run.act, node.id);
  const gems = node.type === 'boss' ? rng.int(70, 90) : node.type === 'elite' ? rng.int(40, 52) : rng.int(18, 26);
  let options;
  if (node.type === 'boss' || node.type === 'elite') {
    const relics = drawCards(rng, cardPool(run, ['relic']), 1);
    options = relics.concat(drawCards(rng, cardPool(run).filter(c => !relics.some(r => r.key === c.key)), 2));
  } else {
    options = drawCards(rng, cardPool(run), 3);
  }
  return { gems, options };
}

// 获得卡牌（解锁 / 强化 / 遗物），返回描述
function applyCard(run, card) {
  if (card.kind === 'unlock') {
    if (!run.unlocked.includes(card.key)) run.unlocked.push(card.key);
  } else if (card.kind === 'perk') {
    if (!run.perks.includes(card.key)) run.perks.push(card.key);
  } else {
    if (!run.relics.includes(card.key)) {
      run.relics.push(card.key);
      if (card.key === 'fortress') {
        run.maxLives += 5;
        run.lives += 5;
      } else if (card.key === 'crown') {
        run.maxLives = Math.max(5, run.maxLives - 4);
        run.lives = Math.min(run.lives, run.maxLives);
      }
    }
  }
  return cardInfo(card).title;
}

// ---------- 商店 ----------
function shopStock(run, node) {
  const rng = deriveRng(run.seed, 'shop', run.act, node.id);
  const items = [];
  for (const c of drawCards(rng, cardPool(run, ['relic']), 3)) items.push({ ...c, price: rng.int(55, 80) });
  for (const c of drawCards(rng, cardPool(run, ['perk']), 2)) items.push({ ...c, price: rng.int(38, 52) });
  const unlock = drawCards(rng, cardPool(run, ['unlock']), 1)[0];
  if (unlock) items.push({ ...unlock, price: 65 });
  items.push({ kind: 'heal', key: 'heal', price: 25 });
  const mul = ascensionEffects(run.asc || 0).shopMul;
  if (mul !== 1) for (const it of items) it.price = Math.round(it.price * mul);
  return items;
}

// ---------- 事件 ----------
function pickEvent(run, node) {
  const rng = deriveRng(run.seed, 'event', run.act, node.id);
  let candidates = EVENTS.map((_, i) => i).filter(i => !run.seenEvents.includes(i));
  if (!candidates.length) candidates = EVENTS.map((_, i) => i);
  return rng.pick(candidates);
}

function eventContext(run, rng) {
  return {
    rng,
    run,
    loseLives(n) { run.lives = Math.max(1, run.lives - n); },
    heal(n) { run.lives = Math.min(run.maxLives, run.lives + n); },
    gainRelic() {
      const c = drawCards(rng, cardPool(run, ['relic']), 1)[0];
      if (!c) { run.gems += 40; return '你已拥有所有遗物，获得 40 魂晶。'; }
      return `获得遗物：${applyCard(run, c)}`;
    },
    gainPerk() {
      const c = drawCards(rng, cardPool(run, ['perk']), 1)[0];
      if (!c) { run.gems += 30; return '没有可用的强化了，获得 30 魂晶。'; }
      return `获得${applyCard(run, c)}`;
    },
    gainUnlock() {
      const c = drawCards(rng, cardPool(run, ['unlock']), 1)[0];
      return c ? `${applyCard(run, c)}！` : null;
    },
  };
}

function restPerkOptions(run, node) {
  return drawCards(deriveRng(run.seed, 'rest', run.act, node.id), cardPool(run, ['perk', 'unlock']), 3);
}

// ---------- 无尽模式的阶段奖励 ----------
function endlessPickOptions(seed, wave, owned) {
  const rng = deriveRng(seed, 'endless-pick', wave);
  const pseudoRun = { unlocked: TOWER_ORDER, perks: owned.perks, relics: owned.relics };
  return drawCards(rng, cardPool(pseudoRun, ['perk', 'relic']), 3);
}
