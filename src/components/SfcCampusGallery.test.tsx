import { createEvent } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
  src: `/images/test-photo-${i + 1}-large.webp`,
  srcSet: `/images/test-photo-${i + 1}-640.webp 640w, /images/test-photo-${i + 1}-large.webp 1280w`,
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

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('SfcCampusGallery', () => {
  it('renders the first photo, 12 dots, controls and accessibility attributes (scenario 1)', () => {
    render(<SfcCampusGallery />)

    const root = screen.getByTestId('sfc-campus-gallery')
    expect(root).toHaveAttribute('role', 'region')
    expect(root).toHaveAttribute('aria-roledescription', 'carousel')
    expect(root).toHaveAttribute('aria-label', 'SFCキャンパス写真ギャラリー')
    expect(root).toHaveAttribute('tabindex', '0')

    const first = SFC_CAMPUS_GALLERY[0]
    expect(screen.getByTestId('sfc-campus-gallery-counter')).toHaveTextContent('01 / 12')
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent(first.title)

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

    const prev = screen.getByTestId('sfc-campus-gallery-prev')
    const next = screen.getByTestId('sfc-campus-gallery-next')
    expect(prev).toHaveAttribute('type', 'button')
    expect(next).toHaveAttribute('type', 'button')
    expect(prev).toHaveAttribute('aria-label', '前の写真')
    expect(next).toHaveAttribute('aria-label', '次の写真')

    const toggle = screen.getByTestId('sfc-campus-gallery-toggle')
    expect(toggle).toHaveAttribute('type', 'button')
    expect(toggle).toHaveAttribute('aria-label', '自動切り替えを一時停止')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')

    for (let i = 0; i < 12; i += 1) {
      const dot = screen.getByTestId(`sfc-campus-gallery-dot-${i}`)
      expect(dot).toHaveAttribute('type', 'button')
      expect(dot).toHaveAttribute('aria-label', `${i + 1}枚目: ${SFC_CAMPUS_GALLERY[i].title}を表示`)
      if (i === 0) expect(dot).toHaveAttribute('aria-current', 'true')
      else expect(dot).not.toHaveAttribute('aria-current')
    }
  })

  it('moves through all 12 photos with next/prev and wraps around (scenario 2)', () => {
    render(<SfcCampusGallery intervalMs={60000} />)
    const next = screen.getByTestId('sfc-campus-gallery-next')
    const prev = screen.getByTestId('sfc-campus-gallery-prev')

    for (let i = 0; i < 12; i += 1) {
      expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent(SFC_CAMPUS_GALLERY[i].title)
      expect(screen.getByTestId('sfc-campus-gallery-counter')).toHaveTextContent(
        `${String(i + 1).padStart(2, '0')} / 12`,
      )
      expect(screen.getByTestId('sfc-campus-gallery-slide')).toHaveAttribute(
        'data-photo-id',
        SFC_CAMPUS_GALLERY[i].id,
      )
      expect(screen.getByTestId(`sfc-campus-gallery-dot-${i}`)).toHaveAttribute('aria-current', 'true')
      fireEvent.click(next)
    }
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent(SFC_CAMPUS_GALLERY[0].title)
    expect(screen.getByTestId('sfc-campus-gallery-counter')).toHaveTextContent('01 / 12')

    fireEvent.click(prev)
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent(SFC_CAMPUS_GALLERY[11].title)
    expect(screen.getByTestId('sfc-campus-gallery-counter')).toHaveTextContent('12 / 12')
  })

  it('auto-advances after the default 6000ms, wraps 12 to 1, and resets after manual navigation (scenario 3)', () => {
    vi.useFakeTimers()
    expect(SFC_CAMPUS_GALLERY_INTERVAL_MS).toBe(6000)

    const first = render(<SfcCampusGallery photos={TEST_PHOTOS} />)
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')

    act(() => {
      vi.advanceTimersByTime(2000)
    })
    fireEvent.click(screen.getByTestId('sfc-campus-gallery-next'))
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真4')
    first.unmount()

    render(<SfcCampusGallery />)
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent(SFC_CAMPUS_GALLERY[0].title)
    for (let i = 0; i < 11; i += 1) {
      act(() => {
        vi.advanceTimersByTime(6000)
      })
    }
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent(SFC_CAMPUS_GALLERY[11].title)
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent(SFC_CAMPUS_GALLERY[0].title)
    expect(screen.getByTestId('sfc-campus-gallery-counter')).toHaveTextContent('01 / 12')
  })

  it('pauses and resumes automatic switching with the toggle button (scenario 4)', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
    const toggle = screen.getByTestId('sfc-campus-gallery-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle).toHaveAttribute('aria-label', '自動切り替えを一時停止')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(toggle).toHaveAttribute('aria-label', '自動切り替えを再生')
    act(() => {
      vi.advanceTimersByTime(10000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle).toHaveAttribute('aria-label', '自動切り替えを一時停止')
    act(() => {
      vi.advanceTimersByTime(2999)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
  })

  it('jumps with dots and handles ArrowLeft/ArrowRight/Home/End keys (scenario 5)', () => {
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    fireEvent.click(screen.getByTestId('sfc-campus-gallery-dot-2'))
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
    expect(screen.getByTestId('sfc-campus-gallery-dot-2')).toHaveAttribute('aria-current', 'true')

    fireEvent.keyDown(root, { key: 'ArrowLeft' })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')

    const rightEvent = createEvent.keyDown(root, { key: 'ArrowRight' })
    fireEvent(root, rightEvent)
    expect(rightEvent.defaultPrevented).toBe(true)
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')

    const homeEvent = createEvent.keyDown(root, { key: 'Home' })
    fireEvent(root, homeEvent)
    expect(homeEvent.defaultPrevented).toBe(true)
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    fireEvent.keyDown(root, { key: 'ArrowLeft' })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真4')

    const endEvent = createEvent.keyDown(root, { key: 'End' })
    fireEvent(root, endEvent)
    expect(endEvent.defaultPrevented).toBe(true)
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真4')

    const input = document.createElement('input')
    root.appendChild(input)
    fireEvent.keyDown(input, { key: 'Home' })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真4')
    input.remove()
  })

  it('stays paused while hovered, focused or touched, and resumes after release (scenario 6)', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    fireEvent.mouseEnter(root)
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')
    fireEvent.mouseLeave(root)
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')

    fireEvent.focus(root)
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
    // Focus moving to an internal control keeps the gallery paused.
    fireEvent.blur(root, { relatedTarget: screen.getByTestId('sfc-campus-gallery-next') })
    fireEvent.focus(screen.getByTestId('sfc-campus-gallery-next'))
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
    fireEvent.blur(screen.getByTestId('sfc-campus-gallery-next'), { relatedTarget: null })
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')

    fireEvent.touchStart(root, { touches: [{ clientX: 100, clientY: 100 }] })
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真4')
  })

  it('keeps autoplay running after pointer focus on a control and resumes after hover ends', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={6000} />)
    const root = screen.getByTestId('sfc-campus-gallery')
    const next = screen.getByTestId('sfc-campus-gallery-next')

    // Mouse click focuses the button via pointerdown/focus.
    fireEvent.pointerDown(next)
    fireEvent.focus(next)
    fireEvent.click(next)
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')

    // While the mouse is over the gallery it stays paused...
    fireEvent.mouseEnter(root)
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')

    // ...and resumes after mouseleave even though the button still has focus.
    fireEvent.mouseLeave(root)
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
  })

  it('resumes autoplay when Play is clicked with pointer focus on the toggle', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={6000} />)
    const toggle = screen.getByTestId('sfc-campus-gallery-toggle')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    act(() => {
      vi.advanceTimersByTime(9000)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    fireEvent.pointerDown(toggle)
    fireEvent.focus(toggle)
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle).toHaveAttribute('aria-label', '自動切り替えを一時停止')
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
  })

  it('ignores emulated mouseenter and focus after touch so touch input does not stick autoplay paused', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={6000} />)
    const root = screen.getByTestId('sfc-campus-gallery')
    const next = screen.getByTestId('sfc-campus-gallery-next')

    // Swipe left: advances to photo 2 and ends the touch.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')

    // Mobile browsers fire compatibility mouseenter/focus immediately after touch.
    fireEvent.mouseEnter(root)
    fireEvent.focus(next)
    act(() => {
      vi.advanceTimersByTime(5999)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
  })

  it('handles left/right swipes and ignores vertical or short swipes (scenario 7)', () => {
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    const root = screen.getByTestId('sfc-campus-gallery')

    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 100, clientY: 104 }] })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')

    fireEvent.touchStart(root, { touches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 200, clientY: 95 }] })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    // Vertical swipe does not move.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 200 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 200, clientY: 100 }] })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    // Diagonal swipe where vertical movement dominates does not move.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 200 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 145, clientY: 100 }] })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    // Horizontal swipe shorter than 40px does not move.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(root, { changedTouches: [{ clientX: 161, clientY: 100 }] })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    // Touch cancel does not move and resumes autoplay.
    fireEvent.touchStart(root, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchCancel(root, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

    // Left/right buttons still work after touch.
    fireEvent.click(screen.getByTestId('sfc-campus-gallery-next'))
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
  })

  it('starts paused under prefers-reduced-motion and can be resumed with the play button (scenario 8)', () => {
    vi.useFakeTimers()
    const media = installMatchMedia(true)
    try {
      render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
      const toggle = screen.getByTestId('sfc-campus-gallery-toggle')
      expect(toggle).toHaveAttribute('aria-pressed', 'true')
      expect(toggle).toHaveAttribute('aria-label', '自動切り替えを再生')
      expect(screen.getByTestId('sfc-campus-gallery-slide').className).not.toContain('fade')

      act(() => {
        vi.advanceTimersByTime(9000)
      })
      expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

      // Manual navigation works immediately and does not render a previous layer.
      fireEvent.click(screen.getByTestId('sfc-campus-gallery-next'))
      expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
      expect(screen.getByTestId('sfc-campus-gallery-slide').className).not.toContain('fade')
      expect(screen.queryByTestId('sfc-campus-gallery-previous-slide')).toBeNull()

      // The play button resumes automatic switching even under reduced motion.
      fireEvent.click(toggle)
      expect(toggle).toHaveAttribute('aria-pressed', 'false')
      expect(toggle).toHaveAttribute('aria-label', '自動切り替えを一時停止')
      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
    } finally {
      media.restore()
    }
  })

  it('pauses when matchMedia changes to prefers-reduced-motion: reduce', () => {
    vi.useFakeTimers()
    const media = installMatchMedia(false)
    try {
      render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={3000} />)
      expect(screen.getByTestId('sfc-campus-gallery-toggle')).toHaveAttribute('aria-pressed', 'false')
      expect(media.listeners.length).toBeGreaterThan(0)

      act(() => {
        media.setMatches(true)
        for (const listener of media.listeners) {
          listener({ matches: true } as MediaQueryListEvent)
        }
      })
      const toggle = screen.getByTestId('sfc-campus-gallery-toggle')
      expect(toggle).toHaveAttribute('aria-pressed', 'true')
      expect(toggle).toHaveAttribute('aria-label', '自動切り替えを再生')
      act(() => {
        vi.advanceTimersByTime(9000)
      })
      expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')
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
      expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真1')

      hidden = false
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      act(() => {
        vi.advanceTimersByTime(3000)
      })
      expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
    } finally {
      if (descriptor) Object.defineProperty(document, 'hidden', descriptor)
      else delete (document as unknown as { hidden?: unknown }).hidden
    }
  })

  it('shows an error fallback when the image fails, while controls and autoplay keep working (scenario 9)', () => {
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
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
    expect(screen.queryByText('写真を読み込めませんでした')).toBeNull()
    expect(screen.getByTestId('sfc-campus-gallery-image')).toHaveAttribute(
      'src',
      TEST_PHOTOS[1].src,
    )

    fireEvent.click(screen.getByTestId('sfc-campus-gallery-dot-2'))
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
    fireEvent.click(screen.getByTestId('sfc-campus-gallery-prev'))
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真2')
    fireEvent.click(screen.getByTestId('sfc-campus-gallery-next'))
    expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent('テスト写真3')
  })

  it('shows all 12 photo titles and data in order (scenario 10)', () => {
    render(<SfcCampusGallery intervalMs={60000} />)
    const next = screen.getByTestId('sfc-campus-gallery-next')

    for (let i = 0; i < SFC_CAMPUS_GALLERY.length; i += 1) {
      const photo = SFC_CAMPUS_GALLERY[i]
      expect(screen.getByTestId('sfc-campus-gallery-title')).toHaveTextContent(photo.title)
      expect(screen.getByTestId('sfc-campus-gallery-counter')).toHaveTextContent(
        `${String(i + 1).padStart(2, '0')} / 12`,
      )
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
      fireEvent.click(next)
    }
  })

  it('crossfades the new layer and clears the previous layer after the transition', () => {
    vi.useFakeTimers()
    render(<SfcCampusGallery photos={TEST_PHOTOS} intervalMs={60000} />)
    fireEvent.click(screen.getByTestId('sfc-campus-gallery-next'))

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

  it('does not throw when window.matchMedia is missing', () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: undefined,
    })
    try {
      render(<SfcCampusGallery photos={TEST_PHOTOS} />)
      expect(screen.getByTestId('sfc-campus-gallery')).toBeInTheDocument()
      expect(screen.getByTestId('sfc-campus-gallery-toggle')).toHaveAttribute('aria-pressed', 'false')
    } finally {
      if (descriptor) Object.defineProperty(window, 'matchMedia', descriptor)
      else delete (window as unknown as { matchMedia?: unknown }).matchMedia
    }
  })
})
