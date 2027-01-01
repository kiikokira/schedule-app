import { AIRPORT_NAMES } from '../services/search'
import type { FlightDirection, FlightRecord } from '../types/flight'
import {
  statusLabelEn,
  statusLabelJa,
  statusTone,
} from '../utils/status'
import { MISSING_VALUE, formatJstTime } from '../utils/time'

export interface FlightBoardTableProps {
  flights: readonly FlightRecord[]
  direction: FlightDirection
  updatedIds: ReadonlySet<string>
  onSelectFlight: (flight: FlightRecord) => void
}

function airportName(code: string | null): string | null {
  if (!code) return null
  return AIRPORT_NAMES[code.toUpperCase()]?.[0] ?? null
}

function routeLabel(record: FlightRecord): string {
  if (record.domesticOrInternational === 'domestic') return '国内'
  if (record.domesticOrInternational === 'international') return '国際'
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

function GateCell({ flight }: { flight: FlightRecord }) {
  return (
    <td className="fb-cell-gate">
      {flight.gate ? (
        <span className="fb-gate fb-gate-highlight">{flight.gate}</span>
      ) : (
        <span className="fb-missing">{MISSING_VALUE}</span>
      )}
      {flight.gateChangedFrom ? (
        <span className="fb-gate-changed">
          変更（旧 {flight.gateChangedFrom}）
        </span>
      ) : null}
    </td>
  )
}

function AirlineCell({ flight }: { flight: FlightRecord }) {
  return (
    <td className="fb-cell-airline">
      <div className="fb-airline-name">
        {flight.airlineName ?? MISSING_VALUE}
      </div>
      {flight.airlineCode ? (
        <span className="fb-sub fb-airline-code-badge">
          {flight.airlineCode}
        </span>
      ) : (
        <span className="fb-sub fb-missing">{MISSING_VALUE}</span>
      )}
    </td>
  )
}

function AirportCell({ flight, isDeparture }: { flight: FlightRecord; isDeparture: boolean }) {
  const airportCode = isDeparture ? flight.destination : flight.origin
  const airportText = airportCode ?? MISSING_VALUE
  const airportSub = airportName(airportCode)
  return (
    <td className="fb-cell-airport">
      <div className="fb-airport-code">{airportText}</div>
      {airportSub ? <div className="fb-airport-en">{airportSub}</div> : null}
      <span className="fb-route-tag">{routeLabel(flight)}</span>
    </td>
  )
}

function StatusBadge({ flight }: { flight: FlightRecord }) {
  const tone = statusTone(flight.status)
  return (
    <span className={`fb-status fb-status-${tone}`} data-tone={tone}>
      <span className="fb-status-ja">{statusLabelJa(flight.status)}</span>
      <span className="fb-status-en">{statusLabelEn(flight.status)}</span>
    </span>
  )
}

export function FlightBoardTable({
  flights,
  direction,
  updatedIds,
  onSelectFlight,
}: FlightBoardTableProps) {
  const isDeparture = direction === 'departure'

  return (
    <div
      className="fb-table-scroll"
      role="region"
      aria-label="便一覧"
      tabIndex={0}
    >
      <table className="fb-table">
        <caption className="fb-visually-hidden">
          {isDeparture ? '羽田空港 出発便一覧' : '羽田空港 到着便一覧'}
        </caption>
        <thead>
          {isDeparture ? (
            <tr>
              <th scope="col">
                <span className="fb-th-en">TIME</span>
                <span className="fb-th-ja">予定/変更後</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">DESTINATION</span>
                <span className="fb-th-ja">行先</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">AIRLINE</span>
                <span className="fb-th-ja">航空会社</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">FLIGHT</span>
                <span className="fb-th-ja">便名</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">CODESHARE</span>
                <span className="fb-th-ja">コードシェア便</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">TERMINAL</span>
                <span className="fb-th-ja">ターミナル</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">GATE</span>
                <span className="fb-th-ja">ゲート</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">INFORMATION</span>
                <span className="fb-th-ja">案内</span>
              </th>
            </tr>
          ) : (
            <tr>
              <th scope="col">
                <span className="fb-th-en">SCHEDULED</span>
                <span className="fb-th-ja">定刻</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">ESTIMATED</span>
                <span className="fb-th-ja">推定時刻</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">ORIGIN</span>
                <span className="fb-th-ja">出発地</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">AIRLINE</span>
                <span className="fb-th-ja">航空会社</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">FLIGHT</span>
                <span className="fb-th-ja">便名</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">CODESHARE</span>
                <span className="fb-th-ja">コードシェア便</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">TERMINAL</span>
                <span className="fb-th-ja">ターミナル</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">GATE</span>
                <span className="fb-th-ja">ゲート</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">REMARKS</span>
                <span className="fb-th-ja">備考</span>
              </th>
              <th scope="col">
                <span className="fb-th-en">STATUS</span>
                <span className="fb-th-ja">到着状況</span>
              </th>
            </tr>
          )}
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
                title="クリックで便の詳細を表示"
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
                        <div className="fb-time-sub fb-time-actual">
                          実績 {actualText}
                        </div>
                      ) : null}
                      {estimatedText &&
                      estimatedText !== scheduledText &&
                      estimatedText !== actualText ? (
                        <div className="fb-time-sub fb-time-estimated">
                          予想 {estimatedText}
                        </div>
                      ) : null}
                    </td>

                    <AirportCell flight={flight} isDeparture />

                    <AirlineCell flight={flight} />

                    <td className="fb-cell-flight">
                      <div className="fb-flight-number">
                        {flight.flightNumber ?? MISSING_VALUE}
                      </div>
                    </td>

                    <CodeshareCell flight={flight} />

                    <TerminalCell flight={flight} />

                    <GateCell flight={flight} />

                    <td className="fb-cell-info">
                      <StatusBadge flight={flight} />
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

                    <AirportCell flight={flight} isDeparture={false} />

                    <AirlineCell flight={flight} />

                    <td className="fb-cell-flight">
                      <div className="fb-flight-number">
                        {flight.flightNumber ?? MISSING_VALUE}
                      </div>
                    </td>

                    <CodeshareCell flight={flight} />

                    <TerminalCell flight={flight} />

                    <GateCell flight={flight} />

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
                      <StatusBadge flight={flight} />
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
