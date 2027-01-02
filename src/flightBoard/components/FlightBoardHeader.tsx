import {
  REQUESTS_PER_DIRECTION,
  type FlightBoardMode,
  type FlightBoardStatus,
} from '../hooks/useFlightBoard'
import type { BoardLanguage } from '../hooks/useLanguageCycle'
import type { FlightDirection, ServerQuota } from '../types/flight'
import { MONTHLY_LIMIT, nextResetAt } from '../services/rateLimit'
import { getBoardLabels } from '../utils/labels'
import {
  MISSING_VALUE,
  formatJstDate,
  formatJstJapaneseDateTime,
  formatJstTime,
} from '../utils/time'
import LanguageText from './LanguageText'

export type BoardBadgeTone =
  | 'live'
  | 'demo'
  | 'stale'
  | 'error'
  | 'empty'
  | 'loading'

export interface BoardBadge {
  label: string
  tone: BoardBadgeTone
}

/**
 * Primary board badge. DEMO always wins over the underlying status so a demo
 * board can never be presented as LIVE. STALE/ERROR are driven by the
 * clock-aware effective status passed in from the screen.
 */
export function getBoardBadge(
  mode: FlightBoardMode,
  status: FlightBoardStatus,
): BoardBadge {
  if (mode === 'demo') return { label: 'DEMO', tone: 'demo' }
  switch (status) {
    case 'live':
      return { label: 'LIVE', tone: 'live' }
    case 'stale':
      return { label: 'STALE', tone: 'stale' }
    case 'error':
      return { label: 'ERROR', tone: 'error' }
    case 'empty':
      return { label: 'EMPTY', tone: 'empty' }
    case 'loading':
      return { label: 'LOADING', tone: 'loading' }
  }
}

const jstClockFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tokyo',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** Formats a Date as `HH:mm:ss` in Asia/Tokyo (JST). */
export function formatJstClock(date: Date): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return '--:--:--'
  }
  const parts = jstClockFormatter.formatToParts(date)
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  const second = parts.find((part) => part.type === 'second')?.value ?? '00'
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}:${second.padStart(2, '0')}`
}

function formatLastFetched(iso: string | null): string {
  if (!iso) return MISSING_VALUE
  const date = formatJstDate(iso)
  const time = formatJstTime(iso)
  if (date === MISSING_VALUE || time === MISSING_VALUE) return MISSING_VALUE
  return `${date} ${time}`
}

export interface FlightBoardHeaderProps {
  language: BoardLanguage
  clock: Date
  mode: FlightBoardMode
  /** Clock-aware effective status (resolveFlightBoardStatus result). */
  status: FlightBoardStatus
  lastFetchedAt: string | null
  sourceUpdatedAt: string | null
  isRefreshing: boolean
  quotaRemaining: number
  serverQuota: ServerQuota | null
  quotaResetAt: string | null
  /** Remaining manual-refresh cooldown in ms (0 when not cooling down). */
  cooldownRemainingMs: number
  /** Active direction refreshed by the manual button (label + request count). */
  refreshDirection?: FlightDirection
  /** Number of proxy requests one manual refresh consumes (default 1). */
  refreshRequests?: number
  /** True for the official Haneda Airport source (unmetered, no quota UI). */
  isOfficialSource?: boolean
  onRefresh: () => void
  onBack?: () => void
}

export function FlightBoardHeader({
  language,
  clock,
  mode,
  status,
  lastFetchedAt,
  sourceUpdatedAt,
  isRefreshing,
  quotaRemaining,
  serverQuota,
  quotaResetAt,
  cooldownRemainingMs,
  refreshDirection,
  refreshRequests = REQUESTS_PER_DIRECTION,
  isOfficialSource = false,
  onRefresh,
  onBack,
}: FlightBoardHeaderProps) {
  const badge = getBoardBadge(mode, status)
  const labels = getBoardLabels(language).header
  const clockText = formatJstClock(clock)
  const officialLive = mode === 'live' && isOfficialSource
  const meteredLive = mode === 'live' && !isOfficialSource

  // Actual quota values from the server while active, else the local JST
  // monthly fallback. Limit comes from the server quota when present.
  const quotaLimit =
    serverQuota && Number.isFinite(serverQuota.limit) && serverQuota.limit > 0
      ? serverQuota.limit
      : MONTHLY_LIMIT
  const quotaRemainingValue = Math.max(
    0,
    Math.min(quotaLimit, quotaRemaining),
  )
  const quotaUsedValue = serverQuota
    ? Math.max(0, Math.min(quotaLimit, serverQuota.used))
    : Math.max(0, quotaLimit - quotaRemainingValue)

  // Server resetAt is authoritative while the snapshot is active; a null
  // server resetAt renders as —. With no server quota (local fallback), the
  // local JST monthly counter resets at the next JST month start from clock.
  const resetIso =
    quotaResetAt ?? (serverQuota ? null : nextResetAt(clock.getTime()))
  const resetText = formatJstJapaneseDateTime(resetIso)

  const requestsNeeded = Math.max(1, refreshRequests)
  const quotaBlocked = meteredLive && quotaRemaining < requestsNeeded
  const cooldownBlocked = meteredLive && cooldownRemainingMs > 0
  const refreshDisabled = isRefreshing || quotaBlocked || cooldownBlocked

  const idleRefreshLabel =
    refreshDirection === 'departure'
      ? labels.refreshDeparture
      : refreshDirection === 'arrival'
        ? labels.refreshArrival
        : labels.refresh

  let blockedReason: string | null = null
  if (quotaBlocked) {
    blockedReason = labels.quotaBlocked(quotaRemaining, requestsNeeded)
  } else if (cooldownBlocked) {
    const seconds = Math.max(1, Math.ceil(cooldownRemainingMs / 1000))
    blockedReason = labels.cooldownBlocked(seconds)
  }

  return (
    <header className="fb-header">
      <div className="fb-header-top">
        {onBack ? (
          <button
            type="button"
            className="fb-back-button"
            data-testid="flight-board-back"
            onClick={onBack}
          >
            <LanguageText language={language}>{labels.back}</LanguageText>
          </button>
        ) : null}

        <div className="fb-title">
          <div className="fb-title-main">
            <h1 className="fb-airport-name">
              <LanguageText language={language}>{labels.title}</LanguageText>
            </h1>
            <span
              className="fb-iata"
              aria-label={labels.airportCodeAria('HND')}
            >
              HND
            </span>
          </div>
          <p className="fb-airport-sub">
            <LanguageText language={language}>{labels.subtitle}</LanguageText>
          </p>
        </div>

        <div className="fb-clock-wrap">
          <div
            className="fb-clock"
            data-testid="jst-clock"
            aria-label={labels.clockAria(clockText)}
          >
            {clockText}
          </div>
          <div className="fb-clock-label">
            <LanguageText language={language}>{labels.clockLabel}</LanguageText>
          </div>
        </div>
      </div>

      <div className="fb-header-status">
        <span
          className={`fb-badge fb-badge-${badge.tone}`}
          data-testid="board-status-badge"
          data-mode={mode}
          data-status={mode === 'demo' ? 'demo' : status}
        >
          {badge.label}
        </span>

        {mode === 'demo' ? (
          <span className="fb-demo-notice" data-testid="demo-notice">
            <LanguageText language={language}>{labels.demoNotice}</LanguageText>
          </span>
        ) : null}

        {mode === 'live' ? (
          <span
            className="fb-live-notice"
            data-testid="live-notice"
            data-source={officialLive ? 'haneda-official' : 'aviationstack'}
          >
            <LanguageText language={language}>
              {officialLive ? labels.officialNotice : labels.liveNotice}
            </LanguageText>
          </span>
        ) : null}

        <span className="fb-meta" data-testid="last-fetched">
          <LanguageText language={language}>
            {labels.lastFetched(formatLastFetched(lastFetchedAt))}
          </LanguageText>
        </span>

        <span className="fb-meta" data-testid="source-updated-at">
          <LanguageText language={language}>
            {labels.sourceUpdated(formatLastFetched(sourceUpdatedAt))}
          </LanguageText>
        </span>

        <div className="fb-refresh-area">
          <button
            type="button"
            className="fb-refresh-button"
            data-testid="refresh-button"
            disabled={refreshDisabled}
            onClick={onRefresh}
          >
            <LanguageText language={language}>
              {isRefreshing ? labels.refreshing : idleRefreshLabel}
            </LanguageText>
          </button>

          {mode === 'demo' ? (
            <span className="fb-quota" data-testid="quota-display">
              <LanguageText language={language}>
                {labels.demoNoNetwork}
              </LanguageText>
            </span>
          ) : meteredLive ? (
            <>
              <span
                className="fb-quota fb-quota-group"
                data-testid="quota-display"
                data-quota-source={serverQuota ? 'server' : 'local'}
              >
                <span data-testid="quota-used">
                  <LanguageText language={language}>
                    {labels.quotaUsage(quotaUsedValue, quotaLimit)}
                  </LanguageText>
                </span>
                <span data-testid="quota-remaining">
                  <LanguageText language={language}>
                    {labels.quotaRemaining(quotaRemainingValue, quotaLimit)}
                  </LanguageText>
                </span>
              </span>
              {serverQuota ? (
                <span
                  className="fb-quota fb-quota-server"
                  data-testid="quota-source"
                >
                  <LanguageText language={language}>
                    {labels.quotaServerManaged}
                  </LanguageText>
                </span>
              ) : null}
              <span className="fb-quota" data-testid="quota-reset">
                <LanguageText language={language}>
                  {labels.quotaNextReset(resetText)}
                </LanguageText>
              </span>
              <span className="fb-quota" data-testid="quota-reset-basis">
                <LanguageText language={language}>
                  {labels.quotaResetBasis}
                </LanguageText>
              </span>
              <span
                className="fb-quota fb-quota-caveat"
                data-testid="quota-reset-caveat"
              >
                <LanguageText language={language}>
                  {labels.quotaCaveat}
                </LanguageText>
              </span>
            </>
          ) : null}

          {blockedReason ? (
            <span
              className="fb-refresh-reason"
              data-testid="refresh-blocked-reason"
              role="status"
            >
              <LanguageText language={language}>{blockedReason}</LanguageText>
            </span>
          ) : null}
        </div>
      </div>
    </header>
  )
}

export default FlightBoardHeader
