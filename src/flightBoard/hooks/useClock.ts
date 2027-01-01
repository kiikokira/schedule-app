import { useEffect, useState } from 'react'

export const CLOCK_INTERVAL_MS = 1000

/**
 * Returns the current Date and re-renders once per second.
 * Purely presentational: no data fetching and no dependency on flight state.
 * The interval is always cleared on unmount.
 */
export function useClock(intervalMs: number = CLOCK_INTERVAL_MS): Date {
  const [now, setNow] = useState<Date>(() => new Date())

  useEffect(() => {
    const id = setInterval(() => {
      setNow(new Date())
    }, intervalMs)
    return () => {
      clearInterval(id)
    }
  }, [intervalMs])

  return now
}
