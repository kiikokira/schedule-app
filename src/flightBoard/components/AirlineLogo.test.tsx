import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FlightRecord } from '../types/flight'
import FlightBoardTable from './FlightBoardTable'
import FlightDetailModal from './FlightDetailModal'

const LOGO_URL =
  'https://www.tokyo-haneda.com/site_resource/flight/img/logo/ana.png'

function makeRecord(overrides: Partial<FlightRecord> = {}): FlightRecord {
  return {
    flightId: 'departure|20270115|NH001|1000|HND|ITM',
    flightDate: '2027-01-15',
    direction: 'departure',
    flightNumber: 'NH001',
    airlineName: 'All Nippon Airways',
    airlineCode: 'NH',
    codeshareText: null,
    airlineLogoUrl: LOGO_URL,
    origin: 'HND',
    destination: 'ITM',
    domesticOrInternational: 'domestic',
    scheduledTime: '2027-01-15T01:00:00.000Z',
    estimatedTime: null,
    actualTime: null,
    terminal: '2',
    gate: 'A12',
    status: 'Scheduled',
    remarks: null,
    aircraftType: null,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'haneda-official',
    sourceUpdatedAt: '2027-01-15T00:30:00.000Z',
    fetchedAt: '2027-01-15T00:00:00.000Z',
    ...overrides,
  }
}

function renderTable(record: FlightRecord) {
  return render(
    <FlightBoardTable
      language="en"
      flights={[record]}
      direction="departure"
      updatedIds={new Set()}
      onSelectFlight={vi.fn()}
    />,
  )
}

afterEach(() => {
  cleanup()
})

describe('AirlineCell logo rendering', () => {
  it('renders the logo only (no airline name text; alt keeps the name)', () => {
    renderTable(makeRecord())
    const img = screen.getByAltText('All Nippon Airways')
    expect(img.getAttribute('src')).toBe(LOGO_URL)
    expect(img.closest('.fb-airline-logo')).not.toBeNull()
    expect(img.closest('.fb-airline-logo-box')).not.toBeNull()
    // Logo-only table cell: the airline name appears only as img alt text.
    expect(screen.queryByText('All Nippon Airways')).toBeNull()
    expect(document.querySelector('.fb-airline-name')).toBeNull()
    // Code badge is replaced by the logo while it loads successfully.
    expect(screen.queryByText('NH')).toBeNull()
  })

  it('renders a Worker proxy (workers.dev) logo URL unchanged', () => {
    const proxyUrl =
      'https://flight-board-proxy.example.workers.dev/haneda/logo/ana.png'
    renderTable(makeRecord({ airlineLogoUrl: proxyUrl }))
    expect(screen.getByAltText('All Nippon Airways').getAttribute('src')).toBe(
      proxyUrl,
    )
    expect(screen.queryByText('All Nippon Airways')).toBeNull()
  })

  it('falls back to the airline-code badge when airlineLogoUrl is null', () => {
    renderTable(makeRecord({ airlineLogoUrl: null }))
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('NH')).toBeTruthy()
    expect(screen.queryByText('All Nippon Airways')).toBeNull()
  })

  it('falls back to the code badge for invalid (non-https) logo URLs', () => {
    renderTable(
      makeRecord({
        airlineLogoUrl:
          'http://www.tokyo-haneda.com/site_resource/flight/img/logo/ana.png',
      }),
    )
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('NH')).toBeTruthy()
  })

  it('falls back to the code badge when the logo image errors', () => {
    renderTable(makeRecord())
    const img = screen.getByAltText('All Nippon Airways')
    fireEvent.error(img)
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByText('NH')).toBeTruthy()
    expect(screen.queryByText('All Nippon Airways')).toBeNull()
  })
})

describe('FlightDetailModal logo rendering', () => {
  it('shows the logo next to the airline name when present', () => {
    render(
      <FlightDetailModal
        language="en"
        flight={makeRecord()}
        onClose={vi.fn()}
      />,
    )
    const img = screen.getByAltText('All Nippon Airways')
    expect(img.getAttribute('src')).toBe(LOGO_URL)
    expect(img.closest('.fb-airline-logo')).not.toBeNull()
    expect(screen.getByTestId('detail-airlineName')).toHaveTextContent(
      'All Nippon Airways',
    )
  })

  it('shows only the airline text when no logo URL is present', () => {
    render(
      <FlightDetailModal
        language="en"
        flight={makeRecord({ airlineLogoUrl: null })}
        onClose={vi.fn()}
      />,
    )
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByTestId('detail-airlineName')).toHaveTextContent(
      'All Nippon Airways',
    )
  })

  it('falls back to the airline text when the modal logo image errors', () => {
    render(
      <FlightDetailModal
        language="en"
        flight={makeRecord()}
        onClose={vi.fn()}
      />,
    )
    fireEvent.error(screen.getByAltText('All Nippon Airways'))
    expect(screen.queryByRole('img')).toBeNull()
    expect(screen.getByTestId('detail-airlineName')).toHaveTextContent(
      'All Nippon Airways',
    )
    expect(screen.getByTestId('detail-airlineCode')).toHaveTextContent('NH')
  })
})
