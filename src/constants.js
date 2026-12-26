export const SCHEMA_VERSION = 1;
export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;

export const INITIAL_LIVES = 5;
export const TIME_LIMIT_SEC = 600;
export const EXTRA_LIFE_SCORE_STEP = 2000;

export const BANANA_POINTS = 100;
export const COIN_POINTS = 500;
export const AREA_BASE_BONUS = 200;
export const AREA_TIME_BONUS_MAX = 300;
export const COURSE_CLEAR_BONUS = 1000;

export const CART = Object.freeze({
  wheelRadius: 13,
  headRadius: 13,
  wheelHalfSpan: 22,
  headHeight: 34,
  sideRestLen: Math.hypot(22, 34),
  wheelMass: 1.0,
  headMass: 0.65,
  springK: 920,
  springDamp: 26,
  gravity: 680,
  maxTiltAngleDeg: 38,
  maxGravityShiftDeg: 24,
  driveAccel: 860,
  airTorque: 360,
  linearDrag: 0.35,
  crashImpactSpeed: 470,
  bumperRestitution: 0.56,
  railRestitution: 0.12,
  railFriction: 0.85,
  crashMinStrain: 0.42,
  crashMaxStrain: 1.72,
  spawnGraceSec: 0.65,
});

export const RAIL_TYPES = Object.freeze({
  NORMAL: 'normal',
  BLUE: 'blue',
  MUSIC: 'music',
  INVISIBLE: 'invisible',
  MECHANISM: 'mechanism',
});

export const MECH_KINDS = Object.freeze({
  R_ROTATE: 'r_rotate',
  L_ROTATE: 'l_rotate',
  R_MOVE: 'r_move',
  L_MOVE: 'l_move',
  R_CRANK: 'r_crank',
  L_CRANK: 'l_crank',
  R_SPIN: 'r_spin',
  L_SPIN: 'l_spin',
  R_TILT: 'r_tilt',
  FAN_MOVE: 'fan_move',
  AUTO_MOVE: 'auto_move',
  AUTO_ROTATE: 'auto_rotate',
  END_FALL: 'end_fall',
});

export const PALETTE = Object.freeze({
  chalkboard: '#1a231e',
  chalkboardDark: '#121915',
  grid: 'rgba(238, 242, 236, 0.08)',
  gridStrong: 'rgba(238, 242, 236, 0.14)',
  girder: '#d9483b',
  girderDark: '#9e2f26',
  girderHighlight: '#f07167',
  bumper: '#3a86e8',
  bumperLight: '#6ca6f2',
  music: '#f4c542',
  musicLight: '#ffe07d',
  mechanism: '#f0f3f5',
  mechanismMuted: '#9aa7b2',
  rColor: '#ef5b5b',
  lColor: '#4da3ff',
  fan: '#5ee0a8',
  fanDark: '#2d9c72',
  banana: '#ffd43b',
  coin: '#ffbe2e',
  chalk: '#eef2ec',
  chalkMuted: '#a8b5ab',
  danger: '#ff595e',
  shadow: 'rgba(0, 0, 0, 0.35)',
});

export const STORAGE_KEYS = Object.freeze({
  SETTINGS: 'crash-athletic:settings:v1',
  RECORDS: 'crash-athletic:records:v1',
  GHOST: 'crash-athletic:ghost:v1',
});

export const DEFAULT_SETTINGS = Object.freeze({
  gyroSensitivity: 1.0,
  micEnabled: true,
  showGuides: true,
  muted: false,
});

export const STAMPS = Object.freeze([
  Object.freeze({
    id: 'perfect_area2',
    name: 'Area 2 完全制覇',
    description: 'ノーミスで Area 2 を突破',
  }),
  Object.freeze({
    id: 'cutting_corners',
    name: '近道の達人',
    description: 'チェックポイントを飛ばしてショートカット',
  }),
  Object.freeze({
    id: 'skip_30_bananas',
    name: 'バナナ節約王',
    description: 'バナナを30本以上残してクリア',
  }),
  Object.freeze({
    id: 'perfect_run',
    name: 'パーフェクトラン',
    description: 'ノーミスで全10エリアをクリア',
  }),
]);
