'use strict';

// DOM 界面层：覆盖在画布上，坐标系固定为 VIEW_W x VIEW_H，再整体缩放

// 图标使用 CSS 背景精灵（不读取画布像素，因此直接双击打开 html 也能显示）
const ICON_SIZES = { '': 32, small: 24, tiny: 18, big: 48, huge: 64 };
const TILESET_URL = '../DungeonCrawl_ProjectUtumnoTileset.png';

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function ico(spr, cls = '', title = '') {
  const size = ICON_SIZES[cls] || 32;
  const k = size / TILE;
  const style = `width:${size}px;height:${size}px;background-image:url('${TILESET_URL}');`
    + `background-size:${Images.tiles.naturalWidth * k}px ${Images.tiles.naturalHeight * k}px;`
    + `background-position:${-spr.x * k}px ${-spr.y * k}px`;
  return `<span class="ico ${cls}" style="${style}"${title ? ` title="${esc(title)}"` : ''}></span>`;
}

const UI = {
  root: null,
  handlers: {},

  init(root) {
    this.root = root;
    root.addEventListener('click', e => {
      const el = e.target.closest('[data-act]');
      if (!el || el.classList.contains('disabled')) return;
      const fn = this.handlers[el.dataset.act];
      if (!fn) return;
      Sound.play('click');
      fn(el.dataset, el);
    });
  },

  show(html, handlers = {}, cls = '') {
    this.root.innerHTML = `<div class="screen ${cls}">${html}</div>`;
    this.handlers = handlers;
    this.root.classList.add('active');
  },

  hide() {
    this.root.innerHTML = '';
    this.handlers = {};
    this.root.classList.remove('active');
  },

  get active() {
    return this.root.classList.contains('active');
  },

  $(sel) {
    return this.root.querySelector(sel);
  },
};

// ---------- 通用片段 ----------
function statusBarHTML(run) {
  const relics = run.relics.map(k => ico(RELICS[k].icon, 'small', `${RELICS[k].name}：${RELICS[k].desc}`)).join('');
  const towers = TOWER_ORDER.filter(k => run.unlocked.includes(k)).map(k => {
    const perks = run.perks.filter(p => PERKS[p].tower === k).map(p => `\n★ ${PERKS[p].name}：${PERKS[p].desc}`).join('');
    return ico(TOWERS[k].spr, 'small', `${TOWERS[k].name}：${TOWERS[k].desc}${perks}`);
  }).join('');
  return `<div class="status">
    <span class="stat"><span class="heart">♥</span> ${run.lives} / ${run.maxLives}</span>
    ${run.asc ? `<span class="stat" title="${esc(ASCENSIONS[run.asc].desc)}">挑战 ${run.asc}</span>` : ''}
    <span class="stat">${ico(GEM_ICON, 'tiny')} ${run.gems}</span>
    <span class="group"><span class="label">防御塔</span>${towers}</span>
    <span class="group"><span class="label">遗物</span>${relics || '<span class="muted">无</span>'}</span>
  </div>`;
}

function cardHTML(card, act, extra = '') {
  const info = cardInfo(card);
  return `<div class="card" data-act="${act}" ${extra}>
    <div class="card-tag" style="color:${info.color}">${esc(info.tag)}</div>
    ${ico(info.icon, 'big')}
    <div class="card-title">${esc(info.title)}</div>
    <div class="card-desc">${esc(info.desc)}</div>
  </div>`;
}

// ---------- 标题 ----------
function showTitle(meta, hasSave, h) {
  UI.show(`
    <div class="title-wrap">
      <div class="logo">地牢守卫</div>
      <div class="subtitle">随 机 地 图 · 塔 防 Roguelike</div>
      <div class="menu">
        ${hasSave ? '<button data-act="continue" class="primary">继续冒险</button>' : ''}
        <button data-act="newRun" class="${hasSave ? '' : 'primary'}">新的冒险</button>
        <button data-act="endless">无尽模式</button>
        <button data-act="preview">地图生成器</button>
      </div>
      <div class="records">
        冒险 ${meta.runs} 次 · 通关 ${meta.wins} 次 · 最远到达第 ${meta.bestAct + 1} 章<br>
        无尽最高：路线 ${meta.endless.path} 波 · 迷宫 ${meta.endless.maze} 波
      </div>
      <div class="foot">${TouchControls.isTouch ? '点选防御塔后点两下格子建造 · 点击塔查看升级与出售' : '鼠标操作 · 数字键选塔 · 空格开始波次 · F 切换速度 · M 静音'}　|　<a href="../platformer/index.html">横版游戏</a> · <a href="../delve/index.html">深渊寻宝</a></div>
    </div>`, h, 'title');
}

// ---------- 新冒险 ----------
function showNewRun(h, meta = { asc: 0 }) {
  let asc = Math.min(meta.asc || 0, ASC_MAX);
  const ascText = () => (asc ? `等级 ${asc}：${ASCENSIONS[asc].name}（累计：${ASCENSIONS.slice(1, asc + 1).map(a => a.desc).join('；')}）` : '等级 0：标准难度');
  const options = Array.from({ length: (meta.asc || 0) + 1 }, (_, i) => `<option value="${i}">${i ? `挑战等级 ${i}` : '标准难度'}</option>`).join('');
  UI.show(`
    <div class="panel narrow">
      <h2>新的冒险</h2>
      <p>同一个种子会生成完全相同的章节、地图、波次与奖励，可以分享给朋友挑战。</p>
      <label class="field">种子 <input id="seed" maxlength="24" value="${randomSeedCode()}" spellcheck="false"></label>
      ${(meta.asc || 0) > 0 || meta.wins > 0 ? `<label class="field">难度 <select id="asc">${options}</select></label><p class="muted" id="ascdesc"></p>` : ''}
      <div class="row">
        <button data-act="random">随机种子</button>
        <button data-act="daily">每日挑战</button>
      </div>
      <div class="row">
        <button data-act="back">返回</button>
        <button data-act="start" class="primary">出发！</button>
      </div>
    </div>`, {
    random: () => { UI.$('#seed').value = randomSeedCode(); },
    daily: () => { UI.$('#seed').value = dailySeed(); },
    back: h.back,
    start: () => h.start(normalizeSeed(UI.$('#seed').value) || randomSeedCode(), asc),
  });
  const sel = UI.$('#asc');
  if (sel) {
    sel.value = String(asc);
    const upd = () => { asc = Number(sel.value); UI.$('#ascdesc').textContent = ascText(); };
    sel.onchange = upd;
    upd();
  }
}

// ---------- 无尽模式设置 ----------
function showEndlessSetup(meta, h) {
  const st = { type: 'path', entrances: 1 };
  const render = () => {
    UI.$('#seed').value = UI.$('#seed').value || randomSeedCode();
    for (const el of UI.root.querySelectorAll('[data-act="type"]')) el.classList.toggle('on', el.dataset.v === st.type);
    for (const el of UI.root.querySelectorAll('[data-act="ent"]')) el.classList.toggle('on', Number(el.dataset.v) === st.entrances);
    UI.$('#best').textContent = `最高纪录：${meta.endless[st.type]} 波`;
    h.preview(UI.$('#preview'), st.type, st.entrances, normalizeSeed(UI.$('#seed').value));
  };
  UI.show(`
    <div class="panel wide endless">
      <h2>无尽模式</h2>
      <div class="cols">
        <div class="col">
          <div class="field">地图类型
            <div class="seg"><button data-act="type" data-v="path">路线型</button><button data-act="type" data-v="maze">迷宫型</button></div>
          </div>
          <div class="field">入口数量
            <div class="seg"><button data-act="ent" data-v="1">1 个</button><button data-act="ent" data-v="2">2 个</button></div>
          </div>
          <label class="field">种子 <input id="seed" maxlength="24" spellcheck="false" value="${randomSeedCode()}"></label>
          <div class="row"><button data-act="random">随机</button><button data-act="daily">每日</button></div>
          <p class="muted">所有防御塔可用。每 5 波可以选择一项强化或遗物，每 10 波出现首领。</p>
          <p id="best" class="gold"></p>
        </div>
        <div class="col"><canvas id="preview" width="${MAP_W * TILE}" height="${MAP_H * TILE}"></canvas></div>
      </div>
      <div class="row">
        <button data-act="back">返回</button>
        <button data-act="start" class="primary">开始</button>
      </div>
    </div>`, {
    type: d => { st.type = d.v; render(); },
    ent: d => { st.entrances = Number(d.v); render(); },
    random: () => { UI.$('#seed').value = randomSeedCode(); render(); },
    daily: () => { UI.$('#seed').value = dailySeed(); render(); },
    back: h.back,
    start: () => h.start({ ...st, seed: normalizeSeed(UI.$('#seed').value) || randomSeedCode() }),
  });
  UI.$('#seed').addEventListener('input', render);
  render();
}

// ---------- 章节地图 ----------
function showRunMap(run, actMap, h) {
  const avail = availableNodes(run, actMap);
  const W = 720;
  const H = 300;
  const px = n => 40 + n.layer * ((W - 80) / (ACT_LAYERS - 1));
  const py = n => 20 + n.x * (H - 40);
  const visited = new Set(run.visited);
  let lines = '';
  for (const n of Object.values(actMap.nodes)) {
    for (const id of n.next) {
      const m = actMap.nodes[id];
      const walked = visited.has(n.id) && visited.has(m.id);
      const open = run.pos === n.id && avail.includes(m.id);
      lines += `<line x1="${px(n)}" y1="${py(n)}" x2="${px(m)}" y2="${py(m)}" class="${walked ? 'walked' : open ? 'open' : ''}"/>`;
    }
  }
  let nodes = '';
  for (const n of Object.values(actMap.nodes)) {
    const t = NODE_TYPES[n.type];
    const isAvail = avail.includes(n.id);
    const cls = [visited.has(n.id) ? 'visited' : '', isAvail ? 'avail' : '', run.pos === n.id ? 'current' : '', n.type].join(' ');
    const icon = n.type === 'boss' ? ENEMIES[RUN_ACTS[actMap.act].boss].spr : t.icon;
    nodes += `<div class="node ${cls}" style="left:${px(n) + 24}px;top:${py(n) + 70}px;border-color:${t.color}" ${isAvail ? `data-act="enter" data-id="${n.id}"` : ''} title="${esc(t.name)}">${ico(icon)}</div>`;
  }
  const legend = Object.entries(NODE_TYPES).map(([k, t]) => `<span>${ico(t.icon, 'tiny')}${t.name}</span>`).join('');
  UI.show(`
    <div class="runmap">
      <div class="runmap-head">
        <h2>${esc(RUN_ACTS[actMap.act].name)}</h2>
        <span class="muted">种子 ${esc(run.seed)}</span>
        <button data-act="menu" class="small">主菜单</button>
      </div>
      ${statusBarHTML(run)}
      <svg class="edges" width="${W}" height="${H}" style="left:24px;top:70px">${lines}</svg>
      ${nodes}
      <div class="legend">${legend}<span class="muted">点击闪烁的节点前进</span></div>
    </div>`, {
    enter: d => h.enter(d.id),
    menu: h.menu,
  }, 'map');
}

// ---------- 战斗奖励 ----------
function showReward(run, reward, title, h) {
  UI.show(`
    <div class="panel wide">
      <h2>${esc(title)}</h2>
      <p class="gold">${ico(GEM_ICON, 'tiny')} 获得 ${reward.gems} 魂晶　　<span class="heart">♥</span> 剩余生命 ${run.lives} / ${run.maxLives}</p>
      <p>选择一项奖励：</p>
      <div class="cards">${reward.options.map((c, i) => cardHTML(c, 'pick', `data-i="${i}"`)).join('')}</div>
      <div class="row"><button data-act="skip">跳过（+15 魂晶）</button></div>
    </div>`, {
    pick: d => h.pick(reward.options[Number(d.i)]),
    skip: h.skip,
  });
}

// ---------- 商店 ----------
function showShop(run, stock, bought, h) {
  const items = stock.map((it, i) => {
    const sold = bought.includes(i);
    const afford = run.gems >= it.price;
    let body;
    if (it.kind === 'heal') {
      body = `<div class="card-tag" style="color:#ff8080">补给</div>${ico(SPR.heart, 'big')}<div class="card-title">治疗药剂</div><div class="card-desc">回复 6 点生命。</div>`;
    } else {
      const info = cardInfo(it);
      body = `<div class="card-tag" style="color:${info.color}">${esc(info.tag)}</div>${ico(info.icon, 'big')}<div class="card-title">${esc(info.title)}</div><div class="card-desc">${esc(info.desc)}</div>`;
    }
    const disabled = sold || !afford || (it.kind === 'heal' && run.lives >= run.maxLives);
    return `<div class="card shop ${sold ? 'sold' : ''} ${disabled ? 'disabled' : ''}" data-act="buy" data-i="${i}">
      ${body}<div class="price">${sold ? '已售出' : `${ico(GEM_ICON, 'tiny')} ${it.price}`}</div></div>`;
  }).join('');
  UI.show(`
    <div class="panel full">
      <h2>${ico(SPR.shop, 'tiny')} 地下商人</h2>
      ${statusBarHTML(run)}
      <div class="cards shopgrid">${items}</div>
      <div class="row"><button data-act="leave" class="primary">离开</button></div>
    </div>`, {
    buy: d => h.buy(Number(d.i)),
    leave: h.leave,
  });
}

// ---------- 奇遇 ----------
function showEvent(run, ev, ctx, h) {
  const opts = ev.options.map((o, i) => {
    const ok = !o.can || o.can(ctx);
    return `<button class="option ${ok ? '' : 'disabled'}" data-act="opt" data-i="${i}">${esc(o.label)}</button>`;
  }).join('');
  UI.show(`
    <div class="panel narrow event">
      ${ico(ev.icon, 'huge')}
      <h2>${esc(ev.title)}</h2>
      <p>${esc(ev.text)}</p>
      <div class="options">${opts}</div>
      ${statusBarHTML(run)}
    </div>`, {
    opt: d => h.choose(Number(d.i)),
  });
}

function showEventResult(run, ev, text, h) {
  UI.show(`
    <div class="panel narrow event">
      ${ico(ev.icon, 'huge')}
      <h2>${esc(ev.title)}</h2>
      <p class="result">${esc(text)}</p>
      ${statusBarHTML(run)}
      <div class="row"><button data-act="ok" class="primary">继续</button></div>
    </div>`, { ok: h.ok });
}

// ---------- 营地 ----------
function showRest(run, healAmount, perkOptions, h) {
  UI.show(`
    <div class="panel wide">
      <h2>${ico(NODE_TYPES.rest.icon, 'tiny')} 营地</h2>
      <p>篝火噼啪作响。你可以在这里休整，或者研究新的战术。</p>
      ${statusBarHTML(run)}
      <div class="cards">
        <div class="card" data-act="heal">
          <div class="card-tag" style="color:#ff8080">休息</div>${ico(SPR.heart, 'big')}
          <div class="card-title">休整</div><div class="card-desc">回复 ${healAmount} 点生命。</div>
        </div>
        ${perkOptions.map((c, i) => cardHTML(c, 'perk', `data-i="${i}"`)).join('')}
      </div>
    </div>`, {
    heal: h.heal,
    perk: d => h.perk(perkOptions[Number(d.i)]),
  });
}

// ---------- 结束画面 ----------
function showRunEnd(run, won, h) {
  UI.show(`
    <div class="panel narrow">
      <h2 class="${won ? 'gold' : 'red'}">${won ? '冒险成功！' : '冒险失败'}</h2>
      <p>${won ? '你击败了炼狱深渊的红龙，守住了地牢的最后防线！' : `你倒在了${esc(RUN_ACTS[run.act].name)}。`}</p>
      ${h.unlocked ? `<p class="gold">解锁了挑战等级 ${h.unlocked}：${esc(ASCENSIONS[h.unlocked].name)}！</p>` : ''}
      <div class="summary">
        <div>种子<b>${esc(run.seed)}</b></div>
        <div>挑战等级<b>${run.asc || 0}</b></div>
        <div>到达章节<b>${run.act + 1} / ${RUN_ACTS.length}</b></div>
        <div>完成战斗<b>${run.stats.battles}</b></div>
        <div>击败敌人<b>${run.stats.kills}</b></div>
        <div>遗物<b>${run.relics.length}</b></div>
        <div>强化<b>${run.perks.length}</b></div>
      </div>
      <div class="row"><button data-act="ok" class="primary">返回主菜单</button></div>
    </div>`, { ok: h.ok });
}

function showEndlessEnd(result, best, isRecord, h) {
  UI.show(`
    <div class="panel narrow">
      <h2 class="red">防线失守</h2>
      <p>你在无尽模式中坚持了 <b class="gold">${result.waves}</b> 波${isRecord ? '，<span class="gold">创造了新纪录！</span>' : '。'}</p>
      <div class="summary">
        <div>击败敌人<b>${result.kills}</b></div>
        <div>最高纪录<b>${best} 波</b></div>
      </div>
      <div class="row"><button data-act="again">再来一局</button><button data-act="ok" class="primary">返回主菜单</button></div>
    </div>`, h);
}

function showPick(title, options, h) {
  UI.show(`
    <div class="panel wide">
      <h2>${esc(title)}</h2>
      <p>选择一项：</p>
      <div class="cards">${options.map((c, i) => cardHTML(c, 'pick', `data-i="${i}"`)).join('')}</div>
    </div>`, { pick: d => h.pick(options[Number(d.i)]) }, 'dim');
}

function showPause(h) {
  UI.show(`
    <div class="panel narrow">
      <h2>暂停</h2>
      <div class="menu">
        <button data-act="resume" class="primary">继续</button>
        <button data-act="help">操作说明</button>
        <button data-act="quit">退出到主菜单</button>
      </div>
      <p class="muted">${h.quitHint || ''}</p>
    </div>`, h, 'dim');
}

function showHelp(h) {
  UI.show(`
    <div class="panel wide help">
      <h2>操作说明</h2>
      <div class="cols">
        <div class="col">
          <p><b>鼠标左键</b>：选择 / 建造 / 点击塔查看详情</p>
          <p><b>鼠标右键 / Esc</b>：取消</p>
          <p><b>1 ~ 7</b>：选择要建造的塔（按住 Shift 连续建造）</p>
          <p><b>空格</b>：开始下一波（提前召唤有金币奖励）</p>
          <p><b>U / T / X</b>：升级 / 切换目标 / 出售选中的塔（2 级塔升级时按 <b>1 / 2</b> 选择进化分支）</p>
          <p><b>Q</b>：寒霜新星（全场减速）　<b>W</b>：天雷（劈击最前方 5 个敌人），各有冷却</p>
          <p><b>F</b>：切换速度　<b>P</b>：暂停　<b>M</b>：静音</p>
        </div>
        <div class="col">
          <p><b>物理伤害</b>会被护甲削减；<b>魔法伤害</b>会被魔抗削减；幽灵还额外抵抗物理。</p>
          <p><b>路线地图</b>：敌人沿固定道路前进，紫色符文格能强化塔。</p>
          <p><b>迷宫地图</b>：用塔和石墙围出迷宫，红色虚线是敌人当前路线。不能完全堵死道路。</p>
          <p><b>飞行单位</b>无法被投石塔和火盆攻击（部分分支除外）；在迷宫地图中它们无视迷宫，直线飞向出口。</p>
        </div>
      </div>
      <div class="row"><button data-act="back" class="primary">返回</button></div>
    </div>`, h, 'dim');
}
