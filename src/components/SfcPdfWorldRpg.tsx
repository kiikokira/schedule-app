// PDF案内図由来のワールド風2.5DマップのRPG画面（?sfcmap=pdf 時のみ使用）。
// SfcGsiRpg と同じ構造（SfcCampusCanvas・SfcCampusFullMap・D-pad・Eボタン・
// クエスト・SAVE_THROTTLE 2000 + pagehide flush・44px BUTTON_BASE）で、
// シーンとセーブキーだけ pdf-campus 専用に差し替えたもの。legacy/GSI には触れない。
// 施設の長い説明文は歩行マップ上に重ねず、E後の説明カード（interactable.text）に移す。

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import SfcCampusCanvas from './SfcCampusCanvas'
import SfcDpad from './SfcDpad'
import type { CampusQuestSlot } from '../lib/sfcCampusQuests'
import { questPanelState, questSummary, visibleSlots } from '../lib/sfcCampusQuests'
import { isWalkable, type PadState } from '../lib/sfcCampusMovement'
import { loadPdfWorldScene } from '../lib/sfcPdfWorldScene'
import { clearPdfWorldSave, loadPdfWorldSave, savePdfWorldSave } from '../lib/sfcPdfWorldSave'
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
const SAVE_THROTTLE_MS = 2000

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

function backToGsiMap(): void {
  const url = new URL(window.location.href)
  url.searchParams.set('sfcmap', 'tiled')
  window.location.assign(url.toString())
}

// HUDのマップ切替（案内ワールド／GSI／以前の地図／新2.5Dマップ）。?sfcmap の付け替えだけで
// 屋外マップを行き来する（成功パスでも stranded にしない）。
function switchSfcMap(next: 'pdf' | 'tiled' | 'legacy' | 'final25d'): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('sfcmap', next)
  window.location.assign(url.toString())
}

export default function SfcPdfWorldRpg({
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
  const [startAt, setStartAt] = useState<{ x: number; y: number } | undefined>(undefined)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [nearby, setNearby] = useState<Interactable | null>(null)
  const [panel, setPanel] = useState<'quest' | 'info' | null>(null)
  const [mapOpen, setMapOpen] = useState(false)
  const [area, setArea] = useState('SFC案内ワールド')
  const [player, setPlayer] = useState({ x: 0, y: 0 })
  const [visited, setVisited] = useState<string[]>([])
  const playerRef = useRef(player)
  const visitedRef = useRef<string[]>([])
  const lastSaveRef = useRef(0)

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
    setLoadError(null)
    loadPdfWorldScene()
      .then((s) => {
        if (cancelled) return
        // 前回位置の復元（歩行可能な場合のみ。legacy/GSIセーブとは別キー）。
        const saved = loadPdfWorldSave()
        let start = { x: s.spawn.x, y: s.spawn.y }
        let seen: string[] = []
        if (saved) {
          if (isWalkable({ x: saved.x, y: saved.y }, s.walk)) start = { x: saved.x, y: saved.y }
          if (Array.isArray(saved.visitedIds)) seen = saved.visitedIds
        }
        setScene(s)
        setStartAt(start)
        setPlayer(start)
        playerRef.current = start
        setVisited(seen)
        visitedRef.current = seen
        setArea(s.areaAt(start.x, start.y))
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setLoadError(e instanceof Error ? e.message : '地図の読み込みに失敗しました')
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  // タブを閉じる・切り替える直前に位置を確実に保存する（throttle待ちの分を流す）。
  useEffect(() => {
    const flush = (): void => {
      persist(playerRef.current.x, playerRef.current.y, true)
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  const persist = (x: number, y: number, force = false): void => {
    const now = Date.now()
    if (!force && now - lastSaveRef.current < SAVE_THROTTLE_MS) return
    lastSaveRef.current = now
    savePdfWorldSave({ x, y, visitedIds: visitedRef.current, updatedAt: now })
  }

  const markVisited = (item: Interactable): void => {
    if (visitedRef.current.includes(item.id)) return
    visitedRef.current = [...visitedRef.current, item.id]
    setVisited(visitedRef.current)
    persist(playerRef.current.x, playerRef.current.y, true)
  }

  const openInfo = (item: Interactable): void => {
    markVisited(item)
    setPanel('info')
  }

  const state = questPanelState(slots, slotsDone)
  const slotsView = visibleSlots(slots)
  const paused = panel !== null || mapOpen

  return (
    <div data-testid="sfc-pdf-rpg" style={{ maxWidth: 720, margin: '0 auto', padding: 8, color: WHITE }}>
      <div
        data-testid="sfc-pdf-map-card"
        onContextMenu={(e) => e.preventDefault()}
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
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        <div style={{ position: 'absolute', inset: 0 }}>
          {scene ? (
            <SfcCampusCanvas
              scene={scene}
              startAt={startAt}
              padRef={padRef}
              paused={paused}
              hudHeight={hudHeight}
              idleRenderIntervalMs={500}
              onNearbyChange={setNearby}
              onAction={() => {
                if (nearby) openInfo(nearby)
              }}
              onAreaChange={setArea}
              onPlayerMove={(x, y) => {
                setPlayer({ x, y })
                playerRef.current = { x, y }
                persist(x, y)
              }}
              onCancel={() => {
                setPanel(null)
                setMapOpen(false)
              }}
            />
          ) : loadError ? (
            <div
              data-testid="sfc-pdf-error"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                height: '100%',
                padding: 16,
                color: WHITE,
                textAlign: 'center',
              }}
            >
              <strong style={{ fontSize: 16 }}>地図の読み込みに失敗しました</strong>
              <span style={{ fontSize: 13, opacity: 0.85 }}>{loadError}</span>
              <button
                type="button"
                data-testid="sfc-pdf-retry"
                onClick={() => setAttempt((n) => n + 1)}
                style={{ ...BUTTON_BASE, width: '100%', maxWidth: 320 }}
              >
                もう一度読み込む
              </button>
              <button
                type="button"
                data-testid="sfc-pdf-back-gsi"
                onClick={backToGsiMap}
                style={{ ...BUTTON_BASE, width: '100%', maxWidth: 320, background: '#475569' }}
              >
                GSIマップに戻る
              </button>
            </div>
          ) : (
            <div
              data-testid="sfc-pdf-loading"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: WHITE }}
            >
              地図読込中…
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
            <span data-testid="sfc-pdf-area" style={{ fontSize: 12, fontWeight: 700 }}>
              📍 {area}
            </span>
            <span data-testid="sfc-pdf-level" style={{ fontSize: 16, fontWeight: 900 }}>
              Lv.{level} {title}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span data-testid="sfc-pdf-exp" style={{ fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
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
            <span data-testid="sfc-pdf-pages" style={{ fontSize: 12, fontWeight: 700 }}>
              今日 {todayPages}p / 累計 {totalPages}p
            </span>
            <span data-testid="sfc-pdf-credit" style={{ fontSize: 11, fontWeight: 700, color: GOLD }}>
              SFC案内図をもとに再描画
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, pointerEvents: 'auto' }}>
            <button
              type="button"
              data-testid="sfc-pdf-map-button"
              onClick={() => setMapOpen(true)}
              style={BUTTON_BASE}
            >
              全体マップ
            </button>
            <button
              type="button"
              data-testid="sfc-pdf-quest-button"
              onClick={() => setPanel('quest')}
              style={BUTTON_BASE}
            >
              クエスト {questSummary(slots, slotsDone)}
            </button>
            <button
              type="button"
              data-testid="sfc-pdf-switch-final25d"
              onClick={() => switchSfcMap('final25d')}
              style={{ ...BUTTON_BASE, fontSize: 12, padding: '8px 6px' }}
            >
              新2.5Dマップ
            </button>
            <div role="group" aria-label="マップ切替" style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                data-testid="sfc-pdf-map-switch-pdf"
                onClick={() => switchSfcMap('pdf')}
                style={{ ...BUTTON_BASE, fontSize: 12, padding: '8px 6px' }}
              >
                案内ワールド
              </button>
              <button
                type="button"
                data-testid="sfc-pdf-map-switch-gsi"
                onClick={() => switchSfcMap('tiled')}
                style={{ ...BUTTON_BASE, fontSize: 12, padding: '8px 6px' }}
              >
                GSI
              </button>
              <button
                type="button"
                data-testid="sfc-pdf-map-switch-legacy"
                onClick={() => switchSfcMap('legacy')}
                style={{ ...BUTTON_BASE, fontSize: 12, padding: '8px 6px' }}
              >
                以前の地図
              </button>
            </div>
          </div>
        </div>

        {nearby ? (
          <div
            data-testid="sfc-pdf-nearby"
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
          data-testid="sfc-pdf-action-button"
          aria-label="調べる"
          disabled={nearby === null}
          onClick={() => {
            if (nearby) openInfo(nearby)
          }}
          style={{
            ...BUTTON_BASE,
            touchAction: 'none',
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

        <SfcDpad padRef={padRef} disabled={!scene || paused} />

        {panel ? (
          <>
            <div
              aria-hidden="true"
              onClick={() => setPanel(null)}
              style={{ position: 'absolute', inset: 0, zIndex: 14, background: 'rgba(3,10,24,0.55)' }}
            />
            <div
              data-testid={panel === 'quest' ? 'sfc-pdf-quest-panel' : 'sfc-pdf-info-panel'}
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
                <div data-testid="sfc-pdf-quest-sheet">
                  <strong style={{ fontSize: 15, color: NAVY }}>🗺️ 周辺探索クエスト</strong>
                  {state === 'done' ? (
                    <div data-testid="pdf-done" style={{ marginTop: 8, fontWeight: 900, color: NAVY }}>
                      🎉 全完了！
                    </div>
                  ) : state === 'empty' ? (
                    <div data-testid="pdf-empty" style={{ marginTop: 8 }}>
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
                    <div data-testid="pdf-slots" style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {slotsView.map((slot, i) => (
                        <button
                          key={`${slot.title}-${i}`}
                          type="button"
                          data-testid={`pdf-slot-${i}`}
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
                      data-testid="pdf-bulletin"
                      style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: NAVY, color: WHITE, fontSize: 13, fontWeight: 700 }}
                    >
                      📋 {bulletin}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div>
                  <strong style={{ fontSize: 16, color: NAVY }}>{nearby?.title}</strong>
                  {nearby && visited.includes(nearby.id) ? (
                    <span data-testid="sfc-pdf-visited" style={{ marginLeft: 8, fontSize: 12, fontWeight: 900, color: '#15803d' }}>
                      ✅ 調査済み
                    </span>
                  ) : null}
                  {nearby?.text ? (
                    <p style={{ margin: '8px 0', fontSize: 14 }}>{nearby.text}</p>
                  ) : null}
                </div>
              )}
              <button
                type="button"
                data-testid="sfc-pdf-close-panel"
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
        左下の方向キーかマップなぞりで移動・近くでE（キーボードは矢印/WASD）
      </p>
      <button
        type="button"
        data-testid="sfc-pdf-reset-save"
        onClick={() => {
          clearPdfWorldSave()
          if (scene) {
            setStartAt({ x: scene.spawn.x, y: scene.spawn.y })
            setPlayer({ x: scene.spawn.x, y: scene.spawn.y })
            setVisited([])
            visitedRef.current = []
            // pagehide flush が読む playerRef と throttle 基準の lastSaveRef も
            // スポーンに戻す（戻さないと古い座標が復元・再保存される）。
            playerRef.current = { x: scene.spawn.x, y: scene.spawn.y }
            lastSaveRef.current = 0
          }
        }}
        style={{ ...BUTTON_BASE, width: '100%', background: 'transparent', color: NAVY, borderColor: NAVY, fontSize: 12 }}
      >
        位置をリセット（スポーンに戻る）
      </button>
    </div>
  )
}
