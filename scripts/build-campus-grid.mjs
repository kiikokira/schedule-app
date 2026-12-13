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
  NURSING_BOX,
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

// 公式案内図JPG（artifacts/sfc-campus-source/S__39493634.jpg）からの独立読み取りによる
// 建物ごとの期待値。描画ポリゴンの転記値は使わない。病院・寮を含む全 27ID をカバーする。
// 読み方（各棟の根拠は末尾コメント）：
// - bbox：テニスコート（C64-91・R125-143）・鴨池（C79-92・R62-93）・中高グラウンド
//   （C18-59・R65-96）・大学グラウンド（C174-205・R23-61）・病院広場（C210-247・R138-174）・
//   病院私道（C231-233・R166-191）・南道路（R57-61）・スポーン(5,60)・並木道(44,61)・
//   鴨池セル(82,77)・北門(169,181)といった地形ランドマーク間の内挿で中心を読み、
//   テニスコート物差し（24×17）で測った幅W・奥行Dの半分＋余白（2:確信／3:通常／4:粗）で囲む。
// - セル数：W×D×形状充填率（矩形1.0／欠け0.85-0.9／L字0.6-0.65／櫛形0.4-0.45／
//   細塔・斜帯0.3-0.5／ドーム0.8）→5丸めをEとし、[floor(0.75E), ceil(1.25E)] を範囲にする。
// - 寮は設計定数 DORM_RECT（11×10=110全面、生成側で110を厳密検証）からの算出、
//   弓道場は3×3 solid（=9）の形状算出。丸め一致は導出の記録で説明する。
const GOOGLE_BUILDING_EXPECTATIONS = [
  // Θ南・南道路北・ω東。W17D13・斜形0.5→E110（T3: 52ee投影box[120,89,17,13]・実測114）
  { id: 'alpha', bbox: [117, 86, 138, 104], minCells: 82, maxCells: 138 },
  // 池南東・μ南・南道路北。W17D11・丸み0.6→E110（T3: 52ee投影box[99,85,17,11]・実測110）
  { id: 'omega', bbox: [96, 81, 118, 99], minCells: 82, maxCells: 138 },
  // κ東・ι北・池東。W14D11・欠け0.6→E90（T3: 52ee投影box[110,72,14,11]・実測92）
  { id: 'mu', bbox: [106, 68, 126, 85], minCells: 67, maxCells: 113 },
  // 中高東・μ西・南道路北。W8D8・平行四辺形0.6→E40（T3: 52ee投影box[99,54,8,8]・実測39）
  { id: 'kappa', bbox: [96, 50, 110, 64], minCells: 30, maxCells: 50 },
  // Σ東・ι北・大学地南西。W19D20・L形0.65→E250（T3: 52ee投影box[101,44,19,20]・実測248）
  { id: 'epsilon', bbox: [97, 40, 123, 66], minCells: 187, maxCells: 313 },
  // ε南・ο西・μ東。W21D18・欠け0.57→E215（T3: 52ee投影box[120,48,21,18]・実測215）
  { id: 'iota', bbox: [117, 45, 143, 69], minCells: 161, maxCells: 269 },
  // ι南東・λ西。W9D9・平行四辺形0.5→E40（T3: 52ee投影box[130,60,9,9]・実測39）
  { id: 'omicron', bbox: [127, 57, 141, 71], minCells: 30, maxCells: 50 },
  // Δ南東・大学地西。W15D12・曲形0.8→E110（T4: 52ee投影box[143,32,15,12]・実測109）
  { id: 'tau', bbox: [141, 29, 159, 45], minCells: 82, maxCells: 138 },
  // 大学地北の細塔。W6D14・細塔0.6→E35（T4: 52ee投影box[171,24,6,14]・実測34）
  { id: 'psi', bbox: [168, 22, 178, 40], minCells: 26, maxCells: 44 },
  // τ南東の細塔。W6D14・細塔0.6→E35（T4: 52ee投影box[167,39,6,14]・実測34）
  { id: 'phi', bbox: [165, 37, 175, 55], minCells: 26, maxCells: 44 },
  // 大学地南東のドーム。W14D18・ドーム0.7→E175（T4: 52ee投影box[177,61,14,18]・実測168）
  { id: 'gamma', bbox: [173, 58, 193, 82], minCells: 131, maxCells: 219 },
  // ο東・H西の縦棟。W10D18・欠け0.6→E105（T3: 52ee投影box[141,58,10,18]・実測106）
  { id: 'lambda', bbox: [138, 55, 154, 78], minCells: 78, maxCells: 132 },
  // 中央の大棟・α北。W25D17・欠け0.55→E240（T3: 52ee投影box[124,75,25,17]・実測241）
  { id: 'theta', bbox: [121, 71, 151, 95], minCells: 180, maxCells: 300 },
  // 北の東西長棟。W31D7・欠け0.7→E150（T4: 52ee投影box[104,28,31,7]・実測148）
  { id: 'delta', bbox: [101, 24, 137, 38], minCells: 112, maxCells: 188 },
  // 北西の大 complex・中高北。W48D31・櫛形0.33→E490（T4: 52ee投影box[49,22,48,31]・実測491）
  { id: 'sigma-cafeteria', bbox: [42, 17, 98, 57], minCells: 367, maxCells: 613 },
  // 池東の小屋。W7D8・丸み0.45→E25（T3: 52ee投影box[98,77,7,8]・実測25）
  { id: 'lounge', bbox: [95, 74, 107, 87], minCells: 18, maxCells: 32 },
  // 南東丘の大 complex。W32D22・櫛形0.55→E385。bbox は NURSING_BOX（campus-plan.mjs）から導出。
  { id: 'nursing', bbox: [NURSING_BOX.col0, NURSING_BOX.row0, NURSING_BOX.col1, NURSING_BOX.row1], minCells: 288, maxCells: 482 },
  // H南のドーム＋棟。W25D40・7fill+橋0.45→E450（T5: 52ee投影box[163,95,25,40]・実測420）
  { id: 'beta', bbox: [159, 93, 193, 136], minCells: 337, maxCells: 563 },
  // Γ西・大学地南の2棟。W31D19・矩形寄り0.475→E280（Task2再生成実測281）
  { id: 'h-village', bbox: [155, 79, 193, 105], minCells: 210, maxCells: 350 },
  // 西端の大 complex・中高地北。南縁圧縮後（南端row46・T1幾何維持）の実測741からE730
  { id: 'junior-high', bbox: [9, 5, 77, 56], minCells: 545, maxCells: 909 },
  // DORM_RECT（11×10=110全面）からの算出→E110
  { id: 'dormitory', bbox: [218, 173, 232, 186], minCells: 82, maxCells: 138 },
  // テニス西の3小棟。W9D9・欠け0.7→E55
  { id: 'zeta', bbox: [54, 110, 70, 126], minCells: 41, maxCells: 69 },
  // テニス西のν3小棟。W17D14・3fill+橋0.45→E80（T5: 52ee投影box[71,114,17,14]・実測79）
  { id: 'nu', bbox: [69, 112, 89, 129], minCells: 60, maxCells: 100 },
  // テニス南東の3小棟＋本館。W22D29・3fill+橋0.2→E125（T5: 52ee投影box[82,118,22,29]・実測118）
  { id: 'seminar', bbox: [80, 116, 105, 148], minCells: 93, maxCells: 157 },
  // 西端の三日月小屋。4x4・充填率0.3→E5（T4: 52ee投影box[7,54,4,4]・実測5）
  { id: 'archery', bbox: [4, 52, 12, 60], minCells: 3, maxCells: 7 },
  // 北門方面道路上の島・私道西。小形12点→E8（T5: 52ee投影box[151,159,4,6]・実測8）
  { id: 'security', bbox: [148, 157, 156, 165], minCells: 6, maxCells: 10 },
  // 病院前広場を囲む矩形寄りの浅いL字。W21D16・充填率0.70→E236
  { id: 'hospital', bbox: [217, 147, 241, 166], minCells: 177, maxCells: 295 },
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
