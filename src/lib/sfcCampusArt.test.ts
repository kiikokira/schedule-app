import { describe, it, expect } from 'vitest'
import { CAMPUS_PALETTE, drawCampusBase, footprintRects, placeTrees } from './sfcCampusArt'
import { CAMPUS_LAYOUT } from './sfcCampusLayout'
import { cellAt, cellAtPoint, isBlockedCell, isRoadCell } from './sfcCampusGridQuery'

type Op = unknown[]

function recorder() {
  const ops: Op[] = []
  let fill = ''
  const ctx = new Proxy({}, {
    get(_target, key) {
      if (key === '__ops') return ops
      if (key === 'fillStyle') return fill
      return (...args: unknown[]) => {
        ops.push([String(key), fill, ...args])
      }
    },
    set(_target, key, value) {
      if (key === 'fillStyle') fill = String(value)
      return true
    },
  })
  return ctx as unknown as CanvasRenderingContext2D & { __ops: Op[] }
}

function isBuildingCell(ch: string): boolean {
  return isBlockedCell(ch) && ch !== '#' && ch !== '~'
}

describe('drawCampusBase', () => {
  it('draws a rich, deterministic campus with no text or images', () => {
    const a = recorder()
    const b = recorder()
    drawCampusBase(a)
    drawCampusBase(b)
    expect(a.__ops.length).toBeGreaterThan(1500)
    expect(a.__ops).toEqual(b.__ops)
    const methods = new Set(a.__ops.map((op) => op[0]))
    expect(methods.has('fillRect')).toBe(true)
    expect(methods.has('fill')).toBe(true)
    expect(methods.has('fillText')).toBe(false)
    expect(methods.has('strokeText')).toBe(false)
    expect(methods.has('drawImage')).toBe(false)
    expect(JSON.stringify(a.__ops)).toContain(CAMPUS_PALETTE.grassDark)
  })

  it('draws windows only inside the south wall and never dashes a path', () => {
    const ctx = recorder()
    drawCampusBase(ctx)
    const windows = ctx.__ops.filter((op) => op[0] === 'fillRect' && op[1] === '#2a3f5f')
    expect(windows.length).toBeGreaterThan(20)
    for (const op of windows) {
      const x = op[2] as number
      const y = op[3] as number
      const b = CAMPUS_LAYOUT.buildings.find((building) =>
        x >= building.x && x <= building.x + building.w && y >= building.y && y <= building.y + building.h)
      expect(b).toBeDefined()
      if (!b) continue
      const wallY = b.y + Math.max(30, Math.round(b.h * 0.62))
      expect(y).toBeGreaterThanOrEqual(wallY)
      expect(y).toBeLessThan(b.y + b.h - 2)
    }
    expect(ctx.__ops.some((op) => op[0] === 'setLineDash')).toBe(false)
  })

  // 装飾の花・低木は fad0a09 で意図的に削除済み。花のテストは不要になった。
})

describe('placeTrees', () => {
  it('places at least 100 trees', () => {
    expect(placeTrees().length).toBeGreaterThanOrEqual(100)
  })

  it('plants every trunk on grass, away from roads, buildings and water', () => {
    for (const t of placeTrees()) {
      const bx = t.x
      const by = t.y + t.r * 0.5
      expect(cellAtPoint(bx, by)).toBe('.')
      const col = Math.floor(bx / 8)
      const row = Math.floor(by / 8)
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          const ch = cellAt(col + dc, row + dr)
          expect(isRoadCell(ch)).toBe(false)
          expect(isBuildingCell(ch)).toBe(false)
          expect(ch).not.toBe('~')
        }
      }
    }
  })

  it('keeps every canopy clear of every building footprint', () => {
    const cells: Array<{ x0: number; x1: number; y0: number; y1: number }> = []
    for (const b of CAMPUS_LAYOUT.buildings) {
      for (const span of b.rows) {
        for (let c = span.col0; c <= span.col1; c += 1) {
          if (!/^[A-Z]$/.test(cellAt(c, span.row))) continue
          cells.push({
            x0: c * 8,
            x1: (c + 1) * 8,
            y0: span.row * 8,
            y1: (span.row + 1) * 8,
          })
        }
      }
    }
    for (const t of placeTrees()) {
      const rad = t.r * 1.2
      let nearest = Infinity
      for (const r of cells) {
        const nx = Math.max(r.x0, Math.min(t.x, r.x1))
        const ny = Math.max(r.y0, Math.min(t.y, r.y1))
        nearest = Math.min(nearest, Math.hypot(nx - t.x, ny - t.y))
      }
      expect(nearest).toBeGreaterThanOrEqual(rad)
    }
  })
})

describe('footprintRects', () => {
  it('fills every cell between the left and right edge on each row', () => {
    for (const b of CAMPUS_LAYOUT.buildings) {
      const rects = footprintRects(b, b.x, b.y, b.w, b.h)
      for (const span of b.rows) {
        const y0 = span.row * 8
        const y1 = y0 + 8
        const x0 = span.col0 * 8
        const x1 = (span.col1 + 1) * 8
        const covered = rects
          .filter((r) => r.y <= y0 && r.y + r.h >= y1)
          .sort((a, c) => a.x - c.x)
        let cursor = x0
        for (const r of covered) {
          if (r.x > cursor) break
          cursor = Math.max(cursor, r.x + r.w)
        }
        expect(cursor).toBeGreaterThanOrEqual(x1)
      }
    }
  })
})

describe('entrances', () => {
  it('draws every door on the southernmost footprint row that reaches the entrance column', () => {
    const ctx = recorder()
    drawCampusBase(ctx)
    const doors = ctx.__ops.filter((op) => op[0] === 'fillRect' && op[1] === '#3a2f28')
    expect(doors.length).toBe(CAMPUS_LAYOUT.buildings.length)
    for (const b of CAMPUS_LAYOUT.buildings) {
      const col = Math.floor(b.entrance.x / 8)
      const rows = b.rows.filter((r) => r.col0 <= col && col <= r.col1)
      expect(rows.length).toBeGreaterThan(0)
      const bottom = (Math.max(...rows.map((r) => r.row)) + 1) * 8
      const match = doors.find((op) => {
        const x = op[2] as number
        const y = op[3] as number
        const w = op[4] as number
        const h = op[5] as number
        return x <= b.entrance.x && b.entrance.x <= x + w && y + h <= bottom + 1 && y + h >= bottom - 4
      })
      expect(match).toBeDefined()
    }
  })
})
