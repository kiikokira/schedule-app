/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import metaRaw from '../../artifacts/sfc-map-phase28/research/buildings-glb-meta.json?raw'
import terrainRaw from '../../public/sfc-aerial/terrain-phase26.json?raw'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import {
  PHASE28_TERRAIN_SEGMENTS,
  PHASE28_VEGETATION,
  phase28CoversTerrainGrid,
  phase28TerrainSegments,
  summarizePhase28Buildings,
  type Phase28BuildingsGlbMeta,
} from './sfcPhase28Assets'
import type { Phase26TerrainHi } from './sfcPhase26Assets'

const meta = JSON.parse(metaRaw) as Phase28BuildingsGlbMeta
const terrain = JSON.parse(terrainRaw) as Phase26TerrainHi
const mapData = JSON.parse(mapRaw) as { buildings: { bid: string }[] }

describe('Phase 28 building GLB and landscape assets', () => {
  it('keeps all 80 official footprints, 93 doors, 23 facades and 8 roof classes', () => {
    expect(meta.schema).toBe('phase28-sfc-buildings-glb-v1')
    expect(meta.buildingCount).toBe(80)
    expect(meta.doorObjectCount).toBe(93)
    expect(meta.buildings).toHaveLength(80)
    expect(meta.doors).toHaveLength(93)
    expect(new Set(meta.buildings.map((b) => b.buildingId)).size).toBe(80)
    for (const bid of mapData.buildings.map((b) => b.bid)) {
      expect(meta.buildings.some((b) => b.buildingId === bid), bid).toBe(true)
    }
    expect(meta.facadeVariantCount).toBe(23)
    expect(meta.roofVariantCount).toBe(8)
    expect(meta.materials).toBe(33)
    expect(meta.images).toBe(32)
  })

  it('adds per-building geometric articulation while recording that every height/detail is an estimate', () => {
    expect(meta.vertices).toBe(25396)
    expect(meta.triangles).toBe(38807)
    expect(meta.phase28Totals).toEqual({
      stringCourses: 1322,
      cornerPiers: 208,
      verticalFins: 314,
      roofPenthouses: 34,
      portalFrames: 93,
      canopySupports: 186,
    })
    const summary = summarizePhase28Buildings(meta)
    expect(summary.buildings).toBe(80)
    expect(summary.doors).toBe(93)
    expect(summary.withStringCourses).toBeGreaterThan(60)
    expect(summary.withCornerPiers).toBeGreaterThan(25)
    expect(summary.withVerticalFins).toBeGreaterThan(25)
    expect(summary.withRoofPenthouses).toBe(34)
    expect(summary.withPortals).toBe(51)
    expect(summary.withCanopySupports).toBe(51)
    expect(summary.totalArticulationBoxes).toBe(2157)
    expect(meta.buildings.filter((b) => b.portalFrames > 0)).toHaveLength(51)
    for (const b of meta.buildings) {
      expect(b.heightVerified, b.buildingId).toBe(false)
      expect(b.heightMetersEstimated).toBeGreaterThan(2)
      expect(b.heightMetersEstimated).toBeLessThan(22)
      expect(b.wallBands.length).toBeGreaterThanOrEqual(3)
      expect(b.modelStatus).toContain('phase28')
      expect(b.portalFrames).toBe(b.entranceDoorIds.length)
      expect(b.entranceCanopies).toBe(b.entranceDoorIds.length)
      expect(b.canopySupports).toBe(b.entranceDoorIds.length * 2)
    }
    expect(meta.buildings.reduce((sum, b) => sum + b.portalFrames, 0)).toBe(93)
  })

  it('records the generated GLB independently from protected Phase 25/26 assets', () => {
    const glbModules = import.meta.glob('../../public/sfc-3d/sfc-campus-buildings-phase28.glb')
    expect(Object.keys(glbModules).some((k) => k.endsWith('sfc-campus-buildings-phase28.glb'))).toBe(true)
    expect(meta.output.bytes).toBeGreaterThan(4_000_000)
    expect(meta.output.file).toBe('public/sfc-3d/sfc-campus-buildings-phase28.glb')
    expect(meta.tool.name).toBe('Blender')
    expect(meta.tool.version).toMatch(/^5\.2\.3/)
    expect(meta.articulationPolicy).toContain('not measured construction details')
  })

  it('matches the 161x225 DEM grid and keeps mobile budgets below desktop', () => {
    expect(phase28CoversTerrainGrid(terrain, false)).toBe(true)
    expect(phase28CoversTerrainGrid(terrain, true)).toBe(true)
    expect(phase28TerrainSegments(false)).toEqual([152, 212])
    expect(phase28TerrainSegments(true)).toEqual([88, 124])
    expect(PHASE28_TERRAIN_SEGMENTS.mobile[0]).toBeLessThan(PHASE28_TERRAIN_SEGMENTS.desktop[0])
    expect(PHASE28_TERRAIN_SEGMENTS.mobile[1]).toBeLessThan(PHASE28_TERRAIN_SEGMENTS.desktop[1])
    expect(PHASE28_VEGETATION.canopyLobesPerTree).toBe(3)
    expect(PHASE28_VEGETATION.shrubsMobile).toBeLessThan(PHASE28_VEGETATION.shrubsDesktop)
    expect(PHASE28_VEGETATION.distantTreesMobile).toBeLessThan(PHASE28_VEGETATION.distantTreesDesktop)
    expect(PHASE28_VEGETATION.streetLampsMobile).toBeLessThan(PHASE28_VEGETATION.streetLampsDesktop)
  })
})
