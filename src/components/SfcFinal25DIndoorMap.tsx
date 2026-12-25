import { useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react'
import type { PadState } from '../lib/sfcCampusMovement'
import {
  createFinal25DIndoorState,
  stepFinal25DIndoorState,
  getFinal25DIndoorFloor,
  type Final25DIndoorMap,
  type Final25DIndoorState,
} from '../lib/sfcFinal25DIndoorMaps'

export type SfcFinal25DIndoorMapProps = {
  map: Final25DIndoorMap
  padRef: MutableRefObject<PadState>
  isMobile: boolean
  compactControls: boolean
}

const MOVE_KEYS = new Set([
  'w',
  'a',
  's',
  'd',
  'arrowup',
  'arrowleft',
  'arrowdown',
  'arrowright',
])

function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false
  const el = target as {
    tagName?: unknown
    isContentEditable?: unknown
    contentEditable?: unknown
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toLowerCase() : ''
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true
  if (el.isContentEditable === true) return true
  if (el.contentEditable === 'true' || el.contentEditable === 'plaintext-only') return true
  return false
}

function readKeyboardVector(keys: ReadonlySet<string>): { dx: number; dy: number } {
  let dx = 0
  let dy = 0
  if (keys.has('d') || keys.has('arrowright')) dx += 1
  if (keys.has('a') || keys.has('arrowleft')) dx -= 1
  if (keys.has('s') || keys.has('arrowdown')) dy += 1
  if (keys.has('w') || keys.has('arrowup')) dy -= 1
  return { dx, dy }
}

const PANEL_BASE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 4,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  pointerEvents: 'none',
}

export default function SfcFinal25DIndoorMap({
  map,
  padRef,
  isMobile,
  compactControls,
}: SfcFinal25DIndoorMapProps) {
  const initial = useMemo(() => createFinal25DIndoorState(map.buildingId), [map.buildingId])
  const [state, setState] = useState<Final25DIndoorState | null>(initial)
  const stateRef = useRef<Final25DIndoorState | null>(initial)
  const heldKeysRef = useRef<Set<string>>(new Set())
  const lastFrameRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    const next = createFinal25DIndoorState(map.buildingId)
    stateRef.current = next
    setState(next)
    heldKeysRef.current.clear()
    lastFrameRef.current = null
  }, [map.buildingId])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (isTypingTarget(e.target)) return
      const key = e.key.toLowerCase()
      if (!MOVE_KEYS.has(key)) return
      e.preventDefault()
      heldKeysRef.current.add(key)
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      const key = e.key.toLowerCase()
      if (!MOVE_KEYS.has(key)) return
      heldKeysRef.current.delete(key)
    }
    const onBlur = (): void => {
      heldKeysRef.current.clear()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      heldKeysRef.current.clear()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const frame = (now: number): void => {
      if (cancelled) return
      const current = stateRef.current
      if (current) {
        const kb = readKeyboardVector(heldKeysRef.current)
        const pad = padRef.current ?? { dx: 0, dy: 0 }
        let dx = kb.dx + (Number.isFinite(pad.dx) ? pad.dx : 0)
        let dy = kb.dy + (Number.isFinite(pad.dy) ? pad.dy : 0)
        const mag = Math.hypot(dx, dy)
        if (mag > 1) {
          dx /= mag
          dy /= mag
        }
        if (dx !== 0 || dy !== 0) {
          const previous = lastFrameRef.current
          const dt = previous === null ? 1 / 60 : Math.max(0, Math.min(0.05, (now - previous) / 1000))
          lastFrameRef.current = now
          const result = stepFinal25DIndoorState(current, { dx, dy }, dt)
          const next = result.state
          const changed =
            next.x !== current.x ||
            next.y !== current.y ||
            next.floorId !== current.floorId ||
            next.facing !== current.facing ||
            next.moving !== current.moving ||
            next.transitionCount !== current.transitionCount
          if (changed) {
            stateRef.current = next
            setState(next)
          }
        } else {
          lastFrameRef.current = null
          if (current.moving) {
            const stopped = { ...current, moving: false }
            stateRef.current = stopped
            setState(stopped)
          }
        }
      }
      rafRef.current = window.requestAnimationFrame(frame)
    }
    rafRef.current = window.requestAnimationFrame(frame)
    return () => {
      cancelled = true
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [padRef])

  const floor = state ? getFinal25DIndoorFloor(map, state.floorId) ?? map.floors[0]! : map.floors[0]!
  const currentFloorId = state?.floorId ?? floor.id
  const x = state?.x ?? floor.spawn.x
  const y = state?.y ?? floor.spawn.y
  const cell = 24
  const viewW = floor.cols * cell
  const viewH = floor.rows * cell
  const padding = compactControls
    ? '0px'
    : isMobile
      ? '210px 8px 256px'
      : '122px 250px 88px'

  const panelStyle: CSSProperties = {
    ...PANEL_BASE,
    padding,
  }
  const boxStyle: CSSProperties = {
    width: compactControls ? 'auto' : 'min(760px, 100%)',
    height: compactControls ? 'auto' : '100%',
    ...(compactControls
      ? {
          position: 'absolute',
          left: 152,
          right: 224,
          top: 60,
          bottom: 62,
        }
      : {}),
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: compactControls ? 3 : 6,
    padding: compactControls ? '5px 6px' : '8px 10px',
    borderRadius: 12,
    border: '2px solid #eab308',
    background: 'rgba(15, 23, 42, 0.94)',
    boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
    pointerEvents: 'none',
    overflow: 'hidden',
  }
  const headerStyle: CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    color: '#ffffff',
    fontSize: compactControls ? 11 : 12,
    fontWeight: 800,
    lineHeight: 1.25,
    flexShrink: 0,
  }
  const badgeStyle: CSSProperties = {
    display: 'inline-block',
    padding: '2px 6px',
    borderRadius: 999,
    background: '#fef3c7',
    color: '#78350f',
    fontSize: compactControls ? 9 : 10,
    fontWeight: 800,
  }
  const legendStyle: CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    gap: compactControls ? 4 : 8,
    alignItems: 'center',
    color: '#cbd5e1',
    fontSize: compactControls ? 9 : 10,
    fontWeight: 700,
    lineHeight: 1.2,
    flexShrink: 0,
  }
  const floorChips = (
    <span data-testid="sfc-final25d-indoor-floor-list" style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
      {map.floors.map((f) => (
        <span
          key={f.id}
          data-testid={`sfc-final25d-indoor-floor-chip-${f.id}`}
          data-active={f.id === currentFloorId ? 'true' : 'false'}
          style={{
            padding: '1px 6px',
            borderRadius: 6,
            border: f.id === currentFloorId ? '1px solid #facc15' : '1px solid #475569',
            background: f.id === currentFloorId ? '#facc15' : 'transparent',
            color: f.id === currentFloorId ? '#111827' : '#cbd5e1',
            fontSize: compactControls ? 9 : 10,
            fontWeight: 800,
          }}
        >
          {f.label}
        </span>
      ))}
    </span>
  )

  return (
    <div
      data-testid="sfc-final25d-indoor-map"
      data-building-id={map.buildingId}
      data-floor-id={currentFloorId}
      data-indoor-verification="candidate_unverified"
      style={panelStyle}
      aria-label={`${map.buildingName}の模式館内マップ`}
    >
      <div data-testid="sfc-final25d-indoor-panel" style={boxStyle}>
        <div style={headerStyle}>
          <span data-testid="sfc-final25d-indoor-title">館内マップ: {map.buildingName}</span>
          <span data-testid="sfc-final25d-indoor-floor-badge" style={badgeStyle}>
            {floor.label}
          </span>
          <span data-testid="sfc-final25d-indoor-status-badge" style={badgeStyle}>
            公式フロア図由来・現地未確認
          </span>
          {floorChips}
        </div>
        <div
          data-testid="sfc-final25d-indoor-canvas"
          style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <svg
            data-testid="sfc-final25d-indoor-svg"
            data-floor-id={currentFloorId}
            viewBox={`0 0 ${viewW} ${viewH}`}
            role="img"
            aria-label={`${map.buildingName} ${floor.label} の模式フロア図。現在地 ${x.toFixed(1)}, ${y.toFixed(1)}`}
            style={{ width: '100%', height: '100%', maxHeight: '100%', display: 'block' }}
          >
            <rect x={0} y={0} width={viewW} height={viewH} fill="#111827" />
            {floor.rooms.map((room, index) => (
              <g key={`room-${index}`} data-testid={`sfc-final25d-indoor-room-${index}`}>
                <rect
                  x={room.x * cell + 1}
                  y={room.y * cell + 1}
                  width={room.w * cell - 2}
                  height={room.h * cell - 2}
                  fill="#334155"
                  stroke="#475569"
                  strokeWidth={1}
                  rx={2}
                />
                <text
                  x={(room.x + room.w / 2) * cell}
                  y={(room.y + room.h / 2) * cell}
                  fill="#e2e8f0"
                  fontSize={Math.min(11, Math.max(7, (room.w * cell) / 7))}
                  fontWeight={700}
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {room.label}
                </text>
              </g>
            ))}
            {floor.grid.map((row, gy) =>
              row.split('').map((ch, gx) => {
                if (ch === '#') return null
                const isStairs = ch === 'S'
                const isElevator = ch === 'E'
                return (
                  <g key={`cell-${gx}-${gy}`}>
                    <rect
                      x={gx * cell + 0.5}
                      y={gy * cell + 0.5}
                      width={cell - 1}
                      height={cell - 1}
                      fill={isStairs ? '#fbbf24' : isElevator ? '#38bdf8' : '#e2e8f0'}
                      rx={1.5}
                    />
                    {isStairs || isElevator ? (
                      <text
                        x={(gx + 0.5) * cell}
                        y={(gy + 0.5) * cell}
                        fill="#0f172a"
                        fontSize={9}
                        fontWeight={900}
                        textAnchor="middle"
                        dominantBaseline="middle"
                      >
                        {isStairs ? '階' : 'EV'}
                      </text>
                    ) : null}
                  </g>
                )
              }),
            )}
            {floor.exitMarker ? (
              <g data-testid="sfc-final25d-indoor-exit-marker">
                <rect
                  x={floor.exitMarker.x * cell - 6}
                  y={floor.exitMarker.y * cell - 6}
                  width={12}
                  height={12}
                  fill="#22c55e"
                  stroke="#ffffff"
                  strokeWidth={1.5}
                  rx={3}
                />
                <text
                  x={floor.exitMarker.x * cell}
                  y={floor.exitMarker.y * cell + 14}
                  fill="#86efac"
                  fontSize={8}
                  fontWeight={800}
                  textAnchor="middle"
                >
                  出入口
                </text>
              </g>
            ) : null}
            <g data-testid="sfc-final25d-indoor-player" data-x={x.toFixed(2)} data-y={y.toFixed(2)}>
              <circle cx={x * cell} cy={y * cell} r={5.5} fill="#facc15" stroke="#111827" strokeWidth={1.5} />
              <circle cx={x * cell} cy={y * cell} r={1.8} fill="#111827" />
            </g>
          </svg>
        </div>
        {compactControls ? null : (
          <div style={legendStyle}>
            <span>■廊下</span>
            <span style={{ color: '#fbbf24' }}>■階段(S)</span>
            <span style={{ color: '#38bdf8' }}>■EV(E)</span>
            <span style={{ color: '#22c55e' }}>■出入口</span>
            <span style={{ color: '#facc15' }}>●現在地</span>
            <span>階段/EVセルでフロア移動</span>
            <span>
              {isMobile
                ? 'ドラッグ/ピンチで地図操作'
                : 'WASD/矢印キーで移動・Enter/Eキーで入退館'}
            </span>
          </div>
        )}
        {compactControls ? null : (
          <div
            data-testid="sfc-final25d-indoor-note"
            style={{ color: '#94a3b8', fontSize: compactControls ? 8 : 9, fontWeight: 700, flexShrink: 0 }}
          >
            {map.note}
          </div>
        )}
      </div>
    </div>
  )
}
