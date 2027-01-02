import { useEffect, useState, type ReactNode } from 'react'
import type { FlightRecord } from '../types/flight'

function validHttpsLogoUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  try {
    const url = new URL(trimmed)
    return url.protocol === 'https:' ? `${url.origin}${url.pathname}` : null
  } catch {
    return null
  }
}

export interface AirlineLogoProps {
  flight: FlightRecord
  /** Rendered when there is no usable logo URL or the image fails to load. */
  fallback?: ReactNode
}

/**
 * Renders the official airline logo inside a fixed-height white wrap, or
 * `fallback` when the URL is missing/invalid or the image errors. Error state
 * resets whenever the flight/logo URL changes.
 */
export function AirlineLogo({ flight, fallback = null }: AirlineLogoProps) {
  const logoUrl = validHttpsLogoUrl(flight.airlineLogoUrl)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [flight.flightId, logoUrl])

  if (!logoUrl || failed) return <>{fallback}</>

  const alt =
    (flight.airlineName && flight.airlineName.trim()) ||
    flight.airlineCode ||
    ''

  return (
    <span className="fb-airline-logo">
      <img
        className="fb-airline-logo-img"
        src={logoUrl}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </span>
  )
}

export default AirlineLogo
