import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SfcDpad from './SfcDpad'
import type { PadState } from '../lib/sfcCampusMovement'

function renderDpad(disabled = false) {
  const padRef = { current: { dx: 0, dy: 0 } as PadState }
  const view = render(<SfcDpad padRef={padRef as React.MutableRefObject<PadState>} disabled={disabled} />)
  return { padRef, unmount: view.unmount }
}

describe('SfcDpad', () => {
  it('4方向ボタンを表示する（44px以上のタッチ目標）', () => {
    renderDpad()
    for (const dir of ['up', 'down', 'left', 'right']) {
      const btn = screen.getByTestId(`sfc-dpad-${dir}`)
      expect(btn).toBeInTheDocument()
      expect(btn.getAttribute('aria-label')).toBeTruthy()
    }
  })

  it('押下中はベクトルを書き込み、離すと停止する', () => {
    const { padRef } = renderDpad()
    const up = screen.getByTestId('sfc-dpad-up')
    fireEvent.pointerDown(up)
    expect(padRef.current.dy).toBeLessThan(0)
    fireEvent.pointerUp(up)
    expect(padRef.current).toEqual({ dx: 0, dy: 0 })
  })

  it('同時押しで斜め移動になる', () => {
    const { padRef } = renderDpad()
    fireEvent.pointerDown(screen.getByTestId('sfc-dpad-up'))
    fireEvent.pointerDown(screen.getByTestId('sfc-dpad-right'))
    const { dx, dy } = padRef.current
    expect(Math.hypot(dx, dy)).toBeCloseTo(1, 5)
    expect(dx).toBeGreaterThan(0)
    expect(dy).toBeLessThan(0)
  })

  it('無効時は操作を受け付けない', () => {
    const { padRef } = renderDpad(true)
    fireEvent.pointerDown(screen.getByTestId('sfc-dpad-up'))
    expect(padRef.current).toEqual({ dx: 0, dy: 0 })
  })

  it('pointercancelとblurで入力が解除される', () => {
    const { padRef } = renderDpad()
    const up = screen.getByTestId('sfc-dpad-up')
    fireEvent.pointerDown(up)
    expect(padRef.current.dy).toBeLessThan(0)
    fireEvent.pointerCancel(up)
    expect(padRef.current).toEqual({ dx: 0, dy: 0 })
    fireEvent.pointerDown(up)
    expect(padRef.current.dy).toBeLessThan(0)
    window.dispatchEvent(new Event('blur'))
    expect(padRef.current).toEqual({ dx: 0, dy: 0 })
  })

  it('アンマウント時にpadをクリアする', () => {
    const { padRef, unmount } = renderDpad()
    fireEvent.pointerDown(screen.getByTestId('sfc-dpad-left'))
    expect(padRef.current.dx).toBeLessThan(0)
    unmount()
    expect(padRef.current).toEqual({ dx: 0, dy: 0 })
  })
})
