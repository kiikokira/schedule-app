// pdf-campus (third outdoor map) Scene construction. Existing `campus`/legacy and
// `gsi-campus` scenes are untouched; this scene is NOT registered in `SCENES`
// so the legacy default display and bundle stay lean.
// Pond water stays blocked; the pond interactable stands on the walkable shore.
// Gates, bus stops/rotary, bicycle parking, the statue and AED marks are decor
// + labels only — NEVER interactables.

import { PLAYER_RADIUS, ZOOM } from './sfcCampusMap'
import type { MapLabel } from './sfcCampusMap'
import { PDF_WORLD, type PdfBuilding, type PdfWorld } from './sfcPdfWorldData'
import { drawPdfWorldBase, drawPdfWorldLabels, pdfWorldAreaAt } from './sfcPdfWorldArt'
import type { Point } from './sfcCampusMovement'
import type { Interactable, Scene, SceneId } from './sfcScene'

export const PDF_WORLD_SCENE_ID = 'pdf-campus' as SceneId

/** Interactables: buildings + major areas ONLY. Decor ids excluded by rule. */
const INTERACTABLE_IDS: readonly string[] = [
  'alpha',
  'omega',
  'mu',
  'gamma',
  'beta',
  'kamoike',
  'archery',
  'tennis',
  'nursing',
  'main-ground',
  'sub-ground',
  'dormitory',
  'h-village',
]

/** E-card body text (Interactable.text) for Task 4's description cards. */
const DESCRIPTIONS: Record<string, string> = {
  alpha: 'α館。講義室が集まる中央の学び舎。',
  omega: 'Ω館。中央に立つ大きな講義棟。',
  mu: 'Μ館。図書館に面した学びの棟。',
  gamma: 'Γ館。講義や行事に使われる棟。',
  beta: 'Β館。東側の研究・講義棟。',
  kamoike: '鴨が泳ぐ池。南岸のテラスからのんびり眺めよう。',
  archery: '弓道場。静かな西の稽古場。',
  tennis: 'テニスコート。東側に並ぶ屋外コート。',
  nursing: '看護医療学部棟。東の丘の上の校舎。',
  'main-ground': 'グラウンド。体育の授業や部活に使う広い土のグラウンド。',
  'sub-ground': '多目的グラウンド。いろいろなスポーツに使う広場。',
  dormitory: '学生寮。キャンパス南に暮らす仲間の家。',
  'h-village': 'H Village。南の丘の学生ハウス。',
}

/**
 * Walkable stand point for an interactable. Walkable areas (courts/grounds)
 * are entered at their center; solid footprints and pond water are blocked,
 * so the point stands just south of the rect (clear of PLAYER_RADIUS).
 */
function anchorPoint(b: PdfBuilding): Point {
  if (b.kind === 'court' || b.kind === 'ground') {
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
  }
  return { x: b.x + b.w / 2, y: b.y + b.h + 16 }
}

function toInteractables(world: PdfWorld): Interactable[] {
  const byId = new Map(world.buildings.map((b) => [b.id, b]))
  const out: Interactable[] = []
  for (const id of INTERACTABLE_IDS) {
    const b = byId.get(id)
    if (!b) continue
    const p = anchorPoint(b)
    out.push({ id: b.id, x: p.x, y: p.y, r: 30, title: b.nameJa, kind: 'panel' as const, text: DESCRIPTIONS[b.id] ?? b.nameJa })
  }
  return out
}

function buildScene(world: PdfWorld): Scene {
  const labels: MapLabel[] = world.labels
  return {
    id: PDF_WORLD_SCENE_ID,
    title: 'SFC案内図マップ',
    mapW: world.mapW,
    mapH: world.mapH,
    zoom: ZOOM,
    spawn: world.spawn,
    walk: { blockers: world.blockers, radius: PLAYER_RADIUS, mapW: world.mapW, mapH: world.mapH },
    isIndoor: false,
    drawBase: (ctx) => drawPdfWorldBase(ctx),
    drawLabels: (ctx, view) => drawPdfWorldLabels(ctx, view),
    interactables: toInteractables(world),
    labels,
    areaAt: (x, y) => pdfWorldAreaAt(x, y),
  }
}

/** Static-data Scene build (shares the builder with the lazy loader). */
export function buildPdfWorldScene(): Scene {
  return buildScene(PDF_WORLD)
}

/** Lazy-load the data module so the legacy bundle stays lean. */
export async function loadPdfWorldScene(): Promise<Scene> {
  const { PDF_WORLD: world } = await import('./sfcPdfWorldData')
  return buildScene(world)
}
