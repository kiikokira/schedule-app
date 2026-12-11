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

afterEach(() => {
  window.history.pushState({}, '', '/')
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

describe('SfcCampusRpg tiled switch', () => {
  it('?sfcmap=tiled のときGSI画面を表示する', async () => {
    window.history.pushState({}, '', '/?sfcmap=tiled')
    render(<SfcCampusRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-gsi-rpg')).toBeInTheDocument())
  })

  it('パラメータなしではlegacy画面のまま', () => {
    render(<SfcCampusRpg {...base} />)
    expect(screen.getByTestId('sfc-campus-rpg')).toBeInTheDocument()
    expect(screen.queryByTestId('sfc-gsi-rpg')).toBeNull()
  })
})
