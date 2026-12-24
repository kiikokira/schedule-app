import { describe, it, expect } from 'vitest'
import { act, render, screen, fireEvent } from '@testing-library/react'
import SfcDpad from './SfcDpad'
import type { PadState } from '../lib/sfcCampusMovement'

function renderDpad(
  disabled = false,
  onChange?: (dx: number, dy: number) => void,
  compact = false,
) {
  const padRef = { current: { dx: 0, dy: 0 } as PadState }
  const view = render(
    <SfcDpad
      padRef={padRef as React.MutableRefObject<PadState>}
      disabled={disabled}
      onChange={onChange}
      compact={compact}
    />,
  )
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

  it('onChangeへ押下中の方向と停止(0,0)を通知する', () => {
    const calls: Array<[number, number]> = []
    renderDpad(false, (dx, dy) => calls.push([dx, dy]))
    const right = screen.getByTestId('sfc-dpad-right')
    fireEvent.pointerDown(right)
    expect(calls.at(-1)?.[0]).toBeGreaterThan(0)
    expect(calls.at(-1)?.[1]).toBe(0)
    fireEvent.pointerUp(right)
    expect(calls.at(-1)).toEqual([0, 0])

    const up = screen.getByTestId('sfc-dpad-up')
    fireEvent.pointerDown(up)
    expect(calls.at(-1)?.[1]).toBeLessThan(0)
    fireEvent.pointerCancel(up)
    expect(calls.at(-1)).toEqual([0, 0])

    fireEvent.pointerDown(up)
    expect(calls.at(-1)?.[1]).toBeLessThan(0)
    fireEvent.lostPointerCapture(up)
    expect(calls.at(-1)).toEqual([0, 0])

    fireEvent.pointerDown(up)
    expect(calls.at(-1)?.[1]).toBeLessThan(0)
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    expect(calls.at(-1)).toEqual([0, 0])
  })

  it('ルート要素がラベル障害物としてマークされる', () => {
    renderDpad()
    expect(screen.getByTestId('sfc-dpad')).toHaveAttribute('data-label-obstacle', 'true')
  })

  it('通常時は56px・左12px・data-compact=false、compact時は44px・左8px・data-compact=true', () => {
    const normal = renderDpad()
    const normalRoot = screen.getByTestId('sfc-dpad')
    expect(normalRoot).toHaveAttribute('data-compact', 'false')
    expect(normalRoot.style.left).toBe('12px')
    const normalBtn = screen.getByTestId('sfc-dpad-up')
    expect(normalBtn.style.width).toBe('56px')
    expect(normalBtn.style.height).toBe('56px')
    expect(normalBtn.style.minWidth).toBe('56px')
    expect(normalBtn.style.minHeight).toBe('56px')
    normal.unmount()

    const { padRef } = renderDpad(false, undefined, true)
    const compactRoot = screen.getByTestId('sfc-dpad')
    expect(compactRoot).toHaveAttribute('data-compact', 'true')
    expect(compactRoot.style.left).toBe('8px')
    expect(compactRoot.style.bottom).toContain('64px')
    expect(compactRoot.style.bottom).toContain('+ 56px')
    for (const dir of ['up', 'down', 'left', 'right']) {
      const btn = screen.getByTestId(`sfc-dpad-${dir}`)
      expect(btn.style.width).toBe('44px')
      expect(btn.style.height).toBe('44px')
      expect(Number.parseFloat(btn.style.minWidth)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(btn.style.minHeight)).toBeGreaterThanOrEqual(44)
      expect(btn.style.borderRadius).toBe('12px')
      expect(btn.style.fontSize).toBe('18px')
    }
    fireEvent.pointerDown(screen.getByTestId('sfc-dpad-right'))
    expect(padRef.current.dx).toBeGreaterThan(0)
    fireEvent.pointerUp(screen.getByTestId('sfc-dpad-right'))
    expect(padRef.current).toEqual({ dx: 0, dy: 0 })
  })
})
