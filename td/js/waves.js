'use strict';

// 波次生成：按「难度预算」随机购买怪物组合，并附加词缀
// D 为难度等级（无尽模式下即波次编号）

const waveBudget = D => 5 + 1.9 * D + 0.1 * D * D;
const waveHpMul = D => 1 + 0.11 * (D - 1) + 0.005 * (D - 1) ** 2;

/**
 * opts:
 *   D            难度
 *   poolD        用于决定可出现怪物种类的难度（默认等于 D）
 *   entrances    入口数量
 *   modChance    出现一个词缀的概率
 *   extraMod     出现第二个词缀的概率
 *   boss         首领类型（可选）
 *   bossHpMul    首领生命倍率
 *   hpMul        额外生命倍率
 */
function generateWave(rng, opts) {
  const D = opts.D;
  const poolD = opts.poolD ?? D;
  const entrances = opts.entrances || 1;
  const mods = [];
  const modKeys = Object.keys(WAVE_MODS);
  if (opts.modChance && rng.chance(opts.modChance)) mods.push(rng.pick(modKeys));
  if (mods.length && opts.extraMod && rng.chance(opts.extraMod)) mods.push(rng.pick(modKeys.filter(m => !mods.includes(m))));

  let budget = waveBudget(D);
  if (opts.boss) budget *= 0.45;
  const pool = Object.keys(ENEMIES).filter(k => !ENEMIES[k].boss && ENEMIES[k].minWave <= poolD);

  const spawns = [];
  const maxGroups = D < 3 ? 1 : D < 8 ? 2 : 3;
  const groups = rng.int(1, maxGroups);
  let t = 0;
  let bossTime = 0;
  for (let g = 0; g < groups; g++) {
    const gb = budget / groups;
    const options = pool.filter(k => ENEMIES[k].cost <= gb);
    const type = options.length
      ? rng.weighted(options, k => (ENEMIES[k].minWave >= poolD - 3 ? 2.2 : 1))
      : 'rat';
    const e = ENEMIES[type];
    let count = Math.max(1, Math.round(gb / e.cost));
    if (mods.includes('swarm')) count = Math.round(count * 1.7);
    count = Math.min(count, 45);
    const interval = (e.interval || 0.7) * (mods.includes('swarm') ? 0.7 : 1);
    const entrance = rng.int(0, entrances - 1);
    for (let i = 0; i < count; i++) {
      // 多入口时同组怪物偶尔分流
      const ent = entrances > 1 && rng.chance(0.25) ? rng.int(0, entrances - 1) : entrance;
      spawns.push({ t: t + i * interval, type, entrance: ent });
    }
    t += count * interval + rng.range(1.2, 2.6);
    if (g === 0) bossTime = t;
  }
  if (opts.boss) spawns.push({ t: bossTime, type: opts.boss, entrance: 0, boss: true });
  spawns.sort((a, b) => a.t - b.t);

  let hpMul = waveHpMul(D) * (opts.hpMul || 1);
  if (mods.includes('tough')) hpMul *= 1.35;
  if (mods.includes('swarm')) hpMul *= 0.55;

  const preview = {};
  for (const s of spawns) preview[s.type] = (preview[s.type] || 0) + 1;
  return { D, spawns, mods, hpMul, bossHpMul: opts.bossHpMul || 1, preview, duration: t };
}

// 冒险模式：一场战斗的全部波次
function generateBattleWaves(seed, nodeKey, info) {
  const rng = deriveRng(seed, 'waves', nodeKey);
  const { act, layer, kind, entrances } = info;
  const asc = ascensionEffects(info.asc || 0);
  const count = kind === 'boss' ? 7 : kind === 'elite' ? 6 : 5;
  const waves = [];
  for (let i = 0; i < count; i++) {
    const D = 1 + i * 0.9 + act * 1.0 + layer * 0.35 + (kind === 'elite' ? 0.8 : 0) + (kind === 'boss' ? 0.5 : 0);
    const last = i === count - 1;
    const baseMod = kind === 'elite' ? 0.6 : i >= 2 ? 0.2 + act * 0.1 : 0;
    waves.push(generateWave(rng, {
      D,
      poolD: D + act * 1.5,
      entrances,
      hpMul: (1 + act * 0.08) * asc.hpMul,
      modChance: baseMod + (i >= 1 ? asc.modBonus : 0),
      extraMod: kind === 'elite' ? 0.3 : act >= 2 ? 0.2 : 0,
      boss: kind === 'boss' && last ? RUN_ACTS[act].boss : null,
      bossHpMul: (1 + act * 0.35) * asc.hpMul,
    }));
  }
  return waves;
}

// 无尽模式：第 n 波（从 1 开始）
function generateEndlessWave(seed, n, entrances) {
  const rng = deriveRng(seed, 'endless', n);
  const isBoss = n % 10 === 0;
  return generateWave(rng, {
    D: 0.2 + n * 0.85,
    entrances,
    modChance: n >= 5 ? 0.3 + Math.min(0.4, n * 0.01) : 0,
    extraMod: n >= 15 ? 0.3 : 0,
    boss: isBoss ? BOSS_ORDER[(n / 10 - 1) % BOSS_ORDER.length] : null,
    bossHpMul: 0.6 + (n / 10) * 0.55,
  });
}
