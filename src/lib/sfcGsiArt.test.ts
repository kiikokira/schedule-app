import { describe, expect, it } from 'vitest'
import { drawGsiBase, drawGsiLabels, gsiAreaAt } from './sfcGsiArt'

type Op = unknown[]

function recorder() {
  const ops: Op[] = []
  let fill = ''
  const ctx = new Proxy({}, {
    get(_target, key) {
      if (key === '__ops') return ops
      if (key === 'fillStyle') return fill
      if (key === 'measureText') return () => ({ width: 10 })
      return (...args: unknown[]) => {
        ops.push([String(key), fill, ...args])
      }
    },
    set(_target, key, value) {
      if (key === 'fillStyle') fill = String(value)
      return true
    },
  })
  return ctx as unknown as CanvasRenderingContext2D & { __ops: Op[] }
}

const tiles = [
  1, 2, 3, 4,
  1, 1, 2, 4,
  3, 3, 1, 1,
]

describe('drawGsiBase', () => {
  it('GIDごとに塗り分け、決定論的で文字・画像を使わない', () => {
    const a = recorder()
    const b = recorder()
    drawGsiBase(a, tiles, 4, 3, 8)
    drawGsiBase(b, tiles, 4, 3, 8)
    expect(a.__ops).toEqual(b.__ops)
    const methods = new Set(a.__ops.map((op) => op[0]))
    expect(methods.has('fillRect')).toBe(true)
    expect(methods.has('fillText')).toBe(false)
    expect(methods.has('strokeText')).toBe(false)
    expect(methods.has('drawImage')).toBe(false)
    // 水域の渚・建物の影が追加される分、セル数より多い
    expect(a.__ops.filter((op) => op[0] === 'fillRect').length).toBeGreaterThan(tiles.length)
  })

  it('未知GIDは地面のまま描画を壊さない', () => {
    const ctx = recorder()
    expect(() => drawGsiBase(ctx, [9, 0, -1, 1], 4, 1, 8)).not.toThrow()
  })
})

describe('drawGsiLabels', () => {
  const labels = [
    { text: '鴨池', x: 100, y: 100, kind: 'building' as const },
    { text: '遠方', x: 9000, y: 9000, kind: 'building' as const },
  ]
  it('視界内のラベルのみ描く', () => {
    const ctx = recorder()
    drawGsiLabels(ctx, labels, { x: 0, y: 0, w: 400, h: 400 })
    const texts = ctx.__ops.filter((op) => op[0] === 'fillText').map((op) => op[2])
    expect(texts).toContain('鴨池')
    expect(texts).not.toContain('遠方')
  })
})

describe('gsiAreaAt', () => {
  const labels = [{ text: '鴨池', x: 100, y: 100, kind: 'building' as const }]
  it('最も近いラベル名を返す', () => {
    expect(gsiAreaAt(labels, 110, 90)).toBe('鴨池')
  })
  it('遠い場合はSFC周辺', () => {
    expect(gsiAreaAt(labels, 9000, 9000)).toBe('SFC周辺')
    expect(gsiAreaAt([], 0, 0)).toBe('SFC周辺')
  })
})
