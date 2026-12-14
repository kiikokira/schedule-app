// GSIベクトルタイル由来マップのScene構築。既存SfcCampusCanvas・SfcCampusFullMapを使い回す。
// 既存SCENESへの登録はしない（legacy既定を壊さない・バンドルを増やさない）。
// Scene.idは実行時にのみ使う識別子として 'gsi-campus' を充てる。

import { PLAYER_RADIUS, ZOOM } from './sfcCampusMap'
import type { MapLabel } from './sfcCampusMap'
import { parseTiledScene } from './sfcTiledMap'
import { FACILITY_ANCHORS, splitLabels, toFacilityInteractables } from './sfcCampusFacilities'
import { drawGsiBase, drawGsiLabels, gsiAreaAt } from './sfcGsiArt'
import { isWalkable } from './sfcCampusMovement'
import type { Blocker, Point } from './sfcCampusMovement'
import type { Interactable, Scene, SceneId } from './sfcScene'

export const GSI_SCENE_ID = 'gsi-campus' as SceneId

/** GSIベクトルタイルのデータ版（取得時点の提供データ vintage）。キャッシュ破棄用。 */
export const GSI_DATA_VERSION = '20261001'

/** 仮スタート地点（暫定・実測門でない）: cell[153,103]中心 px(1228,828)。正式な門名はUIに表示しない。 */
export const GSI_TEMP_START: Point = { x: 1228, y: 828 }

/** カメラ可動範囲＝キャンパス集中域（cols 100-200 → x[800,1600]、rows 54-154 → y[432,1232]）。 */
export const GSI_CAMPUS_FOCUS_BOUNDS = { minX: 800, maxX: 1600, minY: 432, maxY: 1232 }

/** GSI初回開始位置（仮スタート地点。歩行不可なら従来のscene.spawnにフォールバック）。 */
export function gsiInitialStart(scene: Scene): Point {
  if (isWalkable(GSI_TEMP_START, scene.walk)) return { x: GSI_TEMP_START.x, y: GSI_TEMP_START.y }
  return { x: scene.spawn.x, y: scene.spawn.y }
}

function toBlockers(parsed: ReturnType<typeof parseTiledScene>): Blocker[] {
  return parsed.blockers.map((b) => ({ kind: 'rect' as const, x: b.x, y: b.y, w: b.w, h: b.h }))
}

/**
 * 施設アンカーのみをInteractable化する（Phase 12 Task 2）。
 * high確度のみ（toFacilityInteractables が medium/unknown を除外）。
 * 既知の重複: sfc-campus と sfc-keio-abbr はGSI由来の同一点 (1149,840) の
 * 略称重複のため、座標キーで重複排除し先勝ち（sfc-campus＝正式名称）の
 * 単一マーカーにする。parsed の hotspots/labels は出さない。
 */
function toInteractables(): Interactable[] {
  const seen = new Set<string>()
  const out: Interactable[] = []
  for (const f of toFacilityInteractables(FACILITY_ANCHORS)) {
    const key = `${f.x},${f.y}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ id: f.id, x: f.x, y: f.y, r: f.r, title: f.title, kind: 'panel' as const })
  }
  return out
}

/** parsedラベルのうちキャンパス側のみをsceneラベル化する（周辺は出さない）。座標はそのまま。 */
function toLabels(parsed: ReturnType<typeof parseTiledScene>): MapLabel[] {
  return splitLabels(parsed.labels).campus.map((l) => ({ text: l.text, x: l.x, y: l.y, kind: 'building' as const }))
}

/** JSON(unknown)からGSI屋外Sceneを構築する。spawn欠損時は中央にフォールバックする。 */
// JSON内spawn（タイル146,208≒px1172,1668）は仮スタート地点（暫定・実測門でない）。
// 枠南端中央の最近傍道路を南門想定の暫定値として置いたもので、正式な門名はUIに表示しない。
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
    cameraBounds: GSI_CAMPUS_FOCUS_BOUNDS,
    walk: { blockers, radius: PLAYER_RADIUS, mapW: parsed.mapW, mapH: parsed.mapH },
    isIndoor: false,
    drawBase: (ctx) => drawGsiBase(ctx, tiles, cols, rows, cell),
    drawLabels: (ctx, view) => drawGsiLabels(ctx, labels, view),
    interactables: toInteractables(),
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
