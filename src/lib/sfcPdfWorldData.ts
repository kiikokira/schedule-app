// pdf-campus (third outdoor map) world data — REBUILT from the barrier-free full map.
// Placement authority: barrier-free full map + university/junior-high/beta+H area
// enlargements (building footprints/relative placement). North = up.
// Layout is a redrawn transcription (eye-traced), never copied PDF pixels.
//
// Rules (binding for later tasks):
// - `blockers` holds building/water footprints + step walls + steep-slope walls as
//   rects. 2.5D side walls/shadows are NEVER in blockers.
// - Steps need NO new fields: stairs = gaps (walkable bands) between step-wall
//   blocker rects; steep slopes = blocker rects; gentle slopes = plain walkable.
// - Gates, bus stops/rotary, bicycle parking, the statue, AED marks are decor:
//   `buildings` + `labels` entries, NOT in `blockers`, NOT interactables.
// - The pond pin (525,760) must resolve to 鴨池: the kamoike rect contains that
//   point and its label sits on it.
// - `spawn` is a walkable point near the North Gate bus rotary (south-east).
// - 27 legend facilities: alpha(1) omega(2) mu(3) kappa(4) epsilon(5) iota(6)
//   omicron(7) lambda(8) theta(9) delta(10) tau(11) psi(12) phi(13) gamma(14)
//   sigma(15) lounge(16) kamoike-pond(17) nursing(18) sfc-iv(19) seminar(20)
//   nu(21) zeta(22) beta(23) junior-high(24) archery(25) dormitory(26-area)
//   h-village(27-area).

import type { Point, RectBlocker } from './sfcCampusMovement'

export type PdfBuildingKind =
  | 'hall'
  | 'gym'
  | 'house'
  | 'pond'
  | 'ground'
  | 'court'
  | 'gate'
  | 'office'
  | 'dorm'
  | 'station'

export type PdfBuilding = {
  id: string
  nameJa: string
  nameEn: string
  x: number
  y: number
  w: number
  h: number
  kind: PdfBuildingKind
}

export type PdfLabel = {
  text: string
  x: number
  y: number
  kind: 'building' | 'area'
}

export type PdfWorld = {
  mapW: number
  mapH: number
  buildings: PdfBuilding[]
  blockers: RectBlocker[]
  labels: PdfLabel[]
  spawn: Point
  cameraBounds: { minX: number; maxX: number; minY: number; maxY: number }
}

const BUILDINGS: PdfBuilding[] = [
  // Central academic cluster, north row (footprints per the university enlargement).
  { id: 'kappa', nameJa: 'Κ館', nameEn: 'Kappa Hall', x: 750, y: 520, w: 160, h: 130, kind: 'hall' },
  { id: 'epsilon', nameJa: 'Ε館', nameEn: 'Epsilon Hall', x: 940, y: 520, w: 160, h: 130, kind: 'hall' },
  { id: 'iota', nameJa: 'Ι館', nameEn: 'Iota Hall', x: 1130, y: 520, w: 160, h: 130, kind: 'hall' },
  { id: 'omicron', nameJa: 'Ο館', nameEn: 'Omicron Hall', x: 1320, y: 520, w: 160, h: 130, kind: 'hall' },
  // Central academic cluster, middle row.
  { id: 'lambda', nameJa: 'Λ館', nameEn: 'Lambda Hall', x: 750, y: 700, w: 160, h: 140, kind: 'hall' },
  { id: 'theta', nameJa: 'Θ館', nameEn: 'Theta Hall', x: 940, y: 700, w: 160, h: 140, kind: 'hall' },
  { id: 'delta', nameJa: 'Δ館', nameEn: 'Delta Hall', x: 1130, y: 700, w: 160, h: 140, kind: 'hall' },
  { id: 'tau', nameJa: 'Τ館', nameEn: 'Tau Hall', x: 1320, y: 700, w: 160, h: 140, kind: 'hall' },
  // Central academic cluster, south row.
  { id: 'psi', nameJa: 'Ψ館', nameEn: 'Psi Hall', x: 750, y: 890, w: 150, h: 130, kind: 'hall' },
  { id: 'phi', nameJa: 'Φ館', nameEn: 'Phi Hall', x: 930, y: 890, w: 150, h: 130, kind: 'hall' },
  { id: 'gamma', nameJa: 'Γ館', nameEn: 'Gamma Hall', x: 1110, y: 890, w: 170, h: 140, kind: 'hall' },
  { id: 'sigma', nameJa: 'Σ館', nameEn: 'Sigma Hall', x: 1310, y: 890, w: 160, h: 140, kind: 'hall' },
  // Media center + student lounge (west side, facing the pond).
  { id: 'mu', nameJa: 'Μ館', nameEn: 'Mu Hall', x: 900, y: 1070, w: 260, h: 150, kind: 'hall' },
  { id: 'lounge', nameJa: '学生ラウンジ', nameEn: 'Student Lounge', x: 650, y: 1040, w: 150, h: 120, kind: 'hall' },
  // South front row of the central plateau.
  { id: 'omega', nameJa: 'Ω館', nameEn: 'Omega Hall', x: 660, y: 1240, w: 210, h: 150, kind: 'hall' },
  { id: 'alpha', nameJa: 'α館', nameEn: 'Alpha Hall', x: 900, y: 1260, w: 230, h: 150, kind: 'hall' },
  { id: 'nu', nameJa: 'Ν館', nameEn: 'Nu Hall', x: 1160, y: 1260, w: 150, h: 130, kind: 'hall' },
  { id: 'zeta', nameJa: 'Ζ館', nameEn: 'Zeta Hall', x: 1340, y: 1260, w: 150, h: 130, kind: 'hall' },
  // Research wing east of the cluster + beta on the center-south plateau.
  { id: 'sfc-iv', nameJa: 'SFC-IV', nameEn: 'SFC-IV', x: 1560, y: 1000, w: 170, h: 140, kind: 'hall' },
  { id: 'beta', nameJa: 'Β館', nameEn: 'Beta Hall', x: 1150, y: 1440, w: 220, h: 150, kind: 'hall' },
  // Kamoike pond: center-west, elongated north-south.
  { id: 'kamoike', nameJa: '鴨池', nameEn: 'Gulliver Pond', x: 430, y: 550, w: 190, h: 420, kind: 'pond' },
  // Junior high + its ground in the west.
  { id: 'junior-high', nameJa: '中学・高校', nameEn: 'Junior and Senior High School', x: 140, y: 640, w: 260, h: 200, kind: 'hall' },
  { id: 'jh-ground', nameJa: '中高グラウンド', nameEn: 'Junior High Ground', x: 120, y: 900, w: 300, h: 180, kind: 'ground' },
  // Two grounds in the north-east.
  { id: 'main-ground', nameJa: 'グラウンド', nameEn: 'Main Ground', x: 1560, y: 180, w: 380, h: 220, kind: 'ground' },
  { id: 'sub-ground', nameJa: '多目的グラウンド', nameEn: 'Sub Ground', x: 1560, y: 430, w: 340, h: 200, kind: 'ground' },
  // H in the east-center; nursing on the detached south-east site.
  { id: 'h-village', nameJa: 'H Village', nameEn: 'H Village', x: 1900, y: 900, w: 200, h: 130, kind: 'house' },
  { id: 'nursing', nameJa: '看護医療学部棟', nameEn: 'Nursing Building', x: 1880, y: 1420, w: 220, h: 140, kind: 'office' },
  // Archery south-west; tennis south-center; seminar + dormitory in the south.
  { id: 'archery', nameJa: '弓道場', nameEn: 'Archery Hall', x: 220, y: 1330, w: 170, h: 100, kind: 'gym' },
  { id: 'tennis', nameJa: 'テニスコート', nameEn: 'Tennis Courts', x: 950, y: 1720, w: 260, h: 160, kind: 'court' },
  { id: 'seminar', nameJa: 'セミナーハウス', nameEn: 'Seminar House', x: 1400, y: 1720, w: 180, h: 120, kind: 'hall' },
  { id: 'dormitory', nameJa: '学生寮', nameEn: 'Dormitory', x: 620, y: 1760, w: 230, h: 120, kind: 'dorm' },
  // Decor: gates, transit, parking, statue, AED — walkable, never blockers.
  { id: 'north-gate', nameJa: '北門', nameEn: 'North Gate', x: 1880, y: 1950, w: 120, h: 40, kind: 'gate' },
  { id: 'south-gate', nameJa: '南門', nameEn: 'South Gate', x: 300, y: 1900, w: 120, h: 40, kind: 'gate' },
  { id: 'bus-rotary', nameJa: 'バスロータリー「慶応大学」', nameEn: 'Keio University Bus Rotary', x: 1740, y: 1820, w: 320, h: 110, kind: 'station' },
  { id: 'bus-stop', nameJa: 'バス停', nameEn: 'Bus Stop', x: 1600, y: 1900, w: 130, h: 40, kind: 'station' },
  { id: 'bike-parking', nameJa: '駐輪場', nameEn: 'Bicycle Parking', x: 1700, y: 700, w: 130, h: 80, kind: 'ground' },
  // Small standalone decor structures (Task 2 draws the marker by id; never blockers).
  { id: 'statue', nameJa: '福沢諭吉像', nameEn: 'Fukuzawa Statue', x: 1000, y: 1540, w: 40, h: 40, kind: 'house' },
  { id: 'aed-alpha', nameJa: 'AED', nameEn: 'AED', x: 950, y: 1236, w: 24, h: 24, kind: 'office' },
]

// ids that block movement: solid structures + pond water. Courts, grounds, gates,
// stations, parking and small decor markers stay walkable.
const BLOCKER_IDS = new Set([
  'alpha',
  'omega',
  'mu',
  'kappa',
  'epsilon',
  'iota',
  'omicron',
  'lambda',
  'theta',
  'delta',
  'tau',
  'psi',
  'phi',
  'gamma',
  'sigma',
  'lounge',
  'kamoike',
  'nursing',
  'sfc-iv',
  'seminar',
  'nu',
  'zeta',
  'beta',
  'junior-high',
  'archery',
  'dormitory',
  'h-village',
])

// Step walls (the 1.8m plateau edge south of the central buildings) with two
// walkable stair gaps (x 900-970 and x 1270-1340). Open at both ends so the map
// stays connected around them.
const STEP_WALLS: RectBlocker[] = [
  { kind: 'rect', x: 640, y: 1640, w: 260, h: 16 },
  { kind: 'rect', x: 970, y: 1640, w: 300, h: 16 },
  { kind: 'rect', x: 1340, y: 1640, w: 280, h: 16 },
]

// Steep slopes (wheelchair-difficult arrows on the barrier-free map): blockers.
const STEEP_SLOPES: RectBlocker[] = [
  { kind: 'rect', x: 1760, y: 950, w: 90, h: 220 },
  { kind: 'rect', x: 400, y: 1120, w: 80, h: 180 },
]

const BLOCKERS: RectBlocker[] = [
  ...BUILDINGS.filter((b) => BLOCKER_IDS.has(b.id)).map((b) => ({
    kind: 'rect' as const,
    x: b.x,
    y: b.y,
    w: b.w,
    h: b.h,
  })),
  ...STEP_WALLS,
  ...STEEP_SLOPES,
]

const LABELS: PdfLabel[] = [
  { text: 'Κ館', x: 830, y: 585, kind: 'building' },
  { text: 'Ε館', x: 1020, y: 585, kind: 'building' },
  { text: 'Ι館', x: 1210, y: 585, kind: 'building' },
  { text: 'Ο館', x: 1400, y: 585, kind: 'building' },
  { text: 'Λ館', x: 830, y: 770, kind: 'building' },
  { text: 'Θ館', x: 1020, y: 770, kind: 'building' },
  { text: 'Δ館', x: 1210, y: 770, kind: 'building' },
  { text: 'Τ館', x: 1400, y: 770, kind: 'building' },
  { text: 'Ψ館', x: 825, y: 955, kind: 'building' },
  { text: 'Φ館', x: 1005, y: 955, kind: 'building' },
  { text: 'Γ館', x: 1195, y: 960, kind: 'building' },
  { text: 'Σ館', x: 1390, y: 960, kind: 'building' },
  { text: 'Μ館', x: 1030, y: 1145, kind: 'building' },
  { text: '学生ラウンジ', x: 725, y: 1100, kind: 'building' },
  { text: 'Ω館', x: 765, y: 1315, kind: 'building' },
  { text: 'α館', x: 1015, y: 1335, kind: 'building' },
  { text: 'Ν館', x: 1235, y: 1325, kind: 'building' },
  { text: 'Ζ館', x: 1415, y: 1325, kind: 'building' },
  { text: 'SFC-IV', x: 1645, y: 1070, kind: 'building' },
  { text: 'Β館', x: 1260, y: 1515, kind: 'building' },
  { text: '鴨池', x: 525, y: 760, kind: 'area' },
  { text: '中学・高校', x: 270, y: 740, kind: 'building' },
  { text: '中高グラウンド', x: 270, y: 990, kind: 'area' },
  { text: 'グラウンド', x: 1750, y: 290, kind: 'area' },
  { text: '多目的グラウンド', x: 1730, y: 530, kind: 'area' },
  { text: 'H Village', x: 2000, y: 965, kind: 'building' },
  { text: '看護医療学部棟', x: 1990, y: 1490, kind: 'building' },
  { text: '弓道場', x: 305, y: 1380, kind: 'building' },
  { text: 'テニスコート', x: 1080, y: 1800, kind: 'area' },
  { text: 'セミナーハウス', x: 1490, y: 1780, kind: 'building' },
  { text: '学生寮', x: 735, y: 1820, kind: 'building' },
  { text: '北門', x: 1940, y: 1970, kind: 'building' },
  { text: '南門', x: 360, y: 1920, kind: 'building' },
  { text: 'バスロータリー「慶応大学」', x: 1900, y: 1875, kind: 'area' },
  { text: 'バス停', x: 1665, y: 1920, kind: 'building' },
  { text: '駐輪場', x: 1765, y: 740, kind: 'building' },
  { text: '福沢諭吉像', x: 1020, y: 1560, kind: 'building' },
  { text: 'AED', x: 962, y: 1248, kind: 'building' },
]

export const PDF_WORLD: PdfWorld = {
  mapW: 2400,
  mapH: 2100,
  buildings: BUILDINGS,
  blockers: BLOCKERS,
  labels: LABELS,
  // Plaza just north of the North Gate, beside the bus rotary.
  spawn: { x: 1830, y: 1970 },
  cameraBounds: { minX: 120, maxX: 2280, minY: 60, maxY: 2040 },
}
