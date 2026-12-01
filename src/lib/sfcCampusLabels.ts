// 屋外マップのラベル描画。Canvasゲームループと全体マップの両方から使えるように
// 独立したモジュールに切り出している（sfcCampusMap とは型だけの依存）。

import type { MapLabel } from './sfcCampusMap'

export function drawCampusLabels(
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
    if (label.kind === 'building') {
      ctx.font = '600 20px system-ui'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const w = ctx.measureText(label.text).width
      ctx.globalAlpha = 0.8
      ctx.fillStyle = '#1e2a5a'
      ctx.beginPath()
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(label.x - w / 2 - 4, label.y - 9, w + 8, 18, 5)
      } else {
        ctx.rect(label.x - w / 2 - 4, label.y - 9, w + 8, 18)
      }
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label.text, label.x, label.y)
    } else {
      ctx.font = '600 32px system-ui'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.globalAlpha = 0.85
      ctx.lineWidth = 3
      ctx.strokeStyle = '#0b1f16'
      ctx.strokeText(label.text, label.x, label.y)
      ctx.fillStyle = '#f8fafc'
      ctx.fillText(label.text, label.x, label.y)
      ctx.globalAlpha = 1
    }
  }
}
