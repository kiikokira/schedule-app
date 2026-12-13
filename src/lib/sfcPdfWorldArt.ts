// pdf-campus (third outdoor map) world-style 2.5D rendering — Canvas2D, DOM-independent.
// House style follows `sfcGsiArt.ts`: flat fills only, no images/gradients.
// Draw order (fixed): ground → roads → pond → grounds → courts →
//   building footprints → building sides → roofs → trees.
// 2.5D side walls are 10px fixed, drawn SOUTH of the footprint rect, and are
// NEVER collidable (collision stays footprint-only in `sfcPdfWorldData.ts`).
// Labels are drawn in `drawPdfWorldLabels` only, for the visible view.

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
} as const

/** Fixed 2.5D side-wall height south of the footprint. Never part of collision. */
export const PDF_WORLD_SIDE_HEIGHT = 10

type Ctx = CanvasRenderingContext2D
export type PdfWorldView = { x: number; y: number; w: number; h: number }

const MAX_LABEL_WIDTH = 220

/** Solid structures that get footprint + side wall + roof. Pond/grounds/courts excluded. */
function isSolid(b: PdfBuilding): boolean {
  return (
    b.kind === 'hall' ||
    b.kind === 'gym' ||
    b.kind === 'office' ||
    b.kind === 'dorm' ||
    b.kind === 'house' ||
    b.kind === 'station' ||
    b.kind === 'gate'
  )
}

function roofColor(b: PdfBuilding): string {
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

// Roads cross the map so every district stays reachable on foot.
const ROADS = [
  { x: 1130, y: 0, w: 140, h: 1680 },
  { x: 0, y: 440, w: 2400, h: 90 },
  { x: 0, y: 1300, w: 2400, h: 60 },
  { x: 680, y: 700, w: 90, h: 600 },
] as const

function pointOnRoad(x: number, y: number): boolean {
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
    if (b.kind !== 'ground') continue
    ctx.fillStyle = PDF_WORLD_PALETTE.ground
    ctx.fillRect(b.x, b.y, b.w, b.h)
    ctx.fillStyle = PDF_WORLD_PALETTE.groundLine
    for (let ly = b.y + 20; ly < b.y + b.h; ly += 24) {
      ctx.fillRect(b.x + 6, ly, b.w - 12, 2)
    }
  }
}

function drawCourts(ctx: Ctx): void {
  for (const b of PDF_WORLD.buildings) {
    if (b.kind !== 'court') continue
    ctx.fillStyle = PDF_WORLD_PALETTE.court
    ctx.fillRect(b.x, b.y, b.w, b.h)
    ctx.fillStyle = PDF_WORLD_PALETTE.courtLine
    const cols = 3
    const rows = 2
    for (let c = 0; c <= cols; c += 1) {
      ctx.fillRect(b.x + Math.floor((b.w * c) / cols), b.y + 6, 2, b.h - 12)
    }
    for (let r = 0; r <= rows; r += 1) {
      ctx.fillRect(b.x + 6, b.y + Math.floor((b.h * r) / rows), b.w - 12, 2)
    }
  }
}

function drawFootprints(ctx: Ctx): void {
  for (const b of PDF_WORLD.buildings) {
    if (!isSolid(b)) continue
    ctx.globalAlpha = 0.25
    ctx.fillStyle = PDF_WORLD_PALETTE.shadow
    ctx.fillRect(b.x + 6, b.y + 8, b.w, b.h)
    ctx.globalAlpha = 1
    ctx.fillStyle = PDF_WORLD_PALETTE.footprint
    ctx.fillRect(b.x, b.y, b.w, b.h)
  }
  ctx.globalAlpha = 1
}

function drawSides(ctx: Ctx): void {
  // South-facing side walls only; never part of collision.
  ctx.fillStyle = PDF_WORLD_PALETTE.side
  for (const b of PDF_WORLD.buildings) {
    if (!isSolid(b)) continue
    ctx.fillRect(b.x, b.y + b.h, b.w, PDF_WORLD_SIDE_HEIGHT)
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
  // Triangular pines in rows, like the PDFs. Skip roads and building pads.
  const rows = [300, 420, 1000, 1250, 1500]
  const rng = mulberry32(0x771e)
  for (const ry of rows) {
    for (let x = 60; x < PDF_WORLD.mapW - 40; x += 90) {
      const jx = x + Math.floor(rng() * 24)
      const jy = ry + Math.floor(rng() * 16)
      if (pointOnRoad(jx, jy)) continue
      if (pointInBuilding(jx, jy, 24)) continue
      drawPine(ctx, jx, jy, 12 + Math.floor(rng() * 5))
    }
  }
}

/** World-style 2.5D base render. Fixed draw order, flat fills only. */
export function drawPdfWorldBase(ctx: CanvasRenderingContext2D): void {
  ctx.save()
  ctx.globalAlpha = 1
  drawGround(ctx)
  drawRoads(ctx)
  drawPond(ctx)
  drawGrounds(ctx)
  drawCourts(ctx)
  drawFootprints(ctx)
  drawSides(ctx)
  drawRoofs(ctx)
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
