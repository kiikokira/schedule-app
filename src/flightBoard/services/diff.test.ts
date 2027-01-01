import { describe, expect, it } from 'vitest'
import type { FlightRecord } from '../types/flight'
import {
  DIFF_COMPARED_FIELDS,
  diffFlights,
  isGateChanged,
  mergeFlights,
} from './diff'

function makeRecord(overrides: Partial<FlightRecord> = {}): FlightRecord {
  return {
    flightId: 'departure|2027-01-01|NH14|HND|ITM',
    flightDate: '2027-01-01',
    direction: 'departure',
    flightNumber: 'NH14',
    airlineName: 'All Nippon Airways',
    airlineCode: 'NH',
    codeshareText: null,
    origin: 'HND',
    destination: 'ITM',
    domesticOrInternational: 'domestic',
    scheduledTime: '2027-01-01T01:00:00.000Z',
    estimatedTime: '2027-01-01T01:00:00.000Z',
    actualTime: null,
    terminal: '1',
    gate: 'A12',
    status: 'Scheduled',
    remarks: null,
    aircraftType: null,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'aviationstack',
    sourceUpdatedAt: null,
    fetchedAt: '2027-01-01T00:05:00.000Z',
    ...overrides,
  }
}

describe('isGateChanged', () => {
  it('requires both gates to exist and differ', () => {
    expect(isGateChanged('A12', 'B02')).toBe(true)
    expect(isGateChanged('A12', 'a12')).toBe(false)
    expect(isGateChanged(' a12 ', 'A12')).toBe(false)
    expect(isGateChanged('A12', 'A12')).toBe(false)
    expect(isGateChanged(null, 'B02')).toBe(false)
    expect(isGateChanged('A12', null)).toBe(false)
    expect(isGateChanged(undefined, 'B02')).toBe(false)
    expect(isGateChanged('A12', undefined)).toBe(false)
    expect(isGateChanged(null, null)).toBe(false)
    expect(isGateChanged('', 'A12')).toBe(false)
    expect(isGateChanged('A12', '   ')).toBe(false)
  })
})

describe('diffFlights', () => {
  it('reports no updates for identical snapshots', () => {
    const prev = [makeRecord()]
    const next = [makeRecord()]
    const diff = diffFlights(prev, next)
    expect(diff.updatedIds).toEqual([])
    expect(diff.gateChangedIds).toEqual([])
    expect(diff.gateChanges).toEqual([])
    expect(diff.addedIds).toEqual([])
    expect(diff.removedIds).toEqual([])
    expect(diff.unchangedIds).toEqual([prev[0].flightId])
  })

  it.each(['scheduledTime', 'estimatedTime', 'actualTime', 'terminal', 'gate', 'status', 'remarks'] as const)(
    'detects a change in %s',
    (field) => {
      const prev = [makeRecord()]
      let next: FlightRecord
      switch (field) {
        case 'scheduledTime':
          next = makeRecord({ scheduledTime: '2027-01-01T01:10:00.000Z' })
          break
        case 'estimatedTime':
          next = makeRecord({ estimatedTime: '2027-01-01T01:25:00.000Z' })
          break
        case 'actualTime':
          next = makeRecord({ actualTime: '2027-01-01T01:05:00.000Z' })
          break
        case 'terminal':
          next = makeRecord({ terminal: '2' })
          break
        case 'gate':
          next = makeRecord({ gate: 'B02' })
          break
        case 'status':
          next = makeRecord({ status: 'Delayed' })
          break
        case 'remarks':
          next = makeRecord({ remarks: 'Delayed due to weather' })
          break
      }

      const diff = diffFlights(prev, [next])
      expect(diff.updatedIds).toEqual([next.flightId])
      expect(diff.unchangedIds).toEqual([])
      if (field === 'gate') {
        expect(diff.gateChangedIds).toEqual([next.flightId])
        expect(diff.gateChanges).toEqual([
          { flightId: next.flightId, from: 'A12', to: 'B02' },
        ])
      } else {
        expect(diff.gateChangedIds).toEqual([])
      }
    },
  )

  it('exposes the exact compared fields from the plan', () => {
    expect([...DIFF_COMPARED_FIELDS]).toEqual([
      'scheduledTime',
      'estimatedTime',
      'actualTime',
      'terminal',
      'gate',
      'status',
      'remarks',
    ])
  })

  it('does not flag fields outside the compared list', () => {
    const prev = [makeRecord()]
    const next = [
      makeRecord({
        airlineName: 'Changed Airline',
        aircraftType: 'B787',
        latitude: 35.5,
        fetchedAt: '2027-01-01T01:00:00.000Z',
        sourceUpdatedAt: '2027-01-01T01:00:00.000Z',
        gateChangedFrom: 'X01',
      } as Partial<FlightRecord>),
    ]
    const diff = diffFlights(prev, next)
    expect(diff.updatedIds).toEqual([])
    expect(diff.unchangedIds).toEqual([prev[0].flightId])
  })

  it('treats missing and empty values consistently', () => {
    const prev = [makeRecord({ remarks: null, actualTime: null })]
    const next = [makeRecord({ remarks: '   ', actualTime: null })]
    expect(diffFlights(prev, next).updatedIds).toEqual([])

    const fromNull = [makeRecord({ remarks: null })]
    const toText = [makeRecord({ remarks: 'Info' })]
    expect(diffFlights(fromNull, toText).updatedIds).toHaveLength(1)
  })

  it('never detects a gate change when only one side has a gate', () => {
    const id = 'departure|2027-01-01|NH14|HND|ITM'
    const fromMissing = diffFlights(
      [makeRecord({ gate: null })],
      [makeRecord({ gate: 'B02' })],
    )
    expect(fromMissing.updatedIds).toEqual([id])
    expect(fromMissing.gateChangedIds).toEqual([])

    const toMissing = diffFlights(
      [makeRecord({ gate: 'A12' })],
      [makeRecord({ gate: null })],
    )
    expect(toMissing.updatedIds).toEqual([id])
    expect(toMissing.gateChangedIds).toEqual([])

    const bothMissing = diffFlights(
      [makeRecord({ gate: null })],
      [makeRecord({ gate: null })],
    )
    expect(bothMissing.updatedIds).toEqual([])
    expect(bothMissing.gateChangedIds).toEqual([])
  })

  it('reports added and removed ids separately from updated ids', () => {
    const keptPrev = makeRecord({ gate: 'A12' })
    const keptNext = makeRecord({ gate: 'B02' })
    const added = makeRecord({
      flightId: 'departure|2027-01-01|NH15|HND|CTS',
      flightNumber: 'NH15',
      destination: 'CTS',
    })
    const removed = makeRecord({
      flightId: 'departure|2027-01-01|NH16|HND|FUK',
      flightNumber: 'NH16',
      destination: 'FUK',
    })
    const diff = diffFlights([keptPrev, removed], [keptNext, added])
    expect(diff.updatedIds).toEqual([keptPrev.flightId])
    expect(diff.addedIds).toEqual([added.flightId])
    expect(diff.removedIds).toEqual([removed.flightId])
    expect(diff.gateChangedIds).toEqual([keptPrev.flightId])
  })

  it('handles empty snapshots', () => {
    const records = [makeRecord(), makeRecord({ flightId: 'id-2' })]
    const fromEmpty = diffFlights([], records)
    expect(fromEmpty.addedIds).toEqual(['departure|2027-01-01|NH14|HND|ITM', 'id-2'])
    expect(fromEmpty.updatedIds).toEqual([])
    expect(fromEmpty.removedIds).toEqual([])

    const toEmpty = diffFlights(records, [])
    expect(toEmpty.removedIds).toEqual(['departure|2027-01-01|NH14|HND|ITM', 'id-2'])
    expect(toEmpty.addedIds).toEqual([])
    expect(toEmpty.updatedIds).toEqual([])
  })
})

describe('mergeFlights', () => {
  it('keeps prev-only records, updates matches, and appends new records', () => {
    const kept = makeRecord()
    const updated = makeRecord({
      flightId: 'departure|2027-01-01|NH15|HND|CTS',
      flightNumber: 'NH15',
      destination: 'CTS',
      status: 'Delayed',
      estimatedTime: '2027-01-01T02:15:00.000Z',
    })
    const stale = makeRecord({
      flightId: 'departure|2027-01-01|NH16|HND|FUK',
      flightNumber: 'NH16',
      destination: 'FUK',
    })

    const nextUpdated = { ...updated, gate: 'C03' }
    const added = makeRecord({
      flightId: 'departure|2027-01-01|NH17|HND|OKA',
      flightNumber: 'NH17',
      destination: 'OKA',
      gate: 'D01',
    })

    const merged = mergeFlights([kept, updated, stale], [nextUpdated, added])

    expect(merged.map((r) => r.flightNumber)).toEqual(['NH14', 'NH15', 'NH16', 'NH17'])
    expect(merged[0]).toEqual(kept)
    expect(merged[1]).toMatchObject({
      flightNumber: 'NH15',
      status: 'Delayed',
      gate: 'C03',
      gateChangedFrom: 'A12',
    })
    expect(merged[2]).toEqual(stale)
    expect(merged[3]).toEqual(added)
  })

  it('sets gateChangedFrom only when both gates exist and differ', () => {
    const noPrevGate = makeRecord({ gate: null })
    const withGate = makeRecord({ gate: 'B02' })
    const merged1 = mergeFlights([noPrevGate], [withGate])
    expect(merged1[0].gateChangedFrom).toBeNull()

    const withPrevGate = makeRecord({ gate: 'A12' })
    const noNextGate = makeRecord({ gate: null })
    const merged2 = mergeFlights([withPrevGate], [noNextGate])
    expect(merged2[0].gateChangedFrom).toBeNull()
  })

  it('does not mark a gate change for equal gates (case/whitespace insensitive)', () => {
    const prev = makeRecord({ gate: 'A12' })
    const next = makeRecord({ gate: 'a12 ' })
    const merged = mergeFlights([prev], [next])
    expect(merged[0].gateChangedFrom).toBeNull()
  })

  it('carries forward an ongoing gate change while the gate stays unchanged', () => {
    const prev = makeRecord({ gate: 'B02', gateChangedFrom: 'A12' })
    const next = makeRecord({ gate: 'B02', status: 'Delayed' })
    const merged = mergeFlights([prev], [next])
    expect(merged[0]).toMatchObject({
      gate: 'B02',
      gateChangedFrom: 'A12',
      status: 'Delayed',
    })
  })

  it('replaces the previous gate when the gate changes again', () => {
    const prev = makeRecord({ gate: 'B02', gateChangedFrom: 'A12' })
    const next = makeRecord({ gate: 'C03' })
    const merged = mergeFlights([prev], [next])
    expect(merged[0].gateChangedFrom).toBe('B02')
  })

  it('does not mutate its inputs', () => {
    const prev = [makeRecord({ gate: 'A12' })]
    const next = [makeRecord({ gate: 'B02' })]
    const prevSnapshot = structuredClone(prev)
    const nextSnapshot = structuredClone(next)

    const merged = mergeFlights(prev, next)
    expect(merged[0].gateChangedFrom).toBe('A12')
    expect(prev).toEqual(prevSnapshot)
    expect(next).toEqual(nextSnapshot)
    expect(next[0].gateChangedFrom).toBeUndefined()
  })

  it('returns an empty list when both inputs are empty', () => {
    expect(mergeFlights([], [])).toEqual([])
  })
})
