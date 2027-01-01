import { useEffect, useRef, type ReactNode } from 'react'
import { AIRPORT_NAMES } from '../services/search'
import type { FlightRecord } from '../types/flight'
import {
  statusLabelEn,
  statusLabelJa,
  statusTone,
} from '../utils/status'
import {
  MISSING_VALUE,
  formatJstDate,
  formatJstTime,
} from '../utils/time'

export interface FlightDetailModalProps {
  flight: FlightRecord
  onClose: () => void
}

function textOrMissing(value: string | null): string {
  if (value === null) return MISSING_VALUE
  return value.trim() === '' ? MISSING_VALUE : value
}

function numberOrMissing(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return MISSING_VALUE
  return String(value)
}

function dateTimeOrMissing(value: string | null): string {
  if (!value) return MISSING_VALUE
  const date = formatJstDate(value)
  const time = formatJstTime(value)
  if (date === MISSING_VALUE || time === MISSING_VALUE) return MISSING_VALUE
  return `${date} ${time}`
}

function airportOrMissing(code: string | null): string {
  if (!code) return MISSING_VALUE
  const names = AIRPORT_NAMES[code.toUpperCase()]
  return names && names.length > 0 ? `${code} (${names[0]})` : code
}

function directionLabel(record: FlightRecord): string {
  return record.direction === 'departure'
    ? '出発 / DEPARTURES'
    : '到着 / ARRIVALS'
}

function routeTypeLabel(record: FlightRecord): string {
  if (record.domesticOrInternational === 'domestic') return '国内線'
  if (record.domesticOrInternational === 'international') return '国際線'
  return MISSING_VALUE
}

function sourceLabel(record: FlightRecord): string {
  return record.source === 'demo'
    ? 'DEMO（架空のサンプルデータ）'
    : 'LIVE（Aviationstack / プロキシ経由）'
}

function DetailItem({
  label,
  testId,
  wide = false,
  children,
}: {
  label: string
  testId: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div className={`fb-detail-item${wide ? ' fb-detail-wide' : ''}`}>
      <dt>{label}</dt>
      <dd data-testid={testId}>{children}</dd>
    </div>
  )
}

export function FlightDetailModal({
  flight,
  onClose,
}: FlightDetailModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  const statusClass = `fb-status fb-status-${statusTone(flight.status)}`

  return (
    <div
      className="fb-modal-backdrop"
      data-testid="flight-detail-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="fb-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fb-detail-title"
        data-testid="flight-detail-modal"
        ref={dialogRef}
        tabIndex={-1}
      >
        <div className="fb-modal-header">
          <h2 id="fb-detail-title" className="fb-modal-title">
            便詳細
            <span className="fb-modal-flight-number">
              {textOrMissing(flight.flightNumber)}
            </span>
          </h2>
          <button
            type="button"
            className="fb-modal-close"
            data-testid="flight-detail-close"
            aria-label="閉じる"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <dl className="fb-detail-grid">
          <DetailItem label="便名" testId="detail-flightNumber">
            {textOrMissing(flight.flightNumber)}
          </DetailItem>
          <DetailItem label="航空会社" testId="detail-airlineName">
            {textOrMissing(flight.airlineName)}
          </DetailItem>
          <DetailItem label="航空会社コード" testId="detail-airlineCode">
            {textOrMissing(flight.airlineCode)}
          </DetailItem>
          <DetailItem label="コードシェア便" testId="detail-codeshareText">
            {textOrMissing(flight.codeshareText)}
          </DetailItem>
          <DetailItem label="運航日" testId="detail-flightDate">
            {textOrMissing(flight.flightDate)}
          </DetailItem>
          <DetailItem label="方向" testId="detail-direction">
            {directionLabel(flight)}
          </DetailItem>
          <DetailItem label="国内 / 国際" testId="detail-routeType">
            {routeTypeLabel(flight)}
          </DetailItem>
          <DetailItem label="出発地" testId="detail-origin">
            {airportOrMissing(flight.origin)}
          </DetailItem>
          <DetailItem label="到着地" testId="detail-destination">
            {airportOrMissing(flight.destination)}
          </DetailItem>
          <DetailItem label="ステータス" testId="detail-status">
            <span className={statusClass} data-tone={statusTone(flight.status)}>
              <span className="fb-status-ja">{statusLabelJa(flight.status)}</span>
              <span className="fb-status-en">
                {statusLabelEn(flight.status)}
              </span>
            </span>
          </DetailItem>
          <DetailItem label="定刻 (JST)" testId="detail-scheduledTime">
            {formatJstTime(flight.scheduledTime)}
          </DetailItem>
          <DetailItem label="予想時刻 (JST)" testId="detail-estimatedTime">
            {formatJstTime(flight.estimatedTime)}
          </DetailItem>
          <DetailItem label="実績時刻 (JST)" testId="detail-actualTime">
            {formatJstTime(flight.actualTime)}
          </DetailItem>
          <DetailItem label="ターミナル" testId="detail-terminal">
            {textOrMissing(flight.terminal)}
          </DetailItem>
          <DetailItem label="ゲート" testId="detail-gate">
            {textOrMissing(flight.gate)}
            {flight.gateChangedFrom ? (
              <span className="fb-detail-gate-change">
                （旧: {flight.gateChangedFrom}）
              </span>
            ) : null}
          </DetailItem>
          <DetailItem label="機材" testId="detail-aircraftType">
            {textOrMissing(flight.aircraftType)}
          </DetailItem>
          <DetailItem label="備考" testId="detail-remarks" wide>
            {textOrMissing(flight.remarks)}
          </DetailItem>
          <DetailItem label="緯度" testId="detail-latitude">
            {numberOrMissing(flight.latitude)}
          </DetailItem>
          <DetailItem label="経度" testId="detail-longitude">
            {numberOrMissing(flight.longitude)}
          </DetailItem>
          <DetailItem label="高度" testId="detail-altitude">
            {numberOrMissing(flight.altitude)}
          </DetailItem>
          <DetailItem label="速度" testId="detail-speed">
            {numberOrMissing(flight.speed)}
          </DetailItem>
          <DetailItem label="データソース" testId="detail-source">
            {sourceLabel(flight)}
          </DetailItem>
          <DetailItem label="最終取得 (JST)" testId="detail-fetchedAt">
            {dateTimeOrMissing(flight.fetchedAt)}
          </DetailItem>
          <DetailItem label="元データ更新 (JST)" testId="detail-sourceUpdatedAt">
            {dateTimeOrMissing(flight.sourceUpdatedAt)}
          </DetailItem>
          <DetailItem label="便ID" testId="detail-flightId" wide>
            {textOrMissing(flight.flightId)}
          </DetailItem>
        </dl>
      </div>
    </div>
  )
}

export default FlightDetailModal
