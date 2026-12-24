// Smartphone policy: only the existing Phase 3-C 2.5D campus map is exposed.
// Desktop keeps all existing SFC map modes unchanged.
import { useEffect, useState } from 'react'

export const SFC_MOBILE_ONLY_25D_MAX_WIDTH = 900

function isCoarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(pointer: coarse)').matches
  } catch {
    return false
  }
}

function isMobileUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
}

/** True when the current viewport/device is treated as a smartphone. */
export function isSfcMobileOnly25D(): boolean {
  if (typeof window === 'undefined') return false
  return window.innerWidth < SFC_MOBILE_ONLY_25D_MAX_WIDTH || isCoarsePointer() || isMobileUserAgent()
}

/** True when `?sfcmap=` requests a non-2.5D map on a smartphone. */
export function isBlockedMobileSfcMap(sfcmap: string | null | undefined): boolean {
  if (!isSfcMobileOnly25D()) return false
  return !!sfcmap && sfcmap !== 'final25d'
}

/** Reactive version for components; updates on resize/orientation/pointer changes. */
export function useSfcMobileOnly25D(): boolean {
  const [mobileOnly, setMobileOnly] = useState<boolean>(() => isSfcMobileOnly25D())

  useEffect(() => {
    if (typeof window === 'undefined') return
    const update = (): void => setMobileOnly(isSfcMobileOnly25D())
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    let mq: MediaQueryList | null = null
    const onPointerChange = (): void => update()
    if (typeof window.matchMedia === 'function') {
      try {
        mq = window.matchMedia('(pointer: coarse)')
        if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onPointerChange)
        else if (typeof mq.addListener === 'function') mq.addListener(onPointerChange)
      } catch {
        mq = null
      }
    }
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      if (mq) {
        if (typeof mq.removeEventListener === 'function') mq.removeEventListener('change', onPointerChange)
        else if (typeof mq.removeListener === 'function') mq.removeListener(onPointerChange)
      }
    }
  }, [])

  return mobileOnly
}
