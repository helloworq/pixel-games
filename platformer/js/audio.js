'use strict';

// 基于 WebAudio 实时合成的音效，无需额外音频文件
const Sound = (() => {
  let ac = null;
  let master = null;
  let muted = false;
  let noiseBuf = null;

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
    jump: () => tone({ f0: 260, f1: 520, dur: 0.12, vol: 0.2 }),
    double: () => { tone({ f0: 400, f1: 900, dur: 0.14, vol: 0.18 }); noise({ dur: 0.12, vol: 0.15, freq: 3000 }); },
    land: () => noise({ dur: 0.06, vol: 0.2, freq: 300 }),
    slash: () => noise({ dur: 0.09, vol: 0.35, freq: 2800, q: 0.8 }),
    hit: () => { noise({ dur: 0.1, vol: 0.5, freq: 900 }); tone({ f0: 220, f1: 70, dur: 0.12, vol: 0.3 }); },
    hurt: () => { tone({ type: 'sawtooth', f0: 420, f1: 90, dur: 0.28, vol: 0.35 }); noise({ dur: 0.15, vol: 0.3, freq: 600 }); },
    coin: () => arp([988, 1319], 0.06, 'square', 0.18),
    heal: () => arp([523, 659, 784, 1047], 0.07, 'triangle', 0.35),
    key: () => arp([784, 988, 1175, 1568], 0.08, 'square', 0.2),
    shoot: () => { tone({ type: 'triangle', f0: 900, f1: 250, dur: 0.14, vol: 0.35 }); noise({ dur: 0.08, vol: 0.2, freq: 4000 }); },
    empty: () => tone({ f0: 150, f1: 120, dur: 0.08, vol: 0.2 }),
    dash: () => noise({ dur: 0.2, vol: 0.3, freq: 1200, q: 0.5 }),
    enemyDie: () => { noise({ dur: 0.25, vol: 0.45, freq: 500 }); tone({ f0: 300, f1: 60, dur: 0.25, vol: 0.25 }); },
    fire: () => { noise({ dur: 0.3, vol: 0.35, freq: 400, q: 0.6 }); tone({ type: 'sawtooth', f0: 180, f1: 90, dur: 0.2, vol: 0.12 }); },
    sizzle: () => noise({ dur: 0.35, vol: 0.4, freq: 2500, q: 0.4, type: 'highpass' }),
    slam: () => { noise({ dur: 0.5, vol: 0.7, freq: 120, q: 0.7 }); tone({ type: 'sine', f0: 90, f1: 30, dur: 0.5, vol: 0.6 }); },
    roar: () => { tone({ type: 'sawtooth', f0: 120, f1: 60, dur: 0.9, vol: 0.4 }); noise({ dur: 0.9, vol: 0.4, freq: 300, q: 0.5 }); },
    chest: () => { noise({ dur: 0.1, vol: 0.3, freq: 700 }); arp([659, 880, 1175], 0.07, 'square', 0.18); },
    checkpoint: () => arp([392, 523, 659, 784], 0.09, 'triangle', 0.35),
    portal: () => { tone({ type: 'sine', f0: 200, f1: 1600, dur: 0.9, vol: 0.35 }); arp([523, 659, 784, 1047, 1319], 0.1, 'triangle', 0.2); },
    die: () => { tone({ type: 'square', f0: 392, f1: 98, dur: 0.9, vol: 0.3 }); noise({ dur: 0.4, vol: 0.3, freq: 400 }); },
    parry: () => { tone({ f0: 1800, f1: 1200, dur: 0.12, vol: 0.2 }); noise({ dur: 0.08, vol: 0.3, freq: 5000 }); },
    select: () => tone({ f0: 660, f1: 880, dur: 0.08, vol: 0.2 }),
    victory: () => arp([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.12, 'square', 0.22),
    gameover: () => arp([392, 349, 311, 262], 0.22, 'triangle', 0.35),
  };

  return {
    unlock() { ensure(); },
    play(name) {
      if (muted || !presets[name]) return;
      if (!ensure()) return;
      presets[name]();
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
  };
})();
