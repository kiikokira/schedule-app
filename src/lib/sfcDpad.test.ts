import { describe, expect, it } from 'vitest'
import { DIRS, dpadVector } from './sfcDpad'

describe('dpadVector', () => {
  it('単方向は単位ベクトル', () => {
    expect(dpadVector(new Set(['up']))).toEqual({ dx: 0, dy: -1 })
    expect(dpadVector(new Set(['right']))).toEqual({ dx: 1, dy: 0 })
  })

  it('斜めは正規化される', () => {
    const v = dpadVector(new Set(['up', 'right']))
    expect(Math.hypot(v.dx, v.dy)).toBeCloseTo(1, 10)
    expect(v.dx).toBeGreaterThan(0)
    expect(v.dy).toBeLessThan(0)
  })

  it('向かい合う方向は打ち消す', () => {
    expect(dpadVector(new Set(['left', 'right']))).toEqual({ dx: 0, dy: 0 })
    expect(dpadVector(new Set(['up', 'down', 'left']))).toEqual({ dx: -1, dy: 0 })
  })

  it('空集合は停止', () => {
    expect(dpadVector(new Set())).toEqual({ dx: 0, dy: 0 })
  })

  it('DIRSは4方向の定義を持つ', () => {
    expect(Object.keys(DIRS).sort()).toEqual(['down', 'left', 'right', 'up'])
  })
})
