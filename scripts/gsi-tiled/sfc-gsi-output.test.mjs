// 生成物（artifacts/gsi-sfc/sfc_gsi_tiled.json）の検証。
// 前提：node scripts/gsi-tiled/build-sfc-map.mjs の実行後に生成される。
// 未生成の場合はスキップ（CIなし・ローカル実行のため）。
// 合成フィクスチャではなく実GSI由来の生成物を検証するが、原本の取得・加工は行わない。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseTiledScene } from '../../src/lib/sfcTiledMap.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TILED = join(ROOT, 'artifacts', 'gsi-sfc', 'sfc_gsi_tiled.json')
const REPORT = join(ROOT, 'artifacts', 'gsi-sfc', 'diff-report.json')
const hasOutputs = existsSync(TILED) && existsSync(REPORT)

describe.skipIf(!hasOutputs)('sfc_gsi_tiled.json', () => {
  const json = JSON.parse(readFileSync(TILED, 'utf8'))
  const scene = parseTiledScene(json)

  it('Tiledとして正しく読める', () => {
    expect(scene.cols).toBe(300)
    expect(scene.rows).toBe(210)
    expect(scene.cell).toBe(8)
    expect(scene.mapW).toBe(2400)
    expect(scene.mapH).toBe(1680)
  })

  it('建物・道路・水域がすべて含まれる', () => {
    expect(scene.blockers.length).toBeGreaterThan(0)
    const data = json.layers[0].data
    expect(data.filter((v) => v === 2).length).toBeGreaterThan(0)
    expect(data.filter((v) => v === 3).length).toBeGreaterThan(0)
    expect(data.filter((v) => v === 4).length).toBeGreaterThan(0)
  })

  it('スポーンが歩行可能マスにある', () => {
    expect(scene.spawn).not.toBeNull()
    const data = json.layers[0].data
    const c = Math.floor(scene.spawn.x / scene.cell)
    const r = Math.floor(scene.spawn.y / scene.cell)
    expect(data[r * scene.cols + c]).toBe(2)
  })

  it('ラベルにキャンパス関連の事実名称が含まれる', () => {
    const texts = scene.labels.map((l) => l.text)
    expect(texts.some((t) => t.includes('慶應'))).toBe(true)
  })

  it('diff-reportと整合する', () => {
    const report = JSON.parse(readFileSync(REPORT, 'utf8'))
    expect(report.checks.hasBuildings).toBe(true)
    expect(report.checks.hasWater).toBe(true)
    expect(report.checks.hasRoads).toBe(true)
    expect(report.checks.spawnOnRoad).toBe(true)
    expect(report.frame.cols).toBe(scene.cols)
  })

  it('collisionはtilelayerの建物・水域セルと完全一致する', () => {
    const data = json.layers[0].data
    const covered = new Set()
    for (const o of json.layers[1].objects) {
      const c0 = o.x / 8
      const c1 = o.x / 8 + o.width / 8
      const r = o.y / 8
      expect(o.height).toBe(8)
      for (let c = c0; c < c1; c++) covered.add(`${c},${r}`)
    }
    let buildingWater = 0
    let uncovered = 0
    for (let r = 0; r < 210; r++) {
      for (let c = 0; c < 300; c++) {
        const v = data[r * 300 + c]
        if (v === 3 || v === 4) {
          buildingWater += 1
          if (!covered.has(`${c},${r}`)) uncovered += 1
        }
      }
    }
    expect(buildingWater).toBeGreaterThan(0)
    expect(uncovered).toBe(0)
    expect(covered.size).toBe(buildingWater)
  })
})
