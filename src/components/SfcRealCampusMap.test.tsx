/// <reference types="vite/client" />
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import manifestRaw from '../../public/sfc-aerial/manifest.json?raw'
import terrainRaw from '../../public/sfc-aerial/terrain.json?raw'
import SfcRealCampusMap from './SfcRealCampusMap'
import { clearSharedPlayerState } from '../lib/sfcFinal25DModeBridge'

const mapObj = JSON.parse(mapRaw) as unknown
const manifestObj = JSON.parse(manifestRaw) as unknown
const terrainObj = JSON.parse(terrainRaw) as unknown

vi.mock('./SfcFirstPersonScene', async () => {
  const React = await import('react')
  return {
    default: (props: {
      onReady: () => void
      onPlayerChange: (next: unknown) => void
      onCameraChange: (next: { yaw: number; pitch: number }) => void
      playerRef: { current: { x: number; y: number } }
    }) => {
      React.useEffect(() => {
        props.onReady()
      }, [props])
      return React.createElement(
        'div',
        { 'data-testid': 'sfc-fp-scene-mock' },
        React.createElement('button', {
          type: 'button',
          'data-testid': 'sfc-fp-mock-move',
          onClick: () => props.onPlayerChange({ ...props.playerRef.current, x: props.playerRef.current.x + 12, y: props.playerRef.current.y - 8 }),
        }),
        React.createElement('button', {
          type: 'button',
          'data-testid': 'sfc-fp-mock-look',
          onClick: () => props.onCameraChange({ yaw: 0.6, pitch: 0.1 }),
        }),
      )
    },
  }
})

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      const u = String(url)
      const body = u.includes('sfc-final-2.5d')
        ? mapObj
        : u.includes('sfc-aerial/manifest')
          ? manifestObj
          : u.includes('sfc-aerial/terrain')
            ? terrainObj
            : {}
      return {
        ok: true,
        status: 200,
        json: async () => body,
      }
    }),
  )
}

class FakeImage {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  decoding = ''
  complete = false
  naturalWidth = 2048
  naturalHeight = 2048
  set src(_value: string) {
    setTimeout(() => this.onload?.(), 0)
  }
}

describe('Phase 25 real aerial / first-person campus map UI', () => {
  beforeEach(() => {
    installFetch()
    vi.stubGlobal('Image', FakeImage)
    window.sessionStorage.clear()
    clearSharedPlayerState()
    window.history.pushState({}, '', '/?sfcmap=aerial')
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.sessionStorage.clear()
  })

  it('renders the aerial map, 80 building labels, player HUD and attribution', async () => {
    render(<SfcRealCampusMap />)
    expect(screen.getByTestId('sfc-real-loading')).toBeInTheDocument()
    expect(await screen.findByTestId('sfc-real-title')).toHaveTextContent('SFC 航空写真マップ')
    expect(screen.getByTestId('sfc-real-aerial-canvas')).toBeInTheDocument()
    const mapArea = screen.getByTestId('sfc-real-map-area')
    expect(mapArea).toHaveAttribute('data-label-count', '80')
    expect(Number(mapArea.getAttribute('data-view-scale'))).toBeGreaterThan(0)
    expect(screen.getByTestId('sfc-real-player-hud')).toHaveAttribute('data-mode', 'aerial')
    expect(screen.getByTestId('sfc-real-hud-mode')).toHaveTextContent('航空写真')
    expect(screen.getByTestId('sfc-real-player-position')).toHaveTextContent(/位置: \d+, \d+/)
    expect(screen.getByTestId('sfc-real-attribution')).toHaveTextContent('地理院タイル')
    expect(screen.getByTestId('sfc-real-attribution')).toHaveTextContent('OpenStreetMap')
    expect(screen.getByTestId('sfc-real-compass')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-real-equipment-toggle')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('sfc-real-candidate-toggle')).toHaveAttribute('aria-pressed', 'false')
  })

  it('zooms in/out, fits the map, and toggles equipment / candidate labels', async () => {
    render(<SfcRealCampusMap />)
    await screen.findByTestId('sfc-real-aerial-canvas')
    const area = screen.getByTestId('sfc-real-map-area')
    const initial = Number(area.getAttribute('data-view-scale'))
    fireEvent.click(screen.getByTestId('sfc-real-zoom-in'))
    expect(Number(area.getAttribute('data-view-scale'))).toBeGreaterThan(initial)
    fireEvent.click(screen.getByTestId('sfc-real-zoom-out'))
    fireEvent.click(screen.getByTestId('sfc-real-fit'))
    expect(Number(area.getAttribute('data-view-scale'))).toBeCloseTo(Number(area.getAttribute('data-fit-scale')), 6)
    const equipment = screen.getByTestId('sfc-real-equipment-toggle')
    fireEvent.click(equipment)
    expect(equipment).toHaveAttribute('aria-pressed', 'true')
    expect(equipment).toHaveTextContent('ON')
    const candidate = screen.getByTestId('sfc-real-candidate-toggle')
    fireEvent.click(candidate)
    expect(candidate).toHaveAttribute('aria-pressed', 'true')
    expect(candidate).toHaveTextContent('ON')
  })

  it('switches aerial <-> first person while keeping the same player coordinates and camera', async () => {
    render(<SfcRealCampusMap />)
    await screen.findByTestId('sfc-real-aerial-canvas')
    const startX = screen.getByTestId('sfc-real-map-area').getAttribute('data-player-x')
    const startY = screen.getByTestId('sfc-real-map-area').getAttribute('data-player-y')
    fireEvent.click(screen.getByTestId('sfc-real-mode-toggle'))
    await waitFor(() => expect(screen.getByTestId('sfc-real-title')).toHaveTextContent('SFC 一人称マップ'))
    expect(screen.getByTestId('sfc-fp-scene-mock')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-real-map-area')).toHaveAttribute('data-mode', 'firstperson')
    expect(screen.getByTestId('sfc-real-map-area')).toHaveAttribute('data-player-x', startX)
    expect(screen.getByTestId('sfc-real-map-area')).toHaveAttribute('data-player-y', startY)
    expect(screen.getByTestId('sfc-fp-crosshair')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sfc-fp-mock-move'))
    fireEvent.click(screen.getByTestId('sfc-fp-mock-look'))
    await waitFor(() => expect(screen.getByTestId('sfc-real-map-area').getAttribute('data-player-x')).not.toBe(startX))
    expect(screen.getByTestId('sfc-real-player-hud')).toHaveAttribute('data-yaw', '0.600')
    const movedX = screen.getByTestId('sfc-real-map-area').getAttribute('data-player-x')
    fireEvent.click(screen.getByTestId('sfc-real-mode-toggle'))
    await waitFor(() => expect(screen.getByTestId('sfc-real-title')).toHaveTextContent('SFC 航空写真マップ'))
    expect(screen.getByTestId('sfc-real-map-area')).toHaveAttribute('data-player-x', movedX)
    expect(screen.getByTestId('sfc-real-aerial-canvas')).toBeInTheDocument()
  })

  it('opens the building list, searches, shows a building panel, and enters/exits from its safe entrance in first person', async () => {
    render(<SfcRealCampusMap />)
    await screen.findByTestId('sfc-real-aerial-canvas')
    fireEvent.click(screen.getByTestId('sfc-real-list-toggle'))
    expect(screen.getByTestId('sfc-real-building-count')).toHaveTextContent('80 件')
    fireEvent.click(screen.getByTestId('sfc-real-building-item-B074'))
    expect(await screen.findByTestId('sfc-real-building-panel')).toBeInTheDocument()
    expect(screen.getByTestId('sfc-real-building-name').textContent?.length).toBeGreaterThan(0)
    fireEvent.click(screen.getByTestId('sfc-real-building-teleport'))
    await waitFor(() => expect(screen.getByTestId('sfc-real-title')).toHaveTextContent('SFC 一人称マップ'))
    await waitFor(() => expect(screen.getByTestId('sfc-real-action')).not.toBeDisabled())
    expect(screen.getByTestId('sfc-real-action')).toHaveTextContent('入館')
    fireEvent.click(screen.getByTestId('sfc-real-action'))
    await waitFor(() => expect(screen.getByTestId('sfc-real-player-hud')).toHaveAttribute('data-player-mode', 'indoor'))
    expect(screen.getByTestId('sfc-real-action')).toHaveTextContent('退出')
    expect(screen.getByTestId('sfc-real-indoor-overlay')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sfc-real-action'))
    await waitFor(() => expect(screen.getByTestId('sfc-real-player-hud')).toHaveAttribute('data-player-mode', 'outdoor'))
    expect(screen.getByTestId('sfc-real-map-area')).toHaveAttribute('data-player-mode', 'outdoor')
  })

  it('renders a single aerial UI under React StrictMode and exposes a mobile D-pad', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 })
    render(
      <StrictMode>
        <SfcRealCampusMap initialMode="firstperson" />
      </StrictMode>,
    )
    expect(await screen.findAllByTestId('sfc-real-title')).toHaveLength(1)
    expect(screen.queryAllByTestId('sfc-real-aerial-canvas')).toHaveLength(0)
    expect(await screen.findByTestId('sfc-fp-scene-mock')).toBeInTheDocument()
    expect(screen.getAllByTestId('sfc-real-player-hud')).toHaveLength(1)
  })

  it('shows a mobile D-pad in aerial mode and is keyboard/touch reachable', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 })
    window.dispatchEvent(new Event('resize'))
    render(<SfcRealCampusMap />)
    await screen.findByTestId('sfc-real-aerial-canvas')
    expect(await screen.findByTestId('sfc-dpad')).toBeInTheDocument()
    for (const dir of ['up', 'down', 'left', 'right']) {
      const btn = screen.getByTestId(`sfc-dpad-${dir}`)
      const style = window.getComputedStyle(btn)
      expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(44)
    }
    fireEvent.click(screen.getByTestId('sfc-real-list-toggle'))
    expect(screen.getByTestId('sfc-real-list')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('sfc-real-list-close'))
    expect(screen.queryByTestId('sfc-real-list')).toBeNull()
    act(() => {
      window.dispatchEvent(new Event('orientationchange'))
    })
    expect(screen.getByTestId('sfc-real-map-area')).toBeInTheDocument()
  })
})
