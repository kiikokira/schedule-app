/// <reference types="vite/client" />
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import {
  buildPhase10Labels,
  describeBuildingInfo,
  validateFinal25DMapData,
} from '../lib/sfcFinal25DData'
import { layoutFinal25DLabels } from '../lib/sfcFinal25DArt'
import { getBuildingMasterEntry } from '../lib/sfcBuildingMaster'
import phase19Manifest from '../../scripts/phase19/phase19-official-photo-sources.json'
import { searchBuildings } from '../lib/sfcBuildingSearch'
import { NAVIGATION_ROUTING_ENABLED } from '../lib/sfcNavigationSafety'
import { buildFinal25DGeometry, createFinal25DPicker } from '../lib/sfcFinal25DPicking'
import { fitCamera, mapToCanvas, pointInRings } from '../lib/sfcFinal25DProjection'
import {
  createFinal25DEnhancedWalkGrid,
  computeFinal25DReachableMask,
  isFinal25DPointReachable,
} from '../lib/sfcFinal25DEnhancedWalk'
import {
  FINAL25D_ENTRANCES,
  getBuildingEntranceRecord,
  isUsableEntrance,
} from '../lib/sfcFinal25DEntrances'
import {
  FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
  getInteractionInfo,
  resolveEntranceAccessPoint,
} from '../lib/sfcFinal25DFacilities'
import {
  createFinal25DPlayerState,
  type Final25DPlayerState,
  type Final25DWalkGrid,
} from '../lib/sfcFinal25DPlayer'
import SfcCampusRpg from './SfcCampusRpg'
import SfcFinal25DRpg, { navigateToAerialCampus, navigateToOldSfcMap } from './SfcFinal25DRpg'

vi.mock('../lib/sfcFinal25DData', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/sfcFinal25DData')>()
  return { ...actual, loadFinal25DMapData: vi.fn() }
})

import { loadFinal25DMapData } from '../lib/sfcFinal25DData'

const LEGACY_FIELD = ['reference', 'Image'].join('')
const LEGACY_TEST_ID = ['sfc-final25d-panel', 'reference', 'image'].join('-')
const LEGACY_TEXT_TOKENS = [
  ['reference', 'Image'].join(''),
  ['ai_generated', '_reference'].join(''),
  ['AI生成', '参考画像'].join(''),
  ['実写真', 'ではありません'].join(''),
  ['phase15', '/'].join(''),
  ['panel', 'reference-image'].join('-'),
]
const LEGACY_AI_ATTR = ['data', 'ai', 'generated'].join('-')

const CONCISE_PANEL_LABELS = ['概要', '名称候補', '種別', '用途', '所属', '設備']
const FORBIDDEN_PANEL_TEXT = [
  '出典', '公式ページで写真を見る', '公式ページで施設群写真を見る', '写真の出典ページを見る',
  '公式写真ページ', '出典情報', '出典リンク', '写真の出典・著作者・ライセンス',
  '公式ページで写真を確認可能', '写真なし（公開資料を調査済み）',
  '施設群写真のみ（個別建物の写真は未確認）', '未確定（位置・候補ラベル・正式名称未確認）',
  '確度:', '階数:',
  '慶應義塾大学公式サイト', '権利者許可済み', 'CC BY', 'Jeremy Hall', 'Douglas Perkins',
  'KK 2535', 'Yusuke D.', 'www.sakakura.co.jp', 'Wikimedia Commons', 'dperkins.org', 'Flickr',
  'www.kohri.co.jp', 'sfcclip.net', 'All rights reserved',
]

const FORBIDDEN_PHOTO_META_SELECTOR = '[data-testid="sfc-final25d-panel-photo-meta"]'

function panelFieldLabels(fields: HTMLElement): string[] {
  return [...fields.querySelectorAll('li')].map((li) => (li.querySelector('span')?.textContent ?? '').trim())
}

function fieldLine(fields: HTMLElement, label: string): string {
  const line = [...fields.querySelectorAll('li')].find((li) =>
    (li.textContent ?? '').trim().startsWith(`${label}:`),
  )
  if (!line) throw new Error(`field line not found: ${label}`)
  return line.textContent ?? ''
}

function expectNoPanelAnchorsOrForbidden(panel: HTMLElement): void {
  expect(panel.querySelectorAll('a')).toHaveLength(0)
  const text = panel.textContent ?? ''
  for (const token of FORBIDDEN_PANEL_TEXT) expect(text).not.toContain(token)
  expect(text).not.toMatch(/B\d{3}/)
  expect(panel.querySelector('[data-field-confidence]')).toBeNull()
  expect(panel.querySelector('[data-testid="sfc-final25d-panel-sources"]')).toBeNull()
  expect(panel.querySelector('[data-testid="sfc-final25d-panel-photo-official-links"]')).toBeNull()
  expect(panel.querySelector('[data-testid="sfc-final25d-panel-photo-links"]')).toBeNull()
  expect(panel.querySelector('[data-testid^="sfc-final25d-panel-photo-link"]')).toBeNull()
  expect(panel.querySelector(FORBIDDEN_PHOTO_META_SELECTOR)).toBeNull()
  const fields = panel.querySelector('[data-testid="sfc-final25d-panel-lines"]')
  if (fields) {
    for (const label of panelFieldLabels(fields as HTMLElement)) {
      expect(CONCISE_PANEL_LABELS).toContain(label)
      expect(label).not.toBe('階数')
    }
    expect((fields as HTMLElement).textContent ?? '').not.toContain('階数:')
  }
}

function expectNoLegacyArtifacts(el: HTMLElement): void {
  for (const token of LEGACY_TEXT_TOKENS) {
    expect(el.innerHTML).not.toContain(token)
  }
  expect(el.textContent ?? '').not.toContain(LEGACY_TEXT_TOKENS[2])
  expect(el.textContent ?? '').not.toContain(LEGACY_TEXT_TOKENS[3])
  expect(el.querySelector(`[${LEGACY_AI_ATTR}]`)).toBeNull()
}

const {
  controllerFocusCalls,
  controllerSetLabelsCalls,
  controllerRefreshCalls,
  controllerSetPausedCalls,
  controllerCreateOptions,
  injectedPlayerState,
} = vi.hoisted(() => ({
  controllerFocusCalls: [] as Array<{ bid: string; options?: { bottomInset?: number } }>,
  controllerSetLabelsCalls: [] as Array<{
    detail: Array<{ text: string; buildingId?: string; labelKind?: string }>
    overview: Array<{ text: string; buildingId?: string; labelKind?: string }>
  }>,
  controllerRefreshCalls: [] as number[],
  controllerSetPausedCalls: [] as boolean[],
  controllerCreateOptions: [] as Array<Record<string, unknown>>,
  injectedPlayerState: { current: null as unknown },
}))

vi.mock('../lib/sfcFinal25DView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/sfcFinal25DView')>()
  return {
    ...actual,
    createFinal25DViewController: vi.fn(
      (options: Parameters<typeof actual.createFinal25DViewController>[0]) => {
        const injected = injectedPlayerState.current as Final25DPlayerState | null
        const effectiveOptions = injected
          ? {
              ...options,
              player: {
                ...(options.player ?? {}),
                initial: injected,
                introMs: 0,
                autoFocus: true,
              },
            }
          : options
        controllerCreateOptions.push(effectiveOptions as unknown as Record<string, unknown>)
        const controller = actual.createFinal25DViewController(effectiveOptions)
        const originalFocus = controller.focusBuilding.bind(controller)
        const originalSetLabels = controller.setLabels.bind(controller)
        const originalRefreshLabels = controller.refreshLabels.bind(controller)
        const originalSetPaused = controller.setPaused.bind(controller)
        return {
          ...controller,
          focusBuilding(bid: string, focusOptions?: { bottomInset?: number }) {
            controllerFocusCalls.push({ bid, options: focusOptions })
            return originalFocus(bid, focusOptions)
          },
          setLabels(nextLabels: Parameters<typeof controller.setLabels>[0]) {
            controllerSetLabelsCalls.push(nextLabels)
            return originalSetLabels(nextLabels)
          },
          refreshLabels() {
            controllerRefreshCalls.push(1)
            return originalRefreshLabels()
          },
          setPaused(paused: boolean) {
            controllerSetPausedCalls.push(paused)
            return originalSetPaused(paused)
          },
        }
      },
    ),
  }
})

const realData = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const realGeometry = buildFinal25DGeometry(realData)
const realPicker = createFinal25DPicker(realData.meta.projection.params, realGeometry)
const mockedLoad = vi.mocked(loadFinal25DMapData)

type ComponentEntranceFixture = {
  state: Final25DPlayerState
  grid: Final25DWalkGrid
  entranceId: string
  buildingId: string
  buildingName: string
  accessPoint: { x: number; y: number }
  direction: { dx: number; dy: number; key: string }
}

function makeComponentEntranceFixture(): ComponentEntranceFixture {
  const grid = createFinal25DEnhancedWalkGrid(realData)
  const spawn = createFinal25DPlayerState(realData, grid)
  const reachable = computeFinal25DReachableMask(grid, spawn)
  for (const entrance of FINAL25D_ENTRANCES.entrances) {
    if (!isUsableEntrance(entrance) || entrance.status !== 'candidate') continue
    const record = getBuildingEntranceRecord(FINAL25D_ENTRANCES, entrance.buildingId)
    if (!record || record.canEnter !== true || !record.usableEntranceIds.includes(entrance.id)) continue
    const accessPoint = resolveEntranceAccessPoint(
      entrance,
      grid,
      FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
    )
    if (!accessPoint) continue
    if (!isFinal25DPointReachable(reachable, grid, accessPoint)) continue
    const base = createFinal25DPlayerState(realData, grid)
    const state: Final25DPlayerState = {
      ...base,
      x: accessPoint.x,
      y: accessPoint.y,
      facing: 'down',
      moving: false,
      mode: 'outdoor',
      buildingId: null,
      spawned: true,
      currentEntranceId: null,
      currentExitId: null,
      indoorMapState: 'not_verified',
      transitionState: 'idle',
    }
    if (!grid.isWalkableAt(state.x, state.y)) continue
    const info = getInteractionInfo(state, FINAL25D_ENTRANCES, grid)
    if (info.kind !== 'entrance') continue
    if (info.entranceId !== entrance.id || info.buildingId !== entrance.buildingId) continue
    const directions = [
      { dx: 1, dy: 0, key: 'ArrowRight' },
      { dx: -1, dy: 0, key: 'ArrowLeft' },
      { dx: 0, dy: 1, key: 'ArrowDown' },
      { dx: 0, dy: -1, key: 'ArrowUp' },
    ]
    const direction = directions.find((dir) =>
      grid.isWalkableAt(accessPoint.x + dir.dx * grid.cell, accessPoint.y + dir.dy * grid.cell),
    )
    if (!direction) continue
    return {
      state,
      grid,
      entranceId: entrance.id,
      buildingId: entrance.buildingId,
      buildingName: info.buildingName,
      accessPoint,
      direction,
    }
  }
  throw new Error('component entrance fixture not found')
}

const originalWindowLocation = window.location
const originalInnerWidth = window.innerWidth
const originalInnerHeight = window.innerHeight

const observedFillTexts: string[] = []

function makeFakeCtx(): CanvasRenderingContext2D {
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    strokeText: vi.fn(),
    fillText: vi.fn((text: string) => {
      observedFillTexts.push(String(text))
    }),
    measureText: (text: string) => ({ width: [...text].length * 12 }) as TextMetrics,
  }
  return ctx as unknown as CanvasRenderingContext2D
}

function firePointer(el: HTMLElement, type: string, clientX: number, clientY: number): void {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(ev, {
    clientX,
    clientY,
    pointerId: 1,
    pointerType: 'mouse',
    button: 0,
    isPrimary: true,
  })
  el.dispatchEvent(ev)
}

function makeRect(width: number, height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect
}

function mockMapRects(): void {
  // 地図領域とキャンバスは 800x600、それ以外のdiv（UI障害物）は0サイズとして扱う（jsdomにレイアウトが無いため）。
  vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLDivElement) {
      return this.dataset.testid === 'sfc-final25d-map-area' ? makeRect(800, 600) : makeRect(0, 0)
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(makeRect(800, 600))
}

function findRoofInteriorPoint(
  bid: string,
  excludeBoxes: readonly { left: number; top: number; right: number; bottom: number }[] = [],
): { x: number; y: number } {
  const g = realGeometry.byBid.get(bid)
  if (!g) throw new Error(`building ${bid} not found`)
  const candidates: { x: number; y: number }[] = []
  for (const ring of g.roofPolygons) {
    if (ring.length < 3) continue
    let cx = 0
    let cy = 0
    for (const p of ring) {
      cx += p.x
      cy += p.y
    }
    cx /= ring.length
    cy /= ring.length
    candidates.push({ x: cx, y: cy })
    for (let i = 1; i < ring.length - 1; i += 1) {
      const c = {
        x: (ring[0].x + ring[i].x + ring[i + 1].x) / 3,
        y: (ring[0].y + ring[i].y + ring[i + 1].y) / 3,
      }
      candidates.push(c)
      for (const v of [ring[0], ring[i], ring[i + 1]]) {
        candidates.push({ x: (c.x * 3 + v.x) / 4, y: (c.y * 3 + v.y) / 4 })
      }
    }
  }
  // 実際のピッカーで必ず対象建物が選べる屋根内部点だけを採用する。
  // ラベルヒット優先のため、配置済みラベル箱と重ならない点を優先する。
  for (const c of candidates) {
    if (!pointInRings(c, g.roofPolygons)) continue
    if (realPicker.pickAtScreen(c.x, c.y)?.bid !== bid) continue
    const covered = excludeBoxes.some(
      (b) => c.x >= b.left && c.x <= b.right && c.y >= b.top && c.y <= b.bottom,
    )
    if (!covered) return c
  }
  // フォールバック（ラベルなしで検証する既存ケース）
  for (const c of candidates) {
    if (!pointInRings(c, g.roofPolygons)) continue
    if (realPicker.pickAtScreen(c.x, c.y)?.bid === bid) return c
  }
  throw new Error(`no pickable interior point for ${bid}`)
}

function overviewLabelBoxes(): { left: number; top: number; right: number; bottom: number }[] {
  const cam = fitCamera(realData.meta.canvas.w, realData.meta.canvas.h, VIEWPORT)
  return layoutFinal25DLabels(buildPhase10Labels().detail, cam, VIEWPORT, {
    density: 'overview',
    // jsdom の fake canvas と同じ文字幅（1文字12px）で配置済みラベル箱を再現する。
    measure: (text) => [...text].length * 12,
  }).map((p) => p.box)
}

type MapCamera = ReturnType<typeof fitCamera>
const VIEWPORT = { width: 800, height: 600 }

function readPlayerPosition(): { x: number; y: number; text: string } {
  const text = screen.getByTestId('sfc-final25d-player-position').textContent ?? ''
  const match = text.match(/位置:\s*(-?\d+),\s*(-?\d+)/)
  if (!match) throw new Error(`player position text not found: ${text}`)
  return { x: Number(match[1]), y: Number(match[2]), text }
}

function tapMapPoint(
  canvas: HTMLElement,
  cam: MapCamera,
  mapPoint: { x: number; y: number },
): void {
  const p = mapToCanvas(cam, VIEWPORT, mapPoint)
  act(() => {
    firePointer(canvas, 'pointerdown', p.x, p.y)
    firePointer(canvas, 'pointerup', p.x, p.y)
  })
}

async function renderAndOpenPanelFromList(bid: string) {
  mockMapRects()
  const view = render(<SfcFinal25DRpg />)
  await screen.findByTestId('sfc-final25d-equipment-toggle')
  fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
  const item = await screen.findByTestId(`sfc-final25d-building-item-${bid}`)
  fireEvent.click(item)
  await screen.findByTestId('sfc-final25d-panel')
  return view
}

beforeEach(() => {
  controllerFocusCalls.length = 0
  controllerSetLabelsCalls.length = 0
  controllerRefreshCalls.length = 0
  controllerSetPausedCalls.length = 0
  controllerCreateOptions.length = 0
  injectedPlayerState.current = null
  observedFillTexts.length = 0
  mockedLoad.mockReset()
  mockedLoad.mockResolvedValue(realData)
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    writable: true,
    value: () => makeFakeCtx(),
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    writable: true,
    value: () => null,
  })
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: originalWindowLocation,
  })
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: originalInnerWidth,
  })
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: originalInnerHeight,
  })
  window.history.pushState({}, '', '/')
})

const base = {
  level: 3,
  title: '街の守り手',
  expInLevel: 250,
  todayPages: 12,
  totalPages: 3456,
  slots: [],
  slotsDone: false,
  bulletin: '',
  onOpenToday: vi.fn(),
  onOpenBook: vi.fn(),
}

describe('SfcFinal25DRpg screen', () => {
  it('shows loading, then title and 44px header buttons with equipment OFF by default', async () => {
    render(<SfcFinal25DRpg />)
    expect(screen.getByTestId('sfc-final25d-loading')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-final25d-title')).toHaveTextContent('SFC 2.5Dマップ')
    expect(screen.getByTestId('sfc-final25d-back')).toHaveTextContent('戻る')
    expect(screen.getByTestId('sfc-final25d-fit')).toHaveTextContent('全体表示')
    expect(screen.getByTestId('sfc-final25d-list-toggle')).toHaveTextContent('一覧')
    expect(screen.getByTestId('sfc-final25d-list-toggle')).toHaveAttribute('aria-expanded', 'false')
    for (const id of ['sfc-final25d-back', 'sfc-final25d-fit', 'sfc-final25d-list-toggle']) {
      const style = window.getComputedStyle(screen.getByTestId(id))
      expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
    }
    expect(screen.getByTestId('sfc-final25d-canvas')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-map-area')).toHaveAttribute('data-label-density', 'overview')
    const hud = await screen.findByTestId('sfc-final25d-player-hud')
    expect(hud).toHaveAttribute('data-spawn-status', 'provisional')
    expect(hud).toHaveAttribute('data-player-mode', 'outdoor')
    expect(screen.getByTestId('sfc-final25d-player-mode')).toHaveTextContent('屋外')
    const spawn = screen.getByTestId('sfc-final25d-player-spawn')
    expect(spawn).toHaveTextContent('仮設定')
    expect(spawn).toHaveTextContent('南門')
    expect(spawn).not.toHaveTextContent('確認済み')
    expect(spawn.textContent ?? '').not.toContain('名称確認中')
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-controls')).toHaveTextContent('操作可能'),
      { timeout: 2000 },
    )

    const navStatus = screen.getByTestId('sfc-final25d-navigation-status')
    expect(navStatus).toHaveTextContent('未対応')
    expect(navStatus).toHaveTextContent('未検証')
    expect(navStatus.style.pointerEvents).toBe('none')
    expect(NAVIGATION_ROUTING_ENABLED).toBe(false)

    const toggle = screen.getByTestId('sfc-final25d-equipment-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle).toHaveTextContent('設備・案内記号: OFF')
    expect(screen.getByTestId('sfc-final25d-equipment-note')).toHaveTextContent(
      '原資料の案内記号（未確認を含む）',
    )
  })

  it('toggles the equipment/guidance symbols layer (initial OFF → ON → OFF)', async () => {
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    const toggle = screen.getByTestId('sfc-final25d-equipment-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveTextContent('設備・案内記号: ON')
    fireEvent.click(screen.getByTestId('sfc-final25d-equipment-toggle'))
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveTextContent('設備・案内記号: OFF')
  })

  it('shows the candidate-label toggle initially OFF, independent from equipment, with 44px and sky accent', async () => {
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-candidate-label-toggle')
    const toggle = screen.getByTestId('sfc-final25d-candidate-label-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle).toHaveTextContent('候補名を表示: OFF')
    const style = window.getComputedStyle(toggle)
    expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
    expect(document.body.innerHTML).toContain('rgb(125, 211, 252)')
    expect(screen.getByTestId('sfc-final25d-candidate-label-controls')).toBeInTheDocument()
    const note = screen.getByTestId('sfc-final25d-candidate-label-note')
    expect(note).toHaveTextContent('黄色は候補・位置ラベル')
    expect(note).toHaveTextContent('正式名称ではありません')
    expect(note.textContent).toContain('地図表示のみ')
    expect(note.textContent).toContain('選択')
    expect(note.textContent).toContain('検索')
    expect(note.textContent).toContain('パネル')
    expect(note.textContent).toContain('初期状態OFF')
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(toggle)
    expect(screen.getByTestId('sfc-final25d-candidate-label-toggle')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('sfc-final25d-candidate-label-toggle')).toHaveTextContent('候補名を表示: ON')
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(screen.getByTestId('sfc-final25d-equipment-toggle'))
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('sfc-final25d-candidate-label-toggle')).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByTestId('sfc-final25d-candidate-label-toggle'))
    expect(screen.getByTestId('sfc-final25d-candidate-label-toggle')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('sfc-final25d-candidate-label-toggle')).toHaveTextContent('候補名を表示: OFF')
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveAttribute('aria-pressed', 'true')
  })

  it('draws official labels when OFF and adds provisional positional labels + area labels when ON without 名称確認中', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-candidate-label-toggle')
    await waitFor(() => expect(observedFillTexts.length).toBeGreaterThan(0))
    expect(observedFillTexts).not.toContain('名称確認中')
    expect(observedFillTexts.some((t) => t.includes('名称確認中'))).toBe(false)
    const offLabels = controllerSetLabelsCalls.at(-1)
    expect(offLabels?.detail).toHaveLength(51)
    expect(offLabels?.detail.some((l) => l.labelKind === 'candidate')).toBe(false)
    expect(offLabels?.detail.some((l) => l.labelKind === 'area')).toBe(false)
    expect(offLabels?.detail.some((l) => l.text.includes('名称確認中'))).toBe(false)

    observedFillTexts.length = 0
    fireEvent.click(screen.getByTestId('sfc-final25d-candidate-label-toggle'))
    await waitFor(() => expect(controllerSetLabelsCalls.at(-1)?.detail.length).toBe(75))
    const onLabels = controllerSetLabelsCalls.at(-1)
    const texts = onLabels?.detail.map((l) => l.text) ?? []
    expect(texts).toContain('渡り廊下（共用棟・本館間）')
    expect(texts).toContain('βヴィレッジ')
    expect(texts).toContain('中等部・高等部')
    expect(texts.some((t) => t.includes('名称確認中'))).toBe(false)
    expect(new Set(texts).size).toBe(75)
    expect(onLabels?.detail.some((l) => l.labelKind === 'candidate')).toBe(true)
    expect(onLabels?.detail.some((l) => l.labelKind === 'area')).toBe(true)
    // 非建物マーカー（B046等）は候補ONでも地図ラベル集合に含めない
    expect(onLabels?.detail.some((l) => l.buildingId === 'B046')).toBe(false)
    await waitFor(() => expect(observedFillTexts.length).toBeGreaterThan(0))
    expect(observedFillTexts).not.toContain('名称確認中')

    observedFillTexts.length = 0
    fireEvent.click(screen.getByTestId('sfc-final25d-candidate-label-toggle'))
    await waitFor(() => expect(controllerSetLabelsCalls.at(-1)?.detail.length).toBe(51))
    await waitFor(() => expect(observedFillTexts.length).toBeGreaterThan(0))
    expect(observedFillTexts).not.toContain('名称確認中')
  })

  it('keeps unconfirmed marker B046 panel on candidate toggle, map shows 選択中 not 名称確認中, and clearing removes it', async () => {
    await renderAndOpenPanelFromList('B046')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('α館西側 点状マーカー1')
    expect(screen.getByTestId('sfc-final25d-panel-title')).not.toHaveTextContent('名称確認中')
    expect(panel).toHaveAttribute('data-label-obstacle', 'true')
    observedFillTexts.length = 0
    fireEvent.click(screen.getByTestId('sfc-final25d-candidate-label-toggle'))
    await waitFor(() => expect(observedFillTexts).toContain('選択中'))
    expect(observedFillTexts).not.toContain('名称確認中')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('α館西側 点状マーカー1')
    expect(screen.queryByTestId('sfc-final25d-panel')).toBeInTheDocument()

    observedFillTexts.length = 0
    fireEvent.click(screen.getByTestId('sfc-final25d-panel-close'))
    await waitFor(() => expect(observedFillTexts.length).toBeGreaterThan(0))
    expect(observedFillTexts).not.toContain('選択中')
    expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull()
  })

  it('marks UI obstacles, passes labels/obstacles to controller, and refreshes on state changes', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-candidate-label-toggle')
    expect(screen.getByTestId('sfc-final25d-controls')).toHaveAttribute('data-label-obstacle', 'true')
    expect(
      screen.getByTestId('sfc-final25d-candidate-label-controls').closest('[data-label-obstacle="true"]'),
    ).not.toBeNull()
    expect(
      screen.getByTestId('sfc-final25d-equipment-controls').closest('[data-label-obstacle="true"]'),
    ).not.toBeNull()
    expect(screen.getByTestId('sfc-final25d-compass')).toHaveAttribute('data-label-obstacle', 'true')
    expect(screen.getByTestId('sfc-final25d-zoom-in').closest('[data-label-obstacle="true"]')).not.toBeNull()
    expect(screen.getByTestId('sfc-final25d-zoom-out').closest('[data-label-obstacle="true"]')).not.toBeNull()
    expect(screen.getByTestId('sfc-final25d-navigation-status')).toHaveAttribute(
      'data-label-obstacle',
      'true',
    )
    expect(controllerCreateOptions.length).toBeGreaterThan(0)
    const createOpts = controllerCreateOptions.at(-1) as unknown as {
      labels?: { detail: Array<{ text: string }> }
      getLabelObstacles?: () => unknown
    }
    expect(typeof createOpts.getLabelObstacles).toBe('function')
    expect(Array.isArray(createOpts.getLabelObstacles?.())).toBe(true)
    expect(createOpts.labels?.detail.map((l) => l.text)).not.toContain('名称確認中')
    expect(createOpts.labels?.detail).toHaveLength(51)

    const refreshBefore = controllerRefreshCalls.length
    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    expect(screen.getByTestId('sfc-final25d-building-list')).toHaveAttribute(
      'data-label-obstacle',
      'true',
    )
    await waitFor(() => expect(controllerRefreshCalls.length).toBeGreaterThan(refreshBefore))

    // 一覧表示中の候補トグルは一覧・検索結果を変えない
    fireEvent.change(screen.getByTestId('sfc-final25d-building-search'), {
      target: { value: '中等部' },
    })
    const expectedCount = searchBuildings('中等部').length
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent(
      `${expectedCount}棟 / 全80棟`,
    )
    fireEvent.click(screen.getByTestId('sfc-final25d-candidate-label-toggle'))
    expect(screen.getByTestId('sfc-final25d-candidate-label-toggle')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('sfc-final25d-building-list')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent(
      `${expectedCount}棟 / 全80棟`,
    )
    expect(screen.getByTestId('sfc-final25d-building-search')).toHaveValue('中等部')
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toHaveAttribute('aria-pressed', 'false')
  })

  it('switches label density overview ↔ detail with zoom and restores on 全体表示', async () => {
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    const area = screen.getByTestId('sfc-final25d-map-area')
    expect(area).toHaveAttribute('data-label-density', 'overview')
    fireEvent.click(screen.getByTestId('sfc-final25d-zoom-in'))
    fireEvent.click(screen.getByTestId('sfc-final25d-zoom-in'))
    await waitFor(() => expect(screen.getByTestId('sfc-final25d-map-area')).toHaveAttribute('data-label-density', 'detail'))
    fireEvent.click(screen.getByTestId('sfc-final25d-fit'))
    await waitFor(() => expect(screen.getByTestId('sfc-final25d-map-area')).toHaveAttribute('data-label-density', 'overview'))
  })

  it('selects confirmed B080 by tapping its roof and deselects on empty tap', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    fireEvent.click(screen.getByTestId('sfc-final25d-fit'))
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    const cam = fitCamera(realData.meta.canvas.w, realData.meta.canvas.h, VIEWPORT)

    tapMapPoint(canvas, cam, findRoofInteriorPoint('B080', overviewLabelBoxes()))
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('看護医療学部棟')
    expect(panel.textContent).toContain('確認済み')
    expect(panel.textContent).not.toContain('装飾値')
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(fieldLine(fields, '用途')).toBe('用途: 看護医療学部校舎')
    expect(panelFieldLabels(fields)).not.toContain('階数')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '所属')).toBe('所属: 看護医療学部')
    expect(fieldLine(fields, '概要')).not.toContain('公式キャンパスマップNo.')
    expect(panel.textContent).not.toContain('高さ表示')
    expect(panel.textContent).not.toMatch(/B\d{3}/)
    expect(screen.getByRole('dialog', { name: '施設情報' })).toBe(panel)
    expectNoPanelAnchorsOrForbidden(panel)

    tapMapPoint(canvas, cam, { x: 30, y: 30 })
    await waitFor(() => expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull())
  })

  it('taps confirmed B048 and shows Ω館 with lazy-loaded photo gallery, scoped facts and no photo credit', async () => {
    await renderAndOpenPanelFromList('B048')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Ω館')
    expect(panel.textContent).toContain('確認済み')

    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-image-type', 'verified_building_photo')
    expect(photo).toHaveAttribute('data-photo-state', 'loading')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-loading')).toHaveTextContent('画像を読み込み中')
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/omega-east.webp')
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('decoding', 'async')
    expect(img.getAttribute('alt')).toContain('Ω館')
    fireEvent.load(img)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-loading')).toBeNull()
    expect(photo).not.toHaveTextContent('KK 2535')
    expect(photo).not.toHaveTextContent('CC BY-SA 3.0')
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(photo).not.toHaveTextContent('Wikimedia Commons')
    const thumbs = within(photo).getAllByRole('button')
    expect(thumbs).toHaveLength(5)
    expect(thumbs[0]).toHaveAttribute('aria-pressed', 'true')
    expect(thumbs[2]).toHaveAttribute('aria-label', expect.stringContaining('大講義室'))
    fireEvent.click(thumbs[2])
    expect(photo).toHaveAttribute('data-photo-state', 'loading')
    const hallImg = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(hallImg).toHaveAttribute('src', '/images/sfc-buildings/omega-hall.webp')
    expect(hallImg.getAttribute('alt')).toContain('大講義室')
    fireEvent.load(hallImg)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('大講義室')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('3/5')
    expect(photo).not.toHaveTextContent('Douglas Perkins')
    expect(photo).not.toHaveTextContent('CC BY 4.0')
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(photo).not.toHaveTextContent('dperkins.org')
    expect(thumbs[2]).toHaveAttribute('aria-pressed', 'true')
    // Phase 13追加のΩ館写真（入口看板・夜景）もサムネイルから切替可能
    fireEvent.click(thumbs[3])
    const entranceImg = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(entranceImg).toHaveAttribute('src', '/images/sfc-buildings/omega-entrance-sign.webp')
    fireEvent.load(entranceImg)
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('Ω・オメガ表示')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('4/5')
    expect(photo).not.toHaveTextContent('Jeremy Hall')
    expect(photo).not.toHaveTextContent('CC BY 2.0')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    fireEvent.click(thumbs[4])
    const nightImg = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(nightImg).toHaveAttribute('src', '/images/sfc-buildings/omega-night.webp')
    fireEvent.load(nightImg)
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('夜景')
    expect(photo).not.toHaveTextContent('Yusuke D.')
    expect(photo).not.toHaveTextContent('CC BY 2.0')

    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '設備'])
    expect(fieldLine(fields, '概要')).toContain('大講義室棟')
    expect(fieldLine(fields, '概要')).not.toContain('公式キャンパスマップNo.')
    expect(fieldLine(fields, '概要')).not.toContain('出典')
    expect(fieldLine(fields, '用途')).toBe('用途: 大講義室棟')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '設備')).toContain('大講義室')
    expect(fields.textContent).not.toContain('名称候補')
    expect(fields.textContent).not.toContain('確度')
    for (const oldLabel of [
      '名称:', '名称確認状態', '正式名称', 'エンティティ種別', '分類根拠', '読み方', '別名',
      '建物用途', '所属施設・エリア', '建物写真', '個別概要', '施設群の概要', '施設群の設備',
      '公式施設ページ', '関連公式ページ', '写真の出典・著作者・ライセンス', '情報確認日',
      '確認状態', '情報の確度', '形状信頼度', '高さ表示', '出典情報',
    ]) {
      expect(fields.textContent).not.toContain(oldLabel)
    }
    expect(fields.textContent).not.toContain('装飾値')
    expect(fields.textContent).not.toContain('2026-12-21')
    expect(fields.textContent).not.toContain('公式キャンパスマップ（慶應義塾）')
    expect(fields.querySelector('[data-field-confidence]')).toBeNull()
    expect(screen.queryByTestId('sfc-final25d-panel-sources')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link-item-0')).toBeNull()
    expect(panel.querySelectorAll('a')).toHaveLength(0)
    expect(panel.textContent).not.toContain('出典')
    expectNoPanelAnchorsOrForbidden(panel)
    expect(panel.textContent).not.toMatch(/B\d{3}/)
    expect(screen.queryByTestId(LEGACY_TEST_ID)).toBeNull()
    expect(within(panel).getAllByTestId('sfc-final25d-panel-photo-img')).toHaveLength(1)
    expect(panel.innerHTML).not.toContain(LEGACY_TEXT_TOKENS[4])
    expectNoLegacyArtifacts(panel)
    expect(screen.getByTestId('sfc-final25d-panel-close').style.minHeight).toBe('44px')
    expect(screen.getByTestId('sfc-final25d-panel-close').style.minWidth).toBe('44px')
  })

  it('shows B036 facility-group local photo with explicit facility-group caption and no individual-photo claim', async () => {
    await renderAndOpenPanelFromList('B036')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('ο館')
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'group_local_image')
    expect(photo).toHaveAttribute('data-photo-state', 'loading')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-group-caption')).toHaveTextContent(
      '施設群写真（個別建物の写真ではありません）',
    )
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/omicron.webp')
    expect(img.getAttribute('alt')).toContain('施設群写真')
    fireEvent.load(img)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-gallery')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    expect(within(photo).queryByText('公式写真ページ（リンクのみ・6件）')).toBeNull()
    expect(photo).not.toHaveTextContent('KK 2535')
    expect(photo).not.toHaveTextContent('CC BY-SA 3.0')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(within(photo).queryByRole('link')).toBeNull()
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '所属', '設備'])
    expect(fieldLine(fields, '用途')).toBe('用途: 研究棟・講義室棟')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '所属')).toBe('所属: 研究室・講義室棟')
    expect(fields.textContent).not.toContain('施設群写真あり')
    expect(fields.textContent).not.toContain('写真の出典')
    expect(fields.textContent).not.toContain('施設群の設備')
    const equipmentLine = [...fields.querySelectorAll('li')].find((li) =>
      (li.textContent ?? '').trim().startsWith('設備:'),
    )
    expect(equipmentLine?.textContent).toContain('講義室')
    expect(equipmentLine?.textContent).toContain('IoTデバイス')
    expect(equipmentLine?.textContent).not.toContain('個人研究室')
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('shows a fallback message if a local photo fails to load', async () => {
    await renderAndOpenPanelFromList('B048')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    const img = within(panel).getByTestId('sfc-final25d-panel-photo-img')
    fireEvent.error(img)
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-state', 'error')
    expect(photo).toHaveAttribute('data-photo-mode', 'local_image')
    expect(photo).toHaveAttribute('data-image-type', 'none')
    expect(within(panel).queryByTestId('sfc-final25d-panel-photo-img')).toBeNull()
    expect(photo).toHaveTextContent('画像を読み込めませんでした')
    expect(photo).not.toHaveTextContent('KK 2535')
    expect(photo).not.toHaveTextContent('CC BY-SA 3.0')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(panel.querySelectorAll('a')).toHaveLength(0)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('taps confirmed B041 and shows the verified local media-center photo while preserving concise facts', async () => {
    await renderAndOpenPanelFromList('B041')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Μ館')
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'local_image')
    expect(photo).toHaveAttribute('data-image-type', 'verified_building_photo')
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/mu-media-center.webp')
    expect(img.getAttribute('alt')).toContain('Μ館')
    fireEvent.load(img)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    const caption = within(photo).getByTestId('sfc-final25d-panel-photo-caption')
    expect(caption).toHaveTextContent('Μ館（メディアセンター）外観')
    expect(photo).not.toHaveTextContent('Jeremy Hall')
    expect(photo).not.toHaveTextContent('CC BY 2.0')
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(photo).not.toHaveTextContent('Flickr')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link-item-0')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    expect(within(photo).queryByText(/公式ページで写真を見る/)).toBeNull()
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '設備'])
    expect(fieldLine(fields, '用途')).toBe('用途: メディアセンター（図書館・情報センター）')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '設備')).toContain('湘南藤沢メディアセンター')
    expect(fieldLine(fields, '設備')).not.toContain('個別設備情報なし')
    expect(fields.textContent).not.toContain('所属')
    expect(fields.textContent).not.toContain('写真の出典')
    expect(fields.textContent).not.toMatch(/B\d{3}/)
    expectNoLegacyArtifacts(photo)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('taps confirmed B057 and shows α館（本館） with the verified local photo and concise facts', async () => {
    await renderAndOpenPanelFromList('B057')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('α館（本館）')
    expect(panel.textContent).toContain('確認済み')
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '設備'])
    expect(fieldLine(fields, '概要')).not.toContain('公式キャンパスマップNo.')
    expect(fieldLine(fields, '用途')).toBe('用途: 本館')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '設備')).toContain('学部長室・事務室')
    expect(panel.textContent).not.toContain('個別概要')
    expect(panel.textContent).not.toContain('公式施設ページ')
    expect(panel.textContent).not.toContain('情報確認日')
    expect(panel.textContent).not.toContain('確認状態')
    expect(panel.textContent).not.toContain('出典情報')
    expect(panel.textContent).not.toContain('2026-12-21')
    expect(panel.textContent).not.toContain('名称候補')
    expect(panel.textContent).not.toMatch(/B\d{3}/)
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'local_image')
    expect(photo).toHaveAttribute('data-image-type', 'verified_building_photo')
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/alpha-main-stairs.webp')
    expect(img.getAttribute('alt')).toContain('α館（本館）')
    fireEvent.load(img)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent(
      'α館（本館）正面大階段と校舎外観',
    )
    expect(photo).not.toHaveTextContent('Jeremy Hall')
    expect(photo).not.toHaveTextContent('CC BY 2.0')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link-item-0')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link-item-3')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    expect(photo).not.toHaveTextContent('正面建物：Μ館')
    expect(photo).not.toHaveTextContent('Campus 航空写真')
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('taps confirmed B066 and shows two local authorized photos with gallery and no credit or official links', async () => {
    await renderAndOpenPanelFromList('B066')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Ζ館')
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'local_image')
    expect(photo).toHaveAttribute('data-image-type', 'verified_building_photo')
    expect(photo).toHaveAttribute('data-photo-state', 'loading')
    expect(photo).not.toHaveTextContent('写真あり（外部）')
    expect(photo).not.toHaveTextContent('公式ページで写真を確認可能')
    expect(photo).not.toHaveTextContent('DFF-M')
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/official-B066-1.webp')
    expect(img.getAttribute('alt')).toContain('Ζ館')
    fireEvent.load(img)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-loading')).toBeNull()
    const caption = within(photo).getByTestId('sfc-final25d-panel-photo-caption')
    expect(caption).toHaveTextContent('Ζ（ゼータ）館（慶應義塾大情報基盤センター）外観 写真1')
    expect(caption).not.toHaveTextContent('DFF-M')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(photo).not.toHaveTextContent('www.sakakura.co.jp')
    expect(photo).not.toHaveTextContent('権利者許可済み（ユーザー申告・2026-12-23）')
    const thumbs = within(photo).getAllByRole('button')
    expect(thumbs).toHaveLength(2)
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-gallery')).toBeInTheDocument()
    expect(thumbs[0]).toHaveAttribute('aria-pressed', 'true')
    expect(thumbs[0]).toHaveAttribute('aria-label', expect.stringContaining('写真1'))
    expect(thumbs[1]).toHaveAttribute('aria-label', expect.stringContaining('写真2'))
    fireEvent.click(thumbs[1])
    expect(photo).toHaveAttribute('data-photo-state', 'loading')
    const secondImg = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(secondImg).toHaveAttribute('src', '/images/sfc-buildings/official-B066-2.webp')
    fireEvent.load(secondImg)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('写真2')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('2/2')
    expect(photo).not.toHaveTextContent('権利者許可済み（ユーザー申告・2026-12-23）')
    expect(photo).not.toHaveTextContent('www.sakakura.co.jp')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(thumbs[1]).toHaveAttribute('aria-pressed', 'true')
    expect(photo).not.toHaveTextContent('DFF-M')
    expect(photo).not.toHaveTextContent('fabcampus')
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '設備'])
    expect(fieldLine(fields, '用途')).toBe('用途: 研究棟')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '設備')).toBe('設備: 個人研究室 / 共同研究室')
    expect(fields.textContent).not.toContain('写真の出典・著作者・ライセンス')
    expect(fields.textContent).not.toContain('DFF-M')
    expect(fields.textContent).not.toContain('坂倉建築研究所')
    expect(fields.textContent).not.toMatch(/B\d{3}/)
    expect(panel.querySelectorAll('a')).toHaveLength(0)
    expect(panel.querySelectorAll('img')).toHaveLength(3)
    expect(screen.queryByTestId(LEGACY_TEST_ID)).toBeNull()
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('taps confirmed B016 and shows the authorized local lounge photo while hiding provisional cafeteria text', async () => {
    await renderAndOpenPanelFromList('B016')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Σ館（厚生棟）')
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'local_image')
    expect(photo).toHaveAttribute('data-image-type', 'verified_building_photo')
    expect(photo).toHaveAttribute('data-photo-state', 'loading')
    expect(photo).not.toHaveTextContent('写真あり（外部）')
    expect(photo).not.toHaveTextContent('公式ページで写真を確認可能')
    expect(photo).not.toHaveTextContent('学生食堂')
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/official-B016-1.webp')
    expect(img.getAttribute('alt')).toContain('Σ館（厚生棟）')
    fireEvent.load(img)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('鴨池ラウンジ（Σ館地下1階）')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(photo).not.toHaveTextContent('慶應義塾大学公式サイト')
    expect(photo).not.toHaveTextContent('権利者許可済み')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-gallery')).toBeNull()
    expect(within(photo).queryAllByRole('button')).toHaveLength(0)
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '設備'])
    const overviewText = fieldLine(fields, '概要')
    expect(overviewText).toContain('学生食堂「生協食堂」')
    expect(overviewText.length).toBeGreaterThan('概要: '.length + 20)
    expect(overviewText).not.toBe('概要: 厚生棟。…')
    expect(fieldLine(fields, '概要')).not.toContain('公式キャンパスマップNo.')
    expect(fieldLine(fields, '用途')).toBe('用途: 厚生棟')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '設備')).toContain('学生食堂「生協食堂」')
    expect(fields.textContent).not.toContain('写真の出典・著作者・ライセンス')
    expect(fields.textContent).not.toContain('学生食堂（Σ館・施設設備ページ）')
    expect(fields.textContent).not.toMatch(/B\d{3}/)
    expect(panel.querySelectorAll('a')).toHaveLength(0)
    expect(panel.querySelectorAll('img')).toHaveLength(1)
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('Phase 19: renders all 20 authorized buildings as local photos/galleries with no 出典, anchors, or skipped records', async () => {
    const photosByBuilding = new Map<string, Array<(typeof phase19Manifest.photos)[number]>>()
    for (const photo of phase19Manifest.photos) {
      if (!photosByBuilding.has(photo.buildingId)) photosByBuilding.set(photo.buildingId, [])
      photosByBuilding.get(photo.buildingId)!.push(photo)
    }
    expect([...photosByBuilding.keys()].sort()).toEqual([
      'B016', 'B030', 'B034', 'B040', 'B043', 'B045', 'B049', 'B059', 'B064', 'B066',
      'B067', 'B068', 'B070', 'B071', 'B072', 'B074', 'B075', 'B076', 'B077', 'B080',
    ])
    for (const bid of ['B030', 'B034', 'B040', 'B045', 'B076']) {
      expect(photosByBuilding.get(bid)!.every((p) => p.attribution === '慶應義塾大学')).toBe(true)
      expect(photosByBuilding.get(bid)!.every((p) => !p.attribution.includes('出典'))).toBe(true)
    }
    expect(photosByBuilding.get('B080')!.map((p) => p.attribution)).toEqual(['慶應義塾大学公式サイト', '慶應義塾大学'])

    for (const [bid, photos] of photosByBuilding) {
      const entry = getBuildingMasterEntry(bid)!
      const view = await renderAndOpenPanelFromList(bid)
      const panel = screen.getByTestId('sfc-final25d-panel')
      expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent(entry.displayName)
      const photo = screen.getByTestId('sfc-final25d-panel-photo')
      expect(photo).toHaveAttribute('data-photo-mode', 'local_image')
      expect(photo).toHaveAttribute('data-image-type', 'verified_building_photo')
      expect(photo).toHaveAttribute('data-photo-state', 'loading')
      expect(photo).not.toHaveTextContent('写真あり（外部）')
      expect(photo).not.toHaveTextContent('出典')
      const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
      expect(img).toHaveAttribute('src', photos[0].path)
      expect(img.getAttribute('alt')).toContain(entry.displayName)
      fireEvent.load(img)
      expect(photo).toHaveAttribute('data-photo-state', 'loaded')
      const caption = within(photo).getByTestId('sfc-final25d-panel-photo-caption')
      expect(caption).toHaveTextContent(photos[0].title)
      if (photos.length > 1) expect(caption).toHaveTextContent(`1/${photos.length}`)
      expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
      expect(photo).not.toHaveTextContent(`${photos[0].attribution} / ${photos[0].license}`)
      expect(photo).not.toHaveTextContent(photos[0].license)
      expect(photo).not.toHaveTextContent('権利者許可済み（ユーザー申告・2026-12-23）')
      expect(photo).not.toHaveTextContent('All rights reserved')
      expect(photo).not.toHaveTextContent('CC BY')
      expect(photo).not.toHaveTextContent('出典')

      if (photos.length > 1) {
        expect(within(photo).getByTestId('sfc-final25d-panel-photo-gallery')).toBeInTheDocument()
        const thumbs = within(photo).getAllByRole('button')
        expect(thumbs).toHaveLength(photos.length)
        thumbs.forEach((thumb, index) => {
          expect(thumb).toHaveAttribute('aria-label', expect.stringContaining(photos[index].title))
        })
        expect(thumbs[0]).toHaveAttribute('aria-pressed', 'true')
        for (let index = 0; index < photos.length; index += 1) {
          fireEvent.click(thumbs[index])
          expect(photo).toHaveAttribute('data-photo-state', 'loading')
          const switched = within(photo).getByTestId('sfc-final25d-panel-photo-img')
          expect(switched).toHaveAttribute('src', photos[index].path)
          fireEvent.load(switched)
          expect(photo).toHaveAttribute('data-photo-state', 'loaded')
          const switchedCaption = within(photo).getByTestId('sfc-final25d-panel-photo-caption')
          expect(switchedCaption).toHaveTextContent(photos[index].title)
          expect(switchedCaption).toHaveTextContent(`${index + 1}/${photos.length}`)
          expect(thumbs[index]).toHaveAttribute('aria-pressed', 'true')
          expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
          expect(photo).not.toHaveTextContent(`${photos[index].attribution} / ${photos[index].license}`)
          expect(photo).not.toHaveTextContent(photos[index].license)
          expect(photo).not.toHaveTextContent('権利者許可済み（ユーザー申告・2026-12-23）')
          expect(photo).not.toHaveTextContent('All rights reserved')
          expect(photo).not.toHaveTextContent('CC BY')
          expect(photo).not.toHaveTextContent('出典')
        }
      } else {
        expect(within(photo).queryByTestId('sfc-final25d-panel-photo-gallery')).toBeNull()
        expect(within(photo).queryAllByRole('button')).toHaveLength(0)
      }
      expect(within(photo).queryByRole('link')).toBeNull()
      expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
      expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
      expect(panel.querySelectorAll('a')).toHaveLength(0)
      expect(panel.textContent ?? '').not.toContain('出典')
      expect(panel.innerHTML).not.toContain('出典')
      // スキップしたPDFのみのレコードはローカル写真としてもリンクとしても表示しない
      if (bid === 'B071') expect(panel.textContent).not.toContain('DFF-W(Digital Fabrication Factory - Wood)')
      if (bid === 'B080') expect(panel.textContent).not.toContain('看護医療学部（円形写真')
      const fields = screen.getByTestId('sfc-final25d-panel-lines')
      expect(fields.textContent ?? '').not.toContain('階数:')
      expect(fields.textContent ?? '').not.toContain('写真の出典')
      expectNoLegacyArtifacts(panel)
      expectNoPanelAnchorsOrForbidden(panel)
      view.unmount()
    }
  })

  it('taps provisional B012 and shows a positional label with concise candidate field and no fabricated data', async () => {
    await renderAndOpenPanelFromList('B012')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('渡り廊下（共用棟・本館間）')
    expect(screen.getByTestId('sfc-final25d-panel-title')).not.toHaveTextContent('名称確認中')
    expect(panel.textContent).toContain('未確定（位置・候補）')
    expect(panel.textContent).not.toContain('未確定（位置・候補ラベル・正式名称未確認）')
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '名称候補', '用途', '所属', '設備'])
    expect(fieldLine(fields, '概要')).toContain('渡り廊下')
    expect(fieldLine(fields, '概要')).not.toContain('公式キャンパスマップNo.')
    expect(fieldLine(fields, '名称候補')).toBe('名称候補: Σ館 / 中等部・高等部')
    expect(fields.textContent).not.toContain('有力順ではありません')
    expect(fields.textContent).not.toContain('正式名称: 未確認（公式の独立名称なし）')
    expect(fields.textContent).not.toContain('未確定（位置・候補ラベル・正式名称未確認）')
    expect(fields.textContent).not.toContain('渡り廊下・通路状構造')
    expect(fields.textContent).not.toContain('写真なし（公開資料を調査済み）')
    expect(fields.textContent).not.toContain('施設群写真あり')
    expect(fields.textContent).not.toContain('中等部・高等部 エントランス（施設群写真）')
    expect(fieldLine(fields, '用途')).toBe('用途: 渡り廊下')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '所属')).toBe('所属: 中等部・高等部')
    expect(fieldLine(fields, '設備')).toBe('設備: 渡り廊下')
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'group_local_image')
    expect(photo).toHaveAttribute('data-image-type', 'group_photo')
    expect(photo).toHaveTextContent('施設群写真（個別建物の写真ではありません）')
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/junior-high-entrance.webp')
    fireEvent.load(img)
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent(
      '中等部・高等部 エントランス（施設群写真）',
    )
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(photo).not.toHaveTextContent('Douglas Perkins')
    expect(photo).not.toHaveTextContent('CC BY 4.0')
    expect(photo).not.toHaveTextContent('dperkins.org')
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    expect(fields.textContent).not.toContain('名称確認中')
    expect(panel.textContent).not.toMatch(/B\d{3}/)
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('taps confirmed B001 and shows concise overview, equipment scopes without official links', async () => {
    await renderAndOpenPanelFromList('B001')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('第3体育館')
    expect(panel.textContent).toContain('確認済み')
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '所属', '設備'])
    expect(fields.textContent).not.toContain('名称候補')
    expect(fieldLine(fields, '概要')).toContain('自然光が入る明るく開放的な造り')
    expect(fieldLine(fields, '概要')).not.toContain('公式キャンパスマップNo.')
    expect(fieldLine(fields, '用途')).toBe('用途: 体育館')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '所属')).toBe('所属: 中等部・高等部')
    expect(fieldLine(fields, '設備')).toBe('設備: 体育館アリーナ')
    expect(fields.textContent).not.toContain('施設群写真あり')
    expect(fields.textContent).not.toContain('中等部・高等部 エントランス（施設群写真）')
    expect(fields.textContent).not.toContain('写真の出典')
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'group_local_image')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-group-caption')).toHaveTextContent(
      '施設群写真（個別建物の写真ではありません）',
    )
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-img')).toHaveAttribute(
      'src',
      '/images/sfc-buildings/junior-high-entrance.webp',
    )
    expect(within(photo).queryByText('公式写真ページ（リンクのみ・1件）')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(panel.textContent).not.toMatch(/B\d{3}/)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('Phase 16/17: shows B004 no-photo fallback with zero images, concise status and concise fields', async () => {
    await renderAndOpenPanelFromList('B004')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Δ館付属棟（西側）')

    const realBlock = within(panel).getByTestId('sfc-final25d-panel-photo')
    expect(realBlock).toHaveAttribute('data-photo-mode', 'no_photo')
    expect(realBlock).toHaveAttribute('data-image-type', 'none')
    expect(realBlock).toHaveAttribute('data-photo-state', 'no-photo')
    expect(realBlock).toHaveTextContent('写真なし')
    expect(realBlock).not.toHaveTextContent('公開資料を調査済み')
    expect(within(realBlock).queryByTestId('sfc-final25d-panel-photo-img')).toBeNull()
    expect(within(realBlock).queryByTestId('sfc-final25d-panel-photo-gallery')).toBeNull()
    expect(within(realBlock).queryByRole('link')).toBeNull()
    expect(screen.queryByTestId(LEGACY_TEST_ID)).toBeNull()
    expect(panel.querySelectorAll('img')).toHaveLength(0)
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '名称候補', '用途', '所属', '設備'])
    expect(fieldLine(fields, '名称候補')).toBe('名称候補: Δ館 / Σ館')
    expect(fieldLine(fields, '用途')).toBe('用途: 研究棟付属部分')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '所属')).toBe('所属: 研究棟 Δ（デルタ）館')
    expect(fieldLine(fields, '設備')).toBe('設備: 研究室 / 共同研究室')
    expect(fields.textContent).not.toContain('写真の出典・著作者・ライセンス')
    expect(fields.textContent).not.toContain('写真なし（公開資料を調査済み）')
    expect(panel.querySelectorAll('a')).toHaveLength(0)
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('Phase 16/17: shows B073 group-photo fallback as concise link-free status without any reference block', async () => {
    await renderAndOpenPanelFromList('B073')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('森アトリエ（ν棟E棟）')

    const realBlock = within(panel).getByTestId('sfc-final25d-panel-photo')
    expect(realBlock).toHaveAttribute('data-photo-mode', 'group_photo_link')
    expect(realBlock).toHaveAttribute('data-image-type', 'group_photo_link')
    expect(realBlock).toHaveAttribute('data-photo-state', 'group-only')
    expect(realBlock).toHaveTextContent('施設群写真のみ')
    expect(realBlock).not.toHaveTextContent('個別建物の写真は未確認')
    expect(realBlock).not.toHaveTextContent('慶應義塾大学公式サイト')
    expect(within(realBlock).queryByTestId('sfc-final25d-panel-photo-img')).toBeNull()
    expect(within(realBlock).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    expect(within(realBlock).queryByRole('link')).toBeNull()
    expect(screen.queryByTestId(LEGACY_TEST_ID)).toBeNull()
    expect(panel.querySelectorAll('img')).toHaveLength(0)
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '所属', '設備'])
    expect(fieldLine(fields, '用途')).toBe('用途: 研究棟（ν棟 E棟）')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '所属')).toBe('所属: ν棟（デザイン・スタジオ棟）')
    expect(fieldLine(fields, '設備')).toContain('共同研究室')
    expect(fields.textContent).not.toContain('写真なし（公開資料を調査済み）')
    expect(fields.textContent).not.toContain('未解決')
    expect(fields.textContent).not.toContain('写真の出典')
    expect(fields.textContent).not.toContain('施設群写真')
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('Phase 16: shows B012 group local real photos only without cross-duplication or reference block', async () => {
    await renderAndOpenPanelFromList('B012')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('渡り廊下（共用棟・本館間）')

    const realBlock = within(panel).getByTestId('sfc-final25d-panel-photo')
    expect(realBlock).toHaveAttribute('data-photo-mode', 'group_local_image')
    expect(realBlock).toHaveAttribute('data-image-type', 'group_photo')
    expect(realBlock).toHaveAttribute('data-photo-state', 'loading')
    expect(within(realBlock).getByTestId('sfc-final25d-panel-photo-group-caption')).toHaveTextContent(
      '施設群写真（個別建物の写真ではありません）',
    )
    const realImg = within(realBlock).getByTestId('sfc-final25d-panel-photo-img')
    expect(realImg).toHaveAttribute('src', '/images/sfc-buildings/junior-high-entrance.webp')
    fireEvent.load(realImg)
    expect(realBlock).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(realBlock).getAllByRole('button')).toHaveLength(2)
    expect(screen.queryByTestId(LEGACY_TEST_ID)).toBeNull()
    expect(within(panel).getAllByTestId('sfc-final25d-panel-photo-img')).toHaveLength(1)
    expect(panel.querySelectorAll('img')).toHaveLength(3)
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '名称候補', '用途', '所属', '設備'])
    expect(fieldLine(fields, '用途')).toBe('用途: 渡り廊下')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '所属')).toBe('所属: 中等部・高等部')
    expect(fields.textContent).not.toContain('写真なし（公開資料を調査済み）')
    expect(fields.textContent).not.toContain('施設群写真あり')
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('Phase 16: taps B008 and shows the moved Δ館（西棟） photo with correct metadata and no old path/text', async () => {
    await renderAndOpenPanelFromList('B008')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Δ館（西棟）')
    const photo = within(panel).getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'local_image')
    expect(photo).toHaveAttribute('data-image-type', 'verified_building_photo')
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/delta-west-steps.webp')
    expect(img.getAttribute('alt')).toContain('Δ館（西棟）')
    expect(img.getAttribute('alt')).not.toContain('学生ラウンジ')
    fireEvent.load(img)
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    const caption = within(photo).getByTestId('sfc-final25d-panel-photo-caption')
    expect(caption).toHaveTextContent('Δ館（西棟） 外観（ガラスカーテンウォールと大階段）')
    expect(caption).not.toHaveTextContent('学生ラウンジ')
    expect(photo).not.toHaveTextContent('Jeremy Hall')
    expect(photo).not.toHaveTextContent('CC BY 2.0')
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(photo).not.toHaveTextContent('Flickr')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(fieldLine(fields, '用途')).toBe('用途: 研究棟')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '所属')).toBe('所属: 研究棟 Δ（デルタ）館')
    expect(fields.textContent).not.toContain('写真の出典')
    expect(panel.textContent).not.toContain('学生ラウンジ')
    expect(panel.innerHTML).not.toContain('student-lounge-steps')
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('Phase 16: keeps B044 single verified real photo (student-lounge-terrace) only, with no old path', async () => {
    await renderAndOpenPanelFromList('B044')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('学生ラウンジ')
    const realBlock = within(panel).getByTestId('sfc-final25d-panel-photo')
    expect(realBlock).toHaveAttribute('data-image-type', 'verified_building_photo')
    expect(realBlock).toHaveAttribute('data-photo-mode', 'local_image')
    expect(realBlock).toHaveAttribute('data-photo-state', 'loading')
    const img = within(realBlock).getByTestId('sfc-final25d-panel-photo-img')
    expect(img).toHaveAttribute('src', '/images/sfc-buildings/student-lounge-terrace.webp')
    expect(img.getAttribute('alt')).toContain('学生ラウンジ')
    fireEvent.load(img)
    expect(realBlock).toHaveAttribute('data-photo-state', 'loaded')
    const caption = within(realBlock).getByTestId('sfc-final25d-panel-photo-caption')
    expect(caption).toHaveTextContent('学生ラウンジ 外観（サブウェイ区画・屋上鴨池テラス）')
    expect(realBlock).not.toHaveTextContent('Jeremy Hall')
    expect(realBlock).not.toHaveTextContent('CC BY 2.0')
    expect(within(realBlock).queryByRole('link')).toBeNull()
    expect(within(realBlock).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    expect(realBlock).not.toHaveTextContent('Flickr')
    expect(within(realBlock).queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '用途', '設備'])
    expect(fieldLine(fields, '用途')).toBe('用途: 学生ラウンジ')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fieldLine(fields, '設備')).toContain('サブウェイ')
    expect(screen.queryByTestId(LEGACY_TEST_ID)).toBeNull()
    expect(panel.innerHTML).not.toContain('student-lounge-steps')
    expect(panel.innerHTML).not.toContain('2874191668')
    expect(panel.querySelectorAll('img')).toHaveLength(1)
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('taps unconfirmed B046 and shows non-building status, unique title, 概要+種別 only and no fabricated info', async () => {
    await renderAndOpenPanelFromList('B046')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('α館西側 点状マーカー1')
    expect(panel.textContent).toContain('未確認（非建物）')
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '種別'])
    expect(fieldLine(fields, '概要')).toContain('点状マーカー')
    expect(fieldLine(fields, '概要')).not.toContain('公式キャンパスマップNo.')
    expect(fieldLine(fields, '種別')).toBe('種別: 非建物マーカー（写真対象外）')
    for (const oldText of [
      '未確認（公式図上は独立建物ではない）', '該当なし（建物ではない）', '対象外（独立建物ではない）',
      'エンティティ種別', '確認状態', '階数:', '設備:', '公式施設ページ', '写真の出典',
    ]) {
      expect(fields.textContent).not.toContain(oldText)
    }
    expect(fields.textContent).not.toContain('名称候補')
    expect(fields.textContent).not.toContain('名称確認中')
    const photo = screen.getByTestId('sfc-final25d-panel-photo')
    expect(within(photo).queryByRole('link')).toBeNull()
    expect(screen.queryByTestId(LEGACY_TEST_ID)).toBeNull()
    expect(photo).toHaveAttribute('data-image-type', 'non_building')
    expect(photo).toHaveAttribute('data-photo-state', 'excluded')
    expect(photo).toHaveTextContent('写真対象外')
    expect(photo).not.toHaveTextContent('非建物マーカー')
    expect(panel.querySelectorAll('img')).toHaveLength(0)
    expect(panel.textContent).not.toMatch(/B\d{3}/)
    expectNoLegacyArtifacts(panel)
    expectNoPanelAnchorsOrForbidden(panel)
  })

  it('opens the building list with all 80 unique display labels, status badges and candidate notes without B###', async () => {
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    expect(screen.queryByTestId('sfc-final25d-building-list')).toBeNull()
    const toggle = screen.getByTestId('sfc-final25d-list-toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByTestId('sfc-final25d-building-list')
    expect(list).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent('80棟 / 全80棟')

    const search = screen.getByTestId('sfc-final25d-building-search')
    expect(search).toHaveAttribute('type', 'search')
    expect(search).toHaveAttribute('aria-label', '建物名・読み方・別名・所属施設で検索')
    expect(search).toHaveAttribute('placeholder', '建物名・読み方・別名・所属施設で検索')
    expect(window.getComputedStyle(search).fontSize).toBe('16px')
    expect(Number.parseFloat(window.getComputedStyle(search).minHeight)).toBeGreaterThanOrEqual(44)
    const closeStyle = window.getComputedStyle(screen.getByTestId('sfc-final25d-list-close'))
    expect(Number.parseFloat(closeStyle.minHeight)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(closeStyle.minWidth)).toBeGreaterThanOrEqual(44)

    const items = screen.getByTestId('sfc-final25d-building-items')
    const buttons = within(items).getAllByRole('button')
    expect(buttons).toHaveLength(80)
    const names = buttons.map((b) => b.querySelector('span span')?.textContent ?? '')
    expect(new Set(names).size).toBe(80)
    for (const button of buttons) {
      expect(button.textContent ?? '').not.toMatch(/B\d{3}/)
      expect(button.textContent ?? '').not.toContain('名称確認中')
      expect(Number.parseFloat(window.getComputedStyle(button).minHeight)).toBeGreaterThanOrEqual(44)
    }
    expect(list.textContent ?? '').not.toMatch(/B\d{3}/)

    const b048 = screen.getByTestId('sfc-final25d-building-item-B048')
    expect(b048).toHaveAttribute('data-status', 'confirmed')
    expect(b048.textContent).toContain('Ω館')
    expect(b048.textContent).toContain('確認済み')
    expect(b048.textContent).not.toContain('名称候補')

    const b012 = screen.getByTestId('sfc-final25d-building-item-B012')
    expect(b012).toHaveAttribute('data-status', 'provisional')
    expect(b012.textContent).toContain('渡り廊下（共用棟・本館間）')
    expect(b012.textContent).toContain('位置・候補ラベル')
    expect(b012.textContent).toContain('名称候補（未確定・有力順ではありません）: ')
    expect(b012.textContent).toContain('中等部・高等部')

    const b046 = screen.getByTestId('sfc-final25d-building-item-B046')
    expect(b046).toHaveAttribute('data-status', 'unconfirmed')
    expect(b046.textContent).toContain('α館西側 点状マーカー1')
    expect(b046.textContent).toContain('非建物（公式図上）')
    expect(b046.textContent).not.toContain('名称候補')

    fireEvent.click(screen.getByTestId('sfc-final25d-list-close'))
    expect(screen.queryByTestId('sfc-final25d-building-list')).toBeNull()
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('filters the list by facility/official/candidate/reading/alias names and clears back to 80', async () => {
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    const search = screen.getByTestId('sfc-final25d-building-search')

    const nakaCount = searchBuildings('中等部').length
    fireEvent.change(search, { target: { value: '中等部' } })
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent(
      `${nakaCount}棟 / 全80棟`,
    )
    let items = screen.getByTestId('sfc-final25d-building-items')
    let buttons = within(items).getAllByRole('button')
    expect(buttons).toHaveLength(nakaCount)
    expect(screen.queryByTestId('sfc-final25d-building-item-B048')).toBeNull()
    for (const button of buttons) {
      expect(button.textContent ?? '').toContain('中等部・高等部')
      expect(button.textContent ?? '').not.toMatch(/B\d{3}/)
      expect(button.textContent ?? '').not.toContain('名称確認中')
    }
    expect(screen.getByTestId('sfc-final25d-building-item-B001').textContent).toContain('第3体育館')
    expect(screen.getByTestId('sfc-final25d-building-item-B001').textContent).toContain('確認済み')

    fireEvent.change(search, { target: { value: 'Ω館' } })
    const omegaCount = searchBuildings('Ω館').length
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent(
      `${omegaCount}棟 / 全80棟`,
    )
    const omega = screen.getByTestId('sfc-final25d-building-item-B048')
    expect(omega).toHaveAttribute('data-status', 'confirmed')
    expect(omega.textContent).toContain('Ω館')
    expect(omega.textContent).toContain('確認済み')
    expect(omega.textContent).not.toContain('名称候補')

    fireEvent.change(search, { target: { value: 'Alpha Building' } })
    const alphaHit = screen.getByTestId('sfc-final25d-building-item-B057')
    expect(alphaHit.textContent).toContain('α館（本館）')
    expect(alphaHit.textContent).toContain('別名一致')

    fireEvent.change(search, { target: { value: '点状マーカー' } })
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent('7棟 / 全80棟')

    fireEvent.change(search, { target: { value: '名称確認中' } })
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent('0棟 / 全80棟')
    expect(screen.queryByTestId('sfc-final25d-building-items')).toBeNull()
    expect(screen.getByTestId('sfc-final25d-building-empty')).toHaveTextContent('該当する建物がありません')

    fireEvent.change(search, { target: { value: '' } })
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent('80棟 / 全80棟')
    expect(screen.queryByTestId('sfc-final25d-building-empty')).toBeNull()
    items = screen.getByTestId('sfc-final25d-building-items')
    buttons = within(items).getAllByRole('button')
    expect(buttons).toHaveLength(80)
  })

  it('selecting a provisional list item closes the list, opens its positional panel, focuses detail, and keeps panel on close', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    const area = screen.getByTestId('sfc-final25d-map-area')
    expect(area).toHaveAttribute('data-label-density', 'overview')

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    fireEvent.change(screen.getByTestId('sfc-final25d-building-search'), {
      target: { value: '中等部' },
    })
    fireEvent.click(screen.getByTestId('sfc-final25d-building-item-B012'))

    expect(screen.queryByTestId('sfc-final25d-building-list')).toBeNull()
    expect(screen.getByTestId('sfc-final25d-list-toggle')).toHaveAttribute('aria-expanded', 'false')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('渡り廊下（共用棟・本館間）')
    expect(panel.textContent).not.toMatch(/B\d{3}/)
    await waitFor(() =>
      expect(screen.getByTestId('sfc-final25d-map-area')).toHaveAttribute('data-label-density', 'detail'),
    )
    expect(controllerFocusCalls.at(-1)).toEqual({ bid: 'B012', options: { bottomInset: 0 } })

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    expect(screen.getByTestId('sfc-final25d-building-list')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent(
      `${searchBuildings('中等部').length}棟 / 全80棟`,
    )
    expect(screen.getByTestId('sfc-final25d-building-search')).toHaveValue('中等部')
    expect(screen.getByTestId('sfc-final25d-panel')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sfc-final25d-list-close'))
    expect(screen.queryByTestId('sfc-final25d-building-list')).toBeNull()
    expect(screen.getByTestId('sfc-final25d-panel')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('sfc-final25d-fit'))
    await waitFor(() => expect(area).toHaveAttribute('data-label-density', 'overview'))
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    const cam = fitCamera(realData.meta.canvas.w, realData.meta.canvas.h, VIEWPORT)
    tapMapPoint(canvas, cam, { x: 30, y: 30 })
    await waitFor(() => expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull())
  })

  it('selecting a confirmed building from the list closes the list and opens its own panel', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    fireEvent.click(screen.getByTestId('sfc-final25d-building-item-B048'))
    expect(screen.queryByTestId('sfc-final25d-building-list')).toBeNull()
    await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Ω館')
    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(fieldLine(fields, '用途')).toBe('用途: 大講義室棟')
    expect(fields.textContent ?? '').not.toContain('階数:')
    expect(fields.textContent).not.toContain('確認済み（公式資料照合済み）')
    await waitFor(() =>
      expect(screen.getByTestId('sfc-final25d-map-area')).toHaveAttribute('data-label-density', 'detail'),
    )
  })

  it('passes the mobile bottom-sheet inset when selecting from the list on a mobile viewport', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    const area = screen.getByTestId('sfc-final25d-map-area')
    Object.defineProperty(area, 'clientHeight', { configurable: true, value: 782 })

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    fireEvent.click(screen.getByTestId('sfc-final25d-building-item-B048'))

    expect(screen.queryByTestId('sfc-final25d-building-list')).toBeNull()
    await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Ω館')
    await waitFor(() => expect(area).toHaveAttribute('data-label-density', 'detail'))
    expect(controllerFocusCalls.at(-1)).toEqual({ bid: 'B048', options: { bottomInset: 344 } })
  })

  it('provides a concise information panel for all 80 buildings with unique titles and no verbose fields, without B### text', () => {
    const allowed = ['概要', '名称候補', '種別', '用途', '所属', '設備']
    expect(realData.buildings).toHaveLength(80)
    const titles = new Set<string>()
    for (const building of realData.buildings) {
      const entry = getBuildingMasterEntry(building.bid)
      expect(entry).not.toBeNull()
      const info = describeBuildingInfo(building)
      const hasCandidates = entry!.confirmationStatus === 'provisional' && entry!.candidateNames.length > 0
      const isNonBuilding =
        entry!.confirmationStatus === 'unconfirmed' &&
        (entry!.entityCategory === 'non_building_marker' || entry!.facilityGroupId === 'non-building')
      expect(info.hasInformationPanel).toBe(true)
      expect(['confirmed', 'provisional', 'unconfirmed']).toContain(info.kind)
      expect(info.title).toBe(entry!.displayName)
      expect(info.title).not.toMatch(/B\d{3}/)
      expect(info.title).not.toContain('名称確認中')
      titles.add(info.title)

      expect(info.fields.length).toBeGreaterThanOrEqual(2)
      expect(info.fields.length).toBeLessThanOrEqual(6)
      expect(info.fields[0].label).toBe('概要')
      expect(info.fields[0].value.length).toBeLessThanOrEqual(72)
      const labels = info.fields.map((f) => f.label)
      expect(new Set(labels).size).toBe(labels.length)
      for (const field of info.fields) {
        expect(Object.keys(field).sort()).toEqual(['label', 'value'])
        expect(allowed).toContain(field.label)
        expect(field.value).not.toMatch(/B\d{3}/)
        expect(field.value).not.toContain('名称確認中')
        expect(field.value).not.toContain('出典')
        for (const token of FORBIDDEN_PANEL_TEXT) expect(field.value).not.toContain(token)
      }
      expect(info.lines).toEqual(info.fields.map((f) => `${f.label}: ${f.value}`))
      expect(labels).not.toContain('階数')
      expect(info.fields.some((f) => f.label === '階数')).toBe(false)
      expect(info.lines.join('\n')).not.toContain('階数:')
      expect(info.fields.some((f) => f.label === '名称候補')).toBe(hasCandidates)
      if (hasCandidates) {
        expect(info.fields.find((f) => f.label === '名称候補')!.value).toBe(
          entry!.candidateNames.map((c) => c.officialName).join(' / '),
        )
      }
      if (isNonBuilding) {
        expect(labels).toEqual(['概要', '種別'])
        expect(info.fields.find((f) => f.label === '種別')!.value).toBe('非建物マーカー（写真対象外）')
      } else {
        expect(labels).toContain('用途')
        expect(labels).not.toContain('階数')
        expect(info.fields.some((f) => f.label === '種別')).toBe(false)
        const eq = info.fields.find((f) => f.label === '設備')
        if (eq) expect(eq.value.length).toBeLessThanOrEqual(48)
        const group = info.fields.find((f) => f.label === '所属')
        if (group) expect(group.value.length).toBeLessThanOrEqual(30)
      }
      for (const oldLabel of [
        '名称', '名称確認状態', '正式名称', 'エンティティ種別', '分類根拠', '名称確認状態',
        '建物用途', '所属施設・エリア', '建物写真', '個別概要', '施設群の概要', '施設群の設備',
        '公式施設ページ', '関連公式ページ', '写真の出典・著作者・ライセンス', '情報確認日',
        '確認状態', '情報の確度', '形状信頼度', '高さ表示', '出典情報',
      ]) {
        expect(labels).not.toContain(oldLabel)
      }
      expect(Object.prototype.hasOwnProperty.call(info, LEGACY_FIELD)).toBe(false)
      expect(String(info.photoAttribution ?? '')).not.toContain('出典')
      expect(String(info.photoLicense ?? '')).not.toContain('出典')
      expect(info.photoStatus).not.toContain('出典')
      expect(info.photoAlt).not.toContain('出典')
      for (const galleryPhoto of info.photoGallery) {
        expect(String(galleryPhoto.attribution ?? '')).not.toContain('出典')
        expect(String(galleryPhoto.license ?? '')).not.toContain('出典')
        expect(galleryPhoto.title).not.toContain('出典')
      }
      expect(info.lines.join('\n')).not.toContain('出典')
      if (info.photoMode === 'local_image' || info.photoMode === 'group_local_image') {
        expect(info.photoUrl).toBe(entry!.photo.url)
        expect(info.photoUrl).toMatch(/^\/images\/sfc-buildings\//)
        expect(info.photoGallery.length).toBeGreaterThan(0)
      } else {
        expect(info.photoUrl).toBeNull()
        expect(info.photoAttribution).toBeNull()
        expect(info.photoLicense).toBeNull()
      }
      if (info.photoMode === 'no_photo') {
        expect(info.photoStatus).toBe('写真なし（公開資料を調査済み）')
      }
      if (info.photoMode === 'non_building') {
        expect(info.photoStatus).toBe('写真対象外（非建物マーカー）')
      }
    }
    expect(titles.size).toBe(80)
  })

  it('Phase 17: representative panels render concise fields only, with zero anchors or source/official-link text', async () => {
    const bids = [
      'B048', 'B008', 'B004', 'B046', 'B041', 'B057', 'B066', 'B016',
      'B012', 'B001', 'B073', 'B044', 'B036', 'B080', 'B042',
      'B043', 'B049', 'B059', 'B071', 'B030', 'B034', 'B040', 'B045', 'B076',
    ]
    for (const bid of bids) {
      const view = await renderAndOpenPanelFromList(bid)
      const panel = screen.getByTestId('sfc-final25d-panel')
      const fields = screen.getByTestId('sfc-final25d-panel-lines')
      const labels = panelFieldLabels(fields)
      expect(labels.length).toBeGreaterThanOrEqual(2)
      expect(labels.length).toBeLessThanOrEqual(6)
      expect(labels[0]).toBe('概要')
      expect(labels).not.toContain('階数')
      for (const label of labels) {
        expect(CONCISE_PANEL_LABELS).toContain(label)
        expect(label).not.toBe('階数')
      }
      expect(fields.textContent ?? '').not.toContain('階数:')
      expect(panel.textContent ?? '').not.toContain('階数:')
      expect(fields.querySelectorAll('[data-field-confidence]')).toHaveLength(0)
      expect(screen.queryByTestId('sfc-final25d-panel-sources')).toBeNull()
      expect(screen.queryByTestId('sfc-final25d-panel-photo-official-links')).toBeNull()
      expect(screen.queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
      expect(panel.querySelectorAll('a')).toHaveLength(0)
      expect(panel.textContent).not.toContain('出典')
      expectNoPanelAnchorsOrForbidden(panel)
      expectNoLegacyArtifacts(panel)
      view.unmount()
    }
  })

  it('Phase 19: all 80 building panels render with no 出典 in text/innerHTML and no anchors or forbidden tokens', async () => {
    expect(realData.buildings).toHaveLength(80)
    for (const building of realData.buildings) {
      const view = await renderAndOpenPanelFromList(building.bid)
      const panel = screen.getByTestId('sfc-final25d-panel')
      const text = panel.textContent ?? ''
      expect(text).not.toContain('出典')
      expect(panel.innerHTML).not.toContain('出典')
      expect(panel.querySelectorAll('a')).toHaveLength(0)
      expect(text).not.toMatch(/B\d{3}/)
      if (building.bid !== 'B046') expect(text).not.toContain('階数:')
      const fields = screen.getByTestId('sfc-final25d-panel-lines')
      expect(fields.textContent ?? '').not.toContain('階数:')
      expect(fields.textContent ?? '').not.toContain('写真の出典')
      expectNoPanelAnchorsOrForbidden(panel)
      expectNoLegacyArtifacts(panel)
      view.unmount()
    }
  }, 120000)

  it('Phase 16: exposes no legacy reference fields or labels for any of the 80 buildings', () => {
    for (const building of realData.buildings) {
      const info = describeBuildingInfo(building)
      expect(Object.prototype.hasOwnProperty.call(info, LEGACY_FIELD)).toBe(false)
      const serialized = JSON.stringify(info)
      for (const token of LEGACY_TEXT_TOKENS) {
        expect(serialized).not.toContain(token)
      }
      expect(info.photoUrl === null || /^\/images\/sfc-buildings\/[A-Za-z0-9-]+\.webp$/.test(info.photoUrl)).toBe(true)
    }
  })

  it('shows provisional player HUD at spawn with 屋外/操作可能 and keeps spawn state across layer toggles', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-player-hud')
    const hud = screen.getByTestId('sfc-final25d-player-hud')
    expect(hud).toHaveAttribute('data-label-obstacle', 'true')
    expect(hud).toHaveAttribute('data-spawn-status', 'provisional')
    expect(hud).toHaveAttribute('data-player-mode', 'outdoor')
    expect(hud).toHaveAttribute('data-player-moving', 'false')
    expect(hud.style.pointerEvents).toBe('none')
    expect(screen.getByTestId('sfc-final25d-player-mode')).toHaveTextContent('屋外')
    const spawn = screen.getByTestId('sfc-final25d-player-spawn')
    expect(spawn).toHaveTextContent('スポーン: 仮設定')
    expect(spawn).toHaveTextContent('南門')
    expect(spawn.textContent ?? '').not.toContain('確認済み')
    expect(spawn.textContent ?? '').not.toContain('名称確認中')
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    expect(canvas.getAttribute('aria-label')).toContain('WASD')
    expect(canvas.getAttribute('aria-label')).toContain('十字ボタン')

    const area = screen.getByTestId('sfc-final25d-map-area')
    await waitFor(
      () => {
        expect(screen.getByTestId('sfc-final25d-player-controls')).toHaveTextContent('操作可能')
        expect(area).toHaveAttribute('data-controls-ready', 'true')
      },
      { timeout: 2000 },
    )
    expect(area).toHaveAttribute('data-player-mode', 'outdoor')
    const initialPos = readPlayerPosition().text
    const initialSpawn = spawn.textContent
    const createCount = controllerCreateOptions.length
    for (const id of ['sfc-final25d-equipment-toggle', 'sfc-final25d-candidate-label-toggle']) {
      fireEvent.click(screen.getByTestId(id))
      fireEvent.click(screen.getByTestId(id))
    }
    expect(controllerCreateOptions.length).toBe(createCount)
    expect(readPlayerPosition().text).toBe(initialPos)
    expect(screen.getByTestId('sfc-final25d-player-spawn').textContent).toBe(initialSpawn)
  })

  it('renders a single provisional HUD under StrictMode without duplicate spawn', async () => {
    mockMapRects()
    render(
      <StrictMode>
        <SfcFinal25DRpg />
      </StrictMode>,
    )
    await screen.findByTestId('sfc-final25d-player-hud')
    expect(screen.getAllByTestId('sfc-final25d-player-hud')).toHaveLength(1)
    expect(screen.getByTestId('sfc-final25d-player-spawn')).toHaveTextContent('仮設定')
    const pos = readPlayerPosition()
    expect(Number.isFinite(pos.x)).toBe(true)
    expect(Number.isFinite(pos.y)).toBe(true)
    if (controllerCreateOptions.length >= 2) {
      const last = controllerCreateOptions.at(-1) as {
        player?: { initial?: { x?: number; y?: number; spawnStatus?: string } | null }
      }
      expect(last.player?.initial).toBeTruthy()
      expect(last.player?.initial?.spawnStatus).toBe('provisional')
      expect(Math.round(last.player?.initial?.x ?? NaN)).toBe(pos.x)
      expect(Math.round(last.player?.initial?.y ?? NaN)).toBe(pos.y)
    }
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-controls')).toHaveTextContent('操作可能'),
      { timeout: 2000 },
    )
  })

  it('moves the player with keyboard arrow keys and clears moving state on keyup', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-player-hud')
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-controls')).toHaveTextContent('操作可能'),
      { timeout: 2000 },
    )
    const start = readPlayerPosition()
    const down = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      window.dispatchEvent(down)
    })
    expect(down.defaultPrevented).toBe(true)
    try {
      await waitFor(
        () => {
          expect(readPlayerPosition().x).toBeGreaterThan(start.x)
          expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute(
            'data-player-moving',
            'true',
          )
        },
        { timeout: 2000 },
      )
    } finally {
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true, cancelable: true }),
        )
      })
    }
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-player-moving', 'false'),
      { timeout: 2000 },
    )
    const end = readPlayerPosition()
    expect(end.x).toBeGreaterThan(start.x)
    expect(Number.isFinite(end.y)).toBe(true)
  })

  it('shows mobile D-pad, moves the player by touch, and hides/restores HUD and D-pad for list and panel', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    mockMapRects()
    render(<SfcFinal25DRpg />)
    const dpad = await screen.findByTestId('sfc-dpad')
    const hud = screen.getByTestId('sfc-final25d-player-hud')
    expect(dpad).toHaveAttribute('data-label-obstacle', 'true')
    expect(hud).toHaveTextContent('左下の十字ボタンで移動')
    expect(hud).toHaveAttribute('data-compact', 'false')
    expect(hud.style.flexDirection).toBe('column')
    expect(screen.getByTestId('sfc-final25d-player-spawn')).toHaveTextContent(
      'スポーン: 仮設定 / 南門付近（公式2023図の歩行候補）',
    )
    expect(screen.getByTestId('sfc-final25d-player-spawn')).toHaveAttribute(
      'title',
      '南門付近（公式2023図の歩行候補）',
    )
    expect(hud.style.pointerEvents).toBe('none')
    expect(hud.style.maxWidth).toBe('min(160px, max(0px, calc(100% - 204px)))')
    expect(hud.style.boxSizing).toBe('border-box')
    expect(dpad.style.left).toBe('12px')
    expect(dpad).toHaveAttribute('data-compact', 'false')
    const portraitControls = screen.getByTestId('sfc-final25d-controls')
    expect(portraitControls).toHaveAttribute('data-compact', 'false')
    expect(portraitControls.style.flexDirection).toBe('column')
    expect(portraitControls.style.maxWidth).toBe('230px')
    expect(screen.getByTestId('sfc-final25d-equipment-note')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-candidate-label-note')).toBeInTheDocument()
    const navStatus = screen.getByTestId('sfc-final25d-navigation-status')
    expect(navStatus.style.maxWidth).toBe('calc(100% - 202px)')
    // 320/360/390px幅でもD-pad(左12+幅172=184)とHUD(right12)の間に8px以上の余白を確保し、
    // 経路案内ステータス右端がHUD左端より左に収まることを確認する。
    const dpadRight = 12 + (3 * 56 + 2 * 2)
    for (const viewportWidth of [390, 360, 320]) {
      const hudMaxWidth = Math.min(160, Math.max(0, viewportWidth - 204))
      const hudLeft = viewportWidth - 12 - hudMaxWidth
      expect(hudLeft).toBeGreaterThanOrEqual(dpadRight + 8)
      const navStatusRight = 10 + (viewportWidth - 202)
      expect(navStatusRight).toBeLessThan(hudLeft)
    }
    for (const dir of ['up', 'down', 'left', 'right']) {
      const btn = screen.getByTestId(`sfc-dpad-${dir}`)
      const style = window.getComputedStyle(btn)
      expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
      expect(btn.getAttribute('aria-label')).toBeTruthy()
    }
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-controls')).toHaveTextContent('操作可能'),
      { timeout: 2000 },
    )
    const start = readPlayerPosition()
    const right = screen.getByTestId('sfc-dpad-right')
    fireEvent.pointerDown(right)
    try {
      await waitFor(
        () => {
          expect(readPlayerPosition().x).toBeGreaterThan(start.x)
          expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute(
            'data-player-moving',
            'true',
          )
        },
        { timeout: 2000 },
      )
    } finally {
      fireEvent.pointerUp(right)
    }
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-player-moving', 'false'),
      { timeout: 2000 },
    )

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    expect(screen.getByTestId('sfc-final25d-building-list')).toBeInTheDocument()
    expect(screen.queryByTestId('sfc-dpad')).toBeNull()
    expect(screen.queryByTestId('sfc-final25d-player-hud')).toBeNull()
    fireEvent.click(screen.getByTestId('sfc-final25d-list-close'))
    await waitFor(() => expect(screen.getByTestId('sfc-dpad')).toBeInTheDocument())
    expect(screen.getByTestId('sfc-final25d-player-hud')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    fireEvent.click(screen.getByTestId('sfc-final25d-building-item-B048'))
    await screen.findByTestId('sfc-final25d-panel')
    expect(screen.queryByTestId('sfc-dpad')).toBeNull()
    expect(screen.queryByTestId('sfc-final25d-player-hud')).toBeNull()
    fireEvent.click(screen.getByTestId('sfc-final25d-panel-close'))
    await waitFor(() => expect(screen.getByTestId('sfc-dpad')).toBeInTheDocument())
    expect(screen.getByTestId('sfc-final25d-player-hud')).toBeInTheDocument()
  })

  it('hides the D-pad on desktop with keyboard hint and shows it on mobile', async () => {
    mockMapRects()
    const desktop = render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-player-hud')
    expect(screen.getByTestId('sfc-final25d-player-hud').style.maxWidth).toBe('240px')
    expect(screen.getByTestId('sfc-final25d-navigation-status').style.maxWidth).toBe(
      'calc(100% - 20px)',
    )
    const desktopControls = screen.getByTestId('sfc-final25d-controls')
    expect(desktopControls.style.flexDirection).toBe('column')
    expect(desktopControls.style.flexWrap).toBe('')
    expect(desktopControls.style.maxWidth).toBe('230px')
    expect(screen.queryByTestId('sfc-dpad')).toBeNull()
    expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveTextContent('WASD / 矢印キーで移動')
    desktop.unmount()

    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-dpad')
    expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveTextContent('左下の十字ボタンで移動')
  })

  it('pauses the controller while list or panel is open and resumes movement after close', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-player-hud')
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-controls')).toHaveTextContent('操作可能'),
      { timeout: 2000 },
    )
    controllerSetPausedCalls.length = 0

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    expect(controllerSetPausedCalls.at(-1)).toBe(true)
    fireEvent.click(screen.getByTestId('sfc-final25d-list-close'))
    await waitFor(() => expect(controllerSetPausedCalls.at(-1)).toBe(false))
    await screen.findByTestId('sfc-final25d-player-hud')

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    expect(controllerSetPausedCalls.at(-1)).toBe(true)
    fireEvent.click(screen.getByTestId('sfc-final25d-building-item-B048'))
    await screen.findByTestId('sfc-final25d-panel')
    expect(controllerSetPausedCalls.at(-1)).toBe(true)
    fireEvent.click(screen.getByTestId('sfc-final25d-panel-close'))
    await waitFor(() => expect(controllerSetPausedCalls.at(-1)).toBe(false))
    await screen.findByTestId('sfc-final25d-player-hud')

    const start = readPlayerPosition()
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      )
    })
    try {
      await waitFor(
        () => {
          expect(readPlayerPosition().x).toBeGreaterThan(start.x)
          expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute(
            'data-player-moving',
            'true',
          )
        },
        { timeout: 2000 },
      )
    } finally {
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true, cancelable: true }),
        )
      })
    }
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-player-moving', 'false'),
      { timeout: 2000 },
    )
  })

  it('uses compact controls in short mobile landscape: 44px D-pad, notes hidden, toggles and HUD kept', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    mockMapRects()
    render(<SfcFinal25DRpg />)
    const dpad = await screen.findByTestId('sfc-dpad')
    const controls = screen.getByTestId('sfc-final25d-controls')
    expect(dpad).toHaveAttribute('data-compact', 'true')
    expect(dpad.style.left).toBe('8px')
    expect(controls).toHaveAttribute('data-compact', 'true')
    expect(controls.style.flexDirection).toBe('row')
    expect(controls.style.flexWrap).toBe('wrap')
    expect(controls.style.alignItems).toBe('center')
    expect(controls.style.maxWidth).toBe('calc(100% - 20px)')
    expect(screen.getByTestId('sfc-final25d-equipment-toggle')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-candidate-label-toggle')).toBeInTheDocument()
    const hud = screen.getByTestId('sfc-final25d-player-hud')
    expect(hud).toBeInTheDocument()
    expect(hud).toHaveAttribute('data-compact', 'true')
    expect(hud.style.flexDirection).toBe('row')
    expect(hud.style.maxWidth).toBe('min(210px, max(0px, calc(100% - 204px)))')
    expect(hud.style.padding).toBe('6px 8px')
    expect(hud.style.fontSize).toBe('11px')
    expect(hud.style.lineHeight).toBe('1.3')
    expect(screen.queryByTestId('sfc-final25d-equipment-note')).toBeNull()
    expect(screen.queryByTestId('sfc-final25d-candidate-label-note')).toBeNull()
    const spawn = screen.getByTestId('sfc-final25d-player-spawn')
    expect(spawn).toHaveTextContent('スポーン: 仮設定 / 南門付近')
    expect(spawn.textContent ?? '').not.toContain('公式2023図')
    expect(spawn).toHaveAttribute('title', '南門付近（公式2023図の歩行候補）')
    expect(hud.textContent ?? '').not.toContain('左下の十字ボタンで移動')
    const center = screen.getByTestId('sfc-final25d-player-center')
    expect(center).toHaveTextContent('中心へ')
    expect(center).toHaveAttribute('aria-label', 'プレイヤーを中心に表示')
    expect(Number.parseFloat(window.getComputedStyle(center).minWidth)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(window.getComputedStyle(center).minHeight)).toBeGreaterThanOrEqual(44)
    expect(center.style.padding).toBe('6px')
    expect(center.style.marginTop).toBe('0px')
    expect(center.style.flexShrink).toBe('0')
    const compactNavStatus = screen.getByTestId('sfc-final25d-navigation-status')
    expect(compactNavStatus.style.maxWidth).toBe('max(0px, calc(100% - 242px))')
    for (const viewportWidth of [844, 568, 320]) {
      const compactHudMaxWidth = Math.min(210, Math.max(0, viewportWidth - 204))
      const compactHudLeft = viewportWidth - 12 - compactHudMaxWidth
      const compactDpadRight = 8 + (3 * 44 + 2 * 2)
      expect(compactHudLeft).toBeGreaterThanOrEqual(compactDpadRight + 8)
      const compactNavRight = 10 + Math.max(0, viewportWidth - 242)
      expect(compactNavRight).toBeLessThan(compactHudLeft)
    }
    for (const dir of ['up', 'down', 'left', 'right']) {
      const btn = screen.getByTestId(`sfc-dpad-${dir}`)
      const style = window.getComputedStyle(btn)
      expect(Number.parseFloat(style.width)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.height)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
    }

    act(() => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 568 })
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 320 })
      window.dispatchEvent(new Event('resize'))
    })
    await waitFor(() => expect(screen.getByTestId('sfc-dpad')).toHaveAttribute('data-compact', 'true'))
    expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-compact', 'true')
    const compact568Controls = screen.getByTestId('sfc-final25d-controls')
    expect(compact568Controls).toHaveAttribute('data-compact', 'true')
    expect(compact568Controls.style.flexDirection).toBe('row')
    expect(compact568Controls.style.flexWrap).toBe('wrap')
    expect(compact568Controls.style.maxWidth).toBe('calc(100% - 20px)')
    expect(screen.getByTestId('sfc-final25d-player-hud').style.maxWidth).toBe(
      'min(210px, max(0px, calc(100% - 204px)))',
    )
    expect(screen.getByTestId('sfc-final25d-navigation-status').style.maxWidth).toBe(
      'max(0px, calc(100% - 242px))',
    )

    act(() => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 700 })
      window.dispatchEvent(new Event('resize'))
    })
    await waitFor(() => expect(screen.getByTestId('sfc-dpad')).toHaveAttribute('data-compact', 'false'))
    const restoredControls = screen.getByTestId('sfc-final25d-controls')
    expect(restoredControls).toHaveAttribute('data-compact', 'false')
    expect(restoredControls.style.flexDirection).toBe('column')
    expect(restoredControls.style.flexWrap).toBe('')
    expect(restoredControls.style.maxWidth).toBe('230px')
    expect(screen.getByTestId('sfc-final25d-equipment-note')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-candidate-label-note')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-dpad').style.left).toBe('12px')
    const restoredHud = screen.getByTestId('sfc-final25d-player-hud')
    expect(restoredHud).toHaveAttribute('data-compact', 'false')
    expect(restoredHud.style.flexDirection).toBe('column')
    expect(restoredHud.style.maxWidth).toBe('min(160px, max(0px, calc(100% - 204px)))')
    expect(restoredHud).toHaveTextContent('左下の十字ボタンで移動')
    expect(screen.getByTestId('sfc-final25d-player-spawn')).toHaveTextContent(
      'スポーン: 仮設定 / 南門付近（公式2023図の歩行候補）',
    )
    expect(screen.getByTestId('sfc-final25d-player-spawn')).toHaveAttribute(
      'title',
      '南門付近（公式2023図の歩行候補）',
    )
    expect(screen.getByTestId('sfc-final25d-navigation-status').style.maxWidth).toBe(
      'calc(100% - 202px)',
    )
  })

  it('center button is a 44px control that centers on player and 全体表示 returns to overview', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-player-hud')
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-controls')).toHaveTextContent('操作可能'),
      { timeout: 2000 },
    )
    const center = screen.getByTestId('sfc-final25d-player-center')
    expect(center).toHaveAttribute('aria-label', 'プレイヤーを中心に表示')
    expect(center).toHaveTextContent('中心へ')
    expect(center).not.toBeDisabled()
    const style = window.getComputedStyle(center)
    expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
    expect(center.style.pointerEvents).toBe('auto')
    expect(screen.getByTestId('sfc-final25d-player-hud').style.pointerEvents).toBe('none')
    const area = screen.getByTestId('sfc-final25d-map-area')
    fireEvent.click(screen.getByTestId('sfc-final25d-fit'))
    await waitFor(() => expect(area).toHaveAttribute('data-label-density', 'overview'))
    fireEvent.click(center)
    await waitFor(() => expect(area).toHaveAttribute('data-label-density', 'detail'), {
      timeout: 2000,
    })
    fireEvent.click(screen.getByTestId('sfc-final25d-fit'))
    await waitFor(() => expect(area).toHaveAttribute('data-label-density', 'overview'))
  })

  it('handles viewport resize events without losing controls or the list', async () => {
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-equipment-toggle')
    for (const width of [390, 844, 1440]) {
      act(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
        window.dispatchEvent(new Event('resize'))
      })
      for (const id of [
        'sfc-final25d-title', 'sfc-final25d-list-toggle',
        'sfc-final25d-fit', 'sfc-final25d-canvas',
      ]) {
        expect(screen.getByTestId(id)).toBeInTheDocument()
      }
      if (width < 900) {
        // Smartphone: only 2.5D map is exposed; links to other maps are removed.
        expect(screen.queryByTestId('sfc-final25d-back')).toBeNull()
        expect(screen.queryByTestId('sfc-final25d-aerial')).toBeNull()
      } else {
        expect(screen.getByTestId('sfc-final25d-back')).toBeInTheDocument()
        expect(screen.getByTestId('sfc-final25d-aerial')).toBeInTheDocument()
      }
      fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
      expect(screen.getByTestId('sfc-final25d-building-list')).toBeInTheDocument()
      expect(within(screen.getByTestId('sfc-final25d-building-items')).getAllByRole('button')).toHaveLength(80)
      fireEvent.click(screen.getByTestId('sfc-final25d-list-close'))
      expect(screen.queryByTestId('sfc-final25d-building-list')).toBeNull()
      expect(screen.getByTestId('sfc-final25d-list-toggle')).toHaveAttribute('aria-expanded', 'false')
    }
  })

  it('Phase 18: shows entrance candidate and indoor HUD with Enter/E and action button transitions, hiding Dpad indoors', async () => {
    const fixture = makeComponentEntranceFixture()
    injectedPlayerState.current = fixture.state
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    mockMapRects()
    render(<SfcFinal25DRpg />)

    await screen.findByTestId('sfc-final25d-player-hud')
    const dpad = await screen.findByTestId('sfc-dpad')
    expect(dpad).toBeInTheDocument()
    const hud = screen.getByTestId('sfc-final25d-player-hud')
    expect(hud).toHaveAttribute('data-interaction', 'entrance')
    expect(hud).toHaveAttribute('data-player-mode', 'outdoor')
    expect(screen.getByTestId('sfc-final25d-player-mode')).toHaveTextContent('屋外')
    const building = screen.getByTestId('sfc-final25d-player-building')
    expect(building).toHaveTextContent('入口候補')
    expect(building).toHaveTextContent(fixture.buildingName)
    expect(building).toHaveTextContent('未確認')
    expect(building.textContent ?? '').not.toContain('確認済み')
    expect(building.textContent ?? '').not.toContain('公式2023図')
    expect(screen.queryByTestId('sfc-final25d-player-spawn')).toBeNull()
    expect(screen.queryByTestId('sfc-final25d-player-center')).toBeNull()
    expect(hud).toHaveTextContent('左下の十字ボタンで移動')

    const action = screen.getByTestId('sfc-final25d-player-action')
    expect(action).toHaveTextContent('入館')
    expect(action).toHaveAttribute('aria-label', '入口候補から館内へ入る')
    expect(Number.parseFloat(window.getComputedStyle(action).minWidth)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(window.getComputedStyle(action).minHeight)).toBeGreaterThanOrEqual(44)
    await waitFor(() => expect(action).not.toBeDisabled(), { timeout: 2000 })

    const startPos = readPlayerPosition()
    fireEvent.click(action)
    await waitFor(() =>
      expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-interaction', 'indoor'),
    )
    const indoorHud = screen.getByTestId('sfc-final25d-player-hud')
    expect(indoorHud).toHaveAttribute('data-player-mode', 'indoor')
    expect(screen.getByTestId('sfc-final25d-player-mode')).toHaveTextContent('館内')
    const indoorBuilding = screen.getByTestId('sfc-final25d-player-building')
    expect(indoorBuilding).toHaveTextContent('館内')
    expect(indoorBuilding).toHaveTextContent(fixture.buildingName)
    expect(indoorBuilding).toHaveTextContent('未確認')
    expect(indoorBuilding.textContent ?? '').not.toContain('確認済み')
    expect(screen.queryByTestId('sfc-final25d-player-spawn')).toBeNull()
    expect(screen.queryByTestId('sfc-dpad')).toBeNull()
    expect(screen.queryByTestId('sfc-final25d-player-center')).toBeNull()
    expect(indoorHud.textContent ?? '').not.toContain('十字ボタンで移動')
    expect(indoorHud.textContent ?? '').not.toContain('WASD / 矢印キーで移動')

    const exitAction = screen.getByTestId('sfc-final25d-player-action')
    expect(exitAction).toHaveTextContent('退出')
    expect(exitAction).toHaveAttribute('aria-label', '館外へ出る')
    expect(Number.parseFloat(window.getComputedStyle(exitAction).minWidth)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(window.getComputedStyle(exitAction).minHeight)).toBeGreaterThanOrEqual(44)

    const indoorPos = readPlayerPosition()
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      )
    })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(readPlayerPosition().x).toBe(indoorPos.x)
    expect(readPlayerPosition().y).toBe(indoorPos.y)
    expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-player-moving', 'false')
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true, cancelable: true }),
      )
    })

    fireEvent.click(exitAction)
    await waitFor(() =>
      expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-player-mode', 'outdoor'),
    )
    const outdoorHud = screen.getByTestId('sfc-final25d-player-hud')
    expect(outdoorHud).toHaveAttribute('data-interaction', 'entrance')
    expect(screen.getByTestId('sfc-final25d-player-mode')).toHaveTextContent('屋外')
    expect(screen.getByTestId('sfc-final25d-player-building')).toHaveTextContent('入口候補')
    expect(screen.getByTestId('sfc-final25d-player-building')).toHaveTextContent(fixture.buildingName)
    expect(screen.getByTestId('sfc-final25d-player-building')).toHaveTextContent('未確認')
    expect(screen.getByTestId('sfc-final25d-player-action')).toHaveTextContent('入館')
    expect(screen.queryByTestId('sfc-final25d-player-center')).toBeNull()
    expect(await screen.findByTestId('sfc-dpad')).toBeInTheDocument()
    expect(readPlayerPosition().x).toBe(startPos.x)
    expect(readPlayerPosition().y).toBe(startPos.y)

    const afterExitPos = readPlayerPosition()
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: fixture.direction.key,
          bubbles: true,
          cancelable: true,
        }),
      )
    })
    try {
      await waitFor(
        () => {
          const moved = readPlayerPosition()
          expect(moved.x !== afterExitPos.x || moved.y !== afterExitPos.y).toBe(true)
        },
        { timeout: 2000 },
      )
    } finally {
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keyup', {
            key: fixture.direction.key,
            bubbles: true,
            cancelable: true,
          }),
        )
      })
    }
    await waitFor(
      () =>
        expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute(
          'data-player-moving',
          'false',
        ),
      { timeout: 2000 },
    )

    // Existing list/panel pause + HUD/Dpad hiding wiring remains intact.
    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    expect(screen.queryByTestId('sfc-final25d-player-hud')).toBeNull()
    expect(screen.queryByTestId('sfc-dpad')).toBeNull()
    fireEvent.click(screen.getByTestId('sfc-final25d-list-close'))
    expect(await screen.findByTestId('sfc-final25d-player-hud')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-dpad')).toBeInTheDocument()
  })

  it('Phase 18: keyboard Enter and E enter and exit the nearby candidate building', async () => {
    const fixture = makeComponentEntranceFixture()
    injectedPlayerState.current = fixture.state
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-player-building')
    await waitFor(
      () => expect(screen.getByTestId('sfc-final25d-player-controls')).toHaveTextContent('操作可能'),
      { timeout: 2000 },
    )

    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      window.dispatchEvent(enter)
    })
    expect(enter.defaultPrevented).toBe(true)
    await waitFor(() =>
      expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-interaction', 'indoor'),
    )
    expect(screen.getByTestId('sfc-final25d-player-building')).toHaveTextContent(fixture.buildingName)
    expect(screen.getByTestId('sfc-final25d-player-action')).toHaveTextContent('退出')

    const exit = new KeyboardEvent('keydown', {
      key: 'e',
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      window.dispatchEvent(exit)
    })
    expect(exit.defaultPrevented).toBe(true)
    await waitFor(() =>
      expect(screen.getByTestId('sfc-final25d-player-hud')).toHaveAttribute('data-player-mode', 'outdoor'),
    )
    expect(screen.getByTestId('sfc-final25d-player-building')).toHaveTextContent('入口候補')
    expect(screen.getByTestId('sfc-final25d-player-action')).toHaveTextContent('入館')
  })

  it('Phase 18: keeps spawn HUD/center when no entrance is nearby and never exposes unverified building actions', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    const hud = await screen.findByTestId('sfc-final25d-player-hud')
    expect(hud).toHaveAttribute('data-interaction', 'none')
    expect(screen.getByTestId('sfc-final25d-player-spawn')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-player-center')).toHaveTextContent('中心へ')
    expect(screen.queryByTestId('sfc-final25d-player-building')).toBeNull()
    expect(screen.queryByTestId('sfc-final25d-player-action')).toBeNull()

    const nonEnterable = FINAL25D_ENTRANCES.buildings.filter((building) => !building.canEnter)
    expect(nonEnterable).toHaveLength(29)
    for (const building of nonEnterable) {
      expect(building.usableEntranceIds).toHaveLength(0)
      expect(['unverified', 'blocked']).toContain(building.entranceState)
      expect(
        FINAL25D_ENTRANCES.entrances.some(
          (entrance) => entrance.buildingId === building.buildingId && isUsableEntrance(entrance),
        ),
      ).toBe(false)
    }
    expect(FINAL25D_ENTRANCES.buildings.filter((building) => building.canEnter)).toHaveLength(51)
  })

  it('Phase 18: compact landscape shows the candidate building action at 44px without breaking HUD layout', async () => {
    const fixture = makeComponentEntranceFixture()
    injectedPlayerState.current = fixture.state
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-player-building')
    const hud = screen.getByTestId('sfc-final25d-player-hud')
    expect(hud).toHaveAttribute('data-compact', 'true')
    expect(hud).toHaveAttribute('data-interaction', 'entrance')
    expect(hud.style.flexDirection).toBe('row')
    expect(hud.style.maxWidth).toBe('min(210px, max(0px, calc(100% - 204px)))')
    expect(screen.queryByTestId('sfc-final25d-player-spawn')).toBeNull()
    const building = screen.getByTestId('sfc-final25d-player-building')
    expect(building).toHaveTextContent(fixture.buildingName)
    expect(building).toHaveTextContent('入口候補')
    expect(building).toHaveTextContent('未確認')
    const action = screen.getByTestId('sfc-final25d-player-action')
    expect(action).toHaveTextContent('入館')
    expect(Number.parseFloat(window.getComputedStyle(action).minWidth)).toBeGreaterThanOrEqual(44)
    expect(Number.parseFloat(window.getComputedStyle(action).minHeight)).toBeGreaterThanOrEqual(44)
    expect(action.style.padding).toBe('6px')
    expect(action.style.marginTop).toBe('0px')
    expect(action.style.flexShrink).toBe('0')
    expect(screen.getByTestId('sfc-dpad')).toBeInTheDocument()
  })

  it('returns to the old map via ?sfcmap=tiled with the 戻る button', async () => {
    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { href: window.location.href, assign },
    })
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-title')
    fireEvent.click(screen.getByTestId('sfc-final25d-back'))
    expect(assign).toHaveBeenCalledTimes(1)
    const target = new URL(String(assign.mock.calls[0]?.[0] ?? ''))
    expect(target.searchParams.get('sfcmap')).toBe('tiled')
  })

  it('スマートフォンでは他のマップへのボタンを削除し、遷移関数も移動しない', async () => {
    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { href: window.location.href, assign },
    })
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    try {
      render(<SfcFinal25DRpg />)
      await screen.findByTestId('sfc-final25d-title')
      expect(screen.queryByTestId('sfc-final25d-back')).toBeNull()
      expect(screen.queryByTestId('sfc-final25d-aerial')).toBeNull()
      expect(screen.getByTestId('sfc-final25d-list-toggle')).toBeInTheDocument()
      expect(screen.getByTestId('sfc-final25d-fit')).toBeInTheDocument()
      navigateToOldSfcMap()
      navigateToAerialCampus({ x: 1, y: 1 })
      expect(assign).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth })
    }
  })

  it('shows an error with retry; retry reloads the map', async () => {
    mockedLoad.mockRejectedValueOnce(new Error('offline'))
    render(<SfcFinal25DRpg />)
    expect(await screen.findByTestId('sfc-final25d-error')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-error-back')).toHaveTextContent('旧マップに戻る')
    mockedLoad.mockResolvedValue(realData)
    fireEvent.click(screen.getByTestId('sfc-final25d-retry'))
    expect(await screen.findByTestId('sfc-final25d-title')).toHaveTextContent('SFC 2.5Dマップ')
    expect(screen.queryByTestId('sfc-final25d-error')).toBeNull()
  })
})

describe('SfcCampusRpg routing default to the final 2.5D screen', () => {
  it('shows the final 2.5D screen by default (no ?sfcmap parameter)', async () => {
    window.history.pushState({}, '', '/')
    render(<SfcCampusRpg {...base} />)
    expect(await screen.findByTestId('sfc-final25d-screen')).toBeInTheDocument()
    expect(screen.queryByTestId('sfc-gsi-rpg')).toBeNull()
    expect(screen.queryByTestId('sfc-campus-rpg')).toBeNull()
  })

  it('shows the final 2.5D screen for ?sfcmap=final25d', async () => {
    window.history.pushState({}, '', '/?sfcmap=final25d')
    render(<SfcCampusRpg {...base} />)
    expect(await screen.findByTestId('sfc-final25d-screen')).toBeInTheDocument()
    expect(screen.queryByTestId('sfc-gsi-rpg')).toBeNull()
  })
})
