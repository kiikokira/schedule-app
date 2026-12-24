import { beforeEach, describe, expect, it } from 'vitest'
import {
  SFC_MODE_BRIDGE_KEY,
  clearSharedPlayerState,
  loadSharedPlayerState,
  saveSharedPlayerState,
} from './sfcFinal25DModeBridge'
import type { Final25DPlayerState } from './sfcFinal25DPlayer'

const state: Final25DPlayerState = {
  id: 'sfc-final25d-player',
  x: 399.2,
  y: 1318.8,
  facing: 'down',
  moving: false,
  mode: 'outdoor',
  buildingId: null,
  spawned: true,
  spawnStatus: 'provisional',
  spawnLabel: '南門付近',
  spawnSourceId: 'phase6b-wn003',
  spawnEvidence: {
    kind: 'candidate_node',
    sourceId: 'phase6b-wn003',
    status: 'provisional',
    confidence: 'medium',
    label: '南門付近',
    source: 'test',
  },
  currentEntranceId: null,
  currentExitId: null,
  indoorMapState: 'not_verified',
  transitionState: 'idle',
}

describe('Phase 25 mode bridge', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    clearSharedPlayerState()
  })

  it('shares player coordinates between aerial, first-person and 2.5D', () => {
    saveSharedPlayerState(state)
    expect(window.sessionStorage.getItem(SFC_MODE_BRIDGE_KEY)).toContain('399.2')
    const loaded = loadSharedPlayerState()
    expect(loaded).not.toBeNull()
    expect(loaded!.x).toBe(399.2)
    expect(loaded!.y).toBe(1318.8)
    expect(loaded!.mode).toBe('outdoor')
  })

  it('preserves indoor building state and rejects corrupted storage', () => {
    saveSharedPlayerState({ ...state, mode: 'indoor', buildingId: 'B016', currentEntranceId: 'EC001' })
    const loaded = loadSharedPlayerState()
    expect(loaded!.mode).toBe('indoor')
    expect(loaded!.buildingId).toBe('B016')
    window.sessionStorage.setItem(SFC_MODE_BRIDGE_KEY, '{bad json')
    expect(loadSharedPlayerState()).toBeNull()
    window.sessionStorage.setItem(SFC_MODE_BRIDGE_KEY, JSON.stringify({ version: 1, state: { x: 'bad', y: 1 } }))
    expect(loadSharedPlayerState()).toBeNull()
    clearSharedPlayerState()
    expect(loadSharedPlayerState()).toBeNull()
  })
})
