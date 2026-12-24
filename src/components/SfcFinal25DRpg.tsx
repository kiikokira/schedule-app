// Phase 4：Phase 3-Cで最終確定したSFC 2.5Dマップ（B案）を表示する独立画面。
// 完成済みJSON（public/maps/sfc-final-2.5d.json）を読み、形状・位置・投影は変更せず
// Canvas2Dへ描画する（実行時のSVG解析なし）。旧マップ・既存RPG・既存セーブには触れない。
// スマートフォン最優先（1本指ドラッグ／2本指ピンチ／ダブルタップ／44px以上の操作部）。

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  buildPhase10Labels,
  describeBuildingInfo,
  loadFinal25DMapData,
  type Final25DBuildingInfo,
  type Final25DMapData,
} from '../lib/sfcFinal25DData'
import type { Final25DRect } from '../lib/sfcFinal25DArt'
import { searchBuildings } from '../lib/sfcBuildingSearch'
import { NAVIGATION_ROUTING_ENABLED } from '../lib/sfcNavigationSafety'
import { northScreenAngleRad } from '../lib/sfcFinal25DProjection'
import { buildFinal25DGeometry } from '../lib/sfcFinal25DPicking'
import {
  createFinal25DViewController,
  type Final25DViewController,
} from '../lib/sfcFinal25DView'
import type { Final25DPlayerState, Final25DSpawnStatus } from '../lib/sfcFinal25DPlayer'
import type { Final25DInteractionInfo } from '../lib/sfcFinal25DFacilities'
import type { PadState } from '../lib/sfcCampusMovement'
import { loadSharedPlayerState, saveSharedPlayerState } from '../lib/sfcFinal25DModeBridge'
import SfcDpad from './SfcDpad'
import SfcFinal25DIndoorMap from './SfcFinal25DIndoorMap'
import { getFinal25DIndoorMap } from '../lib/sfcFinal25DIndoorMaps'
import { isSfcMobileOnly25D, useSfcMobileOnly25D } from '../lib/sfcMobileMapPolicy'

const SPAWN_STATUS_TEXT: Record<Final25DSpawnStatus, string> = {
  confirmed: '確認済み',
  provisional: '仮設定',
  unconfirmed: '未確認',
}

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

const MAP_OVERLAY_BTN: CSSProperties = {
  ...BUTTON_BASE,
  width: 44,
  height: 44,
  minWidth: 44,
  minHeight: 44,
  padding: 0,
  fontSize: 20,
  lineHeight: 1,
  touchAction: 'manipulation',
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
  const selectPhoto = (index: number): void => {
    setSelectedIndex(index)
    setFailed(false)
    setLoaded(false)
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
        data-image-type={info.photoMode === 'local_image' ? 'verified_building_photo' : 'group_photo'}
        data-photo-state={loaded ? 'loaded' : 'loading'}
        data-photo-mode={info.photoMode}
        style={{ marginTop: 8 }}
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
            maxWidth: '100%',
            maxHeight: 150,
            objectFit: 'contain',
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

export default function SfcFinal25DRpg() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const controllerRef = useRef<Final25DViewController | null>(null)
  const padRef = useRef<PadState>({ dx: 0, dy: 0 })
  const playerRef = useRef<Final25DPlayerState | null>(null)
  const bridgedInitialPlayer = useMemo(() => {
    if (typeof window === 'undefined') return null
    const params = new URLSearchParams(window.location.search)
    if (params.get('sfcmap') !== 'final25d' || params.get('bridge') !== '1') return null
    return loadSharedPlayerState()
  }, [])

  const [data, setData] = useState<Final25DMapData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [equipmentOn, setEquipmentOn] = useState(false) // 設備・案内記号は初期状態OFF
  const [showCandidateLabels, setShowCandidateLabels] = useState(false) // 候補名表示は初期OFF・セッション内のみ
  const [selectedBid, setSelectedBid] = useState<string | null>(null)
  const [listOpen, setListOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [density, setDensity] = useState<'overview' | 'detail'>('overview')
  const [player, setPlayer] = useState<Final25DPlayerState | null>(null)
  const [interaction, setInteraction] = useState<Final25DInteractionInfo>({ kind: 'none' })
  const [controlsReady, setControlsReady] = useState(false)
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.innerWidth < 900,
  )
  const [isShortViewport, setIsShortViewport] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.innerHeight < 520,
  )
  // Smartphone: remove all links to non-2.5D maps from the rendered UI.
  const mobileOnly25D = useSfcMobileOnly25D()

  useEffect(() => {
    let cancelled = false
    setData(null)
    playerRef.current = null
    setPlayer(null)
    setInteraction({ kind: 'none' })
    setControlsReady(false)
    padRef.current = { dx: 0, dy: 0 }
    setLoadError(null)
    setSelectedBid(null)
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
      setIsShortViewport(window.innerHeight < 520)
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])

  // Phase 10: 地図ラベル集合（confirmed 15中心。候補ONで候補/エリアを追加）。
  // production JSON は変更しない。候補トグル・選択変更ではコントローラを作り直さない。
  const labels = useMemo(
    () => buildPhase10Labels({ showCandidateLabels, selectedBuildingId: selectedBid }),
    [showCandidateLabels, selectedBid],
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
      },
      onDensityChange: (next) => setDensity(next),
      player: { initial: playerRef.current ?? bridgedInitialPlayer, introMs: 200, autoFocus: true },
      onPlayerChange: (next) => {
        playerRef.current = next
        setPlayer(next)
      },
      onInteractionChange: (info) => setInteraction(info),
      onControlsReady: () => setControlsReady(true),
    })
    controllerRef.current = controller
    setInteraction(controller.getInteractionInfo())
    controller.setEquipment(equipmentOn)
    controller.setSelected(selectedBid)
    return () => {
      controller.destroy()
      if (controllerRef.current === controller) controllerRef.current = null
    }
    // labels / equipmentOn / selectedBid は別effectで同期する（このeffectはデータ単位で作り直す）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, geometry, getLabelObstacles])

  // 情報パネル・建物一覧の表示中はプレイヤー移動を一時停止する。
  useEffect(() => {
    const paused = selectedBid !== null || listOpen
    if (paused) padRef.current = { dx: 0, dy: 0 }
    controllerRef.current?.setPaused(paused)
    if (paused) controllerRef.current?.setExternalDirection(0, 0)
  }, [selectedBid, listOpen, data])

  useEffect(() => {
    controllerRef.current?.setLabels(labels)
  }, [labels, data])

  useEffect(() => {
    controllerRef.current?.refreshLabels()
  }, [selectedBid, listOpen, equipmentOn, showCandidateLabels, isMobile, data])

  useEffect(() => {
    controllerRef.current?.setEquipment(equipmentOn)
  }, [equipmentOn, data])

  useEffect(() => {
    controllerRef.current?.setSelected(selectedBid)
  }, [selectedBid, data])

  const selectedBuilding = useMemo(() => {
    if (!data || !selectedBid) return null
    return data.buildings.find((b) => b.bid === selectedBid) ?? null
  }, [data, selectedBid])
  const selectedInfo = useMemo(
    () => (selectedBuilding ? describeBuildingInfo(selectedBuilding) : null),
    [selectedBuilding],
  )

  const results = useMemo(() => searchBuildings(query), [query])
  const indoorMap = useMemo(
    () => (player?.mode === 'indoor' ? getFinal25DIndoorMap(player.buildingId) : null),
    [player?.mode, player?.buildingId],
  )
  const compactControls = isMobile && isShortViewport
  const compactSpawnLabel = player ? player.spawnLabel.split('（')[0].trim() : ''
  const hudActionButtonStyle: CSSProperties = {
    pointerEvents: 'auto',
    minWidth: 44,
    minHeight: 44,
    padding: compactControls ? '6px' : '8px 10px',
    marginTop: compactControls ? 0 : 2,
    flexShrink: compactControls ? 0 : undefined,
    borderRadius: 10,
    border: `2px solid ${GOLD}`,
    background: NAVY,
    color: WHITE,
    fontWeight: 800,
    fontSize: 12,
    cursor: controlsReady ? 'pointer' : 'default',
    touchAction: 'manipulation',
  }

  const pickFromList = (buildingId: string): void => {
    setSelectedBid(buildingId)
    // モバイルは下部44%がボトムシートに隠れるため、その分を除いた領域の中央へフォーカスする。
    const mapHeight = wrapperRef.current?.clientHeight || window.innerHeight
    const bottomInset = isMobile ? Math.round(mapHeight * 0.44) : 0
    controllerRef.current?.focusBuilding(buildingId, { bottomInset })
    setListOpen(false)
  }

  const northAngleDeg = useMemo(() => {
    if (!data) return 0
    return (northScreenAngleRad(data.meta.projection.params) * 180) / Math.PI
  }, [data])

  const panelStyle: CSSProperties = isMobile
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
        ) : null}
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
            onClick={() => navigateToAerialCampus(playerRef.current)}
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
        <button
          type="button"
          data-testid="sfc-final25d-fit"
          onClick={() => controllerRef.current?.fit()}
          style={MOBILE_HEADER_BTN}
        >
          全体表示
        </button>
      </header>

      <div
        ref={wrapperRef}
        data-testid="sfc-final25d-map-area"
        data-label-density={density}
        data-player-mode={player?.mode ?? 'none'}
        data-controls-ready={controlsReady ? 'true' : 'false'}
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
          aria-label="SFCキャンパス 2.5Dマップ。ドラッグで移動、ピンチまたはホイールで拡大縮小、建物をタップで選択できます。PCではWASDまたは矢印キー、スマートフォンでは左下の十字ボタンでプレイヤーを移動できます。入口候補の近くでEnterまたはEキー、HUDの入館ボタンで入館・退出できます。"
          onContextMenu={(e) => e.preventDefault()}
          style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }}
        />

        {/* 経路案内の安全状態（Phase 7 時点では未対応・操作を遮らない） */}
        <div
          data-testid="sfc-final25d-navigation-status"
          data-label-obstacle="true"
          style={{
            position: 'absolute',
            left: 'max(10px, env(safe-area-inset-left))',
            bottom: 'max(10px, calc(10px + env(safe-area-inset-bottom)))',
            zIndex: 5,
            pointerEvents: 'none',
            maxWidth: compactControls
              ? 'max(0px, calc(100% - 242px))'
              : isMobile
                ? 'calc(100% - 202px)'
                : 'calc(100% - 20px)',
            padding: '6px 10px',
            borderRadius: 8,
            background: 'rgba(15,23,42,0.82)',
            color: WHITE,
            fontSize: 12,
            fontWeight: 700,
            lineHeight: 1.35,
            boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
          }}
        >
          {NAVIGATION_ROUTING_ENABLED
            ? '経路案内: 対応'
            : '経路案内: 未対応（未検証経路は使用しません）'}
        </div>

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

        {/* 左上コントロール（設備レイヤー切替＋候補名表示切替。初期状態いずれもOFF） */}
        {data ? (
          <div
            data-testid="sfc-final25d-controls"
            data-label-obstacle="true"
            data-compact={compactControls ? 'true' : 'false'}
            style={{
              position: 'absolute',
              top: 'max(10px, env(safe-area-inset-top))',
              left: 'max(10px, env(safe-area-inset-left))',
              zIndex: 8,
              display: 'flex',
              flexDirection: compactControls ? 'row' : 'column',
              alignItems: compactControls ? 'center' : 'flex-start',
              flexWrap: compactControls ? 'wrap' : undefined,
              gap: 8,
              maxWidth: compactControls ? 'calc(100% - 20px)' : 230,
              pointerEvents: 'auto',
            }}
          >
            <div
              data-testid="sfc-final25d-equipment-controls"
              data-label-obstacle="true"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 4,
                maxWidth: 230,
              }}
            >
              <button
                type="button"
                data-testid="sfc-final25d-equipment-toggle"
                aria-pressed={equipmentOn}
                onClick={() => setEquipmentOn((v) => !v)}
                style={{
                  ...BUTTON_BASE,
                  minHeight: 44,
                  minWidth: 44,
                  padding: '8px 12px',
                  fontSize: 13,
                  background: equipmentOn ? GOLD : 'rgba(30,42,90,0.92)',
                  color: equipmentOn ? '#111827' : WHITE,
                  border: `2px solid ${GOLD}`,
                  boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                }}
              >
                設備・案内記号: {equipmentOn ? 'ON' : 'OFF'}
              </button>
              {compactControls ? null : (
                <span
                  data-testid="sfc-final25d-equipment-note"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    lineHeight: 1.35,
                    color: NAVY,
                    background: 'rgba(255,255,255,0.9)',
                    padding: '4px 6px',
                    borderRadius: 6,
                  }}
                >
                  原資料の案内記号（未確認を含む）／初期状態OFF
                </span>
              )}
            </div>
            <div
              data-testid="sfc-final25d-candidate-label-controls"
              data-label-obstacle="true"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 4,
                maxWidth: 230,
              }}
            >
              <button
                type="button"
                data-testid="sfc-final25d-candidate-label-toggle"
                aria-pressed={showCandidateLabels}
                onClick={() => setShowCandidateLabels((v) => !v)}
                style={{
                  ...BUTTON_BASE,
                  minHeight: 44,
                  minWidth: 44,
                  padding: '8px 12px',
                  fontSize: 13,
                  background: showCandidateLabels ? '#fde68a' : 'rgba(30,42,90,0.92)',
                  color: showCandidateLabels ? '#111827' : WHITE,
                  border: '2px solid #7dd3fc',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                }}
              >
                候補名を表示: {showCandidateLabels ? 'ON' : 'OFF'}
              </button>
              {compactControls ? null : (
                <span
                  data-testid="sfc-final25d-candidate-label-note"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    lineHeight: 1.35,
                    color: NAVY,
                    background: 'rgba(255,255,255,0.9)',
                    padding: '4px 6px',
                    borderRadius: 6,
                  }}
                >
                  黄色は候補・位置ラベル（正式名称ではありません）／地図表示のみ（選択・検索・パネルには影響しません）／初期状態OFF
                </span>
              )}
            </div>
          </div>
        ) : null}

        {/* 拡大・縮小ボタン（PC・スマホ両対応の補助操作） */}
        {data ? (
          <div
            data-testid="sfc-final25d-zoom-controls"
            data-label-obstacle="true"
            style={{
              position: 'absolute',
              top: 64,
              right: 'max(10px, env(safe-area-inset-right))',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              zIndex: 8,
            }}
          >
            <button
              type="button"
              data-label-obstacle="true"
              data-testid="sfc-final25d-zoom-in"
              aria-label="拡大"
              onClick={() => controllerRef.current?.zoomBy(1.5)}
              style={MAP_OVERLAY_BTN}
            >
              ＋
            </button>
            <button
              type="button"
              data-label-obstacle="true"
              data-testid="sfc-final25d-zoom-out"
              aria-label="縮小"
              onClick={() => controllerRef.current?.zoomBy(1 / 1.5)}
              style={MAP_OVERLAY_BTN}
            >
              −
            </button>
          </div>
        ) : null}

        {/* スマートフォン用の十字ボタン（既存SfcDpadを再利用。一覧・パネル・館内表示中は隠す） */}
        {data &&
        isMobile &&
        !listOpen &&
        selectedBid === null &&
        (player?.mode === 'outdoor' || (player?.mode === 'indoor' && indoorMap !== null)) ? (
          <SfcDpad
            padRef={padRef}
            disabled={!controlsReady}
            compact={compactControls}
            onChange={(dx, dy) => controllerRef.current?.setExternalDirection(dx, dy)}
          />
        ) : null}

        {/* Phase 19: 公式フロア図由来の模式館内マップ（現地未確認） */}
        {data && player?.mode === 'indoor' && indoorMap && !listOpen && selectedBid === null ? (
          <SfcFinal25DIndoorMap
            map={indoorMap}
            padRef={padRef}
            isMobile={isMobile}
            compactControls={compactControls}
          />
        ) : null}

        {/* プレイヤーHUD（スポーンは暫定候補。一覧・パネル表示中は隠す） */}
        {data && player && !listOpen && selectedBid === null ? (
          <div
            data-testid="sfc-final25d-player-hud"
            data-label-obstacle="true"
            data-compact={compactControls ? 'true' : 'false'}
            data-spawn-status={player.spawnStatus}
            data-player-mode={player.mode}
            data-interaction={interaction.kind}
            data-controls-ready={controlsReady ? 'true' : 'false'}
            data-player-moving={player.moving ? 'true' : 'false'}
            style={{
              position: 'absolute',
              right: 'max(12px, env(safe-area-inset-right))',
              bottom: 'max(12px, calc(12px + env(safe-area-inset-bottom)))',
              zIndex: 7,
              pointerEvents: 'none',
              maxWidth: compactControls
                ? 'min(210px, max(0px, calc(100% - 204px)))'
                : isMobile
                  ? 'min(160px, max(0px, calc(100% - 204px)))'
                  : 240,
              minWidth: 0,
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: compactControls ? 'row' : 'column',
              alignItems: compactControls ? 'center' : undefined,
              gap: compactControls ? 6 : 4,
              padding: compactControls ? '6px 8px' : '8px 10px',
              borderRadius: 10,
              background: 'rgba(15,23,42,0.86)',
              border: `1px solid ${GOLD}`,
              color: WHITE,
              fontSize: compactControls ? 11 : 12,
              fontWeight: 700,
              lineHeight: compactControls ? 1.3 : 1.35,
              boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
            }}
          >
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: compactControls ? 2 : 4,
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <span
                  data-testid="sfc-final25d-player-mode"
                  style={{ fontWeight: 800, color: '#facc15' }}
                >
                  {player.mode === 'outdoor' ? '屋外' : '館内'}
                </span>
                <span
                  data-testid="sfc-final25d-player-controls"
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: controlsReady ? '#bbf7d0' : '#fde68a',
                  }}
                >
                  {controlsReady ? '操作可能' : '準備中'}
                </span>
              </div>
              <div data-testid="sfc-final25d-player-position">
                位置: {Math.round(player.x)}, {Math.round(player.y)}
              </div>
              {interaction.kind === 'indoor' ? (
                <div
                  data-testid="sfc-final25d-player-building"
                  data-indoor-map-available={indoorMap ? 'true' : 'false'}
                  style={{ wordBreak: 'break-word' }}
                >
                  {indoorMap
                    ? `館内: ${interaction.buildingName}（公式フロア図由来・現地未確認）`
                    : `館内: ${interaction.buildingName}（入口候補・未確認）`}
                </div>
              ) : player.mode === 'outdoor' && interaction.kind === 'entrance' ? (
                <div
                  data-testid="sfc-final25d-player-building"
                  style={{ wordBreak: 'break-word' }}
                >
                  入口候補: {interaction.buildingName}（未確認）
                </div>
              ) : (
                <div
                  data-testid="sfc-final25d-player-spawn"
                  title={player.spawnLabel}
                  style={{ wordBreak: 'break-word' }}
                >
                  スポーン: {SPAWN_STATUS_TEXT[player.spawnStatus]} /{' '}
                  {compactControls ? compactSpawnLabel : player.spawnLabel}
                </div>
              )}
              {compactControls || (player.mode === 'indoor' && !indoorMap) ? null : (
                <div style={{ fontSize: 11, fontWeight: 700, color: '#cbd5e1' }}>
                  {player.mode === 'indoor'
                    ? isMobile
                      ? '十字ボタンで館内移動（階段/EVセルでフロア移動）'
                      : 'WASD/矢印キーで館内移動（階段/EVセルでフロア移動）'
                    : isMobile
                      ? '左下の十字ボタンで移動'
                      : 'WASD / 矢印キーで移動'}
                </div>
              )}
            </div>
            {interaction.kind === 'indoor' ? (
              <button
                type="button"
                data-testid="sfc-final25d-player-action"
                aria-label="館外へ出る"
                onClick={() => controllerRef.current?.triggerInteraction()}
                disabled={!controlsReady || !interaction.exitAvailable}
                style={{
                  ...hudActionButtonStyle,
                  opacity: !controlsReady || !interaction.exitAvailable ? 0.55 : 1,
                }}
              >
                退出
              </button>
            ) : player.mode === 'outdoor' && interaction.kind === 'entrance' ? (
              <button
                type="button"
                data-testid="sfc-final25d-player-action"
                aria-label="入口候補から館内へ入る"
                onClick={() => controllerRef.current?.triggerInteraction()}
                disabled={!controlsReady}
                style={hudActionButtonStyle}
              >
                入館
              </button>
            ) : (
              <button
                type="button"
                data-testid="sfc-final25d-player-center"
                aria-label="プレイヤーを中心に表示"
                onClick={() => controllerRef.current?.centerOnPlayer()}
                disabled={!controlsReady}
                style={hudActionButtonStyle}
              >
                中心へ
              </button>
            )}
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
        {selectedBuilding && selectedInfo?.hasInformationPanel ? (
          <div
            data-testid="sfc-final25d-panel"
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
                onClick={() => setSelectedBid(null)}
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
            <BuildingPanelPhoto key={selectedBuilding.bid} info={selectedInfo} />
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
