import type { FlightRecord } from '../types/flight'

export const DIFF_COMPARED_FIELDS = [
  'scheduledTime',
  'estimatedTime',
  'actualTime',
  'terminal',
  'gate',
  'status',
  'remarks',
] as const

export type DiffComparedField = (typeof DIFF_COMPARED_FIELDS)[number]

export interface GateChange {
  flightId: string
  from: string
  to: string
}

export interface FlightDiffResult {
  /** Ids present in both snapshots where a compared field changed. */
  updatedIds: string[]
  /** Ids where both snapshots have a non-empty gate and the gates differ. */
  gateChangedIds: string[]
  /** Detailed previous/current gate pairs for `gateChangedIds`. */
  gateChanges: GateChange[]
  /** Ids only present in the next snapshot. */
  addedIds: string[]
  /** Ids only present in the previous snapshot. */
  removedIds: string[]
  /** Ids present in both snapshots with no compared field changes. */
  unchangedIds: string[]
}

function normalizeComparable(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  }
  return String(value)
}

function normalizedGate(gate: string | null | undefined): string | null {
  if (typeof gate !== 'string') return null
  const trimmed = gate.trim()
  return trimmed === '' ? null : trimmed.toUpperCase()
}

/**
 * Gate change is only detected when BOTH previous and next gates exist and differ.
 * Missing data on either side never produces a gate change.
 */
export function isGateChanged(
  prevGate: string | null | undefined,
  nextGate: string | null | undefined,
): boolean {
  const prev = normalizedGate(prevGate)
  const next = normalizedGate(nextGate)
  return prev !== null && next !== null && prev !== next
}

function fieldChanged(
  prev: FlightRecord,
  next: FlightRecord,
  field: DiffComparedField,
): boolean {
  if (field === 'gate') {
    return normalizedGate(prev.gate) !== normalizedGate(next.gate)
  }
  return normalizeComparable(prev[field]) !== normalizeComparable(next[field])
}

export function diffFlights(
  prevRecords: readonly FlightRecord[],
  nextRecords: readonly FlightRecord[],
): FlightDiffResult {
  const prevById = new Map<string, FlightRecord>()
  for (const record of prevRecords) {
    prevById.set(record.flightId, record)
  }

  const nextById = new Map<string, FlightRecord>()
  for (const record of nextRecords) {
    nextById.set(record.flightId, record)
  }

  const updatedIds: string[] = []
  const gateChangedIds: string[] = []
  const gateChanges: GateChange[] = []
  const addedIds: string[] = []
  const unchangedIds: string[] = []

  const seen = new Set<string>()
  for (const next of nextRecords) {
    if (seen.has(next.flightId)) continue
    seen.add(next.flightId)

    const prev = prevById.get(next.flightId)
    if (!prev) {
      addedIds.push(next.flightId)
      continue
    }

    const changed = DIFF_COMPARED_FIELDS.some((field) =>
      fieldChanged(prev, next, field),
    )
    if (changed) {
      updatedIds.push(next.flightId)
    } else {
      unchangedIds.push(next.flightId)
    }

    if (isGateChanged(prev.gate, next.gate)) {
      gateChangedIds.push(next.flightId)
      gateChanges.push({
        flightId: next.flightId,
        from: (prev.gate ?? '').trim(),
        to: (next.gate ?? '').trim(),
      })
    }
  }

  const removedIds: string[] = []
  for (const prev of prevRecords) {
    if (!nextById.has(prev.flightId) && !removedIds.includes(prev.flightId)) {
      removedIds.push(prev.flightId)
    }
  }

  return {
    updatedIds,
    gateChangedIds,
    gateChanges,
    addedIds,
    removedIds,
    unchangedIds,
  }
}

function mergeRecord(prev: FlightRecord, next: FlightRecord): FlightRecord {
  if (isGateChanged(prev.gate, next.gate)) {
    return { ...next, gateChangedFrom: (prev.gate ?? '').trim() }
  }

  const prevGate = normalizedGate(prev.gate)
  const nextGate = normalizedGate(next.gate)
  // Keep a previously announced gate change while the gate remains the same.
  if (prev.gateChangedFrom && prevGate !== null && prevGate === nextGate) {
    return { ...next, gateChangedFrom: prev.gateChangedFrom }
  }
  if (next.gateChangedFrom) {
    return { ...next, gateChangedFrom: next.gateChangedFrom }
  }
  return { ...next, gateChangedFrom: null }
}

/**
 * Merges a fresh snapshot into existing records:
 * - matching ids are replaced by the next version (carrying `gateChangedFrom`
 *   only when both gates exist and differ, or when a previous change is ongoing)
 * - ids only in `prev` are kept
 * - ids only in `next` are appended in their original order
 */
export function mergeFlights(
  prevRecords: readonly FlightRecord[],
  nextRecords: readonly FlightRecord[],
): FlightRecord[] {
  const nextById = new Map<string, FlightRecord>()
  for (const record of nextRecords) {
    nextById.set(record.flightId, record)
  }

  const merged: FlightRecord[] = []
  const emitted = new Set<string>()

  for (const prev of prevRecords) {
    if (emitted.has(prev.flightId)) continue
    emitted.add(prev.flightId)
    const next = nextById.get(prev.flightId)
    merged.push(next ? mergeRecord(prev, next) : prev)
  }

  for (const next of nextRecords) {
    if (emitted.has(next.flightId)) continue
    emitted.add(next.flightId)
    merged.push(next)
  }

  return merged
}
