import { describe, expect, it } from 'vitest'
import {
  buildDemoFlights,
  createDemoProvider,
  demoProvider,
} from './demoProvider'

const BASE = '2027-01-01T03:00:00.000Z'

describe('buildDemoFlights', () => {
  it('returns 8 departures and 8 arrivals', () => {
    expect(buildDemoFlights('departure', BASE)).toHaveLength(8)
    expect(buildDemoFlights('arrival', BASE)).toHaveLength(8)
  })

  it('marks every record as demo with clearly fake flight numbers and labels', () => {
    const all = [
      ...buildDemoFlights('departure', BASE),
      ...buildDemoFlights('arrival', BASE),
    ]
    for (const record of all) {
      expect(record.source).toBe('demo')
      expect(record.source).not.toBe('aviationstack')
      expect(record.sourceUpdatedAt).toBeNull()
      expect(record.flightNumber).toMatch(/^DM\d{3}$/)
      expect(record.airlineName).toContain('DEMO')
      expect(record.remarks).toContain('DEMO')
      expect(record.flightId.length).toBeGreaterThan(0)
    }
  })

  it('would never be confused with live source records', () => {
    const all = [
      ...buildDemoFlights('departure', BASE),
      ...buildDemoFlights('arrival', BASE),
    ]
    expect(all.every((record) => record.source !== 'aviationstack')).toBe(true)
    expect(all.every((record) => record.source === 'demo')).toBe(true)
  })

  it('contains both domestic and international flights', () => {
    const all = [
      ...buildDemoFlights('departure', BASE),
      ...buildDemoFlights('arrival', BASE),
    ]
    expect(all.some((r) => r.domesticOrInternational === 'domestic')).toBe(true)
    expect(all.some((r) => r.domesticOrInternational === 'international')).toBe(
      true,
    )
  })

  it('contains varied statuses across the demo dataset', () => {
    const all = [
      ...buildDemoFlights('departure', BASE),
      ...buildDemoFlights('arrival', BASE),
    ]
    const statuses = new Set(all.map((r) => r.status))
    for (const expected of [
      'Scheduled',
      'Delayed',
      'Cancelled',
      'Departed',
      'Active',
      'Landed',
    ]) {
      expect(statuses.has(expected as never)).toBe(true)
    }
  })

  it('is deterministic for a given base ISO timestamp', () => {
    const first = buildDemoFlights('departure', BASE)
    const second = buildDemoFlights('departure', BASE)
    expect(first).toEqual(second)
    expect(first[0].fetchedAt).toBe('2027-01-01T03:00:00.000Z')
  })

  it('shifts times relative to the provided base timestamp', () => {
    const otherBase = '2027-01-02T03:00:00.000Z'
    const first = buildDemoFlights('departure', BASE)
    const second = buildDemoFlights('departure', otherBase)
    expect(first[0].scheduledTime).not.toBe(second[0].scheduledTime)
    expect(new Date(second[0].scheduledTime ?? '').getTime()).toBeGreaterThan(
      new Date(first[0].scheduledTime ?? '').getTime(),
    )
  })

  it('produces unique flight ids per direction', () => {
    for (const direction of ['departure', 'arrival'] as const) {
      const records = buildDemoFlights(direction, BASE)
      const ids = new Set(records.map((r) => r.flightId))
      expect(ids.size).toBe(records.length)
    }
  })

  it('uses HND as origin for departures and destination for arrivals', () => {
    for (const record of buildDemoFlights('departure', BASE)) {
      expect(record.origin).toBe('HND')
      expect(record.destination).not.toBe('HND')
      expect(record.direction).toBe('departure')
    }
    for (const record of buildDemoFlights('arrival', BASE)) {
      expect(record.destination).toBe('HND')
      expect(record.origin).not.toBe('HND')
      expect(record.direction).toBe('arrival')
    }
  })

  it('uses only null or clearly DEMO codeshare labels, never real codeshares', () => {
    const all = [
      ...buildDemoFlights('departure', BASE),
      ...buildDemoFlights('arrival', BASE),
    ]
    const withCodeshare = all.filter((record) => record.codeshareText !== null)
    expect(withCodeshare.length).toBeGreaterThanOrEqual(2)
    expect(withCodeshare.length).toBeLessThan(all.length)
    for (const record of all) {
      if (record.codeshareText !== null) {
        expect(record.codeshareText).toContain('DEMO')
        expect(record.codeshareText).toMatch(/^DEMOコードシェア [A-Z]{2}\d+$/)
      }
    }
  })

  it('fills terminal/gate and keeps unavailable live fields null', () => {
    const records = buildDemoFlights('arrival', BASE)
    for (const record of records) {
      expect(record.terminal).not.toBeNull()
      expect(record.gate).not.toBeNull()
      expect(record.latitude).toBeNull()
      expect(record.longitude).toBeNull()
      expect(record.altitude).toBeNull()
      expect(record.speed).toBeNull()
    }
  })
})

describe('demo provider', () => {
  it('exposes demo provider metadata and never reports itself as live', () => {
    expect(demoProvider.id).toBe('demo')
    expect(demoProvider.name).toBe('DEMO')
    expect(demoProvider.isLive).toBe(false)
  })

  it('fetches demo flights for both directions', async () => {
    const provider = createDemoProvider(BASE)
    const departures = await provider.fetchFlights('departure')
    const arrivals = await provider.fetchFlights('arrival')
    expect(departures).toHaveLength(8)
    expect(arrivals).toHaveLength(8)
    expect(departures.every((r) => r.source === 'demo')).toBe(true)
    expect(arrivals.every((r) => r.source === 'demo')).toBe(true)
  })

  it('rejects when the abort signal is already aborted', async () => {
    const provider = createDemoProvider(BASE)
    const controller = new AbortController()
    controller.abort()
    await expect(
      provider.fetchFlights('departure', controller.signal),
    ).rejects.toThrow()
  })
})
