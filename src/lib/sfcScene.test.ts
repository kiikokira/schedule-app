import { describe, it, expect } from 'vitest'
import { HOTSPOTS, ZOOM } from './sfcCampusMap'
import { isWalkable } from './sfcCampusMovement'
import { LIBRARY_FLOORS, LIBRARY_SCENE_IDS, type LibrarySceneId } from './sfcLibraryFloors'
import { elevatorLanding, findNearby, getScene, indoorSpriteScale, type SceneId } from './sfcScene'

describe('getScene campus', () => {
  it('keeps the outdoor hotspots as interactables', () => {
    const s = getScene('campus')
    expect(s.isIndoor).toBe(false)
    expect(s.zoom).toBe(ZOOM)
    expect(ZOOM).toBeLessThanOrEqual(1.1)
    expect(s.interactables.length).toBe(HOTSPOTS.length)
    expect(s.interactables.find((i) => i.id === 'namiki-board')?.kind).toBe('quest')
  })

  it('turns the media centre hotspot into a portal to 1F', () => {
    const s = getScene('campus')
    const mu = s.interactables.find((i) => i.id === 'media-center')
    expect(mu?.kind).toBe('portal')
    expect(mu?.to?.scene).toBe('mu-1f')
    const f = LIBRARY_FLOORS['mu-1f']
    const target = { x: mu!.to!.x, y: mu!.to!.y }
    expect(isWalkable(target, getScene('mu-1f').walk)).toBe(true)
    expect(f.spawn).toEqual(target)
  })

  it('keeps the other buildings as plain info panels', () => {
    const s = getScene('campus')
    for (const id of ['main-building', 'sigma-cafeteria', 'grad-tau']) {
      const item = s.interactables.find((i) => i.id === id)
      expect(item?.kind).toBe('panel')
      expect(item?.to).toBeUndefined()
      expect(item?.text).toBeTruthy()
    }
  })

  it('never shows a not-ready message', () => {
    const dump = JSON.stringify(getScene('campus').interactables)
    expect(dump).not.toContain('準備中')
  })
})

describe('getScene interiors', () => {
  it('builds indoor scenes from the floor data', () => {
    const s = getScene('mu-2f')
    expect(s.isIndoor).toBe(true)
    expect(s.zoom).toBeCloseTo(1.45)
    expect(s.title).toBe('Μメディアセンター 2F')
    expect(s.mapW).toBe(LIBRARY_FLOORS['mu-2f'].mapW)
    expect(s.areaAt(100, 100)).toBe('DVD・CD')
    expect(s.interactables.some((i) => i.panel === 'elevator')).toBe(true)
    expect(s.labels.length).toBe(LIBRARY_FLOORS['mu-2f'].rooms.length)
  })

  it('falls back to the floor title outside every room', () => {
    const s = getScene('mu-3f')
    expect(s.areaAt(4, 4)).toBe('Μメディアセンター 3F')
  })

  it('turns stairs into portals that land on walkable ground', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      const s = getScene(id)
      const portals = s.interactables.filter((i) => i.kind === 'portal')
      expect(portals.length).toBeGreaterThan(0)
      for (const p of portals) {
        expect(p.to).toBeDefined()
        const target = getScene(p.to!.scene)
        expect(isWalkable({ x: p.to!.x, y: p.to!.y }, target.walk), `${id}: ${p.title}`).toBe(true)
      }
    }
  })

  it('has one elevator panel per floor', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      const elevators = getScene(id).interactables.filter((i) => i.panel === 'elevator')
      expect(elevators.length, id).toBe(1)
    }
  })

  it('puts the today panel on the first floor only', () => {
    const withToday = LIBRARY_SCENE_IDS.filter((id) =>
      getScene(id).interactables.some((i) => i.panel === 'today'),
    )
    expect(withToday).toEqual(['mu-1f'])
  })

  it('sends the entrance door back to the campus', () => {
    const exit = getScene('mu-1f').interactables.find((i) => i.title === '入口')
    expect(exit?.kind).toBe('portal')
    expect(exit?.to?.scene).toBe('campus')
    expect(isWalkable({ x: exit!.to!.x, y: exit!.to!.y }, getScene('campus').walk)).toBe(true)
  })

  it('lands the elevator on walkable ground on every floor', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      const landing = elevatorLanding(id)
      expect(landing.scene).toBe(id)
      expect(isWalkable({ x: landing.x, y: landing.y }, getScene(id).walk), id).toBe(true)
    }
  })

  it('caches the scene objects', () => {
    expect(getScene('mu-1f')).toBe(getScene('mu-1f'))
  })
})

describe('findNearby', () => {
  it('finds the nearest interactable within its radius', () => {
    const s = getScene('campus')
    const h = s.interactables[0]
    expect(findNearby(s, h.x, h.y)?.id).toBe(h.id)
    expect(findNearby(s, -500, -500)).toBeNull()
  })

  it('picks the closer of two overlapping radii', () => {
    const s = getScene('campus')
    const a = s.interactables.find((i) => i.id === 'media-center')!
    const found = findNearby(s, a.x + 4, a.y)
    expect(found?.id).toBe('media-center')
  })

  it('does not find the exit right after entering the first floor', () => {
    const s = getScene('mu-1f')
    expect(isWalkable(s.spawn, s.walk)).toBe(true)
    expect(findNearby(s, s.spawn.x, s.spawn.y)).toBeNull()
  })
})

describe('scene ids', () => {
  it('resolves every id to a scene', () => {
    const ids: SceneId[] = ['campus', ...LIBRARY_SCENE_IDS] as SceneId[]
    for (const id of ids) {
      const s = getScene(id)
      expect(s.id).toBe(id)
      expect(s.mapW).toBeGreaterThan(0)
      expect(s.mapH).toBeGreaterThan(0)
      expect(s.spawn).toBeDefined()
    }
    const library: LibrarySceneId = 'mu-b1'
    expect(getScene(library).isIndoor).toBe(true)
  })
})

describe('full campus hotspots', () => {
  it('exposes info hotspots for the new campus areas', () => {
    const ids = HOTSPOTS.map((h) => h.id)
    for (const id of ['nursing', 'junior-high', 'beta-village', 'h-village', 'nu-building']) {
      expect(ids).toContain(id)
    }
  })
})

describe('scene scale and zoom', () => {
  it('narrows the indoor view slightly', () => {
    expect(getScene('mu-1f').zoom).toBeCloseTo(1.45)
  })

  it('makes the basement student smaller than upper floors and both smaller than 1', () => {
    expect(indoorSpriteScale('mu-b1')).toBe(0.5)
    for (const id of ['mu-1f', 'mu-2f', 'mu-3f'] as const) {
      const s = indoorSpriteScale(id)
      expect(s).toBeGreaterThan(indoorSpriteScale('mu-b1'))
      expect(s).toBeLessThan(1)
    }
  })
})
