import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SFC_MOBILE_ONLY_25D_MAX_WIDTH,
  isBlockedMobileSfcMap,
  isSfcMobileOnly25D,
} from './sfcMobileMapPolicy'

const originalWidth = window.innerWidth

function setWidth(value: number): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value })
}

describe('SFC smartphone-only 2.5D policy', () => {
  afterEach(() => {
    setWidth(originalWidth)
    vi.unstubAllGlobals()
  })

  it('keeps all map routes available on desktop width', () => {
    setWidth(1440)
    expect(isSfcMobileOnly25D()).toBe(false)
    expect(isBlockedMobileSfcMap('aerial')).toBe(false)
    expect(isBlockedMobileSfcMap('firstperson')).toBe(false)
    expect(isBlockedMobileSfcMap('tiled')).toBe(false)
    expect(isBlockedMobileSfcMap('pdf')).toBe(false)
    expect(isBlockedMobileSfcMap('legacy')).toBe(false)
  })

  it('treats narrow smartphone widths as 2.5D-only and blocks every other sfcmap route', () => {
    setWidth(SFC_MOBILE_ONLY_25D_MAX_WIDTH - 1)
    expect(isSfcMobileOnly25D()).toBe(true)
    for (const route of ['aerial', 'firstperson', 'tiled', 'pdf', 'legacy']) {
      expect(isBlockedMobileSfcMap(route), route).toBe(true)
    }
    expect(isBlockedMobileSfcMap(null)).toBe(false)
    expect(isBlockedMobileSfcMap('final25d')).toBe(false)
  })

  it('detects coarse-pointer devices even when the viewport is wide', () => {
    setWidth(1200)
    const originalMatchMedia = window.matchMedia
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn((query: string) => ({
        matches: query === '(pointer: coarse)',
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
    try {
      expect(isSfcMobileOnly25D()).toBe(true)
      expect(isBlockedMobileSfcMap('firstperson')).toBe(true)
    } finally {
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value: originalMatchMedia,
      })
    }
  })
})
