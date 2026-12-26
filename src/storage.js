import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  STORAGE_KEYS,
} from './constants.js';

function createMemoryAdapter() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
  };
}

function resolveAdapter(customAdapter) {
  if (
    customAdapter &&
    typeof customAdapter.getItem === 'function' &&
    typeof customAdapter.setItem === 'function'
  ) {
    return customAdapter;
  }
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      const probeKey = '__crash_athletic_probe__';
      globalThis.localStorage.setItem(probeKey, '1');
      globalThis.localStorage.removeItem(probeKey);
      return globalThis.localStorage;
    }
  } catch {
    // Fall back to in-memory storage when localStorage is unavailable or blocked.
  }
  return createMemoryAdapter();
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createDefaultRecords() {
  return {
    version: SCHEMA_VERSION,
    bestScore: 0,
    bestTimeSec: null,
    bestClearScore: 0,
    clearCount: 0,
    playCount: 0,
    totalDeaths: 0,
    maxAreaIndex: 0,
    unlockedStamps: [],
    history: [],
  };
}

function sanitizeSettings(raw) {
  const merged = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === 'object' ? raw : {}) };
  const sensitivity = Number(merged.gyroSensitivity);
  return {
    gyroSensitivity: Number.isFinite(sensitivity) ? clamp(sensitivity, 0.3, 2.5) : DEFAULT_SETTINGS.gyroSensitivity,
    micEnabled: Boolean(merged.micEnabled),
    showGuides: Boolean(merged.showGuides),
    muted: Boolean(merged.muted),
  };
}

function sanitizeRecords(raw) {
  const base = createDefaultRecords();
  if (!raw || typeof raw !== 'object') return base;

  const bestScore = Number(raw.bestScore);
  const bestTimeSec = raw.bestTimeSec === null || raw.bestTimeSec === undefined ? null : Number(raw.bestTimeSec);
  const bestClearScore = Number(raw.bestClearScore);
  const clearCount = Number(raw.clearCount);
  const playCount = Number(raw.playCount);
  const totalDeaths = Number(raw.totalDeaths);
  const maxAreaIndex = Number(raw.maxAreaIndex);

  return {
    version: SCHEMA_VERSION,
    bestScore: Number.isFinite(bestScore) && bestScore >= 0 ? Math.floor(bestScore) : 0,
    bestTimeSec: Number.isFinite(bestTimeSec) && bestTimeSec > 0 ? bestTimeSec : null,
    bestClearScore: Number.isFinite(bestClearScore) && bestClearScore >= 0 ? Math.floor(bestClearScore) : 0,
    clearCount: Number.isFinite(clearCount) && clearCount >= 0 ? Math.floor(clearCount) : 0,
    playCount: Number.isFinite(playCount) && playCount >= 0 ? Math.floor(playCount) : 0,
    totalDeaths: Number.isFinite(totalDeaths) && totalDeaths >= 0 ? Math.floor(totalDeaths) : 0,
    maxAreaIndex: Number.isFinite(maxAreaIndex) && maxAreaIndex >= 0 ? Math.floor(maxAreaIndex) : 0,
    unlockedStamps: Array.isArray(raw.unlockedStamps)
      ? [...new Set(raw.unlockedStamps.filter((id) => typeof id === 'string'))]
      : [],
    history: Array.isArray(raw.history) ? raw.history.slice(0, 10) : [],
  };
}

function sanitizeGhost(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.samples)) return null;
  const samples = raw.samples
    .filter(
      (s) =>
        s &&
        Number.isFinite(s.t) &&
        Number.isFinite(s.x) &&
        Number.isFinite(s.y) &&
        Number.isFinite(s.angle),
    )
    .map((s) => ({
      t: Number(s.t),
      x: Number(s.x),
      y: Number(s.y),
      angle: Number(s.angle),
    }));
  if (samples.length === 0) return null;
  return {
    version: SCHEMA_VERSION,
    totalTimeSec: Number.isFinite(raw.totalTimeSec) ? Number(raw.totalTimeSec) : samples[samples.length - 1].t,
    samples,
  };
}

/**
 * Create a safe storage wrapper with automatic in-memory fallback.
 */
export function createStorage(customAdapter) {
  const adapter = resolveAdapter(customAdapter);

  function readJson(key) {
    try {
      const text = adapter.getItem(key);
      if (!text) return null;
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      adapter.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function removeKey(key) {
    try {
      if (typeof adapter.removeItem === 'function') {
        adapter.removeItem(key);
      } else {
        adapter.setItem(key, '');
      }
      return true;
    } catch {
      return false;
    }
  }

  function loadSettings() {
    return sanitizeSettings(readJson(STORAGE_KEYS.SETTINGS));
  }

  function saveSettings(partial) {
    const current = loadSettings();
    const next = sanitizeSettings({ ...current, ...(partial || {}) });
    writeJson(STORAGE_KEYS.SETTINGS, next);
    return next;
  }

  function loadRecords() {
    return sanitizeRecords(readJson(STORAGE_KEYS.RECORDS));
  }

  function recordRun(summary) {
    const current = loadRecords();
    const s = summary && typeof summary === 'object' ? summary : {};
    const score = Number.isFinite(s.score) ? Math.max(0, Math.floor(s.score)) : 0;
    const cleared = Boolean(s.cleared);
    const timeSec = Number.isFinite(s.timeSec) && s.timeSec >= 0 ? s.timeSec : null;
    const deaths = Number.isFinite(s.deaths) ? Math.max(0, Math.floor(s.deaths)) : 0;
    const areaIndex = Number.isFinite(s.areaIndex) ? Math.max(0, Math.floor(s.areaIndex)) : 0;
    const bananas = Number.isFinite(s.bananas) ? Math.max(0, Math.floor(s.bananas)) : 0;
    const coins = Number.isFinite(s.coins) ? Math.max(0, Math.floor(s.coins)) : 0;
    const stamps = Array.isArray(s.stamps) ? s.stamps.filter((id) => typeof id === 'string') : [];

    const next = {
      ...current,
      bestScore: Math.max(current.bestScore, score),
      bestClearScore: cleared ? Math.max(current.bestClearScore, score) : current.bestClearScore,
      bestTimeSec:
        cleared && timeSec !== null && timeSec > 0
          ? current.bestTimeSec === null
            ? timeSec
            : Math.min(current.bestTimeSec, timeSec)
          : current.bestTimeSec,
      clearCount: current.clearCount + (cleared ? 1 : 0),
      playCount: current.playCount + 1,
      totalDeaths: current.totalDeaths + deaths,
      maxAreaIndex: Math.max(current.maxAreaIndex, areaIndex),
      unlockedStamps: [...new Set([...current.unlockedStamps, ...stamps])],
      history: [
        {
          date: new Date().toISOString(),
          cleared,
          score,
          timeSec,
          deaths,
          areaIndex,
          bananas,
          coins,
        },
        ...current.history,
      ].slice(0, 10),
    };

    writeJson(STORAGE_KEYS.RECORDS, next);
    return next;
  }

  function loadGhost() {
    return sanitizeGhost(readJson(STORAGE_KEYS.GHOST));
  }

  function saveGhost(ghost) {
    const clean = sanitizeGhost(ghost);
    if (!clean) return false;
    return writeJson(STORAGE_KEYS.GHOST, clean);
  }

  function resetRecords() {
    removeKey(STORAGE_KEYS.RECORDS);
    removeKey(STORAGE_KEYS.GHOST);
    return createDefaultRecords();
  }

  return {
    loadSettings,
    saveSettings,
    loadRecords,
    recordRun,
    loadGhost,
    saveGhost,
    resetRecords,
  };
}
