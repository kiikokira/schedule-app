import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import SfcCampusRpg from './SfcCampusRpg'

// jsdom は touch-action を computed style に反映しないため、テスト内だけで
// inline style の touchAction を getComputedStyle に橋渡しする。
{
  const original = window.getComputedStyle
  window.getComputedStyle = function (element: Element, pseudoElt?: string | null): CSSStyleDeclaration {
    const declaration = original.call(window, element, pseudoElt)
    const touchAction = element instanceof HTMLElement ? element.style.touchAction : ''
    if (touchAction && !Object.prototype.hasOwnProperty.call(declaration, 'touchAction')) {
      Object.defineProperty(declaration, 'touchAction', { value: touchAction, configurable: true })
    }
    return declaration
  }
}

type MockInteractable = { id: string; kind: string; panel?: string; title: string }
type MockScene = { id: string; interactables: MockInteractable[] }

// キャンバスの代わりに、任意のインタラクタブルを nearby に流し込めるボタンを出す。
vi.mock('./SfcCampusCanvas', () => ({
  default: ({
    scene,
    onNearbyChange,
    onAction,
  }: {
    scene: MockScene
    onNearbyChange: (item: MockInteractable | null) => void
    onAction: () => void
  }) => {
    const pick = (match: (i: MockInteractable) => boolean) => () =>
      onNearbyChange(scene.interactables.find(match) ?? null)
    return (
      <div data-testid="sfc-campus-canvas" data-scene={scene.id}>
        <button data-testid="mock-pick-portal" onClick={pick((i) => i.kind === 'portal')} />
        <button data-testid="mock-pick-elevator" onClick={pick((i) => i.panel === 'elevator')} />
        <button data-testid="mock-pick-today" onClick={pick((i) => i.panel === 'today')} />
        <button data-testid="mock-pick-info" onClick={pick((i) => i.kind === 'panel')} />
        <button data-testid="mock-action" onClick={onAction} />
      </div>
    )
  },
}))

// 既定の最終2.5D画面はルーティング検証用に軽量スタブへ差し替える。
vi.mock('./SfcFinal25DRpg', () => ({
  default: ({ onBackHome }: { onBackHome?: () => void }) => (
    <div data-testid="sfc-final25d-screen">
      <button type="button" data-testid="sfc-final25d-home-mock" onClick={() => onBackHome?.()} />
    </div>
  ),
}))

const base = {
  level: 3, title: '街の守り手', expInLevel: 250, todayPages: 12, totalPages: 3456,
  slots: [], slotsDone: false, bulletin: '入試まで100日',
  onOpenToday: vi.fn(), onOpenBook: vi.fn(),
}

function enterLibrary(): void {
  fireEvent.click(screen.getByTestId('mock-pick-portal'))
  fireEvent.click(screen.getByTestId('mock-action'))
}

describe('SfcCampusRpg', () => {
  // 既定は最終2.5D表示のため、legacy UIの各テストは ?sfcmap=legacy で実行する（フォールバック経路）。
  // legacy位置セーブがテスト間で漏れないようにする（各テストはspawn開始が前提）。
  beforeEach(() => {
    window.history.pushState({}, '', '/?sfcmap=legacy')
    window.localStorage.clear()
  })
  afterEach(() => {
    window.history.pushState({}, '', '/')
  })
  it('shows the HUD and the map', () => {
    render(<SfcCampusRpg {...base} />)
    expect(screen.getByTestId('sfc-hud-level')).toHaveTextContent('Lv.3')
    expect(screen.getByTestId('sfc-hud-exp')).toHaveTextContent('250')
    expect(screen.getByTestId('sfc-hud-pages')).toHaveTextContent('12')
    expect(screen.getByTestId('sfc-campus-canvas')).toBeInTheDocument()
  })
  it('opens the quest panel with at most 4 slots', () => {
    const slots = [1, 2, 3, 4, 5].map((n) => ({ title: `本${n}`, bookId: `b${n}` }))
    render(<SfcCampusRpg {...base} slots={slots} />)
    fireEvent.click(screen.getByTestId('sfc-quest-button'))
    expect(screen.getByTestId('campus-slots').children.length).toBe(4)
  })
  it('shows the empty state and opens today', () => {
    const onOpenToday = vi.fn()
    render(<SfcCampusRpg {...base} onOpenToday={onOpenToday} />)
    fireEvent.click(screen.getByTestId('sfc-quest-button'))
    expect(screen.getByTestId('campus-empty')).toHaveTextContent('図書館')
    fireEvent.click(screen.getByText('今日の計画を開く'))
    expect(onOpenToday).toHaveBeenCalled()
  })
  it('shows the celebration when all slots are done', () => {
    render(<SfcCampusRpg {...base} slotsDone />)
    fireEvent.click(screen.getByTestId('sfc-quest-button'))
    expect(screen.getByTestId('campus-done')).toHaveTextContent('全完了')
  })
  it('opens a book or today from a slot', () => {
    const onOpenBook = vi.fn()
    const onOpenToday = vi.fn()
    render(
      <SfcCampusRpg
        {...base}
        slots={[{ title: '本A', bookId: 'b1' }, { title: '学習', bookId: null }]}
        onOpenBook={onOpenBook}
        onOpenToday={onOpenToday}
      />,
    )
    fireEvent.click(screen.getByTestId('sfc-quest-button'))
    fireEvent.click(screen.getByTestId('campus-slot-0'))
    expect(onOpenBook).toHaveBeenCalledWith('b1')
    fireEvent.click(screen.getByTestId('campus-slot-1'))
    expect(onOpenToday).toHaveBeenCalled()
  })
  it('opens the full map overlay with building names', () => {
    render(<SfcCampusRpg {...base} />)
    fireEvent.click(screen.getByTestId('sfc-map-button'))
    expect(screen.getByTestId('sfc-map-overlay')).toHaveTextContent('Α本館')
    expect(screen.getByTestId('sfc-map-overlay')).toHaveTextContent('鴨池')
  })
  it('does not render the old 3D RPG', () => {
    render(<SfcCampusRpg {...base} />)
    expect(screen.queryByTestId('rpg-3d-canvas')).toBeNull()
    expect(screen.queryByTestId('rpg-hero')).toBeNull()
  })
  it('renders the touch D-pad (reusing SfcDpad, no re-render on press)', () => {
    render(<SfcCampusRpg {...base} />)
    for (const dir of ['up', 'down', 'left', 'right']) {
      expect(screen.getByTestId(`sfc-dpad-${dir}`)).toBeInTheDocument()
    }
    expect(screen.getByText(/マップをなぞって移動/)).toBeInTheDocument()
  })

  it('enters the library through a loading fade', () => {
    vi.useFakeTimers()
    try {
      render(<SfcCampusRpg {...base} />)
      expect(screen.queryByTestId('sfc-fade')).toBeNull()
      enterLibrary()

      expect(screen.getByTestId('sfc-fade')).toHaveTextContent('Μメディアセンター 1F')
      expect(screen.getByTestId('sfc-hud-scene')).toHaveTextContent('Μメディアセンター 1F')
      expect(screen.getByTestId('sfc-campus-canvas')).toHaveAttribute('data-scene', 'campus')

      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(screen.getByTestId('sfc-campus-canvas')).toHaveAttribute('data-scene', 'mu-1f')
      expect(screen.getByTestId('sfc-fade')).toHaveAttribute('data-phase', 'hold')

      act(() => {
        vi.advanceTimersByTime(700)
      })
      expect(screen.queryByTestId('sfc-fade')).toBeNull()
      expect(screen.getByTestId('sfc-hud-scene')).toHaveTextContent('Μメディアセンター 1F')
    } finally {
      vi.useRealTimers()
    }
  })

  it('changes floors from the elevator panel', () => {
    vi.useFakeTimers()
    try {
      render(<SfcCampusRpg {...base} />)
      enterLibrary()
      act(() => {
        vi.advanceTimersByTime(1000)
      })

      fireEvent.click(screen.getByTestId('mock-pick-elevator'))
      fireEvent.click(screen.getByTestId('mock-action'))
      const panel = screen.getByTestId('sfc-elevator-panel')
      expect(panel).toHaveTextContent('エレベーター')
      for (const id of ['mu-b1', 'mu-1f', 'mu-2f', 'mu-3f']) {
        expect(screen.getByTestId(`sfc-ev-${id}`)).toBeInTheDocument()
      }

      fireEvent.click(screen.getByTestId('sfc-ev-mu-3f'))
      expect(screen.getByTestId('sfc-fade')).toHaveTextContent('Μメディアセンター 3F')
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(screen.getByTestId('sfc-campus-canvas')).toHaveAttribute('data-scene', 'mu-3f')
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows a floor map with room names indoors and never says 準備中', () => {
    vi.useFakeTimers()
    try {
      render(<SfcCampusRpg {...base} />)
      enterLibrary()
      act(() => {
        vi.advanceTimersByTime(1000)
      })

      expect(screen.getByTestId('sfc-map-button')).toHaveTextContent('フロアマップ')
      expect(document.body).not.toHaveTextContent('準備中')

      fireEvent.click(screen.getByTestId('sfc-map-button'))
      const overlay = screen.getByTestId('sfc-map-overlay')
      expect(overlay).toHaveTextContent('Μメディアセンター 1F')
      expect(overlay).toHaveTextContent('エントランス')
      expect(overlay).toHaveTextContent('ラウンジ')
      expect(overlay).not.toHaveTextContent('準備中')
    } finally {
      vi.useRealTimers()
    }
  })

  it('opens today from the information desk indoors', () => {
    vi.useFakeTimers()
    const onOpenToday = vi.fn()
    try {
      render(<SfcCampusRpg {...base} onOpenToday={onOpenToday} />)
      enterLibrary()
      act(() => {
        vi.advanceTimersByTime(1000)
      })

      fireEvent.click(screen.getByTestId('mock-pick-today'))
      fireEvent.click(screen.getByTestId('mock-action'))
      expect(screen.getByTestId('sfc-info-panel')).toHaveTextContent('インフォメーション')
      fireEvent.click(screen.getByText('今日の計画を開く'))
      expect(onOpenToday).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('ignores actions while the screen is fading', () => {
    vi.useFakeTimers()
    try {
      render(<SfcCampusRpg {...base} />)
      enterLibrary()
      // 暗転中にもう一度Eを押しても、遷移は重ならない。
      fireEvent.click(screen.getByTestId('mock-action'))
      act(() => {
        vi.advanceTimersByTime(300)
      })
      expect(screen.getByTestId('sfc-campus-canvas')).toHaveAttribute('data-scene', 'mu-1f')
      act(() => {
        vi.advanceTimersByTime(2000)
      })
      expect(screen.queryByTestId('sfc-fade')).toBeNull()
      expect(screen.getByTestId('sfc-campus-canvas')).toHaveAttribute('data-scene', 'mu-1f')
    } finally {
      vi.useRealTimers()
    }
  })

  describe('sfcmap routing', () => {
    it('?sfcmap=pdf のときPDF案内図ワールドを表示する', async () => {
      window.history.pushState({}, '', '/?sfcmap=pdf')
      render(<SfcCampusRpg {...base} />)
      expect(await screen.findByTestId('sfc-pdf-rpg')).toBeInTheDocument()
      expect(screen.queryByTestId('sfc-campus-rpg')).toBeNull()
    })

    it('?sfcmap=legacy のときlegacy画面のまま', () => {
      window.history.pushState({}, '', '/?sfcmap=legacy')
      render(<SfcCampusRpg {...base} />)
      expect(screen.getByTestId('sfc-campus-rpg')).toBeInTheDocument()
      expect(screen.queryByTestId('sfc-pdf-rpg')).toBeNull()
    })

    it('?sfcmap=tiled のときGSI画面（後方互換）', async () => {
      window.history.pushState({}, '', '/?sfcmap=tiled')
      render(<SfcCampusRpg {...base} />)
      expect(await screen.findByTestId('sfc-gsi-rpg')).toBeInTheDocument()
      expect(screen.queryByTestId('sfc-final25d-screen')).toBeNull()
      expect(screen.queryByTestId('sfc-campus-rpg')).toBeNull()
    })

    it('パラメータなしでは既定の最終2.5D画面', async () => {
      window.history.pushState({}, '', '/')
      render(<SfcCampusRpg {...base} />)
      expect(await screen.findByTestId('sfc-final25d-screen')).toBeInTheDocument()
      expect(screen.queryByTestId('sfc-gsi-rpg')).toBeNull()
      expect(screen.queryByTestId('sfc-pdf-rpg')).toBeNull()
      expect(screen.queryByTestId('sfc-campus-rpg')).toBeNull()
    })

    it('?sfcmap=final25d のとき最終2.5D画面', async () => {
      window.history.pushState({}, '', '/?sfcmap=final25d')
      render(<SfcCampusRpg {...base} />)
      expect(await screen.findByTestId('sfc-final25d-screen')).toBeInTheDocument()
      expect(screen.queryByTestId('sfc-gsi-rpg')).toBeNull()
      expect(screen.queryByTestId('sfc-campus-rpg')).toBeNull()
    })

    it('既定表示では onBackHome を最終2.5D画面へ渡す', async () => {
      const onBackHome = vi.fn()
      window.history.pushState({}, '', '/')
      render(<SfcCampusRpg {...base} onBackHome={onBackHome} />)
      expect(await screen.findByTestId('sfc-final25d-screen')).toBeInTheDocument()
      fireEvent.click(screen.getByTestId('sfc-final25d-home-mock'))
      expect(onBackHome).toHaveBeenCalledTimes(1)
    })

    it('スマートフォン表示でも onBackHome を最終2.5D画面へ渡す', async () => {
      const onBackHome = vi.fn()
      const originalWidth = window.innerWidth
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
      window.history.pushState({}, '', '/?sfcmap=tiled')
      try {
        render(<SfcCampusRpg {...base} onBackHome={onBackHome} />)
        expect(await screen.findByTestId('sfc-final25d-screen')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('sfc-final25d-home-mock'))
        expect(onBackHome).toHaveBeenCalledTimes(1)
      } finally {
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalWidth })
        window.history.pushState({}, '', '/')
      }
    })

    it('スマートフォンでは sfcmap 指定に関係なく2.5D画面だけを表示する', async () => {
      const originalWidth = window.innerWidth
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
      try {
        for (const route of ['aerial', 'firstperson', 'tiled', 'pdf', 'legacy']) {
          window.history.pushState({}, '', `/?sfcmap=${route}`)
          const { unmount } = render(<SfcCampusRpg {...base} />)
          expect(await screen.findByTestId('sfc-final25d-screen'), route).toBeInTheDocument()
          expect(screen.queryByTestId('sfc-pdf-rpg'), route).toBeNull()
          expect(screen.queryByTestId('sfc-gsi-rpg'), route).toBeNull()
          expect(screen.queryByTestId('sfc-campus-rpg'), route).toBeNull()
          expect(screen.queryByTestId('sfc-real-lazy-loading'), route).toBeNull()
          unmount()
        }
      } finally {
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalWidth })
        window.history.pushState({}, '', '/')
      }
    })
  })
})
