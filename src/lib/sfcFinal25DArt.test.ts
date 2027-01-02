/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import {
  LABEL_KIND_STYLES,
  drawFinal25DBuilding,
  drawFinal25DBase,
  drawFinal25DLabels,
  drawFinal25DLogicalLabels,
  drawShuttleStopLabels,
  final25DLabelFontSizePx,
  findPlacedLabelAt,
  layoutFinal25DLabels,
  shadeFinal25DColor,
  type Final25DRect,
} from './sfcFinal25DArt'
import {
  OFFICIAL_FACILITY_NAMES,
  buildPhase10Labels,
  validateFinal25DMapData,
  type Final25DBuilding,
  type Final25DLabel,
} from './sfcFinal25DData'
import { PHASE10_POLICY } from './sfcLabelPolicy'
import { SHUTTLE_STOPS } from './sfcShuttleRoute'
import {
  FINAL25D_MAX_ZOOM_FACTOR,
  computeFitScale,
  mapToCanvas,
  parsePathRings,
  pointInRings,
  type Final25DCamera,
  type Final25DViewport,
} from './sfcFinal25DProjection'

const data = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)

type FillOp = {
  type: 'fill'
  fillStyle: string
  alpha: number
}
type StrokeOp = {
  type: 'stroke'
  strokeStyle: string
  alpha: number
  lineWidth: number
}
type RectOp = {
  type: 'rect'
  fillStyle: string
  x: number
  y: number
  w: number
  h: number
}
type TextOp = {
  type: 'fillText' | 'strokeText'
  text: string
  fillStyle: string
  strokeStyle: string
  lineWidth: number
  x: number
  y: number
  font: string
}
type PathOp =
  | { type: 'moveTo'; x: number; y: number }
  | { type: 'lineTo'; x: number; y: number }
  | { type: 'arc'; x: number; y: number; radius: number }
// clip先が Path2D の場合はそのパス文字列（FakePath2D の d）を記録し、
// 引数なしclip（背景rect用）は pathD=undefined になる。
type ClipOp = { type: 'clip'; pathD?: string }
type TranslateOp = { type: 'translate'; x: number; y: number }
type Op = FillOp | StrokeOp | RectOp | TextOp | PathOp | ClipOp | TranslateOp

type FakeCtxState = {
  fillStyle: string
  strokeStyle: string
  lineWidth: number
  lineJoin: string
  globalAlpha: number
  globalCompositeOperation: string
  font: string
  textAlign: string
  textBaseline: string
  save: () => void
  restore: () => void
  beginPath: () => void
  moveTo: (x: number, y: number) => void
  lineTo: (x: number, y: number) => void
  arc: (x: number, y: number, radius: number, start: number, end: number) => void
  closePath: () => void
  translate: (x: number, y: number) => void
  clip: (path?: unknown) => void
  createLinearGradient: (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => { addColorStop: (offset: number, color: string) => void }
  fillRect: (x: number, y: number, w: number, h: number) => void
  fill: (path?: unknown) => void
  stroke: (path?: unknown) => void
  measureText: (text: string) => { width: number }
  strokeText: (text: string, x: number, y: number) => void
  fillText: (text: string, x: number, y: number) => void
}

function createFakeCtx(): { ctx: CanvasRenderingContext2D; ops: Op[] } {
  const ops: Op[] = []
  const state: FakeCtxState = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    moveTo(x, y) {
      ops.push({ type: 'moveTo', x, y })
    },
    lineTo(x, y) {
      ops.push({ type: 'lineTo', x, y })
    },
    arc(x, y, radius) {
      ops.push({ type: 'arc', x, y, radius })
    },
    closePath: () => {},
    translate(x, y) {
      ops.push({ type: 'translate', x, y })
    },
    clip(path?: unknown) {
      const d = (path as { d?: unknown } | undefined)?.d
      ops.push({ type: 'clip', pathD: typeof d === 'string' ? d : undefined })
    },
    // グラデーションは fillStyle へ String 化した文字列として記録される（停止色まで検証可能）。
    createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
      const stops: { offset: number; color: string }[] = []
      return {
        addColorStop(offset: number, color: string) {
          stops.push({ offset, color })
        },
        toString() {
          return `linear-gradient(${x0},${y0},${x1},${y1};${stops
            .map((s) => `${s.offset}:${s.color}`)
            .join(',')})`
        },
      }
    },
    fillRect(x, y, w, h) {
      ops.push({ type: 'rect', fillStyle: this.fillStyle, x, y, w, h })
    },
    fill(_path?: unknown) {
      ops.push({ type: 'fill', fillStyle: String(this.fillStyle), alpha: this.globalAlpha })
    },
    stroke(_path?: unknown) {
      ops.push({
        type: 'stroke',
        strokeStyle: this.strokeStyle,
        alpha: this.globalAlpha,
        lineWidth: this.lineWidth,
      })
    },
    measureText(text: string) {
      const m = /(\d+(?:\.\d+)?)px/.exec(this.font)
      const fontSize = m ? Number(m[1]) : 16
      return { width: [...text].length * fontSize * 0.85 }
    },
    strokeText(text: string, x: number, y: number) {
      ops.push({
        type: 'strokeText',
        text,
        fillStyle: this.fillStyle,
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
        x,
        y,
        font: this.font,
      })
    },
    fillText(text: string, x: number, y: number) {
      ops.push({
        type: 'fillText',
        text,
        fillStyle: this.fillStyle,
        strokeStyle: this.strokeStyle,
        lineWidth: this.lineWidth,
        x,
        y,
        font: this.font,
      })
    },
  }
  return { ctx: state as unknown as CanvasRenderingContext2D, ops }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('drawFinal25DBase production JSON rendering', () => {
  it('draws the production layer counts with equipment OFF (5030 fills, 475 strokes = 81 roof + 81 parapet + 7 green/sports borders + 292 road borders + 2 water borders + 12 ripples)', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })

    const rects = ops.filter((o): o is RectOp => o.type === 'rect')
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    const strokes = ops.filter((o): o is StrokeOp => o.type === 'stroke')

    // background 1 rect
    expect(rects).toHaveLength(1)
    expect(rects[0]).toMatchObject({
      fillStyle: data.ground.background.fill,
      x: data.ground.background.rect[0],
      y: data.ground.background.rect[1],
      w: data.ground.background.rect[2],
      h: data.ground.background.rect[3],
    })

    // ground texture fills: background patches+speckle 302 (22+280)
    // + green speckle 365 + road speckle 1448 + sports speckle 134 = 2249
    // ground 301 (green 3 + roads 292 + paths 0 + water 2 + sports 4)
    // + shuttle connector 9 (ribbon 1 + stop markers 4×2, junction none)
    // + shadows 81 + contact shadows 434 (wallごと1 fill) + walls 434
    // + bands 868 (base 434 + overlay 434) + roofs 81 + roof speckle 573 = 5030
    // strokes: green borders 3 + road borders 292 + water borders 2 + ripples 12
    // + sports borders 4 + roofs 81 + parapets 81 = 475
    expect(fills).toHaveLength(5030)
    expect(strokes).toHaveLength(475)

    // Ground layer order: background texture -> green -> roads (+speckle)
    // -> water (gradient) -> sports (paths is empty)
    expect(fills.slice(302, 305).map((f) => f.fillStyle)).toEqual(
      data.ground.green_areas.map((s) => s.fill),
    )
    expect(fills.slice(670, 962).map((f) => f.fillStyle)).toEqual(
      data.ground.roads.map((s) => s.fill),
    )
    // road speckle fills sit immediately after the 292 road base fills
    expect(fills.slice(962, 2410)).toHaveLength(1448)
    expect(fills.slice(2410, 2412)).toHaveLength(2)
    for (const f of fills.slice(2410, 2412)) {
      expect(f.fillStyle.startsWith('linear-gradient(')).toBe(true)
      expect(f.fillStyle).toContain(`,0.45:${data.ground.water[0].fill}`)
    }
    expect(fills.slice(2412, 2416).map((f) => f.fillStyle)).toEqual(
      data.ground.sports_facilities.map((s) => s.fill),
    )
    // Shuttle connector layer: single ribbon + 4 stop markers × 2 circles
    expect(fills.slice(2550, 2559)).toHaveLength(9)
    // Real JSON road fill is present in the draw stream (water is a gradient fill)
    expect(fills[670].fillStyle).toBe(data.ground.roads[0].fill)
    expect(fills[2410].fillStyle.startsWith('linear-gradient(')).toBe(true)

    // Shadows drawn after ground (+ shuttle connector 9), before buildings, with uniform alpha/color
    const shadowFills = fills.slice(2559, 2640)
    expect(shadowFills).toHaveLength(81)
    for (const f of shadowFills) {
      expect(f.fillStyle).toBe(data.shadows.color)
      expect(f.alpha).toBeCloseTo(data.shadows.opacity, 6)
    }

    // Buildings drawn from JSON with contact shadow -> walls -> bands -> roofs per building.
    // First building slice is exact: contact shadows (1 fill per wall, SE offset)
    // -> walls (1 fill each, gradient) -> bands (base + overlay = 2 fills each) -> roof base fill.
    const firstBuilding = data.buildings[0]
    const buildingFills = fills.slice(2640)
    expect(buildingFills).toHaveLength(2390)
    const contactIndex = 0
    const wallIndex = firstBuilding.walls.length
    const bandIndex = wallIndex + firstBuilding.walls.length
    const roofIndex = bandIndex + firstBuilding.bands.length * 2
    const contactShadows = buildingFills.slice(contactIndex, wallIndex)
    expect(contactShadows).toHaveLength(firstBuilding.walls.length)
    for (const f of contactShadows) {
      expect(f.fillStyle).toBe('#26332b')
      expect(f.alpha).toBeCloseTo(0.18, 9)
      expect(f.alpha).toBeLessThan(data.shadows.opacity)
    }
    // 接触影は建物ごとに translate(3,3) を1回だけ行い（80棟）、全壁分が壁グラデーションより前にある
    const translates = ops.filter((o): o is TranslateOp => o.type === 'translate')
    expect(translates).toHaveLength(data.buildings.length)
    for (const t of translates) {
      expect(t.x).toBeGreaterThanOrEqual(2)
      expect(t.x).toBeLessThanOrEqual(4)
      expect(t.y).toBe(t.x)
    }
    expect(buildingFills[wallIndex].fillStyle.startsWith('linear-gradient(')).toBe(true)
    expect(buildingFills[bandIndex].alpha).toBe(1)
    expect(buildingFills[bandIndex + 1].alpha).toBeCloseTo(0.35, 9)
    expect(buildingFills[roofIndex].alpha).toBe(1)

    // Roofs carry the JSON stroke color/width; the first roof stroke is immediately
    // preceded by its roof fill (walls/bands/roofs order per building).
    // Ground border strokes (green/sports 7 + roads 292 + water 2) precede buildings.
    const firstStrokeIndex = ops.findIndex(
      (o) => o.type === 'stroke' && o.strokeStyle === firstBuilding.colors.stroke,
    )
    expect(firstStrokeIndex).toBeGreaterThan(0)
    expect(ops[firstStrokeIndex]).toMatchObject({
      type: 'stroke',
      strokeStyle: firstBuilding.colors.stroke,
      lineWidth: firstBuilding.colors.strokeWidth,
    })
    expect(ops[firstStrokeIndex - 1]).toMatchObject({
      type: 'fill',
      fillStyle: buildingFills[roofIndex].fillStyle,
    })
  })

  it('adds equipment layers when ON (accessibility 1087 + direction 46 + facilities 29 = 6192 fills)', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: true })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    expect(fills).toHaveLength(6192)
    expect(fills.slice(0, 5030)).toHaveLength(5030)

    const accessibility = data.equipmentLayers.accessibility.paths
    const direction = data.equipmentLayers.direction_markers.paths
    const facilities = data.equipmentLayers.facilities.items
    expect(accessibility).toHaveLength(1087)
    expect(direction).toHaveLength(46)
    expect(facilities).toHaveLength(29)

    expect(fills.slice(5030, 5030 + 1087).map((f) => f.fillStyle)).toEqual(
      accessibility.map((s) => s.fill),
    )
    expect(fills.slice(6117, 6117 + 46).map((f) => f.fillStyle)).toEqual(
      direction.map((s) => s.fill),
    )
    expect(fills.slice(6163, 6192).map((f) => f.fillStyle)).toEqual(
      facilities.map((item) => item.fill),
    )
    expect(fills[5030].fillStyle).toBe(accessibility[0].fill)
    expect(fills[6117].fillStyle).toBe(direction[0].fill)
    expect(fills[6163].fillStyle).toBe(facilities[0].fill)
  })

  it('drawFinal25DBase は停留所マーカー円（＋水面波紋arc）を描き、ラベルは描かない', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })

    const arcs = ops.filter((o): o is Extract<PathOp, { type: 'arc' }> => o.type === 'arc')
    const textOps = ops.filter(
      (o): o is TextOp => o.type === 'fillText' || o.type === 'strokeText',
    )
    const hasArc = (x: number, y: number, radius: number): boolean =>
      arcs.some(
        (a) =>
          Math.abs(a.x - x) < 1e-9 &&
          Math.abs(a.y - y) < 1e-9 &&
          a.radius === radius,
      )

    for (const stop of SHUTTLE_STOPS) {
      expect(hasArc(stop.point.x, stop.point.y, 7), `outer ring arc for ${stop.id}`).toBe(true)
      expect(hasArc(stop.point.x, stop.point.y, 4.5), `inner fill arc for ${stop.id}`).toBe(true)
      expect(
        textOps.some((o) => o.text === stop.label),
        `stop label ${stop.id} must not be baked into the static layer`,
      ).toBe(false)
    }
    // 停留所マーカー円 4×2 ＋ 水面波紋arc 12（大池10＋小池2）
    expect(arcs).toHaveLength(SHUTTLE_STOPS.length * 2 + 12)
  })
})

describe('ground texture: background mottling, green/sports speckle, borders', () => {
  function hexChannels(hex: string): [number, number, number] {
    return [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ]
  }

  // channel が公称範囲内かを見る。係数境界ちょうどの値は整数RGBへの丸めで
  // 最大0.5コード値だけ公称範囲の外側に出うる（例: 199×0.9=179.1→179）ため、
  // 丸め余裕として ±1 コード値の許容を入れている。
  function channelsWithin(hex: string, baseHex: string, ratio: number): boolean {
    const channels = hexChannels(hex)
    const base = hexChannels(baseHex)
    return channels.every(
      (v, i) => v >= base[i] * (1 - ratio) - 1 && v <= base[i] * (1 + ratio) + 1,
    )
  }

  // 製品のspeckleは moveTo(x,y) から始まる小四角パスを fill する。
  // fill直前の moveTo が描画座標（製品が pointInRings で形状内として採用した点そのもの）。
  // 戻り値は fills 配列と同じ順序・同じ長さで対応する。
  function specklePointsByFill(ops: Op[]): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = []
    let lastMoveTo = { x: Number.NaN, y: Number.NaN }
    for (const op of ops) {
      if (op.type === 'moveTo') lastMoveTo = { x: op.x, y: op.y }
      else if (op.type === 'fill') points.push(lastMoveTo)
    }
    return points
  }

  // 本番データで各形状が受理するspeckle件数（合計は各テストで別途assert済み:
  // 緑365件・運動134件）。形状ごとのセグメント境界に使う。
  const GREEN_SPECKLE_COUNTS = [151, 200, 14] as const
  const SPORTS_SPECKLE_COUNTS = [48, 28, 10, 48] as const

  function expectSpeckleInsideShapes(
    ops: Op[],
    startFillIndex: number,
    shapes: readonly { d: string }[],
    counts: readonly number[],
  ): void {
    const total = counts.reduce((a, b) => a + b, 0)
    const points = specklePointsByFill(ops).slice(startFillIndex, startFillIndex + total)
    expect(points).toHaveLength(total)
    let offset = 0
    shapes.forEach((shape, i) => {
      const rings = parsePathRings(shape.d)
      for (const point of points.slice(offset, offset + counts[i])) {
        expect(
          pointInRings(point, rings),
          `speckle point (${point.x}, ${point.y}) must be inside shape ${i}`,
        ).toBe(true)
      }
      offset += counts[i]
    })
  }

  it('background texture is mottled but stays near #eceee2 and is translucent', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    const bgTexture = fills.slice(0, 302)
    expect(bgTexture).toHaveLength(302)
    expect(new Set(bgTexture.map((f) => f.fillStyle)).size).toBeGreaterThanOrEqual(4)
    for (const f of bgTexture) {
      expect(channelsWithin(f.fillStyle, '#eceee2', 0.08), f.fillStyle).toBe(true)
      expect(f.alpha).toBeLessThan(1)
      expect(f.alpha).toBeGreaterThan(0)
    }
  })

  it('green speckle has multiple green tones within ±10% of #8fc79b, clipped per shape', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    const greenSpeckle = fills.slice(305, 670)
    expect(greenSpeckle).toHaveLength(365)
    const colors = new Set(greenSpeckle.map((f) => f.fillStyle))
    expect(colors.size).toBeGreaterThanOrEqual(5)
    expect(colors.has('#8fc79b')).toBe(false)
    for (const f of greenSpeckle) {
      expect(channelsWithin(f.fillStyle, '#8fc79b', 0.1), f.fillStyle).toBe(true)
      expect(f.alpha).toBeGreaterThan(0)
      expect(f.alpha).toBeLessThanOrEqual(0.8)
    }
    // background rect clip 1 + green 3 + roads 292 + water ripples 2 + sports 4 + roofs 81
    expect(ops.filter((o) => o.type === 'clip')).toHaveLength(383)
  })

  it('sports facilities get only thin speckle near their own fill', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    const sportsSpeckle = fills.slice(2416, 2550)
    expect(sportsSpeckle).toHaveLength(134)
    expect(new Set(sportsSpeckle.map((f) => f.fillStyle)).size).toBeGreaterThanOrEqual(4)
    for (const f of sportsSpeckle) {
      expect(channelsWithin(f.fillStyle, '#efe6a6', 0.1), f.fillStyle).toBe(true)
      expect(f.alpha).toBeLessThanOrEqual(0.45)
    }
  })

  it('draws translucent dark border strokes around green areas and sports facilities', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const strokes = ops.filter((o): o is StrokeOp => o.type === 'stroke')
    const greenBorders = strokes.filter((s) => s.strokeStyle === 'rgba(46,74,52,0.35)')
    const sportsBorders = strokes.filter((s) => s.strokeStyle === 'rgba(88,78,44,0.35)')
    expect(greenBorders).toHaveLength(data.ground.green_areas.length)
    expect(sportsBorders).toHaveLength(data.ground.sports_facilities.length)
    for (const s of [...greenBorders, ...sportsBorders]) {
      expect(s.lineWidth).toBe(2.5)
    }
    // 残りの stroke は道路縁292＋水際2＋波紋12＋屋根81＋パラペット81件
    expect(strokes).toHaveLength(
      81 + 81 + greenBorders.length + sportsBorders.length + 292 + 2 + 12,
    )
  })

  it('is deterministic: drawing twice produces identical ops', () => {
    vi.stubGlobal('Path2D', undefined)
    const first = createFakeCtx()
    drawFinal25DBase(first.ctx, data, { showEquipment: false })
    const second = createFakeCtx()
    drawFinal25DBase(second.ctx, data, { showEquipment: false })
    expect(JSON.stringify(second.ops)).toBe(JSON.stringify(first.ops))
  })

  it('still draws the same green speckle when ctx.clip is unavailable (feature-detect fallback)', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    delete (ctx as unknown as { clip?: unknown }).clip
    expect(typeof (ctx as unknown as { clip?: unknown }).clip).toBe('undefined')
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    expect(fills).toHaveLength(5030)
    expect(fills.slice(305, 670)).toHaveLength(365)
    expect(fills.slice(962, 2410)).toHaveLength(1448)
    expect(ops.filter((o) => o.type === 'clip')).toHaveLength(0)
    // clipが無くても、描画座標は全て対象緑地形状の内側でなければならない
    expectSpeckleInsideShapes(ops, 305, data.ground.green_areas, GREEN_SPECKLE_COUNTS)
  })

  it('every green and sports speckle point lies inside its target shape', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    expectSpeckleInsideShapes(ops, 305, data.ground.green_areas, GREEN_SPECKLE_COUNTS)
    expectSpeckleInsideShapes(ops, 2416, data.ground.sports_facilities, SPORTS_SPECKLE_COUNTS)
  })

  it('Path2D-present path clips each shape texture with that shape path', () => {
    class FakePath2D {
      readonly d: string
      constructor(d: string) {
        this.d = d
      }
    }
    vi.stubGlobal('Path2D', FakePath2D)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    const strokes = ops.filter((o): o is StrokeOp => o.type === 'stroke')
    expect(fills).toHaveLength(5030)
    expect(strokes).toHaveLength(475)
    const clips = ops.filter((o): o is ClipOp => o.type === 'clip')
    // background rect 1 + green 3 + roads 292 + water ripples 2 + sports 4 + roofs 81
    expect(clips).toHaveLength(383)
    // 背景rect用の引数なしclipを除き、clipに渡されたPath2Dは各形状のパスそのものであること
    const clipPathDs = clips
      .map((o) => o.pathD)
      .filter((d): d is string => typeof d === 'string')
    expect(clipPathDs).toEqual([
      ...data.ground.green_areas.map((s) => s.d),
      ...data.ground.roads.map((s) => s.d),
      ...data.ground.water.map((s) => s.d),
      ...data.ground.sports_facilities.map((s) => s.d),
      ...data.buildings.flatMap((b) => b.roofs),
    ])
    // Path2D経路でもspeckle座標は形状内であること
    expectSpeckleInsideShapes(ops, 305, data.ground.green_areas, GREEN_SPECKLE_COUNTS)
    expectSpeckleInsideShapes(ops, 2416, data.ground.sports_facilities, SPORTS_SPECKLE_COUNTS)
  })
})

describe('roads and water texture: paved speckle, curb borders, water gradient and ripples', () => {
  const ROAD_BASE_HEX = ['#fbfaf5', '#dee0e1', '#bae2f8'] as const
  const ROAD_SPECKLE_START = 962
  const ROAD_SPECKLE_COUNT = 1448
  const WATER_FILL_START = 2410

  function hexChannels(hex: string): [number, number, number] {
    return [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ]
  }
  function channelsWithin(hex: string, baseHex: string, ratio: number): boolean {
    const channels = hexChannels(hex)
    const base = hexChannels(baseHex)
    return channels.every(
      (v, i) => v >= base[i] * (1 - ratio) - 1 && v <= base[i] * (1 + ratio) + 1,
    )
  }
  function specklePointsByFill(ops: Op[]): { x: number; y: number }[] {
    const points: { x: number; y: number }[] = []
    let lastMoveTo = { x: Number.NaN, y: Number.NaN }
    for (const op of ops) {
      if (op.type === 'moveTo') lastMoveTo = { x: op.x, y: op.y }
      else if (op.type === 'fill') points.push(lastMoveTo)
    }
    return points
  }

  it('roads get translucent curb border strokes per fill family (hue family unchanged)', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const strokes = ops.filter((o): o is StrokeOp => o.type === 'stroke')
    const byColor = (color: string) => strokes.filter((s) => s.strokeStyle === color)
    const countByFill = (fill: string) =>
      data.ground.roads.filter((r) => r.fill.replace(/\s+/g, '') === fill).length
    const paving = byColor('rgba(150,145,132,0.45)')
    const gray = byColor('rgba(128,130,130,0.45)')
    const blue = byColor('rgba(96,128,150,0.45)')
    expect(paving).toHaveLength(countByFill('#fbfaf5'))
    expect(gray).toHaveLength(countByFill('rgb(222,224,225)'))
    expect(blue).toHaveLength(countByFill('rgb(186,226,248)'))
    expect(paving.length + gray.length + blue.length).toBe(data.ground.roads.length)
    for (const s of [...paving, ...gray, ...blue]) expect(s.lineWidth).toBe(2)
    // 既存道路の base fill はそのまま（色相を変えない・暗くしすぎない）
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    expect(fills.slice(670, 962).map((f) => f.fillStyle)).toEqual(
      data.ground.roads.map((s) => s.fill),
    )
  })

  it('road speckle has multiple tones within ±10% of a road fill family and lies inside roads', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    const speckle = fills.slice(ROAD_SPECKLE_START, ROAD_SPECKLE_START + ROAD_SPECKLE_COUNT)
    expect(speckle).toHaveLength(ROAD_SPECKLE_COUNT)
    expect(new Set(speckle.map((f) => f.fillStyle)).size).toBeGreaterThanOrEqual(10)
    for (const f of speckle) {
      expect(
        ROAD_BASE_HEX.some((base) => channelsWithin(f.fillStyle, base, 0.1)),
        f.fillStyle,
      ).toBe(true)
      expect(f.alpha).toBeGreaterThan(0)
      expect(f.alpha).toBeLessThanOrEqual(0.55)
      expect(ROAD_BASE_HEX).not.toContain(f.fillStyle)
    }
    const points = specklePointsByFill(ops).slice(
      ROAD_SPECKLE_START,
      ROAD_SPECKLE_START + ROAD_SPECKLE_COUNT,
    )
    const roadRings = data.ground.roads.map((r) => parsePathRings(r.d))
    for (const point of points) {
      expect(
        roadRings.some((rings) => pointInRings(point, rings)),
        `road speckle (${point.x}, ${point.y}) must lie inside a road`,
      ).toBe(true)
    }
  })

  it('water is a vertical light-to-deep gradient with border stroke and ripples inside the pond', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    const waterFills = fills.slice(WATER_FILL_START, WATER_FILL_START + 2)
    expect(waterFills).toHaveLength(2)
    const base = hexChannels(data.ground.water[0].fill)
    for (const f of waterFills) {
      const grad = /^linear-gradient\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+);(.+)\)$/.exec(
        f.fillStyle,
      )
      expect(grad, f.fillStyle).not.toBeNull()
      // 縦グラデーション（xは同じ・yが下向きに伸びる）
      expect(Number(grad![1])).toBe(Number(grad![3]))
      expect(Number(grad![4])).toBeGreaterThan(Number(grad![2]))
      const stops = [...grad![5].matchAll(/([\d.]+):(#[0-9a-f]{6})/g)].map((m) => ({
        offset: Number(m[1]),
        color: m[2],
      }))
      expect(stops.map((s) => s.offset)).toEqual([0, 0.45, 0.75, 1])
      expect(new Set(stops.map((s) => s.color)).size).toBeGreaterThanOrEqual(3)
      expect(stops[1].color).toBe(data.ground.water[0].fill)
      const first = hexChannels(stops[0].color)
      const last = hexChannels(stops[stops.length - 1].color)
      // 浅い水色（明るい）→ 深い青緑（暗く赤が抜ける）へ
      expect(first[0] + first[1] + first[2]).toBeGreaterThan(base[0] + base[1] + base[2])
      expect(last[0] + last[1] + last[2]).toBeLessThan(base[0] + base[1] + base[2])
      expect(last[0]).toBeLessThan(first[0])
      expect(stops[0].color).not.toBe(stops[stops.length - 1].color)
    }
    const strokes = ops.filter((o): o is StrokeOp => o.type === 'stroke')
    const waterBorders = strokes.filter((s) => s.strokeStyle === 'rgba(28,92,120,0.55)')
    expect(waterBorders).toHaveLength(data.ground.water.length)
    for (const s of waterBorders) expect(s.lineWidth).toBe(2.5)
    const rippleStrokes = strokes.filter((s) => s.strokeStyle === 'rgba(220,245,255,0.65)')
    expect(rippleStrokes).toHaveLength(12)
    for (const s of rippleStrokes) expect(s.lineWidth).toBe(1.8)

    const arcs = ops.filter((o): o is Extract<PathOp, { type: 'arc' }> => o.type === 'arc')
    const stopArcs = arcs.filter((a) =>
      SHUTTLE_STOPS.some((stop) => Math.abs(a.x - stop.point.x) < 1e-9 && Math.abs(a.y - stop.point.y) < 1e-9),
    )
    const rippleArcs = arcs.filter((a) => !stopArcs.includes(a))
    expect(rippleArcs).toHaveLength(12)
    const waterRings = data.ground.water.map((w) => parsePathRings(w.d))
    for (const a of rippleArcs) {
      expect(a.radius).toBeGreaterThanOrEqual(5)
      expect(a.radius).toBeLessThan(18)
      expect(
        waterRings.some((rings) => pointInRings({ x: a.x, y: a.y }, rings)),
        `ripple centre (${a.x}, ${a.y}) must lie inside the pond`,
      ).toBe(true)
    }
  })

  it('water falls back to the solid fill (same fill count) when createLinearGradient is unavailable', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    delete (ctx as unknown as { createLinearGradient?: unknown }).createLinearGradient
    expect(
      typeof (ctx as unknown as { createLinearGradient?: unknown }).createLinearGradient,
    ).toBe('undefined')
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    expect(fills).toHaveLength(5030)
    expect(fills.slice(WATER_FILL_START, WATER_FILL_START + 2).map((f) => f.fillStyle)).toEqual(
      data.ground.water.map((s) => s.fill),
    )
    expect(fills.slice(ROAD_SPECKLE_START, ROAD_SPECKLE_START + ROAD_SPECKLE_COUNT)).toHaveLength(
      ROAD_SPECKLE_COUNT,
    )
  })
})

describe('shadeFinal25DColor and building material (wall gradient, roof speckle/parapet, band overlay)', () => {
  const WALL = '#c0b59f'
  const BAND = '#b1a792'
  const ROOF = '#998b74'

  function hexChannels(hex: string): [number, number, number] {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
  }
  function channelsWithin(hex: string, baseHex: string, ratio: number): boolean {
    const channels = hexChannels(hex)
    const base = hexChannels(baseHex)
    return channels.every(
      (v, i) => v >= base[i] * (1 - ratio) - 1 && v <= base[i] * (1 + ratio) + 1,
    )
  }
  function channelSum(hex: string): number {
    return hexChannels(hex).reduce((a, b) => a + b, 0)
  }
  function gradientStops(fillStyle: string): { offset: number; color: string }[] | null {
    const grad = /^linear-gradient\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+);(.+)\)$/.exec(fillStyle)
    if (!grad) return null
    return [...grad[5].matchAll(/([\d.]+):(#[0-9a-f]{6})/g)].map((m) => ({
      offset: Number(m[1]),
      color: m[2],
    }))
  }

  function syntheticBuilding(bid: string): Final25DBuilding {
    return {
      ...data.buildings[0],
      bid,
      colors: { roof: ROOF, wall: WALL, band: BAND, stroke: '#4d463c', strokeWidth: 1.25 },
      walls: ['M0,20 L40,20 L40,50 L0,50 Z'],
      bands: ['M0,35 L40,35 L40,42 L0,42 Z'],
      roofs: ['M0,0 L40,0 L40,20 L0,20 Z'],
    }
  }

  it('shadeFinal25DColor scales hex and rgb() inputs and leaves invalid inputs unchanged', () => {
    expect(shadeFinal25DColor('#808080', 0.5)).toBe('#404040')
    expect(shadeFinal25DColor('#C0B59F', 1)).toBe('#c0b59f')
    expect(shadeFinal25DColor('#abc', 1)).toBe('#aabbcc')
    expect(shadeFinal25DColor('#c0c0c0', 2)).toBe('#ffffff')
    expect(shadeFinal25DColor('#808080', 0)).toBe('#000000')
    expect(shadeFinal25DColor('rgb(128,128,128)', 0.5)).toBe('#404040')
    expect(shadeFinal25DColor('rgb( 192 , 181 , 159 )', 1)).toBe('#c0b59f')
    expect(shadeFinal25DColor('red', 0.5)).toBe('red')
    expect(shadeFinal25DColor('#808080', Number.NaN)).toBe('#808080')
  })

  it('draws a thin SE-offset contact shadow once per building before the walls (also without translate)', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBuilding(ctx, syntheticBuilding('B001'))
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    // 先頭fillが接触影（壁1件分のみ）、次が壁グラデーション
    expect(fills[0].fillStyle).toBe('#26332b')
    expect(fills[0].alpha).toBeGreaterThanOrEqual(0.15)
    expect(fills[0].alpha).toBeLessThanOrEqual(0.2)
    expect(fills[1].fillStyle.startsWith('linear-gradient(')).toBe(true)
    const translates = ops.filter((o): o is TranslateOp => o.type === 'translate')
    expect(translates).toHaveLength(1)
    expect(translates[0].x).toBeGreaterThanOrEqual(2)
    expect(translates[0].x).toBeLessThanOrEqual(4)
    expect(translates[0].y).toBe(translates[0].x)
    const firstFillIndex = ops.findIndex((o) => o.type === 'fill')
    const translateIndex = ops.findIndex((o) => o.type === 'translate')
    expect(translateIndex).toBeGreaterThanOrEqual(0)
    expect(translateIndex).toBeLessThan(firstFillIndex)
    // globalAlpha が接触影の後に戻っている（壁は alpha 1）
    expect(fills[1].alpha).toBe(1)

    // translate が無い環境でも同じfill件数で接触影が出る（feature-detectフォールバック）
    const noTranslate = createFakeCtx()
    delete (noTranslate.ctx as unknown as { translate?: unknown }).translate
    expect(typeof (noTranslate.ctx as unknown as { translate?: unknown }).translate).toBe('undefined')
    drawFinal25DBuilding(noTranslate.ctx, syntheticBuilding('B001'))
    const fallbackFills = noTranslate.ops.filter((o): o is FillOp => o.type === 'fill')
    expect(fallbackFills).toHaveLength(fills.length)
    expect(fallbackFills[0].fillStyle).toBe('#26332b')
    expect(fallbackFills[0].alpha).toBeCloseTo(0.18, 9)
    expect(fallbackFills[1].alpha).toBe(1)
  })

  it('draws a top-light/bottom-dark wall gradient whose brightest stop never exceeds the JSON wall color', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBuilding(ctx, syntheticBuilding('B001'))
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    // fills[0] は接触影、fills[1] が壁グラデーション
    const stops = gradientStops(fills[1].fillStyle)
    expect(stops).not.toBeNull()
    expect(stops!.map((s) => s.offset)).toEqual([0, 1])
    const top = hexChannels(stops![0].color)
    const base = hexChannels(WALL)
    for (let i = 0; i < 3; i += 1) {
      expect(top[i]).toBeLessThanOrEqual(base[i])
      expect(top[i]).toBeGreaterThanOrEqual(base[i] * 0.95 - 1)
    }
    expect(channelSum(stops![1].color)).toBeLessThan(channelSum(stops![0].color))
    // 縦グラデーション（yが下向き）
    const grad = /^linear-gradient\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+);/.exec(fills[1].fillStyle)!
    expect(Number(grad[4])).toBeGreaterThan(Number(grad[2]))
  })

  it('overlays bands with a translucent darker fill and speckles roofs inside with a translucent parapet stroke', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    const building = syntheticBuilding('B001')
    drawFinal25DBuilding(ctx, building)
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    // contact shadow 1 + wall 1 + band base/overlay 2 + roof base 1 + roof speckle
    expect(channelsWithin(fills[2].fillStyle, BAND, 0.05)).toBe(true)
    expect(fills[2].alpha).toBe(1)
    expect(fills[3].alpha).toBeCloseTo(0.35, 9)
    expect(channelSum(fills[3].fillStyle)).toBeLessThan(channelSum(fills[2].fillStyle))
    expect(channelsWithin(fills[4].fillStyle, ROOF, 0.05)).toBe(true)
    const speckle = fills.slice(5)
    expect(speckle.length).toBeGreaterThan(0)
    expect(speckle.length).toBeLessThanOrEqual(20)
    for (const f of speckle) {
      expect(channelsWithin(f.fillStyle, ROOF, 0.05), f.fillStyle).toBe(true)
      expect(f.alpha).toBeGreaterThan(0)
      expect(f.alpha).toBeLessThan(1)
    }
    // speckle points lie inside the roof rectangle (fallback path records moveTo)
    const roofRings = parsePathRings(building.roofs[0])
    let lastMoveTo = { x: Number.NaN, y: Number.NaN }
    let fillIndex = -1
    for (const op of ops) {
      if (op.type === 'moveTo') lastMoveTo = { x: op.x, y: op.y }
      else if (op.type === 'fill') {
        fillIndex += 1
        if (fillIndex >= 5) expect(pointInRings(lastMoveTo, roofRings)).toBe(true)
      }
    }
    const strokes = ops.filter((o): o is StrokeOp => o.type === 'stroke')
    expect(strokes).toHaveLength(2)
    expect(strokes[0]).toMatchObject({ strokeStyle: '#4d463c', lineWidth: 1.25 })
    expect(strokes[1].lineWidth).toBe(3)
    expect(strokes[1].strokeStyle).toMatch(/^rgba\(\d+,\d+,\d+,0\.38\)$/)
  })

  it('varies roof/band tone deterministically by bid within ±5% (no Math.random)', () => {
    vi.stubGlobal('Path2D', undefined)
    const roofColors = new Set<string>()
    for (const bid of ['B001', 'B002', 'B011', 'B048', 'B080']) {
      const { ctx, ops } = createFakeCtx()
      drawFinal25DBuilding(ctx, syntheticBuilding(bid))
      const fills = ops.filter((o): o is FillOp => o.type === 'fill')
      expect(channelsWithin(fills[4].fillStyle, ROOF, 0.05), bid).toBe(true)
      expect(channelsWithin(fills[2].fillStyle, BAND, 0.05), bid).toBe(true)
      roofColors.add(fills[4].fillStyle)
    }
    expect(roofColors.size).toBeGreaterThanOrEqual(3)
    const first = createFakeCtx()
    drawFinal25DBuilding(first.ctx, syntheticBuilding('B001'))
    const second = createFakeCtx()
    drawFinal25DBuilding(second.ctx, syntheticBuilding('B001'))
    expect(JSON.stringify(second.ops)).toBe(JSON.stringify(first.ops))
  })

  it('falls back to the solid wall-top color (same fill count) when createLinearGradient is unavailable', () => {
    vi.stubGlobal('Path2D', undefined)
    const withGradient = createFakeCtx()
    drawFinal25DBuilding(withGradient.ctx, syntheticBuilding('B001'))
    const gradientFills = withGradient.ops.filter((o): o is FillOp => o.type === 'fill')
    const gradientTop = gradientStops(gradientFills[1].fillStyle)![0].color

    const { ctx, ops } = createFakeCtx()
    delete (ctx as unknown as { createLinearGradient?: unknown }).createLinearGradient
    drawFinal25DBuilding(ctx, syntheticBuilding('B001'))
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    expect(fills).toHaveLength(gradientFills.length)
    expect(fills[1].fillStyle).toBe(gradientTop)
    expect(gradientStops(fills[1].fillStyle)).toBeNull()
  })

  it('production wall gradients (2-stop) never brighten any wall beyond its JSON color', () => {
    vi.stubGlobal('Path2D', undefined)
    const { ctx, ops } = createFakeCtx()
    drawFinal25DBase(ctx, data, { showEquipment: false })
    const fills = ops.filter((o): o is FillOp => o.type === 'fill')
    const wallGradients = fills
      .map((f) => gradientStops(f.fillStyle))
      .filter((s): s is { offset: number; color: string }[] => s !== null && s.length === 2)
    const wallBaseColors = data.buildings.flatMap((b) => b.walls.map(() => b.colors.wall))
    expect(wallGradients).toHaveLength(wallBaseColors.length)
    wallGradients.forEach((stops, i) => {
      const top = hexChannels(stops[0].color)
      const base = hexChannels(wallBaseColors[i])
      for (let c = 0; c < 3; c += 1) {
        expect(top[c], `wall ${i} channel ${c}`).toBeLessThanOrEqual(base[c])
        expect(top[c]).toBeGreaterThanOrEqual(base[c] * 0.95 - 1)
      }
      expect(channelSum(stops[1].color)).toBeLessThan(channelSum(stops[0].color))
    })
  })
})

describe('drawShuttleStopLabels (screen-space shuttle stop labels)', () => {
  const cam: Final25DCamera = { cx: 813, cy: 731, scale: 1.5, fitScale: 0.5 }
  const viewport: Final25DViewport = { width: 1600, height: 1200 }
  const OFFSETS: Record<string, { x: number; y: number }> = {
    nursing: { x: 0, y: -16 },
    'sfc-iv': { x: 0, y: -16 },
    'main-hall': { x: 0, y: 20 },
    delta: { x: 0, y: 19 },
  }
  const stopById = (id: string) => SHUTTLE_STOPS.find((s) => s.id === id)!

  function expectedLabelPos(stop: (typeof SHUTTLE_STOPS)[number], c: Final25DCamera) {
    const off = OFFSETS[stop.id]
    const fontPx = Math.max(13, Math.min(18, 13 * c.scale))
    const stopScreen = mapToCanvas(c, viewport, stop.point)
    const base = mapToCanvas(c, viewport, {
      x: stop.point.x + off.x,
      y: stop.point.y + off.y,
    })
    const minDy = fontPx + 6
    let sy = base.y
    if (off.y > 0) sy = Math.max(base.y, stopScreen.y + minDy)
    else if (off.y < 0) sy = Math.min(base.y, stopScreen.y - minDy)
    return { fontPx, stopScreen, base, expectedY: sy }
  }

  it('draws all four labels in screen space with the spec style at scale 1.5', () => {
    const { ctx, ops } = createFakeCtx()
    drawShuttleStopLabels(ctx, cam, viewport)

    const fills = ops.filter((o): o is TextOp => o.type === 'fillText')
    const strokes = ops.filter((o): o is TextOp => o.type === 'strokeText')
    expect(fills).toHaveLength(SHUTTLE_STOPS.length)
    expect(strokes).toHaveLength(SHUTTLE_STOPS.length)

    for (const stop of SHUTTLE_STOPS) {
      const { fontPx, base, expectedY } = expectedLabelPos(stop, cam)
      expect(fontPx).toBe(18)
      const fill = fills.find((o) => o.text === stop.label)
      const stroke = strokes.find((o) => o.text === stop.label)
      expect(fill, `fillText for ${stop.id}`).toBeDefined()
      expect(stroke, `strokeText for ${stop.id}`).toBeDefined()
      expect(fill!.x).toBeCloseTo(base.x, 6)
      expect(fill!.y).toBeCloseTo(expectedY, 6)
      expect(stroke!.x).toBeCloseTo(fill!.x, 6)
      expect(stroke!.y).toBeCloseTo(fill!.y, 6)
      expect(fill!.fillStyle).toBe('#1f3d34')
      expect(fill!.strokeStyle).toBe('#ffffff')
      expect(fill!.lineWidth).toBe(3)
      expect(fill!.font).toMatch(/^700 18px /)
      expect(stroke!.font).toBe(fill!.font)
    }

    // scale 1.5: design offsets 19*1.5=28.5 / 20*1.5=30 exceed fontPx+6=24, so base offsets are used.
    const delta = fills.find((o) => o.text === stopById('delta').label)!
    const deltaStop = mapToCanvas(cam, viewport, stopById('delta').point)
    expect(delta.y).toBeCloseTo(deltaStop.y + 19 * 1.5, 6)
    expect(delta.x).toBeCloseTo(deltaStop.x, 6)

    const mainHall = fills.find((o) => o.text === stopById('main-hall').label)!
    const mainHallStop = mapToCanvas(cam, viewport, stopById('main-hall').point)
    expect(mainHall.y).toBeCloseTo(mainHallStop.y + 20 * 1.5, 6)

    for (const id of ['nursing', 'sfc-iv'] as const) {
      const stop = stopById(id)
      const fill = fills.find((o) => o.text === stop.label)!
      const stopScreen = mapToCanvas(cam, viewport, stop.point)
      expect(fill.y, `${id} label above stop`).toBeLessThan(stopScreen.y)
    }

    // Each label is stroked first, then filled.
    for (const stop of SHUTTLE_STOPS) {
      const strokeIdx = ops.findIndex((o) => o.type === 'strokeText' && o.text === stop.label)
      const fillIdx = ops.findIndex((o) => o.type === 'fillText' && o.text === stop.label)
      expect(strokeIdx, `stroke before fill for ${stop.id}`).toBeGreaterThanOrEqual(0)
      expect(fillIdx, `fill after stroke for ${stop.id}`).toBeGreaterThan(strokeIdx)
    }
  })

  it('keeps at least fontPx+6 vertical gap from the stop marker at low zoom (scale 0.5)', () => {
    const lowCam: Final25DCamera = { ...cam, scale: 0.5 }
    const { ctx, ops } = createFakeCtx()
    drawShuttleStopLabels(ctx, lowCam, viewport)

    const fills = ops.filter((o): o is TextOp => o.type === 'fillText')
    expect(fills).toHaveLength(SHUTTLE_STOPS.length)

    const fontPx = 13
    const minDy = fontPx + 6
    for (const stop of SHUTTLE_STOPS) {
      const { expectedY } = expectedLabelPos(stop, lowCam)
      const fill = fills.find((o) => o.text === stop.label)!
      const stopScreen = mapToCanvas(lowCam, viewport, stop.point)
      expect(fill.font).toMatch(/^700 13px /)
      expect(fill.y).toBeCloseTo(expectedY, 6)
      if (OFFSETS[stop.id].y > 0) {
        expect(fill.y - stopScreen.y, `${stop.id} below gap`).toBeGreaterThanOrEqual(minDy - 1e-9)
      } else {
        expect(stopScreen.y - fill.y, `${stop.id} above gap`).toBeGreaterThanOrEqual(minDy - 1e-9)
      }
    }

    const delta = fills.find((o) => o.text === stopById('delta').label)!
    const deltaStop = mapToCanvas(lowCam, viewport, stopById('delta').point)
    expect(delta.y).toBeCloseTo(deltaStop.y + minDy, 6)

    const mainHall = fills.find((o) => o.text === stopById('main-hall').label)!
    const mainHallStop = mapToCanvas(lowCam, viewport, stopById('main-hall').point)
    expect(mainHall.y).toBeCloseTo(mainHallStop.y + minDy, 6)
  })
})

describe('Phase 7 label style: white fill + black outline', () => {
  // 横潰れ補正（x方向に約1.254倍展開）後も4ラベルが画面内に収まる幅にする
  const viewport: Final25DViewport = { width: 2200, height: 1462 }
  const overviewCam: Final25DCamera = { cx: 813, cy: 731, scale: 1, fitScale: 1 }
  const detailCam: Final25DCamera = { cx: 813, cy: 731, scale: 2, fitScale: 1 }

  function withHostileColors(labels: readonly Final25DLabel[]): Final25DLabel[] {
    return labels.map((l) => ({ ...l, fill: '#ff0000', halo: '#00ff00' }))
  }

  it('drawFinal25DLabels draws only verified overview (4) labels with #ffffff fill / #000000 stroke', () => {
    const { ctx, ops } = createFakeCtx()
    const labels = {
      detail: withHostileColors(data.labels.detail),
      overview: withHostileColors(data.labels.overview),
    }
    drawFinal25DLabels(ctx, labels, overviewCam, viewport)

    const textOps = ops.filter((o): o is TextOp => o.type === 'fillText' || o.type === 'strokeText')
    const strokeTexts = textOps.filter((o) => o.type === 'strokeText')
    const fillTexts = textOps.filter((o) => o.type === 'fillText')
    expect(strokeTexts).toHaveLength(4)
    expect(fillTexts).toHaveLength(4)
    expect(new Set(fillTexts.map((o) => o.text))).toEqual(
      new Set(data.labels.overview.map((l) => l.text)),
    )
    expect(new Set(strokeTexts.map((o) => o.text))).toEqual(
      new Set(data.labels.overview.map((l) => l.text)),
    )
    for (const op of textOps) {
      expect(op.strokeStyle).toBe('#000000')
      expect(op.lineWidth).toBeGreaterThan(0)
    }
    for (const op of fillTexts) {
      expect(op.fillStyle).toBe('#ffffff')
    }
    // Only official verified names are drawn; no B### IDs
    for (const op of fillTexts) {
      expect(Object.values(OFFICIAL_FACILITY_NAMES)).toContain(op.text)
      expect(op.text).not.toMatch(/B\d{3}/)
    }
  })

  it('drawFinal25DLabels draws only verified detail (7) labels with #ffffff fill / #000000 stroke', () => {
    const { ctx, ops } = createFakeCtx()
    const labels = {
      detail: withHostileColors(data.labels.detail),
      overview: withHostileColors(data.labels.overview),
    }
    // 全7ラベルが画面内に入る十分なビューポート（横潰れ補正後のx展開も含め、ビューポート外除外の影響を受けない）
    drawFinal25DLabels(ctx, labels, detailCam, { width: 4000, height: 2400 })

    const textOps = ops.filter((o): o is TextOp => o.type === 'fillText' || o.type === 'strokeText')
    const fillTexts = textOps.filter((o) => o.type === 'fillText')
    const strokeTexts = textOps.filter((o) => o.type === 'strokeText')
    expect(strokeTexts).toHaveLength(7)
    expect(fillTexts).toHaveLength(7)
    expect(new Set(fillTexts.map((o) => o.text))).toEqual(
      new Set(data.labels.detail.map((l) => l.text)),
    )
    expect(new Set(strokeTexts.map((o) => o.text))).toEqual(
      new Set(data.labels.detail.map((l) => l.text)),
    )
    for (const op of textOps) {
      expect(op.strokeStyle).toBe('#000000')
      expect(op.lineWidth).toBeGreaterThan(0)
    }
    for (const op of fillTexts) {
      expect(op.fillStyle).toBe('#ffffff')
    }
    for (const op of fillTexts) {
      expect(Object.values(OFFICIAL_FACILITY_NAMES)).toContain(op.text)
      expect(op.text).not.toMatch(/B\d{3}/)
    }
  })

  it('drawFinal25DLogicalLabels uses overview (4) for wide views and detail (7) for zoomed views, ignoring JSON colors', () => {
    const mapW = data.meta.canvas.w

    const overviewFake = createFakeCtx()
    const hostile = {
      detail: withHostileColors(data.labels.detail),
      overview: withHostileColors(data.labels.overview),
    }
    drawFinal25DLogicalLabels(
      overviewFake.ctx,
      hostile,
      { x: 200, y: 0, w: 1400, h: 1462 },
      mapW,
    )
    const overviewTexts = overviewFake.ops.filter(
      (o): o is TextOp => o.type === 'fillText' || o.type === 'strokeText',
    )
    const overviewFills = overviewTexts.filter((o) => o.type === 'fillText')
    expect(overviewFills).toHaveLength(4)
    expect(new Set(overviewFills.map((o) => o.text))).toEqual(
      new Set(data.labels.overview.map((l) => l.text)),
    )
    for (const op of overviewTexts) {
      expect(op.strokeStyle).toBe('#000000')
    }
    for (const op of overviewFills) {
      expect(op.fillStyle).toBe('#ffffff')
    }

    const detailFake = createFakeCtx()
    drawFinal25DLogicalLabels(
      detailFake.ctx,
      hostile,
      { x: 500, y: 0, w: 1000, h: 1462 },
      mapW,
    )
    const detailTexts = detailFake.ops.filter(
      (o): o is TextOp => o.type === 'fillText' || o.type === 'strokeText',
    )
    const detailFills = detailTexts.filter((o) => o.type === 'fillText')
    expect(detailFills).toHaveLength(7)
    expect(new Set(detailFills.map((o) => o.text))).toEqual(
      new Set(data.labels.detail.map((l) => l.text)),
    )
    for (const op of detailTexts) {
      expect(op.strokeStyle).toBe('#000000')
      expect(op.text).not.toMatch(/B\d{3}/)
      expect(Object.values(OFFICIAL_FACILITY_NAMES)).toContain(op.text)
    }
    for (const op of detailFills) {
      expect(op.fillStyle).toBe('#ffffff')
    }
  })

})

describe('Phase 10 label kinds: styles, drawing, obstacles, overview placement, selection priority', () => {
  const phone: Final25DViewport = { width: 390, height: 844 }
  const desktop: Final25DViewport = { width: 1440, height: 900 }
  const mapW = 1626
  const mapH = 1462
  const measure = (text: string, fs: number): number => [...text].length * fs * 0.85
  const oneEmMeasure = (text: string, fontSizePx: number): number =>
    [...text].length * fontSizePx

  function fitCam(viewport: Final25DViewport): Final25DCamera {
    const fitScale = computeFitScale(mapW, mapH, viewport)
    return { cx: mapW / 2, cy: mapH / 2, scale: fitScale, fitScale }
  }

  function detailCamFor(label: Final25DLabel, viewport: Final25DViewport): Final25DCamera {
    const fitScale = computeFitScale(mapW, mapH, viewport)
    return { cx: label.x, cy: label.y, scale: fitScale * FINAL25D_MAX_ZOOM_FACTOR, fitScale }
  }

  function textOps(ops: Op[]): TextOp[] {
    return ops.filter((o): o is TextOp => o.type === 'fillText' || o.type === 'strokeText')
  }

  function boxesIntersect(a: Final25DRect, b: Final25DRect): boolean {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  }

  it('defines official/candidate/candidate-group/area/selected/unknown styles with the exact Phase 10 palette', () => {
    expect(LABEL_KIND_STYLES.official).toEqual({
      fill: '#ffffff',
      stroke: '#000000',
      fontWeight: 700,
      fontSizeScale: 1,
    })
    expect(LABEL_KIND_STYLES.unknown).toEqual(LABEL_KIND_STYLES.official)
    expect(LABEL_KIND_STYLES.candidate).toEqual({
      fill: '#fde68a',
      stroke: '#000000',
      fontWeight: 700,
      fontSizeScale: 0.94,
    })
    expect(LABEL_KIND_STYLES['candidate-group']).toEqual({
      fill: '#fde68a',
      stroke: '#000000',
      fontWeight: 700,
      fontSizeScale: 0.9,
    })
    expect(LABEL_KIND_STYLES.area).toEqual({
      fill: '#bae6fd',
      stroke: '#000000',
      fontWeight: 700,
      fontSizeScale: 0.88,
    })
    expect(LABEL_KIND_STYLES.selected).toEqual({
      fill: '#fef08a',
      stroke: '#000000',
      fontWeight: 800,
      fontSizeScale: 0.96,
    })
  })

  it('applies per-kind font scale while keeping the 1-arg official signature and 12-18px clamp', () => {
    const cam: Final25DCamera = { cx: 813, cy: 731, scale: 0.5, fitScale: 0.5 }
    const official = final25DLabelFontSizePx(cam)
    expect(final25DLabelFontSizePx(cam, 'official')).toBe(official)
    expect(final25DLabelFontSizePx(cam, 'unknown')).toBe(official)
    expect(official).toBe(15)
    const candidate = final25DLabelFontSizePx(cam, 'candidate')
    const candidateGroup = final25DLabelFontSizePx(cam, 'candidate-group')
    const area = final25DLabelFontSizePx(cam, 'area')
    const selected = final25DLabelFontSizePx(cam, 'selected')
    for (const size of [official, candidate, candidateGroup, area, selected]) {
      expect(size).toBeGreaterThanOrEqual(12)
      expect(size).toBeLessThanOrEqual(18)
    }
    expect(candidate).toBeLessThan(official)
    expect(candidateGroup).toBeLessThan(candidate)
    expect(area).toBeLessThan(official)
    expect(area).toBeLessThan(candidate)
    expect(selected).toBeLessThan(official)
    expect(selected).toBeGreaterThan(area)

    // 低倍率・高倍率でも 12..18 にクランプされる
    const low: Final25DCamera = { cx: 813, cy: 731, scale: 0.1, fitScale: 0.1 }
    const high: Final25DCamera = { cx: 813, cy: 731, scale: 4, fitScale: 0.45 }
    for (const kind of [
      undefined,
      'official',
      'candidate',
      'candidate-group',
      'area',
      'selected',
      'unknown',
    ] as const) {
      expect(final25DLabelFontSizePx(low, kind)).toBe(12)
      expect(final25DLabelFontSizePx(high, kind)).toBe(18)
    }
  })

  it('draws each labelKind with its own fill/stroke/weight and ignores hostile input JSON colors', () => {
    const labels = buildPhase10Labels({ showCandidateLabels: true, selectedBuildingId: 'B046' })
    const byKind = (kind: string): Final25DLabel => {
      const found = labels.detail.find((l) => l.labelKind === kind)
      expect(found, `label kind ${kind}`).toBeDefined()
      return { ...found!, fill: '#ff0000', halo: '#00ff00', fontWeight: 100 }
    }
    const cases: { kind: 'official' | 'candidate' | 'area' | 'selected'; fill: string; weight: number }[] = [
      { kind: 'official', fill: '#ffffff', weight: 700 },
      { kind: 'candidate', fill: '#fde68a', weight: 700 },
      { kind: 'area', fill: '#bae6fd', weight: 700 },
      { kind: 'selected', fill: '#fef08a', weight: 800 },
    ]
    for (const c of cases) {
      const label = byKind(c.kind)
      const cam = detailCamFor(label, phone)
      const fake = createFakeCtx()
      const placed = drawFinal25DLabels(
        fake.ctx,
        { detail: [label], overview: [label] },
        cam,
        phone,
      )
      expect(placed).toHaveLength(1)
      const ops = textOps(fake.ops)
      const stroke = ops.find((o) => o.type === 'strokeText')!
      const fill = ops.find((o) => o.type === 'fillText')!
      expect(stroke.strokeStyle).toBe('#000000')
      expect(stroke.lineWidth).toBeGreaterThanOrEqual(2)
      expect(fill.fillStyle).toBe(c.fill)
      expect(fill.font).toContain(`${c.weight} `)
    }
  })

  it('OFF draws only official labels (white fill, black stroke) from the 51 confirmed candidates, no 名称確認中, no duplicates', () => {
    const labels = buildPhase10Labels()
    expect(labels.detail).toHaveLength(51)
    const hostile = {
      detail: labels.detail.map((l) => ({ ...l, fill: '#ff0000', halo: '#00ff00' })),
      overview: labels.overview.map((l) => ({ ...l, fill: '#ff0000', halo: '#00ff00' })),
    }
    const cam = fitCam(desktop)
    const fake = createFakeCtx()
    const placed = drawFinal25DLabels(fake.ctx, hostile, cam, desktop)
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.length).toBeLessThanOrEqual(51)
    const ops = textOps(fake.ops)
    const fills = ops.filter((o) => o.type === 'fillText')
    const strokes = ops.filter((o) => o.type === 'strokeText')
    expect(fills).toHaveLength(placed.length)
    expect(strokes).toHaveLength(placed.length)
    for (const op of fills) expect(op.fillStyle).toBe('#ffffff')
    for (const op of strokes) expect(op.strokeStyle).toBe('#000000')
    const texts = fills.map((o) => o.text)
    expect(new Set(texts).size).toBe(placed.length)
    for (const text of texts) {
      expect(text).not.toContain('名称確認中')
      expect(text).not.toMatch(/B\d{3}/)
    }
    for (const item of placed) expect(item.label.labelKind).toBe('official')
  })

  it('ON has 75 label candidates (official 51 + positional 22 + areas 2) and draws collision-free styled labels without forbidden text', () => {
    const labels = buildPhase10Labels({ showCandidateLabels: true })
    expect(labels.detail).toHaveLength(75)
    const uniqueDetailTexts = labels.detail.map((l) => l.text)
    expect(new Set(uniqueDetailTexts).size).toBe(75)
    for (const expected of [
      'Δ館（西棟）',
      '渡り廊下（共用棟・本館間）',
      'ソルト・ハウス',
      'βヴィレッジ',
      '中等部・高等部',
    ]) {
      expect(uniqueDetailTexts).toContain(expected)
    }
    const cam: Final25DCamera = { cx: mapW / 2, cy: mapH / 2, scale: 1.5, fitScale: 0.45 }
    const viewport: Final25DViewport = { width: 2800, height: 2500 }
    const fake = createFakeCtx()
    const placed = drawFinal25DLabels(fake.ctx, labels, cam, viewport)
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.length).toBeLessThanOrEqual(75)
    const fills = textOps(fake.ops).filter((o) => o.type === 'fillText')
    expect(fills).toHaveLength(placed.length)
    const texts = fills.map((o) => o.text)
    expect(new Set(texts).size).toBe(placed.length)
    for (const text of texts) {
      expect(text).not.toContain('名称確認中')
      expect(text).not.toMatch(/B\d{3}/)
    }
    const shownKinds = new Set(placed.map((p) => p.label.labelKind))
    expect(shownKinds.has('official')).toBe(true)
    expect(shownKinds.has('candidate') || shownKinds.has('area')).toBe(true)
    for (const op of fills) {
      const item = placed.find((p) => p.label.text === op.text)!
      const style = LABEL_KIND_STYLES[item.label.labelKind ?? 'official']
      expect(op.fillStyle).toBe(style.fill)
      expect(op.strokeStyle).toBe('#000000')
    }
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(boxesIntersect(placed[i].box, placed[j].box)).toBe(false)
      }
    }
  })

  function expectPlacementInvariants(
    placed: readonly ReturnType<typeof layoutFinal25DLabels>[number][],
    viewport: Final25DViewport,
  ): void {
    for (const item of placed) {
      expect(item.displacementPx).toBeLessThanOrEqual(48)
      expect(item.displacementPx).toBeCloseTo(
        Math.hypot(item.sx - item.anchorX, item.sy - item.anchorY),
        9,
      )
      expect(item.box.left).toBeGreaterThanOrEqual(0)
      expect(item.box.right).toBeLessThanOrEqual(viewport.width)
      expect(item.box.top).toBeGreaterThanOrEqual(0)
      expect(item.box.bottom).toBeLessThanOrEqual(viewport.height)
      expect(item.fontSizePx).toBeGreaterThanOrEqual(12)
      expect(item.fontSizePx).toBeLessThanOrEqual(18)
    }
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(boxesIntersect(placed[i].box, placed[j].box)).toBe(false)
      }
    }
  }

  it('desktop overview 1440x900 places a collision-free subset of confirmed labels within the 48px displacement cap', () => {
    const labels = buildPhase10Labels()
    const cam = fitCam(desktop)
    const fake = createFakeCtx()
    const placed = drawFinal25DLabels(fake.ctx, labels, cam, desktop)
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.length).toBeLessThanOrEqual(51)
    expect(placed.every((p) => p.label.labelKind === 'official')).toBe(true)
    expectPlacementInvariants(placed, desktop)
  })

  it('mobile portrait overview places only a collision-free subset within 48px of anchors, fully inside, never misassociated', () => {
    const labels = buildPhase10Labels()
    const cam = fitCam(phone)
    const fake = createFakeCtx()
    const placed = drawFinal25DLabels(fake.ctx, labels, cam, phone)
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.length).toBeLessThanOrEqual(51)
    expect(placed.every((p) => p.label.labelKind === 'official')).toBe(true)
    expectPlacementInvariants(placed, phone)
  })

  it('mobile landscape overview ON: no clipped labels, displacement <=48px, area omissions allowed', () => {
    const landscape: Final25DViewport = { width: 844, height: 390 }
    const labels = buildPhase10Labels({ showCandidateLabels: true })
    const cam = fitCam(landscape)
    const fake = createFakeCtx()
    const placed = drawFinal25DLabels(fake.ctx, labels, cam, landscape)
    expect(placed.length).toBeGreaterThan(0)
    expectPlacementInvariants(placed, landscape)
    // 欠けた文字を描かない: 描画されたテキストはすべて配置済みラベルと一致する
    const fills = textOps(fake.ops).filter((o) => o.type === 'fillText')
    expect(fills.map((o) => o.text).sort()).toEqual(placed.map((p) => p.label.text).sort())
  })

  it('rejects any candidate box overlapping an obstacle: shifts out when possible, otherwise omits', () => {
    const labels = buildPhase10Labels({ showCandidateLabels: true })
    const baseLabel = labels.detail.find((l) => l.labelKind === 'official')!
    const cam: Final25DCamera = { cx: baseLabel.x, cy: baseLabel.y, scale: 1.5, fitScale: 0.45 }
    const viewport: Final25DViewport = { width: 1200, height: 900 }
    const basePlaced = layoutFinal25DLabels([baseLabel], cam, viewport, {
      measure,
      density: 'detail',
    })
    expect(basePlaced).toHaveLength(1)
    const baseBox = basePlaced[0].box

    // 基準ボックスだけを障害物にすると、別シフトへ逃げて配置される
    const shifted = layoutFinal25DLabels([baseLabel], cam, viewport, {
      measure,
      density: 'detail',
      obstacles: [baseBox],
    })
    expect(shifted).toHaveLength(1)
    expect(boxesIntersect(shifted[0].box, baseBox)).toBe(false)

    // 全シフトを覆う障害物では省略される
    const huge: Final25DRect = { left: 0, top: 0, right: viewport.width, bottom: viewport.height }
    const omitted = layoutFinal25DLabels([baseLabel], cam, viewport, {
      measure,
      density: 'detail',
      obstacles: [huge],
    })
    expect(omitted).toEqual([])
  })

  it('never places a box overlapping given UI obstacles and never overlaps placed labels', () => {
    const labels = buildPhase10Labels({ showCandidateLabels: true })
    const viewport: Final25DViewport = { width: 1440, height: 900 }
    const cam = fitCam(viewport)
    const obstacles: Final25DRect[] = [
      { left: 0, top: 0, right: 260, bottom: 190 },
      { left: 1120, top: 0, right: 1440, bottom: 150 },
      { left: 0, top: 620, right: 1440, bottom: 900 },
    ]
    const placed = layoutFinal25DLabels(labels.overview, cam, viewport, {
      measure,
      density: 'overview',
      obstacles,
    })
    expect(placed.length).toBeGreaterThan(0)
    for (const item of placed) {
      for (const rect of obstacles) expect(boxesIntersect(item.box, rect)).toBe(false)
    }
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(boxesIntersect(placed[i].box, placed[j].box)).toBe(false)
      }
    }
  })

  it('keeps a near-top label fully inside via a downward shift within the displacement cap', () => {
    const labels = buildPhase10Labels()
    const baseLabel = labels.detail[0]
    const cam: Final25DCamera = { cx: 0, cy: 0, scale: 1, fitScale: 1 }

    // 画面上端付近: base は上端ではみ出すが、下方向シフト +1 で完全内包できる。
    const nearTop: Final25DLabel = { ...baseLabel, buildingId: 'B901', x: 0, y: -412 }
    const placedTop = layoutFinal25DLabels([nearTop], cam, phone, {
      measure: oneEmMeasure,
      density: 'detail',
    })
    expect(placedTop).toHaveLength(1)
    expect(placedTop[0].sy).toBeGreaterThan(10)
    expectPlacementInvariants(placedTop, phone)
  })

  it('clamps a near-left label horizontally so its box is fully inside the viewport', () => {
    const labels = buildPhase10Labels()
    const cam: Final25DCamera = { cx: 0, cy: 0, scale: 1, fitScale: 1 }
    // anchor x = 195 - 140 = 55px（左端付近）。補正率で割って補正後のアンカー位置を従来の55pxに合わせる。
    const nearLeft: Final25DLabel = {
      ...labels.detail[0],
      buildingId: 'B902',
      text: '国際学生寮（候補）',
      x: -140 / 1.253830527708,
      y: 0,
    }
    const placedLeft = layoutFinal25DLabels([nearLeft], cam, phone, {
      measure: oneEmMeasure,
      density: 'detail',
    })
    expect(placedLeft).toHaveLength(1)
    expect(placedLeft[0].anchorX).toBeCloseTo(55, 9)
    expect(placedLeft[0].sx).toBeGreaterThan(placedLeft[0].anchorX)
    expectPlacementInvariants(placedLeft, phone)
  })

  it('omits a label that cannot fit fully inside within 48px at the bottom edge (never draws clipped text)', () => {
    const labels = buildPhase10Labels()
    const cam: Final25DCamera = { cx: 0, cy: 0, scale: 1, fitScale: 1 }
    // anchor y = 422+458 = 880px（画面外）。-1段でも下端に収まらず、-2段は48px上限超えのため省略。
    const nearBottom: Final25DLabel = { ...labels.detail[0], buildingId: 'B903', x: 0, y: 458 }
    const placed = layoutFinal25DLabels([nearBottom], cam, phone, {
      measure: oneEmMeasure,
      density: 'detail',
    })
    expect(placed).toEqual([])
  })

  it('draws a leader line plus anchor dot for a displaced label, and none for an undisplaced label', () => {
    const labels = buildPhase10Labels({ showCandidateLabels: true })
    const baseLabel = labels.detail.find((l) => l.labelKind === 'official')!
    const cam: Final25DCamera = { cx: baseLabel.x, cy: baseLabel.y, scale: 1.5, fitScale: 0.45 }
    const viewport: Final25DViewport = { width: 1200, height: 900 }

    // 基準位置のまま: リーダーラインなし
    const plain = createFakeCtx()
    const placedPlain = drawFinal25DLabels(plain.ctx, { detail: [baseLabel], overview: [baseLabel] }, cam, viewport)
    expect(placedPlain).toHaveLength(1)
    expect(placedPlain[0].displacementPx).toBeCloseTo(0, 9)
    expect(plain.ops.filter((o) => o.type === 'arc')).toEqual([])
    expect(plain.ops.filter((o) => o.type === 'lineTo')).toEqual([])

    // 基準ボックスを障害物にすると1段ずれて配置され、リーダーライン＋アンカードットが出る
    const obstacles: Final25DRect[] = [placedPlain[0].box]
    const shiftedFake = createFakeCtx()
    const placedShifted = drawFinal25DLabels(
      shiftedFake.ctx,
      { detail: [baseLabel], overview: [baseLabel] },
      cam,
      viewport,
      { obstacles },
    )
    expect(placedShifted).toHaveLength(1)
    expect(placedShifted[0].displacementPx).toBeGreaterThan(placedShifted[0].fontSizePx * 0.9)
    expect(placedShifted[0].displacementPx).toBeLessThanOrEqual(48)
    const arcs = shiftedFake.ops.filter((o) => o.type === 'arc')
    const lineTos = shiftedFake.ops.filter((o) => o.type === 'lineTo')
    expect(arcs).toHaveLength(1)
    expect(arcs[0]).toMatchObject({
      x: placedShifted[0].anchorX,
      y: placedShifted[0].anchorY,
      radius: 2,
    })
    expect(lineTos).toHaveLength(1)
    expect(lineTos[0]).toMatchObject({ x: placedShifted[0].anchorX, y: placedShifted[0].anchorY })
    // ヒットテストはラベル箱のみ（リーダーライン上の点はヒットしない）
    expect(findPlacedLabelAt(placedShifted, { x: placedShifted[0].anchorX, y: placedShifted[0].anchorY })).toBeNull()
  })

  it('skips labels whose base box is completely outside the viewport', () => {
    const labels = buildPhase10Labels()
    const offscreen: Final25DLabel = {
      ...labels.detail[0],
      buildingId: 'B999',
      x: -100000,
      y: -100000,
    }
    const cam: Final25DCamera = { cx: 813, cy: 731, scale: 0.5, fitScale: 0.5 }
    expect(layoutFinal25DLabels([offscreen], cam, phone, { measure, density: 'detail' })).toEqual([])
  })

  it('moves the selected building label first for confirmed, candidate, multi-candidate and unconfirmed selections', () => {
    const multiId = PHASE10_POLICY.multiCandidateBuildingIds[0]
    const unconfirmedId = PHASE10_POLICY.unconfirmedBuildingIds[0]
    const probe = buildPhase10Labels({ showCandidateLabels: true })
    const multiExpected = probe.detail.find((l) => l.buildingId === multiId)!
    const cases: { id: string; expectedText: string; expectedKind: string }[] = [
      { id: 'B008', expectedText: 'Δ館（西棟）', expectedKind: 'official' },
      { id: 'B067', expectedText: 'βスタジオ', expectedKind: 'official' },
      { id: multiId, expectedText: multiExpected.text, expectedKind: 'candidate' },
      { id: unconfirmedId, expectedText: '選択中', expectedKind: 'selected' },
    ]
    for (const c of cases) {
      const labels = buildPhase10Labels({
        showCandidateLabels: true,
        selectedBuildingId: c.id,
      })
      const selectedLabels = labels.detail.filter((l) => l.buildingId === c.id)
      expect(selectedLabels).toHaveLength(1)
      expect(selectedLabels[0].text).toBe(c.expectedText)
      expect(selectedLabels[0].labelKind).toBe(c.expectedKind)
      if (c.expectedText === '選択中') {
        expect(labels.detail.filter((l) => l.text === '選択中')).toHaveLength(1)
      }
      const target = selectedLabels[0]
      const cam = detailCamFor(target, phone)
      const fake = createFakeCtx()
      const placed = drawFinal25DLabels(fake.ctx, labels, cam, phone, {
        selectedBuildingId: c.id,
      })
      expect(placed.length).toBeGreaterThan(0)
      expect(placed[0].label.buildingId).toBe(c.id)
      expect(placed[0].label.text).toBe(c.expectedText)
      const fills = textOps(fake.ops).filter((o) => o.type === 'fillText')
      expect(fills.map((o) => o.text)).toContain(c.expectedText)
      for (const op of fills) expect(op.text).not.toContain('名称確認中')
    }
  })

  it('max zoom: every Phase 11 ON label is placed when centered individually at the real mobile max zoom', () => {
    const labels = buildPhase10Labels({ showCandidateLabels: true })
    expect(labels.detail).toHaveLength(75)
    const viewport: Final25DViewport = { width: 390, height: 844 }
    const fitScale = computeFitScale(1626, 1462, viewport)
    const maxScale = fitScale * FINAL25D_MAX_ZOOM_FACTOR
    for (const label of labels.detail) {
      const cam: Final25DCamera = { cx: label.x, cy: label.y, scale: maxScale, fitScale }
      // 現実条件: そのラベルを画面中央に寄せた状態で単独配置できること（detailズーム/パンで到達可能）。
      const placed = layoutFinal25DLabels([label], cam, viewport, {
        measure: oneEmMeasure,
        density: 'detail',
      })
      expect(placed, `label ${label.text} should be placed at max zoom when centered`).toHaveLength(1)
      expect(placed[0].fontSizePx).toBeGreaterThanOrEqual(12)
      expect(placed[0].fontSizePx).toBeLessThanOrEqual(18)
      expectPlacementInvariants(placed, viewport)
    }
  })

  it('findPlacedLabelAt returns the label inside its box and null outside', () => {
    const labels = buildPhase10Labels({ showCandidateLabels: true })
    const fitScale = computeFitScale(1626, 1462, phone)
    const cam: Final25DCamera = {
      cx: 813,
      cy: 731,
      scale: fitScale * FINAL25D_MAX_ZOOM_FACTOR,
      fitScale,
    }
    const placed = layoutFinal25DLabels(labels.detail, cam, phone, {
      measure,
      density: 'detail',
    })
    expect(placed.length).toBeGreaterThan(0)
    for (const item of placed) {
      const center = { x: (item.box.left + item.box.right) / 2, y: (item.box.top + item.box.bottom) / 2 }
      expect(findPlacedLabelAt(placed, center)).toBe(item)
    }
    expect(findPlacedLabelAt(placed, { x: -99999, y: -99999 })).toBeNull()
    const first = placed[0]
    expect(
      findPlacedLabelAt(placed, { x: first.box.right + 0.01, y: (first.box.top + first.box.bottom) / 2 }),
    ).toBeNull()
  })
})
