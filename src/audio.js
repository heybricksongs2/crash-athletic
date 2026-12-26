/**
 * Crash Athletic — Procedural Web Audio Engine
 * Pure ES Module, zero external dependencies / zero external audio files.
 * Generates original chalkboard-arcade BGM (lookahead scheduler),
 * continuous girder rolling rattle & fan breeze loops, and all gameplay SFX.
 * Safely degrades to no-op in Node.js / headless environments without AudioContext.
 */

const BGM_BPM = 128;
const SIXTEENTH_SEC = 60 / BGM_BPM / 4;
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_SEC = 0.14;
const TOTAL_STEPS = 64; // 4 bars of 16 steps (original C-major arcade groove)

// MIDI note -> frequency
function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Original upbeat retro-marimba melody (MIDI numbers, null = rest)
const MELODY_PATTERN = [
  // Bar 1: Cmaj
  72, null, 76, null, 79, null, 76, 74, 72, null, 74, 76, 79, null, null, null,
  // Bar 2: Fmaj
  77, null, 81, null, 79, null, 77, 76, 74, null, 72, 74, 76, null, null, null,
  // Bar 3: Am -> Dm
  76, null, 72, null, 79, null, 76, 74, 77, null, 74, null, 72, 74, 76, null,
  // Bar 4: G7 turnaround
  79, null, 77, null, 76, null, 74, null, 72, null, 74, null, 71, null, null, null,
];

// Original bouncy square-bass line (MIDI numbers, null = rest)
const BASS_PATTERN = [
  // Bar 1: C
  48, null, null, 52, 55, null, 52, null, 48, null, 55, null, 52, null, 50, null,
  // Bar 2: F
  41, null, null, 45, 48, null, 45, null, 41, null, 48, null, 45, null, 43, null,
  // Bar 3: Am -> Dm
  45, null, null, 48, 52, null, 48, null, 50, null, null, 53, 57, null, 53, null,
  // Bar 4: G -> C pickup
  43, null, null, 47, 50, null, 47, null, 43, null, 50, null, 47, null, 48, null,
];

// Major / pentatonic note scale for music_note rails (C5..C6)
const MUSIC_RAIL_NOTES = [72, 74, 76, 77, 79, 81, 83, 84];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function createAudioEngine() {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || window.webkitAudioContext || null
      : null;

  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let sfxGain = null;
  let noiseBuffer = null;

  // Continuous nodes
  let rollGain = null;
  let rollFilter = null;
  let fanGain = null;
  let fanFilter = null;

  let muted = false;
  let bgmRunning = false;
  let bgmPaused = false;
  let schedulerTimer = null;
  let nextNoteTime = 0;
  let currentStep = 0;

  // Per-SFX rate limiting timestamps (ms)
  const lastSfxTime = new Map();

  function canPlayRateLimited(key, minGapMs) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = lastSfxTime.get(key) || 0;
    if (now - prev < minGapMs) return false;
    lastSfxTime.set(key, now);
    return true;
  }

  function createNoiseBuffer(audioCtx) {
    const length = Math.floor(audioCtx.sampleRate * 1.5);
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  function setupContinuousNodes() {
    if (!ctx || !sfxGain || !noiseBuffer) return;

    // 1. Girder rolling rattle loop
    try {
      const rollSrc = ctx.createBufferSource();
      rollSrc.buffer = noiseBuffer;
      rollSrc.loop = true;

      const rFilter = ctx.createBiquadFilter();
      rFilter.type = 'bandpass';
      rFilter.frequency.value = 180;
      rFilter.Q.value = 2.6;

      const rGain = ctx.createGain();
      rGain.gain.value = 0;

      rollSrc.connect(rFilter);
      rFilter.connect(rGain);
      rGain.connect(sfxGain);
      rollSrc.start();

      rollFilter = rFilter;
      rollGain = rGain;
    } catch {
      rollFilter = null;
      rollGain = null;
    }

    // 2. Fan breeze noise loop
    try {
      const fanSrc = ctx.createBufferSource();
      fanSrc.buffer = noiseBuffer;
      fanSrc.loop = true;

      const fFilter = ctx.createBiquadFilter();
      fFilter.type = 'bandpass';
      fFilter.frequency.value = 650;
      fFilter.Q.value = 0.85;

      const fGain = ctx.createGain();
      fGain.gain.value = 0;

      fanSrc.connect(fFilter);
      fFilter.connect(fGain);
      fGain.connect(sfxGain);
      fanSrc.start();

      fanFilter = fFilter;
      fanGain = fGain;
    } catch {
      fanFilter = null;
      fanGain = null;
    }
  }

  function ensureContext() {
    if (!AudioCtx) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.value = muted ? 0 : 0.72;
        masterGain.connect(ctx.destination);

        bgmGain = ctx.createGain();
        bgmGain.gain.value = 0.36;
        bgmGain.connect(masterGain);

        sfxGain = ctx.createGain();
        sfxGain.gain.value = 0.82;
        sfxGain.connect(masterGain);

        noiseBuffer = createNoiseBuffer(ctx);
        setupContinuousNodes();
      } catch {
        ctx = null;
        return null;
      }
    }
    return ctx;
  }

  function unlock() {
    const audioCtx = ensureContext();
    if (!audioCtx) return false;
    try {
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
    if (ctx && masterGain) {
      const now = ctx.currentTime;
      masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, now, 0.02);
    }
  }

  // --- BGM Synthesis Helpers ---

  function triggerMarimba(time, freq, duration = 0.14, gainVal = 0.24) {
    if (!ctx || !bgmGain) return;
    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2, time);

    const overGain = ctx.createGain();
    overGain.gain.setValueAtTime(0.18, time);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainVal, time + 0.008);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(env);
    overtone.connect(overGain);
    overGain.connect(env);
    env.connect(bgmGain);

    osc.start(time);
    overtone.start(time);
    osc.stop(time + duration + 0.02);
    overtone.stop(time + duration + 0.02);
  }

  function triggerSquareBass(time, freq, duration = 0.16, gainVal = 0.14) {
    if (!ctx || !bgmGain) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, time);
    filter.Q.value = 1.1;

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainVal, time + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(env);
    env.connect(bgmGain);

    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  function triggerKick(time, gainVal = 0.24) {
    if (!ctx || !bgmGain) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + 0.085);

    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gainVal, time + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

    osc.connect(env);
    env.connect(bgmGain);
    osc.start(time);
    osc.stop(time + 0.12);
  }

  function triggerHat(time, gainVal = 0.08) {
    if (!ctx || !bgmGain || !noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6200, time);
    const env = ctx.createGain();

    env.gain.setValueAtTime(gainVal, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.038);

    src.connect(filter);
    filter.connect(env);
    env.connect(bgmGain);
    src.start(time);
    src.stop(time + 0.045);
  }

  function scheduleBgmStep(step, time) {
    const mel = MELODY_PATTERN[step];
    if (mel !== null) {
      triggerMarimba(time, midiToHz(mel), step % 4 === 0 ? 0.18 : 0.13, 0.24);
    }

    const bass = BASS_PATTERN[step];
    if (bass !== null) {
      triggerSquareBass(time, midiToHz(bass), 0.16, 0.14);
    }

    const beatStep = step % 8;
    if (beatStep === 0 || beatStep === 4) {
      triggerKick(time, beatStep === 0 ? 0.26 : 0.18);
    }
    if (step % 2 === 1) {
      triggerHat(time, step % 4 === 3 ? 0.095 : 0.045);
    }
  }

  function runScheduler() {
    if (!bgmRunning || bgmPaused || !ctx) return;
    if (ctx.state === 'suspended') {
      schedulerTimer = setTimeout(runScheduler, 60);
      return;
    }

    // Clamp drift if tab was backgrounded.
    if (nextNoteTime < ctx.currentTime - 0.15) {
      nextNoteTime = ctx.currentTime + 0.04;
    }

    while (nextNoteTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
      scheduleBgmStep(currentStep, nextNoteTime);
      nextNoteTime += SIXTEENTH_SEC;
      currentStep = (currentStep + 1) % TOTAL_STEPS;
    }

    schedulerTimer = setTimeout(runScheduler, LOOKAHEAD_MS);
  }

  function clearScheduler() {
    if (schedulerTimer !== null) {
      clearTimeout(schedulerTimer);
      schedulerTimer = null;
    }
  }

  function startBgm() {
    const audioCtx = ensureContext();
    if (!audioCtx) return;
    if (bgmRunning && !bgmPaused) return;
    bgmRunning = true;
    bgmPaused = false;
    currentStep = 0;
    nextNoteTime = audioCtx.currentTime + 0.05;
    clearScheduler();
    runScheduler();
  }

  function stopBgm() {
    bgmRunning = false;
    bgmPaused = false;
    clearScheduler();
    currentStep = 0;
  }

  function pauseBgm() {
    if (!bgmRunning) return;
    bgmPaused = true;
    clearScheduler();
  }

  function resumeBgm() {
    if (!bgmRunning || !bgmPaused || !ctx) return;
    bgmPaused = false;
    nextNoteTime = ctx.currentTime + 0.05;
    clearScheduler();
    runScheduler();
  }

  // --- Continuous Sounds ---

  function setRollSound(speedRatio = 0, grounded = false) {
    if (!ctx || !rollGain || !rollFilter) return;
    const now = ctx.currentTime;
    const spd = clamp(Number(speedRatio) || 0, 0, 1.5);
    const active = Boolean(grounded) && spd > 0.04 && !muted && ctx.state === 'running';
    const targetGain = active ? Math.min(0.14, 0.025 + spd * 0.085) : 0;
    const targetFreq = 120 + spd * 240;
    rollGain.gain.setTargetAtTime(targetGain, now, 0.04);
    rollFilter.frequency.setTargetAtTime(targetFreq, now, 0.05);
  }

  function setFanSound(blowLevel = 0) {
    if (!ctx || !fanGain || !fanFilter) return;
    const now = ctx.currentTime;
    const lv = clamp(Number(blowLevel) || 0, 0, 1);
    const active = lv > 0.03 && !muted && ctx.state === 'running';
    const targetGain = active ? lv * 0.19 : 0;
    const targetFreq = 420 + lv * 1050;
    fanGain.gain.setTargetAtTime(targetGain, now, 0.05);
    fanFilter.frequency.setTargetAtTime(targetFreq, now, 0.06);
  }

  // --- SFX Helpers ---

  function tone(freqStart, freqEnd, duration, type = 'sine', gainVal = 0.25, delay = 0) {
    if (!ctx || !sfxGain) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, start);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + duration);
    }

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gainVal, start + Math.min(0.01, duration * 0.2));
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(env);
    env.connect(sfxGain);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  function noiseBurst(duration, filterType, freq, gainVal = 0.2, delay = 0, q = 1.0) {
    if (!ctx || !sfxGain || !noiseBuffer) return;
    const start = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, start);
    filter.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gainVal, start + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(env);
    env.connect(sfxGain);
    src.start(start);
    src.stop(start + duration + 0.02);
  }

  function playSfx(name, opts = {}) {
    if (!ctx || muted || ctx.state !== 'running') return;

    switch (name) {
      case 'banana':
        tone(660, 990, 0.09, 'triangle', 0.26, 0);
        tone(990, 1320, 0.14, 'sine', 0.22, 0.06);
        break;

      case 'coin':
        tone(988, 988, 0.08, 'square', 0.14, 0);
        tone(1319, 1319, 0.24, 'square', 0.14, 0.07);
        break;

      case 'one_up': {
        const notes = [523, 659, 784, 1047, 784, 1047];
        notes.forEach((f, i) => tone(f, f, 0.1, 'triangle', 0.24, i * 0.07));
        break;
      }

      case 'checkpoint':
        tone(523, 523, 0.1, 'triangle', 0.24, 0);
        tone(659, 659, 0.1, 'triangle', 0.24, 0.08);
        tone(784, 784, 0.22, 'triangle', 0.26, 0.16);
        break;

      case 'shortcut':
        tone(587, 880, 0.1, 'square', 0.12, 0);
        tone(880, 1175, 0.12, 'triangle', 0.22, 0.07);
        tone(1175, 1568, 0.2, 'sine', 0.24, 0.15);
        break;

      case 'crash':
        noiseBurst(0.28, 'lowpass', 950, 0.36, 0, 0.7);
        tone(220, 58, 0.26, 'sawtooth', 0.2, 0);
        tone(140, 42, 0.34, 'triangle', 0.26, 0.05);
        break;

      case 'collapse':
        // Boss END_FALL platform crumbling drop sound
        noiseBurst(0.45, 'lowpass', 680, 0.34, 0, 0.6);
        noiseBurst(0.32, 'bandpass', 320, 0.24, 0.12, 0.9);
        tone(180, 46, 0.42, 'sawtooth', 0.18, 0);
        tone(120, 34, 0.55, 'triangle', 0.24, 0.08);
        break;

      case 'respawn':
        tone(392, 523, 0.11, 'sine', 0.18, 0);
        tone(523, 659, 0.15, 'triangle', 0.18, 0.07);
        break;

      case 'music_note': {
        if (!canPlayRateLimited('music_note', 70)) return;
        const idx = clamp(Math.floor(Number(opts.note) || 0), 0, MUSIC_RAIL_NOTES.length - 1);
        const freq = midiToHz(MUSIC_RAIL_NOTES[idx]);
        tone(freq, freq, 0.22, 'triangle', 0.24, 0);
        tone(freq * 2, freq * 2, 0.12, 'sine', 0.08, 0);
        break;
      }

      case 'mech_sound':
      case 'gear':
        if (!canPlayRateLimited('gear', 65)) return;
        tone(310, 420, 0.045, 'square', 0.07, 0);
        noiseBurst(0.03, 'bandpass', 1800, 0.08, 0, 3.0);
        break;

      case 'catapult':
      case 'launch':
        if (!canPlayRateLimited('launch', 90)) return;
        tone(190, 680, 0.16, 'sawtooth', 0.16, 0);
        tone(260, 880, 0.18, 'triangle', 0.22, 0.02);
        noiseBurst(0.12, 'bandpass', 1200, 0.14, 0, 1.2);
        break;

      case 'impact': {
        if (!canPlayRateLimited('impact', 55)) return;
        const intensity = clamp(Number(opts.intensity) || 0.5, 0.1, 1);
        noiseBurst(0.09, 'lowpass', 420 + intensity * 700, 0.16 * intensity, 0, 0.8);
        tone(150 + intensity * 70, 62, 0.08, 'triangle', 0.2 * intensity, 0);
        break;
      }

      case 'bumper':
        if (!canPlayRateLimited('bumper', 60)) return;
        tone(240, 520, 0.09, 'sine', 0.26, 0);
        tone(480, 260, 0.12, 'triangle', 0.16, 0.05);
        break;

      case 'clear': {
        const fanfare = [
          { f: 523, t: 0.0, d: 0.11 },
          { f: 659, t: 0.11, d: 0.11 },
          { f: 784, t: 0.22, d: 0.11 },
          { f: 1047, t: 0.33, d: 0.35 },
          { f: 784, t: 0.44, d: 0.12 },
          { f: 1047, t: 0.58, d: 0.52 },
        ];
        for (const n of fanfare) {
          tone(n.f, n.f, n.d, 'triangle', 0.26, n.t);
          tone(n.f * 0.5, n.f * 0.5, n.d, 'square', 0.06, n.t);
        }
        break;
      }

      case 'gameover': {
        const desc = [392, 349, 311, 262];
        desc.forEach((f, i) => {
          tone(f, f * 0.96, 0.24, 'triangle', 0.22, i * 0.18);
        });
        break;
      }

      case 'click':
        if (!canPlayRateLimited('click', 35)) return;
        tone(760, 920, 0.04, 'triangle', 0.12, 0);
        break;

      default:
        break;
    }
  }

  return {
    unlock,
    setMuted,
    startBgm,
    stopBgm,
    pauseBgm,
    resumeBgm,
    setRollSound,
    setFanSound,
    playSfx,
  };
}
