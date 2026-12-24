/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import terrainRaw from '../../public/sfc-aerial/terrain.json?raw'
import manifestRaw from '../../public/sfc-aerial/manifest.json?raw'
import georefRaw from '../../artifacts/sfc-map-phase25/research/georef-fit.json?raw'
import { validateFinal25DMapData } from './sfcFinal25DData'
import { FINAL25D_SPAWN_CANDIDATE, resolveFinal25DSpawn } from './sfcFinal25DPlayer'
import { planeToScreen, screenToPlane } from './sfcFinal25DProjection'
import {
  SFC_GEOREF_MATRIX_ROWS,
  SFC_PLANE_HEIGHT,
  SFC_PLANE_WIDTH,
  localDeltaToPlaneDelta,
  localMetersToPlane,
  planeDistanceMeters,
  planeToLatLon,
  planeToLocalMeters,
  sampleTerrainElevation,
  type TerrainGridData,
} from './sfcAerialGeo'
import { screenToPlaneXY } from './sfcFirstPersonController'

const data = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const terrain = JSON.parse(terrainRaw) as TerrainGridData
const manifest = JSON.parse(manifestRaw) as {
  georeference: { matrixRows: number[][]; rmseMeters: number; calibrationPointCount: number }
  image: {
    full: { localBounds: { eastMin: number; eastMax: number; northMin: number; northMax: number } }
    campusDetail: { localBounds: { eastMin: number; eastMax: number; northMin: number; northMax: number } }
  }
}
const georef = JSON.parse(georefRaw) as { matrixRows: number[][]; rmseMeters: number; calibrationPointCount: number }

describe('Phase 25 SFC geospatial transforms', () => {
  it('keeps the affine fit constants identical to the generated audit data', () => {
    expect(SFC_GEOREF_MATRIX_ROWS).toEqual(georef.matrixRows)
    expect(manifest.georeference.matrixRows).toEqual(georef.matrixRows)
    expect(manifest.georeference.calibrationPointCount).toBe(16)
    expect(manifest.georeference.rmseMeters).toBeCloseTo(7.369, 3)
  })

  it('round-trips plane -> local metres -> plane accurately', () => {
    const samples = [
      { x: 0, y: 0 },
      { x: SFC_PLANE_WIDTH, y: SFC_PLANE_HEIGHT },
      FINAL25D_SPAWN_CANDIDATE.plane,
      { x: 638.94, y: 401.2 },
      { x: 681.41, y: 548 },
    ]
    for (const p of samples) {
      const local = planeToLocalMeters(p.x, p.y)
      expect(Number.isFinite(local.east)).toBe(true)
      expect(Number.isFinite(local.north)).toBe(true)
      const back = localMetersToPlane(local.east, local.north)
      expect(back.x).toBeCloseTo(p.x, 6)
      expect(back.y).toBeCloseTo(p.y, 6)
    }
  })

  it('converts local deltas consistently and preserves distance about 1.16 m per plane unit', () => {
    const dPlane = localDeltaToPlaneDelta(1, 0)
    const local = planeToLocalMeters(100 + dPlane.x, 200 + dPlane.y)
    const base = planeToLocalMeters(100, 200)
    expect(local.east - base.east).toBeCloseTo(1, 8)
    expect(local.north - base.north).toBeCloseTo(0, 8)
    expect(planeDistanceMeters({ x: 100, y: 200 }, { x: 100, y: 201 })).toBeGreaterThan(1.0)
    expect(planeDistanceMeters({ x: 100, y: 200 }, { x: 100, y: 201 })).toBeLessThan(1.3)
  })

  it('maps the main SFC campus area to plausible WGS84 coordinates', () => {
    const center = planeToLatLon(813, 731)
    expect(center.lat).toBeGreaterThan(35.383)
    expect(center.lat).toBeLessThan(35.395)
    expect(center.lon).toBeGreaterThan(139.421)
    expect(center.lon).toBeLessThan(139.435)
    const northern = planeToLocalMeters(1046, 431)
    const southern = planeToLocalMeters(155, 431)
    expect(northern.north).toBeGreaterThan(southern.north)
  })

  it('samples GSI DEM5A terrain elevations and records the source metadata', () => {
    expect(terrain.grid.cols).toBe(64)
    expect(terrain.grid.rows).toBe(58)
    expect(terrain.elevationMeters!.min).toBeGreaterThanOrEqual(12)
    expect(terrain.elevationMeters!.max).toBeLessThanOrEqual(48)
    expect(terrain.elevationMeters!.max - terrain.elevationMeters!.min).toBeGreaterThan(10)
    expect(sampleTerrainElevation(terrain, 300, 450)).toBeCloseTo(32.05, 1)
    const e1 = sampleTerrainElevation(terrain, 813, 731)
    const e2 = sampleTerrainElevation(terrain, 813.01, 731.01)
    expect(Math.abs(e1 - e2)).toBeLessThan(0.5)
    expect(sampleTerrainElevation(null, 0, 0)).toBe(0)
  })

  it('keeps screen -> plane conversions compatible with the existing 2.5D projection', () => {
    const params = data.meta.projection.params
    const spawn = resolveFinal25DSpawn(data)
    const planeXY = screenToPlaneXY(spawn.x, spawn.y, params)
    const raw = screenToPlane(spawn.x, spawn.y, params)
    expect(planeXY.x).toBeCloseTo(raw.xSvg, 8)
    expect(planeXY.y).toBeCloseTo(raw.ySvg, 8)
    const back = planeToScreen(planeXY.x, planeXY.y, params)
    expect(back.x).toBeCloseTo(spawn.x, 6)
    expect(back.y).toBeCloseTo(spawn.y, 6)
  })

  it('keeps all 80 building centroid labels inside the campus detail aerial image bounds', () => {
    const bounds = manifest.image.campusDetail.localBounds
    for (const building of data.buildings) {
      const pts = building.planeFootprint.flat()
      const px = pts.reduce((s, p) => s + p[0], 0) / pts.length
      const py = pts.reduce((s, p) => s + p[1], 0) / pts.length
      const local = planeToLocalMeters(px, py)
      expect(local.east, building.bid).toBeGreaterThanOrEqual(bounds.eastMin)
      expect(local.east, building.bid).toBeLessThanOrEqual(bounds.eastMax)
      expect(local.north, building.bid).toBeGreaterThanOrEqual(bounds.northMin)
      expect(local.north, building.bid).toBeLessThanOrEqual(bounds.northMax)
    }
  })
})
