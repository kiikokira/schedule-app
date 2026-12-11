// バーチャルD-padの純粋ロジック（DOM非依存）。
// 複数ボタンの同時押しをベクトル合成し、正規化する（斜め移動対応）。
// 向かい合う方向の同時押しは打ち消す。

export type DpadDir = 'up' | 'down' | 'left' | 'right'

export const DIRS: Record<DpadDir, readonly [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
}

export type Vec = { dx: number; dy: number }

/** 有効な方向集合から移動ベクトルを作る。空集合は停止。 */
export function dpadVector(active: ReadonlySet<DpadDir>): Vec {
  let dx = 0
  let dy = 0
  for (const dir of active) {
    const v = DIRS[dir]
    if (!v) continue
    dx += v[0]
    dy += v[1]
  }
  const mag = Math.hypot(dx, dy)
  if (mag <= 0) return { dx: 0, dy: 0 }
  if (mag <= 1) return { dx, dy }
  return { dx: dx / mag, dy: dy / mag }
}
