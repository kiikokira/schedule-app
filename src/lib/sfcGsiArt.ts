// GSIベクトルタイル由来マップの描画（Canvas2D・ドット絵）。
// 既存 sfcCampusArt と同じ流儀：地形→建物の順に塗り、文字・画像・グラデーションは使わない。
// ラベルは drawGsiLabels で視界内のみ描く。

import { CAMPUS_PALETTE } from './sfcCampusArt'
import type { MapLabel } from './sfcCampusMap'

export const GSI_GIDS = { ground: 1, road: 2, water: 3, building: 4 } as const

function hash2(c: number, r: number): number {
  let h = (c * 73856093) ^ (r * 19349663)
  h ^= h >> 13
  h = Math.imul(h, 0x5bd1e995)
  h ^= h >> 15
  return (h >>> 0) / 4294967296
}

/** tilelayer(GID配列)をオフスクリーンに一括描画する。北が上・row 0＝北端。 */
export function drawGsiBase(
  ctx: CanvasRenderingContext2D,
  tiles: readonly number[],
  cols: number,
  rows: number,
  cell: number,
): void {
  ctx.save()
  ctx.globalAlpha = 1
  ctx.fillStyle = CAMPUS_PALETTE.grassMid
  ctx.fillRect(0, 0, cols * cell, rows * cell)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = tiles[r * cols + c]
      const x = c * cell
      const y = r * cell
      if (v === GSI_GIDS.ground) {
        if (hash2(c, r) < 0.18) {
          ctx.fillStyle = CAMPUS_PALETTE.grassDark
          ctx.fillRect(x, y, cell, cell)
        }
        continue
      }
      if (v === GSI_GIDS.road) {
        ctx.fillStyle = (c + r) % 2 === 0 ? CAMPUS_PALETTE.stoneDark : CAMPUS_PALETTE.stoneLight
        ctx.fillRect(x, y, cell, cell)
        continue
      }
      if (v === GSI_GIDS.water) {
        ctx.fillStyle = CAMPUS_PALETTE.waterMid
        ctx.fillRect(x, y, cell, cell)
        continue
      }
      if (v === GSI_GIDS.building) {
        ctx.fillStyle = CAMPUS_PALETTE.roofGray
        ctx.fillRect(x, y, cell, cell)
        // 南側に影を落として厚みを出す（既存の壁表現に合わせる）
        ctx.fillStyle = CAMPUS_PALETTE.wallShadow
        ctx.fillRect(x, y + cell - 2, cell, 2)
        continue
      }
      // 未知GIDは地面のまま（描画を壊さない）
    }
  }
  // 水の縁取り（2パス目）：隣が非水域の水セルに明色の渚を入れる
  ctx.fillStyle = CAMPUS_PALETTE.waterLight
  const at = (c: number, r: number): number => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return GSI_GIDS.ground
    return tiles[r * cols + c]
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (tiles[r * cols + c] !== GSI_GIDS.water) continue
      const x = c * cell
      const y = r * cell
      if (at(c, r - 1) !== GSI_GIDS.water) ctx.fillRect(x, y, cell, 1)
      if (at(c, r + 1) !== GSI_GIDS.water) ctx.fillRect(x, y + cell - 1, cell, 1)
      if (at(c - 1, r) !== GSI_GIDS.water) ctx.fillRect(x, y, 1, cell)
      if (at(c + 1, r) !== GSI_GIDS.water) ctx.fillRect(x + cell - 1, y, 1, cell)
    }
  }
  ctx.restore()
}

/** GSIラベルを視界内のみ描く（建物名ピル＋エリア大文字の既存様式を踏襲）。 */
export function drawGsiLabels(
  ctx: CanvasRenderingContext2D,
  labels: readonly MapLabel[],
  view: { x: number; y: number; w: number; h: number },
): void {
  const margin = 24
  for (const label of labels) {
    if (
      label.x < view.x - margin ||
      label.x > view.x + view.w + margin ||
      label.y < view.y - margin ||
      label.y > view.y + view.h + margin
    ) {
      continue
    }
    ctx.font = '600 20px system-ui'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const w = ctx.measureText(label.text).width
    ctx.globalAlpha = 0.8
    ctx.fillStyle = '#1e2a5a'
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath()
      ctx.roundRect(label.x - w / 2 - 4, label.y - 9, w + 8, 18, 5)
      ctx.fill()
    } else {
      ctx.fillRect(label.x - w / 2 - 4, label.y - 9, w + 8, 18)
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = '#ffffff'
    ctx.fillText(label.text, label.x, label.y)
  }
}

/** 最も近いラベルの地名を返す（600px以内。なければSFC周辺）。 */
export function gsiAreaAt(labels: readonly MapLabel[], x: number, y: number): string {
  let best: MapLabel | null = null
  let bestD = Infinity
  for (const label of labels) {
    const d = Math.hypot(x - label.x, y - label.y)
    if (d < bestD) {
      bestD = d
      best = label
    }
  }
  if (!best || bestD > 600) return 'SFC周辺'
  return best.text
}
