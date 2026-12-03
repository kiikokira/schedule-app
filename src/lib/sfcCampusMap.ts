// SFCキャンパスRPGのマップデータ。当たり判定・ホットスポット・ラベルは
// 地形グリッドと CAMPUS_LAYOUT から導出し、座標の二重管理を避ける。

import { CAMPUS_AREA_CELLS, CAMPUS_CELL, CAMPUS_KAMOIKE_CELL, CAMPUS_NAMIKI_CELL } from './sfcCampusGrid'
import { blockerRects, roadCellCenters, spawnCellCenter } from './sfcCampusGridQuery'
import { placeTrees } from './sfcCampusArt'
import { CAMPUS_LAYOUT, buildingById } from './sfcCampusLayout'
import type { Blocker, CircleBlocker } from './sfcCampusMovement'

export type HotspotKind = 'quest' | 'today' | 'info'
export type Hotspot = { id: string; x: number; y: number; r: number; title: string; text: string; kind: HotspotKind }
export type MapLabel = { text: string; x: number; y: number; kind: 'building' | 'area' }

export const MAP_W = CAMPUS_LAYOUT.width
export const MAP_H = CAMPUS_LAYOUT.height
export const ZOOM = 1.1
export const PLAYER_RADIUS = 6

function cellCenter(cell: { col: number; row: number }): { x: number; y: number } {
  return { x: cell.col * CAMPUS_CELL + CAMPUS_CELL / 2, y: cell.row * CAMPUS_CELL + CAMPUS_CELL / 2 }
}

function entranceOf(id: string): { x: number; y: number } {
  return buildingById(id)!.entrance
}

export const SPAWN = spawnCellCenter()

// 建物を持たないイノベーションビレッジは、看護医療学部島の道の上に点を置く。
function nearestRoadCenter(cell: { col: number; row: number }): { x: number; y: number } {
  const p = cellCenter(cell)
  return roadCellCenters().reduce((best, q) =>
    Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? q : best)
}

const ISLAND_ROAD = nearestRoadCenter(CAMPUS_AREA_CELLS['看護医療学部島'])

// 木の幹は placeTrees の結果から円にする（グリッドからは導出しない）。
export function treeTrunkCircles(): CircleBlocker[] {
  return placeTrees().map((t) => ({ kind: 'circle', x: t.x, y: t.y + t.r * 0.5, r: 5 }))
}

export const BLOCKERS: Blocker[] = [...blockerRects(), ...treeTrunkCircles()]

export const HOTSPOTS: Hotspot[] = [
  {
    id: 'namiki-board', ...cellCenter(CAMPUS_NAMIKI_CELL), r: 48, kind: 'quest', title: '並木道の看板',
    text: '今日の学習枠が貼られている。近づいてEで確認しよう。',
  },
  {
    id: 'media-center', ...entranceOf('mu'), r: 44, kind: 'today', title: 'Μメディアセンター',
    text: '自習席と資料がそろう。今日の計画をここから開ける。',
  },
  {
    id: 'main-building', ...entranceOf('alpha'), r: 48, kind: 'info', title: 'Α本館',
    text: 'SFCの顔。講義室と事務局が入っている。',
  },
  {
    id: 'sigma-cafeteria', ...entranceOf('sigma-cafeteria'), r: 40, kind: 'info', title: 'Σ生協食堂',
    text: '昼どきは行列。ここで英気を養おう。',
  },
  {
    id: 'student-lounge', ...entranceOf('lounge'), r: 40, kind: 'info', title: '学生ラウンジ',
    text: 'グループ学習に使える開けた空間。',
  },
  {
    id: 'kamoike', ...cellCenter(CAMPUS_KAMOIKE_CELL), r: 48, kind: 'info', title: '鴨池',
    text: '鴨が泳ぐ池。岸をのんびり歩ける。',
  },
  {
    id: 'grad-theta', ...entranceOf('theta'), r: 40, kind: 'info', title: 'Θ館',
    text: '大学院の研究棟。静かな廊下が続く。',
  },
  {
    id: 'grad-omega', ...entranceOf('omega'), r: 40, kind: 'info', title: 'Ω館',
    text: '実験室が集まる棟。',
  },
  {
    id: 'grad-tau', ...entranceOf('tau'), r: 44, kind: 'info', title: 'τ大学院棟',
    text: '北東の大学院棟。遠くまで見渡せる。',
  },
  { id: 'delta', ...entranceOf('delta'), r: 40, kind: 'info', title: 'Δ棟', text: '大学部分の北側にある講義棟。' },
  { id: 'psi', ...entranceOf('psi'), r: 40, kind: 'info', title: 'Ψ棟', text: 'クラブハウス棟。文化系の部屋が集まる。' },
  { id: 'phi', ...entranceOf('phi'), r: 40, kind: 'info', title: 'Φ棟', text: 'クラブハウス棟。学生活動の拠点。' },
  { id: 'gamma', ...entranceOf('gamma'), r: 40, kind: 'info', title: 'Γ館', text: '体育館。スポーツや行事に使われる。' },
  { id: 'nursing', ...entranceOf('nursing'), r: 44, kind: 'info', title: '看護医療学部校舎', text: '看護医療学部の校舎。キャンパス南東の離れた丘にある。' },
  { id: 'innovation', ...ISLAND_ROAD, r: 44, kind: 'info', title: 'SFCイノベーションビレッジ', text: '産学連携の研究・実習エリア。' },
  { id: 'seminar', ...entranceOf('seminar'), r: 40, kind: 'info', title: 'セミナーハウス', text: '合宿やセミナーに使う宿泊施設。' },
  { id: 'nu-building', ...entranceOf('nu'), r: 40, kind: 'info', title: 'ν棟', text: 'キャンパス南西の研究・演習棟。' },
  { id: 'zeta', ...entranceOf('zeta'), r: 40, kind: 'info', title: 'Ζゼータ棟', text: '研究棟。大学院の研究スペースがある。' },
  { id: 'beta-village', ...entranceOf('beta'), r: 44, kind: 'info', title: 'βヴィレッジ', text: 'β1・β2・β3とドームがある居住・研究エリア。' },
  { id: 'junior-high', ...entranceOf('junior-high'), r: 44, kind: 'info', title: '中等部・高等部', text: '附属中等部・高等部の校舎と体育館。' },
  { id: 'dormitory', ...entranceOf('dormitory'), r: 44, kind: 'info', title: '湘南藤沢国際学生寮', text: '国際学生寮。留学生と日本人学生が暮らす寮。' },
  { id: 'h-village', ...entranceOf('h-village'), r: 44, kind: 'info', title: 'Hヴィレッジ', text: '学生食堂・カフェ・ローズマリーハウスなどがある。' },
  { id: 'hospital', ...entranceOf('hospital'), r: 44, kind: 'info', title: '湘南慶育病院', text: '地域の中核病院。救急外来と一般外来がある。' },
]

export const AREA_LABELS: MapLabel[] = Object.entries(CAMPUS_AREA_CELLS).map(([text, cell]): MapLabel => ({
  text,
  ...cellCenter(cell),
  kind: 'area',
}))

export const LABELS: MapLabel[] = [
  ...CAMPUS_LAYOUT.buildings
    .filter((b) => b.name !== '' && buildingById(b.id) === b)
    .map((b) => ({
      text: b.name,
      x: b.x + b.w / 2,
      y: b.y + 18,
      kind: 'building' as const,
    })),
  ...AREA_LABELS,
]

export function findNearbyHotspot(x: number, y: number): Hotspot | null {
  let best: Hotspot | null = null
  let bestD = Infinity
  for (const h of HOTSPOTS) {
    const d = Math.hypot(x - h.x, y - h.y)
    if (d <= h.r && d < bestD) {
      best = h
      bestD = d
    }
  }
  return best
}

export function nearestArea(x: number, y: number): string {
  let best = 'SFCキャンパス'
  let bestD = Infinity
  for (const a of AREA_LABELS) {
    const d = Math.hypot(x - a.x, y - a.y)
    if (d < bestD) {
      best = a.text
      bestD = d
    }
  }
  return best
}
