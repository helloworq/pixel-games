'use strict';

// ---------- 防御塔 ----------
// range 以格为单位；rate 为每秒攻击次数；kind: physical 受护甲影响，magic 受魔抗影响
const TOWERS = {
  archer: {
    name: '弓箭塔', spr: tile(11, 28), cost: 50, kind: 'physical', air: true, color: '#e8d8a0',
    desc: '射速快的单体物理攻击，可以攻击空中单位。',
    levels: [
      { dmg: 12, rate: 1.4, range: 3.2 },
      { dmg: 21, rate: 1.6, range: 3.5, cost: 60 },
      { dmg: 36, rate: 1.9, range: 3.8, cost: 110 },
    ],
    branches: [
      { key: 'ranger', name: '游侠', desc: '射速大幅提升，擅长对付成群的小怪。', stats: { dmg: 28, rate: 3.0, range: 3.8 } },
      { key: 'sniper', name: '狙击手', desc: '射程极远、伤害极高，无视 6 点护甲，默认优先攻击最强的敌人。', stats: { dmg: 110, rate: 0.8, range: 5.2, armorPen: 6 }, target: 'strong' },
    ],
  },
  cannon: {
    name: '投石塔', spr: tile(12, 27), cost: 80, kind: 'physical', air: false, color: '#c0a080',
    desc: '抛出巨石造成范围物理伤害，无法攻击空中单位。',
    levels: [
      { dmg: 27, rate: 0.55, range: 3.0, splash: 0.9 },
      { dmg: 48, rate: 0.6, range: 3.2, splash: 1.0, cost: 90 },
      { dmg: 80, rate: 0.65, range: 3.5, splash: 1.1, cost: 150 },
    ],
    branches: [
      { key: 'siege', name: '攻城炮', desc: '巨型炮弹，大范围高伤害，25% 几率眩晕敌人 0.8 秒。', stats: { dmg: 135, rate: 0.6, range: 3.5, splash: 1.3, stunChance: 0.25, stunDur: 0.8 } },
      { key: 'flak', name: '高射炮', desc: '射速更快，并且可以攻击空中单位。', stats: { dmg: 58, rate: 1.1, range: 3.8, splash: 1.0, air: true } },
    ],
  },
  frost: {
    name: '冰霜泉', spr: tile(11, 21), anim: [tile(11, 21), tile(11, 22)], cost: 70, kind: 'magic', air: true, color: '#80e0ff',
    desc: '发射冰球造成小范围魔法伤害并减速敌人。',
    levels: [
      { dmg: 5, rate: 0.9, range: 2.8, splash: 0.6, slow: 0.35 },
      { dmg: 9, rate: 1.0, range: 3.0, splash: 0.7, slow: 0.45, cost: 80 },
      { dmg: 15, rate: 1.1, range: 3.2, splash: 0.8, slow: 0.55, cost: 120 },
    ],
    branches: [
      { key: 'blizzard', name: '暴风雪', desc: '大范围的冰霜风暴，同时减速一大片敌人。', stats: { dmg: 13, rate: 1.1, range: 3.6, splash: 1.4, slow: 0.5 } },
      { key: 'permafrost', name: '永冻', desc: '极强的减速，并且有 12% 几率将敌人冻结 0.8 秒。', stats: { dmg: 22, rate: 0.9, range: 3.2, splash: 0.8, slow: 0.65, stunChance: 0.12, stunDur: 0.8 } },
    ],
  },
  fire: {
    name: '烈焰火盆', spr: tile(12, 13), anim: [13, 14, 15, 16, 17, 18, 19, 20].map(c => tile(12, c)), cost: 90, kind: 'magic', air: false, color: '#ff9040',
    desc: '持续灼烧周围所有地面敌人，并附加燃烧伤害。',
    levels: [
      { dmg: 7, rate: 2, range: 1.7, burn: 7 },
      { dmg: 13, rate: 2, range: 1.9, burn: 12, cost: 100 },
      { dmg: 21, rate: 2, range: 2.1, burn: 18, cost: 160 },
    ],
    branches: [
      { key: 'inferno', name: '炼狱', desc: '灼烧伤害大幅提高，是对付高血量地面敌人的利器。', stats: { dmg: 30, rate: 2, range: 2.1, burn: 32 } },
      { key: 'dragon', name: '龙息', desc: '射程更远，并且可以灼烧空中单位。', stats: { dmg: 15, rate: 2, range: 2.8, burn: 16, air: true } },
    ],
  },
  tesla: {
    name: '雷符石', spr: tile(12, 26), cost: 110, kind: 'magic', air: true, color: '#a0e8ff',
    desc: '释放连锁闪电，在多个敌人之间弹射。',
    levels: [
      { dmg: 24, rate: 0.8, range: 3.0, chain: 3 },
      { dmg: 40, rate: 0.9, range: 3.2, chain: 4, cost: 120 },
      { dmg: 66, rate: 1.0, range: 3.4, chain: 5, cost: 180 },
    ],
    branches: [
      { key: 'storm', name: '雷暴', desc: '闪电可以连续弹射 8 次，适合大群敌人。', stats: { dmg: 50, rate: 1.0, range: 3.6, chain: 8 } },
      { key: 'smite', name: '天罚', desc: '单次伤害极高，并且眩晕首个目标 0.5 秒。', stats: { dmg: 135, rate: 0.75, range: 3.4, chain: 3, stunChance: 1, stunDur: 0.5 } },
    ],
  },
  altar: {
    name: '黄金祭坛', spr: tile(12, 23), cost: 100, kind: 'support', air: false, color: '#ffe070',
    desc: '不攻击。提升范围内其他塔的伤害（不叠加，取最高）。',
    levels: [
      { range: 1.6, buff: 0.15 },
      { range: 1.6, buff: 0.25, cost: 110 },
      { range: 2.3, buff: 0.35, cost: 160 },
    ],
    branches: [
      { key: 'war', name: '战争祭坛', desc: '范围内的塔伤害 +50%。', stats: { range: 2.3, buff: 0.5 } },
      { key: 'fortune', name: '丰饶祭坛', desc: '范围内的塔伤害 +30%、攻速 +20%，击杀额外获得 2 金币。', stats: { range: 2.3, buff: 0.3, haste: 0.2, tithe: true } },
    ],
  },
  wall: {
    name: '石墙', spr: tile(17, 8), cost: 6, kind: 'wall', air: false, color: '#aaaaaa', mazeOnly: true,
    desc: '廉价的障碍物，只用来拉长敌人的路线（仅迷宫地图）。',
    levels: [{ range: 0 }],
  },
};

const TOWER_ORDER = ['archer', 'cannon', 'frost', 'fire', 'tesla', 'altar', 'wall'];
const STARTING_TOWERS = ['archer', 'cannon', 'frost', 'wall'];

// ---------- 敌人 ----------
// speed：格/秒；cost：波次预算价格；leak：漏怪扣除的生命
const ENEMIES = {
  rat: { name: '巨鼠', spr: tile(4, 28), hp: 28, speed: 1.5, bounty: 3, cost: 1, minWave: 1, interval: 0.55, face: -1 },
  jackal: { name: '豺狼', spr: tile(4, 6), hp: 24, speed: 2.3, bounty: 3, cost: 1.3, minWave: 2, interval: 0.45, face: -1 },
  spider: { name: '毒蛛', spr: tile(4, 44), hp: 75, speed: 1.25, bounty: 5, cost: 2.5, minWave: 2, interval: 0.8 },
  bat: { name: '蝙蝠', spr: tile(3, 44), hp: 40, speed: 1.9, bounty: 4, cost: 2, minWave: 4, flying: true, interval: 0.6 },
  orc: { name: '兽人战士', spr: tile(9, 52), hp: 170, speed: 1.0, armor: 4, bounty: 9, cost: 5, minWave: 4, interval: 1.1 },
  shaman: { name: '哥布林巫师', spr: tile(2, 48), hp: 95, speed: 1.1, bounty: 9, cost: 5, minWave: 5, healer: true, interval: 1.2 },
  wasp: { name: '巨蜂', spr: tile(4, 26), hp: 60, speed: 2.4, bounty: 5, cost: 3, minWave: 7, flying: true, interval: 0.5 },
  worm: { name: '巨虫', spr: tile(3, 26), hp: 200, speed: 0.9, bounty: 8, cost: 7, minWave: 6, split: 'larva', interval: 1.4 },
  larva: { name: '幼虫', spr: tile(3, 26), hp: 40, speed: 1.6, bounty: 1, cost: 1, minWave: 999, scale: 0.6 },
  knight: { name: '圣殿骑士', spr: tile(2, 28), hp: 240, speed: 0.95, armor: 9, bounty: 14, cost: 8, minWave: 7, interval: 1.3 },
  hound: { name: '地狱犬', spr: tile(4, 4), hp: 150, speed: 2.1, magicRes: 0.4, bounty: 10, cost: 7, minWave: 8, interval: 0.8 },
  ogre: { name: '巨人', spr: tile(2, 35), hp: 700, speed: 0.7, armor: 5, bounty: 30, cost: 18, minWave: 9, scale: 1.3, leak: 2, interval: 2.2 },
  demon: { name: '炎魔', spr: tile(5, 40), hp: 1000, speed: 0.8, armor: 6, magicRes: 0.3, regen: 0.01, bounty: 50, cost: 30, minWave: 12, scale: 1.35, leak: 3, interval: 3 },
  // 机制型敌人：只会改变自身或同伴的行动，不会攻击防御塔
  boar: { name: '冲锋野猪', spr: tile(4, 3), hp: 110, speed: 1.1, bounty: 6, cost: 4, minWave: 3, sprint: true, interval: 0.9 },
  wraith: { name: '幽魂', spr: tile(8, 3), hp: 120, speed: 1.3, physRes: 0.5, bounty: 9, cost: 6, minWave: 6, interval: 1.0 },
  summoner: { name: '暗影术士', spr: tile(3, 8), hp: 130, speed: 0.9, bounty: 10, cost: 7, minWave: 8, summon: { type: 'rat', n: 2, every: 6, max: 6 }, interval: 1.6 },
  drummer: { name: '战鼓手', spr: tile(9, 3), hp: 160, speed: 0.9, bounty: 10, cost: 7, minWave: 10, drum: { range: 2, haste: 0.3 }, scale: 1.1, interval: 1.5 },
  // 首领
  brood: { name: '蛛后', spr: tile(4, 51), hp: 2600, speed: 0.55, armor: 4, bounty: 200, boss: 'brood', scale: 1.8, leak: 8 },
  lich: { name: '死灵法师', spr: tile(2, 20), hp: 3000, speed: 0.55, armor: 3, magicRes: 0.25, bounty: 250, boss: 'lich', scale: 1.7, leak: 8 },
  dragon: { name: '红龙', spr: tile(9, 54), hp: 4200, speed: 0.5, armor: 7, bounty: 300, boss: 'dragon', flying: true, scale: 2, leak: 10, face: -1 },
};

const BOSS_ORDER = ['brood', 'lich', 'dragon'];

// 波次词缀
const WAVE_MODS = {
  swift: { name: '迅捷', color: '#80ff80', desc: '移动速度 +35%' },
  armored: { name: '重甲', color: '#c0c0c0', desc: '护甲 +4' },
  regen: { name: '再生', color: '#60e060', desc: '每秒回复 1.5% 生命' },
  swarm: { name: '虫群', color: '#ffd060', desc: '数量 +70%，生命 -45%' },
  tough: { name: '坚韧', color: '#ff8080', desc: '生命 +35%' },
  warded: { name: '魔盾', color: '#c080ff', desc: '魔抗 +35%' },
};

// ---------- 强化 ----------
const PERKS = {
  archer_multi: { tower: 'archer', name: '多重箭', desc: '弓箭塔每次额外射出一支箭攻击另一个目标。' },
  archer_pierce: { tower: 'archer', name: '破甲箭头', desc: '弓箭塔无视 6 点护甲。' },
  archer_rapid: { tower: 'archer', name: '速射', desc: '弓箭塔攻速 +30%。' },
  cannon_stun: { tower: 'cannon', name: '震荡巨石', desc: '投石塔命中时 20% 几率眩晕敌人 0.7 秒。' },
  cannon_big: { tower: 'cannon', name: '碎裂巨石', desc: '投石塔溅射范围 +40%。' },
  cannon_air: { tower: 'cannon', name: '高抛弹道', desc: '投石塔可以攻击空中单位。' },
  frost_deep: { tower: 'frost', name: '深度冻结', desc: '冰霜泉减速效果 +15%，持续更久。' },
  frost_shatter: { tower: 'frost', name: '碎冰', desc: '被减速的敌人受到的所有伤害 +20%。' },
  fire_inferno: { tower: 'fire', name: '炼狱之火', desc: '烈焰火盆的燃烧伤害翻倍。' },
  fire_spread: { tower: 'fire', name: '火势蔓延', desc: '烈焰火盆射程 +0.5 格。' },
  tesla_chain: { tower: 'tesla', name: '链路扩展', desc: '雷符石弹射次数 +2。' },
  tesla_overload: { tower: 'tesla', name: '超载', desc: '雷符石伤害 +30%，可以眩晕首个目标 0.3 秒。' },
  altar_haste: { tower: 'altar', name: '迅捷祷言', desc: '黄金祭坛额外提升范围内塔 15% 攻速。' },
  altar_tithe: { tower: 'altar', name: '什一奉献', desc: '黄金祭坛范围内的塔击杀敌人额外获得 2 金币。' },
  // 联动强化：需要同时拥有 also 指定的塔才会出现
  thermal: { tower: 'frost', also: 'fire', name: '冷热交替', desc: '同时被燃烧和减速的敌人，受到的所有伤害 +25%。' },
  tesla_conduct: { tower: 'tesla', also: 'frost', name: '导电冰晶', desc: '雷符石对被减速的敌人伤害 +35%。' },
};

// ---------- 遗物 ----------
const RELICS = {
  pouch: { name: '金币袋', icon: tile(23, 59), desc: '每场战斗开局金币 +60。' },
  interest: { name: '聚宝盆', icon: tile(20, 46), desc: '每波结束获得当前金币 8% 的利息（最多 25）。' },
  fortress: { name: '坚固城门', icon: tile(22, 42), desc: '最大生命 +5，并立即回复 5 生命。' },
  eagle: { name: '鹰眼护符', icon: tile(20, 49), desc: '所有塔射程 +12%。' },
  whetstone: { name: '磨刀石', icon: tile(27, 53), desc: '物理伤害 +20%。' },
  arcane: { name: '奥术宝珠', icon: tile(46, 41), desc: '魔法伤害 +20%。' },
  thrift: { name: '节俭账本', icon: tile(22, 60), desc: '建造花费 -12%。' },
  recycle: { name: '回收契约', icon: tile(24, 49), desc: '出售防御塔返还全部花费。' },
  bounty: { name: '赏金令', icon: tile(25, 58), desc: '击杀赏金 +25%。' },
  medkit: { name: '急救药剂', icon: tile(46, 14), desc: '每场战斗胜利后回复 3 生命。' },
  runestone: { name: '符文石板', icon: tile(26, 51), desc: '符文格的加成翻倍（+40%）。' },
  boots: { name: '迅捷之靴', icon: tile(20, 60), desc: '所有塔攻速 +12%。' },
  snowflake: { name: '霜之结晶', icon: tile(47, 17), desc: '所有减速效果 +30%。' },
  storm: { name: '风暴之瓶', icon: tile(29, 43), desc: '雷符石弹射 +1，投石塔溅射 +20%。' },
  crown: { name: '贪婪之冠', icon: tile(21, 56), desc: '击杀赏金 +40%，但最大生命 -4。' },
  medal: { name: '老兵勋章', icon: tile(22, 48), desc: '升级费用 -20%。' },
  hourglass: { name: '时之沙', icon: tile(24, 59), desc: '提前召唤波次的金币奖励翻倍。' },
  ember: { name: '余烬硬币', icon: tile(26, 53), desc: '正在燃烧的敌人被击杀时，额外获得 3 金币。' },
  rebuild: { name: '拆迁队', icon: tile(27, 58), desc: '出售防御塔后，下一座建造的塔花费减半。' },
};

// 由遗物与强化汇总出战斗用的加成
function computeBonuses(relics, perks) {
  const has = r => relics.includes(r);
  return {
    perks: new Set(perks),
    physMul: has('whetstone') ? 1.2 : 1,
    magicMul: has('arcane') ? 1.2 : 1,
    rangeMul: has('eagle') ? 1.12 : 1,
    rateMul: has('boots') ? 1.12 : 1,
    costMul: has('thrift') ? 0.88 : 1,
    upgradeMul: has('medal') ? 0.8 : 1,
    sellRate: has('recycle') ? 1 : 0.7,
    bountyMul: (has('bounty') ? 1.25 : 1) * (has('crown') ? 1.4 : 1),
    interest: has('interest'),
    runeBonus: has('runestone') ? 0.4 : 0.2,
    slowMul: has('snowflake') ? 1.3 : 1,
    extraChain: has('storm') ? 1 : 0,
    splashMul: has('storm') ? 1.2 : 1,
    startGold: has('pouch') ? 60 : 0,
    earlyMul: has('hourglass') ? 2 : 1,
    emberGold: has('ember') ? 3 : 0,
    rebuild: has('rebuild'),
  };
}

// ---------- 奇遇事件 ----------
// 每个选项的 run(ctx) 返回结果描述；ctx 提供 rng、run 状态与常用操作
const EVENTS = [
  {
    title: '神秘祭坛',
    icon: tile(12, 21),
    text: '一座刻满古老符文的祭坛在黑暗中低语，它渴望着生命的献祭。',
    options: [
      { label: '献上 4 点生命，换取一件遗物', can: ctx => ctx.run.lives > 4, run: ctx => { ctx.loseLives(4); return ctx.gainRelic(); } },
      { label: '离开', run: () => '你转身离开，低语声渐渐消散。' },
    ],
  },
  {
    title: '流浪工匠',
    icon: tile(9, 52),
    text: '一位背着工具箱的矮人工匠向你招手：“只要一点魂晶，我能让你的塔更强。”',
    options: [
      { label: '支付 30 魂晶，获得一项随机强化', can: ctx => ctx.run.gems >= 30, run: ctx => { ctx.run.gems -= 30; return ctx.gainPerk(); } },
      { label: '离开', run: () => '工匠耸了耸肩，继续赶路。' },
    ],
  },
  {
    title: '古老宝箱',
    icon: tile(45, 43),
    text: '路边有一个布满灰尘的宝箱，锁扣上似乎有机关的痕迹。',
    options: [
      {
        label: '撬开它（60% 获得 45 魂晶，40% 失去 3 生命）',
        run: ctx => {
          if (ctx.rng.chance(0.6)) { ctx.run.gems += 45; return '宝箱里装满了闪闪发光的魂晶！获得 45 魂晶。'; }
          ctx.loseLives(3);
          return '机关被触发，毒针刺伤了你。失去 3 生命。';
        },
      },
      { label: '离开', run: () => '谨慎总是没错的。' },
    ],
  },
  {
    title: '迷途旅人',
    icon: tile(2, 28),
    text: '一位受伤的骑士倒在路边，他请求你分享一些补给。',
    options: [
      { label: '分享补给（失去 15 魂晶，回复 6 生命）', can: ctx => ctx.run.gems >= 15, run: ctx => { ctx.run.gems -= 15; ctx.heal(6); return '骑士感激地为你包扎了伤口。回复 6 生命。'; } },
      { label: '向他打听情报（获得 20 魂晶）', run: ctx => { ctx.run.gems += 20; return '骑士告诉你一处藏宝点。获得 20 魂晶。'; } },
    ],
  },
  {
    title: '废弃的塔楼',
    icon: tile(11, 40),
    text: '一座废弃的防御塔矗立在山丘上，图纸似乎还保存完好。',
    options: [
      { label: '研究图纸', run: ctx => ctx.gainUnlock() || (ctx.run.gems += 30, '图纸上的技术你都已掌握。改为变卖零件，获得 30 魂晶。') },
      { label: '离开', run: () => '你没有时间在这里逗留。' },
    ],
  },
  {
    title: '地精赌徒',
    icon: tile(2, 49),
    text: '一个地精晃着骰子：“下注 25 魂晶，赢了翻倍，输了归我！”',
    options: [
      {
        label: '下注 25 魂晶（50% 获得 50 魂晶）',
        can: ctx => ctx.run.gems >= 25,
        run: ctx => {
          ctx.run.gems -= 25;
          if (ctx.rng.chance(0.5)) { ctx.run.gems += 50; return '骰子落定——你赢了！获得 50 魂晶。'; }
          return '地精大笑着收走了你的魂晶。';
        },
      },
      { label: '离开', run: () => '地精嘟囔着“胆小鬼”。' },
    ],
  },
  {
    title: '治愈之泉',
    icon: tile(11, 29),
    text: '清澈的泉水散发着柔和的光芒。',
    options: [
      { label: '饮用泉水（回复 5 生命）', run: ctx => { ctx.heal(5); return '泉水温暖了你的身体。回复 5 生命。'; } },
      { label: '装满水瓶（最大生命 +2）', run: ctx => { ctx.run.maxLives += 2; ctx.run.lives += 2; return '泉水在瓶中闪闪发光。最大生命 +2。'; } },
    ],
  },
];

const RUN_ACTS = [
  { name: '第一章 · 荒野边境', theme: 'grass', boss: 'brood' },
  { name: '第二章 · 幽暗洞窟', theme: 'cave', boss: 'lich' },
  { name: '第三章 · 炼狱深渊', theme: 'hell', boss: 'dragon' },
];

const NODE_TYPES = {
  battle: { name: '战斗', icon: tile(27, 53), color: '#d0d0d0' },
  elite: { name: '精英战斗', icon: tile(5, 40), color: '#ff8060' },
  event: { name: '奇遇', icon: tile(22, 56), color: '#80c0ff' },
  shop: { name: '商店', icon: tile(15, 43), color: '#ffd060' },
  rest: { name: '营地', icon: tile(12, 13), color: '#ffa040' },
  boss: { name: '首领', icon: tile(46, 32), color: '#ff4040' },
};

const GEM_ICON = tile(43, 18);

// ---------- 挑战等级（冒险模式，效果逐级叠加） ----------
const ASC_MAX = 5;
const ASCENSIONS = [
  null,
  { name: '磨砺', desc: '敌人生命 +10%' },
  { name: '拮据', desc: '战斗起始金币 -10%' },
  { name: '坚壁', desc: '敌人生命再 +10%（累计 +20%）' },
  { name: '奸商', desc: '商店价格 +20%' },
  { name: '凶兆', desc: '波次词缀更常出现，起始生命 -3' },
];

function ascensionEffects(level = 0) {
  return {
    hpMul: (level >= 1 ? 1.1 : 1) * (level >= 3 ? 1.1 : 1),
    goldMul: level >= 2 ? 0.9 : 1,
    shopMul: level >= 4 ? 1.2 : 1,
    modBonus: level >= 5 ? 0.15 : 0,
    startLives: level >= 5 ? 17 : 20,
  };
}

// ---------- 主动技能（每场战斗开始时都可用，冷却时间随战斗流逝） ----------
const SKILLS = {
  frost: { name: '寒霜新星', key: 'Q', cd: 45, color: '#80d8ff', desc: '冻结全场敌人：减速 55%（首领 30%），持续 4 秒。' },
  bolt: { name: '天雷', key: 'W', cd: 40, color: '#ffe070', desc: '召唤雷霆，劈中最接近出口的 5 个敌人，造成魔法伤害（随波次增长）。' },
};
const SKILL_ORDER = ['frost', 'bolt'];
