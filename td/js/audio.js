'use strict';

// WebAudio 实时合成音效（无需音频文件）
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
      master.gain.value = 0.2;
      master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }

  function tone({ type = 'square', f0 = 440, f1 = f0, dur = 0.1, vol = 0.4, delay = 0 }) {
    const t = ac.currentTime + delay;
    const o = ac.createOscillator();
    const gn = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(gn).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise({ dur = 0.1, vol = 0.4, freq = 1000, q = 1, delay = 0, type = 'bandpass' }) {
    const t = ac.currentTime + delay;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const gn = ac.createGain();
    gn.gain.setValueAtTime(vol, t);
    gn.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(gn).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  const arp = (notes, step = 0.07, type = 'square', vol = 0.25) =>
    notes.forEach((f, i) => tone({ type, f0: f, f1: f, dur: step * 1.6, vol, delay: i * step }));

  const presets = {
    arrow: () => noise({ dur: 0.06, vol: 0.18, freq: 3500, q: 1.2 }),
    boulder: () => { noise({ dur: 0.12, vol: 0.25, freq: 400 }); },
    boom: () => { noise({ dur: 0.25, vol: 0.4, freq: 180, q: 0.7 }); tone({ type: 'sine', f0: 110, f1: 40, dur: 0.25, vol: 0.3 }); },
    frost: () => tone({ type: 'triangle', f0: 1400, f1: 700, dur: 0.12, vol: 0.15 }),
    fire: () => noise({ dur: 0.18, vol: 0.12, freq: 500, q: 0.5 }),
    zap: () => { noise({ dur: 0.12, vol: 0.25, freq: 5000, q: 0.6, type: 'highpass' }); tone({ type: 'sawtooth', f0: 900, f1: 200, dur: 0.1, vol: 0.12 }); },
    hit: () => noise({ dur: 0.05, vol: 0.12, freq: 1200 }),
    die: () => { noise({ dur: 0.12, vol: 0.18, freq: 600 }); tone({ f0: 320, f1: 120, dur: 0.1, vol: 0.08 }); },
    coin: () => arp([988, 1319], 0.05, 'square', 0.12),
    build: () => { noise({ dur: 0.1, vol: 0.3, freq: 300 }); arp([392, 523], 0.06, 'square', 0.15); },
    upgrade: () => arp([523, 659, 784, 1047], 0.06, 'square', 0.18),
    sell: () => arp([784, 523], 0.07, 'triangle', 0.25),
    error: () => tone({ f0: 160, f1: 120, dur: 0.12, vol: 0.25 }),
    click: () => tone({ f0: 700, f1: 900, dur: 0.05, vol: 0.12 }),
    wave: () => { tone({ type: 'sawtooth', f0: 110, f1: 220, dur: 0.5, vol: 0.2 }); arp([330, 440], 0.15, 'square', 0.12); },
    leak: () => { tone({ type: 'sawtooth', f0: 300, f1: 80, dur: 0.3, vol: 0.3 }); noise({ dur: 0.2, vol: 0.25, freq: 400 }); },
    boss: () => { tone({ type: 'sawtooth', f0: 90, f1: 50, dur: 1.2, vol: 0.4 }); noise({ dur: 1.0, vol: 0.35, freq: 250, q: 0.5 }); },
    roar: () => { tone({ type: 'sawtooth', f0: 140, f1: 60, dur: 0.6, vol: 0.3 }); noise({ dur: 0.5, vol: 0.3, freq: 300, q: 0.5 }); },
    victory: () => arp([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.11, 'square', 0.2),
    defeat: () => arp([392, 349, 311, 262], 0.22, 'triangle', 0.35),
    reward: () => arp([659, 880, 1175], 0.08, 'triangle', 0.3),
    heal: () => arp([523, 659, 784], 0.07, 'triangle', 0.3),
  };

  return {
    unlock() { ensure(); },
    // gap：同一音效的最小间隔（秒），避免大量塔同时开火时爆音
    play(name, gap = 0.04) {
      if (muted || !presets[name]) return;
      if (!ensure()) return;
      const now = ac.currentTime;
      if (now - (lastPlay.get(name) || -1) < gap) return;
      lastPlay.set(name, now);
      presets[name]();
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    get muted() { return muted; },
  };
})();
