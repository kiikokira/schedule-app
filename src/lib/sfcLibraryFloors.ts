// Μメディアセンター（図書館）のフロアデータ。
// 座標はタイル単位（1タイル=8単位）。設計書 docs/superpowers/specs/2026-11-29-library-interior-design.md の
// 部屋表に基づき、南北2本の廊下と縦の連絡廊下で全室をつなぐ。
//
//   y1-5   北側の部屋（窓側）
//   y6-7   北回廊
//   y8-18  南側上段の部屋
//   y19-20 南回廊
//   y21-24 南側下段の部屋

import { buildInteriorFloor, type FloorDef, type FurnitureDef, type InteriorFloor } from './sfcInterior'

export type LibrarySceneId = 'mu-b1' | 'mu-1f' | 'mu-2f' | 'mu-3f'

export const LIBRARY_SCENE_IDS: LibrarySceneId[] = ['mu-b1', 'mu-1f', 'mu-2f', 'mu-3f']

const COLS = 64
const ROWS = 26

const NORTH = { x: 1, y: 6, w: 62, h: 2 }
const SOUTH = { x: 1, y: 19, w: 62, h: 2 }
const LINK_WEST = { x: 18, y: 6, w: 2, h: 14 }
const LINK_EAST = { x: 39, y: 6, w: 2, h: 14 }
const LINK_A = { x: 10, y: 8, w: 2, h: 11 }
const LINK_B = { x: 50, y: 8, w: 2, h: 11 }

function shelfRows(x: number, y: number, count: number, step: number, w: number): FurnitureDef[] {
  return Array.from({ length: count }, (_, i) => ({
    kind: 'shelf' as const,
    x,
    y: y + i * step,
    w,
    h: 1,
  }))
}

function tableRow(x: number, y: number, count: number, step: number): FurnitureDef[] {
  const out: FurnitureDef[] = []
  for (let i = 0; i < count; i += 1) {
    out.push({ kind: 'table', x: x + i * step, y, w: 2, h: 1 })
    out.push({ kind: 'chair', x: x + i * step, y: y + 1, w: 1, h: 1 })
  }
  return out
}

function deskRow(x: number, y: number, count: number, step: number): FurnitureDef[] {
  const out: FurnitureDef[] = []
  for (let i = 0; i < count; i += 1) {
    out.push({ kind: 'desk', x: x + i * step, y, w: 3, h: 1 })
    out.push({ kind: 'chair', x: x + i * step + 1, y: y + 1, w: 1, h: 1 })
  }
  return out
}

const CORE = {
  id: 'core',
  name: '階段・エレベーター',
  material: 'tile' as const,
  x: 25,
  y: 2,
  w: 18,
  h: 4,
}

const ELEVATOR = {
  kind: 'elevator' as const,
  title: 'エレベーター',
  x: 30,
  y: 3,
  w: 3,
  h: 3,
}

const B1F: FloorDef = {
  id: 'mu-b1',
  title: 'Μメディアセンター B1F',
  cols: COLS,
  rows: ROWS,
  spawn: { x: 324, y: 52 },
  rooms: [
    { id: 'b1-sound', name: '音響スタジオ', material: 'wood', x: 2, y: 2, w: 16, h: 4 },
    { id: 'b1-wc', name: 'トイレ', material: 'tile', x: 19, y: 2, w: 5, h: 4 },
    CORE,
    { id: 'b1-foyer', name: 'ホワイエ', material: 'carpet', x: 44, y: 2, w: 19, h: 4 },
    { id: 'b1-video', name: '撮影スタジオ', material: 'concrete', x: 2, y: 8, w: 16, h: 17 },
    { id: 'b1-control', name: '調整室', material: 'wood', x: 19, y: 8, w: 6, h: 17 },
    { id: 'b1-hall', name: 'AVホール', material: 'carpet', x: 26, y: 8, w: 37, h: 17 },
  ],
  corridors: [NORTH, SOUTH, LINK_WEST, LINK_EAST],
  furniture: [
    { kind: 'console', x: 3, y: 2, w: 5, h: 1 },
    { kind: 'rack', x: 3, y: 4, w: 2, h: 1 },
    { kind: 'screen', x: 12, y: 2, w: 4, h: 1 },
    { kind: 'toilet', x: 20, y: 2, w: 3, h: 2 },
    { kind: 'sofa', x: 45, y: 2, w: 3, h: 1 },
    { kind: 'sofa', x: 50, y: 2, w: 3, h: 1 },
    { kind: 'plant', x: 61, y: 4, w: 1, h: 1 },
    { kind: 'screen', x: 3, y: 8, w: 6, h: 1 },
    { kind: 'rack', x: 3, y: 11, w: 2, h: 1 },
    { kind: 'table', x: 12, y: 14, w: 4, h: 2 },
    { kind: 'console', x: 20, y: 9, w: 4, h: 1 },
    { kind: 'pc', x: 21, y: 12, w: 1, h: 1 },
    { kind: 'stage', x: 27, y: 9, w: 5, h: 15, solid: false },
    { kind: 'screen', x: 33, y: 9, w: 1, h: 15, solid: false },
    { kind: 'av-seat', x: 37, y: 10, w: 11, h: 1 },
    { kind: 'av-seat', x: 50, y: 10, w: 11, h: 1 },
    { kind: 'av-seat', x: 37, y: 13, w: 11, h: 1 },
    { kind: 'av-seat', x: 50, y: 13, w: 11, h: 1 },
    { kind: 'av-seat', x: 37, y: 16, w: 11, h: 1 },
    { kind: 'av-seat', x: 50, y: 16, w: 11, h: 1 },
    { kind: 'av-seat', x: 37, y: 19, w: 11, h: 1 },
    { kind: 'av-seat', x: 50, y: 19, w: 11, h: 1 },
    { kind: 'av-seat', x: 37, y: 22, w: 11, h: 1 },
    { kind: 'av-seat', x: 50, y: 22, w: 11, h: 1 },
  ],
  portals: [
    { ...ELEVATOR, to: { scene: 'mu-b1', x: 252, y: 52 } },
    {
      kind: 'stairs-up',
      title: '1階への階段',
      x: 39,
      y: 2,
      w: 4,
      h: 4,
      to: { scene: 'mu-1f', x: 324, y: 52 },
    },
  ],
}

const F1: FloorDef = {
  id: 'mu-1f',
  title: 'Μメディアセンター 1F',
  cols: COLS,
  rows: ROWS,
  spawn: { x: 284, y: 180 },
  rooms: [
    { id: '1f-lounge', name: 'ラウンジ', material: 'wood', x: 2, y: 2, w: 11, h: 4 },
    { id: '1f-wc', name: 'トイレ', material: 'tile', x: 14, y: 2, w: 5, h: 4 },
    CORE,
    { id: '1f-consult', name: 'コンサルティングルーム', material: 'carpet', x: 44, y: 2, w: 10, h: 4 },
    { id: '1f-open', name: 'オープンエリア', material: 'tile', x: 2, y: 8, w: 16, h: 11 },
    { id: '1f-info', name: 'インフォメーション・新着図書', material: 'wood', x: 20, y: 8, w: 10, h: 11 },
    { id: '1f-hall', name: 'ホワイエ', material: 'tile', x: 30, y: 8, w: 9, h: 11 },
    { id: '1f-studio', name: 'STUDIO', material: 'concrete', x: 41, y: 8, w: 10, h: 11 },    { id: '1f-fab', name: 'ファブスペース', material: 'concrete', x: 52, y: 8, w: 11, h: 11 },
    { id: '1f-pbook', name: 'Pブック', material: 'wood', x: 2, y: 21, w: 7, h: 4 },
    { id: '1f-takeout', name: 'お持ち帰りコーナー', material: 'tile', x: 10, y: 21, w: 8, h: 4 },
    { id: '1f-news', name: '新聞', material: 'carpet', x: 21, y: 21, w: 10, h: 4 },
    { id: '1f-entrance', name: 'エントランス', material: 'tile', x: 32, y: 21, w: 7, h: 4 },
    { id: '1f-kic', name: 'KIC', material: 'carpet', x: 41, y: 21, w: 10, h: 4 },
    { id: '1f-creative', name: 'クリエイティブスペース', material: 'wood', x: 52, y: 21, w: 11, h: 4 },
  ],
  corridors: [NORTH, SOUTH, LINK_WEST, LINK_EAST],
  furniture: [
    { kind: 'sofa', x: 3, y: 2, w: 3, h: 1 },
    { kind: 'sofa', x: 7, y: 2, w: 3, h: 1 },
    { kind: 'table', x: 4, y: 4, w: 3, h: 1 },
    { kind: 'plant', x: 12, y: 4, w: 1, h: 1 },
    { kind: 'toilet', x: 15, y: 2, w: 3, h: 2 },
    { kind: 'table', x: 45, y: 2, w: 4, h: 2 },
    { kind: 'chair', x: 46, y: 4, w: 1, h: 1 },
    { kind: 'screen', x: 50, y: 2, w: 2, h: 1 },
    { kind: 'sofa', x: 4, y: 10, w: 3, h: 1 },
    { kind: 'table', x: 4, y: 12, w: 2, h: 1 },
    { kind: 'sofa', x: 10, y: 10, w: 3, h: 1 },
    { kind: 'table', x: 10, y: 12, w: 2, h: 1 },
    { kind: 'plant', x: 16, y: 17, w: 1, h: 1 },
    { kind: 'counter', x: 21, y: 9, w: 5, h: 1 },
    { kind: 'pc', x: 22, y: 11, w: 1, h: 1 },
    ...shelfRows(21, 14, 2, 3, 5),
    { kind: 'screen', x: 42, y: 9, w: 4, h: 1 },
    { kind: 'rack', x: 47, y: 9, w: 2, h: 1 },
    { kind: 'table', x: 43, y: 14, w: 3, h: 1 },
    { kind: 'printer', x: 53, y: 9, w: 2, h: 1 },
    { kind: 'printer', x: 56, y: 9, w: 2, h: 1 },
    { kind: 'table', x: 53, y: 13, w: 4, h: 1 },
    { kind: 'shelf', x: 3, y: 22, w: 4, h: 1 },
    { kind: 'counter', x: 11, y: 22, w: 4, h: 1 },
    { kind: 'shelf', x: 11, y: 24, w: 4, h: 1 },
    { kind: 'shelf', x: 22, y: 22, w: 5, h: 1 },
    { kind: 'chair', x: 23, y: 23, w: 1, h: 1 },
    { kind: 'plant', x: 33, y: 22, w: 1, h: 1 },
    { kind: 'plant', x: 37, y: 22, w: 1, h: 1 },
    ...deskRow(42, 22, 2, 5),
    { kind: 'table', x: 54, y: 22, w: 5, h: 2 },
    { kind: 'chair', x: 55, y: 24, w: 1, h: 1 },
  ],
  portals: [
    { ...ELEVATOR, to: { scene: 'mu-1f', x: 252, y: 52 } },
    {
      kind: 'stairs-up',
      title: '2階への階段',
      x: 34,
      y: 2,
      w: 4,
      h: 4,
      to: { scene: 'mu-2f', x: 284, y: 52 },
    },
    {
      kind: 'stairs-down',
      title: '地下1階への階段',
      x: 39,
      y: 2,
      w: 4,
      h: 4,
      to: { scene: 'mu-b1', x: 324, y: 52 },
    },
    {
      kind: 'exit',
      title: '入口',
      x: 34,
      y: 24,
      w: 3,
      h: 1,
      to: { scene: 'campus', x: 0, y: 0 },
    },
  ],
}

const F2: FloorDef = {
  id: 'mu-2f',
  title: 'Μメディアセンター 2F',
  cols: COLS,
  rows: ROWS,
  spawn: { x: 284, y: 52 },
  rooms: [
    { id: '2f-group-a', name: 'グループ学習室A', material: 'carpet', x: 2, y: 2, w: 11, h: 4 },
    { id: '2f-wc', name: 'トイレ', material: 'tile', x: 14, y: 2, w: 5, h: 4 },
    CORE,
    { id: '2f-mmls', name: 'MMLS', material: 'wood', x: 44, y: 2, w: 10, h: 4 },
    { id: '2f-db', name: 'データベース検索コーナー', material: 'carpet', x: 55, y: 2, w: 8, h: 4 },
    { id: '2f-ref', name: '参考図書（辞書・事典類）', material: 'wood', x: 2, y: 8, w: 8, h: 6 },
    { id: '2f-stats', name: '統計・年鑑・白書', material: 'wood', x: 2, y: 15, w: 8, h: 4 },
    { id: '2f-dvd', name: 'DVD・CD', material: 'wood', x: 12, y: 8, w: 6, h: 5 },
    { id: '2f-bunko', name: '文庫・新書', material: 'wood', x: 12, y: 14, w: 6, h: 5 },
    { id: '2f-refdesk', name: 'レファレンスカウンター', material: 'carpet', x: 20, y: 8, w: 6, h: 5 },
    { id: '2f-seats', name: '閲覧席', material: 'carpet', x: 20, y: 14, w: 19, h: 5 },
    { id: '2f-ja', name: '和雑誌', material: 'wood', x: 41, y: 8, w: 9, h: 5 },
    { id: '2f-en', name: '洋雑誌', material: 'wood', x: 41, y: 14, w: 9, h: 5 },
    { id: '2f-thesis', name: '修士論文・博士論文', material: 'wood', x: 52, y: 8, w: 11, h: 4 },
    { id: '2f-office', name: '事務室', material: 'carpet', x: 52, y: 13, w: 11, h: 6 },
    { id: '2f-takeout', name: 'お持ち帰りコーナー', material: 'tile', x: 2, y: 21, w: 9, h: 4 },
    { id: '2f-news', name: '新聞', material: 'carpet', x: 12, y: 21, w: 9, h: 4 },
    { id: '2f-monitor', name: 'モニタールーム', material: 'carpet', x: 22, y: 21, w: 9, h: 4 },
    { id: '2f-copy', name: 'コピーコーナー', material: 'tile', x: 32, y: 21, w: 7, h: 4 },
    { id: '2f-seats-w', name: '閲覧席（西）', material: 'carpet', x: 41, y: 21, w: 8, h: 4 },
    { id: '2f-seats-e', name: '閲覧席（東）', material: 'carpet', x: 52, y: 21, w: 11, h: 4 },
  ],
  corridors: [NORTH, SOUTH, LINK_WEST, LINK_EAST, LINK_A, LINK_B],
  furniture: [
    { kind: 'table', x: 3, y: 2, w: 4, h: 2 },
    { kind: 'chair', x: 4, y: 4, w: 1, h: 1 },
    { kind: 'screen', x: 9, y: 2, w: 2, h: 1 },
    { kind: 'toilet', x: 15, y: 2, w: 3, h: 2 },
    ...deskRow(45, 2, 3, 4),
    ...deskRow(56, 2, 2, 4),
    ...shelfRows(3, 9, 3, 3, 6),
    ...shelfRows(3, 16, 2, 3, 6),
    ...shelfRows(13, 9, 2, 3, 4),
    ...shelfRows(13, 15, 2, 3, 4),
    { kind: 'counter', x: 21, y: 9, w: 4, h: 1 },
    { kind: 'pc', x: 22, y: 11, w: 1, h: 1 },
    ...tableRow(21, 15, 4, 4),
    ...shelfRows(42, 9, 2, 3, 7),
    ...shelfRows(42, 15, 2, 3, 7),
    ...shelfRows(53, 9, 1, 3, 9),
    ...deskRow(53, 15, 2, 5),
    { kind: 'counter', x: 3, y: 22, w: 4, h: 1 },
    ...shelfRows(13, 22, 1, 3, 7),
    ...deskRow(23, 22, 2, 4),
    { kind: 'printer', x: 33, y: 22, w: 2, h: 1 },
    { kind: 'printer', x: 36, y: 22, w: 2, h: 1 },
    ...tableRow(42, 22, 2, 4),
    ...tableRow(53, 22, 2, 5),
  ],
  portals: [
    { ...ELEVATOR, to: { scene: 'mu-2f', x: 252, y: 52 } },
    {
      kind: 'stairs-down',
      title: '1階への階段',
      x: 34,
      y: 2,
      w: 4,
      h: 4,
      to: { scene: 'mu-1f', x: 284, y: 52 },
    },
    {
      kind: 'stairs-up',
      title: '3階への階段',
      x: 39,
      y: 2,
      w: 4,
      h: 4,
      to: { scene: 'mu-3f', x: 324, y: 52 },
    },
  ],
}

const F3: FloorDef = {
  id: 'mu-3f',
  title: 'Μメディアセンター 3F',
  cols: COLS,
  rows: ROWS,
  spawn: { x: 324, y: 52 },
  rooms: [
    { id: '3f-group-b', name: 'グループ学習室B', material: 'carpet', x: 2, y: 2, w: 11, h: 4 },
    { id: '3f-wc', name: 'トイレ', material: 'tile', x: 14, y: 2, w: 5, h: 4 },
    CORE,
    { id: '3f-carrel-a', name: 'キャレルルームA', material: 'carpet', x: 44, y: 2, w: 9, h: 4 },
    { id: '3f-carrel-b', name: 'キャレルルームB', material: 'carpet', x: 54, y: 2, w: 9, h: 4 },
    { id: '3f-shelf-w', name: '書架 002-369', material: 'wood', x: 2, y: 8, w: 16, h: 11 },
    { id: '3f-lounge', name: 'くつろぎスペース', material: 'carpet', x: 20, y: 8, w: 10, h: 5 },
    { id: '3f-seats', name: '閲覧席', material: 'carpet', x: 20, y: 14, w: 19, h: 5 },
    { id: '3f-shelf-e', name: '書架 370-998', material: 'wood', x: 41, y: 8, w: 22, h: 11 },
    { id: '3f-seats-w', name: '閲覧席（西）', material: 'carpet', x: 2, y: 21, w: 16, h: 4 },
    { id: '3f-seats-c', name: '閲覧席（中央）', material: 'carpet', x: 20, y: 21, w: 19, h: 4 },
    { id: '3f-oversize', name: '大型本 999', material: 'wood', x: 41, y: 21, w: 10, h: 4 },
    { id: '3f-seats-e', name: '閲覧席（東）', material: 'carpet', x: 52, y: 21, w: 11, h: 4 },
  ],
  corridors: [NORTH, SOUTH, LINK_WEST, LINK_EAST],
  furniture: [
    { kind: 'table', x: 3, y: 2, w: 4, h: 2 },
    { kind: 'chair', x: 4, y: 4, w: 1, h: 1 },
    { kind: 'toilet', x: 15, y: 2, w: 3, h: 2 },
    ...deskRow(45, 2, 2, 4),
    ...deskRow(55, 2, 2, 4),
    ...shelfRows(3, 9, 4, 3, 14),
    ...shelfRows(21, 9, 1, 3, 8),
    ...shelfRows(42, 9, 4, 3, 20),
    ...tableRow(3, 22, 3, 5),
    ...tableRow(21, 22, 3, 5),
    ...shelfRows(42, 22, 1, 3, 8),
    ...tableRow(53, 22, 2, 5),
  ],
  portals: [
    { ...ELEVATOR, to: { scene: 'mu-3f', x: 252, y: 52 } },
    {
      kind: 'stairs-down',
      title: '2階への階段',
      x: 39,
      y: 2,
      w: 4,
      h: 4,
      to: { scene: 'mu-2f', x: 324, y: 52 },
    },
  ],
}

export const LIBRARY_FLOOR_DEFS: Record<LibrarySceneId, FloorDef> = {
  'mu-b1': B1F,
  'mu-1f': F1,
  'mu-2f': F2,
  'mu-3f': F3,
}

export const LIBRARY_FLOORS: Record<LibrarySceneId, InteriorFloor> = {
  'mu-b1': buildInteriorFloor(B1F),
  'mu-1f': buildInteriorFloor(F1),
  'mu-2f': buildInteriorFloor(F2),
  'mu-3f': buildInteriorFloor(F3),
}

export function floorPoint(
  id: LibrarySceneId,
  x: number,
  y: number,
): { scene: LibrarySceneId; x: number; y: number } {
  return { scene: id, x, y }
}
