import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOCK_INTERVAL_MS, useClock } from './useClock'

describe('useClock', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T00:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('returns the current Date and updates every second', () => {
    const { result } = renderHook(() => useClock())
    expect(CLOCK_INTERVAL_MS).toBe(1000)
    expect(result.current.toISOString()).toBe('2027-01-01T00:00:00.000Z')

    act(() => {
      vi.advanceTimersByTime(999)
    })
    expect(result.current.toISOString()).toBe('2027-01-01T00:00:00.000Z')

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current.toISOString()).toBe('2027-01-01T00:00:01.000Z')

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(result.current.toISOString()).toBe('2027-01-01T00:00:04.000Z')
  })

  it('clears its interval on unmount', () => {
    const { unmount } = renderHook(() => useClock())
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not perform any data fetching on ticks', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { result } = renderHook(() => useClock())

    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(result.current.toISOString()).toBe('2027-01-01T00:00:10.000Z')
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('supports a custom interval', () => {
    vi.setSystemTime(new Date('2027-01-01T00:00:00.000Z'))
    const { result } = renderHook(() => useClock(5000))
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(result.current.toISOString()).toBe('2027-01-01T00:00:05.000Z')
  })
})
