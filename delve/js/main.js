'use strict';

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const uiRoot = document.getElementById('ui');
const view = document.createElement('canvas');
view.width = VIEW_W;
view.height = VIEW_H;
const g = view.getContext('2d');
const STEP = 1 / 60;
const RECORD_KEY = 'delve-records';

let scale = 1;
let offX = 0;
let offY = 0;

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  scale = Math.min(canvas.width / VIEW_W, canvas.height / VIEW_H);
  offX = Math.floor((canvas.width - VIEW_W * scale) / 2);
  offY = Math.floor((canvas.height - VIEW_H * scale) / 2);
  const css = scale / dpr;
  uiRoot.style.transform = `translate(${offX / dpr}px, ${offY / dpr}px) scale(${css})`;
}

function toView(e) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  return {
    x: (((e.clientX - r.left) / r.width) * canvas.width - offX) / scale,
    y: (((e.clientY - r.top) / r.height) * canvas.height - offY) / scale,
  };
}

const Records = {
  load() {
    try {
      return Object.assign({ best: 0, runs: 0, extracts: 0, seeds: {} }, JSON.parse(localStorage.getItem(RECORD_KEY) || '{}'));
    } catch {
      return { best: 0, runs: 0, extracts: 0, seeds: {} };
    }
  },
  save(r) {
    try { localStorage.setItem(RECORD_KEY, JSON.stringify(r)); } catch { /* 忽略 */ }
  },
};

// ---------- 界面（DOM） ----------
const UI = {
  handlers: {},
  show(html, handlers = {}) {
    uiRoot.innerHTML = `<div class="screen">${html}</div>`;
    uiRoot.classList.add('active');
    this.handlers = handlers;
  },
  hide() {
    uiRoot.innerHTML = '';
    uiRoot.classList.remove('active');
    this.handlers = {};
  },
  get active() { return uiRoot.classList.contains('active'); },
};

uiRoot.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = UI.handlers[el.dataset.act];
  if (fn) {
    Sound.play('select');
    fn(el.dataset);
  }
});

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function ico(spr, size = 24) {
  const k = size / TILE;
  return `<span class="ico" style="width:${size}px;height:${size}px;background-size:${2048 * k}px ${1536 * k}px;background-position:${-spr.x * k}px ${-spr.y * k}px"></span>`;
}

const HELP_HTML = TouchControls.isTouch ? `
  <div class="help">
    <div><b>左下摇杆</b> 移动；上推 / 下推 + 「挖」：向上 / 向下挖</div><div><b>跳</b> 跳跃（空中再按为二段跳）</div>
    <div><b>挖</b>（按住）挖掘面前的方块</div><div><b>点按方块</b>（按住）直接挖掘它；点空处攻击</div>
    <div><b>砍</b> 攻击（连按三连斩）</div><div><b>放</b> 在面前放置石砖（摇杆上 / 下推则放在上 / 下方）</div>
    <div><b>垫</b>（按住）自动起跳并在脚下垫砖，一路向上爬</div><div><b>用</b> 使用选中的物品</div>
    <div><b>点物品栏</b> 选中物品，再点一下使用</div><div><b>双指捏合</b> 缩放视野</div>
    <div><b>摇杆上推</b>（在传送门内保持）撤离</div><div>顶部：暂停 · 地图 · 视野 · 丢弃</div>
  </div>` : `
  <div class="help">
    <div><b>A / D</b> 移动</div><div><b>空格 / K</b> 跳跃（空中再按为二段跳）</div>
    <div><b>L</b>（按住）挖掘</div><div><b>W / S</b> + 挖掘：向上 / 向下挖；再加方向键：斜着挖</div>
    <div><b>U</b> 放置石砖（S+U 在脚下放；按住 <b>O</b> 自动边跳边垫高）</div><div><b>J</b> 攻击（连按三连斩）</div>
    <div><b>I</b> 使用选中的物品</div><div><b>1~8 / Q E / 滚轮 / 点击物品栏</b> 切换物品</div>
    <div><b>鼠标左键</b>（按住）挖掘指向的方块</div><div><b>鼠标右键</b> 在指向处放置石砖</div>
    <div><b>W</b>（在传送门内按住）撤离</div><div><b>G</b> 丢弃　<b>Tab</b> 地图　<b>P</b> 暂停　<b>M</b> 静音</div>
    <div><b>Z</b> 切换视野缩放（<b>- / +</b> 或 <b>Ctrl+滚轮</b> 逐级调整）</div><div>缩小后能看到更大范围，但只显示照亮过的区域</div>
  </div>`;

// ---------- 游戏流程 ----------
const App = {
  state: 'loading',
  sim: null,
  view: null,
  seed: '',
  overT: 0,
  records: Records.load(),
  error: null,
  acc: 0,

  title() {
    this.state = 'title';
    // 用一张随机地图做背景
    const seed = randomSeedCode();
    this.sim = new Sim(seed);
    const p = this.sim.addPlayer(1, '背景');
    p.oil = 100;
    this.view = new View(this.sim, 1);
    this.view.mapOpen = false;
    const r = this.records;
    UI.show(`
      <div class="title-wrap">
        <div class="logo">深渊寻宝</div>
        <div class="subtitle">随 机 地 底 · 挖 掘 · 撤 离</div>
        <div class="seedrow">
          <input id="seed" maxlength="24" spellcheck="false" value="${randomSeedCode()}">
          <button data-act="random" class="small">随机</button>
          <button data-act="daily" class="small">每日</button>
        </div>
        <div class="menu">
          <button data-act="start" class="primary">开始探险</button>
          <button data-act="help">操作说明</button>
        </div>
        <div class="records">最高分 ${r.best} · 探险 ${r.runs} 次 · 成功撤离 ${r.extracts} 次</div>
        <div class="foot">在 12 分钟内挖掘、寻宝，然后从传送门撤离。死亡会失去身上的一切。<br>
          <a href="../platformer/index.html">横版游戏</a>　·　<a href="../td/index.html">塔防游戏</a></div>
      </div>`, {
      random: () => { document.getElementById('seed').value = randomSeedCode(); },
      daily: () => { document.getElementById('seed').value = dailySeed(); },
      start: () => this.start(normalizeSeed(document.getElementById('seed').value) || randomSeedCode()),
      help: () => this.help(() => this.title()),
    });
  },

  help(back) {
    UI.show(`<div class="panel wide"><h2>操作说明</h2>${HELP_HTML}
      <p class="muted">挖开方块有机会掉出宝藏或钻出怪物；越远离出生点，方块越硬，宝藏越值钱，怪物也越强。<br>
      石砖只能从宝藏中获得。灯油、饱食度会随时间下降，火把会烧完。时间耗尽时矿洞坍塌。</p>
      <div class="row"><button data-act="back" class="primary">返回</button></div></div>`, { back });
  },

  start(seed) {
    this.seed = seed;
    this.sim = new Sim(seed);
    this.sim.addPlayer(1, '玩家');
    this.view = new View(this.sim, 1);
    Input.view = this.view;
    this.view.banner('深入地底', `种子 ${seed}　·　挖出一条路，找到宝藏，再从传送门撤离`);
    this.state = 'playing';
    this.overT = 0;
    this.acc = 0;
    this.records.runs++;
    Records.save(this.records);
    UI.hide();
  },

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    const menu = () => UI.show(`
      <div class="panel narrow">
        <h2>暂停</h2>
        <div class="menu">
          <button data-act="resume" class="primary">继续</button>
          <button data-act="help">操作说明</button>
          <button data-act="quit">放弃本局</button>
        </div>
        <p class="muted">种子 ${esc(this.seed)}</p>
      </div>`, {
      resume: () => this.resume(),
      help: () => this.help(menu),
      quit: () => this.title(),
    });
    menu();
  },

  resume() {
    UI.hide();
    this.state = 'playing';
  },

  finish() {
    const p = this.sim.player(1);
    const r = this.records;
    this.state = 'result';
    const time = this.sim.time;
    const mm = `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
    let body;
    if (p.extracted) {
      r.extracts++;
      const isBest = p.score > r.best;
      r.best = Math.max(r.best, p.score);
      r.seeds[this.seed] = Math.max(r.seeds[this.seed] || 0, p.score);
      const loot = p.inv.filter(s => s && ITEMS[s.id].kind === 'treasure')
        .map(s => `<div class="loot">${ico(ITEMS[s.id].icon)}<span class="nm">${ITEMS[s.id].name} ×${s.n}</span><b>${ITEMS[s.id].value * s.n}</b></div>`).join('');
      body = `<h2 class="gold">成功撤离！</h2>
        <div class="score">${p.score}${isBest ? '<span class="new">新纪录</span>' : ''}</div>
        <div class="lootlist">${loot || '<p class="muted">两手空空地回来了……</p>'}</div>`;
      Sound.play('victory');
    } else {
      body = `<h2 class="red">探险失败</h2>
        <p>你${esc(p.deathCause)}。</p>
        <p class="muted">身上价值 <b class="gold">${p.lostValue || 0}</b> 的宝藏永远留在了地底。</p>`;
      Sound.play('defeat');
    }
    Records.save(r);
    UI.show(`<div class="panel narrow">${body}
      <div class="summary">
        <div>用时<b>${mm}</b></div><div>挖开方块<b>${p.stats.dug}</b></div>
        <div>击败怪物<b>${p.stats.kills}</b></div><div>打开宝箱<b>${p.stats.chests}</b></div>
        <div>种子<b>${esc(this.seed)}</b></div><div>该种子最高<b>${r.seeds[this.seed] || 0}</b></div>
      </div>
      <div class="row"><button data-act="retry">同一种子再来</button><button data-act="ok" class="primary">返回主菜单</button></div>
    </div>`, {
      retry: () => this.start(this.seed),
      ok: () => this.title(),
    });
  },

  update(dt) {
    if (Input.take('mute')) this.view && this.view.toast(Sound.toggleMute() ? '已静音' : '声音已开启');
    if (this.state === 'playing') {
      if (Input.take('pause')) return this.pause();
      if (Input.take('map')) this.view.mapOpen = !this.view.mapOpen;
      Input.applyView(this.view);
      const p = this.sim.player(1);
      Input.apply(p, this.view);
      this.acc += Math.min(0.1, dt);
      while (this.acc >= STEP) {
        this.sim.step(STEP);
        this.acc -= STEP;
      }
      this.view.handleEvents(this.sim.events);
      this.sim.events.length = 0;
      this.view.update(dt);
      if (this.sim.over) {
        this.overT += dt;
        if (this.overT > 1.6) this.finish();
      }
    } else if (this.state === 'paused') {
      if (Input.take('pause')) this.resume();
    } else if (this.view) {
      this.view.update(dt);
      this.sim.events.length = 0;
    }
  },

  render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (this.state === 'loading') {
      ctx.setTransform(scale, 0, 0, scale, offX, offY);
      drawText(ctx, this.error || '加载中…', VIEW_W / 2, VIEW_H / 2, { size: 14, align: 'center', color: this.error ? '#ff6060' : '#fff' });
      return;
    }
    g.imageSmoothingEnabled = false;
    this.view.render(g);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(view, offX, offY, VIEW_W * scale, VIEW_H * scale);
    ctx.setTransform(scale, 0, 0, scale, offX, offY);
    if (this.state === 'title') {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    } else {
      this.view.renderUI(ctx);
    }
  },
};

Input.init(canvas, toView);
TouchControls.setupPage();
const touchPad = TouchControls.createPad({
  stick: { left: 'left', right: 'right', up: 'up', down: 'down' },
  buttons: [
    { action: 'jump', label: '跳', x: 4, y: 5, size: 19, primary: true },
    { action: 'dig', label: '挖', x: 25, y: 3, size: 17, primary: true },
    { action: 'attack', label: '砍', x: 6, y: 27, size: 15 },
    { action: 'use', label: '用', x: 24, y: 23, size: 13 },
    { action: 'place', label: '放', x: 44, y: 3, size: 13 },
    { action: 'pillar', label: '垫', x: 41, y: 19, size: 13 },
  ],
  top: [
    { action: 'pause', label: '暂停' },
    { action: 'map', label: '地图' },
    { action: 'zoom', label: '视野' },
    { action: 'drop', label: '丢弃' },
  ],
  onDown: a => Input.press(a),
  onUp: a => Input.release(a),
});
resize();
window.addEventListener('resize', resize);
window.addEventListener('blur', () => App.pause());

imagesReady()
  .then(() => App.title())
  .catch(err => {
    App.error = `${err.message}（请确认 delve 文件夹位于 game 目录内）`;
  });

let last = performance.now();
function frame(now) {
  const dt = (now - last) / 1000;
  last = now;
  try {
    App.update(dt);
    App.render();
    touchPad.setVisible(App.state === 'playing' && !UI.active);
  } catch (err) {
    console.error(err);
  }
  Input.endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
