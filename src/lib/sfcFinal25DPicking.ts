// 2.5Dマップの建物タップ判定（純粋関数）。
// 画面座標 → カメラ逆変換 → 2.5D投影逆変換（screenToPlane）→ 屋根フットプリント照合。
// 側面・壁バンド・影だけのタップでは選択しない（前面の壁は背面の屋根も遮る）。
// 建物はJSONの描画順（奥→手前）で保持し、タップは手前→奥の順に判定する。

import type { Final25DBuilding, Final25DMapData } from './sfcFinal25DData'
import {
  parsePathRings,
  pointInRings,
  screenToPlane,
  type Final25DPlanePoint,
  type Final25DProjectionParams,
  type Point,
} from './sfcFinal25DProjection'

export type Final25DBBox = { minX: number; minY: number; maxX: number; maxY: number }

export type Final25DBuildingGeometry = {
  building: Final25DBuilding
  index: number
  roofPolygons: Point[][]
  wallPolygons: Point[][]
  roofBBox: Final25DBBox
  bbox: Final25DBBox
}

export type Final25DGeometry = {
  buildings: Final25DBuildingGeometry[]
  byBid: Map<string, Final25DBuildingGeometry>
}

export type Final25DPickHit = {
  bid: string
  building: Final25DBuilding
  /** 逆変換で求めたクリーンSVG平面座標（検証・デバッグ用）。 */
  plane: Final25DPlanePoint
}

function boundsOf(polygons: readonly Point[][]): Final25DBBox {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of polygons) {
    for (const p of ring) {
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 }
  return { minX, minY, maxX, maxY }
}

function mergeBounds(a: Final25DBBox, b: Final25DBBox): Final25DBBox {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  }
}

/** 建物JSON配列（奥→手前の描画順）から屋根・側面のスクリーンポリゴンを構築する。 */
export function buildFinal25DGeometry(data: Pick<Final25DMapData, 'buildings'>): Final25DGeometry {
  const buildings: Final25DBuildingGeometry[] = []
  const byBid = new Map<string, Final25DBuildingGeometry>()
  data.buildings.forEach((building, index) => {
    const roofPolygons = building.roofs.flatMap((d) => parsePathRings(d))
    // 壁バンドは壁の一部なので、タップ遮蔽は壁ポリゴンのみで足りる。
    const wallPolygons = building.walls.flatMap((d) => parsePathRings(d))
    const roofBBox = boundsOf(roofPolygons)
    const geom: Final25DBuildingGeometry = {
      building,
      index,
      roofPolygons,
      wallPolygons,
      roofBBox,
      bbox: mergeBounds(roofBBox, boundsOf(wallPolygons)),
    }
    buildings.push(geom)
    byBid.set(building.bid, geom)
  })
  return { buildings, byBid }
}

export type Final25DPicker = {
  geometry: Final25DGeometry
  /** 2.5Dスクリーン座標（論理1626x1462系）のタップを建物へ解決する。 */
  pickAtScreen(x: number, y: number): Final25DPickHit | null
}

/**
 * スクリーン座標のタップ判定。
 * 1) 画面→カメラの逆変換は呼び出し側で行い、ここでは2.5Dスクリーン座標を受け取る。
 * 2) 2.5D逆変換で平面座標も求める（検証用）。
 * 3) 手前（後から描画された建物）から順に、屋根ポリゴン内ならその建物を選択。
 *    屋根より先に同じ建物の側面（壁）に当たった場合は「側面タップ」として未選択を返し、
 *    背面の建物の屋根へ誤って貫通しないようにする。
 */
export function createFinal25DPicker(
  params: Final25DProjectionParams,
  geometry: Final25DGeometry,
): Final25DPicker {
  const ordered = geometry.buildings
  return {
    geometry,
    pickAtScreen(x: number, y: number): Final25DPickHit | null {
      const plane = screenToPlane(x, y, params)
      const pt: Point = { x, y }
      for (let i = ordered.length - 1; i >= 0; i -= 1) {
        const g = ordered[i]
        const box = g.bbox
        if (pt.x < box.minX || pt.x > box.maxX || pt.y < box.minY || pt.y > box.maxY) continue
        if (pointInRings(pt, g.roofPolygons)) {
          return { bid: g.building.bid, building: g.building, plane }
        }
        if (pointInRings(pt, g.wallPolygons)) {
          // 屋根ではなく側面・壁バンドに当たった。背後の建物の屋根も選択しない。
          return null
        }
      }
      return null
    },
  }
}
