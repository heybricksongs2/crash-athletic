import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  BANANA_POINTS,
  COIN_POINTS,
  COURSE_CLEAR_BONUS,
  EXTRA_LIFE_SCORE_STEP,
  INITIAL_LIVES,
  MECH_KINDS,
  RAIL_TYPES,
  TIME_LIMIT_SEC,
} from '../src/constants.js';
import {
  createInitialState,
  getActiveHint,
  getGhostSampleAt,
  retryCheckpoint,
  startRun,
  stepGame,
  togglePause,
} from '../src/engine.js';
import { createStorage } from '../src/storage.js';

const NEUTRAL = {
  tilt: 0,
  rawTiltDeg: 0,
  rBtn: false,
  lBtn: false,
  rStickDelta: 0,
  lStickDelta: 0,
  rStickX: 0,
  blow: 0,
  micLevel: 0,
};

function makeMiniCourse() {
  return {
    id: 'mini',
    name: 'Mini Test Course',
    bounds: { minX: -200, maxX: 1200, minY: -200, maxY: 600 },
    spawn: { x: 100, y: 200 },
    areas: [
      { index: 0, name: 'A1' },
      { index: 1, name: 'A2' },
      { index: 2, name: 'A3' },
    ],
    rails: [
      { x1: 0, y1: 225, x2: 1000, y2: 225, type: RAIL_TYPES.NORMAL },
    ],
    mechanisms: [
      {
        id: 'fan1',
        kind: MECH_KINDS.FAN_MOVE,
        x1: 260,
        y1: 225,
        x2: 340,
        y2: 225,
        dx: 0,
        dy: -80,
        speed: 100,
      },
    ],
    checkpoints: [
      { index: 0, label: 'AREA 1', x: 100, y: 200, areaIndex: 0 },
      { index: 1, label: 'AREA 2', x: 400, y: 200, areaIndex: 1 },
      { index: 2, label: 'AREA 3', x: 700, y: 200, areaIndex: 2 },
    ],
    goal: { x: 860, y: 120, width: 90, height: 110 },
    bananas: [
      ...Array.from({ length: 35 }, (_, i) => ({
        id: `b${i}`,
        x: i === 0 ? 105 : 9999,
        y: i === 0 ? 200 : 9999,
        area: 0,
      })),
    ],
    coins: [
      { id: 'c0', x: 108, y: 200, area: 0 },
      { id: 'c1', x: 109, y: 200, area: 0 },
      { id: 'c2', x: 110, y: 200, area: 0 },
      { id: 'c3', x: 111, y: 200, area: 0 },
    ],
    oneUps: [],
  };
}

function moveCartTo(state, x, y) {
  state.cart.lw.x = x - 22;
  state.cart.lw.y = y;
  state.cart.lw.vx = 0;
  state.cart.lw.vy = 0;
  state.cart.rw.x = x + 22;
  state.cart.rw.y = y;
  state.cart.rw.vx = 0;
  state.cart.rw.vy = 0;
  state.cart.head.x = x;
  state.cart.head.y = y - 34;
  state.cart.head.vx = 0;
  state.cart.head.vy = 0;
}

test('startRun initializes playing state, timer, lives, and score', () => {
  const state = createInitialState(makeMiniCourse());
  assert.equal(state.phase, 'title');
  assert.equal(state.lives, INITIAL_LIVES);
  assert.equal(state.timeRemainingSec, TIME_LIMIT_SEC);

  startRun(state);
  assert.equal(state.phase, 'playing');

  const { events } = stepGame(state, NEUTRAL, 0.05);
  assert.ok(state.elapsedSec > 0);
  assert.ok(state.timeRemainingSec < TIME_LIMIT_SEC);
  assert.ok(events.some((e) => e.type === 'banana'));
  assert.ok(events.some((e) => e.type === 'coin'));
  assert.ok(state.score >= BANANA_POINTS + COIN_POINTS * 4);
});

test('2000pt score threshold awards extra life', () => {
  const state = createInitialState(makeMiniCourse());
  startRun(state);
  const startLives = state.lives;
  // 4 coins (2000 pts) + 1 banana (100 pts) = 2100 pts >= EXTRA_LIFE_SCORE_STEP
  const { events } = stepGame(state, NEUTRAL, 0.05);
  assert.ok(state.score >= EXTRA_LIFE_SCORE_STEP);
  assert.equal(state.lives, startLives + 1);
  assert.ok(events.some((e) => e.type === 'one_up' && e.source === 'score'));
});

test('retryCheckpoint resets cart to checkpoint without losing a life', () => {
  const state = createInitialState(makeMiniCourse());
  startRun(state);
  moveCartTo(state, 400, 200);
  stepGame(state, NEUTRAL, 0.02);
  assert.equal(state.checkpointIndex, 1);

  const livesBefore = state.lives;
  moveCartTo(state, 550, 120);
  retryCheckpoint(state);
  assert.equal(state.lives, livesBefore);
  assert.equal(state.phase, 'playing');
  assert.ok(Math.abs(state.cart.lw.x - (400 - 22)) < 1);
});

test('falling out crashes, respawns with -1 life, and eventually triggers gameover', () => {
  const state = createInitialState(makeMiniCourse());
  startRun(state);
  state.lives = 2;

  // Crash #1
  moveCartTo(state, 100, 900);
  let res = stepGame(state, NEUTRAL, 0.02);
  assert.equal(state.phase, 'crashed');
  assert.equal(state.lives, 1);
  assert.ok(res.events.some((e) => e.type === 'crash'));

  // Wait for auto-respawn
  for (let i = 0; i < 30; i++) {
    res = stepGame(state, NEUTRAL, 0.05);
    if (res.events.some((e) => e.type === 'respawn')) break;
  }
  assert.equal(state.phase, 'playing');

  // Crash #2 -> gameover
  moveCartTo(state, 100, 900);
  stepGame(state, NEUTRAL, 0.02);
  assert.equal(state.phase, 'crashed');
  assert.equal(state.lives, 0);

  let gotGameOver = false;
  for (let i = 0; i < 30; i++) {
    res = stepGame(state, NEUTRAL, 0.05);
    if (res.events.some((e) => e.type === 'gameover')) {
      gotGameOver = true;
      break;
    }
  }
  assert.equal(gotGameOver, true);
  assert.equal(state.phase, 'gameover');
});

test('skipping a checkpoint unlocks cutting_corners stamp and goal unlocks skip_30_bananas & perfect_run', () => {
  const state = createInitialState(makeMiniCourse());
  startRun(state);

  // Jump directly from CP0 to CP2
  moveCartTo(state, 700, 200);
  let res = stepGame(state, NEUTRAL, 0.02);
  assert.equal(state.shortcutDetected, true);
  assert.ok(state.unlockedStamps.includes('cutting_corners'));
  assert.ok(res.events.some((e) => e.type === 'shortcut'));

  // Reach goal
  moveCartTo(state, 890, 195);
  res = stepGame(state, NEUTRAL, 0.02);
  assert.equal(state.phase, 'clear');
  assert.ok(res.events.some((e) => e.type === 'clear'));
  assert.ok(state.unlockedStamps.includes('perfect_run'));
  assert.ok(state.unlockedStamps.includes('skip_30_bananas'));
  assert.ok(state.score >= COURSE_CLEAR_BONUS);
});

test('pause freezes simulation and resumes cleanly', () => {
  const state = createInitialState(makeMiniCourse());
  startRun(state);
  stepGame(state, NEUTRAL, 0.05);
  const tBefore = state.elapsedSec;

  togglePause(state, true);
  assert.equal(state.phase, 'paused');
  stepGame(state, NEUTRAL, 0.05);
  assert.equal(state.elapsedSec, tBefore);

  togglePause(state, false);
  assert.equal(state.phase, 'playing');
  stepGame(state, NEUTRAL, 0.05);
  assert.ok(state.elapsedSec > tBefore);
});

test('ghost recording and interpolation work cleanly', () => {
  const state = createInitialState(makeMiniCourse());
  startRun(state);
  for (let i = 0; i < 12; i++) {
    stepGame(state, { ...NEUTRAL, tilt: 0.7 }, 0.05);
  }
  assert.ok(state.ghostRecord.samples.length >= 4);

  const sample = getGhostSampleAt(state.ghostRecord, 0.15);
  assert.ok(sample && Number.isFinite(sample.x) && Number.isFinite(sample.y) && Number.isFinite(sample.angle));
  assert.equal(getGhostSampleAt(null, 0.1), null);
});

test('getActiveHint returns contextual fan hint near fan_move', () => {
  const state = createInitialState(makeMiniCourse());
  startRun(state);
  moveCartTo(state, 280, 200);
  const hint = getActiveHint(state);
  assert.ok(hint);
  assert.equal(hint.control, 'fan');
});

test('storage falls back safely in memory and persists settings/records/ghost', () => {
  const throwingAdapter = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  const fallbackStore = createStorage(throwingAdapter);
  assert.equal(fallbackStore.loadSettings().muted, false);
  assert.equal(fallbackStore.loadRecords().bestScore, 0);
  assert.equal(fallbackStore.loadGhost(), null);

  const map = new Map();
  const memAdapter = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  const store = createStorage(memAdapter);

  const savedSettings = store.saveSettings({ gyroSensitivity: 1.5, muted: true });
  assert.equal(savedSettings.gyroSensitivity, 1.5);
  assert.equal(savedSettings.muted, true);
  assert.equal(store.loadSettings().muted, true);

  const rec1 = store.recordRun({
    cleared: true,
    score: 2500,
    timeSec: 120.5,
    deaths: 1,
    areaIndex: 9,
    bananas: 40,
    coins: 3,
    stamps: ['perfect_area2'],
  });
  assert.equal(rec1.bestScore, 2500);
  assert.equal(rec1.bestTimeSec, 120.5);
  assert.equal(rec1.clearCount, 1);
  assert.ok(rec1.unlockedStamps.includes('perfect_area2'));

  const ghost = { version: 1, totalTimeSec: 1.0, samples: [{ t: 0, x: 1, y: 2, angle: 0 }] };
  assert.equal(store.saveGhost(ghost), true);
  assert.equal(store.loadGhost().samples.length, 1);

  const reset = store.resetRecords();
  assert.equal(reset.bestScore, 0);
  assert.equal(store.loadGhost(), null);
});
