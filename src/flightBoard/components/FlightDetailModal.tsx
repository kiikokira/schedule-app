import { useEffect, useRef, type ReactNode } from 'react'
import type { BoardLanguage } from '../hooks/useLanguageCycle'
import type { FlightRecord } from '../types/flight'
import { airportDisplayNameForRecord } from '../utils/airports'
import { getBoardLabels, type BoardLabels } from '../utils/labels'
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
import AirlineLogo from './AirlineLogo'
import LanguageText from './LanguageText'

export interface FlightDetailModalProps {
  language: BoardLanguage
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

function airportOrMissing(
  code: string | null,
  language: BoardLanguage,
  nameJa?: string | null,
  nameEn?: string | null,
): string {
  if (!code) return MISSING_VALUE
  // Prefer the source-provided localized name. Unknown codes keep the raw
  // code; known entries use the localized name (or English when an explicit
  // Japanese name is unavailable).
  const name = airportDisplayNameForRecord(code, language, nameJa, nameEn)
  return name ? `${code} (${name})` : code
}

function routeTypeLabel(
  record: FlightRecord,
  labels: BoardLabels,
): string {
  if (record.domesticOrInternational === 'domestic') {
    return labels.modal.routes.domestic
  }
  if (record.domesticOrInternational === 'international') {
    return labels.modal.routes.international
  }
  return MISSING_VALUE
}

function sourceLabel(record: FlightRecord, labels: BoardLabels): string {
  return labels.modal.sources[record.source] ?? record.source
}

function DetailItem({
  label,
  testId,
  language,
  wide = false,
  children,
}: {
  label: string
  testId: string
  language: BoardLanguage
  wide?: boolean
  children: ReactNode
}) {
  return (
    <div className={`fb-detail-item${wide ? ' fb-detail-wide' : ''}`}>
      <dt>
        <LanguageText language={language}>{label}</LanguageText>
      </dt>
      <dd data-testid={testId}>{children}</dd>
    </div>
  )
}

export function FlightDetailModal({
  language,
  flight,
  onClose,
}: FlightDetailModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const boardLabels = getBoardLabels(language)
  const labels = boardLabels.modal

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
  const statusLabel =
    language === 'ja'
      ? statusLabelJa(flight.status)
      : statusLabelEn(flight.status)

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
            <LanguageText language={language}>{labels.title}</LanguageText>
            <span className="fb-modal-flight-number">
              {textOrMissing(flight.flightNumber)}
            </span>
          </h2>
          <button
            type="button"
            className="fb-modal-close"
            data-testid="flight-detail-close"
            aria-label={labels.closeAria}
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <dl className="fb-detail-grid">
          <DetailItem
            label={labels.fields.flightNumber}
            testId="detail-flightNumber"
            language={language}
          >
            {textOrMissing(flight.flightNumber)}
          </DetailItem>
          <DetailItem
            label={labels.fields.airlineName}
            testId="detail-airlineName"
            language={language}
          >
            <span className="fb-detail-airline">
              <AirlineLogo
                key={`${flight.flightId}|${flight.airlineLogoUrl ?? ''}`}
                flight={flight}
                fallback={null}
              />
              <span>{textOrMissing(flight.airlineName)}</span>
            </span>
          </DetailItem>
          <DetailItem
            label={labels.fields.airlineCode}
            testId="detail-airlineCode"
            language={language}
          >
            {textOrMissing(flight.airlineCode)}
          </DetailItem>
          <DetailItem
            label={labels.fields.codeshareText}
            testId="detail-codeshareText"
            language={language}
          >
            {textOrMissing(flight.codeshareText)}
          </DetailItem>
          <DetailItem
            label={labels.fields.flightDate}
            testId="detail-flightDate"
            language={language}
          >
            {textOrMissing(flight.flightDate)}
          </DetailItem>
          <DetailItem
            label={labels.fields.direction}
            testId="detail-direction"
            language={language}
          >
            <LanguageText language={language}>
              {labels.directions[flight.direction]}
            </LanguageText>
          </DetailItem>
          <DetailItem
            label={labels.fields.routeType}
            testId="detail-routeType"
            language={language}
          >
            <LanguageText language={language}>
              {routeTypeLabel(flight, boardLabels)}
            </LanguageText>
          </DetailItem>
          <DetailItem
            label={labels.fields.origin}
            testId="detail-origin"
            language={language}
          >
            <LanguageText language={language}>
              {airportOrMissing(
                flight.origin,
                language,
                flight.originNameJa,
                flight.originNameEn,
              )}
            </LanguageText>
          </DetailItem>
          <DetailItem
            label={labels.fields.destination}
            testId="detail-destination"
            language={language}
          >
            <LanguageText language={language}>
              {airportOrMissing(
                flight.destination,
                language,
                flight.destinationNameJa,
                flight.destinationNameEn,
              )}
            </LanguageText>
          </DetailItem>
          <DetailItem
            label={labels.fields.status}
            testId="detail-status"
            language={language}
          >
            <span className={statusClass} data-tone={statusTone(flight.status)}>
              <span key={language} className="fb-status-label fb-lang-fade">
                {statusLabel}
              </span>
            </span>
          </DetailItem>
          <DetailItem
            label={labels.fields.scheduledTime}
            testId="detail-scheduledTime"
            language={language}
          >
            {formatJstTime(flight.scheduledTime)}
          </DetailItem>
          <DetailItem
            label={labels.fields.estimatedTime}
            testId="detail-estimatedTime"
            language={language}
          >
            {formatJstTime(flight.estimatedTime)}
          </DetailItem>
          <DetailItem
            label={labels.fields.actualTime}
            testId="detail-actualTime"
            language={language}
          >
            {formatJstTime(flight.actualTime)}
          </DetailItem>
          <DetailItem
            label={labels.fields.terminal}
            testId="detail-terminal"
            language={language}
          >
            {textOrMissing(flight.terminal)}
          </DetailItem>
          <DetailItem
            label={labels.fields.gate}
            testId="detail-gate"
            language={language}
          >
            {textOrMissing(flight.gate)}
            {flight.gateChangedFrom ? (
              <span
                key={`gate-${language}`}
                className="fb-detail-gate-change fb-lang-fade"
              >
                {labels.gateChange(flight.gateChangedFrom)}
              </span>
            ) : null}
          </DetailItem>
          <DetailItem
            label={labels.fields.aircraftType}
            testId="detail-aircraftType"
            language={language}
          >
            {textOrMissing(flight.aircraftType)}
          </DetailItem>
          <DetailItem
            label={labels.fields.remarks}
            testId="detail-remarks"
            language={language}
            wide
          >
            {textOrMissing(flight.remarks)}
          </DetailItem>
          <DetailItem
            label={labels.fields.latitude}
            testId="detail-latitude"
            language={language}
          >
            {numberOrMissing(flight.latitude)}
          </DetailItem>
          <DetailItem
            label={labels.fields.longitude}
            testId="detail-longitude"
            language={language}
          >
            {numberOrMissing(flight.longitude)}
          </DetailItem>
          <DetailItem
            label={labels.fields.altitude}
            testId="detail-altitude"
            language={language}
          >
            {numberOrMissing(flight.altitude)}
          </DetailItem>
          <DetailItem
            label={labels.fields.speed}
            testId="detail-speed"
            language={language}
          >
            {numberOrMissing(flight.speed)}
          </DetailItem>
          <DetailItem
            label={labels.fields.source}
            testId="detail-source"
            language={language}
          >
            <LanguageText language={language}>
              {sourceLabel(flight, boardLabels)}
            </LanguageText>
          </DetailItem>
          <DetailItem
            label={labels.fields.fetchedAt}
            testId="detail-fetchedAt"
            language={language}
          >
            {dateTimeOrMissing(flight.fetchedAt)}
          </DetailItem>
          <DetailItem
            label={labels.fields.sourceUpdatedAt}
            testId="detail-sourceUpdatedAt"
            language={language}
          >
            {dateTimeOrMissing(flight.sourceUpdatedAt)}
          </DetailItem>
          <DetailItem
            label={labels.fields.flightId}
            testId="detail-flightId"
            language={language}
            wide
          >
            {textOrMissing(flight.flightId)}
          </DetailItem>
        </dl>
      </div>
    </div>
  )
}

export default FlightDetailModal
