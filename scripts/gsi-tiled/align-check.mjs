// legacy正本とGSI地図の対応点検証（読み取り専用・どちらの正本も変更しない）。
// 池重心＋スポーンの2点で相似変換（並行移動＋等倍、回転なし）を求め、
// 並木道＋27棟建物中心を独立検証点として残差をm単位で報告する。
// 残差が大きい場合は無理に統合せず、枠の由来差として記録する。
// 使い方: node scripts/gsi-tiled/align-check.mjs
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BUILDING_POLYGONS } from '../campus-plan/campus-plan.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CELL = 8

function legacyGrid() {
  const src = readFileSync(join(ROOT, 'src', 'lib', 'sfcCampusGrid.ts'), 'utf8')
  const rows = [...src.matchAll(/^  '([^']*)',$/gm)].map((m) => m[1]).filter((r) => r.length === 300)
  if (rows.length !== 210) throw new Error('legacy grid parse failed')
  return rows
}

function centroid(cells) {
  let sx = 0
  let sy = 0
  for (const [c, r] of cells) {
    sx += c
    sy += r
  }
  return { c: sx / cells.length, r: sy / cells.length }
}

function readJson(p) {
  return JSON.parse(readFileSync(p, 'utf8'))
}

function main() {
  const rows = legacyGrid()
  // legacy池（~）の重心（セル単位）
  const pondCells = []
  for (let r = 0; r < 210; r++) {
    for (let c = 0; c < 300; c++) {
      if (rows[r][c] === '~') pondCells.push([c, r])
    }
  }
  if (pondCells.length === 0) throw new Error('no legacy pond cells')
  const pondLegacy = centroid(pondCells)
  // legacy基準点（セル→px換算は x=col*8, y=row*8 で統一）
  const L = {
    pond: { x: pondLegacy.c * CELL, y: pondLegacy.r * CELL },
    spawn: { x: 5 * CELL, y: 60 * CELL },
    namiki: { x: 44 * CELL, y: 61 * CELL },
  }

  // GSI側：池＝中心付近の最大水域ポリゴン重心、スポーン＝diff-reportの確定値
  const report = readJson(join(ROOT, 'artifacts', 'gsi-sfc', 'diff-report.json'))
  const fc = readJson(join(ROOT, 'artifacts', 'gsi-sfc', 'work', 'merged_waterarea_6677.geojson'))
  const cx = report.campusCenter6677.x
  const cy = report.campusCenter6677.y
  let best = null
  for (const f of fc.features) {
    const g = f.geometry
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
    for (const poly of polys) {
      const ring = poly[0]
      let sx = 0
      let sy = 0
      for (const [x, y] of ring) {
        sx += x
        sy += y
      }
      const mx = sx / ring.length
      const my = sy / ring.length
      const d = Math.hypot(mx - cx, my - cy)
      if (d > 800) continue
      // 面積近似（bbox面積）
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const [x, y] of ring) {
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
      const area = (maxX - minX) * (maxY - minY)
      if (!best || area > best.area) best = { x: mx, y: my, area }
    }
  }
  if (!best) throw new Error('no GSI pond near center')
  const grid = readJson(join(ROOT, 'artifacts', 'gsi-sfc', 'sfc_gsi_tiled.json')).layers[0].data
  const G = {
    pond: { x: best.x, y: best.y },
    spawn: {
      x: report.frame.origin.x + (report.spawnCell.c + 0.5) * CELL,
      y: report.frame.origin.y + (210 - 1 - report.spawnCell.r + 0.5) * CELL,
    },
  }

  // 2点から相似変換（回転なし：s*legacy + t = gsi）
  const dxL = L.pond.x - L.spawn.x
  const dyL = L.pond.y - L.spawn.y
  const dxG = G.pond.x - G.spawn.x
  const dyG = G.pond.y - G.spawn.y
  const distL = Math.hypot(dxL, dyL)
  const distG = Math.hypot(dxG, dyG)
  const s = distG / distL
  const t = { x: G.spawn.x - s * L.spawn.x, y: G.spawn.y - s * L.spawn.y }
  const predict = (p) => ({ x: s * p.x + t.x, y: s * p.y + t.y });

  // 検証1：並木道→最近傍GSI道路セルまでの距離
  const roadCells = []
  for (let r = 0; r < 210; r++) {
    for (let c = 0; c < 300; c++) {
      if (grid[r * 300 + c] === 2) roadCells.push([report.frame.origin.x + (c + 0.5) * CELL, report.frame.origin.y + (210 - 1 - r + 0.5) * CELL])
    }
  }
  const namikiPred = predict(L.namiki)
  let nearestRoad = Infinity
  for (const [x, y] of roadCells) {
    const d = Math.hypot(x - namikiPred.x, y - namikiPred.y)
    if (d < nearestRoad) nearestRoad = d
  }

  // 検証2：27棟中心→GSI建物セルの一致率
  const bgrid = roadCells; // unused guard
  void bgrid
  let hit = 0
  let total = 0
  const residuals = []
  for (const [id, entry] of Object.entries(BUILDING_POLYGONS)) {
    const bc = entry.box.col + entry.box.w / 2
    const br = entry.box.row + entry.box.h / 2
    const p = predict({ x: bc * CELL, y: br * CELL })
    const gc = Math.floor((p.x - report.frame.origin.x) / CELL)
    const gr = 210 - 1 - Math.floor((p.y - report.frame.origin.y) / CELL)
    total += 1
    if (gc < 0 || gr < 0 || gc >= 300 || gr >= 210) {
      residuals.push({ id, outOfFrame: true })
      continue
    }
    const v = grid[gr * 300 + gc]
    if (v === 4) hit += 1
    // 最近傍建物セルまでの距離
    let nd = Infinity
    for (let r = Math.max(0, gr - 6); r <= Math.min(209, gr + 6); r++) {
      for (let c = Math.max(0, gc - 6); c <= Math.min(299, gc + 6); c++) {
        if (grid[r * 300 + c] === 4) nd = Math.min(nd, Math.hypot(c - gc, r - gr) * CELL)
      }
    }
    residuals.push({ id, hit: v === 4, nearestBuildingM: Number.isFinite(nd) ? Math.round(nd) : null })
  }
  const hitCount = residuals.filter((r) => r.hit).length

  console.log(JSON.stringify({
    fit: { scaleMetersPerLegacyPx: s, tx: t.x, ty: t.y },
    correspondences: { legacy: L, gsi: G },
    namikiToNearestRoadM: Math.round(nearestRoad),
    buildingsHit: `${hitCount}/${total}`,
    residuals,
    note: '回転なし相似変換の仮定。残差が大きい場合は枠の由来差（イラスト歪み）として統合しない。',
  }, null, 1))
}

await main()
