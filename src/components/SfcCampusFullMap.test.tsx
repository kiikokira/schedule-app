import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SfcCampusFullMap from './SfcCampusFullMap'
import { HOTSPOTS, MAP_H, MAP_W } from '../lib/sfcCampusMap'
import { getScene } from '../lib/sfcScene'
import type { Scene } from '../lib/sfcScene'
import { LIBRARY_FLOORS } from '../lib/sfcLibraryFloors'

function fakeCtx() {
  const fn = vi.fn()
  return {
    clearRect: fn, drawImage: fn, save: fn, restore: fn, fillRect: fn,
    beginPath: fn, arc: fn, fill: fn, stroke: fn, rect: fn, roundRect: fn,
    strokeRect: fn, moveTo: fn, lineTo: fn, closePath: fn, fillText: fn,
    strokeText: fn, scale: fn, translate: fn, setTransform: fn,
    measureText: vi.fn(() => ({ width: 8 })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    fillStyle: '', strokeStyle: '', font: '', textAlign: '', textBaseline: '',
    globalAlpha: 1, lineWidth: 1, imageSmoothingEnabled: true,
  } as unknown as CanvasRenderingContext2D
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx())
})

describe('SfcCampusFullMap', () => {
  it('shows the terrain canvas, the player and the hotspots', () => {
    render(
      <SfcCampusFullMap scene={getScene('campus')} playerX={MAP_W / 2} playerY={MAP_H / 4} onClose={() => {}} />,
    )
    expect(screen.getByTestId('sfc-full-map-canvas')).toBeInTheDocument()
    const player = screen.getByTestId('sfc-full-map-player')
    expect(player.style.left).toBe('50%')
    expect(player.style.top).toBe('25%')
    expect(screen.getAllByTestId('sfc-full-map-hotspot')).toHaveLength(HOTSPOTS.length)
    expect(screen.getByTestId('sfc-map-title')).toHaveTextContent('SFCキャンパス全体マップ')
  })

  it('shows the floor name, rooms and portals for an indoor scene', () => {
    const scene = getScene('mu-2f')
    render(<SfcCampusFullMap scene={scene} playerX={10} playerY={10} onClose={() => {}} />)
    expect(screen.getByTestId('sfc-map-title')).toHaveTextContent('Μメディアセンター 2F')
    expect(screen.getAllByTestId('sfc-full-map-hotspot')).toHaveLength(scene.interactables.length)
    const overlay = screen.getByTestId('sfc-map-overlay')
    for (const room of LIBRARY_FLOORS['mu-2f'].rooms) {
      expect(overlay).toHaveTextContent(room.name)
    }
    expect(overlay).not.toHaveTextContent('準備中')
  })

  it('toggles the map zoom from the zoom button', () => {
    render(<SfcCampusFullMap scene={getScene('campus')} playerX={0} playerY={0} onClose={() => {}} />)
    const button = screen.getByTestId('sfc-map-zoom')
    expect(button).toHaveTextContent('拡大')
    fireEvent.click(button)
    expect(button).toHaveTextContent('縮小')
    fireEvent.click(button)
    expect(button).toHaveTextContent('拡大')
  })

  it('calls onClose from the close button', () => {
    const onClose = vi.fn()
    render(<SfcCampusFullMap scene={getScene('campus')} playerX={0} playerY={0} onClose={onClose} />)
    fireEvent.click(screen.getByTestId('sfc-map-close'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

/** Task 2 以降のGSI屋外シーン相当（interactables=高確度4点、labels=キャンパス6件）。 */
function gsiLikeScene(): Scene {
  const base = getScene('campus')
  return {
    ...base,
    title: 'SFC周辺（GSI）',
    mapW: 2400,
    mapH: 1680,
    cameraBounds: { minX: 800, maxX: 1600, minY: 432, maxY: 1232 },
    interactables: [
      { id: 'sfc-campus', x: 1149, y: 840, r: 30, title: '慶應義塾大学湘南藤沢キャンパス', kind: 'panel' as const },
      { id: 'sfc-junior-high', x: 1016, y: 1102, r: 30, title: '私立慶應義塾湘南藤沢中等部', kind: 'panel' as const },
      { id: 'sfc-senior-high', x: 1016, y: 1113, r: 30, title: '私立慶應義塾湘南藤沢高等部', kind: 'panel' as const },
      { id: 'sfc-hospital', x: 1506, y: 542, r: 30, title: '湘南慶育病院', kind: 'panel' as const },
    ],
    labels: [
      { text: '慶應義塾大学湘南藤沢キャンパス', x: 1149, y: 840, kind: 'building' as const },
      { text: '私立慶應義塾湘南藤沢中等部', x: 1016, y: 1102, kind: 'building' as const },
      { text: '私立慶應義塾湘南藤沢高等部', x: 1016, y: 1113, kind: 'building' as const },
      { text: '慶應大', x: 1149, y: 840, kind: 'building' as const },
      { text: '湘南慶育病院', x: 1506, y: 542, kind: 'building' as const },
      { text: '藤沢慶応前郵便局', x: 1612, y: 692, kind: 'building' as const },
    ],
  }
}

describe('SfcCampusFullMap GSI facility layers', () => {
  it('shows the campus title, map area and campus facility chips', () => {
    render(<SfcCampusFullMap scene={gsiLikeScene()} playerX={1149} playerY={840} onClose={() => {}} />)
    expect(screen.getByTestId('sfc-map-title')).toHaveTextContent('SFCキャンパス全体マップ')
    expect(screen.getByTestId('sfc-map-area')).toBeInTheDocument()
    expect(screen.getAllByTestId('sfc-full-map-hotspot')).toHaveLength(4)
    const list = screen.getByTestId('sfc-map-facility-list')
    expect(list).toHaveTextContent('慶應義塾大学湘南藤沢キャンパス')
    expect(list).toHaveTextContent('湘南慶育病院')
    expect(screen.getAllByTestId('sfc-map-facility-chip')).toHaveLength(4)
  })

  it('tapping a campus chip highlights its marker without closing', () => {
    const onClose = vi.fn()
    render(<SfcCampusFullMap scene={gsiLikeScene()} playerX={0} playerY={0} onClose={onClose} />)
    const chips = screen.getAllByTestId('sfc-map-facility-chip')
    fireEvent.click(chips[0])
    expect(onClose).not.toHaveBeenCalled()
    const markers = screen.getAllByTestId('sfc-full-map-hotspot')
    expect(markers[0]).toHaveAttribute('data-highlighted', 'true')
    expect(markers[1]).toHaveAttribute('data-highlighted', 'false')
  })

  it('surroundings toggle defaults off and reveals label-only + unconfirmed entries', () => {
    render(<SfcCampusFullMap scene={gsiLikeScene()} playerX={0} playerY={0} onClose={() => {}} />)
    const toggle = screen.getByTestId('sfc-map-surroundings-toggle')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('sfc-map-facility-label-only')).not.toBeInTheDocument()
    expect(screen.queryByTestId('sfc-map-facility-unknown')).not.toBeInTheDocument()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('sfc-map-facility-list')).toHaveTextContent('藤沢慶応前郵便局')
    const unknowns = screen.getAllByTestId('sfc-map-facility-unknown')
    expect(unknowns).toHaveLength(10)
    for (const entry of unknowns) expect(entry).toHaveTextContent('位置未確認')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByTestId('sfc-map-facility-unknown')).not.toBeInTheDocument()
  })

  it('unconfirmed and label-only entries are disabled and never jump', () => {
    const onClose = vi.fn()
    render(<SfcCampusFullMap scene={gsiLikeScene()} playerX={0} playerY={0} onClose={onClose} />)
    fireEvent.click(screen.getByTestId('sfc-map-surroundings-toggle'))
    const unknowns = screen.getAllByTestId('sfc-map-facility-unknown')
    for (const entry of unknowns) expect(entry).toBeDisabled()
    fireEvent.click(unknowns[0])
    fireEvent.click(screen.getAllByTestId('sfc-map-facility-label-only')[0])
    expect(onClose).not.toHaveBeenCalled()
    expect(document.querySelector('[data-highlighted="true"]')).toBeNull()
  })

  it('facility list scrolls internally so bottom chips are not cut', () => {
    render(<SfcCampusFullMap scene={gsiLikeScene()} playerX={0} playerY={0} onClose={() => {}} />)
    fireEvent.click(screen.getByTestId('sfc-map-surroundings-toggle'))
    const list = screen.getByTestId('sfc-map-facility-list')
    expect(list.style.overflowY).toBe('auto')
    expect(list.style.maxHeight).not.toBe('')
  })
})
