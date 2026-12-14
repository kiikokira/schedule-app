// pdf-campus (third outdoor map) world-style 2.5D rendering — Canvas2D, DOM-independent.
// Realistic rebuild drawn from the barrier-free transcription in `sfcPdfWorldData.ts`.
// House style follows `sfcGsiArt.ts`: flat fills only, no images/gradients.
// Draw order (fixed): ground → roads → terrain → pond → grounds → courts →
//   building footprints → sides → roofs → small objects → trees.
// 2.5D side walls are drawn SOUTH of the footprint rect, with a height scaled by
// building size, and are NEVER collidable (collision stays footprint-only in
// `sfcPdfWorldData.ts`). Stair corridors are walkable bands; steep slopes are
// drawn as no-entry hatch. Labels are drawn in `drawPdfWorldLabels` only, for
// the visible view; facility names only (long descriptions stay in E-cards).

import { PDF_WORLD, type PdfBuilding } from './sfcPdfWorldData'

export const PDF_WORLD_PALETTE = {
  grass: '#7fb069',
  grassDark: '#6aa058',
  road: '#cfc8bb',
  roadEdge: '#a8a094',
  water: '#3f96c4',
  waterDeep: '#2a6f96',
  waterShore: '#8fd0e8',
  ground: '#cdbf9a',
  groundLine: '#b3a67f',
  court: '#4fa08e',
  courtLine: '#f2efe4',
  footprint: '#8d8a86',
  side: '#6e6b67',
  sideDark: '#54514d',
  shadow: '#3a4a3f',
  roofHall: '#7a8899',
  roofGym: '#a8463c',
  roofOffice: '#8a6f4d',
  roofDorm: '#6d7f9c',
  roofHouse: '#b58a45',
  roofGate: '#4d4d4d',
  roofStation: '#9a9488',
  trunk: '#5a3f28',
  pineDark: '#245c33',
  pineMid: '#2f7a3f',
  pineLight: '#4f9e52',
  duckBody: '#f2efe4',
  duckBeak: '#e8a83a',
  terrace: '#8a6a45',
  windowGlass: '#e6ebf0',
  corridor: '#c9cfd6',
  corridorRail: '#8f979e',
  stairTread: '#ddd6c2',
  stairRail: '#7c7668',
  wallStone: '#9b968b',
  wallTop: '#c9c3b4',
  hatch: '#b03a2e',
  hatchEdge: '#7e2a22',
  chevron: '#f5f2e8',
  ripple: '#bfe3f2',
  reed: '#3f7a3a',
  busBody: '#b34a3f',
  busGlass: '#dfe7ee',
  shelterRoof: '#4d4d4d',
  gatePost: '#3a3a3a',
  statueStone: '#a9a49a',
  statueBronze: '#6f5a2e',
  aedWhite: '#ffffff',
  aedRed: '#c0392b',
  rackLine: '#4d4d4d',
  rotaryAsphalt: '#7d7c76',
  net: '#2f3b33',
} as const

/** Base 2.5D side-wall height; larger buildings get taller sides (see sideHeight). */
export const PDF_WORLD_SIDE_HEIGHT = 10

type Ctx = CanvasRenderingContext2D
export type PdfWorldView = { x: number; y: number; w: number; h: number }

const MAX_LABEL_WIDTH = 220

/** Per-building roof colors (barrier-free block colors / watercolor roofs). */
const ROOF_ACCENT: Record<string, string> = {
  kappa: '#5f7ea6',
  epsilon: '#6688ab',
  iota: '#5a789e',
  omicron: '#6d8cae',
  lambda: '#75879b',
  theta: '#6e8296',
  delta: '#7b8ea2',
  tau: '#71849a',
  psi: '#8a8272',
  phi: '#93897a',
  gamma: '#7f7a6e',
  sigma: '#857c68',
  mu: '#5c6f86',
  lounge: '#a08c5b',
  omega: '#6e7683',
  alpha: '#77828e',
  nu: '#8b8fa3',
  zeta: '#7f8496',
  'sfc-iv': '#5a6e7f',
  beta: '#6b7c8c',
  'junior-high': '#9a8a6a',
  archery: '#a8463c',
  dormitory: '#6d7f9c',
  'h-village': '#b58a45',
  seminar: '#7d8a99',
  nursing: '#8a6f4d',
}

/** Small decor markers drawn by id; never solid building masses. */
const DECOR_IDS = new Set(['statue', 'aed-alpha'])

/** Solid structures that get footprint + side wall + roof. Pond/grounds/courts,
 *  stations/gates (custom-drawn below) and small decor markers excluded. */
function isSolid(b: PdfBuilding): boolean {
  if (DECOR_IDS.has(b.id)) return false
  return (
    b.kind === 'hall' ||
    b.kind === 'gym' ||
    b.kind === 'office' ||
    b.kind === 'dorm' ||
    b.kind === 'house'
  )
}

function roofColor(b: PdfBuilding): string {
  const accent = ROOF_ACCENT[b.id]
  if (accent) return accent
  switch (b.kind) {
    case 'hall':
      return PDF_WORLD_PALETTE.roofHall
    case 'gym':
      return PDF_WORLD_PALETTE.roofGym
    case 'office':
      return PDF_WORLD_PALETTE.roofOffice
    case 'dorm':
      return PDF_WORLD_PALETTE.roofDorm
    case 'house':
      return PDF_WORLD_PALETTE.roofHouse
    case 'gate':
      return PDF_WORLD_PALETTE.roofGate
    case 'station':
      return PDF_WORLD_PALETTE.roofStation
  }
  return PDF_WORLD_PALETTE.footprint
}

/** Side-wall height scaled by building size (proxy for storey height). */
function sideHeight(b: PdfBuilding): number {
  return Math.min(22, PDF_WORLD_SIDE_HEIGHT + Math.floor(Math.max(b.w, b.h) / 60))
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function byId(id: string): PdfBuilding | undefined {
  return PDF_WORLD.buildings.find((b) => b.id === id)
}

// Curved ring road around the central plateau (gentle slope loop). Uphill
// direction runs counter-clockwise from the south gate side; chevrons mark it.
const RING = { cx: 1300, cy: 1080, rx: 640, ry: 600, w: 48 } as const

// Straight connectors so every district stays reachable on foot.
const ROADS = [
  { x: 330, y: 440, w: 60, h: 1500 },
  { x: 300, y: 1840, w: 1300, h: 56 },
  { x: 1810, y: 1500, w: 50, h: 500 },
  { x: 1700, y: 380, w: 60, h: 220 },
] as const

function pointOnRing(x: number, y: number, pad: number): boolean {
  const dx = (x - RING.cx) / RING.rx
  const dy = (y - RING.cy) / RING.ry
  const r = Math.sqrt(dx * dx + dy * dy)
  return Math.abs(r - 1) * Math.min(RING.rx, RING.ry) <= RING.w / 2 + pad
}

function pointOnRoad(x: number, y: number): boolean {
  if (pointOnRing(x, y, 4)) return true
  return ROADS.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)
}

function pointInBuilding(x: number, y: number, pad: number): boolean {
  return PDF_WORLD.buildings.some(
    (b) => x >= b.x - pad && x < b.x + b.w + pad && y >= b.y - pad && y < b.y + b.h + pad,
  )
}

function drawGround(ctx: Ctx): void {
  ctx.fillStyle = PDF_WORLD_PALETTE.grass
  ctx.fillRect(0, 0, PDF_WORLD.mapW, PDF_WORLD.mapH)
  const rng = mulberry32(0x90df)
  ctx.fillStyle = PDF_WORLD_PALETTE.grassDark
  for (let i = 0; i < 900; i += 1) {
    ctx.fillRect(Math.floor(rng() * PDF_WORLD.mapW), Math.floor(rng() * PDF_WORLD.mapH), 3, 2)
  }
}

function traceRing(ctx: Ctx, grow: number): void {
  ctx.beginPath()
  ctx.ellipse(RING.cx, RING.cy, RING.rx + grow, RING.ry + grow, 0, 0, Math.PI * 2)
  ctx.ellipse(RING.cx, RING.cy, RING.rx - grow, RING.ry - grow, 0, 0, Math.PI * 2)
}

function drawChevrons(ctx: Ctx): void {
  ctx.fillStyle = PDF_WORLD_PALETTE.chevron
  for (let k = 0; k < 8; k += 1) {
    const a = (k * Math.PI) / 4 + Math.PI / 8
    const px = RING.cx + Math.cos(a) * RING.rx
    const py = RING.cy + Math.sin(a) * RING.ry
    let tx = -RING.rx * Math.sin(a)
    let ty = RING.ry * Math.cos(a)
    const len = Math.hypot(tx, ty) || 1
    tx /= len
    ty /= len
    const nx = -ty
    const ny = tx
    ctx.beginPath()
    ctx.moveTo(px + tx * 16, py + ty * 16)
    ctx.lineTo(px - tx * 6 + nx * 9, py - ty * 6 + ny * 9)
    ctx.lineTo(px - tx * 6 - nx * 9, py - ty * 6 - ny * 9)
    ctx.closePath()
    ctx.fill()
  }
}

function drawRoads(ctx: Ctx): void {
  for (const r of ROADS) {
    ctx.fillStyle = PDF_WORLD_PALETTE.road
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.fillStyle = PDF_WORLD_PALETTE.roadEdge
    if (r.w > r.h) {
      ctx.fillRect(r.x, r.y, r.w, 2)
      ctx.fillRect(r.x, r.y + r.h - 2, r.w, 2)
    } else {
      ctx.fillRect(r.x, r.y, 2, r.h)
      ctx.fillRect(r.x + r.w - 2, r.y, 2, r.h)
    }
  }
  if (typeof ctx.ellipse === 'function') {
    ctx.fillStyle = PDF_WORLD_PALETTE.roadEdge
    traceRing(ctx, RING.w / 2 + 3)
    ctx.fill('evenodd')
    ctx.fillStyle = PDF_WORLD_PALETTE.road
    traceRing(ctx, RING.w / 2)
    ctx.fill('evenodd')
    drawChevrons(ctx)
  }
}

type Rect = { x: number; y: number; w: number; h: number }

/** Blocker rects that match no building footprint: step walls + steep slopes. */
function terrainRects(): Rect[] {
  const out: Rect[] = []
  for (const r of PDF_WORLD.blockers) {
    const isBuilding = PDF_WORLD.buildings.some(
      (b) => b.x === r.x && b.y === r.y && b.w === r.w && b.h === r.h,
    )
    if (!isBuilding) out.push({ x: r.x, y: r.y, w: r.w, h: r.h })
  }
  return out
}

/** Walkable stair bands: gaps between step-wall segments on the same line. */
function stairGaps(): Rect[] {
  const walls = terrainRects()
    .filter((r) => r.h <= 20)
    .sort((a, b) => a.y - b.y || a.x - b.x)
  const gaps: Rect[] = []
  for (let i = 1; i < walls.length; i += 1) {
    const prev = walls[i - 1]
    const cur = walls[i]
    if (Math.abs(cur.y - prev.y) > 4) continue
    const start = prev.x + prev.w
    const end = cur.x
    if (end - start >= 24) {
      gaps.push({ x: start, y: Math.min(prev.y, cur.y) - 6, w: end - start, h: prev.h + 12 })
    }
  }
  return gaps
}

function drawTerrain(ctx: Ctx): void {
  for (const r of terrainRects()) {
    if (r.h <= 20) {
      // Low stone step wall (the 1.8m plateau edge).
      ctx.fillStyle = PDF_WORLD_PALETTE.wallStone
      ctx.fillRect(r.x, r.y, r.w, r.h)
      ctx.fillStyle = PDF_WORLD_PALETTE.wallTop
      ctx.fillRect(r.x, r.y, r.w, 3)
      continue
    }
    // Steep slope: wheelchair-difficult, no entry — hatched red.
    ctx.fillStyle = PDF_WORLD_PALETTE.hatchEdge
    ctx.fillRect(r.x, r.y, r.w, 2)
    ctx.fillRect(r.x, r.y + r.h - 2, r.w, 2)
    ctx.fillRect(r.x, r.y, 2, r.h)
    ctx.fillRect(r.x + r.w - 2, r.y, 2, r.h)
    ctx.save()
    ctx.beginPath()
    ctx.rect(r.x, r.y, r.w, r.h)
    ctx.clip()
    ctx.translate(r.x + r.w / 2, r.y + r.h / 2)
    ctx.rotate(-Math.PI / 4)
    ctx.fillStyle = PDF_WORLD_PALETTE.hatch
    const span = r.w + r.h
    for (let yy = -span; yy < span; yy += 16) {
      ctx.fillRect(-span, yy, span * 2, 4)
    }
    ctx.restore()
  }
  for (const g of stairGaps()) {
    // Walkable stair band: light treads with side rails.
    ctx.fillStyle = PDF_WORLD_PALETTE.stairTread
    ctx.fillRect(g.x, g.y, g.w, g.h)
    ctx.fillStyle = PDF_WORLD_PALETTE.stairRail
    for (let ty = g.y + 3; ty < g.y + g.h - 2; ty += 7) {
      ctx.fillRect(g.x + 3, ty, g.w - 6, 2)
    }
    ctx.fillRect(g.x, g.y, 2, g.h)
    ctx.fillRect(g.x + g.w - 2, g.y, 2, g.h)
  }
}

function drawDuck(ctx: Ctx, x: number, y: number, flip: boolean): void {
  const dir = flip ? -1 : 1
  ctx.fillStyle = PDF_WORLD_PALETTE.duckBody
  ctx.beginPath()
  ctx.ellipse(x, y, 9, 6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x + dir * 8, y - 5, 4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = PDF_WORLD_PALETTE.duckBeak
  ctx.fillRect(x + dir * 11, y - 6, 3, 2)
}

function drawPond(ctx: Ctx): void {
  const pond = PDF_WORLD.buildings.find((b) => b.kind === 'pond')
  if (!pond) return
  ctx.fillStyle = PDF_WORLD_PALETTE.waterDeep
  ctx.fillRect(pond.x, pond.y, pond.w, pond.h)
  ctx.fillStyle = PDF_WORLD_PALETTE.water
  ctx.fillRect(pond.x + 8, pond.y + 8, pond.w - 16, pond.h - 16)
  ctx.fillStyle = PDF_WORLD_PALETTE.waterShore
  ctx.fillRect(pond.x, pond.y, pond.w, 4)
  ctx.fillRect(pond.x, pond.y + pond.h - 4, pond.w, 4)
  ctx.fillRect(pond.x, pond.y, 4, pond.h)
  ctx.fillRect(pond.x + pond.w - 4, pond.y, 4, pond.h)
  // Ripples.
  ctx.fillStyle = PDF_WORLD_PALETTE.ripple
  const ripples: Array<[number, number]> = [
    [40, 60],
    [110, 200],
    [60, 300],
    [120, 340],
    [80, 240],
  ]
  for (const [ox, oy] of ripples) {
    ctx.fillRect(pond.x + ox, pond.y + oy, 22, 2)
  }
  // Reeds on the north and west shores.
  ctx.fillStyle = PDF_WORLD_PALETTE.reed
  for (let i = 0; i < 6; i += 1) {
    ctx.fillRect(pond.x + 14 + i * 28, pond.y + 2, 3, 14)
    ctx.fillRect(pond.x + 2, pond.y + 20 + i * 60, 12, 3)
  }
  // Kamoike Terrace hint: small wooden deck on the south shore.
  ctx.fillStyle = PDF_WORLD_PALETTE.terrace
  ctx.fillRect(pond.x + pond.w / 2 - 40, pond.y + pond.h - 2, 80, 14)
  // Ducks on the water.
  drawDuck(ctx, pond.x + 70, pond.y + 80, false)
  drawDuck(ctx, pond.x + 130, pond.y + 120, true)
  drawDuck(ctx, pond.x + 90, pond.y + 150, false)
}

function drawGrounds(ctx: Ctx): void {
  for (const b of PDF_WORLD.buildings) {
    if (b.kind !== 'ground' || b.id === 'bike-parking') continue
    ctx.fillStyle = PDF_WORLD_PALETTE.ground
    ctx.fillRect(b.x, b.y, b.w, b.h)
    // Mowed stripes.
    ctx.globalAlpha = 0.08
    ctx.fillStyle = PDF_WORLD_PALETTE.shadow
    for (let sy = b.y; sy < b.y + b.h; sy += 36) {
      ctx.fillRect(b.x, sy, b.w, 18)
    }
    ctx.globalAlpha = 1
    // White boundary + halfway line.
    ctx.fillStyle = PDF_WORLD_PALETTE.groundLine
    ctx.fillRect(b.x, b.y, b.w, 3)
    ctx.fillRect(b.x, b.y + b.h - 3, b.w, 3)
    ctx.fillRect(b.x, b.y, 3, b.h)
    ctx.fillRect(b.x + b.w - 3, b.y, 3, b.h)
    ctx.fillStyle = PDF_WORLD_PALETTE.courtLine
    ctx.fillRect(b.x + 6, b.y + Math.floor(b.h / 2) - 1, b.w - 12, 2)
  }
}

function drawCourts(ctx: Ctx): void {
  for (const b of PDF_WORLD.buildings) {
    if (b.kind !== 'court') continue
    ctx.fillStyle = PDF_WORLD_PALETTE.court
    ctx.fillRect(b.x, b.y, b.w, b.h)
    // Three lined tennis courts side by side, each with a net band.
    const cols = 3
    const cw = Math.floor(b.w / cols)
    for (let c = 0; c < cols; c += 1) {
      const cx = b.x + c * cw + 5
      const iw = cw - 10
      const cy = b.y + 8
      const ih = b.h - 16
      ctx.fillStyle = PDF_WORLD_PALETTE.courtLine
      ctx.fillRect(cx, cy, iw, 2)
      ctx.fillRect(cx, cy + ih - 2, iw, 2)
      ctx.fillRect(cx, cy, 2, ih)
      ctx.fillRect(cx + iw - 2, cy, 2, ih)
      ctx.fillRect(cx + 4, cy + Math.floor(ih / 2) - 1, iw - 8, 2)
      ctx.fillStyle = PDF_WORLD_PALETTE.net
      ctx.fillRect(cx + 2, cy + Math.floor(ih / 2) - 3, iw - 4, 6)
    }
  }
}

function drawFootprints(ctx: Ctx): void {
  for (const b of PDF_WORLD.buildings) {
    if (!isSolid(b)) continue
    ctx.globalAlpha = 0.22
    ctx.fillStyle = PDF_WORLD_PALETTE.shadow
    ctx.fillRect(b.x + 7, b.y + 9, b.w, b.h)
    ctx.globalAlpha = 1
    ctx.fillStyle = PDF_WORLD_PALETTE.footprint
    ctx.fillRect(b.x, b.y, b.w, b.h)
  }
  ctx.globalAlpha = 1
}

function drawSides(ctx: Ctx): void {
  // South-facing side walls only; never part of collision.
  for (const b of PDF_WORLD.buildings) {
    if (!isSolid(b)) continue
    const h = sideHeight(b)
    ctx.fillStyle = PDF_WORLD_PALETTE.side
    ctx.fillRect(b.x, b.y + b.h, b.w, h)
    ctx.fillStyle = PDF_WORLD_PALETTE.sideDark
    ctx.fillRect(b.x, b.y + b.h + h - 2, b.w, 2)
  }
}

function drawCorridor(ctx: Ctx, b: PdfBuilding): void {
  if (b.kind !== 'hall' || b.w < 150) return
  const cy = b.y + Math.floor(b.h / 2)
  ctx.fillStyle = PDF_WORLD_PALETTE.corridor
  ctx.fillRect(b.x + 6, cy - 6, b.w - 12, 12)
  ctx.fillStyle = PDF_WORLD_PALETTE.corridorRail
  ctx.fillRect(b.x + 6, cy - 6, b.w - 12, 2)
  ctx.fillRect(b.x + 6, cy + 4, b.w - 12, 2)
}

function drawWindows(ctx: Ctx, b: PdfBuilding): void {
  if (b.w < 70) return
  const cols = Math.floor((b.w - 20) / 20)
  if (cols <= 0) return
  ctx.fillStyle = PDF_WORLD_PALETTE.windowGlass
  for (let r = 0; r < 2; r += 1) {
    const wy = b.y + 14 + r * 24
    if (wy + 8 > b.y + b.h - 10) break
    for (let c = 0; c < cols; c += 1) {
      ctx.fillRect(b.x + 12 + c * 20, wy, 10, 8)
    }
  }
}

function drawBridges(ctx: Ctx): void {
  // 2F corridors bridging adjacent halls in the same row.
  const halls = PDF_WORLD.buildings.filter((b) => b.kind === 'hall' && isSolid(b))
  const rows = [...halls].sort((a, b) => a.y - b.y || a.x - b.x)
  for (let i = 1; i < rows.length; i += 1) {
    const prev = rows[i - 1]
    const cur = rows[i]
    if (Math.abs(cur.y - prev.y) > 40) continue
    if (cur.x < prev.x + prev.w) continue
    const gap = cur.x - (prev.x + prev.w)
    if (gap <= 0 || gap > 80) continue
    const top = Math.max(prev.y, cur.y) + 10
    const bottom = Math.min(prev.y + prev.h, cur.y + cur.h) - 10
    if (bottom - top < 16) continue
    const cy = Math.floor((top + bottom) / 2)
    ctx.fillStyle = PDF_WORLD_PALETTE.corridor
    ctx.fillRect(prev.x + prev.w, cy - 6, gap, 12)
    ctx.fillStyle = PDF_WORLD_PALETTE.corridorRail
    ctx.fillRect(prev.x + prev.w, cy - 6, gap, 2)
    ctx.fillRect(prev.x + prev.w, cy + 4, gap, 2)
  }
}

function drawRoofs(ctx: Ctx): void {
  for (const b of PDF_WORLD.buildings) {
    if (!isSolid(b)) continue
    ctx.fillStyle = roofColor(b)
    const ix = b.x + 4
    const iy = b.y + 4
    const iw = Math.max(1, b.w - 8)
    const ih = Math.max(1, b.h - 8)
    ctx.fillRect(ix, iy, iw, ih)
    ctx.globalAlpha = 0.18
    ctx.fillStyle = PDF_WORLD_PALETTE.shadow
    ctx.fillRect(ix, iy + Math.floor(ih * 0.6), iw, ih - Math.floor(ih * 0.6))
    ctx.globalAlpha = 1
    drawCorridor(ctx, b)
    drawWindows(ctx, b)
  }
  drawBridges(ctx)
}

function drawBus(ctx: Ctx, x: number, y: number): void {
  ctx.fillStyle = PDF_WORLD_PALETTE.busBody
  ctx.fillRect(x, y, 48, 16)
  ctx.fillStyle = PDF_WORLD_PALETTE.busGlass
  ctx.fillRect(x + 4, y + 3, 40, 5)
}

function drawSmallObjects(ctx: Ctx): void {
  const rotary = byId('bus-rotary')
  if (rotary) {
    ctx.fillStyle = PDF_WORLD_PALETTE.rotaryAsphalt
    ctx.fillRect(rotary.x + 4, rotary.y + 4, rotary.w - 8, rotary.h - 8)
    ctx.fillStyle = PDF_WORLD_PALETTE.courtLine
    for (let dx = rotary.x + 12; dx < rotary.x + rotary.w - 12; dx += 24) {
      ctx.fillRect(dx, rotary.y + Math.floor(rotary.h / 2) - 1, 12, 2)
    }
    drawBus(ctx, rotary.x + 24, rotary.y + 18)
    drawBus(ctx, rotary.x + 140, rotary.y + rotary.h - 40)
  }
  const stop = byId('bus-stop')
  if (stop) {
    const sx = stop.x + 12
    const sy = stop.y + 4
    ctx.fillStyle = PDF_WORLD_PALETTE.shelterRoof
    ctx.fillRect(sx, sy, 100, 8)
    ctx.fillStyle = PDF_WORLD_PALETTE.gatePost
    ctx.fillRect(sx + 4, sy + 8, 4, 22)
    ctx.fillRect(sx + 48, sy + 8, 4, 22)
    ctx.fillRect(sx + 92, sy + 8, 4, 22)
    ctx.fillRect(stop.x + stop.w - 12, stop.y + 4, 3, 26)
    ctx.fillStyle = PDF_WORLD_PALETTE.busGlass
    ctx.fillRect(stop.x + stop.w - 18, stop.y + 2, 12, 8)
  }
  for (const id of ['north-gate', 'south-gate']) {
    const g = byId(id)
    if (!g) continue
    ctx.fillStyle = PDF_WORLD_PALETTE.gatePost
    ctx.fillRect(g.x + 8, g.y + Math.floor(g.h / 2) - 10, 8, 20)
    ctx.fillRect(g.x + g.w - 16, g.y + Math.floor(g.h / 2) - 10, 8, 20)
    ctx.fillRect(g.x + 8, g.y + Math.floor(g.h / 2) - 12, g.w - 16, 4)
  }
  const bike = byId('bike-parking')
  if (bike) {
    ctx.fillStyle = PDF_WORLD_PALETTE.rotaryAsphalt
    ctx.fillRect(bike.x + 2, bike.y + 2, bike.w - 4, bike.h - 4)
    ctx.fillStyle = PDF_WORLD_PALETTE.rackLine
    ctx.fillRect(bike.x + 8, bike.y + 12, bike.w - 16, 3)
    ctx.fillRect(bike.x + 8, bike.y + bike.h - 15, bike.w - 16, 3)
    for (let i = 0; i < 8; i += 1) {
      const bx = bike.x + 12 + i * 14
      if (bx + 4 > bike.x + bike.w - 8) break
      ctx.fillRect(bx, bike.y + 15, 4, bike.h - 30)
    }
  }
  const statue = byId('statue')
  if (statue) {
    const cx = statue.x + Math.floor(statue.w / 2)
    ctx.fillStyle = PDF_WORLD_PALETTE.statueStone
    ctx.fillRect(cx - 9, statue.y + statue.h - 10, 18, 10)
    ctx.fillStyle = PDF_WORLD_PALETTE.statueBronze
    ctx.fillRect(cx - 3, statue.y + statue.h - 24, 7, 14)
    ctx.fillRect(cx - 3, statue.y + statue.h - 31, 7, 7)
  }
  const aed = byId('aed-alpha')
  if (aed) {
    const cx = aed.x + Math.floor(aed.w / 2)
    const cy = aed.y + Math.floor(aed.h / 2)
    ctx.fillStyle = PDF_WORLD_PALETTE.aedWhite
    ctx.fillRect(cx - 6, cy - 6, 12, 12)
    ctx.fillStyle = PDF_WORLD_PALETTE.aedRed
    ctx.fillRect(cx - 4, cy - 1, 8, 3)
    ctx.fillRect(cx - 1, cy - 4, 3, 8)
  }
}

function drawPine(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.fillStyle = PDF_WORLD_PALETTE.trunk
  ctx.fillRect(x - 2, y, 4, 8)
  ctx.fillStyle = PDF_WORLD_PALETTE.pineDark
  ctx.beginPath()
  ctx.moveTo(x, y - s * 2)
  ctx.lineTo(x - s, y)
  ctx.lineTo(x + s, y)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = PDF_WORLD_PALETTE.pineMid
  ctx.beginPath()
  ctx.moveTo(x, y - s * 2 - 6)
  ctx.lineTo(x - s + 3, y - 8)
  ctx.lineTo(x + s - 3, y - 8)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = PDF_WORLD_PALETTE.pineLight
  ctx.beginPath()
  ctx.moveTo(x, y - s * 2 - 10)
  ctx.lineTo(x - s + 6, y - 16)
  ctx.lineTo(x + s - 6, y - 16)
  ctx.closePath()
  ctx.fill()
}

function drawTrees(ctx: Ctx): void {
  const rng = mulberry32(0x771e)
  // West forest band.
  for (let ty = 180; ty < 1650; ty += 78) {
    for (let tx = 24; tx < 150; tx += 64) {
      const jx = tx + Math.floor(rng() * 20)
      const jy = ty + Math.floor(rng() * 24)
      if (pointOnRoad(jx, jy)) continue
      if (pointInBuilding(jx, jy, 20)) continue
      drawPine(ctx, jx, jy, 11 + Math.floor(rng() * 5))
    }
  }
  // Pine rows lining the ring road.
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 40) {
    const px = RING.cx + Math.cos(a) * (RING.rx + 70) + Math.floor(rng() * 16)
    const py = RING.cy + Math.sin(a) * (RING.ry + 70) + Math.floor(rng() * 16)
    if (pointOnRoad(px, py)) continue
    if (pointInBuilding(px, py, 24)) continue
    drawPine(ctx, px, py, 12 + Math.floor(rng() * 5))
  }
  // Pond-side row west of the water.
  const pond = byId('kamoike')
  if (pond) {
    for (let py = pond.y + 20; py < pond.y + pond.h - 10; py += 64) {
      const px = pond.x - 36 + Math.floor(rng() * 10)
      if (pointOnRoad(px, py)) continue
      if (pointInBuilding(px, py, 20)) continue
      drawPine(ctx, px, py, 12 + Math.floor(rng() * 4))
    }
  }
}

/** World-style 2.5D base render. Fixed draw order, flat fills only. */
export function drawPdfWorldBase(ctx: CanvasRenderingContext2D): void {
  ctx.save()
  ctx.globalAlpha = 1
  drawGround(ctx)
  drawRoads(ctx)
  drawTerrain(ctx)
  drawPond(ctx)
  drawGrounds(ctx)
  drawCourts(ctx)
  drawFootprints(ctx)
  drawSides(ctx)
  drawRoofs(ctx)
  drawSmallObjects(ctx)
  drawTrees(ctx)
  ctx.restore()
}

function truncateToWidth(ctx: Ctx, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let out = text
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1)
  }
  return `${out}…`
}

/** Labels for the visible view only; long JP/EN names truncated to a max width. */
export function drawPdfWorldLabels(
  ctx: CanvasRenderingContext2D,
  view: { x: number; y: number; w: number; h: number },
): void {
  ctx.save()
  ctx.font = '600 20px system-ui'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const label of PDF_WORLD.labels) {
    if (label.x < view.x || label.x > view.x + view.w) continue
    if (label.y < view.y || label.y > view.y + view.h) continue
    const text = truncateToWidth(ctx, label.text, MAX_LABEL_WIDTH)
    const w = Math.min(ctx.measureText(text).width, MAX_LABEL_WIDTH)
    ctx.globalAlpha = 0.85
    ctx.fillStyle = '#1e2a5a'
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath()
      ctx.roundRect(label.x - w / 2 - 6, label.y - 11, w + 12, 22, 6)
      ctx.fill()
    } else {
      ctx.fillRect(label.x - w / 2 - 6, label.y - 11, w + 12, 22)
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = '#ffffff'
    ctx.fillText(text, label.x, label.y)
  }
  ctx.restore()
}

/** Area name at a map point: building footprint name, else nearest label. */
export function pdfWorldAreaAt(x: number, y: number): string {
  for (const b of PDF_WORLD.buildings) {
    if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) {
      return b.nameJa
    }
  }
  let best: string | null = null
  let bestD = Infinity
  for (const label of PDF_WORLD.labels) {
    const d = Math.hypot(x - label.x, y - label.y)
    if (d < bestD) {
      bestD = d
      best = label.text
    }
  }
  if (!best || bestD > 600) return 'SFC周辺'
  return best
}
