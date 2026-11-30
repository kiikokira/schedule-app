// 理想のキャンパス案内図（S__39493634.jpg）を元に、明示座標でマップを生成する。
// 画像の色判定は使わない。建物・道路・池・グラウンドを直接グリッドへ描く。
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = join(ROOT, 'src', 'lib', 'sfcCampusGrid.ts')

const CELL = 8
const COLS = 230
const ROWS = 160
const WALL = 6

// 建物: 文字, id, 名前, 矩形 [c0,r0,c1,r1]。理想図の相対位置に基づく。
const BUILDINGS = [
  { ch: 'A', id: 'alpha', name: 'Α本館', rect: [82, 62, 98, 76] },
  { ch: 'W', id: 'omega', name: 'Ω大講義室棟', rect: [62, 58, 78, 72] },
  { ch: 'M', id: 'mu', name: 'Μメディアセンター', rect: [70, 40, 102, 56] },
  { ch: 'K', id: 'kappa', name: 'κ館', rect: [64, 10, 76, 20] },
  { ch: 'E', id: 'epsilon', name: 'ε館', rect: [82, 20, 96, 32] },
  { ch: 'I', id: 'iota', name: 'ι館', rect: [100, 20, 114, 32] },
  { ch: 'O', id: 'omicron', name: 'ο館', rect: [150, 12, 164, 24] },
  { ch: 'L', id: 'lambda', name: 'λ館', rect: [36, 14, 48, 26] },
  { ch: 'T', id: 'theta', name: 'Θ大講義室棟', rect: [126, 38, 144, 54] },
  { ch: 'D', id: 'delta', name: 'Δ棟', rect: [78, 4, 92, 12] },
  { ch: 'Y', id: 'tau', name: 'τ大学院棟', rect: [112, 4, 126, 12] },
  { ch: 'P', id: 'psi', name: 'Ψ棟', rect: [168, 12, 182, 24] },
  { ch: 'F', id: 'phi', name: 'Φ棟', rect: [186, 12, 200, 24] },
  { ch: 'G', id: 'gamma', name: 'Γ館（体育館）', rect: [186, 38, 200, 50] },
  { ch: 'S', id: 'sigma-cafeteria', name: 'Σ館（生協・食堂）', rect: [50, 4, 62, 12] },
  { ch: 'U', id: 'lounge', name: '学生ラウンジ', rect: [46, 34, 62, 48] },
  { ch: 'N', id: 'nursing', name: '看護医療学部校舎', rect: [202, 48, 226, 78] },
  { ch: 'V', id: 'innovation', name: 'SFCイノベーションビレッジ', rect: [202, 112, 220, 126] },
  { ch: 'R', id: 'seminar', name: 'セミナーハウス', rect: [16, 118, 36, 132] },
  { ch: 'J', id: 'nu', name: 'ν棟', rect: [70, 112, 86, 126] },
  { ch: 'Z', id: 'zeta', name: 'Ζゼータ棟', rect: [10, 100, 26, 114] },
  { ch: 'B', id: 'beta', name: 'βヴィレッジ', rect: [140, 112, 160, 130] },
  { ch: 'C', id: 'junior-high', name: '中等部・高等部', rect: [8, 6, 30, 18] },
  { ch: 'Q', id: 'dormitory', name: '湘南藤沢国際学生寮', rect: [170, 108, 188, 122] },
  { ch: 'H', id: 'h-village', name: 'Hヴィレッジ', rect: [172, 84, 190, 100] },
]
const BUILDING_CHARS = new Set(BUILDINGS.map((b) => b.ch))

const cells = new Array(COLS * ROWS).fill('.')
const idx = (c, r) => r * COLS + c
const inside = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS

function paint(c, r, ch) {
  if (inside(c, r)) cells[idx(c, r)] = ch
}

function rect(c0, r0, c1, r1, ch) {
  for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) paint(c, r, ch)
}

// 3マス幅の点。
function roadDot(c, r) {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const x = c + dc
      const y = r + dr
      if (!inside(x, y)) continue
      const old = cells[idx(x, y)]
      if (BUILDING_CHARS.has(old) || old === '~' || old === '#') continue
      cells[idx(x, y)] = '='
    }
  }
}

// 2点を3マス幅の道で結ぶ。
function roadLine(x0, y0, x1, y1) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2
  for (let i = 0; i <= steps; i += 1) {
    const t = steps === 0 ? 0 : i / steps
    roadDot(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t))
  }
}

// 大学群を巡る楕円の環状道路。
const RING = { cx: 96, cy: 68, rx: 70, ry: 52 }
function ellipseRoad() {
  const steps = 720
  for (let i = 0; i < steps; i += 1) {
    const a = (i / steps) * Math.PI * 2
    roadDot(Math.round(RING.cx + Math.cos(a) * RING.rx), Math.round(RING.cy + Math.sin(a) * RING.ry))
  }
}

// 池（17）: 大学群の西。
function pond() {
  for (let r = 30; r <= 50; r += 1) {
    for (let c = 16; c <= 32; c += 1) {
      const dx = (c - 24) / 8
      const dy = (r - 40) / 10
      if (dx * dx + dy * dy <= 1) paint(c, r, '~')
    }
  }
}

// グラウンド・テニスコート（砂地）。
function grounds() {
  rect(166, 8, 206, 30, ':')   // 大学グラウンド
  rect(208, 8, 224, 24, ':')   // 多目的グラウンド
  rect(10, 30, 28, 44, ':')    // 中高グラウンド
  rect(56, 124, 92, 142, ':')  // テニスコート
}

ellipseRoad()
pond()
grounds()

// 門から環状道路へ接続する道。南門（北西）・北門（南側）・西側門。
roadLine(10, 40, 26, 68)       // 南門 → 環状道路
roadLine(168, 150, 150, 118)   // 北門 → 環状道路
roadLine(8, 62, 26, 68)        // 西側門 → 環状道路
// 看護医療の島へ分岐する道。
roadLine(150, 118, 190, 120)
roadLine(190, 120, 202, 96)
roadLine(202, 96, 214, 78)

// 建物を書き込む（道路より優先）。
for (const b of BUILDINGS) {
  const [c0, r0, c1, r1] = b.rect
  rect(c0, r0, c1, r1, b.ch)
}

// 各建物の南側に入口用の3マス幅道路を作り、最寄りの幹線へ接続する。
const roadCells = []
for (let r = 0; r < ROWS; r += 1) for (let c = 0; c < COLS; c += 1) {
  if (cells[idx(c, r)] === '=') roadCells.push([c, r])
}
for (const b of BUILDINGS) {
  const [c0, , c1, r1] = b.rect
  const col = Math.round((c0 + c1) / 2)
  let row = r1 + 1
  while (row < ROWS && BUILDING_CHARS.has(cells[idx(col, row)])) row += 1
  if (row >= ROWS) continue
  roadDot(col, row)
  roadDot(col, row + 1)
  let best = null
  let bestD = Infinity
  for (const [c, r] of roadCells) {
    const d = Math.abs(c - col) + Math.abs(r - row)
    if (d < bestD) { bestD = d; best = [c, r] }
  }
  if (best) roadLine(col, row, best[0], best[1])
}

// 孤立した道路成分をスポーン成分へ接続する。
function roadComponents() {
  const seen = new Uint8Array(COLS * ROWS)
  const comps = []
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const k = idx(c, r)
      if (seen[k] || cells[k] !== '=') continue
      const comp = []
      const stack = [k]
      seen[k] = 1
      while (stack.length) {
        const p = stack.pop()
        comp.push(p)
        const pc = p % COLS
        const pr = Math.floor(p / COLS)
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = pc + dc
          const y = pr + dr
          if (!inside(x, y)) continue
          const q = idx(x, y)
          if (seen[q] || cells[q] !== '=') continue
          seen[q] = 1
          stack.push(q)
        }
      }
      comps.push(comp)
    }
  }
  return comps
}
const main = roadComponents().find((comp) => comp.includes(idx(11, 11))) ?? []
for (let pass = 0; pass < 8; pass += 1) {
  const comps = roadComponents()
  if (comps.length <= 1) break
  const mainSet = new Set(main)
  for (const comp of comps) {
    if (comp.some((k) => mainSet.has(k))) continue
    let best = null
    let bestD = Infinity
    for (const k of comp) {
      const c = k % COLS
      const r = Math.floor(k / COLS)
      for (const m of mainSet) {
        const mc = m % COLS
        const mr = Math.floor(m / COLS)
        const d = Math.abs(c - mc) + Math.abs(r - mr)
        if (d < bestD) { bestD = d; best = [[c, r], [mc, mr]] }
      }
    }
    if (!best) continue
    roadLine(best[0][0], best[0][1], best[1][0], best[1][1])
    const added = roadComponents().find((cc) => cc.some((k) => mainSet.has(k)))
    if (added) main.length = 0, main.push(...added)
  }
}

// 砕けた道路の欠片を消し、残る道路はスポーンから一つながりにする。
{
  const comps = roadComponents()
  const mainSet = new Set(comps.find((comp) => comp.includes(idx(10, 40))) ?? [])
  for (let k = 0; k < cells.length; k += 1) {
    if (cells[k] === '=' && !mainSet.has(k)) cells[k] = '.'
  }
}

// プレイヤー半径6（1マス8）でactualに通れるマスだけを残す。
{
  const blocked = (c, r) => {
    const ch = cells[idx(c, r)]
    return BUILDING_CHARS.has(ch) || ch === '~' || ch === '#'
  }
  const walkable = (c, r) => {
    if (!inside(c, r) || blocked(c, r)) return false
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (inside(c + dc, r + dr) && blocked(c + dc, r + dr)) return false
      }
    }
    return true
  }
  const seen = new Uint8Array(COLS * ROWS)
  const start = idx(10, 40)
  seen[start] = 1
  const queue = [start]
  while (queue.length) {
    const k = queue.shift()
    const c = k % COLS
    const r = Math.floor(k / COLS)
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c + dc
      const y = r + dr
      if (!inside(x, y)) continue
      const q = idx(x, y)
      if (seen[q] || !walkable(x, y)) continue
      seen[q] = 1
      queue.push(q)
    }
  }
  for (let k = 0; k < cells.length; k += 1) {
    if (cells[k] === '=' && !seen[k]) cells[k] = '.'
  }
}

// 外枠の崖と砂地。
for (let r = 0; r < ROWS; r += 1) {
  for (let c = 0; c < COLS; c += 1) {
    const ch = cells[idx(c, r)]
    if (BUILDING_CHARS.has(ch)) continue
    const dist = Math.min(c, r, COLS - 1 - c, ROWS - 1 - r)
    if (dist < WALL) cells[idx(c, r)] = '#'
    else if (dist === WALL && ch !== '=' && ch !== '~') cells[idx(c, r)] = ':'
  }
}

// スポーン: 南門付近の道。
const SPAWN = { col: 10, row: 40 }
if (cells[idx(SPAWN.col, SPAWN.row)] !== '=') {
  let found = false
  for (let radius = 1; radius < 20 && !found; radius += 1) {
    for (let dr = -radius; dr <= radius && !found; dr += 1) {
      for (let dc = -radius; dc <= radius; dc += 1) {
        const c = SPAWN.col + dc
        const r = SPAWN.row + dr
        if (inside(c, r) && cells[idx(c, r)] === '=') {
          SPAWN.col = c
          SPAWN.row = r
          found = true
          break
        }
      }
    }
  }
  if (!found) throw new Error('spawn road not found')
}

const rows = []
for (let r = 0; r < ROWS; r += 1) {
  let line = ''
  for (let c = 0; c < COLS; c += 1) line += cells[idx(c, r)]
  rows.push(`  '${line}',`)
}
const data = [
  '// Generated by scripts/build-campus-grid.mjs from artifacts/sfc-campus-source/S__39493634.jpg. Do not edit by hand.',
  `export const CAMPUS_CELL = ${CELL}`,
  `export const CAMPUS_COLS = ${COLS}`,
  `export const CAMPUS_ROWS = ${ROWS}`,
  'export const CAMPUS_GRID: readonly string[] = [',
  rows.join('\n'),
  ']',
  `export const CAMPUS_NAMIKI_CELL = { col: 26, row: 68 }`,
  `export const CAMPUS_KAMOIKE_CELL = { col: 32, row: 42 }`,
  `export const CAMPUS_SPAWN_CELL = { col: ${SPAWN.col}, row: ${SPAWN.row} }`,
  '',
].join('\n')
writeFileSync(OUTPUT, data)
console.log(`generated ${COLS}x${ROWS} grid, spawn=${SPAWN.col},${SPAWN.row}`)
