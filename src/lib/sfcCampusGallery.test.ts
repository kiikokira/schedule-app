/// <reference types="vite/client" />
// @ts-ignore -- @types/node が未導入のため
import { existsSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  SFC_CAMPUS_GALLERY,
  SFC_CAMPUS_GALLERY_INTERVAL_MS,
  SFC_CAMPUS_GALLERY_TRANSITION_MS,
  nextGalleryIndex,
  prevGalleryIndex,
  shuffleGalleryPhotos,
} from './sfcCampusGallery'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

const EXPECTED = [
  { id: '01-kamoike-circular-building', title: '鴨池と円形校舎' },
  { id: '02-fresh-green-kamoike-circular-building', title: '新緑と鴨池、そして円形校舎' },
  { id: '03-sakura-slope-blue-sky', title: '桜並木と青空のキャンパス' },
  { id: '04-green-campus-road', title: '青空と緑のキャンパスロード' },
  { id: '05-campus-aerial-day', title: '緑豊かなキャンパス全景' },
  { id: '06-autumn-kamoike-aerial', title: '秋の鴨池とキャンパス全景' },
  { id: '07-autumn-sunset-aerial', title: '夕景に染まる秋のキャンパス' },
  { id: '08-autumn-shuttle-bus', title: '紅葉の中を走るシャトルバス' },
  { id: '09-madder-sky-campus', title: '茜色の空に染まるキャンパス' },
  { id: '10-campus-lights-dusk', title: '夕闇に浮かぶ灯りのキャンパス' },
  { id: '11-fireworks-night-sky', title: '夜空に輝く花火とキャンパス' },
  { id: '12-snow-kamoike-circular-building', title: '雪化粧の鴨池と円形校舎' },
] as const

const CWD = (globalThis as { process?: { cwd(): string } }).process?.cwd() ?? ''

// 配信ベース相対URL（`./images/...` や `/images/...`）から public 配下の実ファイルパスを復元する。
function publicPath(url: string): string {
  const normalized = url.startsWith('./') ? url.slice(1) : url
  return `${CWD}/public${normalized}`
}

function expectBaseRelative(url: string, base: string, label: string): void {
  expect(url.startsWith(`${base}images/sfc-campus/`), `${label}: ${url}`).toBe(true)
  expect(url.startsWith('/images/'), `${label}: ${url}`).toBe(false)
}

function readWebpSize(path: string): { width: number; height: number } {
  const buf = readFileSync(publicPath(path))
  expect(buf.subarray(0, 4).toString('ascii'), path).toBe('RIFF')
  expect(buf.subarray(8, 12).toString('ascii'), path).toBe('WEBP')
  const chunk = buf.subarray(12, 16).toString('ascii')
  if (chunk === 'VP8X') {
    const width = 1 + buf.readUIntLE(24, 3)
    const height = 1 + buf.readUIntLE(27, 3)
    return { width, height }
  }
  if (chunk === 'VP8 ') {
    return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21)
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
  }
  throw new Error(`未対応の WebP チャンク: ${chunk}`)
}

function parseSrcSet(srcSet: string): Array<{ path: string; width: number }> {
  return srcSet.split(',').map((part) => {
    const [path, descriptor] = part.trim().split(/\s+/)
    return { path, width: Number(descriptor.replace(/w$/, '')) }
  })
}

describe('SFC campus gallery data', () => {
  it('defines the timing constants', () => {
    expect(SFC_CAMPUS_GALLERY_INTERVAL_MS).toBe(6000)
    expect(SFC_CAMPUS_GALLERY_TRANSITION_MS).toBe(650)
  })

  it('has 12 photos in the exact spec order with exact titles', () => {
    expect(SFC_CAMPUS_GALLERY).toHaveLength(12)
    expect(SFC_CAMPUS_GALLERY.map((p) => ({ id: p.id, title: p.title }))).toEqual(EXPECTED)
  })

  it('has unique ids, non-empty titles/alts, and valid src/srcSet', () => {
    const ids = SFC_CAMPUS_GALLERY.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const photo of SFC_CAMPUS_GALLERY) {
      expect(photo.title.trim().length, photo.id).toBeGreaterThan(0)
      expect(photo.alt.trim().length, photo.id).toBeGreaterThan(0)
      expect(photo.src, photo.id).toMatch(/^\/images\/sfc-campus\/.+\.webp$/)
      expect(photo.src.endsWith('-large.webp'), photo.id).toBe(true)
      const entriesForPaths = parseSrcSet(photo.srcSet)
      for (const entry of entriesForPaths) {
        expect(entry.path, photo.id).toMatch(/^\/images\/sfc-campus\/.+\.webp$/)
      }
      const entries = parseSrcSet(photo.srcSet)
      expect(entries.some((entry) => entry.width === photo.width), photo.id).toBe(true)
      if (photo.width > 640) {
        expect(entries.some((entry) => entry.path === photo.src && entry.width === photo.width), photo.id).toBe(true)
      }
      expect(photo.width, photo.id).toBeGreaterThan(0)
      expect(photo.height, photo.id).toBeGreaterThan(0)
      expect(photo.width, photo.id).toBeLessThanOrEqual(1280)
    }
  })

  it('points every src/srcSet entry at real WebP files whose dimensions match the data', () => {
    for (const photo of SFC_CAMPUS_GALLERY) {
      expect(existsSync(publicPath(photo.src)), photo.src).toBe(true)
      const srcSize = readWebpSize(photo.src)
      expect(srcSize.width, `${photo.id} src width`).toBe(photo.width)
      expect(srcSize.height, `${photo.id} src height`).toBe(photo.height)
      const entries = parseSrcSet(photo.srcSet)
      expect(entries.length, photo.id).toBeGreaterThanOrEqual(1)
      let smallWidth = 0
      for (const entry of entries) {
        expect(publicPath(entry.path).startsWith(`${CWD}/public/images/sfc-campus/`), photo.id).toBe(true)
        expect(existsSync(publicPath(entry.path)), entry.path).toBe(true)
        const size = readWebpSize(entry.path)
        expect(size.width, `${entry.path} width descriptor`).toBe(entry.width)
        if (entry.path.endsWith('-large.webp')) {
          expect(size.width, photo.id).toBe(photo.width)
          expect(size.height, photo.id).toBe(photo.height)
        } else if (entry.path.endsWith('-640.webp')) {
          smallWidth = size.width
          expect(size.width, entry.path).toBeLessThanOrEqual(640)
        }
      }
      expect(smallWidth, `${photo.id} 640 entry`).toBe(Math.min(640, photo.width))
    }
  })

  it('resolves all src/srcSet entries against BASE_URL="./" as base-relative URLs', async () => {
    vi.stubEnv('BASE_URL', './')
    vi.resetModules()
    const mod = await import('./sfcCampusGallery')
    expect(mod.SFC_CAMPUS_GALLERY).toHaveLength(12)
    expect(mod.SFC_CAMPUS_GALLERY.map((p) => ({ id: p.id, title: p.title }))).toEqual(EXPECTED)
    for (const photo of mod.SFC_CAMPUS_GALLERY) {
      expectBaseRelative(photo.src, './', photo.id)
      expect(photo.src.endsWith('-large.webp'), photo.id).toBe(true)
      expect(existsSync(publicPath(photo.src)), photo.src).toBe(true)
      const entries = parseSrcSet(photo.srcSet)
      expect(entries.length, photo.id).toBeGreaterThanOrEqual(1)
      for (const entry of entries) {
        expectBaseRelative(entry.path, './', photo.id)
        expect(existsSync(publicPath(entry.path)), entry.path).toBe(true)
      }
      if (photo.width > 640) {
        const large = entries.find((entry) => entry.path === photo.src)
        expect(large, photo.id).toBeDefined()
        expect(large?.width).toBe(photo.width)
      }
    }
  })

  it('resolves all src/srcSet entries against BASE_URL="/" and normalizes a base without trailing slash', async () => {
    vi.stubEnv('BASE_URL', '/')
    vi.resetModules()
    const rootMod = await import('./sfcCampusGallery')
    for (const photo of rootMod.SFC_CAMPUS_GALLERY) {
      expect(photo.src.startsWith('/images/sfc-campus/'), photo.src).toBe(true)
      for (const entry of parseSrcSet(photo.srcSet)) {
        expect(entry.path.startsWith('/images/sfc-campus/'), entry.path).toBe(true)
      }
    }

    vi.stubEnv('BASE_URL', '/schedule-app')
    vi.resetModules()
    const subMod = await import('./sfcCampusGallery')
    for (const photo of subMod.SFC_CAMPUS_GALLERY) {
      expectBaseRelative(photo.src, '/schedule-app/', photo.id)
      for (const entry of parseSrcSet(photo.srcSet)) {
        expectBaseRelative(entry.path, '/schedule-app/', photo.id)
      }
    }
  })

  it('cycles nextGalleryIndex safely', () => {
    expect(nextGalleryIndex(0, 12)).toBe(1)
    expect(nextGalleryIndex(10, 12)).toBe(11)
    expect(nextGalleryIndex(11, 12)).toBe(0)
    expect(nextGalleryIndex(-1, 12)).toBe(0)
    expect(nextGalleryIndex(12, 12)).toBe(1)
    expect(nextGalleryIndex(25, 12)).toBe(2)
    expect(nextGalleryIndex(-13, 12)).toBe(0)
    expect(nextGalleryIndex(0, 1)).toBe(0)
    expect(nextGalleryIndex(0, 0)).toBe(0)
    expect(nextGalleryIndex(5, 0)).toBe(0)
    expect(nextGalleryIndex(0, -3)).toBe(0)
  })

  it('shuffleGalleryPhotos returns a permutation of the input without mutating it', () => {
    const input = SFC_CAMPUS_GALLERY
    const snapshot = [...input]
    const result = shuffleGalleryPhotos(input)
    expect(result).not.toBe(input)
    expect(result).toHaveLength(input.length)
    expect(new Set(result)).toEqual(new Set(input))
    expect(result.map((photo) => photo.id)).toEqual(
      expect.arrayContaining(input.map((photo) => photo.id)),
    )
    expect(input).toEqual(snapshot)
  })

  it('shuffleGalleryPhotos is deterministic with an injected rng and follows Fisher–Yates', () => {
    // identity shuffle: floor(0.999999999 * (i + 1)) === i
    expect(shuffleGalleryPhotos([1, 2, 3, 4], () => 0.999999999)).toEqual([1, 2, 3, 4])
    // always swap with index 0: [1,2,3,4] -> i=3 swap j=0: [4,2,3,1]
    // i=2 swap j=0: [3,2,4,1]; i=1 swap j=0: [2,3,4,1]
    expect(shuffleGalleryPhotos([1, 2, 3, 4], () => 0)).toEqual([2, 3, 4, 1])
    const seq = [0.5, 0.1, 0.9]
    let idx = 0
    const expected: number[] = []
    const copy = [1, 2, 3, 4]
    for (let i = copy.length - 1; i >= 1; i -= 1) {
      const j = Math.floor(seq[idx] * (i + 1))
      idx += 1
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    expected.push(...copy)
    expect(shuffleGalleryPhotos([1, 2, 3, 4], () => seq.shift() ?? 0)).toEqual(expected)
  })

  it('shuffleGalleryPhotos handles empty and single-element arrays', () => {
    expect(shuffleGalleryPhotos([])).toEqual([])
    expect(shuffleGalleryPhotos([42])).toEqual([42])
    const empty: number[] = []
    const single = [42]
    expect(shuffleGalleryPhotos(empty)).not.toBe(empty)
    expect(shuffleGalleryPhotos(single)).not.toBe(single)
  })

  it('cycles prevGalleryIndex safely', () => {
    expect(prevGalleryIndex(1, 12)).toBe(0)
    expect(prevGalleryIndex(0, 12)).toBe(11)
    expect(prevGalleryIndex(11, 12)).toBe(10)
    expect(prevGalleryIndex(12, 12)).toBe(11)
    expect(prevGalleryIndex(13, 12)).toBe(0)
    expect(prevGalleryIndex(-1, 12)).toBe(10)
    expect(prevGalleryIndex(-13, 12)).toBe(10)
    expect(prevGalleryIndex(0, 1)).toBe(0)
    expect(prevGalleryIndex(0, 0)).toBe(0)
    expect(prevGalleryIndex(5, 0)).toBe(0)
    expect(prevGalleryIndex(0, -3)).toBe(0)
  })
})
