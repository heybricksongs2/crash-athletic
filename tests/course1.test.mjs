import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MECH_KINDS, RAIL_TYPES } from '../src/constants.js';
import { COURSE_1 } from '../src/course1.js';
import { createCart, stepCartPhysics } from '../src/physics.js';
import { createMechanismStates, getMechanismSegments, stepMechanisms } from '../src/mechanisms.js';

function distPointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

test('COURSE_1 has 10 areas, 10 ordered checkpoints, valid bounds and goal', () => {
  assert.equal(COURSE_1.id, 'course1');
  assert.equal(COURSE_1.areas.length, 10);
  assert.equal(COURSE_1.checkpoints.length, 10);

  for (let i = 0; i < COURSE_1.checkpoints.length; i++) {
    const cp = COURSE_1.checkpoints[i];
    assert.equal(cp.index, i, `checkpoint ${i} index should match`);
    assert.equal(cp.areaIndex, i, `checkpoint ${i} areaIndex should match`);
    assert.ok(Number.isFinite(cp.x) && Number.isFinite(cp.y));
    assert.ok(cp.x >= COURSE_1.bounds.minX && cp.x <= COURSE_1.bounds.maxX);
    assert.ok(cp.y >= COURSE_1.bounds.minY && cp.y <= COURSE_1.bounds.maxY);
  }

  assert.ok(COURSE_1.goal.width > 0 && COURSE_1.goal.height > 0);
  assert.ok(COURSE_1.goal.x >= COURSE_1.bounds.minX && COURSE_1.goal.x + COURSE_1.goal.width <= COURSE_1.bounds.maxX);
  assert.ok(COURSE_1.goal.y >= COURSE_1.bounds.minY && COURSE_1.goal.y + COURSE_1.goal.height <= COURSE_1.bounds.maxY);
});

test('COURSE_1 has >= 65 bananas, coins, and hidden 1-UP beneath Area 8', () => {
  assert.ok(COURSE_1.bananas.length >= 65, `expected >=65 bananas, got ${COURSE_1.bananas.length}`);
  assert.ok(COURSE_1.coins.length >= 5, `expected >=5 coins, got ${COURSE_1.coins.length}`);
  assert.ok(COURSE_1.oneUps.length >= 1, 'expected at least 1 hidden 1-UP');
  assert.ok(COURSE_1.oneUps.some((u) => u.area === 7), 'expected hidden 1-UP in Area 8 (index 7)');

  const ids = new Set();
  for (const b of COURSE_1.bananas) {
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y));
    assert.ok(!ids.has(b.id), `duplicate banana id: ${b.id}`);
    ids.add(b.id);
  }
});

test('COURSE_1 rails are valid, non-zero length, and use known types', () => {
  const validTypes = new Set(Object.values(RAIL_TYPES));
  assert.ok(COURSE_1.rails.length >= 30);

  for (const r of COURSE_1.rails) {
    assert.ok(Number.isFinite(r.x1) && Number.isFinite(r.y1));
    assert.ok(Number.isFinite(r.x2) && Number.isFinite(r.y2));
    const len = Math.hypot(r.x2 - r.x1, r.y2 - r.y1);
    assert.ok(len > 1, `zero/tiny length rail detected: ${JSON.stringify(r)}`);
    assert.ok(validTypes.has(r.type), `unknown rail type: ${r.type}`);
  }
});

test('COURSE_1 includes all 13 mechanism kinds with valid coordinates', () => {
  const kindsPresent = new Set(COURSE_1.mechanisms.map((m) => m.kind));
  const allKinds = Object.values(MECH_KINDS);
  for (const k of allKinds) {
    assert.ok(kindsPresent.has(k), `missing mechanism kind: ${k}`);
  }

  for (const m of COURSE_1.mechanisms) {
    assert.ok(m.id && typeof m.id === 'string');
    assert.ok(Number.isFinite(m.x1) && Number.isFinite(m.y1));
    assert.ok(Number.isFinite(m.x2) && Number.isFinite(m.y2));
    assert.ok(Math.hypot(m.x2 - m.x1, m.y2 - m.y1) > 1, `zero-length mech: ${m.id}`);
  }

  // Verify Area 9 has 3 R_MOVE quick-launch catapults
  const rMoves = COURSE_1.mechanisms.filter((m) => m.kind === MECH_KINDS.R_MOVE);
  assert.ok(rMoves.length >= 3, `expected >=3 R_MOVE catapults, got ${rMoves.length}`);
});

test('COURSE_1 spawn and all checkpoints settle cleanly without crashing or getting wedged', () => {
  const neutralInput = {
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

  for (const cp of COURSE_1.checkpoints) {
    const cart = createCart(cp.x, cp.y);
    // Ensure head and wheels do not start overlapping any static rail
    for (const r of COURSE_1.rails) {
      assert.ok(
        distPointToSegment(cart.lw.x, cart.lw.y, r.x1, r.y1, r.x2, r.y2) > 8,
        `CP ${cp.index} lw overlaps rail ${JSON.stringify(r)}`,
      );
      assert.ok(
        distPointToSegment(cart.rw.x, cart.rw.y, r.x1, r.y1, r.x2, r.y2) > 8,
        `CP ${cp.index} rw overlaps rail ${JSON.stringify(r)}`,
      );
      assert.ok(
        distPointToSegment(cart.head.x, cart.head.y, r.x1, r.y1, r.x2, r.y2) > 10,
        `CP ${cp.index} head overlaps rail ${JSON.stringify(r)}`,
      );
    }

    const mechStates = createMechanismStates(COURSE_1.mechanisms);
    // Settle for 1.5 seconds of neutral physics
    for (let step = 0; step < 180; step++) {
      stepMechanisms(COURSE_1.mechanisms, mechStates, neutralInput, 1 / 120, {
        cartCenter: { x: cart.head.x, y: cart.head.y },
        cartTouchingMechIds: cart.touchedMechIds || [],
        goalReached: false,
      });
      const dyn = getMechanismSegments(COURSE_1.mechanisms, mechStates);
      const res = stepCartPhysics(cart, COURSE_1.rails, dyn, neutralInput, 1 / 120, COURSE_1.bounds);
      assert.equal(res.crashed, false, `CP ${cp.index} crashed at step ${step}: ${res.crashReason}`);
    }
    assert.ok(Number.isFinite(cart.lw.x) && Number.isFinite(cart.lw.y));
    assert.equal(cart.grounded, true, `CP ${cp.index} should settle onto a supporting rail`);
  }
});
