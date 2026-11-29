import { describe, it, expect } from 'vitest'
import { FADE_HOLD_MS, FADE_IN_MS, FADE_OUT_MS, navFor } from './sfcSceneNav'
import type { Interactable } from './sfcScene'

const item = (patch: Partial<Interactable>): Interactable => ({
  id: 'x',
  x: 0,
  y: 0,
  r: 10,
  title: 'もの',
  kind: 'panel',
  ...patch,
})

describe('navFor', () => {
  it('turns a portal into a labelled transition', () => {
    const r = navFor(item({ kind: 'portal', to: { scene: 'mu-1f', x: 20, y: 30 } }))
    expect(r).toEqual({
      kind: 'transition',
      to: { scene: 'mu-1f', x: 20, y: 30 },
      label: 'Μメディアセンター 1F',
    })
  })

  it('labels the exit transition with the campus title', () => {
    const r = navFor(item({ kind: 'portal', to: { scene: 'campus', x: 1, y: 2 } }))
    expect(r).toEqual({ kind: 'transition', to: { scene: 'campus', x: 1, y: 2 }, label: 'SFCキャンパス' })
  })

  it('maps panels to their sheets', () => {
    expect(navFor(item({ kind: 'quest', title: '看板' }))).toEqual({ kind: 'quest' })
    expect(navFor(item({ kind: 'panel', panel: 'elevator', title: 'EV' }))).toEqual({ kind: 'elevator' })
    expect(navFor(item({ kind: 'panel', panel: 'today', text: '説明' }))).toEqual({ kind: 'info' })
    expect(navFor(item({ kind: 'panel', text: '説明' }))).toEqual({ kind: 'info' })
  })

  it('returns null when there is nothing nearby', () => {
    expect(navFor(null)).toBeNull()
  })

  it('ignores a portal without a destination', () => {
    expect(navFor(item({ kind: 'portal' }))).toBeNull()
  })
})

describe('fade timings', () => {
  it('adds up to about one second', () => {
    expect(FADE_OUT_MS + FADE_HOLD_MS + FADE_IN_MS).toBe(1000)
  })
})
