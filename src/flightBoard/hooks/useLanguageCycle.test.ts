import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LANGUAGE_STAGE_DURATION_MS,
  languageForCycleStep,
  useLanguageCycle,
} from './useLanguageCycle'

let mockVisibility: DocumentVisibilityState = 'visible'

function setDocumentVisibility(next: DocumentVisibilityState): void {
  mockVisibility = next
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('languageForCycleStep', () => {
  it('maps even steps to en and odd steps to ja', () => {
    expect(languageForCycleStep(0)).toBe('en')
    expect(languageForCycleStep(1)).toBe('ja')
    expect(languageForCycleStep(2)).toBe('en')
    expect(languageForCycleStep(3)).toBe('ja')
    expect(languageForCycleStep(4)).toBe('en')
  })

  it('uses a single 6000ms stage duration constant', () => {
    expect(LANGUAGE_STAGE_DURATION_MS).toBe(6000)
  })
})

describe('useLanguageCycle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockVisibility = 'visible'
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => mockVisibility,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('starts in English with step 0', () => {
    const { result } = renderHook(() => useLanguageCycle())
    expect(result.current).toEqual({ language: 'en', step: 0 })
    expect(vi.getTimerCount()).toBe(1)
  })

  it('toggles EN -> JA -> EN -> JA every 6 seconds and repeats', () => {
    const { result } = renderHook(() => useLanguageCycle())

    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(result.current).toEqual({ language: 'en', step: 0 })

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toEqual({ language: 'ja', step: 1 })

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(result.current).toEqual({ language: 'en', step: 2 })

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(result.current).toEqual({ language: 'ja', step: 3 })

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(result.current).toEqual({ language: 'en', step: 4 })
  })

  it('does not duplicate intervals or reset language on re-renders', () => {
    const { result, rerender } = renderHook(
      ({ external }: { external: number }) => {
        const cycle = useLanguageCycle()
        return { cycle, external }
      },
      { initialProps: { external: 0 } },
    )

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    rerender({ external: 1 })
    expect(result.current.cycle).toEqual({ language: 'en', step: 0 })
    expect(vi.getTimerCount()).toBe(1)

    // The original interval keeps its phase: 3s later (t=6s) it toggles once.
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(result.current.cycle).toEqual({ language: 'ja', step: 1 })
    expect(vi.getTimerCount()).toBe(1)

    rerender({ external: 2 })
    expect(result.current.cycle).toEqual({ language: 'ja', step: 1 })
    expect(vi.getTimerCount()).toBe(1)

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(result.current.cycle).toEqual({ language: 'en', step: 2 })
    expect(vi.getTimerCount()).toBe(1)
  })

  it('pauses while the document is hidden and resumes when visible', () => {
    const { result } = renderHook(() => useLanguageCycle())

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(result.current.language).toBe('ja')

    act(() => {
      setDocumentVisibility('hidden')
    })
    expect(vi.getTimerCount()).toBe(0)

    act(() => {
      vi.advanceTimersByTime(18000)
    })
    expect(result.current).toEqual({ language: 'ja', step: 1 })

    act(() => {
      setDocumentVisibility('visible')
    })
    expect(vi.getTimerCount()).toBe(1)

    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(result.current).toEqual({ language: 'ja', step: 1 })

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current).toEqual({ language: 'en', step: 2 })
  })

  it('does not start ticking when mounted while hidden', () => {
    mockVisibility = 'hidden'
    const { result } = renderHook(() => useLanguageCycle())
    expect(vi.getTimerCount()).toBe(0)

    act(() => {
      vi.advanceTimersByTime(12000)
    })
    expect(result.current).toEqual({ language: 'en', step: 0 })

    act(() => {
      setDocumentVisibility('visible')
    })
    expect(vi.getTimerCount()).toBe(1)

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(result.current).toEqual({ language: 'ja', step: 1 })
  })

  it('respects an injected isVisible callback', () => {
    let visible = false
    const isVisible = () => visible
    const { result, rerender } = renderHook(() =>
      useLanguageCycle({ isVisible }),
    )
    expect(vi.getTimerCount()).toBe(0)

    visible = true
    rerender()
    expect(vi.getTimerCount()).toBe(1)
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(result.current).toEqual({ language: 'ja', step: 1 })

    visible = false
    rerender()
    expect(vi.getTimerCount()).toBe(0)
    act(() => {
      vi.advanceTimersByTime(12000)
    })
    expect(result.current).toEqual({ language: 'ja', step: 1 })

    visible = true
    rerender()
    expect(vi.getTimerCount()).toBe(1)
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(result.current).toEqual({ language: 'en', step: 2 })
  })

  it('clears its interval on unmount without errors', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { unmount } = renderHook(() => useLanguageCycle())
    expect(vi.getTimerCount()).toBe(1)

    unmount()
    expect(vi.getTimerCount()).toBe(0)

    act(() => {
      vi.advanceTimersByTime(20000)
    })
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('supports a custom duration', () => {
    const { result } = renderHook(() =>
      useLanguageCycle({ durationMs: 1000 }),
    )
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current).toEqual({ language: 'ja', step: 1 })
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(result.current).toEqual({ language: 'en', step: 2 })
  })

  it('falls back to the default duration for invalid values', () => {
    const { result } = renderHook(() =>
      useLanguageCycle({ durationMs: 0 }),
    )
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(result.current.language).toBe('en')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(result.current.language).toBe('ja')
  })

  it('never performs network requests', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { result } = renderHook(() => useLanguageCycle())
    act(() => {
      vi.advanceTimersByTime(18000)
    })
    expect(result.current.language).toBe('ja')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
