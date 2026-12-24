// Phase 3-C 最終2.5Dマップの Scene 互換オブジェクト。
// 既存の Scene インターフェース（drawBase/drawLabels/areaAt/walk/cameraBounds 等）を
// 満たしつつ、既存 SCENES には登録しない（既存マップ・legacyバンドルを変更しない）。
// 2.5Dマップ画面はパン・ズーム・タップ選択専用であり、既存RPGの歩行グリッドとは
// 座標系が異なるため歩行・衝突は接続しない（walk は互換用の空ブロッカー）。

import type { MapLabel } from './sfcCampusMap'
import type { Point } from './sfcCampusMovement'
import type { Interactable, Scene, SceneId } from './sfcScene'
import { drawFinal25DBase, drawFinal25DLogicalLabels } from './sfcFinal25DArt'
import {
  loadFinal25DMapData,
  type Final25DMapData,
} from './sfcFinal25DData'

export const FINAL25D_SCENE_ID = 'final25d-campus' as SceneId

export type Final25DScene = Scene & { final25D: Final25DMapData }

export function buildFinal25DScene(data: Final25DMapData): Final25DScene {
  const mapW = data.meta.canvas.w
  const mapH = data.meta.canvas.h
  const spawn: Point = { x: mapW / 2, y: mapH / 2 }

  // 公式名称は検証済み7施設のみ。それ以外の名称・説明文は創作しない。
  const labels: MapLabel[] = data.labels.detail.map((l) => ({
    text: l.text,
    x: l.x,
    y: l.y,
    kind: 'building' as const,
  }))
  const interactables: Interactable[] = data.labels.detail.map((l) => ({
    id: `final25d-${l.facility}`,
    x: l.x,
    y: l.y,
    r: 32,
    title: l.text,
    kind: 'panel' as const,
  }))

  return {
    id: FINAL25D_SCENE_ID,
    title: 'SFC 2.5Dマップ',
    mapW,
    mapH,
    zoom: 1,
    spawn,
    // 既存RPGの移動グリッドとは座標が一致しないため、歩行・衝突は接続しない。
    walk: { blockers: [], radius: 4, mapW, mapH },
    isIndoor: false,
    drawBase: (ctx) => drawFinal25DBase(ctx, data, { showEquipment: false }),
    drawLabels: (ctx, view) => drawFinal25DLogicalLabels(ctx, data.labels, view, mapW),
    interactables,
    labels,
    areaAt: (x, y) => {
      let best: string | null = null
      let bestDist = 110
      for (const l of data.labels.detail) {
        const d = Math.hypot(l.x - x, l.y - y)
        if (d <= bestDist) {
          bestDist = d
          best = l.text
        }
      }
      return best ?? 'SFC 2.5Dマップ'
    },
    cameraBounds: { minX: 0, maxX: mapW, minY: 0, maxY: mapH },
    final25D: data,
  }
}

/** ローカルJSONを遅延読み込みして Scene を構築する（既存 SCENES には登録しない）。 */
export async function loadFinal25DScene(): Promise<Final25DScene> {
  const data = await loadFinal25DMapData()
  return buildFinal25DScene(data)
}
