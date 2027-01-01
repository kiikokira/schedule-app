import {
  REQUESTS_PER_DIRECTION,
  type FlightBoardMode,
  type FlightBoardStatus,
} from '../hooks/useFlightBoard'
import type { FlightDirection, ServerQuota } from '../types/flight'
import { MONTHLY_LIMIT } from '../services/rateLimit'
import { MISSING_VALUE, formatJstDate, formatJstTime } from '../utils/time'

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

/** Formats a reset timestamp as `YYYY/MM/DD` in JST. */
function formatResetDate(iso: string | null): string {
  if (!iso) return MISSING_VALUE
  const date = formatJstDate(iso)
  return date === MISSING_VALUE ? MISSING_VALUE : date.replace(/-/g, '/')
}

export interface FlightBoardHeaderProps {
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
  onRefresh: () => void
  onBack?: () => void
}

export function FlightBoardHeader({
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
  onRefresh,
  onBack,
}: FlightBoardHeaderProps) {
  const badge = getBoardBadge(mode, status)
  const clockText = formatJstClock(clock)
  // Reset comes from the server's rolling resetAt; null/unknown renders as —.
  const resetDate = formatResetDate(quotaResetAt)

  const requestsNeeded = Math.max(1, refreshRequests)
  const quotaBlocked = mode === 'live' && quotaRemaining < requestsNeeded
  const cooldownBlocked = mode === 'live' && cooldownRemainingMs > 0
  const refreshDisabled = isRefreshing || quotaBlocked || cooldownBlocked

  const idleRefreshLabel =
    refreshDirection === 'departure'
      ? '出発を更新'
      : refreshDirection === 'arrival'
        ? '到着を更新'
        : '更新'

  let blockedReason: string | null = null
  if (quotaBlocked) {
    blockedReason = `リクエストの残りが${quotaRemaining}回のため更新できません（1回の更新に${requestsNeeded}回必要）`
  } else if (cooldownBlocked) {
    const seconds = Math.max(1, Math.ceil(cooldownRemainingMs / 1000))
    blockedReason = `クールダウン中です。あと${seconds}秒後に更新できます`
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
            ← 戻る
          </button>
        ) : null}

        <div className="fb-title">
          <div className="fb-title-main">
            <h1 className="fb-airport-name">HANEDA AIRPORT</h1>
            <span className="fb-iata" aria-label="空港コード HND">
              HND
            </span>
          </div>
          <p className="fb-airport-sub">TOKYO INTERNATIONAL AIRPORT</p>
        </div>

        <div className="fb-clock-wrap">
          <div
            className="fb-clock"
            data-testid="jst-clock"
            aria-label={`現在時刻 ${clockText} JST`}
          >
            {clockText}
          </div>
          <div className="fb-clock-label">JST 日本時間</div>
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
            DEMO表示：実在の運航情報ではありません
          </span>
        ) : null}

        {mode === 'live' ? (
          <span className="fb-live-notice" data-testid="live-notice">
            リアルタイム取得便（Aviationstackの取得範囲のみ・全便を網羅しません）
          </span>
        ) : null}

        <span className="fb-meta" data-testid="last-fetched">
          最終取得: {formatLastFetched(lastFetchedAt)}
        </span>

        <span className="fb-meta" data-testid="source-updated-at">
          データ提供元更新: {formatLastFetched(sourceUpdatedAt)}
        </span>

        <div className="fb-refresh-area">
          <button
            type="button"
            className="fb-refresh-button"
            data-testid="refresh-button"
            disabled={refreshDisabled}
            onClick={onRefresh}
          >
            {isRefreshing ? '更新中…' : idleRefreshLabel}
          </button>

          {mode === 'live' ? (
            <>
              <span
                className="fb-quota"
                data-testid="quota-display"
                data-quota-source={serverQuota ? 'server' : 'local'}
              >
                残り {quotaRemaining}/{MONTHLY_LIMIT}回
              </span>
              {serverQuota ? (
                <span
                  className="fb-quota fb-quota-server"
                  data-testid="quota-source"
                >
                  サーバー管理
                </span>
              ) : null}
              <span className="fb-quota" data-testid="quota-reset">
                リセット: {resetDate}
              </span>
            </>
          ) : (
            <span className="fb-quota" data-testid="quota-display">
              DEMO（通信なし）
            </span>
          )}

          {blockedReason ? (
            <span
              className="fb-refresh-reason"
              data-testid="refresh-blocked-reason"
              role="status"
            >
              {blockedReason}
            </span>
          ) : null}
        </div>
      </div>
    </header>
  )
}

export default FlightBoardHeader
