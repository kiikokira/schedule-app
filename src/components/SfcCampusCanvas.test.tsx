import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import SfcCampusCanvas, { shouldRenderFrame } from './SfcCampusCanvas'
import { getScene } from '../lib/sfcScene'

function fakeCtx() {
  const fn = vi.fn()
  return {
    save: fn, restore: fn, setTransform: fn, clearRect: fn, drawImage: fn,
    fillRect: fn, beginPath: fn, arc: fn, fill: fn, stroke: fn, rect: fn, roundRect: fn, strokeRect: fn,
    moveTo: fn, lineTo: fn, closePath: fn, fillText: fn, strokeText: fn,
    scale: fn, translate: fn, setLineDash: fn,
    measureText: vi.fn(() => ({ width: 8 })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
    globalAlpha: 1, lineWidth: 1, imageSmoothingEnabled: true,
  } as unknown as CanvasRenderingContext2D
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx())
})

describe('SfcCampusCanvas', () => {
  it('renders the map canvas', () => {
    const padRef = { current: { dx: 0, dy: 0 } }
    render(<SfcCampusCanvas scene={getScene('campus')} padRef={padRef as never} />)
    expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument()
  })

  it('marks the active scene on the wrapper', () => {
    const padRef = { current: { dx: 0, dy: 0 } }
    const { container, rerender } = render(
      <SfcCampusCanvas scene={getScene('campus')} padRef={padRef as never} />,
    )
    expect(container.querySelector('[data-scene]')).toHaveAttribute('data-scene', 'campus')
    rerender(<SfcCampusCanvas scene={getScene('mu-1f')} padRef={padRef as never} />)
    expect(container.querySelector('[data-scene]')).toHaveAttribute('data-scene', 'mu-1f')
  })

  it('stops dragging when the pointer is cancelled', () => {
    const padRef = { current: { dx: 0, dy: 0 } }
    render(<SfcCampusCanvas scene={getScene('campus')} padRef={padRef as never} />)
    const canvas = screen.getByTestId('sfc-campus-canvas')
    const pointer = (type: string, x: number): Event => {
      const event = new MouseEvent(type, { clientX: x, clientY: 10, bubbles: true })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      return event
    }
    canvas.dispatchEvent(pointer('pointerdown', 10))
    canvas.dispatchEvent(pointer('pointermove', 50))
    expect(padRef.current.dx).toBeGreaterThan(0.5)
    canvas.dispatchEvent(pointer('pointercancel', 50))
    expect(padRef.current).toEqual({ dx: 0, dy: 0 })
  })
})

describe('shouldRenderFrame', () => {
  it('既定(0以下)は常に描画する', () => {
    expect(shouldRenderFrame(1000, 900, false, 0)).toBe(true)
    expect(shouldRenderFrame(1000, 900, false, -1)).toBe(true)
  })

  it('移動中は常に描画する', () => {
    expect(shouldRenderFrame(1000, 999, true, 500)).toBe(true)
  })

  it('静止中は間隔が空いたときだけ描画する', () => {
    expect(shouldRenderFrame(1000, 900, false, 500)).toBe(false)
    expect(shouldRenderFrame(1400, 900, false, 500)).toBe(true)
  })
})
