// 全体マップ。現在のシーンの地形描画を縮小し、自分の位置と
// インタラクタブル（階段・EV・入口など）を重ねる。
// Phase 12 Task 3: 屋外は地図エリアと施設リストを分離し、周辺レイヤ切替を追加。
// 屋内分岐の見た目・振る舞いは従来どおり（変更なし）。
import { useEffect, useRef, useState } from 'react'
import type { Scene } from '../lib/sfcScene'
import { FACILITY_ANCHORS } from '../lib/sfcCampusFacilities'

type Props = {
  scene: Scene
  playerX: number
  playerY: number
  onClose: () => void
}

const NAVY = '#1e2a5a'
const GOLD = '#eab308'

/** 座標未確認の施設（x/y = -1）。地図表示もカメラジャンプもしない。 */
const UNKNOWN_FACILITIES = FACILITY_ANCHORS.filter((a) => a.confidence === 'unknown')

const FACILITY_LIST_MAX_HEIGHT = 240

export default function SfcCampusFullMap({ scene, playerX, playerY, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const mapScrollRef = useRef<HTMLDivElement | null>(null)
  const [zoomed, setZoomed] = useState(false)
  // 周辺レイヤ切替。既定OFF＝キャンパスのみ（Task 2 以降 scene.labels はキャンパスのみ）。
  const [showSurroundings, setShowSurroundings] = useState(false)
  // 施設チップ→マーカーのジャンプ先（ハイライト＋スクロール）。
  const [jumpTargetId, setJumpTargetId] = useState<string | null>(null)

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

  // 拡大時はキャンパス集中域（cameraBounds）を初期中心にする。
  // 非スクロール時（全体表示）はフルフレームのまま（％配置マーカーで位置は正しい）。
  useEffect(() => {
    if (!zoomed) return
    const el = mapScrollRef.current
    const bounds = scene.cameraBounds
    if (!el || !bounds) return
    const cx = (((bounds.minX + bounds.maxX) / 2) / scene.mapW) * el.scrollWidth
    const cy = (((bounds.minY + bounds.maxY) / 2) / scene.mapH) * el.scrollHeight
    el.scrollLeft = Math.max(0, cx - el.clientWidth / 2)
    el.scrollTop = Math.max(0, cy - el.clientHeight / 2)
  }, [zoomed, scene])

  const heading = scene.isIndoor ? `🗺️ ${scene.title} フロアマップ` : '🗺️ SFCキャンパス全体マップ'

  const jumpTo = (id: string, x: number, y: number) => {
    setJumpTargetId(id)
    const el = mapScrollRef.current
    if (!el) return
    const left = (x / scene.mapW) * el.scrollWidth - el.clientWidth / 2
    const top = (y / scene.mapH) * el.scrollHeight - el.clientHeight / 2
    el.scrollLeft = Math.max(0, left)
    el.scrollTop = Math.max(0, top)
  }

  const header = (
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
  )

  const mapArea = (
    <div
      data-testid="sfc-map-area"
      data-focus={scene.cameraBounds ? 'campus' : 'full'}
      ref={mapScrollRef}
      style={{ width: '100%', overflowX: zoomed ? 'auto' : 'hidden', overflowY: 'hidden' }}
    >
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
        {scene.interactables.map((h) => {
          const highlighted = jumpTargetId === h.id
          return (
            <span
              key={h.id}
              data-testid="sfc-full-map-hotspot"
              data-highlighted={highlighted ? 'true' : 'false'}
              aria-label={h.title}
              style={{
                position: 'absolute',
                left: `${(h.x / scene.mapW) * 100}%`,
                top: `${(h.y / scene.mapH) * 100}%`,
                width: highlighted ? 14 : 8,
                height: highlighted ? 14 : 8,
                marginLeft: highlighted ? -7 : -4,
                marginTop: highlighted ? -7 : -4,
                borderRadius: '50%',
                background: highlighted ? '#fff' : GOLD,
                border: highlighted ? `2px solid ${GOLD}` : '1px solid #1e2a5a',
                boxShadow: highlighted ? '0 0 8px rgba(234,179,8,0.9)' : 'none',
              }}
            />
          )
        })}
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
  )

  const shell = (body: React.ReactNode) => (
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
      {header}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 12px 12px' }}>
        {body}
      </div>
    </div>
  )

  // 屋内は従来表示のまま（チップ＝部屋名、トグルなし）。
  if (scene.isIndoor) {
    return shell(
      <>
        {mapArea}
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
      </>,
    )
  }

  // 屋外：キャンパス施設チップ（ジャンプあり）＋周辺トグルON時のみラベル限定・未確認を表示。
  const interactableTitles = new Set(scene.interactables.map((h) => h.title))
  const labelOnlyEntries = scene.labels.filter((label) => label.text && !interactableTitles.has(label.text))

  return shell(
    <>
      {mapArea}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 800 }}>🏫 施設リスト</span>
          <button
            type="button"
            data-testid="sfc-map-surroundings-toggle"
            aria-pressed={showSurroundings}
            aria-label="周辺施設の表示切替"
            onClick={() => setShowSurroundings((value) => !value)}
            style={{
              minHeight: 44,
              minWidth: 44,
              padding: '0 12px',
              border: `2px solid ${GOLD}`,
              borderRadius: 10,
              background: showSurroundings ? GOLD : '#475569',
              color: showSurroundings ? NAVY : '#fff',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {showSurroundings ? '周辺を隠す' : '周辺を表示'}
          </button>
        </div>
        <div
          data-testid="sfc-map-facility-list"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 4,
            marginTop: 6,
            maxHeight: FACILITY_LIST_MAX_HEIGHT,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            padding: 2,
          }}
        >
          {scene.interactables.map((h) => (
            <button
              key={h.id}
              type="button"
              data-testid="sfc-map-facility-chip"
              data-facility-id={h.id}
              aria-current={jumpTargetId === h.id}
              aria-label={`${h.title}へ移動`}
              onClick={() => jumpTo(h.id, h.x, h.y)}
              style={{
                padding: '6px 10px',
                borderRadius: 999,
                background: jumpTargetId === h.id ? GOLD : 'rgba(255,255,255,0.14)',
                border: '1px solid rgba(234,179,8,0.8)',
                color: jumpTargetId === h.id ? NAVY : '#fff',
                fontSize: 12,
                fontWeight: 700,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
              }}
            >
              📍 {h.title}
            </button>
          ))}
          {showSurroundings &&
            labelOnlyEntries.map((label, i) => (
              <span
                key={`${label.text}-${i}`}
                data-testid="sfc-map-facility-label-only"
                title="ラベルのみ（地図ジャンプなし）"
                style={{
                  padding: '6px 10px',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.07)',
                  border: '1px dashed rgba(234,179,8,0.5)',
                  fontSize: 12,
                  whiteSpace: 'nowrap',
                }}
              >
                {label.text}
              </span>
            ))}
          {showSurroundings &&
            UNKNOWN_FACILITIES.map((f) => (
              <button
                key={f.id}
                type="button"
                disabled
                data-testid="sfc-map-facility-unknown"
                title="位置未確認のため地図ジャンプなし"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 10px',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.07)',
                  border: '1px solid rgba(148,163,184,0.6)',
                  color: '#cbd5e1',
                  fontSize: 12,
                  whiteSpace: 'nowrap',
                  cursor: 'not-allowed',
                }}
              >
                {f.name}
                <span
                  style={{
                    padding: '1px 6px',
                    borderRadius: 999,
                    background: '#475569',
                    color: '#fff',
                    fontSize: 10,
                    fontWeight: 800,
                  }}
                >
                  位置未確認
                </span>
              </button>
            ))}
        </div>
      </div>
    </>,
  )
}
