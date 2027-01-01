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
import { buildFinal25DGeometry, createFinal25DPicker } from '../lib/sfcFinal25DPicking'
import { fitCamera, mapToCanvas, pointInRings } from '../lib/sfcFinal25DProjection'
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

const SFC_PHOTO_ASSET_URLS = import.meta.glob('../assets/sfc-buildings/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

type MasterEntry = NonNullable<ReturnType<typeof getBuildingMasterEntry>>

function normalizeExpectedText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function expectedOverview(entry: MasterEntry): string {
  const raw = entry.individualOverview || entry.groupOverview || entry.overview
  const stripped = normalizeExpectedText(raw).replace(/^公式キャンパスマップNo\.\d+の/, '')
  return normalizeExpectedText(stripped)
}

function expectedGroupName(entry: MasterEntry): string | null {
  const group = normalizeExpectedText(entry.facilityGroupName)
  if (!group || group === entry.displayName || group.includes(entry.displayName)) return null
  return group
}

function expectedEquipment(entry: MasterEntry): string | null {
  const items = entry.individualEquipment.length > 0 ? entry.individualEquipment : entry.groupEquipment
  if (items.length === 0) return null
  const joined = normalizeExpectedText(items.join(' / '))
  return joined.length > 0 ? joined : null
}

function sfcPhotoAssetUrl(pathOrBasename: string): string {
  const basename = pathOrBasename.split('/').pop()!
  const entry = Object.entries(SFC_PHOTO_ASSET_URLS).find(([path]) => path.endsWith(`/${basename}`))
  if (!entry) throw new Error(`test asset not found: ${basename}`)
  return entry[1]
}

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
  controllerCreateOptions,
} = vi.hoisted(() => ({
  controllerFocusCalls: [] as Array<{ bid: string; options?: { bottomInset?: number } }>,
  controllerSetLabelsCalls: [] as Array<{
    detail: Array<{ text: string; buildingId?: string; labelKind?: string }>
    overview: Array<{ text: string; buildingId?: string; labelKind?: string }>
  }>,
  controllerRefreshCalls: [] as number[],
  controllerCreateOptions: [] as Array<Record<string, unknown>>,
}))

vi.mock('../lib/sfcFinal25DView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/sfcFinal25DView')>()
  return {
    ...actual,
    createFinal25DViewController: vi.fn(
      (options: Parameters<typeof actual.createFinal25DViewController>[0]) => {
        controllerCreateOptions.push(options as unknown as Record<string, unknown>)
        const controller = actual.createFinal25DViewController(options)
        const originalFocus = controller.focusBuilding.bind(controller)
        const originalSetLabels = controller.setLabels.bind(controller)
        const originalRefreshLabels = controller.refreshLabels.bind(controller)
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
        }
      },
    ),
  }
})

const realData = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const realGeometry = buildFinal25DGeometry(realData)
const realPicker = createFinal25DPicker(realData.meta.projection.params, realGeometry)
const mockedLoad = vi.mocked(loadFinal25DMapData)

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
  // 全体表示（overview density）で実際に配置されるのは写真あり建物のラベルだけ
  return layoutFinal25DLabels(buildPhase10Labels().overview, cam, VIEWPORT, {
    density: 'overview',
    // jsdom の fake canvas と同じ文字幅（1文字12px）で配置済みラベル箱を再現する。
    measure: (text) => [...text].length * 12,
  }).map((p) => p.box)
}

type MapCamera = ReturnType<typeof fitCamera>
const VIEWPORT = { width: 800, height: 600 }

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
  await screen.findByTestId('sfc-final25d-compass')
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
  controllerCreateOptions.length = 0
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
  it('shows loading, then title and 44px header buttons, and no longer renders deleted map overlays', async () => {
    render(<SfcFinal25DRpg />)
    expect(screen.getByTestId('sfc-final25d-loading')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-final25d-title')).toHaveTextContent('SFC 2.5Dマップ')
    expect(screen.getByTestId('sfc-final25d-back')).toHaveTextContent('戻る')
    expect(screen.queryByTestId('sfc-final25d-fit')).toBeNull()
    expect(document.body).not.toHaveTextContent('全体表示')
    expect(screen.getByTestId('sfc-final25d-list-toggle')).toHaveTextContent('一覧')
    expect(screen.getByTestId('sfc-final25d-list-toggle')).toHaveAttribute('aria-expanded', 'false')
    for (const id of ['sfc-final25d-back', 'sfc-final25d-list-toggle']) {
      const style = window.getComputedStyle(screen.getByTestId(id))
      expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
    }
    expect(screen.getByTestId('sfc-final25d-canvas')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-map-area')).toHaveAttribute('data-label-density', 'overview')
    await screen.findByTestId('sfc-final25d-compass')
    // 赤枠UIは全削除: トグル/注記、ズーム、Dpad、HUD、経路ステータスは描画しない
    for (const id of [
      'sfc-final25d-equipment-toggle',
      'sfc-final25d-equipment-note',
      'sfc-final25d-candidate-label-toggle',
      'sfc-final25d-candidate-label-note',
      'sfc-final25d-controls',
      'sfc-final25d-zoom-controls',
      'sfc-final25d-zoom-in',
      'sfc-final25d-zoom-out',
      'sfc-dpad',
      'sfc-final25d-player-hud',
      'sfc-final25d-player-center',
      'sfc-final25d-player-action',
      'sfc-final25d-navigation-status',
    ]) {
      expect(screen.queryByTestId(id), id).toBeNull()
    }
    const area = screen.getByTestId('sfc-final25d-map-area')
    expect(area).not.toHaveAttribute('data-player-mode')
    expect(area).not.toHaveAttribute('data-controls-ready')
    const createOpts = controllerCreateOptions.at(-1) as Record<string, unknown> | undefined
    expect(createOpts).toBeTruthy()
    expect(createOpts).not.toHaveProperty('player')
    expect(createOpts?.onPlayerChange).toBeUndefined()
    expect(createOpts?.onInteractionChange).toBeUndefined()
    expect(createOpts?.onControlsReady).toBeUndefined()
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    expect(canvas.getAttribute('aria-label')).not.toContain('十字ボタン')
    expect(canvas.getAttribute('aria-label')).not.toContain('HUD')
    expect(canvas.getAttribute('aria-label')).not.toContain('WASD')
    expect(canvas.getAttribute('aria-label')).not.toContain('プレイヤー')
  })

  it('renders the photo-only campus gallery above the map area without controls', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const gallery = screen.getByTestId('sfc-campus-gallery')
    const area = screen.getByTestId('sfc-final25d-map-area')
    expect(gallery).toHaveAttribute('role', 'region')
    expect(gallery).toHaveAttribute('aria-roledescription', 'carousel')
    expect(gallery.nextElementSibling).toBe(area)
    expect(
      Boolean(gallery.compareDocumentPosition(area) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true)
    const baseUrl = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`
    const img = within(gallery).getByTestId('sfc-campus-gallery-image')
    expect(img).toBeInTheDocument()
    expect(img).toHaveAttribute(
      'src',
      `${baseUrl}images/sfc-campus/01-kamoike-circular-building-large.webp`,
    )
    for (const id of [
      'sfc-campus-gallery-prev',
      'sfc-campus-gallery-next',
      'sfc-campus-gallery-toggle',
      'sfc-campus-gallery-counter',
      'sfc-campus-gallery-title',
    ]) {
      expect(within(gallery).queryByTestId(id), id).toBeNull()
    }
    expect(within(gallery).queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByTestId('sfc-final25d-canvas')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-compass')).toBeInTheDocument()
  })

  it('draws only official labels (candidate labels stay OFF internally) without 名称確認中', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    await waitFor(() => expect(observedFillTexts.length).toBeGreaterThan(0))
    expect(observedFillTexts).not.toContain('名称確認中')
    expect(observedFillTexts.some((t) => t.includes('名称確認中'))).toBe(false)
    const labels = controllerSetLabelsCalls.at(-1)
    expect(labels?.detail).toHaveLength(51)
    // 全体表示（overview）は写真のある建物だけ: confirmed 51 のうち photo.url ありは46棟
    expect(labels?.overview).toHaveLength(46)
    for (const label of labels?.overview ?? []) {
      expect(label.buildingId).toBeDefined()
      expect(getBuildingMasterEntry(label.buildingId!)?.photo.url).toBeTruthy()
    }
    // B007は2026-12-25にクラブハウス施設群写真を取得したため overview に入る
    expect(labels?.overview.some((l) => l.buildingId === 'B007')).toBe(true)
    expect(labels?.detail.some((l) => l.buildingId === 'B007')).toBe(true)
    expect(labels?.detail.some((l) => l.labelKind === 'candidate')).toBe(false)
    expect(labels?.detail.some((l) => l.labelKind === 'area')).toBe(false)
    expect(labels?.detail.some((l) => l.text.includes('名称確認中'))).toBe(false)
    // 非建物マーカー（B046等）は候補OFF固定の地図ラベル集合に含めない
    expect(labels?.detail.some((l) => l.buildingId === 'B046')).toBe(false)
    expect(screen.queryByTestId('sfc-final25d-candidate-label-toggle')).toBeNull()
  })

  it('keeps unconfirmed marker B046 panel, map shows 選択中 not 名称確認中, and clearing removes it', async () => {
    await renderAndOpenPanelFromList('B046')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('α館西側 点状マーカー1')
    expect(screen.getByTestId('sfc-final25d-panel-title')).not.toHaveTextContent('名称確認中')
    expect(panel).toHaveAttribute('data-label-obstacle', 'true')
    observedFillTexts.length = 0
    expect(screen.queryByTestId('sfc-final25d-fit')).toBeNull()
    fireEvent.wheel(screen.getByTestId('sfc-final25d-canvas'), { deltaY: -600 })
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

  it('marks remaining UI obstacles, passes labels/obstacles to controller, and refreshes on state changes', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    expect(screen.getByTestId('sfc-final25d-compass')).toHaveAttribute('data-label-obstacle', 'true')
    for (const id of [
      'sfc-final25d-controls',
      'sfc-final25d-zoom-in',
      'sfc-final25d-zoom-out',
      'sfc-final25d-navigation-status',
      'sfc-final25d-player-hud',
    ]) {
      expect(screen.queryByTestId(id), id).toBeNull()
    }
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

    // 一覧・検索は候補トグル削除後も従来どおり動作する
    fireEvent.change(screen.getByTestId('sfc-final25d-building-search'), {
      target: { value: '中等部' },
    })
    const expectedCount = searchBuildings('中等部').length
    expect(screen.getByTestId('sfc-final25d-building-count')).toHaveTextContent(
      `${expectedCount}棟 / 全80棟`,
    )
    expect(screen.getByTestId('sfc-final25d-building-list')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-building-search')).toHaveValue('中等部')
  })

  it('switches label density overview ↔ detail with wheel zoom and restores overview on zoom-out to fit', async () => {
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const area = screen.getByTestId('sfc-final25d-map-area')
    expect(area).toHaveAttribute('data-label-density', 'overview')
    expect(screen.queryByTestId('sfc-final25d-zoom-in')).toBeNull()
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    fireEvent.wheel(canvas, { deltaY: -600 })
    fireEvent.wheel(canvas, { deltaY: -600 })
    await waitFor(() => expect(screen.getByTestId('sfc-final25d-map-area')).toHaveAttribute('data-label-density', 'detail'))
    expect(screen.queryByTestId('sfc-final25d-fit')).toBeNull()
    for (let i = 0; i < 8; i += 1) fireEvent.wheel(canvas, { deltaY: 600 })
    await waitFor(() => expect(screen.getByTestId('sfc-final25d-map-area')).toHaveAttribute('data-label-density', 'overview'))
  })

  it('selects confirmed B080 by tapping its roof and deselects on empty tap', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    expect(screen.queryByTestId('sfc-final25d-fit')).toBeNull()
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

  it('centers the tapped building with a zero bottom inset on a desktop viewport', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    const cam = fitCamera(realData.meta.canvas.w, realData.meta.canvas.h, VIEWPORT)

    tapMapPoint(canvas, cam, findRoofInteriorPoint('B080', overviewLabelBoxes()))

    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('看護医療学部棟')
    expect(panel).toBeInTheDocument()
    expect(controllerFocusCalls.at(-1)).toEqual({ bid: 'B080', options: { bottomInset: 0 } })
  })

  it('centers the tapped building with the fresh mobile bottom-sheet inset after resize', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const area = screen.getByTestId('sfc-final25d-map-area')
    const canvas = screen.getByTestId('sfc-final25d-canvas')

    // マウント後にモバイル縦へリサイズしても、コントローラ生成時の古い値ではなく現在のビューポートで判定する。
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 })
    fireEvent(window, new Event('resize'))
    Object.defineProperty(area, 'clientHeight', { configurable: true, value: 782 })

    const cam = fitCamera(realData.meta.canvas.w, realData.meta.canvas.h, VIEWPORT)
    tapMapPoint(canvas, cam, findRoofInteriorPoint('B080', overviewLabelBoxes()))

    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('看護医療学部棟')
    expect(panel.style.maxHeight).toBe('44%')
    expect(controllerFocusCalls.at(-1)).toEqual({ bid: 'B080', options: { bottomInset: 344 } })
  })

  it('uses a zero bottom inset for a building tap on a landscape mobile viewport', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const area = screen.getByTestId('sfc-final25d-map-area')
    Object.defineProperty(area, 'clientHeight', { configurable: true, value: 358 })
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    const cam = fitCamera(realData.meta.canvas.w, realData.meta.canvas.h, VIEWPORT)

    tapMapPoint(canvas, cam, findRoofInteriorPoint('B080', overviewLabelBoxes()))

    await screen.findByTestId('sfc-final25d-panel')
    expect(controllerFocusCalls.at(-1)).toEqual({ bid: 'B080', options: { bottomInset: 0 } })
  })

  it('does not focus a building when tapping blank map space', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    const cam = fitCamera(realData.meta.canvas.w, realData.meta.canvas.h, VIEWPORT)

    tapMapPoint(canvas, cam, { x: 30, y: 30 })

    await waitFor(() => expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull())
    expect(controllerFocusCalls).toHaveLength(0)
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('omega-east.webp'))
    expect(img).toHaveAttribute('loading', 'lazy')
    expect(img).toHaveAttribute('decoding', 'async')
    expect(img.getAttribute('alt')).toContain('Ω館')
    expect(img.style.width).toBe('100%')
    expect(img.style.height).toBe('auto')
    expect(img.style.maxHeight).toBe('300px')
    expect(img.style.objectFit).toBe('contain')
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
    expect(hallImg).toHaveAttribute('src', sfcPhotoAssetUrl('omega-hall.webp'))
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
    expect(entranceImg).toHaveAttribute('src', sfcPhotoAssetUrl('omega-entrance-sign.webp'))
    fireEvent.load(entranceImg)
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('Ω・オメガ表示')
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).toHaveTextContent('4/5')
    expect(photo).not.toHaveTextContent('Jeremy Hall')
    expect(photo).not.toHaveTextContent('CC BY 2.0')
    expect(within(photo).queryByTestId('sfc-final25d-panel-photo-meta')).toBeNull()
    fireEvent.click(thumbs[4])
    const nightImg = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(nightImg).toHaveAttribute('src', sfcPhotoAssetUrl('omega-night.webp'))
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

  it('switches panel photos with horizontal touch swipes and clamps at both ends', async () => {
    await renderAndOpenPanelFromList('B048')
    const photo = await screen.findByTestId('sfc-final25d-panel-photo')
    expect(photo.style.touchAction).toBe('pan-y')
    const caption = () => within(photo).getByTestId('sfc-final25d-panel-photo-caption')
    const imgSrc = () => within(photo).getByTestId('sfc-final25d-panel-photo-img').getAttribute('src')
    expect(caption()).toHaveTextContent('1/5')

    const swipe = (fromX: number, fromY: number, toX: number, toY: number): void => {
      fireEvent.touchStart(photo, { touches: [{ clientX: fromX, clientY: fromY }] })
      fireEvent.touchEnd(photo, { changedTouches: [{ clientX: toX, clientY: toY }] })
    }

    // Right swipe at the first photo does nothing (no wrap).
    swipe(100, 100, 200, 100)
    expect(caption()).toHaveTextContent('1/5')
    expect(imgSrc()).toBe(sfcPhotoAssetUrl('omega-east.webp'))

    // Left swipe advances to the next photo and resets loaded state.
    fireEvent.load(within(photo).getByTestId('sfc-final25d-panel-photo-img'))
    expect(photo).toHaveAttribute('data-photo-state', 'loaded')
    swipe(200, 100, 100, 100)
    expect(photo).toHaveAttribute('data-photo-state', 'loading')
    expect(caption()).toHaveTextContent('2/5')

    // Right swipe goes back to the previous photo.
    swipe(100, 100, 200, 100)
    expect(caption()).toHaveTextContent('1/5')

    // Left swipe at the last photo does nothing (no wrap).
    for (let i = 0; i < 4; i += 1) swipe(200, 100, 100, 100)
    expect(caption()).toHaveTextContent('5/5')
    expect(imgSrc()).toBe(sfcPhotoAssetUrl('omega-night.webp'))
    swipe(200, 100, 100, 100)
    expect(caption()).toHaveTextContent('5/5')
    expect(imgSrc()).toBe(sfcPhotoAssetUrl('omega-night.webp'))
  })

  it('ignores vertical and short swipes on the panel photo', async () => {
    await renderAndOpenPanelFromList('B048')
    const photo = await screen.findByTestId('sfc-final25d-panel-photo')
    const caption = () => within(photo).getByTestId('sfc-final25d-panel-photo-caption')
    const swipe = (fromX: number, fromY: number, toX: number, toY: number): void => {
      fireEvent.touchStart(photo, { touches: [{ clientX: fromX, clientY: fromY }] })
      fireEvent.touchEnd(photo, { changedTouches: [{ clientX: toX, clientY: toY }] })
    }
    expect(caption()).toHaveTextContent('1/5')

    // Vertical swipe is ignored.
    swipe(200, 200, 200, 100)
    expect(caption()).toHaveTextContent('1/5')
    // Diagonal swipe where vertical movement dominates is ignored.
    swipe(200, 200, 145, 100)
    expect(caption()).toHaveTextContent('1/5')
    // Horizontal swipe shorter than 40px is ignored.
    swipe(200, 100, 161, 100)
    expect(caption()).toHaveTextContent('1/5')
  })

  it('does nothing on swipe when the panel photo gallery has only one photo', async () => {
    await renderAndOpenPanelFromList('B016')
    const photo = await screen.findByTestId('sfc-final25d-panel-photo')
    const img = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    const beforeSrc = img.getAttribute('src')
    fireEvent.touchStart(photo, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(photo, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-img').getAttribute('src')).toBe(beforeSrc)
    expect(within(photo).getByTestId('sfc-final25d-panel-photo-caption')).not.toHaveTextContent('1/1')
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('omicron.webp'))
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('mu-media-center.webp'))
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('alpha-main-stairs.webp'))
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('official-B066-1.webp'))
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
    expect(secondImg).toHaveAttribute('src', sfcPhotoAssetUrl('official-B066-2.webp'))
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('official-B016-1.webp'))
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
    const expected016 = expectedOverview(getBuildingMasterEntry('B016')!)
    expect(overviewText).toBe(`概要: ${expected016}`)
    expect(overviewText).toContain('学生食堂「生協食堂」')
    expect(overviewText.length).toBeGreaterThan('概要: '.length + 72)
    expect(overviewText.endsWith('。')).toBe(true)
    expect(overviewText.endsWith('…')).toBe(false)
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
      expect(img).toHaveAttribute('src', sfcPhotoAssetUrl(photos[0].path))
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
          expect(switched).toHaveAttribute('src', sfcPhotoAssetUrl(photos[index].path))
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('junior-high-entrance.webp'))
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
      sfcPhotoAssetUrl('junior-high-entrance.webp'),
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

  it('2026-12-25: shows B073 group local photo (ν棟施設群) without any reference block', async () => {
    await renderAndOpenPanelFromList('B073')
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('森アトリエ（ν棟E棟）')

    const realBlock = within(panel).getByTestId('sfc-final25d-panel-photo')
    expect(realBlock).toHaveAttribute('data-photo-mode', 'group_local_image')
    expect(realBlock).toHaveAttribute('data-image-type', 'group_photo')
    expect(realBlock).toHaveAttribute('data-photo-state', 'loading')
    expect(within(realBlock).getByTestId('sfc-final25d-panel-photo-group-caption')).toHaveTextContent(
      '施設群写真（個別建物の写真ではありません）',
    )
    const realImg = within(realBlock).getByTestId('sfc-final25d-panel-photo-img')
    expect(realImg).toHaveAttribute('src', sfcPhotoAssetUrl('official-nu-group.webp'))
    fireEvent.load(realImg)
    expect(realBlock).toHaveAttribute('data-photo-state', 'loaded')
    expect(within(realBlock).queryByTestId('sfc-final25d-panel-photo-link')).toBeNull()
    expect(within(realBlock).queryByRole('link')).toBeNull()
    expect(screen.queryByTestId(LEGACY_TEST_ID)).toBeNull()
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
    expect(realImg).toHaveAttribute('src', sfcPhotoAssetUrl('junior-high-entrance.webp'))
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('delta-west-steps.webp'))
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
    expect(img).toHaveAttribute('src', sfcPhotoAssetUrl('student-lounge-terrace.webp'))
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
    await screen.findByTestId('sfc-final25d-compass')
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
    await screen.findByTestId('sfc-final25d-compass')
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
    await screen.findByTestId('sfc-final25d-compass')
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

    expect(screen.queryByTestId('sfc-final25d-fit')).toBeNull()
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    for (let i = 0; i < 8; i += 1) fireEvent.wheel(canvas, { deltaY: 600 })
    await waitFor(() => expect(area).toHaveAttribute('data-label-density', 'overview'))
    const cam = fitCamera(realData.meta.canvas.w, realData.meta.canvas.h, VIEWPORT)
    tapMapPoint(canvas, cam, { x: 30, y: 30 })
    await waitFor(() => expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull())
  })

  it('selecting a confirmed building from the list closes the list and opens its own panel', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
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
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 })
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const area = screen.getByTestId('sfc-final25d-map-area')
    Object.defineProperty(area, 'clientHeight', { configurable: true, value: 782 })

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    fireEvent.click(screen.getByTestId('sfc-final25d-building-item-B048'))

    expect(screen.queryByTestId('sfc-final25d-building-list')).toBeNull()
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Ω館')
    // 縦向きモバイル: 従来のボトムシート
    expect(panel.style.left).toBe('0px')
    expect(panel.style.maxHeight).toBe('44%')
    await waitFor(() => expect(area).toHaveAttribute('data-label-density', 'detail'))
    expect(controllerFocusCalls.at(-1)).toEqual({ bid: 'B048', options: { bottomInset: 344 } })
  })

  it('uses a right-side panel and zero bottom inset on a landscape mobile viewport', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    await renderAndOpenPanelFromList('B048')
    const panel = screen.getByTestId('sfc-final25d-panel')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('Ω館')
    // 横向きモバイル: ボトムシートではなく右側パネル
    expect(panel.style.left).toBe('')
    expect(panel.style.maxHeight).toBe('')
    expect(panel.style.width).toBe('min(320px, 44%)')
    expect(panel.style.right).toContain('max(10px, env(safe-area-inset-right))')
    expect(panel.style.top).toContain('max(10px, env(safe-area-inset-top))')
    expect(panel.style.bottom).toContain('max(10px, env(safe-area-inset-bottom))')
    expect(controllerFocusCalls.at(-1)).toEqual({ bid: 'B048', options: { bottomInset: 0 } })
  })

  it('slides the landscape mobile panel in with a transform transition to translateX(0)', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    await renderAndOpenPanelFromList('B048')
    const panel = screen.getByTestId('sfc-final25d-panel')
    expect(panel.style.transition).toContain('transform 260ms ease-out')
    await waitFor(() => expect(panel.style.transform).toContain('translateX(0'))
    expect(panel.style.transform).not.toContain('calc(100% + 24px)')
  })

  it('renders the reopened landscape panel off-canvas first, with no translateX(0) flash', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    await renderAndOpenPanelFromList('B048')
    await waitFor(() =>
      expect(screen.getByTestId('sfc-final25d-panel').style.transform).toContain('translateX(0'),
    )
    // 完全に閉じる（退場260ms後）
    fireEvent.click(screen.getByTestId('sfc-final25d-panel-close'))
    await waitFor(() => expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull())
    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    const item = await screen.findByTestId('sfc-final25d-building-item-B048')
    // 初回コミット（passive effect のリセット前）も含め、transform への書き込み順を記録する。
    const recorded: string[] = []
    const proto = window.CSSStyleDeclaration.prototype
    const transformDesc = Object.getOwnPropertyDescriptor(proto, 'transform')!
    Object.defineProperty(proto, 'transform', {
      configurable: true,
      enumerable: true,
      get: transformDesc.get,
      set(value: string) {
        if (typeof value === 'string' && value.includes('translateX')) recorded.push(value)
        transformDesc.set?.call(this, value)
      },
    })
    try {
      fireEvent.click(item)
      const panel = screen.getByTestId('sfc-final25d-panel')
      expect(panel.style.transform).toBeTruthy()
      // 最初に書かれた transform が画面外でなければ、入場前に表示位置で描画される（フラッシュ）。
      expect(recorded[0]).toContain('calc(100% + 24px)')
      await waitFor(() => expect(panel.style.transform).toContain('translateX(0'))
      expect(recorded.at(-1)).toContain('translateX(0')
    } finally {
      Object.defineProperty(proto, 'transform', transformDesc)
    }
  })

  it('slides the landscape panel out on close and removes it only after 260ms', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    await renderAndOpenPanelFromList('B048')
    const panel = screen.getByTestId('sfc-final25d-panel')
    await waitFor(() => expect(panel.style.transform).toContain('translateX(0'))
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByTestId('sfc-final25d-panel-close'))
      expect(screen.queryByTestId('sfc-final25d-panel')).not.toBeNull()
      expect(panel.style.transform).toContain('calc(100% + 24px)')
      act(() => {
        vi.advanceTimersByTime(259)
      })
      expect(screen.queryByTestId('sfc-final25d-panel')).not.toBeNull()
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a newly selected building when selected during landscape panel exit', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    await renderAndOpenPanelFromList('B048')
    const panel = screen.getByTestId('sfc-final25d-panel')
    await waitFor(() => expect(panel.style.transform).toContain('translateX(0'))
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByTestId('sfc-final25d-panel-close'))
      expect(panel.style.transform).toContain('calc(100% + 24px)')
      fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
      fireEvent.click(screen.getByTestId('sfc-final25d-building-item-B036'))
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect(screen.getByTestId('sfc-final25d-panel')).toBeInTheDocument()
      expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('ο館')
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not transform the portrait mobile bottom sheet panel', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 })
    await renderAndOpenPanelFromList('B048')
    const panel = screen.getByTestId('sfc-final25d-panel')
    expect(panel.style.transform).toBe('')
    expect(panel.style.transition).toBe('')
    fireEvent.click(screen.getByTestId('sfc-final25d-panel-close'))
    expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull()
  })

  it('closes the landscape panel immediately under prefers-reduced-motion', async () => {
    const fakeMq = (matches: boolean) =>
      ({
        matches,
        media: '',
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) => fakeMq(query.includes('prefers-reduced-motion')),
    )
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 844 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 390 })
    await renderAndOpenPanelFromList('B048')
    const panel = screen.getByTestId('sfc-final25d-panel')
    expect(panel.style.transform).toBe('')
    vi.useFakeTimers()
    try {
      fireEvent.click(screen.getByTestId('sfc-final25d-panel-close'))
      expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('provides a full-text information panel for all 80 buildings with unique titles and no verbose fields, without B### text', () => {
    const allowed = ['概要', '名称候補', '種別', '用途', '所属', '設備']
    expect(realData.buildings).toHaveLength(80)
    const titles = new Set<string>()
    let longOverviewCount = 0
    let longEquipmentCount = 0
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
      const fullOverview = expectedOverview(entry!)
      expect(info.fields[0].value).toBe(fullOverview)
      expect(info.fields[0].value.endsWith('…')).toBe(false)
      if (info.fields[0].value.length > 72) longOverviewCount += 1
      const labels = info.fields.map((f) => f.label)
      expect(new Set(labels).size).toBe(labels.length)
      for (const field of info.fields) {
        expect(Object.keys(field).sort()).toEqual(['label', 'value'])
        expect(allowed).toContain(field.label)
        expect(field.value).not.toMatch(/B\d{3}/)
        expect(field.value).not.toContain('名称確認中')
        expect(field.value).not.toContain('出典')
        expect(field.value.endsWith('…')).toBe(false)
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
        expect(eq?.value ?? null).toBe(expectedEquipment(entry!))
        if (eq) {
          expect(eq.value.endsWith('…')).toBe(false)
          if (eq.value.length > 48) longEquipmentCount += 1
        }
        const group = info.fields.find((f) => f.label === '所属')
        expect(group?.value ?? null).toBe(expectedGroupName(entry!))
        if (group) expect(group.value.endsWith('…')).toBe(false)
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
        expect(info.photoUrl).toBe(sfcPhotoAssetUrl(entry!.photo.url!))
        expect(info.photoUrl).toContain(
          (entry!.photo.url!.split('/').pop() ?? '').replace(/\.webp(?:\?.*)?$/, ''),
        )
        expect(info.photoUrl?.startsWith('/images/')).toBe(false)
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
    expect(longOverviewCount).toBeGreaterThan(0)
    expect(longEquipmentCount).toBeGreaterThan(0)
  })

  it('regression: renders full >72-char master overviews including Φ棟 (B017) and B071 without ellipsis', async () => {
    for (const bid of ['B017', 'B071', 'B016']) {
      const entry = getBuildingMasterEntry(bid)!
      const fullOverview = expectedOverview(entry)
      expect(fullOverview.length).toBeGreaterThan(72)
      expect(fullOverview.endsWith('…')).toBe(false)
      const view = await renderAndOpenPanelFromList(bid)
      const fields = screen.getByTestId('sfc-final25d-panel-lines')
      const line = fieldLine(fields, '概要')
      expect(line).toBe(`概要: ${fullOverview}`)
      expect(line).toContain(fullOverview)
      expect(line.endsWith('。')).toBe(true)
      expect(line.endsWith('…')).toBe(false)
      expect(fields.textContent ?? '').not.toContain('公式キャンパスマップNo.')
      expect(fields.textContent ?? '').not.toContain('階数:')
      view.unmount()
    }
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
      expect(
        info.photoUrl === null ||
          (!info.photoUrl.startsWith('/images/') && info.photoUrl.includes('.webp')),
      ).toBe(true)
    }
  })

  it('renders map-viewer only: no player passed to the controller, no fit button or player data attributes', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    for (const id of [
      'sfc-final25d-fit',
      'sfc-final25d-player-hud',
      'sfc-final25d-player-mode',
      'sfc-final25d-player-controls',
      'sfc-final25d-player-spawn',
      'sfc-final25d-player-position',
      'sfc-final25d-player-center',
      'sfc-final25d-indoor-map',
      'sfc-dpad',
    ]) {
      expect(screen.queryByTestId(id), id).toBeNull()
    }
    expect(document.body).not.toHaveTextContent('全体表示')
    const area = screen.getByTestId('sfc-final25d-map-area')
    expect(area).not.toHaveAttribute('data-player-mode')
    expect(area).not.toHaveAttribute('data-controls-ready')
    expect(area).toHaveAttribute('data-label-density', 'overview')
    expect(controllerCreateOptions.length).toBeGreaterThan(0)
    for (const opts of controllerCreateOptions) {
      expect(opts).not.toHaveProperty('player')
      expect(opts.onPlayerChange).toBeUndefined()
      expect(opts.onInteractionChange).toBeUndefined()
      expect(opts.onControlsReady).toBeUndefined()
    }
    const canvas = screen.getByTestId('sfc-final25d-canvas')
    expect(canvas.getAttribute('aria-label')).not.toContain('WASD')
    expect(canvas.getAttribute('aria-label')).not.toContain('Enter')
    expect(canvas.getAttribute('aria-label')).not.toContain('プレイヤー')

    const createCount = controllerCreateOptions.length
    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    expect(screen.getByTestId('sfc-final25d-building-list')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sfc-final25d-list-close'))
    expect(controllerCreateOptions.length).toBe(createCount)
  })

  it('renders a single screen under StrictMode without duplicate map, player or fit button', async () => {
    mockMapRects()
    render(
      <StrictMode>
        <SfcFinal25DRpg />
      </StrictMode>,
    )
    await screen.findByTestId('sfc-final25d-compass')
    expect(screen.getAllByTestId('sfc-final25d-screen')).toHaveLength(1)
    expect(screen.queryByTestId('sfc-final25d-player-hud')).toBeNull()
    expect(screen.queryByTestId('sfc-final25d-fit')).toBeNull()
    expect(screen.queryByTestId('sfc-dpad')).toBeNull()
    const area = screen.getByTestId('sfc-final25d-map-area')
    expect(area).not.toHaveAttribute('data-player-mode')
    expect(area).not.toHaveAttribute('data-controls-ready')
    for (const opts of controllerCreateOptions) {
      expect(opts).not.toHaveProperty('player')
    }
  })

  it('does not spawn or move a player, or enter a building, with keyboard input', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const area = screen.getByTestId('sfc-final25d-map-area')
    for (const key of ['ArrowRight', 'Enter', 'e']) {
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        )
      })
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }),
        )
      })
    }
    expect(screen.getByTestId('sfc-final25d-canvas')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-final25d-compass')).toBeInTheDocument()
    expect(screen.queryByTestId('sfc-final25d-indoor-map')).toBeNull()
    expect(area).not.toHaveAttribute('data-player-mode')
    expect(area).not.toHaveAttribute('data-controls-ready')
    for (const opts of controllerCreateOptions) {
      expect(opts).not.toHaveProperty('player')
      expect(opts.onPlayerChange).toBeUndefined()
      expect(opts.onInteractionChange).toBeUndefined()
    }
  })

  it('handles viewport resize events without losing controls or the list', async () => {
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    for (const width of [390, 844, 1440]) {
      act(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })
        window.dispatchEvent(new Event('resize'))
      })
      for (const id of [
        'sfc-final25d-title', 'sfc-final25d-list-toggle',
        'sfc-final25d-canvas',
      ]) {
        expect(screen.getByTestId(id)).toBeInTheDocument()
      }
      expect(screen.queryByTestId('sfc-final25d-fit'), 'fit button must stay absent').toBeNull()
      expect(screen.getByTestId('sfc-final25d-map-area')).not.toHaveAttribute('data-player-mode')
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
      expect(screen.queryByTestId('sfc-final25d-fit')).toBeNull()
      navigateToOldSfcMap()
      navigateToAerialCampus({ x: 1, y: 1 })
      expect(assign).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth })
    }
  })

  it('スマートフォンでは← ホームボタンを表示し、クリックでonBackHomeを呼ぶ', async () => {
    const onBackHome = vi.fn()
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    try {
      render(<SfcFinal25DRpg onBackHome={onBackHome} />)
      await screen.findByTestId('sfc-final25d-title')
      const home = screen.getByTestId('sfc-final25d-home')
      expect(home).toHaveTextContent('← ホーム')
      expect(home).toHaveAttribute('aria-label', 'ホーム画面へ戻る')
      expect(screen.queryByTestId('sfc-final25d-back')).toBeNull()
      const style = window.getComputedStyle(home)
      expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
      fireEvent.click(home)
      expect(onBackHome).toHaveBeenCalledTimes(1)
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth })
    }
  })

  it('スマートフォンでonBackHomeが無ければアプリルートへ遷移する', async () => {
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
      fireEvent.click(screen.getByTestId('sfc-final25d-home'))
      expect(assign).toHaveBeenCalledTimes(1)
      expect(assign).toHaveBeenCalledWith(import.meta.env.BASE_URL)
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth })
    }
  })

  it('デスクトップではホームボタンを表示せず旧マップへの← 戻るを表示する', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 })
    try {
      render(<SfcFinal25DRpg onBackHome={vi.fn()} />)
      await screen.findByTestId('sfc-final25d-title')
      expect(screen.queryByTestId('sfc-final25d-home')).toBeNull()
      expect(screen.getByTestId('sfc-final25d-back')).toBeInTheDocument()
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

  it('wires onSelectShuttle and shows the shared facility panel with shuttle info and real photo', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const createOpts = controllerCreateOptions.at(-1) as
      | { onSelectShuttle?: () => void }
      | undefined
    expect(typeof createOpts?.onSelectShuttle).toBe('function')

    act(() => createOpts!.onSelectShuttle!())
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(screen.getByRole('dialog', { name: '施設情報' })).toBe(panel)
    expect(panel).toHaveAttribute('data-selection-kind', 'shuttle')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('鴨池急行 SoKanKan')
    expect(panel).toHaveTextContent('構内シャトルバス')

    const fields = screen.getByTestId('sfc-final25d-panel-lines')
    expect(panelFieldLabels(fields)).toEqual(['概要', '運行経路', '停留所'])
    expect(fieldLine(fields, '概要')).toBe(
      '概要: キャンパス内の外周を循環する公式シャトルバスです。',
    )
    expect(fieldLine(fields, '運行経路')).toBe(
      '運行経路: 看護医療学部 → SFC-IV → 本館 → デルタ館 → 看護医療学部',
    )
    expect(fieldLine(fields, '停留所')).toBe(
      '停留所: 看護医療学部 / SFC-IV / 本館 / デルタ館',
    )

    const photo = within(panel).getByTestId('sfc-final25d-panel-photo')
    expect(photo).toHaveAttribute('data-photo-mode', 'local_image')
    expect(photo).toHaveAttribute('data-image-type', 'shuttle_bus_photo')
    const photoImg = within(photo).getByTestId('sfc-final25d-panel-photo-img')
    expect(photoImg.getAttribute('src')).toContain('shuttle-bus-sokankan.webp')
    expect(photoImg).toHaveAttribute(
      'alt',
      '慶應義塾大学SFCの鴨池急行SoKanKan（急行バス）の実写真',
    )
    const attribution = within(photo).getByTestId('sfc-final25d-panel-photo-attribution')
    expect(attribution).toHaveTextContent('ユーザー提供写真')
    expect(attribution).toHaveTextContent('権利状態未確認')

    const close = screen.getByTestId('sfc-final25d-panel-close')
    expect(close.style.minHeight).toBe('44px')
    expect(close.style.minWidth).toBe('44px')
    fireEvent.click(close)
    expect(screen.queryByTestId('sfc-final25d-panel')).toBeNull()
  })

  it('switches from the bus panel to a building panel when picking a building from the list', async () => {
    mockMapRects()
    render(<SfcFinal25DRpg />)
    await screen.findByTestId('sfc-final25d-compass')
    const createOpts = controllerCreateOptions.at(-1) as { onSelectShuttle?: () => void }
    act(() => createOpts.onSelectShuttle!())
    const busPanel = await screen.findByTestId('sfc-final25d-panel')
    expect(busPanel).toHaveAttribute('data-selection-kind', 'shuttle')

    fireEvent.click(screen.getByTestId('sfc-final25d-list-toggle'))
    fireEvent.click(await screen.findByTestId('sfc-final25d-building-item-B080'))
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(panel).toHaveAttribute('data-selection-kind', 'building')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('看護医療学部棟')
    expect(panel).not.toHaveTextContent('鴨池急行 SoKanKan')
  })

  it('switches from a building panel to the bus panel when onSelectShuttle is called', async () => {
    await renderAndOpenPanelFromList('B080')
    const buildingPanel = await screen.findByTestId('sfc-final25d-panel')
    expect(buildingPanel).toHaveAttribute('data-selection-kind', 'building')

    const createOpts = controllerCreateOptions.at(-1) as { onSelectShuttle?: () => void }
    act(() => createOpts.onSelectShuttle!())
    const panel = await screen.findByTestId('sfc-final25d-panel')
    expect(panel).toHaveAttribute('data-selection-kind', 'shuttle')
    expect(screen.getByTestId('sfc-final25d-panel-title')).toHaveTextContent('鴨池急行 SoKanKan')
    expect(panel).not.toHaveTextContent('看護医療学部棟')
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
