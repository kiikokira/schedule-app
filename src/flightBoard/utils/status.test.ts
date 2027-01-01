import { describe, expect, it } from 'vitest'
import type { FlightStatus } from '../types/flight'
import {
  mapFlightStatus,
  statusLabelEn,
  statusLabelJa,
  statusTone,
} from './status'

const SCHEDULED = '2027-01-01T10:00:00.000Z'
const LATER = '2027-01-01T10:20:00.000Z'
const EARLIER = '2027-01-01T09:50:00.000Z'

describe('mapFlightStatus', () => {
  it('maps scheduled with no delay to Scheduled', () => {
    expect(mapFlightStatus('scheduled', 'departure', SCHEDULED, SCHEDULED)).toBe(
      'Scheduled',
    )
    expect(mapFlightStatus('scheduled', 'arrival', SCHEDULED, null)).toBe(
      'Scheduled',
    )
  })

  it('maps scheduled to Delayed only when estimated is later than scheduled', () => {
    expect(mapFlightStatus('scheduled', 'departure', SCHEDULED, LATER)).toBe(
      'Delayed',
    )
    expect(mapFlightStatus('scheduled', 'arrival', SCHEDULED, LATER)).toBe(
      'Delayed',
    )
    expect(mapFlightStatus('scheduled', 'departure', SCHEDULED, EARLIER)).toBe(
      'Scheduled',
    )
  })

  it('maps cancelled to Cancelled even if times suggest delay', () => {
    expect(mapFlightStatus('cancelled', 'departure', SCHEDULED, LATER)).toBe(
      'Cancelled',
    )
    expect(mapFlightStatus('cancelled', 'arrival', null, null)).toBe('Cancelled')
  })

  it('maps active by direction: Departed for departure, Active for arrival', () => {
    expect(mapFlightStatus('active', 'departure', SCHEDULED, LATER)).toBe(
      'Departed',
    )
    expect(mapFlightStatus('active', 'arrival', SCHEDULED, LATER)).toBe('Active')
  })

  it('maps landed and diverted', () => {
    expect(mapFlightStatus('landed', 'arrival', SCHEDULED, LATER)).toBe('Landed')
    expect(mapFlightStatus('landed', 'departure', SCHEDULED, LATER)).toBe(
      'Landed',
    )
    expect(mapFlightStatus('diverted', 'arrival', SCHEDULED, null)).toBe(
      'Diverted',
    )
  })

  it('returns Unknown for unknown, empty or null raw statuses', () => {
    expect(mapFlightStatus('incident', 'departure', SCHEDULED, LATER)).toBe(
      'Unknown',
    )
    expect(mapFlightStatus('', 'departure', SCHEDULED, LATER)).toBe('Unknown')
    expect(mapFlightStatus(null, 'departure', SCHEDULED, LATER)).toBe('Unknown')
    expect(mapFlightStatus(undefined, 'arrival', SCHEDULED, LATER)).toBe(
      'Unknown',
    )
  })

  it('never infers Boarding or FinalBoarding from time alone', () => {
    const past = '2020-01-01T00:00:00.000Z'
    const result = mapFlightStatus('scheduled', 'departure', past, past)
    expect(result).not.toBe('Boarding')
    expect(result).not.toBe('FinalBoarding')
    expect(result).toBe('Scheduled')
  })
})

describe('status labels and tones', () => {
  const allStatuses: FlightStatus[] = [
    'Scheduled',
    'Delayed',
    'Cancelled',
    'Boarding',
    'FinalBoarding',
    'Departed',
    'Active',
    'Landed',
    'Arrived',
    'Diverted',
    'Unknown',
  ]

  it('has non-empty Japanese and English labels for every status', () => {
    for (const status of allStatuses) {
      expect(statusLabelJa(status).length).toBeGreaterThan(0)
      expect(statusLabelEn(status).length).toBeGreaterThan(0)
    }
  })

  it('returns the spec label table in English and Japanese', () => {
    const expectedJa: Record<FlightStatus, string> = {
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
    const expectedEn: Record<FlightStatus, string> = {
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
    for (const status of allStatuses) {
      expect(statusLabelJa(status)).toBe(expectedJa[status])
      expect(statusLabelEn(status)).toBe(expectedEn[status])
    }
  })

  it('assigns tones by category', () => {
    expect(statusTone('Scheduled')).toBe('normal')
    expect(statusTone('Departed')).toBe('normal')
    expect(statusTone('Landed')).toBe('normal')
    expect(statusTone('Delayed')).toBe('warning')
    expect(statusTone('Boarding')).toBe('warning')
    expect(statusTone('FinalBoarding')).toBe('warning')
    expect(statusTone('Cancelled')).toBe('danger')
    expect(statusTone('Diverted')).toBe('danger')
    expect(statusTone('Unknown')).toBe('muted')
  })
})
