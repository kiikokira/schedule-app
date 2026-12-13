import { describe, it, expect } from 'vitest'
import { CAMPUS_PALETTE, drawCampusBase, footprintRects, placeTrees, roofHeight } from './sfcCampusArt'
import { CAMPUS_LAYOUT } from './sfcCampusLayout'
import { cellAt, cellAtPoint, isBuildingChar, isRoadCell } from './sfcCampusGridQuery'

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
    expect(JSON.stringify(a.__ops)).toContain(CAMPUS_PALETTE.outside)
  })

  it('never lets roof exceed wall height', () => {
    for (const b of CAMPUS_LAYOUT.buildings) {
      const roofH = roofHeight(b)
      expect(roofH).toBe(b.h < 18 ? b.h : Math.min(b.h - 6, Math.max(12, Math.round(b.h * 0.55))))
      expect(roofH).toBeLessThan(b.h)
      expect(b.h - roofH).toBeGreaterThanOrEqual(0)
    }
  })

  it('keeps roofs clamped for the retranscribed T5 buildings (roof formula untouched)', () => {
    // T5は屋根式・クランプに触らない。転記7棟＋無変更2棟の屋根が壁内に収まることのみ確認する。
    const ids = new Set(['zeta', 'nu', 'seminar', 'beta', 'h-village', 'nursing', 'security', 'hospital', 'dormitory'])
    for (const b of CAMPUS_LAYOUT.buildings) {
      if (!ids.has(b.id)) continue
      expect(roofHeight(b)).toBeLessThan(b.h)
      expect(b.h - roofHeight(b)).toBeGreaterThanOrEqual(0)
    }
  })

  it('draws windows only inside the south wall and never dashes a path', () => {
    const ctx = recorder()
    drawCampusBase(ctx)
    const windows = ctx.__ops.filter((op) => op[0] === 'fillRect' && op[1] === '#2a3f5f')
    expect(windows.length).toBeGreaterThan(20)
    for (const op of windows) {
      const x = op[2] as number
      const y = op[3] as number
      const owners = CAMPUS_LAYOUT.buildings.filter((building) =>
        building.rows.some((s) => s.row === Math.floor(y / 8) && s.col0 <= Math.floor(x / 8) && Math.floor(x / 8) <= s.col1))
      expect(owners.length).toBeGreaterThan(0)
      expect(owners.some((b) => {
        const wallY = b.y + roofHeight(b)
        return y >= wallY && y < b.y + b.h - 2
      })).toBe(true)
    }
    expect(ctx.__ops.some((op) => op[0] === 'setLineDash')).toBe(false)
  })

  it('uses the muted ground palette for grounds and the tennis court', () => {
    expect(CAMPUS_PALETTE.groundDark).toBe('#7f8f6a');
    expect(CAMPUS_PALETTE.groundMid).toBe('#98a37f');
    expect(CAMPUS_PALETTE.groundLight).toBe('#b3bb9d');
    const ctx = recorder();
    drawCampusBase(ctx);
    const ops = JSON.stringify(ctx.__ops);
    expect(ops).toContain('#98a37f');
    expect(ops).not.toContain('#a8c47a');
    expect(ops).not.toContain('#c6d99a');
  });

  // 装飾の花・低木は fad0a09 で意図的に削除済み。花のテストは不要になった。

  it('does not draw roadside benches or lamps', () => {
    const ctx = recorder()
    drawCampusBase(ctx)
    const benches = ctx.__ops.filter((op) => op[0] === 'fillRect' && op[4] === 18 && op[5] === 5)
    expect(benches.length).toBe(0)
  })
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
          expect(isBuildingChar(ch)).toBe(false)
          expect(ch).not.toBe('~')
        }
      }
    }
  })

  it('never plants on the outside, and plants trees along the land edge', () => {
    const trees = placeTrees()
    for (const t of trees) expect(cellAtPoint(t.x, t.y)).not.toBe(' ')
    const nearEdge = trees.filter((t) => {
      const col = Math.floor(t.x / 8)
      const row = Math.floor(t.y / 8)
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          if (cellAt(col + dc, row + dr) === ' ') return true
        }
      }
      return false
    })
    expect(nearEdge.length).toBeGreaterThan(0)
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
  it('draws every door at its entrance, on the height of its own footprint', () => {
    const ctx = recorder()
    drawCampusBase(ctx)
    const doors = ctx.__ops.filter((op) => op[0] === 'fillRect' && op[1] === '#3a2f28')
    expect(doors.length).toBe(CAMPUS_LAYOUT.buildings.length)
    for (const b of CAMPUS_LAYOUT.buildings) {
      const match = doors.find((op) => {
        const x = op[2] as number
        const y = op[3] as number
        const w = op[4] as number
        const h = op[5] as number
        return x <= b.entrance.x && b.entrance.x <= x + w && y + h > b.y && y + h <= b.y + b.h + 1
      })
      expect(match).toBeDefined()
    }
  })
})
