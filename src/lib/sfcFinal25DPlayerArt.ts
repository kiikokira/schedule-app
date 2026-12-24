// SFC 2.5Dマップのプレイヤー描画。
// 既存の学生スプライト（sfcCampusSprite.drawStudent）を地図座標→画面座標へ写して描く。
// DOM/Canvas非依存の純粋関数のみ。呼び出し側が現在のカメラ（パン・ズーム込み）を渡す。

import { drawStudent } from './sfcCampusSprite'
import { mapToCanvas, type Final25DCamera, type Final25DViewport } from './sfcFinal25DProjection'
import type { Final25DPlayerState } from './sfcFinal25DPlayer'

export const FINAL25D_PLAYER_SPRITE_SCALE = 0.85

const MIN_PLAYER_SPRITE_SCALE = 0.25
const MAX_PLAYER_SPRITE_SCALE = 2

export type Final25DPlayerDrawOptions = {
  frame?: 0 | 1
  scale?: number
}

/** Player feet position in canvas CSS px; null when not drawable outdoors/spawned. */
export function getFinal25DPlayerScreenPoint(
  player: Pick<Final25DPlayerState, 'x' | 'y' | 'mode' | 'spawned'>,
  cam: Final25DCamera,
  viewport: Final25DViewport,
): { x: number; y: number } | null {
  if (!player.spawned || player.mode !== 'outdoor') return null
  return mapToCanvas(cam, viewport, { x: player.x, y: player.y })
}

function resolveSpriteScale(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return FINAL25D_PLAYER_SPRITE_SCALE
  }
  if (value < MIN_PLAYER_SPRITE_SCALE) return MIN_PLAYER_SPRITE_SCALE
  if (value > MAX_PLAYER_SPRITE_SCALE) return MAX_PLAYER_SPRITE_SCALE
  return value
}

/** Draws player at map coords (feet anchor) mapped through the existing camera. Returns the feet canvas point or null when not drawn. */
export function drawFinal25DPlayer(
  ctx: CanvasRenderingContext2D,
  player: Pick<Final25DPlayerState, 'x' | 'y' | 'mode' | 'spawned' | 'facing' | 'moving'>,
  cam: Final25DCamera,
  viewport: Final25DViewport,
  options?: Final25DPlayerDrawOptions,
): { x: number; y: number } | null {
  const point = getFinal25DPlayerScreenPoint(player, cam, viewport)
  if (!point) return null
  const scale = resolveSpriteScale(options?.scale)
  const frame: 0 | 1 = options?.frame === 1 ? 1 : 0
  const x = Math.round(point.x)
  const y = Math.round(point.y)
  drawStudent(ctx, x, y, player.facing, frame, player.moving, scale)
  return { x, y }
}
