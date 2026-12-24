// Phase 28: Three.js first-person campus scene.
// Builds a DEM5A terrain mesh sampled at the 161x225 grid resolution, overlays
// Phase26 vector-derived ground surfaces, loads the Phase28 articulated campus
// GLB (falling back to Phase26/Phase25), and adds clustered vegetation,
// understory shrubs, a distant tree belt and street lamps. Protected Phase25/26
// assets and all existing walk/entry/indoor systems remain untouched.
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { MutableRefObject } from 'react'
import type { Final25DMapData } from '../lib/sfcFinal25DData'
import type {
  Final25DPlayerState,
  Final25DWalkGrid,
} from '../lib/sfcFinal25DPlayer'
import type { PadState } from '../lib/sfcCampusMovement'
import type { AerialManifest } from '../lib/sfcAerialMap'
import {
  planeToLocalMeters,
  localMetersToPlane,
  type TerrainGridData,
} from '../lib/sfcAerialGeo'
import { FINAL25D_ENTRANCES } from '../lib/sfcFinal25DEntrances'
import {
  FIRST_PERSON_WALK_SPEED,
  applyFirstPersonLook,
  firstPersonWorldPose,
  stepFirstPersonMovement,
  type FirstPersonCamera,
} from '../lib/sfcFirstPersonController'
import {
  PHASE26_ASSET_VERSION,
  PHASE26_SURFACE_OFFSET,
  loadPhase26GroundSurfaces,
  loadPhase26Terrain,
  loadPhase26TexturesManifest,
  phase26GlbUrl,
  phase26TextureUrl,
  samplePhase26OrFallbackElevation,
  surfaceTextureKey,
  type Phase26GroundData,
  type Phase26TerrainHi,
  type Phase26TextureDef,
  type Phase26TexturesManifest,
} from '../lib/sfcPhase26Assets'
import {
  PHASE28_VEGETATION,
  phase28GlbUrl,
  phase28TerrainSegments,
} from '../lib/sfcPhase28Assets'
import {
  PHASE29_DETAIL_RADIUS_METERS,
  PHASE29_GROUND,
  PHASE29_TARGET_BUILDING_IDS,
  isInPhase29Footprint,
  isPhase29TargetBuilding,
  phase29DistanceMeters,
  phase29GlbUrl,
  samplePhase29Elevation,
} from '../lib/sfcPhase29Assets'
import { parsePathRings, planeToScreen, pointInRings } from '../lib/sfcFinal25DProjection'

type Props = {
  mapData: Final25DMapData
  manifest: AerialManifest
  terrain: TerrainGridData
  grid: Final25DWalkGrid
  playerRef: MutableRefObject<Final25DPlayerState>
  cameraRef: MutableRefObject<FirstPersonCamera>
  padRef: MutableRefObject<PadState>
  paused: boolean
  onPlayerChange: (next: Final25DPlayerState) => void
  onCameraChange: (next: FirstPersonCamera) => void
  onReady: () => void
  onError: (message: string) => void
}

const KEY_MASK = new Set([
  'w',
  'a',
  's',
  'd',
  'arrowup',
  'arrowleft',
  'arrowdown',
  'arrowright',
])

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || !el.tagName) return false
  const tag = el.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

type TreeSpec = { east: number; north: number; y: number; trunkH: number; canopyR: number }

function buildTreeSpecs(
  mapData: Final25DMapData,
  grid: Final25DWalkGrid,
  terrain: TerrainGridData,
  terrainHi: Phase26TerrainHi | null,
  manifest: AerialManifest,
): TreeSpec[] {
  const params = mapData.meta.projection.params
  const bounds = manifest.image.campusDetail.localBounds
  const greenRings: ReturnType<typeof parsePathRings>[] = mapData.ground.green_areas.map((g) =>
    parsePathRings(g.d),
  )
  const blockerRings: ReturnType<typeof parsePathRings>[] = [
    ...mapData.ground.water.map((g) => parsePathRings(g.d)),
    ...mapData.ground.sports_facilities.map((g) => parsePathRings(g.d)),
    ...mapData.buildings.map((b) =>
      b.planeFootprint.map((ring) => ring.map(([px, py]) => planeToScreen(px, py, params))),
    ),
  ]
  const rand = seededRandom(250024)
  const out: TreeSpec[] = []
  // Phase 28: keep trunks/canopies clear of all 93 entrance candidates so that
  // no tree hides a doorway, canopy or the approach view from the safe point.
  const entranceClearance = FINAL25D_ENTRANCES.entrances.map((e) =>
    planeToLocalMeters(Array.isArray(e.plane) ? e.plane[0] : e.x, Array.isArray(e.plane) ? e.plane[1] : e.y),
  )
  for (let i = 0; i < 1800 && out.length < 170; i += 1) {
    const east = bounds.eastMin + rand() * (bounds.eastMax - bounds.eastMin)
    const north = bounds.northMin + rand() * (bounds.northMax - bounds.northMin)
    if (entranceClearance.some((e) => Math.hypot(east - e.east, north - e.north) < 7.5)) continue
    const plane = localMetersToPlane(east, north)
    const screen = planeToScreen(plane.x, plane.y, params)
    if (grid.isWalkableAt(screen.x, screen.y)) continue
    if (isInPhase29Footprint(east, north, 2.0)) continue
    if (!greenRings.some((rings) => pointInRings(screen, rings))) continue
    if (blockerRings.some((rings) => pointInRings(screen, rings))) continue
    const y = samplePhase26OrFallbackElevation(terrainHi, terrain, east, north)
    out.push({
      east,
      north,
      y,
      trunkH: 2.6 + rand() * 2.6,
      canopyR: 2.1 + rand() * 1.8,
    })
  }
  return out
}

type ShrubSpec = { east: number; north: number; y: number; r: number }
type FarTreeSpec = { east: number; north: number; y: number; h: number; r: number }
type LampSpec = { east: number; north: number; y: number; rot: number }

function buildShrubSpecs(
  trees: TreeSpec[],
  grid: Final25DWalkGrid,
  mapData: Final25DMapData,
  terrainHi: Phase26TerrainHi | null,
  terrain: TerrainGridData,
  maxCount: number,
): ShrubSpec[] {
  const params = mapData.meta.projection.params
  const rand = seededRandom(280028)
  const out: ShrubSpec[] = []
  for (const tree of trees) {
    for (let attempt = 0; attempt < 3 && out.length < maxCount; attempt += 1) {
      const ang = rand() * Math.PI * 2
      const radius = 1.3 + rand() * 1.7
      const east = tree.east + Math.cos(ang) * radius
      const north = tree.north + Math.sin(ang) * radius
      const plane = localMetersToPlane(east, north)
      const screen = planeToScreen(plane.x, plane.y, params)
      if (grid.isWalkableAt(screen.x, screen.y)) continue
      if (isInPhase29Footprint(east, north, 0.8)) continue
      out.push({
        east,
        north,
        y: samplePhase26OrFallbackElevation(terrainHi, terrain, east, north),
        r: 0.38 + rand() * 0.36,
      })
      break
    }
    if (out.length >= maxCount) break
  }
  return out
}

/** A low-detail tree belt outside the detailed bounds hides the flat outer plane. */
function buildFarTreeSpecs(
  bounds: AerialManifest['image']['campusDetail']['localBounds'],
  count: number,
  outerY: number,
): FarTreeSpec[] {
  const rand = seededRandom(280029)
  const ce = (bounds.eastMin + bounds.eastMax) / 2
  const cn = (bounds.northMin + bounds.northMax) / 2
  const halfW = (bounds.eastMax - bounds.eastMin) / 2
  const halfH = (bounds.northMax - bounds.northMin) / 2
  const out: FarTreeSpec[] = []
  for (let i = 0; i < count; i += 1) {
    const ang = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.13
    const rx = halfW + 18 + rand() * 76
    const ry = halfH + 18 + rand() * 82
    out.push({
      east: ce + Math.cos(ang) * rx,
      north: cn + Math.sin(ang) * ry,
      y: outerY,
      h: 5.0 + rand() * 4.5,
      r: 2.6 + rand() * 2.2,
    })
  }
  return out
}

/** Pick deterministic lamp positions on paved-ground boundary edges. */
function buildLampSpecs(
  ground: Phase26GroundData,
  terrainHi: Phase26TerrainHi,
  terrain: TerrainGridData,
  maxCount: number,
): LampSpec[] {
  const candidates: Array<{ east: number; north: number }> = []
  for (const layer of ['roads', 'paths']) {
    for (const surface of ground.layers[layer] ?? []) {
      if (!['concrete', 'pavers'].includes(surface.material) || surface.areaM2 < 90) continue
      const edgeUse = new Map<string, { a: number; b: number; count: number }>()
      for (const tri of surface.triangles) {
        for (let k = 0; k < 3; k += 1) {
          const a = tri[k]
          const b = tri[(k + 1) % 3]
          const lo = Math.min(a, b)
          const hi = Math.max(a, b)
          const key = `${lo}:${hi}`
          const cur = edgeUse.get(key)
          if (cur) cur.count += 1
          else edgeUse.set(key, { a: lo, b: hi, count: 1 })
        }
      }
      for (const edge of edgeUse.values()) {
        if (edge.count !== 1) continue
        const p1 = surface.points[edge.a]
        const p2 = surface.points[edge.b]
        if (!p1 || !p2) continue
        const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        if (len < 8 || len > 120) continue
        candidates.push({ east: (p1[0] + p2[0]) / 2, north: (p1[1] + p2[1]) / 2 })
      }
    }
  }
  candidates.sort((a, b) => a.north - b.north || a.east - b.east)
  const out: LampSpec[] = []
  for (const c of candidates) {
    if (out.length >= maxCount) break
    if (isInPhase29Footprint(c.east, c.north, 2.5)) continue
    if (out.some((l) => Math.hypot(l.east - c.east, l.north - c.north) < 15)) continue
    out.push({
      east: c.east,
      north: c.north,
      y: samplePhase26OrFallbackElevation(terrainHi, terrain, c.east, c.north),
      rot: (out.length % 4) * (Math.PI / 2) + 0.35,
    })
  }
  return out
}

function buildGroundMesh(
  terrain: TerrainGridData,
  terrainHi: Phase26TerrainHi | null,
  bounds: AerialManifest['image']['campusDetail']['localBounds'],
  texture: THREE.Texture,
  detailTexture: THREE.Texture,
  segmentsX = 136,
  segmentsY = 190,
): THREE.Mesh {
  const width = bounds.eastMax - bounds.eastMin
  const height = bounds.northMax - bounds.northMin
  const cols = segmentsX + 1
  const rows = segmentsY + 1
  const positions = new Float32Array(cols * rows * 3)
  const uvs = new Float32Array(cols * rows * 2)
  const indices: number[] = []
  for (let iy = 0; iy < rows; iy += 1) {
    const v = iy / segmentsY
    const north = bounds.northMax - v * height
    for (let ix = 0; ix < cols; ix += 1) {
      const u = ix / segmentsX
      const east = bounds.eastMin + u * width
      const elev = samplePhase26OrFallbackElevation(terrainHi, terrain, east, north)
      const vi = (iy * cols + ix) * 3
      positions[vi] = east
      positions[vi + 1] = elev
      positions[vi + 2] = -north
      const ui = (iy * cols + ix) * 2
      uvs[ui] = u
      uvs[ui + 1] = 1 - v
    }
  }
  for (let iy = 0; iy < segmentsY; iy += 1) {
    for (let ix = 0; ix < segmentsX; ix += 1) {
      const a = iy * cols + ix
      const b = a + 1
      const c = a + cols
      const d = c + 1
      indices.push(a, c, b, b, c, d)
    }
  }
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.96,
    metalness: 0,
  })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundDetail = { value: detailTexture }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGroundDetail;')
      .replace(
        '#include <map_fragment>',
        '#include <map_fragment>\n  float sfcGroundDetailA = texture2D(uGroundDetail, vMapUv * 96.0).r;\n  float sfcGroundDetailB = texture2D(uGroundDetail, vMapUv * 460.0).r;\n  diffuseColor.rgb *= mix(0.74, 1.09, sfcGroundDetailA) * mix(0.91, 1.06, sfcGroundDetailB);',
      )
  }
  mat.customProgramCacheKey = () => 'sfc-phase26-ground-detail-v1'
  const mesh = new THREE.Mesh(geom, mat)
  mesh.name = 'sfc-phase26-terrain-ground'
  mesh.receiveShadow = true
  return mesh
}

function buildPhase26SurfaceMeshes(
  ground: Phase26GroundData,
  textures: Map<string, THREE.Texture>,
  manifest: Phase26TexturesManifest,
  terrainHi: Phase26TerrainHi,
  fallbackTerrain: TerrainGridData,
): { meshes: THREE.Mesh[]; triangleCount: number; keys: string[] } {
  const grouped = new Map<string, { positions: number[]; uvs: number[]; indices: number[] }>()
  const surfaceEntries = Object.values(ground.layers).flat()
  for (const surface of surfaceEntries) {
    const key = surfaceTextureKey(surface.material)
    const tex = textures.get(key)
    if (!tex) continue
    const def: Phase26TextureDef | undefined = manifest.surfaces[key]
    const repeatX = def?.repeatMetersX ?? 5
    const repeatY = def?.repeatMetersY ?? 5
    let g = grouped.get(key)
    if (!g) {
      g = { positions: [], uvs: [], indices: [] }
      grouped.set(key, g)
    }
    const baseVertex = g.positions.length / 3
    let waterLevel: number | null = null
    if (key === 'water' && surface.points.length > 0) {
      let ce = 0
      let cn = 0
      for (const [e, n] of surface.points) {
        ce += e
        cn += n
      }
      ce /= surface.points.length
      cn /= surface.points.length
      waterLevel = samplePhase26OrFallbackElevation(terrainHi, fallbackTerrain, ce, cn) - 0.06
    }
    const offset = PHASE26_SURFACE_OFFSET[key] ?? 0.08
    for (const [e, n] of surface.points) {
      const y =
        waterLevel !== null
          ? waterLevel
          : samplePhase26OrFallbackElevation(terrainHi, fallbackTerrain, e, n) + offset
      g.positions.push(e, y, -n)
      g.uvs.push(e / repeatX, n / repeatY)
    }
    for (const tri of surface.triangles) {
      if (tri.length !== 3) continue
      g.indices.push(baseVertex + tri[0], baseVertex + tri[1], baseVertex + tri[2])
    }
  }
  const meshes: THREE.Mesh[] = []
  let triangleCount = 0
  for (const [key, g] of grouped) {
    const tex = textures.get(key)
    if (!tex || g.positions.length === 0) continue
    const geom = new THREE.BufferGeometry()
    geom.setAttribute('position', new THREE.Float32BufferAttribute(g.positions, 3))
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(g.uvs, 2))
    geom.setIndex(g.indices)
    geom.computeVertexNormals()
    const isWater = key === 'water'
    const roughness = isWater ? 0.16 : key === 'asphalt' ? 0.94 : key === 'concrete' ? 0.9 : key === 'pavers' ? 0.88 : 0.97
    const metalness = isWater ? 0.08 : 0
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness,
      metalness,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
    const mesh = new THREE.Mesh(geom, mat)
    mesh.name = `sfc-phase26-surface-${key}`
    mesh.receiveShadow = true
    mesh.renderOrder = isWater ? 1 : 0
    meshes.push(mesh)
    triangleCount += g.indices.length / 3
  }
  return { meshes, triangleCount, keys: [...grouped.keys()] }
}

export default function SfcFirstPersonScene({
  mapData,
  manifest,
  terrain,
  grid,
  playerRef,
  cameraRef,
  padRef,
  paused,
  onPlayerChange,
  onCameraChange,
  onReady,
  onError,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return
    let disposed = false
    let renderer: THREE.WebGLRenderer | null = null
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      })
    } catch (e) {
      onError(e instanceof Error ? e.message : 'WebGLを初期化できません')
      return
    }
    const isCoarse =
      typeof window !== 'undefined' &&
      (window.innerWidth < 900 ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches))
    const maxDpr = isCoarse ? 1.25 : 1.75
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.03
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    const scene = new THREE.Scene()

    const skyCanvas = document.createElement('canvas')
    skyCanvas.width = 16
    skyCanvas.height = 256
    const skyCtx = skyCanvas.getContext('2d')
    if (skyCtx) {
      const grad = skyCtx.createLinearGradient(0, 0, 0, 256)
      grad.addColorStop(0, '#6b9fd9')
      grad.addColorStop(0.52, '#aac9e9')
      grad.addColorStop(1, '#dceaf5')
      skyCtx.fillStyle = grad
      skyCtx.fillRect(0, 0, 16, 256)
    }
    const skyTexture = new THREE.CanvasTexture(skyCanvas)
    skyTexture.colorSpace = THREE.SRGBColorSpace
    scene.background = skyTexture
    scene.fog = new THREE.Fog('#cfe2f2', 150, 680)

    const detailCanvas = document.createElement('canvas')
    detailCanvas.width = 128
    detailCanvas.height = 128
    const dctx = detailCanvas.getContext('2d')
    if (dctx) {
      const dImg = dctx.createImageData(128, 128)
      const drand = seededRandom(260025)
      for (let i = 0; i < 128 * 128; i += 1) {
        const v = Math.round(112 + drand() * 134)
        dImg.data[i * 4] = v
        dImg.data[i * 4 + 1] = v
        dImg.data[i * 4 + 2] = v
        dImg.data[i * 4 + 3] = 255
      }
      dctx.putImageData(dImg, 0, 0)
    }
    const groundDetailTexture = new THREE.CanvasTexture(detailCanvas)
    groundDetailTexture.wrapS = THREE.RepeatWrapping
    groundDetailTexture.wrapT = THREE.RepeatWrapping
    groundDetailTexture.colorSpace = THREE.NoColorSpace

    const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 1400)
    camera.rotation.order = 'YXZ'

    const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x546449, 1.22)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight(0xfff1d2, 2.25)
    sun.position.set(180, 260, 140)
    sun.castShadow = true
    sun.shadow.mapSize.set(isCoarse ? 1024 : 1536, isCoarse ? 1024 : 1536)
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 900
    sun.shadow.camera.left = -420
    sun.shadow.camera.right = 420
    sun.shadow.camera.top = 420
    sun.shadow.camera.bottom = -420
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.08
    scene.add(sun)
    scene.add(sun.target)
    sun.target.position.set(-300, 25, -100)

    const detailBounds = manifest.image.campusDetail.localBounds
    const outerGround = new THREE.Mesh(
      new THREE.PlaneGeometry(4200, 4200, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#35452f', roughness: 1, metalness: 0 }),
    )
    outerGround.rotation.x = -Math.PI / 2
    const outerCenterLocal = {
      east: (detailBounds.eastMin + detailBounds.eastMax) / 2,
      north: (detailBounds.northMin + detailBounds.northMax) / 2,
    }
    const outerElev = samplePhase26OrFallbackElevation(null, terrain, outerCenterLocal.east, outerCenterLocal.north)
    outerGround.position.set(0, outerElev - 2.4, 0)
    outerGround.receiveShadow = true
    outerGround.name = 'sfc-phase26-outer-ground'
    scene.add(outerGround)

    let groundTexture: THREE.Texture | null = null
    let groundBaseTexture: THREE.Texture | null = null
    let outerGroundTexture: THREE.Texture | null = null
    let groundMesh: THREE.Mesh | null = null
    const surfaceMeshes: THREE.Mesh[] = []
    const loadedSurfaceTextures = new Map<string, THREE.Texture>()
    let modelRoot: THREE.Object3D | null = null
    let phase29Root: THREE.Object3D | null = null
    const phase28TargetMeshes: THREE.Mesh[] = []
    let phase29GlbLoaded = false
    let phase29BuildingProfileCount = 0
    let phase29BuildingMeshCount = 0
    let phase29FeatureMeshCount = 0
    let phase29CascadeMeshCount = 0
    let phase29StairMeshCount = 0
    let phase29HiddenPhase28Buildings = 0
    let treesCanopy: THREE.InstancedMesh | null = null
    let treesTrunk: THREE.InstancedMesh | null = null
    let treeCanopyCount = 0
    let treeCount = 0
    let phase28Shrubs: THREE.InstancedMesh | null = null
    let phase28FarTrunks: THREE.InstancedMesh | null = null
    let phase28FarCanopies: THREE.InstancedMesh | null = null
    let phase28LampPoles: THREE.InstancedMesh | null = null
    let phase28LampHeads: THREE.InstancedMesh | null = null
    let phase28ShrubCount = 0
    let phase28DistantTreeCount = 0
    let phase28LampCount = 0
    let phase28GlbLoaded = false
    let phase28BuildingProfileCount = 0
    let phase28StringCourses = 0
    let phase28CornerPiers = 0
    let phase28VerticalFins = 0
    let phase28RoofPenthouses = 0
    let phase28PortalFrames = 0
    let phase28CanopySupports = 0
    let phase28GlbTriangles = 0
    let buildingMeshCount = 0
    let doorMeshCount = 0
    let buildingNodeCount = 0
    let phase26TerrainLoaded = false
    let phase26GlbLoaded = false
    let phase26SurfaceMeshCount = 0
    let phase26SurfaceTriangleCount = 0
    let phase26SurfaceKeys: string[] = []
    let phase26FacadeVariantCount = 0
    let phase26RoofVariantCount = 0
    let phase26TreesCanopyInstances = 0
    let terrainHiRef: Phase26TerrainHi | null = null

    type LodItem = {
      mesh: THREE.Mesh
      highMaterial: THREE.Material | THREE.Material[]
      lowMaterial: THREE.Material
      center: THREE.Vector3
      high: boolean
    }
    const buildingLods: LodItem[] = []
    const lowWallMaterial = new THREE.MeshLambertMaterial({ color: '#b9b3a5' })
    const lowRoofMaterial = new THREE.MeshLambertMaterial({ color: '#8c8981' })
    const lowTrimMaterial = new THREE.MeshLambertMaterial({ color: '#8f8e89' })
    const lodDistance = isCoarse ? 135 : 190
    const lodThresholdSq = lodDistance * lodDistance

    // ---- input ----
    const keys = new Set<string>()
    let dragging = false
    let lastPointerX = 0
    let lastPointerY = 0
    let pointerId: number | null = null
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isTypingTarget(e.target)) return
      const key = e.key.toLowerCase()
      if (!KEY_MASK.has(key)) return
      e.preventDefault()
      keys.add(key)
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      const key = e.key.toLowerCase()
      if (KEY_MASK.has(key)) keys.delete(key)
    }
    const onBlur = (): void => keys.clear()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    const onLockChange = (): void => {
      if (document.pointerLockElement !== canvas) dragging = false
    }
    document.addEventListener('pointerlockchange', onLockChange)
    const applyLookDelta = (dx: number, dy: number): void => {
      const next = applyFirstPersonLook(cameraRef.current, dx * 0.0024, -dy * 0.0022)
      cameraRef.current = next
      onCameraChange(next)
    }
    const onPointerDown = (e: PointerEvent): void => {
      if (pausedRef.current) return
      if (e.cancelable) e.preventDefault()
      pointerId = e.pointerId
      lastPointerX = e.clientX
      lastPointerY = e.clientY
      try {
        canvas.setPointerCapture(e.pointerId)
      } catch {
        // ignore
      }
      if ((e.pointerType === 'mouse' && e.button === 0) || e.pointerType === 'touch') {
        dragging = true
      }
    }
    const onDoubleClick = (): void => {
      try {
        if (typeof canvas.requestPointerLock === 'function') {
          const maybe = canvas.requestPointerLock() as unknown as Promise<void> | undefined
          if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {})
        }
      } catch {
        // pointer lock unavailable in headless -> mouse drag look still works
      }
    }
    const onContextMenu = (e: Event): void => e.preventDefault()
    const onPointerMove = (e: PointerEvent): void => {
      if (e.cancelable) e.preventDefault()
      if (document.pointerLockElement === canvas) {
        applyLookDelta(e.movementX || 0, e.movementY || 0)
        return
      }
      if (!dragging || (pointerId !== null && e.pointerId !== pointerId)) return
      const dx = e.clientX - lastPointerX
      const dy = e.clientY - lastPointerY
      lastPointerX = e.clientX
      lastPointerY = e.clientY
      if (Math.abs(dx) + Math.abs(dy) < 0.01) return
      applyLookDelta(dx, dy)
    }
    const onPointerUp = (e: PointerEvent): void => {
      if (pointerId !== null && e.pointerId !== pointerId) return
      dragging = false
      pointerId = null
    }
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerUp)
    canvas.addEventListener('dblclick', onDoubleClick)
    canvas.addEventListener('contextmenu', onContextMenu)

    const resize = (): void => {
      const w = Math.max(1, container.clientWidth)
      const h = Math.max(1, container.clientHeight)
      renderer!.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    ro?.observe(container)
    window.addEventListener('resize', resize)
    window.addEventListener('orientationchange', resize)

    // ---- load assets (Phase 26 with Phase 25 fallback) ----
    const base = import.meta.env.BASE_URL
    const texLoader = new THREE.TextureLoader()
    const gltfLoader = new GLTFLoader()
    const detail = manifest.image.campusDetail
    const oldGlbUrl = `${base}sfc-3d/sfc-campus-buildings.glb?v=phase25-20261224`
    const detailPromise = texLoader.loadAsync(`${base}sfc-aerial/${detail.file}?v=${PHASE26_ASSET_VERSION}`).catch(() => null)
    const p26Promise = Promise.all([
      loadPhase26Terrain(),
      loadPhase26GroundSurfaces(),
      loadPhase26TexturesManifest(),
    ]).catch(() => null)
    const glbPromise = gltfLoader
      .loadAsync(phase28GlbUrl())
      .then((gltf) => ({ gltf, generation: 28 }))
      .catch(() =>
        gltfLoader
          .loadAsync(phase26GlbUrl())
          .then((gltf) => ({ gltf, generation: 26 }))
          .catch(() => gltfLoader.loadAsync(oldGlbUrl).then((gltf) => ({ gltf, generation: 25 }))),
      )
    const p29Promise = gltfLoader
      .loadAsync(phase29GlbUrl())
      .then((gltf) => gltf.scene)
      .catch(() => null)
    Promise.all([detailPromise, p26Promise, glbPromise, p29Promise])
      .then(async ([detailTex, p26, glbRes, p29Res]) => {
        if (disposed) {
          detailTex?.dispose()
          return
        }
        if (!detailTex) throw new Error('航空写真テクスチャの読み込みに失敗しました')
        groundTexture = detailTex
        detailTex.colorSpace = THREE.SRGBColorSpace
        detailTex.anisotropy = Math.min(8, renderer!.capabilities.getMaxAnisotropy())
        detailTex.wrapS = THREE.ClampToEdgeWrapping
        detailTex.wrapT = THREE.ClampToEdgeWrapping

        let terrainHi: Phase26TerrainHi | null = null
        let groundData: Phase26GroundData | null = null
        let texManifest: Phase26TexturesManifest | null = null
        if (p26) {
          terrainHi = p26[0]
          groundData = p26[1]
          texManifest = p26[2]
          terrainHiRef = terrainHi
          phase26TerrainLoaded = true
        }
        const p28Segments = phase28TerrainSegments(isCoarse)
        groundMesh = buildGroundMesh(
          terrain,
          terrainHi,
          detailBounds,
          detailTex,
          groundDetailTexture,
          p28Segments[0],
          p28Segments[1],
        )
        scene.add(groundMesh)

        if (p26 && groundData && texManifest) {
          try {
            const entries = await Promise.all(
              Object.keys(texManifest.surfaces).map(async (key) => {
                const def = texManifest!.surfaces[key]!
                const texture = await texLoader.loadAsync(phase26TextureUrl(def.file))
                texture.wrapS = THREE.RepeatWrapping
                texture.wrapT = THREE.RepeatWrapping
                texture.colorSpace = THREE.SRGBColorSpace
                texture.anisotropy = Math.min(8, renderer!.capabilities.getMaxAnisotropy())
                return [key, texture] as const
              }),
            )
            if (disposed) {
              for (const [, t] of entries) t.dispose()
              return
            }
            for (const [k, t] of entries) loadedSurfaceTextures.set(k, t)
            const built = buildPhase26SurfaceMeshes(groundData, loadedSurfaceTextures, texManifest, terrainHi!, terrain)
            for (const mesh of built.meshes) {
              surfaceMeshes.push(mesh)
              scene.add(mesh)
            }
            phase26SurfaceMeshCount = built.meshes.length
            phase26SurfaceTriangleCount = built.triangleCount
            phase26SurfaceKeys = built.keys
            const baseGroundTex = loadedSurfaceTextures.get('ground')
            if (baseGroundTex && groundMesh) {
              groundBaseTexture = baseGroundTex.clone()
              groundBaseTexture.wrapS = THREE.RepeatWrapping
              groundBaseTexture.wrapT = THREE.RepeatWrapping
              groundBaseTexture.colorSpace = THREE.SRGBColorSpace
              groundBaseTexture.repeat.set(
                (detailBounds.eastMax - detailBounds.eastMin) / 6,
                (detailBounds.northMax - detailBounds.northMin) / 6,
              )
              groundBaseTexture.needsUpdate = true
              const gm = groundMesh.material as THREE.MeshStandardMaterial
              gm.map = groundBaseTexture
              gm.color.set('#e6e6df')
              gm.needsUpdate = true
            }
            const forestTex = loadedSurfaceTextures.get('forest') ?? loadedSurfaceTextures.get('grass')
            if (forestTex) {
              outerGroundTexture = forestTex.clone()
              outerGroundTexture.wrapS = THREE.RepeatWrapping
              outerGroundTexture.wrapT = THREE.RepeatWrapping
              outerGroundTexture.repeat.set(180, 180)
              outerGroundTexture.needsUpdate = true
              const om = outerGround.material as THREE.MeshStandardMaterial
              om.map = outerGroundTexture
              om.color.set('#b7bca8')
              om.needsUpdate = true
            }
          } catch {
            // Phase 26 surface overlay failure should not break the fallback base scene.
          }
        }

        modelRoot = glbRes.gltf.scene
        phase28GlbLoaded = glbRes.generation === 28
        phase26GlbLoaded = glbRes.generation >= 26
        buildingMeshCount = 0
        doorMeshCount = 0
        buildingLods.length = 0
        phase28BuildingProfileCount = 0
        phase28StringCourses = 0
        phase28CornerPiers = 0
        phase28VerticalFins = 0
        phase28RoofPenthouses = 0
        phase28PortalFrames = 0
        phase28CanopySupports = 0
        phase28GlbTriangles = 0
        const hasPhase29 = !!p29Res
        phase29BuildingProfileCount = 0
        phase29BuildingMeshCount = 0
        phase29FeatureMeshCount = 0
        phase29CascadeMeshCount = 0
        phase29StairMeshCount = 0
        phase29HiddenPhase28Buildings = 0
        phase28TargetMeshes.length = 0
        const seenPhase29Buildings = new Set<string>()
        const seenPhase28Buildings = new Set<string>()
        const nodeIds = new Set<string>()
        const facadeNames = new Set<string>()
        const roofNames = new Set<string>()
        modelRoot.updateMatrixWorld(true)
        modelRoot.traverse((obj) => {
          const ud = obj.userData as Record<string, unknown> | undefined
          if (
            ud &&
            typeof ud.building_id === 'string' &&
            typeof ud.phase28_string_courses === 'number' &&
            !seenPhase28Buildings.has(ud.building_id)
          ) {
            seenPhase28Buildings.add(ud.building_id)
            phase28BuildingProfileCount += 1
            phase28StringCourses += Number(ud.phase28_string_courses || 0)
            phase28CornerPiers += Number(ud.phase28_corner_piers || 0)
            phase28VerticalFins += Number(ud.phase28_vertical_fins || 0)
            phase28RoofPenthouses += Number(ud.phase28_roof_penthouses || 0)
            phase28PortalFrames += Number(ud.phase28_portal_frames || 0)
            phase28CanopySupports += Number(ud.phase28_canopy_supports || 0)
          }
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh
            if (!mesh.name.startsWith('DOOR_')) {
              const g = mesh.geometry
              phase28GlbTriangles += g.index ? g.index.count / 3 : g.attributes.position ? g.attributes.position.count / 3 : 0
            }
            const matName = Array.isArray(mesh.material)
              ? mesh.material[0]?.name ?? ''
              : mesh.material?.name ?? ''
            for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
              const n = m?.name ?? ''
              if (/facade/i.test(n)) facadeNames.add(n)
              if (/roof/i.test(n)) roofNames.add(n)
            }
            if (mesh.name.startsWith('DOOR_')) {
              doorMeshCount += 1
            } else {
              const id =
                (mesh.userData?.building_id as string | undefined) ??
                (mesh.parent?.userData?.building_id as string | undefined) ??
                /^(B\d{3})/.exec(mesh.name)?.[1] ??
                /^(B\d{3})/.exec(mesh.parent?.name ?? '')?.[1]
              if (id) nodeIds.add(id)
              // Phase29: replace only the four dedicated target buildings with
              // their independent Phase29 models; all other 76 buildings and
              // the existing 93 DOOR_* objects stay visible.
              if (hasPhase29 && isPhase29TargetBuilding(id)) {
                phase29HiddenPhase28Buildings += 1
                phase28TargetMeshes.push(mesh)
                mesh.visible = false
              }
              buildingMeshCount += 1
              mesh.geometry.computeBoundingSphere()
              const center = mesh.geometry.boundingSphere
                ? mesh.geometry.boundingSphere.center.clone().applyMatrix4(mesh.matrixWorld)
                : new THREE.Vector3()
              const isRoof = /roof/i.test(matName)
              const isTrim = /trim/i.test(matName)
              buildingLods.push({
                mesh,
                highMaterial: mesh.material,
                lowMaterial: isRoof ? lowRoofMaterial : isTrim ? lowTrimMaterial : lowWallMaterial,
                center,
                high: true,
              })
            }
            mesh.castShadow = !mesh.name.startsWith('DOOR_')
            mesh.receiveShadow = true
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const m of mats) {
              const mat = m as THREE.MeshStandardMaterial
              if (mat.map) {
                mat.map.colorSpace = THREE.SRGBColorSpace
                mat.map.anisotropy = Math.min(8, renderer!.capabilities.getMaxAnisotropy())
              }
              if (typeof mat.roughness === 'number') mat.roughness = Math.min(1, Math.max(0.28, mat.roughness))
            }
          }
        })
        buildingNodeCount = nodeIds.size || 80
        phase26FacadeVariantCount = facadeNames.size
        phase26RoofVariantCount = roofNames.size
        scene.add(modelRoot)
        sun.target.position.set(-150, 25, -60)

        // Phase 29: dedicated main-front staircase/cascade + α/Μ/Ω target models.
        if (p29Res) {
          const root29 = p29Res
          phase29Root = root29
          phase29GlbLoaded = true
          scene.add(root29)
          root29.updateMatrixWorld(true)
          root29.traverse((obj) => {
            const mesh = obj as THREE.Mesh
            if (!mesh.isMesh) return
            const readUserData = (o: THREE.Object3D | null | undefined): Record<string, unknown> =>
              (o?.userData ?? {}) as Record<string, unknown>
            let bid: string | undefined
            let cursor: THREE.Object3D | null = obj
            for (let depth = 0; depth < 4 && cursor; depth += 1) {
              const u = readUserData(cursor)
              if (typeof u.building_id === 'string') {
                bid = u.building_id
                break
              }
              cursor = cursor.parent
            }
            let featureName = ''
            let cur: THREE.Object3D | null = obj
            for (let depth = 0; depth < 4 && cur; depth += 1) {
              if (/^P29_/.test(cur.name)) {
                featureName = cur.name
                break
              }
              cur = cur.parent
            }
            const matName = Array.isArray(mesh.material)
              ? mesh.material[0]?.name ?? ''
              : mesh.material?.name ?? ''
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const m of mats) {
              const mat = m as THREE.MeshStandardMaterial
              if (mat.map) {
                mat.map.colorSpace = THREE.SRGBColorSpace
                mat.map.anisotropy = Math.min(8, renderer!.capabilities.getMaxAnisotropy())
              }
              if (typeof mat.roughness === 'number') mat.roughness = Math.min(1, Math.max(0.22, mat.roughness))
            }
            if (bid && isPhase29TargetBuilding(bid)) {
              if (!seenPhase29Buildings.has(bid)) {
                seenPhase29Buildings.add(bid)
                phase29BuildingProfileCount += 1
              }
              phase29BuildingMeshCount += 1
              buildingMeshCount += 1
              mesh.geometry.computeBoundingSphere()
              const center = mesh.geometry.boundingSphere
                ? mesh.geometry.boundingSphere.center.clone().applyMatrix4(mesh.matrixWorld)
                : new THREE.Vector3()
              const isRoof = /roof/i.test(matName)
              const isTrim = /trim/i.test(matName)
              buildingLods.push({
                mesh,
                highMaterial: mesh.material,
                lowMaterial: isRoof ? lowRoofMaterial : isTrim ? lowTrimMaterial : lowWallMaterial,
                center,
                high: true,
              })
              mesh.castShadow = true
              mesh.receiveShadow = true
              return
            }
            if (featureName) {
              phase29FeatureMeshCount += 1
              if (/Stair/i.test(featureName) || /water|stair/i.test(matName)) phase29StairMeshCount += 1
              if (/water/i.test(matName) || /Cascade/i.test(featureName)) phase29CascadeMeshCount += 1
              const isWater = /water/i.test(matName)
              mesh.castShadow = !isWater && !/sign|lamp/i.test(matName)
              mesh.receiveShadow = true
            }
          })
        }

        // Improved vegetation: 3 instanced canopy lobes + trunk per tree.
        const trees = buildTreeSpecs(mapData, grid, terrain, terrainHi, manifest)
        treeCount = trees.length
        if (trees.length > 0) {
          const lobes = 3
          treeCanopyCount = trees.length * lobes
          phase26TreesCanopyInstances = treeCanopyCount
          const trunkGeo = new THREE.CylinderGeometry(0.16, 0.27, 1, 7)
          trunkGeo.translate(0, 0.5, 0)
          const canopyGeo = new THREE.IcosahedronGeometry(1, 1)
          const trunkMat = new THREE.MeshStandardMaterial({ color: '#5b4632', roughness: 1 })
          const canopyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 })
          treesTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length)
          treesCanopy = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCanopyCount)
          treesTrunk.castShadow = true
          treesCanopy.castShadow = true
          treesCanopy.receiveShadow = true
          const dummy = new THREE.Object3D()
          const tr = seededRandom(260026)
          const color = new THREE.Color()
          let ci = 0
          trees.forEach((t, ti) => {
            dummy.position.set(t.east, t.y, -t.north)
            dummy.rotation.set(0, tr() * 6.28, 0)
            dummy.scale.set(1, t.trunkH, 1)
            dummy.updateMatrix()
            treesTrunk!.setMatrixAt(ti, dummy.matrix)
            const baseTone = 0.82 + tr() * 0.28
            for (let l = 0; l < lobes; l += 1) {
              const ang = (l / lobes) * Math.PI * 2 + tr() * 0.8
              const radial = l === 0 ? 0 : t.canopyR * 0.42
              const scale = l === 0 ? t.canopyR : t.canopyR * (0.68 + tr() * 0.12)
              const ox = l === 0 ? 0 : Math.cos(ang) * radial
              const oz = l === 0 ? 0 : Math.sin(ang) * radial
              const oy = l === 0 ? t.canopyR * 0.55 : t.canopyR * (0.25 + tr() * 0.28)
              dummy.position.set(t.east + ox, t.y + t.trunkH + oy, -t.north + oz)
              dummy.rotation.set(tr() * 0.4, tr() * 6.28, tr() * 0.4)
              dummy.scale.set(scale, scale * (0.82 + (l === 0 ? 0.16 : 0.0)), scale)
              dummy.updateMatrix()
              treesCanopy!.setMatrixAt(ci, dummy.matrix)
              if (l === 0) color.setRGB(0.12 * baseTone, 0.28 * baseTone, 0.13 * baseTone)
              else color.setRGB(0.14 * baseTone, 0.32 * baseTone, 0.14 * baseTone)
              treesCanopy!.setColorAt(ci, color)
              ci += 1
            }
          })
          treesTrunk.instanceMatrix.needsUpdate = true
          treesCanopy.instanceMatrix.needsUpdate = true
          if (treesCanopy.instanceColor) treesCanopy.instanceColor.needsUpdate = true
          scene.add(treesTrunk)
          scene.add(treesCanopy)
        }

        // Phase 28: understory shrubs around existing trees (never on walkable cells).
        if (trees.length > 0) {
          const shrubSpecs = buildShrubSpecs(
            trees,
            grid,
            mapData,
            terrainHi,
            terrain,
            isCoarse ? PHASE28_VEGETATION.shrubsMobile : PHASE28_VEGETATION.shrubsDesktop,
          )
          phase28ShrubCount = shrubSpecs.length
          if (shrubSpecs.length > 0) {
            const shrubGeo = new THREE.IcosahedronGeometry(1, 0)
            const shrubMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.98 })
            phase28Shrubs = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubSpecs.length)
            phase28Shrubs.castShadow = !isCoarse
            phase28Shrubs.receiveShadow = true
            const dummy = new THREE.Object3D()
            const sr = seededRandom(2800281)
            const color = new THREE.Color()
            shrubSpecs.forEach((s, i) => {
              dummy.position.set(s.east, s.y + s.r * 0.42, -s.north)
              dummy.rotation.set(0, sr() * 6.28, 0)
              dummy.scale.set(s.r, s.r * (0.72 + sr() * 0.12), s.r)
              dummy.updateMatrix()
              phase28Shrubs!.setMatrixAt(i, dummy.matrix)
              const tone = 0.78 + sr() * 0.30
              color.setRGB(0.16 * tone, 0.33 * tone, 0.15 * tone)
              phase28Shrubs!.setColorAt(i, color)
            })
            phase28Shrubs.instanceMatrix.needsUpdate = true
            if (phase28Shrubs.instanceColor) phase28Shrubs.instanceColor.needsUpdate = true
            scene.add(phase28Shrubs)
          }
        }

        // Phase 28: low-detail distant tree belt around the detailed campus bounds.
        {
          const farTrees = buildFarTreeSpecs(
            detailBounds,
            isCoarse ? PHASE28_VEGETATION.distantTreesMobile : PHASE28_VEGETATION.distantTreesDesktop,
            outerElev - 2.4,
          )
          phase28DistantTreeCount = farTrees.length
          if (farTrees.length > 0) {
            const farTrunkGeo = new THREE.CylinderGeometry(0.24, 0.34, 1, 5, 1, true)
            farTrunkGeo.translate(0, 0.5, 0)
            const farCanopyGeo = new THREE.IcosahedronGeometry(1, 0)
            const farTrunkMat = new THREE.MeshLambertMaterial({ color: '#4b4436' })
            const farCanopyMat = new THREE.MeshLambertMaterial({ color: '#ffffff' })
            phase28FarTrunks = new THREE.InstancedMesh(farTrunkGeo, farTrunkMat, farTrees.length)
            phase28FarCanopies = new THREE.InstancedMesh(farCanopyGeo, farCanopyMat, farTrees.length)
            phase28FarCanopies.receiveShadow = false
            const dummy = new THREE.Object3D()
            const fr = seededRandom(2800291)
            const color = new THREE.Color()
            farTrees.forEach((t, i) => {
              dummy.position.set(t.east, t.y, -t.north)
              dummy.rotation.set(0, fr() * 6.28, 0)
              dummy.scale.set(1, t.h, 1)
              dummy.updateMatrix()
              phase28FarTrunks!.setMatrixAt(i, dummy.matrix)
              dummy.position.set(t.east, t.y + t.h * 0.74, -t.north)
              dummy.rotation.set(0, fr() * 6.28, 0)
              dummy.scale.set(t.r, t.h * 0.36, t.r * (0.88 + fr() * 0.24))
              dummy.updateMatrix()
              phase28FarCanopies!.setMatrixAt(i, dummy.matrix)
              const tone = 0.72 + fr() * 0.20
              color.setRGB(0.13 * tone, 0.26 * tone, 0.13 * tone)
              phase28FarCanopies!.setColorAt(i, color)
            })
            phase28FarTrunks.instanceMatrix.needsUpdate = true
            phase28FarCanopies.instanceMatrix.needsUpdate = true
            if (phase28FarCanopies.instanceColor) phase28FarCanopies.instanceColor.needsUpdate = true
            scene.add(phase28FarTrunks)
            scene.add(phase28FarCanopies)
          }
        }

        // Phase 28: slim street lamps on paved boundary edges.
        if (p26 && groundData) {
          const lamps = buildLampSpecs(
            groundData,
            terrainHi!,
            terrain,
            isCoarse ? PHASE28_VEGETATION.streetLampsMobile : PHASE28_VEGETATION.streetLampsDesktop,
          )
          phase28LampCount = lamps.length
          if (lamps.length > 0) {
            const poleGeo = new THREE.CylinderGeometry(0.055, 0.075, 4.2, 6, 1, true)
            poleGeo.translate(0, 2.1, 0)
            const headGeo = new THREE.BoxGeometry(0.62, 0.12, 0.24)
            headGeo.translate(0.24, 4.16, 0)
            const poleMat = new THREE.MeshStandardMaterial({ color: '#3f454c', roughness: 0.62, metalness: 0.35 })
            const headMat = new THREE.MeshStandardMaterial({
              color: '#f6e9c8',
              roughness: 0.45,
              emissive: '#ffdca0',
              emissiveIntensity: 0.32,
            })
            phase28LampPoles = new THREE.InstancedMesh(poleGeo, poleMat, lamps.length)
            phase28LampHeads = new THREE.InstancedMesh(headGeo, headMat, lamps.length)
            phase28LampPoles.castShadow = !isCoarse
            phase28LampHeads.castShadow = false
            const dummy = new THREE.Object3D()
            lamps.forEach((l, i) => {
              dummy.position.set(l.east, l.y, -l.north)
              dummy.rotation.set(0, l.rot, 0)
              dummy.scale.set(1, 1, 1)
              dummy.updateMatrix()
              phase28LampPoles!.setMatrixAt(i, dummy.matrix)
              phase28LampHeads!.setMatrixAt(i, dummy.matrix)
            })
            phase28LampPoles.instanceMatrix.needsUpdate = true
            phase28LampHeads.instanceMatrix.needsUpdate = true
            scene.add(phase28LampPoles)
            scene.add(phase28LampHeads)
          }
        }
        onReady()
      })
      .catch((err: unknown) => {
        if (!disposed) onError(err instanceof Error ? err.message : '3D資産の読み込みに失敗しました')
      })

    // ---- animation loop ----
    let raf = 0
    let last = performance.now()
    let frameCount = 0
    const tick = (now: number): void => {
      if (disposed) return
      raf = requestAnimationFrame(tick)
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
      last = now
      const state = playerRef.current
      const camState = cameraRef.current
      if (!pausedRef.current && state && state.mode === 'outdoor') {
        let forward = 0
        let strafe = 0
        if (keys.has('w') || keys.has('arrowup')) forward += 1
        if (keys.has('s') || keys.has('arrowdown')) forward -= 1
        if (keys.has('d') || keys.has('arrowright')) strafe += 1
        if (keys.has('a') || keys.has('arrowleft')) strafe -= 1
        const pad = padRef.current
        if (pad && (Math.abs(pad.dx) > 0.03 || Math.abs(pad.dy) > 0.03)) {
          strafe += Math.max(-1, Math.min(1, pad.dx))
          forward += Math.max(-1, Math.min(1, -pad.dy))
        }
        if (forward !== 0 || strafe !== 0) {
          const res = stepFirstPersonMovement(
            state,
            camState,
            { forward, strafe },
            dt,
            grid,
            mapData,
            { speed: FIRST_PERSON_WALK_SPEED },
          )
          if (res.moved) {
            playerRef.current = res.state
            onPlayerChange(res.state)
          }
        }
      }
      const pose = firstPersonWorldPose(playerRef.current, cameraRef.current, mapData, terrain)
      const hiElev = samplePhase26OrFallbackElevation(terrainHiRef, terrain, pose.east, pose.north)
      const groundElev = samplePhase29Elevation(pose.east, pose.north, hiElev)
      pose.groundElevation = groundElev
      pose.eyeY = groundElev + pose.eyeHeight
      // Phase29 detail LOD: far away keep the Phase28 baseline meshes (existing
      // budget); within 260 m swap the four target buildings to Phase29 and show
      // the dedicated staircase/cascade structure.
      const p29Detail = !!phase29Root && phase29DistanceMeters(pose.east, pose.north) <= PHASE29_DETAIL_RADIUS_METERS
      if (phase29Root && phase29Root.visible !== p29Detail) phase29Root.visible = p29Detail
      for (const m of phase28TargetMeshes) {
        if (m.visible !== !p29Detail) m.visible = !p29Detail
      }
      camera.position.set(pose.east, pose.eyeY, -pose.north)
      camera.rotation.set(pose.pitch, -pose.yaw, 0, 'YXZ')
      if (buildingLods.length > 0) {
        for (const item of buildingLods) {
          const dx = camera.position.x - item.center.x
          const dy = camera.position.y - item.center.y
          const dz = camera.position.z - item.center.z
          const near = dx * dx + dy * dy + dz * dz <= lodThresholdSq
          if (near !== item.high) {
            item.high = near
            item.mesh.material = near ? item.highMaterial : item.lowMaterial
          }
        }
      }
      renderer!.render(scene, camera)
      frameCount += 1
      if (typeof window !== 'undefined' && frameCount % 10 === 0) {
        let lodHigh = 0
        for (const item of buildingLods) if (item.high) lodHigh += 1
        const debug = {
          phase: 'Phase29',
          east: pose.east,
          north: pose.north,
          groundElevation: pose.groundElevation,
          eyeHeight: pose.eyeHeight,
          eyeY: pose.eyeY,
          yaw: pose.yaw,
          pitch: pose.pitch,
          playerX: playerRef.current.x,
          playerY: playerRef.current.y,
          playerMode: playerRef.current.mode,
          walkable: grid.isWalkableAt(playerRef.current.x, playerRef.current.y),
          glbLoaded: !!modelRoot,
          buildingMeshCount,
          buildingNodeCount,
          doorMeshCount,
          groundTextureLoaded: !!groundTexture,
          treeCount,
          treeCanopyInstances: treeCanopyCount,
          drawCalls: renderer!.info.render.calls,
          triangles: renderer!.info.render.triangles,
          lodHighCount: lodHigh,
          lodLowCount: buildingLods.length - lodHigh,
          lodDistanceMeters: lodDistance,
          phase26TerrainLoaded,
          phase26GlbLoaded,
          phase26SurfaceMeshCount,
          phase26SurfaceTriangleCount,
          phase26SurfaceKeys,
          phase26FacadeVariantCount,
          phase26RoofVariantCount,
          phase26TreesCanopyInstances,
          phase26AssetVersion: PHASE26_ASSET_VERSION,
          phase26TerrainCols: terrainHiRef?.grid.cols ?? 0,
          phase26TerrainRows: terrainHiRef?.grid.rows ?? 0,
          coarseMode: isCoarse,
          terrainMeshSegments: [...phase28TerrainSegments(isCoarse)],
          phase28GlbLoaded,
          phase28BuildingProfileCount,
          phase28StringCourses,
          phase28CornerPiers,
          phase28VerticalFins,
          phase28RoofPenthouses,
          phase28PortalFrames,
          phase28CanopySupports,
          phase28GlbTriangles,
          phase28ShrubInstances: phase28ShrubCount,
          phase28DistantTreeInstances: phase28DistantTreeCount,
          phase28LampCount,
          phase28VegetationSeason: 'late-autumn-muted-green',
          phase29GlbLoaded,
          phase29TargetBuildingIds: PHASE29_TARGET_BUILDING_IDS,
          phase29BuildingProfileCount,
          phase29BuildingMeshCount,
          phase29FeatureMeshCount,
          phase29CascadeMeshCount,
          phase29StairMeshCount,
          phase29HiddenPhase28Buildings,
          phase29Ground: {
            centerEast: PHASE29_GROUND.centerEast,
            centerNorth: PHASE29_GROUND.centerNorth,
            topElevationMeters: PHASE29_GROUND.topElevationMeters,
            bottomElevationMeters: PHASE29_GROUND.bottomElevationMeters,
            stepCount: PHASE29_GROUND.stepCount,
          },
          phase29OnStair: isInPhase29Footprint(pose.east, pose.north, 0),
          phase29Visible: !!phase29Root?.visible,
          phase29DetailRadiusMeters: PHASE29_DETAIL_RADIUS_METERS,
        }
        const legacyDebug = { ...debug, phase: 'Phase26' }
        const wdw = window as unknown as {
          __sfcPhase25FpDebug?: Record<string, unknown>
          __sfcPhase26FpDebug?: Record<string, unknown>
          __sfcPhase28FpDebug?: Record<string, unknown>
          __sfcPhase29FpDebug?: Record<string, unknown>
        }
        wdw.__sfcPhase25FpDebug = debug
        wdw.__sfcPhase26FpDebug = legacyDebug
        wdw.__sfcPhase28FpDebug = legacyDebug
        wdw.__sfcPhase29FpDebug = debug
      }
    }
    raf = requestAnimationFrame(tick)

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('pointerlockchange', onLockChange)
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointermove', onPointerMove)
      canvas.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointercancel', onPointerUp)
      canvas.removeEventListener('dblclick', onDoubleClick)
      canvas.removeEventListener('contextmenu', onContextMenu)
      window.removeEventListener('resize', resize)
      window.removeEventListener('orientationchange', resize)
      ro?.disconnect()
      outerGround.geometry.dispose()
      ;(outerGround.material as THREE.Material).dispose()
      skyTexture.dispose()
      groundDetailTexture.dispose()
      if (groundTexture) groundTexture.dispose()
      if (groundBaseTexture) groundBaseTexture.dispose()
      if (outerGroundTexture) outerGroundTexture.dispose()
      if (groundMesh) {
        groundMesh.geometry.dispose()
        ;(groundMesh.material as THREE.Material).dispose()
      }
      for (const sm of surfaceMeshes) {
        sm.geometry.dispose()
        ;(sm.material as THREE.Material).dispose()
      }
      for (const t of loadedSurfaceTextures.values()) t.dispose()
      if (modelRoot) {
        modelRoot.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (mesh.isMesh) {
            mesh.geometry.dispose()
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const mat of mats) {
              const m = mat as THREE.MeshStandardMaterial
              if (m.map) m.map.dispose()
              m.dispose()
            }
          }
        })
      }
      if (phase29Root) {
        phase29Root.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (mesh.isMesh) {
            mesh.geometry.dispose()
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const mat of mats) {
              const m = mat as THREE.MeshStandardMaterial
              if (m.map) m.map.dispose()
              m.dispose()
            }
          }
        })
      }
      treesCanopy?.geometry.dispose()
      treesTrunk?.geometry.dispose()
      if (treesCanopy) (treesCanopy.material as THREE.Material).dispose()
      if (treesTrunk) (treesTrunk.material as THREE.Material).dispose()
      phase28Shrubs?.geometry.dispose()
      if (phase28Shrubs) (phase28Shrubs.material as THREE.Material).dispose()
      phase28FarTrunks?.geometry.dispose()
      phase28FarCanopies?.geometry.dispose()
      if (phase28FarTrunks) (phase28FarTrunks.material as THREE.Material).dispose()
      if (phase28FarCanopies) (phase28FarCanopies.material as THREE.Material).dispose()
      phase28LampPoles?.geometry.dispose()
      phase28LampHeads?.geometry.dispose()
      if (phase28LampPoles) (phase28LampPoles.material as THREE.Material).dispose()
      if (phase28LampHeads) (phase28LampHeads.material as THREE.Material).dispose()
      lowWallMaterial.dispose()
      lowRoofMaterial.dispose()
      lowTrimMaterial.dispose()
      scene.clear()
      renderer!.dispose()
    }
    // Assets and map data are stable for the lifetime of the mode mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapData, manifest, terrain, grid])

  return (
    <div
      ref={containerRef}
      data-testid="sfc-fp-scene"
      data-phase="phase29"
      style={{ position: 'absolute', inset: 0, background: '#9dbde2' }}
    >
      <canvas
        ref={canvasRef}
        data-testid="sfc-fp-canvas"
        aria-label="SFCキャンパス一人称3Dビュー。ドラッグで視点回転、WASDまたは矢印キーで移動します。"
        onContextMenu={(e) => e.preventDefault()}
        style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }}
      />
    </div>
  )
}
