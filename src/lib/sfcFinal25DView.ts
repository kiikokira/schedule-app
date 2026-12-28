// SFC 2.5Dマップの対話ビュー制御（パン・ピンチ・ホイール・ダブルタップ・タップ選択・
// オフスクリーンキャッシュ・キャッシュ段階切替・リサイズ・破棄）。
// 静的地図は初回とズーム段階変更時だけオフスクリーンに描画し、操作中は drawImage で再利用する。

import {
  canvasToMap,
  clampCamera,
  computeFitScale,
  FINAL25D_HORIZONTAL_COMPENSATION,
  FINAL25D_MAX_ZOOM_FACTOR,
  fitCamera,
  labelDensityForCamera,
  mapToCanvas,
  panCamera,
  resizeCamera,
  zoomCameraAt,
  type Final25DCamera,
  type Final25DViewport,
  type Point,
} from './sfcFinal25DProjection'
import {
  drawFinal25DBase,
  drawFinal25DBuilding,
  drawFinal25DLabels,
  drawFinal25DSelection,
  drawShuttleStopLabels,
  findPlacedLabelAt,
  type Final25DPlacedLabel,
  type Final25DRect,
} from './sfcFinal25DArt'
import type { Final25DLabel, Final25DMapData } from './sfcFinal25DData'
import {
  buildFinal25DGeometry,
  createFinal25DPicker,
  type Final25DGeometry,
} from './sfcFinal25DPicking'
import {
  FINAL25D_PLAYER_SPEED,
  createFinal25DPlayerState,
  exitFinal25DPlayer,
  findFinal25DOccludingBuildingIds,
  resolveFinal25DSpawn,
  stepFinal25DPlayer,
  type Final25DPlayerInit,
  type Final25DPlayerState,
  type Final25DSpawnEvidence,
  type Final25DWalkGrid,
} from './sfcFinal25DPlayer'
import {
  computeFinal25DReachableMask,
  createFinal25DEnhancedWalkGrid,
  isFinal25DPointReachable,
} from './sfcFinal25DEnhancedWalk'
import {
  FINAL25D_ENTRANCES,
} from './sfcFinal25DEntrances'
import {
  FINAL25D_ENTRANCE_INTERACTION_RADIUS,
  getInteractionInfo as computeInteractionInfo,
  triggerPlayerInteraction,
  type Final25DInteractionInfo,
} from './sfcFinal25DFacilities'
import { drawFinal25DPlayer } from './sfcFinal25DPlayerArt'
import {
  createShuttleMotion,
  drawShuttleGlbBus,
  SHUTTLE_BUS_WIDTH,
  shuttleGlbDrawRect,
  type ShuttleMotion,
  type ShuttleMotionSnapshot,
} from './sfcShuttleBus'
import {
  createShuttleGlbRenderer,
  type ShuttleGlbRenderer,
  type ShuttleGlbStateSnapshot,
} from './sfcShuttleGlb'

export type Final25DShuttleState = ShuttleMotionSnapshot & {
  /** prefers-reduced-motion 有効時はアニメーションせず停留所位置に静止する。 */
  reducedMotion: boolean
  /** 現在 rAF ループでバスを進めているか（非表示・reduced・破棄時は false）。 */
  running: boolean
  /** GLBレンダラの状態・エラー理由（additive）。loading/error の間バスは描かれない。 */
  glb: ShuttleGlbStateSnapshot
}

export type Final25DPlayerOptions = Final25DPlayerInit & {
  /** Initial overview -> player camera transition. 0 disables animation; default 200. */
  introMs?: number
  /** default true: after spawn move camera to player. false leaves overview. */
  autoFocus?: boolean
  /** default FINAL25D_PLAYER_SPEED. */
  speed?: number
}

export type Final25DViewOptions = {
  canvas: HTMLCanvasElement
  container: HTMLElement
  data: Final25DMapData
  geometry?: Final25DGeometry
  onSelect: (bid: string | null) => void
  /** バス（GLB ready 時のみ）のタップ選択。onSelect(null) の直後に呼ばれる。 */
  onSelectShuttle?: () => void
  onDensityChange?: (density: 'overview' | 'detail') => void
  labels?: { detail: Final25DLabel[]; overview: Final25DLabel[] }
  getLabelObstacles?: () => Final25DRect[]
  player?: Final25DPlayerOptions
  onPlayerChange?: (state: Final25DPlayerState) => void
  onInteractionChange?: (info: Final25DInteractionInfo) => void
  onControlsReady?: () => void
  /** シャトルバスGLBレンダラ。省略時は実WebGLレンダラを生成し、生成直後にロードを開始する。 */
  shuttleGlbRenderer?: ShuttleGlbRenderer
}

export type Final25DViewController = {
  fit(): void
  zoomBy(factor: number, anchor?: Point): void
  setEquipment(on: boolean): void
  setSelected(bid: string | null): void
  setLabels(labels: { detail: Final25DLabel[]; overview: Final25DLabel[] }): void
  refreshLabels(): void
  focusBuilding(bid: string, options?: { bottomInset?: number }): boolean
  getCamera(): Final25DCamera | null
  setPaused(paused: boolean): void
  setExternalDirection(dx: number, dy: number): void
  centerOnPlayer(): boolean
  exitBuilding(): boolean
  triggerInteraction(): boolean
  getInteractionInfo(): Final25DInteractionInfo
  getPlayerState(): Final25DPlayerState | null
  getShuttleState(): Final25DShuttleState | null
  destroy(): void
}

// 表示Canvas・オフスクリーンキャッシュCanvasに共通で適用する最大ピクセル数。
// 要求倍率が上限を超える場合は実効倍率を sqrt(maxPixels / (baseW*baseH)) に制限する。
export const FINAL25D_MAX_CANVAS_PIXELS = 4_000_000
const CACHE_TIER_LOW = 1
const CACHE_TIER_HIGH = 1.5
const IDLE_REBUILD_MS = 150
const DOUBLE_TAP_MS = 320
const DOUBLE_TAP_DIST = 32
const SINGLE_TAP_DELAY_MS = 280

const PLAYER_INTRO_DEFAULT_MS = 200
const PLAYER_FOCUS_SCALE_FACTOR = 2.2
const PLAYER_NOTIFY_INTERVAL_MS = 80
const PLAYER_WALK_HALF_CYCLE_S = 0.16
const PLAYER_MAX_DT_S = 0.05
const PLAYER_STALE_GAP_S = 0.2
const PLAYER_FALLBACK_DT_S = 1 / 60
// バス進行の1フレーム最大dt（タブ復帰直後などの大きな隙間を吸収する）。
const SHUTTLE_MAX_DT_S = 0.1
const SHUTTLE_REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const SHUTTLE_GLB_URL = `${import.meta.env.BASE_URL}models/sfc-shuttle/sokankan-simple-lowpoly.glb`
const PLAYER_KEYS = new Set([
  'w',
  'a',
  's',
  'd',
  'arrowup',
  'arrowleft',
  'arrowdown',
  'arrowright',
])

function isSameSpawnEvidence(
  a: Final25DSpawnEvidence | null | undefined,
  b: Final25DSpawnEvidence | null | undefined,
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.kind === b.kind &&
    a.sourceId === b.sourceId &&
    a.status === b.status &&
    a.confidence === b.confidence &&
    a.label === b.label &&
    a.source === b.source
  )
}

function isSamePlayerState(
  a: Final25DPlayerState | null,
  b: Final25DPlayerState,
): boolean {
  return (
    a !== null &&
    a.id === b.id &&
    a.x === b.x &&
    a.y === b.y &&
    a.facing === b.facing &&
    a.moving === b.moving &&
    a.mode === b.mode &&
    a.buildingId === b.buildingId &&
    a.spawned === b.spawned &&
    a.spawnStatus === b.spawnStatus &&
    a.spawnLabel === b.spawnLabel &&
    a.spawnSourceId === b.spawnSourceId &&
    isSameSpawnEvidence(a.spawnEvidence, b.spawnEvidence) &&
    a.currentEntranceId === b.currentEntranceId &&
    a.currentExitId === b.currentExitId &&
    a.indoorMapState === b.indoorMapState &&
    a.transitionState === b.transitionState
  )
}

function cloneInteractionInfo(info: Final25DInteractionInfo): Final25DInteractionInfo {
  return { ...info }
}

function interactionKey(info: Final25DInteractionInfo): string {
  if (info.kind === 'entrance') {
    return [
      'entrance',
      info.entranceId,
      info.buildingId,
      info.buildingName,
      info.entranceStatus,
      info.provisional ? '1' : '0',
      info.connectionStatus,
    ].join('|')
  }
  if (info.kind === 'indoor') {
    return [
      'indoor',
      info.buildingId,
      info.buildingName,
      info.entranceId ?? '',
      info.indoorMapState,
      info.exitAvailable ? '1' : '0',
      info.indoorMapStatus,
    ].join('|')
  }
  return 'none'
}

function isInteractiveElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  if (isPlayerTypingTarget(target)) return true
  const el = target as {
    tagName?: unknown
    closest?: (selector: string) => unknown
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toLowerCase() : ''
  if (tag === 'button' || tag === 'a' || tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true
  }
  if (typeof el.closest === 'function') {
    try {
      if (el.closest('button, a, input, textarea, select')) return true
    } catch {
      // ignore selector/closest failures in minimal DOM implementations
    }
  }
  return false
}

function normalizeActionKey(key: unknown): string | null {
  if (typeof key !== 'string') return null
  if (key === 'Enter') return 'Enter'
  const normalized = key.toLowerCase()
  return normalized === 'e' ? 'e' : null
}

function isPlayerTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as {
    tagName?: unknown
    isContentEditable?: unknown
    contentEditable?: unknown
    getAttribute?: (name: string) => string | null
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toLowerCase() : ''
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if (el.isContentEditable === true) return true
  if (el.contentEditable === 'true' || el.contentEditable === 'plaintext-only') return true
  if (typeof el.getAttribute === 'function') {
    const attr = el.getAttribute('contenteditable')
    if (typeof attr === 'string' && attr.toLowerCase() !== 'false') return true
  }
  return false
}

function normalizePlayerKey(key: unknown): string | null {
  if (typeof key !== 'string') return null
  const normalized = key.toLowerCase()
  return PLAYER_KEYS.has(normalized) ? normalized : null
}

export type Final25DCanvasSize = {
  width: number
  height: number
  pixels: number
  bytes: number
  scaleX: number
  scaleY: number
  effectiveScale: number
}

/**
 * Canvasの実ピクセル寸法を計算する。
 * actualScale = min(requestedScale, sqrt(maxPixels / (baseWidth * baseHeight)))
 * 端数丸めで maxPixels を超えないよう floor と最終補正を行う。
 */
export function computeFinal25DCanvasSize(
  baseWidth: number,
  baseHeight: number,
  requestedScale: number,
  maxPixels = FINAL25D_MAX_CANVAS_PIXELS,
): Final25DCanvasSize {
  const bw = Number.isFinite(baseWidth) && baseWidth > 0 ? baseWidth : 1
  const bh = Number.isFinite(baseHeight) && baseHeight > 0 ? baseHeight : 1
  const limit = Math.max(1, Math.floor(Number.isFinite(maxPixels) ? maxPixels : FINAL25D_MAX_CANVAS_PIXELS))
  const req = Number.isFinite(requestedScale) && requestedScale > 0 ? requestedScale : 1
  const maxScale = Math.sqrt(limit / (bw * bh))
  const scale = Math.min(req, maxScale)
  let width = Math.max(1, Math.floor(bw * scale))
  let height = Math.max(1, Math.floor(bh * scale))
  while (width * height > limit && height > 1) height -= 1
  while (width * height > limit && width > 1) width -= 1
  if (width * height > limit) {
    width = 1
    height = 1
  }
  return {
    width,
    height,
    pixels: width * height,
    bytes: width * height * 4,
    scaleX: width / bw,
    scaleY: height / bh,
    effectiveScale: Math.sqrt((width * height) / (bw * bh)),
  }
}

export function createFinal25DViewController(options: Final25DViewOptions): Final25DViewController {
  const { canvas, container, data } = options
  const ctx = canvas.getContext('2d')
  const mapW = data.meta.canvas.w
  const mapH = data.meta.canvas.h
  const params = data.meta.projection.params
  const geometry = options.geometry ?? buildFinal25DGeometry(data)
  const picker = createFinal25DPicker(params, geometry)

  let destroyed = false
  let viewport: Final25DViewport = { width: 1, height: 1 }
  let dpr = 1
  let cam: Final25DCamera = fitCamera(mapW, mapH, viewport)
  let fitMode = true
  let equipmentOn = false
  let selectedBid: string | null = null
  let currentLabels: { detail: Final25DLabel[]; overview: Final25DLabel[] } =
    options.labels ?? data.labels
  let lastDensity: 'overview' | 'detail' = labelDensityForCamera(cam)
  let lastPlacedLabels: Final25DPlacedLabel[] = []

  // ---- シャトルバス（SoKanKan） -------------------------------------------
  const shuttleMotion: ShuttleMotion = createShuttleMotion()
  let shuttleSnapshot: ShuttleMotionSnapshot = shuttleMotion.update(0)
  const shuttleReducedQuery: MediaQueryList | null =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(SHUTTLE_REDUCED_MOTION_QUERY)
      : null
  let shuttleReducedMotion = Boolean(shuttleReducedQuery?.matches)
  let shuttleLastFrameTime: number | null = null
  // バス停車中・画面外など描画入力が前フレームと同一のときは再描画を省く（下記 shuttleRenderKey）。
  // 外部要因（パン/ズーム/選択/ラベル更新等）で scheduleDraw された場合は常に再描画する。
  let lastRenderedShuttleKey: string | null = null
  let forceNextRender = true
  // GLB: 生成直後にロード開始。ready になるまでバスは描かず（2D代替もしない）、
  // error は console.error に記録し getShuttleState().glb で観測可能にする。
  const shuttleGlbRenderer: ShuttleGlbRenderer =
    options.shuttleGlbRenderer ?? createShuttleGlbRenderer()
  let lastReportedGlbError: string | null = null
  function reportShuttleGlbErrorIfNew(): void {
    const s = shuttleGlbRenderer.getState()
    if (s.state === 'error' && s.error && s.error !== lastReportedGlbError) {
      lastReportedGlbError = s.error
      console.error(`[sfcFinal25DView] shuttle GLB error: ${s.error} (${s.url ?? SHUTTLE_GLB_URL})`)
    }
  }
  void shuttleGlbRenderer
    .load(SHUTTLE_GLB_URL)
    .then((snapshot) => {
      if (destroyed) return
      if (snapshot.state === 'error') {
        reportShuttleGlbErrorIfNew()
      } else if (snapshot.state === 'ready') {
        // 停車中スキップを破って次フレームでGLBバスを表示する。
        scheduleDraw()
      }
    })
    .catch((err: unknown) => {
      if (!destroyed) {
        console.error(
          `[sfcFinal25DView] shuttle GLB load failed: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    })

  let cacheCanvas: HTMLCanvasElement | null = null
  let cacheTier = 0
  let cacheEquip: boolean | null = null

  let rafId: number | null = null
  let rafSource: 'raf' | 'timeout' | null = null
  let idleTimer: number | null = null
  let tapTimer: number | null = null
  let lastTap: { x: number; y: number; t: number } | null = null

  // ---- プレイヤー・入力・カメラ ------------------------------------------
  const playerOptions = options.player ?? null
  const hasPlayer = playerOptions !== null
  const playerSpeed =
    playerOptions &&
    typeof playerOptions.speed === 'number' &&
    Number.isFinite(playerOptions.speed)
      ? playerOptions.speed
      : FINAL25D_PLAYER_SPEED
  const heldKeys = new Set<string>()
  let externalDir = { dx: 0, dy: 0 }
  let player: Final25DPlayerState | null = null
  let walkGrid: Final25DWalkGrid | null = null
  let reachableMask: Uint8Array | null = null
  let followPlayer = false
  let controlsReady = false
  let paused = false
  let intro: {
    start: number
    duration: number
    from: Final25DCamera
    to: Final25DCamera
  } | null = null
  let lastStepTime: number | null = null
  let walkAnimTime = 0
  let lastPlayerNotifyTime = Number.NEGATIVE_INFINITY
  let lastNotifiedPlayer: Final25DPlayerState | null = null
  let interaction: Final25DInteractionInfo = { kind: 'none' }
  let lastNotifiedInteractionKey: string | null = null
  let transitionLock = false

  // ---- キャッシュ -------------------------------------------------------
  function releaseCache(): void {
    if (cacheCanvas) {
      cacheCanvas.width = 0
      cacheCanvas.height = 0
      cacheCanvas = null
    }
    cacheTier = 0
    cacheEquip = null
  }

  function desiredTier(): number {
    const needed = cam.scale * FINAL25D_HORIZONTAL_COMPENSATION * dpr
    if (cacheTier === CACHE_TIER_HIGH) return needed >= 0.88 ? CACHE_TIER_HIGH : CACHE_TIER_LOW
    return needed > 1.02 ? CACHE_TIER_HIGH : CACHE_TIER_LOW
  }

  /** 古いキャッシュを先に破棄してから新しい1枚だけを作る（巨大キャッシュを同時保持しない）。 */
  function rebuildCacheNow(tier: number): boolean {
    if (!ctx || destroyed) return false
    releaseCache()
    const size = computeFinal25DCanvasSize(mapW, mapH, tier, FINAL25D_MAX_CANVAS_PIXELS)
    const next = document.createElement('canvas')
    next.width = size.width
    next.height = size.height
    const nctx = next.getContext('2d')
    if (!nctx) return false
    nctx.setTransform(size.scaleX, 0, 0, size.scaleY, 0, 0)
    nctx.imageSmoothingEnabled = true
    drawFinal25DBase(nctx, data, { showEquipment: equipmentOn })
    cacheCanvas = next
    cacheTier = tier
    cacheEquip = equipmentOn
    return true
  }

  function maybeRebuildCache(): void {
    if (!ctx || destroyed) return
    if (!cacheCanvas || cacheTier === 0) {
      rebuildCacheNow(desiredTier())
      return
    }
    const tier = desiredTier()
    if (tier !== cacheTier || cacheEquip !== equipmentOn) {
      if (rebuildCacheNow(tier)) scheduleDraw()
    }
  }

  function isShuttleHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden'
  }

  function isShuttleRunning(): boolean {
    return !destroyed && !shuttleReducedMotion && !isShuttleHidden()
  }

  /**
   * バスモーションを1フレーム進める。既存の scheduleDraw ループに統合し、
   * 別ループを増やさない。停止条件（reduced-motion / 非表示 / 破棄）のときは
   * 次フレームを要求せず、位置は現在スナップショットのまま静止する。
   * 戻り値 true の間、scheduleDraw がループを継続する。
   */
  function tickShuttle(frameNow: number): boolean {
    if (destroyed || shuttleReducedMotion || isShuttleHidden()) {
      shuttleLastFrameTime = null
      return false
    }
    if (shuttleLastFrameTime === null || !Number.isFinite(frameNow)) {
      shuttleLastFrameTime = Number.isFinite(frameNow) ? frameNow : null
      return true
    }
    const gap = (frameNow - shuttleLastFrameTime) / 1000
    shuttleLastFrameTime = frameNow
    if (!Number.isFinite(gap) || gap <= 0) return true
    shuttleSnapshot = shuttleMotion.update(Math.min(gap, SHUTTLE_MAX_DT_S))
    return true
  }

  /**
   * 再描画の要否判定キー。ループ内フレーム（runPlayerFrame / tickShuttle）で変化する
   * 入力（カメラ・選択・プレイヤー・バス位置）だけを含める。バスが画面外のときは
   * バス位置を含めないため、画面外を走る間は再描画されない（マージンは車体サイズ＋余白）。
   */
  function shuttleRenderKey(): string {
    const scaleX = cam.scale * FINAL25D_HORIZONTAL_COMPENSATION
    const busScreenX = viewport.width / 2 + (shuttleSnapshot.point.x - cam.cx) * scaleX
    const busScreenY = viewport.height / 2 + (shuttleSnapshot.point.y - cam.cy) * cam.scale
    const margin = 48 + 40 * Math.max(scaleX, cam.scale)
    const busOffScreen =
      busScreenX < -margin ||
      busScreenX > viewport.width + margin ||
      busScreenY < -margin ||
      busScreenY > viewport.height + margin
    const shuttlePart = busOffScreen
      ? 'off'
      : `${shuttleSnapshot.point.x}|${shuttleSnapshot.point.y}|${shuttleSnapshot.angle}`
    const playerPart = player
      ? [
          player.x,
          player.y,
          player.facing,
          player.moving ? 1 : 0,
          player.mode,
          player.buildingId ?? '',
          player.spawned ? 1 : 0,
          player.currentEntranceId ?? '',
          player.indoorMapState ?? '',
          player.transitionState ?? '',
          walkAnimTime,
        ].join('|')
      : ''
    return [
      viewport.width,
      viewport.height,
      cam.cx,
      cam.cy,
      cam.scale,
      cam.fitScale,
      selectedBid ?? '',
      playerPart,
      shuttlePart,
    ].join('/')
  }

  function getShuttleState(): Final25DShuttleState | null {
    if (destroyed) return null
    return {
      ...shuttleSnapshot,
      point: { ...shuttleSnapshot.point },
      reducedMotion: shuttleReducedMotion,
      running: isShuttleRunning(),
      glb: shuttleGlbRenderer.getState(),
    }
  }

  // ---- 描画スケジュール -------------------------------------------------
  function scheduleDraw(fromLoop = false): void {
    // ループ継続のための再予約以外（操作API・イベント・キャッシュ再構築）は
    // 次フレームでの再描画を保証する。予約済みでもフラグだけ立てておく。
    if (!fromLoop) forceNextRender = true
    if (destroyed || rafId !== null || !ctx) return
    const run = (frameTime?: number): void => {
      rafId = null
      rafSource = null
      if (destroyed) return
      const now =
        typeof frameTime === 'number' && Number.isFinite(frameTime)
          ? frameTime
          : performance.now()
      const playerKeepGoing = hasPlayer ? runPlayerFrame(now) : false
      if (destroyed) return
      const shuttleKeepGoing = tickShuttle(now)
      if (destroyed) return
      // 描画入力が前回描画と同一（バス停車中・画面外など）なら再描画を省き、
      // フレーム予約だけを続ける（モーション更新は tickShuttle で継続する）。
      const renderKey = shuttleRenderKey()
      if (forceNextRender || renderKey !== lastRenderedShuttleKey) {
        render()
        lastRenderedShuttleKey = renderKey
      }
      forceNextRender = false
      if ((playerKeepGoing || shuttleKeepGoing) && !destroyed && rafId === null) scheduleDraw(true)
    }
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      rafSource = 'raf'
      rafId = window.requestAnimationFrame(run)
    } else {
      rafSource = 'timeout'
      rafId = window.setTimeout(run, 16) as unknown as number
    }
  }

  function scheduleIdleRebuild(): void {
    if (destroyed) return
    if (idleTimer !== null) window.clearTimeout(idleTimer)
    idleTimer = window.setTimeout(() => {
      idleTimer = null
      if (!destroyed) maybeRebuildCache()
    }, IDLE_REBUILD_MS)
  }

  function notifyDensity(): void {
    const d = labelDensityForCamera(cam)
    if (d !== lastDensity) {
      lastDensity = d
      options.onDensityChange?.(d)
    }
  }

  // ---- プレイヤー処理 ----------------------------------------------------
  function markControlsReady(): void {
    if (controlsReady) return
    controlsReady = true
    options.onControlsReady?.()
  }

  function emitPlayerNow(force: boolean, now: number): void {
    if (!player) return
    if (!force && now - lastPlayerNotifyTime < PLAYER_NOTIFY_INTERVAL_MS) return
    lastPlayerNotifyTime = now
    lastNotifiedPlayer = { ...player }
    options.onPlayerChange?.({ ...player })
  }

  function updateInteraction(force = false): void {
    if (destroyed) return
    const next: Final25DInteractionInfo =
      hasPlayer && player && walkGrid
        ? cloneInteractionInfo(
            computeInteractionInfo(
              player,
              FINAL25D_ENTRANCES,
              walkGrid,
              FINAL25D_ENTRANCE_INTERACTION_RADIUS,
              reachableMask ?? undefined,
            ),
          )
        : { kind: 'none' }
    const key = interactionKey(next)
    if (!force && key === lastNotifiedInteractionKey) return
    interaction = next
    lastNotifiedInteractionKey = key
    options.onInteractionChange?.(cloneInteractionInfo(next))
  }

  function completeIntro(): void {
    if (!intro) return
    const target = intro.to
    intro = null
    cam = { ...target }
    fitMode = false
    followPlayer = true
    markControlsReady()
    notifyDensity()
    scheduleIdleRebuild()
  }

  function cancelIntroOnly(): void {
    if (!intro) return
    intro = null
    markControlsReady()
  }

  function finishIntroForInput(): void {
    if (intro) {
      completeIntro()
    } else {
      followPlayer = true
    }
  }

  function keyboardVector(): { dx: number; dy: number } {
    let dx = 0
    let dy = 0
    if (heldKeys.has('d') || heldKeys.has('arrowright')) dx += 1
    if (heldKeys.has('a') || heldKeys.has('arrowleft')) dx -= 1
    if (heldKeys.has('s') || heldKeys.has('arrowdown')) dy += 1
    if (heldKeys.has('w') || heldKeys.has('arrowup')) dy -= 1
    const mag = Math.hypot(dx, dy)
    if (mag > 1) {
      dx /= mag
      dy /= mag
    }
    return { dx, dy }
  }

  function collectInput(): { dx: number; dy: number } {
    const kb = keyboardVector()
    let dx = kb.dx + externalDir.dx
    let dy = kb.dy + externalDir.dy
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { dx: 0, dy: 0 }
    const mag = Math.hypot(dx, dy)
    if (mag > 1) {
      dx /= mag
      dy /= mag
    }
    return { dx, dy }
  }

  function stopInputMovement(now: number): void {
    if (!player) return
    const wasMoving = player.moving
    if (!wasMoving) return
    player = { ...player, moving: false }
    walkAnimTime = 0
    lastStepTime = null
    emitPlayerNow(true, now)
    updateInteraction()
    scheduleDraw()
  }

  function handleStepNotification(
    prev: Final25DPlayerState,
    next: Final25DPlayerState,
    now: number,
  ): void {
    if (isSamePlayerState(lastNotifiedPlayer, next)) return
    const immediate =
      next.moving !== prev.moving ||
      next.facing !== prev.facing ||
      next.mode !== prev.mode ||
      next.buildingId !== prev.buildingId ||
      !next.moving ||
      !prev.moving
    emitPlayerNow(immediate, now)
  }

  /** Returns true while the player/intro frame loop must continue. */
  function runPlayerFrame(frameNow: number): boolean {
    if (!hasPlayer) return false
    if (intro) {
      if (frameNow < intro.start) intro.start = frameNow
      const elapsed = Math.max(0, frameNow - intro.start)
      const progress = intro.duration > 0 ? Math.min(1, elapsed / intro.duration) : 1
      if (progress >= 1) {
        completeIntro()
      } else {
        const eased = 1 - Math.pow(1 - progress, 3)
        cam = {
          cx: intro.from.cx + (intro.to.cx - intro.from.cx) * eased,
          cy: intro.from.cy + (intro.to.cy - intro.from.cy) * eased,
          scale: intro.from.scale + (intro.to.scale - intro.from.scale) * eased,
          fitScale: intro.to.fitScale,
        }
        notifyDensity()
      }
    }
    if (!player || !walkGrid || paused) return intro !== null
    if (player.mode === 'indoor') {
      lastStepTime = null
      walkAnimTime = 0
      return intro !== null
    }

    const input = collectInput()
    const hasInput = input.dx !== 0 || input.dy !== 0
    if (hasInput) followPlayer = true

    if (hasInput || player.moving) {
      let dt: number
      if (lastStepTime === null) {
        dt = PLAYER_FALLBACK_DT_S
      } else {
        const gap = (frameNow - lastStepTime) / 1000
        if (!Number.isFinite(gap) || gap > PLAYER_STALE_GAP_S) {
          dt = PLAYER_FALLBACK_DT_S
        } else {
          dt = Math.max(0, Math.min(PLAYER_MAX_DT_S, gap))
        }
      }
      if (dt > 0) {
        lastStepTime = frameNow
        const prev = player
        const next = stepFinal25DPlayer(prev, input, dt, walkGrid, playerSpeed, {
          cornerAssist: true,
        })
        player = next
        if (next.moving) walkAnimTime += dt
        else walkAnimTime = 0
        if (
          followPlayer &&
          next.mode === 'outdoor' &&
          (next.x !== prev.x || next.y !== prev.y)
        ) {
          cam = clampCamera(
            { cx: next.x, cy: next.y, scale: cam.scale, fitScale: cam.fitScale },
            mapW,
            mapH,
            viewport,
          )
          fitMode = false
          notifyDensity()
        }
        handleStepNotification(prev, next, frameNow)
        updateInteraction()
      } else if (!hasInput) {
        const prev = player
        player = { ...prev, moving: false }
        walkAnimTime = 0
        handleStepNotification(prev, player, frameNow)
        updateInteraction()
      }
    }

    if (!hasInput && !player.moving) {
      lastStepTime = null
      walkAnimTime = 0
      return intro !== null
    }
    return true
  }

  function initPlayer(): void {
    if (!hasPlayer || !playerOptions) return
    walkGrid = createFinal25DEnhancedWalkGrid(data)
    const spawn = resolveFinal25DSpawn(data, walkGrid)
    reachableMask = computeFinal25DReachableMask(walkGrid, spawn)
    player = createFinal25DPlayerState(data, walkGrid, {
      initial: playerOptions.initial,
      indoor: playerOptions.indoor,
    })
    emitPlayerNow(true, performance.now())
    updateInteraction(true)

    if (playerOptions.autoFocus === false) {
      followPlayer = false
      markControlsReady()
      return
    }
    // スマホ横向き（landscape）ではプレイヤー自動フォーカスを行わず全体fitのままにする。
    if (viewport.width > viewport.height) {
      fitMode = true
      followPlayer = false
      markControlsReady()
      return
    }
    const fitScale = cam.fitScale
    const target = clampCamera(
      {
        cx: player.x,
        cy: player.y,
        scale: fitScale * PLAYER_FOCUS_SCALE_FACTOR,
        fitScale,
      },
      mapW,
      mapH,
      viewport,
    )
    const rawIntroMs = playerOptions.introMs
    const introMs =
      typeof rawIntroMs === 'number' && Number.isFinite(rawIntroMs)
        ? rawIntroMs
        : PLAYER_INTRO_DEFAULT_MS
    if (introMs > 0) {
      intro = {
        start: performance.now(),
        duration: introMs,
        from: { ...cam },
        to: target,
      }
      followPlayer = false
      notifyDensity()
      scheduleDraw()
    } else {
      cam = { ...target }
      fitMode = false
      followPlayer = true
      notifyDensity()
      markControlsReady()
      scheduleIdleRebuild()
    }
  }

  function setPaused(nextPaused: boolean): void {
    if (destroyed || !hasPlayer) return
    const next = Boolean(nextPaused)
    if (next === paused) return
    paused = next
    if (paused) {
      heldKeys.clear()
      externalDir = { dx: 0, dy: 0 }
      if (player) {
        const hadMoving = player.moving
        player = { ...player, moving: false }
        walkAnimTime = 0
        lastStepTime = null
        if (!isSamePlayerState(lastNotifiedPlayer, player)) {
          emitPlayerNow(true, performance.now())
        }
        if (hadMoving) scheduleDraw()
      }
    } else {
      updateInteraction()
    }
  }

  function setExternalDirection(dx: number, dy: number): void {
    if (destroyed || !hasPlayer) return
    if (paused) {
      externalDir = { dx: 0, dy: 0 }
      return
    }
    const nx =
      typeof dx === 'number' && Number.isFinite(dx) ? Math.max(-1, Math.min(1, dx)) : 0
    const ny =
      typeof dy === 'number' && Number.isFinite(dy) ? Math.max(-1, Math.min(1, dy)) : 0
    externalDir = { dx: nx, dy: ny }
    if (nx !== 0 || ny !== 0) {
      finishIntroForInput()
      followPlayer = true
      scheduleDraw()
    } else if (player?.moving) {
      scheduleDraw()
    }
  }

  function centerOnPlayer(): boolean {
    if (destroyed || !hasPlayer || !player) return false
    if (!player.spawned || player.mode !== 'outdoor') return false
    cancelIntroOnly()
    markControlsReady()
    followPlayer = true
    const fitScale = cam.fitScale
    cam = clampCamera(
      {
        cx: player.x,
        cy: player.y,
        scale: Math.max(cam.scale, fitScale * PLAYER_FOCUS_SCALE_FACTOR),
        fitScale,
      },
      mapW,
      mapH,
      viewport,
    )
    fitMode = false
    notifyDensity()
    scheduleDraw()
    scheduleIdleRebuild()
    return true
  }

  function exitBuilding(): boolean {
    if (destroyed || !hasPlayer || !player || !walkGrid) return false
    if (player.mode !== 'indoor') return false
    const exitPoint = playerOptions?.indoor?.exitPoint
    if (
      !exitPoint ||
      !Number.isFinite(exitPoint.x) ||
      !Number.isFinite(exitPoint.y)
    ) {
      return false
    }
    // Phase 24: legacy explicit exitPoint must not bypass spawn-reachability
    // safety. Fail closed if the reachable mask is unavailable or the point is
    // walkable but isolated from the spawn component.
    if (
      !reachableMask ||
      !isFinal25DPointReachable(reachableMask, walkGrid, exitPoint)
    ) {
      return false
    }
    const next = exitFinal25DPlayer(player, exitPoint, walkGrid)
    if (next.mode !== 'outdoor') return false
    cancelIntroOnly()
    markControlsReady()
    player = next
    followPlayer = true
    const fitScale = cam.fitScale
    cam = clampCamera(
      {
        cx: player.x,
        cy: player.y,
        scale: Math.max(cam.scale, fitScale * PLAYER_FOCUS_SCALE_FACTOR),
        fitScale,
      },
      mapW,
      mapH,
      viewport,
    )
    fitMode = false
    notifyDensity()
    emitPlayerNow(true, performance.now())
    updateInteraction(true)
    scheduleDraw()
    scheduleIdleRebuild()
    return true
  }

  function triggerInteraction(): boolean {
    if (destroyed || !hasPlayer || !player || !walkGrid || paused || transitionLock) {
      return false
    }
    transitionLock = true
    try {
      const result = triggerPlayerInteraction(player, FINAL25D_ENTRANCES, walkGrid, {
        reachableMask: reachableMask ?? undefined,
      })
      if (!result.changed || result.action === 'none') {
        updateInteraction()
        return false
      }
      const action = result.action
      player = { ...result.state }
      heldKeys.clear()
      externalDir = { dx: 0, dy: 0 }
      lastStepTime = null
      walkAnimTime = 0
      player = { ...player, moving: false }
      cancelIntroOnly()
      markControlsReady()
      if (action === 'exited') {
        followPlayer = true
        const fitScale = cam.fitScale
        cam = clampCamera(
          {
            cx: player.x,
            cy: player.y,
            scale: Math.max(cam.scale, fitScale * PLAYER_FOCUS_SCALE_FACTOR),
            fitScale,
          },
          mapW,
          mapH,
          viewport,
        )
        fitMode = false
        notifyDensity()
        scheduleIdleRebuild()
      } else {
        followPlayer = false
        fitMode = false
      }
      updateInteraction(true)
      emitPlayerNow(true, performance.now())
      scheduleDraw()
      return true
    } finally {
      transitionLock = false
    }
  }

  function getInteractionInfo(): Final25DInteractionInfo {
    if (destroyed) return { kind: 'none' }
    return cloneInteractionInfo(interaction)
  }

  function getPlayerState(): Final25DPlayerState | null {
    if (destroyed || !player) return null
    return { ...player }
  }

  function render(): void {
    if (!ctx) return
    const vw = viewport.width
    const vh = viewport.height
    const pixelScaleX = canvas.width > 0 ? canvas.width / vw : dpr
    const pixelScaleY = canvas.height > 0 ? canvas.height / vh : dpr
    ctx.setTransform(pixelScaleX, 0, 0, pixelScaleY, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = data.ground.background.fill
    ctx.fillRect(0, 0, vw, vh)
    if (cacheCanvas && cacheCanvas.width > 0) {
      ctx.save()
      ctx.translate(vw / 2, vh / 2)
      ctx.scale(cam.scale * FINAL25D_HORIZONTAL_COMPENSATION, cam.scale)
      ctx.translate(-cam.cx, -cam.cy)
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(cacheCanvas, 0, 0, mapW, mapH)
      ctx.restore()
    }
    // SoKanKanバス: キャッシュ画像と同じカメラ変換で描く（ズーム／パンでずれない）。
    // 選択・プレイヤー・ラベルより前に置き、既存の奥行き描画（プレイヤー遮蔽建物の再描画）順序を壊さない。
    // GLB ready のときだけオフスクリーン描画し、同一変換下で接地アンカー付き矩形に合成する。
    // loading/error では何も描かない（2D代替なし）。render() 自体がスキップ条件外でしか
    // 呼ばれないため、フレームを描かないときはオフスクリーン描画も走らない。
    if (typeof ctx.drawImage === 'function') {
      ctx.save()
      ctx.translate(vw / 2, vh / 2)
      ctx.scale(cam.scale * FINAL25D_HORIZONTAL_COMPENSATION, cam.scale)
      ctx.translate(-cam.cx, -cam.cy)
      drawShuttleGlbBus(
        ctx,
        shuttleGlbRenderer,
        shuttleSnapshot.point,
        shuttleSnapshot.angle,
        SHUTTLE_BUS_WIDTH,
        cam.scale * pixelScaleY,
      )
      reportShuttleGlbErrorIfNew()
      ctx.restore()
    }
    if (selectedBid) drawFinal25DSelection(ctx, geometry, selectedBid, cam, viewport)
    if (player && player.spawned && player.mode === 'outdoor') {
      const frame: 0 | 1 =
        Math.floor(walkAnimTime / PLAYER_WALK_HALF_CYCLE_S) % 2 === 1 ? 1 : 0
      drawFinal25DPlayer(ctx, player, cam, viewport, { frame })
      const occludingIds = findFinal25DOccludingBuildingIds(player, geometry)
      for (const bid of occludingIds) {
        const g = geometry.byBid.get(bid)
        if (!g) continue
        ctx.save()
        ctx.translate(vw / 2, vh / 2)
        ctx.scale(cam.scale * FINAL25D_HORIZONTAL_COMPENSATION, cam.scale)
        ctx.translate(-cam.cx, -cam.cy)
        drawFinal25DBuilding(ctx, g.building)
        ctx.restore()
      }
    }
    lastPlacedLabels = drawFinal25DLabels(ctx, currentLabels, cam, viewport, {
      selectedBuildingId: selectedBid,
      obstacles: options.getLabelObstacles?.() ?? [],
    })
    drawShuttleStopLabels(ctx, cam, viewport)
  }

  // ---- リサイズ ---------------------------------------------------------
  function resize(): void {
    if (destroyed) return
    const rect = container.getBoundingClientRect()
    const cssW = Math.max(1, Math.round(rect.width || container.clientWidth || 320))
    const cssH = Math.max(1, Math.round(rect.height || container.clientHeight || 240))
    const requestedDpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
    const size = computeFinal25DCanvasSize(cssW, cssH, requestedDpr, FINAL25D_MAX_CANVAS_PIXELS)
    const nextDpr = size.effectiveScale
    if (cssW === viewport.width && cssH === viewport.height && Math.abs(nextDpr - dpr) < 0.001) return
    // 初期の仮viewport（1x1）は縦向き扱いだが、初回実サイズ確定時は既にfitなので無害。
    const crossedToLandscape = cssW > cssH && !(viewport.width > viewport.height)
    viewport = { width: cssW, height: cssH }
    dpr = nextDpr
    if (canvas.width !== size.width) canvas.width = size.width
    if (canvas.height !== size.height) canvas.height = size.height
    if (crossedToLandscape && viewport.width > 1) {
      // 縦→横：intro中でも打ち切り、全体fitへ戻す（map全範囲が見える）。
      const hadIntro = intro !== null
      intro = null
      if (hasPlayer && hadIntro) markControlsReady()
      followPlayer = false
      cam = fitCamera(mapW, mapH, viewport)
      fitMode = true
    } else {
      cam = resizeCamera(cam, fitMode, mapW, mapH, viewport)
      if (hasPlayer && !intro && player && followPlayer && player.mode === 'outdoor') {
        cam = clampCamera(
          { cx: player.x, cy: player.y, scale: cam.scale, fitScale: cam.fitScale },
          mapW,
          mapH,
          viewport,
        )
        fitMode = false
      }
    }
    notifyDensity()
    scheduleDraw()
    if (cacheCanvas) scheduleIdleRebuild()
  }

  // ---- 操作API ----------------------------------------------------------
  function fit(): void {
    if (destroyed) return
    if (hasPlayer) {
      cancelIntroOnly()
      markControlsReady()
      followPlayer = false
    }
    cam = fitCamera(mapW, mapH, viewport)
    fitMode = true
    notifyDensity()
    scheduleDraw()
    scheduleIdleRebuild()
  }

  function zoomBy(factor: number, anchor?: Point): void {
    if (destroyed) return
    if (hasPlayer) cancelIntroOnly()
    const a = anchor ?? { x: viewport.width / 2, y: viewport.height / 2 }
    cam = zoomCameraAt(cam, factor, a, mapW, mapH, viewport)
    fitMode = cam.scale <= cam.fitScale * 1.0001
    notifyDensity()
    scheduleDraw()
    scheduleIdleRebuild()
  }

  function setEquipment(on: boolean): void {
    if (destroyed || equipmentOn === on) return
    equipmentOn = on
    if (ctx) {
      if (rebuildCacheNow(desiredTier())) scheduleDraw()
    }
  }

  function setSelected(bid: string | null): void {
    if (destroyed || selectedBid === bid) return
    selectedBid = bid
    scheduleDraw()
  }

  /** Phase 10: ラベル集合を差し替えて即時再描画する（コントローラ再生成・カメラリセットなし）。 */
  function setLabels(labels: { detail: Final25DLabel[]; overview: Final25DLabel[] }): void {
    if (destroyed) return
    currentLabels = labels
    scheduleDraw()
  }

  /** Phase 10: UI障害物など描画外の変化だけでラベル配置を更新する。 */
  function refreshLabels(): void {
    if (destroyed) return
    scheduleDraw()
  }

  /**
   * 指定建物へフォーカスする（detail ズーム以上で屋根BBox中心へ中央寄せ）。
   * すでにより高い倍率ならその倍率を維持し、fit*4 上限に収める。
   * bottomInset > 0（モバイルのボトムシート等で下側が隠れる場合）は、
   * 屋根BBox中心を「隠れていない領域」の中央（水平はビューポート中央）へ配置する。
   * この場合は地図中心のクランプで対象がシート下へ押し戻されないよう、
   * 中心座標は直接計算する（倍率のみ fit〜fit*4 にクランプ）。
   */
  function focusBuilding(bid: string, options?: { bottomInset?: number }): boolean {
    if (destroyed) return false
    const g = geometry.byBid.get(bid)
    if (!g) return false
    if (hasPlayer) {
      cancelIntroOnly()
      markControlsReady()
      followPlayer = false
    }
    const centerX = (g.roofBBox.minX + g.roofBBox.maxX) / 2
    const centerY = (g.roofBBox.minY + g.roofBBox.maxY) / 2
    const fitScale = cam.fitScale
    const requestedScale = Math.max(cam.scale, fitScale * 2.2)
    const rawInset = options?.bottomInset
    const maxInset = Math.max(0, viewport.height - 1)
    const bottomInset =
      typeof rawInset === 'number' && Number.isFinite(rawInset) && rawInset > 0
        ? Math.min(rawInset, maxInset)
        : 0
    if (bottomInset <= 0) {
      const targetScale = Math.min(
        fitScale * FINAL25D_MAX_ZOOM_FACTOR,
        Math.max(fitScale, requestedScale),
      )
      cam = clampCamera(
        { cx: centerX, cy: centerY, scale: targetScale, fitScale },
        mapW,
        mapH,
        viewport,
      )
    } else {
      const scale = Math.min(
        fitScale * FINAL25D_MAX_ZOOM_FACTOR,
        Math.max(fitScale, requestedScale),
      )
      const visibleHeight = Math.max(1, viewport.height - bottomInset)
      const targetScreenY = visibleHeight / 2
      // mapToCanvas(cam, viewport, {x: centerX, y: centerY}) === {x: vw/2, y: targetScreenY}
      const cx = centerX
      const cy = centerY - (targetScreenY - viewport.height / 2) / scale
      cam = { cx, cy, scale, fitScale }
    }
    fitMode = false
    notifyDensity()
    scheduleDraw()
    scheduleIdleRebuild()
    return true
  }

  function getCamera(): Final25DCamera | null {
    return destroyed ? null : { ...cam }
  }

  // ---- ポインタ・タップ・ホイール --------------------------------------
  const pointers = new Map<number, Point>()
  type DragInfo = {
    id: number
    startX: number
    startY: number
    lastX: number
    lastY: number
    startTime: number
    moved: boolean
  }
  type PinchInfo = {
    idA: number
    idB: number
    d0: number
    midX: number
    midY: number
    cam0: Final25DCamera
  }
  let dragInfo: DragInfo | null = null
  let pinchInfo: PinchInfo | null = null

  const pointFromEvent = (e: { clientX: number; clientY: number }): Point => {
    const rect = canvas.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }

  const isPointOnShuttle = (p: Point): boolean => {
    if (shuttleGlbRenderer.getState().state !== 'ready') return false
    const r = shuttleGlbDrawRect(shuttleSnapshot.point, shuttleSnapshot.angle, SHUTTLE_BUS_WIDTH, 1)
    const tl = mapToCanvas(cam, viewport, { x: r.destX, y: r.destY })
    const br = mapToCanvas(cam, viewport, { x: r.destX + r.destW, y: r.destY + r.destH })
    const cx = (tl.x + br.x) / 2
    const cy = (tl.y + br.y) / 2
    const halfW = Math.max((br.x - tl.x) / 2, 22)
    const halfH = Math.max((br.y - tl.y) / 2, 22)
    return Math.abs(p.x - cx) <= halfW && Math.abs(p.y - cy) <= halfH
  }

  const selectAt = (p: Point, shuttleHit: boolean = isPointOnShuttle(p)): void => {
    // バスは屋根・ラベルより優先して選択する（GLB ready 時のみ有効）。
    if (shuttleHit) {
      options.onSelect(null)
      options.onSelectShuttle?.()
      return
    }
    // 屋根（建物形状）をラベルより優先する: ラベルが隣の建物の屋根に重なっても
    // タップした建物自体を選ぶ。屋根に当たらなければ描画済みラベルへフォールバック。
    const mapPt = canvasToMap(cam, viewport, p)
    const hit = picker.pickAtScreen(mapPt.x, mapPt.y)
    if (hit) {
      options.onSelect(hit.bid)
      return
    }
    const labelHit = findPlacedLabelAt(lastPlacedLabels, p)
    if (labelHit?.label.buildingId) {
      options.onSelect(labelHit.label.buildingId)
      return
    }
    options.onSelect(null)
  }

  const handleTap = (p: Point, pointerType: string): void => {
    if (pointerType === 'touch') {
      const now = performance.now()
      if (lastTap && now - lastTap.t <= DOUBLE_TAP_MS && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) <= DOUBLE_TAP_DIST) {
        if (tapTimer !== null) {
          window.clearTimeout(tapTimer)
          tapTimer = null
        }
        lastTap = null
        zoomBy(2, p)
        return
      }
      lastTap = { x: p.x, y: p.y, t: now }
      if (tapTimer !== null) window.clearTimeout(tapTimer)
      // 遅延中にバスが移動してもタップ時点の当たり判定を保持する。
      const shuttleHitAtTap = isPointOnShuttle(p)
      tapTimer = window.setTimeout(() => {
        tapTimer = null
        if (!destroyed) selectAt(p, shuttleHitAtTap)
      }, SINGLE_TAP_DELAY_MS)
      return
    }
    selectAt(p)
  }

  const onPointerDown = (e: PointerEvent): void => {
    if (destroyed) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (hasPlayer) {
      cancelIntroOnly()
      markControlsReady()
      followPlayer = false
    }
    // 直前のシングルタップ待ちを取り消す（ダブルタップ判定用のlastTapは残す）。
    if (tapTimer !== null) {
      window.clearTimeout(tapTimer)
      tapTimer = null
    }
    const pt = pointFromEvent(e)
    pointers.set(e.pointerId, pt)
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // 未実装環境では無視
    }
    if (pointers.size === 1) {
      pinchInfo = null
      dragInfo = {
        id: e.pointerId,
        startX: pt.x,
        startY: pt.y,
        lastX: pt.x,
        lastY: pt.y,
        startTime: performance.now(),
        moved: false,
      }
    } else if (pointers.size === 2) {
      dragInfo = null
      const entries = [...pointers.entries()]
      const a = entries[0][1]
      const b = entries[1][1]
      const d0 = Math.hypot(a.x - b.x, a.y - b.y)
      pinchInfo = {
        idA: entries[0][0],
        idB: entries[1][0],
        d0: Math.max(d0, 1),
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
        cam0: { ...cam },
      }
    }
    scheduleIdleRebuild()
    if (e.cancelable) e.preventDefault()
  }

  const onPointerMove = (e: PointerEvent): void => {
    if (destroyed || !pointers.has(e.pointerId)) return
    const pt = pointFromEvent(e)
    pointers.set(e.pointerId, pt)
    if (pinchInfo && pointers.size >= 2) {
      const a = pointers.get(pinchInfo.idA)
      const b = pointers.get(pinchInfo.idB)
      if (a && b) {
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        const midX = (a.x + b.x) / 2
        const midY = (a.y + b.y) / 2
        const factor = d / pinchInfo.d0
        const fitScale = computeFitScale(mapW, mapH, viewport)
        const scale = Math.min(
          fitScale * FINAL25D_MAX_ZOOM_FACTOR,
          Math.max(fitScale, pinchInfo.cam0.scale * factor),
        )
        const anchorMap = canvasToMap(pinchInfo.cam0, viewport, { x: pinchInfo.midX, y: pinchInfo.midY })
        const cx =
          anchorMap.x -
          (midX - viewport.width / 2) / (scale * FINAL25D_HORIZONTAL_COMPENSATION)
        const cy = anchorMap.y - (midY - viewport.height / 2) / scale
        cam = clampCamera({ cx, cy, scale, fitScale }, mapW, mapH, viewport)
        // 回転ジェスチャーは一切使わない（2点間距離と中点のみ）。
        fitMode = false
        notifyDensity()
        scheduleDraw()
        scheduleIdleRebuild()
      }
      if (e.cancelable) e.preventDefault()
      return
    }
    if (dragInfo && dragInfo.id === e.pointerId) {
      const dx = pt.x - dragInfo.lastX
      const dy = pt.y - dragInfo.lastY
      dragInfo.lastX = pt.x
      dragInfo.lastY = pt.y
      if (Math.hypot(pt.x - dragInfo.startX, pt.y - dragInfo.startY) > 6) dragInfo.moved = true
      if (dx !== 0 || dy !== 0) {
        cam = panCamera(cam, dx, dy, mapW, mapH, viewport)
        fitMode = false
        notifyDensity()
        scheduleDraw()
        scheduleIdleRebuild()
      }
      if (e.cancelable) e.preventDefault()
    }
  }

  const onPointerEnd = (e: PointerEvent, cancelled: boolean): void => {
    if (destroyed) return
    const hadPinch = pinchInfo !== null
    pointers.delete(e.pointerId)
    try {
      canvas.releasePointerCapture(e.pointerId)
    } catch {
      // 未実装環境では無視
    }
    if (hadPinch) {
      if (pointers.size >= 2) {
        pinchInfo = null
      } else if (pointers.size === 1) {
        const [id, pt] = [...pointers.entries()][0]
        pinchInfo = null
        dragInfo = {
          id,
          startX: pt.x,
          startY: pt.y,
          lastX: pt.x,
          lastY: pt.y,
          startTime: performance.now(),
          moved: true,
        }
      } else {
        pinchInfo = null
        dragInfo = null
      }
      scheduleIdleRebuild()
      return
    }
    if (dragInfo && dragInfo.id === e.pointerId) {
      const d = dragInfo
      dragInfo = null
      scheduleIdleRebuild()
      if (!cancelled) {
        const elapsed = performance.now() - d.startTime
        if (!d.moved && elapsed <= 650) handleTap({ x: d.lastX, y: d.lastY }, e.pointerType)
      }
    }
  }

  const onPointerUp = (e: PointerEvent): void => onPointerEnd(e, false)
  const onPointerCancel = (e: PointerEvent): void => {
    onPointerEnd(e, true)
    if (tapTimer !== null) {
      window.clearTimeout(tapTimer)
      tapTimer = null
    }
  }

  const onWheel = (e: WheelEvent): void => {
    if (destroyed) return
    if (e.cancelable) e.preventDefault()
    if (hasPlayer) {
      cancelIntroOnly()
      markControlsReady()
      followPlayer = false
    }
    const pt = pointFromEvent(e)
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? viewport.height : 1
    const factor = Math.max(0.2, Math.min(5, Math.exp(-e.deltaY * unit * 0.0015)))
    cam = zoomCameraAt(cam, factor, pt, mapW, mapH, viewport)
    fitMode = cam.scale <= cam.fitScale * 1.0001
    notifyDensity()
    scheduleDraw()
    scheduleIdleRebuild()
  }

  const onResize = (): void => resize()

  const onPlayerKeyDown = (e: KeyboardEvent): void => {
    if (destroyed || !hasPlayer || paused) return
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (isPlayerTypingTarget(e.target)) return
    const actionKey = normalizeActionKey(e.key)
    if (actionKey) {
      if (isInteractiveElement(e.target)) return
      if (e.repeat) return
      e.preventDefault()
      triggerInteraction()
      return
    }
    const key = normalizePlayerKey(e.key)
    if (!key) return
    if (player?.mode === 'indoor') {
      e.preventDefault()
      return
    }
    e.preventDefault()
    heldKeys.add(key)
    finishIntroForInput()
    followPlayer = true
    scheduleDraw()
  }

  const onPlayerKeyUp = (e: KeyboardEvent): void => {
    if (destroyed || !hasPlayer) return
    const key = normalizePlayerKey(e.key)
    if (!key) return
    const typing = isPlayerTypingTarget(e.target)
    const modified = e.ctrlKey || e.metaKey || e.altKey
    if (!typing && !modified) e.preventDefault()
    if (!heldKeys.delete(key)) return
    if (paused) return
    const input = collectInput()
    if (input.dx === 0 && input.dy === 0) {
      stopInputMovement(performance.now())
    }
  }

  const onPlayerBlur = (): void => {
    if (destroyed || !hasPlayer) return
    heldKeys.clear()
    externalDir = { dx: 0, dy: 0 }
    stopInputMovement(performance.now())
  }

  const onPlayerVisibilityChange = (): void => {
    if (destroyed || !hasPlayer) return
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') return
    heldKeys.clear()
    externalDir = { dx: 0, dy: 0 }
    stopInputMovement(performance.now())
  }

  const onShuttleVisibilityChange = (): void => {
    if (destroyed) return
    // 非表示時は次フレーム以降 tickShuttle が継続しない。再表示時は時計をリセットして再開する。
    shuttleLastFrameTime = null
    if (!shuttleReducedMotion && !isShuttleHidden()) scheduleDraw()
  }

  const onShuttleReducedMotionChange = (e: MediaQueryListEvent): void => {
    if (destroyed) return
    shuttleReducedMotion = Boolean(e?.matches ?? shuttleReducedQuery?.matches)
    shuttleLastFrameTime = null
    if (!shuttleReducedMotion && !isShuttleHidden()) scheduleDraw()
  }

  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', onPointerCancel)
  canvas.addEventListener('wheel', onWheel, { passive: false })
  window.addEventListener('resize', onResize)
  window.addEventListener('orientationchange', onResize)
  if (hasPlayer) {
    window.addEventListener('keydown', onPlayerKeyDown)
    window.addEventListener('keyup', onPlayerKeyUp)
    window.addEventListener('blur', onPlayerBlur)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onPlayerVisibilityChange)
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onShuttleVisibilityChange)
  }
  if (shuttleReducedQuery) {
    if (typeof shuttleReducedQuery.addEventListener === 'function') {
      shuttleReducedQuery.addEventListener('change', onShuttleReducedMotionChange)
    } else if (typeof shuttleReducedQuery.addListener === 'function') {
      shuttleReducedQuery.addListener(onShuttleReducedMotionChange)
    }
  }
  const visualViewport = (
    window as unknown as {
      visualViewport?: {
        addEventListener: (t: string, l: () => void) => void
        removeEventListener: (t: string, l: () => void) => void
      }
    }
  ).visualViewport
  if (visualViewport && typeof visualViewport.addEventListener === 'function') {
    visualViewport.addEventListener('resize', onResize)
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
  if (ro) ro.observe(container)

  // 初期化：サイズ確定 → 初期キャッシュ（全体表示のfit）→ 描画予約
  resize()
  if (ctx) rebuildCacheNow(desiredTier())
  if (hasPlayer) initPlayer()
  scheduleDraw()

  function destroy(): void {
    if (destroyed) return
    destroyed = true
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointermove', onPointerMove)
    canvas.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('pointercancel', onPointerCancel)
    canvas.removeEventListener('wheel', onWheel)
    window.removeEventListener('resize', onResize)
    window.removeEventListener('orientationchange', onResize)
    if (hasPlayer) {
      window.removeEventListener('keydown', onPlayerKeyDown)
      window.removeEventListener('keyup', onPlayerKeyUp)
      window.removeEventListener('blur', onPlayerBlur)
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onPlayerVisibilityChange)
      }
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onShuttleVisibilityChange)
    }
    if (shuttleReducedQuery) {
      if (typeof shuttleReducedQuery.removeEventListener === 'function') {
        shuttleReducedQuery.removeEventListener('change', onShuttleReducedMotionChange)
      } else if (typeof shuttleReducedQuery.removeListener === 'function') {
        shuttleReducedQuery.removeListener(onShuttleReducedMotionChange)
      }
    }
    shuttleLastFrameTime = null
    shuttleGlbRenderer.dispose()
    if (visualViewport && typeof visualViewport.removeEventListener === 'function') {
      visualViewport.removeEventListener('resize', onResize)
    }
    if (ro) ro.disconnect()
    if (rafId !== null) {
      if (rafSource === 'raf' && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId)
      else window.clearTimeout(rafId)
      rafId = null
    }
    if (idleTimer !== null) {
      window.clearTimeout(idleTimer)
      idleTimer = null
    }
    if (tapTimer !== null) {
      window.clearTimeout(tapTimer)
      tapTimer = null
    }
    pointers.clear()
    dragInfo = null
    pinchInfo = null
    lastTap = null
    lastPlacedLabels = []
    currentLabels = { detail: [], overview: [] }
    heldKeys.clear()
    externalDir = { dx: 0, dy: 0 }
    intro = null
    player = null
    walkGrid = null
    reachableMask = null
    followPlayer = false
    paused = false
    lastStepTime = null
    walkAnimTime = 0
    lastNotifiedPlayer = null
    interaction = { kind: 'none' }
    lastNotifiedInteractionKey = null
    transitionLock = false
    releaseCache()
  }

  return {
    fit,
    zoomBy,
    setEquipment,
    setSelected,
    setLabels,
    refreshLabels,
    focusBuilding,
    getCamera,
    setPaused,
    setExternalDirection,
    centerOnPlayer,
    exitBuilding,
    triggerInteraction,
    getInteractionInfo,
    getPlayerState,
    getShuttleState,
    destroy,
  }
}
