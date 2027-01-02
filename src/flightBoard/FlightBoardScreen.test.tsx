import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FlightBoardScreen, { ROW_HIGHLIGHT_MS } from './FlightBoardScreen'
import { createAviationstackProvider } from './providers/aviationstackProvider'
import { CACHE_KEY, CACHE_TTL_MS } from './services/cache'
import {
  MANUAL_COOLDOWN_MS,
  RATE_LIMIT_STORAGE_KEY,
  getMonthKey,
} from './services/rateLimit'
import type {
  FlightDataProvider,
  FlightDirection,
  FlightRecord,
} from './types/flight'

const T0 = '2027-01-01T00:00:00.000Z'
const T0_MS = Date.parse(T0)

class MemoryStorage implements Storage {
  private store = new Map<string, string>()

  get length(): number {
    return this.store.size
  }

  clear(): void {
    this.store.clear()
  }

  getItem(key: string): string | null {
    const value = this.store.get(key)
    return value === undefined ? null : value
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null
  }

  removeItem(key: string): void {
    this.store.delete(key)
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value))
  }
}

function makeRecord(
  direction: FlightDirection,
  overrides: Partial<FlightRecord> = {},
): FlightRecord {
  const isDeparture = direction === 'departure'
  return {
    flightId: `${direction}-1`,
    flightDate: '2027-01-01',
    direction,
    flightNumber: isDeparture ? 'NH101' : 'NH201',
    airlineName: 'ALL NIPPON AIRWAYS',
    airlineCode: 'NH',
    codeshareText: null,
    origin: isDeparture ? 'HND' : 'ITM',
    destination: isDeparture ? 'ITM' : 'HND',
    domesticOrInternational: 'domestic',
    scheduledTime: '2027-01-01T01:00:00.000Z', // 10:00 JST
    estimatedTime: null,
    actualTime: null,
    terminal: '1',
    gate: 'A1',
    status: 'Scheduled',
    remarks: null,
    aircraftType: null,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'aviationstack',
    sourceUpdatedAt: '2027-01-01T00:00:00.000Z',
    fetchedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeLiveRecord(
  direction: FlightDirection,
  overrides: Partial<FlightRecord> = {},
): FlightRecord {
  const now = new Date().toISOString()
  return makeRecord(direction, {
    source: 'aviationstack',
    fetchedAt: now,
    sourceUpdatedAt: now,
    ...overrides,
  })
}

function makeDemoRecord(
  direction: FlightDirection,
  overrides: Partial<FlightRecord> = {},
): FlightRecord {
  return makeRecord(direction, {
    source: 'demo',
    flightNumber: direction === 'departure' ? 'DM101' : 'DM201',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    remarks: 'DEMO DATA',
    sourceUpdatedAt: null,
    ...overrides,
  })
}

type FetchHandler = (
  direction: FlightDirection,
  callCount: number,
) => FlightRecord[] | Promise<FlightRecord[]>

function createMockProvider(isLive: boolean, handler: FetchHandler) {
  let callCount = 0
  const fetchFlights = vi.fn(
    (direction: FlightDirection, signal?: AbortSignal): Promise<FlightRecord[]> => {
      if (signal?.aborted) {
        return Promise.reject(new DOMException('Aborted', 'AbortError'))
      }
      callCount += 1
      try {
        return Promise.resolve(handler(direction, callCount))
      } catch (error) {
        return Promise.reject(error)
      }
    },
  )
  const provider: FlightDataProvider = {
    id: isLive ? 'mock-live' : 'mock-demo',
    name: isLive ? 'MOCK LIVE' : 'MOCK DEMO',
    isLive,
    fetchFlights,
  }
  return { provider, fetchFlights }
}

function createStaticProvider(
  isLive: boolean,
  departures: FlightRecord[],
  arrivals: FlightRecord[],
) {
  return createMockProvider(isLive, (direction) =>
    direction === 'departure' ? departures : arrivals,
  )
}

function createOfficialProvider(handler: FetchHandler) {
  const { provider, fetchFlights } = createMockProvider(true, handler)
  const official: FlightDataProvider = {
    ...provider,
    id: 'haneda-official',
    name: 'HANEDA OFFICIAL',
    unmetered: true,
  }
  return { provider: official, fetchFlights }
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flushPromises(rounds = 20) {
  await act(async () => {
    for (let i = 0; i < rounds; i++) {
      await Promise.resolve()
    }
  })
}

async function advanceTimersAsync(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function visibleRowIds(): string[] {
  return screen
    .getAllByTestId(/^flight-row-/)
    .map((row) => row.getAttribute('data-flight-id') ?? '')
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('FlightBoardScreen', () => {
  it('renders DEMO badge, header details, initial DEPARTURES/ALL state and demo rows', async () => {
    const departures = [
      makeDemoRecord('departure', { flightId: 'demo-dep-1', flightNumber: 'DM101' }),
      makeDemoRecord('departure', {
        flightId: 'demo-dep-2',
        flightNumber: 'DM105',
        destination: 'JFK',
        domesticOrInternational: 'international',
        codeshareText: 'DEMOコードシェア AD901',
      }),
    ]
    const arrivals = [
      makeDemoRecord('arrival', { flightId: 'demo-arr-1', flightNumber: 'DM201', origin: 'ITM' }),
    ]
    const { provider } = createStaticProvider(false, departures, arrivals)

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)

    expect(await screen.findByText('DM101')).toBeInTheDocument()

    const badge = screen.getByTestId('board-status-badge')
    expect(badge).toHaveTextContent('DEMO')
    expect(badge).toHaveAttribute('data-mode', 'demo')
    expect(badge).toHaveAttribute('data-status', 'demo')
    expect(screen.getByTestId('flight-board-screen')).toHaveAttribute(
      'data-status',
      'demo',
    )
    expect(document.querySelector('[data-status="live"]')).toBeNull()
    expect(screen.queryByText('LIVE')).not.toBeInTheDocument()
    expect(screen.getByTestId('demo-notice')).toBeInTheDocument()
    expect(
      screen.getAllByText('DEMO表示：実在の運航情報ではありません').length,
    ).toBeGreaterThan(0)
    expect(screen.queryByTestId('live-notice')).not.toBeInTheDocument()
    expect(screen.getByTestId('refresh-button')).toHaveTextContent(
      '出発を更新',
    )

    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    expect(screen.getByText('東京国際空港')).toBeInTheDocument()
    expect(screen.getByText('HND')).toBeInTheDocument()
    expect(screen.getByTestId('jst-clock')).toHaveTextContent(/^\d{2}:\d{2}:\d{2}$/)
    expect(screen.getByTestId('last-fetched')).toHaveTextContent(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
    expect(screen.getByTestId('source-updated-at')).toHaveTextContent(
      'データ提供元更新: —',
    )
    expect(screen.getByTestId('quota-display')).toHaveTextContent(
      'DEMO（通信なし）',
    )

    const departureButton = screen.getByRole('button', { name: /^出発$/ })
    expect(departureButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /^到着$/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByRole('button', { name: /^すべて$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: /^国内線$/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByRole('searchbox')).toHaveValue('')

    const headers = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent ?? '')
    expect(headers).toHaveLength(8)
    expect(headers[0]).toBe('TIME')
    expect(headers[1]).toBe('DESTINATION')
    expect(headers[2]).toBe('AIRLINE')
    expect(headers[3]).toBe('FLIGHT')
    expect(headers[4]).toBe('CODESHARE')
    expect(headers[5]).toBe('TERMINAL')
    expect(headers[6]).toBe('GATE')
    expect(headers[7]).toBe('INFORMATION')
    expect(screen.getByText('TIME')).toBeInTheDocument()
    expect(screen.getByText('CODESHARE')).toBeInTheDocument()
    // Initial language is English only (no simultaneous Japanese labels).
    expect(screen.queryByText('コードシェア便')).not.toBeInTheDocument()
    expect(screen.queryByText('時刻')).not.toBeInTheDocument()
    expect(screen.getAllByText('10:00').length).toBeGreaterThan(0)
    expect(screen.queryByText('DM201')).not.toBeInTheDocument()
    expect(screen.getByText('DEMOコードシェア AD901')).toBeInTheDocument()
    // Missing codeshare is rendered with the shared missing-value glyph.
    const firstRow = screen.getByTestId('flight-row-demo-dep-1')
    const codeshareCell = firstRow.querySelector('.fb-cell-codeshare')
    expect(codeshareCell).not.toBeNull()
    expect(codeshareCell).toHaveTextContent('—')
    expect(screen.getByTestId('result-count')).toHaveTextContent(
      '表示中 2 件 / 全 2 件',
    )
  })

  it('calls onBack when the back button is clicked', async () => {
    const onBack = vi.fn()
    const { provider } = createStaticProvider(
      false,
      [makeDemoRecord('departure')],
      [makeDemoRecord('arrival')],
    )
    render(
      <FlightBoardScreen
        provider={provider}
        storage={new MemoryStorage()}
        onBack={onBack}
      />,
    )
    await screen.findByText('DM101')
    fireEvent.click(screen.getByRole('button', { name: /戻る/ }))
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('switches departures/arrivals and domestic/international filters locally', async () => {
    const departures = [
      makeDemoRecord('departure', {
        flightId: 'demo-dom-dep',
        flightNumber: 'DM101',
        destination: 'ITM',
      }),
      makeDemoRecord('departure', {
        flightId: 'demo-intl-dep',
        flightNumber: 'DM105',
        destination: 'JFK',
        domesticOrInternational: 'international',
      }),
    ]
    const arrivals = [
      makeDemoRecord('arrival', {
        flightId: 'demo-dom-arr',
        flightNumber: 'DM201',
        origin: 'ITM',
      }),
      makeDemoRecord('arrival', {
        flightId: 'demo-intl-arr',
        flightNumber: 'DM205',
        origin: 'JFK',
        domesticOrInternational: 'international',
      }),
    ]
    const { provider, fetchFlights } = createStaticProvider(false, departures, arrivals)

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    expect(await screen.findByText('DM101')).toBeInTheDocument()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: /^到着$/ }))
    expect(screen.getByText('ORIGIN')).toBeInTheDocument()
    const arrivalHeaders = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent ?? '')
    expect(arrivalHeaders).toHaveLength(10)
    expect(arrivalHeaders[0]).toBe('SCHEDULED')
    expect(arrivalHeaders[1]).toBe('ESTIMATED')
    expect(arrivalHeaders[2]).toBe('ORIGIN')
    expect(arrivalHeaders[3]).toBe('AIRLINE')
    expect(arrivalHeaders[4]).toBe('FLIGHT')
    expect(arrivalHeaders[5]).toBe('CODESHARE')
    expect(arrivalHeaders[6]).toBe('TERMINAL')
    expect(arrivalHeaders[7]).toBe('GATE')
    expect(arrivalHeaders[8]).toBe('REMARKS')
    expect(arrivalHeaders[9]).toBe('STATUS')
    expect(screen.getByText('DM201')).toBeInTheDocument()
    expect(screen.queryByText('DM101')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^到着$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    fireEvent.click(screen.getByRole('button', { name: /^国内線$/ }))
    expect(screen.getByText('DM201')).toBeInTheDocument()
    expect(screen.queryByText('DM205')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^国内線$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    fireEvent.click(screen.getByRole('button', { name: /^国際線$/ }))
    expect(screen.getByText('DM205')).toBeInTheDocument()
    expect(screen.queryByText('DM201')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^すべて$/ }))
    expect(screen.getByText('DM201')).toBeInTheDocument()
    expect(screen.getByText('DM205')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^出発$/ }))
    expect(screen.getByText('DM101')).toBeInTheDocument()
    expect(screen.getByText('DM105')).toBeInTheDocument()
    expect(screen.getByText('DESTINATION')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^国内線$/ }))
    expect(screen.getByText('DM101')).toBeInTheDocument()
    expect(screen.queryByText('DM105')).not.toBeInTheDocument()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
  })

  it('search is local only, filters rows, and shows a distinct filter-empty state', async () => {
    const departures = [
      makeLiveRecord('departure', {
        flightId: 'dep-nh101',
        flightNumber: 'NH101',
        destination: 'ITM',
        status: 'Scheduled',
      }),
      makeLiveRecord('departure', {
        flightId: 'dep-nh102',
        flightNumber: 'NH102',
        destination: 'CTS',
        status: 'Cancelled',
      }),
    ]
    const arrivals = [
      makeLiveRecord('arrival', {
        flightId: 'arr-nh201',
        flightNumber: 'NH201',
        origin: 'ITM',
      }),
    ]
    const { provider, fetchFlights } = createStaticProvider(true, departures, arrivals)

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    expect(await screen.findByText('NH101')).toBeInTheDocument()
    expect(screen.getByText('NH102')).toBeInTheDocument()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    const searchbox = screen.getByRole('searchbox')
    fireEvent.change(searchbox, { target: { value: 'NH102' } })
    expect(screen.getByText('NH102')).toBeInTheDocument()
    expect(screen.queryByText('NH101')).not.toBeInTheDocument()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    // Japanese status label search
    fireEvent.change(searchbox, { target: { value: '欠航' } })
    expect(screen.getByText('NH102')).toBeInTheDocument()
    expect(screen.queryByText('NH101')).not.toBeInTheDocument()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    fireEvent.change(searchbox, { target: { value: 'JFK' } })
    expect(screen.getByTestId('filter-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('board-empty')).not.toBeInTheDocument()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: '検索をクリア' }))
    expect(searchbox).toHaveValue('')
    expect(screen.getByText('NH101')).toBeInTheDocument()
    expect(screen.getByText('NH102')).toBeInTheDocument()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
  })

  it('highlights gate in yellow and uses status tone classes with — for missing values', async () => {
    const departures = [
      makeDemoRecord('departure', {
        flightId: 'demo-dep-1',
        gate: 'A12',
        terminal: '2',
        status: 'Scheduled',
        remarks: null,
      }),
      makeDemoRecord('departure', {
        flightId: 'demo-dep-2',
        flightNumber: 'DM103',
        gate: null,
        terminal: null,
        status: 'Cancelled',
        remarks: null,
      }),
      makeDemoRecord('departure', {
        flightId: 'demo-dep-3',
        flightNumber: 'DM106',
        status: 'Delayed',
        estimatedTime: '2027-01-01T02:00:00.000Z',
      }),
    ]
    const { provider } = createStaticProvider(false, departures, [
      makeDemoRecord('arrival'),
    ])

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    expect(await screen.findByText('DM101')).toBeInTheDocument()

    const firstRow = screen.getByTestId('flight-row-demo-dep-1')
    expect(within(firstRow).getByText('A12')).toHaveClass('fb-gate-highlight')
    expect(within(firstRow).getByText('Scheduled').closest('.fb-status')).toHaveClass(
      'fb-status-normal',
    )
    expect(within(firstRow).getByText('DOMESTIC')).toBeInTheDocument()

    const cancelledRow = screen.getByTestId('flight-row-demo-dep-2')
    expect(
      within(cancelledRow).getByText('Cancelled').closest('.fb-status'),
    ).toHaveClass('fb-status-danger')
    expect(within(cancelledRow).getAllByText('—').length).toBeGreaterThanOrEqual(2)

    const delayedRow = screen.getByTestId('flight-row-demo-dep-3')
    expect(
      within(delayedRow).getByText('Delayed').closest('.fb-status'),
    ).toHaveClass('fb-status-warning')
    expect(within(delayedRow).getByText('Estimated 11:00')).toHaveClass('fb-time-estimated')
  })

  it('opens the detail modal with all fields, uses — for unavailable values, and closes via button/Escape/backdrop', async () => {
    const departure = makeDemoRecord('departure', {
      flightId: 'demo-dep-1',
      flightNumber: 'DM101',
      airlineName: 'DEMO AIR',
      airlineCode: 'DM',
      codeshareText: 'DEMOコードシェア DM900',
      origin: 'HND',
      destination: 'JFK',
      domesticOrInternational: 'international',
      scheduledTime: '2027-01-01T01:00:00.000Z',
      estimatedTime: '2027-01-01T01:25:00.000Z',
      actualTime: null,
      terminal: '3',
      gate: 'G105',
      status: 'Delayed',
      remarks: 'DEMO DATA - 実在の運航情報ではありません',
      aircraftType: null,
      latitude: null,
      longitude: null,
      altitude: null,
      speed: null,
      source: 'demo',
      sourceUpdatedAt: '2027-01-01T00:00:00.000Z',
      fetchedAt: '2027-01-01T00:00:00.000Z',
    })
    const { provider } = createStaticProvider(false, [departure], [
      makeDemoRecord('arrival'),
    ])

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    const row = await screen.findByTestId('flight-row-demo-dep-1')

    fireEvent.click(row)
    let dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(within(dialog).getByText('Flight details')).toBeInTheDocument()
    expect(screen.getByTestId('detail-flightNumber')).toHaveTextContent('DM101')
    expect(screen.getByTestId('detail-airlineName')).toHaveTextContent('DEMO AIR')
    expect(screen.getByTestId('detail-airlineCode')).toHaveTextContent('DM')
    expect(screen.getByTestId('detail-codeshareText')).toHaveTextContent(
      'DEMOコードシェア DM900',
    )
    expect(screen.getByTestId('detail-origin')).toHaveTextContent('HND (Tokyo)')
    expect(screen.getByTestId('detail-destination')).toHaveTextContent(
      'JFK (New York)',
    )
    expect(screen.getByTestId('detail-routeType')).toHaveTextContent(
      'INTERNATIONAL',
    )
    expect(screen.getByTestId('detail-direction')).toHaveTextContent('DEPARTURES')
    expect(screen.getByTestId('detail-status')).toHaveTextContent('Delayed')
    expect(screen.getByTestId('detail-scheduledTime')).toHaveTextContent('10:00')
    expect(screen.getByTestId('detail-estimatedTime')).toHaveTextContent('10:25')
    expect(screen.getByTestId('detail-actualTime')).toHaveTextContent('—')
    expect(screen.getByTestId('detail-terminal')).toHaveTextContent('3')
    expect(screen.getByTestId('detail-gate')).toHaveTextContent('G105')
    expect(screen.getByTestId('detail-aircraftType')).toHaveTextContent('—')
    expect(screen.getByTestId('detail-remarks')).toHaveTextContent(
      'DEMO DATA - 実在の運航情報ではありません',
    )
    expect(screen.getByTestId('detail-latitude')).toHaveTextContent('—')
    expect(screen.getByTestId('detail-longitude')).toHaveTextContent('—')
    expect(screen.getByTestId('detail-altitude')).toHaveTextContent('—')
    expect(screen.getByTestId('detail-speed')).toHaveTextContent('—')
    expect(screen.getByTestId('detail-source')).toHaveTextContent('DEMO')
    expect(screen.getByTestId('detail-sourceUpdatedAt')).toHaveTextContent(
      '2027-01-01 09:00',
    )
    expect(screen.getByTestId('detail-fetchedAt')).toHaveTextContent(
      '2027-01-01 09:00',
    )
    expect(screen.getByTestId('detail-flightId')).toHaveTextContent('demo-dep-1')

    // Clicking inside the dialog does not close it.
    fireEvent.click(within(dialog).getByText('Flight details'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Reopen with keyboard and close with Escape.
    fireEvent.keyDown(row, { key: 'Enter' })
    dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    // Reopen and close by clicking the backdrop.
    fireEvent.click(row)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('flight-detail-backdrop'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('renders arrivals with separate scheduled/estimated columns, codeshare, remarks, and status', async () => {
    const arrivals = [
      makeDemoRecord('arrival', {
        flightId: 'arr-1',
        flightNumber: 'DM201',
        origin: 'ITM',
        scheduledTime: '2027-01-01T01:00:00.000Z', // 10:00 JST
        estimatedTime: '2027-01-01T01:30:00.000Z', // 10:30 JST
        status: 'Delayed',
        remarks: '到着遅延',
        terminal: '1',
        gate: 'B11',
        codeshareText: 'DEMOコードシェア DP800',
      }),
      makeDemoRecord('arrival', {
        flightId: 'arr-2',
        flightNumber: 'DM202',
        origin: 'CTS',
        scheduledTime: '2027-01-01T02:00:00.000Z', // 11:00 JST
        estimatedTime: null,
        status: 'Cancelled',
        remarks: null,
        terminal: null,
        gate: null,
        codeshareText: null,
      }),
    ]
    const { provider } = createStaticProvider(
      false,
      [makeDemoRecord('departure')],
      arrivals,
    )
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    expect(await screen.findByText('DM101')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^到着$/ }))
    expect(await screen.findByText('DM201')).toBeInTheDocument()

    const row1 = screen.getByTestId('flight-row-arr-1')
    expect(row1.querySelector('.fb-cell-scheduled')).toHaveTextContent('10:00')
    expect(row1.querySelector('.fb-cell-estimated')).toHaveTextContent('10:30')
    expect(row1.querySelector('.fb-cell-codeshare')).toHaveTextContent(
      'DEMOコードシェア DP800',
    )
    expect(row1.querySelector('.fb-cell-remarks')).toHaveTextContent('到着遅延')
    expect(row1.querySelector('.fb-cell-status .fb-status')).toHaveClass(
      'fb-status-warning',
    )
    expect(within(row1).getByText('B11')).toHaveClass('fb-gate-highlight')

    const row2 = screen.getByTestId('flight-row-arr-2')
    expect(row2.querySelector('.fb-cell-scheduled')).toHaveTextContent('11:00')
    expect(row2.querySelector('.fb-cell-estimated')).toHaveTextContent('—')
    expect(row2.querySelector('.fb-cell-codeshare')).toHaveTextContent('—')
    expect(row2.querySelector('.fb-cell-remarks')).toHaveTextContent('—')
    expect(row2.querySelector('.fb-cell-terminal')).toHaveTextContent('—')
    expect(row2.querySelector('.fb-cell-gate')).toHaveTextContent('—')
    expect(row2.querySelector('.fb-cell-status .fb-status')).toHaveClass(
      'fb-status-danger',
    )

    // Modal shows codeshare and falls back to — when absent.
    fireEvent.click(row2)
    expect(screen.getByTestId('detail-codeshareText')).toHaveTextContent('—')
    fireEvent.click(screen.getByTestId('flight-detail-close'))
    fireEvent.click(row1)
    expect(screen.getByTestId('detail-codeshareText')).toHaveTextContent(
      'DEMOコードシェア DP800',
    )
  })

  it('shows distinct loading, empty, and error states', async () => {
    // Loading -> empty
    const deferredDeparture = deferred<FlightRecord[]>()
    const deferredArrival = deferred<FlightRecord[]>()
    const loadingMock = createMockProvider(true, (direction) =>
      direction === 'departure'
        ? deferredDeparture.promise
        : deferredArrival.promise,
    )
    const first = render(
      <FlightBoardScreen
        provider={loadingMock.provider}
        storage={new MemoryStorage()}
      />,
    )
    expect(screen.getByTestId('board-loading')).toBeInTheDocument()
    expect(screen.getByTestId('board-loading')).toHaveTextContent(
      'Loading flight information.',
    )
    expect(screen.queryByTestId('board-empty')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board-error')).not.toBeInTheDocument()

    await act(async () => {
      deferredDeparture.resolve([])
      deferredArrival.resolve([])
      await Promise.resolve()
    })
    expect(await screen.findByTestId('board-empty')).toBeInTheDocument()
    expect(screen.getByTestId('board-empty')).toHaveTextContent(
      'No flights available',
    )
    expect(screen.queryByTestId('board-loading')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board-error')).not.toBeInTheDocument()
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('EMPTY')
    first.unmount()

    // Empty success
    const emptyMock = createStaticProvider(true, [], [])
    render(
      <FlightBoardScreen
        provider={emptyMock.provider}
        storage={new MemoryStorage()}
      />,
    )
    expect(await screen.findByTestId('board-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('board-error')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board-loading')).not.toBeInTheDocument()
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('EMPTY')

    cleanup()

    // Error
    const errorMock = createMockProvider(true, () => {
      throw new Error('proxy unavailable')
    })
    render(
      <FlightBoardScreen
        provider={errorMock.provider}
        storage={new MemoryStorage()}
      />,
    )
    const errorPanel = await screen.findByTestId('board-error')
    expect(errorPanel).toHaveTextContent('proxy unavailable')
    expect(screen.queryByTestId('board-empty')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board-loading')).not.toBeInTheDocument()
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('ERROR')
  })

  it('shows the friendly Japanese message for a classified 502 without exposing secrets or URLs', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      ({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: vi.fn().mockResolvedValue({
          error: 'INACTIVE_ACCOUNT',
          message: 'APIアカウントが無効です。アカウントを確認してください。',
          quota: {
            limit: 80,
            used: 1,
            remaining: 79,
            resetAt: '2027-02-01T00:00:00.000Z',
            period: '2027-01',
          },
          upstreamStatus: 401,
          upstreamCode: 'inactive_user',
        }),
      }) as unknown as Response,
    )
    const provider = createAviationstackProvider({
      proxyUrl: 'https://proxy.example.com/api',
      fetchImpl: fetchMock,
      now: () => T0,
    })

    render(
      <FlightBoardScreen provider={provider} storage={new MemoryStorage()} />,
    )

    const errorPanel = await screen.findByTestId('board-error')
    expect(errorPanel).toHaveTextContent(
      'APIアカウントが無効です。アカウントを確認してください。',
    )
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('ERROR')
    const fullText = document.body.textContent ?? ''
    expect(fullText).not.toContain('access_key')
    expect(fullText).not.toContain('api.aviationstack.com')
    expect(fullText).not.toContain('proxy.example.com')
    expect(fullText).not.toContain('inactive_user')
  })

  it('keeps the 1-second JST clock separate from data fetching', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const { provider, fetchFlights } = createStaticProvider(
      false,
      [makeDemoRecord('departure')],
      [makeDemoRecord('arrival')],
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(screen.getByText('DM101')).toBeInTheDocument()
    expect(screen.getByTestId('jst-clock')).toHaveTextContent('09:00:00')
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await advanceTimersAsync(999)
    expect(screen.getByTestId('jst-clock')).toHaveTextContent('09:00:00')

    await advanceTimersAsync(1)
    expect(screen.getByTestId('jst-clock')).toHaveTextContent('09:00:01')

    await advanceTimersAsync(3000)
    expect(screen.getByTestId('jst-clock')).toHaveTextContent('09:00:04')
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(screen.getByText('DM101')).toBeInTheDocument()
  })

  it('transitions an open live board to STALE when the clock passes expiresAt without a fetch', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    // Fresh at T0 (age = TTL - 2s), so the snapshot expires at T0 + 2s.
    const fetchedAt = new Date(T0_MS - CACHE_TTL_MS + 2000).toISOString()
    const departures = [
      makeLiveRecord('departure', {
        flightId: 'dep-1',
        flightNumber: 'NH101',
        fetchedAt,
      }),
    ]
    const arrivals = [
      makeLiveRecord('arrival', {
        flightId: 'arr-1',
        flightNumber: 'NH201',
        fetchedAt,
      }),
    ]
    const { provider, fetchFlights } = createStaticProvider(
      true,
      departures,
      arrivals,
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('LIVE')
    expect(screen.getByTestId('board-status-badge')).toHaveAttribute(
      'data-status',
      'live',
    )

    // 1 second later the snapshot is still fresh.
    await advanceTimersAsync(1000)
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('LIVE')

    // At expiresAt the badge flips to STALE with no additional fetch.
    await advanceTimersAsync(1000)
    const badge = screen.getByTestId('board-status-badge')
    expect(badge).toHaveTextContent('STALE')
    expect(badge).toHaveAttribute('data-status', 'stale')
    expect(screen.queryByText('LIVE')).not.toBeInTheDocument()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(screen.getByText('NH101')).toBeInTheDocument()
  })

  it('refreshes the active direction on button click, highlights updated rows briefly, and clears the highlight', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const arrival = makeLiveRecord('arrival', {
      flightId: 'arr-1',
      flightNumber: 'NH201',
      fetchedAt: T0,
    })
    const departureV1 = makeLiveRecord('departure', {
      flightId: 'dep-1',
      flightNumber: 'NH101',
      gate: 'A1',
      status: 'Scheduled',
      estimatedTime: null,
      fetchedAt: T0,
    })
    const departureV2 = makeLiveRecord('departure', {
      flightId: 'dep-1',
      flightNumber: 'NH101',
      gate: 'A9',
      status: 'Delayed',
      estimatedTime: '2027-01-01T01:25:00.000Z',
      fetchedAt: new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString(),
    })

    let version = 0
    const { provider, fetchFlights } = createMockProvider(true, (direction) => {
      if (direction === 'arrival') {
        return [version === 0 ? arrival : { ...arrival, fetchedAt: new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString() }]
      }
      return version === 0 ? [departureV1] : [departureV2]
    })

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    const row = screen.getByTestId('flight-row-dep-1')
    expect(row).not.toHaveClass('flight-row-updated')
    expect(within(row).getByText('A1')).toBeInTheDocument()
    expect(screen.getByTestId('refresh-button')).toBeDisabled()

    // Cooldown (60s) elapses; the header button becomes available again.
    await advanceTimersAsync(MANUAL_COOLDOWN_MS)
    expect(screen.getByTestId('refresh-button')).not.toBeDisabled()

    version = 1
    // Header controls stay fixed Japanese even after language toggles.
    expect(screen.getByTestId('refresh-button')).toHaveTextContent(
      '出発を更新',
    )
    fireEvent.click(screen.getByTestId('refresh-button'))
    await flushPromises()

    // Only the active direction (departures) is fetched: 2 mount + 1 manual.
    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('departure')
    const updatedRow = screen.getByTestId('flight-row-dep-1')
    expect(updatedRow).toHaveClass('flight-row-updated')
    expect(updatedRow).toHaveAttribute('data-updated', 'true')
    expect(within(updatedRow).getByText('A9')).toBeInTheDocument()
    expect(within(updatedRow).getByText('Changed (was A1)')).toBeInTheDocument()
    expect(within(updatedRow).getByText('Delayed')).toBeInTheDocument()
    expect(within(updatedRow).getByText('Estimated 10:25')).toBeInTheDocument()

    // Highlight is short-lived.
    await advanceTimersAsync(ROW_HIGHLIGHT_MS + 1000)
    expect(screen.getByTestId('flight-row-dep-1')).not.toHaveClass(
      'flight-row-updated',
    )
    expect(fetchFlights).toHaveBeenCalledTimes(3)
  })

  it('refreshes only arrivals and preserves departures when the arrivals tab is active', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const departure = makeLiveRecord('departure', {
      flightId: 'dep-1',
      flightNumber: 'NH101',
      gate: 'A1',
      fetchedAt: T0,
    })
    let arrival = makeLiveRecord('arrival', {
      flightId: 'arr-1',
      flightNumber: 'NH201',
      gate: 'B1',
      fetchedAt: T0,
    })
    const { provider, fetchFlights } = createMockProvider(true, (direction) =>
      direction === 'departure' ? [departure] : [arrival],
    )
    const storage = new MemoryStorage()

    render(<FlightBoardScreen provider={provider} storage={storage} />)
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: /^到着$/ }))
    expect(screen.getByTestId('refresh-button')).toHaveTextContent(
      '到着を更新',
    )

    await advanceTimersAsync(MANUAL_COOLDOWN_MS)
    arrival = {
      ...arrival,
      gate: 'B9',
      fetchedAt: new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString(),
    }
    fireEvent.click(screen.getByTestId('refresh-button'))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('arrival')
    expect(screen.getByText('NH201')).toBeInTheDocument()
    expect(screen.getByText('B9')).toBeInTheDocument()
    // Only one local request was recorded for the per-direction refresh.
    expect(
      JSON.parse(storage.getItem(RATE_LIMIT_STORAGE_KEY) ?? '{}').count,
    ).toBe(3)

    // Departures snapshot is preserved (still shows the original gate).
    fireEvent.click(screen.getByRole('button', { name: /^出発$/ }))
    expect(screen.getByText('NH101')).toBeInTheDocument()
    expect(screen.getByText('A1')).toBeInTheDocument()
  })

  it('shows a disabled refresh button and per-direction helper text when quota is exhausted', async () => {
    const storage = new MemoryStorage()
    storage.setItem(
      RATE_LIMIT_STORAGE_KEY,
      JSON.stringify({
        month: getMonthKey(Date.now()),
        count: 80,
        lastManualFetchAt: null,
      }),
    )
    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure')],
      [makeLiveRecord('arrival')],
    )

    render(<FlightBoardScreen provider={provider} storage={storage} />)
    expect(await screen.findByTestId('board-empty')).toBeInTheDocument()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 80/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 0/80回',
    )
    const reason = screen.getByTestId('refresh-blocked-reason')
    expect(reason).toHaveTextContent(
      'リクエストの残りが0回のため更新できません（1回の更新に1回必要）',
    )
    expect(screen.getByTestId('board-status-badge')).not.toHaveTextContent('LIVE')
  })

  it('allows a per-direction refresh when only 1 local request remains', async () => {
    const storage = new MemoryStorage()
    storage.setItem(
      RATE_LIMIT_STORAGE_KEY,
      JSON.stringify({
        month: getMonthKey(Date.now()),
        count: 79,
        lastManualFetchAt: null,
      }),
    )
    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure')],
      [makeLiveRecord('arrival')],
    )

    render(<FlightBoardScreen provider={provider} storage={storage} />)
    expect(await screen.findByTestId('board-empty')).toBeInTheDocument()

    // Pair mount needs 2 requests, so it was blocked; per-direction needs 1.
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 79/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 1/80回',
    )
    const button = screen.getByTestId('refresh-button')
    expect(button).not.toBeDisabled()
    expect(button).toHaveTextContent('出発を更新')

    fireEvent.click(button)
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 80/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 0/80回',
    )
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
  })

  it('shows a disabled refresh button and cooldown helper text after an automatic mount fetch', async () => {
    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure')],
      [makeLiveRecord('arrival')],
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    expect(await screen.findByText('NH101')).toBeInTheDocument()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('LIVE')
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 2/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 78/80回',
    )
    const reason = screen.getByTestId('refresh-blocked-reason')
    expect(reason).toHaveTextContent(/クールダウン中です/)
    expect(reason).toHaveTextContent(/あと\d+秒後に更新できます/)
  })

  it('keeps previous data, shows STALE badge and an error banner when a refresh fails', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    let shouldFail = false
    const departure = makeLiveRecord('departure', {
      flightId: 'dep-1',
      flightNumber: 'NH101',
      gate: 'A1',
      fetchedAt: T0,
    })
    const arrival = makeLiveRecord('arrival', {
      flightId: 'arr-1',
      flightNumber: 'NH201',
      fetchedAt: T0,
    })
    const { provider, fetchFlights } = createMockProvider(true, (direction) => {
      if (shouldFail) throw new Error('proxy down')
      return direction === 'departure' ? [departure] : [arrival]
    })

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()
    expect(screen.getByText('NH101')).toBeInTheDocument()
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('LIVE')

    await advanceTimersAsync(MANUAL_COOLDOWN_MS)
    shouldFail = true
    fireEvent.click(screen.getByTestId('refresh-button'))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(screen.getByText('NH101')).toBeInTheDocument()
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('STALE')
    expect(screen.getByTestId('board-error-banner')).toHaveTextContent('ERROR')
    expect(screen.getByTestId('board-error-banner')).toHaveTextContent(
      'Refresh failed',
    )
    expect(screen.getByTestId('board-error-banner')).toHaveTextContent(
      'proxy down',
    )
    expect(screen.queryByTestId('board-error')).not.toBeInTheDocument()
    expect(screen.getByTestId('refresh-blocked-reason')).toHaveTextContent(
      /クールダウン中です/,
    )
  })

  it('shows server-backed monthly quota, JST next reset, basis, caveat, and source update time', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const sourceUpdatedAt = '2027-01-01T00:00:00.000Z'
    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure', { fetchedAt: T0, sourceUpdatedAt })],
      [makeLiveRecord('arrival', { fetchedAt: T0, sourceUpdatedAt })],
    )
    const quota = {
      limit: 80,
      used: 12,
      remaining: 68,
      // 2027-01-31T15:00:00Z = 2027-02-01 00:00 JST (next JST month start).
      resetAt: '2027-01-31T15:00:00.000Z',
      period: '2027-01',
      corrupted: false,
    }
    const getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<typeof quota> => quota,
    )
    provider.getQuota = getQuota

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(getQuota).toHaveBeenCalled()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    const quotaDisplay = screen.getByTestId('quota-display')
    expect(quotaDisplay).toHaveAttribute('data-quota-source', 'server')
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 12/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 68/80回',
    )
    expect(screen.getByTestId('quota-source')).toHaveTextContent(
      'サーバー管理',
    )
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年2月1日 00:00',
    )
    expect(screen.getByTestId('quota-reset-basis')).toHaveTextContent(
      'リセット基準: 毎月1日・日本時間',
    )
    expect(screen.getByTestId('quota-reset-caveat')).toHaveTextContent(
      'Aviationstack側の利用枠リセット日とは一致しない場合があります',
    )
    expect(document.body.textContent ?? '').not.toMatch(
      /ローリング|32日|rolling/i,
    )
    expect(screen.getByTestId('last-fetched')).toHaveTextContent(
      '最終取得: 2027-01-01 09:00',
    )
    expect(screen.getByTestId('source-updated-at')).toHaveTextContent(
      'データ提供元更新: 2027-01-01 09:00',
    )
    expect(screen.getByTestId('live-notice')).toHaveTextContent(
      'リアルタイム取得便（Aviationstackの取得範囲のみ・全便を網羅しません）',
    )
    expect(screen.queryByTestId('demo-notice')).not.toBeInTheDocument()
  })

  it('shows local fallback quota and computed next JST reset when server quota is unavailable', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const { provider } = createStaticProvider(
      true,
      [makeLiveRecord('departure', { fetchedAt: T0, sourceUpdatedAt: null })],
      [makeLiveRecord('arrival', { fetchedAt: T0, sourceUpdatedAt: null })],
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    const quotaDisplay = screen.getByTestId('quota-display')
    expect(quotaDisplay).toHaveAttribute('data-quota-source', 'local')
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 2/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 78/80回',
    )
    expect(screen.queryByTestId('quota-source')).not.toBeInTheDocument()
    // Local fallback resets at the next JST month start computed from the clock.
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年2月1日 00:00',
    )
    expect(screen.getByTestId('quota-reset-basis')).toHaveTextContent(
      'リセット基準: 毎月1日・日本時間',
    )
    expect(screen.getByTestId('quota-reset-caveat')).toHaveTextContent(
      'Aviationstack側の利用枠リセット日とは一致しない場合があります',
    )
    expect(screen.getByTestId('source-updated-at')).toHaveTextContent(
      'データ提供元更新: —',
    )
  })

  it('shows — for next reset when server quota is corrupt with resetAt null', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure', { fetchedAt: T0 })],
      [makeLiveRecord('arrival', { fetchedAt: T0 })],
    )
    const quota = {
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: null,
      period: '2027-01',
      corrupted: true,
    }
    provider.getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<typeof quota> => quota,
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'server',
    )
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 80/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 0/80回',
    )
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: —',
    )
  })

  it('blocks refresh and shows the server value when server quota is exhausted', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure', { fetchedAt: T0 })],
      [makeLiveRecord('arrival', { fetchedAt: T0 })],
    )
    const quota = {
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: '2027-01-31T15:00:00.000Z',
      period: '2027-01',
      corrupted: false,
    }
    provider.getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<typeof quota> => quota,
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('board-empty')).toBeInTheDocument()
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 80/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 0/80回',
    )
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'server',
    )
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年2月1日 00:00',
    )
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
    const reason = screen.getByTestId('refresh-blocked-reason')
    expect(reason).toHaveTextContent(
      'リクエストの残りが0回のため更新できません（1回の更新に1回必要）',
    )
  })

  it('uses active server remaining for per-direction gating and updates the display', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure', { fetchedAt: T0 })],
      [makeLiveRecord('arrival', { fetchedAt: T0 })],
    )
    let quota = {
      limit: 80,
      used: 79,
      remaining: 1,
      resetAt: '2027-01-31T15:00:00.000Z',
      period: '2027-01',
      corrupted: false,
    }
    const getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<typeof quota> => quota,
    )
    provider.getQuota = getQuota

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    // Mount pair refresh requires 2 requests: blocked with server remaining 1.
    expect(getQuota).toHaveBeenCalledTimes(1)
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 79/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 1/80回',
    )
    const button = screen.getByTestId('refresh-button')
    expect(button).not.toBeDisabled()
    expect(button).toHaveTextContent('出発を更新')

    quota = { ...quota, used: 80, remaining: 0 }
    fireEvent.click(button)
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(getQuota).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 80/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 0/80回',
    )
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
    expect(screen.getByTestId('refresh-blocked-reason')).toHaveTextContent(
      /残りが0回/,
    )
  })

  it('falls back to local quota when leftover server quota resetAt has passed', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const quota = {
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: new Date(T0_MS + 5000).toISOString(),
      period: '2027-01',
      corrupted: false,
    }
    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure', { fetchedAt: T0 })],
      [makeLiveRecord('arrival', { fetchedAt: T0 })],
    )
    provider.getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<typeof quota> => quota,
    )
    const storage = new MemoryStorage()

    render(<FlightBoardScreen provider={provider} storage={storage} />)
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 80/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 0/80回',
    )
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'server',
    )
    expect(screen.getByTestId('quota-source')).toHaveTextContent(
      'サーバー管理',
    )
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年1月1日 09:00',
    )
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
    expect(screen.getByTestId('refresh-blocked-reason')).toHaveTextContent(
      /残りが0回/,
    )

    // Clock passes resetAt: the server snapshot is stale, so re-evaluate it
    // against the clock and fall back to the local counter immediately.
    await advanceTimersAsync(5000)
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 0/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 80/80回',
    )
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'local',
    )
    expect(screen.queryByTestId('quota-source')).not.toBeInTheDocument()
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年2月1日 00:00',
    )
    expect(screen.getByTestId('refresh-button')).not.toBeDisabled()
    expect(
      screen.queryByTestId('refresh-blocked-reason'),
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('refresh-button'))
    await flushPromises()
    // The expired snapshot no longer blocks the per-direction refresh.
    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 1/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 79/80回',
    )
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'local',
    )
  })

  it('updates used/remaining and next reset across the JST month boundary using the local fallback', async () => {
    vi.useFakeTimers()
    // 2027-01-31 23:59:58 JST (still January in JST and UTC).
    vi.setSystemTime(new Date('2027-01-31T14:59:58.000Z'))
    const storage = new MemoryStorage()
    storage.setItem(
      RATE_LIMIT_STORAGE_KEY,
      JSON.stringify({
        month: '2027-01',
        count: 80,
        lastManualFetchAt: Date.parse('2027-01-31T14:00:00.000Z'),
      }),
    )
    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure')],
      [makeLiveRecord('arrival')],
    )

    render(<FlightBoardScreen provider={provider} storage={storage} />)
    await flushPromises()
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'local',
    )
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 80/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 0/80回',
    )
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年2月1日 00:00',
    )
    expect(screen.getByTestId('quota-reset-basis')).toHaveTextContent(
      'リセット基準: 毎月1日・日本時間',
    )
    expect(screen.getByTestId('quota-reset-caveat')).toHaveTextContent(
      'Aviationstack側の利用枠リセット日とは一致しない場合があります',
    )
    expect(screen.getByTestId('refresh-blocked-reason')).toBeInTheDocument()

    // 2027-01-31T15:00:00Z = 2027-02-01 00:00 JST -> new local month.
    await advanceTimersAsync(2000)
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'local',
    )
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 0/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 80/80回',
    )
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年3月1日 00:00',
    )
    expect(
      screen.queryByTestId('refresh-blocked-reason'),
    ).not.toBeInTheDocument()
  })

  it('drops an expired server quota snapshot at the JST month boundary and updates the display', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-31T14:59:58.000Z'))
    const { provider, fetchFlights } = createStaticProvider(
      true,
      [makeLiveRecord('departure')],
      [makeLiveRecord('arrival')],
    )
    const quota = {
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: '2027-01-31T15:00:00.000Z',
      period: '2027-01',
      corrupted: false,
    }
    provider.getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<typeof quota> => quota,
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'server',
    )
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 80/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 0/80回',
    )
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年2月1日 00:00',
    )
    expect(screen.getByTestId('quota-source')).toBeInTheDocument()

    // 2027-01-31T15:00:00Z = 2027-02-01 00:00 JST -> snapshot inactive.
    await advanceTimersAsync(2000)
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'local',
    )
    expect(screen.getByTestId('quota-used')).toHaveTextContent(
      '月間利用回数: 0/80回',
    )
    expect(screen.getByTestId('quota-remaining')).toHaveTextContent(
      '残り: 80/80回',
    )
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      '次回リセット: 2027年3月1日 00:00',
    )
    expect(screen.queryByTestId('quota-source')).not.toBeInTheDocument()
  })

  it('sorts visible rows: upcoming by time, completed/past below, unknown time last', async () => {
    vi.useFakeTimers()
    // 2027-01-01 11:00 JST
    vi.setSystemTime(new Date('2027-01-01T02:00:00.000Z'))

    const departures = [
      makeDemoRecord('departure', {
        flightId: 'dep-past',
        flightNumber: 'DM101',
        scheduledTime: '2027-01-01T01:00:00.000Z', // 10:00 JST (past)
      }),
      makeDemoRecord('departure', {
        flightId: 'dep-late',
        flightNumber: 'DM102',
        scheduledTime: '2027-01-01T04:00:00.000Z', // 13:00 JST
      }),
      makeDemoRecord('departure', {
        flightId: 'dep-unknown',
        flightNumber: 'DM103',
        scheduledTime: null,
        estimatedTime: null,
      }),
      makeDemoRecord('departure', {
        flightId: 'dep-departed',
        flightNumber: 'DM104',
        scheduledTime: '2027-01-01T05:00:00.000Z', // 14:00 JST, completed by status
        status: 'Departed',
      }),
      makeDemoRecord('departure', {
        flightId: 'dep-early',
        flightNumber: 'DM105',
        scheduledTime: '2027-01-01T03:00:00.000Z', // 12:00 JST
      }),
    ]
    const { provider } = createStaticProvider(false, departures, [
      makeDemoRecord('arrival'),
    ])

    render(
      <FlightBoardScreen provider={provider} storage={new MemoryStorage()} />,
    )
    await flushPromises()

    expect(visibleRowIds()).toEqual([
      'dep-early',
      'dep-late',
      'dep-past',
      'dep-departed',
      'dep-unknown',
    ])
  })

  it('keeps time order when route filters and local search are applied', async () => {
    vi.useFakeTimers()
    // 2027-01-01 11:00 JST
    vi.setSystemTime(new Date('2027-01-01T02:00:00.000Z'))

    const departures = [
      makeDemoRecord('departure', {
        flightId: 'dep-dom-late',
        flightNumber: 'NH103',
        destination: 'ITM',
        domesticOrInternational: 'domestic',
        scheduledTime: '2027-01-01T04:00:00.000Z', // 13:00 JST
      }),
      makeDemoRecord('departure', {
        flightId: 'dep-intl-mid',
        flightNumber: 'NH105',
        destination: 'JFK',
        domesticOrInternational: 'international',
        scheduledTime: '2027-01-01T03:30:00.000Z', // 12:30 JST
      }),
      makeDemoRecord('departure', {
        flightId: 'dep-dom-early',
        flightNumber: 'NH101',
        destination: 'ITM',
        domesticOrInternational: 'domestic',
        scheduledTime: '2027-01-01T03:00:00.000Z', // 12:00 JST
      }),
    ]
    const { provider, fetchFlights } = createStaticProvider(false, departures, [
      makeDemoRecord('arrival'),
    ])

    render(
      <FlightBoardScreen provider={provider} storage={new MemoryStorage()} />,
    )
    await flushPromises()
    expect(visibleRowIds()).toEqual([
      'dep-dom-early',
      'dep-intl-mid',
      'dep-dom-late',
    ])
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: /^国内線$/ }))
    expect(visibleRowIds()).toEqual(['dep-dom-early', 'dep-dom-late'])
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: /^国際線$/ }))
    expect(visibleRowIds()).toEqual(['dep-intl-mid'])
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: /^すべて$/ }))
    expect(visibleRowIds()).toEqual([
      'dep-dom-early',
      'dep-intl-mid',
      'dep-dom-late',
    ])

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'NH10' },
    })
    expect(visibleRowIds()).toEqual([
      'dep-dom-early',
      'dep-intl-mid',
      'dep-dom-late',
    ])
    expect(fetchFlights).toHaveBeenCalledTimes(2)
  })

  it('re-sorts rows after a refresh changes a flight to delayed (mock provider only)', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const dep1v1 = makeLiveRecord('departure', {
      flightId: 'dep-1',
      flightNumber: 'NH101',
      scheduledTime: '2027-01-01T01:00:00.000Z', // 10:00 JST
      estimatedTime: null,
      status: 'Scheduled',
      fetchedAt: T0,
    })
    const dep2 = makeLiveRecord('departure', {
      flightId: 'dep-2',
      flightNumber: 'NH102',
      scheduledTime: '2027-01-01T01:30:00.000Z', // 10:30 JST
      estimatedTime: null,
      status: 'Scheduled',
      fetchedAt: T0,
    })
    const dep1v2 = makeLiveRecord('departure', {
      flightId: 'dep-1',
      flightNumber: 'NH101',
      scheduledTime: '2027-01-01T01:00:00.000Z', // 10:00 JST
      estimatedTime: '2027-01-01T02:00:00.000Z', // 11:00 JST after delay
      status: 'Delayed',
      fetchedAt: new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString(),
    })
    const arrival = makeLiveRecord('arrival', {
      flightId: 'arr-1',
      flightNumber: 'NH201',
      scheduledTime: '2027-01-01T01:20:00.000Z',
      fetchedAt: T0,
    })

    let refreshed = false
    const { provider, fetchFlights } = createMockProvider(true, (direction) => {
      if (direction === 'arrival') return [arrival]
      return refreshed ? [dep1v2, dep2] : [dep1v1, dep2]
    })

    render(
      <FlightBoardScreen provider={provider} storage={new MemoryStorage()} />,
    )
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(visibleRowIds()).toEqual(['dep-1', 'dep-2'])

    await advanceTimersAsync(MANUAL_COOLDOWN_MS)
    refreshed = true
    fireEvent.click(screen.getByTestId('refresh-button'))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('departure')
    expect(visibleRowIds()).toEqual(['dep-2', 'dep-1'])
    expect(screen.getByTestId('flight-row-dep-1')).toHaveTextContent('Delayed')
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('moves a flight below upcoming rows when the 1s JST clock passes its time without fetching', async () => {
    vi.useFakeTimers()
    // 2027-01-01 10:59:58 JST
    vi.setSystemTime(new Date('2027-01-01T01:59:58.000Z'))

    const departures = [
      makeDemoRecord('departure', {
        flightId: 'dep-leaving-soon',
        flightNumber: 'DM101',
        scheduledTime: '2027-01-01T02:00:00.000Z', // 11:00:00 JST
      }),
      makeDemoRecord('departure', {
        flightId: 'dep-later',
        flightNumber: 'DM102',
        scheduledTime: '2027-01-01T02:30:00.000Z', // 11:30 JST
      }),
    ]
    const { provider, fetchFlights } = createStaticProvider(false, departures, [
      makeDemoRecord('arrival'),
    ])

    render(
      <FlightBoardScreen provider={provider} storage={new MemoryStorage()} />,
    )
    await flushPromises()
    expect(visibleRowIds()).toEqual(['dep-leaving-soon', 'dep-later'])

    // 10:59:59 JST — still upcoming.
    await advanceTimersAsync(1000)
    expect(visibleRowIds()).toEqual(['dep-leaving-soon', 'dep-later'])

    // 11:00:01 JST — effective time is now in the past, so it drops below.
    await advanceTimersAsync(2000)
    expect(visibleRowIds()).toEqual(['dep-later', 'dep-leaving-soon'])
    expect(fetchFlights).toHaveBeenCalledTimes(2)
  })
})

describe('FlightBoardScreen official Haneda source', () => {
  it('shows the official notice, hides Aviationstack quota UI, and refreshes without quota/cooldown blocking', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))
    const storage = new MemoryStorage()
    // Exhausted quota + active cooldown must not matter for the official source.
    storage.setItem(
      RATE_LIMIT_STORAGE_KEY,
      JSON.stringify({
        month: getMonthKey(T0_MS),
        count: 80,
        lastManualFetchAt: T0_MS,
      }),
    )

    const departure = makeRecord('departure', {
      flightId: 'official-dep-1',
      source: 'haneda-official',
      fetchedAt: T0,
      sourceUpdatedAt: T0,
      destination: 'WKJ',
      destinationNameJa: '稚内',
      destinationNameEn: 'Wakkanai',
      scheduledTime: '2027-01-01T01:30:00.000Z',
      codeshareText: 'ANA NH900',
      remarks: '機材点検',
    })
    const arrival = makeRecord('arrival', {
      flightId: 'official-arr-1',
      source: 'haneda-official',
      fetchedAt: T0,
      sourceUpdatedAt: T0,
      origin: 'WKJ',
      originNameJa: '稚内',
      originNameEn: 'Wakkanai',
    })
    const { provider, fetchFlights } = createOfficialProvider((direction) =>
      direction === 'departure' ? [departure] : [arrival],
    )

    render(<FlightBoardScreen provider={provider} storage={storage} />)
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    const root = screen.getByTestId('flight-board-screen')
    expect(root).toHaveAttribute('data-mode', 'live')
    expect(root).toHaveAttribute('data-provider', 'haneda-official')
    expect(screen.getByTestId('board-status-badge')).toHaveTextContent('LIVE')

    const notice = screen.getByTestId('live-notice')
    expect(notice).toHaveTextContent(
      '羽田空港公式サイトの運行情報を表示しています',
    )
    expect(notice).toHaveAttribute('data-source', 'haneda-official')
    expect(screen.queryByText(/Aviationstack/)).not.toBeInTheDocument()

    expect(screen.queryByTestId('quota-display')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quota-used')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quota-remaining')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quota-reset')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quota-reset-basis')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quota-reset-caveat')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quota-source')).not.toBeInTheDocument()
    expect(
      screen.queryByTestId('refresh-blocked-reason'),
    ).not.toBeInTheDocument()

    expect(screen.getByTestId('last-fetched')).toHaveTextContent(
      '最終取得: 2027-01-01 09:00',
    )
    expect(screen.getByTestId('source-updated-at')).toHaveTextContent(
      'データ提供元更新: 2027-01-01 09:00',
    )

    const refreshButton = screen.getByTestId('refresh-button')
    expect(refreshButton).toHaveTextContent('出発を更新')
    expect(refreshButton).not.toBeDisabled()
    fireEvent.click(refreshButton)
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('departure')

    // Local quota / cooldown storage is untouched.
    expect(JSON.parse(storage.getItem(RATE_LIMIT_STORAGE_KEY) ?? '{}')).toEqual({
      month: getMonthKey(T0_MS),
      count: 80,
      lastManualFetchAt: T0_MS,
    })
    // Official records are cached under v3 with optional label fields.
    const cache = JSON.parse(storage.getItem(CACHE_KEY) ?? '{}')
    expect(cache.version).toBe(3)
    expect(cache.departure.records[0].source).toBe('haneda-official')
    expect(cache.departure.records[0].destinationNameJa).toBe('稚内')
  })

  it('prefers official localized airport names in the table/modal and labels the official source in both languages', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))

    const departure = makeRecord('departure', {
      flightId: 'official-names-dep',
      flightNumber: 'NH4911',
      source: 'haneda-official',
      fetchedAt: T0,
      sourceUpdatedAt: T0,
      origin: 'HND',
      destination: 'WKJ',
      originNameJa: '東京・羽田',
      originNameEn: 'Tokyo Haneda',
      destinationNameJa: '稚内',
      destinationNameEn: 'Wakkanai',
    })
    const arrival = makeRecord('arrival', {
      flightId: 'official-names-arr',
      flightNumber: 'NH4912',
      source: 'haneda-official',
      fetchedAt: T0,
      sourceUpdatedAt: T0,
      origin: 'WKJ',
      destination: 'HND',
      originNameJa: '稚内',
      originNameEn: 'Wakkanai',
      destinationNameJa: '東京・羽田',
      destinationNameEn: 'Tokyo Haneda',
    })
    const { provider } = createOfficialProvider((direction) =>
      direction === 'departure' ? [departure] : [arrival],
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    // English table uses the official English name field.
    const rowEn = screen.getByTestId('flight-row-official-names-dep')
    expect(rowEn.querySelector('.fb-airport-code')).toHaveTextContent('WKJ')
    expect(rowEn.querySelector('.fb-airport-en')).toHaveTextContent('Wakkanai')

    fireEvent.click(rowEn)
    expect(screen.getByTestId('detail-origin')).toHaveTextContent(
      'HND (Tokyo Haneda)',
    )
    expect(screen.getByTestId('detail-destination')).toHaveTextContent(
      'WKJ (Wakkanai)',
    )
    expect(screen.getByTestId('detail-source')).toHaveTextContent(
      'LIVE (official Haneda Airport website)',
    )

    // 6s: language switches to Japanese for the table/modal, header stays fixed Japanese.
    await advanceTimersAsync(6000)
    expect(screen.getByTestId('live-notice')).toHaveTextContent(
      '羽田空港公式サイトの運行情報を表示しています',
    )
    expect(screen.getByTestId('detail-origin')).toHaveTextContent(
      'HND (東京・羽田)',
    )
    expect(screen.getByTestId('detail-destination')).toHaveTextContent(
      'WKJ (稚内)',
    )
    expect(screen.getByTestId('detail-source')).toHaveTextContent(
      'LIVE（羽田空港公式サイト）',
    )

    fireEvent.click(screen.getByTestId('flight-detail-close'))
    const rowJa = screen.getByTestId('flight-row-official-names-dep')
    expect(rowJa.querySelector('.fb-airport-code')).toHaveTextContent('WKJ')
    expect(rowJa.querySelector('.fb-airport-en')).toHaveTextContent('稚内')
    expect(rowJa.querySelector('.fb-airport-en')).not.toHaveTextContent(
      'Wakkanai',
    )

    // Arrival row prefers the origin name fields in Japanese.
    fireEvent.click(screen.getByRole('button', { name: /^到着$/ }))
    const arrivalRowJa = screen.getByTestId('flight-row-official-names-arr')
    expect(arrivalRowJa.querySelector('.fb-airport-code')).toHaveTextContent(
      'WKJ',
    )
    expect(arrivalRowJa.querySelector('.fb-airport-en')).toHaveTextContent(
      '稚内',
    )
  })

  it('sorts and formats official ISO times in JST', async () => {
    vi.useFakeTimers()
    // 2027-01-02 09:00 JST
    vi.setSystemTime(new Date('2027-01-02T00:00:00.000Z'))
    const fetchedAt = '2027-01-02T00:00:00.000Z'

    const past = makeRecord('departure', {
      flightId: 'official-past',
      flightNumber: 'NH0500',
      source: 'haneda-official',
      fetchedAt,
      sourceUpdatedAt: fetchedAt,
      scheduledTime: '2027-01-01T23:05:00.000Z', // 08:05 JST
      status: 'Departed',
    })
    const soon = makeRecord('departure', {
      flightId: 'official-soon',
      flightNumber: 'NH0501',
      source: 'haneda-official',
      fetchedAt,
      sourceUpdatedAt: fetchedAt,
      scheduledTime: '2027-01-02T00:30:00.000Z', // 09:30 JST
      status: 'Scheduled',
    })
    const delayed = makeRecord('departure', {
      flightId: 'official-delayed',
      flightNumber: 'NH0502',
      source: 'haneda-official',
      fetchedAt,
      sourceUpdatedAt: fetchedAt,
      scheduledTime: '2027-01-02T00:40:00.000Z', // 09:40 JST
      estimatedTime: '2027-01-02T00:55:00.000Z', // 09:55 JST
      status: 'Delayed',
    })
    const later = makeRecord('departure', {
      flightId: 'official-later',
      flightNumber: 'NH0503',
      source: 'haneda-official',
      fetchedAt,
      sourceUpdatedAt: fetchedAt,
      scheduledTime: '2027-01-02T01:15:00.000Z', // 10:15 JST
      status: 'Scheduled',
    })
    const arrival = makeRecord('arrival', {
      flightId: 'official-arr-iso',
      source: 'haneda-official',
      fetchedAt,
      sourceUpdatedAt: fetchedAt,
      scheduledTime: '2027-01-02T01:00:00.000Z',
      status: 'Scheduled',
    })
    const { provider } = createOfficialProvider((direction) =>
      direction === 'departure'
        ? [past, later, delayed, soon]
        : [arrival],
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(visibleRowIds()).toEqual([
      'official-soon',
      'official-delayed',
      'official-later',
      'official-past',
    ])
    const timeText = (id: string) =>
      screen.getByTestId(`flight-row-${id}`).querySelector('.fb-time-main')
        ?.textContent
    expect(timeText('official-soon')).toBe('09:30')
    expect(timeText('official-delayed')).toBe('09:40')
    expect(timeText('official-later')).toBe('10:15')
    expect(timeText('official-past')).toBe('08:05')
    expect(screen.getByTestId('flight-row-official-delayed')).toHaveTextContent(
      'Estimated 09:55',
    )
  })
})

describe('FlightBoardScreen language cycle', () => {
  function useFakeBoardClock() {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(T0))
  }

  function demoBoard() {
    const departure = makeDemoRecord('departure', {
      flightId: 'lang-dep-1',
      flightNumber: 'DM101',
      destination: 'ITM',
    })
    const arrival = makeDemoRecord('arrival', {
      flightId: 'lang-arr-1',
      flightNumber: 'DM201',
      origin: 'ITM',
    })
    return createStaticProvider(false, [departure], [arrival])
  }

  it('keeps header, filters, and result summary in fixed Japanese while table copy cycles English -> Japanese -> English', async () => {
    useFakeBoardClock()
    const { provider, fetchFlights } = demoBoard()
    const onBack = vi.fn()
    render(
      <FlightBoardScreen
        provider={provider}
        storage={new MemoryStorage()}
        onBack={onBack}
      />,
    )
    await flushPromises()

    const expectFixedControlsJapanese = () => {
      expect(screen.getByText('羽田空港')).toBeInTheDocument()
      expect(screen.getByText('東京国際空港')).toBeInTheDocument()
      expect(screen.queryByText('HANEDA AIRPORT')).not.toBeInTheDocument()
      expect(
        screen.queryByText('TOKYO INTERNATIONAL AIRPORT'),
      ).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: /戻る/ })).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: /Back/ }),
      ).not.toBeInTheDocument()
      expect(screen.getByTestId('direction-departure')).toHaveTextContent(
        '出発',
      )
      expect(screen.getByTestId('direction-arrival')).toHaveTextContent(
        '到着',
      )
      expect(screen.queryByText('DEPARTURES')).not.toBeInTheDocument()
      expect(screen.queryByText('ARRIVALS')).not.toBeInTheDocument()
      expect(screen.getByTestId('filter-all')).toHaveTextContent('すべて')
      expect(screen.getByTestId('filter-domestic')).toHaveTextContent('国内線')
      expect(screen.getByTestId('filter-international')).toHaveTextContent(
        '国際線',
      )
      expect(screen.queryByText('ALL')).not.toBeInTheDocument()
      expect(
        screen.getByRole('region', { name: '表示切替と検索' }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('group', { name: '出発・到着の切替' }),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('group', { name: '国内・国際の絞り込み' }),
      ).toBeInTheDocument()
      expect(screen.getByLabelText('検索')).toBeInTheDocument()
      expect(screen.getByRole('searchbox')).toHaveAttribute(
        'placeholder',
        '便名・航空会社・行先・ステータス',
      )
      expect(
        document.querySelector('.fb-iata')?.getAttribute('aria-label'),
      ).toBe('空港コード HND')
      expect(
        screen.getByTestId('jst-clock').getAttribute('aria-label'),
      ).toMatch(/^現在時刻 \d{2}:\d{2}:\d{2} JST$/)
      expect(screen.getByTestId('demo-notice')).toHaveTextContent(
        'DEMO表示：実在の運航情報ではありません',
      )
      expect(screen.getByTestId('refresh-button')).toHaveTextContent(
        '出発を更新',
      )
      expect(screen.getByTestId('quota-display')).toHaveTextContent(
        'DEMO（通信なし）',
      )
      expect(screen.getByTestId('result-count')).toHaveTextContent(
        '表示中 1 件 / 全 1 件',
      )
    }

    expectFixedControlsJapanese()

    // Initial table copy is English.
    expect(
      screen.getByRole('region', { name: 'Flight list' }),
    ).toBeInTheDocument()
    expect(document.querySelector('caption')?.textContent).toBe(
      'Haneda Airport departures',
    )
    expect(screen.getByTestId('flight-row-lang-dep-1')).toHaveAttribute(
      'title',
      'Click to show flight details',
    )
    expect(
      screen.getAllByRole('columnheader').map((th) => th.textContent),
    ).toEqual([
      'TIME',
      'DESTINATION',
      'AIRLINE',
      'FLIGHT',
      'CODESHARE',
      'TERMINAL',
      'GATE',
      'INFORMATION',
    ])
    expect(screen.queryByText('時刻')).not.toBeInTheDocument()
    expect(screen.getByTestId('flight-row-lang-dep-1')).toHaveTextContent(
      'Scheduled',
    )
    expect(screen.getByTestId('flight-row-lang-dep-1')).toHaveTextContent(
      'DOMESTIC',
    )
    expect(screen.getByTestId('flight-row-lang-dep-1')).toHaveTextContent(
      'Osaka',
    )
    expect(document.querySelector('.fb-footer')).toHaveTextContent(
      'All times are shown in Japan Standard Time (Asia/Tokyo).',
    )
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    // 5999ms: table still English, fixed controls still Japanese.
    await advanceTimersAsync(5999)
    expectFixedControlsJapanese()
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')

    // 6s: table switches to Japanese, fixed controls stay Japanese.
    await advanceTimersAsync(1)
    expectFixedControlsJapanese()
    expect(
      screen.getByRole('region', { name: '便一覧' }),
    ).toBeInTheDocument()
    expect(document.querySelector('caption')?.textContent).toBe(
      '羽田空港 出発便一覧',
    )
    expect(screen.getByTestId('flight-row-lang-dep-1')).toHaveAttribute(
      'title',
      'クリックで便の詳細を表示',
    )
    expect(
      screen.getAllByRole('columnheader').map((th) => th.textContent),
    ).toEqual([
      '時刻',
      '行先',
      '航空会社',
      '便名',
      'コードシェア便',
      'ターミナル',
      '搭乗口',
      '運航情報',
    ])
    expect(screen.queryByText('TIME')).not.toBeInTheDocument()
    const rowJa = screen.getByTestId('flight-row-lang-dep-1')
    expect(rowJa).toHaveTextContent('定刻')
    expect(rowJa).not.toHaveTextContent('Scheduled')
    expect(rowJa).toHaveTextContent('国内線')
    expect(rowJa).not.toHaveTextContent('DOMESTIC')
    expect(rowJa).toHaveTextContent('大阪')
    expect(rowJa).not.toHaveTextContent('Osaka')
    expect(rowJa.querySelector('.fb-airport-code')).toHaveTextContent('ITM')
    expect(rowJa.querySelector('.fb-time-main')).toHaveTextContent('10:00')
    expect(rowJa.querySelector('.fb-flight-number')).toHaveTextContent('DM101')
    expect(document.querySelector('.fb-footer')).toHaveTextContent(
      '全時刻は日本時間 (Asia/Tokyo) 表示です。',
    )
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    // 12s: table back to English, fixed controls stay Japanese.
    await advanceTimersAsync(6000)
    expectFixedControlsJapanese()
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')
    expect(document.querySelector('caption')?.textContent).toBe(
      'Haneda Airport departures',
    )
    const rowEn = screen.getByTestId('flight-row-lang-dep-1')
    expect(rowEn).toHaveTextContent('Scheduled')
    expect(rowEn).toHaveTextContent('DOMESTIC')
    expect(rowEn).toHaveTextContent('Osaka')
    expect(rowEn).not.toHaveTextContent('定刻')
    expect(document.querySelector('.fb-footer')).toHaveTextContent(
      'All times are shown in Japan Standard Time (Asia/Tokyo).',
    )

    // 18s: table switches to Japanese again (cycle repeats).
    await advanceTimersAsync(6000)
    expectFixedControlsJapanese()
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('時刻')

    // 24s: table switches back to English again.
    await advanceTimersAsync(6000)
    expectFixedControlsJapanese()
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')
    expect(fetchFlights).toHaveBeenCalledTimes(2)
  })

  it('shows raw Aviationstack 08:05+00:00 as 08:05 JST past and upcoming 09:30 at the top when now is 09:00 JST', async () => {
    vi.useFakeTimers()
    // 2027-01-02 09:00 JST = 2027-01-02T00:00:00.000Z
    vi.setSystemTime(new Date('2027-01-02T00:00:00.000Z'))

    const rawFlights = [
      {
        flight_date: '2027-01-02',
        flight_status: 'scheduled',
        departure: {
          airport: 'Tokyo Haneda',
          iata: 'HND',
          terminal: '1',
          gate: 'A1',
          scheduled: '2027-01-02T08:05:00+00:00',
          estimated: '2027-01-02T08:05:00+00:00',
        },
        arrival: { iata: 'ITM' },
        airline: { name: 'All Nippon Airways', iata: 'NH' },
        flight: { number: '101', iata: 'NH101' },
      },
      {
        flight_date: '2027-01-02',
        flight_status: 'scheduled',
        departure: {
          airport: 'Tokyo Haneda',
          iata: 'HND',
          terminal: '1',
          gate: 'A2',
          scheduled: '2027-01-02T09:30:00+00:00',
          estimated: '2027-01-02T09:30:00+00:00',
        },
        arrival: { iata: 'CTS' },
        airline: { name: 'All Nippon Airways', iata: 'NH' },
        flight: { number: '102', iata: 'NH102' },
      },
    ]
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: vi.fn().mockResolvedValue({ data: rawFlights }),
    } as unknown as Response)
    const provider = createAviationstackProvider({
      proxyUrl: 'https://proxy.example.com/api',
      fetchImpl: fetchMock,
    })

    render(
      <FlightBoardScreen provider={provider} storage={new MemoryStorage()} />,
    )
    await flushPromises()

    const rows = screen
      .getAllByTestId(/^flight-row-/)
      .map((row) => row.getAttribute('data-flight-id') ?? '')
    expect(rows).toHaveLength(2)
    // Upcoming 09:30 is at the top; 08:05 is in the past group below.
    expect(rows[0]).toContain('NH102')
    expect(rows[1]).toContain('NH101')

    const upcomingRow = screen
      .getAllByTestId(/^flight-row-/)[0]
    const pastRow = screen.getAllByTestId(/^flight-row-/)[1]
    expect(upcomingRow.querySelector('.fb-time-main')).toHaveTextContent('09:30')
    expect(pastRow.querySelector('.fb-time-main')).toHaveTextContent('08:05')
    expect(upcomingRow).not.toHaveTextContent('18:30')
    expect(pastRow).not.toHaveTextContent('17:05')
  })

  it('localizes departure sublabels, gate change, headers, tooltip, and modal while keeping values identical', async () => {
    useFakeBoardClock()
    const departure = makeDemoRecord('departure', {
      flightId: 'departure-detail-1',
      flightNumber: 'DM405',
      airlineName: 'DEMO AIR',
      airlineCode: 'DM',
      codeshareText: 'DEMO SHARE AD777',
      origin: 'HND',
      destination: 'ITM',
      domesticOrInternational: 'domestic',
      scheduledTime: '2027-01-01T01:00:00.000Z', // 10:00 JST
      estimatedTime: '2027-01-01T01:20:00.000Z', // 10:20 JST
      actualTime: '2027-01-01T01:10:00.000Z', // 10:10 JST
      terminal: '2',
      gate: 'A2',
      gateChangedFrom: 'A1',
      status: 'Delayed',
      remarks: 'DEMO REMARK',
      source: 'demo',
    })
    const { provider } = createStaticProvider(false, [departure], [
      makeDemoRecord('arrival'),
    ])
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    const row = screen.getByTestId('flight-row-departure-detail-1')
    expect(row.querySelector('.fb-time-main')).toHaveTextContent('10:00')
    expect(row.querySelector('.fb-time-actual')).toHaveTextContent(
      'Actual 10:10',
    )
    expect(row.querySelector('.fb-time-estimated')).toHaveTextContent(
      'Estimated 10:20',
    )
    expect(row.querySelector('.fb-airport-code')).toHaveTextContent('ITM')
    expect(row.querySelector('.fb-airport-en')).toHaveTextContent('Osaka')
    expect(row.querySelector('.fb-route-tag')).toHaveTextContent('DOMESTIC')
    expect(row.querySelector('.fb-gate-changed')).toHaveTextContent(
      'Changed (was A1)',
    )
    expect(row.querySelector('.fb-gate')).toHaveTextContent('A2')
    expect(row.querySelector('.fb-status-label')).toHaveTextContent('Delayed')

    await advanceTimersAsync(6000)
    const rowJa = screen.getByTestId('flight-row-departure-detail-1')
    expect(rowJa.querySelector('.fb-time-main')).toHaveTextContent('10:00')
    expect(rowJa.querySelector('.fb-time-actual')).toHaveTextContent(
      '実績 10:10',
    )
    expect(rowJa.querySelector('.fb-time-estimated')).toHaveTextContent(
      '推定 10:20',
    )
    expect(rowJa.querySelector('.fb-airport-code')).toHaveTextContent('ITM')
    expect(rowJa.querySelector('.fb-airport-en')).toHaveTextContent('大阪')
    expect(rowJa.querySelector('.fb-route-tag')).toHaveTextContent('国内線')
    expect(rowJa.querySelector('.fb-gate-changed')).toHaveTextContent(
      '変更（旧 A1）',
    )
    expect(rowJa.querySelector('.fb-gate')).toHaveTextContent('A2')
    expect(rowJa.querySelector('.fb-status-label')).toHaveTextContent('遅延')
    expect(rowJa.querySelector('.fb-flight-number')).toHaveTextContent('DM405')
    expect(rowJa.querySelector('.fb-codeshare')).toHaveTextContent(
      'DEMO SHARE AD777',
    )
    expect(rowJa.querySelector('.fb-terminal')).toHaveTextContent('2')
    expect(rowJa).toHaveAttribute('title', 'クリックで便の詳細を表示')

    // Modal opened in Japanese.
    fireEvent.click(rowJa)
    let dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('便詳細')
    expect(screen.getByTestId('detail-flightNumber')).toHaveTextContent('DM405')
    expect(screen.getByTestId('detail-airlineName')).toHaveTextContent(
      'DEMO AIR',
    )
    expect(screen.getByTestId('detail-airlineCode')).toHaveTextContent('DM')
    expect(screen.getByTestId('detail-codeshareText')).toHaveTextContent(
      'DEMO SHARE AD777',
    )
    expect(screen.getByTestId('detail-direction')).toHaveTextContent('出発')
    expect(screen.getByTestId('detail-routeType')).toHaveTextContent('国内線')
    expect(screen.getByTestId('detail-origin')).toHaveTextContent('HND (東京)')
    expect(screen.getByTestId('detail-destination')).toHaveTextContent(
      'ITM (大阪)',
    )
    expect(screen.getByTestId('detail-status')).toHaveTextContent('遅延')
    expect(screen.getByTestId('detail-scheduledTime')).toHaveTextContent('10:00')
    expect(screen.getByTestId('detail-estimatedTime')).toHaveTextContent('10:20')
    expect(screen.getByTestId('detail-actualTime')).toHaveTextContent('10:10')
    expect(screen.getByTestId('detail-terminal')).toHaveTextContent('2')
    expect(screen.getByTestId('detail-gate')).toHaveTextContent('A2')
    expect(screen.getByTestId('detail-gate')).toHaveTextContent('（旧: A1）')
    expect(screen.getByTestId('detail-source')).toHaveTextContent(
      'DEMO（架空のサンプルデータ）',
    )
    expect(within(dialog).getByText('便名')).toBeInTheDocument()
    expect(within(dialog).getByText('搭乗口')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '閉じる' }),
    ).toBeInTheDocument()

    // Switching language while modal is open updates labels only.
    await advanceTimersAsync(6000)
    dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Flight details')
    expect(screen.getByTestId('detail-direction')).toHaveTextContent(
      'DEPARTURES',
    )
    expect(screen.getByTestId('detail-routeType')).toHaveTextContent('DOMESTIC')
    expect(screen.getByTestId('detail-origin')).toHaveTextContent(
      'HND (Tokyo)',
    )
    expect(screen.getByTestId('detail-destination')).toHaveTextContent(
      'ITM (Osaka)',
    )
    expect(screen.getByTestId('detail-status')).toHaveTextContent('Delayed')
    expect(screen.getByTestId('detail-flightNumber')).toHaveTextContent('DM405')
    expect(screen.getByTestId('detail-scheduledTime')).toHaveTextContent('10:00')
    expect(screen.getByTestId('detail-estimatedTime')).toHaveTextContent('10:20')
    expect(screen.getByTestId('detail-actualTime')).toHaveTextContent('10:10')
    expect(screen.getByTestId('detail-terminal')).toHaveTextContent('2')
    expect(screen.getByTestId('detail-gate')).toHaveTextContent('A2')
    expect(screen.getByTestId('detail-gate')).toHaveTextContent('(was: A1)')
    expect(screen.getByTestId('detail-source')).toHaveTextContent(
      'DEMO (fictional sample data)',
    )
    expect(within(dialog).getByText('Flight number')).toBeInTheDocument()
    expect(within(dialog).getByText('Gate')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('flight-detail-close'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('switches arrival columns and labels between English and Japanese', async () => {
    useFakeBoardClock()
    const arrival = makeDemoRecord('arrival', {
      flightId: 'arrival-lang-1',
      flightNumber: 'DM501',
      origin: 'ITM',
      destination: 'HND',
      scheduledTime: '2027-01-01T01:00:00.000Z', // 10:00 JST
      estimatedTime: '2027-01-01T01:30:00.000Z', // 10:30 JST
      status: 'Delayed',
      remarks: 'ARRIVAL DATA',
      terminal: '1',
      gate: 'B11',
    })
    const { provider, fetchFlights } = createStaticProvider(
      false,
      [makeDemoRecord('departure')],
      [arrival],
    )
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    fireEvent.click(screen.getByTestId('direction-arrival'))
    expect(
      screen.getAllByRole('columnheader').map((th) => th.textContent),
    ).toEqual([
      'SCHEDULED',
      'ESTIMATED',
      'ORIGIN',
      'AIRLINE',
      'FLIGHT',
      'CODESHARE',
      'TERMINAL',
      'GATE',
      'REMARKS',
      'STATUS',
    ])
    expect(document.querySelector('caption')?.textContent).toBe(
      'Haneda Airport arrivals',
    )
    let row = screen.getByTestId('flight-row-arrival-lang-1')
    expect(row.querySelector('.fb-airport-code')).toHaveTextContent('ITM')
    expect(row.querySelector('.fb-airport-en')).toHaveTextContent('Osaka')
    expect(row.querySelector('.fb-route-tag')).toHaveTextContent('DOMESTIC')
    expect(row.querySelector('.fb-status-label')).toHaveTextContent('Delayed')
    expect(row.querySelector('.fb-cell-scheduled')).toHaveTextContent('10:00')
    expect(row.querySelector('.fb-cell-estimated')).toHaveTextContent('10:30')
    expect(row).toHaveTextContent('DM501')
    expect(row).toHaveTextContent('B11')
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await advanceTimersAsync(6000)
    expect(
      screen.getAllByRole('columnheader').map((th) => th.textContent),
    ).toEqual([
      '定刻',
      '推定時刻',
      '出発地',
      '航空会社',
      '便名',
      'コードシェア便',
      'ターミナル',
      '搭乗口',
      '備考',
      '到着状況',
    ])
    expect(document.querySelector('caption')?.textContent).toBe(
      '羽田空港 到着便一覧',
    )
    expect(screen.getByTestId('direction-arrival')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    row = screen.getByTestId('flight-row-arrival-lang-1')
    expect(row.querySelector('.fb-airport-code')).toHaveTextContent('ITM')
    expect(row.querySelector('.fb-airport-en')).toHaveTextContent('大阪')
    expect(row.querySelector('.fb-route-tag')).toHaveTextContent('国内線')
    expect(row.querySelector('.fb-status-label')).toHaveTextContent('遅延')
    expect(row.querySelector('.fb-cell-scheduled')).toHaveTextContent('10:00')
    expect(row.querySelector('.fb-cell-estimated')).toHaveTextContent('10:30')
    expect(row).toHaveTextContent('DM501')
    expect(row).toHaveTextContent('B11')
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await advanceTimersAsync(6000)
    expect(
      screen.getAllByRole('columnheader').map((th) => th.textContent),
    ).toEqual([
      'SCHEDULED',
      'ESTIMATED',
      'ORIGIN',
      'AIRLINE',
      'FLIGHT',
      'CODESHARE',
      'TERMINAL',
      'GATE',
      'REMARKS',
      'STATUS',
    ])
    expect(screen.getByTestId('flight-row-arrival-lang-1')).toHaveTextContent(
      'Osaka',
    )
  })

  it('keeps the language timer running across data refresh without resetting it', async () => {
    useFakeBoardClock()
    let version = 0
    const { provider, fetchFlights } = createMockProvider(false, (direction) => {
      if (direction === 'departure') {
        return [
          makeDemoRecord('departure', {
            flightId: 'refresh-dep',
            flightNumber: version === 0 ? 'DM601' : 'DM602',
            destination: 'ITM',
            ...(version === 0
              ? {}
              : {
                  status: 'Delayed' as const,
                  estimatedTime: '2027-01-01T02:00:00.000Z', // 11:00 JST
                }),
          }),
        ]
      }
      return [
        makeDemoRecord('arrival', {
          flightId: 'refresh-arr',
          flightNumber: 'DM701',
          origin: 'ITM',
        }),
      ]
    })
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')

    // 4s into the 6s English stage: data refreshes without any language change.
    await advanceTimersAsync(4000)
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')
    version = 1
    fireEvent.click(screen.getByTestId('refresh-button'))
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(screen.getByTestId('flight-row-refresh-dep')).toHaveTextContent(
      'DM602',
    )
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')

    // 2s later (6s from mount) the original interval still fires: Japanese.
    await advanceTimersAsync(2000)
    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('時刻')
    expect(screen.getByTestId('flight-row-refresh-dep')).toHaveTextContent(
      'DM602',
    )
    expect(screen.getByTestId('flight-row-refresh-dep')).toHaveTextContent(
      '遅延',
    )
    expect(screen.getByTestId('flight-row-refresh-dep')).toHaveTextContent(
      '推定 11:00',
    )

    await advanceTimersAsync(6000)
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')
    expect(fetchFlights).toHaveBeenCalledTimes(3)
  })

  it('keeps the active language through search and route filter changes', async () => {
    useFakeBoardClock()
    const departures = [
      makeDemoRecord('departure', {
        flightId: 'persist-dom-1',
        flightNumber: 'DM101',
        destination: 'ITM',
        domesticOrInternational: 'domestic',
      }),
      makeDemoRecord('departure', {
        flightId: 'persist-intl-1',
        flightNumber: 'DM105',
        destination: 'JFK',
        domesticOrInternational: 'international',
      }),
    ]
    const { provider, fetchFlights } = createStaticProvider(
      false,
      departures,
      [makeDemoRecord('arrival')],
    )
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    const searchbox = screen.getByRole('searchbox')
    fireEvent.change(searchbox, { target: { value: 'DM' } })
    fireEvent.click(screen.getByTestId('filter-domestic'))
    expect(visibleRowIds()).toEqual(['persist-dom-1'])
    expect(searchbox).toHaveValue('DM')
    expect(screen.getByTestId('filter-domestic')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByTestId('result-count')).toHaveTextContent(
      '表示中 1 件 / 全 2 件',
    )
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await advanceTimersAsync(6000)
    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('DM')
    expect(screen.getByTestId('filter-domestic')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByTestId('filter-domestic')).toHaveTextContent('国内線')
    expect(screen.getByTestId('filter-international')).toHaveTextContent(
      '国際線',
    )
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('時刻')
    expect(visibleRowIds()).toEqual(['persist-dom-1'])
    expect(screen.getByTestId('result-count')).toHaveTextContent(
      '表示中 1 件 / 全 2 件',
    )
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await advanceTimersAsync(6000)
    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toHaveValue('DM')
    expect(screen.getByTestId('filter-domestic')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')
    expect(visibleRowIds()).toEqual(['persist-dom-1'])
    expect(screen.getByTestId('result-count')).toHaveTextContent(
      '表示中 1 件 / 全 2 件',
    )
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    // Clearing search while English persists filter state after another cycle.
    fireEvent.click(screen.getByTestId('search-clear'))
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(visibleRowIds()).toEqual(['persist-dom-1'])
    await advanceTimersAsync(6000)
    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    expect(screen.getByTestId('filter-domestic')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('時刻')
    expect(visibleRowIds()).toEqual(['persist-dom-1'])
  })

  it('does not duplicate the language interval on re-renders or refresh', async () => {
    useFakeBoardClock()
    const { provider } = demoBoard()
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()
    const timersAtMount = vi.getTimerCount()

    // Re-render via local UI state changes while halfway through EN stage.
    await advanceTimersAsync(3000)
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'DM10' },
    })
    fireEvent.click(screen.getByTestId('filter-domestic'))
    expect(vi.getTimerCount()).toBe(timersAtMount)
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')

    // Exactly one switch at 6s (duplicate timers would toggle twice or early).
    await advanceTimersAsync(3000)
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('時刻')
    expect(vi.getTimerCount()).toBe(timersAtMount)

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'DM101' },
    })
    expect(vi.getTimerCount()).toBe(timersAtMount)
    await advanceTimersAsync(5999)
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('時刻')
    await advanceTimersAsync(1)
    expect(
      screen.getAllByRole('columnheader')[0].textContent,
    ).toBe('TIME')
    expect(vi.getTimerCount()).toBe(timersAtMount)
  })

  it('stops the language timer on unmount without errors', async () => {
    useFakeBoardClock()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { provider, fetchFlights } = demoBoard()
    const { unmount } = render(
      <FlightBoardScreen provider={provider} storage={new MemoryStorage()} />,
    )
    await flushPromises()
    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    expect(vi.getTimerCount()).toBeGreaterThan(0)

    unmount()
    expect(vi.getTimerCount()).toBe(0)
    await act(async () => {
      vi.advanceTimersByTime(18000)
    })
    expect(consoleError).not.toHaveBeenCalled()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('flight-board-screen')).not.toBeInTheDocument()
  })

  it('keeps times, flight numbers, gates, and other data values identical across languages', async () => {
    useFakeBoardClock()
    const departure = makeDemoRecord('departure', {
      flightId: 'values-dep-1',
      flightNumber: 'DM901',
      airlineName: 'DATA AIRLINE',
      airlineCode: 'D9',
      codeshareText: 'DATA SHARE D900',
      origin: 'HND',
      destination: 'ITM',
      domesticOrInternational: 'domestic',
      scheduledTime: '2027-01-01T01:00:00.000Z', // 10:00
      estimatedTime: '2027-01-01T01:20:00.000Z', // 10:20
      actualTime: '2027-01-01T01:10:00.000Z', // 10:10
      terminal: '2',
      gate: 'A9',
      status: 'Delayed',
      remarks: 'DATA REMARK',
      source: 'demo',
      sourceUpdatedAt: '2027-01-01T00:00:00.000Z',
    })
    const { provider } = createStaticProvider(false, [departure], [
      makeDemoRecord('arrival'),
    ])
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    const rowSelectors = [
      '.fb-time-main',
      '.fb-flight-number',
      '.fb-gate',
      '.fb-terminal',
      '.fb-codeshare',
      '.fb-airline-name',
      '.fb-airline-code-badge',
      '.fb-remarks',
      '.fb-airport-code',
    ]
    const row = screen.getByTestId('flight-row-values-dep-1')
    const beforeRow = rowSelectors.map(
      (selector) => row.querySelector(selector)?.textContent,
    )
    const beforeActualDigits =
      row.querySelector('.fb-time-actual')?.textContent?.match(/\d{2}:\d{2}/)?.[0]
    const beforeEstimatedDigits =
      row.querySelector('.fb-time-estimated')?.textContent?.match(
        /\d{2}:\d{2}/,
      )?.[0]
    const lastFetchedDigits =
      screen
        .getByTestId('last-fetched')
        .textContent?.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)?.[0] ?? ''
    const sourceUpdatedDigits =
      screen
        .getByTestId('source-updated-at')
        .textContent?.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)?.[0] ?? ''

    // Open modal in English and capture data field values.
    fireEvent.click(row)
    let dialog = screen.getByRole('dialog')
    const modalSelectors = [
      'detail-flightNumber',
      'detail-airlineName',
      'detail-airlineCode',
      'detail-codeshareText',
      'detail-flightDate',
      'detail-scheduledTime',
      'detail-estimatedTime',
      'detail-actualTime',
      'detail-terminal',
      'detail-gate',
      'detail-remarks',
      'detail-fetchedAt',
      'detail-sourceUpdatedAt',
      'detail-flightId',
    ]
    const beforeModal = modalSelectors.map(
      (testId) => within(dialog).getByTestId(testId).textContent,
    )
    expect(beforeModal[0]).toBe('DM901')
    expect(beforeModal[5]).toBe('10:00')
    expect(beforeModal[6]).toBe('10:20')
    expect(beforeModal[7]).toBe('10:10')
    expect(beforeModal[9]).toBe('A9')

    await advanceTimersAsync(6000)
    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    const rowJa = screen.getByTestId('flight-row-values-dep-1')
    expect(
      rowSelectors.map(
        (selector) => rowJa.querySelector(selector)?.textContent,
      ),
    ).toEqual(beforeRow)
    expect(
      rowJa.querySelector('.fb-time-actual')?.textContent?.match(/\d{2}:\d{2}/)?.[0],
    ).toBe(beforeActualDigits)
    expect(
      rowJa
        .querySelector('.fb-time-estimated')
        ?.textContent?.match(/\d{2}:\d{2}/)?.[0],
    ).toBe(beforeEstimatedDigits)
    expect(beforeActualDigits).toBe('10:10')
    expect(beforeEstimatedDigits).toBe('10:20')
    expect(
      screen
        .getByTestId('last-fetched')
        .textContent?.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)?.[0],
    ).toBe(lastFetchedDigits)
    expect(
      screen
        .getByTestId('source-updated-at')
        .textContent?.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)?.[0],
    ).toBe(sourceUpdatedDigits)
    expect(lastFetchedDigits).toBe('2027-01-01 09:00')

    dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('便詳細')
    const afterModal = modalSelectors.map(
      (testId) => within(dialog).getByTestId(testId).textContent,
    )
    expect(afterModal).toEqual(beforeModal)
    expect(within(dialog).getByTestId('detail-status')).toHaveTextContent('遅延')
    expect(within(dialog).getByTestId('detail-routeType')).toHaveTextContent(
      '国内線',
    )
    expect(screen.getByTestId('result-count')).toHaveTextContent('1')
  })

  it('never invents a translation for untranslated or unknown cities', async () => {
    useFakeBoardClock()
    const departures = [
      makeDemoRecord('departure', {
        flightId: 'dep-bzn',
        flightNumber: 'DM811',
        destination: 'BZN',
        domesticOrInternational: 'international',
      }),
      makeDemoRecord('departure', {
        flightId: 'dep-zzz',
        flightNumber: 'DM812',
        destination: 'ZZZ',
        domesticOrInternational: 'domestic',
      }),
    ]
    const { provider } = createStaticProvider(false, departures, [
      makeDemoRecord('arrival'),
    ])
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    const bznRow = screen.getByTestId('flight-row-dep-bzn')
    const zzzRow = screen.getByTestId('flight-row-dep-zzz')
    expect(bznRow.querySelector('.fb-airport-code')).toHaveTextContent('BZN')
    expect(bznRow.querySelector('.fb-airport-en')).toHaveTextContent('Bozeman')
    expect(zzzRow.querySelector('.fb-airport-code')).toHaveTextContent('ZZZ')
    expect(zzzRow.querySelector('.fb-airport-en')).toBeNull()

    await advanceTimersAsync(6000)
    expect(screen.getByText('羽田空港')).toBeInTheDocument()
    const bznRowJa = screen.getByTestId('flight-row-dep-bzn')
    const zzzRowJa = screen.getByTestId('flight-row-dep-zzz')
    expect(bznRowJa.querySelector('.fb-airport-code')).toHaveTextContent('BZN')
    // BZN has an English-only entry (ja: null): fall back to English.
    expect(bznRowJa.querySelector('.fb-airport-en')).toHaveTextContent(
      'Bozeman',
    )
    expect(bznRowJa.querySelector('.fb-route-tag')).toHaveTextContent('国際線')
    // Unknown code keeps only the raw code, no invented Japanese name.
    expect(zzzRowJa.querySelector('.fb-airport-code')).toHaveTextContent('ZZZ')
    expect(zzzRowJa.querySelector('.fb-airport-en')).toBeNull()
    expect(zzzRowJa.querySelector('.fb-route-tag')).toHaveTextContent('国内線')

    fireEvent.click(bznRowJa)
    expect(screen.getByTestId('detail-destination')).toHaveTextContent(
      'BZN (Bozeman)',
    )
    fireEvent.click(screen.getByTestId('flight-detail-close'))
    fireEvent.click(zzzRowJa)
    expect(screen.getByTestId('detail-destination').textContent).toBe('ZZZ')
    fireEvent.click(screen.getByTestId('flight-detail-close'))
  })

  it('applies the language crossfade class only to translated text elements', async () => {
    useFakeBoardClock()
    const departure = makeDemoRecord('departure', {
      flightId: 'fade-dep-1',
      flightNumber: 'DM951',
      destination: 'ITM',
      scheduledTime: '2027-01-01T01:00:00.000Z',
      estimatedTime: '2027-01-01T01:20:00.000Z',
      actualTime: '2027-01-01T01:10:00.000Z',
      gate: 'A2',
      gateChangedFrom: 'A1',
      terminal: '2',
      codeshareText: 'DEMO SHARE AD951',
      status: 'Delayed',
      remarks: 'DATA REMARK',
    })
    const { provider } = createStaticProvider(false, [departure], [
      makeDemoRecord('arrival'),
    ])
    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    // Translated elements are wrapped for the crossfade.
    expect(document.querySelector('.fb-airport-name .fb-lang-fade')).not.toBeNull()
    expect(document.querySelector('.fb-airport-sub .fb-lang-fade')).not.toBeNull()
    expect(document.querySelector('.fb-clock-label .fb-lang-fade')).not.toBeNull()
    expect(document.querySelectorAll('.fb-toggle-label.fb-lang-fade')).toHaveLength(2)
    expect(document.querySelectorAll('.fb-filter-label.fb-lang-fade')).toHaveLength(3)
    expect(document.querySelectorAll('.fb-th-label.fb-lang-fade')).toHaveLength(8)
    expect(document.querySelector('.fb-refresh-button .fb-lang-fade')).not.toBeNull()
    expect(document.querySelector('.fb-result-summary .fb-lang-fade')).not.toBeNull()
    expect(document.querySelector('.fb-footer .fb-lang-fade')).not.toBeNull()

    const row = screen.getByTestId('flight-row-fade-dep-1')
    expect(row.querySelector('.fb-airport-en')).toHaveClass('fb-lang-fade')
    expect(row.querySelector('.fb-route-tag')).toHaveClass('fb-lang-fade')
    expect(row.querySelector('.fb-status-label')).toHaveClass('fb-lang-fade')
    expect(row.querySelector('.fb-gate-changed')).toHaveClass('fb-lang-fade')
    expect(row.querySelector('.fb-time-actual')).toHaveClass('fb-lang-fade')
    expect(row.querySelector('.fb-time-estimated')).toHaveClass('fb-lang-fade')

    // Data values never carry the language crossfade class.
    for (const selector of [
      '.fb-time-main',
      '.fb-flight-number',
      '.fb-gate',
      '.fb-terminal',
      '.fb-codeshare',
      '.fb-airline-name',
      '.fb-airline-code-badge',
      '.fb-airport-code',
    ]) {
      expect(row.querySelector(selector)).not.toHaveClass('fb-lang-fade')
    }

    const titleNode = document.querySelector(
      '.fb-airport-name .fb-lang-fade',
    )
    const tableHeaderNode = document.querySelector('.fb-th-label')
    fireEvent.click(row)
    const dialog = screen.getByRole('dialog')
    expect(
      dialog.querySelector('.fb-modal-title .fb-lang-fade'),
    ).not.toBeNull()
    expect(dialog.querySelectorAll('dt .fb-lang-fade').length).toBeGreaterThan(
      0,
    )
    for (const testId of [
      'detail-flightNumber',
      'detail-scheduledTime',
      'detail-estimatedTime',
      'detail-actualTime',
      'detail-terminal',
    ]) {
      expect(
        within(dialog).getByTestId(testId).querySelector('.fb-lang-fade'),
      ).toBeNull()
    }
    // The gate value itself is untouched; only its translated change note fades.
    const modalGate = within(dialog).getByTestId('detail-gate')
    expect(modalGate.firstChild?.textContent).toBe('A2')
    expect(modalGate.querySelector('.fb-detail-gate-change')).toHaveClass(
      'fb-lang-fade',
    )

    // Fixed Japanese header does not remount or change on language switch.
    // The table header keyed wrapper remounts so the animation restarts.
    await advanceTimersAsync(6000)
    expect(
      document.querySelector('.fb-airport-name .fb-lang-fade'),
    ).toBe(titleNode)
    expect(titleNode).toHaveTextContent('羽田空港')
    const nextTableHeaderNode = document.querySelector('.fb-th-label')
    expect(nextTableHeaderNode).not.toBe(tableHeaderNode)
    expect(nextTableHeaderNode).toHaveTextContent('時刻')
  })
})
