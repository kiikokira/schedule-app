import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import BoardFilters, { type RouteFilter } from './components/BoardFilters'
import FlightBoardHeader from './components/FlightBoardHeader'
import FlightBoardTable from './components/FlightBoardTable'
import FlightDetailModal from './components/FlightDetailModal'
import {
  REQUESTS_PER_DIRECTION,
  isServerQuotaActive,
  resolveFlightBoardStatus,
  useFlightBoard,
} from './hooks/useFlightBoard'
import { useClock } from './hooks/useClock'
import { diffFlights } from './services/diff'
import {
  MONTHLY_LIMIT,
  cooldownRemainingMs,
  remainingQuota,
} from './services/rateLimit'
import { filterFlights } from './services/search'
import type {
  FlightDataProvider,
  FlightDirection,
  FlightRecord,
} from './types/flight'
import './flightBoard.css'

/** How long refreshed rows keep the short highlight animation class. */
export const ROW_HIGHLIGHT_MS = 2500

export interface FlightBoardScreenProps {
  onBack?: () => void
  /**
   * Optional dependency injection for tests / embedding. Production usage
   * passes only `onBack` and lets the hook pick provider, storage, and clock.
   */
  provider?: FlightDataProvider
  storage?: Storage | null
  now?: () => number
  autoRefresh?: boolean
  isVisible?: () => boolean
}

export function FlightBoardScreen({
  onBack,
  provider,
  storage,
  now,
  autoRefresh,
  isVisible,
}: FlightBoardScreenProps) {
  const clock = useClock()
  const board = useFlightBoard({
    provider,
    storage,
    now,
    autoRefresh,
    isVisible,
  })

  // Effective status is evaluated against the 1-second clock so an open live
  // board flips from LIVE to STALE at expiresAt without any fetch.
  const effectiveStatus = resolveFlightBoardStatus(board, clock.getTime())

  const [direction, setDirection] = useState<FlightDirection>('departure')
  const [routeFilter, setRouteFilter] = useState<RouteFilter>('all')
  const [searchText, setSearchText] = useState('')
  const [selectedFlight, setSelectedFlight] = useState<FlightRecord | null>(
    null,
  )

  // Short highlight for rows whose compared fields changed after a refresh.
  const previousFlightsRef = useRef<FlightRecord[]>([])
  const highlightTimerRef = useRef<number | null>(null)
  const [updatedIds, setUpdatedIds] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  )

  useEffect(() => {
    const nextFlights = [...board.departures, ...board.arrivals]
    const previousFlights = previousFlightsRef.current
    previousFlightsRef.current = nextFlights

    // First load is not an "update"; do not flash every row on initial load.
    if (previousFlights.length === 0) return

    const { updatedIds: changedIds } = diffFlights(previousFlights, nextFlights)
    if (changedIds.length === 0) return

    setUpdatedIds(new Set(changedIds))
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setUpdatedIds(new Set())
      highlightTimerRef.current = null
    }, ROW_HIGHLIGHT_MS)
  }, [board.departures, board.arrivals])

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
        highlightTimerRef.current = null
      }
    }
  }, [])

  const activeFlights =
    direction === 'departure' ? board.departures : board.arrivals

  const filteredFlights = useMemo(
    () =>
      filterFlights(activeFlights, {
        text: searchText,
        domesticOrInternational: routeFilter,
        direction,
      }),
    [activeFlights, searchText, routeFilter, direction],
  )

  const nowMs = clock.getTime()
  const cooldownMs =
    board.mode === 'live' ? cooldownRemainingMs(nowMs, storage) : 0

  // Server quota is authoritative only while its resetAt is in the future.
  // Re-evaluate against the 1s clock so an expired snapshot (e.g. remaining 0
  // with resetAt now passed) falls back to the local counter instead of
  // trapping the UI at 0 / a past reset date until reload.
  const activeServerQuota =
    board.mode === 'live' &&
    isServerQuotaActive(board.serverQuota, nowMs)
      ? board.serverQuota
      : null
  const effectiveQuotaRemaining =
    board.mode === 'live'
      ? activeServerQuota
        ? activeServerQuota.remaining
        : remainingQuota(nowMs, MONTHLY_LIMIT, storage)
      : board.quotaRemaining
  const effectiveQuotaResetAt = activeServerQuota
    ? activeServerQuota.resetAt
    : null

  const handleRefresh = () => {
    if (board.isRefreshing) return
    if (board.mode === 'live') {
      if (effectiveQuotaRemaining < REQUESTS_PER_DIRECTION) return
      if (cooldownRemainingMs(nowMs, storage) > 0) return
    }
    void board.refresh(direction)
  }

  const closeModal = useCallback(() => setSelectedFlight(null), [])

  const hasAnyData = board.departures.length > 0 || board.arrivals.length > 0
  const isDeparture = direction === 'departure'

  return (
    <div
      className="fb-screen"
      data-testid="flight-board-screen"
      data-mode={board.mode}
      data-status={board.mode === 'demo' ? 'demo' : effectiveStatus}
    >
      <FlightBoardHeader
        clock={clock}
        mode={board.mode}
        status={effectiveStatus}
        lastFetchedAt={board.lastFetchedAt}
        sourceUpdatedAt={board.sourceUpdatedAt}
        isRefreshing={board.isRefreshing}
        quotaRemaining={effectiveQuotaRemaining}
        serverQuota={activeServerQuota}
        quotaResetAt={effectiveQuotaResetAt}
        cooldownRemainingMs={cooldownMs}
        refreshDirection={direction}
        refreshRequests={REQUESTS_PER_DIRECTION}
        onRefresh={handleRefresh}
        onBack={onBack}
      />

      <BoardFilters
        direction={direction}
        onDirectionChange={setDirection}
        routeFilter={routeFilter}
        onRouteFilterChange={setRouteFilter}
        searchText={searchText}
        onSearchTextChange={setSearchText}
      />

      <main className="fb-main">
        {board.error && effectiveStatus !== 'error' ? (
          <div
            className="fb-error-banner"
            role="alert"
            data-testid="board-error-banner"
          >
            <strong>ERROR: 更新に失敗しました。</strong>
            <span>前回取得したデータを表示しています。</span>
            <span className="fb-error-detail">{board.error}</span>
          </div>
        ) : null}

        {effectiveStatus === 'loading' ? (
          <section
            className="fb-state fb-state-loading"
            data-testid="board-loading"
            aria-live="polite"
          >
            <h2>読み込み中…</h2>
            <p>運航情報を読み込んでいます。</p>
          </section>
        ) : effectiveStatus === 'error' ? (
          <section
            className="fb-state fb-state-error"
            role="alert"
            data-testid="board-error"
          >
            <h2>取得エラー</h2>
            <p>運航情報を取得できませんでした。</p>
            {board.error ? (
              <p className="fb-state-detail">{board.error}</p>
            ) : null}
            <p className="fb-state-hint">
              「更新」ボタンで再取得を試してください。
            </p>
          </section>
        ) : !hasAnyData ? (
          <section
            className="fb-state fb-state-empty"
            data-testid="board-empty"
          >
            <h2>表示できる便がありません</h2>
            <p>現在、表示できる運航情報はありません。</p>
          </section>
        ) : activeFlights.length === 0 ? (
          <section
            className="fb-state fb-state-empty"
            data-testid="direction-empty"
          >
            <h2>{isDeparture ? '出発便' : '到着便'}がありません</h2>
            <p>この方向の運航情報はありません。</p>
          </section>
        ) : filteredFlights.length === 0 ? (
          <section
            className="fb-state fb-state-empty"
            data-testid="filter-empty"
          >
            <h2>条件に一致する便がありません</h2>
            <p>検索条件やフィルターを変更してください。</p>
          </section>
        ) : (
          <>
            <div className="fb-result-summary" data-testid="result-count">
              表示中 {filteredFlights.length} 件 / 全 {activeFlights.length} 件
            </div>
            <FlightBoardTable
              flights={filteredFlights}
              direction={direction}
              updatedIds={updatedIds}
              onSelectFlight={setSelectedFlight}
            />
          </>
        )}
      </main>

      <footer className="fb-footer">
        全時刻は日本時間 (Asia/Tokyo) 表示です。運航状況は変更される場合があります。
      </footer>

      {selectedFlight ? (
        <FlightDetailModal flight={selectedFlight} onClose={closeModal} />
      ) : null}
    </div>
  )
}

export default FlightBoardScreen
