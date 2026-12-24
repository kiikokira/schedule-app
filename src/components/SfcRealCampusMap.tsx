// Phase 25: real SFC aerial-photo map + first-person walking mode.
// Uses the existing 2.5D map data, walk grid (32px entrance constraint, spawn
// reachable mask), entrance catalog and indoor maps. New geospatial assets are
// local GSI aerial/DEM derived files; Blender GLB buildings are estimates.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import SfcDpad from './SfcDpad'
import SfcFinal25DIndoorMap from './SfcFinal25DIndoorMap'
import SfcFirstPersonScene from './SfcFirstPersonScene'
import {
  loadFinal25DMapData,
  type Final25DMapData,
} from '../lib/sfcFinal25DData'
import { FINAL25D_ENTRANCES } from '../lib/sfcFinal25DEntrances'
import {
  FINAL25D_ENTRANCE_INTERACTION_RADIUS,
  getInteractionInfo,
  resolveReachableEntranceAccessPoint,
  triggerPlayerInteraction,
  type Final25DInteractionInfo,
} from '../lib/sfcFinal25DFacilities'
import {
  createFinal25DPlayerState,
  resolveFinal25DSpawn,
  type Final25DPlayerState,
  type Final25DWalkGrid,
} from '../lib/sfcFinal25DPlayer'
import {
  computeFinal25DReachableMask,
  createFinal25DEnhancedWalkGrid,
} from '../lib/sfcFinal25DEnhancedWalk'
import { getFinal25DIndoorMap } from '../lib/sfcFinal25DIndoorMaps'
import { planeToScreen } from '../lib/sfcFinal25DProjection'
import {
  planeToLatLon,
  planeToLocalMeters,
  type TerrainGridData,
} from '../lib/sfcAerialGeo'
import {
  AERIAL_FIT_PADDING,
  aerialLabelDensity,
  aerialLocalToCanvas,
  buildAerialBuildingLabels,
  buildAerialEntranceMarkers,
  clampAerialView,
  fitAerialView,
  initialAerialView,
  loadAerialImage,
  loadAerialManifest,
  loadAerialTerrain,
  panAerialView,
  zoomAerialViewAt,
  type AerialManifest,
  type AerialView,
} from '../lib/sfcAerialMap'
import {
  applyFirstPersonLook,
  screenToPlaneXY,
  stepFirstPersonMovement,
  yawTowardPlanePoint,
  type FirstPersonCamera,
} from '../lib/sfcFirstPersonController'
import {
  PHASE29_START_LOCAL,
  phase29StartScreenPoint,
} from '../lib/sfcPhase29Assets'
import { loadSharedPlayerState, saveSharedPlayerState } from '../lib/sfcFinal25DModeBridge'
import { searchBuildings } from '../lib/sfcBuildingSearch'
import { getBuildingMasterEntry } from '../lib/sfcBuildingMaster'

export type SfcRealCampusMode = 'aerial' | 'firstperson'

type Props = { initialMode?: SfcRealCampusMode }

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
  fontSize: 13,
  cursor: 'pointer',
  touchAction: 'manipulation',
}

function navigateSfcMap(sfcmap: string, extra?: Record<string, string>): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('sfcmap', sfcmap)
  if (extra) for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v)
  window.location.assign(url.toString())
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  const tag = el.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true
}

function formatInteraction(
  interaction: Final25DInteractionInfo,
  player: Final25DPlayerState | null,
): { line: string; action: '入館' | '退出' | null; detail: string } {
  if (interaction.kind === 'entrance') {
    return {
      line: `入口: ${interaction.buildingName}（未確認・候補）`,
      action: '入館',
      detail: `${interaction.entranceId} / ${interaction.buildingId}`,
    }
  }
  if (interaction.kind === 'indoor') {
    return {
      line: `屋内: ${interaction.buildingName}`,
      action: interaction.exitAvailable ? '退出' : null,
      detail: interaction.exitAvailable ? '退出可能（安全な屋外地点へ）' : '退出不可（安全地点なし）',
    }
  }
  if (player?.mode === 'indoor') {
    return { line: '屋内', action: null, detail: '退出不可' }
  }
  return {
    line: '入口: 近くに確認済み入口候補なし',
    action: null,
    detail: '32px以内の入口候補のみ操作可能',
  }
}

export default function SfcRealCampusMap({ initialMode = 'aerial' }: Props) {
  const [mode, setMode] = useState<SfcRealCampusMode>(initialMode)
  const [data, setData] = useState<Final25DMapData | null>(null)
  const [manifest, setManifest] = useState<AerialManifest | null>(null)
  const [terrain, setTerrain] = useState<TerrainGridData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [player, setPlayer] = useState<Final25DPlayerState | null>(null)
  const [interaction, setInteraction] = useState<Final25DInteractionInfo>({ kind: 'none' })
  const [camera, setCamera] = useState<FirstPersonCamera>({ yaw: 0, pitch: 0 })
  const [equipmentOn, setEquipmentOn] = useState(false)
  const [showCandidateLabels, setShowCandidateLabels] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedBid, setSelectedBid] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [sceneReady, setSceneReady] = useState(false)
  const [sceneError, setSceneError] = useState<string | null>(null)
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.innerWidth < 900,
  )
  const [isShortViewport, setIsShortViewport] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.innerHeight < 520,
  )
  const [viewport, setViewport] = useState({ width: 1, height: 1 })
  const [view, setView] = useState<AerialView | null>(null)
  const [fullImage, setFullImage] = useState<HTMLImageElement | null>(null)
  const [detailImage, setDetailImage] = useState<HTMLImageElement | null>(null)
  const [imageError, setImageError] = useState<string | null>(null)

  const playerRef = useRef<Final25DPlayerState | null>(null)
  const cameraRef = useRef<FirstPersonCamera>({ yaw: 0, pitch: 0 })
  const padRef = useRef({ dx: 0, dy: 0 })
  const gridRef = useRef<Final25DWalkGrid | null>(null)
  const maskRef = useRef<Uint8Array | null>(null)
  const viewRef = useRef<AerialView | null>(null)
  const viewportRef = useRef(viewport)
  const mapAreaRef = useRef<HTMLDivElement | null>(null)
  const aerialCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinchRef = useRef<{ dist: number; cx: number; cy: number } | null>(null)
  const lastPinchCenterRef = useRef<{ x: number; y: number } | null>(null)
  const lastSaveRef = useRef(0)
  const lastNotifyRef = useRef(0)
  const notifyTimerRef = useRef<number | null>(null)
  const modeRef = useRef(mode)
  modeRef.current = mode
  viewRef.current = view
  viewportRef.current = viewport
  playerRef.current = player ?? playerRef.current
  cameraRef.current = camera

  const compactControls = isMobile && isShortViewport

  // Full-screen map modes should not leave the underlying page scrollbar visible.
  useEffect(() => {
    if (typeof document === 'undefined') return
    const prevBody = document.body.style.overflow
    const prevHtml = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevBody
      document.documentElement.style.overflow = prevHtml
    }
  }, [])

  // ---- load base data ----
  useEffect(() => {
    let cancelled = false
    Promise.all([loadFinal25DMapData(), loadAerialManifest(), loadAerialTerrain()])
      .then(([map, man, ter]) => {
        if (cancelled) return
        const grid = createFinal25DEnhancedWalkGrid(map)
        const spawn = resolveFinal25DSpawn(map, grid)
        const mask = computeFinal25DReachableMask(grid, spawn)
        const searchParams = new URLSearchParams(window.location.search)
        const bridgeEnabled = searchParams.get('bridge') === '1'
        const bridged = bridgeEnabled ? loadSharedPlayerState() : null
        let initial = createFinal25DPlayerState(map, grid, bridged ? { initial: bridged } : undefined)
        // Phase29: optional deep-link start on the lower landing of the dedicated
        // main-front staircase scene, facing west/up the stairs. Normal URLs are
        // completely unchanged.
        if (searchParams.get('phase29') === '1') {
          const targetScreen = phase29StartScreenPoint(map.meta.projection.params)
          const landing = grid.nearestWalkablePoint(targetScreen.x, targetScreen.y, 120) ?? {
            x: targetScreen.x,
            y: targetScreen.y,
          }
          initial = {
            ...initial,
            mode: 'outdoor',
            buildingId: null,
            currentEntranceId: null,
            currentExitId: null,
            indoorMapState: 'not_verified',
            transitionState: 'idle',
            x: landing.x,
            y: landing.y,
            moving: false,
            spawned: true,
          }
          const startCamera = { yaw: PHASE29_START_LOCAL.yaw, pitch: PHASE29_START_LOCAL.pitch }
          cameraRef.current = startCamera
          setCamera(startCamera)
        }
        gridRef.current = grid
        maskRef.current = mask
        playerRef.current = initial
        setPlayer(initial)
        setInteraction(
          getInteractionInfo(initial, FINAL25D_ENTRANCES, grid, FINAL25D_ENTRANCE_INTERACTION_RADIUS, mask),
        )
        setData(map)
        setManifest(man)
        setTerrain(ter)
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : 'Phase 25 データの読み込みに失敗しました')
      })
    return () => {
      cancelled = true
    }
  }, [])

  // load full aerial image
  useEffect(() => {
    if (!manifest) return
    let cancelled = false
    loadAerialImage(manifest.image.full)
      .then((img) => {
        if (!cancelled) setFullImage(img)
      })
      .catch((e: unknown) => {
        if (!cancelled) setImageError(e instanceof Error ? e.message : '航空写真の読み込みに失敗しました')
      })
    return () => {
      cancelled = true
    }
  }, [manifest])

  // lazy-load detail image only when aerial view is zoomed in
  const zoomedIn = !!(view && manifest && view.scale > view.fitScale * 1.35)
  useEffect(() => {
    if (!manifest || !zoomedIn || detailImage) return
    let cancelled = false
    loadAerialImage(manifest.image.campusDetail)
      .then((img) => {
        if (!cancelled) setDetailImage(img)
      })
      .catch(() => {
        // detail is optional; full mosaic remains usable
      })
    return () => {
      cancelled = true
    }
  }, [manifest, zoomedIn, detailImage])

  // viewport / responsive
  useEffect(() => {
    const update = (): void => {
      setIsMobile(window.innerWidth < 900)
      setIsShortViewport(window.innerHeight < 520)
      const el = mapAreaRef.current
      const next = {
        width: Math.max(1, el?.clientWidth ?? window.innerWidth),
        height: Math.max(1, el?.clientHeight ?? window.innerHeight),
      }
      setViewport(next)
      if (manifest) {
        setView((prev) => {
          if (!prev) {
            return initialAerialView(
              manifest.image.full.localBounds,
              manifest.image.campusDetail.localBounds,
              next,
            )
          }
          const wasFullFit = Math.abs(prev.scale - fitAerialView(manifest.image.full.localBounds, viewportRef.current).fitScale) < 1e-6
          if (wasFullFit) return fitAerialView(manifest.image.full.localBounds, next)
          const clamped = clampAerialView(prev, manifest.image.full.localBounds, next)
          return { ...clamped, fitScale: fitAerialView(manifest.image.full.localBounds, next).fitScale }
        })
      }
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    const el = mapAreaRef.current
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(update) : null
    if (el && ro) ro.observe(el)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      ro?.disconnect()
    }
  }, [manifest])

  // cleanup trailing notify timer + persist player on unmount
  useEffect(() => {
    return () => {
      if (notifyTimerRef.current !== null) window.clearTimeout(notifyTimerRef.current)
      if (playerRef.current) saveSharedPlayerState(playerRef.current)
    }
  }, [])

  const refreshInteraction = useCallback((state: Final25DPlayerState) => {
    const grid = gridRef.current
    if (!grid) return
    setInteraction(
      getInteractionInfo(
        state,
        FINAL25D_ENTRANCES,
        grid,
        FINAL25D_ENTRANCE_INTERACTION_RADIUS,
        maskRef.current ?? undefined,
      ),
    )
  }, [])

  const commitPlayer = useCallback(
    (next: Final25DPlayerState) => {
      playerRef.current = next
      setPlayer(next)
      refreshInteraction(next)
      const now = performance.now()
      if (now - lastSaveRef.current > 400) {
        lastSaveRef.current = now
        saveSharedPlayerState(next)
      }
    },
    [refreshInteraction],
  )

  // scene calls this every moved frame; throttle React updates for mobile.
  const handleScenePlayerChange = useCallback(
    (next: Final25DPlayerState) => {
      playerRef.current = next
      const now = performance.now()
      const apply = (): void => {
        lastNotifyRef.current = performance.now()
        if (playerRef.current) {
          setPlayer(playerRef.current)
          refreshInteraction(playerRef.current)
        }
        if (playerRef.current && performance.now() - lastSaveRef.current > 600) {
          lastSaveRef.current = performance.now()
          saveSharedPlayerState(playerRef.current)
        }
      }
      if (now - lastNotifyRef.current > 90) {
        apply()
      } else if (notifyTimerRef.current === null) {
        notifyTimerRef.current = window.setTimeout(() => {
          notifyTimerRef.current = null
          apply()
        }, 90)
      }
    },
    [refreshInteraction],
  )

  const handleCameraChange = useCallback((next: FirstPersonCamera) => {
    cameraRef.current = next
    setCamera(next)
  }, [])

  const persistAndSwitchMode = useCallback(
    (next: SfcRealCampusMode) => {
      if (playerRef.current) saveSharedPlayerState(playerRef.current)
      if (next === modeRef.current) return
      setMenuOpen(false)
      setListOpen(false)
      setSelectedBid(null)
      setSceneReady(false)
      setSceneError(null)
      if (next === 'aerial') {
        // restore/north-up aerial view centered on the player
        const grid = gridRef.current
        const map = data
        if (grid && map && manifest) {
          const p = playerRef.current
          if (p) {
            const plane = screenToPlaneXY(p.x, p.y, map.meta.projection.params)
            const local = planeToLocalMeters(plane.x, plane.y)
            const bounds = manifest.image.full.localBounds
            const fit = fitAerialView(bounds, viewportRef.current)
            setView(
              clampAerialView(
                { centerEast: local.east, centerNorth: local.north, scale: Math.max(fit.scale, fit.fitScale * 2.2), fitScale: fit.fitScale },
                bounds,
                viewportRef.current,
              ),
            )
          }
        }
      }
      setMode(next)
    },
    [data, manifest],
  )

  const handleBack = useCallback(() => {
    if (playerRef.current) saveSharedPlayerState(playerRef.current)
    navigateSfcMap('final25d', { bridge: '1' })
  }, [])

  const handleInteract = useCallback(() => {
    const state = playerRef.current
    const grid = gridRef.current
    if (!state || !grid) return
    const result = triggerPlayerInteraction(state, FINAL25D_ENTRANCES, grid, {
      reachableMask: maskRef.current ?? undefined,
    })
    if (result.changed) {
      commitPlayer(result.state)
      setInteraction(result.interaction)
      setSceneReady(true)
      setMenuOpen(false)
    } else {
      setInteraction(result.interaction)
    }
  }, [commitPlayer])

  const centerOnPlayer = useCallback(() => {
    if (!data || !manifest || !playerRef.current) return
    const plane = screenToPlaneXY(playerRef.current.x, playerRef.current.y, data.meta.projection.params)
    const local = planeToLocalMeters(plane.x, plane.y)
    const bounds = manifest.image.full.localBounds
    const current = viewRef.current ?? fitAerialView(bounds, viewportRef.current)
    const fit = fitAerialView(bounds, viewportRef.current)
    setView(
      clampAerialView(
        {
          centerEast: local.east,
          centerNorth: local.north,
          scale: Math.max(current.scale, fit.fitScale * 2.4),
          fitScale: fit.fitScale,
        },
        bounds,
        viewportRef.current,
      ),
    )
  }, [data, manifest])

  const fitAll = useCallback(() => {
    if (!manifest) return
    setView(fitAerialView(manifest.image.full.localBounds, viewportRef.current, AERIAL_FIT_PADDING))
  }, [manifest])

  const zoomBy = useCallback(
    (factor: number) => {
      if (!manifest) return
      const current = viewRef.current
      if (!current) return
      const anchor = { x: viewportRef.current.width / 2, y: viewportRef.current.height / 2 }
      setView(zoomAerialViewAt(current, factor, anchor, manifest.image.full.localBounds, viewportRef.current))
    },
    [manifest],
  )

  const teleportToBuilding = useCallback(
    (bid: string, enterFirstPerson: boolean) => {
      const map = data
      const grid = gridRef.current
      const mask = maskRef.current
      if (!map || !grid || !mask) return
      const building = map.buildings.find((b) => b.bid === bid)
      if (!building) return
      const pts = building.planeFootprint.flat()
      if (pts.length === 0) return
      const centroidPlane = {
        x: pts.reduce((s, p) => s + p[0], 0) / pts.length,
        y: pts.reduce((s, p) => s + p[1], 0) / pts.length,
      }
      let accessPoint: { x: number; y: number } | null = null
      for (const entrance of FINAL25D_ENTRANCES.entrances) {
        if (entrance.buildingId !== bid) continue
        accessPoint = resolveReachableEntranceAccessPoint(
          entrance,
          grid,
          mask,
          FINAL25D_ENTRANCE_INTERACTION_RADIUS,
          FINAL25D_ENTRANCES,
        )
        if (accessPoint) break
      }
      if (!accessPoint) {
        const centroidScreen = planeToScreen(centroidPlane.x, centroidPlane.y, map.meta.projection.params)
        accessPoint = grid.nearestWalkablePoint(centroidScreen.x, centroidScreen.y, 120)
      }
      if (!accessPoint) return
      const current = playerRef.current
      if (!current) return
      const next: Final25DPlayerState = {
        ...current,
        mode: 'outdoor',
        buildingId: null,
        currentEntranceId: null,
        currentExitId: null,
        indoorMapState: 'not_verified',
        transitionState: 'idle',
        x: accessPoint.x,
        y: accessPoint.y,
        moving: false,
        spawned: true,
      }
      const fromPlane = screenToPlaneXY(accessPoint.x, accessPoint.y, map.meta.projection.params)
      const yaw = yawTowardPlanePoint(fromPlane, centroidPlane)
      const nextCam = applyFirstPersonLook({ yaw, pitch: -0.04 }, 0, 0)
      cameraRef.current = nextCam
      setCamera(nextCam)
      commitPlayer(next)
      setSelectedBid(null)
      setListOpen(false)
      if (enterFirstPerson) {
        if (modeRef.current !== 'firstperson') {
          setMode('firstperson')
          setSceneReady(false)
          setSceneError(null)
        }
        setMenuOpen(false)
      } else {
        centerOnPlayer()
      }
    },
    [commitPlayer, centerOnPlayer, data],
  )

  // player marker click on map? list select handles focus.
  useEffect(() => {
    if (!data || !manifest) return
    if (!view) {
      setView(initialAerialView(manifest.image.full.localBounds, manifest.image.campusDetail.localBounds, viewportRef.current))
    }
  }, [data, manifest, view])

  const labels = useMemo(
    () => (data ? buildAerialBuildingLabels(data, showCandidateLabels) : []),
    [data, showCandidateLabels],
  )
  const entranceMarkers = useMemo(() => buildAerialEntranceMarkers(FINAL25D_ENTRANCES), [])
  const listResults = useMemo(() => searchBuildings(query), [query])
  const selectedBuilding = useMemo(
    () => (data && selectedBid ? data.buildings.find((b) => b.bid === selectedBid) ?? null : null),
    [data, selectedBid],
  )
  const selectedMaster = useMemo(
    () => (selectedBid ? getBuildingMasterEntry(selectedBid) : null),
    [selectedBid],
  )
  const indoorMap = useMemo(
    () => (player?.mode === 'indoor' ? getFinal25DIndoorMap(player.buildingId) : null),
    [player?.mode, player?.buildingId],
  )
  const spawnPlane = useMemo(() => (data ? resolveFinal25DSpawn(data) : null), [data])
  const actionInfo = useMemo(() => formatInteraction(interaction, player), [interaction, player])

  // ---- aerial canvas draw ----
  const drawAerial = useCallback(() => {
    const canvas = aerialCanvasRef.current
    if (!canvas || !data || !manifest || !view || !player) return
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
    const w = Math.max(1, viewport.width)
    const h = Math.max(1, viewport.height)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#253226'
    ctx.fillRect(0, 0, w, h)
    const bounds = manifest.image.full.localBounds
    const fullW = (bounds.eastMax - bounds.eastMin) * view.scale
    const fullH = (bounds.northMax - bounds.northMin) * view.scale
    const topLeft = aerialLocalToCanvas(view, viewport, { east: bounds.eastMin, north: bounds.northMax })
    if (fullImage) {
      ctx.imageSmoothingEnabled = true
      ctx.drawImage(fullImage, topLeft.x, topLeft.y, fullW, fullH)
    } else {
      ctx.fillStyle = '#4d6b43'
      ctx.fillRect(topLeft.x, topLeft.y, fullW, fullH)
    }
    if (detailImage && view.scale > view.fitScale * 1.35) {
      const db = manifest.image.campusDetail.localBounds
      const dW = (db.eastMax - db.eastMin) * view.scale
      const dH = (db.northMax - db.northMin) * view.scale
      const dTop = aerialLocalToCanvas(view, viewport, { east: db.eastMin, north: db.northMax })
      ctx.drawImage(detailImage, dTop.x, dTop.y, dW, dH)
    }
    const density = aerialLabelDensity(view, bounds, viewport)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const playerPlane = screenToPlaneXY(player.x, player.y, data.meta.projection.params)
    const playerLocal = planeToLocalMeters(playerPlane.x, playerPlane.y)
    const playerScreen = aerialLocalToCanvas(view, viewport, playerLocal)
    // Entrance markers (candidate) when equipment/guide toggle is ON.
    if (equipmentOn) {
      for (const m of entranceMarkers) {
        const p = aerialLocalToCanvas(view, viewport, { east: m.east, north: m.north })
        if (p.x < -10 || p.x > w + 10 || p.y < -10 || p.y > h + 10) continue
        ctx.beginPath()
        ctx.arc(p.x, p.y, m.usable ? 4 : 2.5, 0, Math.PI * 2)
        ctx.fillStyle = m.status === 'confirmed' ? '#22c55e' : '#f59e0b'
        ctx.fill()
        ctx.lineWidth = 1
        ctx.strokeStyle = 'rgba(15,23,42,0.85)'
        ctx.stroke()
      }
    }
    // Spawn marker
    if (spawnPlane) {
      const spawnScreen = planeToScreen(spawnPlane.x, spawnPlane.y, data.meta.projection.params)
      const spPlane = screenToPlaneXY(spawnScreen.x, spawnScreen.y, data.meta.projection.params)
      const spLocal = planeToLocalMeters(spPlane.x, spPlane.y)
      const sp = aerialLocalToCanvas(view, viewport, spLocal)
      ctx.beginPath()
      ctx.arc(sp.x, sp.y, 7, 0, Math.PI * 2)
      ctx.strokeStyle = '#7dd3fc'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = 'rgba(125,211,252,0.22)'
      ctx.fill()
    }
    // Labels with greedy overlap avoidance.
    const placed: { x1: number; y1: number; x2: number; y2: number }[] = []
    const sortedLabels = [...labels].sort((a, b) => a.priority - b.priority || a.buildingId.localeCompare(b.buildingId))
    let drawnLabels = 0
    for (const label of sortedLabels) {
      const show =
        showCandidateLabels ||
        label.priority <= 1 ||
        density === 'detail' ||
        label.showingCandidateName
      if (!show) continue
      const p = aerialLocalToCanvas(view, viewport, { east: label.east, north: label.north })
      if (p.x < -40 || p.x > w + 40 || p.y < 10 || p.y > h - 10) continue
      const fontSize = density === 'detail' ? 12 : 11
      ctx.font = `700 ${fontSize}px "Yu Gothic", "Yu Gothic UI", Meiryo, system-ui, sans-serif`
      const textW = ctx.measureText(label.text).width
      const box = { x1: p.x - textW / 2 - 6, y1: p.y - 10, x2: p.x + textW / 2 + 6, y2: p.y + 10 }
      if (placed.some((b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2))) continue
      placed.push(box)
      ctx.globalAlpha = 0.9
      ctx.fillStyle = selectedBid === label.buildingId ? '#facc15' : 'rgba(15,23,42,0.82)'
      if (typeof ctx.roundRect === 'function') {
        ctx.beginPath()
        ctx.roundRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1, 5)
        ctx.fill()
      } else {
        ctx.fillRect(box.x1, box.y1, box.x2 - box.x1, box.y2 - box.y1)
      }
      ctx.globalAlpha = 1
      ctx.fillStyle = selectedBid === label.buildingId ? '#111827' : '#ffffff'
      ctx.fillText(label.text, p.x, p.y)
      drawnLabels += 1
    }
    // Player marker/arrow (camera yaw in aerial mode indicates heading; north-up).
    ctx.save()
    ctx.translate(playerScreen.x, playerScreen.y)
    const heading = modeRef.current === 'firstperson' ? cameraRef.current.yaw : cameraRef.current.yaw
    ctx.rotate(heading)
    ctx.beginPath()
    ctx.arc(0, 0, 12, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(250,204,21,0.22)'
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(0, -12)
    ctx.lineTo(8, 8)
    ctx.lineTo(0, 4)
    ctx.lineTo(-8, 8)
    ctx.closePath()
    ctx.fillStyle = '#facc15'
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = '#111827'
    ctx.stroke()
    ctx.restore()
    ctx.font = '800 11px "Yu Gothic", Meiryo, system-ui, sans-serif'
    ctx.fillStyle = '#fef9c3'
    ctx.strokeStyle = 'rgba(15,23,42,0.9)'
    ctx.lineWidth = 3
    const tag = `PLAYER`
    const tx = Math.max(18, Math.min(w - 18, playerScreen.x))
    const ty = Math.max(16, Math.min(h - 16, playerScreen.y - 22))
    ctx.strokeText(tag, tx, ty)
    ctx.fillText(tag, tx, ty)
    // expose read-only debug info for CDP verification
    if (typeof window !== 'undefined') {
      const wdw = window as unknown as { __sfcPhase25Debug?: Record<string, unknown> }
      const sampleLabel = labels.find((l) => l.buildingId === 'B074')
      const sampleLabelScreen = sampleLabel
        ? aerialLocalToCanvas(view, viewport, { east: sampleLabel.east, north: sampleLabel.north })
        : null
      wdw.__sfcPhase25Debug = {
        mode: modeRef.current,
        viewScale: view.scale,
        fitScale: view.fitScale,
        viewCenterEast: view.centerEast,
        viewCenterNorth: view.centerNorth,
        labelCountDrawn: drawnLabels,
        totalBuildingLabels: labels.length,
        playerCanvas: { x: Math.round(playerScreen.x), y: Math.round(playerScreen.y) },
        sampleLabelScreen: sampleLabelScreen ? { x: Math.round(sampleLabelScreen.x), y: Math.round(sampleLabelScreen.y) } : null,
        playerPlane: playerPlane,
        playerLocal: playerLocal,
        playerLatLon: planeToLatLon(playerPlane.x, playerPlane.y),
        georefRmseMeters: manifest.georeference.rmseMeters,
        aerialImageLoaded: !!fullImage,
        detailImageLoaded: !!detailImage,
        candidateNameMode: showCandidateLabels,
        aerialAttribution: manifest.aerialSource.attribution,
      }
    }
  }, [
    data,
    manifest,
    view,
    player,
    viewport,
    fullImage,
    detailImage,
    labels,
    entranceMarkers,
    equipmentOn,
    spawnPlane,
    selectedBid,
    showCandidateLabels,
  ])

  useEffect(() => {
    drawAerial()
  }, [drawAerial])

  useEffect(() => {
    if (mode !== 'aerial') return
    const canvas = aerialCanvasRef.current
    if (!canvas) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const man = manifest
      const current = viewRef.current
      if (!man || !current) return
      const rect = canvas.getBoundingClientRect()
      const anchor = { x: e.clientX - rect.left, y: e.clientY - rect.top }
      const factor = e.deltaY > 0 ? 1 / 1.25 : 1.25
      setView(zoomAerialViewAt(current, factor, anchor, man.image.full.localBounds, viewportRef.current))
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [mode, manifest])

  // aerial player movement loop (WASD/arrows/D-pad) using same safe movement math as first-person
  useEffect(() => {
    if (mode !== 'aerial' || !data || !manifest) return
    const grid = gridRef.current
    if (!grid) return
    const keys = new Set<string>()
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isTypingTarget(e.target)) return
      const k = e.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault()
        keys.add(k)
      }
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      keys.delete(e.key.toLowerCase())
    }
    const onBlur = (): void => keys.clear()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    let raf = 0
    let last = performance.now()
    const loop = (now: number): void => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      const state = playerRef.current
      const v = viewRef.current
      if (!state || !v) return
      if (listOpen || selectedBid || menuOpen) return
      let forward = 0
      let strafe = 0
      if (keys.has('w') || keys.has('arrowup')) forward += 1
      if (keys.has('s') || keys.has('arrowdown')) forward -= 1
      if (keys.has('d') || keys.has('arrowright')) strafe += 1
      if (keys.has('a') || keys.has('arrowleft')) strafe -= 1
      const pad = padRef.current
      if (pad && (Math.abs(pad.dx) > 0.03 || Math.abs(pad.dy) > 0.03)) {
        strafe += Math.max(-1, Math.min(1, pad.dx))
        forward += Math.max(-1, Math.min(1, -pad.dy))
      }
      if (forward === 0 && strafe === 0) return
      const res = stepFirstPersonMovement(state, { yaw: 0, pitch: 0 }, { forward, strafe }, dt, grid, data)
      if (res.moved) {
        playerRef.current = res.state
        setPlayer(res.state)
        refreshInteraction(res.state)
        const plane = screenToPlaneXY(res.state.x, res.state.y, data.meta.projection.params)
        const local = planeToLocalMeters(plane.x, plane.y)
        setView((prev) =>
          prev
            ? clampAerialView(
                { ...prev, centerEast: local.east, centerNorth: local.north },
                manifest.image.full.localBounds,
                viewportRef.current,
              )
            : prev,
        )
      }
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, data, manifest, listOpen, selectedBid, menuOpen])

  // keyboard global: Enter interaction, Escape menu
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isTypingTarget(e.target)) return
      if (e.key === 'Enter') {
        if (!listOpen && !selectedBid && !menuOpen) {
          e.preventDefault()
          handleInteract()
        }
      } else if (e.key === 'Escape') {
        if (mode === 'firstperson') {
          setMenuOpen((v) => !v)
        } else if (listOpen) {
          setListOpen(false)
        } else if (selectedBid) {
          setSelectedBid(null)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleInteract, listOpen, selectedBid, menuOpen, mode])

  // ---- aerial pointer pan/pinch ----
  const onAerialPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.cancelable) e.preventDefault()
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // ignore
    }
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()]
      pinchRef.current = {
        dist: Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y),
        cx: (pts[0]!.x + pts[1]!.x) / 2,
        cy: (pts[0]!.y + pts[1]!.y) / 2,
      }
      lastPinchCenterRef.current = { x: pinchRef.current.cx, y: pinchRef.current.cy }
    }
  }
  const onAerialPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (!pointersRef.current.has(e.pointerId)) return
    if (e.cancelable) e.preventDefault()
    const prev = pointersRef.current.get(e.pointerId)!
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const man = manifest
    const current = viewRef.current
    if (!man || !current) return
    if (pointersRef.current.size >= 2) {
      const pts = [...pointersRef.current.values()].slice(0, 2)
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y)
      const cx = (pts[0]!.x + pts[1]!.x) / 2
      const cy = (pts[0]!.y + pts[1]!.y) / 2
      if (pinchRef.current && pinchRef.current.dist > 0) {
        const rect = e.currentTarget.getBoundingClientRect()
        const anchor = { x: cx - rect.left, y: cy - rect.top }
        const factor = dist / pinchRef.current.dist
        const lastCenter = lastPinchCenterRef.current
        let next = zoomAerialViewAt(current, factor, anchor, man.image.full.localBounds, viewportRef.current)
        if (lastCenter) {
          next = panAerialView(next, cx - lastCenter.x, cy - lastCenter.y, man.image.full.localBounds, viewportRef.current)
        }
        setView(next)
      }
      pinchRef.current = { dist, cx, cy }
      lastPinchCenterRef.current = { x: cx, y: cy }
      return
    }
    const dx = e.clientX - prev.x
    const dy = e.clientY - prev.y
    if (dx === 0 && dy === 0) return
    setView(panAerialView(current, dx, dy, man.image.full.localBounds, viewportRef.current))
  }
  const onAerialPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    pointersRef.current.delete(e.pointerId)
    if (pointersRef.current.size < 2) {
      pinchRef.current = null
      lastPinchCenterRef.current = null
    }
  }
  const onAerialDoubleClick = (e: ReactMouseEvent<HTMLCanvasElement>): void => {
    const man = manifest
    const current = viewRef.current
    if (!man || !current) return
    const rect = e.currentTarget.getBoundingClientRect()
    const anchor = { x: e.clientX - rect.left, y: e.clientY - rect.top }
    setView(zoomAerialViewAt(current, 1.6, anchor, man.image.full.localBounds, viewportRef.current))
  }

  const scenePaused = listOpen || !!selectedBid || menuOpen || !sceneReady
  const showDpad = isMobile && !listOpen && !selectedBid && !menuOpen && player && (player.mode === 'outdoor' || (player.mode === 'indoor' && indoorMap !== null))
  const yawDeg = ((camera.yaw * 180) / Math.PI).toFixed(1)
  const posLatLon = useMemo(() => {
    if (!data || !player) return null
    const plane = screenToPlaneXY(player.x, player.y, data.meta.projection.params)
    return planeToLatLon(plane.x, plane.y)
  }, [data, player])

  if (loadError) {
    return (
      <div data-testid="sfc-real-error" style={{ position: 'fixed', inset: 0, zIndex: 2000, background: '#0f172a', color: WHITE, display: 'grid', placeItems: 'center', padding: 20, textAlign: 'center' }}>
        <div>
          <div style={{ fontWeight: 800, marginBottom: 12 }}>Phase 25 マップの読み込みに失敗しました</div>
          <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 16 }}>{loadError}</div>
          <button type="button" data-testid="sfc-real-error-back" onClick={handleBack} style={BUTTON_BASE}>2.5Dマップに戻る</button>
        </div>
      </div>
    )
  }

  if (!data || !manifest || !terrain || !player || !view) {
    return (
      <div data-testid="sfc-real-loading" style={{ position: 'fixed', inset: 0, zIndex: 2000, background: '#0f172a', color: WHITE, display: 'grid', placeItems: 'center', fontWeight: 800 }}>
        Phase 25 航空写真・3Dキャンパスを読み込み中…
      </div>
    )
  }

  const panelStyle: CSSProperties = isMobile
    ? {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 30,
        maxHeight: '52%',
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        padding: '12px 14px',
        paddingBottom: 'max(12px, calc(12px + env(safe-area-inset-bottom)))',
        background: '#f8fafc',
        color: '#111827',
        borderTop: `3px solid ${GOLD}`,
        borderRadius: '16px 16px 0 0',
      }
    : {
        position: 'absolute',
        right: 'max(12px, env(safe-area-inset-right))',
        bottom: 'max(12px, calc(12px + env(safe-area-inset-bottom)))',
        zIndex: 30,
        width: 340,
        maxWidth: 'calc(100% - 24px)',
        maxHeight: 'calc(100% - 24px)',
        overflowY: 'auto',
        padding: '12px 14px',
        background: '#f8fafc',
        color: '#111827',
        border: `2px solid ${GOLD}`,
        borderRadius: 14,
      }

  const hudPanelStyle: CSSProperties = {
    position: 'absolute',
    right: 'max(10px, env(safe-area-inset-right))',
    bottom: 'max(10px, calc(10px + env(safe-area-inset-bottom)))',
    zIndex: 12,
    width: compactControls ? 214 : isMobile ? 186 : 248,
    maxWidth: isMobile ? 'calc(100% - 190px)' : 'calc(100% - 24px)',
    padding: compactControls ? '6px 8px' : '8px 10px',
    borderRadius: 12,
    background: 'rgba(15,23,42,0.88)',
    border: `1px solid ${GOLD}`,
    color: WHITE,
    fontSize: 12,
    fontWeight: 700,
    lineHeight: 1.35,
    boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  }

  return (
    <div
      data-testid="sfc-real-campus-screen"
      data-mode={mode}
      data-behavior="phase25-real-campus"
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
          zIndex: 40,
        }}
      >
        <button
          type="button"
          data-testid="sfc-real-back"
          aria-label="2.5Dマップに戻る"
          onClick={handleBack}
          style={{ ...BUTTON_BASE, padding: '6px 10px', fontSize: 13 }}
        >
          ← 戻る
        </button>
        <h1
          data-testid="sfc-real-title"
          style={{
            flex: 1,
            minWidth: 0,
            margin: 0,
            fontSize: isMobile ? 14 : 18,
            fontWeight: 800,
            textAlign: 'center',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {mode === 'aerial' ? 'SFC 航空写真マップ' : 'SFC 一人称マップ'}
        </h1>
        <button
          type="button"
          data-testid="sfc-real-list-toggle"
          aria-expanded={listOpen}
          onClick={() => setListOpen((v) => !v)}
          style={{ ...BUTTON_BASE, padding: '6px 10px', fontSize: 13 }}
        >
          一覧
        </button>
        <button
          type="button"
          data-testid="sfc-real-fit"
          onClick={mode === 'aerial' ? fitAll : centerOnPlayer}
          style={{ ...BUTTON_BASE, padding: '6px 10px', fontSize: 13 }}
        >
          全体表示
        </button>
      </header>

      <div
        ref={mapAreaRef}
        data-testid="sfc-real-map-area"
        data-mode={mode}
        data-player-mode={player.mode}
        data-player-x={Math.round(player.x)}
        data-player-y={Math.round(player.y)}
        data-label-count={labels.length}
        data-view-scale={view.scale}
        data-fit-scale={view.fitScale}
        data-georef-rmse={manifest.georeference.rmseMeters}
        style={{
          position: 'relative',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
          background: '#253226',
          touchAction: listOpen || selectedBid ? 'auto' : 'none',
          overscrollBehavior: 'contain',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        {mode === 'aerial' ? (
          <canvas
            ref={aerialCanvasRef}
            data-testid="sfc-real-aerial-canvas"
            aria-label="SFCキャンパス航空写真マップ。ドラッグで移動、ホイールまたはピンチで拡大縮小、WASDでプレイヤー移動ができます。"
            onPointerDown={onAerialPointerDown}
            onPointerMove={onAerialPointerMove}
            onPointerUp={onAerialPointerUp}
            onPointerCancel={onAerialPointerUp}
            onDoubleClick={onAerialDoubleClick}
            onContextMenu={(e) => e.preventDefault()}
            style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none', cursor: 'grab' }}
          />
        ) : (
          <SfcFirstPersonScene
            mapData={data}
            manifest={manifest}
            terrain={terrain}
            grid={gridRef.current!}
            playerRef={playerRef as unknown as MutableRefObject<Final25DPlayerState>}
            cameraRef={cameraRef}
            padRef={padRef}
            paused={scenePaused}
            onPlayerChange={handleScenePlayerChange}
            onCameraChange={handleCameraChange}
            onReady={() => setSceneReady(true)}
            onError={(msg) => setSceneError(msg)}
          />
        )}

        {/* indoor map overlay (reuses existing Phase 19-24 indoor floor-plan component) */}
        {mode === 'firstperson' && player.mode === 'indoor' && indoorMap ? (
          <div
            data-testid="sfc-real-indoor-overlay"
            data-building-id={player.buildingId}
            style={{ position: 'absolute', inset: 0, zIndex: 11, background: 'rgba(9,17,35,0.55)' }}
          >
            <SfcFinal25DIndoorMap map={indoorMap} padRef={padRef} isMobile={isMobile} compactControls={compactControls} />
          </div>
        ) : null}

        {/* crosshair in first person */}
        {mode === 'firstperson' && player.mode === 'outdoor' ? (
          <div data-testid="sfc-fp-crosshair" aria-hidden="true" style={{ position: 'absolute', left: '50%', top: '50%', width: 18, height: 18, transform: 'translate(-50%,-50%)', pointerEvents: 'none', zIndex: 5 }}>
            <span style={{ position: 'absolute', left: 8, top: 0, width: 2, height: 18, background: 'rgba(255,255,255,0.85)', boxShadow: '0 0 3px rgba(0,0,0,0.8)' }} />
            <span style={{ position: 'absolute', left: 0, top: 8, width: 18, height: 2, background: 'rgba(255,255,255,0.85)', boxShadow: '0 0 3px rgba(0,0,0,0.8)' }} />
          </div>
        ) : null}

        {mode === 'firstperson' && !sceneReady && !sceneError ? (
          <div data-testid="sfc-real-scene-loading" style={{ position: 'absolute', inset: 0, zIndex: 6, display: 'grid', placeItems: 'center', background: 'rgba(15,23,42,0.55)', fontWeight: 800, pointerEvents: 'none' }}>
            3Dキャンパスを構築中…
          </div>
        ) : null}
        {mode === 'firstperson' && sceneError ? (
          <div data-testid="sfc-real-scene-error" style={{ position: 'absolute', left: 12, right: 12, top: 70, zIndex: 15, padding: 10, borderRadius: 10, background: 'rgba(127,29,29,0.9)', color: WHITE, fontSize: 12 }}>
            3D表示を初期化できません: {sceneError}（航空写真モードは利用できます）
          </div>
        ) : null}
        {imageError ? (
          <div data-testid="sfc-real-image-error" style={{ position: 'absolute', left: 12, right: 12, top: 70, zIndex: 15, padding: 8, borderRadius: 8, background: 'rgba(127,29,29,0.9)', fontSize: 12 }}>
            航空写真画像: {imageError}
          </div>
        ) : null}

        {/* top-left toggles */}
        <div
          data-testid="sfc-real-controls"
          style={{ position: 'absolute', top: 'max(10px, env(safe-area-inset-top))', left: 'max(10px, env(safe-area-inset-left))', zIndex: 8, display: 'flex', flexDirection: 'column', gap: 6 }}
        >
          <button
            type="button"
            data-testid="sfc-real-equipment-toggle"
            aria-pressed={equipmentOn}
            onClick={() => setEquipmentOn((v) => !v)}
            style={{ ...BUTTON_BASE, padding: '6px 10px', background: equipmentOn ? GOLD : 'rgba(30,42,90,0.92)', color: equipmentOn ? '#111827' : WHITE, fontSize: 12 }}
          >
            設備・案内: {equipmentOn ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            data-testid="sfc-real-candidate-toggle"
            aria-pressed={showCandidateLabels}
            onClick={() => setShowCandidateLabels((v) => !v)}
            style={{ ...BUTTON_BASE, padding: '6px 10px', background: showCandidateLabels ? '#fde68a' : 'rgba(30,42,90,0.92)', color: showCandidateLabels ? '#111827' : WHITE, fontSize: 12 }}
          >
            候補名: {showCandidateLabels ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* compass */}
        <div
          data-testid="sfc-real-compass"
          aria-label="方位（北）"
          data-yaw-deg={yawDeg}
          style={{ position: 'absolute', top: 'max(10px, env(safe-area-inset-top))', right: 'max(10px, env(safe-area-inset-right))', width: 44, height: 44, borderRadius: '50%', background: 'rgba(30,42,90,0.9)', border: '1px solid rgba(255,255,255,0.4)', display: 'grid', placeItems: 'center', zIndex: 8, pointerEvents: 'none' }}
        >
          <svg width="32" height="32" viewBox="0 0 36 36" aria-hidden="true" style={{ transform: `rotate(${mode === 'firstperson' ? -camera.yaw * (180 / Math.PI) : 0}deg)` }}>
            <polygon points="18,3 23,21 18,17.5 13,21" fill="#facc15" />
            <line x1="18" y1="17.5" x2="18" y2="31" stroke="#fff" strokeWidth="2" />
          </svg>
          <span style={{ position: 'absolute', bottom: 1, left: 0, right: 0, textAlign: 'center', fontSize: 8, fontWeight: 800 }}>N</span>
        </div>

        {/* zoom controls (aerial only) */}
        {mode === 'aerial' ? (
          <div data-testid="sfc-real-zoom-controls" style={{ position: 'absolute', top: 62, right: 'max(10px, env(safe-area-inset-right))', zIndex: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button type="button" data-testid="sfc-real-zoom-in" aria-label="拡大" onClick={() => zoomBy(1.5)} style={{ ...BUTTON_BASE, width: 44, height: 44, padding: 0, fontSize: 20 }}>＋</button>
            <button type="button" data-testid="sfc-real-zoom-out" aria-label="縮小" onClick={() => zoomBy(1 / 1.5)} style={{ ...BUTTON_BASE, width: 44, height: 44, padding: 0, fontSize: 20 }}>－</button>
          </div>
        ) : null}

        {/* HUD player panel */}
        <div
          data-testid="sfc-real-player-hud"
          data-mode={mode}
          data-player-mode={player.mode}
          data-interaction={interaction.kind}
          data-yaw={camera.yaw.toFixed(3)}
          data-pitch={camera.pitch.toFixed(3)}
          style={hudPanelStyle}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span data-testid="sfc-real-hud-mode" style={{ color: '#facc15', fontWeight: 800 }}>
              {mode === 'aerial' ? '航空写真' : '一人称'}
            </span>
            <span data-testid="sfc-real-hud-player-mode" style={{ fontSize: 11, color: '#bbf7d0' }}>
              {player.mode === 'outdoor' ? '屋外' : '屋内'}
            </span>
            <span data-testid="sfc-real-hud-ready" style={{ fontSize: 11, color: mode === 'aerial' ? '#bbf7d0' : sceneReady ? '#bbf7d0' : '#fde68a' }}>
              {mode === 'aerial' ? '操作可能' : sceneReady ? '操作可能' : '構築中'}
            </span>
          </div>
          <div data-testid="sfc-real-player-position">
            位置: {Math.round(player.x)}, {Math.round(player.y)}
          </div>
          {posLatLon ? (
            <div style={{ fontSize: 10, color: '#cbd5e1' }}>
              {posLatLon.lat.toFixed(5)}, {posLatLon.lon.toFixed(5)}
            </div>
          ) : null}
          <div data-testid="sfc-real-interaction-line" style={{ fontSize: 11, color: interaction.kind === 'none' ? '#cbd5e1' : '#fef08a' }}>
            {actionInfo.line}
          </div>
          <div style={{ fontSize: 10, color: '#94a3b8' }}>{actionInfo.detail}</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
            <button
              type="button"
              data-testid="sfc-real-action"
              disabled={!actionInfo.action}
              onClick={handleInteract}
              style={{ ...BUTTON_BASE, flex: '1 1 80px', minHeight: 44, padding: '6px 8px', opacity: actionInfo.action ? 1 : 0.45, fontSize: 12 }}
            >
              {actionInfo.action ?? '操作不可'}
            </button>
            <button
              type="button"
              data-testid="sfc-real-mode-toggle"
              onClick={() => persistAndSwitchMode(mode === 'aerial' ? 'firstperson' : 'aerial')}
              style={{ ...BUTTON_BASE, flex: '1 1 80px', minHeight: 44, padding: '6px 8px', fontSize: 12, border: '2px solid #7dd3fc' }}
            >
              {mode === 'aerial' ? '一人称へ' : '航空写真へ'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              data-testid="sfc-real-center"
              onClick={centerOnPlayer}
              style={{ ...BUTTON_BASE, flex: '1 1 70px', minHeight: 44, padding: '6px 8px', fontSize: 11, border: '2px solid #a5b4fc' }}
            >
              中央へ
            </button>
            <button
              type="button"
              data-testid="sfc-real-to-2.5d"
              onClick={handleBack}
              style={{ ...BUTTON_BASE, flex: '1 1 70px', minHeight: 44, padding: '6px 8px', fontSize: 11, border: '2px solid #f9a8d4' }}
            >
              2.5Dへ
            </button>
          </div>
          <div data-testid="sfc-real-help" style={{ fontSize: 10, color: '#cbd5e1', lineHeight: 1.35 }}>
            {mode === 'aerial'
              ? isMobile
                ? '1本指でパン・2本指で拡大 / 十字キーでプレイヤー移動 / 建物タップは一覧から'
                : 'ドラッグで移動・ホイールで拡大 / WASD・矢印でプレイヤー移動 / 一覧から建物選択'
              : isMobile
                ? '十字キーで移動・画面ドラッグで視点 / 入館・退出ボタン / Escメニュー'
                : 'WASD・矢印で移動 / マウスドラッグで視点 / Enterで入館・退出 / Escメニュー'}
          </div>
          {mode === 'firstperson' && sceneError ? (
            <div style={{ fontSize: 10, color: '#fca5a5' }}>3Dエラー: {sceneError}</div>
          ) : null}
        </div>

        {/* D-pad for mobile (aerial + first-person + indoor) */}
        {showDpad ? (
          <SfcDpad
            padRef={padRef}
            disabled={mode === 'firstperson' && (!sceneReady || menuOpen)}
            compact={compactControls}
          />
        ) : null}

        {/* first-person Escape menu */}
        {mode === 'firstperson' && menuOpen ? (
          <div data-testid="sfc-real-menu" role="dialog" aria-modal="true" style={{ position: 'absolute', inset: 0, zIndex: 25, background: 'rgba(2,6,23,0.72)', display: 'grid', placeItems: 'center', padding: 16 }}>
            <div style={{ width: 'min(320px, 100%)', padding: 16, borderRadius: 14, background: '#0f172a', border: `2px solid ${GOLD}`, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: 16, textAlign: 'center' }}>一人称メニュー</strong>
              <button type="button" data-testid="sfc-real-menu-resume" onClick={() => setMenuOpen(false)} style={BUTTON_BASE}>探索を続ける</button>
              <button type="button" data-testid="sfc-real-menu-aerial" onClick={() => persistAndSwitchMode('aerial')} style={BUTTON_BASE}>航空写真へ切替</button>
              <button type="button" data-testid="sfc-real-menu-2.5d" onClick={handleBack} style={BUTTON_BASE}>2.5Dマップへ戻る</button>
            </div>
          </div>
        ) : null}

        {/* building list */}
        {listOpen ? (
          <div data-testid="sfc-real-list" style={{ position: 'absolute', inset: 0, zIndex: 35, background: 'rgba(15,23,42,0.96)', display: 'flex', flexDirection: 'column', padding: 12, paddingBottom: 'max(12px, calc(12px + env(safe-area-inset-bottom)))', color: WHITE }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <strong style={{ flex: 1, fontSize: 15 }}>建物一覧</strong>
              <button type="button" data-testid="sfc-real-list-close" onClick={() => setListOpen(false)} style={{ ...BUTTON_BASE, padding: '6px 10px' }}>閉じる</button>
            </div>
            <input
              data-testid="sfc-real-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="建物名・読み・別名で検索"
              style={{ marginTop: 8, minHeight: 44, padding: '8px 10px', borderRadius: 8, border: '1px solid #64748b', background: '#f8fafc', color: '#0f172a', fontSize: 14 }}
            />
            <div data-testid="sfc-real-building-count" style={{ margin: '8px 0', fontSize: 12, color: '#cbd5e1' }}>
              {listResults.length} 件 / 全80棟
            </div>
            <div data-testid="sfc-real-building-items" style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, WebkitOverflowScrolling: 'touch' }}>
              {listResults.map((hit) => (
                <button
                  key={hit.buildingId}
                  type="button"
                  data-testid={`sfc-real-building-item-${hit.buildingId}`}
                  onClick={() => {
                    setSelectedBid(hit.buildingId)
                    setListOpen(false)
                    const map = data
                    const man = manifest
                    if (!map || !man) return
                    const b = map.buildings.find((x) => x.bid === hit.buildingId)
                    if (!b) return
                    const pts = b.planeFootprint.flat()
                    if (pts.length === 0) return
                    const plane = {
                      x: pts.reduce((s, p) => s + p[0], 0) / pts.length,
                      y: pts.reduce((s, p) => s + p[1], 0) / pts.length,
                    }
                    const local = planeToLocalMeters(plane.x, plane.y)
                    const bounds = man.image.full.localBounds
                    const fit = fitAerialView(bounds, viewportRef.current)
                    const cur = viewRef.current ?? fit
                    setView(
                      clampAerialView(
                        { centerEast: local.east, centerNorth: local.north, scale: Math.max(cur.scale, fit.fitScale * 2.4), fitScale: fit.fitScale },
                        bounds,
                        viewportRef.current,
                      ),
                    )
                  }}
                  style={{ ...BUTTON_BASE, width: '100%', textAlign: 'left', background: hit.confirmationStatus === 'confirmed' ? '#1e3a5f' : '#1f2937', padding: '8px 10px', fontSize: 13 }}
                >
                  <span style={{ fontWeight: 800 }}>{hit.displayName}</span>
                  <span style={{ marginLeft: 6, fontSize: 10, color: '#cbd5e1' }}>{hit.buildingId} / {hit.confirmationStatus}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* selected building panel */}
        {selectedBid && selectedBuilding ? (
          <>
            <div aria-hidden="true" onClick={() => setSelectedBid(null)} style={{ position: 'absolute', inset: 0, zIndex: 28, background: 'rgba(2,6,23,0.35)' }} />
            <div data-testid="sfc-real-building-panel" style={panelStyle}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div data-testid="sfc-real-building-name" style={{ fontSize: 16, fontWeight: 900, color: NAVY }}>
                    {selectedMaster?.displayName ?? selectedBuilding.bid}
                  </div>
                  <div style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>
                    {selectedBuilding.bid} / {selectedMaster?.confirmationStatus ?? 'unconfirmed'} / 幾何: {selectedBuilding.geometryConfidence}
                  </div>
                </div>
                <button type="button" data-testid="sfc-real-building-close" onClick={() => setSelectedBid(null)} style={{ ...BUTTON_BASE, background: NAVY, padding: '4px 10px' }}>閉じる</button>
              </div>
              {selectedMaster?.officialName ? (
                <div style={{ fontSize: 12, marginTop: 6 }}>公式名称: {selectedMaster.officialName}</div>
              ) : null}
              {selectedMaster?.overview ? (
                <div style={{ fontSize: 12, marginTop: 6, lineHeight: 1.5, color: '#334155' }}>{selectedMaster.overview}</div>
              ) : null}
              {selectedMaster?.photo?.url ? (
                <div style={{ marginTop: 8 }}>
                  <img
                    src={`${import.meta.env.BASE_URL}${selectedMaster.photo.url.replace(/^\//, '')}`}
                    alt={selectedMaster.displayName}
                    loading="lazy"
                    decoding="async"
                    style={{ display: 'block', maxWidth: '100%', maxHeight: 140, objectFit: 'contain', borderRadius: 8 }}
                  />
                  <div style={{ fontSize: 10, color: '#64748b', marginTop: 4 }}>
                    既存建物写真カタログ: {selectedMaster.photo.attribution ?? selectedMaster.photo.author ?? '既存Phase19登録'} / {selectedMaster.photo.license ?? '未確認'}
                  </div>
                </div>
              ) : null}
              <div style={{ fontSize: 11, marginTop: 8, color: '#475569' }}>
                高さ・外観ディテールは推定を含みます。現地・公式未確認の入口は候補のままです。
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                <button type="button" data-testid="sfc-real-building-teleport" onClick={() => teleportToBuilding(selectedBid, true)} style={{ ...BUTTON_BASE, flex: '1 1 140px', background: '#e11d48' }}>入口前から一人称で見る</button>
                <button type="button" data-testid="sfc-real-building-center" onClick={() => teleportToBuilding(selectedBid, false)} style={{ ...BUTTON_BASE, flex: '1 1 140px' }}>入口前へ移動</button>
              </div>
            </div>
          </>
        ) : null}
      </div>

      {/* attribution footer (compact overlay inside map area bottom-left above dpad; kept aria/visible) */}
      <div
        data-testid="sfc-real-attribution"
        style={{
          position: 'absolute',
          left: 'max(10px, env(safe-area-inset-left))',
          bottom: selectedBid ? undefined : isMobile ? 'max(4px, env(safe-area-inset-bottom))' : 'max(6px, env(safe-area-inset-bottom))',
          zIndex: 9,
          maxWidth: 'calc(100% - 220px)',
          padding: '2px 6px',
          borderRadius: 4,
          background: 'rgba(15,23,42,0.7)',
          color: '#e2e8f0',
          fontSize: 9,
          lineHeight: 1.3,
          pointerEvents: 'none',
        }}
      >
        {manifest.aerialSource.attribution} / 標高: DEM5A加工 / 建物形状: 既存公式2.5Dデータ / 位置基準: © OpenStreetMap contributors (ODbL)
      </div>
    </div>
  )
}
