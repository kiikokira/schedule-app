import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import {
  applyShuttleGlbAlphaMaterialSetup,
  applyShuttleGlbAlphaSetup,
  applyShuttleGlbFrontSignCorrection,
  applyShuttleGlbMirroredLogoCorrection,
  disposeShuttleGlbObject3D,
  shuttleGlbTextureHasAlphaVariation,
  SHUTTLE_GLB_CAMERA_DISTANCE_WORLD,
  SHUTTLE_GLB_DEFAULT_GROUND_WIDTH_PX,
  SHUTTLE_GLB_MAP_PROJECTION,
  SHUTTLE_GLB_VERTICAL_SCREEN_SCALE,
  computeShuttleGlbPlacement,
  computeShuttleGlbProjectionRows,
  computeShuttleGlbSprite,
  createShuttleGlbRenderer,
  shuttleGlbLiftedBboxCornersWorld,
  shuttleGlbMapMatrix,
  shuttleGlbModelPointToWorld,
  shuttleGlbProjectGround,
  shuttleGlbYawForHeadingRad,
  type ShuttleGlbBackend,
  type ShuttleGlbModelBBox,
  type ShuttleGlbRenderRequest,
} from './sfcShuttleGlb'

// 実GLB（public/models/sfc-shuttle/sokankan-simple-lowpoly.glb）の検査済みbbox。
// model座標: x=前方(長さ), y=側方(幅), z=上方。単位はモデル単位。
const MODEL_BBOX: ShuttleGlbModelBBox = {
  minX: -3.44,
  maxX: 3.44,
  minY: -1.22,
  maxY: 1.22,
  minZ: 0.1,
  maxZ: 3.31,
}

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void }
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeFakeBackend(
  overrides: Partial<ShuttleGlbBackend> = {},
): {
  backend: ShuttleGlbBackend
  loadSpy: ReturnType<typeof vi.fn>
  renderSpy: ReturnType<typeof vi.fn>
  disposeSpy: ReturnType<typeof vi.fn>
  disposeModelSpy: ReturnType<typeof vi.fn>
  canvas: HTMLCanvasElement
  requests: ShuttleGlbRenderRequest[]
} {
  const canvas = document.createElement('canvas')
  const requests: ShuttleGlbRenderRequest[] = []
  const loadSpy = vi.fn(async (url: string) => ({ model: { url }, bbox: MODEL_BBOX }))
  const renderSpy = vi.fn((_model: unknown, req: ShuttleGlbRenderRequest) => {
    requests.push(req)
    return canvas
  })
  const disposeSpy = vi.fn(() => undefined)
  const disposeModelSpy = vi.fn(() => undefined)
  const backend: ShuttleGlbBackend = {
    load: loadSpy as ShuttleGlbBackend['load'],
    render: renderSpy as ShuttleGlbBackend['render'],
    disposeModel: disposeModelSpy,
    dispose: disposeSpy,
    ...overrides,
  }
  return { backend, loadSpy, renderSpy, disposeSpy, disposeModelSpy, canvas, requests }
}

describe('sfcShuttleGlb map projection basis', () => {
  it('matches JSON meta: north points right with dy=0, east vector as forward formula', () => {
    const north = shuttleGlbProjectGround(0, 1)
    expect(north.x).toBeCloseTo(1.5816, 3)
    expect(north.y).toBeCloseTo(0, 9)
    const east = shuttleGlbProjectGround(1, 0)
    expect(east.x).toBeCloseTo(0.20142, 4)
    expect(east.y).toBeCloseTo(1.97274, 4)
    expect(SHUTTLE_GLB_MAP_PROJECTION).toMatchObject({
      thetaDeg: -12,
      tilt: 0.78,
      scale: 2,
      rotationDeg: 74.7565535803123,
    })
  })

  it('vertical scale follows camera elevation complement sqrt(1-tilt^2)*scale', () => {
    expect(SHUTTLE_GLB_VERTICAL_SCREEN_SCALE).toBeCloseTo(2 * Math.sqrt(1 - 0.78 ** 2), 12)
    expect(SHUTTLE_GLB_VERTICAL_SCREEN_SCALE).toBeGreaterThan(0)
  })

  it('map matrix rows are not orthogonal (pure rotation camera cannot reproduce the shear)', () => {
    const m = shuttleGlbMapMatrix()
    const dot = m[0][0] * m[1][0] + m[0][1] * m[1][1]
    expect(Math.abs(dot)).toBeGreaterThan(0.1)
  })
})

describe('sfcShuttleGlb placement math', () => {
  it('yaw makes model forward (+X) project exactly along the screen heading', () => {
    for (const h of [0, Math.PI / 2, Math.PI, -Math.PI / 3, 2.7, -2.2]) {
      const yaw = shuttleGlbYawForHeadingRad(h)
      const fwdEast = Math.cos(yaw)
      const fwdNorth = Math.sin(yaw)
      const s = shuttleGlbProjectGround(fwdEast, fwdNorth)
      const len = Math.hypot(s.x, s.y)
      // 方向ベクトルが heading と平行で同方向
      expect((s.x * Math.cos(h) + s.y * Math.sin(h)) / len).toBeCloseTo(1, 9)
      expect(Math.abs(s.x * Math.sin(h) - s.y * Math.cos(h)) / len).toBeCloseTo(0, 9)
    }
  })

  it('uniform scale makes projected ground width equal groundWidthPx and lifts tire bottom to ground', () => {
    const p = computeShuttleGlbPlacement(0.7, 18.82, MODEL_BBOX)
    expect(p.sideScreenLengthPx).toBeCloseTo(18.82, 9)
    expect(p.liftWorld).toBeCloseTo(-MODEL_BBOX.minZ * p.uniformScale, 12)
    expect(p.uniformScale).toBeGreaterThan(0)
    // 長さも前方軸の画面上長さとして整合する
    expect(p.forwardScreenLengthPx).toBeGreaterThan(18.82)
  })

  it('sanitizes non-finite heading / non-positive ground width to defaults', () => {
    const a = computeShuttleGlbPlacement(Number.NaN, 0, MODEL_BBOX)
    const b = computeShuttleGlbPlacement(0, SHUTTLE_GLB_DEFAULT_GROUND_WIDTH_PX, MODEL_BBOX)
    expect(a.yawRad).toBeCloseTo(b.yawRad, 12)
    expect(a.uniformScale).toBeCloseTo(b.uniformScale, 12)
    const c = computeShuttleGlbPlacement(Infinity, -5, MODEL_BBOX)
    expect(Number.isFinite(c.yawRad)).toBe(true)
    expect(c.uniformScale).toBeCloseTo(b.uniformScale, 12)
  })

  it('sprite bounds contain every projected bbox corner and scale with screenScale', () => {
    const placement = computeShuttleGlbPlacement(1.1, 18.82, MODEL_BBOX)
    const sprite = computeShuttleGlbSprite(placement, MODEL_BBOX, 2)
    expect(sprite.widthPx).toBeGreaterThan(10)
    expect(sprite.heightPx).toBeGreaterThan(10)
    expect(sprite.halfWidthDesign).toBeCloseTo(sprite.designWidthPx / 2, 9)
    // 画面上端は接地平面より上（屋根が入る）側に広がる
    expect(sprite.centerScreenDesign.y + sprite.halfHeightDesign).toBeGreaterThan(0)
  })

  it('projection rows reproduce ground affine exactly and keep verticals screen-vertical', () => {
    const placement = computeShuttleGlbPlacement(0.4, 18.82, MODEL_BBOX)
    const sprite = computeShuttleGlbSprite(placement, MODEL_BBOX, 1)
    const rows = computeShuttleGlbProjectionRows(sprite)
    const apply = (world: [number, number, number]) => {
      // three world (x=east, y=up, z=-north) → view (カメラ位置 (0,0,D) を差し引く)
      const v: [number, number, number] = [world[0], world[1], world[2] - SHUTTLE_GLB_CAMERA_DISTANCE_WORLD]
      const dot = (r: number[]) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2] + r[3]
      return { x: dot(rows.rowX), y: dot(rows.rowY), z: dot(rows.rowZ) }
    }
    const centre = apply([0, 0, 0])
    // 接地原点はスプライト中心（bbox投影中心）とは限らない: NDC = -(screen - centre)/half
    expect(centre.x).toBeCloseTo(-sprite.centerScreenDesign.x / sprite.halfWidthDesign, 9)
    expect(centre.y).toBeCloseTo(sprite.centerScreenDesign.y / sprite.halfHeightDesign, 9)
    // 東 (+x): screenX= M11*scaleDown, NDCx = (M11)/halfW … design px へ戻すと M 列と一致
    const east = apply([1, 0, 0])
    expect((east.x - centre.x) * sprite.halfWidthDesign).toBeCloseTo(shuttleGlbMapMatrix()[0][0], 9)
    expect(-(east.y - centre.y) * sprite.halfHeightDesign).toBeCloseTo(shuttleGlbMapMatrix()[1][0], 9)
    // 北 (three -z): 列は M の第2列
    const north = apply([0, 0, -1])
    expect((north.x - centre.x) * sprite.halfWidthDesign).toBeCloseTo(shuttleGlbMapMatrix()[0][1], 9)
    expect(-(north.y - centre.y) * sprite.halfHeightDesign).toBeCloseTo(shuttleGlbMapMatrix()[1][1], 9)
    // 上 (+y three): 画面垂直のみ（x成分0）、上向き（NDC y 正）
    const up = apply([0, 1, 0])
    expect(up.x - centre.x).toBeCloseTo(0, 12)
    expect(up.y - centre.y).toBeGreaterThan(0)
    expect((up.y - centre.y) * sprite.halfHeightDesign).toBeCloseTo(SHUTTLE_GLB_VERTICAL_SCREEN_SCALE, 9)
    // 手前（カメラ側 +z three）は depth が小さい
    const near = apply([0, 0, 1])
    expect(near.z).toBeLessThan(centre.z)
  })
})

describe('createShuttleGlbRenderer state machine (injected fake backend)', () => {
  it('starts idle, renders null before load, load transitions loading→ready', async () => {
    const d = deferred<{ model: unknown; bbox: ShuttleGlbModelBBox }>()
    const { backend, canvas, requests } = makeFakeBackend({ load: () => d.promise })
    const renderer = createShuttleGlbRenderer({ backend })
    expect(renderer.getState()).toMatchObject({ state: 'idle', error: null })
    expect(renderer.renderBus(0, 18.82, 1)).toBeNull()

    const pending = renderer.load('models/sfc-shuttle/sokankan-simple-lowpoly.glb')
    expect(renderer.getState().state).toBe('loading')
    expect(renderer.renderBus(0, 18.82, 1)).toBeNull()

    d.resolve({ model: { url: 'x' }, bbox: MODEL_BBOX })
    const status = await pending
    expect(status.state).toBe('ready')
    expect(renderer.getState()).toMatchObject({ state: 'ready', error: null })

    expect(renderer.renderBus(0.5, 18.82, 2)).toBe(canvas)
    expect(requests).toHaveLength(1)
    expect(requests[0].yawRad).toBeCloseTo(shuttleGlbYawForHeadingRad(0.5), 12)
    expect(requests[0].widthPx).toBeGreaterThan(0)
    renderer.dispose()
  })

  it('load failure keeps error reason, returns error snapshot, and never falls back to an image', async () => {
    const { backend } = makeFakeBackend({
      load: async () => {
        throw new Error('404 GLB not found')
      },
    })
    const renderer = createShuttleGlbRenderer({ backend })
    const status = await renderer.load('missing.glb')
    expect(status.state).toBe('error')
    expect(status.error).toContain('404')
    expect(renderer.getState()).toMatchObject({ state: 'error' })
    expect(renderer.renderBus(0, 18.82, 1)).toBeNull()
    renderer.dispose()
  })

  it('rejects empty url without calling backend', async () => {
    const { backend, loadSpy } = makeFakeBackend()
    const renderer = createShuttleGlbRenderer({ backend })
    const status = await renderer.load('  ')
    expect(status.state).toBe('error')
    expect(loadSpy).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it('caches same-url load and sanitizes renderBus boundary args', async () => {
    const { backend, loadSpy, requests } = makeFakeBackend()
    const renderer = createShuttleGlbRenderer({ backend })
    await renderer.load('a.glb')
    await renderer.load('a.glb')
    expect(loadSpy).toHaveBeenCalledTimes(1)

    expect(renderer.renderBus(Number.NaN, -1, 0)).not.toBeNull()
    const req = requests[requests.length - 1]
    expect(req.yawRad).toBeCloseTo(shuttleGlbYawForHeadingRad(0), 12)
    expect(req.widthPx).toBeGreaterThan(0)
    expect(Number.isFinite(req.widthPx)).toBe(true)

    // 極端な screenScale でも有限サイズに収まる（上限クランプ）
    renderer.renderBus(0, 18.82, 1e9)
    const big = requests[requests.length - 1]
    expect(big.widthPx).toBeLessThanOrEqual(2048)
    expect(big.heightPx).toBeLessThanOrEqual(2048)
    renderer.dispose()
  })

  it('dispose is idempotent, clears model, and load after dispose stays error', async () => {
    const { backend, loadSpy, disposeSpy, disposeModelSpy } = makeFakeBackend()
    const renderer = createShuttleGlbRenderer({ backend })
    await renderer.load('a.glb')
    renderer.dispose()
    renderer.dispose()
    expect(disposeSpy).toHaveBeenCalledTimes(1)
    expect(disposeModelSpy).toHaveBeenCalled()
    expect(renderer.getState().state).toBe('idle')
    expect(renderer.renderBus(0, 18.82, 1)).toBeNull()
    const status = await renderer.load('a.glb')
    expect(status.state).toBe('error')
    expect(loadSpy).toHaveBeenCalledTimes(1)
  })

  it('stale load completion does not overwrite a newer load', async () => {
    const dA = deferred<{ model: unknown; bbox: ShuttleGlbModelBBox }>()
    const dB = deferred<{ model: unknown; bbox: ShuttleGlbModelBBox }>()
    const { backend, disposeModelSpy } = makeFakeBackend({
      load: (url: string) => (url === 'a.glb' ? dA.promise : dB.promise),
    })
    const renderer = createShuttleGlbRenderer({ backend })
    const pA = renderer.load('a.glb')
    const pB = renderer.load('b.glb')
    dB.resolve({ model: 'B', bbox: MODEL_BBOX })
    await pB
    expect(renderer.getState()).toMatchObject({ state: 'ready', url: 'b.glb' })
    dA.resolve({ model: 'A', bbox: MODEL_BBOX })
    await pA
    expect(renderer.getState()).toMatchObject({ state: 'ready', url: 'b.glb' })
    expect(disposeModelSpy).toHaveBeenCalledWith('A')
    renderer.dispose()
  })

  it('backend render failure transitions to error, returns null, and disposes held model', async () => {
    const { backend, disposeModelSpy } = makeFakeBackend({
      render: () => {
        throw new Error('WebGL context lost')
      },
    })
    const renderer = createShuttleGlbRenderer({ backend })
    await renderer.load('a.glb')
    expect(renderer.renderBus(0, 18.82, 1)).toBeNull()
    expect(renderer.getState()).toMatchObject({ state: 'error' })
    expect(renderer.getState().error).toContain('WebGL context lost')
    expect(disposeModelSpy).toHaveBeenCalledWith({ url: 'a.glb' })
    expect(renderer.renderBus(0, 18.82, 1)).toBeNull()
    renderer.dispose()
  })

  it('backend returning null canvas while ready is an error and disposes held model', async () => {
    const { backend, disposeModelSpy } = makeFakeBackend({ render: () => null })
    const renderer = createShuttleGlbRenderer({ backend })
    await renderer.load('a.glb')
    expect(renderer.renderBus(0, 18.82, 1)).toBeNull()
    expect(renderer.getState().state).toBe('error')
    expect(renderer.getState().error).toContain('no canvas')
    expect(disposeModelSpy).toHaveBeenCalledWith({ url: 'a.glb' })
    renderer.dispose()
  })

  it('dispose during in-flight load releases the late model via captured backend', async () => {
    const d = deferred<{ model: unknown; bbox: ShuttleGlbModelBBox }>()
    const { backend, disposeSpy, disposeModelSpy } = makeFakeBackend({ load: () => d.promise })
    const renderer = createShuttleGlbRenderer({ backend })
    const pending = renderer.load('late.glb')
    expect(renderer.getState().state).toBe('loading')
    renderer.dispose()
    expect(disposeSpy).toHaveBeenCalledTimes(1)
    d.resolve({ model: 'late-model', bbox: MODEL_BBOX })
    await pending
    expect(disposeModelSpy).toHaveBeenCalledWith('late-model')
    expect(renderer.getState().state).toBe('idle')
    expect(renderer.renderBus(0, 18.82, 1)).toBeNull()
  })

  it('deduplicates same-URL load while in flight (single backend call, same promise)', async () => {
    const d = deferred<{ model: unknown; bbox: ShuttleGlbModelBBox }>()
    const { backend, loadSpy } = makeFakeBackend()
    const counting = vi.fn((url: string) => {
      void url
      return d.promise
    })
    const renderer = createShuttleGlbRenderer({
      backend: { ...backend, load: counting as ShuttleGlbBackend['load'] },
    })
    void loadSpy
    const p1 = renderer.load('same.glb')
    const p2 = renderer.load('same.glb')
    expect(counting).toHaveBeenCalledTimes(1)
    expect(p2).toBe(p1)
    d.resolve({ model: 'm', bbox: MODEL_BBOX })
    expect((await p1).state).toBe('ready')
    expect((await p2).state).toBe('ready')
    renderer.dispose()
  })
})

describe('sfcShuttleGlb depth range property', () => {
  const depthOf = (
    rows: ReturnType<typeof computeShuttleGlbProjectionRows>,
    world: [number, number, number],
  ): number => {
    const v: [number, number, number] = [world[0], world[1], world[2] - SHUTTLE_GLB_CAMERA_DISTANCE_WORLD]
    return rows.rowZ[0] * v[0] + rows.rowZ[1] * v[1] + rows.rowZ[2] * v[2] + rows.rowZ[3]
  }

  it.each([18.82, 37.64, 4.705])(
    'all lifted bbox corners have |clipZ| <= 1 at width %s for every heading 0..359deg',
    (widthPx) => {
      let worst = 0
      for (let deg = 0; deg < 360; deg += 1) {
        const placement = computeShuttleGlbPlacement((deg * Math.PI) / 180, widthPx, MODEL_BBOX)
        const sprite = computeShuttleGlbSprite(placement, MODEL_BBOX, 1)
        const rows = computeShuttleGlbProjectionRows(sprite)
        for (const corner of shuttleGlbLiftedBboxCornersWorld(placement, MODEL_BBOX)) {
          worst = Math.max(worst, Math.abs(depthOf(rows, corner)))
        }
      }
      expect(worst).toBeLessThanOrEqual(1)
      expect(worst).toBeGreaterThan(0.5) // 実際に範囲を使っている（自明な0でない）ことの確認
    },
  )

describe('sfcShuttleGlb logo alpha material setup', () => {
  const fakeTexture = (tag: string) =>
    ({ image: { tag, width: 8, height: 8 } }) as unknown as THREE.Texture
  const fakeMaterial = (map: THREE.Texture | null) => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.8 })
    m.map = map
    m.transparent = false
    m.alphaTest = 0
    m.depthWrite = true
    m.needsUpdate = false
    return m
  }

  it('detects alpha variation: transparent pixels present vs fully opaque', () => {
    expect(shuttleGlbTextureHasAlphaVariation({ min: 0, max: 255 })).toBe(true)
    expect(shuttleGlbTextureHasAlphaVariation({ min: 255, max: 255 })).toBe(false)
    expect(shuttleGlbTextureHasAlphaVariation(null)).toBe(false)
    expect(shuttleGlbTextureHasAlphaVariation(undefined)).toBe(false)
  })

  it('enables transparent+alphaTest+depthWrite only for alpha-bearing maps', () => {
    const logo = fakeMaterial(fakeTexture('logo'))
    const versionBefore = logo.version
    expect(applyShuttleGlbAlphaMaterialSetup(logo, { min: 0, max: 255 })).toBe(true)
    expect(logo.transparent).toBe(true)
    expect(logo.alphaTest).toBeGreaterThan(0)
    expect(logo.alphaTest).toBeLessThan(0.1)
    expect(logo.depthWrite).toBe(true)
    expect(logo.version).toBeGreaterThan(versionBefore) // needsUpdate=true の効果

    const opaque = fakeMaterial(fakeTexture('opaque'))
    expect(applyShuttleGlbAlphaMaterialSetup(opaque, { min: 255, max: 255 })).toBe(false)
    expect(opaque.transparent).toBe(false)
    expect(opaque.alphaTest).toBe(0)

    const noMap = fakeMaterial(null)
    expect(applyShuttleGlbAlphaMaterialSetup(noMap, { min: 0, max: 255 })).toBe(false)
    expect(noMap.transparent).toBe(false)
  })

  it('traverse setup adjusts shared alpha material once and leaves opaque untouched', () => {
    const logoTex = fakeTexture('logo')
    const solidTex = fakeTexture('solid')
    const logoMat = fakeMaterial(logoTex)
    const solidMat = fakeMaterial(solidTex)
    const geo = new THREE.BoxGeometry(1, 1, 1)
    const root = new THREE.Group()
    root.add(new THREE.Mesh(geo, logoMat))
    root.add(new THREE.Mesh(geo, logoMat)) // 共有マテリアル（2面目）
    root.add(new THREE.Mesh(geo, solidMat))
    root.add(new THREE.Mesh(geo, fakeMaterial(null)))
    const sample = vi.fn((tex: { image?: unknown }) => {
      const tag = (tex.image as { tag?: string } | undefined)?.tag
      return tag === 'logo' ? { min: 0, max: 255 } : { min: 255, max: 255 }
    })
    const adjusted = applyShuttleGlbAlphaSetup(root, sample)
    expect(adjusted).toBe(1)
    expect(sample).toHaveBeenCalledTimes(2) // テクスチャごとに1回だけ実測
    expect(logoMat.transparent).toBe(true)
    expect(logoMat.alphaTest).toBeGreaterThan(0)
    expect(logoMat.depthWrite).toBe(true)
    expect(solidMat.transparent).toBe(false)
    expect(solidMat.alphaTest).toBe(0)
    geo.dispose()
  })
})

describe('sfcShuttleGlb mirrored logo correction', () => {
  const quadFacingPlusY = () => {
    const g = new THREE.PlaneGeometry(2, 0.4)
    g.rotateX(-Math.PI / 2) // 法線 +z → +y
    return g
  }
  const quadFacingMinusY = () => {
    const g = new THREE.PlaneGeometry(2, 0.4)
    g.rotateX(Math.PI / 2) // 法線 +z → -y
    return g
  }
  const logoMesh = (meshName: string, matName: string, normalPlusY: boolean) => {
    const tex = new THREE.Texture({ width: 8, height: 2 } as unknown as HTMLImageElement)
    tex.wrapS = THREE.ClampToEdgeWrapping
    const mat = new THREE.MeshStandardMaterial()
    mat.name = matName
    mat.map = tex
    const mesh = new THREE.Mesh(normalPlusY ? quadFacingPlusY() : quadFacingMinusY(), mat)
    mesh.name = meshName
    return { mesh, mat, tex }
  }

  it('flips only the +y mirrored flank via cloned texture; -y flank untouched', () => {
    const right = logoMesh('SoKanKan side logo right', 'SoKanKan side logo right', true)
    const left = logoMesh('SoKanKan side logo left', 'SoKanKan side logo left', false)
    const root = new THREE.Group()
    root.add(right.mesh)
    root.add(left.mesh)
    const corrected = applyShuttleGlbMirroredLogoCorrection(root)
    expect(corrected).toBe(1)
    // +y側: マテリアルもテクスチャもcloneされ、反転パラメータが付く
    const rightMat = right.mesh.material as THREE.MeshStandardMaterial
    expect(rightMat).not.toBe(right.mat)
    expect(rightMat.map).not.toBe(right.tex)
    expect(rightMat.map?.wrapS).toBe(THREE.RepeatWrapping)
    expect(rightMat.map?.repeat.x).toBe(-1)
    // 元テクスチャ（共有されていた場合の他面側）は不変
    expect(right.tex.repeat.x).toBe(1)
    expect(right.tex.wrapS).toBe(THREE.ClampToEdgeWrapping)
    // -y側: 同一インスタンスのまま無変更
    expect(left.mesh.material).toBe(left.mat)
    expect(left.mat.map).toBe(left.tex)
    expect(left.tex.repeat.x).toBe(1)
  })

  it('does not flip when geometry does not face +y despite the name', () => {
    const wrong = logoMesh('SoKanKan side logo right', 'SoKanKan side logo right', false)
    const root = new THREE.Group()
    root.add(wrong.mesh)
    expect(applyShuttleGlbMirroredLogoCorrection(root)).toBe(0)
    expect(wrong.mesh.material).toBe(wrong.mat)
  })

  it('dispose releases the cloned texture and material', () => {
    const right = logoMesh('SoKanKan side logo right', 'SoKanKan side logo right', true)
    const root = new THREE.Group()
    root.add(right.mesh)
    applyShuttleGlbMirroredLogoCorrection(root)
    const clonedMat = right.mesh.material as THREE.MeshStandardMaterial
    const clonedTex = clonedMat.map as THREE.Texture
    const texDispose = vi.fn()
    const matDispose = vi.fn()
    clonedTex.dispose = texDispose
    clonedMat.dispose = matDispose
    disposeShuttleGlbObject3D(root)
    expect(texDispose).toHaveBeenCalled()
    expect(matDispose).toHaveBeenCalled()
  })
})

describe('sfcShuttleGlb front sign un-mirror correction', () => {
  const quadFacingPlusX = () => {
    const g = new THREE.PlaneGeometry(1.18, 0.25)
    g.rotateY(Math.PI / 2) // 法線 +z → +x（前方）
    return g
  }
  const signMesh = (name: string, tex?: THREE.Texture, facingPlusX = true) => {
    const g = new THREE.PlaneGeometry(1.18, 0.25)
    g.rotateY(facingPlusX ? Math.PI / 2 : -Math.PI / 2)
    const texture = tex ?? new THREE.Texture({ width: 8, height: 2 } as unknown as HTMLImageElement)
    const mat = new THREE.MeshStandardMaterial()
    mat.name = name
    mat.map = texture
    const mesh = new THREE.Mesh(g, mat)
    mesh.name = name
    return { mesh, mat, tex: texture }
  }

  it('flips exactly the front-sign material via clone; shared texture and others untouched', () => {
    const sign = signMesh('Front destination sign text')
    // テクスチャを共有する別メッシュ（万一の共有ケース）も置き、隔離を確認する
    const sharedTex = sign.tex
    const otherMat = new THREE.MeshStandardMaterial()
    otherMat.name = 'other'
    otherMat.map = sharedTex
    const otherGeo = quadFacingPlusX()
    const other = new THREE.Mesh(otherGeo, otherMat)
    other.name = 'something else'
    const side = signMesh('SoKanKan side logo right')
    const root = new THREE.Group()
    root.add(sign.mesh)
    root.add(other)
    root.add(side.mesh)

    const corrected = applyShuttleGlbFrontSignCorrection(root)
    expect(corrected).toBe(1)
    const signMat = sign.mesh.material as THREE.MeshStandardMaterial
    expect(signMat).not.toBe(sign.mat)
    expect(signMat.map).not.toBe(sharedTex)
    expect(signMat.map?.wrapS).toBe(THREE.RepeatWrapping)
    expect(signMat.map?.repeat.x).toBe(-1)
    // 元テクスチャ・共有先・側面ロゴは不変
    expect(sharedTex.repeat.x).toBe(1)
    expect(otherMat.map).toBe(sharedTex)
    expect(side.mesh.material).toBe(side.mat)
    expect(side.tex.repeat.x).toBe(1)
    otherGeo.dispose()
  })

  it('does not flip when geometry does not face +x despite the name', () => {
    const wrong = signMesh('Front destination sign text', undefined, false)
    const root = new THREE.Group()
    root.add(wrong.mesh)
    expect(applyShuttleGlbFrontSignCorrection(root)).toBe(0)
    expect(wrong.mesh.material).toBe(wrong.mat)
  })

  it('dispose releases the cloned front-sign texture and material', () => {
    const sign = signMesh('Front destination sign text')
    const root = new THREE.Group()
    root.add(sign.mesh)
    applyShuttleGlbFrontSignCorrection(root)
    const clonedMat = sign.mesh.material as THREE.MeshStandardMaterial
    const clonedTex = clonedMat.map as THREE.Texture
    const texDispose = vi.fn()
    const matDispose = vi.fn()
    clonedTex.dispose = texDispose
    clonedMat.dispose = matDispose
    disposeShuttleGlbObject3D(root)
    expect(texDispose).toHaveBeenCalled()
    expect(matDispose).toHaveBeenCalled()
  })
})

describe('sfcShuttleGlb destination sign depth', () => {
  it('destination-sign top vertex (x=3.315,z=3.31) stays in depth range at heading 75deg', () => {
    const placement = computeShuttleGlbPlacement((75 * Math.PI) / 180, 18.82, MODEL_BBOX)
    const sprite = computeShuttleGlbSprite(placement, MODEL_BBOX, 3)
    const rows = computeShuttleGlbProjectionRows(sprite)
    for (const sy of [-0.125, 0.125]) {
      const world = shuttleGlbModelPointToWorld(placement, 3.315, sy, 3.31)
      expect(Math.abs(depthOf(rows, world))).toBeLessThanOrEqual(1)
    }
  })
})
})
