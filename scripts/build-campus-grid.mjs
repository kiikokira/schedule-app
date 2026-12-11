// SFCキャンパス全体図の生成。地形（陸地・道路・池）は図面PDF（1ページ目）のベクター図形から読み、
// 建物は scripts/campus-plan の BUILDING_POLYGONS（Googleマップ＋公式案内図基準）から描いて
// 300×210 のマス目にし、src/lib/sfcCampusGrid.ts を書き出す。
// 検証に失敗したら書き出さずに例外で止まる。
import { existsSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPagePolygons } from './campus-plan/pdf-vector.mjs'
import { pruneRoads } from './campus-plan/passages.mjs'
import { HOSPITAL_DRIVEWAY, applyNeighborhood } from './campus-plan/neighborhood.mjs'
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
const ALLOWED = new Set(['.', ':', ';', '#', '~', '=', ' ', ...BUILDING_TABLE.map((b) => b.ch)])
const BUILDING_CH = new Set(BUILDING_TABLE.map((b) => b.ch))

// Googleマップ＋公式案内図JPGからの独立読み取りによる建物ごとの期待値。
// bbox は読み取り範囲に余白 2 マス、セル数は目視見積りの±25%。描画ポリゴンの転記値は使わない。
// 病院・寮を含む全 27ID をカバーする。
const GOOGLE_BUILDING_EXPECTATIONS = [
  { id: 'alpha', bbox: [119, 88, 136, 102], minCells: 86, maxCells: 144 },
  { id: 'omega', bbox: [98, 84, 115, 96], minCells: 80, maxCells: 134 },
  { id: 'mu', bbox: [108, 70, 124, 83], minCells: 71, maxCells: 119 },
  { id: 'kappa', bbox: [98, 51, 107, 62], minCells: 30, maxCells: 50 },
  { id: 'epsilon', bbox: [99, 43, 119, 61], minCells: 127, maxCells: 213 },
  { id: 'iota', bbox: [119, 49, 140, 66], minCells: 112, maxCells: 188 },
  { id: 'omicron', bbox: [129, 58, 139, 69], minCells: 42, maxCells: 70 },
  { id: 'tau', bbox: [142, 31, 157, 44], minCells: 67, maxCells: 113 },
  { id: 'psi', bbox: [169, 23, 176, 38], minCells: 18, maxCells: 30 },
  { id: 'phi', bbox: [166, 38, 173, 53], minCells: 18, maxCells: 30 },
  { id: 'gamma', bbox: [175, 60, 191, 80], minCells: 135, maxCells: 225 },
  { id: 'lambda', bbox: [140, 56, 151, 76], minCells: 78, maxCells: 132 },
  { id: 'theta', bbox: [123, 73, 148, 93], minCells: 172, maxCells: 288 },
  { id: 'delta', bbox: [102, 26, 135, 36], minCells: 90, maxCells: 150 },
  { id: 'sigma-cafeteria', bbox: [47, 20, 97, 54], minCells: 450, maxCells: 750 },
  { id: 'lounge', bbox: [97, 76, 105, 85], minCells: 22, maxCells: 38 },
  { id: 'nursing', bbox: [254, 163, 289, 188], minCells: 300, maxCells: 500 },
  { id: 'beta', bbox: [161, 98, 188, 131], minCells: 210, maxCells: 350 },
  { id: 'h-village', bbox: [159, 83, 193, 105], minCells: 217, maxCells: 363 },
  { id: 'junior-high', bbox: [15, 10, 71, 55], minCells: 697, maxCells: 1163 },
  { id: 'dormitory', bbox: [218, 173, 232, 186], minCells: 82, maxCells: 138 },
  { id: 'zeta', bbox: [56, 112, 68, 124], minCells: 42, maxCells: 72 },
  { id: 'nu', bbox: [74, 113, 88, 120], minCells: 33, maxCells: 55 },
  { id: 'seminar', bbox: [81, 117, 92, 134], minCells: 37, maxCells: 63 },
  { id: 'archery', bbox: [5, 53, 11, 59], minCells: 6, maxCells: 12 },
  { id: 'security', bbox: [149, 158, 155, 165], minCells: 4, maxCells: 8 },
  { id: 'hospital', bbox: [218, 148, 240, 166], minCells: 101, maxCells: 169 },
]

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

function check(condition, message, failures) {
  if (!condition) failures.push(message)
}

function validate({ rows, buildings, cells }) {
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

  // Google基準の建物チェック（期待bboxへの包含＋セル数±25%）。病院・寮を含む全27ID。
  const chOf = Object.fromEntries(BUILDING_TABLE.map((b) => [b.id, b.ch]))
  const countOf = new Map()
  const paintedBox = new Map()
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const ch = grid[r][c]
    if (!BUILDING_CH.has(ch)) continue
    countOf.set(ch, (countOf.get(ch) ?? 0) + 1)
    const box = paintedBox.get(ch)
    if (!box) paintedBox.set(ch, [c, r, c, r])
    else {
      box[0] = Math.min(box[0], c)
      box[1] = Math.min(box[1], r)
      box[2] = Math.max(box[2], c)
      box[3] = Math.max(box[3], r)
    }
  }
  for (const exp of GOOGLE_BUILDING_EXPECTATIONS) {
    const ch = chOf[exp.id]
    const actual = countOf.get(ch) ?? 0
    check(
      actual >= exp.minCells && actual <= exp.maxCells,
      `建物 ${exp.id}（${ch}）が ${actual} マス（${exp.minCells}〜${exp.maxCells} のはず）`,
      failures,
    )
    const box = paintedBox.get(ch)
    const [e0, e1, e2, e3] = exp.bbox
    check(
      !!box && box[0] >= e0 && box[1] >= e1 && box[2] <= e2 && box[3] <= e3,
      `建物 ${exp.id}（${ch}）の範囲 [${box}] が期待 [${exp.bbox}] の外にはみ出す`,
      failures,
    )
  }

  const landCells = grid.flat().filter((ch) => ch !== ' ').length
  const buildingCells = grid.flat().filter((ch) => BUILDING_CH.has(ch)).length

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

  const pondCells = grid.flat().filter((ch) => ch === '~').length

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
  const buildingChars = new Set(BUILDING_TABLE.map((b) => b.ch))
  const isDriveway = (c, r) => c >= HOSPITAL_DRIVEWAY.col0 && c <= HOSPITAL_DRIVEWAY.col1 && r >= HOSPITAL_DRIVEWAY.row0 && r <= HOSPITAL_DRIVEWAY.row1
  const pruned = pruneRoads(grid.rows, { spawn: grid.cells.spawn, buildingChars, keepRoad: isDriveway })
  grid.rows = pruned.rows
  console.log(`歩けない道路 ${pruned.pruned} マスを芝に戻した`)
  grid.buildings = buildingsPresent(grid.rows)

  const failures = validate(grid)
  const summaryLine = failures.find((f) => f.startsWith('__summary '))
  const errors = failures.filter((f) => !f.startsWith('__summary '))
  if (errors.length) {
    throw new Error(`検証に失敗したため生成を中止しました:\n  - ${errors.join('\n  - ')}`)
  }

  const summary = JSON.parse(summaryLine.slice('__summary '.length))
  const { cells } = grid
  console.log(`建物: ${grid.buildings.length} 件（${grid.buildings.map((b) => b.ch).join('')}）`)
  console.log(`建物比率: ${(summary.buildingRatio * 100).toFixed(1)}%（陸地 ${summary.landCells} マス中 ${summary.buildingCells}）`)
  console.log(`池比率: ${(summary.pondRatio * 100).toFixed(1)}%（池 ${summary.pondCells} マス）`)
  console.log(`道路の連結成分: ${summary.roads}`)
  console.log(`スポーン(南門): ${cells.spawn.col},${cells.spawn.row} / 並木道: ${cells.namiki.col},${cells.namiki.row} / 鴨池: ${cells.kamoike.col},${cells.kamoike.row}`)

  writeFileSync(OUTPUT, render(grid))
  console.log(`生成: ${OUTPUT}`)
}

main()
