import type { FlightDirection, FlightStatus } from '../types/flight'
import { minutesBetween } from './time'

export type StatusTone = 'normal' | 'warning' | 'danger' | 'muted'

/**
 * Maps Aviationstack `flight_status` plus the direction's own scheduled/estimated
 * times to a display status. Never infers Boarding/FinalBoarding from time alone.
 */
export function mapFlightStatus(
  rawStatus: string | null | undefined,
  direction: FlightDirection,
  scheduledTime: string | null | undefined,
  estimatedTime: string | null | undefined,
): FlightStatus {
  const normalized = (rawStatus ?? '').trim().toLowerCase()

  switch (normalized) {
    case 'cancelled':
      return 'Cancelled'
    case 'diverted':
      return 'Diverted'
    case 'landed':
      return 'Landed'
    case 'active':
      return direction === 'departure' ? 'Departed' : 'Active'
    case 'scheduled': {
      const delay = minutesBetween(scheduledTime, estimatedTime)
      if (delay !== null && delay > 0) return 'Delayed'
      return 'Scheduled'
    }
    default:
      return 'Unknown'
  }
}

const STATUS_LABELS_JA: Record<FlightStatus, string> = {
  Scheduled: '定刻',
  Delayed: '遅延',
  Cancelled: '欠航',
  Boarding: '搭乗中',
  FinalBoarding: '最終搭乗',
  Departed: '出発済み',
  Active: '飛行中',
  Landed: '着陸済み',
  Arrived: '到着済み',
  Diverted: '目的地変更',
  Unknown: '不明',
}

const STATUS_LABELS_EN: Record<FlightStatus, string> = {
  Scheduled: 'Scheduled',
  Delayed: 'Delayed',
  Cancelled: 'Cancelled',
  Boarding: 'Boarding',
  FinalBoarding: 'Final Boarding',
  Departed: 'Departed',
  Active: 'Active',
  Landed: 'Landed',
  Arrived: 'Arrived',
  Diverted: 'Diverted',
  Unknown: 'Unknown',
}

const STATUS_TONES: Record<FlightStatus, StatusTone> = {
  Scheduled: 'normal',
  Delayed: 'warning',
  Cancelled: 'danger',
  Boarding: 'warning',
  FinalBoarding: 'warning',
  Departed: 'normal',
  Active: 'normal',
  Landed: 'normal',
  Arrived: 'normal',
  Diverted: 'danger',
  Unknown: 'muted',
}

export function statusLabelJa(status: FlightStatus): string {
  return STATUS_LABELS_JA[status] ?? STATUS_LABELS_JA.Unknown
}

export function statusLabelEn(status: FlightStatus): string {
  return STATUS_LABELS_EN[status] ?? STATUS_LABELS_EN.Unknown
}

export function statusTone(status: FlightStatus): StatusTone {
  return STATUS_TONES[status] ?? 'muted'
}
