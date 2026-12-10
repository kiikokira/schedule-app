// SFCキャンパス全体図の生成。図面PDF（1ページ目）のベクター図形を読み、
// scripts/campus-plan の分類関数で 300×210 のマス目にして src/lib/sfcCampusGrid.ts を書き出す。
// 検証に失敗したら書き出さずに例外で止まる。
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPagePolygons } from './campus-plan/pdf-vector.mjs'
import { pruneRoads } from './campus-plan/passages.mjs'
import { ADDED_BUILDING_IDS, HOSPITAL_DRIVEWAY, applyNeighborhood } from './campus-plan/neighborhood.mjs'
import {
  ANCHORS,
  BUILDING_TABLE,
  COLS,
  ROWS,
  buildGrid,
  buildingsPresent,
  findMarkers,
  islandPolygon,
  markerIds,
} from './campus-plan/campus-plan.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PDF_PATH = join(ROOT, 'artifacts', 'sfc-campus-source', '52ee5c4df682fb7d54b3e4580c3f4e2ae377abb09afbc6930e9385174dc55f7c.pdf')
const OUTPUT = join(ROOT, 'src', 'lib', 'sfcCampusGrid.ts')

const CELL = 8
const GREEN = '150,205,161'
const POND = '90,200,255'
const BUILDING_FILLS = ['250,190,70', '255,221,186']
const ALLOWED = new Set(['.', ':', ';', '#', '~', '=', ' ', ...BUILDING_TABLE.map((b) => b.ch)])
const BUILDING_CH = new Set(BUILDING_TABLE.map((b) => b.ch))
const MIN_AREA = 2
const MARKER_NEAR_CELLS = 10
const RATIO_MIN = 0.8
const RATIO_MAX = 1.2
// 小さい建物（数マス）は 1 マスの丸めで比が崩れるため、絶対差で許す。
const SMALL_BUILDING_CELLS = 20
const SMALL_BUILDING_ABS = 1.5

const keyOf = (rgb) => rgb.join(',')

function polyArea(subs) {
  let sum = 0
  for (const s of subs) for (let i = 0; i < s.length; i++) {
    const [x1, y1] = s[i]
    const [x2, y2] = s[(i + 1) % s.length]
    sum += x1 * y2 - x2 * y1
  }
  return Math.abs(sum / 2)
}

function bboxOf(subs) {
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const s of subs) for (const [x, y] of s) {
    box[0] = Math.min(box[0], x)
    box[1] = Math.min(box[1], y)
    box[2] = Math.max(box[2], x)
    box[3] = Math.max(box[3], y)
  }
  return box
}

function pointIn(subs, x, y) {
  let inside = false
  for (const s of subs) for (let i = 0, j = s.length - 1; i < s.length; j = i++) {
    const [xi, yi] = s[i]
    const [xj, yj] = s[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

// campus-plan.mjs の buildGrid と同じ縮尺・原点で、PDF 座標 ↔ マスを対応づける。
function gridGeometry(polys) {
  const shapes = [
    ...polys.filter((p) => keyOf(p.rgb) === GREEN).map((p) => p.subs),
    [islandPolygon],
  ]
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const subs of shapes) {
    const b = bboxOf(subs)
    box[0] = Math.min(box[0], b[0])
    box[1] = Math.min(box[1], b[1])
    box[2] = Math.max(box[2], b[2])
    box[3] = Math.max(box[3], b[3])
  }
  const W = box[2] - box[0]
  const H = box[3] - box[1]
  const s = Math.max(W / (COLS - 8), H / (ROWS - 8))
  const ox = (COLS - W / s) / 2
  const oy = (ROWS - H / s) / 2
  const clamp = (v, max) => Math.min(max, Math.max(0, v))
  const colOf = (x) => clamp(Math.floor((x - box[0]) / s + ox), COLS - 1)
  const rowOf = (y) => clamp(Math.floor((box[3] - y) / s + oy), ROWS - 1)
  const center = (c, r) => [box[0] + (c + 0.5 - ox) * s, box[3] - (r + 0.5 - oy) * s]
  const cellsOf = (subs) => {
    const b = bboxOf(subs)
    const out = []
    for (let r = rowOf(b[3]); r <= rowOf(b[1]); r++) for (let c = colOf(b[0]); c <= colOf(b[2]); c++) {
      const [x, y] = center(c, r)
      if (pointIn(subs, x, y)) out.push([c, r])
    }
    return out
  }
  return { s, colOf, rowOf, center, cellsOf }
}

function connectedRoadCount(rows) {
  const seen = new Set()
  let count = 0
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const key = `${c},${r}`
    if (seen.has(key) || rows[r][c] !== '=') continue
    count++
    const stack = [[c, r]]
    seen.add(key)
    while (stack.length) {
      const [x, y] = stack.pop()
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const xx = x + dc
        const yy = y + dr
        if (xx < 0 || yy < 0 || xx >= COLS || yy >= ROWS) continue
        const k = `${xx},${yy}`
        if (seen.has(k) || rows[yy][xx] !== '=') continue
        seen.add(k)
        stack.push([xx, yy])
      }
    }
  }
  return count
}

function nearestCellOf(rows, col, row, radius, ch) {
  let found = false
  for (let dr = -radius; dr <= radius && !found; dr++) for (let dc = -radius; dc <= radius; dc++) {
    if (Math.hypot(dc, dr) > radius) continue
    const c = col + dc
    const r = row + dr
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) continue
    if (rows[r][c] === ch) {
      found = true
      break
    }
  }
  return found
}

// 建物の文字ごとの 8 近傍の連結成分数。campus-plan.mjs の components と同じ数え方。
// 異字接触で建物が削られると同字の成分が増えるため、Task 1 の回帰として上限を守る。
function buildingComponentCount(grid, ch) {
  const seen = new Set()
  let count = 0
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const key = `${c},${r}`
    if (seen.has(key) || grid[r][c] !== ch) continue
    count += 1
    const stack = [[c, r]]
    seen.add(key)
    while (stack.length) {
      const [x, y] = stack.pop()
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dc && !dr) continue
        const xx = x + dc
        const yy = y + dr
        if (xx < 0 || yy < 0 || xx >= COLS || yy >= ROWS) continue
        const k = `${xx},${yy}`
        if (seen.has(k) || grid[yy][xx] !== ch) continue
        seen.add(k)
        stack.push([xx, yy])
      }
    }
  }
  return count
}

// 下流 sfcCampusGridQuery.ts の findEntrance と同じ定義で、建物の入口到達可能を調べる。
// 建物の 8 近傍 24 マス以内に、スポーンから 4 近傍で歩いて行けるマス（3x3 が空いた中心）があること。
const ENTRANCE_SEARCH_RADIUS = 24

function entranceFailures(grid, spawn, buildings) {
  const blocked = (ch) => ch === '#' || ch === '~' || ch === ' ' || BUILDING_CH.has(ch)
  const clearanceAt = (c, r) => {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const nc = c + dc
      const nr = r + dr
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) return false
      if (blocked(grid[nr][nc])) return false
    }
    return true
  }
  let start = -1
  let bestD = Infinity
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (!clearanceAt(c, r)) continue
    const d = Math.hypot(c - spawn.col, r - spawn.row)
    if (d < bestD) { bestD = d; start = r * COLS + c }
  }
  if (start < 0) return ['歩けるマスが一つもない']
  const reach = new Uint8Array(COLS * ROWS)
  const queue = [start]
  reach[start] = 1
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h]
    const c = i % COLS
    const r = Math.floor(i / COLS)
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc
      const nr = r + dr
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
      const j = nr * COLS + nc
      if (reach[j] || !clearanceAt(nc, nr)) continue
      reach[j] = 1
      queue.push(j)
    }
  }
  const dist = new Int32Array(COLS * ROWS).fill(-1)
  const frontier = []
  for (let i = 0; i < reach.length; i++) {
    if (reach[i]) { dist[i] = 0; frontier.push(i) }
  }
  for (let h = 0; h < frontier.length; h++) {
    const i = frontier[h]
    if (dist[i] >= ENTRANCE_SEARCH_RADIUS) continue
    const c = i % COLS
    const r = Math.floor(i / COLS)
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dc && !dr) continue
      const nc = c + dc
      const nr = r + dr
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
      const j = nr * COLS + nc
      if (dist[j] >= 0) continue
      dist[j] = dist[i] + 1
      frontier.push(j)
    }
  }
  const failures = []
  for (const b of buildings) {
    let ok = false
    for (let r = 0; r < ROWS && !ok; r++) for (let c = 0; c < COLS; c++) {
      if (grid[r][c] === b.ch && dist[r * COLS + c] >= 0) { ok = true; break }
    }
    if (!ok) failures.push(`建物 ${b.id}（${b.ch}）の近く ${ENTRANCE_SEARCH_RADIUS} マス以内にスポーンから歩けるマスがない`)
  }
  return failures
}

// 建物の文字ごとの計画面積（マス数）。図形の多数決で文字を決める。
function plannedBuildingCells(polys, geom, grid) {
  const buildingArea = new Map()
  for (const p of polys) {
    if (!BUILDING_FILLS.includes(keyOf(p.rgb))) continue
    const area = polyArea(p.subs)
    if (area < MIN_AREA) continue
    const tally = new Map()
    for (const [c, r] of geom.cellsOf(p.subs)) {
      const ch = grid[r][c]
      if (BUILDING_CH.has(ch)) tally.set(ch, (tally.get(ch) ?? 0) + 1)
    }
    let best = null
    for (const [ch, n] of tally) if (!best || n > best[1]) best = [ch, n]
    if (best) buildingArea.set(best[0], (buildingArea.get(best[0]) ?? 0) + area)
  }
  const cellArea = geom.s * geom.s
  return new Map([...buildingArea].map(([ch, area]) => [ch, area / cellArea]))
}

function check(condition, message, failures) {
  if (!condition) failures.push(message)
}

function validate({ rows, buildings, cells, markers, ids, geom, polys }) {
  const failures = []

  check(rows.length === ROWS, `行数が ${rows.length}（${ROWS} のはず）`, failures)
  rows.forEach((line, r) => {
    check(line.length === COLS, `${r} 行目が ${line.length} 文字`, failures)
    for (const ch of line) {
      if (!ALLOWED.has(ch)) {
        failures.push(`許可されていない文字 "${ch}" が ${r} 行目にある`)
        break
      }
    }
  })
  if (failures.length) return failures

  const grid = rows.map((line) => line.split(''))
  const roads = connectedRoadCount(grid)
  check(roads === 1, `道路の連結成分が ${roads} 個（1 のはず）`, failures)

  // Task 1 の回帰: 中央密集の異字接触・近接割付で建物が削られると同字の成分が増える。
  // 値は修正後の実測（C:3 E:3 I:2 J:3 R:3）を上限にする。改善は妨げない。
  const idOfCh = Object.fromEntries(BUILDING_TABLE.map((b) => [b.ch, b.id]))
  for (const [ch, limit] of Object.entries({ C: 3, E: 3, I: 2, J: 3, R: 3 })) {
    const pieces = buildingComponentCount(grid, ch)
    check(pieces <= limit, `建物 ${idOfCh[ch]}（${ch}）の分裂数が ${pieces}（${limit} 以下のはず）`, failures)
  }

  // Task 2 の回帰: テニス `:` と Z/J/R の間に 1 マスの緩衝。建物拡張で潰れていないこと。
  let tennisTouch = 0
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const ch = grid[r][c]
    if (ch !== 'Z' && ch !== 'J' && ch !== 'R') continue
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dc && !dr) continue
      const nc = c + dc
      const nr = r + dr
      if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
      if (grid[nr][nc] === ':') { tennisTouch += 1; break }
    }
  }
  check(tennisTouch === 0, `テニスと Z/J/R が ${tennisTouch} マス接している（1 マス緩衝のはず）`, failures)

  // Task 2 の回帰: 病院私道（列 231〜233・行 166〜191）は刈られず道路のまま。
  let drivewayRoad = 0
  for (let r = HOSPITAL_DRIVEWAY.row0; r <= HOSPITAL_DRIVEWAY.row1; r++) {
    for (let c = HOSPITAL_DRIVEWAY.col0; c <= HOSPITAL_DRIVEWAY.col1; c++) {
      if (grid[r][c] === '=') drivewayRoad += 1
    }
  }
  const drivewayCells = (HOSPITAL_DRIVEWAY.col1 - HOSPITAL_DRIVEWAY.col0 + 1) * (HOSPITAL_DRIVEWAY.row1 - HOSPITAL_DRIVEWAY.row0 + 1)
  check(drivewayRoad === drivewayCells, `病院私道が ${drivewayRoad} マス（${drivewayCells} のはず）`, failures)

  const chOf = Object.fromEntries(BUILDING_TABLE.map((b) => [b.id, b.ch]))
  markers.forEach((m, k) => {
    const id = ids[k]
    // 寮の番号マーカーは PDF の誤った旧位置（中高グラウンド東）を指すため除外。
    // 寮は公式案内図と衛星写真を根拠に北門へ移設した。
    if (id === 'dormitory') return
    const c = geom.colOf(m.cx)
    const r = geom.rowOf(m.cy)
    check(
      nearestCellOf(grid, c, r, MARKER_NEAR_CELLS, chOf[id]),
      `番号 ${k + 1}（${id}）の近く ${MARKER_NEAR_CELLS} マス以内に建物 "${chOf[id]}" がない`,
      failures,
    )
  })

  const countOf = new Map()
  for (const line of grid) for (const ch of line) countOf.set(ch, (countOf.get(ch) ?? 0) + 1)
  const landCells = grid.flat().filter((ch) => ch !== ' ').length
  const buildingCells = grid.flat().filter((ch) => BUILDING_CH.has(ch)).length
  const pondCells = countOf.get('~') ?? 0

  const planned = plannedBuildingCells(polys, geom, grid)
  for (const b of buildings) {
    if (ADDED_BUILDING_IDS.includes(b.id)) continue
    const expected = planned.get(b.ch) ?? 0
    const actual = countOf.get(b.ch) ?? 0
    if (expected === 0) {
      failures.push(`建物 ${b.id}（${b.ch}）に対応する橙の図形がない`)
      continue
    }
    const ratio = actual / expected
    const small = expected < SMALL_BUILDING_CELLS && Math.abs(actual - expected) <= SMALL_BUILDING_ABS
    check(small || (ratio >= RATIO_MIN && ratio <= RATIO_MAX), `建物 ${b.id}（${b.ch}）の面積比 ${ratio.toFixed(2)} が範囲外`, failures)
  }

  let pondArea = 0
  for (const p of polys) {
    if (keyOf(p.rgb) === POND && polyArea(p.subs) >= MIN_AREA) pondArea += polyArea(p.subs)
  }
  const cellArea = geom.s * geom.s
  const pondRatio = (pondCells * cellArea) / pondArea
  check(pondRatio >= RATIO_MIN && pondRatio <= RATIO_MAX, `池の面積比 ${pondRatio.toFixed(2)} が範囲外`, failures)

  check(cells.namiki && grid[cells.namiki.row][cells.namiki.col] === '=', '並木道が道路マスにない', failures)
  check(cells.kamoike && grid[cells.kamoike.row][cells.kamoike.col] === '~', '鴨池が池マスにない', failures)
  check(cells.spawn && grid[cells.spawn.row][cells.spawn.col] === '=', 'スポーンが道路マスにない', failures)

  // Task 1 の回帰: 全建物の入口到達可能。下流 findEntrance と同じ定義で調べる。
  if (cells.spawn) {
    for (const failure of entranceFailures(grid, cells.spawn, buildings)) failures.push(failure)
  }

  let borderOk = true
  for (let c = 0; c < COLS; c += 1) {
    if (rows[0][c] !== ' ' || rows[ROWS - 1][c] !== ' ') borderOk = false
  }
  for (let r = 0; r < ROWS; r += 1) {
    if (rows[r][0] !== ' ' || rows[r][COLS - 1] !== ' ') borderOk = false
  }
  check(borderOk, '外周1マスが空白でない（マップの外に出られる）', failures)

  let hospitalCells = 0
  let hospitalPieces = 0
  const seenHospital = rows.map((line) => line.split('').map(() => false))
  for (let r = 0; r < ROWS; r += 1) for (let c = 0; c < COLS; c += 1) {
    if (rows[r][c] !== '1' || seenHospital[r][c]) continue
    hospitalPieces += 1
    const stack = [[c, r]]
    seenHospital[r][c] = true
    while (stack.length) {
      const [cc, rr] = stack.pop()
      hospitalCells += 1
      for (let dr = -1; dr <= 1; dr += 1) for (let dc = -1; dc <= 1; dc += 1) {
        if (!dc && !dr) continue
        const nc = cc + dc
        const nr = rr + dr
        if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
        if (seenHospital[nr][nc] || rows[nr][nc] !== '1') continue
        seenHospital[nr][nc] = true
        stack.push([nc, nr])
      }
    }
  }
  check(hospitalPieces === 1, `湘南慶育病院の連結成分が ${hospitalPieces} 個（1 のはず）`, failures)
  check(hospitalCells >= 100, `湘南慶育病院が ${hospitalCells} マス（100 以上のはず）`, failures)

  return failures.concat([
    `__summary ${JSON.stringify({
      buildings: buildings.length,
      buildingRatio: buildingCells / landCells,
      pondRatio: pondCells / landCells,
      roads,
      pondVsShape: pondRatio,
      landCells,
      buildingCells,
      pondCells,
    })}`,
  ])
}

function render({ rows, buildings, cells }) {
  const lines = [
    '// node scripts/build-campus-grid.mjs で生成。手で編集しない。',
    `// 元データ: artifacts/sfc-campus-source/52ee5c4df682fb7d54b3e4580c3f4e2ae377abb09afbc6930e9385174dc55f7c.pdf（1ページ目のベクター図形）`,
    `// ${COLS}x${ROWS} マス、1 マス ${CELL} 単位。`,
    `export const CAMPUS_CELL = ${CELL}`,
    `export const CAMPUS_COLS = ${COLS}`,
    `export const CAMPUS_ROWS = ${ROWS}`,
    'export const CAMPUS_GRID: readonly string[] = [',
    ...rows.map((line) => `  '${line}',`),
    ']',
    `export const CAMPUS_NAMIKI_CELL = { col: ${cells.namiki.col}, row: ${cells.namiki.row} }`,
    `export const CAMPUS_KAMOIKE_CELL = { col: ${cells.kamoike.col}, row: ${cells.kamoike.row} }`,
    `export const CAMPUS_SPAWN_CELL = { col: ${cells.spawn.col}, row: ${cells.spawn.row} }`,
    'export const CAMPUS_BUILDING_CHARS: readonly { ch: string; id: string; name: string }[] = [',
    ...buildings.map((b) => `  { ch: '${b.ch}', id: '${b.id}', name: '${b.name}' },`),
    ']',
    'export const CAMPUS_AREA_CELLS: Readonly<Record<string, { col: number; row: number }>> = {',
    ...Object.entries(cells.areas)
      .filter(([, cell]) => cell)
      .map(([name, cell]) => `  '${name}': { col: ${cell.col}, row: ${cell.row} },`),
    '}',
    '',
  ]
  return lines.join('\n')
}

function main() {
  if (!existsSync(PDF_PATH)) {
    throw new Error(`図面PDFが見つかりません: ${PDF_PATH}\n  artifacts/sfc-campus-source に配置してから実行してください（git 管理外）。`)
  }
  const { mediaBox, polys } = readPagePolygons(PDF_PATH, 1)
  const markers = findMarkers(polys)
  const ids = markerIds(markers)
  const grid = buildGrid({ polys, mediaBox, markers, markerIds: ids, islandPolygon, anchors: ANCHORS })
  const neighborhood = applyNeighborhood(grid.rows)
  grid.rows = neighborhood.rows
  console.log(`陸地 ${neighborhood.addedLand} マスを追加、湘南慶育病院 ${neighborhood.hospitalCells} マス・寮 ${neighborhood.dormCells} マスを配置した`)
  if (neighborhood.dormCells !== 110) {
    throw new Error(`寮が ${neighborhood.dormCells} マス（110 のはず：DORM_RECT 全面が芝のはず）`)
  }
  const geom = gridGeometry(polys)
  const buildingChars = new Set(BUILDING_TABLE.map((b) => b.ch))
  const isDriveway = (c, r) => c >= HOSPITAL_DRIVEWAY.col0 && c <= HOSPITAL_DRIVEWAY.col1 && r >= HOSPITAL_DRIVEWAY.row0 && r <= HOSPITAL_DRIVEWAY.row1
  const pruned = pruneRoads(grid.rows, { spawn: grid.cells.spawn, buildingChars, keepRoad: isDriveway })
  grid.rows = pruned.rows
  console.log(`歩けない道路 ${pruned.pruned} マスを芝に戻した`)
  grid.buildings = buildingsPresent(grid.rows)

  const failures = validate({ ...grid, markers, ids, geom, polys })
  const summaryLine = failures.find((f) => f.startsWith('__summary '))
  const errors = failures.filter((f) => !f.startsWith('__summary '))
  if (errors.length) {
    throw new Error(`検証に失敗したため生成を中止しました:\n  - ${errors.join('\n  - ')}`)
  }

  const summary = JSON.parse(summaryLine.slice('__summary '.length))
  const { cells } = grid
  console.log(`建物: ${grid.buildings.length} 件（${grid.buildings.map((b) => b.ch).join('')}）`)
  console.log(`建物比率: ${(summary.buildingRatio * 100).toFixed(1)}%（陸地 ${summary.landCells} マス中 ${summary.buildingCells}）`)
  console.log(`池比率: ${(summary.pondRatio * 100).toFixed(1)}%（池 ${summary.pondCells} マス、図形面積比 ${summary.pondVsShape.toFixed(2)}）`)
  console.log(`道路の連結成分: ${summary.roads}`)
  console.log(`スポーン(南門): ${cells.spawn.col},${cells.spawn.row} / 並木道: ${cells.namiki.col},${cells.namiki.row} / 鴨池: ${cells.kamoike.col},${cells.kamoike.row}`)

  writeFileSync(OUTPUT, render(grid))
  console.log(`生成: ${OUTPUT}`)
}

main()
