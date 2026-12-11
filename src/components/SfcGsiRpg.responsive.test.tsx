import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import SfcGsiRpg from './SfcGsiRpg'

vi.mock('./SfcCampusCanvas', () => ({
  default: () => <div data-testid="sfc-campus-canvas" />,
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
            { id: 4, name: 'labels', type: 'objectgroup', objects: [] },
          ],
        }),
      ),
  }
})

const base = {
  level: 3, title: '街の守り手', expInLevel: 250, todayPages: 12, totalPages: 3456,
  slots: [], slotsDone: false, bulletin: '',
  onOpenToday: vi.fn(), onOpenBook: vi.fn(),
}

afterEach(() => {
  window.history.pushState({}, '', '/')
})

describe('SfcGsiRpg responsive layout', () => {
  it('D-padとEボタンが左右に分離し、44px以上のタッチ目標を持つ', async () => {
    render(<SfcGsiRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument())
    const dpad = screen.getByTestId('sfc-dpad')
    expect(dpad).toHaveStyle({ position: 'absolute', left: '12px' })
    const action = screen.getByTestId('sfc-gsi-action-button')
    expect(action).toHaveStyle({ position: 'absolute', right: '12px', minWidth: '56px', minHeight: '56px' })
  })

  it('マップカードがタッチ操作用に固定されている', async () => {
    render(<SfcGsiRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument())
    const card = screen.getByTestId('sfc-gsi-map-card') as HTMLElement
    expect(card.style.touchAction).toBe('none')
    expect(card.style.overflow).toBe('hidden')
    expect(card.style.overscrollBehavior).toBe('contain')
  })

  it('HUDが上部・出典が下部に表示される', async () => {
    render(<SfcGsiRpg {...base} />)
    await waitFor(() => expect(screen.getByTestId('sfc-gsi-area')).toBeInTheDocument())
    expect(screen.getByTestId('sfc-gsi-credit')).toHaveTextContent('ベクトルタイル提供実験')
  })
})
