// SFCキャンパスRPGのレイアウト。1マス=8単位のマップ座標（上が北）。
// 建物は地形グリッド（sfcCampusGrid.ts）から導出する。描画・当たり判定・ホットスポットはここから導出する。

import { CAMPUS_CELL, CAMPUS_COLS, CAMPUS_ROWS } from './sfcCampusGrid'
import { buildingsFromGrid, type GridRowSpan } from './sfcCampusGridQuery'

export { BUILDING_NAMES } from './sfcCampusGridQuery'

export type CampusPoint = { x: number; y: number }
export type RoofStyle = 'red' | 'blue' | 'ochre' | 'gray' | 'brown'
export type CampusBuilding = {
  id: string
  name: string
  x: number
  y: number
  w: number
  h: number
  roof: RoofStyle
  /** 建物文字が存在する行ごとの左右端。行番号の昇順。 */
  rows: GridRowSpan[]
  entrance: CampusPoint
}
export type CampusLayout = {
  width: number
  height: number
  buildings: CampusBuilding[]
}

const ROOFS: Readonly<Record<string, RoofStyle>> = {
  alpha: 'gray',
  omega: 'red',
  mu: 'blue',
  kappa: 'gray',
  epsilon: 'gray',
  iota: 'gray',
  omicron: 'gray',
  lambda: 'brown',
  theta: 'red',
  delta: 'gray',
  tau: 'ochre',
  psi: 'brown',
  phi: 'brown',
  gamma: 'red',
  'sigma-cafeteria': 'ochre',
  lounge: 'brown',
  nursing: 'ochre',
  seminar: 'brown',
  nu: 'gray',
  zeta: 'red',
  beta: 'ochre',
  'junior-high': 'ochre',
  dormitory: 'gray',
  'h-village': 'ochre',
  archery: 'gray',
  security: 'gray',
  hospital: 'blue',
}

export const CAMPUS_LAYOUT: CampusLayout = {
  width: CAMPUS_COLS * CAMPUS_CELL,
  height: CAMPUS_ROWS * CAMPUS_CELL,
  buildings: buildingsFromGrid().map((g) => ({
    id: g.id,
    name: g.name ?? '',
    x: g.c0 * CAMPUS_CELL,
    y: g.r0 * CAMPUS_CELL,
    w: (g.c1 - g.c0 + 1) * CAMPUS_CELL,
    h: (g.r1 - g.r0 + 1) * CAMPUS_CELL,
    roof: ROOFS[g.id] ?? 'gray',
    rows: g.rows,
    entrance: g.entrance,
  })),
}

// buildingsFromGrid は同じ id の成分を面積順に並べるので、先頭が主成分（最大の成分）になる。
export function buildingById(id: string): CampusBuilding | undefined {
  return CAMPUS_LAYOUT.buildings.find((b) => b.id === id)
}
