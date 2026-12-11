// GSIベクトルタイル由来マップのRPG画面（?sfcmap=tiled 時のみ使用）。
// 既存 SfcCampusRpg・SfcCampusCanvas・SfcCampusFullMap・移動エンジンを再利用し、
// シーン差し替えだけでGSIマップを探索できる。legacy既定には一切触れない。

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import SfcCampusCanvas from './SfcCampusCanvas'
import type { CampusQuestSlot } from '../lib/sfcCampusQuests'
import { questPanelState, questSummary, visibleSlots } from '../lib/sfcCampusQuests'
import type { PadState } from '../lib/sfcCampusMovement'
import { gsiVectorTileCreditLine } from '../lib/sfcAttribution'
import { loadGsiScene } from '../lib/sfcGsiScene'
import type { Interactable, Scene } from '../lib/sfcScene'
import SfcCampusFullMap from './SfcCampusFullMap'

type Props = {
  level: number
  title: string
  expInLevel: number
  todayPages: number
  totalPages: number
  slots: CampusQuestSlot[]
  slotsDone?: boolean
  bulletin?: string
  onOpenToday: () => void
  onOpenBook: (bookId: string) => void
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
  touchAction: 'none',
}

export default function SfcGsiRpg({
  level,
  title,
  expInLevel,
  todayPages,
  totalPages,
  slots,
  slotsDone = false,
  bulletin,
  onOpenToday,
  onOpenBook,
}: Props) {
  const padRef = useRef<PadState>({ dx: 0, dy: 0 })
  const [scene, setScene] = useState<Scene | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [nearby, setNearby] = useState<Interactable | null>(null)
  const [panel, setPanel] = useState<'quest' | 'info' | null>(null)
  const [mapOpen, setMapOpen] = useState(false)
  const [area, setArea] = useState('SFC周辺')
  const [player, setPlayer] = useState({ x: 0, y: 0 })

  const hudRef = useRef<HTMLDivElement | null>(null)
  const [hudHeight, setHudHeight] = useState(96)
  useEffect(() => {
    const el = hudRef.current
    if (!el) return
    const update = (): void => {
      const h = el.getBoundingClientRect().height
      if (h > 0) setHudHeight(h)
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    let cancelled = false
    loadGsiScene()
      .then((s) => {
        if (cancelled) return
        setScene(s)
        setArea(s.areaAt(s.spawn.x, s.spawn.y))
        setPlayer({ x: s.spawn.x, y: s.spawn.y })
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setLoadError(e instanceof Error ? e.message : '地図の読み込みに失敗しました')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const state = questPanelState(slots, slotsDone)
  const slotsView = visibleSlots(slots)

  return (
    <div data-testid="sfc-gsi-rpg" style={{ maxWidth: 720, margin: '0 auto', padding: 8, color: WHITE }}>
      <div
        data-testid="sfc-gsi-map-card"
        style={{
          position: 'relative',
          height: 'min(70vh, 640px)',
          minHeight: 420,
          borderRadius: 16,
          overflow: 'hidden',
          border: `2px solid ${GOLD}`,
          background: '#0b1f16',
          touchAction: 'none',
          overscrollBehavior: 'contain',
        }}
      >
        <div style={{ position: 'absolute', inset: 0 }}>
          {scene ? (
            <SfcCampusCanvas
              scene={scene}
              padRef={padRef}
              paused={panel !== null || mapOpen}
              hudHeight={hudHeight}
              onNearbyChange={setNearby}
              onAction={() => {
                if (nearby) setPanel('info')
              }}
              onAreaChange={setArea}
              onPlayerMove={(x, y) => setPlayer({ x, y })}
              onCancel={() => {
                setPanel(null)
                setMapOpen(false)
              }}
            />
          ) : (
            <div
              data-testid="sfc-gsi-loading"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: WHITE }}
            >
              {loadError ?? '地図読込中…'}
            </div>
          )}
        </div>

        <div
          ref={hudRef}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 10,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            padding: '10px 12px max(12px, env(safe-area-inset-top))',
            background: 'rgba(30,42,90,0.92)',
            boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
            pointerEvents: 'none',
          }}
        >
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span data-testid="sfc-gsi-area" style={{ fontSize: 12, fontWeight: 700 }}>
              📍 {area}
            </span>
            <span data-testid="sfc-gsi-level" style={{ fontSize: 16, fontWeight: 900 }}>
              Lv.{level} {title}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span data-testid="sfc-gsi-exp" style={{ fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
                EXP {expInLevel}/1000
              </span>
              <span
                aria-hidden="true"
                style={{
                  display: 'inline-block',
                  width: 72,
                  height: 8,
                  borderRadius: 4,
                  background: 'rgba(255,255,255,0.25)',
                  overflow: 'hidden',
                }}
              >
                <span style={{ display: 'block', width: `${expInLevel / 10}%`, height: '100%', background: GOLD }} />
              </span>
            </div>
            <span data-testid="sfc-gsi-pages" style={{ fontSize: 12, fontWeight: 700 }}>
              今日 {todayPages}p / 累計 {totalPages}p
            </span>
            <span data-testid="sfc-gsi-credit" style={{ fontSize: 11, fontWeight: 700, color: GOLD }}>
              {gsiVectorTileCreditLine({ usesGsiVectorTiles: true })}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, pointerEvents: 'auto' }}>
            <button
              type="button"
              data-testid="sfc-gsi-map-button"
              onClick={() => setMapOpen(true)}
              style={BUTTON_BASE}
            >
              全体マップ
            </button>
            <button
              type="button"
              data-testid="sfc-gsi-quest-button"
              onClick={() => setPanel('quest')}
              style={BUTTON_BASE}
            >
              クエスト {questSummary(slots, slotsDone)}
            </button>
          </div>
        </div>

        {nearby ? (
          <div
            data-testid="sfc-gsi-nearby"
            style={{
              position: 'absolute',
              left: '50%',
              transform: 'translateX(-50%)',
              bottom: 'max(16px, env(safe-area-inset-bottom))',
              zIndex: 10,
              padding: '6px 10px',
              borderRadius: 999,
              background: 'rgba(30,42,90,0.92)',
              border: `1px solid ${GOLD}`,
              fontSize: 13,
              fontWeight: 800,
              whiteSpace: 'nowrap',
              pointerEvents: 'none',
            }}
          >
            E {nearby.title}
          </div>
        ) : null}

        <button
          type="button"
          data-testid="sfc-gsi-action-button"
          aria-label="調べる"
          disabled={nearby === null}
          onClick={() => {
            if (nearby) setPanel('info')
          }}
          style={{
            ...BUTTON_BASE,
            position: 'absolute',
            right: 12,
            bottom: 'max(12px, env(safe-area-inset-bottom))',
            zIndex: 10,
            width: 56,
            height: 56,
            minWidth: 56,
            minHeight: 56,
            borderRadius: '50%',
            fontSize: 22,
            opacity: nearby ? 1 : 0.45,
          }}
        >
          E
        </button>

        {panel ? (
          <>
            <div
              aria-hidden="true"
              onClick={() => setPanel(null)}
              style={{ position: 'absolute', inset: 0, zIndex: 14, background: 'rgba(3,10,24,0.55)' }}
            />
            <div
              data-testid={panel === 'quest' ? 'sfc-gsi-quest-panel' : 'sfc-gsi-info-panel'}
              role="dialog"
              aria-modal="true"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                zIndex: 15,
                maxHeight: '70%',
                overflowY: 'auto',
                padding: '12px 12px max(12px, env(safe-area-inset-bottom))',
                borderTop: `3px solid ${GOLD}`,
                borderRadius: '16px 16px 0 0',
                background: '#f8fafc',
                color: '#111827',
              }}
            >
              {panel === 'quest' ? (
                <div data-testid="sfc-gsi-quest-sheet">
                  <strong style={{ fontSize: 15, color: NAVY }}>🗺️ 周辺探索クエスト</strong>
                  {state === 'done' ? (
                    <div data-testid="gsi-done" style={{ marginTop: 8, fontWeight: 900, color: NAVY }}>
                      🎉 全完了！
                    </div>
                  ) : state === 'empty' ? (
                    <div data-testid="gsi-empty" style={{ marginTop: 8 }}>
                      <div style={{ fontSize: 14 }}>今日の枠はまだありません</div>
                      <button
                        type="button"
                        onClick={onOpenToday}
                        style={{ ...BUTTON_BASE, marginTop: 8, width: '100%', background: NAVY }}
                      >
                        今日の計画を開く
                      </button>
                    </div>
                  ) : (
                    <div data-testid="gsi-slots" style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {slotsView.map((slot, i) => (
                        <button
                          key={`${slot.title}-${i}`}
                          type="button"
                          data-testid={`gsi-slot-${i}`}
                          onClick={() => {
                            if (slot.bookId) onOpenBook(slot.bookId)
                            else onOpenToday()
                          }}
                          style={{ ...BUTTON_BASE, width: '100%', textAlign: 'left', background: '#eef2ff', color: '#111827' }}
                        >
                          {slot.title}
                        </button>
                      ))}
                    </div>
                  )}
                  {bulletin ? (
                    <div
                      data-testid="gsi-bulletin"
                      style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: NAVY, color: WHITE, fontSize: 13, fontWeight: 700 }}
                    >
                      📋 {bulletin}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div>
                  <strong style={{ fontSize: 16, color: NAVY }}>{nearby?.title}</strong>
                  <p style={{ margin: '8px 0', fontSize: 14 }}>GSIベクトルタイル由来の地点です（詳細は今後追加）。</p>
                </div>
              )}
              <button
                type="button"
                data-testid="sfc-gsi-close-panel"
                onClick={() => setPanel(null)}
                style={{ ...BUTTON_BASE, marginTop: 10, width: '100%', background: '#475569' }}
              >
                閉じる
              </button>
            </div>
          </>
        ) : null}

        {mapOpen && scene ? (
          <SfcCampusFullMap scene={scene} playerX={player.x} playerY={player.y} onClose={() => setMapOpen(false)} />
        ) : null}
      </div>

      <p style={{ margin: '8px 4px', textAlign: 'center', color: NAVY, fontSize: 12, fontWeight: 700 }}>
        マップをなぞって移動・近くでE（キーボードは矢印/WASD）
      </p>
    </div>
  )
}
