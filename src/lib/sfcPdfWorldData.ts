// pdf-campus (third outdoor map) world data — data foundation for the SFC world-style 2.5D map.
// Existing `campus`/legacy and `gsi-campus` maps are untouched; later tasks consume these exact names/values.
// Placement authority: watercolor overview (overall relative placement); detailed guide map (central footprints).
// Layout is a redrawn transcription (eye-traced), never copied PDF pixels.
//
// Rules (binding for later tasks):
// - `blockers` holds ONLY building/water footprints as rects. 2.5D side walls/shadows are NEVER in blockers.
// - Gates, bus stops, bicycle parking, the Fukuzawa statue, AED marks are decor: `buildings` + `labels`
//   entries, NOT in `blockers`, NOT interactables (Task 3 decides interactables).
// - The (560,900) pond pin must resolve to 鴨池: the kamoike rect contains that point and its label sits on it.
// - `spawn` is a walkable point near the North Gate bus terminal (バスロータリー「慶応大学」).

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
  // Central academic cluster (footprints follow the detailed guide map).
  { id: 'alpha', nameJa: 'α館', nameEn: 'Alpha Hall', x: 1000, y: 600, w: 220, h: 140, kind: 'hall' },
  { id: 'omega', nameJa: 'Ω館', nameEn: 'Omega Hall', x: 1260, y: 600, w: 200, h: 140, kind: 'hall' },
  { id: 'mu', nameJa: 'Μ館', nameEn: 'Mu Hall', x: 1000, y: 780, w: 180, h: 120, kind: 'hall' },
  { id: 'gamma', nameJa: 'Γ館', nameEn: 'Gamma Hall', x: 1220, y: 780, w: 200, h: 130, kind: 'hall' },
  { id: 'beta', nameJa: 'Β館', nameEn: 'Beta Hall', x: 1460, y: 620, w: 180, h: 160, kind: 'hall' },
  // West water + archery hall (archery comes from the watercolor map).
  { id: 'kamoike', nameJa: '鴨池', nameEn: 'Gulliver Pond', x: 440, y: 800, w: 240, h: 200, kind: 'pond' },
  { id: 'archery', nameJa: '弓道場', nameEn: 'Archery Hall', x: 220, y: 1050, w: 160, h: 90, kind: 'gym' },
  // East sports + nursing.
  { id: 'tennis', nameJa: 'テニスコート', nameEn: 'Tennis Courts', x: 1780, y: 700, w: 260, h: 180, kind: 'court' },
  { id: 'nursing', nameJa: '看護医療学部棟', nameEn: 'Nursing Building', x: 1700, y: 950, w: 200, h: 120, kind: 'office' },
  { id: 'main-ground', nameJa: 'グラウンド', nameEn: 'Main Ground', x: 1450, y: 1130, w: 340, h: 190, kind: 'ground' },
  { id: 'sub-ground', nameJa: '多目的グラウンド', nameEn: 'Sub Ground', x: 1000, y: 1100, w: 300, h: 170, kind: 'ground' },
  // South residences.
  { id: 'dormitory', nameJa: '学生寮', nameEn: 'Dormitory', x: 900, y: 1350, w: 220, h: 110, kind: 'dorm' },
  { id: 'h-village', nameJa: 'H Village', nameEn: 'H Village', x: 1250, y: 1350, w: 200, h: 110, kind: 'house' },
  // Decor: gates, transit, parking, statue, AED — walkable, never blockers.
  { id: 'north-gate', nameJa: '北門', nameEn: 'North Gate', x: 1150, y: 190, w: 100, h: 40, kind: 'gate' },
  { id: 'south-gate', nameJa: '南門', nameEn: 'South Gate', x: 1150, y: 1560, w: 100, h: 40, kind: 'gate' },
  { id: 'bus-rotary', nameJa: 'バスロータリー「慶応大学」', nameEn: 'Keio University Bus Rotary', x: 1050, y: 80, w: 300, h: 100, kind: 'station' },
  { id: 'bus-stop', nameJa: 'バス停', nameEn: 'Bus Stop', x: 1420, y: 140, w: 120, h: 40, kind: 'station' },
  { id: 'bike-parking', nameJa: '駐輪場', nameEn: 'Bicycle Parking', x: 880, y: 950, w: 140, h: 90, kind: 'ground' },
  // Small standalone decor structures (Task 2 draws the marker by id; never blockers).
  { id: 'statue', nameJa: '福沢諭吉像', nameEn: 'Fukuzawa Statue', x: 1290, y: 520, w: 40, h: 40, kind: 'house' },
  { id: 'aed-alpha', nameJa: 'AED', nameEn: 'AED', x: 972, y: 640, w: 24, h: 24, kind: 'office' },
]

// ids that block movement: solid structures + pond water. Courts, grounds, gates,
// stations, parking and small decor markers stay walkable.
const BLOCKER_IDS = new Set([
  'alpha',
  'omega',
  'mu',
  'gamma',
  'beta',
  'kamoike',
  'archery',
  'nursing',
  'dormitory',
  'h-village',
])

const BLOCKERS: RectBlocker[] = BUILDINGS.filter((b) => BLOCKER_IDS.has(b.id)).map((b) => ({
  kind: 'rect',
  x: b.x,
  y: b.y,
  w: b.w,
  h: b.h,
}))

const LABELS: PdfLabel[] = [
  { text: 'α館', x: 1110, y: 670, kind: 'building' },
  { text: 'Ω館', x: 1360, y: 670, kind: 'building' },
  { text: 'Μ館', x: 1090, y: 840, kind: 'building' },
  { text: 'Γ館', x: 1320, y: 845, kind: 'building' },
  { text: 'Β館', x: 1550, y: 700, kind: 'building' },
  { text: '鴨池', x: 560, y: 900, kind: 'area' },
  { text: '弓道場', x: 300, y: 1095, kind: 'building' },
  { text: 'テニスコート', x: 1910, y: 790, kind: 'area' },
  { text: '看護医療学部棟', x: 1800, y: 1010, kind: 'building' },
  { text: 'グラウンド', x: 1620, y: 1225, kind: 'area' },
  { text: '多目的グラウンド', x: 1150, y: 1185, kind: 'area' },
  { text: '学生寮', x: 1010, y: 1405, kind: 'building' },
  { text: 'H Village', x: 1350, y: 1405, kind: 'building' },
  { text: '北門', x: 1200, y: 210, kind: 'building' },
  { text: '南門', x: 1200, y: 1580, kind: 'building' },
  { text: 'バスロータリー「慶応大学」', x: 1200, y: 130, kind: 'area' },
  { text: 'バス停', x: 1480, y: 160, kind: 'building' },
  { text: '駐輪場', x: 950, y: 995, kind: 'building' },
  { text: '福沢諭吉像', x: 1310, y: 540, kind: 'building' },
  { text: 'AED', x: 984, y: 652, kind: 'building' },
]

export const PDF_WORLD: PdfWorld = {
  mapW: 2400,
  mapH: 1680,
  buildings: BUILDINGS,
  blockers: BLOCKERS,
  labels: LABELS,
  // On the plaza just south of the North Gate, next to the bus rotary.
  spawn: { x: 1200, y: 260 },
  cameraBounds: { minX: 120, maxX: 2280, minY: 60, maxY: 1620 },
}
