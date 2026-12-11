// GSIベクトルタイル由来マップのScene構築。既存SfcCampusCanvas・SfcCampusFullMapを使い回す。
// 既存SCENESへの登録はしない（legacy既定を壊さない・バンドルを増やさない）。
// Scene.idは実行時にのみ使う識別子として 'gsi-campus' を充てる。

import { PLAYER_RADIUS, ZOOM } from './sfcCampusMap'
import type { MapLabel } from './sfcCampusMap'
import { parseTiledScene } from './sfcTiledMap'
import { drawGsiBase, drawGsiLabels, gsiAreaAt } from './sfcGsiArt'
import type { Blocker, Point } from './sfcCampusMovement'
import type { Interactable, Scene, SceneId } from './sfcScene'

export const GSI_SCENE_ID = 'gsi-campus' as SceneId

/** GSIベクトルタイルのデータ版（取得時点の提供データ vintage）。キャッシュ破棄用。 */
export const GSI_DATA_VERSION = '20261001'

function toBlockers(parsed: ReturnType<typeof parseTiledScene>): Blocker[] {
  return parsed.blockers.map((b) => ({ kind: 'rect' as const, x: b.x, y: b.y, w: b.w, h: b.h }))
}

function toInteractables(parsed: ReturnType<typeof parseTiledScene>): Interactable[] {
  const out: Interactable[] = []
  for (const h of parsed.hotspots) {
    out.push({ id: h.id, x: h.x, y: h.y, r: h.r, title: h.title, kind: 'panel' as const })
  }
  for (const label of parsed.labels) {
    out.push({ id: `gsi-label-${label.text}`, x: label.x, y: label.y, r: 30, title: label.text, kind: 'panel' as const })
  }
  return out
}

function toLabels(parsed: ReturnType<typeof parseTiledScene>): MapLabel[] {
  return parsed.labels.map((l) => ({ text: l.text, x: l.x, y: l.y, kind: 'building' as const }))
}

/** JSON(unknown)からGSI屋外Sceneを構築する。spawn欠損時は中央にフォールバックする。 */
export function buildGsiScene(json: unknown): Scene {
  const parsed = parseTiledScene(json)
  const blockers = toBlockers(parsed)
  const spawn: Point = parsed.spawn ?? { x: parsed.mapW / 2, y: parsed.mapH / 2 }
  const labels = toLabels(parsed)
  const tiles = parsed.tiles
  const cols = parsed.cols
  const rows = parsed.rows
  const cell = parsed.cell
  return {
    id: GSI_SCENE_ID,
    title: 'SFC周辺（GSI）',
    mapW: parsed.mapW,
    mapH: parsed.mapH,
    zoom: ZOOM,
    spawn,
    walk: { blockers, radius: PLAYER_RADIUS, mapW: parsed.mapW, mapH: parsed.mapH },
    isIndoor: false,
    drawBase: (ctx) => drawGsiBase(ctx, tiles, cols, rows, cell),
    drawLabels: (ctx, view) => drawGsiLabels(ctx, labels, view),
    interactables: toInteractables(parsed),
    labels,
    areaAt: (x, y) => gsiAreaAt(labels, x, y),
  }
}

/** 生成済みTiled JSONをfetchで遅延読み込みしてScene化する（legacyバンドルに含めない）。 */
export async function loadGsiScene(): Promise<Scene> {
  const res = await fetch(`${import.meta.env.BASE_URL}maps/sfc_gsi_tiled.json?v=${GSI_DATA_VERSION}`)
  if (!res.ok) throw new Error(`tiled map fetch failed: ${res.status}`)
  return buildGsiScene((await res.json()) as unknown)
}
