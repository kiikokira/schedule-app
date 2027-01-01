import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FlightBoardScreen, { ROW_HIGHLIGHT_MS } from './FlightBoardScreen'
import { CACHE_TTL_MS } from './services/cache'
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
    expect(screen.getAllByText('DEMO表示：実在の運航情報ではありません').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('live-notice')).not.toBeInTheDocument()
    expect(screen.getByTestId('refresh-button')).toHaveTextContent('出発を更新')

    expect(screen.getByText('HANEDA AIRPORT')).toBeInTheDocument()
    expect(screen.getByText('TOKYO INTERNATIONAL AIRPORT')).toBeInTheDocument()
    expect(screen.getByText('HND')).toBeInTheDocument()
    expect(screen.getByTestId('jst-clock')).toHaveTextContent(/^\d{2}:\d{2}:\d{2}$/)
    expect(screen.getByTestId('last-fetched')).toHaveTextContent(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
    expect(screen.getByTestId('source-updated-at')).toHaveTextContent(
      'データ提供元更新: —',
    )
    expect(screen.getByTestId('quota-display')).toHaveTextContent('DEMO（通信なし）')

    const departureButton = screen.getByRole('button', { name: /DEPARTURES/ })
    expect(departureButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /ARRIVALS/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByRole('button', { name: /ALL/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: /DOMESTIC/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByRole('searchbox')).toHaveValue('')

    const headers = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent ?? '')
    expect(headers).toHaveLength(8)
    expect(headers[0]).toMatch(/TIME.*予定\/変更後/)
    expect(headers[1]).toMatch(/DESTINATION.*行先/)
    expect(headers[2]).toMatch(/AIRLINE.*航空会社/)
    expect(headers[3]).toMatch(/FLIGHT.*便名/)
    expect(headers[4]).toMatch(/CODESHARE.*コードシェア便/)
    expect(headers[5]).toMatch(/TERMINAL.*ターミナル/)
    expect(headers[6]).toMatch(/GATE.*ゲート/)
    expect(headers[7]).toMatch(/INFORMATION.*案内/)
    expect(screen.getByText('TIME')).toBeInTheDocument()
    expect(screen.getByText('CODESHARE')).toBeInTheDocument()
    expect(screen.getByText('コードシェア便')).toBeInTheDocument()
    expect(screen.getByText('予定/変更後')).toBeInTheDocument()
    expect(screen.getAllByText('10:00').length).toBeGreaterThan(0)
    expect(screen.queryByText('DM201')).not.toBeInTheDocument()
    expect(screen.getByText('DEMOコードシェア AD901')).toBeInTheDocument()
    // Missing codeshare is rendered with the shared missing-value glyph.
    const firstRow = screen.getByTestId('flight-row-demo-dep-1')
    const codeshareCell = firstRow.querySelector('.fb-cell-codeshare')
    expect(codeshareCell).not.toBeNull()
    expect(codeshareCell).toHaveTextContent('—')
    expect(screen.getByTestId('result-count')).toHaveTextContent('表示中 2 件 / 全 2 件')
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

    fireEvent.click(screen.getByRole('button', { name: /ARRIVALS/ }))
    expect(screen.getByText('ORIGIN')).toBeInTheDocument()
    const arrivalHeaders = screen
      .getAllByRole('columnheader')
      .map((header) => header.textContent ?? '')
    expect(arrivalHeaders).toHaveLength(10)
    expect(arrivalHeaders[0]).toMatch(/SCHEDULED.*定刻/)
    expect(arrivalHeaders[1]).toMatch(/ESTIMATED.*推定時刻/)
    expect(arrivalHeaders[2]).toMatch(/ORIGIN.*出発地/)
    expect(arrivalHeaders[3]).toMatch(/AIRLINE.*航空会社/)
    expect(arrivalHeaders[4]).toMatch(/FLIGHT.*便名/)
    expect(arrivalHeaders[5]).toMatch(/CODESHARE.*コードシェア便/)
    expect(arrivalHeaders[6]).toMatch(/TERMINAL.*ターミナル/)
    expect(arrivalHeaders[7]).toMatch(/GATE.*ゲート/)
    expect(arrivalHeaders[8]).toMatch(/REMARKS.*備考/)
    expect(arrivalHeaders[9]).toMatch(/STATUS.*到着状況/)
    expect(screen.getByText('DM201')).toBeInTheDocument()
    expect(screen.queryByText('DM101')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /ARRIVALS/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    fireEvent.click(screen.getByRole('button', { name: /DOMESTIC/ }))
    expect(screen.getByText('DM201')).toBeInTheDocument()
    expect(screen.queryByText('DM205')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /DOMESTIC/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )

    fireEvent.click(screen.getByRole('button', { name: /INTERNATIONAL/ }))
    expect(screen.getByText('DM205')).toBeInTheDocument()
    expect(screen.queryByText('DM201')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /ALL/ }))
    expect(screen.getByText('DM201')).toBeInTheDocument()
    expect(screen.getByText('DM205')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /DEPARTURES/ }))
    expect(screen.getByText('DM101')).toBeInTheDocument()
    expect(screen.getByText('DM105')).toBeInTheDocument()
    expect(screen.getByText('DESTINATION')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /DOMESTIC/ }))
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
    expect(within(firstRow).getByText('定刻').closest('.fb-status')).toHaveClass(
      'fb-status-normal',
    )
    expect(within(firstRow).getByText('国内')).toBeInTheDocument()

    const cancelledRow = screen.getByTestId('flight-row-demo-dep-2')
    expect(
      within(cancelledRow).getByText('欠航').closest('.fb-status'),
    ).toHaveClass('fb-status-danger')
    expect(within(cancelledRow).getAllByText('—').length).toBeGreaterThanOrEqual(2)

    const delayedRow = screen.getByTestId('flight-row-demo-dep-3')
    expect(
      within(delayedRow).getByText('遅延').closest('.fb-status'),
    ).toHaveClass('fb-status-warning')
    expect(within(delayedRow).getByText('予想 11:00')).toHaveClass('fb-time-estimated')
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
    expect(within(dialog).getByText('便詳細')).toBeInTheDocument()
    expect(screen.getByTestId('detail-flightNumber')).toHaveTextContent('DM101')
    expect(screen.getByTestId('detail-airlineName')).toHaveTextContent('DEMO AIR')
    expect(screen.getByTestId('detail-airlineCode')).toHaveTextContent('DM')
    expect(screen.getByTestId('detail-codeshareText')).toHaveTextContent(
      'DEMOコードシェア DM900',
    )
    expect(screen.getByTestId('detail-origin')).toHaveTextContent('HND')
    expect(screen.getByTestId('detail-destination')).toHaveTextContent('JFK')
    expect(screen.getByTestId('detail-routeType')).toHaveTextContent('国際線')
    expect(screen.getByTestId('detail-direction')).toHaveTextContent('出発')
    expect(screen.getByTestId('detail-status')).toHaveTextContent('遅延')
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
    fireEvent.click(within(dialog).getByText('便詳細'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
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

    fireEvent.click(screen.getByRole('button', { name: /ARRIVALS/ }))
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
    expect(screen.queryByTestId('board-empty')).not.toBeInTheDocument()
    expect(screen.queryByTestId('board-error')).not.toBeInTheDocument()

    await act(async () => {
      deferredDeparture.resolve([])
      deferredArrival.resolve([])
      await Promise.resolve()
    })
    expect(await screen.findByTestId('board-empty')).toBeInTheDocument()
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
    expect(screen.getByTestId('refresh-button')).toHaveTextContent('出発を更新')
    fireEvent.click(screen.getByTestId('refresh-button'))
    await flushPromises()

    // Only the active direction (departures) is fetched: 2 mount + 1 manual.
    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('departure')
    const updatedRow = screen.getByTestId('flight-row-dep-1')
    expect(updatedRow).toHaveClass('flight-row-updated')
    expect(updatedRow).toHaveAttribute('data-updated', 'true')
    expect(within(updatedRow).getByText('A9')).toBeInTheDocument()
    expect(within(updatedRow).getByText('変更（旧 A1）')).toBeInTheDocument()
    expect(within(updatedRow).getByText('遅延')).toBeInTheDocument()
    expect(within(updatedRow).getByText('予想 10:25')).toBeInTheDocument()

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

    fireEvent.click(screen.getByRole('button', { name: /ARRIVALS/ }))
    expect(screen.getByTestId('refresh-button')).toHaveTextContent('到着を更新')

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
    fireEvent.click(screen.getByRole('button', { name: /DEPARTURES/ }))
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
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 0/80回')
    const reason = screen.getByTestId('refresh-blocked-reason')
    expect(reason).toHaveTextContent(/残りが0回のため更新できません/)
    expect(reason).toHaveTextContent(/1回の更新に1回必要/)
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
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 1/80回')
    const button = screen.getByTestId('refresh-button')
    expect(button).not.toBeDisabled()
    expect(button).toHaveTextContent('出発を更新')

    fireEvent.click(button)
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 0/80回')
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
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 78/80回')
    const reason = screen.getByTestId('refresh-blocked-reason')
    expect(reason).toHaveTextContent(/クールダウン中/)
    expect(reason).toHaveTextContent(/秒後に更新できます/)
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
      'proxy down',
    )
    expect(screen.queryByTestId('board-error')).not.toBeInTheDocument()
    expect(screen.getByTestId('refresh-blocked-reason')).toHaveTextContent(
      /クールダウン中/,
    )
  })

  it('shows server-backed quota, JST reset date, and source update time separately', async () => {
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
      resetAt: '2027-02-16T12:00:00.000Z',
      period: null,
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
    expect(quotaDisplay).toHaveTextContent('残り 68/80回')
    expect(quotaDisplay).toHaveAttribute('data-quota-source', 'server')
    expect(screen.getByTestId('quota-source')).toHaveTextContent('サーバー管理')
    // Reset date comes from server resetAt (rolling expiry, not month start).
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      'リセット: 2027/02/16',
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

  it('shows — for reset when server resetAt is unavailable and when sourceUpdatedAt is null', async () => {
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
    expect(quotaDisplay).toHaveTextContent('残り 78/80回')
    expect(quotaDisplay).toHaveAttribute('data-quota-source', 'local')
    expect(screen.queryByTestId('quota-source')).not.toBeInTheDocument()
    // No monthly fallback: local-only quota has no server resetAt -> —.
    expect(screen.getByTestId('quota-reset')).toHaveTextContent('リセット: —')
    expect(screen.getByTestId('source-updated-at')).toHaveTextContent(
      'データ提供元更新: —',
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
      resetAt: '2027-02-16T12:00:00.000Z',
      period: null,
      corrupted: false,
    }
    provider.getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<typeof quota> => quota,
    )

    render(<FlightBoardScreen provider={provider} storage={new MemoryStorage()} />)
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(screen.getByTestId('board-empty')).toBeInTheDocument()
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 0/80回')
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'server',
    )
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
    const reason = screen.getByTestId('refresh-blocked-reason')
    expect(reason).toHaveTextContent(/残りが0回のため更新できません/)
    expect(reason).toHaveTextContent(/1回の更新に1回必要/)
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
      resetAt: '2027-02-16T12:00:00.000Z',
      period: null,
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
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 1/80回')
    const button = screen.getByTestId('refresh-button')
    expect(button).not.toBeDisabled()
    expect(button).toHaveTextContent('出発を更新')

    quota = { ...quota, used: 80, remaining: 0 }
    fireEvent.click(button)
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(getQuota).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 0/80回')
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
    expect(screen.getByTestId('refresh-blocked-reason')).toHaveTextContent(
      /残りが0回のため更新できません/,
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
      period: null,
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
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 0/80回')
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'server',
    )
    expect(screen.getByTestId('quota-source')).toHaveTextContent('サーバー管理')
    expect(screen.getByTestId('quota-reset')).toHaveTextContent(
      'リセット: 2027/01/01',
    )
    expect(screen.getByTestId('refresh-button')).toBeDisabled()
    expect(screen.getByTestId('refresh-blocked-reason')).toHaveTextContent(
      /残りが0回のため更新できません/,
    )

    // Clock passes resetAt: the server snapshot is stale, so re-evaluate it
    // against the clock and fall back to the local counter immediately.
    await advanceTimersAsync(5000)
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 80/80回')
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'local',
    )
    expect(screen.queryByTestId('quota-source')).not.toBeInTheDocument()
    expect(screen.getByTestId('quota-reset')).toHaveTextContent('リセット: —')
    expect(screen.getByTestId('refresh-button')).not.toBeDisabled()
    expect(
      screen.queryByTestId('refresh-blocked-reason'),
    ).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('refresh-button'))
    await flushPromises()
    // The expired snapshot no longer blocks the per-direction refresh.
    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(screen.getByTestId('quota-display')).toHaveTextContent('残り 79/80回')
    expect(screen.getByTestId('quota-display')).toHaveAttribute(
      'data-quota-source',
      'local',
    )
  })
})
