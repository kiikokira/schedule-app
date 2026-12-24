// SFCキャンパスを探索する2D RPGのゲームループ Canvas。
// ゲーム状態はすべてrefに保持し、描画と入力をrequestAnimationFrameで回す。

import { useEffect, useRef, type KeyboardEvent, type MutableRefObject } from 'react'
import {
  drawHotspotMarker,
  drawStudent,
  type Direction,
} from '../lib/sfcCampusSprite'
import {
  clampCamera,
  clampZoom,
  hudInset,
  findPath,
  isWalkable,
  moveWithCollision,
  nearestWalkable,
  type PadState,
  type Point,
} from '../lib/sfcCampusMovement'
import { isTap, stickVector } from '../lib/sfcCampusStick'
import { findNearby, indoorSpriteScale, type Interactable, type Scene } from '../lib/sfcScene'

type Props = {
  scene: Scene
  padRef: MutableRefObject<PadState>
  paused?: boolean
  /** HUDの実高(CSS px)。カメラの上余白を決めるために使う。 */
  hudHeight?: number
  /** デバッグ用の開始位置。省略するとシーンのスポーンを使う。 */
  startAt?: Point
  /**
   * 非移動時の描画間隔(ms)。0以下で毎フレーム描画（既定・従来通り）。
   * 省電力用に正の値を渡すと、静止中はこの間隔で描画を間引く。
   */
  idleRenderIntervalMs?: number
  onNearbyChange?: (item: Interactable | null) => void
  onAction?: () => void
  onAreaChange?: (area: string) => void
  onCancel?: () => void
  onPlayerMove?: (x: number, y: number) => void
}

type DragState = {
  id: number
  anchorClient: Point
  anchorCanvas: Point
  downAt: number
  moved: number
}

const SPEED = 110
const TAU = Math.PI * 2
const KEY_VECTORS: Record<string, readonly [number, number]> = {
  w: [0, -1],
  arrowup: [0, -1],
  s: [0, 1],
  arrowdown: [0, 1],
  a: [-1, 0],
  arrowleft: [-1, 0],
  d: [1, 0],
  arrowright: [1, 0],
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  const tag = el.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true
}

function directionOf(dx: number, dy: number): Direction {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left'
  return dy >= 0 ? 'down' : 'up'
}

function drawDebug(ctx: CanvasRenderingContext2D, scene: Scene): void {
  ctx.save()
  ctx.globalAlpha = 0.18
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = 0; x <= scene.mapW; x += 100) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, scene.mapH)
  }
  for (let y = 0; y <= scene.mapH; y += 100) {
    ctx.moveTo(0, y)
    ctx.lineTo(scene.mapW, y)
  }
  ctx.stroke()

  ctx.globalAlpha = 0.75
  ctx.fillStyle = '#ffffff'
  ctx.font = '10px system-ui'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  for (let x = 0; x < scene.mapW; x += 200) ctx.fillText(String(x), x + 2, 2)
  for (let y = 200; y < scene.mapH; y += 200) ctx.fillText(String(y), 2, y + 2)

  ctx.globalAlpha = 0.8
  ctx.strokeStyle = '#ef4444'
  for (const b of scene.walk.blockers) {
    if (b.kind === 'rect') {
      ctx.strokeRect(b.x, b.y, b.w, b.h)
    } else {
      ctx.beginPath()
      ctx.arc(b.x, b.y, b.r, 0, TAU)
      ctx.stroke()
    }
  }

  ctx.globalAlpha = 0.8
  ctx.strokeStyle = '#60a5fa'
  for (const h of scene.interactables) {
    ctx.beginPath()
    ctx.arc(h.x, h.y, h.r, 0, TAU)
    ctx.stroke()
  }
  ctx.restore()
}

/** 省電力用の描画間引き判定（純粋関数）。移動中は常に描画する。 */
export function shouldRenderFrame(nowMs: number, lastRenderMs: number, moving: boolean, idleIntervalMs: number): boolean {
  if (idleIntervalMs <= 0) return true
  if (moving) return true
  return nowMs - lastRenderMs >= idleIntervalMs
}

export default function SfcCampusCanvas({
  scene,
  padRef,
  paused = false,
  hudHeight = 96,
  startAt,
  idleRenderIntervalMs = 0,
  onNearbyChange,
  onAction,
  onAreaChange,
  onCancel,
  onPlayerMove,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const wrapperRef = useRef<HTMLDivElement | null>(null)

  const dragRef = useRef<DragState | null>(null)
  const zoomRef = useRef<number>(scene.zoom)
  const pinchRef = useRef<{ d0: number; z0: number } | null>(null)
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const posRef = useRef<Point>({ x: scene.spawn.x, y: scene.spawn.y })
  const camRef = useRef<Point>({ x: scene.spawn.x, y: scene.spawn.y })
  const dirRef = useRef<Direction>('down')
  const walkTimeRef = useRef(0)
  const pathRef = useRef<Point[]>([])
  const pendingHotspotRef = useRef<string | null>(null)
  const keysRef = useRef<Set<string>>(new Set())
  const nearbyIdRef = useRef<string | null>(null)
  const areaRef = useRef('')
  const lastAreaAtRef = useRef(0)
  const sizeRef = useRef({ w: 0, h: 0 })
  const viewRef = useRef({ w: 0, h: 0 })
  const dprRef = useRef(1)
  const lastRenderRef = useRef(0)
  const hudHeightRef = useRef(hudHeight)
  hudHeightRef.current = hudHeight

  const pausedRef = useRef(paused)
  const onNearbyChangeRef = useRef(onNearbyChange)
  const onActionRef = useRef(onAction)
  const onAreaChangeRef = useRef(onAreaChange)
  const onCancelRef = useRef(onCancel)
  const onPlayerMoveRef = useRef(onPlayerMove)
  pausedRef.current = paused
  onNearbyChangeRef.current = onNearbyChange
  onActionRef.current = onAction
  onAreaChangeRef.current = onAreaChange
  onCancelRef.current = onCancel
  onPlayerMoveRef.current = onPlayerMove

  useEffect(() => {
    const canvas = canvasRef.current
    const wrapper = wrapperRef.current
    if (!canvas || !wrapper) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // 背景はシーンの大きさのオフスクリーンに一度だけ描く。
    const base = document.createElement('canvas')
    base.width = scene.mapW
    base.height = scene.mapH
    const baseCtx = base.getContext('2d')
    if (!baseCtx) return
    scene.drawBase(baseCtx)

    // シーンが切り替わったら、前のフロアの位置を引き継がずに新しいスポーンへ置く。
    const start = startAt ?? scene.spawn
    posRef.current = { x: start.x, y: start.y }
    camRef.current = { x: start.x, y: start.y }
    zoomRef.current = scene.zoom
    pinchRef.current = null
    pointersRef.current.clear()
    pathRef.current = []
    pendingHotspotRef.current = null
    nearbyIdRef.current = null
    areaRef.current = ''

    const debug = new URLSearchParams(window.location.search).get('sfcdebug') === '1'

    const resize = (): void => {
      const rect = wrapper.getBoundingClientRect()
      const cssW = Math.max(1, rect.width || wrapper.clientWidth || 320)
      const cssH = Math.max(1, rect.height || wrapper.clientHeight || 240)
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(cssW * dpr)
      canvas.height = Math.round(cssH * dpr)
      sizeRef.current = { w: cssW, h: cssH }
      // ピンチズームは範囲外に戻らないようクランプする（最小＝集中域幅に画面幅が収まる下限、最大3）。
      zoomRef.current = clampZoom(zoomRef.current, cssW)
      viewRef.current = { w: cssW / zoomRef.current, h: cssH / zoomRef.current }
      dprRef.current = dpr
    }
    resize()

    const ro = new ResizeObserver(resize)
    ro.observe(wrapper)
    window.addEventListener('resize', resize)
    window.addEventListener('orientationchange', resize)
    const visualViewport = (window as unknown as { visualViewport?: { addEventListener: (t: string, l: () => void) => void; removeEventListener: (t: string, l: () => void) => void } }).visualViewport
    if (visualViewport && typeof visualViewport.addEventListener === 'function') {
      visualViewport.addEventListener('resize', resize)
    }

    const targetAt = (clientX: number, clientY: number): Point => {
      const rect = canvas.getBoundingClientRect()
      const view = viewRef.current
      const zoom = zoomRef.current
      const topLeft = { x: camRef.current.x - view.w / 2, y: camRef.current.y - view.h / 2 }
      return {
        x: topLeft.x + (clientX - rect.left) / zoom,
        y: topLeft.y + (clientY - rect.top) / zoom,
      }
    }

    const handleTap = (clientX: number, clientY: number): void => {
      const target = targetAt(clientX, clientY)
      const hit = scene.interactables.find((h) => Math.hypot(target.x - h.x, target.y - h.y) <= h.r)
      const aim = hit ? { x: hit.x, y: hit.y } : target
      if (hit && findNearby(scene, posRef.current.x, posRef.current.y)?.id === hit.id) {
        onActionRef.current?.()
        return
      }
      pendingHotspotRef.current = hit ? hit.id : null
      const goal = isWalkable(aim, scene.walk)
        ? aim
        : nearestWalkable(aim, scene.walk, 8)
      const found = findPath(posRef.current, goal, scene.walk, 8)
      if (found.length === 0) {
        pendingHotspotRef.current = null
        return
      }
      const first = found[0]
      if (Math.hypot(first.x - posRef.current.x, first.y - posRef.current.y) < 1) {
        found.shift()
      }
      pathRef.current = found
    }

    const resetDrag = (): void => {
      dragRef.current = null
      padRef.current = { dx: 0, dy: 0 }
    }

    const pinchDistance = (): number => {
      const pts = [...pointersRef.current.values()]
      if (pts.length < 2) return 0
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
    }

    const onPointerDown = (event: PointerEvent): void => {
      if (pausedRef.current) return
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (pointersRef.current.size === 2) {
        // canvas上の2本指ピンチ開始。ドラッグ移動（スティック）は止め、タップ扱いにしない。
        const d0 = pinchDistance()
        pinchRef.current = { d0: d0 > 0 ? d0 : 1, z0: zoomRef.current }
        dragRef.current = null
        padRef.current = { dx: 0, dy: 0 }
        pathRef.current = []
        pendingHotspotRef.current = null
        try {
          canvas.setPointerCapture(event.pointerId)
        } catch {
          // jsdom 等では無視する。
        }
        event.preventDefault()
        return
      }
      if (pointersRef.current.size > 2) {
        event.preventDefault()
        return
      }
      const rect = canvas.getBoundingClientRect()
      dragRef.current = {
        id: event.pointerId,
        anchorClient: { x: event.clientX, y: event.clientY },
        anchorCanvas: { x: event.clientX - rect.left, y: event.clientY - rect.top },
        downAt: performance.now(),
        moved: 0,
      }
      pathRef.current = []
      pendingHotspotRef.current = null
      padRef.current = { dx: 0, dy: 0 }
      try {
        canvas.setPointerCapture(event.pointerId)
      } catch {
        // jsdom 等では無視する。
      }
      event.preventDefault()
    }

    const onPointerMove = (event: PointerEvent): void => {
      if (pointersRef.current.has(event.pointerId)) {
        pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }
      const pinch = pinchRef.current
      if (pinch && pointersRef.current.size === 2) {
        // ピンチ操作による拡大縮小（D-pad・タップ・追従は変えない。PC用ホイールは追加しない）。
        const d = pinchDistance()
        if (d > 0 && pinch.d0 > 0) {
          const cssW = sizeRef.current.w > 0 ? sizeRef.current.w : 320
          const next = clampZoom((pinch.z0 * d) / pinch.d0, cssW)
          zoomRef.current = next
          const size = sizeRef.current
          viewRef.current = { w: size.w / next, h: size.h / next }
        }
        event.preventDefault()
        return
      }
      const drag = dragRef.current
      if (!drag || drag.id !== event.pointerId) return
      const vx = event.clientX - drag.anchorClient.x
      const vy = event.clientY - drag.anchorClient.y
      drag.moved = Math.max(drag.moved, Math.hypot(vx, vy))
      padRef.current = stickVector({ x: 0, y: 0 }, { x: vx, y: vy })
      pathRef.current = []
      event.preventDefault()
    }

    const onPointerUp = (event: PointerEvent): void => {
      const wasPinch = pinchRef.current !== null
      pointersRef.current.delete(event.pointerId)
      if (wasPinch) {
        if (pointersRef.current.size >= 2) {
          const d0 = pinchDistance()
          pinchRef.current = { d0: d0 > 0 ? d0 : 1, z0: zoomRef.current }
        } else {
          pinchRef.current = null
          if (pointersRef.current.size === 1) {
            // ピンチから1本に戻ったときは残りの指を基準にドラッグを張り直し、跳ねを防ぐ。
            const [restId, rest] = [...pointersRef.current.entries()][0]
            const rect = canvas.getBoundingClientRect()
            dragRef.current = {
              id: restId,
              anchorClient: { x: rest.x, y: rest.y },
              anchorCanvas: { x: rest.x - rect.left, y: rest.y - rect.top },
              downAt: performance.now(),
              moved: 0,
            }
            padRef.current = { dx: 0, dy: 0 }
            pathRef.current = []
          } else {
            resetDrag()
          }
        }
        try {
          canvas.releasePointerCapture(event.pointerId)
        } catch {
          // 捕捉していない場合は無視する。
        }
        return
      }
      const drag = dragRef.current
      if (!drag || drag.id !== event.pointerId) return
      const elapsed = performance.now() - drag.downAt
      const wasTap = isTap(drag.moved, elapsed)
      resetDrag()
      try {
        canvas.releasePointerCapture(event.pointerId)
      } catch {
        // 捕捉していない場合は無視する。
      }
      if (wasTap && !pausedRef.current) handleTap(drag.anchorClient.x, drag.anchorClient.y)
    }

    const onPointerCancel = (event: PointerEvent): void => {
      if (event && typeof event.pointerId !== 'undefined') pointersRef.current.delete(event.pointerId)
      else pointersRef.current.clear()
      if (pointersRef.current.size < 2) pinchRef.current = null
      if (pointersRef.current.size === 0) resetDrag()
    }

    const onLostCapture = (event: PointerEvent): void => {
      onPointerCancel(event)
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerCancel)
    canvas.addEventListener('lostpointercapture', onLostCapture)

    const onBlur = (): void => {
      keysRef.current.clear()
    }
    window.addEventListener('blur', onBlur)

    let raf = 0
    let last = typeof performance !== 'undefined' ? performance.now() : 0
    const frame = (now: number): void => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      const isPaused = pausedRef.current
      let moving = false

      if (!isPaused) {
        let kdx = 0
        let kdy = 0
        for (const key of keysRef.current) {
          const v = KEY_VECTORS[key]
          if (v) {
            kdx += v[0]
            kdy += v[1]
          }
        }
        const kmag = Math.hypot(kdx, kdy)
        if (kmag > 0) {
          kdx /= kmag
          kdy /= kmag
        }
        let dx = (padRef.current?.dx ?? 0) + kdx
        let dy = (padRef.current?.dy ?? 0) + kdy
        const mag = Math.hypot(dx, dy)
        if (mag > 1) {
          dx /= mag
          dy /= mag
        }
        if (mag > 0) {
          pathRef.current = []
          pendingHotspotRef.current = null
          const next = moveWithCollision(
            posRef.current,
            dx * SPEED * dt,
            dy * SPEED * dt,
            scene.walk,
          )
          moving = next.x !== posRef.current.x || next.y !== posRef.current.y
          posRef.current = next
          dirRef.current = directionOf(dx, dy)
        } else if (pathRef.current.length > 0) {
          let budget = SPEED * dt
          while (budget > 0 && pathRef.current.length > 0) {
            const target = pathRef.current[0]
            const vx = target.x - posRef.current.x
            const vy = target.y - posRef.current.y
            const dist = Math.hypot(vx, vy)
            if (dist <= 4) {
              pathRef.current.shift()
              continue
            }
            const step = Math.min(budget, dist)
            const next = moveWithCollision(
              posRef.current,
              (vx / dist) * step,
              (vy / dist) * step,
              scene.walk,
            )
            const travelled = Math.hypot(next.x - posRef.current.x, next.y - posRef.current.y)
            if (travelled < 0.001) {
              pathRef.current = []
              break
            }
            posRef.current = next
            moving = true
            dirRef.current = directionOf(vx, vy)
            budget -= step
          }
        }
        if (moving) {
          walkTimeRef.current += dt
          onPlayerMoveRef.current?.(posRef.current.x, posRef.current.y)
        }
      }

      // 近傍のインタラクタブルは変化したときだけ通知する。
      const nearby = findNearby(scene, posRef.current.x, posRef.current.y)
      const nearbyId = nearby?.id ?? null
      if (nearbyId !== nearbyIdRef.current) {
        nearbyIdRef.current = nearbyId
        onNearbyChangeRef.current?.(nearby)
      }

      // エリア名は0.5秒ごとに再計算し、変化したときだけ通知する。
      if (now - lastAreaAtRef.current >= 500) {
        lastAreaAtRef.current = now
        const area = scene.areaAt(posRef.current.x, posRef.current.y)
        if (area !== areaRef.current) {
          areaRef.current = area
          onAreaChangeRef.current?.(area)
        }
      }

      if (pendingHotspotRef.current && pathRef.current.length === 0) {
        if (nearbyIdRef.current === pendingHotspotRef.current) onActionRef.current?.()
        pendingHotspotRef.current = null
      }

      const view = viewRef.current
      const map = { w: scene.mapW, h: scene.mapH }
      const zoom = zoomRef.current
      const inset = hudInset(hudHeightRef.current, zoom)
      const bounds = scene.cameraBounds
      const targetCam = clampCamera(posRef.current, view, map, 1, inset, bounds)
      const k = 1 - Math.exp(-10 * dt)
      camRef.current = clampCamera(
        {
          x: camRef.current.x + (targetCam.x - camRef.current.x) * k,
          y: camRef.current.y + (targetCam.y - camRef.current.y) * k,
        },
        view,
        map,
        1,
        inset,
        bounds,
      )

      const dpr = dprRef.current
      const size = sizeRef.current
      // 省電力：静止中は描画を間引く（既定0=従来通り毎フレーム）。
      const draw = shouldRenderFrame(now, lastRenderRef.current, moving || dragRef.current !== null, idleRenderIntervalMs)
      if (draw) {
        lastRenderRef.current = now
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, size.w, size.h)
        ctx.save()
        ctx.scale(zoom, zoom)
      const topLeft = {
        x: camRef.current.x - view.w / 2,
        y: camRef.current.y - view.h / 2,
      }
      ctx.translate(-topLeft.x, -topLeft.y)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(base, 0, 0, scene.mapW, scene.mapH)

      scene.drawLabels(ctx, { ...topLeft, w: view.w, h: view.h })

      const t = now / 1000
      for (const h of scene.interactables) {
        drawHotspotMarker(ctx, h.x, h.y - 18, h.id === nearbyIdRef.current, t)
      }
      const walkFrame = Math.floor(walkTimeRef.current * 6) % 2
      drawStudent(
        ctx,
        posRef.current.x,
        posRef.current.y,
        dirRef.current,
        walkFrame as 0 | 1,
        moving,
        scene.isIndoor ? indoorSpriteScale(scene.id) : 1,
      )

      if (debug) drawDebug(ctx, scene)
      ctx.restore()

      const drag = dragRef.current
      if (drag && drag.moved > 4) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        const vec = stickVector({ x: 0, y: 0 }, {
          x: (padRef.current?.dx ?? 0) * 40,
          y: (padRef.current?.dy ?? 0) * 40,
        })
        ctx.save()
        ctx.globalAlpha = 0.35
        ctx.strokeStyle = '#eab308'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(drag.anchorCanvas.x, drag.anchorCanvas.y, 40, 0, TAU)
        ctx.stroke()
        ctx.globalAlpha = 0.6
        ctx.fillStyle = '#eab308'
        ctx.beginPath()
        ctx.arc(
          drag.anchorCanvas.x + vec.dx * 40,
          drag.anchorCanvas.y + vec.dy * 40,
          7,
          0,
          TAU,
        )
        ctx.fill()
        ctx.restore()
      }
      }

      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('orientationchange', resize)
      if (visualViewport && typeof visualViewport.removeEventListener === 'function') {
        visualViewport.removeEventListener('resize', resize)
      }
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerCancel)
      canvas.removeEventListener('lostpointercapture', onLostCapture)
      window.removeEventListener('blur', onBlur)
    }
  }, [padRef, scene, startAt])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (isTypingTarget(event.target)) return
    const key = event.key.toLowerCase()
    if (key === 'escape') {
      onCancelRef.current?.()
      return
    }
    if (key === 'e') {
      if (!pausedRef.current && nearbyIdRef.current) onActionRef.current?.()
      return
    }
    if (key === 'enter' || key === ' ' || key === 'spacebar') {
      if (key === ' ') event.preventDefault()
      if (!pausedRef.current && nearbyIdRef.current) onActionRef.current?.()
      return
    }
    if (KEY_VECTORS[key]) {
      keysRef.current.add(key)
      if (key.startsWith('arrow')) event.preventDefault()
    }
  }

  const handleKeyUp = (event: KeyboardEvent<HTMLDivElement>): void => {
    const key = event.key.toLowerCase()
    if (KEY_VECTORS[key]) keysRef.current.delete(key)
  }

  return (
    <div
      ref={wrapperRef}
      data-scene={scene.id}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={() => keysRef.current.clear()}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
        background: '#0b1f16',
      }}
    >
      <canvas
        ref={canvasRef}
        data-testid="sfc-campus-canvas"
        aria-label="SFCキャンパスマップ"
        style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none' }}
      />
    </div>
  )
}
