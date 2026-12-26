/**
 * Crash Athletic — Input Controller
 * Pure ES Module, zero external dependencies.
 * Handles DeviceOrientation gyro (iOS 13+ synchronous permission),
 * dual-side multi-touch (L/R tap, circular twirl, right-side horizontal drag),
 * blow button + optional microphone noise/RMS detector,
 * keyboard fallback (debug), and synthetic debug input injection.
 */

const DEADZONE_DEG = 1.5;
const FULL_SCALE_DEG = 25.0;
const GYRO_SMOOTH_RATE = 14.0;
const STICK_X_SPAN_PX = 56.0;
const STICK_X_SMOOTH_RATE = 18.0;
const TWIRL_MIN_RADIUS_PX = 8.0;
const TWIRL_FOLLOW_RADIUS_PX = 42.0;
const TWIRL_MAX_STEP_RAD = 1.2;
const TWIRL_DECAY_RATE = 16.0;
const MIC_THRESHOLD = 0.08;
const MIC_GAIN = 2.8;
const MIC_ATTACK_RATE = 18.0;
const MIC_RELEASE_RATE = 7.5;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function wrapAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function getScreenAngle() {
  if (typeof window === 'undefined') return 0;
  try {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
      return window.screen.orientation.angle;
    }
    if (typeof window.orientation === 'number') {
      return window.orientation;
    }
  } catch {
    // Ignore orientation read errors in restricted environments.
  }
  return 0;
}

function isUiButtonTarget(target, gameElement, blowButton) {
  if (!target || typeof target.closest !== 'function') return false;
  if (blowButton && (target === blowButton || blowButton.contains(target))) {
    return true;
  }
  const uiEl = target.closest('button, input, label, select, textarea, a, dialog, #title-screen');
  if (!uiEl) return false;
  return uiEl !== gameElement;
}

function createNoopMicState(supported) {
  return {
    supported,
    permission: supported ? 'prompt' : 'unsupported',
    enabled: true,
    active: false,
    stream: null,
    audioCtx: null,
    analyser: null,
    timeBuf: null,
    freqBuf: null,
    rawLevel: 0,
    smoothedLevel: 0,
  };
}

/**
 * Create the game input controller.
 * @param {object} [options]
 * @param {HTMLElement|null} [options.element] - Main touch surface (usually canvas/stage).
 * @param {HTMLElement|null} [options.blowButton] - Dedicated holdable blow ("フー") button.
 * @param {() => ({ gyroSensitivity?: number, micEnabled?: boolean })} [options.getSettings]
 * @param {() => void} [options.onFirstGesture]
 */
export function createInputController({
  element = null,
  blowButton = null,
  getSettings = () => ({ gyroSensitivity: 1.0, micEnabled: true }),
  onFirstGesture = null,
} = {}) {
  const hasWindow = typeof window !== 'undefined';
  const hasDeviceOrientation = hasWindow && 'DeviceOrientationEvent' in window;
  const needsGyroPermission =
    hasDeviceOrientation &&
    typeof window.DeviceOrientationEvent.requestPermission === 'function';

  const hasMicApi =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') &&
    hasWindow &&
    Boolean(window.AudioContext || window.webkitAudioContext);

  let destroyed = false;
  let firstGestureFired = false;

  // Gyro state
  let gyroPermission = hasDeviceOrientation
    ? needsGyroPermission
      ? 'prompt'
      : 'granted'
    : 'unsupported';
  let gyroListening = false;
  let gyroActive = false;
  let hasGyroSample = false;
  let rawTiltDeg = 0;
  let calibratedDeg = 0;
  let smoothedTilt = 0;

  // Multi-touch state
  /** @type {Map<number, {
   *   id: number,
   *   side: 'left'|'right',
   *   originX: number,
   *   originY: number,
   *   centerX: number,
   *   centerY: number,
   *   x: number,
   *   y: number,
   *   lastAngle: number,
   *   hasAngle: boolean,
   *   twirlAngle: number,
   *   dragX: number
   * }>} */
  const touches = new Map();
  let pendingRStickDelta = 0;
  let pendingLStickDelta = 0;
  let smoothedRStickX = 0;
  let smoothRStickDelta = 0;
  let smoothLStickDelta = 0;

  // Blow state
  let blowPointerId = null;
  let btnBlow = 0;
  const mic = createNoopMicState(hasMicApi);

  // Keyboard debug fallback
  const keys = {
    left: false,
    right: false,
    lBtn: false,
    rBtn: false,
    blow: false,
  };

  // Synthetic debug input override (headless Chrome QA)
  let debugInput = null;

  // Track last computed button/blow snapshot for getStatus()
  let lastStatusRBtn = false;
  let lastStatusLBtn = false;
  let lastStatusBlow = 0;

  function fireFirstGesture() {
    if (firstGestureFired || destroyed) return;
    firstGestureFired = true;
    if (typeof onFirstGesture === 'function') {
      try {
        onFirstGesture();
      } catch {
        // Ignore callback errors so input never breaks.
      }
    }
  }

  function readSettings() {
    try {
      const s = getSettings();
      return s && typeof s === 'object' ? s : {};
    } catch {
      return {};
    }
  }

  function computeRawTiltFromEvent(ev) {
    const beta = typeof ev.beta === 'number' && Number.isFinite(ev.beta) ? ev.beta : null;
    const gamma = typeof ev.gamma === 'number' && Number.isFinite(ev.gamma) ? ev.gamma : null;
    if (beta === null && gamma === null) return null;

    const angle = ((getScreenAngle() % 360) + 360) % 360;
    if (angle === 90) {
      // Landscape-left: top edge is on the left. Tilting left lowers top edge (beta < 0).
      return beta !== null ? beta : gamma;
    }
    if (angle === 270) {
      // Landscape-right: top edge is on the right. Tilting right lowers top edge (beta < 0).
      return beta !== null ? -beta : -gamma;
    }
    if (angle === 180) {
      return gamma !== null ? -gamma : -beta;
    }
    return gamma !== null ? gamma : beta;
  }

  function onDeviceOrientation(ev) {
    if (destroyed) return;
    const deg = computeRawTiltFromEvent(ev);
    if (deg === null) return;
    rawTiltDeg = deg;
    if (!hasGyroSample) {
      hasGyroSample = true;
      calibratedDeg = deg;
    }
    gyroActive = true;
  }

  function attachGyroListener() {
    if (!hasDeviceOrientation || gyroListening || destroyed) return;
    try {
      window.addEventListener('deviceorientation', onDeviceOrientation, { passive: true });
      gyroListening = true;
    } catch {
      gyroListening = false;
    }
  }

  function detachGyroListener() {
    if (!hasDeviceOrientation || !gyroListening) return;
    try {
      window.removeEventListener('deviceorientation', onDeviceOrientation);
    } catch {
      // Ignore removal error.
    }
    gyroListening = false;
  }

  // Attach immediately on platforms that do not require explicit permission.
  if (hasDeviceOrientation && !needsGyroPermission) {
    attachGyroListener();
  }

  /**
   * Request iOS 13+ DeviceOrientation permission.
   * MUST invoke requestPermission() synchronously inside the user gesture handler.
   */
  function requestGyroPermission() {
    fireFirstGesture();
    if (!hasDeviceOrientation) {
      gyroPermission = 'unsupported';
      return Promise.resolve('unsupported');
    }
    if (!needsGyroPermission) {
      gyroPermission = 'granted';
      attachGyroListener();
      return Promise.resolve('granted');
    }
    try {
      // Call synchronously (no setTimeout / await before this line).
      const result = window.DeviceOrientationEvent.requestPermission();
      return Promise.resolve(result)
        .then((res) => {
          gyroPermission = res === 'granted' ? 'granted' : 'denied';
          if (gyroPermission === 'granted') {
            attachGyroListener();
          }
          return gyroPermission;
        })
        .catch(() => {
          gyroPermission = 'denied';
          return gyroPermission;
        });
    } catch {
      gyroPermission = 'denied';
      return Promise.resolve('denied');
    }
  }

  function calibrateGyro() {
    if (hasGyroSample) {
      calibratedDeg = rawTiltDeg;
    } else {
      calibratedDeg = 0;
    }
    smoothedTilt = 0;
    return calibratedDeg;
  }

  function sampleMic() {
    if (!mic.enabled || !mic.analyser || !mic.timeBuf || !mic.freqBuf) {
      mic.rawLevel = 0;
      return 0;
    }
    try {
      if (mic.audioCtx && mic.audioCtx.state === 'suspended') {
        mic.rawLevel = 0;
        return 0;
      }
      mic.analyser.getByteTimeDomainData(mic.timeBuf);
      let sumSq = 0;
      for (let i = 0; i < mic.timeBuf.length; i++) {
        const centered = (mic.timeBuf[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / mic.timeBuf.length);

      // Check broadband high-mid energy to distinguish blowing breath from hums/taps.
      mic.analyser.getByteFrequencyData(mic.freqBuf);
      const binCount = mic.freqBuf.length;
      const midStart = Math.floor(binCount * 0.12);
      const midEnd = Math.floor(binCount * 0.72);
      let midSum = 0;
      let totalSum = 0;
      for (let i = 0; i < binCount; i++) {
        const val = mic.freqBuf[i] / 255;
        totalSum += val;
        if (i >= midStart && i <= midEnd) midSum += val;
      }
      const avgTotal = totalSum / Math.max(1, binCount);
      const avgMid = midSum / Math.max(1, midEnd - midStart + 1);
      const broadbandBoost = avgTotal > 0.02 ? clamp(avgMid / Math.max(0.05, avgTotal), 0.7, 1.35) : 0.8;

      const combined = rms * broadbandBoost;
      const normalized = clamp((combined - MIC_THRESHOLD) * MIC_GAIN, 0, 1);
      mic.rawLevel = normalized;
      return normalized;
    } catch {
      mic.rawLevel = 0;
      return 0;
    }
  }

  function requestMicPermission() {
    fireFirstGesture();
    if (!mic.supported) {
      mic.permission = 'unsupported';
      mic.active = false;
      return Promise.resolve('unsupported');
    }
    if (mic.stream) {
      mic.permission = 'granted';
      mic.active = mic.enabled;
      if (mic.audioCtx && mic.audioCtx.state === 'suspended' && mic.enabled) {
        mic.audioCtx.resume().catch(() => {});
      }
      return Promise.resolve('granted');
    }
    return navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      })
      .then((stream) => {
        if (destroyed) {
          for (const track of stream.getTracks()) track.stop();
          return 'denied';
        }
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const audioCtx = new AudioCtx();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.5;
        source.connect(analyser);

        mic.stream = stream;
        mic.audioCtx = audioCtx;
        mic.analyser = analyser;
        mic.timeBuf = new Uint8Array(analyser.fftSize);
        mic.freqBuf = new Uint8Array(analyser.frequencyBinCount);
        mic.permission = 'granted';
        mic.active = Boolean(mic.enabled);
        if (audioCtx.state === 'suspended' && mic.enabled) {
          audioCtx.resume().catch(() => {});
        }
        return 'granted';
      })
      .catch(() => {
        mic.permission = 'denied';
        mic.active = false;
        return 'denied';
      });
  }

  function setMicEnabled(enabled) {
    mic.enabled = Boolean(enabled);
    if (!mic.enabled) {
      mic.active = false;
      mic.rawLevel = 0;
      mic.smoothedLevel = 0;
    } else if (mic.stream) {
      mic.active = true;
      if (mic.audioCtx && mic.audioCtx.state === 'suspended') {
        mic.audioCtx.resume().catch(() => {});
      }
    }
  }

  function getLocalPoint(ev) {
    if (!element || typeof element.getBoundingClientRect !== 'function') {
      return { x: ev.clientX || 0, y: ev.clientY || 0, width: 1, height: 1, left: 0, top: 0 };
    }
    const rect = element.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top,
      width: rect.width || 1,
      height: rect.height || 1,
      left: rect.left,
      top: rect.top,
    };
  }

  function onPointerDown(ev) {
    if (destroyed) return;
    fireFirstGesture();
    if (isUiButtonTarget(ev.target, element, blowButton)) {
      return;
    }
    if (ev.cancelable) ev.preventDefault();

    const pt = getLocalPoint(ev);
    const side = pt.x >= pt.width * 0.5 ? 'right' : 'left';
    const id = typeof ev.pointerId === 'number' ? ev.pointerId : 0;

    touches.set(id, {
      id,
      side,
      originX: pt.x,
      originY: pt.y,
      centerX: pt.x,
      centerY: pt.y,
      x: pt.x,
      y: pt.y,
      lastAngle: 0,
      hasAngle: false,
      twirlAngle: 0,
      dragX: 0,
    });

    if (element && typeof element.setPointerCapture === 'function') {
      try {
        element.setPointerCapture(id);
      } catch {
        // Ignore pointer capture errors on synthetic events.
      }
    }
  }

  function onPointerMove(ev) {
    if (destroyed) return;
    const id = typeof ev.pointerId === 'number' ? ev.pointerId : 0;
    const t = touches.get(id);
    if (!t) return;
    if (ev.cancelable) ev.preventDefault();

    const pt = getLocalPoint(ev);
    t.x = pt.x;
    t.y = pt.y;

    // Horizontal drag for Area 8 seesaws (right side)
    if (t.side === 'right') {
      t.dragX = clamp((pt.x - t.originX) / STICK_X_SPAN_PX, -1, 1);
    }

    // Dynamic centroid twirl tracking
    const dx = pt.x - t.centerX;
    const dy = pt.y - t.centerY;
    const dist = Math.hypot(dx, dy);

    if (dist > TWIRL_FOLLOW_RADIUS_PX) {
      const pull = (dist - TWIRL_FOLLOW_RADIUS_PX) / dist;
      t.centerX += dx * pull * 0.5;
      t.centerY += dy * pull * 0.5;
    }

    if (dist >= TWIRL_MIN_RADIUS_PX) {
      const angle = Math.atan2(pt.y - t.centerY, pt.x - t.centerX);
      if (t.hasAngle) {
        const delta = clamp(wrapAngle(angle - t.lastAngle), -TWIRL_MAX_STEP_RAD, TWIRL_MAX_STEP_RAD);
        t.twirlAngle += delta;
        if (t.side === 'right') {
          pendingRStickDelta += delta;
        } else {
          pendingLStickDelta += delta;
        }
      }
      t.lastAngle = angle;
      t.hasAngle = true;
    }
  }

  function onPointerUpOrCancel(ev) {
    const id = typeof ev.pointerId === 'number' ? ev.pointerId : 0;
    if (!touches.has(id)) return;
    touches.delete(id);
    if (element && typeof element.releasePointerCapture === 'function') {
      try {
        element.releasePointerCapture(id);
      } catch {
        // Ignore release errors.
      }
    }
  }

  function onTouchPrevent(ev) {
    if (destroyed) return;
    if (isUiButtonTarget(ev.target, element, blowButton)) return;
    if (ev.cancelable) ev.preventDefault();
  }

  function onContextMenu(ev) {
    if (ev.cancelable) ev.preventDefault();
  }

  // Blow button handlers
  function onBlowDown(ev) {
    if (destroyed) return;
    fireFirstGesture();
    if (ev.cancelable) ev.preventDefault();
    ev.stopPropagation?.();
    blowPointerId = typeof ev.pointerId === 'number' ? ev.pointerId : -1;
    btnBlow = 1;
    if (blowButton && typeof blowButton.setPointerCapture === 'function' && typeof ev.pointerId === 'number') {
      try {
        blowButton.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore.
      }
    }
  }

  function onBlowUp(ev) {
    const id = typeof ev.pointerId === 'number' ? ev.pointerId : -1;
    if (blowPointerId !== null && (blowPointerId === id || ev.type === 'pointercancel')) {
      blowPointerId = null;
      btnBlow = 0;
      if (blowButton && typeof blowButton.releasePointerCapture === 'function' && typeof ev.pointerId === 'number') {
        try {
          blowButton.releasePointerCapture(ev.pointerId);
        } catch {
          // Ignore.
        }
      }
    }
  }

  function onBlowTouchPrevent(ev) {
    if (ev.cancelable) ev.preventDefault();
  }

  // Keyboard fallback (light debug/testing helper)
  function isEditableTarget(target) {
    if (!target || !target.tagName) return false;
    const tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
  }

  function onKeyDown(ev) {
    if (destroyed || isEditableTarget(ev.target)) return;
    if (ev.code === 'ArrowLeft') {
      keys.left = true;
    } else if (ev.code === 'ArrowRight') {
      keys.right = true;
    } else if (ev.code === 'KeyQ') {
      keys.lBtn = true;
    } else if (ev.code === 'KeyE') {
      keys.rBtn = true;
    } else if (ev.code === 'Space') {
      keys.blow = true;
      if (ev.cancelable && !ev.target?.closest?.('button')) {
        ev.preventDefault();
      }
    }
  }

  function onKeyUp(ev) {
    if (ev.code === 'ArrowLeft') keys.left = false;
    else if (ev.code === 'ArrowRight') keys.right = false;
    else if (ev.code === 'KeyQ') keys.lBtn = false;
    else if (ev.code === 'KeyE') keys.rBtn = false;
    else if (ev.code === 'Space') keys.blow = false;
  }

  function onWindowBlur() {
    keys.left = false;
    keys.right = false;
    keys.lBtn = false;
    keys.rBtn = false;
    keys.blow = false;
    touches.clear();
    btnBlow = 0;
    blowPointerId = null;
  }

  // Attach DOM listeners safely
  if (element && typeof element.addEventListener === 'function') {
    element.addEventListener('pointerdown', onPointerDown, { passive: false });
    element.addEventListener('pointermove', onPointerMove, { passive: false });
    element.addEventListener('pointerup', onPointerUpOrCancel);
    element.addEventListener('pointercancel', onPointerUpOrCancel);
    element.addEventListener('lostpointercapture', onPointerUpOrCancel);
    element.addEventListener('touchstart', onTouchPrevent, { passive: false });
    element.addEventListener('touchmove', onTouchPrevent, { passive: false });
    element.addEventListener('contextmenu', onContextMenu);
  }

  if (blowButton && typeof blowButton.addEventListener === 'function') {
    blowButton.addEventListener('pointerdown', onBlowDown, { passive: false });
    blowButton.addEventListener('pointerup', onBlowUp);
    blowButton.addEventListener('pointercancel', onBlowUp);
    blowButton.addEventListener('lostpointercapture', onBlowUp);
    blowButton.addEventListener('touchstart', onBlowTouchPrevent, { passive: false });
    blowButton.addEventListener('contextmenu', onContextMenu);
  }

  if (hasWindow && typeof window.addEventListener === 'function') {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('gesturestart', onContextMenu, { passive: false });
  }

  function poll(dt = 1 / 60) {
    const safeDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? clamp(dt, 0.001, 0.1) : 1 / 60;
    const settings = readSettings();
    const sensitivity =
      typeof settings.gyroSensitivity === 'number' && Number.isFinite(settings.gyroSensitivity)
        ? clamp(settings.gyroSensitivity, 0.25, 3.0)
        : 1.0;

    if (typeof settings.micEnabled === 'boolean' && settings.micEnabled !== mic.enabled) {
      setMicEnabled(settings.micEnabled);
    }

    // 1. Tilt (gyro + optional keyboard fallback)
    let targetTilt = 0;
    if (gyroActive && hasGyroSample) {
      const relativeDeg = rawTiltDeg - calibratedDeg;
      const absDeg = Math.abs(relativeDeg);
      if (absDeg > DEADZONE_DEG) {
        const effectiveDeg = Math.sign(relativeDeg) * (absDeg - DEADZONE_DEG);
        targetTilt = clamp((effectiveDeg / (FULL_SCALE_DEG - DEADZONE_DEG)) * sensitivity, -1, 1);
      }
    }
    const keyTilt = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (keyTilt !== 0) {
      targetTilt = keyTilt;
    }

    const tiltAlpha = 1 - Math.exp(-GYRO_SMOOTH_RATE * safeDt);
    smoothedTilt += (targetTilt - smoothedTilt) * tiltAlpha;
    if (Math.abs(smoothedTilt) < 0.002 && targetTilt === 0) smoothedTilt = 0;

    // 2. Multi-touch buttons, horizontal drag, and twirl deltas
    let rBtn = keys.rBtn;
    let lBtn = keys.lBtn;
    let targetRStickX = 0;
    let hasRightTouch = false;

    for (const t of touches.values()) {
      if (t.side === 'right') {
        rBtn = true;
        if (!hasRightTouch) {
          targetRStickX = t.dragX;
          hasRightTouch = true;
        }
      } else {
        lBtn = true;
      }
    }

    const stickXAlpha = 1 - Math.exp(-STICK_X_SMOOTH_RATE * safeDt);
    smoothedRStickX += (targetRStickX - smoothedRStickX) * stickXAlpha;
    if (!hasRightTouch && Math.abs(smoothedRStickX) < 0.005) smoothedRStickX = 0;

    // Smooth twirl deltas while preserving accumulated signed angle
    const twirlAlpha = 1 - Math.exp(-TWIRL_DECAY_RATE * safeDt);
    const consumedR = pendingRStickDelta * Math.min(1, twirlAlpha * 1.4);
    const consumedL = pendingLStickDelta * Math.min(1, twirlAlpha * 1.4);
    pendingRStickDelta -= consumedR;
    pendingLStickDelta -= consumedL;
    if (Math.abs(pendingRStickDelta) < 0.0005) pendingRStickDelta = 0;
    if (Math.abs(pendingLStickDelta) < 0.0005) pendingLStickDelta = 0;

    smoothRStickDelta = consumedR;
    smoothLStickDelta = consumedL;

    // 3. Blow (button + keyboard + mic)
    const rawMic = sampleMic();
    const micRate = rawMic > mic.smoothedLevel ? MIC_ATTACK_RATE : MIC_RELEASE_RATE;
    mic.smoothedLevel += (rawMic - mic.smoothedLevel) * (1 - Math.exp(-micRate * safeDt));
    if (mic.smoothedLevel < 0.005 && rawMic === 0) mic.smoothedLevel = 0;

    const micBlow = mic.enabled && mic.active ? mic.smoothedLevel : 0;
    const keyBlow = keys.blow ? 1 : 0;
    let blow = Math.max(btnBlow, keyBlow, micBlow);

    let snapshot = {
      tilt: clamp(smoothedTilt, -1, 1),
      rawTiltDeg,
      rBtn,
      lBtn,
      rStickDelta: smoothRStickDelta,
      lStickDelta: smoothLStickDelta,
      rStickX: clamp(smoothedRStickX, -1, 1),
      blow: clamp(blow, 0, 1),
      micLevel: clamp(mic.smoothedLevel, 0, 1),
    };

    // 4. Synthetic debug overrides (if injected)
    if (debugInput && typeof debugInput === 'object') {
      snapshot = {
        ...snapshot,
        ...debugInput,
      };
      snapshot.tilt = clamp(Number(snapshot.tilt) || 0, -1, 1);
      snapshot.rStickX = clamp(Number(snapshot.rStickX) || 0, -1, 1);
      snapshot.blow = clamp(Number(snapshot.blow) || 0, 0, 1);
      snapshot.micLevel = clamp(Number(snapshot.micLevel) || 0, 0, 1);
      snapshot.rBtn = Boolean(snapshot.rBtn);
      snapshot.lBtn = Boolean(snapshot.lBtn);
      snapshot.rStickDelta = Number(snapshot.rStickDelta) || 0;
      snapshot.lStickDelta = Number(snapshot.lStickDelta) || 0;
      snapshot.rawTiltDeg = Number(snapshot.rawTiltDeg) || 0;
    }

    lastStatusRBtn = snapshot.rBtn;
    lastStatusLBtn = snapshot.lBtn;
    lastStatusBlow = snapshot.blow;

    return snapshot;
  }

  function setDebugInput(partial) {
    if (partial === null || partial === undefined) {
      debugInput = null;
      return;
    }
    if (typeof partial === 'object') {
      debugInput = { ...partial };
    }
  }

  function getStatus() {
    const activeTouches = [];
    for (const t of touches.values()) {
      activeTouches.push({
        id: t.id,
        side: t.side,
        x: t.x,
        y: t.y,
        twirlAngle: t.twirlAngle,
        dragX: t.dragX,
      });
    }
    return {
      gyroSupported: hasDeviceOrientation,
      gyroPermission,
      gyroActive,
      calibratedDeg,
      micSupported: mic.supported,
      micPermission: mic.permission,
      micActive: mic.active,
      micLevel: clamp(mic.smoothedLevel, 0, 1),
      blowActive: lastStatusBlow > 0.08,
      rBtn: lastStatusRBtn,
      lBtn: lastStatusLBtn,
      rStickX: clamp(smoothedRStickX, -1, 1),
      activeTouches,
    };
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    detachGyroListener();

    if (element && typeof element.removeEventListener === 'function') {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUpOrCancel);
      element.removeEventListener('pointercancel', onPointerUpOrCancel);
      element.removeEventListener('lostpointercapture', onPointerUpOrCancel);
      element.removeEventListener('touchstart', onTouchPrevent);
      element.removeEventListener('touchmove', onTouchPrevent);
      element.removeEventListener('contextmenu', onContextMenu);
    }

    if (blowButton && typeof blowButton.removeEventListener === 'function') {
      blowButton.removeEventListener('pointerdown', onBlowDown);
      blowButton.removeEventListener('pointerup', onBlowUp);
      blowButton.removeEventListener('pointercancel', onBlowUp);
      blowButton.removeEventListener('lostpointercapture', onBlowUp);
      blowButton.removeEventListener('touchstart', onBlowTouchPrevent);
      blowButton.removeEventListener('contextmenu', onContextMenu);
    }

    if (hasWindow && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('gesturestart', onContextMenu);
    }

    if (mic.stream) {
      try {
        for (const track of mic.stream.getTracks()) track.stop();
      } catch {
        // Ignore track stop errors.
      }
      mic.stream = null;
    }
    if (mic.audioCtx) {
      try {
        mic.audioCtx.close().catch(() => {});
      } catch {
        // Ignore close errors.
      }
      mic.audioCtx = null;
    }
    mic.analyser = null;
    mic.active = false;
    touches.clear();
  }

  return {
    requestGyroPermission,
    calibrateGyro,
    requestMicPermission,
    setMicEnabled,
    poll,
    getStatus,
    setDebugInput,
    destroy,
  };
}
