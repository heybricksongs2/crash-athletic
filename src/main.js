import { DEFAULT_SETTINGS, MAX_FRAME_DT, STAMPS, TIME_LIMIT_SEC } from './constants.js';
import { COURSE_1 } from './course1.js';
import { createAudioEngine } from './audio.js';
import {
  createInitialState,
  getActiveHint,
  retryCheckpoint,
  startRun,
  stepGame,
  togglePause,
} from './engine.js';
import { createInputController } from './input.js';
import { getCartCenter } from './physics.js';
import { createRenderer } from './renderer.js';
import { createStorage } from './storage.js';

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function $(id) {
  return document.getElementById(id);
}

const elApp = $('app');
const canvas = $('game-canvas');
const minimapCanvas = $('minimap-canvas');
const btnMinimap = $('btn-minimap');
const minimapBadge = $('minimap-badge');

const btnStart = $('btn-start');
const btnOpenSettings = $('btn-open-settings');
const btnOpenStamps = $('btn-open-stamps');
const titleBestScore = $('title-best-score');
const titleBestTime = $('title-best-time');

const hudArea = $('hud-area');
const hudTime = $('hud-time');
const hudLives = $('hud-lives');
const hudScore = $('hud-score');
const hudBananas = $('hud-bananas');
const btnRetryCp = $('btn-retry-cp');
const btnCalibrate = $('btn-calibrate');
const btnPause = $('btn-pause');
const btnBlow = $('btn-blow');
const micRing = $('mic-ring');
const badgeL = $('badge-l');
const badgeR = $('badge-r');
const hintPill = $('hint-pill');
const hintControl = $('hint-control');
const hintText = $('hint-text');
const hudToast = $('hud-toast');

const dialogPause = $('dialog-pause');
const pauseArea = $('pause-area');
const pauseScore = $('pause-score');
const pauseGuides = $('pause-guides');
const pauseMic = $('pause-mic');
const pauseMuted = $('pause-muted');
const btnPauseResume = $('btn-pause-resume');
const btnPauseRetryCp = $('btn-pause-retry-cp');
const btnPauseCalibrate = $('btn-pause-calibrate');
const btnPauseRestart = $('btn-pause-restart');
const btnPauseTitle = $('btn-pause-title');

const dialogSettings = $('dialog-settings');
const settingGyroSens = $('setting-gyro-sens');
const settingGyroSensVal = $('setting-gyro-sens-val');
const settingMic = $('setting-mic');
const settingGuides = $('setting-guides');
const settingMuted = $('setting-muted');
const settingsSensorStatus = $('settings-sensor-status');
const btnSettingsCalibrate = $('btn-settings-calibrate');
const btnSettingsGyroPerm = $('btn-settings-gyro-perm');
const btnSettingsMicPerm = $('btn-settings-mic-perm');
const btnSettingsClose = $('btn-settings-close');

const dialogStamps = $('dialog-stamps');
const stampsGrid = $('stamps-grid');
const btnStampsClose = $('btn-stamps-close');

const dialogClear = $('dialog-clear');
const clearScore = $('clear-score');
const clearTime = $('clear-time');
const clearDeaths = $('clear-deaths');
const clearBananas = $('clear-bananas');
const clearCoins = $('clear-coins');
const clearStamps = $('clear-stamps');
const btnClearAgain = $('btn-clear-again');
const btnClearTitle = $('btn-clear-title');

const dialogGameover = $('dialog-gameover');
const gameoverArea = $('gameover-area');
const gameoverScore = $('gameover-score');
const gameoverBananas = $('gameover-bananas');
const btnGameoverRestart = $('btn-gameover-restart');
const btnGameoverTitle = $('btn-gameover-title');

const storage = createStorage();
let settings = { ...DEFAULT_SETTINGS, ...(storage.loadSettings() || {}) };
let records = storage.loadRecords() || { bestScore: 0, bestTimeSec: null, unlockedStamps: [] };
let savedGhost = storage.loadGhost();

const audio = createAudioEngine();
audio.setMuted(Boolean(settings.muted));

const renderer = createRenderer({ canvas });

const input = createInputController({
  element: elApp,
  blowButton: btnBlow,
  getSettings: () => settings,
  onFirstGesture: () => audio.unlock(),
});

let state = createInitialState(COURSE_1, {
  ghost: savedGhost,
  bestScore: records.bestScore ?? 0,
  bestTimeSec: records.bestTimeSec ?? null,
});

const HINT_CONTROL_LABELS = Object.freeze({
  tilt: '傾',
  fan: '風',
  r_btn: 'R',
  l_btn: 'L',
  r_crank: 'R↻',
  l_crank: 'L↻',
  r_tilt: 'R⇄',
});

let lastFrameMs = performance.now();
let toastTimer = null;
let lastPhase = state.phase;
let resultShown = false;

function showToast(msg, durationMs = 1400) {
  if (!hudToast) return;
  hudToast.textContent = msg;
  hudToast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    hudToast.hidden = true;
    toastTimer = null;
  }, durationMs);
}

function closeAllDialogs() {
  for (const d of [dialogPause, dialogSettings, dialogStamps, dialogClear, dialogGameover]) {
    if (d && d.open) d.close();
  }
}

function openDialog(d) {
  if (d && !d.open) {
    d.showModal();
  }
}

function syncSettingsUI() {
  if (settingGyroSens) settingGyroSens.value = String(settings.gyroSensitivity);
  if (settingGyroSensVal) settingGyroSensVal.textContent = `${Number(settings.gyroSensitivity).toFixed(1)}×`;
  if (settingMic) settingMic.checked = Boolean(settings.micEnabled);
  if (settingGuides) settingGuides.checked = Boolean(settings.showGuides);
  if (settingMuted) settingMuted.checked = Boolean(settings.muted);
  if (pauseGuides) pauseGuides.checked = Boolean(settings.showGuides);
  if (pauseMic) pauseMic.checked = Boolean(settings.micEnabled);
  if (pauseMuted) pauseMuted.checked = Boolean(settings.muted);
}

function updateRecordsUI() {
  if (titleBestScore) titleBestScore.textContent = String(records.bestScore ?? 0);
  if (titleBestTime) {
    titleBestTime.textContent = records.bestTimeSec != null ? formatTime(records.bestTimeSec) : '--:--';
  }
}

function renderStampsGrid() {
  if (!stampsGrid) return;
  const unlocked = new Set(records.unlockedStamps || []);
  stampsGrid.innerHTML = '';
  for (const st of STAMPS) {
    const card = document.createElement('div');
    const isUnlocked = unlocked.has(st.id);
    card.className = `stamp-card${isUnlocked ? ' unlocked' : ''}`;
    const title = document.createElement('div');
    title.className = 'stamp-title';
    title.textContent = `${isUnlocked ? '★ ' : '☆ '}${st.name}`;
    const desc = document.createElement('div');
    desc.className = 'stamp-desc';
    desc.textContent = st.description;
    card.append(title, desc);
    stampsGrid.appendChild(card);
  }
}

function updateSensorStatusText() {
  if (!settingsSensorStatus) return;
  const st = input.getStatus();
  const gyroLabel = !st.gyroSupported
    ? '非対応'
    : st.gyroActive
      ? '動作中'
      : st.gyroPermission === 'granted'
        ? '許可済'
        : st.gyroPermission === 'denied'
          ? '拒否'
          : '未取得';
  const micLabel = !st.micSupported
    ? '非対応'
    : st.micActive
      ? '動作中'
      : st.micPermission === 'granted'
        ? '許可済'
        : st.micPermission === 'denied'
          ? '拒否'
          : '未取得';
  settingsSensorStatus.textContent = `ジャイロ: ${gyroLabel} / マイク: ${micLabel}`;
}

function persistSettings(patch) {
  settings = { ...settings, ...patch };
  storage.saveSettings(settings);
  audio.setMuted(Boolean(settings.muted));
  if (Object.prototype.hasOwnProperty.call(patch, 'micEnabled')) {
    input.setMicEnabled(Boolean(settings.micEnabled));
  }
  syncSettingsUI();
}

function handleEvents(events) {
  if (!Array.isArray(events) || events.length === 0) return;
  renderer.pushEvents(events, state);

  for (const ev of events) {
    if (!ev) continue;
    switch (ev.type) {
      case 'banana':
        audio.playSfx('banana');
        break;
      case 'coin':
        audio.playSfx('coin');
        showToast('コイン +500!');
        break;
      case 'one_up':
        audio.playSfx('one_up');
        showToast('1UP! 残機+1');
        break;
      case 'checkpoint':
        audio.playSfx('checkpoint');
        showToast(`AREA ${(ev.areaIndex ?? state.areaIndex) + 1} 到達!`);
        break;
      case 'shortcut':
        audio.playSfx('shortcut');
        showToast('ショートカット発見!');
        break;
      case 'crash':
        audio.playSfx('crash');
        break;
      case 'respawn':
        audio.playSfx('respawn');
        break;
      case 'music_note':
        audio.playSfx('music_note', { note: ev.note ?? 0 });
        break;
      case 'mech_sound':
        audio.playSfx(ev.sound || 'mech_sound', { kind: ev.kind, intensity: ev.intensity });
        break;
      case 'impact':
        audio.playSfx('impact', { intensity: ev.intensity ?? 0.5 });
        break;
      case 'bumper':
        audio.playSfx('bumper');
        break;
      case 'launch':
        audio.playSfx('launch');
        break;
      case 'clear':
        audio.playSfx('clear');
        audio.stopBgm();
        break;
      case 'gameover':
        audio.playSfx('gameover');
        audio.stopBgm();
        break;
      default:
        break;
    }
  }
}

function startNewRun() {
  closeAllDialogs();
  resultShown = false;
  records = storage.loadRecords() || records;
  savedGhost = storage.loadGhost();
  state = createInitialState(COURSE_1, {
    ghost: savedGhost,
    bestScore: records.bestScore ?? 0,
    bestTimeSec: records.bestTimeSec ?? null,
  });
  startRun(state);
  renderer.clearEffects();
  if (renderer.isOverview()) {
    renderer.toggleOverview();
    if (btnMinimap) btnMinimap.setAttribute('aria-pressed', 'false');
    if (minimapBadge) minimapBadge.textContent = 'MAP';
  }
  delete elApp.dataset.overview;
  elApp.dataset.screen = 'playing';
  audio.startBgm();
  lastPhase = state.phase;
}

function goToTitle() {
  closeAllDialogs();
  audio.stopBgm();
  resultShown = false;
  state = createInitialState(COURSE_1, {
    ghost: savedGhost,
    bestScore: records.bestScore ?? 0,
    bestTimeSec: records.bestTimeSec ?? null,
  });
  renderer.clearEffects();
  delete elApp.dataset.overview;
  elApp.dataset.screen = 'title';
  updateRecordsUI();
  lastPhase = state.phase;
}

function showClearDialog() {
  if (resultShown) return;
  resultShown = true;

  const unlockedList = Array.isArray(state.unlockedStamps)
    ? state.unlockedStamps
    : state.unlockedStamps instanceof Set
      ? Array.from(state.unlockedStamps)
      : [];

  const summary = {
    cleared: true,
    score: state.score ?? 0,
    timeSec: state.elapsedSec ?? 0,
    deaths: state.deaths ?? 0,
    areaIndex: state.areaReached ?? state.areaIndex ?? 0,
    bananas: state.bananasCollected ?? 0,
    coins: state.coinsCollected ?? 0,
    stamps: unlockedList,
  };
  records = storage.recordRun(summary) || records;
  if (state.ghostRecord && Array.isArray(state.ghostRecord.samples) && state.ghostRecord.samples.length > 0) {
    storage.saveGhost(state.ghostRecord);
    savedGhost = state.ghostRecord;
  }
  updateRecordsUI();

  if (clearScore) clearScore.textContent = String(summary.score);
  if (clearTime) clearTime.textContent = formatTime(summary.timeSec);
  if (clearDeaths) clearDeaths.textContent = String(summary.deaths);
  if (clearBananas) clearBananas.textContent = String(summary.bananas);
  if (clearCoins) clearCoins.textContent = String(summary.coins);
  if (clearStamps) {
    clearStamps.innerHTML = '';
    for (const id of unlockedList) {
      const def = STAMPS.find((s) => s.id === id);
      const badge = document.createElement('span');
      badge.className = 'stamp-badge';
      badge.textContent = `★ ${def ? def.name : id}`;
      clearStamps.appendChild(badge);
    }
  }
  elApp.dataset.screen = 'clear';
  openDialog(dialogClear);
}

function showGameOverDialog() {
  if (resultShown) return;
  resultShown = true;
  records = storage.recordRun({
    cleared: false,
    score: state.score ?? 0,
    timeSec: state.elapsedSec ?? 0,
    deaths: state.deaths ?? 0,
    areaIndex: state.areaReached ?? state.areaIndex ?? 0,
    bananas: state.bananasCollected ?? 0,
    coins: state.coinsCollected ?? 0,
    stamps: [],
  }) || records;
  updateRecordsUI();

  if (gameoverArea) gameoverArea.textContent = `${(state.areaIndex ?? 0) + 1}/10`;
  if (gameoverScore) gameoverScore.textContent = String(state.score ?? 0);
  if (gameoverBananas) gameoverBananas.textContent = String(state.bananasCollected ?? 0);
  elApp.dataset.screen = 'gameover';
  openDialog(dialogGameover);
}

function updateHud(inputStatus) {
  const areaNum = Math.min(10, (state.areaIndex ?? 0) + 1);
  if (hudArea) hudArea.textContent = `AREA ${areaNum}/10`;
  if (hudTime) {
    const rem = state.timeRemainingSec ?? (TIME_LIMIT_SEC - (state.elapsedSec ?? 0));
    hudTime.textContent = formatTime(rem);
  }
  if (hudLives) hudLives.textContent = `♥ ×${state.lives ?? 0}`;
  if (hudScore) hudScore.textContent = String(state.score ?? 0);
  if (hudBananas) hudBananas.textContent = `🍌 ${state.bananasCollected ?? 0}`;

  if (badgeL) badgeL.classList.toggle('active', Boolean(inputStatus.lBtn));
  if (badgeR) badgeR.classList.toggle('active', Boolean(inputStatus.rBtn));
  if (btnBlow) btnBlow.classList.toggle('active', Boolean(inputStatus.blowActive));

  if (micRing) {
    const lvl = inputStatus.micLevel || 0;
    micRing.style.opacity = lvl > 0.04 ? String(Math.min(1, lvl * 1.4)) : '0';
    micRing.style.transform = `scale(${1 + lvl * 0.25})`;
  }

  if (hintPill) {
    if (settings.showGuides && state.phase === 'playing') {
      const hint = getActiveHint(state);
      if (hint && hint.text) {
        if (hintControl) hintControl.textContent = HINT_CONTROL_LABELS[hint.control] || hint.control || '!';
        if (hintText) hintText.textContent = hint.text;
        hintPill.hidden = false;
      } else {
        hintPill.hidden = true;
      }
    } else {
      hintPill.hidden = true;
    }
  }
}

function frame(nowMs) {
  const rawDt = Math.min(MAX_FRAME_DT, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  const inputSnap = input.poll(rawDt);
  const inputStatus = input.getStatus();

  if (state.phase === 'playing' || state.phase === 'crashed' || state.phase === 'clear') {
    // Call stepGame once per frame so per-frame deltas (rStickDelta/lStickDelta) are not multiplied
    const res = stepGame(state, inputSnap, rawDt);
    if (res?.state) state = res.state;
    if (res?.events?.length) handleEvents(res.events);

    if (state.phase === 'playing') {
      const c = getCartCenter(state.cart);
      const speedRatio = Math.min(1, Math.hypot(c.vx || 0, c.vy || 0) / 380);
      audio.setRollSound(speedRatio, Boolean(state.cart?.grounded));
      audio.setFanSound(inputSnap.blow || 0);
    } else {
      audio.setRollSound(0, false);
      audio.setFanSound(0);
    }
  } else {
    audio.setRollSound(0, false);
    audio.setFanSound(0);
  }

  if (state.phase === 'clear' && !resultShown && (state.goalTimerSec ?? 0) >= 1.1) {
    showClearDialog();
  }

  if (state.phase !== lastPhase) {
    if (state.phase === 'gameover') showGameOverDialog();
    else if (state.phase === 'playing' || state.phase === 'crashed' || state.phase === 'clear') {
      elApp.dataset.screen = state.phase;
    }
    lastPhase = state.phase;
  }

  renderer.render(state, { ...inputStatus, tilt: inputSnap.tilt }, { dt: rawDt, now: nowMs, minimapCanvas });
  if (state.phase === 'playing' || state.phase === 'crashed' || state.phase === 'paused') {
    updateHud(inputStatus);
  }
  if (dialogSettings?.open) {
    updateSensorStatusText();
  }

  requestAnimationFrame(frame);
}

// Event Wiring
btnStart?.addEventListener('click', () => {
  audio.unlock();
  audio.playSfx('click');
  // MUST be called synchronously inside user gesture handler for iOS 13+
  input.requestGyroPermission();
  if (settings.micEnabled) {
    input.requestMicPermission();
  }
  startNewRun();
});

btnOpenSettings?.addEventListener('click', () => {
  audio.unlock();
  audio.playSfx('click');
  syncSettingsUI();
  updateSensorStatusText();
  openDialog(dialogSettings);
});

btnOpenStamps?.addEventListener('click', () => {
  audio.unlock();
  audio.playSfx('click');
  renderStampsGrid();
  openDialog(dialogStamps);
});

btnMinimap?.addEventListener('click', () => {
  audio.unlock();
  audio.playSfx('click');
  const active = renderer.toggleOverview();
  btnMinimap.setAttribute('aria-pressed', String(active));
  elApp.dataset.overview = active ? 'true' : 'false';
  if (minimapBadge) minimapBadge.textContent = active ? '戻す' : 'MAP';
});

btnRetryCp?.addEventListener('click', () => {
  audio.unlock();
  audio.playSfx('click');
  retryCheckpoint(state);
  renderer.clearEffects();
  showToast('チェックポイントからやり直し');
});

btnCalibrate?.addEventListener('click', () => {
  audio.unlock();
  audio.playSfx('click');
  input.calibrateGyro();
  showToast('水平を調整しました');
});

btnPause?.addEventListener('click', () => {
  audio.unlock();
  audio.playSfx('click');
  if (state.phase === 'playing' || state.phase === 'crashed') {
    togglePause(state, true);
    audio.pauseBgm();
    elApp.dataset.screen = 'paused';
    if (pauseArea) pauseArea.textContent = `${Math.min(10, (state.areaIndex ?? 0) + 1)}/10`;
    if (pauseScore) pauseScore.textContent = String(state.score ?? 0);
    syncSettingsUI();
    openDialog(dialogPause);
  }
});

btnPauseResume?.addEventListener('click', () => {
  audio.playSfx('click');
  closeAllDialogs();
  togglePause(state, false);
  audio.resumeBgm();
  elApp.dataset.screen = state.phase;
});

dialogPause?.addEventListener('cancel', () => {
  togglePause(state, false);
  audio.resumeBgm();
  elApp.dataset.screen = state.phase;
});

btnPauseRetryCp?.addEventListener('click', () => {
  audio.playSfx('click');
  closeAllDialogs();
  togglePause(state, false);
  retryCheckpoint(state);
  renderer.clearEffects();
  audio.resumeBgm();
  elApp.dataset.screen = state.phase;
});

btnPauseCalibrate?.addEventListener('click', () => {
  audio.playSfx('click');
  input.calibrateGyro();
  showToast('水平を調整しました');
});

btnPauseRestart?.addEventListener('click', () => {
  audio.playSfx('click');
  startNewRun();
});

btnPauseTitle?.addEventListener('click', () => {
  audio.playSfx('click');
  goToTitle();
});

pauseGuides?.addEventListener('change', () => persistSettings({ showGuides: pauseGuides.checked }));
pauseMic?.addEventListener('change', () => persistSettings({ micEnabled: pauseMic.checked }));
pauseMuted?.addEventListener('change', () => persistSettings({ muted: pauseMuted.checked }));

settingGyroSens?.addEventListener('input', () => {
  const v = Number(settingGyroSens.value);
  persistSettings({ gyroSensitivity: v });
});
settingMic?.addEventListener('change', () => persistSettings({ micEnabled: settingMic.checked }));
settingGuides?.addEventListener('change', () => persistSettings({ showGuides: settingGuides.checked }));
settingMuted?.addEventListener('change', () => persistSettings({ muted: settingMuted.checked }));

btnSettingsCalibrate?.addEventListener('click', () => {
  audio.playSfx('click');
  input.calibrateGyro();
  showToast('水平を調整しました');
});
btnSettingsGyroPerm?.addEventListener('click', () => {
  audio.unlock();
  input.requestGyroPermission();
  updateSensorStatusText();
});
btnSettingsMicPerm?.addEventListener('click', () => {
  audio.unlock();
  input.requestMicPermission();
  updateSensorStatusText();
});
btnSettingsClose?.addEventListener('click', () => {
  audio.playSfx('click');
  dialogSettings?.close();
});

btnStampsClose?.addEventListener('click', () => {
  audio.playSfx('click');
  dialogStamps?.close();
});

btnClearAgain?.addEventListener('click', () => {
  audio.playSfx('click');
  startNewRun();
});
btnClearTitle?.addEventListener('click', () => {
  audio.playSfx('click');
  goToTitle();
});

btnGameoverRestart?.addEventListener('click', () => {
  audio.playSfx('click');
  startNewRun();
});
btnGameoverTitle?.addEventListener('click', () => {
  audio.playSfx('click');
  goToTitle();
});

// Auto-pause when tab is hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    audio.pauseBgm();
    if (state.phase === 'playing') {
      togglePause(state, true);
      elApp.dataset.screen = 'paused';
      if (pauseArea) pauseArea.textContent = `${Math.min(10, (state.areaIndex ?? 0) + 1)}/10`;
      if (pauseScore) pauseScore.textContent = String(state.score ?? 0);
      syncSettingsUI();
      openDialog(dialogPause);
    }
  }
});

// Resize handling
const handleResize = () => renderer.resize();
window.addEventListener('resize', handleResize);
if (typeof ResizeObserver !== 'undefined') {
  const ro = new ResizeObserver(handleResize);
  ro.observe(elApp);
}

// Initial UI sync & start loop
syncSettingsUI();
updateRecordsUI();
renderer.resize();
requestAnimationFrame(frame);
