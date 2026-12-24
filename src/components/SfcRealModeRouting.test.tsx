import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import SfcCampusRpg from './SfcCampusRpg'

vi.mock('./SfcRealCampusMap', () => ({
  default: ({ initialMode }: { initialMode?: string }) => (
    <div data-testid="sfc-real-map-stub">{initialMode ?? 'aerial'}</div>
  ),
}))
vi.mock('./SfcFinal25DRpg', () => ({
  default: () => <div data-testid="sfc-final25d-stub" />,
}))
vi.mock('./SfcGsiRpg', () => ({
  default: () => <div data-testid="sfc-gsi-stub" />,
}))
vi.mock('./SfcPdfWorldRpg', () => ({
  default: () => <div data-testid="sfc-pdf-stub" />,
}))

const base = {
  level: 3,
  title: 'テスト',
  expInLevel: 250,
  todayPages: 12,
  totalPages: 3456,
  slots: [],
  slotsDone: false,
  bulletin: '',
  onOpenToday: vi.fn(),
  onOpenBook: vi.fn(),
}

describe('Phase 25 SFC campus routing', () => {
  afterEach(() => {
    window.history.pushState({}, '', '/')
    window.sessionStorage.clear()
  })

  it('routes ?sfcmap=aerial to the Phase 25 real campus map in aerial mode', async () => {
    window.history.pushState({}, '', '/?sfcmap=aerial&bridge=1')
    render(<SfcCampusRpg {...base} />)
    const stub = await screen.findByTestId('sfc-real-map-stub')
    expect(stub).toHaveTextContent('aerial')
    expect(screen.queryByTestId('sfc-final25d-stub')).toBeNull()
  })

  it('routes ?sfcmap=firstperson to the Phase 25 map in first-person mode', async () => {
    window.history.pushState({}, '', '/?sfcmap=firstperson')
    render(<SfcCampusRpg {...base} />)
    const stub = await screen.findByTestId('sfc-real-map-stub')
    expect(stub).toHaveTextContent('firstperson')
  })

  it('keeps the existing 2.5D default and GSI routes unchanged', async () => {
    window.history.pushState({}, '', '/')
    const { unmount } = render(<SfcCampusRpg {...base} />)
    expect(await screen.findByTestId('sfc-final25d-stub')).toBeInTheDocument()
    unmount()
    window.history.pushState({}, '', '/?sfcmap=tiled')
    render(<SfcCampusRpg {...base} />)
    expect(await screen.findByTestId('sfc-gsi-stub')).toBeInTheDocument()
  })
})
