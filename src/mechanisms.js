import { MECH_KINDS, RAIL_TYPES } from './constants.js';

const DEG2RAD = Math.PI / 180;
const EPS = 1e-6;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function getBaseSegments(def) {
  if (Array.isArray(def.segments) && def.segments.length > 0) {
    return def.segments.map((s) => ({
      x1: Number(s.x1) || 0,
      y1: Number(s.y1) || 0,
      x2: Number(s.x2) || 0,
      y2: Number(s.y2) || 0,
    }));
  }
  return [
    {
      x1: Number(def.x1) || 0,
      y1: Number(def.y1) || 0,
      x2: Number(def.x2) || 0,
      y2: Number(def.y2) || 0,
    },
  ];
}

function getBasePivot(def, baseSegs) {
  if (Number.isFinite(def.pivotX) && Number.isFinite(def.pivotY)) {
    return { x: def.pivotX, y: def.pivotY };
  }
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (const s of baseSegs) {
    sumX += s.x1 + s.x2;
    sumY += s.y1 + s.y2;
    count += 2;
  }
  return count > 0 ? { x: sumX / count, y: sumY / count } : { x: 0, y: 0 };
}

function getDefaultLabel(kind) {
  switch (kind) {
    case MECH_KINDS.R_ROTATE:
    case MECH_KINDS.R_MOVE:
      return 'R';
    case MECH_KINDS.L_ROTATE:
    case MECH_KINDS.L_MOVE:
      return 'L';
    case MECH_KINDS.R_CRANK:
    case MECH_KINDS.R_SPIN:
    case MECH_KINDS.R_TILT:
      return 'R↺';
    case MECH_KINDS.L_CRANK:
    case MECH_KINDS.L_SPIN:
      return 'L↺';
    case MECH_KINDS.FAN_MOVE:
      return 'FAN';
    default:
      return '';
  }
}

function initSingleState(def) {
  const baseSegs = getBaseSegments(def);
  const basePivot = getBasePivot(def, baseSegs);
  return {
    id: def.id,
    kind: def.kind,
    baseSegs,
    basePivot,
    progress: Number.isFinite(def.initialProgress) ? clamp(def.initialProgress, 0, 1) : 0,
    angleRad: Number.isFinite(def.initialAngleDeg) ? def.initialAngleDeg * DEG2RAD : 0,
    offsetX: 0,
    offsetY: 0,
    moveVx: 0,
    moveVy: 0,
    omega: 0,
    autoDir: 1,
    waitTimer: 0,
    triggered: false,
    fallTime: 0,
    fallVy: 0,
    gearAngle: 0,
    fanAngle: 0,
    active: false,
    blowLevel: 0,
    soundCooldown: 0,
    wasActive: false,
    isLauncher: Boolean(def.isLauncher ?? def.kind === MECH_KINDS.R_MOVE),
  };
}

export function createMechanismStates(mechDefs) {
  const states = new Map();
  if (!Array.isArray(mechDefs)) return states;
  for (const def of mechDefs) {
    if (!def || !def.id) continue;
    states.set(def.id, initSingleState(def));
  }
  return states;
}

export function resetMechanismStates(mechDefs, states, keepAll = false) {
  if (!Array.isArray(mechDefs) || !states) return;
  for (const def of mechDefs) {
    if (!def || !def.id) continue;
    const shouldReset = keepAll || def.resetOnRespawn !== false;
    if (!shouldReset && def.kind === MECH_KINDS.END_FALL) {
      continue;
    }
    const fresh = initSingleState(def);
    if (!shouldReset && states.has(def.id)) {
      const existing = states.get(def.id);
      if (def.kind === MECH_KINDS.R_CRANK || def.kind === MECH_KINDS.L_CRANK) {
        continue;
      }
      if (def.kind === MECH_KINDS.AUTO_MOVE || def.kind === MECH_KINDS.AUTO_ROTATE) {
        existing.moveVx = 0;
        existing.moveVy = 0;
        existing.omega = 0;
        continue;
      }
    }
    states.set(def.id, fresh);
  }
}

function getStateMap(states) {
  if (states instanceof Map) return states;
  const map = new Map();
  if (states && typeof states === 'object') {
    for (const key of Object.keys(states)) {
      map.set(key, states[key]);
    }
  }
  return map;
}

function getState(states, id) {
  return states instanceof Map ? states.get(id) : states?.[id];
}

function stepSingleMechanism(def, st, input, dt, context, sounds) {
  const safeDt = Math.max(dt, EPS);
  const prevX = st.offsetX;
  const prevY = st.offsetY;
  const prevAngle = st.angleRad;

  if (st.soundCooldown > 0) {
    st.soundCooldown = Math.max(0, st.soundCooldown - safeDt);
  }

  const dx = Number(def.dx) || 0;
  const dy = Number(def.dy) || 0;
  const dist = Math.hypot(dx, dy);
  const targetAngleDeg = Number.isFinite(def.targetAngleDeg) ? def.targetAngleDeg : 45;
  const targetAngleRad = targetAngleDeg * DEG2RAD;
  const blowInput = clamp(Math.max(Number(input?.blow) || 0, Number(input?.micLevel) || 0), 0, 1);
  const touching =
    context?.cartTouchingMechIds instanceof Set
      ? context.cartTouchingMechIds.has(def.id)
      : Array.isArray(context?.cartTouchingMechIds)
        ? context.cartTouchingMechIds.includes(def.id)
        : false;

  st.active = false;
  st.blowLevel = 0;

  switch (def.kind) {
    case MECH_KINDS.R_ROTATE:
    case MECH_KINDS.L_ROTATE: {
      const pressed = def.kind === MECH_KINDS.R_ROTATE ? Boolean(input?.rBtn) : Boolean(input?.lBtn);
      const speedRad = (Number.isFinite(def.speed) ? Math.abs(def.speed) : 135) * DEG2RAD;
      const returnRad = (Number.isFinite(def.returnSpeed) ? Math.abs(def.returnSpeed) : 110) * DEG2RAD;
      const goal = pressed ? targetAngleRad : 0;
      const diff = goal - st.angleRad;
      const rate = pressed ? speedRad : returnRad;
      const maxStep = rate * safeDt;
      if (Math.abs(diff) <= maxStep) {
        st.angleRad = goal;
      } else {
        st.angleRad += Math.sign(diff) * maxStep;
      }
      st.progress = Math.abs(targetAngleRad) > EPS ? clamp(st.angleRad / targetAngleRad, 0, 1) : 0;
      st.active = pressed;
      break;
    }

    case MECH_KINDS.R_MOVE:
    case MECH_KINDS.L_MOVE: {
      const pressed = def.kind === MECH_KINDS.R_MOVE ? Boolean(input?.rBtn) : Boolean(input?.lBtn);
      const isLauncher = def.kind === MECH_KINDS.R_MOVE ? def.isLauncher !== false : Boolean(def.isLauncher);
      st.isLauncher = isLauncher;
      const forwardSpeed = Number.isFinite(def.launchSpeed)
        ? Math.abs(def.launchSpeed)
        : Number.isFinite(def.speed)
          ? Math.abs(def.speed)
          : isLauncher
            ? 380
            : 165;
      const returnSpeed = Number.isFinite(def.returnSpeed) ? Math.abs(def.returnSpeed) : isLauncher ? 130 : 120;
      const goal = pressed ? 1 : 0;
      const diff = goal - st.progress;
      const rate = dist > EPS ? (pressed ? forwardSpeed : returnSpeed) / dist : pressed ? 2.5 : 1.5;
      const maxStep = rate * safeDt;
      if (Math.abs(diff) <= maxStep) {
        st.progress = goal;
      } else {
        st.progress += Math.sign(diff) * maxStep;
      }
      st.offsetX = dx * st.progress;
      st.offsetY = dy * st.progress;
      st.active = pressed;
      if (isLauncher && pressed && !st.wasActive && st.soundCooldown <= 0) {
        sounds.push({ type: 'catapult', mechId: def.id, kind: def.kind, intensity: 1 });
        st.soundCooldown = 0.25;
      }
      break;
    }

    case MECH_KINDS.R_CRANK:
    case MECH_KINDS.L_CRANK: {
      const rawDelta = def.kind === MECH_KINDS.R_CRANK ? Number(input?.rStickDelta) || 0 : Number(input?.lStickDelta) || 0;
      const crankFactor = Number.isFinite(def.crankFactor) ? def.crankFactor : 0.18;
      if (Math.abs(rawDelta) > EPS) {
        const maxSpeed = Number.isFinite(def.maxSpeed) ? Math.abs(def.maxSpeed) : 200;
        const maxDeltaProg = dist > EPS ? (maxSpeed * safeDt) / dist : 2.0 * safeDt;
        const desiredDelta = rawDelta * crankFactor;
        const clampedDelta = clamp(desiredDelta, -maxDeltaProg, maxDeltaProg);
        st.progress = clamp(st.progress + clampedDelta, 0, 1);
        st.gearAngle += rawDelta;
        st.active = true;
      }
      st.offsetX = dx * st.progress;
      st.offsetY = dy * st.progress;
      if (Number.isFinite(def.targetAngleDeg)) {
        st.angleRad = targetAngleRad * st.progress;
      }
      break;
    }

    case MECH_KINDS.R_SPIN:
    case MECH_KINDS.L_SPIN: {
      const rawDelta = def.kind === MECH_KINDS.R_SPIN ? Number(input?.rStickDelta) || 0 : Number(input?.lStickDelta) || 0;
      const crankFactor = Number.isFinite(def.crankFactor) ? def.crankFactor : 0.85;
      if (Math.abs(rawDelta) > EPS) {
        st.angleRad += rawDelta * crankFactor;
        st.gearAngle += rawDelta;
        st.active = true;
      }
      if (Number.isFinite(def.minAngleDeg) && Number.isFinite(def.maxAngleDeg)) {
        st.angleRad = clamp(st.angleRad, def.minAngleDeg * DEG2RAD, def.maxAngleDeg * DEG2RAD);
        const span = (def.maxAngleDeg - def.minAngleDeg) * DEG2RAD;
        st.progress = Math.abs(span) > EPS ? clamp((st.angleRad - def.minAngleDeg * DEG2RAD) / span, 0, 1) : 0;
      }
      break;
    }

    case MECH_KINDS.R_TILT: {
      const stickX = clamp(Number(input?.rStickX) || 0, -1, 1);
      const maxDeg = Number.isFinite(def.maxAngleDeg)
        ? Math.abs(def.maxAngleDeg)
        : Number.isFinite(def.targetAngleDeg)
          ? Math.abs(def.targetAngleDeg)
          : 30;
      const goalAngle = stickX * maxDeg * DEG2RAD;
      const followRate = Number.isFinite(def.speed) ? Math.abs(def.speed) * DEG2RAD : 5.5;
      const alpha = 1 - Math.exp(-followRate * safeDt);
      st.angleRad += (goalAngle - st.angleRad) * alpha;
      st.progress = maxDeg > EPS ? clamp((st.angleRad / (maxDeg * DEG2RAD) + 1) * 0.5, 0, 1) : 0.5;
      st.active = Math.abs(stickX) > 0.05;
      break;
    }

    case MECH_KINDS.FAN_MOVE: {
      st.blowLevel = blowInput;
      const blowing = blowInput > 0.08;
      const upSpeed = Number.isFinite(def.speed) ? Math.abs(def.speed) : 200;
      const downSpeed = Number.isFinite(def.returnSpeed) ? Math.abs(def.returnSpeed) : 88;
      const rate =
        dist > EPS
          ? (blowing ? upSpeed * (0.45 + 0.55 * blowInput) : downSpeed) / dist
          : blowing
            ? 1.5
            : 0.8;
      if (blowing) {
        st.progress = clamp(st.progress + rate * safeDt, 0, 1);
        st.fanAngle += (8 + 18 * blowInput) * safeDt;
        st.active = true;
      } else {
        st.progress = clamp(st.progress - rate * safeDt, 0, 1);
        st.fanAngle += 2.2 * safeDt;
      }
      st.offsetX = dx * st.progress;
      st.offsetY = dy * st.progress;
      break;
    }

    case MECH_KINDS.AUTO_MOVE: {
      const waitAtEnds = Number.isFinite(def.waitAtEnds) ? Math.max(0, def.waitAtEnds) : 0.5;
      if (st.waitTimer > 0) {
        st.waitTimer = Math.max(0, st.waitTimer - safeDt);
      } else {
        const speed = Number.isFinite(def.speed) ? Math.abs(def.speed) : 110;
        const rate = dist > EPS ? speed / dist : 0.5;
        st.progress += st.autoDir * rate * safeDt;
        if (st.progress >= 1) {
          st.progress = 1;
          st.autoDir = -1;
          st.waitTimer = waitAtEnds;
        } else if (st.progress <= 0) {
          st.progress = 0;
          st.autoDir = 1;
          st.waitTimer = waitAtEnds;
        }
      }
      st.offsetX = dx * st.progress;
      st.offsetY = dy * st.progress;
      st.active = st.waitTimer <= 0;
      break;
    }

    case MECH_KINDS.AUTO_ROTATE: {
      const speedRad = (Number.isFinite(def.speed) ? def.speed : 60) * DEG2RAD;
      if (Number.isFinite(def.minAngleDeg) && Number.isFinite(def.maxAngleDeg)) {
        const minR = def.minAngleDeg * DEG2RAD;
        const maxR = def.maxAngleDeg * DEG2RAD;
        const waitAtEnds = Number.isFinite(def.waitAtEnds) ? Math.max(0, def.waitAtEnds) : 0.35;
        if (st.waitTimer > 0) {
          st.waitTimer = Math.max(0, st.waitTimer - safeDt);
        } else {
          st.angleRad += st.autoDir * Math.abs(speedRad) * safeDt;
          if (st.angleRad >= maxR) {
            st.angleRad = maxR;
            st.autoDir = -1;
            st.waitTimer = waitAtEnds;
          } else if (st.angleRad <= minR) {
            st.angleRad = minR;
            st.autoDir = 1;
            st.waitTimer = waitAtEnds;
          }
        }
        const span = maxR - minR;
        st.progress = Math.abs(span) > EPS ? clamp((st.angleRad - minR) / span, 0, 1) : 0;
      } else {
        st.angleRad += speedRad * safeDt;
        st.progress = ((st.angleRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2);
      }
      st.active = st.waitTimer <= 0;
      break;
    }

    case MECH_KINDS.END_FALL: {
      const shouldTrigger =
        Boolean(context?.goalReached) || (Boolean(def.triggerOnTouch) && touching);
      if (shouldTrigger && !st.triggered) {
        st.triggered = true;
        sounds.push({ type: 'collapse', mechId: def.id, kind: def.kind, intensity: 1 });
      }
      if (st.triggered) {
        st.fallTime += safeDt;
        const fallAccel = Number.isFinite(def.speed) ? Math.abs(def.speed) : 520;
        st.fallVy += fallAccel * safeDt;
        st.offsetY += st.fallVy * safeDt;
        const tiltRate = (Number.isFinite(def.targetAngleDeg) ? def.targetAngleDeg : 18) * DEG2RAD;
        st.angleRad = clamp(st.angleRad + tiltRate * safeDt * 0.9, -0.55, 0.55);
        st.progress = clamp(st.fallTime / 1.5, 0, 1);
        st.active = true;
      }
      break;
    }

    default:
      break;
  }

  st.moveVx = (st.offsetX - prevX) / safeDt;
  st.moveVy = (st.offsetY - prevY) / safeDt;
  st.omega = (st.angleRad - prevAngle) / safeDt;

  if (
    Math.abs(st.omega) > 0.01 &&
    (def.kind === MECH_KINDS.R_ROTATE ||
      def.kind === MECH_KINDS.L_ROTATE ||
      def.kind === MECH_KINDS.R_CRANK ||
      def.kind === MECH_KINDS.L_CRANK ||
      def.kind === MECH_KINDS.R_SPIN ||
      def.kind === MECH_KINDS.L_SPIN)
  ) {
    st.gearAngle += st.omega * safeDt * 2.2;
  }

  if (
    st.soundCooldown <= 0 &&
    def.kind !== MECH_KINDS.R_MOVE &&
    def.kind !== MECH_KINDS.FAN_MOVE &&
    def.kind !== MECH_KINDS.AUTO_MOVE &&
    def.kind !== MECH_KINDS.AUTO_ROTATE &&
    def.kind !== MECH_KINDS.END_FALL &&
    (Math.abs(st.moveVx) > 25 || Math.abs(st.moveVy) > 25 || Math.abs(st.omega) > 0.8)
  ) {
    sounds.push({
      type: 'gear',
      mechId: def.id,
      kind: def.kind,
      intensity: clamp(Math.max(Math.abs(st.omega) / 3, Math.hypot(st.moveVx, st.moveVy) / 250), 0.2, 1),
    });
    st.soundCooldown = 0.22;
  }

  st.wasActive = st.active;
}

export function stepMechanisms(mechDefs, states, input, dt, context = {}) {
  const sounds = [];
  if (!Array.isArray(mechDefs) || !states || !(dt > 0)) {
    return { sounds };
  }
  const map = getStateMap(states);
  for (const def of mechDefs) {
    if (!def || !def.id) continue;
    let st = map.get(def.id);
    if (!st) {
      st = initSingleState(def);
      if (states instanceof Map) states.set(def.id, st);
      else states[def.id] = st;
    }
    stepSingleMechanism(def, st, input, dt, context, sounds);
  }
  return { sounds };
}

function transformPoint(px, py, st) {
  const pivotX = st.basePivot.x;
  const pivotY = st.basePivot.y;
  const rx = px - pivotX;
  const ry = py - pivotY;
  const cos = Math.cos(st.angleRad);
  const sin = Math.sin(st.angleRad);
  return {
    x: pivotX + st.offsetX + rx * cos - ry * sin,
    y: pivotY + st.offsetY + rx * sin + ry * cos,
  };
}

export function getMechanismSegments(mechDefs, states) {
  const segments = [];
  if (!Array.isArray(mechDefs) || !states) return segments;

  for (const def of mechDefs) {
    if (!def || !def.id) continue;
    const st = getState(states, def.id);
    if (!st) continue;
    const pivotX = st.basePivot.x + st.offsetX;
    const pivotY = st.basePivot.y + st.offsetY;
    const label = def.label ?? getDefaultLabel(def.kind);

    for (const s of st.baseSegs) {
      const p1 = transformPoint(s.x1, s.y1, st);
      const p2 = transformPoint(s.x2, s.y2, st);
      segments.push({
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        type: RAIL_TYPES.MECHANISM,
        mechId: def.id,
        kind: def.kind,
        isLauncher: Boolean(st.isLauncher),
        moveVx: st.moveVx,
        moveVy: st.moveVy,
        pivotX,
        pivotY,
        omega: st.omega,
        label,
        note: def.note,
      });
    }
  }

  return segments;
}

export function getMechanismRenderState(mechDefs, states) {
  const out = [];
  if (!Array.isArray(mechDefs) || !states) return out;

  for (const def of mechDefs) {
    if (!def || !def.id) continue;
    const st = getState(states, def.id);
    if (!st) continue;
    const pivotX = st.basePivot.x + st.offsetX;
    const pivotY = st.basePivot.y + st.offsetY;
    const dx = Number(def.dx) || 0;
    const dy = Number(def.dy) || 0;

    const transformedSegs = st.baseSegs.map((s) => {
      const p1 = transformPoint(s.x1, s.y1, st);
      const p2 = transformPoint(s.x2, s.y2, st);
      return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
    });

    const first = transformedSegs[0] || { x1: pivotX, y1: pivotY, x2: pivotX, y2: pivotY };
    const points =
      transformedSegs.length === 1
        ? [
            { x: first.x1, y: first.y1 },
            { x: first.x2, y: first.y2 },
          ]
        : transformedSegs.flatMap((s) => [
            { x: s.x1, y: s.y1 },
            { x: s.x2, y: s.y2 },
          ]);

    out.push({
      id: def.id,
      kind: def.kind,
      points,
      segments: transformedSegs,
      pivot: { x: pivotX, y: pivotY },
      gearAngle: st.gearAngle,
      fanAngle: st.fanAngle,
      angle: st.angleRad,
      active: st.active,
      blowLevel: st.blowLevel,
      label: def.label ?? getDefaultLabel(def.kind),
      badgeX: pivotX,
      badgeY: pivotY - 22,
      pathStart: { x: st.basePivot.x, y: st.basePivot.y },
      pathEnd: { x: st.basePivot.x + dx, y: st.basePivot.y + dy },
      isLauncher: Boolean(st.isLauncher),
      progress: st.progress,
    });
  }

  return out;
}
