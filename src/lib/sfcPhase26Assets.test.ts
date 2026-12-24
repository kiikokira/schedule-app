/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import terrainRaw from '../../public/sfc-aerial/terrain-phase26.json?raw'
import groundRaw from '../../public/sfc-aerial/ground-surfaces-phase26.json?raw'
import texRaw from '../../public/sfc-3d/phase26/textures/phase26-textures-manifest.json?raw'
import materialRaw from '../../artifacts/sfc-map-phase26/research/phase26-building-materials.json?raw'
import terrain25Raw from '../../public/sfc-aerial/terrain.json?raw'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import {
  PHASE26_SURFACE_OFFSET,
  PHASE26_SURFACE_TEXTURE_KEYS,
  samplePhase26OrFallbackElevation,
  samplePhase26Terrain,
  surfaceTextureKey,
  type Phase26BuildingMaterialMeta,
  type Phase26GroundData,
  type Phase26TerrainHi,
  type Phase26TexturesManifest,
} from './sfcPhase26Assets'
import type { TerrainGridData } from './sfcAerialGeo'

const terrain = JSON.parse(terrainRaw) as Phase26TerrainHi
const fallback = JSON.parse(terrain25Raw) as TerrainGridData
const ground = JSON.parse(groundRaw) as Phase26GroundData
const textures = JSON.parse(texRaw) as Phase26TexturesManifest
const materials = JSON.parse(materialRaw) as Phase26BuildingMaterialMeta[]
const mapData = JSON.parse(mapRaw) as { buildings: { bid: string }[] }

describe('Phase 26 terrain and ground surface assets', () => {
  it('loads the high-resolution DEM5A-derived terrain grid with plausible smoothness', () => {
    expect(terrain.grid.cols).toBe(161)
    expect(terrain.grid.rows).toBe(225)
    expect(terrain.localBounds.eastMin).toBeCloseTo(-753.494, 2)
    expect(terrain.localBounds.northMax).toBeCloseTo(329.616, 2)
    expect(terrain.elevations).toHaveLength(225)
    expect(terrain.elevations[0]).toHaveLength(161)
    expect(terrain.elevationMeters.min).toBeGreaterThan(12)
    expect(terrain.elevationMeters.max).toBeLessThan(43)
    expect(terrain.slope.p95Meters).toBeLessThan(1.4)
    expect(terrain.slope.meanMeters).toBeLessThan(0.5)
    expect(terrain.source.name).toContain('DEM5A')
  })

  it('samples terrain bilinearly, clamps edges and falls back to Phase 25 terrain', () => {
    const mid = samplePhase26Terrain(
      terrain,
      (terrain.localBounds.eastMin + terrain.localBounds.eastMax) / 2,
      (terrain.localBounds.northMin + terrain.localBounds.northMax) / 2,
    )
    expect(mid).not.toBeNull()
    expect(mid as number).toBeGreaterThanOrEqual(terrain.elevationMeters.min)
    expect(mid as number).toBeLessThanOrEqual(terrain.elevationMeters.max)
    // adjacent samples should be close (no gross interpolation spikes)
    const a = samplePhase26Terrain(terrain, -300, -200)!
    const b = samplePhase26Terrain(terrain, -295, -200)!
    expect(Math.abs(a - b)).toBeLessThan(4.5)
    // edge clamp returns boundary value, never NaN
    const edge = samplePhase26Terrain(terrain, -5000, 5000)
    expect(Number.isFinite(edge)).toBe(true)
    // fallback path works when hi grid unavailable
    const fb = samplePhase26OrFallbackElevation(null, fallback, -300, -200)
    expect(Number.isFinite(fb)).toBe(true)
    expect(fb).toBeGreaterThan(10)
  })

  it('converts all existing ground layers into pre-triangulated local metres', () => {
    expect(ground.counts).toEqual({ green_areas: 3, roads: 295, paths: 0, water: 2, sports_facilities: 4 })
    expect(ground.triangulationFailures).toHaveLength(0)
    const all = Object.values(ground.layers).flat()
    expect(all.length).toBe(304)
    const totalTris = all.reduce((s, x) => s + x.triangles.length, 0)
    expect(totalTris).toBe(2948)
    let badMat = 0, badArea = 0, badPoint = 0
    for (const s of all) {
      if (!PHASE26_SURFACE_TEXTURE_KEYS.includes(surfaceTextureKey(s.material) as (typeof PHASE26_SURFACE_TEXTURE_KEYS)[number])) badMat += 1
      if (s.areaM2 > 2 && Math.abs(s.triangulatedAreaM2 - s.areaM2) / s.areaM2 > 0.02) badArea += 1
      for (const [e, n] of s.points) {
        if (!Number.isFinite(e) || !Number.isFinite(n)) badPoint += 1
        if (e < -760 || e > 70 || n < -820 || n > 340) badPoint += 1
      }
    }
    expect(badMat).toBe(0)
    expect(badArea).toBe(0)
    expect(badPoint).toBe(0)
    const materialsUsed = new Set(all.map((s) => s.material))
    for (const m of ['asphalt', 'concrete', 'pavers', 'forest', 'grass', 'water', 'clay']) {
      expect(materialsUsed.has(m), m).toBe(true)
    }
    expect(all.filter((s) => s.material === 'water')).toHaveLength(2)
    expect(all.filter((s) => s.material === 'clay')).toHaveLength(4)
    expect(PHASE26_SURFACE_OFFSET.water).toBeGreaterThan(0)
    expect(PHASE26_SURFACE_OFFSET.asphalt).toBeGreaterThan(PHASE26_SURFACE_OFFSET.forest)
  })

  it('registers all procedural surface/facade/roof textures with files present', () => {
    expect(Object.keys(textures.surfaces).sort()).toEqual([
      'asphalt', 'clay', 'concrete', 'forest', 'grass', 'ground', 'pavers', 'soil', 'track', 'turf', 'water',
    ])
    expect(textures.facades).toHaveLength(23)
    expect(textures.roofs).toHaveLength(8)
    expect(textures.trim.file).toBe('trim_concrete.jpg')
    const textureModules = import.meta.glob('../../public/sfc-3d/phase26/textures/*.jpg')
    const textureFiles = new Set(Object.keys(textureModules).map((k) => k.split('/').pop()))
    for (const def of [...Object.values(textures.surfaces), ...textures.facades, ...textures.roofs, textures.trim]) {
      expect(textureFiles.has(def.file), def.file).toBe(true)
      expect(def.repeatMetersX).toBeGreaterThan(0)
      expect(def.repeatMetersY).toBeGreaterThan(0)
    }
    expect(textures.facades.some((f) => f.style === 'glass_curtain')).toBe(true)
    expect(textures.facades.some((f) => f.style === 'gymnasium_concrete')).toBe(true)
    expect(textures.facades.some((f) => f.style === 'wood_slat')).toBe(true)
    expect(textures.license).toContain('Project-generated')
  })

  it('maps every building to a valid Phase 26 facade/roof variant and class', () => {
    expect(materials).toHaveLength(80)
    expect(new Set(materials.map((b) => b.buildingId)).size).toBe(80)
    for (const bid of mapData.buildings.map((b) => b.bid)) {
      expect(materials.some((m) => m.buildingId === bid), bid).toBe(true)
    }
    const facadeIds = new Set(textures.facades.map((f) => f.id))
    for (const m of materials) {
      expect(facadeIds.has(m.facadeVariant), `${m.buildingId}:${m.facadeVariant}`).toBe(true)
      expect(m.roofIndex).toBeGreaterThanOrEqual(0)
      expect(m.roofIndex).toBeLessThan(8)
      expect(m.heightMetersEstimated).toBeGreaterThan(2)
      expect(m.heightMetersEstimated).toBeLessThan(22)
    }
    const classes = new Set(materials.map((m) => m.class))
    expect([...classes].sort()).toEqual(['gym', 'hall', 'large', 'modern', 'residential', 'small', 'standard'])
    const facadeVariantsUsed = new Set(materials.map((m) => m.facadeVariant))
    expect(facadeVariantsUsed.size).toBeGreaterThanOrEqual(12)
  })
})
