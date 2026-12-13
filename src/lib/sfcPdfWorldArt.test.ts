import { describe, expect, it, vi } from 'vitest'
import { pdfWorldAreaAt, drawPdfWorldBase, drawPdfWorldLabels } from './sfcPdfWorldArt'

// jsdom has no Canvas2D (test/setup.ts mocks getContext to null), so stub a
// no-op context locally per the setup guidance. Both draw tests below still
// exercise the real draw functions on a 2400x1680 canvas element.
function stubContext() {
  return new Proxy(
    {},
    {
      get(_target, key) {
        if (key === 'measureText') return () => ({ width: 10 })
        if (key === 'canvas') return null
        return (..._args: unknown[]) => undefined
      },
      set() {
        return true
      },
    },
  ) as unknown as CanvasRenderingContext2D
}

vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
  () => stubContext() as unknown as RenderingContext,
)

describe('pdf world art', () => {
  it('resolves the pond area at its label point', () => {
    expect(pdfWorldAreaAt(560, 900)).toContain('鴨池')
  })
  it('draw functions do not throw on a canvas context', () => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 1680
    const ctx = canvas.getContext('2d')!
    expect(() => drawPdfWorldBase(ctx)).not.toThrow()
    expect(() => drawPdfWorldLabels(ctx, { x: 0, y: 0, w: 2400, h: 1680 })).not.toThrow()
  })
})
