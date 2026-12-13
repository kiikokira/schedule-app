import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import SfcPdfWorldRpg from './SfcPdfWorldRpg'
import { buildPdfWorldScene, loadPdfWorldScene } from '../lib/sfcPdfWorldScene'

// 成功パスと失敗パスをテストごとに切り替えるため、ファイル先頭でモック化し、
// 各テストで mockResolvedValue / mockRejectedValue を指定する。
// （it() 内の vi.mock はファイル全体に巻き上げられるため使わない。）
vi.mock('../lib/sfcPdfWorldScene', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/sfcPdfWorldScene')>()
  return { ...actual, loadPdfWorldScene: vi.fn() }
})

// キャンバス実体は他スイートと同様にスタブ化する（シーンデータは本物を使う）。
vi.mock('./SfcCampusCanvas', () => ({
  default: () => <div data-testid="sfc-pdf-canvas" />,
}))

const base = {
  level: 1,
  title: '一年',
  expInLevel: 0,
  todayPages: 0,
  totalPages: 0,
  slots: [],
  onOpenToday: () => {},
  onOpenBook: () => {},
}

describe('pdf world rpg', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.mocked(loadPdfWorldScene).mockReset()
  })

  it('shows loading then the world HUD controls', async () => {
    vi.mocked(loadPdfWorldScene).mockResolvedValue(buildPdfWorldScene())
    render(<SfcPdfWorldRpg {...base} />)
    // 初回ペイントでは読み込み中表示（promise解決前の同期的断定。GSI側と同方式）。
    expect(screen.getByTestId('sfc-pdf-loading')).toBeInTheDocument()
    // 読み込み完了後はキャンバスとHUD一式が出る（成功パス）。
    expect(await screen.findByTestId('sfc-pdf-canvas')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-pdf-rpg')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-pdf-area')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-pdf-level')).toHaveTextContent('一年')
    expect(screen.getByTestId('sfc-pdf-map-button')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-pdf-quest-button')).toBeInTheDocument()
  })
  it('shows error with retry and a back-to-GSI button when loading fails', async () => {
    vi.mocked(loadPdfWorldScene).mockRejectedValue(new Error('offline'))
    render(<SfcPdfWorldRpg {...base} />)
    expect(screen.getByTestId('sfc-pdf-loading')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-pdf-error')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-pdf-retry')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-pdf-back-gsi')).toBeInTheDocument()
  })
})
