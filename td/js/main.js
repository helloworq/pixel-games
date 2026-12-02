'use strict';

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
const stage = document.getElementById('stage');
const uiRoot = document.getElementById('ui');
const STEP = 1 / 60;

let viewScale = 1;

function resize() {
  const s = Math.min(window.innerWidth / VIEW_W, window.innerHeight / VIEW_H);
  const dpr = window.devicePixelRatio || 1;
  viewScale = s;
  stage.style.width = `${VIEW_W * s}px`;
  stage.style.height = `${VIEW_H * s}px`;
  stage.style.left = `${(window.innerWidth - VIEW_W * s) / 2}px`;
  stage.style.top = `${(window.innerHeight - VIEW_H * s) / 2}px`;
  canvas.width = Math.round(VIEW_W * s * dpr);
  canvas.height = Math.round(VIEW_H * s * dpr);
  uiRoot.style.transform = `scale(${s})`;
}

const App = {
  screen: 'loading',
  battle: null,
  battleUI: null,
  run: null,
  actMap: null,
  meta: loadMeta(),
  bgMap: null,
  endless: null,
  error: null,

  newBackground(theme) {
    const seed = randomSeedCode();
    const r = new RNG(seed);
    this.bgMap = generateMap(r.chance(0.6) ? 'path' : 'maze', seed, { theme: theme || r.pick(['grass', 'cave', 'hell']), entrances: r.int(1, 2) });
  },

  // ---------- 标题 ----------
  title() {
    this.battle = null;
    this.battleUI = null;
    this.screen = 'menu';
    this.newBackground();
    const save = loadRun();
    showTitle(this.meta, !!save, {
      continue: () => {
        this.run = loadRun();
        if (this.run) this.runMap();
      },
      newRun: () => showNewRun({ back: () => this.title(), start: (seed, asc) => this.startRun(seed, asc) }, this.meta),
      endless: () => this.endlessSetup(),
      preview: () => { window.location.href = 'mapgen-preview.html'; },
    });
  },

  // ---------- 冒险模式 ----------
  startRun(seed, asc = 0) {
    this.run = newRun(seed, asc);
    this.meta.runs++;
    saveMeta(this.meta);
    saveRun(this.run);
    this.runMap();
  },

  runMap() {
    const run = this.run;
    this.battle = null;
    this.battleUI = null;
    this.screen = 'menu';
    this.actMap = generateActMap(run.seed, run.act);
    if (!this.bgMap || this.bgMap.theme !== RUN_ACTS[run.act].theme) this.newBackground(RUN_ACTS[run.act].theme);
    showRunMap(run, this.actMap, {
      enter: id => this.enterNode(id),
      menu: () => this.title(),
    });
  },

  commitNode(node) {
    const run = this.run;
    run.pos = node.id;
    run.visited.push(node.id);
    saveRun(run);
  },

  enterNode(id) {
    const node = this.actMap.nodes[id];
    switch (node.type) {
      case 'battle':
      case 'elite':
      case 'boss':
        return this.startRunBattle(node);
      case 'shop':
        return this.openShop(node);
      case 'event':
        return this.openEvent(node);
      case 'rest':
        return this.openRest(node);
    }
  },

  startRunBattle(node) {
    const run = this.run;
    const setup = battleSetup(run, node);
    const battle = new Battle({
      map: setup.map,
      mode: 'run',
      waves: setup.waves,
      seed: run.seed,
      lives: run.lives,
      maxLives: run.maxLives,
      startGold: setup.startGold,
      towers: run.unlocked,
      bonuses: setup.bonuses,
      onEnd: res => this.onRunBattleEnd(node, res),
    });
    this.enterBattle(battle, '冒险进度已在战斗前保存，退出后可以重新挑战这场战斗。');
    const kind = NODE_TYPES[node.type].name;
    battle.banner(`${kind} · ${setup.map.type === 'maze' ? '迷宫地图' : '路线地图'}`, node.type === 'battle' ? '#ffffff' : NODE_TYPES[node.type].color);
  },

  onRunBattleEnd(node, res) {
    const run = this.run;
    run.lives = res.lives;
    run.stats.kills += res.kills;
    this.battle = null;
    this.battleUI = null;
    this.screen = 'menu';
    if (!res.won) return this.endRun(false);
    run.stats.battles++;
    if (node.type === 'elite') run.stats.elites++;
    if (run.relics.includes('medkit')) run.lives = Math.min(run.maxLives, run.lives + 3);
    this.commitNode(node);
    if (node.type === 'boss' && run.act === RUN_ACTS.length - 1) return this.endRun(true);
    const reward = battleRewards(run, node);
    run.gems += reward.gems;
    saveRun(run);
    const after = () => {
      if (node.type === 'boss') {
        run.act++;
        run.pos = null;
        run.visited = [];
        run.lives = Math.min(run.maxLives, run.lives + Math.ceil((run.maxLives - run.lives) / 2));
        this.meta.bestAct = Math.max(this.meta.bestAct, run.act);
        saveMeta(this.meta);
      }
      saveRun(run);
      this.runMap();
    };
    Sound.play('reward');
    showReward(run, reward, node.type === 'boss' ? `${ENEMIES[RUN_ACTS[run.act].boss].name} 被击败了！` : '战斗胜利！', {
      pick: card => {
        applyCard(run, card);
        after();
      },
      skip: () => {
        run.gems += 15;
        after();
      },
    });
  },

  endRun(won) {
    const run = this.run;
    clearRun();
    if (won) this.meta.wins++;
    let unlocked = 0;
    const asc = run.asc || 0;
    if (won && asc >= this.meta.asc && this.meta.asc < ASC_MAX) {
      this.meta.asc = asc + 1;
      unlocked = this.meta.asc;
    }
    this.meta.bestAct = Math.max(this.meta.bestAct, run.act);
    saveMeta(this.meta);
    showRunEnd(run, won, { ok: () => this.title(), unlocked });
  },

  openShop(node) {
    const run = this.run;
    const stock = shopStock(run, node);
    const bought = run.shopBought[node.id] || (run.shopBought[node.id] = []);
    const render = () => showShop(run, stock, bought, {
      buy: i => {
        const it = stock[i];
        if (bought.includes(i) || run.gems < it.price) return;
        if (it.kind === 'heal') {
          if (run.lives >= run.maxLives) return;
          run.lives = Math.min(run.maxLives, run.lives + 6);
          Sound.play('heal');
        } else {
          applyCard(run, it);
          Sound.play('reward');
        }
        run.gems -= it.price;
        bought.push(i);
        saveRun(run);
        render();
      },
      leave: () => {
        this.commitNode(node);
        this.runMap();
      },
    });
    render();
  },

  openEvent(node) {
    const run = this.run;
    const idx = pickEvent(run, node);
    const ev = EVENTS[idx];
    const ctx = eventContext(run, deriveRng(run.seed, 'event-roll', run.act, node.id));
    showEvent(run, ev, ctx, {
      choose: i => {
        const text = ev.options[i].run(ctx);
        run.seenEvents.push(idx);
        this.commitNode(node);
        showEventResult(run, ev, text, { ok: () => this.runMap() });
      },
    });
  },

  openRest(node) {
    const run = this.run;
    const amount = Math.max(1, Math.ceil(run.maxLives * 0.3));
    const perks = restPerkOptions(run, node);
    showRest(run, Math.min(amount, run.maxLives - run.lives), perks, {
      heal: () => {
        run.lives = Math.min(run.maxLives, run.lives + amount);
        Sound.play('heal');
        this.commitNode(node);
        this.runMap();
      },
      perk: card => {
        applyCard(run, card);
        Sound.play('reward');
        this.commitNode(node);
        this.runMap();
      },
    });
  },

  // ---------- 无尽模式 ----------
  endlessSetup() {
    this.screen = 'menu';
    showEndlessSetup(this.meta, {
      back: () => this.title(),
      preview: (cv, type, entrances, seed) => {
        const map = this.endlessMap(type, entrances, seed || 'X');
        const c = cv.getContext('2d');
        c.imageSmoothingEnabled = false;
        drawMap(c, map, 0);
      },
      start: opts => this.startEndless(opts),
    });
  },

  endlessMap(type, entrances, seed) {
    const theme = deriveRng(seed, 'theme').pick(['grass', 'cave', 'hell']);
    return generateMap(type, `ENDLESS|${seed}`, { theme, entrances });
  },

  startEndless(opts) {
    const owned = { perks: [], relics: [] };
    this.endless = { ...opts, owned };
    const battle = new Battle({
      map: this.endlessMap(opts.type, opts.entrances, opts.seed),
      mode: 'endless',
      seed: opts.seed,
      lives: 20,
      maxLives: 20,
      startGold: 250,
      towers: TOWER_ORDER,
      bonuses: computeBonuses([], []),
      onWaveCleared: (n, b) => {
        if (n % 5 === 0) this.endlessPick(n, b);
      },
      onEnd: res => this.endlessOver(res),
    });
    this.enterBattle(battle, '无尽模式的进度不会保存。');
    battle.banner(`无尽模式 · ${opts.type === 'maze' ? '迷宫地图' : '路线地图'}`, '#ffffff');
  },

  endlessPick(n, b) {
    const owned = this.endless.owned;
    const options = endlessPickOptions(this.endless.seed, n, owned);
    if (!options.length) return;
    b.paused = true;
    Sound.play('reward');
    showPick(`坚持了 ${n} 波！`, options, {
      pick: card => {
        if (card.kind === 'perk') owned.perks.push(card.key);
        else {
          owned.relics.push(card.key);
          if (card.key === 'fortress') { b.maxLives += 5; b.lives += 5; }
          if (card.key === 'crown') { b.maxLives = Math.max(5, b.maxLives - 4); b.lives = Math.min(b.lives, b.maxLives); }
        }
        b.setBonuses(computeBonuses(owned.relics, owned.perks));
        b.toast(`获得 ${cardInfo(card).title}`, '#ffd060');
        UI.hide();
        b.paused = false;
      },
    });
  },

  endlessOver(res) {
    const type = this.endless.type;
    const isRecord = res.waves > this.meta.endless[type];
    if (isRecord) {
      this.meta.endless[type] = res.waves;
      saveMeta(this.meta);
    }
    this.battle = null;
    this.battleUI = null;
    this.screen = 'menu';
    showEndlessEnd(res, this.meta.endless[type], isRecord, {
      again: () => this.startEndless({ ...this.endless, seed: randomSeedCode() }),
      ok: () => this.title(),
    });
  },

  // ---------- 战斗通用 ----------
  enterBattle(battle, quitHint) {
    this.battle = battle;
    this.screen = 'battle';
    const openMenu = () => {
      if (battle.state !== 'playing') return;
      const wasPaused = battle.paused;
      battle.paused = true;
      const menu = () => showPause({
        quitHint,
        resume: () => { UI.hide(); battle.paused = wasPaused; },
        help: () => showHelp({ back: menu }),
        quit: () => (this.run && battle.cfg.mode === 'run' ? this.runMap() : this.title()),
      });
      menu();
    };
    this.battleUI = new BattleUI(battle, {
      onMenu: openMenu,
      toast: text => battle.toast(text),
    });
    this.accumulator = 0;
    UI.hide();
  },

  update(dt) {
    const b = this.battle;
    if (!b) return;
    this.accumulator += Math.min(0.1, dt) * b.speed;
    let n = 0;
    while (this.accumulator >= STEP && n < 12) {
      b.update(STEP);
      this.accumulator -= STEP;
      n++;
    }
    if (n >= 12) this.accumulator = 0;
  },

  render(now) {
    const k = canvas.width / VIEW_W;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    if (this.screen === 'loading') {
      drawText(ctx, this.error || '加载中…', VIEW_W / 2, VIEW_H / 2, { size: 14, align: 'center', color: this.error ? '#ff6060' : '#fff' });
      return;
    }
    if (this.battleUI) {
      this.battleUI.render(ctx);
      return;
    }
    if (this.bgMap) {
      ctx.save();
      const s = VIEW_W / (MAP_W * TILE);
      const drift = Math.sin(now / 6000) * 20;
      ctx.translate(-drift - 10, -((MAP_H * TILE * s) - VIEW_H) / 2);
      ctx.scale(s, s);
      drawMap(ctx, this.bgMap, now / 1000);
      ctx.restore();
      ctx.fillStyle = 'rgba(8,8,16,0.62)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  },
};

// ---------- 输入 ----------
function toView(e) {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * VIEW_W, y: ((e.clientY - r.top) / r.height) * VIEW_H };
}

canvas.addEventListener('pointermove', e => {
  if (!App.battleUI || e.pointerType === 'touch') return;
  const p = toView(e);
  App.battleUI.onMouseMove(p.x, p.y);
});
canvas.addEventListener('pointerdown', e => {
  Sound.unlock();
  if (e.pointerType === 'touch') e.preventDefault();
  if (!App.battleUI || UI.active) return;
  const p = toView(e);
  App.battleUI.onMouseDown(p.x, p.y, e.button, e.shiftKey, e.pointerType === 'touch');
});
canvas.addEventListener('pointerleave', e => {
  if (App.battleUI && e.pointerType !== 'touch') App.battleUI.hoverCell = null;
});
canvas.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => {
  Sound.unlock();
  if (e.target && e.target.tagName === 'INPUT') return;
  if (App.battleUI && !UI.active) {
    if (e.code === 'Space' || e.code === 'Backspace') e.preventDefault();
    App.battleUI.onKey(e.code, e.shiftKey);
  } else if (e.code === 'Escape' && App.battle && UI.active && App.battle.state === 'playing') {
    const resume = UI.root.querySelector('[data-act="resume"]');
    if (resume) resume.click();
  }
});
window.addEventListener('pointerdown', () => Sound.unlock(), { once: true });
window.addEventListener('blur', () => {
  if (App.battle && App.battle.state === 'playing' && !UI.active && App.battleUI) App.battleUI.hooks.onMenu();
});

// ---------- 启动 ----------
UI.init(uiRoot);
TouchControls.setupPage();
resize();
window.addEventListener('resize', resize);

imagesReady()
  .then(() => App.title())
  .catch(err => {
    App.error = `${err.message}（请确认 td 文件夹位于 game 目录内）`;
  });

let last = performance.now();
function frame(now) {
  const dt = (now - last) / 1000;
  last = now;
  try {
    App.update(dt);
    App.render(now);
  } catch (err) {
    console.error(err);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
