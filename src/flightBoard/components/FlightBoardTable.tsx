import type { BoardLanguage } from '../hooks/useLanguageCycle'
import type { FlightDirection, FlightRecord } from '../types/flight'
import { airportDisplayNameForRecord } from '../utils/airports'
import {
  formatTimeSubLabel,
  gateChangedLabel,
  getBoardLabels,
  routeTagLabel,
  type BoardColumnLabels,
} from '../utils/labels'
import {
  statusLabelEn,
  statusLabelJa,
  statusTone,
} from '../utils/status'
import { MISSING_VALUE, formatJstTime } from '../utils/time'
import AirlineLogo from './AirlineLogo'

export interface FlightBoardTableProps {
  language: BoardLanguage
  flights: readonly FlightRecord[]
  direction: FlightDirection
  updatedIds: ReadonlySet<string>
  onSelectFlight: (flight: FlightRecord) => void
}

type BoardColumnKey = keyof BoardColumnLabels

const DEPARTURE_COLUMNS: readonly BoardColumnKey[] = [
  'time',
  'destination',
  'airline',
  'flight',
  'codeshare',
  'terminal',
  'gate',
  'information',
]

const ARRIVAL_COLUMNS: readonly BoardColumnKey[] = [
  'scheduled',
  'estimated',
  'origin',
  'airline',
  'flight',
  'codeshare',
  'terminal',
  'gate',
  'remarks',
  'status',
]

function routeLabel(
  record: FlightRecord,
  language: BoardLanguage,
): string {
  if (
    record.domesticOrInternational === 'domestic' ||
    record.domesticOrInternational === 'international'
  ) {
    return routeTagLabel(record.domesticOrInternational, language)
  }
  return MISSING_VALUE
}

function nonEmpty(value: string | null): string | null {
  if (value === null) return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function CodeshareCell({ flight }: { flight: FlightRecord }) {
  const codeshare = nonEmpty(flight.codeshareText)
  return (
    <td className="fb-cell-codeshare">
      {codeshare ? (
        <span className="fb-codeshare">{codeshare}</span>
      ) : (
        <span className="fb-missing">{MISSING_VALUE}</span>
      )}
    </td>
  )
}

function TerminalCell({ flight }: { flight: FlightRecord }) {
  return (
    <td className="fb-cell-terminal">
      {flight.terminal ? (
        <span className="fb-terminal">{flight.terminal}</span>
      ) : (
        <span className="fb-missing">{MISSING_VALUE}</span>
      )}
    </td>
  )
}

function GateCell({
  flight,
  language,
}: {
  flight: FlightRecord
  language: BoardLanguage
}) {
  return (
    <td className="fb-cell-gate">
      {flight.gate ? (
        <span className="fb-gate fb-gate-highlight">{flight.gate}</span>
      ) : (
        <span className="fb-missing">{MISSING_VALUE}</span>
      )}
      {flight.gateChangedFrom ? (
        <span
          key={language}
          className="fb-gate-changed fb-lang-fade"
        >
          {gateChangedLabel(flight.gateChangedFrom, language)}
        </span>
      ) : null}
    </td>
  )
}

function AirlineCell({ flight }: { flight: FlightRecord }) {
  const codeFallback = flight.airlineCode ? (
    <span className="fb-sub fb-airline-code-badge">{flight.airlineCode}</span>
  ) : (
    <span className="fb-sub fb-missing">{MISSING_VALUE}</span>
  )
  return (
    <td className="fb-cell-airline">
      <div className="fb-airline-name">
        {flight.airlineName ?? MISSING_VALUE}
      </div>
      <div className="fb-airline-logo-box">
        <AirlineLogo
          key={`${flight.flightId}|${flight.airlineLogoUrl ?? ''}`}
          flight={flight}
          fallback={codeFallback}
        />
      </div>
    </td>
  )
}

function AirportCell({
  flight,
  isDeparture,
  language,
}: {
  flight: FlightRecord
  isDeparture: boolean
  language: BoardLanguage
}) {
  const airportCode = isDeparture ? flight.destination : flight.origin
  const airportText = airportCode ?? MISSING_VALUE
  // Prefer the source-provided localized name; otherwise fall back to the
  // built-in code lookup. Unknown codes return null: keep the raw code above
  // and never invent a translation. Entries with an explicit null ja fall
  // back to English.
  const airportSub = airportDisplayNameForRecord(
    airportCode,
    language,
    isDeparture ? flight.destinationNameJa : flight.originNameJa,
    isDeparture ? flight.destinationNameEn : flight.originNameEn,
  )
  return (
    <td className="fb-cell-airport">
      <div className="fb-airport-code">{airportText}</div>
      {airportSub ? (
        <div
          key={language}
          className="fb-airport-en fb-lang-fade"
        >
          {airportSub}
        </div>
      ) : null}
      <span
        key={`route-${language}`}
        className="fb-route-tag fb-lang-fade"
      >
        {routeLabel(flight, language)}
      </span>
    </td>
  )
}

function StatusBadge({
  flight,
  language,
}: {
  flight: FlightRecord
  language: BoardLanguage
}) {
  const tone = statusTone(flight.status)
  const label =
    language === 'ja'
      ? statusLabelJa(flight.status)
      : statusLabelEn(flight.status)
  return (
    <span className={`fb-status fb-status-${tone}`} data-tone={tone}>
      <span key={language} className="fb-status-label fb-lang-fade">
        {label}
      </span>
    </span>
  )
}

export function FlightBoardTable({
  language,
  flights,
  direction,
  updatedIds,
  onSelectFlight,
}: FlightBoardTableProps) {
  const isDeparture = direction === 'departure'
  const labels = getBoardLabels(language).table
  const columns = isDeparture ? DEPARTURE_COLUMNS : ARRIVAL_COLUMNS

  return (
    <div
      className="fb-table-scroll"
      role="region"
      aria-label={labels.regionAria}
      tabIndex={0}
    >
      <table className="fb-table">
        <caption className="fb-visually-hidden">
          {labels.captions[direction]}
        </caption>
        <colgroup>
          {columns.map((key) => (
            <col
              key={key}
              className={`fb-col fb-col-${direction}-${key}`}
            />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((key) => (
              <th key={key} scope="col">
                <span
                  key={language}
                  className={`fb-th-label fb-th-${language} fb-lang-fade`}
                >
                  {labels.columns[key]}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {flights.map((flight) => {
            const scheduledText = formatJstTime(flight.scheduledTime)
            const estimatedRaw = flight.estimatedTime
              ? formatJstTime(flight.estimatedTime)
              : null
            const actualRaw = flight.actualTime
              ? formatJstTime(flight.actualTime)
              : null
            const estimatedText =
              estimatedRaw && estimatedRaw !== MISSING_VALUE
                ? estimatedRaw
                : null
            const actualText =
              actualRaw && actualRaw !== MISSING_VALUE ? actualRaw : null
            const isUpdated = updatedIds.has(flight.flightId)
            const rowClassName = `fb-row${isUpdated ? ' flight-row-updated' : ''}`

            return (
              <tr
                key={flight.flightId}
                className={rowClassName}
                data-testid={`flight-row-${flight.flightId}`}
                data-flight-id={flight.flightId}
                data-updated={isUpdated ? 'true' : undefined}
                tabIndex={0}
                title={labels.rowTooltip}
                onClick={() => onSelectFlight(flight)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onSelectFlight(flight)
                  }
                }}
              >
                {isDeparture ? (
                  <>
                    <td className="fb-cell-time">
                      <div className="fb-time-main">{scheduledText}</div>
                      {actualText && actualText !== scheduledText ? (
                        <div
                          key={`actual-${language}`}
                          className="fb-time-sub fb-time-actual fb-lang-fade"
                        >
                          {formatTimeSubLabel('actual', actualText, language)}
                        </div>
                      ) : null}
                      {estimatedText &&
                      estimatedText !== scheduledText &&
                      estimatedText !== actualText ? (
                        <div
                          key={`estimated-${language}`}
                          className="fb-time-sub fb-time-estimated fb-lang-fade"
                        >
                          {formatTimeSubLabel(
                            'estimated',
                            estimatedText,
                            language,
                          )}
                        </div>
                      ) : null}
                    </td>

                    <AirportCell
                      flight={flight}
                      isDeparture
                      language={language}
                    />

                    <AirlineCell flight={flight} />

                    <td className="fb-cell-flight">
                      <div className="fb-flight-number">
                        {flight.flightNumber ?? MISSING_VALUE}
                      </div>
                    </td>

                    <CodeshareCell flight={flight} />

                    <TerminalCell flight={flight} />

                    <GateCell flight={flight} language={language} />

                    <td className="fb-cell-info">
                      <StatusBadge flight={flight} language={language} />
                      {flight.remarks ? (
                        <span className="fb-remarks">{flight.remarks}</span>
                      ) : null}
                    </td>
                  </>
                ) : (
                  <>
                    <td className="fb-cell-time fb-cell-scheduled">
                      <div className="fb-time-main fb-time-scheduled">
                        {scheduledText}
                      </div>
                    </td>

                    <td className="fb-cell-time fb-cell-estimated">
                      {estimatedText ? (
                        <div className="fb-time-main fb-time-estimated-value">
                          {estimatedText}
                        </div>
                      ) : (
                        <span className="fb-missing">{MISSING_VALUE}</span>
                      )}
                    </td>

                    <AirportCell
                      flight={flight}
                      isDeparture={false}
                      language={language}
                    />

                    <AirlineCell flight={flight} />

                    <td className="fb-cell-flight">
                      <div className="fb-flight-number">
                        {flight.flightNumber ?? MISSING_VALUE}
                      </div>
                    </td>

                    <CodeshareCell flight={flight} />

                    <TerminalCell flight={flight} />

                    <GateCell flight={flight} language={language} />

                    <td className="fb-cell-remarks">
                      {flight.remarks ? (
                        <span className="fb-remarks-inline">
                          {flight.remarks}
                        </span>
                      ) : (
                        <span className="fb-missing">{MISSING_VALUE}</span>
                      )}
                    </td>

                    <td className="fb-cell-status">
                      <StatusBadge flight={flight} language={language} />
                    </td>
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default FlightBoardTable
