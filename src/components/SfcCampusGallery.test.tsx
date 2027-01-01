import { createEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { SfcCampusGallery } from './SfcCampusGallery'
import {
  SFC_CAMPUS_GALLERY,
  SFC_CAMPUS_GALLERY_INTERVAL_MS,
  SFC_CAMPUS_GALLERY_TRANSITION_MS,
  type SfcCampusPhoto,
} from '../lib/sfcCampusGallery'

const TEST_PHOTOS: readonly SfcCampusPhoto[] = Array.from({ length: 4 }, (_, i) => ({
  id: `test-photo-${i + 1}`,
  src: `./images/test-photo-${i + 1}-large.webp`,
  srcSet: `./images/test-photo-${i + 1}-640.webp 640w, ./images/test-photo-${i + 1}-large.webp 1280w`,
  width: 1280,
  height: 720,
  title: `テスト写真${i + 1}`,
  alt: `テスト写真${i + 1}の説明`,
}))

type MatchMediaController = {
  mql: MediaQueryList
  listeners: Array<(event: MediaQueryListEvent) => void>
  setMatches: (matches: boolean) => void
  restore: () => void
}

function installMatchMedia(initialMatches: boolean): MatchMediaController {
  const listeners: Array<(event: MediaQueryListEvent) => void> = []
  let matches = initialMatches
  const mql = {
    get matches() {
      return matches
    },
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.push(listener as unknown as (event: MediaQueryListEvent) => void)
      }
    }),
    removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'change' && typeof listener === 'function') {
        const idx = listeners.indexOf(listener as unknown as (event: MediaQueryListEvent) => void)
        if (idx >= 0) listeners.splice(idx, 1)
      }
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList
  const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia')
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn(() => mql),
  })
  return {
    mql,
    listeners,
    setMatches(next: boolean) {
      matches = next
    },
    restore() {
      if (descriptor) Object.defineProperty(window, 'matchMedia', descriptor)
      else delete (window as unknown as { matchMedia?: unknown }).matchMedia
    },
  }
}

function currentPhotoId(): string | null {
  return screen.getByTestId('sfc-campus-gallery-slide').getAttribute('data-photo-id')
}

beforeEach(() => {
  // 既存テストが固定順序を前提にできるよう、既定では恒等シャッフルになる乱数を返す。
  vi.spyOn(Math, 'random').mockReturnValue(0.999999999)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('SfcCampusGallery', () => {
  it('renders only the photo stage with accessibility attributes and no old controls', () => {
    render(<SfcCampusGallery intervalMs={60000} />)

    const root = screen.getByTestId('sfc-campus-gallery')
    expect(root).toHaveAttribute('role', 'region')
    expect(root).toHaveAttribute('aria-roledescription', 'carousel')
    expect(root).toHaveAttribute('aria-label', 'SFCキャンパス写真ギャラリー')
    expect(root).toHaveAttribute('tabindex', '0')

    const first = SFC_CAMPUS_GALLERY[0]
    const slide = screen.getByTestId('sfc-campus-gallery-slide')
    expect(slide).toHaveAttribute('data-photo-id', first.id)
    const img = within(slide).getByTestId('sfc-campus-gallery-image')
    expect(img).toHaveAttribute('src', first.src)
    expect(img).toHaveAttribute('srcset', first.srcSet)
    expect(img).toHaveAttribute('sizes', '100vw')
    expect(img).toHaveAttribute('width', String(first.width))
    expect(img).toHaveAttribute('height', String(first.height))
    expect(img).toHaveAttribute('alt', first.alt)
    expect(img).toHaveAttribute('loading', 'eager')
    expect(img).toHaveAttribute('decoding', 'async')
    expect(img).toHaveAttribute('fetchpriority', 'high')
    expect(img).toHaveAttribute('draggable', 'false')
    expect(screen.queryByTestId('sfc-campus-gallery-previous-slide')).toBeNull()

    // Photo-only: no buttons, counter, title overlay, dots, or scrim.
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    for (const testId of [
      'sfc-campus-gallery-prev',
      'sfc-campus-gallery-next',
      'sfc-campus-gallery-toggle',
      'sfc-campus-gallery-counter',
      'sfc-campus-gallery-title',
      'sfc-campus-gallery-dot-0',
      'sfc-campus-gallery-dot-11',
    ]) {
      expect(screen.queryByTestId(testId), testId).toBeNull()
    }
    expect(root.textContent).toBe('')
    expect(root.querySelector('.sfc-campus-gallery__scrim')).toBeNull()
    expect(root.querySelector('.sfc-campus-gallery__arrow')).toBeNull()
    expect(root.querySelector('.sfc-campus-gallery__toggle')).toBeNull()
    expect(root.querySelector('.sfc-campus-gallery__bottom')).toBeNull()
    expect(root.querySelector('.sfc-campus-gallery__dots')).toBeNull()
  })

  it('auto-advances after the default 6000ms, wraps 12 to 1, and shows photos in data order', () => {
    vi.useFakeTimers()
    expect(SFC_CAMPUS_GALLERY_INTERVAL_MS).toBe(6000)

    render(<SfcCampusGallery />)
    expect(currentPhotoId()).toBe(SFC_CAMPUS_GALLERY[0].id)

    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(currentPhotoId()).toBe(SFC_CAMPUS_GALLERY[0].id)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(currentPhotoId()).toBe(SFC_CAMPUS_GALLERY[1].id)

    for (let expected = 2; expected < 12; expected += 1) {
      act(() => {
        vi.advanceTimersByTime(6000)
      })
      expect(currentPhotoId()).toBe(SFC_CAMPUS_GALLERY[expected].id)
    }
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(currentPhotoId()).toBe(SFC_CAMPUS_GALLERY[0].id)
  })

  it('shows all 12 photos in exact data order with matching image attributes and wraps with the keyboard', () => {
    render(<SfcCampusGallery intervalMs={60000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    for (let i = 0; i < SFC_CAMPUS_GALLERY.length; i += 1) {
      const photo = SFC_CAMPUS_GALLERY[i]
      const slide = screen.getByTestId('sfc-campus-gallery-slide')
      expect(slide).toHaveAttribute('data-photo-id', photo.id)
      const img = within(slide).getByTestId('sfc-campus-gallery-image')
      expect(img).toHaveAttribute('src', photo.src)
      expect(img).toHaveAttribute('srcset', photo.srcSet)
      expect(img).toHaveAttribute('alt', photo.alt)
      expect(img).toHaveAttribute('width', String(photo.width))
      expect(img).toHaveAttribute('height', String(photo.height))
      if (i === 0) expect(img).toHaveAttribute('fetchpriority', 'high')
      else expect(img).not.toHaveAttribute('fetchpriority')
      fireEvent.keyDown(root, { key: 'ArrowRight' })
    }
    expect(currentPhotoId()).toBe(SFC_CAMPUS_GALLERY[0].id)
  })

  it('resets the auto-advance timer after manual navigation', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(currentPhotoId()).toBe('test-photo-2')

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    fireEvent.keyDown(root, { key: 'ArrowRight' })
    expect(currentPhotoId()).toBe('test-photo-3')
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(currentPhotoId()).toBe('test-photo-3')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(currentPhotoId()).toBe('test-photo-4')
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(currentPhotoId()).toBe('test-photo-1')
  })

  it('handles ArrowLeft/ArrowRight/Home/End keys and ignores keys from inputs', () => {
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    fireEvent.keyDown(root, { key: 'ArrowLeft' })
    expect(currentPhotoId()).toBe('test-photo-4')

    const rightEvent = createEvent.keyDown(root, { key: 'ArrowRight' })
    fireEvent(root, rightEvent)
    expect(rightEvent.defaultPrevented).toBe(true)
    expect(currentPhotoId()).toBe('test-photo-1')

    fireEvent.keyDown(root, { key: 'ArrowRight' })
    expect(currentPhotoId()).toBe('test-photo-2')

    const homeEvent = createEvent.keyDown(root, { key: 'Home' })
    fireEvent(root, homeEvent)
    expect(homeEvent.defaultPrevented).toBe(true)
    expect(currentPhotoId()).toBe('test-photo-1')

    fireEvent.keyDown(root, { key: 'ArrowLeft' })
    expect(currentPhotoId()).toBe('test-photo-4')

    const endEvent = createEvent.keyDown(root, { key: 'End' })
    fireEvent(root, endEvent)
    expect(endEvent.defaultPrevented).toBe(true)
    expect(currentPhotoId()).toBe('test-photo-4')

    const input = document.createElement('input')
    root.appendChild(input)
    fireEvent.keyDown(input, { key: 'Home' })
    expect(currentPhotoId()).toBe('test-photo-4')
    input.remove()
  })

  it('stays paused while hovered, focused or touched, and resumes after release', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    fireEvent.mouseEnter(root)
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(currentPhotoId()).toBe('test-photo-1')
    fireEvent.mouseLeave(root)
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-2')

    fireEvent.focus(root)
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(currentPhotoId()).toBe('test-photo-2')
    // Focus moving to an element inside the gallery keeps autoplay paused.
    const inner = document.createElement('button')
    root.appendChild(inner)
    fireEvent.blur(root, { relatedTarget: inner })
    fireEvent.focus(inner)
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(currentPhotoId()).toBe('test-photo-2')
    fireEvent.blur(inner, { relatedTarget: null })
    inner.remove()
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-3')

    fireEvent.touchStart(root, { touches: [{ clientX: 100, clientY: 100 }] })
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(currentPhotoId()).toBe('test-photo-3')
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-4')
  })

  it('keeps autoplay running after pointer focus and resumes after hover ends', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={6000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    // Pointer interaction focuses the root without pausing autoplay.
    fireEvent.pointerDown(root)
    fireEvent.focus(root)
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(currentPhotoId()).toBe('test-photo-1')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(currentPhotoId()).toBe('test-photo-2')

    // While the pointer hovers the gallery it stays paused...
    fireEvent.mouseEnter(root)
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(currentPhotoId()).toBe('test-photo-2')

    // ...and resumes after mouseleave even though the root still has pointer focus.
    fireEvent.mouseLeave(root)
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(currentPhotoId()).toBe('test-photo-2')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(currentPhotoId()).toBe('test-photo-3')
  })

  it('ignores emulated mouseenter and focus after touch so touch input does not stick autoplay paused', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={6000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    // Swipe left: advances to photo 2 and ends the touch.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(currentPhotoId()).toBe('test-photo-2')

    // Mobile browsers fire compatibility mouseenter/focus immediately after touch.
    fireEvent.mouseEnter(root)
    fireEvent.focus(root)
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(currentPhotoId()).toBe('test-photo-2')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(currentPhotoId()).toBe('test-photo-3')
  })

  it('handles left/right swipes and ignores vertical, diagonal, short swipes and touch cancel', () => {
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 100, clientY: 104 }] })
    expect(currentPhotoId()).toBe('test-photo-2')

    fireEvent.touchStart(root, { touches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 200, clientY: 95 }] })
    expect(currentPhotoId()).toBe('test-photo-1')

    // Vertical swipe does not move.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 200 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 200, clientY: 100 }] })
    expect(currentPhotoId()).toBe('test-photo-1')

    // Diagonal swipe where vertical movement dominates does not move.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 200 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 145, clientY: 100 }] })
    expect(currentPhotoId()).toBe('test-photo-1')

    // Horizontal swipe shorter than 40px does not move.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 161, clientY: 100 }] })
    expect(currentPhotoId()).toBe('test-photo-1')

    // Touch cancel does not move.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchCancel(root, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(currentPhotoId()).toBe('test-photo-1')

    // Keyboard navigation still works after touch.
    fireEvent.keyDown(root, { key: 'ArrowRight' })
    expect(currentPhotoId()).toBe('test-photo-2')
  })

  it('keeps auto-advancing without crossfade under prefers-reduced-motion (no paused state)', () => {
    vi.useFakeTimers()
    const media = installMatchMedia(true)
    try {
      render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
      expect(screen.queryAllByRole('button')).toHaveLength(0)
      expect(screen.getByTestId('sfc-campus-gallery-slide').className).not.toContain('fade')

      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(currentPhotoId()).toBe('test-photo-2')
      expect(screen.getByTestId('sfc-campus-gallery-slide').className).not.toContain('fade')
      expect(screen.queryByTestId('sfc-campus-gallery-previous-slide')).toBeNull()

      // Manual navigation works immediately and does not render a previous layer.
      const root = screen.getByTestId('sfc-campus-gallery')
      fireEvent.keyDown(root, { key: 'ArrowRight' })
      expect(currentPhotoId()).toBe('test-photo-3')
      expect(screen.getByTestId('sfc-campus-gallery-slide').className).not.toContain('fade')
      expect(screen.queryByTestId('sfc-campus-gallery-previous-slide')).toBeNull()

      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(currentPhotoId()).toBe('test-photo-4')
    } finally {
      media.restore()
    }
  })

  it('switches to instant no-fade switching when matchMedia changes to prefers-reduced-motion: reduce', () => {
    vi.useFakeTimers()
    const media = installMatchMedia(false)
    try {
      render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
      expect(media.listeners.length).toBeGreaterThan(0)

      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(currentPhotoId()).toBe('test-photo-2')
      expect(screen.getByTestId('sfc-campus-gallery-slide').className).toContain('fade')
      expect(screen.getByTestId('sfc-campus-gallery-previous-slide')).toBeInTheDocument()

      act(() => {
        media.setMatches(true)
        for (const listener of media.listeners) {
          listener({ matches: true } as MediaQueryListEvent)
        }
      })
      expect(screen.queryByTestId('sfc-campus-gallery-previous-slide')).toBeNull()
      expect(screen.getByTestId('sfc-campus-gallery-slide').className).not.toContain('fade')

      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(currentPhotoId()).toBe('test-photo-3')
      expect(screen.getByTestId('sfc-campus-gallery-slide').className).not.toContain('fade')
      expect(screen.queryByTestId('sfc-campus-gallery-previous-slide')).toBeNull()
    } finally {
      media.restore()
    }
  })

  it('pauses while the document is hidden and resumes when visible again', () => {
    vi.useFakeTimers()
    let hidden = false
    const descriptor = Object.getOwnPropertyDescriptor(document, 'hidden')
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => hidden,
    })
    try {
      render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
      hidden = true
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      act(() => {
        vi.advanceTimersByTime(9000)
      })
      expect(currentPhotoId()).toBe('test-photo-1')

      hidden = false
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(currentPhotoId()).toBe('test-photo-2')
    } finally {
      if (descriptor) Object.defineProperty(document, 'hidden', descriptor)
      else delete (document as unknown as { hidden?: unknown }).hidden
    }
  })

  it('shows an error fallback when the image fails, while autoplay keeps working', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
    const img = screen.getByTestId('sfc-campus-gallery-image')
    fireEvent.error(img)

    expect(screen.getByText('写真を読み込めませんでした')).toBeInTheDocument()
    expect(screen.queryByTestId('sfc-campus-gallery-image')).toBeNull()
    expect(screen.getByTestId('sfc-campus-gallery-slide')).toHaveAttribute('data-photo-id', 'test-photo-1')

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-2')
    expect(screen.queryByText('写真を読み込めませんでした')).toBeNull()
    expect(screen.getByTestId('sfc-campus-gallery-image')).toHaveAttribute(
      'src',
      TEST_PHOTOS[1].src,
    )

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-3')
  })

  it('shuffles photos once per mount and uses the shuffled order for navigation and wrap-around', () => {
    // random=0 の Fisher–Yates: [p1,p2,p3,p4] -> [p2,p3,p4,p1]
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { rerender } = render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    const root = screen.getByTestId('sfc-campus-gallery')
    const expectedOrder = ['test-photo-2', 'test-photo-3', 'test-photo-4', 'test-photo-1']

    expect(currentPhotoId()).toBe(expectedOrder[0])
    // 再レンダーしてもマウント時の順序を維持する。
    rerender(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    expect(currentPhotoId()).toBe(expectedOrder[0])

    for (let i = 1; i < expectedOrder.length; i += 1) {
      fireEvent.keyDown(root, { key: 'ArrowRight' })
      expect(currentPhotoId()).toBe(expectedOrder[i])
    }
    // 末尾から先頭へラップする。
    fireEvent.keyDown(root, { key: 'ArrowRight' })
    expect(currentPhotoId()).toBe(expectedOrder[0])
    // 逆方向も先頭から末尾へラップする。
    fireEvent.keyDown(root, { key: 'ArrowLeft' })
    expect(currentPhotoId()).toBe(expectedOrder[3])
    // スワイプもシャッフル順で進む。
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(currentPhotoId()).toBe(expectedOrder[0])
  })

  it('preloads the next photo in shuffled order and autoplays through the shuffled sequence', () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const created: Array<{ src: string; srcset: string; sizes: string }> = []
    class MockImage {
      src = ''
      srcset = ''
      sizes = ''
      constructor() {
        created.push(this)
      }
    }
    vi.stubGlobal('Image', MockImage)

    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
    expect(currentPhotoId()).toBe('test-photo-2')
    expect(created[created.length - 1]).toMatchObject({
      src: TEST_PHOTOS[2].src,
      srcset: TEST_PHOTOS[2].srcSet,
      sizes: '100vw',
    })

    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-3')
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-4')
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-1')
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(currentPhotoId()).toBe('test-photo-2')
  })

  it('shows the empty fallback when there are no photos', () => {
    render(<SfcCampusGallery photos={[]} intervalMs={60000} />)
    expect(screen.getByText('写真がありません')).toBeInTheDocument()
    expect(screen.queryByTestId('sfc-campus-gallery-image')).toBeNull()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('crossfades the new layer and clears the previous layer after the transition', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    const root = screen.getByTestId('sfc-campus-gallery')
    fireEvent.keyDown(root, { key: 'ArrowRight' })

    const slide = screen.getByTestId('sfc-campus-gallery-slide')
    expect(slide.className).toContain('fade')
    const previous = screen.getByTestId('sfc-campus-gallery-previous-slide')
    expect(previous).toHaveAttribute('aria-hidden', 'true')
    expect(previous).toHaveAttribute('data-photo-id', 'test-photo-1')
    const previousImg = previous.querySelector('img')
    expect(previousImg).not.toBeNull()
    expect(previousImg).toHaveAttribute('alt', '')
    expect(previousImg).not.toHaveAttribute('data-testid')

    act(() => {
      vi.advanceTimersByTime(SFC_CAMPUS_GALLERY_TRANSITION_MS + 49)
    })
    expect(screen.getByTestId('sfc-campus-gallery-previous-slide')).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.queryByTestId('sfc-campus-gallery-previous-slide')).toBeNull()
  })

  it('preloads the next photo and updates the preload target after advancing', () => {
    const created: Array<{ src: string; srcset: string; sizes: string }> = []
    class MockImage {
      src = ''
      srcset = ''
      sizes = ''
      constructor() {
        created.push(this)
      }
    }
    vi.stubGlobal('Image', MockImage)

    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    expect(created[created.length - 1]).toMatchObject({
      src: TEST_PHOTOS[1].src,
      srcset: TEST_PHOTOS[1].srcSet,
      sizes: '100vw',
    })

    fireEvent.keyDown(screen.getByTestId('sfc-campus-gallery'), { key: 'ArrowRight' })
    expect(created[created.length - 1]).toMatchObject({
      src: TEST_PHOTOS[2].src,
      srcset: TEST_PHOTOS[2].srcSet,
      sizes: '100vw',
    })
  })

  it('does not throw when window.matchMedia is missing and keeps auto-advancing', () => {
    vi.useFakeTimers()
    const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: undefined,
    })
    try {
      render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
      expect(screen.getByTestId('sfc-campus-gallery')).toBeInTheDocument()
      expect(screen.queryByTestId('sfc-campus-gallery-toggle')).toBeNull()
      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(currentPhotoId()).toBe('test-photo-2')
    } finally {
      if (descriptor) Object.defineProperty(window, 'matchMedia', descriptor)
      else delete (window as unknown as { matchMedia?: unknown }).matchMedia
    }
  })
})
