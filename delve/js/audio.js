'use strict';

// WebAudio 实时合成音效
const Sound = (() => {
  let ac = null;
  let master = null;
  let muted = false;
  let noiseBuf = null;
  const lastPlay = new Map();

  function ensure() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = 0.22;
      master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }

  let vol = 1;

  function tone({ type = 'square', f0 = 440, f1 = f0, dur = 0.1, v = 0.4, delay = 0 }) {
    const t = ac.currentTime + delay;
    const o = ac.createOscillator();
    const gn = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    gn.gain.setValueAtTime(v * vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(gn).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise({ dur = 0.1, v = 0.4, freq = 1000, q = 1, delay = 0, type = 'bandpass' }) {
    const t = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const gn = ac.createGain();
    gn.gain.setValueAtTime(v * vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(gn).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  const arp = (notes, step = 0.07, type = 'square', v = 0.25) =>
    notes.forEach((f, i) => tone({ type, f0: f, f1: f, dur: step * 1.6, v, delay: i * step }));

  const presets = {
    jump: () => tone({ f0: 260, f1: 520, dur: 0.12, v: 0.18 }),
    double: () => { tone({ f0: 400, f1: 900, dur: 0.14, v: 0.16 }); noise({ dur: 0.12, v: 0.12, freq: 3000 }); },
    land: () => noise({ dur: 0.08, v: 0.25, freq: 300 }),
    dig: () => noise({ dur: 0.05, v: 0.25, freq: 900 + Math.random() * 600, q: 2 }),
    break: () => { noise({ dur: 0.14, v: 0.35, freq: 500, q: 0.8 }); tone({ type: 'triangle', f0: 200, f1: 90, dur: 0.1, v: 0.15 }); },
    clink: () => { tone({ type: 'triangle', f0: 1800, f1: 1600, dur: 0.08, v: 0.15 }); noise({ dur: 0.05, v: 0.2, freq: 4000 }); },
    place: () => { noise({ dur: 0.08, v: 0.3, freq: 350 }); tone({ type: 'triangle', f0: 180, f1: 140, dur: 0.06, v: 0.2 }); },
    loot: () => arp([880, 1175], 0.05, 'triangle', 0.18),
    pickup: () => arp([660, 990], 0.04, 'square', 0.1),
    treasure: () => arp([988, 1319, 1568], 0.05, 'square', 0.12),
    equip: () => arp([523, 659, 784, 1047], 0.07, 'square', 0.18),
    chest: () => { noise({ dur: 0.1, v: 0.3, freq: 700 }); arp([659, 880, 1175], 0.07, 'square', 0.16); },
    torch: () => noise({ dur: 0.3, v: 0.25, freq: 600, q: 0.5 }),
    eat: () => { noise({ dur: 0.06, v: 0.25, freq: 800 }); noise({ dur: 0.06, v: 0.25, freq: 700, delay: 0.1 }); },
    drink: () => arp([400, 500, 600], 0.06, 'sine', 0.25),
    heal: () => arp([523, 659, 784], 0.07, 'triangle', 0.3),
    fuse: () => noise({ dur: 0.4, v: 0.18, freq: 5000, type: 'highpass' }),
    boom: () => { noise({ dur: 0.6, v: 0.7, freq: 120, q: 0.6 }); tone({ type: 'sine', f0: 110, f1: 30, dur: 0.5, v: 0.6 }); },
    slash: () => noise({ dur: 0.08, v: 0.3, freq: 2800, q: 0.8 }),
    shoot: () => { tone({ type: 'triangle', f0: 900, f1: 250, dur: 0.14, v: 0.3 }); noise({ dur: 0.08, v: 0.2, freq: 4000 }); },
    hit: () => { noise({ dur: 0.1, v: 0.45, freq: 900 }); tone({ f0: 220, f1: 70, dur: 0.1, v: 0.25 }); },
    hurt: () => { tone({ type: 'sawtooth', f0: 420, f1: 90, dur: 0.28, v: 0.32 }); noise({ dur: 0.15, v: 0.25, freq: 600 }); },
    enemyDie: () => { noise({ dur: 0.25, v: 0.4, freq: 500 }); tone({ f0: 300, f1: 60, dur: 0.25, v: 0.2 }); },
    emerge: () => { tone({ type: 'sawtooth', f0: 90, f1: 220, dur: 0.3, v: 0.25 }); noise({ dur: 0.25, v: 0.3, freq: 300 }); },
    alert: () => tone({ type: 'square', f0: 700, f1: 1100, dur: 0.12, v: 0.15 }),
    fire: () => noise({ dur: 0.25, v: 0.3, freq: 400, q: 0.6 }),
    sizzle: () => noise({ dur: 0.35, v: 0.35, freq: 2500, q: 0.4, type: 'highpass' }),
    die: () => { tone({ type: 'square', f0: 392, f1: 98, dur: 0.9, v: 0.3 }); noise({ dur: 0.4, v: 0.3, freq: 400 }); },
    extract: () => { tone({ type: 'sine', f0: 200, f1: 1600, dur: 0.9, v: 0.35 }); arp([523, 659, 784, 1047, 1319], 0.1, 'triangle', 0.2); },
    quake: () => { noise({ dur: 1.2, v: 0.5, freq: 80, q: 0.5 }); tone({ type: 'sine', f0: 50, f1: 35, dur: 1.2, v: 0.4 }); },
    warn: () => arp([440, 330, 440, 330], 0.18, 'square', 0.2),
    select: () => tone({ f0: 660, f1: 880, dur: 0.06, v: 0.15 }),
    victory: () => arp([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.11, 'square', 0.2),
    defeat: () => arp([392, 349, 311, 262], 0.22, 'triangle', 0.35),
  };

  return {
    unlock() { ensure(); },
    // v：音量系数（用于按距离衰减）；gap：同一音效的最短间隔，避免叠音爆音
    play(name, v = 1, gap = 0.03) {
      if (muted || !presets[name] || v <= 0.02) return;
      if (!ensure()) return;
      const now = ac.currentTime;
      if (now - (lastPlay.get(name) || -1) < gap) return;
      lastPlay.set(name, now);
      vol = v;
      presets[name]();
      vol = 1;
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
  };
})();
