import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FINAL25D_PLAYER_SPRITE_SCALE,
  drawFinal25DPlayer,
  getFinal25DPlayerScreenPoint,
  type Final25DPlayerDrawOptions,
} from './sfcFinal25DPlayerArt'
import { drawFinal25DBuilding } from './sfcFinal25DArt'
import type { Final25DBuilding } from './sfcFinal25DData'
import type { Final25DPlayerState } from './sfcFinal25DPlayer'
import {
  FINAL25D_HORIZONTAL_COMPENSATION,
  mapToCanvas,
  type Final25DCamera,
  type Final25DViewport,
} from './sfcFinal25DProjection'

type PlayerDrawState = Pick<
  Final25DPlayerState,
  'x' | 'y' | 'mode' | 'spawned' | 'facing' | 'moving'
>

function makePlayer(overrides: Partial<PlayerDrawState> = {}): PlayerDrawState {
  return {
    x: 154,
    y: 306.5,
    facing: 'down',
    moving: false,
    mode: 'outdoor',
    spawned: true,
    ...overrides,
  }
}

type SpriteOp = {
  type: 'rect' | 'translate' | 'scale'
  x: number
  y: number
  w: number
  h: number
  absX: number
  absY: number
  fillStyle: string
}

function createSpriteCtx(): { ctx: CanvasRenderingContext2D; ops: SpriteOp[] } {
  const ops: SpriteOp[] = []
  type Transform = { tx: number; ty: number; sx: number; sy: number }
  let current: Transform = { tx: 0, ty: 0, sx: 1, sy: 1 }
  const stack: Transform[] = []

  const state: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    save() {
      stack.push({ ...current })
    },
    restore() {
      current = stack.pop() ?? { tx: 0, ty: 0, sx: 1, sy: 1 }
    },
    translate(x: number, y: number) {
      ops.push({
        type: 'translate',
        x,
        y,
        w: 0,
        h: 0,
        absX: current.tx + x * current.sx,
        absY: current.ty + y * current.sy,
        fillStyle: String(this.fillStyle),
      })
      current = { ...current, tx: current.tx + x * current.sx, ty: current.ty + y * current.sy }
    },
    scale(sx: number, sy: number) {
      ops.push({
        type: 'scale',
        x: sx,
        y: sy,
        w: 0,
        h: 0,
        absX: current.tx,
        absY: current.ty,
        fillStyle: String(this.fillStyle),
      })
      current = { ...current, sx: current.sx * sx, sy: current.sy * sy }
    },
    fillRect(x: number, y: number, w: number, h: number) {
      ops.push({
        type: 'rect',
        x,
        y,
        w,
        h,
        absX: current.tx + x * current.sx,
        absY: current.ty + y * current.sy,
        fillStyle: String(this.fillStyle),
      })
    },
  }
  return { ctx: state as unknown as CanvasRenderingContext2D, ops }
}

function pixelKey(ops: SpriteOp[]): string {
  return ops
    .filter((op) => op.type === 'rect')
    .map(
      (op) =>
        `${op.absX.toFixed(3)},${op.absY.toFixed(3)},${op.w},${op.h},${op.fillStyle}`,
    )
    .join('|')
}

function drawAndCapture(
  player: PlayerDrawState,
  cam: Final25DCamera,
  viewport: Final25DViewport,
  options?: Final25DPlayerDrawOptions,
) {
  const { ctx, ops } = createSpriteCtx()
  const result = drawFinal25DPlayer(ctx, player, cam, viewport, options)
  return { result, ops }
}

const cam: Final25DCamera = { cx: 100, cy: 200, scale: 1.5, fitScale: 0.5 }
const viewport: Final25DViewport = { width: 800, height: 600 }

describe('getFinal25DPlayerScreenPoint', () => {
  it('uses the existing camera formula and follows pan/zoom', () => {
    const player = makePlayer()
    const point = getFinal25DPlayerScreenPoint(player, cam, viewport)
    expect(point).not.toBeNull()
    expect(point!.x).toBeCloseTo(
      (154 - 100) * 1.5 * FINAL25D_HORIZONTAL_COMPENSATION + 800 / 2,
    )
    expect(point!.y).toBeCloseTo((306.5 - 200) * 1.5 + 600 / 2)

    const panned: Final25DCamera = { ...cam, cx: cam.cx + 40, cy: cam.cy - 25 }
    const pannedPoint = getFinal25DPlayerScreenPoint(player, panned, viewport)
    expect(pannedPoint!.x).toBeCloseTo(point!.x - 40 * 1.5 * FINAL25D_HORIZONTAL_COMPENSATION)
    expect(pannedPoint!.y).toBeCloseTo(point!.y + 25 * 1.5)

    const zoomed: Final25DCamera = { ...cam, scale: 2.5 }
    const zoomedPoint = getFinal25DPlayerScreenPoint(player, zoomed, viewport)
    expect(zoomedPoint!.x).toBeCloseTo(
      (154 - 100) * 2.5 * FINAL25D_HORIZONTAL_COMPENSATION + 800 / 2,
    )
    expect(zoomedPoint!.y).toBeCloseTo((306.5 - 200) * 2.5 + 600 / 2)

    expect(pannedPoint).not.toEqual(point)
    expect(zoomedPoint).not.toEqual(point)
  })

  it('returns null for indoor and unspawned states', () => {
    expect(getFinal25DPlayerScreenPoint(makePlayer({ mode: 'indoor' }), cam, viewport)).toBeNull()
    expect(getFinal25DPlayerScreenPoint(makePlayer({ spawned: false }), cam, viewport)).toBeNull()
    expect(
      getFinal25DPlayerScreenPoint(makePlayer({ mode: 'indoor', spawned: false }), cam, viewport),
    ).toBeNull()
  })
})

describe('drawFinal25DPlayer', () => {
  it('draws at the rounded mapped feet anchor with the default sprite scale', () => {
    const player = makePlayer()
    const { result, ops } = drawAndCapture(player, cam, viewport)
    const mapped = mapToCanvas(cam, viewport, { x: player.x, y: player.y })
    const expected = { x: Math.round(mapped.x), y: Math.round(mapped.y) }
    expect(result).toEqual(expected)

    const translates = ops.filter((op) => op.type === 'translate')
    expect(translates.length).toBeGreaterThan(0)
    expect(translates[0].x).toBe(expected.x)
    expect(translates[0].y).toBe(expected.y)

    const scales = ops.filter((op) => op.type === 'scale')
    expect(scales.length).toBeGreaterThan(0)
    expect(scales[0].x).toBeCloseTo(FINAL25D_PLAYER_SPRITE_SCALE)
    expect(scales[0].y).toBeCloseTo(FINAL25D_PLAYER_SPRITE_SCALE)

    const rects = ops.filter((op) => op.type === 'rect')
    expect(rects.length).toBeGreaterThan(5)
    // The sprite extends 12*scale left/right of the anchor and 32*scale upward,
    // so the rendered pixels cluster around the mapped feet point.
    for (const rect of rects) {
      expect(rect.absX).toBeGreaterThanOrEqual(expected.x - 12 * FINAL25D_PLAYER_SPRITE_SCALE - 0.001)
      expect(rect.absX).toBeLessThanOrEqual(expected.x + 12 * FINAL25D_PLAYER_SPRITE_SCALE + 0.001)
      expect(rect.absY).toBeGreaterThanOrEqual(expected.y - 32 * FINAL25D_PLAYER_SPRITE_SCALE - 0.001)
      expect(rect.absY).toBeLessThanOrEqual(expected.y + 0.001)
    }
  })

  it('returns null and draws nothing for indoor or unspawned states', () => {
    for (const player of [
      makePlayer({ mode: 'indoor' }),
      makePlayer({ spawned: false }),
    ]) {
      const { result, ops } = drawAndCapture(player, cam, viewport)
      expect(result).toBeNull()
      expect(ops).toHaveLength(0)
    }
  })

  it('changes drawing for different facing, frame, and moving states', () => {
    const facingDown = drawAndCapture(makePlayer({ facing: 'down' }), cam, viewport)
    const facingUp = drawAndCapture(makePlayer({ facing: 'up' }), cam, viewport)
    expect(pixelKey(facingDown.ops)).not.toBe(pixelKey(facingUp.ops))

    const frame0Moving = drawAndCapture(makePlayer({ facing: 'down' }), cam, viewport, {
      frame: 0,
    })
    const frame1Moving = drawAndCapture(
      makePlayer({ facing: 'down', moving: true }),
      cam,
      viewport,
      { frame: 1 },
    )
    expect(pixelKey(frame0Moving.ops)).not.toBe(pixelKey(frame1Moving.ops))

    const frame1Idle = drawAndCapture(
      makePlayer({ facing: 'down', moving: false }),
      cam,
      viewport,
      { frame: 1 },
    )
    expect(pixelKey(frame1Idle.ops)).not.toBe(pixelKey(frame1Moving.ops))
  })

  it('sanitizes invalid scale options and clamps extreme values', () => {
    const cases: Array<{ scale: unknown; expected: number }> = [
      { scale: undefined, expected: FINAL25D_PLAYER_SPRITE_SCALE },
      { scale: Number.NaN, expected: FINAL25D_PLAYER_SPRITE_SCALE },
      { scale: 0, expected: FINAL25D_PLAYER_SPRITE_SCALE },
      { scale: -1, expected: FINAL25D_PLAYER_SPRITE_SCALE },
      { scale: Number.POSITIVE_INFINITY, expected: FINAL25D_PLAYER_SPRITE_SCALE },
      { scale: 0.01, expected: 0.25 },
      { scale: 99, expected: 2 },
      { scale: 1.2, expected: 1.2 },
    ]
    for (const { scale, expected } of cases) {
      const options = { scale } as unknown as Final25DPlayerDrawOptions
      let captured: ReturnType<typeof drawAndCapture> | null = null
      expect(() => {
        captured = drawAndCapture(makePlayer(), cam, viewport, options)
      }).not.toThrow()
      const scales = captured!.ops.filter((op) => op.type === 'scale')
      expect(scales.length).toBeGreaterThan(0)
      expect(scales[0].x).toBeCloseTo(expected)
      expect(captured!.ops.filter((op) => op.type === 'rect').length).toBeGreaterThan(5)
    }
  })
})

type BuildingOp =
  | { type: 'fill'; fillStyle: string }
  | { type: 'stroke'; strokeStyle: string; lineWidth: number }

function createBuildingCtx(): { ctx: CanvasRenderingContext2D; ops: BuildingOp[] } {
  const ops: BuildingOp[] = []
  const state: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {
      ops.push({ type: 'fill', fillStyle: String(this.fillStyle) })
    },
    stroke() {
      ops.push({
        type: 'stroke',
        strokeStyle: String(this.strokeStyle),
        lineWidth: Number(this.lineWidth),
      })
    },
  }
  return { ctx: state as unknown as CanvasRenderingContext2D, ops }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('drawFinal25DBuilding', () => {
  it('draws walls then bands then roofs with their own colors', () => {
    vi.stubGlobal('Path2D', undefined)
    const building: Final25DBuilding = {
      bid: 'test-building',
      facilityId: null,
      facilityStatus: 'verified',
      geometryConfidence: 'test',
      height: { pt: 10, type: 'test' },
      colors: {
        roof: '#ff0000',
        wall: '#00ff00',
        band: '#0000ff',
        stroke: '#111111',
        strokeWidth: 2,
      },
      shadow: { dx: 1, dy: 1, opacity: 0.2, color: '#000000' },
      walls: ['M0,0L10,0L10,10Z', 'M20,0L30,0L30,10Z'],
      bands: ['M0,10L10,10L10,12Z'],
      roofs: ['M0,12L10,12L10,20Z'],
      planeFootprint: [],
    }
    const { ctx, ops } = createBuildingCtx()
    drawFinal25DBuilding(ctx, building)

    const fills = ops.filter((op) => op.type === 'fill').map((op) => op.fillStyle)
    expect(fills).toEqual([
      '#00ff00',
      '#00ff00',
      '#0000ff',
      '#ff0000',
    ])
    const strokes = ops.filter((op) => op.type === 'stroke')
    expect(strokes).toEqual([{ type: 'stroke', strokeStyle: '#111111', lineWidth: 2 }])
    // Roof fill happens before the roof stroke.
    const lastFillIndex = ops.map((op) => op.type).lastIndexOf('fill')
    const strokeIndex = ops.findIndex((op) => op.type === 'stroke')
    expect(lastFillIndex).toBeLessThan(strokeIndex)
  })
})
