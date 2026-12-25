import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import SfcFinal25DIndoorMap from './SfcFinal25DIndoorMap'
import { getFinal25DIndoorMap } from '../lib/sfcFinal25DIndoorMaps'
import type { PadState } from '../lib/sfcCampusMovement'
import type { MutableRefObject } from 'react'

const map = getFinal25DIndoorMap('B016')!

function makePad(): MutableRefObject<PadState> {
  return { current: { dx: 0, dy: 0 } }
}

describe('SfcFinal25DIndoorMap', () => {
  it('renders the schematic floor map, floors, rooms, player, and unverified label', () => {
    const padRef = makePad()
    render(
      <SfcFinal25DIndoorMap map={map} padRef={padRef} isMobile={false} compactControls={false} />,
    )
    const root = screen.getByTestId('sfc-final25d-indoor-map')
    expect(root).toHaveAttribute('data-building-id', 'B016')
    expect(root).toHaveAttribute('data-floor-id', '1F')
    expect(root).toHaveAttribute('data-indoor-verification', 'candidate_unverified')
    expect(screen.getByTestId('sfc-final25d-indoor-title')).toHaveTextContent('Σ館')
    expect(screen.getByTestId('sfc-final25d-indoor-status-badge')).toHaveTextContent('公式フロア図由来・現地未確認')
    expect(screen.getByTestId('sfc-final25d-indoor-floor-badge')).toHaveTextContent('1階')
    expect(screen.getByTestId('sfc-final25d-indoor-floor-chip-1F')).toHaveAttribute('data-active', 'true')
    expect(screen.getByTestId('sfc-final25d-indoor-floor-chip-B1F')).toHaveAttribute('data-active', 'false')
    expect(screen.getByTestId('sfc-final25d-indoor-svg')).toHaveAttribute('data-floor-id', '1F')
    expect(screen.getByTestId('sfc-final25d-indoor-player')).toHaveAttribute('data-x', '12.50')
    expect(screen.getByTestId('sfc-final25d-indoor-player')).toHaveAttribute('data-y', '11.50')
    expect(screen.getByTestId('sfc-final25d-indoor-exit-marker')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-indoor-note')).toHaveTextContent('模式')
    expect(screen.getByTestId('sfc-final25d-indoor-room-0')).toBeInTheDocument()
    expect(screen.getByText('WASD/矢印キーで移動・Enter/Eキーで入退館')).toBeInTheDocument()
    expect(screen.queryByText(/D-padで移動/)).toBeNull()
    expect(screen.queryByText(/退出ボタン/)).toBeNull()
  })

  it('shows drag/pinch legend on mobile without stale D-pad/button text', () => {
    const padRef = makePad()
    render(
      <SfcFinal25DIndoorMap map={map} padRef={padRef} isMobile compactControls={false} />,
    )
    expect(screen.getByText('ドラッグ/ピンチで地図操作')).toBeInTheDocument()
    expect(screen.queryByText(/D-padで移動/)).toBeNull()
    expect(screen.queryByText(/退出ボタン/)).toBeNull()
  })

  it('shows compact layout without buttons', () => {
    const padRef = makePad()
    const { container } = render(
      <SfcFinal25DIndoorMap map={map} padRef={padRef} isMobile compactControls />,
    )
    expect(screen.getByTestId('sfc-final25d-indoor-map')).toBeInTheDocument()
    expect(container.querySelectorAll('button')).toHaveLength(0)
    expect(screen.queryByTestId('sfc-final25d-indoor-note')).toBeNull()
    expect(screen.getByTestId('sfc-final25d-indoor-status-badge')).toHaveTextContent('公式フロア図由来・現地未確認')
  })

  it('moves the indoor player with WASD keyboard input via the animation loop', () => {
    const callbacks: FrameRequestCallback[] = []
    const originalRaf = window.requestAnimationFrame
    const originalCancel = window.cancelAnimationFrame
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      callbacks.push(cb)
      return callbacks.length
    }) as unknown as typeof window.requestAnimationFrame
    window.cancelAnimationFrame = vi.fn()
    try {
      const padRef = makePad()
      render(<SfcFinal25DIndoorMap map={map} padRef={padRef} isMobile={false} compactControls={false} />)
      const initial = screen.getByTestId('sfc-final25d-indoor-player')
      const initialY = Number(initial.getAttribute('data-y'))
      const fireFrame = (now: number): void => {
        const cb = callbacks.shift()
        if (cb) {
          act(() => {
            cb(now)
          })
        }
      }
      fireFrame(0)
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }))
      })
      fireFrame(16)
      fireFrame(32)
      fireFrame(48)
      const moved = screen.getByTestId('sfc-final25d-indoor-player')
      expect(Number(moved.getAttribute('data-y'))).toBeLessThan(initialY)
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true }))
      })
      fireFrame(64)
      fireFrame(80)
    } finally {
      window.requestAnimationFrame = originalRaf
      window.cancelAnimationFrame = originalCancel
    }
  })
})
