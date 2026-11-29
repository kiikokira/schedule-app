import { describe, it, expect } from 'vitest'
import { drawInteriorBase, drawInteriorLabels, INTERIOR_PALETTE } from './sfcInteriorArt'
import { buildInteriorFloor, type FloorDef, type FurnitureKind } from './sfcInterior'

type Op = unknown[]

function recorder() {
  const ops: Op[] = []
  let fill = ''
  const ctx = new Proxy(
    {},
    {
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
    },
  )
  return ctx as unknown as CanvasRenderingContext2D & { __ops: Op[] }
}

const def: FloorDef = {
  id: 'art',
  title: 'テスト 1F',
  cols: 20,
  rows: 10,
  spawn: { x: 36, y: 44 },
  rooms: [
    { id: 'a', name: '部屋A', material: 'wood', x: 2, y: 2, w: 6, h: 6 },
    { id: 'b', name: '部屋B', material: 'carpet', x: 10, y: 2, w: 6, h: 6 },
  ],
  corridors: [{ x: 8, y: 4, w: 2, h: 2 }],
  furniture: [
    { kind: 'shelf', x: 3, y: 3, w: 2, h: 1 },
    { kind: 'table', x: 12, y: 4, w: 2, h: 1 },
  ],
  portals: [
    { kind: 'exit', title: '出口', x: 12, y: 7, w: 1, h: 1, to: { scene: 'art', x: 96, y: 60 } },
  ],
}

const floor = buildInteriorFloor(def)

describe('drawInteriorBase', () => {
  it('is deterministic and draws floors, walls and furniture', () => {
    const a = recorder()
    const b = recorder()
    drawInteriorBase(a, floor)
    drawInteriorBase(b, floor)
    expect(a.__ops.length).toBeGreaterThan(200)
    expect(a.__ops).toEqual(b.__ops)
    const methods = new Set(a.__ops.map((op) => op[0]))
    expect(methods.has('fillRect')).toBe(true)
    expect(methods.has('fillText')).toBe(false)
    expect(methods.has('strokeText')).toBe(false)
    expect(methods.has('drawImage')).toBe(false)
    const dump = JSON.stringify(a.__ops)
    expect(dump).toContain(INTERIOR_PALETTE.wall)
    expect(dump).toContain(INTERIOR_PALETTE.shelf)
    expect(dump).toContain(INTERIOR_PALETTE.table)
    expect(dump).toContain(INTERIOR_PALETTE.exit)
  })

  it('draws every furniture kind and portal kind without throwing', () => {
    const kinds: FurnitureKind[] = [
      'shelf', 'table', 'chair', 'desk', 'counter', 'sofa', 'pc', 'av-seat',
      'stage', 'plant', 'toilet', 'printer', 'console', 'booth', 'screen', 'rack',
    ]
    const ctx = recorder()
    const rich = buildInteriorFloor({
      ...def,
      furniture: kinds.map((kind, i) => ({ kind, x: 3 + (i % 6) * 2, y: 3 + Math.floor(i / 6) * 2, w: 1, h: 1 })),
      portals: [
        { kind: 'stairs-up', title: '上り階段', x: 4, y: 8, w: 1, h: 1, to: { scene: 'art', x: 0, y: 0 } },
        { kind: 'stairs-down', title: '下り階段', x: 6, y: 8, w: 1, h: 1, to: { scene: 'art', x: 0, y: 0 } },
        { kind: 'elevator', title: 'EV', x: 8, y: 8, w: 1, h: 1, to: { scene: 'art', x: 0, y: 0 } },
        { kind: 'exit', title: '出口', x: 10, y: 8, w: 1, h: 1, to: { scene: 'art', x: 0, y: 0 } },
      ],
    })
    expect(() => drawInteriorBase(ctx, rich)).not.toThrow()
    const dump = JSON.stringify(ctx.__ops)
    for (const key of ['stairs', 'elevator', 'avSeat', 'stage', 'plant', 'toilet'] as const) {
      expect(dump).toContain(INTERIOR_PALETTE[key])
    }
  })
})

describe('drawInteriorLabels', () => {
  it('draws every room name as a label', () => {
    const ctx = recorder()
    drawInteriorLabels(ctx, floor, { x: 0, y: 0, w: floor.mapW, h: floor.mapH })
    const texts = ctx.__ops.filter((op) => op[0] === 'fillText').map((op) => op[2])
    for (const room of floor.rooms) expect(texts).toContain(room.name)
  })

  it('skips rooms outside the view', () => {
    const ctx = recorder()
    drawInteriorLabels(ctx, floor, { x: 0, y: 0, w: 16, h: 16 })
    expect(ctx.__ops.filter((op) => op[0] === 'fillText').length).toBe(0)
  })
})
