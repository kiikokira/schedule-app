// 屋内フロアの描画。DOM非依存、CanvasRenderingContext2Dのみを受け取る。
// 床・壁・家具・階段・EV・扉を8単位のタイルで描き、部屋名は別関数で重ねる。

import type { FurnitureDef, InteriorFloor, PortalDef, RoomDef } from './sfcInterior'

type Ctx = CanvasRenderingContext2D

export const INTERIOR_PALETTE = {
  wood: '#a9743f',
  woodAlt: '#b7824a',
  woodSeam: '#8b5c30',
  carpet: '#4f7f5a',
  carpetAlt: '#598a63',
  tile: '#c9cdd4',
  tileAlt: '#d3d7dd',
  concrete: '#b4b7bb',
  concreteAlt: '#bdc0c4',
  wall: '#39404d',
  wallTop: '#6b7280',
  wallShadow: '#242a34',
  shelf: '#8a5a33',
  shelfBack: '#6f4526',
  book1: '#c2410c',
  book2: '#1d4ed8',
  book3: '#15803d',
  book4: '#a16207',
  table: '#c9a06a',
  tableEdge: '#9a7442',
  chair: '#4b5563',
  desk: '#9aa3af',
  deskEdge: '#6b7280',
  counter: '#7b8794',
  counterTop: '#a8b3bf',
  sofa: '#5b6b8c',
  sofaDark: '#44526e',
  pc: '#2b3446',
  screen: '#e5e7eb',
  avSeat: '#7f1d1d',
  avSeatDark: '#5f1414',
  stage: '#5b4636',
  plant: '#2f7a3f',
  pot: '#8a5a33',
  toilet: '#93c5fd',
  printer: '#e5e7eb',
  printerDark: '#9ca3af',
  console: '#374151',
  consoleLight: '#6b7280',
  booth: '#cbd5e1',
  rack: '#1f2937',
  stairs: '#b8b2a6',
  stairsDark: '#8f897e',
  elevator: '#9ca3af',
  elevatorDark: '#6b7280',
  exit: '#22c55e',
  exitDark: '#15803d',
  labelBg: '#1e2a5a',
  labelText: '#ffffff',
} as const

const FLOOR_COLORS: ReadonlyArray<{ base: string; alt: string }> = [
  { base: INTERIOR_PALETTE.concrete, alt: INTERIOR_PALETTE.concreteAlt },
  { base: INTERIOR_PALETTE.wood, alt: INTERIOR_PALETTE.woodAlt },
  { base: INTERIOR_PALETTE.carpet, alt: INTERIOR_PALETTE.carpetAlt },
  { base: INTERIOR_PALETTE.tile, alt: INTERIOR_PALETTE.tileAlt },
  { base: INTERIOR_PALETTE.concrete, alt: INTERIOR_PALETTE.concreteAlt },
]

const BOOKS: ReadonlyArray<string> = [
  INTERIOR_PALETTE.book1,
  INTERIOR_PALETTE.book2,
  INTERIOR_PALETTE.book3,
  INTERIOR_PALETTE.book4,
]

function box(ctx: Ctx, color: string, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
}

function drawFurniture(ctx: Ctx, item: FurnitureDef, cell: number): void {
  const x = item.x * cell
  const y = item.y * cell
  const w = item.w * cell
  const h = item.h * cell
  const half = cell / 2

  switch (item.kind) {
    case 'shelf': {
      box(ctx, INTERIOR_PALETTE.shelfBack, x, y, w, h)
      const cols = Math.max(1, Math.round(w / 3))
      for (let i = 0; i < cols; i += 1) {
        const bw = w / cols
        box(ctx, BOOKS[i % BOOKS.length], x + i * bw + 0.5, y + 1, bw - 1, h - 2)
      }
      box(ctx, INTERIOR_PALETTE.shelf, x, y, w, 1.5)
      break
    }
    case 'table': {
      box(ctx, INTERIOR_PALETTE.table, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.tableEdge, x, y + h - 1.5, w, 1.5)
      break
    }
    case 'chair': {
      box(ctx, INTERIOR_PALETTE.chair, x + 1, y + 1, w - 2, h - 2)
      break
    }
    case 'desk': {
      box(ctx, INTERIOR_PALETTE.desk, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.deskEdge, x, y + h - 2, w, 2)
      break
    }
    case 'counter': {
      box(ctx, INTERIOR_PALETTE.counter, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.counterTop, x, y, w, Math.max(1.5, h * 0.25))
      break
    }
    case 'sofa': {
      box(ctx, INTERIOR_PALETTE.sofa, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.sofaDark, x, y, w, Math.max(2, h * 0.3))
      box(ctx, INTERIOR_PALETTE.sofaDark, x, y, Math.max(2, w * 0.08), h)
      box(ctx, INTERIOR_PALETTE.sofaDark, x + w - Math.max(2, w * 0.08), y, Math.max(2, w * 0.08), h)
      break
    }
    case 'pc': {
      box(ctx, INTERIOR_PALETTE.pc, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.screen, x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h * 0.5))
      break
    }
    case 'av-seat': {
      box(ctx, INTERIOR_PALETTE.avSeat, x, y, w, h)
      const rows = Math.max(1, Math.round(h / 3))
      for (let i = 0; i < rows; i += 1) {
        box(ctx, INTERIOR_PALETTE.avSeatDark, x + 0.5, y + (i + 1) * (h / rows) - 1, w - 1, 1)
      }
      break
    }
    case 'stage': {
      box(ctx, INTERIOR_PALETTE.stage, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.stairsDark, x, y + h - 2, w, 1)
      box(ctx, INTERIOR_PALETTE.stairsDark, x, y + h - 4, w, 1)
      break
    }
    case 'plant': {
      box(ctx, INTERIOR_PALETTE.pot, x + half * 0.6, y + h * 0.6, w * 0.4, h * 0.35)
      ctx.fillStyle = INTERIOR_PALETTE.plant
      ctx.beginPath()
      ctx.arc(x + w / 2, y + h * 0.4, Math.min(w, h) * 0.35, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'toilet': {
      box(ctx, INTERIOR_PALETTE.toilet, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.printerDark, x, y + h / 2 - 0.5, w, 1)
      box(ctx, INTERIOR_PALETTE.printerDark, x + w / 2 - 0.5, y, 1, h)
      break
    }
    case 'printer': {
      box(ctx, INTERIOR_PALETTE.printer, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.printerDark, x + 1, y + 1, w - 2, h * 0.4)
      break
    }
    case 'console': {
      box(ctx, INTERIOR_PALETTE.console, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.consoleLight, x + 1, y + h * 0.5, w - 2, 1.5)
      break
    }
    case 'booth': {
      box(ctx, INTERIOR_PALETTE.booth, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.deskEdge, x, y, 1, h)
      box(ctx, INTERIOR_PALETTE.deskEdge, x + w - 1, y, 1, h)
      break
    }
    case 'screen': {
      box(ctx, INTERIOR_PALETTE.screen, x, y, w, h)
      box(ctx, INTERIOR_PALETTE.deskEdge, x, y, w, 1)
      break
    }
    case 'rack': {
      box(ctx, INTERIOR_PALETTE.rack, x, y, w, h)
      const rows = Math.max(1, Math.round(h / 4))
      for (let i = 0; i < rows; i += 1) {
        box(ctx, INTERIOR_PALETTE.consoleLight, x + 1, y + (i + 0.5) * (h / rows), w - 2, 1)
      }
      break
    }
    default: {
      box(ctx, INTERIOR_PALETTE.desk, x, y, w, h)
    }
  }
}

function drawPortal(ctx: Ctx, portal: PortalDef, cell: number): void {
  const x = portal.x * cell
  const y = portal.y * cell
  const w = portal.w * cell
  const h = portal.h * cell

  if (portal.kind === 'elevator') {
    box(ctx, INTERIOR_PALETTE.elevator, x, y, w, h)
    box(ctx, INTERIOR_PALETTE.elevatorDark, x + w / 2 - 0.5, y, 1, h)
    box(ctx, INTERIOR_PALETTE.elevatorDark, x, y, w, 1)
    return
  }
  if (portal.kind === 'exit') {
    box(ctx, INTERIOR_PALETTE.exit, x, y, w, h)
    box(ctx, INTERIOR_PALETTE.exitDark, x, y, w, 1.5)
    box(ctx, INTERIOR_PALETTE.exitDark, x + w - 1.5, y, 1.5, h)
    return
  }

  // 階段: 段を描き、進行方向の矢印を重ねる。
  box(ctx, INTERIOR_PALETTE.stairs, x, y, w, h)
  const steps = 4
  for (let i = 1; i < steps; i += 1) {
    box(ctx, INTERIOR_PALETTE.stairsDark, x, y + (i * h) / steps, w, 0.8)
  }
  ctx.fillStyle = INTERIOR_PALETTE.exitDark
  ctx.beginPath()
  const cx = x + w / 2
  if (portal.kind === 'stairs-up') {
    ctx.moveTo(cx, y + 2)
    ctx.lineTo(cx - 2.5, y + 5)
    ctx.lineTo(cx + 2.5, y + 5)
  } else {
    ctx.moveTo(cx, y + h - 2)
    ctx.lineTo(cx - 2.5, y + h - 5)
    ctx.lineTo(cx + 2.5, y + h - 5)
  }
  ctx.closePath()
  ctx.fill()
}

export function drawInteriorBase(ctx: Ctx, floor: InteriorFloor): void {
  const cell = floor.cell
  const { cols, rows, walkable, walls, material } = floor

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c
      if (!walkable[i]) continue
      const palette = FLOOR_COLORS[material[i]] ?? FLOOR_COLORS[0]
      const alt = (c * 7 + r * 13) % 3 === 0
      box(ctx, alt ? palette.alt : palette.base, c * cell, r * cell, cell, cell)
      if (material[i] === 1) {
        box(ctx, INTERIOR_PALETTE.woodSeam, c * cell, r * cell + cell - 0.8, cell, 0.8)
      } else {
        box(ctx, palette.alt, c * cell, r * cell + cell - 0.6, cell, 0.6)
      }
    }
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i = r * cols + c
      if (!walls[i]) continue
      box(ctx, INTERIOR_PALETTE.wall, c * cell, r * cell, cell, cell)
      box(ctx, INTERIOR_PALETTE.wallShadow, c * cell, r * cell + cell - 1, cell, 1)
      const above = r > 0 && walls[i - cols]
      if (!above) box(ctx, INTERIOR_PALETTE.wallTop, c * cell, r * cell, cell, 2)
    }
  }

  for (const portal of floor.portals) drawPortal(ctx, portal, cell)
  for (const item of floor.furniture) drawFurniture(ctx, item, cell)
}

export function drawInteriorLabels(
  ctx: Ctx,
  floor: InteriorFloor,
  view: { x: number; y: number; w: number; h: number },
): void {
  const cell = floor.cell
  const margin = 12
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '600 5px system-ui'
  for (const room of floor.rooms as RoomDef[]) {
    const cx = (room.x + room.w / 2) * cell
    const cy = (room.y + room.h / 2) * cell
    if (
      cx < view.x - margin ||
      cx > view.x + view.w + margin ||
      cy < view.y - margin ||
      cy > view.y + view.h + margin
    ) {
      continue
    }
    const w = room.name.length * 5.2 + 4
    ctx.fillStyle = INTERIOR_PALETTE.labelBg
    ctx.fillRect(cx - w / 2, cy - 3.6, w, 7.2)
    ctx.fillStyle = INTERIOR_PALETTE.labelText
    ctx.fillText(room.name, cx, cy)
  }
}
