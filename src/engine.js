import {
  AREA_BASE_BONUS,
  AREA_TIME_BONUS_MAX,
  BANANA_POINTS,
  CART,
  COIN_POINTS,
  COURSE_CLEAR_BONUS,
  EXTRA_LIFE_SCORE_STEP,
  FIXED_DT,
  INITIAL_LIVES,
  MAX_FRAME_DT,
  MECH_KINDS,
  SCHEMA_VERSION,
  TIME_LIMIT_SEC,
} from './constants.js';
import {
  createMechanismStates,
  getMechanismSegments,
  resetMechanismStates,
  stepMechanisms,
} from './mechanisms.js';
import {
  createCart,
  getCartCenter,
  stepCartPhysics,
} from './physics.js';

const CRASH_DELAY_SEC = 1.05;
const GHOST_SAMPLE_INTERVAL_SEC = 0.1;
const COLLECT_RADIUS_BANANA = 34;
const COLLECT_RADIUS_COIN = 36;
const COLLECT_RADIUS_ONE_UP = 38;
const CHECKPOINT_TRIGGER_RADIUS_X = 48;
const CHECKPOINT_TRIGGER_RADIUS_Y = 120;

const HINT_BY_MECH_KIND = Object.freeze({
  [MECH_KINDS.R_ROTATE]: { control: 'r_btn', text: 'Rを押して回転' },
  [MECH_KINDS.L_ROTATE]: { control: 'l_btn', text: 'Lを押して回転' },
  [MECH_KINDS.R_MOVE]: { control: 'r_btn', text: 'Rで一気に発射' },
  [MECH_KINDS.L_MOVE]: { control: 'l_btn', text: 'Lでリフト移動' },
  [MECH_KINDS.R_CRANK]: { control: 'r_crank', text: '右をくるくる' },
  [MECH_KINDS.L_CRANK]: { control: 'l_crank', text: '左をくるくる' },
  [MECH_KINDS.R_SPIN]: { control: 'r_crank', text: '右をくるくる' },
  [MECH_KINDS.L_SPIN]: { control: 'l_crank', text: '左をくるくる' },
  [MECH_KINDS.R_TILT]: { control: 'r_tilt', text: '右スライドで傾ける' },
  [MECH_KINDS.FAN_MOVE]: { control: 'fan', text: '中央下でフー' },
  [MECH_KINDS.AUTO_MOVE]: { control: 'tilt', text: '動く足場に乗ろう' },
  [MECH_KINDS.AUTO_ROTATE]: { control: 'tilt', text: '回転のタイミング待ち' },
  [MECH_KINDS.END_FALL]: { control: 'tilt', text: 'ゴールへ飛び込め！' },
});

function cloneCollectibles(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => ({ ...item, collected: false }));
}

function cloneCheckpoints(list) {
  if (!Array.isArray(list)) return [];
  return list.map((cp, index) => ({
    ...cp,
    index: Number.isFinite(cp.index) ? cp.index : index,
    passed: index === 0,
  }));
}

function unlockStamp(state, stampId) {
  if (!state.unlockedStamps.includes(stampId)) {
    state.unlockedStamps.push(stampId);
    return true;
  }
  return false;
}

function addScore(state, points, events) {
  const delta = Math.max(0, Math.floor(points));
  if (delta <= 0) return;
  state.score += delta;
  while (state.score >= state.nextExtraLifeScore) {
    state.lives += 1;
    state.nextExtraLifeScore += EXTRA_LIFE_SCORE_STEP;
    events.push({
      type: 'one_up',
      source: 'score',
      score: state.score,
      lives: state.lives,
    });
  }
}

function getCheckpointSpawn(state, index) {
  const cp = state.checkpoints[index];
  if (cp && Number.isFinite(cp.x) && Number.isFinite(cp.y)) {
    return { x: cp.x, y: cp.y };
  }
  return { x: state.course.spawn.x, y: state.course.spawn.y };
}

function computeAreaTimeBonus(areaDurationSec) {
  if (!Number.isFinite(areaDurationSec) || areaDurationSec < 0) return 0;
  const ratio = Math.max(0, 1 - areaDurationSec / 60);
  return Math.round(AREA_TIME_BONUS_MAX * ratio);
}

function buildRunSummary(state, cleared) {
  return {
    cleared: Boolean(cleared),
    score: state.score,
    timeSec: Number(state.elapsedSec.toFixed(2)),
    deaths: state.deaths,
    areaIndex: state.areaReached,
    bananas: state.bananasCollected,
    totalBananas: state.bananas.length,
    coins: state.coinsCollected,
    totalCoins: state.coins.length,
    stamps: [...state.unlockedStamps],
    shortcutDetected: state.shortcutDetected,
  };
}

function recordGhostPoint(state) {
  const center = getCartCenter(state.cart);
  state.ghostRecord.samples.push({
    t: Number(state.elapsedSec.toFixed(2)),
    x: Math.round(center.x * 10) / 10,
    y: Math.round(center.y * 10) / 10,
    angle: Math.round(center.angle * 1000) / 1000,
  });
}

function normalizeInput(input) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    tilt: Number.isFinite(src.tilt) ? Math.max(-1, Math.min(1, src.tilt)) : 0,
    rawTiltDeg: Number.isFinite(src.rawTiltDeg) ? src.rawTiltDeg : 0,
    rBtn: Boolean(src.rBtn),
    lBtn: Boolean(src.lBtn),
    rStickDelta: Number.isFinite(src.rStickDelta) ? src.rStickDelta : 0,
    lStickDelta: Number.isFinite(src.lStickDelta) ? src.lStickDelta : 0,
    rStickX: Number.isFinite(src.rStickX) ? Math.max(-1, Math.min(1, src.rStickX)) : 0,
    blow: Number.isFinite(src.blow) ? Math.max(0, Math.min(1, src.blow)) : 0,
    micLevel: Number.isFinite(src.micLevel) ? Math.max(0, Math.min(1, src.micLevel)) : 0,
  };
}

/**
 * Create a fresh game state for a course.
 */
export function createInitialState(course, opts = {}) {
  const spawn = course?.spawn || { x: 0, y: 0 };
  const mechDefs = Array.isArray(course?.mechanisms) ? course.mechanisms : [];
  const state = {
    course,
    phase: 'title',
    pausedFromPhase: 'playing',
    cart: createCart(spawn.x, spawn.y),
    mechStates: createMechanismStates(mechDefs),
    lives: INITIAL_LIVES,
    score: 0,
    nextExtraLifeScore: EXTRA_LIFE_SCORE_STEP,
    timeRemainingSec: TIME_LIMIT_SEC,
    elapsedSec: 0,
    areaIndex: 0,
    checkpointIndex: 0,
    areaReached: 0,
    areaEnteredAtSec: 0,
    deaths: 0,
    area2Deaths: 0,
    bananas: cloneCollectibles(course?.bananas),
    bananasCollected: 0,
    coins: cloneCollectibles(course?.coins),
    coinsCollected: 0,
    oneUps: cloneCollectibles(course?.oneUps),
    oneUpsCollected: 0,
    checkpoints: cloneCheckpoints(course?.checkpoints),
    shortcutDetected: false,
    unlockedStamps: [],
    crashTimerSec: 0,
    crashReason: null,
    goalReached: false,
    goalTimerSec: 0,
    stepAccum: 0,
    ghost: opts.ghost || null,
    ghostRecord: {
      version: SCHEMA_VERSION,
      totalTimeSec: 0,
      samples: [],
    },
    ghostSampleAccum: 0,
    bestScore: Number.isFinite(opts.bestScore) ? opts.bestScore : 0,
    bestTimeSec: Number.isFinite(opts.bestTimeSec) ? opts.bestTimeSec : null,
    lastRunSummary: null,
  };
  recordGhostPoint(state);
  return state;
}

/**
 * Start or restart a full course run while preserving meta records/ghost.
 */
export function startRun(state) {
  const course = state.course;
  const fresh = createInitialState(course, {
    ghost: state.ghost,
    bestScore: state.bestScore,
    bestTimeSec: state.bestTimeSec,
  });
  Object.assign(state, fresh);
  state.phase = 'playing';
  state.pausedFromPhase = 'playing';
  return state;
}

/**
 * Respawn cart at the current checkpoint without losing a life.
 */
export function retryCheckpoint(state) {
  if (!state || state.phase === 'title' || state.phase === 'clear' || state.phase === 'gameover') {
    return state;
  }
  const spawn = getCheckpointSpawn(state, state.checkpointIndex);
  state.cart = createCart(spawn.x, spawn.y);
  resetMechanismStates(state.course.mechanisms || [], state.mechStates, false);
  state.phase = 'playing';
  state.pausedFromPhase = 'playing';
  state.crashTimerSec = 0;
  state.crashReason = null;
  state.stepAccum = 0;
  return state;
}

/**
 * Toggle or explicitly set pause state.
 */
export function togglePause(state, paused) {
  if (!state) return state;
  if (state.phase === 'title' || state.phase === 'clear' || state.phase === 'gameover') {
    return state;
  }
  const wantPaused = typeof paused === 'boolean' ? paused : state.phase !== 'paused';
  if (wantPaused && state.phase !== 'paused') {
    state.pausedFromPhase = state.phase;
    state.phase = 'paused';
  } else if (!wantPaused && state.phase === 'paused') {
    state.phase = state.pausedFromPhase || 'playing';
  }
  return state;
}

function triggerCrash(state, reason, events, forceGameOver = false) {
  if (state.phase !== 'playing') return;
  state.deaths += 1;
  if (state.areaIndex === 1) {
    state.area2Deaths += 1;
  }
  if (forceGameOver) {
    state.lives = 0;
  } else {
    state.lives = Math.max(0, state.lives - 1);
  }
  state.crashReason = reason || 'impact';
  state.crashTimerSec = CRASH_DELAY_SEC;
  state.phase = 'crashed';
  state.cart.crashed = true;
  state.cart.crashReason = state.crashReason;
  const center = getCartCenter(state.cart);
  events.push({
    type: 'crash',
    reason: state.crashReason,
    lives: state.lives,
    x: center.x,
    y: center.y,
  });
}

function checkCollectibles(state, center, events) {
  for (const b of state.bananas) {
    if (b.collected) continue;
    const dist = Math.hypot(center.x - b.x, center.y - b.y);
    if (dist <= COLLECT_RADIUS_BANANA) {
      b.collected = true;
      state.bananasCollected += 1;
      addScore(state, BANANA_POINTS, events);
      events.push({ type: 'banana', x: b.x, y: b.y, points: BANANA_POINTS });
    }
  }

  for (const c of state.coins) {
    if (c.collected) continue;
    const dist = Math.hypot(center.x - c.x, center.y - c.y);
    if (dist <= COLLECT_RADIUS_COIN) {
      c.collected = true;
      state.coinsCollected += 1;
      addScore(state, COIN_POINTS, events);
      events.push({ type: 'coin', x: c.x, y: c.y, points: COIN_POINTS });
    }
  }

  for (const u of state.oneUps) {
    if (u.collected) continue;
    const dist = Math.hypot(center.x - u.x, center.y - u.y);
    if (dist <= COLLECT_RADIUS_ONE_UP) {
      u.collected = true;
      state.oneUpsCollected += 1;
      state.lives += 1;
      events.push({
        type: 'one_up',
        source: 'pickup',
        x: u.x,
        y: u.y,
        lives: state.lives,
      });
    }
  }
}

function checkCheckpoints(state, center, events) {
  const cps = state.checkpoints;
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i];
    if (cp.passed) continue;
    const dx = Math.abs(center.x - cp.x);
    const dy = Math.abs(center.y - cp.y);
    if (dx <= CHECKPOINT_TRIGGER_RADIUS_X && dy <= CHECKPOINT_TRIGGER_RADIUS_Y) {
      const prevIdx = state.checkpointIndex;
      if (i > prevIdx + 1) {
        state.shortcutDetected = true;
        unlockStamp(state, 'cutting_corners');
        events.push({
          type: 'shortcut',
          fromIndex: prevIdx,
          toIndex: i,
          x: cp.x,
          y: cp.y,
        });
      }

      if (i > prevIdx) {
        const areaDuration = state.elapsedSec - state.areaEnteredAtSec;
        const timeBonus = computeAreaTimeBonus(areaDuration);
        const totalBonus = AREA_BASE_BONUS + timeBonus;
        addScore(state, totalBonus, events);

        for (let j = prevIdx + 1; j <= i; j++) {
          cps[j].passed = true;
        }

        // Entering Area 3 (index 2) with zero deaths in Area 2 (index 1)
        if (i >= 2 && prevIdx <= 1 && state.area2Deaths === 0) {
          unlockStamp(state, 'perfect_area2');
        }

        state.checkpointIndex = i;
        state.areaIndex = i;
        state.areaReached = Math.max(state.areaReached, i);
        state.areaEnteredAtSec = state.elapsedSec;

        events.push({
          type: 'checkpoint',
          areaIndex: i,
          name: cp.label || `Area ${i + 1}`,
          bonus: totalBonus,
          x: cp.x,
          y: cp.y,
        });
      }
    }
  }
}

function checkGoal(state, center, events) {
  const goal = state.course?.goal;
  if (!goal || state.goalReached) return;
  const padX = CART.wheelHalfSpan * 0.6;
  const padY = CART.headRadius * 0.8;
  const hit =
    center.x >= goal.x - padX &&
    center.x <= goal.x + goal.width + padX &&
    center.y >= goal.y - padY &&
    center.y <= goal.y + goal.height + padY;
  if (!hit) return;

  state.goalReached = true;
  state.goalTimerSec = 0;
  state.phase = 'clear';
  state.areaReached = Math.max(state.areaReached, state.checkpoints.length - 1);
  addScore(state, COURSE_CLEAR_BONUS, events);

  if (state.deaths === 0) {
    unlockStamp(state, 'perfect_run');
  }
  if (state.bananas.length - state.bananasCollected >= 30) {
    unlockStamp(state, 'skip_30_bananas');
  }
  if (state.shortcutDetected) {
    unlockStamp(state, 'cutting_corners');
  }

  recordGhostPoint(state);
  state.ghostRecord.totalTimeSec = Number(state.elapsedSec.toFixed(2));
  state.bestScore = Math.max(state.bestScore, state.score);
  if (state.bestTimeSec === null || state.elapsedSec < state.bestTimeSec) {
    state.bestTimeSec = Number(state.elapsedSec.toFixed(2));
  }
  state.lastRunSummary = buildRunSummary(state, true);

  events.push({
    type: 'clear',
    score: state.score,
    timeSec: state.elapsedSec,
    deaths: state.deaths,
    bananas: state.bananasCollected,
    coins: state.coinsCollected,
    stamps: [...state.unlockedStamps],
    x: goal.x + goal.width * 0.5,
    y: goal.y + goal.height * 0.5,
  });
}

function stepPlayingFixed(state, input, dt, events) {
  state.elapsedSec += dt;
  state.timeRemainingSec = Math.max(0, TIME_LIMIT_SEC - state.elapsedSec);
  if (state.timeRemainingSec <= 0) {
    triggerCrash(state, 'timeout', events, true);
    return;
  }

  const mechDefs = state.course.mechanisms || [];
  const centerBefore = getCartCenter(state.cart);
  const mechResult = stepMechanisms(mechDefs, state.mechStates, input, dt, {
    cartCenter: centerBefore,
    cartTouchingMechIds: state.cart.touchedMechIds || [],
    goalReached: state.goalReached,
  });

  if (mechResult && Array.isArray(mechResult.sounds)) {
    for (const s of mechResult.sounds) {
      events.push({ ...s, sound: s.type, type: 'mech_sound' });
    }
  }

  const dynamicSegments = getMechanismSegments(mechDefs, state.mechStates);
  const physicsResult = stepCartPhysics(
    state.cart,
    state.course.rails || [],
    dynamicSegments,
    input,
    dt,
    state.course.bounds,
  );

  if (physicsResult && Array.isArray(physicsResult.events)) {
    for (const ev of physicsResult.events) {
      if (ev && ev.type !== 'crash') {
        events.push(ev);
      }
    }
  }

  const center = getCartCenter(state.cart);
  const bounds = state.course.bounds;
  const fellOut =
    bounds &&
    (center.y > bounds.maxY + 120 ||
      center.x < bounds.minX - 240 ||
      center.x > bounds.maxX + 240);

  if (physicsResult?.crashed || state.cart.crashed) {
    triggerCrash(state, physicsResult?.crashReason || state.cart.crashReason || 'impact', events);
    return;
  }
  if (fellOut) {
    triggerCrash(state, 'out_of_bounds', events);
    return;
  }

  checkCollectibles(state, center, events);
  checkCheckpoints(state, center, events);
  checkGoal(state, center, events);

  state.ghostSampleAccum += dt;
  if (state.ghostSampleAccum >= GHOST_SAMPLE_INTERVAL_SEC) {
    state.ghostSampleAccum -= GHOST_SAMPLE_INTERVAL_SEC;
    recordGhostPoint(state);
  }
}

/**
 * Advance the game state by `dt` seconds.
 */
export function stepGame(state, rawInput, dt) {
  const events = [];
  if (!state) return { state, events };
  const clampedDt = Math.max(0, Math.min(MAX_FRAME_DT, Number.isFinite(dt) ? dt : 0));
  const input = normalizeInput(rawInput);

  if (state.phase === 'title' || state.phase === 'paused' || state.phase === 'gameover') {
    return { state, events };
  }

  if (state.phase === 'clear') {
    state.goalTimerSec += clampedDt;
    const mechDefs = state.course.mechanisms || [];
    const mechResult = stepMechanisms(mechDefs, state.mechStates, input, clampedDt, {
      cartCenter: getCartCenter(state.cart),
      cartTouchingMechIds: [],
      goalReached: true,
    });
    if (mechResult && Array.isArray(mechResult.sounds)) {
      for (const s of mechResult.sounds) {
        events.push({ ...s, sound: s.type, type: 'mech_sound' });
      }
    }
    return { state, events };
  }

  if (state.phase === 'crashed') {
    state.crashTimerSec -= clampedDt;
    if (state.crashTimerSec <= 0) {
      if (state.lives <= 0) {
        state.phase = 'gameover';
        state.bestScore = Math.max(state.bestScore, state.score);
        state.lastRunSummary = buildRunSummary(state, false);
        events.push({
          type: 'gameover',
          score: state.score,
          areaIndex: state.areaReached,
          deaths: state.deaths,
        });
      } else {
        const spawn = getCheckpointSpawn(state, state.checkpointIndex);
        state.cart = createCart(spawn.x, spawn.y);
        resetMechanismStates(state.course.mechanisms || [], state.mechStates, false);
        state.phase = 'playing';
        state.crashTimerSec = 0;
        state.crashReason = null;
        events.push({
          type: 'respawn',
          areaIndex: state.areaIndex,
          x: spawn.x,
          y: spawn.y,
          lives: state.lives,
        });
      }
    }
    return { state, events };
  }

  // Playing: fixed timestep accumulator
  state.stepAccum += clampedDt;
  const substeps = Math.floor(state.stepAccum / FIXED_DT);
  if (substeps > 0) {
    const substepInput = substeps > 1
      ? {
          ...input,
          rStickDelta: input.rStickDelta / substeps,
          lStickDelta: input.lStickDelta / substeps,
        }
      : input;
    while (state.stepAccum >= FIXED_DT && state.phase === 'playing') {
      stepPlayingFixed(state, substepInput, FIXED_DT, events);
      state.stepAccum -= FIXED_DT;
    }
  }

  return { state, events };
}

/**
 * Contextual input hint based on nearest active mechanism or area.
 */
export function getActiveHint(state) {
  if (!state || state.phase !== 'playing') return null;
  const center = getCartCenter(state.cart);
  const mechDefs = state.course?.mechanisms || [];

  let nearest = null;
  let nearestDist = 280;
  for (const m of mechDefs) {
    const mx = Number.isFinite(m.pivotX)
      ? m.pivotX
      : (Number(m.x1) + Number(m.x2)) * 0.5;
    const my = Number.isFinite(m.pivotY)
      ? m.pivotY
      : (Number(m.y1) + Number(m.y2)) * 0.5;
    if (!Number.isFinite(mx) || !Number.isFinite(my)) continue;
    const d = Math.hypot(center.x - mx, center.y - my);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = m;
    }
  }

  if (nearest && HINT_BY_MECH_KIND[nearest.kind]) {
    return { ...HINT_BY_MECH_KIND[nearest.kind] };
  }

  if (state.areaIndex === 0) {
    return { control: 'tilt', text: '端末を傾けて進もう' };
  }
  return null;
}

/**
 * Interpolate a ghost playback sample at `timeSec`.
 */
export function getGhostSampleAt(ghost, timeSec) {
  if (!ghost || !Array.isArray(ghost.samples) || ghost.samples.length === 0) {
    return null;
  }
  const samples = ghost.samples;
  if (timeSec <= samples[0].t) {
    const s = samples[0];
    return { x: s.x, y: s.y, angle: s.angle };
  }
  const last = samples[samples.length - 1];
  if (timeSec >= last.t) {
    return { x: last.x, y: last.y, angle: last.angle };
  }

  // Binary search for bracketing samples
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= timeSec) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const span = b.t - a.t;
  const f = span > 1e-6 ? (timeSec - a.t) / span : 0;

  let dAngle = b.angle - a.angle;
  while (dAngle > Math.PI) dAngle -= Math.PI * 2;
  while (dAngle < -Math.PI) dAngle += Math.PI * 2;

  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    angle: a.angle + dAngle * f,
  };
}
