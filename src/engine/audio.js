/* Audio: procedural WebAudio SFX + a generative chiptune arrangement of
 * Korobeiniki (public-domain folk melody). Any sound can be overridden by a
 * real audio file via assets/manifest.js — overrides play through <audio>
 * elements, synthesis through WebAudio. Volumes and mute persist in settings.
 *
 * The AudioContext is created lazily on the first user gesture (autoplay
 * policy) — call Audio.unlock() from any click/keydown. */
(function (T) {
  'use strict';

  let ctx = null;
  let masterGain = null;
  let sfxGain = null;
  let musicGain = null;

  const vol = { master: 0.8, sfx: 0.9, music: 0.5, muted: false };

  function ensureCtx() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    masterGain = ctx.createGain();
    sfxGain = ctx.createGain();
    musicGain = ctx.createGain();
    sfxGain.connect(masterGain);
    musicGain.connect(masterGain);
    masterGain.connect(ctx.destination);
    applyVolumes();
    return true;
  }

  function applyVolumes() {
    if (!ctx) return;
    masterGain.gain.value = vol.muted ? 0 : vol.master;
    sfxGain.gain.value = vol.sfx;
    musicGain.gain.value = vol.music * 0.55; // music sits under the SFX
  }

  // --- Synth helpers --------------------------------------------------------
  function tone({ f0, f1, dur = 0.08, type = 'square', gain = 0.15, when = 0, dest }) {
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(dest || sfxGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  let noiseBuf = null;
  function noise({ dur = 0.1, gain = 0.2, cutoff = 2000, hp = false, when = 0, dest }) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = hp ? 'highpass' : 'lowpass';
    filter.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(dest || sfxGain);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  function arp(freqs, stepDur, opts = {}) {
    freqs.forEach((f, i) => {
      tone(Object.assign({ f0: f, dur: opts.dur || stepDur * 1.6, type: opts.type || 'square', gain: opts.gain || 0.14, when: i * stepDur }, {}));
    });
  }

  // --- SFX definitions ------------------------------------------------------
  const SFX = {
    move: () => tone({ f0: 220, dur: 0.025, type: 'triangle', gain: 0.07 }),
    rotate: () => tone({ f0: 320, f1: 430, dur: 0.05, type: 'triangle', gain: 0.1 }),
    softdrop: () => tone({ f0: 150, dur: 0.02, type: 'triangle', gain: 0.045 }),
    harddrop: () => {
      noise({ dur: 0.09, gain: 0.25, cutoff: 900 });
      tone({ f0: 130, f1: 55, dur: 0.12, type: 'sine', gain: 0.3 });
    },
    lock: () => tone({ f0: 210, f1: 160, dur: 0.045, type: 'square', gain: 0.09 }),
    hold: () => tone({ f0: 330, f1: 250, dur: 0.06, type: 'triangle', gain: 0.1 }),
    garbage: () => {
      noise({ dur: 0.25, gain: 0.22, cutoff: 500 });
      tone({ f0: 90, f1: 45, dur: 0.3, type: 'sine', gain: 0.25 });
    },
    clear1: () => tone({ f0: 440, f1: 880, dur: 0.16, type: 'sawtooth', gain: 0.13 }),
    clear2: () => {
      tone({ f0: 440, f1: 990, dur: 0.18, type: 'sawtooth', gain: 0.14 });
      tone({ f0: 660, dur: 0.1, type: 'triangle', gain: 0.08, when: 0.05 });
    },
    clear3: () => {
      tone({ f0: 440, f1: 1100, dur: 0.2, type: 'sawtooth', gain: 0.15 });
      arp([660, 784], 0.06, { gain: 0.09 });
    },
    tetris: () => {
      arp([523, 659, 784, 1047], 0.055, { gain: 0.16 });
      noise({ dur: 0.3, gain: 0.1, cutoff: 6000, hp: true, when: 0.1 });
    },
    tspin: () => {
      arp([660, 880, 990, 1320], 0.045, { type: 'triangle', gain: 0.15 });
    },
    perfect: () => {
      arp([523, 659, 784, 1047, 1319, 1568], 0.06, { gain: 0.16 });
      noise({ dur: 0.5, gain: 0.12, cutoff: 7000, hp: true, when: 0.15 });
    },
    combo: (n) => tone({ f0: 392 * Math.pow(2, Math.min(n, 12) / 12), dur: 0.07, type: 'square', gain: 0.11 }),
    b2b: () => arp([784, 988], 0.05, { gain: 0.1 }),
    levelup: () => arp([440, 554, 659, 880], 0.07, { gain: 0.14 }),
    gameover: () => {
      arp([392, 330, 262, 196], 0.16, { type: 'triangle', gain: 0.16, dur: 0.3 });
      noise({ dur: 0.6, gain: 0.08, cutoff: 400, when: 0.2 });
    },
    countdown: () => tone({ f0: 440, dur: 0.08, type: 'square', gain: 0.12 }),
    go: () => tone({ f0: 880, dur: 0.18, type: 'square', gain: 0.14 }),
    click: () => tone({ f0: 600, f1: 500, dur: 0.03, type: 'triangle', gain: 0.08 }),

    // --- Battle mode ---
    purchase: () => {
      arp([660, 880, 1170], 0.045, { type: 'triangle', gain: 0.13 });
      noise({ dur: 0.14, gain: 0.06, cutoff: 6000, hp: true });
    },
    deny: () => tone({ f0: 200, f1: 120, dur: 0.12, type: 'sawtooth', gain: 0.11 }),
    /* Rising siren: an attack is inbound and will land in ~500ms. */
    incoming: () => {
      tone({ f0: 300, f1: 900, dur: 0.42, type: 'sawtooth', gain: 0.13 });
      tone({ f0: 302, f1: 906, dur: 0.42, type: 'sawtooth', gain: 0.09 });
    },
    /* Your attack landed on someone else. */
    attackSent: () => arp([880, 660, 440], 0.05, { type: 'square', gain: 0.11 }),
    ko: () => {
      arp([523, 659, 784, 1047], 0.07, { gain: 0.15 });
      noise({ dur: 0.4, gain: 0.09, cutoff: 5000, hp: true, when: 0.1 });
    },
    victory: () => {
      arp([523, 659, 784, 1047, 1319], 0.11, { gain: 0.17, dur: 0.4 });
      noise({ dur: 0.8, gain: 0.1, cutoff: 7000, hp: true, when: 0.2 });
    },
  };

  // --- Music: Korobeiniki, A minor ------------------------------------------
  // [midi, beats]; midi 0 = rest. 8 bars of 4/4 = 32 beats per loop.
  const MELODY = [
    [76, 1], [71, 0.5], [72, 0.5], [74, 1], [72, 0.5], [71, 0.5],
    [69, 1], [69, 0.5], [72, 0.5], [76, 1], [74, 0.5], [72, 0.5],
    [71, 1], [71, 0.5], [72, 0.5], [74, 1], [76, 1],
    [72, 1], [69, 1], [69, 2],
    [0, 0.5], [74, 1], [77, 0.5], [81, 1], [79, 0.5], [77, 0.5],
    [76, 1.5], [72, 0.5], [76, 1], [74, 0.5], [72, 0.5],
    [71, 1], [71, 0.5], [72, 0.5], [74, 1], [76, 1],
    [72, 1], [69, 1], [69, 1], [0, 1],
  ];
  // Chord root per bar (midi): Am Am E7 Am / Dm C E7 Am
  const BASS_ROOTS = [45, 45, 40, 45, 38, 36, 40, 45];

  const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  const music = {
    playing: false,
    bpm: 138,
    nextTime: 0,
    melodyIdx: 0,
    melodyBeat: 0,   // beat position where the next melody note starts
    beat: 0,         // next bass/hat beat to schedule
    timer: 0,
    el: null,        // <audio> element when a real music asset exists
  };

  function scheduleMelodyNote(atTime, midi, beats) {
    if (midi === 0) return;
    const spb = 60 / music.bpm;
    const dur = Math.max(beats * spb * 0.9, 0.1);
    const f = midiHz(midi);
    // Two slightly detuned squares through a lowpass -> warm chip lead.
    [0, 3].forEach((cents) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2400;
      osc.type = 'square';
      osc.frequency.value = f * Math.pow(2, cents / 1200);
      g.gain.setValueAtTime(0.0001, atTime);
      g.gain.exponentialRampToValueAtTime(0.055, atTime + 0.01);
      g.gain.setValueAtTime(0.055, atTime + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, atTime + dur);
      osc.connect(lp).connect(g).connect(musicGain);
      osc.start(atTime);
      osc.stop(atTime + dur + 0.02);
    });
  }

  function scheduleBeat(atTime, beatIndex) {
    const spb = 60 / music.bpm;
    const bar = Math.floor((beatIndex % 32) / 4);
    const root = midiHz(BASS_ROOTS[bar]);
    // Bass: root on the beat, fifth on the off-beat.
    [[0, root], [0.5, root * Math.pow(2, 7 / 12)]].forEach(([off, f]) => {
      const t = atTime + off * spb;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + spb * 0.45);
      osc.connect(g).connect(musicGain);
      osc.start(t);
      osc.stop(t + spb * 0.5);
    });
    // Hat on the off-beat, barely audible.
    noise({ dur: 0.03, gain: 0.025, cutoff: 8000, hp: true, when: atTime + 0.5 * spb - ctx.currentTime, dest: musicGain });
  }

  function musicScheduler() {
    if (!music.playing || !ctx) return;
    const AHEAD = 0.3;
    const spb = 60 / music.bpm;
    while (music.nextTime < ctx.currentTime + AHEAD) {
      // Schedule any melody notes starting at or before the next beat line.
      while (music.melodyBeat < music.beat + 1) {
        const [midi, beats] = MELODY[music.melodyIdx];
        const t = music.nextTime + (music.melodyBeat - music.beat) * spb;
        scheduleMelodyNote(t, midi, beats);
        music.melodyBeat += beats;
        music.melodyIdx = (music.melodyIdx + 1) % MELODY.length;
        if (music.melodyIdx === 0) music.melodyBeat = Math.ceil(music.melodyBeat / 32) * 32;
      }
      scheduleBeat(music.nextTime, music.beat);
      music.beat++;
      music.nextTime += spb;
    }
  }

  // --- Public API -----------------------------------------------------------
  const AudioSys = {
    unlock() {
      if (!ensureCtx()) return;
      if (ctx.state === 'suspended') ctx.resume();
    },

    play(name, arg) {
      // Real audio file override?
      const src = T.Assets.sfxSrc(name);
      if (src) {
        if (vol.muted) return;
        const a = new window.Audio(src);
        a.volume = Math.min(1, vol.master * vol.sfx);
        a.play().catch(() => {});
        return;
      }
      if (!ctx || vol.muted) return;
      const fn = SFX[name];
      if (fn) fn(arg);
    },

    startMusic(level) {
      if (music.playing) return;
      const src = T.Assets.musicSrc();
      if (src) {
        music.el = new window.Audio(src);
        music.el.loop = true;
        music.el.volume = vol.muted ? 0 : Math.min(1, vol.master * vol.music);
        music.el.play().catch(() => {});
        music.playing = true;
        return;
      }
      if (!ensureCtx()) return;
      music.playing = true;
      music.bpm = 138 + Math.min(level - 1, 14) * 3;
      music.nextTime = ctx.currentTime + 0.1;
      music.melodyIdx = 0;
      music.melodyBeat = 0;
      music.beat = 0;
      music.timer = setInterval(musicScheduler, 100);
    },

    stopMusic() {
      music.playing = false;
      clearInterval(music.timer);
      if (music.el) { music.el.pause(); music.el = null; }
    },

    setTempo(level) {
      music.bpm = 138 + Math.min(level - 1, 14) * 3;
    },

    setVolume(key, value) {
      vol[key] = value;
      applyVolumes();
      if (music.el) music.el.volume = vol.muted ? 0 : Math.min(1, vol.master * vol.music);
    },

    toggleMute() {
      vol.muted = !vol.muted;
      applyVolumes();
      if (music.el) music.el.volume = vol.muted ? 0 : Math.min(1, vol.master * vol.music);
      return vol.muted;
    },

    get volumes() { return Object.assign({}, vol); },
    get musicPlaying() { return music.playing; },
  };

  T.Audio = AudioSys;
})(globalThis.Tetris = globalThis.Tetris || {});
