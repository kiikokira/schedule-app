import { useCallback, useEffect, useRef, useState } from 'react'

/** How long each language stays on screen before toggling. */
export const LANGUAGE_STAGE_DURATION_MS = 6000

export type BoardLanguage = 'en' | 'ja'

export interface LanguageCycleState {
  language: BoardLanguage
  step: number
}

export interface UseLanguageCycleOptions {
  /** Overrides the 6000ms stage duration (mainly for tests). */
  durationMs?: number
  /** Visibility injection for tests; defaults to document.visibilityState. */
  isVisible?: () => boolean
}

/** Step 0 is English, step 1 is Japanese, then it repeats. */
export function languageForCycleStep(step: number): BoardLanguage {
  return step % 2 === 0 ? 'en' : 'ja'
}

function resolveDuration(durationMs: number | undefined): number {
  if (durationMs === undefined) return LANGUAGE_STAGE_DURATION_MS
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return LANGUAGE_STAGE_DURATION_MS
  }
  return durationMs
}

/**
 * Toggles between English and Japanese every `durationMs` (default 6s).
 * Starts in English. The single interval is paused while the page is hidden
 * (document visibility or the injected `isVisible` callback) and restarted on
 * resume. Re-renders never reset language state or create a second interval,
 * and the interval is always cleared on unmount. No data fetching happens here.
 */
export function useLanguageCycle(
  options: UseLanguageCycleOptions = {},
): LanguageCycleState {
  const [step, setStep] = useState(0)
  const durationMs = resolveDuration(options.durationMs)
  const isVisible = options.isVisible

  const isVisibleRef = useRef(isVisible)
  isVisibleRef.current = isVisible
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const currentlyVisible = useCallback((): boolean => {
    const injected = isVisibleRef.current
    if (injected) return injected()
    if (typeof document === 'undefined') return true
    return document.visibilityState !== 'hidden'
  }, [])

  const stopTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const startTimer = useCallback((): void => {
    if (timerRef.current !== null) return
    if (!currentlyVisible()) return
    timerRef.current = setInterval(() => {
      setStep((previous) => previous + 1)
    }, durationMs)
  }, [currentlyVisible, durationMs])

  const syncTimer = useCallback((): void => {
    if (currentlyVisible()) startTimer()
    else stopTimer()
  }, [currentlyVisible, startTimer, stopTimer])

  // Mount / duration change: restart the single interval and listen for
  // document visibility changes.
  useEffect(() => {
    stopTimer()
    if (currentlyVisible()) startTimer()

    const doc = typeof document !== 'undefined' ? document : null
    const handleVisibilityChange = () => {
      syncTimer()
    }
    doc?.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      doc?.removeEventListener('visibilitychange', handleVisibilityChange)
      stopTimer()
    }
  }, [durationMs, currentlyVisible, startTimer, stopTimer, syncTimer])

  // Track injected visibility callbacks across re-renders without resetting a
  // running interval (no dependency array: only stops/starts when needed).
  useEffect(() => {
    syncTimer()
  })

  return { language: languageForCycleStep(step), step }
}
