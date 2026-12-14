import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import SfcGsiRpg from './SfcGsiRpg'
import SfcCampusRpg from './SfcCampusRpg'

// キャンバスの代わりに最小スタブを出す（既存テストと同方式）。
vi.mock('./SfcCampusCanvas', () => ({
  default: ({
    onNearbyChange,
    onAction,
  }: {
    onNearbyChange: (item: { id: string; title: string } | null) => void
    onAction: () => void
  }) => (
    <div data-testid="sfc-campus-canvas">
      <button data-testid="mock-pick-info" onClick={() => onNearbyChange({ id: 'gsi-1', title: '鴨池' })} />
      <button data-testid="mock-action" onClick={onAction} />
    </div>
  ),
}))

vi.mock('../lib/sfcGsiScene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/sfcGsiScene')>()
  return {
    ...actual,
    loadGsiScene: () =>
      Promise.resolve(
        actual.buildGsiScene({
        type: 'map',
        orientation: 'orthogonal',
        width: 4,
        height: 3,
        tilewidth: 8,
        tileheight: 8,
        layers: [
          { id: 1, name: 'ground', type: 'tilelayer', width: 4, height: 3, data: new Array(12).fill(1) },
          { id: 2, name: 'collision', type: 'objectgroup', objects: [] },
          { id: 3, name: 'spawn_quest', type: 'objectgroup', objects: [] },
          {
            id: 4, name: 'labels', type: 'objectgroup',
            objects: [{ id: 1, name: '鴨池', x: 8, y: 8, point: true }],
          },
        ],
      }),
    ),
  }
})

const base = {
  level: 3, title: '街の守り手', expInLevel: 250, todayPages: 12, totalPages: 3456,
  slots: [], slotsDone: false, bulletin: '入試まで100日',
  onOpenToday: vi.fn(), onOpenBook: vi.fn(),
}

const originalWindowLocation = window.location

afterEach(() => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: originalWindowLocation,
  })
  window.history.pushState({}, '', '/')
  vi.restoreAllMocks()
})

describe('SfcGsiRpg', () => {
  it('地図読込後にHUD・出典・キャンバスを表示する', async () => {
    render(<SfcGsiRpg {...base} />)
    expect(screen.getByTestId('sfc-gsi-loading')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument())
    expect(screen.getByTestId('sfc-gsi-level')).toHaveTextContent('Lv.3')
    expect(screen.getByTestId('sfc-gsi-credit')).toHaveTextContent('ベクトルタイル提供実験')
    expect(screen.getByTestId('sfc-gsi-credit').textContent).not.toMatch(/承認/)
  })

  it('クエストパネルを開ける', async () => {
    render(<SfcGsiRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('sfc-gsi-quest-button'))
    expect(screen.getByTestId('sfc-gsi-quest-panel')).toBeInTheDocument()
  })

  it('D-padを表示する', async () => {
    render(<SfcGsiRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument())
    expect(screen.getByTestId('sfc-dpad')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-dpad-up')).toBeInTheDocument()
  })

  it('調査で訪問済みになり保存される', async () => {
    window.localStorage.clear()
    render(<SfcGsiRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId('mock-pick-info'))
    fireEvent.click(screen.getByTestId('mock-action'))
    expect(screen.getByTestId('sfc-gsi-info-panel')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-gsi-visited')).toBeInTheDocument()
    const saved = window.localStorage.getItem('sfc-gsi-save-v1')
    expect(saved).toContain('gsi-1')
  })
})

describe('SfcGsiRpg map switch', () => {
  const cases = [
    { testid: 'sfc-gsi-switch-pdf', param: 'pdf', label: '案内ワールド' },
    { testid: 'sfc-gsi-switch-gsi', param: 'tiled', label: 'GSI' },
    { testid: 'sfc-gsi-switch-legacy', param: 'legacy', label: '以前の地図' },
  ] as const

  it('マップ切替グループの3ボタンを44px以上の目標で表示する', async () => {
    render(<SfcGsiRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument())
    const group = screen.getByRole('group', { name: 'マップ切替' })
    expect(group).toBeInTheDocument()
    for (const c of cases) {
      const button = screen.getByTestId(c.testid)
      expect(group).toContainElement(button)
      expect(button).toHaveTextContent(c.label)
      const style = window.getComputedStyle(button)
      expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
    }
  })

  it.each(cases)('$label ボタンで ?sfcmap=$param へ遷移する', async ({ testid, param }) => {
    window.history.pushState({}, '', '/')
    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { href: window.location.href, assign },
    })
    render(<SfcGsiRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument())
    fireEvent.click(screen.getByTestId(testid))
    expect(assign).toHaveBeenCalledTimes(1)
    const target = String(assign.mock.calls[0]?.[0] ?? '')
    expect(new URL(target).searchParams.get('sfcmap')).toBe(param)
  })
})

describe('SfcCampusRpg routing default', () => {
  it('?sfcmap=tiled のときGSI画面を表示する（後方互換）', async () => {
    window.history.pushState({}, '', '/?sfcmap=tiled')
    render(<SfcCampusRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-gsi-rpg')).toBeInTheDocument())
  })

  it('パラメータなしではGSI画面を表示する（既定GSI）', async () => {
    window.history.pushState({}, '', '/')
    render(<SfcCampusRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-gsi-rpg')).toBeInTheDocument())
    expect(screen.queryByTestId('sfc-campus-rpg')).toBeNull()
  })

  it('?sfcmap=legacy のときlegacy画面を表示する', () => {
    window.history.pushState({}, '', '/?sfcmap=legacy')
    render(<SfcCampusRpg {...base} />)
    expect(screen.getByTestId('sfc-campus-rpg')).toBeInTheDocument()
    expect(screen.queryByTestId('sfc-gsi-rpg')).toBeNull()
  })
})
