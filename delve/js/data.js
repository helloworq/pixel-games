'use strict';

// ---------- 方块 ----------
// hard：用 1 级挖掘力挖开所需的秒数；tier：需要的镐子等级
const B = { AIR: 0, DIRT: 1, STONE: 2, GRANITE: 3, CRYSTAL: 4, BEDROCK: 5, BRICK: 6, GOLD: 7, GEM: 8, LAVA: 9, VAULT: 10 };

const BLOCKS = [];
BLOCKS[B.AIR] = { name: '空气', solid: false };
BLOCKS[B.DIRT] = { name: '泥土', solid: true, hard: 0.32, tier: 0, spr: tile(13, 37), color: '#7a4a24', natural: true };
BLOCKS[B.STONE] = { name: '岩石', solid: true, hard: 0.7, tier: 0, spr: tile(16, 16), color: '#5a524c', natural: true };
BLOCKS[B.GRANITE] = { name: '花岗岩', solid: true, hard: 1.2, tier: 1, spr: tile(14, 45), color: '#3a3a40', natural: true };
BLOCKS[B.CRYSTAL] = { name: '晶岩', solid: true, hard: 1.6, tier: 2, spr: tile(17, 0), color: '#80b8c0', natural: true };
BLOCKS[B.BEDROCK] = { name: '基岩', solid: true, hard: Infinity, tier: 99, spr: tile(17, 8), color: '#202024' };
BLOCKS[B.BRICK] = { name: '石砖', solid: true, hard: 0.45, tier: 0, spr: tile(16, 12), color: '#b06830' };
BLOCKS[B.GOLD] = { name: '金矿', solid: true, hard: 0.9, tier: 0, spr: tile(16, 16), ore: SPR.coin, color: '#e0b030', natural: true };
BLOCKS[B.GEM] = { name: '宝石矿', solid: true, hard: 1.3, tier: 1, spr: tile(14, 45), ore: SPR.gem, color: '#40e0e0', natural: true };
BLOCKS[B.LAVA] = { name: '岩浆', solid: false, liquid: true, spr: tile(13, 49), color: '#ff5010' };
BLOCKS[B.VAULT] = { name: '宝库石墙', solid: true, hard: 1.4, tier: 1, spr: tile(18, 4), color: '#9a9a9a' };

const isSolid = t => BLOCKS[t].solid;

// ---------- 物品 ----------
// kind：use 可使用 / block 可放置 / treasure 宝藏（计分）/ ammo 弹药 / equip 拾取即装备
const ITEMS = {
  torch: { name: '火把', icon: tile(18, 57), kind: 'use', stack: 10, desc: '插在当前位置，照亮周围约 6 格，持续 4 分钟。' },
  oil: { name: '灯油', icon: tile(46, 11), kind: 'use', stack: 5, desc: '为随身油灯补充 50 灯油。' },
  potion: { name: '治疗药水', icon: tile(25, 2), kind: 'use', stack: 5, desc: '回复 4 点生命。' },
  berry: { name: '浆果', icon: tile(23, 51), kind: 'use', stack: 8, desc: '回复 25 饱食度。' },
  meat: { name: '烤肉', icon: tile(23, 43), kind: 'use', stack: 5, desc: '回复 60 饱食度。' },
  bomb: { name: '炸弹', icon: tile(46, 17), kind: 'use', stack: 5, desc: '扔出后 2 秒爆炸，炸开周围的方块（晶岩、基岩除外）。' },
  brick: { name: '石砖', icon: tile(16, 12), kind: 'block', stack: 40, desc: '可以放置的方块，用来垫高、搭桥、挡住怪物。' },
  arrow: { name: '箭矢', icon: tile(9, 57), kind: 'ammo', stack: 40, desc: '装备弓之后可以射击。' },

  coin: { name: '金币', icon: tile(23, 59), kind: 'treasure', stack: 50, value: 5 },
  amulet: { name: '黄金护身符', icon: tile(20, 46), kind: 'treasure', stack: 5, value: 80 },
  ring: { name: '蓝宝石戒指', icon: tile(25, 58), kind: 'treasure', stack: 5, value: 120 },
  tome: { name: '远古典籍', icon: tile(22, 55), kind: 'treasure', stack: 3, value: 180 },
  crown: { name: '宝石王冠', icon: tile(21, 56), kind: 'treasure', stack: 3, value: 260 },
  idol: { name: '蓝晶神像', icon: tile(7, 33), kind: 'treasure', stack: 2, value: 400 },

  sword1: { name: '铁剑', icon: tile(27, 53), kind: 'equip', slot: 'weapon', level: 1, dmg: 3, desc: '攻击力 3。' },
  sword2: { name: '符文剑', icon: tile(28, 49), kind: 'equip', slot: 'weapon', level: 2, dmg: 5, desc: '攻击力 5。' },
  sword3: { name: '屠龙剑', icon: tile(28, 62), kind: 'equip', slot: 'weapon', level: 3, dmg: 8, desc: '攻击力 8。' },
  pick1: { name: '铁镐', icon: tile(47, 33), kind: 'equip', slot: 'pick', level: 1, power: 1.6, desc: '挖掘速度 ×1.6，可以挖开花岗岩与宝石矿。' },
  pick2: { name: '秘银镐', icon: tile(47, 33), tint: '#60e0ff', kind: 'equip', slot: 'pick', level: 2, power: 2.4, desc: '挖掘速度 ×2.4，可以挖开晶岩。' },
  bow: { name: '猎弓', icon: tile(28, 46), kind: 'equip', slot: 'bow', level: 1, desc: '可以发射箭矢。' },
  charm: { name: '萤光护符', icon: tile(20, 49), kind: 'equip', slot: 'charm', level: 1, desc: '油灯照明范围 +1.5 格。' },
  boots: { name: '跃空靴', icon: tile(20, 60), kind: 'equip', slot: 'boots', level: 1, desc: '空中可以再多跳一次（三段跳）。' },
  shield: { name: '生命圆盾', icon: tile(22, 48), kind: 'equip', slot: 'shield', level: 1, desc: '最大生命 +4。' },
};

const STARTER_WEAPON = { name: '锈短剑', icon: tile(27, 61), dmg: 2, level: 0 };
const STARTER_PICK = { name: '铜镐', icon: tile(47, 24), power: 1, level: 0 };

// ---------- 掉落 ----------
// z：区域（0 靠近出生点，3 最远最危险）；w：权重；n：数量范围
const LOOT = [
  { id: 'torch', w: 9, n: [1, 2] },
  { id: 'brick', w: 10, n: [4, 8] },
  { id: 'berry', w: 6, n: [1, 2] },
  { id: 'meat', w: 3, z: 1, n: [1, 1] },
  { id: 'oil', w: 5, n: [1, 1] },
  { id: 'potion', w: 4, n: [1, 1] },
  { id: 'bomb', w: 2.5, z: 1, n: [1, 2] },
  { id: 'arrow', w: 2.5, z: 1, n: [5, 10] },
  { id: 'coin', w: 9, n: [2, 6] },
  { id: 'amulet', w: 2.2, z: 1, n: [1, 1] },
  { id: 'ring', w: 1.6, z: 2, n: [1, 1] },
  { id: 'tome', w: 1, z: 2, n: [1, 1] },
  { id: 'crown', w: 0.7, z: 3, n: [1, 1] },
  { id: 'idol', w: 0.35, z: 3, n: [1, 1] },
  { id: 'pick1', w: 1.1, z: 1, n: [1, 1] },
  { id: 'sword1', w: 0.9, z: 1, n: [1, 1] },
  { id: 'bow', w: 0.7, z: 1, n: [1, 1] },
  { id: 'charm', w: 0.5, z: 1, n: [1, 1] },
  { id: 'boots', w: 0.4, z: 2, n: [1, 1] },
  { id: 'shield', w: 0.4, z: 2, n: [1, 1] },
  { id: 'pick2', w: 0.5, z: 2, n: [1, 1] },
  { id: 'sword2', w: 0.5, z: 2, n: [1, 1] },
  { id: 'sword3', w: 0.25, z: 3, n: [1, 1] },
];

// 普通方块挖开时出物品 / 出怪物的概率（按区域）
const DIG_ITEM_CHANCE = [0.05, 0.065, 0.08, 0.1];
const DIG_MONSTER_CHANCE = [0.02, 0.035, 0.05, 0.065];
const PITY_DIGS = 20;

// ---------- 怪物 ----------
const MONSTERS = {
  rat: { name: '巨鼠', spr: tile(4, 28), face: -1, w: 20, h: 18, hp: 3, speed: 70, dmg: 1, ai: 'patrol', z: 0, w8: 4, drop: 0.2 },
  slime: { name: '史莱姆', spr: tile(9, 43), face: 1, w: 22, h: 18, hp: 4, speed: 85, dmg: 1, ai: 'hopper', z: 0, w8: 4, drop: 0.25 },
  bat: { name: '洞穴蝙蝠', spr: tile(3, 44), face: 1, w: 22, h: 16, hp: 2, speed: 100, dmg: 1, ai: 'swooper', flying: true, z: 0, w8: 2.5, drop: 0.15 },
  spider: { name: '毒蛛', spr: tile(4, 44), face: 1, w: 22, h: 18, hp: 5, speed: 60, chase: 120, sight: 7, dmg: 1, ai: 'chaser', z: 1, w8: 3, drop: 0.25 },
  skeleton: { name: '骷髅', spr: tile(8, 9), face: -1, w: 16, h: 28, hp: 7, speed: 40, chase: 85, sight: 8, dmg: 2, ai: 'chaser', z: 1, w8: 3, drop: 0.35 },
  goblin: { name: '哥布林', spr: tile(9, 45), face: -1, w: 16, h: 26, hp: 6, speed: 50, chase: 105, sight: 9, dmg: 2, ai: 'chaser', jumper: true, z: 1, w8: 2.5, drop: 0.4 },
  eye: { name: '魔眼', spr: tile(1, 46), face: 1, w: 20, h: 20, hp: 6, speed: 55, dmg: 2, ai: 'shooter', flying: true, z: 2, w8: 2, drop: 0.4 },
  ghost: { name: '幽魂', spr: tile(7, 57), face: 1, w: 20, h: 24, hp: 8, speed: 42, dmg: 2, ai: 'ghost', flying: true, phase: true, z: 2, w8: 1.5, drop: 0.45 },
  golem: { name: '食人魔', spr: tile(2, 41), face: 1, w: 24, h: 30, hp: 18, speed: 32, chase: 58, sight: 8, dmg: 3, ai: 'chaser', heavy: true, z: 3, w8: 1.5, drop: 0.8 },
};

const MONSTER_ORDER = Object.keys(MONSTERS);
