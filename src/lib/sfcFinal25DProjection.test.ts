/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import { validateFinal25DMapData } from './sfcFinal25DData'
import {
  FINAL25D_DETAIL_ZOOM_THRESHOLD,
  FINAL25D_FIT_PADDING,
  FINAL25D_HORIZONTAL_COMPENSATION,
  FINAL25D_MAX_ZOOM_FACTOR,
  computeFitScale,
  canvasToMap,
  clampCamera,
  fitCamera,
  labelDensityForCamera,
  labelsForCamera,
  mapToCanvas,
  northScreenAngleRad,
  panCamera,
  parsePathRings,
  planeToScreen,
  planeToWorld,
  resizeCamera,
  screenToPlane,
  screenToWorld,
  worldToPlane,
  worldToScreen,
  zoomCameraAt,
  type Final25DViewport,
  type Point,
} from './sfcFinal25DProjection'
import { final25DLabelFontSizePx, layoutFinal25DLabels } from './sfcFinal25DArt'
import { CONNECTOR_CENTERLINE, CONNECTOR_JUNCTION } from './sfcShuttleRoute'

const data = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const P = data.meta.projection.params
const MAP_W = data.meta.canvas.w
const MAP_H = data.meta.canvas.h

describe('2.5D projection (fixed B design)', () => {
  it('matches the declared forward affine formula and origin', () => {
    const t = (P.theta_deg * Math.PI) / 180
    const c = Math.cos(t)
    const s = Math.sin(t)
    const r = ((P.rotation_deg ?? 0) * Math.PI) / 180
    const rc = Math.cos(r)
    const rs = Math.sin(r)
    for (const [xw, yw] of [[0, 0], [100, 0], [0, 100], [345.6, 789.1], [-50, 22.7]]) {
      const got = worldToScreen(xw, yw, P)
      const bx = P.scale * (xw * c - yw * s)
      const by = -P.scale * P.tilt * (xw * s + yw * c)
      expect(got.x).toBeCloseTo(bx * rc - by * rs + P.origin.ox, 9)
      expect(got.y).toBeCloseTo(bx * rs + by * rc + P.origin.oy, 9)
    }
    expect(worldToScreen(0, 0, P)).toEqual({ x: -206.28, y: -203.7 })
  })

  it('inverts screen→world and plane↔world consistently (round trip)', () => {
    for (const [xw, yw] of [[0, 4], [120, 250], [800, 600], [0.5, 0.25], [-40, 900]]) {
      const scr = worldToScreen(xw, yw, P)
      const w = screenToWorld(scr.x, scr.y, P)
      expect(w.xw).toBeCloseTo(xw, 9)
      expect(w.yw).toBeCloseTo(yw, 9)
      const pl = screenToPlane(scr.x, scr.y, P)
      const back = planeToScreen(pl.xSvg, pl.ySvg, P)
      expect(back.x).toBeCloseTo(scr.x, 9)
      expect(back.y).toBeCloseTo(scr.y, 9)
    }
    expect(planeToWorld(10, 20)).toEqual({ xw: 20, yw: 10 })
    expect(worldToPlane({ xw: 20, yw: 10 })).toEqual({ xSvg: 10, ySvg: 20 })
  })

  it('keeps every roof vertex equal to the projected plane footprint (80 buildings / 81 rings / 878 vertices)', () => {
    let vertices = 0
    let maxErr = 0
    let rings = 0
    for (const b of data.buildings) {
      const roofRings = b.roofs.flatMap((d) => parsePathRings(d))
      expect(roofRings).toHaveLength(b.planeFootprint.length)
      roofRings.forEach((ring, ri) => {
        rings += 1
        const fp = b.planeFootprint[ri]
        expect(ring).toHaveLength(fp.length)
        ring.forEach((pt, k) => {
          const exp = planeToScreen(fp[k][0], fp[k][1], P)
          maxErr = Math.max(maxErr, Math.hypot(pt.x - exp.x, pt.y - exp.y))
          vertices += 1
        })
      })
    }
    expect(data.buildings).toHaveLength(80)
    expect(rings).toBe(81)
    expect(vertices).toBe(878)
    expect(maxErr).toBeCloseTo(0.0119, 3)
    expect(maxErr).toBeLessThan(0.02)
  })

  it('derives the north direction from the forward formula (not metadata text)', () => {
    const o = worldToScreen(0, 0, P)
    const n = worldToScreen(0, 1, P)
    const expected = Math.atan2(n.x - o.x, -(n.y - o.y))
    expect(northScreenAngleRad(P)).toBeCloseTo(expected, 10)
    // 公式構内図の標準向き：北は画面右（時計回り90°）
    expect(P.rotation_deg).toBeCloseTo(74.7565535803123, 9)
    expect((northScreenAngleRad(P) * 180) / Math.PI).toBeCloseTo(90, 6)
  })
})

describe('horizontal squash compensation', () => {
  it('FINAL25D_HORIZONTAL_COMPENSATION matches the production-params east/north axis-length ratio', () => {
    const o = worldToScreen(0, 0, P)
    const e = worldToScreen(1, 0, P)
    const n = worldToScreen(0, 1, P)
    const eastLen = Math.hypot(e.x - o.x, e.y - o.y)
    const northLen = Math.hypot(n.x - o.x, n.y - o.y)
    expect(eastLen).toBeCloseTo(1.983, 3)
    expect(northLen).toBeCloseTo(1.582, 3)
    expect(FINAL25D_HORIZONTAL_COMPENSATION).toBeCloseTo(eastLen / northLen, 3)
  })

  it('map↔canvas round-trips under compensation and fit uses effective width', () => {
    const viewport: Final25DViewport = { width: 844, height: 390 }
    const fit = fitCamera(MAP_W, MAP_H, viewport)
    expect(fit.fitScale).toBeCloseTo(
      Math.min(
        (viewport.width - FINAL25D_FIT_PADDING * 2) / (MAP_W * FINAL25D_HORIZONTAL_COMPENSATION),
        (viewport.height - FINAL25D_FIT_PADDING * 2) / MAP_H,
      ),
      9,
    )
    expect(fit.fitScale).toBeCloseTo(computeFitScale(MAP_W, MAP_H, viewport), 9)
    const cam = zoomCameraAt(fit, 2, { x: 200, y: 150 }, MAP_W, MAP_H, viewport)
    for (const pt of [
      { x: 0, y: 0 },
      { x: MAP_W / 2, y: MAP_H / 2 },
      { x: MAP_W - 1, y: MAP_H - 1 },
      { x: 123.4, y: 987.6 },
    ]) {
      const onCanvas = mapToCanvas(cam, viewport, pt)
      const back = canvasToMap(cam, viewport, onCanvas)
      expect(back.x).toBeCloseTo(pt.x, 6)
      expect(back.y).toBeCloseTo(pt.y, 6)
    }
    // x方向だけ補正率で伸び、yは従来どおり
    const c = mapToCanvas(cam, viewport, { x: cam.cx + 10, y: cam.cy + 10 })
    expect(c.x - viewport.width / 2).toBeCloseTo(10 * cam.scale * FINAL25D_HORIZONTAL_COMPENSATION, 9)
    expect(c.y - viewport.height / 2).toBeCloseTo(10 * cam.scale, 9)
  })
})

describe('camera fit / zoom / pan / density', () => {
  const viewports: Final25DViewport[] = [
    { width: 390, height: 760 }, // スマホ縦
    { width: 844, height: 390 }, // スマホ横
    { width: 1440, height: 800 }, // PC横
  ]

  it.each(viewports)('fit-to-bounds shows the entire map initially (%o)', (viewport) => {
    const cam = fitCamera(MAP_W, MAP_H, viewport)
    for (const corner of [
      { x: 0, y: 0 },
      { x: MAP_W, y: 0 },
      { x: 0, y: MAP_H },
      { x: MAP_W, y: MAP_H },
    ]) {
      const s = mapToCanvas(cam, viewport, corner)
      expect(s.x).toBeGreaterThanOrEqual(-1e-6)
      expect(s.x).toBeLessThanOrEqual(viewport.width + 1e-6)
      expect(s.y).toBeGreaterThanOrEqual(-1e-6)
      expect(s.y).toBeLessThanOrEqual(viewport.height + 1e-6)
    }
    expect(cam.cx).toBe(MAP_W / 2)
    expect(cam.cy).toBe(MAP_H / 2)
    expect(cam.scale).toBeCloseTo(cam.fitScale, 9)
    expect(labelDensityForCamera(cam)).toBe('overview')
    expect(labelsForCamera(data.labels, cam)).toHaveLength(4)
  })

  // スマホ代表サイズ（縦・横）すべてで初期fit時に看護医療学部棟＋ラベル＋
  // 接続道路＋交差点が画面内に収まること。ラベルは最小12px・画面空間描画のため
  // 地図矩形のフィットだけでは右端からはみ出す（2026-12-25監査スクショ由来の回帰防止）。
  const phoneSizes: { label: string; width: number; height: number }[] = [
    { label: '375x667 portrait', width: 375, height: 667 },
    { label: '375x667 landscape', width: 667, height: 375 },
    { label: '390x844 portrait', width: 390, height: 844 },
    { label: '390x844 landscape', width: 844, height: 390 },
    { label: '402x874 portrait', width: 402, height: 874 },
    { label: '402x874 landscape', width: 874, height: 402 },
    { label: '430x932 portrait', width: 430, height: 932 },
    { label: '430x932 landscape', width: 932, height: 430 },
  ]
  it.each(phoneSizes)(
    'initial fit contains nursing building + label + connector + junction ($label)',
    ({ width, height }) => {
      const viewport: Final25DViewport = { width, height }
      const cam = fitCamera(MAP_W, MAP_H, viewport)
      const inside = (x: number, y: number, margin: number) =>
        x >= margin && x <= viewport.width - margin && y >= margin && y <= viewport.height - margin

      // 看護医療学部棟（B080）の屋根・壁・帯の全ポリゴン頂点
      const nursing = data.buildings.find((b) => b.bid === 'B080')!
      const nursingPts = [...nursing.roofs, ...nursing.walls, ...nursing.bands].flatMap((d) =>
        parsePathRings(d),
      )
      expect(nursingPts.length).toBeGreaterThan(0)
      for (const ring of nursingPts) {
        for (const p of ring) {
          const s = mapToCanvas(cam, viewport, p)
          expect(inside(s.x, s.y, 0)).toBe(true)
        }
      }

      // ラベル箱（画面空間・最小12px前提）。縁取り分として4pxの内側余白を要求する
      const label = data.labels.overview.find((l) => l.text === '看護医療学部棟')!
      const fontPx = final25DLabelFontSizePx(cam, 'official')
      const textW = [...label.text].length * fontPx
      const padX = Math.max(3, fontPx * 0.25)
      const anchor = mapToCanvas(cam, viewport, { x: label.x, y: label.y })
      expect(anchor.x - textW / 2 - padX).toBeGreaterThanOrEqual(4)
      expect(anchor.x + textW / 2 + padX).toBeLessThanOrEqual(viewport.width - 4)
      expect(anchor.y - fontPx).toBeGreaterThanOrEqual(0)
      expect(anchor.y + fontPx * 0.25).toBeLessThanOrEqual(viewport.height)

      // 接続道路中心線と交差点
      for (const p of CONNECTOR_CENTERLINE) {
        const s = mapToCanvas(cam, viewport, p)
        expect(inside(s.x, s.y, 0)).toBe(true)
      }
      const junction = mapToCanvas(cam, viewport, CONNECTOR_JUNCTION)
      expect(inside(junction.x, junction.y, 0)).toBe(true)

      // 全体fitが維持されること（極端な縮小でないこと）
      expect(cam.scale).toBe(cam.fitScale)
      expect(labelDensityForCamera(cam)).toBe('overview')
    },
  )

  it.each(viewports)('zoom clamps to min=fit and max=fit*4 and keeps anchor fixed (%o)', (viewport) => {
    const fit = fitCamera(MAP_W, MAP_H, viewport)
    const center: Point = { x: viewport.width / 2, y: viewport.height / 2 }
    const before = canvasToMap(fit, viewport, center)
    const zoomed = zoomCameraAt(fit, 2, center, MAP_W, MAP_H, viewport)
    expect(zoomed.scale).toBeGreaterThan(fit.scale)
    const after = canvasToMap(zoomed, viewport, center)
    expect(after.x).toBeCloseTo(before.x, 6)
    expect(after.y).toBeCloseTo(before.y, 6)

    // 既に十分拡大した状態なら、端寄りのアンカーでも固定される
    const deep = zoomCameraAt(fit, 3, center, MAP_W, MAP_H, viewport)
    const anchor: Point = { x: viewport.width * 0.3, y: viewport.height * 0.4 }
    const beforeDeep = canvasToMap(deep, viewport, anchor)
    const deeper = zoomCameraAt(deep, 1.5, anchor, MAP_W, MAP_H, viewport)
    const afterDeep = canvasToMap(deeper, viewport, anchor)
    expect(afterDeep.x).toBeCloseTo(beforeDeep.x, 6)
    expect(afterDeep.y).toBeCloseTo(beforeDeep.y, 6)

    let zMax = fit
    for (let i = 0; i < 12; i += 1) zMax = zoomCameraAt(zMax, 2, center, MAP_W, MAP_H, viewport)
    expect(zMax.scale).toBeCloseTo(fit.fitScale * FINAL25D_MAX_ZOOM_FACTOR, 6)

    let zMin = zoomed
    for (let i = 0; i < 12; i += 1) zMin = zoomCameraAt(zMin, 0.5, center, MAP_W, MAP_H, viewport)
    expect(zMin.scale).toBeCloseTo(fit.fitScale, 6)
    expect(zMin.cx).toBeCloseTo(MAP_W / 2, 6)
    expect(zMin.cy).toBeCloseTo(MAP_H / 2, 6)
  })

  it.each(viewports)('pan stays clamped so the map does not fly far off-screen (%o)', (viewport) => {
    const fit = fitCamera(MAP_W, MAP_H, viewport)
    const zoomed = zoomCameraAt(fit, 2, { x: viewport.width / 2, y: viewport.height / 2 }, MAP_W, MAP_H, viewport)
    const panned = panCamera(zoomed, 100000, 100000, MAP_W, MAP_H, viewport)
    const halfW = viewport.width / (2 * panned.scale * FINAL25D_HORIZONTAL_COMPENSATION)
    const halfH = viewport.height / (2 * panned.scale)
    if (MAP_W > halfW * 2) expect(panned.cx).toBeCloseTo(halfW, 6)
    else expect(panned.cx).toBeCloseTo(MAP_W / 2, 6)
    if (MAP_H > halfH * 2) expect(panned.cy).toBeCloseTo(halfH, 6)
    else expect(panned.cy).toBeCloseTo(MAP_H / 2, 6)

    const pannedBack = panCamera(zoomed, -100000, -100000, MAP_W, MAP_H, viewport)
    if (MAP_W > halfW * 2) expect(pannedBack.cx).toBeCloseTo(MAP_W - halfW, 6)
    else expect(pannedBack.cx).toBeCloseTo(MAP_W / 2, 6)
    if (MAP_H > halfH * 2) expect(pannedBack.cy).toBeCloseTo(MAP_H - halfH, 6)
    else expect(pannedBack.cy).toBeCloseTo(MAP_H / 2, 6)
  })

  it('switches label density overview→detail above threshold and returns to overview', () => {
    const viewport: Final25DViewport = { width: 390, height: 760 }
    const fit = fitCamera(MAP_W, MAP_H, viewport)
    expect(labelDensityForCamera(fit)).toBe('overview')
    const center = { x: viewport.width / 2, y: viewport.height / 2 }
    const mid = zoomCameraAt(fit, FINAL25D_DETAIL_ZOOM_THRESHOLD * 0.99, center, MAP_W, MAP_H, viewport)
    expect(labelDensityForCamera(mid)).toBe('overview')
    const high = zoomCameraAt(fit, FINAL25D_DETAIL_ZOOM_THRESHOLD * 1.02, center, MAP_W, MAP_H, viewport)
    expect(labelDensityForCamera(high)).toBe('detail')
    expect(labelsForCamera(data.labels, high)).toHaveLength(7)
    expect(labelsForCamera(data.labels, high).map((l) => l.text)).toEqual([
      'Ω館',
      'Μ館',
      'τ館',
      'Ψ棟',
      'Φ棟',
      'Γ館',
      '看護医療学部棟',
    ])
    const back = zoomCameraAt(high, 0.5, center, MAP_W, MAP_H, viewport)
    expect(labelDensityForCamera(back)).toBe('overview')
    expect(labelsForCamera(data.labels, back)).toHaveLength(4)
  })

  it('re-fits on resize when in fit mode, otherwise preserves center and clamps', () => {
    const v1: Final25DViewport = { width: 390, height: 760 }
    const v2: Final25DViewport = { width: 844, height: 390 }
    const fit = fitCamera(MAP_W, MAP_H, v1)
    expect(resizeCamera(fit, true, MAP_W, MAP_H, v2)).toEqual(fitCamera(MAP_W, MAP_H, v2))

    const zoomed = zoomCameraAt(fit, 2, { x: 195, y: 380 }, MAP_W, MAP_H, v1)
    const resized = resizeCamera(zoomed, false, MAP_W, MAP_H, v2)
    expect(resized.fitScale).toBeCloseTo(fitCamera(MAP_W, MAP_H, v2).fitScale, 9)
    expect(resized.scale).toBeGreaterThanOrEqual(resized.fitScale)
    expect(resized.scale).toBeLessThanOrEqual(resized.fitScale * FINAL25D_MAX_ZOOM_FACTOR)
    const clamped = clampCamera(resized, MAP_W, MAP_H, v2)
    expect(clamped).toEqual(resized)
  })

  it('label layout avoids overlapping labels on a small phone viewport', () => {
    const viewport: Final25DViewport = { width: 390, height: 760 }
    const fit = fitCamera(MAP_W, MAP_H, viewport)
    // 合成ラベル2件を同一地点に置いても重ねて描画しない
    const same: typeof data.labels.detail = [
      { ...data.labels.detail[0] },
      { ...data.labels.detail[1], x: data.labels.detail[0].x, y: data.labels.detail[0].y },
    ]
    const measure = (text: string, fs: number): number => [...text].length * fs
    const placed = layoutFinal25DLabels(same, fit, viewport, { measure })
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.length).toBeLessThanOrEqual(2)
    if (placed.length === 2) {
      const fs = placed[0].fontSizePx
      const need = 1.25 * fs + 6
      expect(Math.abs(placed[0].sy - placed[1].sy)).toBeGreaterThanOrEqual(need - 1e-6)
    }
    // 実データのoverview配置はすべて配置可能で、画面内に収まる
    const real = layoutFinal25DLabels(data.labels.overview, fit, viewport, { measure })
    expect(real.length).toBe(4)
    for (const p of real) {
      expect(p.sx).toBeGreaterThanOrEqual(-80)
      expect(p.sx).toBeLessThanOrEqual(viewport.width + 80)
    }
  })
})
