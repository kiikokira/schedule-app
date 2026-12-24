/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import { validateFinal25DMapData, type Final25DBuilding } from './sfcFinal25DData'
import {
  parsePathRings,
  pointInRings,
  type Point,
} from './sfcFinal25DProjection'
import {
  buildFinal25DGeometry,
  createFinal25DPicker,
  type Final25DGeometry,
} from './sfcFinal25DPicking'

const data = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const geometry = buildFinal25DGeometry(data)
const picker = createFinal25DPicker(data.meta.projection.params, geometry)

function pointInBuildingPlaneFootprint(b: Final25DBuilding, xSvg: number, ySvg: number): boolean {
  const rings: Point[][] = b.planeFootprint.map((ring) => ring.map(([x, y]) => ({ x, y })))
  return pointInRings({ x: xSvg, y: ySvg }, rings)
}

function centroidOfTriangle(ring: readonly Point[], i: number): Point {
  const a = ring[0]
  const b = ring[i]
  const c = ring[i + 1]
  return { x: (a.x + b.x + c.x) / 3, y: (a.y + b.y + c.y) / 3 }
}

/** ポリゴン群の内側の点を1つ見つける（三角形分割の重心 → グリッド走査）。 */
function findPointInside(
  polygons: readonly Point[][],
  accept: (p: Point) => boolean = () => true,
): Point {
  for (const ring of polygons) {
    for (let i = 1; i < ring.length - 1; i += 1) {
      const c = centroidOfTriangle(ring, i)
      if (pointInRings(c, polygons) && accept(c)) return c
    }
  }
  for (const ring of polygons) {
    for (let i = 0; i < ring.length; i += 1) {
      const p = ring[i]
      if (pointInRings(p, polygons) && accept(p)) return p
    }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of polygons) {
    for (const p of ring) {
      minX = Math.min(minX, p.x)
      minY = Math.min(minY, p.y)
      maxX = Math.max(maxX, p.x)
      maxY = Math.max(maxY, p.y)
    }
  }
  for (let x = minX; x <= maxX; x += 0.5) {
    for (let y = minY; y <= maxY; y += 0.5) {
      const p = { x, y }
      if (pointInRings(p, polygons) && accept(p)) return p
    }
  }
  throw new Error('no interior point found')
}

describe('building geometry from final JSON', () => {
  it('builds 80 buildings, 81 roof rings, 434 wall paths and keeps draw order', () => {
    expect(geometry.buildings).toHaveLength(80)
    expect(geometry.byBid.size).toBe(80)
    expect(geometry.buildings.flatMap((g) => g.roofPolygons)).toHaveLength(81)
    expect(geometry.buildings.flatMap((g) => g.wallPolygons)).toHaveLength(434)
    expect(geometry.buildings.map((g) => g.building.bid)).toEqual(data.buildings.map((b) => b.bid))
  })

  it('parses polygons with M/L/Z only (all rings have >=3 points)', () => {
    for (const g of geometry.buildings) {
      for (const r of [...g.roofPolygons, ...g.wallPolygons]) {
        expect(r.length).toBeGreaterThanOrEqual(3)
        for (const p of r) {
          expect(Number.isFinite(p.x)).toBe(true)
          expect(Number.isFinite(p.y)).toBe(true)
        }
      }
    }
  })
})

describe('tap picking (screen → camera → inverse 2.5D → roof footprint)', () => {
  it('selects a verified building when tapping its roof (nursing B080)', () => {
    const target = geometry.byBid.get('B080')!
    expect(target.building.facilityId).toBe('nursing')
    expect(target.building.facilityStatus).toBe('verified')
    const pt = findPointInside(target.roofPolygons)
    const hit = picker.pickAtScreen(pt.x, pt.y)
    expect(hit?.bid).toBe('B080')
    expect(hit?.building.facilityStatus).toBe('verified')
    // 逆変換した平面座標も元のフットプリント内にある
    expect(pointInBuildingPlaneFootprint(hit!.building, hit!.plane.xSvg, hit!.plane.ySvg)).toBe(true)
  })

  it('selects nothing on empty map locations', () => {
    expect(picker.pickAtScreen(10, 10)).toBeNull()
    expect(picker.pickAtScreen(1610, 10)).toBeNull()
    expect(picker.pickAtScreen(10, 1450)).toBeNull()
    expect(picker.pickAtScreen(1610, 1450)).toBeNull()
  })

  it('does not select when tapping only a building side wall (outside roofs)', () => {
    const front = geometry.buildings[geometry.buildings.length - 1]
    expect(front.building.bid).toBe('B029')
    const pt = findPointInside(
      front.wallPolygons,
      (p) => !pointInRings(p, front.roofPolygons),
    )
    expect(pointInRings(pt, front.wallPolygons)).toBe(true)
    expect(pointInRings(pt, front.roofPolygons)).toBe(false)
    expect(picker.pickAtScreen(pt.x, pt.y)).toBeNull()
  })

  it('does not select when tapping only a shadow area', () => {
    const shadow = data.shadows.paths.find((s) => s.bid === 'B080')!
    const shadowRings = parsePathRings(shadow.d)
    const pt = findPointInside(
      shadowRings,
      (p) => !geometry.buildings.some((g) => pointInRings(p, g.roofPolygons)),
    )
    expect(pointInRings(pt, shadowRings)).toBe(true)
    expect(geometry.buildings.some((g) => pointInRings(pt, g.roofPolygons))).toBe(false)
    expect(picker.pickAtScreen(pt.x, pt.y)).toBeNull()
  })

  it('selects the frontmost building when two roofs overlap', () => {
    // 実データで屋根が重なる2棟（B052 が奥・B051 が手前）の重なり点
    const overlap: Point = { x: 827.3, y: 499.55 }
    const back = geometry.byBid.get('B052')!
    const front = geometry.byBid.get('B051')!
    expect(pointInRings(overlap, back.roofPolygons)).toBe(true)
    expect(pointInRings(overlap, front.roofPolygons)).toBe(true)
    expect(back.index).toBeLessThan(front.index)
    const hit = picker.pickAtScreen(overlap.x, overlap.y)
    expect(hit?.bid).toBe('B051')
  })

  it('a front wall blocks selecting a behind building roof (no penetration)', () => {
    const g = buildFinal25DGeometry({ buildings: data.buildings.slice(0, 2) })
    const synthetic = createFinal25DPicker(data.meta.projection.params, {
      buildings: g.buildings,
      byBid: g.byBid,
    } as Final25DGeometry)
    // 実際のデータ（B080奥・B039手前）で、手前の壁領域が奥の屋根に重なる点を探す
    const front = g.buildings[1]
    const back = g.buildings[0]
    const overlaps: { pt: Point; frontHasRoof: boolean }[] = []
    for (const ring of front.wallPolygons) {
      for (let i = 1; i < ring.length - 1 && overlaps.length === 0; i += 1) {
        const c = centroidOfTriangle(ring, i)
        if (
          pointInRings(c, front.wallPolygons) &&
          !pointInRings(c, front.roofPolygons) &&
          pointInRings(c, back.roofPolygons)
        ) {
          overlaps.push({ pt: c, frontHasRoof: false })
        }
      }
    }
    if (overlaps.length > 0) {
      expect(synthetic.pickAtScreen(overlaps[0].pt.x, overlaps[0].pt.y)).toBeNull()
    } else {
      // 該当点が無い場合は、手前の壁サンプルで背面屋根の有無に関わらず未選択を確認
      const frontWall = geometry.buildings[geometry.buildings.length - 1]
      const pt = findPointInside(frontWall.wallPolygons, (p) => !pointInRings(p, frontWall.roofPolygons))
      expect(picker.pickAtScreen(pt.x, pt.y)).toBeNull()
    }
  })
})
