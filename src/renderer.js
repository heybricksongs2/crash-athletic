import { CART, MECH_KINDS, PALETTE, RAIL_TYPES } from './constants.js';
import { getActiveHint, getGhostSampleAt } from './engine.js';
import { getMechanismRenderState } from './mechanisms.js';
import { getCartCenter } from './physics.js';

const MAX_PARTICLES = 180;
const CHALK_TILE_SIZE = 256;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hash2d(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function createChalkboardPattern(ctx) {
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = CHALK_TILE_SIZE;
  tile.height = CHALK_TILE_SIZE;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  tctx.fillStyle = PALETTE.board ?? '#1a231e';
  tctx.fillRect(0, 0, CHALK_TILE_SIZE, CHALK_TILE_SIZE);

  // Subtle chalk smudge clouds
  for (let i = 0; i < 18; i++) {
    const cx = hash2d(i, 1.3) * CHALK_TILE_SIZE;
    const cy = hash2d(i, 7.9) * CHALK_TILE_SIZE;
    const r = 24 + hash2d(i, 4.1) * 58;
    const g = tctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const alpha = 0.018 + hash2d(i, 9.2) * 0.02;
    g.addColorStop(0, `rgba(232,240,234,${alpha})`);
    g.addColorStop(1, 'rgba(232,240,234,0)');
    tctx.fillStyle = g;
    tctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  // Fine chalk dust speckles
  for (let i = 0; i < 420; i++) {
    const x = hash2d(i * 1.13, 3.7) * CHALK_TILE_SIZE;
    const y = hash2d(i * 2.41, 8.3) * CHALK_TILE_SIZE;
    const a = 0.02 + hash2d(i, 5.5) * 0.045;
    tctx.fillStyle = `rgba(238,242,236,${a})`;
    tctx.fillRect(x, y, 1.4, 1.4);
  }

  // Subtle chalk grid
  tctx.strokeStyle = PALETTE.grid ?? 'rgba(238,242,236,0.065)';
  tctx.lineWidth = 1;
  const step = 64;
  tctx.beginPath();
  for (let p = 0; p < CHALK_TILE_SIZE; p += step) {
    tctx.moveTo(p + 0.5, 0);
    tctx.lineTo(p + 0.5, CHALK_TILE_SIZE);
    tctx.moveTo(0, p + 0.5);
    tctx.lineTo(CHALK_TILE_SIZE, p + 0.5);
  }
  tctx.stroke();

  return ctx.createPattern(tile, 'repeat');
}

function drawGirderSegment(ctx, seg) {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const angle = Math.atan2(dy, dx);
  const thick = seg.thickness ?? 14;

  ctx.save();
  ctx.translate(seg.x1, seg.y1);
  ctx.rotate(angle);

  // Drop shadow on chalkboard
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.fillRect(0, -thick * 0.3 + 4, len, thick);

  // Inner dark fill
  ctx.fillStyle = 'rgba(130, 32, 25, 0.72)';
  ctx.fillRect(0, -2, len, thick - 2);

  // Truss zigzag diagonals
  ctx.strokeStyle = '#ef6a5b';
  ctx.lineWidth = 2.1;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const bay = 18;
  ctx.moveTo(0, thick - 4);
  for (let x = bay * 0.5; x < len; x += bay) {
    ctx.lineTo(Math.min(x, len), 0);
    const nx = x + bay * 0.5;
    if (nx < len) {
      ctx.lineTo(nx, thick - 4);
    }
  }
  ctx.lineTo(len, thick - 4);
  ctx.stroke();

  // Top & bottom flanges
  ctx.strokeStyle = PALETTE.girder ?? '#d9483b';
  ctx.lineWidth = 4.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -1);
  ctx.lineTo(len, -1);
  ctx.moveTo(0, thick - 3);
  ctx.lineTo(len, thick - 3);
  ctx.stroke();

  // Subtle chalk highlight on top riding edge
  ctx.strokeStyle = 'rgba(255, 224, 218, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(1, -2.2);
  ctx.lineTo(len - 1, -2.2);
  ctx.stroke();

  // Rivets
  ctx.fillStyle = 'rgba(255, 215, 208, 0.75)';
  for (let x = 8; x < len - 4; x += 28) {
    ctx.beginPath();
    ctx.arc(x, -1, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawBlueBumperSegment(ctx, seg) {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(seg.x1, seg.y1);
  ctx.rotate(angle);

  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.lineTo(len, 4);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.blue ?? '#3a86e8';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(len, 0);
  ctx.stroke();

  ctx.strokeStyle = '#9ac8ff';
  ctx.lineWidth = 3.2;
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(4, -2.2);
  ctx.lineTo(len - 4, -2.2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.restore();
}

function drawMusicRailSegment(ctx, seg, timeSec) {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const angle = Math.atan2(dy, dx);

  ctx.save();
  ctx.translate(seg.x1, seg.y1);
  ctx.rotate(angle);

  ctx.strokeStyle = 'rgba(244,197,66,0.25)';
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(len, 2);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.music ?? '#f4c542';
  ctx.lineWidth = 5;
  ctx.setLineDash([12, 8]);
  ctx.lineDashOffset = -(timeSec * 36);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(len, 0);
  ctx.stroke();
  ctx.setLineDash([]);

  // Small note glyphs along rail
  ctx.fillStyle = '#fff1b5';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let x = 22; x < len - 12; x += 48) {
    const bob = Math.sin(timeSec * 4 + x * 0.1) * 2.5;
    ctx.fillText('♪', x, -11 + bob);
  }

  ctx.restore();
}

function drawGear(ctx, x, y, radius, angle, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = color;
  ctx.fillStyle = 'rgba(26,35,30,0.85)';
  ctx.lineWidth = 2.2;

  const teeth = 8;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? radius + 4 : radius - 2;
    const a = (i * Math.PI) / teeth;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawFanRotor(ctx, x, y, fanAngle, blowLevel, timeSec) {
  ctx.save();
  ctx.translate(x, y);

  // Housing circle
  ctx.fillStyle = 'rgba(18, 32, 26, 0.85)';
  ctx.strokeStyle = blowLevel > 0.05 ? (PALETTE.fan ?? '#5ee0a8') : 'rgba(94,224,168,0.55)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Spinning blades
  ctx.save();
  ctx.rotate(fanAngle);
  ctx.fillStyle = PALETTE.fan ?? '#5ee0a8';
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.beginPath();
    ctx.ellipse(9, 0, 7, 3.2, 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.fillStyle = '#eef2ec';
  ctx.beginPath();
  ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // Airflow streaks upward when blowing
  if (blowLevel > 0.05) {
    ctx.strokeStyle = `rgba(94,224,168,${0.25 + blowLevel * 0.5})`;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      const phase = ((timeSec * 5 + i * 0.37) % 1);
      const yStart = -22 - phase * 68;
      ctx.beginPath();
      ctx.moveTo(i * 14, yStart);
      ctx.lineTo(i * 14 + Math.sin(timeSec * 8 + i) * 3, yStart - 16);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawControlBadge(ctx, x, y, kind, label, active) {
  let color = PALETTE.mechanism ?? '#f0f3f5';
  let text = '';
  if (kind.startsWith('r_')) {
    color = PALETTE.rColor ?? '#ef5b5b';
    text = label === 'R' || label === 'R↻' || label === 'R⇄' ? label : 'R';
  } else if (kind.startsWith('l_')) {
    color = PALETTE.lColor ?? '#4da3ff';
    text = label === 'L' || label === 'L↻' ? label : 'L';
  } else if (kind === MECH_KINDS.FAN_MOVE) {
    color = PALETTE.fan ?? '#5ee0a8';
    text = '風';
  } else if (kind.startsWith('auto_')) {
    color = PALETTE.music ?? '#f4c542';
    text = '⟳';
  } else if (kind === MECH_KINDS.END_FALL) {
    color = '#ef8d5b';
    text = '★';
  } else if (label) {
    text = String(label).slice(0, 2);
  }

  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = active ? color : 'rgba(20, 29, 24, 0.9)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, active ? 12.5 : 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = active ? '#121815' : color;
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 0.5);
  ctx.restore();
}

function drawSpringZigzag(ctx, x1, y1, x2, y2, coils, amp, stress = 0) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const nx = -dy / len;
  const ny = dx / len;
  const lead = 0.14;

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 + dx * lead, y1 + dy * lead);
  const segCount = coils * 2;
  for (let i = 1; i < segCount; i++) {
    const t = lead + ((1 - lead * 2) * i) / segCount;
    const sign = i % 2 === 1 ? 1 : -1;
    ctx.lineTo(x1 + dx * t + nx * amp * sign, y1 + dy * t + ny * amp * sign);
  }
  ctx.lineTo(x1 + dx * (1 - lead), y1 + dy * (1 - lead));
  ctx.lineTo(x2, y2);

  if (stress > 0.55) {
    ctx.strokeStyle = stress > 0.82 ? '#ff6f61' : '#ffe08a';
  } else {
    ctx.strokeStyle = PALETTE.chalk ?? '#eef2ec';
  }
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

function drawWheel(ctx, wheel, radius, colorAccent) {
  ctx.save();
  ctx.translate(wheel.x, wheel.y);
  ctx.rotate(wheel.angle || 0);

  // Tire
  ctx.fillStyle = '#18211c';
  ctx.strokeStyle = PALETTE.chalk ?? '#eef2ec';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner rim
  ctx.strokeStyle = colorAccent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.62, 0, Math.PI * 2);
  ctx.stroke();

  // Spokes
  ctx.strokeStyle = 'rgba(238,242,236,0.8)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * -radius * 0.68, Math.sin(a) * -radius * 0.68);
    ctx.lineTo(Math.cos(a) * radius * 0.68, Math.sin(a) * radius * 0.68);
    ctx.stroke();
  }

  // Hub
  ctx.fillStyle = PALETTE.music ?? '#f4c542';
  ctx.beginPath();
  ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCart(ctx, cart, opts = {}) {
  const { isGhost = false, tilt = 0, timeSec = 0 } = opts;
  if (!cart || !cart.lw || !cart.rw || !cart.head) return;

  const { lw, rw, head } = cart;
  const r = CART.wheelRadius ?? 13;
  const hr = CART.headRadius ?? 13;
  const stress = cart.springStress ?? 0;

  ctx.save();
  if (isGhost) {
    ctx.globalAlpha = 0.34;
  }

  if (cart.impactFlash > 0 && !isGhost) {
    ctx.shadowColor = '#ffd43b';
    ctx.shadowBlur = 12 * cart.impactFlash;
  }

  // 3 zigzag spring coils
  drawSpringZigzag(ctx, lw.x, lw.y, rw.x, rw.y, 4, 4.2, stress);
  drawSpringZigzag(ctx, lw.x, lw.y, head.x, head.y, 4, 3.8, stress);
  drawSpringZigzag(ctx, rw.x, rw.y, head.x, head.y, 4, 3.8, stress);

  ctx.shadowBlur = 0;

  // Two spoked wheels
  drawWheel(ctx, lw, r, isGhost ? '#9ccfff' : (PALETTE.girder ?? '#d9483b'));
  drawWheel(ctx, rw, r, isGhost ? '#9ccfff' : (PALETTE.girder ?? '#d9483b'));

  // Expressive driver head/helmet
  const cartAngle = Math.atan2(rw.y - lw.y, rw.x - lw.x);
  const speed = Math.hypot((lw.vx + rw.vx) * 0.5, (lw.vy + rw.vy) * 0.5);
  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.rotate(cartAngle);

  ctx.fillStyle = isGhost ? '#cfe6ff' : '#f2f4ef';
  ctx.strokeStyle = isGhost ? '#4da3ff' : '#1a231e';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, hr, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Helmet top band
  ctx.fillStyle = isGhost ? '#4da3ff' : (PALETTE.girder ?? '#d9483b');
  ctx.beginPath();
  ctx.arc(0, -1, hr - 0.5, Math.PI * 1.08, Math.PI * -0.08);
  ctx.closePath();
  ctx.fill();

  // Yellow crest
  ctx.fillStyle = PALETTE.banana ?? '#ffd43b';
  ctx.fillRect(-4, -hr + 1.5, 8, 3.5);

  if (!isGhost) {
    const lookX = clamp(tilt * 2.2, -2.5, 2.5);
    const crashed = Boolean(cart.crashed);
    const fast = speed > 290;
    const bumped = (cart.impactFlash ?? 0) > 0.25;

    if (crashed || bumped) {
      // X eyes on crash / startled on bump
      ctx.strokeStyle = '#1a231e';
      ctx.lineWidth = 1.8;
      for (const ex of [-4.2, 4.2]) {
        ctx.beginPath();
        ctx.moveTo(ex - 2, -0.5);
        ctx.lineTo(ex + 2, 3.5);
        ctx.moveTo(ex + 2, -0.5);
        ctx.lineTo(ex - 2, 3.5);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(0, 7.2, 2.4, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Normal / excited eyes
      ctx.fillStyle = '#1a231e';
      const blink = Math.sin(timeSec * 1.9) > 0.97;
      for (const ex of [-4.2, 4.2]) {
        if (blink) {
          ctx.fillRect(ex - 2 + lookX, 1.8, 4, 1.2);
        } else {
          ctx.beginPath();
          ctx.ellipse(ex + lookX, 1.8, 1.9, fast ? 2.8 : 2.3, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Mouth reacts to speed
      ctx.strokeStyle = '#1a231e';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (fast) {
        ctx.arc(lookX * 0.4, 6.2, 2.7, 0, Math.PI * 2);
      } else {
        ctx.arc(lookX * 0.4, 5.2, 3.4, 0.2, Math.PI - 0.2);
      }
      ctx.stroke();
    }
  }

  ctx.restore();
  ctx.restore();
}

function drawGhostSample(ctx, sample) {
  if (!sample) return;
  const half = CART.wheelHalfSpan ?? 22;
  const h = CART.headHeight ?? 34;
  const cos = Math.cos(sample.angle || 0);
  const sin = Math.sin(sample.angle || 0);
  const lw = { x: sample.x - cos * half, y: sample.y - sin * half, angle: 0, vx: 0, vy: 0 };
  const rw = { x: sample.x + cos * half, y: sample.y + sin * half, angle: 0, vx: 0, vy: 0 };
  const head = { x: sample.x + sin * h, y: sample.y - cos * h, vx: 0, vy: 0 };
  drawCart(ctx, { lw, rw, head, springStress: 0, impactFlash: 0 }, { isGhost: true });
}

function drawBanana(ctx, x, y, timeSec, phase = 0) {
  const bob = Math.sin(timeSec * 3.4 + phase) * 3;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(Math.sin(timeSec * 2 + phase) * 0.12);
  ctx.fillStyle = PALETTE.banana ?? '#ffd43b';
  ctx.strokeStyle = '#fff5c2';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-8, -6);
  ctx.quadraticCurveTo(9, -9, 8, 8);
  ctx.quadraticCurveTo(2, 13, -7, 10);
  ctx.quadraticCurveTo(2, 7, 1, -1);
  ctx.quadraticCurveTo(0, -5, -8, -6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawCoin(ctx, x, y, timeSec, phase = 0) {
  const spin = Math.abs(Math.cos(timeSec * 3.1 + phase));
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(0.32 + spin * 0.68, 1);
  ctx.fillStyle = PALETTE.coin ?? '#ffbe2e';
  ctx.strokeStyle = '#fff2b0';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#8b5a00';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('★', 0, 0.5);
  ctx.restore();
}

function drawOneUp(ctx, x, y, timeSec) {
  const pulse = 1 + Math.sin(timeSec * 4.5) * 0.08;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = '#5ee0a8';
  ctx.strokeStyle = '#e8fff4';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#112219';
  ctx.font = '900 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('1UP', 0, 0.5);
  ctx.restore();
}

function drawCheckpointFlag(ctx, cp, passed, timeSec) {
  const x = cp.x;
  const y = cp.y;
  ctx.save();
  ctx.translate(x, y);

  // Pole
  ctx.strokeStyle = PALETTE.chalk ?? '#eef2ec';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -54);
  ctx.stroke();

  // Flag height raises when passed
  const flagTop = passed ? -52 : -36;
  const wave = passed ? Math.sin(timeSec * 7) * 3.5 : 0;

  ctx.save();
  ctx.translate(0, flagTop);
  ctx.fillStyle = passed ? '#5ee0a8' : '#eef2ec';
  ctx.strokeStyle = '#1a231e';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(28, 4 + wave);
  ctx.lineTo(28, 20 + wave * 0.7);
  ctx.lineTo(0, 16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Checker accents
  if (passed) {
    ctx.fillStyle = '#1a231e';
    ctx.fillRect(4, 3, 6, 5);
    ctx.fillRect(14, 5, 6, 5);
    ctx.fillRect(9, 9, 6, 5);
  }
  ctx.restore();

  // Area label below flag base
  if (cp.areaIndex != null) {
    ctx.fillStyle = passed ? '#5ee0a8' : 'rgba(238,242,236,0.75)';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`A${cp.areaIndex + 1}`, 0, 14);
  }

  ctx.restore();
}

function drawGoalAndCharacters(ctx, goal, endFallState, clearPhase, timeSec) {
  if (!goal) return;
  const gw = goal.width ?? 110;
  const gh = goal.height ?? 90;
  // Treat goal as top-left rect { x, y, width, height }, anchor arch at bottom-center
  const gx = goal.x + gw * 0.5;
  const gy = goal.y + gh;

  ctx.save();
  ctx.translate(gx, gy);

  // Archway
  ctx.strokeStyle = PALETTE.music ?? '#f4c542';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-gw * 0.48, 0);
  ctx.lineTo(-gw * 0.48, -gh * 0.72);
  ctx.arc(0, -gh * 0.72, gw * 0.48, Math.PI, 0, false);
  ctx.lineTo(gw * 0.48, 0);
  ctx.stroke();

  // Banner
  ctx.fillStyle = '#1a231e';
  ctx.strokeStyle = '#f4c542';
  ctx.lineWidth = 2;
  ctx.fillRect(-38, -gh - 22, 76, 22);
  ctx.strokeRect(-38, -gh - 22, 76, 22);
  ctx.fillStyle = '#f4c542';
  ctx.font = '900 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GOAL', 0, -gh - 11);

  // Original waving rescue character
  const waveArm = Math.sin(timeSec * (clearPhase ? 11 : 4)) * 0.45;
  ctx.save();
  ctx.translate(gw * 0.34, -18);
  // Body
  ctx.fillStyle = '#ff9bb4';
  ctx.strokeStyle = '#eef2ec';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-8, 18);
  ctx.lineTo(-5, -2);
  ctx.lineTo(5, -2);
  ctx.lineTo(8, 18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Head
  ctx.fillStyle = '#ffe5cc';
  ctx.beginPath();
  ctx.arc(0, -11, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Crown/ribbon
  ctx.fillStyle = '#ffd43b';
  ctx.beginPath();
  ctx.arc(0, -19, 4, 0, Math.PI * 2);
  ctx.fill();
  // Waving arm
  ctx.strokeStyle = '#eef2ec';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(5, 0);
  ctx.lineTo(14, -12 + Math.sin(waveArm) * 10);
  ctx.stroke();
  ctx.restore();

  ctx.restore();

  // Original chalk boss figure riding on the live END_FALL collapsing platform
  let bossX = gx - gw * 0.42;
  let bossY = gy - gh * 0.92;
  if (endFallState && Array.isArray(endFallState.points) && endFallState.points.length >= 2) {
    const p1 = endFallState.points[0];
    const p2 = endFallState.points[1];
    bossX = (p1.x + p2.x) * 0.5;
    bossY = (p1.y + p2.y) * 0.5 - 22;
  }

  ctx.save();
  ctx.translate(bossX, bossY);
  if (clearPhase) ctx.rotate(timeSec * 3.2);
  ctx.fillStyle = '#7d4c3b';
  ctx.strokeStyle = '#eef2ec';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Horns / eyebrows
  ctx.strokeStyle = '#ffd43b';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-9, -6);
  ctx.lineTo(-2, -3);
  ctx.moveTo(9, -6);
  ctx.lineTo(2, -3);
  ctx.stroke();
  ctx.fillStyle = '#1a231e';
  ctx.beginPath();
  ctx.arc(-5, 0, 2.2, 0, Math.PI * 2);
  ctx.arc(5, 0, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTouchFeedback(ctx, inputStatus, width, height) {
  if (!inputStatus || !Array.isArray(inputStatus.activeTouches)) return;
  for (const t of inputStatus.activeTouches) {
    if (!Number.isFinite(t.x) || !Number.isFinite(t.y)) continue;
    const isRight = t.side === 'right';
    const color = isRight ? (PALETTE.rColor ?? '#ef5b5b') : (PALETTE.lColor ?? '#4da3ff');
    const x = clamp(t.x, 20, width - 20);
    const y = clamp(t.y, 20, height - 20);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = isRight ? 'rgba(239,91,91,0.14)' : 'rgba(77,163,255,0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Twirl arc indicator
    if (Math.abs(t.twirlAngle || 0) > 0.05) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 36, -Math.PI / 2, -Math.PI / 2 + clamp(t.twirlAngle, -Math.PI * 2, Math.PI * 2));
      ctx.stroke();
    }

    // Horizontal tilt slider indicator for right-half drags
    if (isRight && Math.abs(t.dragX || 0) > 0.08) {
      const len = clamp(t.dragX, -1, 1) * 44;
      ctx.strokeStyle = '#f4c542';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x, y + 42);
      ctx.lineTo(x + len, y + 42);
      ctx.stroke();
      ctx.fillStyle = '#f4c542';
      ctx.beginPath();
      ctx.arc(x + len, y + 42, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function createRenderer({ canvas }) {
  const ctx = canvas.getContext('2d');
  let width = 844;
  let height = 390;
  let dpr = 1;
  let pattern = ctx ? createChalkboardPattern(ctx) : null;
  let overview = false;
  let camX = 0;
  let camY = 0;
  let camZoom = 1;
  let camReady = false;
  let shakeTime = 0;
  let shakeMag = 0;
  let particles = [];
  let floatingTexts = [];
  let timeSec = 0;

  function resize(nextW, nextH) {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, nextW || rect.width || window.innerWidth || 844);
    height = Math.max(1, nextH || rect.height || window.innerHeight || 390);
    dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    if (ctx && !pattern) {
      pattern = createChalkboardPattern(ctx);
    }
  }

  function spawnParticles(x, y, count, color, speed = 130, life = 0.65, gravity = 280) {
    for (let i = 0; i < count; i++) {
      if (particles.length >= MAX_PARTICLES) particles.shift();
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 45,
        r: 2 + Math.random() * 3.5,
        life,
        maxLife: life,
        color,
        gravity,
      });
    }
  }

  function pushEvents(events, state) {
    if (!Array.isArray(events) || events.length === 0) return;
    const center = state?.cart ? getCartCenter(state.cart) : { x: 0, y: 0 };

    for (const ev of events) {
      if (!ev) continue;
      const x = ev.x ?? center.x;
      const y = ev.y ?? center.y;

      switch (ev.type) {
        case 'banana':
          spawnParticles(x, y, 8, PALETTE.banana ?? '#ffd43b', 95, 0.48, 120);
          floatingTexts.push({ x, y: y - 10, text: '+100', color: '#ffd43b', life: 0.7, maxLife: 0.7 });
          break;
        case 'coin':
          spawnParticles(x, y, 14, PALETTE.coin ?? '#ffbe2e', 140, 0.62, 160);
          floatingTexts.push({ x, y: y - 14, text: '+500', color: '#fff1a6', life: 0.85, maxLife: 0.85 });
          break;
        case 'one_up':
          spawnParticles(x, y, 16, '#5ee0a8', 150, 0.75, 100);
          floatingTexts.push({ x, y: y - 16, text: '1UP!', color: '#5ee0a8', life: 1.0, maxLife: 1.0 });
          break;
        case 'checkpoint':
          spawnParticles(x, y - 30, 14, '#5ee0a8', 120, 0.65, 150);
          floatingTexts.push({ x, y: y - 56, text: 'CHECK!', color: '#5ee0a8', life: 0.9, maxLife: 0.9 });
          break;
        case 'shortcut':
          spawnParticles(x, y, 18, '#f4c542', 160, 0.8, 140);
          floatingTexts.push({ x, y: y - 38, text: 'SHORTCUT!', color: '#f4c542', life: 1.1, maxLife: 1.1 });
          break;
        case 'music_note':
          floatingTexts.push({ x, y: y - 16, text: '♪', color: '#f4c542', life: 0.65, maxLife: 0.65 });
          break;
        case 'launch':
          spawnParticles(x, y + 10, 12, '#ef5b5b', 165, 0.55, 220);
          shakeTime = 0.14;
          shakeMag = 4;
          break;
        case 'bumper':
          spawnParticles(x, y, 8, '#3a86e8', 110, 0.45, 160);
          break;
        case 'impact':
          spawnParticles(x, y, 6, '#eef2ec', 90, 0.35, 240);
          if ((ev.intensity ?? 0) > 0.5) {
            shakeTime = 0.12;
            shakeMag = 3.5;
          }
          break;
        case 'crash':
          spawnParticles(x, y, 28, '#eef2ec', 210, 0.85, 320);
          spawnParticles(x, y, 14, '#ef5b5b', 180, 0.72, 260);
          shakeTime = 0.32;
          shakeMag = 9;
          break;
        case 'clear':
          for (let i = 0; i < 42; i++) {
            const cols = ['#ffd43b', '#5ee0a8', '#ef5b5b', '#4da3ff', '#eef2ec'];
            spawnParticles(x + (Math.random() - 0.5) * 140, y - 40, 1, cols[i % cols.length], 220, 1.4, 150);
          }
          break;
        default:
          break;
      }
    }
  }

  function stepEffects(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const f = floatingTexts[i];
      f.life -= dt;
      if (f.life <= 0) {
        floatingTexts.splice(i, 1);
        continue;
      }
      f.y -= 34 * dt;
    }

    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
    }
  }

  function renderMinimap(minimapCanvas, state) {
    if (!minimapCanvas || !state?.course) return;
    const mctx = minimapCanvas.getContext('2d');
    if (!mctx) return;
    const mw = minimapCanvas.width;
    const mh = minimapCanvas.height;
    const b = state.course.bounds;
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    const pad = 4;
    const scale = Math.min((mw - pad * 2) / bw, (mh - pad * 2) / bh);
    const ox = (mw - bw * scale) * 0.5 - b.minX * scale;
    const oy = (mh - bh * scale) * 0.5 - b.minY * scale;

    mctx.clearRect(0, 0, mw, mh);
    mctx.fillStyle = 'rgba(20, 29, 24, 0.92)';
    mctx.fillRect(0, 0, mw, mh);

    // Rails
    mctx.strokeStyle = 'rgba(217, 72, 59, 0.85)';
    mctx.lineWidth = 1.4;
    mctx.beginPath();
    for (const r of state.course.rails || []) {
      if (r.type === RAIL_TYPES.INVISIBLE) continue;
      mctx.moveTo(r.x1 * scale + ox, r.y1 * scale + oy);
      mctx.lineTo(r.x2 * scale + ox, r.y2 * scale + oy);
    }
    mctx.stroke();

    // Checkpoints
    const minimapCheckpoints = state.checkpoints || state.course.checkpoints || [];
    for (let i = 0; i < minimapCheckpoints.length; i++) {
      const cp = minimapCheckpoints[i];
      const passed = Boolean(cp.passed) || (cp.areaIndex != null ? cp.areaIndex <= state.areaIndex : i <= state.areaIndex);
      mctx.fillStyle = passed ? '#5ee0a8' : 'rgba(238,242,236,0.6)';
      mctx.fillRect(cp.x * scale + ox - 1.5, cp.y * scale + oy - 3, 3, 3);
    }

    // Goal
    if (state.course.goal) {
      const g = state.course.goal;
      const gx = g.x + (g.width ?? 0) * 0.5;
      const gy = g.y + (g.height ?? 0);
      mctx.fillStyle = '#f4c542';
      mctx.beginPath();
      mctx.arc(gx * scale + ox, gy * scale + oy, 3, 0, Math.PI * 2);
      mctx.fill();
    }

    // Cart dot
    if (state.cart) {
      const c = getCartCenter(state.cart);
      mctx.fillStyle = '#ffffff';
      mctx.beginPath();
      mctx.arc(c.x * scale + ox, c.y * scale + oy, 3.2, 0, Math.PI * 2);
      mctx.fill();
    }
  }

  function render(state, inputStatus = null, opts = {}) {
    if (!ctx) return;
    const dt = clamp(opts.dt ?? (1 / 60), 0.001, 0.05);
    timeSec += dt;
    stepEffects(dt);

    const course = state?.course;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Chalkboard background
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.fillStyle = PALETTE.board ?? '#1a231e';
      ctx.fillRect(0, 0, width, height);
    }

    // Subtle vignette
    const vig = ctx.createRadialGradient(width * 0.5, height * 0.45, width * 0.15, width * 0.5, height * 0.5, width * 0.72);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    if (!course) {
      ctx.restore();
      return;
    }

    // Camera computation
    const center = state.cart ? getCartCenter(state.cart) : { x: course.spawn.x, y: course.spawn.y, vx: 0, vy: 0 };
    const b = course.bounds;
    const bw = Math.max(100, b.maxX - b.minX);
    const bh = Math.max(100, b.maxY - b.minY);

    let targetX;
    let targetY;
    let targetZoom;
    if (overview) {
      targetX = (b.minX + b.maxX) * 0.5;
      targetY = (b.minY + b.maxY) * 0.5;
      targetZoom = Math.min((width - 40) / bw, (height - 76) / bh);
    } else {
      const lookAheadX = clamp((center.vx || 0) * 0.22, -130, 130);
      const lookAheadY = clamp((center.vy || 0) * 0.12, -70, 70);
      targetX = center.x + lookAheadX;
      targetY = center.y + lookAheadY - 14;
      targetZoom = clamp(Math.min(width / 820, height / 430), 0.72, 1.32);
    }

    if (!camReady) {
      camX = targetX;
      camY = targetY;
      camZoom = targetZoom;
      camReady = true;
    } else {
      const smooth = 1 - Math.exp(-dt * (overview ? 7 : 6.2));
      camX = lerp(camX, targetX, smooth);
      camY = lerp(camY, targetY, smooth);
      camZoom = lerp(camZoom, targetZoom, smooth);
    }

    let shakeX = 0;
    let shakeY = 0;
    if (shakeTime > 0) {
      const mag = shakeMag * (shakeTime / 0.32);
      shakeX = (Math.random() - 0.5) * mag * 2;
      shakeY = (Math.random() - 0.5) * mag * 2;
    }

    ctx.save();
    ctx.translate(width * 0.5 + shakeX, height * 0.5 + shakeY);
    ctx.scale(camZoom, camZoom);
    ctx.translate(-camX, -camY);

    // Optional chalkboard area labels
    if (Array.isArray(course.areas)) {
      ctx.save();
      ctx.font = '800 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(238,242,236,0.08)';
      for (let i = 0; i < course.areas.length; i++) {
        const area = course.areas[i];
        const ax = area.labelX ?? area.x ?? null;
        const ay = area.labelY ?? area.y ?? null;
        if (ax != null && ay != null) {
          ctx.fillText(`AREA ${i + 1}`, ax, ay);
        }
      }
      ctx.restore();
    }

    // Static rails
    for (const r of course.rails || []) {
      if (r.type === RAIL_TYPES.INVISIBLE) continue;
      if (r.type === RAIL_TYPES.BLUE) {
        drawBlueBumperSegment(ctx, r);
      } else if (r.type === RAIL_TYPES.MUSIC) {
        drawMusicRailSegment(ctx, r, timeSec);
      } else {
        drawGirderSegment(ctx, r);
      }
    }

    // Mechanisms
    const mechRenderStates = getMechanismRenderState(course.mechanisms || [], state.mechStates || {});
    for (const ms of mechRenderStates) {
      if (!ms) continue;

      // Path track for moving platforms / elevators / fans
      if (ms.pathStart && ms.pathEnd) {
        ctx.save();
        ctx.strokeStyle = ms.kind === MECH_KINDS.FAN_MOVE
          ? 'rgba(94,224,168,0.28)'
          : 'rgba(238,242,236,0.25)';
        ctx.lineWidth = 3;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.moveTo(ms.pathStart.x, ms.pathStart.y);
        ctx.lineTo(ms.pathEnd.x, ms.pathEnd.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Platform points
      if (Array.isArray(ms.points) && ms.points.length >= 2) {
        for (let i = 0; i < ms.points.length; i += 2) {
          const p1 = ms.points[i];
          const p2 = ms.points[i + 1];
          if (!p1 || !p2) continue;
          ctx.save();
          ctx.strokeStyle = 'rgba(0,0,0,0.32)';
          ctx.lineWidth = 13;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y + 3);
          ctx.lineTo(p2.x, p2.y + 3);
          ctx.stroke();

          ctx.strokeStyle = ms.isLauncher
            ? (ms.active ? '#ff8b7d' : '#ef5b5b')
            : ms.kind === MECH_KINDS.END_FALL
              ? '#e59a6e'
              : (PALETTE.mechanism ?? '#f0f3f5');
          ctx.lineWidth = 10;
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(26,35,30,0.35)';
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 6]);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      // Pivot gear
      if (ms.pivot) {
        const gearColor = ms.kind.startsWith('r_')
          ? (PALETTE.rColor ?? '#ef5b5b')
          : ms.kind.startsWith('l_')
            ? (PALETTE.lColor ?? '#4da3ff')
            : (PALETTE.mechanism ?? '#f0f3f5');
        drawGear(ctx, ms.pivot.x, ms.pivot.y, 10, ms.gearAngle || 0, gearColor);
      }

      // Fan rotor
      if (ms.kind === MECH_KINDS.FAN_MOVE) {
        const fx = ms.badgeX ?? ms.pivot?.x ?? 0;
        const fy = (ms.badgeY ?? ms.pivot?.y ?? 0) + 28;
        drawFanRotor(ctx, fx, fy, ms.fanAngle || timeSec * 8, ms.blowLevel || 0, timeSec);
      }

      // Badge
      if (ms.badgeX != null && ms.badgeY != null) {
        drawControlBadge(ctx, ms.badgeX, ms.badgeY, ms.kind, ms.label, Boolean(ms.active));
      }
    }

    // Collectibles: bananas, coins, 1UPs (read live state arrays w/ .collected flag)
    const bananas = state.bananas || course.bananas || [];
    for (let i = 0; i < bananas.length; i++) {
      const bn = bananas[i];
      if (!bn || bn.collected) continue;
      drawBanana(ctx, bn.x, bn.y, timeSec, i * 0.7);
    }
    const coins = state.coins || course.coins || [];
    for (let i = 0; i < coins.length; i++) {
      const cn = coins[i];
      if (!cn || cn.collected) continue;
      drawCoin(ctx, cn.x, cn.y, timeSec, i * 1.1);
    }
    const oneUps = state.oneUps || course.oneUps || [];
    for (let i = 0; i < oneUps.length; i++) {
      const up = oneUps[i];
      if (!up || up.collected) continue;
      drawOneUp(ctx, up.x, up.y, timeSec);
    }

    // Checkpoints (read live state.checkpoints w/ .passed flag)
    const checkpoints = state.checkpoints || course.checkpoints || [];
    for (let i = 0; i < checkpoints.length; i++) {
      const cp = checkpoints[i];
      const passed = Boolean(cp.passed) || (cp.areaIndex != null ? cp.areaIndex <= state.areaIndex : i <= state.areaIndex);
      drawCheckpointFlag(ctx, cp, passed, timeSec);
    }

    // Goal & characters (boss follows live END_FALL platform)
    const endFallState = mechRenderStates.find((ms) => ms && ms.kind === MECH_KINDS.END_FALL) || null;
    drawGoalAndCharacters(ctx, course.goal, endFallState, state.phase === 'clear', timeSec);

    // Ghost playback cart
    if (state.ghost && state.phase === 'playing') {
      const gs = getGhostSampleAt(state.ghost, state.elapsedSec || 0);
      if (gs) drawGhostSample(ctx, gs);
    }

    // Player Cart
    drawCart(ctx, state.cart, {
      tilt: inputStatus?.tilt ?? 0,
      timeSec,
    });

    // Particles
    for (const p of particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating texts
    ctx.font = '900 13px sans-serif';
    ctx.textAlign = 'center';
    for (const f of floatingTexts) {
      ctx.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // Screen-space touch feedback rings
    if (!overview && state.phase === 'playing') {
      drawTouchFeedback(ctx, inputStatus, width, height);
    }

    // Overview label badge on canvas (unobstructed at bottom center since blow button hides in overview)
    if (overview) {
      ctx.fillStyle = 'rgba(16, 23, 19, 0.86)';
      ctx.fillRect(width * 0.5 - 84, height - 38, 168, 28);
      ctx.strokeStyle = PALETTE.fan ?? '#5ee0a8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(width * 0.5 - 84, height - 38, 168, 28);
      ctx.fillStyle = '#5ee0a8';
      ctx.font = '800 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('全体マップ表示中', width * 0.5, height - 24);
    }

    // Subtle hint if needed by external consumers
    if (opts.minimapCanvas) {
      renderMinimap(opts.minimapCanvas, state);
    }

    ctx.restore();
    return getActiveHint(state);
  }

  function toggleOverview() {
    overview = !overview;
    return overview;
  }

  function isOverview() {
    return overview;
  }

  function clearEffects() {
    particles = [];
    floatingTexts = [];
    shakeTime = 0;
    camReady = false;
  }

  resize();
  return { resize, render, toggleOverview, isOverview, pushEvents, clearEffects };
}
