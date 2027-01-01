// SFC 2.5Dマップ上部に表示するキャンパス写真ギャラリー。
// 12枚の実写真を6秒間隔でクロスフェード表示し、写真のみを表示する（ボタン等のオーバーレイなし）。
// キーボード・スワイプで操作でき、マップのキャンバスやヘッダーには重ならず、
// 通常フローの兄弟要素として上部に配置される。

import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent,
} from 'react'
import {
  SFC_CAMPUS_GALLERY,
  SFC_CAMPUS_GALLERY_INTERVAL_MS,
  SFC_CAMPUS_GALLERY_TRANSITION_MS,
  nextGalleryIndex,
  prevGalleryIndex,
  shuffleGalleryPhotos,
  type SfcCampusPhoto,
} from '../lib/sfcCampusGallery'
import './SfcCampusGallery.css'

export type SfcCampusGalleryProps = {
  photos?: readonly SfcCampusPhoto[]
  intervalMs?: number
}

type GalleryState = {
  index: number
  previous: number | null
  fadeSeq: number
}

type GalleryAction =
  | { type: 'move'; target: number }
  | { type: 'clearPrevious' }

function galleryReducer(state: GalleryState, action: GalleryAction): GalleryState {
  switch (action.type) {
    case 'move': {
      if (!Number.isFinite(action.target)) return state
      const target = Math.trunc(action.target)
      if (target === state.index) return state
      return {
        index: target,
        previous: state.index,
        fadeSeq: state.fadeSeq + 1,
      }
    }
    case 'clearPrevious':
      return state.previous === null ? state : { ...state, previous: null }
    default:
      return state
  }
}

function readReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  } catch {
    return false
  }
}

type CurrentSlideProps = {
  photo: SfcCampusPhoto
  isFirst: boolean
  fadeIn: boolean
}

function GalleryCurrentSlide({ photo, isFirst, fadeIn }: CurrentSlideProps) {
  const [failed, setFailed] = useState(false)
  const className = `sfc-campus-gallery__layer sfc-campus-gallery__layer--current${
    fadeIn ? ' sfc-campus-gallery__layer--fade-in' : ''
  }`

  return (
    <div data-testid="sfc-campus-gallery-slide" data-photo-id={photo.id} className={className}>
      {failed ? (
        <div className="sfc-campus-gallery__error" role="status">
          写真を読み込めませんでした
        </div>
      ) : (
        <img
          data-testid="sfc-campus-gallery-image"
          className="sfc-campus-gallery__image"
          src={photo.src}
          srcSet={photo.srcSet}
          sizes="100vw"
          width={photo.width}
          height={photo.height}
          alt={photo.alt}
          loading="eager"
          decoding="async"
          {...(isFirst ? ({ fetchpriority: 'high' } as Record<string, string>) : {})}
          draggable={false}
          style={photo.objectPosition ? { objectPosition: photo.objectPosition } : undefined}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  )
}

export function SfcCampusGallery({
  photos = SFC_CAMPUS_GALLERY,
  intervalMs = SFC_CAMPUS_GALLERY_INTERVAL_MS,
}: SfcCampusGalleryProps) {
  // 写真順はマウント時に一度だけランダムシャッフルし、以降の表示・自動切替・操作はその順序を使う。
  const [orderedPhotos] = useState<readonly SfcCampusPhoto[]>(() => shuffleGalleryPhotos(photos))
  const total = orderedPhotos.length
  const rootRef = useRef<HTMLDivElement | null>(null)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  // ポインタ操作起点のフォーカスをキーボードフォーカスと区別するためのフラグ。
  const pointerFocusRef = useRef(false)
  const pointerFocusTimerRef = useRef<number | null>(null)
  // タッチ直後に互換イベントとして発火する mouseenter / focus を無視するための時刻。
  const lastTouchAtRef = useRef(0)

  const [state, dispatch] = useReducer(galleryReducer, {
    index: 0,
    previous: null,
    fadeSeq: 0,
  })
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => readReducedMotion())
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [touching, setTouching] = useState(false)
  const [documentHidden, setDocumentHidden] = useState<boolean>(
    () => typeof document !== 'undefined' && document.hidden === true,
  )

  const index = total > 0 ? ((state.index % total) + total) % total : 0
  const currentPhoto = total > 0 ? orderedPhotos[index] : undefined
  const previousPhoto =
    state.previous !== null && total > 0
      ? orderedPhotos[((state.previous % total) + total) % total]
      : undefined

  const goTo = useCallback(
    (target: number) => {
      if (total < 1) return
      const normalized = ((Math.trunc(target) % total) + total) % total
      dispatch({ type: 'move', target: normalized })
    },
    [total],
  )

  const goNext = useCallback(() => {
    if (total < 1) return
    dispatch({ type: 'move', target: nextGalleryIndex(index, total) })
  }, [index, total])

  const goPrev = useCallback(() => {
    if (total < 1) return
    dispatch({ type: 'move', target: prevGalleryIndex(index, total) })
  }, [index, total])

  // OSの「視差効果を減らす」設定を監視し、reduceではフェードなしの即時切替にする（自動切替は継続）。
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    let mql: MediaQueryList | null = null
    try {
      mql = window.matchMedia('(prefers-reduced-motion: reduce)')
    } catch {
      return
    }
    if (!mql) return
    setReducedMotion(Boolean(mql.matches))
    const handleChange = (event?: MediaQueryListEvent | { matches?: boolean }): void => {
      const matches = typeof event?.matches === 'boolean' ? event.matches : Boolean(mql?.matches)
      setReducedMotion(matches)
    }
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleChange)
      return () => mql?.removeEventListener('change', handleChange)
    }
    if (typeof mql.addListener === 'function') {
      mql.addListener(handleChange)
      return () => mql?.removeListener(handleChange)
    }
  }, [])

  // アンマウント時にポインタフォーカス用タイマーを片付ける。
  useEffect(() => {
    return () => {
      if (pointerFocusTimerRef.current !== null) {
        window.clearTimeout(pointerFocusTimerRef.current)
        pointerFocusTimerRef.current = null
      }
    }
  }, [])

  // ページ非表示中は自動切り替えを止める。
  useEffect(() => {
    if (typeof document === 'undefined') return
    const handleVisibility = (): void => setDocumentHidden(document.hidden === true)
    handleVisibility()
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [])

  // フェード完了後に前レイヤーをアンマウントする。
  useEffect(() => {
    if (state.previous === null) return
    if (reducedMotion) {
      dispatch({ type: 'clearPrevious' })
      return
    }
    const timer = window.setTimeout(() => {
      dispatch({ type: 'clearPrevious' })
    }, SFC_CAMPUS_GALLERY_TRANSITION_MS + 50)
    return () => window.clearTimeout(timer)
  }, [state.previous, state.fadeSeq, reducedMotion])

  // 次の写真を先読みする。
  useEffect(() => {
    if (typeof Image === 'undefined' || total < 2) return
    const nextPhoto = orderedPhotos[nextGalleryIndex(index, total)]
    if (!nextPhoto) return
    const preload = new Image()
    preload.srcset = nextPhoto.srcSet
    preload.sizes = '100vw'
    preload.src = nextPhoto.src
  }, [index, orderedPhotos, total])

  const autoplayBlocked = hovered || focused || touching || documentHidden || total < 2

  // 自動切り替え。indexや停止条件が変わるたびにタイマーをリセットする。
  useEffect(() => {
    if (autoplayBlocked) return
    const timer = window.setTimeout(() => {
      dispatch({ type: 'move', target: nextGalleryIndex(index, total) })
    }, intervalMs)
    return () => window.clearTimeout(timer)
  }, [autoplayBlocked, index, total, intervalMs])

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const nextTarget = event.relatedTarget as Node | null
    if (nextTarget && rootRef.current?.contains(nextTarget)) return
    setFocused(false)
  }

  const handlePointerDown = (_event: ReactPointerEvent<HTMLDivElement>): void => {
    // ポインタ操作で入ったフォーカスは自動切り替えの停止理由にしない。
    pointerFocusRef.current = true
    setFocused(false)
    if (pointerFocusTimerRef.current !== null) {
      window.clearTimeout(pointerFocusTimerRef.current)
    }
    pointerFocusTimerRef.current = window.setTimeout(() => {
      pointerFocusRef.current = false
      pointerFocusTimerRef.current = null
    }, 0)
  }

  const handleFocus = (): void => {
    if (pointerFocusRef.current) {
      pointerFocusRef.current = false
      if (pointerFocusTimerRef.current !== null) {
        window.clearTimeout(pointerFocusTimerRef.current)
        pointerFocusTimerRef.current = null
      }
      return
    }
    // タッチ直後に互換イベントとして届く focus も無視する。
    if (Date.now() - lastTouchAtRef.current < 1000) return
    setFocused(true)
  }

  const handleMouseEnter = (): void => {
    // タッチ直後の互換 mouseenter ではホバー状態にしない。
    if (Date.now() - lastTouchAtRef.current < 1000) return
    setHovered(true)
  }

  const handleMouseLeave = (): void => {
    setHovered(false)
  }

  const handleTouchStart = (event: TouchEvent<HTMLDivElement>): void => {
    lastTouchAtRef.current = Date.now()
    setTouching(true)
    const touch = event.touches[0] ?? event.changedTouches[0]
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null
  }

  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>): void => {
    lastTouchAtRef.current = Date.now()
    const start = touchStartRef.current
    touchStartRef.current = null
    setTouching(false)
    const touch = event.changedTouches[0]
    if (!start || !touch) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) goNext()
      else goPrev()
    }
  }

  const handleTouchCancel = (): void => {
    lastTouchAtRef.current = Date.now()
    touchStartRef.current = null
    setTouching(false)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement | null
    if (target) {
      const tagName = target.tagName
      if (
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        target.isContentEditable
      ) {
        return
      }
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      goPrev()
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      goNext()
    } else if (event.key === 'Home') {
      event.preventDefault()
      goTo(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      if (total > 0) goTo(total - 1)
    }
  }

  return (
    <div
      ref={rootRef}
      data-testid="sfc-campus-gallery"
      role="region"
      aria-roledescription="carousel"
      aria-label="SFCキャンパス写真ギャラリー"
      tabIndex={0}
      className="sfc-campus-gallery"
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      <div className="sfc-campus-gallery__stage">
        {previousPhoto && !reducedMotion ? (
          <div
            key={`previous-${previousPhoto.id}-${state.fadeSeq}`}
            data-testid="sfc-campus-gallery-previous-slide"
            data-photo-id={previousPhoto.id}
            className="sfc-campus-gallery__layer sfc-campus-gallery__layer--previous"
            aria-hidden="true"
          >
            <img
              className="sfc-campus-gallery__image"
              src={previousPhoto.src}
              srcSet={previousPhoto.srcSet}
              sizes="100vw"
              width={previousPhoto.width}
              height={previousPhoto.height}
              alt=""
              loading="eager"
              decoding="async"
              draggable={false}
              style={
                previousPhoto.objectPosition ? { objectPosition: previousPhoto.objectPosition } : undefined
              }
            />
          </div>
        ) : null}
        {currentPhoto ? (
          <GalleryCurrentSlide
            key={`${currentPhoto.id}-${state.fadeSeq}`}
            photo={currentPhoto}
            isFirst={index === 0}
            fadeIn={state.fadeSeq > 0 && !reducedMotion}
          />
        ) : (
          <div className="sfc-campus-gallery__layer sfc-campus-gallery__layer--current">
            <div className="sfc-campus-gallery__error" role="status">
              写真がありません
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
