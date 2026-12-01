// 全体マップ。現在のシーンの地形描画を縮小し、自分の位置と
// インタラクタブル（階段・EV・入口など）を重ねる。
import { useEffect, useRef, useState } from 'react'
import type { Scene } from '../lib/sfcScene'

type Props = {
  scene: Scene
  playerX: number
  playerY: number
  onClose: () => void
}

const NAVY = '#1e2a5a'
const GOLD = '#eab308'

export default function SfcCampusFullMap({ scene, playerX, playerY, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [zoomed, setZoomed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const base = document.createElement('canvas')
    base.width = scene.mapW
    base.height = scene.mapH
    const baseCtx = base.getContext('2d')
    if (!baseCtx) return
    scene.drawBase(baseCtx)
    canvas.width = scene.mapW
    canvas.height = scene.mapH
    ctx.imageSmoothingEnabled = false
    ctx.clearRect(0, 0, scene.mapW, scene.mapH)
    ctx.drawImage(base, 0, 0)
    scene.drawLabels(ctx, { x: 0, y: 0, w: scene.mapW, h: scene.mapH })
  }, [scene])

  const heading = scene.isIndoor ? `🗺️ ${scene.title} フロアマップ` : '🗺️ SFCキャンパス全体マップ'

  return (
    <div
      data-testid="sfc-map-overlay"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 20,
        display: 'flex',
        flexDirection: 'column',
        overflowY: 'auto',
        background: `linear-gradient(180deg, ${NAVY} 0%, #0b1f16 100%)`,
        touchAction: 'pan-y',
        overscrollBehavior: 'contain',
      }}
    >
      <div
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '10px 12px',
          background: NAVY,
          borderBottom: `1px solid ${GOLD}`,
        }}
      >
        <strong data-testid="sfc-map-title" style={{ fontSize: 16 }}>
          {heading}
        </strong>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            data-testid="sfc-map-zoom"
            onClick={() => setZoomed((value) => !value)}
            style={{
              minHeight: 44,
              minWidth: 44,
              border: `2px solid ${GOLD}`,
              borderRadius: 10,
              background: zoomed ? GOLD : '#475569',
              color: zoomed ? NAVY : '#fff',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {zoomed ? '縮小' : '拡大'}
          </button>
          <button
            type="button"
            data-testid="sfc-map-close"
            onClick={onClose}
            style={{
              minHeight: 44,
              minWidth: 44,
              border: `2px solid ${GOLD}`,
              borderRadius: 10,
              background: '#475569',
              color: '#fff',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            閉じる
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 12px 12px' }}>
        <div style={{ width: '100%', overflowX: zoomed ? 'auto' : 'hidden', overflowY: 'hidden' }}>
        <div
          style={{
            position: 'relative',
            width: zoomed ? '180%' : '100%',
            maxWidth: zoomed ? 'none' : 900,
            aspectRatio: `${scene.mapW} / ${scene.mapH}`,
            margin: zoomed ? '0' : '0 auto',
            flexShrink: 0,
            borderRadius: 8,
            border: `1px solid ${GOLD}`,
            background: '#0b1f16',
            overflow: 'hidden',
          }}
        >
          <canvas
            data-testid="sfc-full-map-canvas"
            aria-label={`${scene.title}のマップ`}
            ref={canvasRef}
            style={{ width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated' }}
          />
          {scene.interactables.map((h) => (
            <span
              key={h.id}
              data-testid="sfc-full-map-hotspot"
              aria-label={h.title}
              style={{
                position: 'absolute',
                left: `${(h.x / scene.mapW) * 100}%`,
                top: `${(h.y / scene.mapH) * 100}%`,
                width: 8,
                height: 8,
                marginLeft: -4,
                marginTop: -4,
                borderRadius: '50%',
                background: GOLD,
                border: '1px solid #1e2a5a',
              }}
            />
          ))}
          <span
            data-testid="sfc-full-map-player"
            aria-label="現在地"
            style={{
              position: 'absolute',
              left: `${(playerX / scene.mapW) * 100}%`,
              top: `${(playerY / scene.mapH) * 100}%`,
              width: 10,
              height: 10,
              marginLeft: -5,
              marginTop: -5,
              borderRadius: '50%',
              background: '#f8fafc',
              border: `2px solid ${NAVY}`,
            }}
          />
        </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {scene.labels.filter((label) => label.text).map((label, i) => (
            <span
              key={`${label.text}-${i}`}
              style={{
                padding: '4px 8px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.14)',
                border: '1px solid rgba(234,179,8,0.6)',
                fontSize: 11,
                whiteSpace: 'nowrap',
              }}
            >
              {label.text}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
