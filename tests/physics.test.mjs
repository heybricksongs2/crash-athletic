import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CART,
  FIXED_DT,
  MECH_KINDS,
  RAIL_TYPES,
  STAMPS,
} from '../src/constants.js';
import {
  createCart,
  getCartCenter,
  stepCartPhysics,
} from '../src/physics.js';
import {
  createMechanismStates,
  resetMechanismStates,
  stepMechanisms,
  getMechanismSegments,
  getMechanismRenderState,
} from '../src/mechanisms.js';

const ZERO_INPUT = Object.freeze({
  tilt: 0,
  rawTiltDeg: 0,
  rBtn: false,
  lBtn: false,
  rStickDelta: 0,
  lStickDelta: 0,
  rStickX: 0,
  blow: 0,
  micLevel: 0,
});

function isFiniteCart(cart) {
  return (
    Number.isFinite(cart.lw.x) &&
    Number.isFinite(cart.lw.y) &&
    Number.isFinite(cart.lw.vx) &&
    Number.isFinite(cart.lw.vy) &&
    Number.isFinite(cart.rw.x) &&
    Number.isFinite(cart.rw.y) &&
    Number.isFinite(cart.rw.vx) &&
    Number.isFinite(cart.rw.vy) &&
    Number.isFinite(cart.head.x) &&
    Number.isFinite(cart.head.y) &&
    Number.isFinite(cart.head.vx) &&
    Number.isFinite(cart.head.vy)
  );
}

describe('constants', () => {
  it('defines expected stamps and rail/mechanism enums', () => {
    assert.equal(STAMPS.length, 4);
    assert.equal(Object.keys(MECH_KINDS).length, 13);
    assert.equal(Object.keys(RAIL_TYPES).length, 5);
  });
});

describe('physics core', () => {
  it('rests stably on a flat normal rail without crashing or exploding', () => {
    const rails = [{ x1: -200, y1: 100, x2: 400, y2: 100, type: RAIL_TYPES.NORMAL }];
    const cart = createCart(100, 100 - CART.wheelRadius - 4);
    for (let i = 0; i < 360; i++) {
      stepCartPhysics(cart, rails, [], ZERO_INPUT, FIXED_DT, null);
    }
    assert.equal(cart.crashed, false);
    assert.equal(cart.grounded, true);
    assert.equal(isFiniteCart(cart), true);
    const c = getCartCenter(cart);
    assert.ok(Math.abs(c.x - 100) < 2, `expected cart near x=100, got ${c.x}`);
    assert.ok(cart.head.y < cart.lw.y - 20, 'head should remain above wheels');
  });

  it('rolls right with positive tilt and brakes with counter-tilt', () => {
    const rails = [{ x1: -200, y1: 100, x2: 1200, y2: 100, type: RAIL_TYPES.NORMAL }];
    const cart = createCart(100, 100 - CART.wheelRadius - 1);
    cart.graceTimer = 0;

    for (let i = 0; i < 120; i++) {
      stepCartPhysics(cart, rails, [], { ...ZERO_INPUT, tilt: 0.7 }, FIXED_DT, null);
    }
    const afterRoll = getCartCenter(cart);
    assert.ok(afterRoll.x > 250, `expected cart to roll right, got x=${afterRoll.x}`);
    assert.ok(afterRoll.vx > 120, `expected positive velocity, got vx=${afterRoll.vx}`);

    for (let i = 0; i < 70; i++) {
      stepCartPhysics(cart, rails, [], { ...ZERO_INPUT, tilt: -0.9 }, FIXED_DT, null);
    }
    const afterBrake = getCartCenter(cart);
    assert.ok(afterBrake.vx < afterRoll.vx, 'counter-tilt should brake the cart');
  });

  it('climbs a steep uphill ramp with full forward tilt', () => {
    // 26-degree uphill ramp going right (-y)
    const rails = [
      { x1: -100, y1: 200, x2: 120, y2: 200, type: RAIL_TYPES.NORMAL },
      { x1: 120, y1: 200, x2: 520, y2: 5, type: RAIL_TYPES.NORMAL },
    ];
    const cart = createCart(60, 200 - CART.wheelRadius - 1);
    cart.graceTimer = 0;

    for (let i = 0; i < 300; i++) {
      stepCartPhysics(cart, rails, [], { ...ZERO_INPUT, tilt: 1.0 }, FIXED_DT, null);
    }
    const c = getCartCenter(cart);
    assert.equal(cart.crashed, false);
    assert.ok(c.x > 240, `expected to climb onto steep ramp, got x=${c.x}`);
    assert.ok(c.y < 140, `expected elevation gain on steep ramp, got y=${c.y}`);
  });

  it('crashes when head hits a normal rail after spawn grace', () => {
    const rails = [{ x1: -200, y1: 100, x2: 200, y2: 100, type: RAIL_TYPES.NORMAL }];
    const cart = createCart(0, 100 - CART.wheelRadius - 1);
    // Flip head directly into the rail
    cart.head.x = 0;
    cart.head.y = 95;
    cart.graceTimer = 0;

    const res = stepCartPhysics(cart, rails, [], ZERO_INPUT, FIXED_DT, null);
    assert.equal(res.crashed, true);
    assert.equal(res.crashReason, 'head');
  });

  it('crashes on high-impact drop onto a normal rail', () => {
    const rails = [{ x1: -200, y1: 300, x2: 200, y2: 300, type: RAIL_TYPES.NORMAL }];
    const cart = createCart(0, 250);
    cart.graceTimer = 0;
    cart.lw.vy = 620;
    cart.rw.vy = 620;
    cart.head.vy = 620;

    let crashed = false;
    let reason = null;
    for (let i = 0; i < 20; i++) {
      const res = stepCartPhysics(cart, rails, [], ZERO_INPUT, FIXED_DT, null);
      if (res.crashed) {
        crashed = true;
        reason = res.crashReason;
        break;
      }
    }
    assert.equal(crashed, true);
    assert.equal(reason, 'impact');
  });

  it('prevents instant crash during spawnGraceSec', () => {
    const rails = [{ x1: -200, y1: 300, x2: 200, y2: 300, type: RAIL_TYPES.NORMAL }];
    const cart = createCart(0, 285);
    cart.lw.vy = 650;
    cart.rw.vy = 650;
    cart.head.vy = 650;
    const res = stepCartPhysics(cart, rails, [], ZERO_INPUT, FIXED_DT, null);
    assert.equal(res.crashed, false);
  });

  it('absorbs high-impact landing safely on blue bumper rail', () => {
    const rails = [{ x1: -200, y1: 300, x2: 200, y2: 300, type: RAIL_TYPES.BLUE }];
    const cart = createCart(0, 250);
    cart.graceTimer = 0;
    cart.lw.vy = 620;
    cart.rw.vy = 620;
    cart.head.vy = 620;

    let sawBumper = false;
    for (let i = 0; i < 30; i++) {
      const res = stepCartPhysics(cart, rails, [], ZERO_INPUT, FIXED_DT, null);
      if (res.events.some((e) => e.type === 'bumper')) sawBumper = true;
    }
    assert.equal(cart.crashed, false);
    assert.equal(sawBumper, true);
  });

  it('does not false-crash with strain when holding tilt into a vertical blue bumper wall', () => {
    const rails = [
      { x1: -100, y1: 300, x2: 500, y2: 300, type: RAIL_TYPES.NORMAL },
      { x1: 0, y1: 0, x2: 0, y2: 300, type: RAIL_TYPES.BLUE },
    ];
    for (const [speed, tilt] of [
      [210, -0.7],
      [350, -1.0],
    ]) {
      const cart = createCart(60, 300 - CART.wheelRadius - 1);
      cart.graceTimer = 0;
      cart.lw.vx = -speed;
      cart.rw.vx = -speed;
      cart.head.vx = -speed;

      let minAxle = Infinity;
      for (let i = 0; i < 90; i++) {
        const res = stepCartPhysics(cart, rails, [], { ...ZERO_INPUT, tilt }, FIXED_DT, null);
        assert.equal(
          res.crashed,
          false,
          `unexpected crash (${res.crashReason}) at speed=${speed}, tilt=${tilt}, step=${i}`
        );
        const axle = Math.hypot(cart.rw.x - cart.lw.x, cart.rw.y - cart.lw.y);
        if (axle < minAxle) minAxle = axle;
      }
      assert.ok(
        minAxle >= CART.wheelRadius * 1.9,
        `wheels overlapped too closely: minAxle=${minAxle.toFixed(2)}`
      );
    }
  });

  it('emits music_note event when rolling over a music rail', () => {
    const rails = [{ x1: -100, y1: 100, x2: 400, y2: 100, type: RAIL_TYPES.MUSIC }];
    const cart = createCart(20, 100 - CART.wheelRadius - 1);
    cart.graceTimer = 0;

    let noteCount = 0;
    for (let i = 0; i < 120; i++) {
      const res = stepCartPhysics(cart, rails, [], { ...ZERO_INPUT, tilt: 0.6 }, FIXED_DT, null);
      noteCount += res.events.filter((e) => e.type === 'music_note').length;
    }
    assert.equal(cart.crashed, false);
    assert.ok(noteCount >= 1, `expected at least 1 music_note event, got ${noteCount}`);
  });

  it('lands safely on wheels after a gentle 95px ledge drop', () => {
    const rails = [
      { x1: -100, y1: 100, x2: 140, y2: 100, type: RAIL_TYPES.NORMAL },
      { x1: 100, y1: 195, x2: 600, y2: 195, type: RAIL_TYPES.NORMAL },
    ];
    for (const [vx, tilt] of [
      [115, 0.25],
      [165, 0.3],
    ]) {
      const cart = createCart(100, 100 - CART.wheelRadius - 1);
      cart.graceTimer = 0;
      cart.lw.vx = vx;
      cart.rw.vx = vx;
      cart.head.vx = vx;

      let landed = false;
      for (let i = 0; i < 180; i++) {
        const res = stepCartPhysics(cart, rails, [], { ...ZERO_INPUT, tilt }, FIXED_DT, null);
        assert.equal(
          res.crashed,
          false,
          `gentle 95px drop crashed (${res.crashReason}) at vx=${vx}, tilt=${tilt}, step=${i}`
        );
        const c = getCartCenter(cart);
        if (cart.grounded && c.y > 150) {
          landed = true;
        }
      }
      assert.equal(landed, true, `expected cart to land on lower deck at vx=${vx}`);
    }
  });

  it('survives stress test without NaN or numerical explosion', () => {
    const rails = [
      { x1: -300, y1: 300, x2: 300, y2: 300, type: RAIL_TYPES.BLUE },
      { x1: -300, y1: 0, x2: -300, y2: 300, type: RAIL_TYPES.BLUE },
      { x1: 300, y1: 0, x2: 300, y2: 300, type: RAIL_TYPES.BLUE },
    ];
    const cart = createCart(0, 120);
    for (let i = 0; i < 1200; i++) {
      const tilt = Math.sin(i * 0.09);
      stepCartPhysics(cart, rails, [], { ...ZERO_INPUT, tilt }, FIXED_DT, {
        minX: -500,
        maxX: 500,
        minY: -200,
        maxY: 600,
      });
      assert.equal(isFiniteCart(cart), true, `non-finite cart at step ${i}`);
    }
  });
});

describe('mechanisms', () => {
  const defs = [
    { id: 'r_rot', kind: MECH_KINDS.R_ROTATE, x1: 0, y1: 100, x2: 120, y2: 100, targetAngleDeg: 45, speed: 180 },
    { id: 'l_rot', kind: MECH_KINDS.L_ROTATE, x1: 0, y1: 100, x2: 120, y2: 100, targetAngleDeg: -45, speed: 180 },
    { id: 'r_cat', kind: MECH_KINDS.R_MOVE, x1: 0, y1: 200, x2: 100, y2: 200, dx: 0, dy: -120, launchSpeed: 420 },
    { id: 'l_elev', kind: MECH_KINDS.L_MOVE, x1: 0, y1: 300, x2: 100, y2: 300, dx: 0, dy: -150, speed: 180 },
    { id: 'r_crk', kind: MECH_KINDS.R_CRANK, x1: 0, y1: 100, x2: 100, y2: 100, dx: 120, dy: 0, crankFactor: 0.2 },
    { id: 'l_crk', kind: MECH_KINDS.L_CRANK, x1: 0, y1: 100, x2: 100, y2: 100, dx: 0, dy: -100, crankFactor: 0.25 },
    { id: 'r_spn', kind: MECH_KINDS.R_SPIN, x1: 0, y1: 100, x2: 100, y2: 100, minAngleDeg: -40, maxAngleDeg: 40 },
    { id: 'l_spn', kind: MECH_KINDS.L_SPIN, x1: 0, y1: 100, x2: 100, y2: 100 },
    { id: 'r_tlt', kind: MECH_KINDS.R_TILT, x1: 0, y1: 100, x2: 160, y2: 100, maxAngleDeg: 32 },
    { id: 'fan', kind: MECH_KINDS.FAN_MOVE, x1: 0, y1: 300, x2: 100, y2: 300, dx: 0, dy: -180, speed: 220 },
    { id: 'auto_m', kind: MECH_KINDS.AUTO_MOVE, x1: 0, y1: 100, x2: 80, y2: 100, dx: 0, dy: -100, speed: 150, waitAtEnds: 0.1 },
    { id: 'auto_r', kind: MECH_KINDS.AUTO_ROTATE, x1: 0, y1: 100, x2: 100, y2: 100, speed: 90 },
    { id: 'end_f', kind: MECH_KINDS.END_FALL, x1: 0, y1: 400, x2: 140, y2: 400 },
  ];

  it('supports all 13 mechanism kinds and produces render descriptors', () => {
    const states = createMechanismStates(defs);
    stepMechanisms(
      defs,
      states,
      {
        ...ZERO_INPUT,
        rBtn: true,
        lBtn: true,
        rStickDelta: 0.5,
        lStickDelta: 0.4,
        rStickX: 0.8,
        blow: 1,
      },
      0.1,
      { goalReached: true }
    );

    const segs = getMechanismSegments(defs, states);
    assert.equal(segs.length, 13);

    const render = getMechanismRenderState(defs, states);
    assert.equal(render.length, 13);

    const byId = Object.fromEntries(render.map((r) => [r.id, r]));
    assert.ok(byId.r_rot.progress > 0);
    assert.ok(byId.l_rot.progress > 0);
    assert.ok(byId.r_cat.isLauncher === true && byId.r_cat.progress > 0);
    assert.ok(byId.l_elev.progress > 0);
    assert.ok(byId.r_crk.progress > 0);
    assert.ok(byId.l_crk.progress > 0);
    assert.ok(byId.r_tlt.angle > 0.1);
    assert.ok(byId.fan.progress > 0 && byId.fan.blowLevel === 1);
    assert.ok(byId.auto_m.progress > 0);
    assert.ok(byId.auto_r.angle > 0);
    assert.ok(byId.end_f.pivot.y > 400);

    resetMechanismStates(defs, states, true);
    const resetRender = Object.fromEntries(
      getMechanismRenderState(defs, states).map((r) => [r.id, r])
    );
    assert.equal(resetRender.r_cat.progress, 0);
    assert.equal(resetRender.end_f.pivot.y, 400);
  });

  it('R_MOVE catapult imparts upward launch velocity to the cart', () => {
    const catDefs = [
      { id: 'cat1', kind: MECH_KINDS.R_MOVE, x1: 0, y1: 200, x2: 140, y2: 200, dx: 0, dy: -160, launchSpeed: 460 },
    ];
    const states = createMechanismStates(catDefs);
    const cart = createCart(70, 200 - CART.wheelRadius - 1);
    cart.graceTimer = 0;

    // Settle on platform briefly
    for (let i = 0; i < 20; i++) {
      const segs = getMechanismSegments(catDefs, states);
      stepCartPhysics(cart, [], segs, ZERO_INPUT, FIXED_DT, null);
    }

    // Fire catapult with R button
    let sawLaunch = false;
    let minVy = 0;
    for (let i = 0; i < 35; i++) {
      stepMechanisms(catDefs, states, { ...ZERO_INPUT, rBtn: true }, FIXED_DT, {});
      const segs = getMechanismSegments(catDefs, states);
      const res = stepCartPhysics(cart, [], segs, { ...ZERO_INPUT, rBtn: true }, FIXED_DT, null);
      if (res.events.some((e) => e.type === 'launch')) sawLaunch = true;
      const c = getCartCenter(cart);
      if (c.vy < minVy) minVy = c.vy;
    }

    assert.equal(sawLaunch, true, 'expected launch event from R_MOVE catapult');
    assert.ok(minVy < -250, `expected strong upward launch velocity, got ${minVy}`);
  });
});
