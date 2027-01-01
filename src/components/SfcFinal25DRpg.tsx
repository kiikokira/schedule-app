// Phase 4：Phase 3-Cで最終確定したSFC 2.5Dマップ（B案）を表示する独立画面。
// 完成済みJSON（public/maps/sfc-final-2.5d.json）を読み、形状・位置・投影は変更せず
// Canvas2Dへ描画する（実行時のSVG解析なし）。旧マップ・既存RPG・既存セーブには触れない。
// スマートフォン最優先（1本指ドラッグ／2本指ピンチ／ダブルタップ／44px以上の操作部）。

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent } from 'react'
import {
  buildPhase10Labels,
  describeBuildingInfo,
  describeShuttleBusInfo,
  loadFinal25DMapData,
  type Final25DBuildingInfo,
  type Final25DMapData,
} from '../lib/sfcFinal25DData'
import type { Final25DRect } from '../lib/sfcFinal25DArt'
import { searchBuildings } from '../lib/sfcBuildingSearch'
import { northScreenAngleRad } from '../lib/sfcFinal25DProjection'
import { buildFinal25DGeometry } from '../lib/sfcFinal25DPicking'
import {
  createFinal25DViewController,
  type Final25DViewController,
} from '../lib/sfcFinal25DView'
import { saveSharedPlayerState } from '../lib/sfcFinal25DModeBridge'
import { isSfcMobileOnly25D, useSfcMobileOnly25D } from '../lib/sfcMobileMapPolicy'
import { SfcCampusGallery } from './SfcCampusGallery'

const NAVY = '#1e2a5a'
const GOLD = '#eab308'
const WHITE = '#ffffff'

const BUTTON_BASE: CSSProperties = {
  minHeight: 44,
  minWidth: 44,
  border: `2px solid ${GOLD}`,
  borderRadius: 10,
  background: NAVY,
  color: WHITE,
  fontWeight: 800,
  fontSize: 14,
  cursor: 'pointer',
  touchAction: 'manipulation',
}

/** 既存の旧マップ（GSI由来マップ）へ戻る。既存の切替方式（?sfcmap=tiled）を踏襲。 */
export function navigateToOldSfcMap(): void {
  if (typeof window === 'undefined') return
  // Smartphone: only the 2.5D map is available; never navigate to another map.
  if (isSfcMobileOnly25D()) return
  const url = new URL(window.location.href)
  url.searchParams.set('sfcmap', 'tiled')
  window.location.assign(url.toString())
}

/** Phase 25: switch to the real aerial-photo / first-person campus map. */
export function navigateToAerialCampus(player?: unknown): void {
  if (typeof window === 'undefined') return
  // Smartphone: aerial/first-person maps are removed from this device class.
  if (isSfcMobileOnly25D()) return
  if (player) saveSharedPlayerState(player as Parameters<typeof saveSharedPlayerState>[0])
  const url = new URL(window.location.href)
  url.searchParams.set('sfcmap', 'aerial')
  url.searchParams.set('bridge', '1')
  window.location.assign(url.toString())
}

const MOBILE_HEADER_BTN: CSSProperties = {
  ...BUTTON_BASE,
  fontSize: 13,
  padding: '8px 10px',
  flexShrink: 0,
}

const OVERLAY_BOX: CSSProperties = {
  position: 'absolute',
  inset: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  padding: 20,
  background: 'rgba(15,23,42,0.72)',
  color: WHITE,
  textAlign: 'center',
  zIndex: 20,
  fontSize: 15,
  fontWeight: 700,
}

function BuildingPanelPhoto({ info }: { info: Final25DBuildingInfo }) {
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const mainPhotoRef = useRef<HTMLImageElement | null>(null)
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  // 実写真ローカル画像または実写真ギャラリーがある場合のみフォールバックギャラリーを組む。
  const canUsePhotoUrlFallback =
    (info.photoMode === 'local_image' || info.photoMode === 'group_local_image') && info.photoUrl !== null
  const gallery: Final25DBuildingInfo['photoGallery'] = info.photoGallery.length > 0
    ? info.photoGallery
    : canUsePhotoUrlFallback
      ? [{
          url: info.photoUrl as string,
          alt: info.photoAlt,
          title: info.photoAlt,
          attribution: info.photoAttribution,
          license: info.photoLicense,
          sourceUrl: info.photoSourceUrl,
          category: info.photoCategory ?? '',
          categoryLabel: info.photoGallery[0]?.categoryLabel ?? '写真',
          scope: info.photoMode === 'group_local_image' ? 'group' as const : 'individual' as const,
        }]
      : []
  const current = gallery[selectedIndex] ?? gallery[0]
  const isShuttleBus = info.statusLabel === '構内シャトルバス'
  const selectPhoto = (index: number): void => {
    setSelectedIndex(index)
    setFailed(false)
    setLoaded(false)
  }
  const handleTouchStart = (event: TouchEvent<HTMLDivElement>): void => {
    const touch = event.touches[0] ?? event.changedTouches[0]
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null
  }
  const handleTouchEnd = (event: TouchEvent<HTMLDivElement>): void => {
    const start = touchStartRef.current
    touchStartRef.current = null
    const touch = event.changedTouches[0]
    if (!start || !touch || gallery.length <= 1) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        if (selectedIndex < gallery.length - 1) selectPhoto(selectedIndex + 1)
      } else if (selectedIndex > 0) {
        selectPhoto(selectedIndex - 1)
      }
    }
  }

  // キャッシュ済み画像・遅延読み込み画像でも読み込み状態を確実に反映する。
  useEffect(() => {
    const img = mainPhotoRef.current
    if (!img || !current?.url) return
    setFailed(false)
    setLoaded(false)
    const handleLoad = (): void => setLoaded(true)
    const handleError = (): void => setFailed(true)
    img.addEventListener('load', handleLoad)
    img.addEventListener('error', handleError)
    if (img.complete) {
      if (img.naturalWidth > 0) setLoaded(true)
      else setFailed(true)
    }
    return () => {
      img.removeEventListener('load', handleLoad)
      img.removeEventListener('error', handleError)
    }
  }, [current?.url, selectedIndex])

  if (current?.url && !failed) {
    return (
      <>
      <div
        data-testid="sfc-final25d-panel-photo"
        data-image-type={
          isShuttleBus
            ? 'shuttle_bus_photo'
            : info.photoMode === 'local_image'
              ? 'verified_building_photo'
              : 'group_photo'
        }
        data-photo-state={loaded ? 'loaded' : 'loading'}
        data-photo-mode={info.photoMode}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        style={{ marginTop: 8, touchAction: 'pan-y' }}
      >
        {info.photoMode === 'group_local_image' ? (
          <div
            data-testid="sfc-final25d-panel-photo-group-caption"
            style={{ fontSize: 11, fontWeight: 800, color: '#92400e', marginBottom: 4 }}
          >
            施設群写真（個別建物の写真ではありません）
          </div>
        ) : null}
        {!loaded ? (
          <div
            data-testid="sfc-final25d-panel-photo-loading"
            style={{ fontSize: 11, color: '#64748b', marginBottom: 4 }}
          >
            画像を読み込み中…
          </div>
        ) : null}
        <img
          ref={mainPhotoRef}
          data-testid="sfc-final25d-panel-photo-img"
          src={current.url}
          alt={current.alt}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          style={{
            display: 'block',
            width: '100%',
            height: 'auto',
            maxWidth: '100%',
            maxHeight: 300,
            objectFit: 'contain',
            margin: '0 auto',
            borderRadius: 8,
          }}
        />
        <div
          data-testid="sfc-final25d-panel-photo-caption"
          style={{ marginTop: 4, fontSize: 11, fontWeight: 700, color: '#334155', lineHeight: 1.4 }}
        >
          <span
            data-testid="sfc-final25d-panel-photo-category"
            style={{
              display: 'inline-block',
              marginRight: 4,
              padding: '1px 5px',
              borderRadius: 4,
              background: current.scope === 'group' ? '#fef3c7' : '#e0f2fe',
              color: current.scope === 'group' ? '#92400e' : '#075985',
              fontSize: 10,
            }}
          >
            {current.categoryLabel}
          </span>
          {current.title}
          {gallery.length > 1 ? `（${selectedIndex + 1}/${gallery.length}）` : ''}
        </div>
        {isShuttleBus && current.attribution ? (
          <div
            data-testid="sfc-final25d-panel-photo-attribution"
            style={{ marginTop: 2, fontSize: 11, color: '#475569', lineHeight: 1.4 }}
          >
            出典: {current.attribution}
            {current.license ? `（${current.license}）` : ''}
          </div>
        ) : null}
        {gallery.length > 1 ? (
          <div
            data-testid="sfc-final25d-panel-photo-gallery"
            style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}
          >
            {gallery.map((photo, index) => (
              <button
                key={photo.url}
                type="button"
                data-testid={`sfc-final25d-panel-photo-thumb-${index}`}
                aria-label={`${index + 1}枚目（${photo.categoryLabel}）: ${photo.title}`}
                aria-pressed={index === selectedIndex}
                onClick={() => selectPhoto(index)}
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  padding: 2,
                  borderRadius: 6,
                  border: index === selectedIndex ? '2px solid #1d4ed8' : '1px solid #cbd5e1',
                  background: WHITE,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                }}
              >
                <img
                  src={photo.url}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  style={{
                    width: 38,
                    height: 38,
                    objectFit: 'cover',
                    borderRadius: 4,
                    display: 'block',
                  }}
                />
              </button>
            ))}
          </div>
        ) : null}
      </div>
      </>
    )
  }

  const fallbackState = failed
    ? 'error'
    : info.photoMode === 'non_building'
      ? 'excluded'
      : info.photoMode === 'group_photo_link'
        ? 'group-only'
        : info.photoMode === 'official_photo_link'
          ? 'official-link'
          : 'no-photo'
  const fallbackImageType =
    info.photoMode === 'non_building'
      ? 'non_building'
      : info.photoMode === 'official_photo_link'
        ? 'official_photo_link'
        : info.photoMode === 'group_photo_link'
          ? 'group_photo_link'
          : 'none'
  const statusText = failed
    ? '画像を読み込めませんでした'
    : info.photoMode === 'non_building'
      ? '写真対象外'
      : info.photoMode === 'group_photo_link'
        ? '施設群写真のみ'
        : info.photoMode === 'official_photo_link'
          ? '写真あり（外部）'
          : info.photoMode === 'no_photo'
            ? '写真なし'
            : info.photoStatus

  return (
    <div
      data-testid="sfc-final25d-panel-photo"
      data-image-type={fallbackImageType}
      data-photo-state={fallbackState}
      data-photo-mode={info.photoMode}
      style={{
        marginTop: 8,
        padding: '10px 12px',
        borderRadius: 8,
        background: '#e2e8f0',
        border: '1px dashed #94a3b8',
        color: '#475569',
        fontSize: 12,
        fontWeight: 700,
        textAlign: 'center',
        lineHeight: 1.5,
      }}
    >
      {info.photoMode === 'group_local_image' ? (
        <div
          data-testid="sfc-final25d-panel-photo-group-caption"
          style={{ fontSize: 11, fontWeight: 800, color: '#92400e', marginBottom: 4 }}
        >
          施設群写真（個別建物の写真ではありません）
        </div>
      ) : null}
      <div>{statusText}</div>
    </div>
  )
}

type Props = {
  onBackHome?: () => void
}

export default function SfcFinal25DRpg({ onBackHome }: Props = {}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const controllerRef = useRef<Final25DViewController | null>(null)

  const [data, setData] = useState<Final25DMapData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [selectedBid, setSelectedBid] = useState<string | null>(null)
  const [selectedShuttle, setSelectedShuttle] = useState(false)
  const [prefersReducedMotion] = useState<boolean>(() =>
    typeof window === 'undefined' || typeof window.matchMedia !== 'function'
      ? false
      : window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  // 横向きパネルの入場（右画面外→表示位置）／退場（表示位置→右画面外）のアニメーション状態。
  const [panelEntered, setPanelEntered] = useState(false)
  const [panelExiting, setPanelExiting] = useState(false)
  const panelExitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [density, setDensity] = useState<'overview' | 'detail'>('overview')
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.innerWidth < 900,
  )
  const [isLandscape, setIsLandscape] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.innerWidth > window.innerHeight,
  )
  // Smartphone: remove all links to non-2.5D maps from the rendered UI.
  const mobileOnly25D = useSfcMobileOnly25D()

  useEffect(() => {
    let cancelled = false
    setData(null)
    setLoadError(null)
    setSelectedBid(null)
    setSelectedShuttle(false)
    loadFinal25DMapData()
      .then((d) => {
        if (!cancelled) setData(d)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setLoadError(e instanceof Error ? e.message : '2.5D地図データの読み込みに失敗しました')
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  useEffect(() => {
    const update = (): void => {
      setIsMobile(window.innerWidth < 900)
      setIsLandscape(window.innerWidth > window.innerHeight)
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])

  // Phase 10: 地図ラベル集合（confirmed 15中心）。候補名表示は内部で常にOFF。
  // production JSON は変更しない。選択変更ではコントローラを作り直さない。
  const labels = useMemo(
    () => buildPhase10Labels({ showCandidateLabels: false, selectedBuildingId: selectedBid }),
    [selectedBid],
  )
  const geometry = useMemo(() => (data ? buildFinal25DGeometry(data) : null), [data])

  // UI障害物を現在のDOMから測る（staleなstateに依存しない）。
  const getLabelObstacles = useCallback((): Final25DRect[] => {
    const wrapper = wrapperRef.current
    if (!wrapper) return []
    const origin = wrapper.getBoundingClientRect()
    const rects: Final25DRect[] = []
    wrapper.querySelectorAll('[data-label-obstacle="true"]').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return
      const cs =
        typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
          ? window.getComputedStyle(el)
          : null
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return
      rects.push({
        left: r.left - origin.left,
        top: r.top - origin.top,
        right: r.right - origin.left,
        bottom: r.bottom - origin.top,
      })
    })
    return rects
  }, [])

  // 建物をビュー中央へフォーカスする。モバイル縦は下部44%がボトムシートに隠れるため、
  // その分を除いた領域の中央へ。横向き時は右側パネル（ボトムシートなし）のため inset は 0。
  // リサイズ後も正しく判定できるよう、state ではなく常に現在のビューポートから算出する。
  const focusBuildingInView = useCallback((buildingId: string): void => {
    const mapHeight = wrapperRef.current?.clientHeight || window.innerHeight
    const mobilePortrait = window.innerWidth < 900 && window.innerWidth <= window.innerHeight
    const bottomInset = mobilePortrait ? Math.round(mapHeight * 0.44) : 0
    controllerRef.current?.focusBuilding(buildingId, { bottomInset })
  }, [])

  // 対話ビュー制御の生成・破棄（アンマウント時にリスナー・キャッシュを解放）。
  useEffect(() => {
    const canvas = canvasRef.current
    const container = wrapperRef.current
    if (!data || !geometry || !canvas || !container) return
    const controller = createFinal25DViewController({
      canvas,
      container,
      data,
      geometry,
      labels,
      getLabelObstacles,
      onSelect: (bid) => {
        // Phase 9/10: 全80棟を選択可能。null（空白タップ）で選択解除。
        setSelectedBid(bid)
        setSelectedShuttle(false)
        if (bid !== null) focusBuildingInView(bid)
      },
      onSelectShuttle: () => {
        setSelectedBid(null)
        setSelectedShuttle(true)
      },
      onDensityChange: (next) => setDensity(next),
    })
    controllerRef.current = controller
    controller.setEquipment(false)
    controller.setSelected(selectedBid)
    return () => {
      controller.destroy()
      if (controllerRef.current === controller) controllerRef.current = null
    }
    // labels / selectedBid は別effectで同期する（このeffectはデータ単位で作り直す）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, geometry, getLabelObstacles, focusBuildingInView])

  useEffect(() => {
    controllerRef.current?.setLabels(labels)
  }, [labels, data])

  useEffect(() => {
    controllerRef.current?.refreshLabels()
  }, [selectedBid, selectedShuttle, listOpen, isMobile, panelEntered, data])

  useEffect(() => {
    controllerRef.current?.setSelected(selectedBid)
  }, [selectedBid, data])

  const selectedBuilding = useMemo(() => {
    if (!data || !selectedBid) return null
    return data.buildings.find((b) => b.bid === selectedBid) ?? null
  }, [data, selectedBid])
  const selectedInfo = useMemo(
    () =>
      selectedBuilding
        ? describeBuildingInfo(selectedBuilding)
        : selectedShuttle
          ? describeShuttleBusInfo()
          : null,
    [selectedBuilding, selectedShuttle],
  )

  const results = useMemo(() => searchBuildings(query), [query])
  const isLandscapeMobile = isMobile && isLandscape

  // 入場エピソード（選択建物×横向き）が変わったら、コミット前に画面外へリセットする。
  // passive effect でリセットすると初回コミットが表示位置になりフラッシュするため、
  // render 中の state 調整（React推奨パターン）で初回から画面外で描画させる。
  const selectedPanelKey = selectedBid ?? (selectedShuttle ? 'shuttle' : null)
  const landscapePanelEpisode =
    selectedPanelKey && isLandscapeMobile && !prefersReducedMotion ? selectedPanelKey : null
  const [panelEpisode, setPanelEpisode] = useState<string | null>(null)
  if (panelEpisode !== landscapePanelEpisode) {
    setPanelEpisode(landscapePanelEpisode)
    setPanelEntered(false)
    setPanelExiting(false)
  }

  const cancelPanelExitTimer = useCallback((): void => {
    if (panelExitTimerRef.current !== null) {
      clearTimeout(panelExitTimerRef.current)
      panelExitTimerRef.current = null
    }
  }, [])

  // 横向きパネルの入場: 選択／向きが変わるたび退場タイマーをキャンセルし、
  // 右画面外でマウントしてから次フレーム（2回 rAF）で表示位置へ遷移させる。
  // 縦向き・reduced-motion ではアニメーションなしで即時表示する。
  useEffect(() => {
    cancelPanelExitTimer()
    if ((!selectedBid && !selectedShuttle) || !isLandscapeMobile || prefersReducedMotion) return
    // entered=false（画面外）へのリセットは render 中の調整で行う（初回コミットを画面外にする）。
    let innerFrame = 0
    const outerFrame = requestAnimationFrame(() => {
      innerFrame = requestAnimationFrame(() => setPanelEntered(true))
    })
    return () => {
      cancelAnimationFrame(outerFrame)
      if (innerFrame) cancelAnimationFrame(innerFrame)
    }
  }, [selectedBid, selectedShuttle, isLandscapeMobile, prefersReducedMotion, cancelPanelExitTimer])

  // アンマウント時に退場タイマーを残さない。
  useEffect(() => cancelPanelExitTimer, [cancelPanelExitTimer])

  const handleClosePanel = useCallback((): void => {
    if (!isLandscapeMobile || prefersReducedMotion) {
      cancelPanelExitTimer()
      setPanelExiting(false)
      setSelectedBid(null)
      setSelectedShuttle(false)
      return
    }
    // 入場途中でも退場transformを与えて確実に閉じる（entered より exiting を優先する）。
    setPanelExiting(true)
    cancelPanelExitTimer()
    panelExitTimerRef.current = setTimeout(() => {
      panelExitTimerRef.current = null
      setSelectedBid(null)
      setSelectedShuttle(false)
    }, 260)
  }, [isLandscapeMobile, prefersReducedMotion, cancelPanelExitTimer])

  const pickFromList = (buildingId: string): void => {
    setSelectedBid(buildingId)
    setSelectedShuttle(false)
    focusBuildingInView(buildingId)
    setListOpen(false)
  }

  const northAngleDeg = useMemo(() => {
    if (!data) return 0
    return (northScreenAngleRad(data.meta.projection.params) * 180) / Math.PI
  }, [data])

  const panelStyle: CSSProperties = isLandscapeMobile
    ? {
        position: 'absolute',
        right: 'max(10px, env(safe-area-inset-right))',
        top: 'max(10px, env(safe-area-inset-top))',
        bottom: 'max(10px, env(safe-area-inset-bottom))',
        zIndex: 12,
        width: 'min(320px, 44%)',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        padding: '12px 14px',
        background: '#f8fafc',
        color: '#111827',
        border: `2px solid ${GOLD}`,
        borderRadius: 14,
        boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
        // 横向きのみ: 右からスライドイン／閉じる時に右へスライドアウト。
        ...(prefersReducedMotion
          ? {}
          : {
              transition: 'transform 260ms ease-out',
              transform:
                panelEntered && !panelExiting
                  ? 'translateX(0)'
                  : 'translateX(calc(100% + 24px))',
            }),
      }
    : isMobile
      ? {
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 12,
          maxHeight: '44%',
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          padding: '12px 14px',
          paddingBottom: 'max(12px, calc(12px + env(safe-area-inset-bottom)))',
          background: '#f8fafc',
          color: '#111827',
          borderTop: `3px solid ${GOLD}`,
          borderRadius: '16px 16px 0 0',
          boxShadow: '0 -8px 24px rgba(0,0,0,0.35)',
        }
    : {
        position: 'absolute',
        right: 'max(12px, env(safe-area-inset-right))',
        bottom: 'max(12px, calc(12px + env(safe-area-inset-bottom)))',
        zIndex: 12,
        width: 300,
        maxWidth: 'calc(100% - 24px)',
        maxHeight: 'calc(100% - 24px)',
        overflowY: 'auto',
        padding: '12px 14px',
        background: '#f8fafc',
        color: '#111827',
        border: `2px solid ${GOLD}`,
        borderRadius: 14,
        boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
      }

  return (
    <div
      data-testid="sfc-final25d-screen"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 2000,
        display: 'flex',
        flexDirection: 'column',
        background: '#0f172a',
        color: WHITE,
        fontFamily: '"Yu Gothic", "Yu Gothic UI", Meiryo, "MS Gothic", sans-serif',
      }}
    >
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 10px',
          paddingTop: 'max(8px, env(safe-area-inset-top))',
          paddingLeft: 'max(10px, env(safe-area-inset-left))',
          paddingRight: 'max(10px, env(safe-area-inset-right))',
          background: NAVY,
          borderBottom: `2px solid ${GOLD}`,
          flexShrink: 0,
        }}
      >
        {!mobileOnly25D ? (
          <button
            type="button"
            data-testid="sfc-final25d-back"
            aria-label="旧マップに戻る"
            onClick={navigateToOldSfcMap}
            style={MOBILE_HEADER_BTN}
          >
            ← 戻る
          </button>
        ) : (
          <button
            type="button"
            data-testid="sfc-final25d-home"
            aria-label="ホーム画面へ戻る"
            onClick={() => {
              if (onBackHome) onBackHome()
              else if (typeof window !== 'undefined') window.location.assign(import.meta.env.BASE_URL)
            }}
            style={MOBILE_HEADER_BTN}
          >
            ← ホーム
          </button>
        )}
        <h1
          data-testid="sfc-final25d-title"
          style={{
            flex: 1,
            minWidth: 0,
            margin: 0,
            fontSize: isMobile ? 15 : 18,
            fontWeight: 800,
            textAlign: 'center',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          SFC 2.5Dマップ
        </h1>
        {!mobileOnly25D ? (
          <button
            type="button"
            data-testid="sfc-final25d-aerial"
            aria-label="航空写真・一人称マップへ切替"
            onClick={() => navigateToAerialCampus()}
            style={{ ...MOBILE_HEADER_BTN, padding: '8px 6px', fontSize: 12 }}
          >
            航空
          </button>
        ) : null}
        <button
          type="button"
          data-testid="sfc-final25d-list-toggle"
          aria-expanded={listOpen}
          aria-controls="sfc-final25d-building-list"
          onClick={() => setListOpen((v) => !v)}
          style={MOBILE_HEADER_BTN}
        >
          一覧
        </button>
      </header>

      <SfcCampusGallery />

      <div
        ref={wrapperRef}
        data-testid="sfc-final25d-map-area"
        data-label-density={density}
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          background: '#eceee2',
          // 一覧表示中はリストの縦スクロールを許可する（地図キャンバス自体は常に touchAction:none）。
          touchAction: listOpen ? 'auto' : 'none',
          overscrollBehavior: 'contain',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid="sfc-final25d-canvas"
          aria-label="SFCキャンパス 2.5Dマップ。ドラッグで移動、ピンチまたはホイールで拡大縮小、建物をタップで選択できます。"
          onContextMenu={(e) => e.preventDefault()}
          style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }}
        />

        {/* 方位（投影式から求めた北方向） */}
        {data ? (
          <div
            data-testid="sfc-final25d-compass"
            data-label-obstacle="true"
            aria-label="方位（北）"
            style={{
              position: 'absolute',
              top: 10,
              right: 'max(10px, env(safe-area-inset-right))',
              width: 44,
              height: 44,
              borderRadius: '50%',
              background: 'rgba(30,42,90,0.88)',
              border: '1px solid rgba(255,255,255,0.35)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 6,
              pointerEvents: 'none',
            }}
          >
            <svg
              width="34"
              height="34"
              viewBox="0 0 36 36"
              aria-hidden="true"
              style={{ transform: `rotate(${northAngleDeg.toFixed(2)}deg)` }}
            >
              <polygon points="18,3 23,21 18,17.5 13,21" fill="#facc15" />
              <line x1="18" y1="17.5" x2="18" y2="31" stroke="#ffffff" strokeWidth="2" />
            </svg>
            <span
              style={{
                position: 'absolute',
                bottom: 1,
                left: 0,
                right: 0,
                textAlign: 'center',
                fontSize: 8,
                fontWeight: 800,
                color: WHITE,
              }}
            >
              北
            </span>
          </div>
        ) : null}

        {!data && !loadError ? (
          <div data-testid="sfc-final25d-loading" style={OVERLAY_BOX}>
            地図データを読み込み中…
          </div>
        ) : null}

        {loadError ? (
          <div data-testid="sfc-final25d-error" style={OVERLAY_BOX}>
            <div>2.5D地図を読み込めませんでした</div>
            <div style={{ fontSize: 12, fontWeight: 400, color: '#fecaca' }}>{loadError}</div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button
                type="button"
                data-testid="sfc-final25d-retry"
                onClick={() => setAttempt((a) => a + 1)}
                style={{ ...BUTTON_BASE, padding: '8px 14px' }}
              >
                再試行
              </button>
              {!mobileOnly25D ? (
                <button
                  type="button"
                  data-testid="sfc-final25d-error-back"
                  onClick={navigateToOldSfcMap}
                  style={{ ...BUTTON_BASE, padding: '8px 14px' }}
                >
                  旧マップに戻る
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* 選択施設の情報パネル（スマホはボトムシート、PCは右下） */}
        {selectedInfo?.hasInformationPanel ? (
          <div
            data-testid="sfc-final25d-panel"
            data-selection-kind={selectedShuttle ? 'shuttle' : 'building'}
            data-label-obstacle="true"
            role="dialog"
            aria-label="施設情報"
            style={panelStyle}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>
                  {selectedInfo.statusLabel}
                </div>
                <div
                  data-testid="sfc-final25d-panel-title"
                  style={{
                    fontSize: isMobile ? 18 : 17,
                    fontWeight: 800,
                    color: NAVY,
                    lineHeight: 1.3,
                    wordBreak: 'break-word',
                  }}
                >
                  {selectedInfo.title}
                </div>
              </div>
              <button
                type="button"
                data-testid="sfc-final25d-panel-close"
                aria-label="施設情報を閉じる"
                onClick={handleClosePanel}
                style={{
                  minHeight: 44,
                  minWidth: 44,
                  padding: '8px 10px',
                  flexShrink: 0,
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  background: WHITE,
                  color: NAVY,
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                }}
              >
                閉じる
              </button>
            </div>
            <BuildingPanelPhoto
              key={selectedBuilding?.bid ?? (selectedShuttle ? 'shuttle' : '')}
              info={selectedInfo}
            />
            <ul
              data-testid="sfc-final25d-panel-lines"
              style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, color: '#334155', lineHeight: 1.55 }}
            >
              {selectedInfo.fields.map((field, i) => (
                <li
                  key={`${field.label}-${i}`}
                  data-field-scope={field.scope ?? 'building'}
                  style={{ wordBreak: 'break-word' }}
                >
                  <span style={{ fontWeight: 800 }}>{field.label}</span>: {field.value}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* 建物一覧・検索（全80棟。地図・情報パネルより手前に表示） */}
        {listOpen && data ? (
          <div
            id="sfc-final25d-building-list"
            data-testid="sfc-final25d-building-list"
            data-label-obstacle="true"
            role="dialog"
            aria-label="建物一覧"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 16,
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box',
              maxHeight: '100%',
              paddingTop: 10,
              paddingLeft: 'max(12px, env(safe-area-inset-left))',
              paddingRight: 'max(12px, env(safe-area-inset-right))',
              paddingBottom: 'max(10px, calc(10px + env(safe-area-inset-bottom)))',
              background: WHITE,
              color: '#111827',
              touchAction: 'pan-y',
              WebkitOverflowScrolling: 'touch',
              userSelect: 'text',
              WebkitUserSelect: 'text',
              overscrollBehavior: 'contain',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: NAVY }}>建物一覧</div>
                <div
                  data-testid="sfc-final25d-building-count"
                  aria-live="polite"
                  style={{ fontSize: 12, fontWeight: 700, color: '#475569' }}
                >
                  {results.length}棟 / 全80棟
                </div>
              </div>
              <button
                type="button"
                data-testid="sfc-final25d-list-close"
                aria-label="建物一覧を閉じる"
                onClick={() => setListOpen(false)}
                style={{
                  minHeight: 44,
                  minWidth: 44,
                  padding: '8px 10px',
                  flexShrink: 0,
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  background: WHITE,
                  color: NAVY,
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                }}
              >
                閉じる
              </button>
            </div>
            <input
              type="search"
              data-testid="sfc-final25d-building-search"
              aria-label="建物名・読み方・別名・所属施設で検索"
              placeholder="建物名・読み方・別名・所属施設で検索"
              autoComplete="off"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                marginTop: 8,
                minHeight: 44,
                padding: '8px 12px',
                fontSize: 16,
                color: '#111827',
                background: WHITE,
                border: '2px solid #cbd5e1',
                borderRadius: 10,
                flexShrink: 0,
              }}
            />
            {results.length === 0 ? (
              <div
                data-testid="sfc-final25d-building-empty"
                style={{
                  flex: 1,
                  display: 'grid',
                  placeItems: 'center',
                  padding: 20,
                  fontSize: 14,
                  fontWeight: 700,
                  color: '#475569',
                  textAlign: 'center',
                }}
              >
                該当する建物がありません
              </div>
            ) : (
              <div
                data-testid="sfc-final25d-building-items"
                style={{
                  flex: 1,
                  minHeight: 0,
                  marginTop: 8,
                  overflowY: 'auto',
                  WebkitOverflowScrolling: 'touch',
                  touchAction: 'pan-y',
                  borderTop: '1px solid #e2e8f0',
                  background: WHITE,
                }}
              >
                {results.map((hit) => {
                  const badgeText =
                    hit.confirmationStatus === 'confirmed'
                      ? '確認済み'
                      : hit.confirmationStatus === 'provisional'
                        ? '位置・候補ラベル'
                        : '非建物（公式図上）'
                  const badgeStyle: CSSProperties =
                    hit.confirmationStatus === 'confirmed'
                      ? { background: '#dcfce7', color: '#166534' }
                      : hit.confirmationStatus === 'provisional'
                        ? { background: '#fef3c7', color: '#92400e' }
                        : { background: '#e2e8f0', color: '#334155' }
                  return (
                    <button
                      key={hit.buildingId}
                      type="button"
                      data-testid={`sfc-final25d-building-item-${hit.buildingId}`}
                      data-status={hit.confirmationStatus}
                      data-entity-category={hit.entityCategory}
                      onClick={() => pickFromList(hit.buildingId)}
                      style={{
                        display: 'block',
                        width: '100%',
                        minHeight: 52,
                        padding: '10px 8px',
                        boxSizing: 'border-box',
                        textAlign: 'left',
                        background: WHITE,
                        border: 'none',
                        borderBottom: '1px solid #e2e8f0',
                        borderRadius: 0,
                        color: '#111827',
                        cursor: 'pointer',
                        touchAction: 'manipulation',
                        fontSize: 14,
                        lineHeight: 1.4,
                      }}
                    >
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 6,
                        }}
                      >
                        <span style={{ fontWeight: 800, color: NAVY, wordBreak: 'break-word' }}>
                          {hit.displayName}
                        </span>
                        <span
                          style={{
                            ...badgeStyle,
                            display: 'inline-block',
                            padding: '2px 6px',
                            borderRadius: 6,
                            fontSize: 11,
                            fontWeight: 800,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {badgeText}
                        </span>
                      </span>
                      <span
                        style={{
                          display: 'block',
                          marginTop: 2,
                          fontSize: 11,
                          color: '#64748b',
                          wordBreak: 'break-word',
                        }}
                      >
                        {hit.entityCategoryLabel} / {hit.buildingType} / 所属: {hit.facilityGroupName}
                        {hit.reading ? ` / 読み: ${hit.reading}` : ''}
                      </span>
                      {hit.candidateNames.length > 0 ? (
                        <span
                          style={{
                            display: 'block',
                            marginTop: 4,
                            fontSize: 12,
                            color: '#475569',
                            wordBreak: 'break-word',
                          }}
                        >
                          名称候補（未確定・有力順ではありません）: {hit.candidateNames.join(' / ')}
                        </span>
                      ) : null}
                      {hit.matchedCandidateNames.length > 0 ? (
                        <span
                          style={{
                            display: 'block',
                            marginTop: 2,
                            fontSize: 11,
                            fontWeight: 700,
                            color: '#92400e',
                            wordBreak: 'break-word',
                          }}
                        >
                          候補名一致（未確定）: {hit.matchedCandidateNames.join(' / ')}
                        </span>
                      ) : null}
                      {hit.matchedAliases.length > 0 ? (
                        <span
                          style={{
                            display: 'block',
                            marginTop: 2,
                            fontSize: 11,
                            fontWeight: 700,
                            color: '#1d4ed8',
                            wordBreak: 'break-word',
                          }}
                        >
                          別名一致: {hit.matchedAliases.join(' / ')}
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}
