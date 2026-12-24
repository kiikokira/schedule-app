/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import metaRaw from '../../artifacts/sfc-map-phase29/research/phase29-scene-meta.json?raw'
import texRaw from '../../public/sfc-3d/phase29/textures/p29-textures-manifest.json?raw'
import {
  PHASE29_GROUND,
  PHASE29_START_LOCAL,
  PHASE29_TARGET_BUILDING_IDS,
  isInPhase29Footprint,
  isPhase29TargetBuilding,
  phase29DistanceMeters,
  phase29StartScreenPoint,
  samplePhase29Elevation,
} from './sfcPhase29Assets'

const meta = JSON.parse(metaRaw) as {
  schema: string; output: { file: string; bytes: number; sha256: string | null }
  targetArea: { targetBuildingIds: string[] }
  groundStructure: typeof PHASE29_GROUND & { stairTopEast: number; stairBottomEast: number; eastLandingFarEast: number; westLandingFarEast: number }
  buildings: Array<{ buildingId: string; heightVerified: boolean; entranceIds: string[]; portalFrames: number }>
  totals: Record<string, number | boolean | string>
  materials: number; images: number
}
const tex = JSON.parse(texRaw) as {
  sourcePolicy: string
  files: Record<string, { bytes: number; sha256: string }>
}

const params = { theta_deg: -12, tilt: 0.78, scale: 2, origin: { ox: -264.43, oy: 1454.41 }, canvas: { w: 1626, h: 1462 } }

describe('Phase 29 dedicated SFC main-entrance scene assets', () => {
  it('identifies the four official target buildings and keeps all heights as estimates', () => {
    expect(meta.schema).toBe('phase29-sfc-front-scene-v1')
    expect(meta.targetArea.targetBuildingIds).toEqual(['B041', 'B042', 'B048', 'B057'])
    expect(PHASE29_TARGET_BUILDING_IDS).toEqual(['B041', 'B042', 'B048', 'B057'])
    expect(meta.buildings.map((b) => b.buildingId)).toEqual(['B041', 'B042', 'B048', 'B057'])
    for (const b of meta.buildings) {
      expect(b.heightVerified, b.buildingId).toBe(false)
      expect(b.portalFrames).toBe(b.entranceIds.length)
    }
    expect(meta.buildings.reduce((s, b) => s + b.entranceIds.length, 0)).toBe(11)
    expect(isPhase29TargetBuilding('B041')).toBe(true)
    expect(isPhase29TargetBuilding('B048')).toBe(true)
    expect(isPhase29TargetBuilding('B057')).toBe(true)
    expect(isPhase29TargetBuilding('B074')).toBe(false)
  })

  it('matches the authored staircase dimensions, elevations and step count', () => {
    expect(meta.groundStructure.centerEast).toBe(PHASE29_GROUND.centerEast)
    expect(meta.groundStructure.centerNorth).toBe(PHASE29_GROUND.centerNorth)
    expect(meta.groundStructure.topElevationMeters).toBe(PHASE29_GROUND.topElevationMeters)
    expect(meta.groundStructure.bottomElevationMeters).toBe(PHASE29_GROUND.bottomElevationMeters)
    expect(meta.groundStructure.stepCount).toBe(21)
    expect(meta.groundStructure.stairTopEast).toBeCloseTo(-355.45, 2)
    expect(meta.groundStructure.stairBottomEast).toBe(-329)
    expect(meta.groundStructure.eastLandingFarEast).toBe(-321)
    expect(meta.groundStructure.westLandingFarEast).toBe(-367)
    expect(meta.totals.stairSteps).toBe(21)
    expect(meta.totals.targetBuildings).toBe(4)
    expect(meta.totals.verticalFins as number).toBeGreaterThan(150)
    expect(meta.totals.entranceCanopies).toBe(11)
    expect(meta.totals.portalFrames).toBe(11)
    expect(meta.totals.canopySupports).toBe(22)
    expect(meta.materials).toBe(13)
    expect(meta.images).toBe(9)
  })

  it('samples the dedicated stair elevation and blends outside the footprint', () => {
    expect(samplePhase29Elevation(-344, -282, 20)).toBeGreaterThan(30.2)
    expect(samplePhase29Elevation(-359, -282, 20)).toBe(31.9)
    expect(samplePhase29Elevation(-325, -282, 20)).toBe(28.95)
    const midpoint = samplePhase29Elevation(-342.225, -282, 20)
    expect(midpoint).toBeGreaterThan(28.95)
    expect(midpoint).toBeLessThan(31.9)
    expect(samplePhase29Elevation(-400, -282, 20)).toBe(20)
    expect(isInPhase29Footprint(-344, -282)).toBe(true)
    expect(isInPhase29Footprint(-344, -250)).toBe(false)
    expect(phase29DistanceMeters(-344, -282)).toBe(0)
    expect(phase29DistanceMeters(-344, -299)).toBe(17)
  })

  it('provides a finite lower-landing start point and a nine-file texture manifest', () => {
    const start = phase29StartScreenPoint(params)
    expect(Number.isFinite(start.x)).toBe(true)
    expect(Number.isFinite(start.y)).toBe(true)
    expect(PHASE29_START_LOCAL.yaw).toBeLessThan(0)
    expect(Object.keys(tex.files).sort()).toEqual([
      'p29_alpha_facade.jpg', 'p29_mu_facade.jpg', 'p29_mu_glass.jpg', 'p29_omega_facade.jpg',
      'p29_paving.jpg', 'p29_roof.jpg', 'p29_sign.jpg', 'p29_stair_concrete.jpg', 'p29_water.jpg',
    ])
    expect(tex.sourcePolicy).toContain('No Street View')
    expect(meta.output.file).toBe('public/sfc-3d/phase29/sfc-front-cascade-scene-phase29.glb')
    expect(meta.output.bytes).toBeGreaterThan(800000)
    expect(meta.output.sha256).toMatch(/^[0-9a-f]{64}$/)
  })
})
