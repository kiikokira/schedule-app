// 屋外と図書館の屋内を同じゲームループで扱うためのシーン抽象。
// 各シーンは描画・当たり判定・インタラクタブル・地名解決をひとまとめに持つ。

import { drawCampusBase } from './sfcCampusArt'
import { drawCampusLabels } from './sfcCampusLabels'
import {
  BLOCKERS,
  HOTSPOTS,
  LABELS,
  MAP_H,
  MAP_W,
  PLAYER_RADIUS,
  SPAWN,
  ZOOM,
  nearestArea,
  type MapLabel,
} from './sfcCampusMap'
import { buildingById } from './sfcCampusLayout'
import type { Point, WalkOptions } from './sfcCampusMovement'
import { drawInteriorBase, drawInteriorLabels } from './sfcInteriorArt'
import { INTERIOR_PLAYER_RADIUS, interiorWalkOptions, roomAt, type InteriorFloor } from './sfcInterior'
import { LIBRARY_FLOORS, type LibrarySceneId } from './sfcLibraryFloors'

export type SceneId = 'campus' | LibrarySceneId

export type Interactable = {
  id: string
  x: number
  y: number
  r: number
  title: string
  kind: 'panel' | 'quest' | 'portal'
  text?: string
  to?: { scene: SceneId; x: number; y: number }
  panel?: 'today' | 'elevator'
}

export type Scene = {
  id: SceneId
  title: string
  mapW: number
  mapH: number
  zoom: number
  spawn: Point
  walk: WalkOptions
  isIndoor: boolean
  drawBase: (ctx: CanvasRenderingContext2D) => void
  drawLabels: (ctx: CanvasRenderingContext2D, view: { x: number; y: number; w: number; h: number }) => void
  interactables: readonly Interactable[]
  /** 全体マップのチップに出す地名。 */
  labels: readonly MapLabel[]
  areaAt: (x: number, y: number) => string
  /** カメラ中心の可動範囲（省略時は従来どおり全枠）。GSIのキャンパス集中域制限用。 */
  cameraBounds?: { minX: number; maxX: number; minY: number; maxY: number }
}

const INTERIOR_ZOOM = 1.45

// 屋内ポータルの当たり半径。階段は広め、出口は狭めにして、
// 入口に入った直後に出口のE表示が出ないようにする。
const PORTAL_RADIUS: Readonly<Record<string, number>> = {
  'stairs-up': 22,
  'stairs-down': 22,
  exit: 14,
}

function centerOf(rect: { x: number; y: number; w: number; h: number }, cell: number): Point {
  return { x: (rect.x + rect.w / 2) * cell, y: (rect.y + rect.h / 2) * cell }
}

function campusInteractables(): Interactable[] {
  return HOTSPOTS.map((h) => {
    if (h.id === 'media-center') {
      const spawn = LIBRARY_FLOORS['mu-1f'].spawn
      return {
        id: h.id,
        x: h.x,
        y: h.y,
        r: h.r,
        title: h.title,
        kind: 'portal' as const,
        text: h.text,
        to: { scene: 'mu-1f' as const, x: spawn.x, y: spawn.y },
      }
    }
    return {
      id: h.id,
      x: h.x,
      y: h.y,
      r: h.r,
      title: h.title,
      kind: h.kind === 'quest' ? ('quest' as const) : ('panel' as const),
      text: h.text,
    }
  })
}

const campusScene: Scene = {
  id: 'campus',
  title: 'SFCキャンパス',
  mapW: MAP_W,
  mapH: MAP_H,
  zoom: ZOOM,
  spawn: SPAWN,
  walk: { blockers: BLOCKERS, radius: PLAYER_RADIUS, mapW: MAP_W, mapH: MAP_H },
  isIndoor: false,
  drawBase: drawCampusBase,
  drawLabels: (ctx, view) => drawCampusLabels(ctx, LABELS, view),
  interactables: campusInteractables(),
  labels: LABELS,
  areaAt: nearestArea,
}

function interiorLabels(floor: InteriorFloor): MapLabel[] {
  return floor.rooms.map((room) => {
    const c = centerOf(room, floor.cell)
    return { text: room.name, x: c.x, y: c.y, kind: 'building' as const }
  })
}

function interiorInteractables(floor: InteriorFloor, id: LibrarySceneId): Interactable[] {
  const out: Interactable[] = []
  floor.portals.forEach((portal, index) => {
    const c = centerOf(portal, floor.cell)
    if (portal.kind === 'elevator') {
      out.push({
        id: `${id}-elevator`,
        x: c.x,
        y: c.y,
        r: 22,
        title: portal.title,
        kind: 'panel',
        panel: 'elevator',
      })
      return
    }
    out.push({
      id: `${id}-portal-${index}`,
      x: c.x,
      y: c.y,
      r: PORTAL_RADIUS[portal.kind] ?? 20,
      title: portal.title,
      kind: 'portal',
      to:
        portal.kind === 'exit'
          ? { scene: 'campus', x: buildingById('mu')!.entrance.x, y: buildingById('mu')!.entrance.y }
          : (portal.to as { scene: SceneId; x: number; y: number }),
    })
  })
  if (id === 'mu-1f') {
    // 入口ポータルに変わった屋外ホットスポットの受け皿。インフォメーションデスクの前。
    out.push({
      id: 'mu-1f-info-desk',
      x: 23.5 * floor.cell,
      y: 10.5 * floor.cell,
      r: 22,
      title: 'インフォメーション・新着図書',
      kind: 'panel',
      panel: 'today',
    })
  }
  return out
}

function buildInteriorScene(id: LibrarySceneId): Scene {
  const floor = LIBRARY_FLOORS[id]
  return {
    id,
    title: floor.title,
    mapW: floor.mapW,
    mapH: floor.mapH,
    zoom: INTERIOR_ZOOM,
    spawn: floor.spawn,
    walk: interiorWalkOptions(floor, INTERIOR_PLAYER_RADIUS),
    isIndoor: true,
    drawBase: (ctx) => drawInteriorBase(ctx, floor),
    drawLabels: (ctx, view) => drawInteriorLabels(ctx, floor, view),
    interactables: interiorInteractables(floor, id),
    labels: interiorLabels(floor),
    areaAt: (x, y) => roomAt(floor, x, y)?.name ?? floor.title,
  }
}

const SCENES: Record<SceneId, Scene> = {
  campus: campusScene,
  'mu-b1': buildInteriorScene('mu-b1'),
  'mu-1f': buildInteriorScene('mu-1f'),
  'mu-2f': buildInteriorScene('mu-2f'),
  'mu-3f': buildInteriorScene('mu-3f'),
}

export function getScene(id: SceneId): Scene {
  return SCENES[id]
}

export const SCENE_IDS: SceneId[] = ['campus', 'mu-b1', 'mu-1f', 'mu-2f', 'mu-3f']

/** 屋内の学生スプライト倍率。地下はさらに小さくして家具に飲み込まれないようにする。 */
export function indoorSpriteScale(id: SceneId): number {
  return id === 'mu-b1' ? 0.5 : 0.58
}

export function isSceneId(value: string | null | undefined): value is SceneId {
  return typeof value === 'string' && (SCENE_IDS as string[]).includes(value)
}

/** エレベーターで階を移ったときの着地点（EVの南、廊下側）。 */
export function elevatorLanding(id: LibrarySceneId): { scene: SceneId; x: number; y: number } {
  const scene = getScene(id)
  const ev = scene.interactables.find((item) => item.panel === 'elevator')
  if (!ev) return { scene: id, x: scene.spawn.x, y: scene.spawn.y }
  return { scene: id, x: ev.x, y: ev.y + 16 }
}

export function findNearby(scene: Scene, x: number, y: number): Interactable | null {
  let best: Interactable | null = null
  let bestD = Infinity
  for (const item of scene.interactables) {
    const d = Math.hypot(x - item.x, y - item.y)
    if (d <= item.r && d < bestD) {
      best = item
      bestD = d
    }
  }
  return best
}
