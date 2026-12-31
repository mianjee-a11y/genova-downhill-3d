// =========================================================================
// GENOVA URBAN DOWNHILL — 1,500m Course Spline, 6 Zones, Ramps & Hazards
// =========================================================================

export const ZONES = [
  { id: 0, start: 0,    end: 26,   name: 'LAUNCH GATE',         sub: 'PORTO 27 — START BAY',            short: 'START' },
  { id: 1, start: 26,   end: 260,  name: 'TERRACOTTA OVERLOOK', sub: 'SECTOR 1 — COASTAL DESCENT',      short: 'OVERLOOK' },
  { id: 2, start: 260,  end: 590,  name: 'VICOLI ALLEY',        sub: 'SECTOR 2 — MEDIEVAL STONE CREUZA', short: 'VICOLI' },
  { id: 3, start: 590,  end: 820,  name: 'SCALINATA STAIRS',    sub: 'SECTOR 3 — STAIRCASE PLUNGE',     short: 'STAIRS' },
  { id: 4, start: 820,  end: 1190, name: 'FESTIVAL AVENUE',     sub: 'SECTOR 4 — CURVA 9 CROWD RUN',    short: 'CURVA 9' },
  { id: 5, start: 1190, end: 1530, name: 'PORTO 27 SPRINT',     sub: 'FINAL SECTOR — HARBOR CHICANE',   short: 'HARBOR' }
];

export const START_S = 6.0;
export const RACE_DISTANCE = 1500;
export const TOTAL_LENGTH = 1530;
export const SEG_LEN = 2.0;
export const NUM_SEGS = Math.floor(TOTAL_LENGTH / SEG_LEN);
export const FINISH_S = START_S + RACE_DISTANCE;

export const trackPts = [];

function buildSpline() {
  let x = 0;
  let y = 215; // authentic Genoese hilltop elevation
  let z = 0;
  let yaw = 0;

  for (let i = 0; i <= NUM_SEGS; i++) {
    const s = i * SEG_LEN;
    let curv = 0;
    let slope = 0.04;
    let halfW = 2.25;

    if (s < 26) {
      curv = 0;
      slope = 0.045;
      halfW = 2.25;
    } else if (s < 260) {
      const t = (s - 26) / 234;
      curv = Math.sin((s - 26) * 0.024) * 0.0155 + Math.sin((s - 26) * 0.052) * 0.007;
      slope = 0.118 + Math.sin(t * Math.PI) * 0.018;
      halfW = 2.65;
    } else if (s < 590) {
      curv = Math.sin((s - 260) * 0.030) * 0.021 + Math.cos((s - 260) * 0.015) * 0.009;
      slope = 0.138 + Math.sin(s * 0.04) * 0.012;
      halfW = 2.15 + Math.sin(s * 0.025) * 0.12;
    } else if (s < 820) {
      curv = Math.sin((s - 590) * 0.020) * 0.013;
      slope = (s >= 610 && s <= 755) ? 0.215 : 0.132;
      halfW = 2.55;
    } else if (s < 1190) {
      curv = Math.sin((s - 820) * 0.022) * 0.0165 + Math.sin((s - 820) * 0.048) * 0.004;
      slope = 0.116 + Math.cos(s * 0.02) * 0.01;
      halfW = 3.30;
    } else {
      curv = Math.sin((s - 1190) * 0.028) * 0.017;
      slope = 0.11;
      halfW = s < 1310 ? 2.65 : 3.15;
    }

    const zone = ZONES.find((zObj) => s >= zObj.start && s <= zObj.end) || ZONES[ZONES.length - 1];
    const isStairs = s >= 610 && s <= 755;
    // Slight realistic banking into corners
    const bank = Math.max(-0.08, Math.min(0.08, -curv * 3.0));

    const fx = Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = Math.sin(yaw);

    trackPts.push({
      s, x, y, z, yaw, slope, halfW, curv, bank,
      zoneId: zone.id,
      isStairs,
      fx, fz, rx, rz
    });

    yaw += curv * SEG_LEN;
    x += Math.sin(yaw) * SEG_LEN;
    z -= Math.cos(yaw) * SEG_LEN;
    y -= slope * SEG_LEN;
  }
}

buildSpline();

export function sampleTrack(s) {
  const clamped = Math.max(0, Math.min(TOTAL_LENGTH - 0.001, s));
  const fIdx = clamped / SEG_LEN;
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(i0 + 1, trackPts.length - 1);
  const t = fIdx - i0;
  const a = trackPts[i0];
  const b = trackPts[i1];
  const yaw = a.yaw + (b.yaw - a.yaw) * t;
  return {
    s: clamped,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    yaw,
    slope: a.slope + (b.slope - a.slope) * t,
    halfW: a.halfW + (b.halfW - a.halfW) * t,
    curv: a.curv + (b.curv - a.curv) * t,
    bank: a.bank + (b.bank - a.bank) * t,
    zoneId: a.zoneId,
    isStairs: a.isStairs,
    fx: Math.sin(yaw),
    fz: -Math.cos(yaw),
    rx: Math.cos(yaw),
    rz: Math.sin(yaw)
  };
}

// Track obstacles: realistic orange/red ribbed European street bins placed on fair outside edges
export const obstacles = [];
const binSpots = [
  112, 168, 218,
  304, 356, 408, 462, 514, 548,
  862, 924, 992, 1058, 1134,
  1228, 1284, 1348, 1396
];
binSpots.forEach((s, idx) => {
  const pt = sampleTrack(s);
  const side = (idx % 2 === 0) ? 1 : -1;
  const d = side * (pt.halfW * 0.56);
  obstacles.push({
    s,
    d,
    radius: 0.42,
    hit: false,
    x: pt.x + pt.rx * d,
    y: pt.y,
    z: pt.z + pt.rz * d,
    yaw: pt.yaw
  });
});

// Wooden scaffolding jump ramps distributed across horizontal lines for alignment & timing rewards
export const ramps = [
  { s: 244,  len: 6.5, height: 1.05, d: -0.78, width: 1.95, launched: false, onRamp: false, timedPop: false },
  { s: 572,  len: 6.0, height: 0.95, d:  0.58, width: 1.75, launched: false, onRamp: false, timedPop: false },
  { s: 775,  len: 8.0, height: 1.35, d:  0.00, width: 2.15, launched: false, onRamp: false, timedPop: false },
  { s: 1098, len: 7.5, height: 1.25, d:  1.15, width: 2.10, launched: false, onRamp: false, timedPop: false },
  { s: 1425, len: 7.0, height: 1.15, d: -1.05, width: 2.10, launched: false, onRamp: false, timedPop: false }
];

// Check whether a given (s, side) segment has a quilted vinyl crash pad installed
export function hasCrashPad(s, side) {
  if (s < 24 || s > FINISH_S) return false;
  const pt = sampleTrack(s);
  if (s >= 24 && s <= 50 && side === 1) return true;
  if ((pt.zoneId === 1 || pt.zoneId === 2 || (s >= 1190 && s <= 1310)) && Math.abs(pt.curv) > 0.009) {
    const outerSide = pt.curv > 0 ? -1 : 1;
    return side === outerSide;
  }
  return false;
}
