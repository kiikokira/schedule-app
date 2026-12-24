// iPhone片手操作用のバーチャルD-pad（左下・常時表示）。
// 4ボタン＋マルチタッチ同時押しで8方向。押下中は連続移動、離すと停止。
// padRefに直接書くため再レンダーは起きない。ゲームループ側が毎フレーム読む。

import { useEffect, useRef } from 'react'
import { dpadVector, type DpadDir, type Vec } from '../lib/sfcDpad'
import type { PadState } from '../lib/sfcCampusMovement'

type Props = {
  padRef: React.MutableRefObject<PadState>
  disabled?: boolean
  onChange?: (dx: number, dy: number) => void
  compact?: boolean
}

const DIRS: DpadDir[] = ['up', 'left', 'down', 'right']
const LABELS: Record<DpadDir, string> = { up: '▲', down: '▼', left: '◀', right: '▶' }
const ARIA: Record<DpadDir, string> = { up: '上へ移動', down: '下へ移動', left: '左へ移動', right: '右へ移動' }

function gridPos(dir: DpadDir): { row: number; col: number } {
  if (dir === 'up') return { row: 1, col: 2 }
  if (dir === 'down') return { row: 3, col: 2 }
  if (dir === 'left') return { row: 2, col: 1 }
  return { row: 2, col: 3 }
}

export default function SfcDpad({ padRef, disabled = false, onChange, compact = false }: Props) {
  const activeRef = useRef<Set<DpadDir>>(new Set())
  const onChangeRef = useRef<Props['onChange']>(onChange)
  onChangeRef.current = onChange
  const cell = compact ? 44 : 56
  const left = compact ? 8 : 12
  const bottom = compact
    ? 'max(64px, calc(env(safe-area-inset-bottom) + 56px))'
    : 'max(84px, calc(env(safe-area-inset-bottom) + 72px))'

  const apply = (): void => {
    const v: Vec = dpadVector(activeRef.current)
    padRef.current = { dx: v.dx, dy: v.dy }
    onChangeRef.current?.(v.dx, v.dy)
  }

  // 画面切替・フォーカス喪失時に押しっぱなしが残らないようにする。
  useEffect(() => {
    const clear = (): void => {
      if (activeRef.current.size === 0) return
      activeRef.current.clear()
      apply()
    }
    window.addEventListener('blur', clear)
    const onCancel = (): void => clear()
    document.addEventListener('pointercancel', onCancel)
    return () => {
      window.removeEventListener('blur', clear)
      document.removeEventListener('pointercancel', onCancel)
      clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const setDir = (dir: DpadDir, on: boolean) => (event: React.PointerEvent): void => {
    if (disabled) return
    event.preventDefault()
    try {
      // ボタン単位でポインタを捕捉し、指がずれても離すまで維持する。
      if (on) event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // jsdom 等では無視する。
    }
    if (on) activeRef.current.add(dir)
    else activeRef.current.delete(dir)
    apply()
  }

  return (
    <div
      data-testid="sfc-dpad"
      data-label-obstacle="true"
      data-compact={compact ? 'true' : 'false'}
      aria-label="方向キー"
      style={{
        position: 'absolute',
        left,
        bottom,
        zIndex: 10,
        display: 'grid',
        gridTemplateColumns: `repeat(3, ${cell}px)`,
        gridTemplateRows: `repeat(3, ${cell}px)`,
        gap: 2,
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
      }}
    >
      {DIRS.map((dir) => {
        const pos = gridPos(dir)
        return (
          <button
            key={dir}
            type="button"
            data-testid={`sfc-dpad-${dir}`}
            aria-label={ARIA[dir]}
            disabled={disabled}
            onPointerDown={setDir(dir, true)}
            onPointerUp={setDir(dir, false)}
            onPointerCancel={setDir(dir, false)}
            onLostPointerCapture={setDir(dir, false)}
            onContextMenu={(e) => e.preventDefault()}
            style={{
              gridRow: pos.row,
              gridColumn: pos.col,
              width: cell,
              height: cell,
              minWidth: cell,
              minHeight: cell,
              borderRadius: compact ? 12 : 14,
              border: '2px solid #eab308',
              background: 'rgba(30,42,90,0.78)',
              color: '#ffffff',
              fontSize: compact ? 18 : 22,
              fontWeight: 900,
              cursor: 'pointer',
              touchAction: 'none',
              userSelect: 'none',
              WebkitUserSelect: 'none',
            }}
          >
            {LABELS[dir]}
          </button>
        )
      })}
    </div>
  )
}
