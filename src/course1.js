import { MECH_KINDS, RAIL_TYPES } from './constants.js';

function rail(x1, y1, x2, y2, type = RAIL_TYPES.NORMAL, extra = undefined) {
  return extra ? { x1, y1, x2, y2, type, ...extra } : { x1, y1, x2, y2, type };
}

function bananaLine(x1, y1, x2, y2, count, area) {
  const items = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    items.push({
      id: `b_${area}_${Math.round(x1)}_${i}`,
      x: Math.round(x1 + (x2 - x1) * t),
      y: Math.round(y1 + (y2 - y1) * t),
      area,
    });
  }
  return items;
}

/**
 * Authentic Donkey Kong's Crash Course (Course 1 — Front side / 表面)
 * 4-tier serpentine chalkboard layout with generous vertical clearances:
 *   Tier 1 (y=290..660):   Area 1 -> Area 2 -> Area 3 (left -> right)
 *   Tier 2 (y=880..1190):  Area 4 -> Area 5 (right -> left, with fork)
 *   Tier 3 (y=1395..1640): Area 6 -> Area 7 (left -> right)
 *   Tier 4 (y=1830..2600): Area 8 -> Area 9 -> Area 10 (goal at bottom)
 *
 * Unassisted drops are kept <= 110px (safe under crashImpactSpeed=470).
 * Cart dimensions: ~70px wide x ~60px tall. Openings are >= 100px wide.
 */
const rails = [
  // =========================================================================
  // AREA 1: Warm-up zigzag red ramps + blue bumpers + music rail
  // =========================================================================
  rail(40, 290, 280, 290, RAIL_TYPES.NORMAL),        // Start flat deck (CP1 at 120,265)
  rail(40, 150, 40, 290, RAIL_TYPES.BLUE),           // Back bumper wall
  rail(280, 290, 470, 340, RAIL_TYPES.NORMAL),       // Gentle downhill #1
  rail(470, 340, 570, 340, RAIL_TYPES.MUSIC, { note: 'C5' }),
  // OPEN drop x=570..690 (120px wide, 95px drop)
  rail(690, 220, 690, 435, RAIL_TYPES.BLUE),         // Right blue bumper
  rail(260, 465, 690, 435, RAIL_TYPES.NORMAL),       // Lower return ramp (gentle left)
  // OPEN drop x=160..260 (100px wide, 75px drop)
  rail(160, 370, 160, 540, RAIL_TYPES.BLUE),         // Left blue bumper
  rail(160, 540, 460, 540, RAIL_TYPES.NORMAL),       // Lower flat deck
  rail(460, 540, 620, 560, RAIL_TYPES.MUSIC, { note: 'E5' }),
  rail(620, 560, 860, 560, RAIL_TYPES.NORMAL),       // Lead-in to CP2

  // =========================================================================
  // AREA 2: Steep uphill climb + descending stairs + L/R rotating ramps
  // =========================================================================
  rail(860, 560, 960, 560, RAIL_TYPES.NORMAL),
  rail(960, 560, 1210, 435, RAIL_TYPES.NORMAL),      // Steep uphill climb
  rail(1210, 435, 1310, 435, RAIL_TYPES.NORMAL),     // Summit flat
  // Descending stairs (smooth 25px steps)
  rail(1310, 435, 1370, 460, RAIL_TYPES.NORMAL),
  rail(1370, 460, 1430, 460, RAIL_TYPES.NORMAL),
  rail(1430, 460, 1490, 485, RAIL_TYPES.NORMAL),
  rail(1490, 485, 1550, 485, RAIL_TYPES.NORMAL),
  rail(1550, 485, 1610, 510, RAIL_TYPES.NORMAL),
  rail(1610, 510, 1680, 510, RAIL_TYPES.NORMAL),     // Open to m_a2_l_rot / m_a2_r_rot
  // Catch deck beneath & right of rotating ramps (max drop 100px)
  rail(1620, 540, 1620, 610, RAIL_TYPES.BLUE),       // Safety left bumper
  rail(1620, 610, 2060, 610, RAIL_TYPES.NORMAL),     // CP3 deck

  // =========================================================================
  // AREA 3: Fan lift + alternating L/R rotating ramps + 2nd fan + jump
  // =========================================================================
  rail(2060, 610, 2140, 610, RAIL_TYPES.NORMAL),
  // Fan #1 bridges 2145..2265 and lifts y=610 -> y=445
  rail(2270, 445, 2410, 445, RAIL_TYPES.NORMAL),
  rail(2410, 445, 2500, 445, RAIL_TYPES.MUSIC, { note: 'G5' }),
  // L/R rotating ramps bridge 2505..2740 cleanly down to y=505
  rail(2745, 505, 2890, 505, RAIL_TYPES.NORMAL),
  // Fan #2 bridges 2895..3015 and lifts y=505 -> y=340
  rail(3020, 340, 3160, 340, RAIL_TYPES.NORMAL),
  rail(3160, 340, 3280, 385, RAIL_TYPES.NORMAL),     // Speed ramp
  // Momentum gap jump (110px wide, lowered landing deck y=455)
  rail(3390, 455, 3530, 455, RAIL_TYPES.NORMAL),
  // OPEN 110px drop gap x=3530..3640 before right blue bumper (100px drop to y=580)
  rail(3640, 360, 3640, 580, RAIL_TYPES.BLUE),
  rail(3400, 580, 3640, 580, RAIL_TYPES.NORMAL),
  rail(3250, 670, 3400, 580, RAIL_TYPES.NORMAL),     // Slope left
  // OPEN 110px drop gap x=3140..3250 before left turn bumper (90px drop to y=760)
  rail(3140, 560, 3140, 760, RAIL_TYPES.BLUE),
  rail(3140, 720, 3420, 790, RAIL_TYPES.NORMAL),     // Drops 90px safely onto Area 4 deck (clear of CP4 head)

  // =========================================================================
  // AREA 4: R-stick crank platforms (x2) + L-button rotate + stairs (RIGHT->LEFT)
  // =========================================================================
  rail(3250, 880, 3600, 880, RAIL_TYPES.NORMAL),     // CP4 deck (bounce left off bumper)
  rail(3600, 740, 3600, 880, RAIL_TYPES.BLUE),       // Right bumper bounce
  // R-crank #1 bridges 3040..3240
  rail(2860, 880, 3030, 880, RAIL_TYPES.NORMAL),
  // R-crank #2 bridges 2650..2850
  rail(2490, 910, 2640, 910, RAIL_TYPES.NORMAL),
  // L-rotate bridges 2300..2480
  rail(2100, 950, 2290, 950, RAIL_TYPES.NORMAL),
  // Unbumpered descending stairs
  rail(2030, 950, 2100, 950, RAIL_TYPES.NORMAL),
  rail(1960, 985, 2030, 985, RAIL_TYPES.NORMAL),
  rail(1890, 1020, 1960, 1020, RAIL_TYPES.NORMAL),
  rail(1820, 1055, 1890, 1055, RAIL_TYPES.NORMAL),
  rail(1620, 1090, 1820, 1090, RAIL_TYPES.NORMAL),   // CP5 deck

  // =========================================================================
  // AREA 5: Auto elevator + fan lift FORK (left=fast, right=bonus detour)
  // =========================================================================
  rail(1450, 1090, 1620, 1090, RAIL_TYPES.NORMAL),
  // Auto elevator bridges 1270..1445
  rail(1080, 1035, 1265, 1035, RAIL_TYPES.NORMAL),   // Fork junction deck
  // Fast LEFT route (upper) after fan lift (y=1035 -> y=890)
  rail(720, 890, 945, 890, RAIL_TYPES.NORMAL),
  rail(560, 950, 720, 890, RAIL_TYPES.MUSIC, { note: 'A5' }), // Down left
  rail(420, 1030, 560, 950, RAIL_TYPES.NORMAL),      // Smooth slope down left
  // Bonus RIGHT detour (lower banana/coin loop, 100px safe drop from 1035)
  rail(820, 1135, 1180, 1135, RAIL_TYPES.NORMAL),
  rail(1180, 1050, 1180, 1135, RAIL_TYPES.BLUE),     // Stop bumper
  rail(560, 1190, 820, 1135, RAIL_TYPES.NORMAL),     // Rejoin slope
  // Convergence deck
  rail(300, 1190, 560, 1190, RAIL_TYPES.NORMAL),
  // Safe transition down to Area 6 (CP6 at y=1495 on y=1520)
  rail(180, 1120, 180, 1285, RAIL_TYPES.BLUE),       // Left turn bumper (95px drop)
  rail(180, 1285, 420, 1410, RAIL_TYPES.NORMAL),     // Ramp down right
  rail(540, 1310, 540, 1450, RAIL_TYPES.BLUE),       // Right safety bumper
  rail(240, 1400, 240, 1520, RAIL_TYPES.BLUE),       // Left Area 6 safety bumper

  // =========================================================================
  // AREA 6: L-stick crank + momentum gap jump + slopes (LEFT->RIGHT)
  // =========================================================================
  rail(240, 1520, 620, 1520, RAIL_TYPES.NORMAL),     // CP6 deck
  // L-stick crank bridges 630..810
  rail(820, 1485, 990, 1485, RAIL_TYPES.NORMAL),
  rail(990, 1485, 1090, 1455, RAIL_TYPES.NORMAL),    // Uptick kicker
  // Momentum gap jump (110px wide)
  rail(1200, 1495, 1400, 1495, RAIL_TYPES.NORMAL),
  rail(1400, 1495, 1540, 1545, RAIL_TYPES.NORMAL),
  rail(1540, 1545, 1700, 1545, RAIL_TYPES.NORMAL),   // CP7 deck

  // =========================================================================
  // AREA 7: L-button elevator + L-crank + L-button chain + auto bridge
  // =========================================================================
  // L-button elevator bridges 1705..1835 (y=1545 -> y=1395)
  rail(1840, 1395, 2000, 1395, RAIL_TYPES.NORMAL),
  // Risky lower shortcut rail (95px drop from 1545)
  rail(1700, 1640, 2140, 1640, RAIL_TYPES.NORMAL),
  rail(2140, 1640, 2320, 1600, RAIL_TYPES.NORMAL),
  // L-stick crank bridges 2010..2190
  rail(2200, 1415, 2350, 1415, RAIL_TYPES.NORMAL),
  // L-button hold/release chain bridges 2360..2630
  rail(2640, 1495, 2800, 1495, RAIL_TYPES.NORMAL),
  // Auto-moving bridge travels 2805..3030
  rail(3035, 1495, 3260, 1495, RAIL_TYPES.NORMAL),
  // Safe stepped descent from Area 7 (y=1495) down to Area 8 (y=1830)
  rail(3260, 1495, 3410, 1590, RAIL_TYPES.NORMAL),
  // OPEN 110px drop gap x=3410..3520 before right turn bumper (100px drop to y=1690)
  rail(3520, 1460, 3520, 1690, RAIL_TYPES.BLUE),
  rail(3260, 1690, 3520, 1690, RAIL_TYPES.NORMAL),
  rail(3060, 1830, 3260, 1690, RAIL_TYPES.NORMAL),   // Slope left down to Area 8

  // =========================================================================
  // AREA 8: R-stick tilt seesaws + safe drop + hidden 1-UP + steep hill
  // =========================================================================
  rail(2820, 1830, 3160, 1830, RAIL_TYPES.NORMAL),   // CP8 deck
  // R-tilt seesaw #1 at 2560..2780 (35px clearance each side)
  rail(2440, 1840, 2520, 1840, RAIL_TYPES.NORMAL),   // Safe rest pocket #1
  // R-tilt seesaw #2 at 2180..2400
  rail(2060, 1850, 2140, 1850, RAIL_TYPES.NORMAL),   // Safe rest pocket #2
  // Softened drop (95px) — clear road leftward toward steep hill & Area 9
  rail(1940, 1945, 2220, 1945, RAIL_TYPES.NORMAL),
  // Hidden 1-UP niche beneath Area 8 exit
  rail(1960, 2045, 2160, 2045, RAIL_TYPES.NORMAL),
  // Steep hill heading left toward Area 9
  rail(1700, 1945, 1940, 1945, RAIL_TYPES.NORMAL),
  rail(1520, 1835, 1700, 1945, RAIL_TYPES.NORMAL),   // Steep uphill climb
  rail(1360, 1960, 1520, 1835, RAIL_TYPES.NORMAL),   // Slope down left to CP9
  rail(1260, 1960, 1360, 1960, RAIL_TYPES.NORMAL),   // CP9 deck

  // =========================================================================
  // AREA 9: Fan lift + R-button quick-launch catapults (3 sets) + transition
  // >=330px headroom below Area 6 floor (y=1520)!
  // =========================================================================
  // Fan lift #1 raises y=1960 -> y=1850
  rail(1010, 1850, 1130, 1850, RAIL_TYPES.NORMAL),
  // Catapult Set 1 at 880..1000
  rail(740, 1860, 870, 1860, RAIL_TYPES.NORMAL),
  // Catapult Set 2 at 610..730
  rail(480, 1870, 600, 1870, RAIL_TYPES.NORMAL),
  // Catapult Set 3 at 350..470 — OPEN 150px drop gap x=200..350 down 95px to y=1975
  rail(200, 1730, 200, 1975, RAIL_TYPES.BLUE),       // Left safety bumper
  // Safe stepped transition down to Area 10 (y=2070)
  rail(200, 1975, 350, 1975, RAIL_TYPES.NORMAL),     // 95px step, open drop onto CP10 deck

  // =========================================================================
  // AREA 10: 4 descending ramps + blue bumper + goal flag + boss end_fall
  // =========================================================================
  rail(180, 2070, 580, 2070, RAIL_TYPES.NORMAL),     // CP10 deck (open drop from x=350)
  // Ramp 1
  rail(580, 2070, 840, 2155, RAIL_TYPES.NORMAL),
  rail(840, 2155, 960, 2155, RAIL_TYPES.NORMAL),
  // Ramp 2
  rail(960, 2155, 1240, 2245, RAIL_TYPES.NORMAL),
  rail(1240, 2245, 1380, 2245, RAIL_TYPES.NORMAL),
  // Ramp 3
  rail(1380, 2245, 1620, 2335, RAIL_TYPES.NORMAL),
  rail(1620, 2335, 1780, 2335, RAIL_TYPES.NORMAL),
  // 110px drop opening x=1780..1890 into right blue bumper (95px drop)
  rail(1890, 2180, 1890, 2430, RAIL_TYPES.BLUE),
  // Ramp 4 (extended to x=1890, fast left into famous blue bumper!)
  rail(1400, 2465, 1890, 2430, RAIL_TYPES.NORMAL),
  rail(1080, 2505, 1400, 2465, RAIL_TYPES.MUSIC, { note: 'C6' }),
  // Wide 180px drop opening x=900..1080 down onto Victory Runway (y=2720)
  rail(900, 2360, 900, 2720, RAIL_TYPES.BLUE),       // Famous left blue bumper
  // Final victory runway (left blue bumper cushion absorbs 215px drop cleanly!)
  rail(900, 2720, 1140, 2720, RAIL_TYPES.BLUE),
  rail(1140, 2720, 1820, 2720, RAIL_TYPES.NORMAL),
  rail(1820, 2570, 1820, 2720, RAIL_TYPES.BLUE),     // Goal backstop
];

const mechanisms = [
  // Area 2: L/R rotating white ramps
  {
    id: 'm_a2_l_rot',
    kind: MECH_KINDS.L_ROTATE,
    x1: 1690,
    y1: 510,
    x2: 1800,
    y2: 510,
    pivotX: 1690,
    pivotY: 510,
    targetAngleDeg: 22,
    speed: 110,
    label: 'L',
  },
  {
    id: 'm_a2_r_rot',
    kind: MECH_KINDS.R_ROTATE,
    x1: 1810,
    y1: 555,
    x2: 1920,
    y2: 555,
    pivotX: 1810,
    pivotY: 555,
    targetAngleDeg: 16,
    speed: 110,
    label: 'R',
  },

  // Area 3: Fan lift #1 + aligned L/R rotating ramps + Fan lift #2
  {
    id: 'm_a3_fan1',
    kind: MECH_KINDS.FAN_MOVE,
    x1: 2145,
    y1: 610,
    x2: 2265,
    y2: 610,
    dx: 0,
    dy: -165,
    speed: 150,
    returnSpeed: 75,
    label: 'FAN',
  },
  {
    id: 'm_a3_l_rot',
    kind: MECH_KINDS.L_ROTATE,
    x1: 2505,
    y1: 445,
    x2: 2620,
    y2: 445,
    pivotX: 2505,
    pivotY: 445,
    targetAngleDeg: 14,
    speed: 115,
    label: 'L',
  },
  {
    id: 'm_a3_r_rot',
    kind: MECH_KINDS.R_ROTATE,
    x1: 2625,
    y1: 475,
    x2: 2740,
    y2: 475,
    pivotX: 2625,
    pivotY: 475,
    targetAngleDeg: 14,
    speed: 115,
    label: 'R',
  },
  {
    id: 'm_a3_fan2',
    kind: MECH_KINDS.FAN_MOVE,
    x1: 2895,
    y1: 505,
    x2: 3015,
    y2: 505,
    dx: 0,
    dy: -165,
    speed: 150,
    returnSpeed: 70,
    label: 'FAN',
  },

  // Area 4: R-stick crank platforms (x2) + L-rotate + high auto-rotate cog
  {
    id: 'm_a4_rcrank1',
    kind: MECH_KINDS.R_CRANK,
    x1: 3040,
    y1: 880,
    x2: 3240,
    y2: 880,
    dx: -90,
    dy: -60,
    crankFactor: 0.18,
    label: 'R↻',
  },
  {
    id: 'm_a4_rcrank2',
    kind: MECH_KINDS.R_CRANK,
    x1: 2650,
    y1: 880,
    x2: 2850,
    y2: 880,
    dx: -80,
    dy: 50,
    crankFactor: 0.18,
    label: 'R↻',
  },
  {
    id: 'm_a4_l_rot',
    kind: MECH_KINDS.L_ROTATE,
    x1: 2300,
    y1: 910,
    x2: 2480,
    y2: 910,
    pivotX: 2480,
    pivotY: 910,
    targetAngleDeg: -12,
    speed: 110,
    label: 'L',
  },
  {
    id: 'm_a4_autorot',
    kind: MECH_KINDS.AUTO_ROTATE,
    x1: 2130,
    y1: 795,
    x2: 2230,
    y2: 795,
    pivotX: 2180,
    pivotY: 795,
    speed: 45,
    label: 'AUTO',
  },

  // Area 5: Auto elevator + Fan fork lift + high R-spin cog
  {
    id: 'm_a5_autoelev',
    kind: MECH_KINDS.AUTO_MOVE,
    x1: 1270,
    y1: 1090,
    x2: 1445,
    y2: 1090,
    dx: 0,
    dy: -55,
    speed: 70,
    waitAtEnds: 0.55,
    label: 'AUTO',
  },
  {
    id: 'm_a5_fan_fork',
    kind: MECH_KINDS.FAN_MOVE,
    x1: 950,
    y1: 1035,
    x2: 1075,
    y2: 1035,
    dx: 0,
    dy: -145,
    speed: 155,
    returnSpeed: 70,
    label: 'FAN',
  },
  {
    id: 'm_a5_rspin',
    kind: MECH_KINDS.R_SPIN,
    x1: 780,
    y1: 760,
    x2: 880,
    y2: 760,
    pivotX: 830,
    pivotY: 760,
    crankFactor: 0.18,
    label: 'R↻',
  },

  // Area 6: L-stick crank + high L-spin wheel
  {
    id: 'm_a6_lcrank',
    kind: MECH_KINDS.L_CRANK,
    x1: 630,
    y1: 1520,
    x2: 810,
    y2: 1520,
    dx: 0,
    dy: -45,
    crankFactor: 0.18,
    label: 'L↻',
  },
  {
    id: 'm_a6_lspin',
    kind: MECH_KINDS.L_SPIN,
    x1: 1250,
    y1: 1360,
    x2: 1350,
    y2: 1360,
    pivotX: 1300,
    pivotY: 1360,
    crankFactor: 0.18,
    label: 'L↻',
  },

  // Area 7: L-button elevator + L-crank + L-button chain + moving auto bridge
  {
    id: 'm_a7_lmove1',
    kind: MECH_KINDS.L_MOVE,
    x1: 1705,
    y1: 1545,
    x2: 1835,
    y2: 1545,
    dx: 0,
    dy: -150,
    speed: 135,
    returnSpeed: 90,
    label: 'L',
  },
  {
    id: 'm_a7_lcrank',
    kind: MECH_KINDS.L_CRANK,
    x1: 2010,
    y1: 1395,
    x2: 2190,
    y2: 1395,
    dx: 0,
    dy: 20,
    crankFactor: 0.18,
    label: 'L↻',
  },
  {
    id: 'm_a7_lmove2',
    kind: MECH_KINDS.L_MOVE,
    x1: 2360,
    y1: 1415,
    x2: 2490,
    y2: 1415,
    dx: 0,
    dy: 75,
    speed: 135,
    returnSpeed: 90,
    label: 'L',
  },
  {
    id: 'm_a7_lmove3',
    kind: MECH_KINDS.L_MOVE,
    x1: 2500,
    y1: 1450,
    x2: 2630,
    y2: 1450,
    dx: 0,
    dy: 45,
    speed: 135,
    returnSpeed: 90,
    label: 'L',
  },
  {
    id: 'm_a7_autobridge',
    kind: MECH_KINDS.AUTO_MOVE,
    x1: 2805,
    y1: 1495,
    x2: 2945,
    y2: 1495,
    dx: 85,
    dy: 0,
    speed: 75,
    waitAtEnds: 0.45,
    label: 'AUTO',
  },

  // Area 8: R-stick tilt seesaws (x2) with clearance on both sides
  {
    id: 'm_a8_tilt1',
    kind: MECH_KINDS.R_TILT,
    x1: 2560,
    y1: 1830,
    x2: 2780,
    y2: 1830,
    pivotX: 2670,
    pivotY: 1830,
    minAngleDeg: -20,
    maxAngleDeg: 20,
    speed: 115,
    label: 'R⇄',
  },
  {
    id: 'm_a8_tilt2',
    kind: MECH_KINDS.R_TILT,
    x1: 2180,
    y1: 1840,
    x2: 2400,
    y2: 1840,
    pivotX: 2290,
    pivotY: 1840,
    minAngleDeg: -20,
    maxAngleDeg: 20,
    speed: 115,
    label: 'R⇄',
  },

  // Area 9: Fan lift + R-button quick-launch catapults (3 sets) + bonus fan
  {
    id: 'm_a9_fan1',
    kind: MECH_KINDS.FAN_MOVE,
    x1: 1135,
    y1: 1960,
    x2: 1255,
    y2: 1960,
    dx: 0,
    dy: -110,
    speed: 150,
    returnSpeed: 75,
    label: 'FAN',
  },
  {
    id: 'm_a9_rmove1',
    kind: MECH_KINDS.R_MOVE,
    x1: 880,
    y1: 1850,
    x2: 1000,
    y2: 1850,
    dx: -35,
    dy: -65,
    speed: 380,
    returnSpeed: 120,
    launchSpeed: 400,
    label: 'R',
  },
  {
    id: 'm_a9_rmove2',
    kind: MECH_KINDS.R_MOVE,
    x1: 610,
    y1: 1860,
    x2: 730,
    y2: 1860,
    dx: -35,
    dy: -65,
    speed: 380,
    returnSpeed: 120,
    launchSpeed: 400,
    label: 'R',
  },
  {
    id: 'm_a9_rmove3',
    kind: MECH_KINDS.R_MOVE,
    x1: 350,
    y1: 1870,
    x2: 470,
    y2: 1870,
    dx: -35,
    dy: -65,
    speed: 380,
    returnSpeed: 120,
    launchSpeed: 400,
    label: 'R',
  },
  {
    id: 'm_a9_fan2',
    kind: MECH_KINDS.FAN_MOVE,
    x1: 205,
    y1: 2070,
    x2: 335,
    y2: 2070,
    dx: 0,
    dy: -110,
    speed: 150,
    returnSpeed: 70,
    label: 'FAN',
  },

  // Area 10: Boss collapse platform (155px clear above Victory Runway y=2720, 100px below Ramp 4)
  {
    id: 'm_a10_endfall',
    kind: MECH_KINDS.END_FALL,
    x1: 1580,
    y1: 2565,
    x2: 1780,
    y2: 2565,
    dx: 0,
    dy: 155,
    speed: 250,
    label: 'BOSS',
  },
];

const checkpoints = [
  { index: 0, label: 'AREA 1', x: 120, y: 265, areaIndex: 0 },
  { index: 1, label: 'AREA 2', x: 790, y: 535, areaIndex: 1 },
  { index: 2, label: 'AREA 3', x: 1980, y: 585, areaIndex: 2 },
  { index: 3, label: 'AREA 4', x: 3480, y: 855, areaIndex: 3 },
  { index: 4, label: 'AREA 5', x: 1700, y: 1065, areaIndex: 4 },
  { index: 5, label: 'AREA 6', x: 360, y: 1495, areaIndex: 5 },
  { index: 6, label: 'AREA 7', x: 1620, y: 1520, areaIndex: 6 },
  { index: 7, label: 'AREA 8', x: 2980, y: 1805, areaIndex: 7 },
  { index: 8, label: 'AREA 9', x: 1310, y: 1935, areaIndex: 8 },
  { index: 9, label: 'AREA 10', x: 470, y: 2045, areaIndex: 9 },
];

const areas = [
  { index: 0, name: 'Area 1 — ウォームアップ', hint: '端末を傾けて赤鉄骨を走ろう' },
  { index: 1, name: 'Area 2 — 急坂と階段', hint: 'L・Rボタンで白い足場を回す' },
  { index: 2, name: 'Area 3 — ファンと交互回転', hint: 'フーで上昇してL/Rで渡る' },
  { index: 3, name: 'Area 4 — Rクランク地帯', hint: '右スティックをくるくる' },
  { index: 4, name: 'Area 5 — 分岐ルート', hint: '上は近道・下はボーナス！' },
  { index: 5, name: 'Area 6 — Lクランクと大跳躍', hint: '左をくるくる＆勢いでジャンプ' },
  { index: 6, name: 'Area 7 — Lエレベーター連鎖', hint: 'Lボタンの押し離しがカギ' },
  { index: 7, name: 'Area 8 — バランスシーソー', hint: '右スライドで水平を保とう' },
  { index: 8, name: 'Area 9 — R発射台ラッシュ', hint: 'Rで一気に空へ打ち上げ' },
  { index: 9, name: 'Area 10 — 最終決戦', hint: '青バンパーで跳ねてゴール！' },
];

const bananas = [
  // Area 1 (8)
  ...bananaLine(310, 260, 480, 305, 4, 0),
  ...bananaLine(300, 425, 620, 405, 4, 0),
  // Area 2 (9)
  ...bananaLine(1000, 505, 1190, 405, 5, 1),
  ...bananaLine(1360, 420, 1620, 475, 4, 1),
  // Area 3 (9)
  ...bananaLine(2205, 520, 2205, 405, 3, 2),
  ...bananaLine(2525, 405, 2720, 440, 3, 2),
  ...bananaLine(3180, 305, 3440, 375, 3, 2),
  // Area 4 (8)
  ...bananaLine(3080, 840, 3200, 840, 3, 3),
  ...bananaLine(2690, 840, 2810, 840, 3, 3),
  ...bananaLine(1860, 1020, 2000, 950, 2, 3),
  // Area 5 (12 — includes bonus detour!)
  ...bananaLine(740, 855, 920, 855, 4, 4),
  ...bananaLine(860, 1100, 1140, 1100, 8, 4),
  // Area 6 (7)
  ...bananaLine(650, 1465, 800, 1465, 3, 5),
  ...bananaLine(1040, 1415, 1320, 1455, 4, 5),
  // Area 7 (8)
  ...bananaLine(1760, 1415, 1960, 1355, 4, 6),
  ...bananaLine(2240, 1375, 2580, 1425, 4, 6),
  // Area 8 (7)
  ...bananaLine(2590, 1790, 2760, 1790, 3, 7),
  ...bananaLine(2210, 1800, 2380, 1800, 2, 7),
  ...bananaLine(1600, 1835, 1800, 1900, 2, 7),
  // Area 9 (6)
  ...bananaLine(895, 1790, 990, 1790, 2, 8),
  ...bananaLine(625, 1800, 715, 1800, 2, 8),
  ...bananaLine(365, 1810, 455, 1810, 2, 8),
  // Area 10 (8)
  ...bananaLine(560, 2035, 1200, 2190, 4, 9),
  ...bananaLine(1120, 2680, 1540, 2680, 4, 9),
];

const coins = [
  { id: 'c_a1', x: 520, y: 300, area: 0 },
  { id: 'c_a2', x: 1260, y: 390, area: 1 },
  { id: 'c_a3', x: 2955, y: 305, area: 2 },
  { id: 'c_a4', x: 2945, y: 840, area: 3 },
  { id: 'c_a5_bonus', x: 1000, y: 1085, area: 4 },
  { id: 'c_a6', x: 1145, y: 1410, area: 5 },
  { id: 'c_a7_short', x: 1920, y: 1595, area: 6 },
  { id: 'c_a8', x: 2480, y: 1795, area: 7 },
  { id: 'c_a9', x: 670, y: 1765, area: 8 },
  { id: 'c_a10', x: 990, y: 2665, area: 9 },
];

const oneUps = [
  { id: 'u_a5_detour', x: 1135, y: 1070, area: 4 },
  { id: 'u_a8_hidden', x: 2060, y: 2000, area: 7 }, // Hidden 1-UP beneath Area 8 exit
];

const decor = [
  { type: 'start_arrow', x: 110, y: 215, label: 'START' },
  { type: 'fork_sign', x: 1080, y: 970, label: '◀近道 / 下ボーナス' },
  { type: 'boss_chalk', x: 1680, y: 2515, label: 'BOSS' },
  { type: 'rescue_chalk', x: 1730, y: 2665, label: 'GOAL' },
  { type: 'music_label', x: 520, y: 380, label: '♪' },
  { type: 'music_label', x: 2455, y: 485, label: '♪' },
];

export const COURSE_1 = {
  id: 'course1',
  name: 'Course 1 — 表面',
  bounds: { minX: -120, maxX: 3820, minY: -200, maxY: 2940 },
  spawn: { x: 120, y: 265 },
  areas,
  rails,
  mechanisms,
  checkpoints,
  goal: { x: 1620, y: 2600, width: 130, height: 120 },
  bananas,
  coins,
  oneUps,
  decor,
};
