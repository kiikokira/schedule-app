// SFCキャンパス2D RPGの画面。HUD・クエストシート・全体マップ・十字キーを
// マップカードの中にまとめ、ゲームループは SfcCampusCanvas に任せる。
// 屋外と図書館の屋内は Scene で切り替え、移動時は約1秒の暗転を挟む。
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import SfcCampusCanvas from './SfcCampusCanvas'
import SfcDpad from './SfcDpad'
import { lazy, Suspense } from 'react'

// GSIマップ画面は遅延読み込みにし、legacyバンドルに含めない（初回表示時のみ取得）。
const SfcGsiRpg = lazy(() => import('./SfcGsiRpg'))
// PDF案内図ワールドも遅延読み込みにし、legacyバンドルに含めない。
const SfcPdfWorldRpg = lazy(() => import('./SfcPdfWorldRpg'))
// 完成済み2.5Dマップ（Phase 3-C最終データ）も遅延読み込みにし、既存バンドルに含めない。
const SfcFinal25DRpg = lazy(() => import('./SfcFinal25DRpg'))
const SfcRealCampusMap = lazy(() => import('./SfcRealCampusMap'))
import type { CampusQuestSlot } from '../lib/sfcCampusQuests'
import { questPanelState, questSummary, visibleSlots } from '../lib/sfcCampusQuests'
import { isWalkable, type PadState } from '../lib/sfcCampusMovement'
import { loadCampusSave, saveCampusSave } from '../lib/sfcCampusSave'
import { LIBRARY_SCENE_IDS, type LibrarySceneId } from '../lib/sfcLibraryFloors'
import {
  elevatorLanding,
  getScene,
  isSceneId,
  type Interactable,
  type SceneId,
} from '../lib/sfcScene'
import { FADE_HOLD_MS, FADE_IN_MS, FADE_OUT_MS, navFor } from '../lib/sfcSceneNav'
import SfcCampusFullMap from './SfcCampusFullMap'
import { useSfcMobileOnly25D } from '../lib/sfcMobileMapPolicy'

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
  onBackHome?: () => void
}

type Panel =
  | { kind: 'quest' }
  | { kind: 'info'; item: Interactable }
  | { kind: 'elevator' }

type Fade = {
  phase: 'out' | 'hold' | 'in'
  label: string
  to: { scene: SceneId; x: number; y: number }
}

const NAVY = '#1e2a5a'
const GOLD = '#eab308'
const WHITE = '#ffffff'
// GSIと同じ間引き間隔。移動中の連続書き込みを抑え、タブを閉じる直前にflushする。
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

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// `?sfcdebug=1&sfcscene=mu-2f&x=100&y=120` で開始シーンと開始位置を差し替えられる。
// 開発時のフロア確認用で、通常のURLでは何も変わらない。
function readDebugStart(): { scene: SceneId; at?: { x: number; y: number } } {
  if (typeof window === 'undefined') return { scene: 'campus' }
  const params = new URLSearchParams(window.location.search)
  if (params.get('sfcdebug') !== '1') return { scene: 'campus' }
  const scene = params.get('sfcscene')
  const x = Number(params.get('x'))
  const y = Number(params.get('y'))
  const at =
    params.has('x') && params.has('y') && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined
  return { scene: isSceneId(scene) ? scene : 'campus', at }
}

function shortFloorLabel(id: LibrarySceneId): string {
  return getScene(id).title.replace('Μメディアセンター ', '')
}

// HUDのマップ切替（案内ワールド／GSI／以前の地図／新2.5Dマップ）。既定表示は新2.5Dマップで、
// ?sfcmap の付け替えだけで屋外マップを行き来する。
function switchSfcMap(next: 'pdf' | 'tiled' | 'legacy' | 'final25d'): void {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  url.searchParams.set('sfcmap', next)
  window.location.assign(url.toString())
}

export default function SfcCampusRpg({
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
  onBackHome,
}: Props) {
  // 既定2.5D化に伴い、legacy専用のセーブ復元が既定表示時にlocalStorageを読まないよう、
  // 表示パス判定をhooksより前で確定させる（Phase8由来の復元仕様自体は変えない）。
  const sfcmapParam =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('sfcmap') : null
  // Smartphone policy: only the existing 2.5D map is exposed. Other map
  // screens (aerial / first-person / GSI / PDF / legacy RPG) are removed from
  // the smartphone route regardless of ?sfcmap; desktop behavior is unchanged.
  const mobileOnly25D = useSfcMobileOnly25D()
  const padRef = useRef<PadState>({ dx: 0, dy: 0 })
  const [debugStart] = useState(readDebugStart)
  // 前回位置の復元（歩行可能な場合のみ。なければ何もしない＝spawnのまま）。
  // デバッグ指定（?sfcdebug=1）があればセーブより優先し、復元しない。
  const [restoredStart] = useState<{ scene: SceneId; at: { x: number; y: number } } | null>(() => {
    // legacy表示パスのときだけ復元する。既定表示時はlocalStorageを読まない。
    if (sfcmapParam !== 'legacy') {
      return null
    }
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('sfcdebug') === '1') {
      return null
    }
    const saved = loadCampusSave()
    if (!saved) return null
    const savedScene = saved.sceneId
    if (!isSceneId(savedScene)) return null
    try {
      const s = getScene(savedScene)
      if (!isWalkable({ x: saved.x, y: saved.y }, s.walk)) return null
      return { scene: savedScene, at: { x: saved.x, y: saved.y } }
    } catch {
      return null
    }
  })
  const initialScene: SceneId =
    debugStart.at || debugStart.scene !== 'campus' ? debugStart.scene : (restoredStart?.scene ?? debugStart.scene)
  const initialAt = debugStart.at ?? (restoredStart && restoredStart.scene === initialScene ? restoredStart.at : undefined)
  // 復元位置は初回マウントのシーン専用。遷移着地でクリアし、以後はspawn運用に戻す。
  const [canvasStartAt, setCanvasStartAt] = useState(initialAt)
  const [sceneId, setSceneId] = useState<SceneId>(initialScene)
  const [nearby, setNearby] = useState<Interactable | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [mapOpen, setMapOpen] = useState(false)
  const [area, setArea] = useState(() => getScene(initialScene).areaAt(
    initialAt?.x ?? getScene(initialScene).spawn.x,
    initialAt?.y ?? getScene(initialScene).spawn.y,
  ))
  const [player, setPlayer] = useState(() => {
    const s = getScene(initialScene)
    return initialAt ?? { x: s.spawn.x, y: s.spawn.y }
  })
  const [fade, setFade] = useState<Fade | null>(null)

  // セーブ用の最新位置・シーン（throttleとpagehide flushのためrefで保持）。
  // legacyはvisited追跡を持たないためvisitedIdsは空配列のまま形状だけ合わせる。
  const playerRef = useRef(player)
  const sceneIdRef = useRef<SceneId>(initialScene)
  sceneIdRef.current = sceneId
  const lastSaveRef = useRef(0)

  const persist = (x: number, y: number, sceneOverride?: SceneId, force = false): void => {
    const now = Date.now()
    if (!force && now - lastSaveRef.current < SAVE_THROTTLE_MS) return
    lastSaveRef.current = now
    saveCampusSave({ x, y, sceneId: sceneOverride ?? sceneIdRef.current, visitedIds: [], updatedAt: now })
  }

  // タブを閉じる・切り替える直前に位置を確実に保存する（throttle待ちの分を流す）。
  // legacy以外の表示時はlegacyキーへ書かない（legacy表示パスのみflushする）。
  useEffect(() => {
    const flush = (): void => {
      if (sfcmapParam !== 'legacy') return
      persist(playerRef.current.x, playerRef.current.y, undefined, true)
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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

  const scene = getScene(sceneId)

  // 連打で二重遷移しないよう、state より先に ref で受ける。
  const fadeRef = useRef<Fade | null>(null)
  const timersRef = useRef<number[]>([])
  const applyFade = (next: Fade | null): void => {
    fadeRef.current = next
    setFade(next)
  }

  const clearTimers = (): void => {
    for (const t of timersRef.current) window.clearTimeout(t)
    timersRef.current = []
  }

  useEffect(() => clearTimers, [])

  // 屋外マップの振り分け（フックより後ろの早期リターンなので、hooksの呼び出し順序は変わらない）。
  // 既定（?sfcmap なし／final25d／その他）は Phase 3-C最終2.5Dマップ画面。
  // `?sfcmap=pdf` → PDF案内図ワールド。
  // `?sfcmap=tiled` → 後方互換としてGSI由来マップ画面（旧マップへの戻り先）。
  // `?sfcmap=legacy` 指定時のみlegacy表示に切り替える（フォールバック）。
  // sfcmapParamはコンポーネント先頭で確定済み（復元ガードと共用）。
  // スマートフォンでは既存2.5Dマップのみを表示し、その他の地図は提供しない。
  if (mobileOnly25D) {
    return (
      <Suspense fallback={<div data-testid="sfc-final25d-lazy-loading">地図読込中…</div>}>
        <SfcFinal25DRpg onBackHome={onBackHome} />
      </Suspense>
    )
  }

  if (sfcmapParam === 'pdf') {
    return (
      <Suspense fallback={<div data-testid="sfc-pdf-loading">地図読込中…</div>}>
        <SfcPdfWorldRpg
          level={level}
          title={title}
          expInLevel={expInLevel}
          todayPages={todayPages}
          totalPages={totalPages}
          slots={slots}
          slotsDone={slotsDone}
          bulletin={bulletin}
          onOpenToday={onOpenToday}
          onOpenBook={onOpenBook}
        />
      </Suspense>
    )
  }

  if (sfcmapParam === 'aerial' || sfcmapParam === 'firstperson') {
    return (
      <Suspense fallback={<div data-testid="sfc-real-lazy-loading">地図を読込中（Phase 25）…</div>}>
        <SfcRealCampusMap initialMode={sfcmapParam === 'firstperson' ? 'firstperson' : 'aerial'} />
      </Suspense>
    )
  }

  if (sfcmapParam === 'tiled') {
    return (
      <Suspense fallback={<div data-testid="sfc-gsi-loading">地図読込中…</div>}>
        <SfcGsiRpg
          level={level}
          title={title}
          expInLevel={expInLevel}
          todayPages={todayPages}
          totalPages={totalPages}
          slots={slots}
          slotsDone={slotsDone}
          bulletin={bulletin}
          onOpenToday={onOpenToday}
          onOpenBook={onOpenBook}
        />
      </Suspense>
    )
  }

  // 既定（?sfcmap なし）および `?sfcmap=final25d` → Phase 3-C最終2.5Dマップ（遅延読み込み）。
  if (sfcmapParam !== 'legacy') {
    return (
      <Suspense fallback={<div data-testid="sfc-final25d-lazy-loading">地図読込中…</div>}>
        <SfcFinal25DRpg onBackHome={onBackHome} />
      </Suspense>
    )
  }

  const startTransition = (to: { scene: SceneId; x: number; y: number }, label: string): void => {
    if (fadeRef.current) return
    clearTimers()
    const scale = prefersReducedMotion() ? 0.5 : 1
    const outMs = FADE_OUT_MS * scale
    const holdMs = FADE_HOLD_MS * scale
    const inMs = FADE_IN_MS * scale

    setPanel(null)
    setMapOpen(false)
    setNearby(null)
    applyFade({ phase: 'out', label, to })

    timersRef.current.push(
      window.setTimeout(() => {
        const next = getScene(to.scene)
        setSceneId(to.scene)
        sceneIdRef.current = to.scene
        setPlayer({ x: to.x, y: to.y })
        playerRef.current = { x: to.x, y: to.y }
        // 復元位置は使い切りのため、着地と同タイミングでクリアする（同レンダーでsceneも変わる）。
        setCanvasStartAt(undefined)
        persist(to.x, to.y, to.scene, true)
        setArea(next.areaAt(to.x, to.y))
        applyFade({ phase: 'hold', label, to })
        timersRef.current.push(
          window.setTimeout(() => {
            applyFade({ phase: 'in', label, to })
            timersRef.current.push(
              window.setTimeout(() => applyFade(null), inMs),
            )
          }, holdMs),
        )
      }, outMs),
    )
  }

  const runAction = (): void => {
    if (fadeRef.current) return
    const result = navFor(nearby)
    if (!result) return
    if (result.kind === 'transition') {
      startTransition(result.to, result.label)
      return
    }
    if (result.kind === 'quest') setPanel({ kind: 'quest' })
    else if (result.kind === 'elevator') setPanel({ kind: 'elevator' })
    else if (nearby) setPanel({ kind: 'info', item: nearby })
  }

  const closePanel = (): void => setPanel(null)

  const state = questPanelState(slots, slotsDone)
  const slotsView = visibleSlots(slots)
  const hudScene = fade ? fade.label : scene.isIndoor ? scene.title : null

  return (
    <div data-testid="sfc-campus-rpg" style={{ maxWidth: 720, margin: '0 auto', padding: 8, color: WHITE }}>
      <div
        data-testid="sfc-map-card"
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
          <SfcCampusCanvas
            scene={scene}
            startAt={canvasStartAt}
            padRef={padRef}
            paused={panel !== null || mapOpen || fade !== null}
            hudHeight={hudHeight}
            onNearbyChange={setNearby}
            onAction={runAction}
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
            padding: 'max(10px, env(safe-area-inset-top)) 12px 10px',
            background: 'rgba(30,42,90,0.92)',
            boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
            pointerEvents: 'none',
          }}
        >
          <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {hudScene ? (
              <span data-testid="sfc-hud-scene" style={{ fontSize: 12, fontWeight: 900, color: GOLD }}>
                🏛️ {hudScene}
              </span>
            ) : null}
            <span data-testid="sfc-hud-area" style={{ fontSize: 12, fontWeight: 700 }}>
              📍 {area}
            </span>
            <span data-testid="sfc-hud-level" style={{ fontSize: 16, fontWeight: 900 }}>
              Lv.{level} {title}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span data-testid="sfc-hud-exp" style={{ fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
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
            <span data-testid="sfc-hud-pages" style={{ fontSize: 12, fontWeight: 700 }}>
              今日 {todayPages}p / 累計 {totalPages}p
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6, pointerEvents: 'auto' }}>
            <button
              type="button"
              data-testid="sfc-map-button"
              onClick={() => setMapOpen(true)}
              style={BUTTON_BASE}
            >
              {scene.isIndoor ? 'フロアマップ' : '全体マップ'}
            </button>
            <button
              type="button"
              data-testid="sfc-quest-button"
              onClick={() => setPanel({ kind: 'quest' })}
              style={BUTTON_BASE}
            >
              クエスト {questSummary(slots, slotsDone)}
            </button>
            <button
              type="button"
              data-testid="sfc-map-switch-final25d"
              onClick={() => switchSfcMap('final25d')}
              style={{ ...BUTTON_BASE, fontSize: 12, padding: '8px 6px' }}
            >
              新2.5Dマップ
            </button>
            <div role="group" aria-label="マップ切替" style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                data-testid="sfc-map-switch-pdf"
                onClick={() => switchSfcMap('pdf')}
                style={{ ...BUTTON_BASE, fontSize: 12, padding: '8px 6px' }}
              >
                案内ワールド
              </button>
              <button
                type="button"
                data-testid="sfc-map-switch-gsi"
                onClick={() => switchSfcMap('tiled')}
                style={{ ...BUTTON_BASE, fontSize: 12, padding: '8px 6px' }}
              >
                GSI
              </button>
              <button
                type="button"
                data-testid="sfc-map-switch-legacy"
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
            data-testid="sfc-nearby"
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
              maxWidth: 'calc(100% - 24px)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              pointerEvents: 'none',
            }}
          >
            E {nearby.title}
          </div>
        ) : null}

        <button
          type="button"
          data-testid="sfc-action-button"
          aria-label="調べる"
          disabled={nearby === null}
          onClick={runAction}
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

        <SfcDpad padRef={padRef} disabled={panel !== null || mapOpen || fade !== null} />

        {panel ? (
          <>
            <div
              aria-hidden="true"
              onClick={closePanel}
              style={{ position: 'absolute', inset: 0, zIndex: 14, background: 'rgba(3,10,24,0.55)' }}
            />
            <div
              data-testid={
                panel.kind === 'quest'
                  ? 'sfc-quest-panel'
                  : panel.kind === 'elevator'
                    ? 'sfc-elevator-panel'
                    : 'sfc-info-panel'
              }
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
              {panel.kind === 'quest' ? (
                <div data-testid="sfc-quest-sheet">
                  <strong style={{ fontSize: 15, color: NAVY }}>🏫 並木道の看板クエスト</strong>
                  {state === 'done' ? (
                    <div data-testid="campus-done" style={{ marginTop: 8, fontWeight: 900, color: NAVY }}>
                      🎉 全完了！鴨池テラスで祝おう
                    </div>
                  ) : state === 'empty' ? (
                    <div data-testid="campus-empty" style={{ marginTop: 8 }}>
                      <div style={{ fontSize: 14 }}>今日の枠はまだありません。図書館で自習しよう</div>
                      <button
                        type="button"
                        onClick={onOpenToday}
                        style={{ ...BUTTON_BASE, marginTop: 8, width: '100%', background: NAVY }}
                      >
                        今日の計画を開く
                      </button>
                    </div>
                  ) : (
                    <div data-testid="campus-slots" style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {slotsView.map((slot, i) => (
                        <button
                          key={`${slot.title}-${i}`}
                          type="button"
                          data-testid={`campus-slot-${i}`}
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
                      data-testid="campus-bulletin"
                      style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, background: NAVY, color: WHITE, fontSize: 13, fontWeight: 700 }}
                    >
                      📋 {bulletin}
                    </div>
                  ) : null}
                </div>
              ) : panel.kind === 'elevator' ? (
                <div>
                  <strong style={{ fontSize: 16, color: NAVY }}>🛗 エレベーター</strong>
                  <div style={{ marginTop: 8, fontSize: 13 }}>行き先の階を選ぼう</div>
                  <div
                    style={{
                      marginTop: 10,
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 8,
                    }}
                  >
                    {LIBRARY_SCENE_IDS.map((id) => (
                      <button
                        key={id}
                        type="button"
                        data-testid={`sfc-ev-${id}`}
                        onClick={() => startTransition(elevatorLanding(id), getScene(id).title)}
                        style={{ ...BUTTON_BASE, background: id === sceneId ? GOLD : NAVY, color: id === sceneId ? NAVY : WHITE }}
                      >
                        {shortFloorLabel(id)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <strong style={{ fontSize: 16, color: NAVY }}>{panel.item.title}</strong>
                  {panel.item.text ? (
                    <p style={{ margin: '8px 0', fontSize: 14 }}>{panel.item.text}</p>
                  ) : null}
                  {panel.item.panel === 'today' ? (
                    <button
                      type="button"
                      onClick={onOpenToday}
                      style={{ ...BUTTON_BASE, width: '100%', background: NAVY }}
                    >
                      今日の計画を開く
                    </button>
                  ) : null}
                </div>
              )}
              <button
                type="button"
                data-testid="sfc-close-panel"
                onClick={closePanel}
                style={{ ...BUTTON_BASE, marginTop: 10, width: '100%', background: '#475569' }}
              >
                閉じる
              </button>
            </div>
          </>
        ) : null}

        {fade ? (
          <div
            data-testid="sfc-fade"
            data-phase={fade.phase}
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 30,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              background: '#000000',
              color: WHITE,
              opacity: fade.phase === 'in' ? 0 : 1,
              transition:
                fade.phase === 'hold'
                  ? 'none'
                  : `opacity ${fade.phase === 'out' ? FADE_OUT_MS : FADE_IN_MS}ms ease-in-out`,
              pointerEvents: 'auto',
            }}
          >
            <span style={{ fontSize: 13, letterSpacing: 2, opacity: 0.75 }}>LOADING</span>
            <strong style={{ fontSize: 18, fontWeight: 900 }}>{fade.label}</strong>
            <span
              aria-hidden="true"
              style={{
                width: 22,
                height: 22,
                borderRadius: '50%',
                border: `3px solid ${GOLD}`,
                borderTopColor: 'transparent',
                animation: 'sfc-fade-spin 0.9s linear infinite',
              }}
            />
            <style>{'@keyframes sfc-fade-spin{to{transform:rotate(360deg)}}'}</style>
          </div>
        ) : null}

        {mapOpen ? (
          <SfcCampusFullMap
            scene={scene}
            playerX={player.x}
            playerY={player.y}
            onClose={() => setMapOpen(false)}
          />
        ) : null}
      </div>

      <p style={{ margin: '8px 4px', textAlign: 'center', color: NAVY, fontSize: 12, fontWeight: 700 }}>
        マップをなぞって移動・左下キーでも移動・近くでE（キーボードは矢印/WASD）
      </p>
    </div>
  )
}
