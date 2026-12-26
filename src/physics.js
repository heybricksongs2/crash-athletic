import { CART, RAIL_TYPES } from './constants.js';

const DEG2RAD = Math.PI / 180;
const SUBSTEPS = 4;
const MAX_SPEED = 1150;
const MAX_DRIVE_SPEED = 460;
const EPS = 1e-6;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function createCart(x, y) {
  const half = CART.wheelHalfSpan;
  const headH = CART.headHeight;
  return {
    lw: { x: x - half, y, vx: 0, vy: 0, angle: 0 },
    rw: { x: x + half, y, vx: 0, vy: 0, angle: 0 },
    head: { x, y: y - headH, vx: 0, vy: 0 },
    grounded: false,
    groundedRailType: null,
    touchedMechIds: [],
    graceTimer: CART.spawnGraceSec,
    crashed: false,
    crashReason: null,
    impactFlash: 0,
    springStress: 0,
    _musicCooldowns: Object.create(null),
  };
}

export function getCartCenter(cart) {
  const lw = cart.lw;
  const rw = cart.rw;
  const head = cart.head;
  const totalMass = CART.wheelMass * 2 + CART.headMass;
  const x = (lw.x * CART.wheelMass + rw.x * CART.wheelMass + head.x * CART.headMass) / totalMass;
  const y = (lw.y * CART.wheelMass + rw.y * CART.wheelMass + head.y * CART.headMass) / totalMass;
  const vx = (lw.vx * CART.wheelMass + rw.vx * CART.wheelMass + head.vx * CART.headMass) / totalMass;
  const vy = (lw.vy * CART.wheelMass + rw.vy * CART.wheelMass + head.vy * CART.headMass) / totalMass;
  const angle = Math.atan2(rw.y - lw.y, rw.x - lw.x);
  return { x, y, vx, vy, angle };
}

function applySpring(a, massA, b, massB, restLen, k, damp, dt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist < EPS) {
    return 1;
  }
  const nx = dx / dist;
  const ny = dy / dist;
  const stretch = dist - restLen;
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const relVel = rvx * nx + rvy * ny;

  let force = stretch * k + relVel * damp;
  // Soft safety clamp against extreme single-step spikes
  const maxForce = 4200;
  force = clamp(force, -maxForce, maxForce);

  const invA = 1 / massA;
  const invB = 1 / massB;
  a.vx += nx * force * invA * dt;
  a.vy += ny * force * invA * dt;
  b.vx -= nx * force * invB * dt;
  b.vy -= ny * force * invB * dt;

  return dist / restLen;
}

function closestPointOnSegment(px, py, seg) {
  const abx = seg.x2 - seg.x1;
  const aby = seg.y2 - seg.y1;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < EPS) {
    return { cx: seg.x1, cy: seg.y1, t: 0, abx: 1, aby: 0, segLen: 0 };
  }
  const t = clamp(((px - seg.x1) * abx + (py - seg.y1) * aby) / lenSq, 0, 1);
  return {
    cx: seg.x1 + abx * t,
    cy: seg.y1 + aby * t,
    t,
    abx,
    aby,
    segLen: Math.sqrt(lenSq),
  };
}

function segmentSurfaceVelocity(seg, cx, cy) {
  const omega = Number(seg.omega) || 0;
  const pivotX = Number.isFinite(seg.pivotX) ? seg.pivotX : cx;
  const pivotY = Number.isFinite(seg.pivotY) ? seg.pivotY : cy;
  return {
    vx: (Number(seg.moveVx) || 0) - omega * (cy - pivotY),
    vy: (Number(seg.moveVy) || 0) + omega * (cx - pivotX),
  };
}

function recordCrash(cart, reason, x, y, events) {
  if (cart.crashed || cart.graceTimer > 0) return;
  cart.crashed = true;
  cart.crashReason = reason;
  cart.impactFlash = 1;
  events.push({ type: 'crash', reason, x, y });
}

function resolveNodeCollision(
  node,
  radius,
  isHead,
  seg,
  segKey,
  tilt,
  dt,
  cart,
  events,
  touchedSet,
  stateFlags
) {
  const { cx, cy, t, abx, aby, segLen } = closestPointOnSegment(node.x, node.y, seg);
  const dx = node.x - cx;
  const dy = node.y - cy;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) return;

  const dist = Math.sqrt(distSq);
  let nx;
  let ny;
  if (dist > EPS) {
    nx = dx / dist;
    ny = dy / dist;
  } else if (segLen > EPS) {
    // Fallback to segment normal pointing upward when possible
    nx = -aby / segLen;
    ny = abx / segLen;
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
  } else {
    nx = 0;
    ny = -1;
  }

  const penetration = radius - dist;
  node.x += nx * penetration;
  node.y += ny * penetration;

  const surf = segmentSurfaceVelocity(seg, cx, cy);
  const relVx = node.vx - surf.vx;
  const relVy = node.vy - surf.vy;
  const relVn = relVx * nx + relVy * ny;

  const railType = seg.type || RAIL_TYPES.NORMAL;
  const isBlue = railType === RAIL_TYPES.BLUE;
  const isMusic = railType === RAIL_TYPES.MUSIC;
  const isMech = railType === RAIL_TYPES.MECHANISM;

  if (isMech && seg.mechId) {
    touchedSet.add(seg.mechId);
  }

  if (isBlue) {
    stateFlags.blueContact = true;
  }

  // Head contact on non-blue rails crashes after spawn grace
  if (isHead && !isBlue && !isMusic) {
    if (cart.graceTimer <= 0) {
      recordCrash(cart, 'head', cx, cy, events);
    }
  }

  const impactSpeed = relVn < 0 ? -relVn : 0;

  // High-impact wheel crash on normal / mechanism / invisible rails
  if (!isHead && !isBlue && !isMusic && impactSpeed > CART.crashImpactSpeed) {
    recordCrash(cart, 'impact', cx, cy, events);
  }

  // Surface bounce & friction
  const restitution = isBlue
    ? CART.bumperRestitution
    : isMusic
      ? 0.22
      : CART.railRestitution;

  if (relVn < 0) {
    const newRelVn = -relVn * restitution;
    let rvx = relVx + (newRelVn - relVn) * nx;
    let rvy = relVy + (newRelVn - relVn) * ny;

    // Tangent vector oriented left-to-right (or perpendicular to normal)
    let tx = -ny;
    let ty = nx;
    if (tx < 0) {
      tx = -tx;
      ty = -ty;
    }

    const relVt = rvx * tx + rvy * ty;
    const isRideable = ny < -0.35;
    if (!isHead) {
      if (isRideable) {
        // Wheel rolling & drive torque only on rideable surfaces (not walls/ceilings)
        const driveBoost = tilt * CART.driveAccel * dt;
        let nextVt = relVt;
        if (Math.abs(tilt) > 0.03) {
          const pushingSameDir = Math.sign(tilt) === Math.sign(relVt) || Math.abs(relVt) < 10;
          const capFactor =
            pushingSameDir && Math.abs(relVt) > MAX_DRIVE_SPEED
              ? 0
              : pushingSameDir
                ? 1
                : 1.35; // Slightly stronger braking on counter-tilt
          nextVt += driveBoost * capFactor;
        } else {
          // Gentle rolling resistance when neutral
          const rollDamp = Math.exp(-CART.railFriction * 1.6 * dt);
          nextVt *= rollDamp;
        }

        const dVt = nextVt - relVt;
        rvx += dVt * tx;
        rvy += dVt * ty;

        // Update wheel spin angle visually
        node.angle += (nextVt / Math.max(radius, 1)) * dt;

        stateFlags.grounded = true;
        stateFlags.groundedRailType = railType;
      } else {
        // Light tangential damping on vertical walls / ceilings without driving up them
        const wallDamp = Math.exp(-2.0 * dt);
        const dVt = relVt * (wallDamp - 1);
        rvx += dVt * tx;
        rvy += dVt * ty;
      }
    } else {
      // Head friction
      const headDamp = Math.exp(-4.5 * dt);
      const dVt = relVt * (headDamp - 1);
      rvx += dVt * tx;
      rvy += dVt * ty;
    }

    // Apply launcher catapult impulse if platform is actively launching upward/along normal
    let launchVx = 0;
    let launchVy = 0;
    if (seg.isLauncher) {
      const surfNormalVel = surf.vx * nx + surf.vy * ny;
      if (surfNormalVel > 95) {
        const boost = Math.min(surfNormalVel * 0.45, 220);
        launchVx = nx * boost + surf.vx * 0.15;
        launchVy = ny * boost + surf.vy * 0.15;
        if (!stateFlags.launchedMechs.has(seg.mechId)) {
          stateFlags.launchedMechs.add(seg.mechId);
          events.push({
            type: 'launch',
            mechId: seg.mechId,
            x: cx,
            y: cy,
            speed: Math.hypot(surf.vx, surf.vy) + boost,
          });
        }
      }
    }

    node.vx = rvx + surf.vx + launchVx;
    node.vy = rvy + surf.vy + launchVy;

    // Emit impact/bumper feedback events
    if (isBlue && impactSpeed > 65) {
      cart.impactFlash = Math.max(cart.impactFlash, clamp(impactSpeed / 380, 0.25, 1));
      if (!stateFlags.bumperEmitted) {
        stateFlags.bumperEmitted = true;
        events.push({
          type: 'bumper',
          x: cx,
          y: cy,
          intensity: clamp(impactSpeed / 400, 0.2, 1),
        });
      }
    } else if (!isBlue && !isMusic && impactSpeed > 140) {
      cart.impactFlash = Math.max(cart.impactFlash, clamp(impactSpeed / 460, 0.2, 1));
      if (!stateFlags.impactEmitted) {
        stateFlags.impactEmitted = true;
        events.push({
          type: 'impact',
          x: cx,
          y: cy,
          intensity: clamp(impactSpeed / CART.crashImpactSpeed, 0.2, 1),
        });
      }
    }
  } else if (!isHead && ny < -0.35) {
    // Resting contact on rideable surface: allow drive & mark grounded
    let tx = -ny;
    let ty = nx;
    if (tx < 0) {
      tx = -tx;
      ty = -ty;
    }
    const relVt = relVx * tx + relVy * ty;
    if (Math.abs(tilt) > 0.03) {
      const cap = Math.abs(relVt) > MAX_DRIVE_SPEED && Math.sign(tilt) === Math.sign(relVt) ? 0 : 1;
      node.vx += tx * tilt * CART.driveAccel * cap * dt;
      node.vy += ty * tilt * CART.driveAccel * cap * dt;
    }
    node.angle += (relVt / Math.max(radius, 1)) * dt;
    stateFlags.grounded = true;
    stateFlags.groundedRailType = railType;
  }

  // Music rail note event with per-segment cooldown
  if (isMusic && !isHead) {
    const cooldown = cart._musicCooldowns[segKey] || 0;
    if (cooldown <= 0) {
      const note =
        Number.isInteger(seg.note) ? seg.note : Math.min(7, Math.max(0, Math.floor(t * 8)));
      events.push({ type: 'music_note', note, x: cx, y: cy });
      cart._musicCooldowns[segKey] = 0.28;
    }
  }
}

function clampSpeed(node) {
  const spd = Math.hypot(node.vx, node.vy);
  if (spd > MAX_SPEED) {
    const s = MAX_SPEED / spd;
    node.vx *= s;
    node.vy *= s;
  }
}

export function stepCartPhysics(cart, staticSegments, dynamicSegments, input, dt, bounds) {
  const events = [];
  const touchedSet = new Set();

  if (cart.crashed) {
    return {
      crashed: true,
      crashReason: cart.crashReason,
      events,
      touchedMechIds: [],
    };
  }

  const safeDt = clamp(Number(dt) || 0, 0, 0.05);
  if (safeDt <= 0) {
    return {
      crashed: false,
      crashReason: null,
      events,
      touchedMechIds: cart.touchedMechIds || [],
    };
  }

  if (!cart._musicCooldowns) {
    cart._musicCooldowns = Object.create(null);
  }
  for (const key of Object.keys(cart._musicCooldowns)) {
    cart._musicCooldowns[key] -= safeDt;
    if (cart._musicCooldowns[key] <= 0) {
      delete cart._musicCooldowns[key];
    }
  }

  cart.graceTimer = Math.max(0, (cart.graceTimer || 0) - safeDt);
  cart.impactFlash = Math.max(0, (cart.impactFlash || 0) - safeDt * 3.5);

  const tilt = clamp(Number(input?.tilt) || 0, -1, 1);
  const gravAngle = tilt * CART.maxGravityShiftDeg * DEG2RAD;
  const gx = Math.sin(gravAngle) * CART.gravity;
  const gy = Math.cos(gravAngle) * CART.gravity;

  const subDt = safeDt / SUBSTEPS;
  const baseRestLen = CART.wheelHalfSpan * 2;
  const sideRestLen = CART.sideRestLen;

  const statics = Array.isArray(staticSegments) ? staticSegments : [];
  const dynamics = Array.isArray(dynamicSegments) ? dynamicSegments : [];

  const stateFlags = {
    grounded: false,
    groundedRailType: null,
    impactEmitted: false,
    bumperEmitted: false,
    blueContact: false,
    launchedMechs: new Set(),
  };

  let maxStrainDev = 0;
  let worstRatio = 1;

  for (let step = 0; step < SUBSTEPS; step++) {
    // 1. Gravity + linear drag
    const dragFactor = Math.exp(-CART.linearDrag * subDt);
    cart.lw.vx = (cart.lw.vx + gx * subDt) * dragFactor;
    cart.lw.vy = (cart.lw.vy + gy * subDt) * dragFactor;
    cart.rw.vx = (cart.rw.vx + gx * subDt) * dragFactor;
    cart.rw.vy = (cart.rw.vy + gy * subDt) * dragFactor;
    cart.head.vx = (cart.head.vx + gx * subDt) * dragFactor;
    cart.head.vy = (cart.head.vy + gy * subDt) * dragFactor;

    // 2. Airborne angular damping + subtle bottom-heavy righting torque + bounded air control
    if (!cart.grounded) {
      const center = getCartCenter(cart);
      const nodes = [
        { node: cart.lw, mass: CART.wheelMass },
        { node: cart.rw, mass: CART.wheelMass },
        { node: cart.head, mass: CART.headMass },
      ];
      let inertia = 0;
      let angMom = 0;
      for (const { node, mass } of nodes) {
        const rx = node.x - center.x;
        const ry = node.y - center.y;
        const rvx = node.vx - center.vx;
        const rvy = node.vy - center.vy;
        inertia += mass * (rx * rx + ry * ry);
        angMom += mass * (rx * rvy - ry * rvx);
      }
      const omega = inertia > EPS ? angMom / inertia : 0;
      const angle = center.angle;

      // Damping keeps gentle ledge drops from whipping into a somersault
      let angAccel = -omega * 4.2;

      // Bottom-heavy upright righting torque while within +-80 deg
      if (Math.abs(angle) < 80 * DEG2RAD) {
        angAccel += -angle * 16.0;
      }

      // Bounded air pitch control (don't over-spin past +-45 deg in the tilt direction)
      if (Math.abs(tilt) > 0.03) {
        const maxAirAngle = 45 * DEG2RAD;
        const overSpun =
          Math.sign(tilt) === Math.sign(angle) && Math.abs(angle) >= maxAirAngle;
        if (!overSpun) {
          angAccel += (tilt * CART.airTorque) / 600;
        }
      }

      for (const { node } of nodes) {
        const rx = node.x - center.x;
        const ry = node.y - center.y;
        node.vx += -ry * angAccel * subDt;
        node.vy += rx * angAccel * subDt;
      }
    }

    // 3. 3-spring triangle constraints
    const rBase = applySpring(
      cart.lw,
      CART.wheelMass,
      cart.rw,
      CART.wheelMass,
      baseRestLen,
      CART.springK,
      CART.springDamp,
      subDt
    );
    const rLeft = applySpring(
      cart.lw,
      CART.wheelMass,
      cart.head,
      CART.headMass,
      sideRestLen,
      CART.springK,
      CART.springDamp,
      subDt
    );
    const rRight = applySpring(
      cart.rw,
      CART.wheelMass,
      cart.head,
      CART.headMass,
      sideRestLen,
      CART.springK,
      CART.springDamp,
      subDt
    );

    for (const ratio of [rBase, rLeft, rRight]) {
      const dev = Math.abs(ratio - 1);
      if (dev > maxStrainDev) {
        maxStrainDev = dev;
        worstRatio = ratio;
      }
    }

    // 4. Integrate positions with safety speed clamp
    for (const node of [cart.lw, cart.rw, cart.head]) {
      clampSpeed(node);
      node.x += node.vx * subDt;
      node.y += node.vy * subDt;
    }

    // 4b. Minimum axle separation guard so wheels never overlap or over-compress
    {
      const minAxleLen = CART.wheelRadius * 2 + 1;
      const adx = cart.rw.x - cart.lw.x;
      const ady = cart.rw.y - cart.lw.y;
      const adist = Math.hypot(adx, ady);
      if (adist < minAxleLen && adist > EPS) {
        const anx = adx / adist;
        const any = ady / adist;
        const overlap = (minAxleLen - adist) * 0.5;
        cart.lw.x -= anx * overlap;
        cart.lw.y -= any * overlap;
        cart.rw.x += anx * overlap;
        cart.rw.y += any * overlap;
        const relClose = (cart.rw.vx - cart.lw.vx) * anx + (cart.rw.vy - cart.lw.vy) * any;
        if (relClose < 0) {
          const impulse = relClose * 0.5;
          cart.lw.vx += anx * impulse;
          cart.lw.vy += any * impulse;
          cart.rw.vx -= anx * impulse;
          cart.rw.vy -= any * impulse;
        }
      }
    }

    // 5. Collide with static & dynamic segments
    for (let i = 0; i < statics.length; i++) {
      const seg = statics[i];
      const key = `s_${i}`;
      resolveNodeCollision(
        cart.lw,
        CART.wheelRadius,
        false,
        seg,
        key,
        tilt,
        subDt,
        cart,
        events,
        touchedSet,
        stateFlags
      );
      resolveNodeCollision(
        cart.rw,
        CART.wheelRadius,
        false,
        seg,
        key,
        tilt,
        subDt,
        cart,
        events,
        touchedSet,
        stateFlags
      );
      resolveNodeCollision(
        cart.head,
        CART.headRadius,
        true,
        seg,
        key,
        tilt,
        subDt,
        cart,
        events,
        touchedSet,
        stateFlags
      );
    }

    for (let i = 0; i < dynamics.length; i++) {
      const seg = dynamics[i];
      const key = `d_${seg.mechId || i}_${i}`;
      resolveNodeCollision(
        cart.lw,
        CART.wheelRadius,
        false,
        seg,
        key,
        tilt,
        subDt,
        cart,
        events,
        touchedSet,
        stateFlags
      );
      resolveNodeCollision(
        cart.rw,
        CART.wheelRadius,
        false,
        seg,
        key,
        tilt,
        subDt,
        cart,
        events,
        touchedSet,
        stateFlags
      );
      resolveNodeCollision(
        cart.head,
        CART.headRadius,
        true,
        seg,
        key,
        tilt,
        subDt,
        cart,
        events,
        touchedSet,
        stateFlags
      );
    }
  }

  cart.grounded = stateFlags.grounded;
  cart.groundedRailType = stateFlags.groundedRailType;
  cart.springStress = clamp(maxStrainDev / 0.5, 0, 1);

  if (
    cart.graceTimer <= 0 &&
    !cart.crashed &&
    !stateFlags.blueContact &&
    (worstRatio < CART.crashMinStrain || worstRatio > CART.crashMaxStrain)
  ) {
    const c = getCartCenter(cart);
    recordCrash(cart, 'strain', c.x, c.y, events);
  }

  if (bounds && Number.isFinite(bounds.maxY)) {
    const c = getCartCenter(cart);
    if (c.y > bounds.maxY + 120) {
      recordCrash(cart, 'fall', c.x, c.y, events);
    }
  }

  cart.touchedMechIds = Array.from(touchedSet);

  return {
    crashed: cart.crashed,
    crashReason: cart.crashReason,
    events,
    touchedMechIds: cart.touchedMechIds,
  };
}
