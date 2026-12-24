/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import terrainRaw from '../../public/sfc-aerial/terrain.json?raw'
import manifestRaw from '../../public/sfc-aerial/manifest.json?raw'
import { validateFinal25DMapData } from './sfcFinal25DData'
import { FINAL25D_ENTRANCES } from './sfcFinal25DEntrances'
import {
  AERIAL_MAX_ZOOM_FACTOR,
  aerialLabelDensity,
  aerialLocalToCanvas,
  buildAerialBuildingLabels,
  buildAerialEntranceMarkers,
  canvasToAerialLocal,
  clampAerialView,
  fitAerialView,
  initialAerialView,
  panAerialView,
  zoomAerialViewAt,
  type AerialManifest,
} from './sfcAerialMap'
import type { TerrainGridData } from './sfcAerialGeo'

const data = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const manifest = JSON.parse(manifestRaw) as AerialManifest
const terrain = JSON.parse(terrainRaw) as TerrainGridData
const bounds = manifest.image.full.localBounds
const viewport = { width: 900, height: 700 }

describe('Phase 25 aerial map camera and labels', () => {
  it('fits the full campus image and clamps zoom within the mobile-safe limit', () => {
    const fit = fitAerialView(bounds, viewport)
    expect(fit.scale).toBeGreaterThan(0)
    expect(fit.centerEast).toBeCloseTo((bounds.eastMin + bounds.eastMax) / 2)
    expect(fit.centerNorth).toBeCloseTo((bounds.northMin + bounds.northMax) / 2)
    const zoomedOut = clampAerialView({ ...fit, scale: fit.scale / 10 }, bounds, viewport)
    expect(zoomedOut.scale).toBeCloseTo(fit.fitScale)
    const zoomedIn = clampAerialView({ ...fit, scale: fit.fitScale * 100 }, bounds, viewport)
    expect(zoomedIn.scale).toBeCloseTo(fit.fitScale * AERIAL_MAX_ZOOM_FACTOR)
  })

  it('converts local metres to/from canvas coordinates with north up', () => {
    const view = fitAerialView(bounds, viewport)
    const northPoint = aerialLocalToCanvas(view, viewport, { east: 0, north: 200 })
    const southPoint = aerialLocalToCanvas(view, viewport, { east: 0, north: -200 })
    const eastPoint = aerialLocalToCanvas(view, viewport, { east: 300, north: 0 })
    expect(northPoint.y).toBeLessThan(southPoint.y)
    expect(eastPoint.x).toBeGreaterThan(northPoint.x)
    const back = canvasToAerialLocal(view, viewport, eastPoint)
    expect(back.east).toBeCloseTo(300, 6)
    expect(back.north).toBeCloseTo(0, 6)
  })

  it('pans, clamps to the image edge, and zooms around an anchor point', () => {
    const fit = fitAerialView(bounds, viewport)
    const zoomed = zoomAerialViewAt(fit, 2, { x: 300, y: 200 }, bounds, viewport)
    const beforeAnchor = canvasToAerialLocal(fit, viewport, { x: 300, y: 200 })
    const afterAnchor = canvasToAerialLocal(zoomed, viewport, { x: 300, y: 200 })
    // Anchor math should keep the same local point under the pointer (unless clamped at map edge).
    expect(Math.abs(afterAnchor.east - beforeAnchor.east)).toBeLessThan(40)
    expect(Math.abs(afterAnchor.north - beforeAnchor.north)).toBeLessThan(40)
    const zoomedForPan = zoomAerialViewAt(fit, 2, { x: 450, y: 350 }, bounds, viewport)
    const panned = panAerialView(zoomedForPan, 80, -40, bounds, viewport)
    expect(panned.centerEast).toBeLessThan(zoomedForPan.centerEast)
    expect(panned.centerNorth).toBeLessThan(zoomedForPan.centerNorth)
    // Pan far beyond edge must stay clamped.
    const extreme = panAerialView(zoomed, 99999, 99999, bounds, viewport)
    expect(extreme.centerEast).toBeLessThanOrEqual(bounds.eastMax)
    expect(extreme.centerEast).toBeGreaterThanOrEqual(bounds.eastMin)
    expect(Number.isFinite(extreme.centerNorth)).toBe(true)
  })

  it('frames the initial view on the campus detail bounds while covering the viewport', () => {
    const mobile = initialAerialView(bounds, manifest.image.campusDetail.localBounds, { width: 390, height: 782 })
    const desktop = initialAerialView(bounds, manifest.image.campusDetail.localBounds, viewport)
    expect(mobile.scale).toBeGreaterThan(fitAerialView(bounds, { width: 390, height: 782 }).fitScale)
    expect(desktop.scale).toBeGreaterThan(fitAerialView(bounds, viewport).fitScale)
    const fb = manifest.image.campusDetail.localBounds
    const local = { east: (fb.eastMin + fb.eastMax) / 2, north: (fb.northMin + fb.northMax) / 2 }
    expect(mobile.centerEast).toBeCloseTo(local.east, 3)
    // North may be clamped so the full mosaic still covers the viewport.
    expect(mobile.centerNorth).toBeGreaterThanOrEqual(bounds.northMin)
    expect(mobile.centerNorth).toBeLessThanOrEqual(bounds.northMax)
    // Whole viewport is covered by the mapped image (no blank letterbox).
    const vp = { width: 390, height: 782 }
    const tl = aerialLocalToCanvas(mobile, vp, { east: bounds.eastMin, north: bounds.northMax })
    const br = aerialLocalToCanvas(mobile, vp, { east: bounds.eastMax, north: bounds.northMin })
    expect(tl.x).toBeLessThanOrEqual(0.001)
    expect(tl.y).toBeLessThanOrEqual(0.001)
    expect(br.x).toBeGreaterThanOrEqual(vp.width - 0.001)
    expect(br.y).toBeGreaterThanOrEqual(vp.height - 0.001)
    // The focus bounds stay visible inside the viewport.
    for (const corner of [
      { east: fb.eastMin, north: fb.northMax },
      { east: fb.eastMax, north: fb.northMin },
    ]) {
      const c = aerialLocalToCanvas(mobile, vp, corner)
      expect(c.x).toBeGreaterThanOrEqual(0)
      expect(c.x).toBeLessThanOrEqual(vp.width)
      expect(c.y).toBeGreaterThanOrEqual(0)
      expect(c.y).toBeLessThanOrEqual(vp.height)
    }
  })

  it('switches label density from overview to detail as the view zooms', () => {
    const fit = fitAerialView(bounds, viewport)
    expect(aerialLabelDensity(fit, bounds, viewport)).toBe('overview')
    const detail = zoomAerialViewAt(fit, 2, { x: 450, y: 350 }, bounds, viewport)
    expect(aerialLabelDensity(detail, bounds, viewport)).toBe('detail')
  })

  it('builds 80 building labels with names and candidate-name toggle metadata', () => {
    const normal = buildAerialBuildingLabels(data, false)
    const candidates = buildAerialBuildingLabels(data, true)
    expect(normal).toHaveLength(80)
    expect(new Set(normal.map((l) => l.buildingId)).size).toBe(80)
    expect(normal.every((l) => l.name.length > 0 && l.text === l.name)).toBe(true)
    expect(candidates.filter((l) => l.showingCandidateName).length).toBeGreaterThan(0)
    expect(candidates.filter((l) => l.showingCandidateName).every((l) => l.text.endsWith('（候補）'))).toBe(true)
    expect(normal.some((l) => l.confirmationStatus === 'confirmed')).toBe(true)
    expect(normal.find((l) => l.buildingId === 'B013')?.name.length).toBeGreaterThan(0)
  })

  it('builds 93 entrance markers with unchanged candidate/confirmed status', () => {
    const markers = buildAerialEntranceMarkers(FINAL25D_ENTRANCES)
    expect(markers).toHaveLength(93)
    expect(markers.every((m) => Number.isFinite(m.east) && Number.isFinite(m.north))).toBe(true)
    expect(markers.filter((m) => m.status === 'confirmed')).toHaveLength(0)
    expect(markers.filter((m) => m.status === 'candidate')).toHaveLength(93)
    expect(markers.find((m) => m.entranceId === 'EC071')?.buildingId).toBe('B049')
    expect(markers.find((m) => m.entranceId === 'EC072')?.buildingId).toBe('B049')
  })

  it('keeps the generated terrain grid metadata consistent with the aerial manifest', () => {
    expect(terrain.grid.cols).toBe(64)
    expect(terrain.grid.rows).toBe(58)
    expect(manifest.image.campusDetail.width).toBe(2048)
    expect(manifest.image.full.width).toBe(2048)
    expect(manifest.aerialSource.attribution).toContain('地理院タイル')
    expect(manifest.licenceFiles).toContain('artifacts/sfc-map-phase25/phase25-license-audit.json')
  })
})
