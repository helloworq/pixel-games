'use strict';

// 无界面平衡模拟：用简单的建塔机器人批量跑战斗，统计通关率、各塔的输出效率和漏怪情况。
// 用法（在 game/td 目录下）：node tools/sim.js [--seeds 8] [--cap 30] [--policies mixed,archer] [--only adventure|endless] [--asc 0-5]

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
};
const SEEDS = Number(opt('seeds') || 8);
const CAP = Number(opt('cap') || 30);
const ONLY = opt('only');
const ASC = Number(opt('asc') || 0);
const DT = 0.05;
const MAX_TIME = 6000;

// ---------- 载入游戏脚本（不含界面与音频） ----------
const ctx = vm.createContext({ console, Image: class { addEventListener() {} }, setTimeout: () => 0 });
vm.runInContext('const Sound = { play() {} };', ctx);
for (const f of ['rng', 'assets', 'data', 'mapgen', 'waves', 'battle', 'run']) {
  const file = path.join(__dirname, '..', 'js', `${f}.js`);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
}
const G = vm.runInContext(`({
  Battle, TOWERS, TOWER_ORDER, TILE, Math,
  battleSetup, newRun, applyCard, cardPool, drawCards, deriveRng, generateMap,
  computeBonuses, endlessPickOptions
})`, ctx);
const { TOWERS, TILE } = G;

function seedRandom(n) {
  let a = n >>> 0;
  G.Math.random = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- 建塔机器人 ----------
// 每个策略是一个循环建造的塔种序列；金币先用于建塔，达到目标数量后升级
const POLICIES = {
  mixed: ['archer', 'cannon', 'frost', 'fire', 'tesla', 'archer', 'altar'],
  archer: ['archer'],
  cannon: ['cannon', 'archer'],
  frost: ['frost', 'archer'],
  fire: ['fire', 'archer'],
  tesla: ['tesla'],
  altar: ['tesla', 'archer', 'altar'],
};

function pathSamples(b) {
  const cells = b.isMaze ? b.flowPaths.flat() : b.map.routes.flatMap(r => r.cells);
  return cells.map(c => ({ x: (c.x + 0.5) * TILE, y: (c.y + 0.5) * TILE }));
}

// 返回按价值从高到低排序的候选格
function rankCells(b, type) {
  const T = TOWERS[type];
  const samples = pathSamples(b);
  const radius = T.levels[0].range * TILE;
  const out = [];
  for (let i = 0; i < b.map.cells.length; i++) {
    const cell = b.map.cells[i];
    if (cell.t !== 0 || cell.gate || b.grid[i]) continue;
    const x = i % 20;
    const y = Math.floor(i / 20);
    const cx = (x + 0.5) * TILE;
    const cy = (y + 0.5) * TILE;
    let v;
    if (type === 'altar') {
      v = 0;
      for (const t of b.towers) {
        if (t.type === 'altar' || t.type === 'wall') continue;
        if (Math.hypot(t.cx - cx, t.cy - cy) <= T.levels[0].range * TILE) v++;
      }
      if (!v) continue;
    } else {
      v = samples.reduce((n, s) => n + (Math.hypot(s.x - cx, s.y - cy) <= radius ? 1 : 0), 0);
      if (cell.rune) v += 1.5;
    }
    out.push({ x, y, v });
  }
  return out.sort((p, q) => q.v - p.v);
}

function tryBuild(b, type) {
  for (const c of rankCells(b, type).slice(0, 12)) {
    if (!b.canBuild(type, c.x, c.y)) return b.placeTower(type, c.x, c.y);
  }
  return false;
}

function spend(b, types, st) {
  for (let guard = 0; guard < 40; guard++) {
    const want = 3 + Math.floor(b.waveIndex * 1.1);
    if (b.towers.length < want) {
      let built = false;
      for (let k = 0; k < types.length && !built; k++) {
        const type = types[(st.idx + k) % types.length];
        if (b.gold < b.towerCost(type)) return;
        if (tryBuild(b, type)) {
          built = true;
          st.idx += k + 1;
        }
      }
      if (built) continue;
    }
    const ups = b.towers.filter(t => t.type !== 'wall' && b.upgradeCost(t) !== null);
    if (!ups.length) return;
    ups.sort((p, q) => p.level - q.level || q.kills - p.kills);
    const t = ups[0];
    if (b.gold < b.upgradeCost(t)) return;
    b.upgradeTower(t, b.needsBranch(t) ? Math.floor(Math.random() * 2) : 0);
  }
}

const towerKey = t => (t.branch ? `${t.type}#${t.branch}` : t.type);

function playBattle(b, types, cap = Infinity) {
  const dmg = {};
  const leakByType = {};
  const origDamage = b.damage.bind(b);
  b.damage = (e, a, k, src, s) => {
    const d = origDamage(e, a, k, src, s);
    if (src) dmg[towerKey(src)] = (dmg[towerKey(src)] || 0) + d;
    return d;
  };
  const origLeak = b.leak.bind(b);
  b.leak = e => {
    if (!e.dead) leakByType[e.type] = (leakByType[e.type] || 0) + (e.def.leak || 1);
    origLeak(e);
  };

  const st = { idx: 0 };
  let acc = 0;
  while (b.state === 'playing' && b.time < MAX_TIME) {
    b.update(DT);
    b.paused = false;
    acc += DT;
    if (acc < 0.5) continue;
    acc = 0;
    spend(b, types, st);
    if (b.waves.filter(w => w.cleared).length >= cap) break;
    if (b.waveIndex < Math.min(b.totalWaves, cap) && b.spawningDone && b.enemies.length === 0) b.startNextWave();
  }
  const invested = {};
  const kills = {};
  for (const t of b.towers) {
    const k = towerKey(t);
    invested[k] = (invested[k] || 0) + t.invested;
    kills[k] = (kills[k] || 0) + t.kills;
  }
  return {
    won: b.state === 'won',
    lives: Math.max(0, b.lives),
    cleared: b.waves.filter(w => w.cleared).length,
    dmg, invested, kills, leakByType,
  };
}

// ---------- 场景 ----------
function adventureBattle(policy, act, kind, layer, seedIdx) {
  seedRandom(seedIdx * 7919 + act * 31 + layer);
  const seed = `SIM${seedIdx}`;
  const run = G.newRun(seed, ASC);
  run.unlocked = [...G.TOWER_ORDER];
  run.act = act;
  // 模拟玩家在前面的章节里已经拿到的遗物和强化
  const rng = G.deriveRng(seed, 'gear', act);
  for (const c of G.drawCards(rng, G.cardPool(run, ['perk']), act * 3)) G.applyCard(run, c);
  for (const c of G.drawCards(rng, G.cardPool(run, ['relic']), act * 2)) G.applyCard(run, c);
  const node = { id: `${layer}-0`, layer, type: kind };
  const setup = G.battleSetup(run, node);
  const b = new G.Battle({
    map: setup.map, mode: 'run', waves: setup.waves, seed, lives: run.lives, maxLives: run.maxLives,
    startGold: setup.startGold, towers: run.unlocked, bonuses: setup.bonuses,
  });
  return playBattle(b, POLICIES[policy]);
}

function endlessBattle(policy, mapType, seedIdx) {
  seedRandom(seedIdx * 104729 + 13);
  const seed = `END${seedIdx}`;
  const theme = G.deriveRng(seed, 'theme').pick(['grass', 'cave', 'hell']);
  const map = G.generateMap(mapType, `ENDLESS|${seed}`, { theme, entrances: 1 });
  const owned = { perks: [], relics: [] };
  const b = new G.Battle({
    map, mode: 'endless', seed, lives: 20, maxLives: 20, startGold: 250, towers: G.TOWER_ORDER,
    bonuses: G.computeBonuses([], []),
    onWaveCleared: (n, bt) => {
      if (n % 5 !== 0) return;
      const options = G.endlessPickOptions(seed, n, owned);
      if (!options.length) return;
      const card = options[0];
      if (card.kind === 'perk') owned.perks.push(card.key);
      else {
        owned.relics.push(card.key);
        if (card.key === 'fortress') { bt.maxLives += 5; bt.lives += 5; }
        if (card.key === 'crown') { bt.maxLives = Math.max(5, bt.maxLives - 4); bt.lives = Math.min(bt.lives, bt.maxLives); }
      }
      bt.setBonuses(G.computeBonuses(owned.relics, owned.perks));
    },
  });
  return playBattle(b, POLICIES[policy], CAP);
}

// ---------- 汇总输出 ----------
const sum = (obj, extra) => { for (const [k, v] of Object.entries(extra)) obj[k] = (obj[k] || 0) + v; };
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
const pad = (s, n) => String(s).padEnd(n);
const totals = { dmg: {}, invested: {}, kills: {}, leakByType: {} };
const collect = r => { for (const k of Object.keys(totals)) sum(totals[k], r[k]); };

const policyNames = (opt('policies') || Object.keys(POLICIES).join(',')).split(',');
const t0 = Date.now();

if (ONLY !== 'endless') {
  const scenarios = [];
  for (let act = 0; act < 3; act++) {
    scenarios.push({ act, kind: 'battle', layer: 2 }, { act, kind: 'elite', layer: 3 }, { act, kind: 'boss', layer: 5 });
  }
  console.log(`\n== 冒险模式单场战斗（${SEEDS} 个种子，格式：通关率 / 平均剩余生命）==`);
  const kindName = { battle: '普通', elite: '精英', boss: '首领' };
  console.log(pad('策略', 8) + scenarios.map(s => pad(`${s.act + 1}章${kindName[s.kind]}`, 14)).join(''));
  for (const p of policyNames) {
    let line = pad(p, 8);
    for (const s of scenarios) {
      let wins = 0;
      let lives = 0;
      for (let i = 0; i < SEEDS; i++) {
        const r = adventureBattle(p, s.act, s.kind, s.layer, i);
        if (r.won) wins++;
        lives += r.lives;
        collect(r);
      }
      line += pad(`${pct(wins, SEEDS)} / ${(lives / SEEDS).toFixed(1)}`, 14);
    }
    console.log(line);
  }
}

if (ONLY !== 'adventure') {
  console.log(`\n== 无尽模式（上限 ${CAP} 波，格式：平均清除波数 / 达到上限比例）==`);
  console.log(pad('策略', 8) + pad('路线地图', 16) + pad('迷宫地图', 16));
  for (const p of policyNames) {
    let line = pad(p, 8);
    for (const type of ['path', 'maze']) {
      let waves = 0;
      let capped = 0;
      for (let i = 0; i < SEEDS; i++) {
        const r = endlessBattle(p, type, i);
        waves += r.cleared;
        if (r.cleared >= CAP) capped++;
        collect(r);
      }
      line += pad(`${(waves / SEEDS).toFixed(1)} / ${pct(capped, SEEDS)}`, 16);
    }
    console.log(line);
  }
}

const totalDmg = Object.values(totals.dmg).reduce((a, b) => a + b, 0) || 1;
console.log('\n== 各塔输出（所有模拟汇总）==');
console.log(pad('塔', 18) + pad('伤害占比', 10) + pad('击杀数', 10) + pad('每百金币伤害', 14));
for (const k of Object.keys(totals.invested).sort()) {
  const perGold = Math.round(((totals.dmg[k] || 0) / totals.invested[k]) * 100);
  console.log(pad(k, 18) + pad(pct(totals.dmg[k] || 0, totalDmg), 10) + pad(totals.kills[k] || 0, 10) + pad(perGold, 14));
}

console.log('\n== 漏怪来源（扣除生命总数）==');
const leaks = Object.entries(totals.leakByType).sort((a, b) => b[1] - a[1]);
console.log(leaks.length ? leaks.map(([k, v]) => `${k}:${v}`).join('  ') : '无');

console.log(`\n用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
