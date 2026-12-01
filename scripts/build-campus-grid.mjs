// 理想のキャンパス案内図（S__39493634.jpg / S__39755778.jpg）を元に、
// 明示座標でマップを生成する。画像の色判定は使わない。
// 建物は複数矩形を組み合わせた L / T / H 型、道路は閉じた環状路＋
// 各入口への接続路で構成し、途切れないことを検証する。
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = join(ROOT, 'src', 'lib', 'sfcCampusGrid.ts')

const CELL = 8
const COLS = 300
const ROWS = 210
const WALL = 8

// 建物: 文字, id, 名前, 複数矩形 [c0,r0,c1,r1]（同じ文字は連結させる）。
// 理想図（S__39493634.jpg）の配置を 300x210 に正規化した座標。
// 建物は複数矩形を連結して L / U / H 型にし、単純な長方形を避ける。
const BUILDINGS = [
  {
    ch: 'A', id: 'alpha', name: 'Α本館',
    rects: [[126, 110, 150, 126], [116, 116, 126, 122], [150, 122, 158, 128]],
  },
  { ch: 'W', id: 'omega', name: 'Ω大講義室棟', ellipse: { cx: 79, cy: 119, rx: 9, ry: 6 } },
  {
    ch: 'M', id: 'mu', name: 'Μメディアセンター',
    rects: [[86, 72, 108, 86], [108, 76, 114, 82]],
  },
  { ch: 'K', id: 'kappa', name: 'κ館', rects: [[64, 70, 84, 82]] },
  { ch: 'E', id: 'epsilon', name: 'ε館', rects: [[88, 54, 112, 62]] },
  { ch: 'I', id: 'iota', name: 'ι館', rects: [[114, 48, 132, 60]] },
  { ch: 'O', id: 'omicron', name: 'ο館', rects: [[134, 54, 152, 62]] },
  { ch: 'L', id: 'lambda', name: 'λ館', rects: [[116, 68, 136, 76]] },
  { ch: 'T', id: 'theta', name: 'Θ大講義室棟', rects: [[148, 92, 168, 102]] },
  { ch: 'D', id: 'delta', name: 'Δ棟', rects: [[98, 32, 114, 42]] },
  {
    ch: 'Y', id: 'tau', name: 'τ大学院棟',
    // 中庭のあるロの字。
    rects: [[134, 32, 154, 36], [134, 46, 154, 50], [134, 36, 138, 46], [150, 36, 154, 46]],
  },
  { ch: 'P', id: 'psi', name: 'Ψ棟', rects: [[160, 30, 176, 38]] },
  { ch: 'F', id: 'phi', name: 'Φ棟', rects: [[158, 52, 174, 62]] },
  { ch: 'G', id: 'gamma', name: 'Γ館（体育館）', ellipse: { cx: 214, cy: 64, rx: 10, ry: 8 } },
  {
    ch: 'S', id: 'sigma-cafeteria', name: 'Σ館（生協・食堂）',
    rects: [[46, 44, 86, 62], [46, 62, 60, 68]],
  },
  { ch: 'U', id: 'lounge', name: '学生ラウンジ', rects: [[68, 88, 86, 98]] },
  {
    ch: 'N', id: 'nursing', name: '看護医療学部校舎',
    rects: [[262, 166, 282, 174], [256, 158, 262, 184], [282, 158, 288, 184]],
  },
  {
    ch: 'V', id: 'innovation', name: 'SFCイノベーションビレッジ',
    rects: [[58, 126, 74, 134], [74, 130, 80, 134]],
  },
  {
    ch: 'R', id: 'seminar', name: 'セミナーハウス',
    rects: [[94, 148, 114, 158], [114, 152, 120, 158]],
  },
  { ch: 'J', id: 'nu', name: 'ν棟', rects: [[98, 64, 112, 70]] },
  {
    ch: 'Z', id: 'zeta', name: 'Ζゼータ棟（研究棟）',
    rects: [[14, 156, 38, 166], [38, 162, 44, 166]],
  },
  {
    ch: 'B', id: 'beta', name: 'βヴィレッジ',
    rects: [[186, 112, 212, 130], [192, 106, 204, 112], [212, 118, 220, 126]],
  },
  {
    ch: 'C', id: 'junior-high', name: '中等部・高等部',
    rects: [[26, 78, 52, 94], [52, 84, 58, 94]],
  },
  {
    ch: 'Q', id: 'dormitory', name: '湘南藤沢国際学生寮',
    rects: [[194, 138, 216, 148], [216, 142, 222, 148]],
  },
  {
    ch: 'H', id: 'h-village', name: 'Hヴィレッジ',
    rects: [[216, 74, 238, 90], [210, 78, 216, 88], [238, 82, 243, 92]],
  },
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

function ellipse(cx, cy, rx, ry, ch) {
  for (let r = Math.floor(cy - ry); r <= Math.ceil(cy + ry); r += 1) {
    for (let c = Math.floor(cx - rx); c <= Math.ceil(cx + rx); c += 1) {
      const dx = (c - cx) / rx
      const dy = (r - cy) / ry
      if (dx * dx + dy * dy <= 1) paint(c, r, ch)
    }
  }
}

function roadDot(c, r, radius = 2) {
  for (let dr = -radius; dr <= radius; dr += 1) {
    for (let dc = -radius; dc <= radius; dc += 1) {
      const x = c + dc
      const y = r + dr
      if (!inside(x, y)) continue
      const old = cells[idx(x, y)]
      if (BUILDING_CHARS.has(old) || old === '~' || old === '#') continue
      cells[idx(x, y)] = '='
    }
  }
}

function roadLine(x0, y0, x1, y1, radius = 2) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 3
  for (let i = 0; i <= steps; i += 1) {
    const t = steps === 0 ? 0 : i / steps
    roadDot(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), radius)
  }
}

// 大学群をひとつに囲む、閉じた環状道路。理想図の外周路に合わせた不規則な輪。
const RING = [
  [20, 90], [22, 66], [34, 48], [56, 36], [86, 28], [120, 24], [156, 22],
  [190, 24], [216, 32], [234, 46], [244, 64], [248, 84], [247, 104],
  [240, 124], [228, 142], [214, 158], [200, 170], [184, 178], [164, 180],
  [140, 176], [116, 170], [92, 164], [68, 158], [46, 150], [28, 138], [20, 114],
]
// Catmull-Romで頂点間を滑らかにつなぐ。理想図の有機的なカーブに寄せる。
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (
    2 * p1 +
    (-p0 + p2) * t +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  )
}

function ringRoad() {
  const n = RING.length
  for (let i = 0; i < n; i += 1) {
    const p0 = RING[(i - 1 + n) % n]
    const p1 = RING[i]
    const p2 = RING[(i + 1) % n]
    const p3 = RING[(i + 2) % n]
    for (let step = 0; step < 14; step += 1) {
      const t = step / 14
      roadDot(
        Math.round(catmull(p0[0], p1[0], p2[0], p3[0], t)),
        Math.round(catmull(p0[1], p1[1], p2[1], p3[1], t)),
        3,
      )
    }
  }
}

// 池（17）: 大学群の南西、中等部の南東。
ellipse(58, 104, 9, 9, '~')

// グラウンド・テニスコート・駐車場。地面は緑の芝。
rect(176, 38, 204, 58, ':')    // 大学グラウンド
rect(250, 36, 282, 58, ':')    // 多目的グラウンド
rect(24, 100, 44, 116, ':')    // 中高グラウンド
rect(52, 136, 90, 148, ';')    // テニスコート
rect(158, 184, 182, 196, ':')  // バスロータリー・駐車場

// 森（外周）。茶色の地面ではなく、濃い緑の林にする。
rect(0, 0, COLS - 1, WALL - 1, '#')
rect(0, ROWS - WALL, COLS - 1, ROWS - 1, '#')
rect(0, 0, WALL - 1, ROWS - 1, '#')
rect(COLS - WALL, 0, COLS - 1, ROWS - 1, '#')
rect(8, 8, 40, 30, '#')        // 北西の森
rect(8, 172, 70, 200, '#')     // 南西の森
rect(250, 8, 292, 30, '#')     // 北東の森
rect(236, 188, 292, 200, '#')  // 南東の森
rect(288, 60, 296, 140, '#')   // 東の森

ringRoad()
// 門と外周路をつなぐ。
roadLine(8, 90, 20, 90, 2)        // 南門
roadLine(184, 178, 184, 198, 2)   // 北門 → バスロータリー
roadLine(232, 44, 252, 44, 2)     // 多目的グラウンドへの道

// 建物を書き込む（道路より優先）。
for (const b of BUILDINGS) {
  if (b.ellipse) ellipse(b.ellipse.cx, b.ellipse.cy, b.ellipse.rx, b.ellipse.ry, b.ch)
  for (const [c0, r0, c1, r1] of b.rects ?? []) rect(c0, r0, c1, r1, b.ch)
}

const isBuildingCell = (c, r) => {
  if (!inside(c, r)) return false
  return BUILDING_CHARS.has(cells[idx(c, r)])
}
const blocked = (c, r) => {
  if (!inside(c, r)) return true
  const ch = cells[idx(c, r)]
  return BUILDING_CHARS.has(ch) || ch === '~' || ch === '#'
}

// 建物の南側で最初に見つかる3×3の空きマスを入口にする（Query側と同じ規則）。
function entranceOf(b) {
  let c0 = Infinity
  let c1 = -Infinity
  let r1 = -Infinity
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (cells[idx(c, r)] !== b.ch) continue
      c0 = Math.min(c0, c)
      c1 = Math.max(c1, c)
      r1 = Math.max(r1, r)
    }
  }
  const baseCol = Math.round((c0 + c1) / 2)
  for (let dy = 2; dy <= 30; dy += 1) {
    const row = r1 + dy
    if (row >= ROWS) break
    for (const dc of [0, 1, -1, 2, -2, 3, -3]) {
      const col = baseCol + dc
      if (col < 0 || col >= COLS) continue
      let wideEnough = true
      for (let dr = -1; dr <= 1 && wideEnough; dr += 1) {
        for (let dx = -1; dx <= 1 && wideEnough; dx += 1) {
          if (blocked(col + dx, row + dr)) wideEnough = false
        }
      }
      if (wideEnough) return [col, row]
    }
  }
  throw new Error(`entrance not found for ${b.ch}`)
}

// 建物の近くを避けるための距離マスク。
const nearBuilding = new Uint8Array(COLS * ROWS)
const nearBuilding2 = new Uint8Array(COLS * ROWS)
for (let r = 0; r < ROWS; r += 1) {
  for (let c = 0; c < COLS; c += 1) {
    if (!isBuildingCell(c, r)) continue
    for (let dr = -3; dr <= 3; dr += 1) {
      for (let dc = -3; dc <= 3; dc += 1) {
        const x = c + dc
        const y = r + dr
        if (!inside(x, y)) continue
        const k = idx(x, y)
        nearBuilding2[k] = 1
        if (Math.max(Math.abs(dc), Math.abs(dr)) <= 2) nearBuilding[k] = 1
      }
    }
  }
}

class MinHeap {
  constructor() { this.a = [] }
  get size() { return this.a.length }
  push(priority, value) {
    const a = this.a
    a.push([priority, value])
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p][0] <= a[i][0]) break
      ;[a[p], a[i]] = [a[i], a[p]]
      i = p
    }
  }
  pop() {
    const a = this.a
    const top = a[0]
    const last = a.pop()
    if (a.length > 0) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let m = i
        if (l < a.length && a[l][0] < a[m][0]) m = l
        if (r < a.length && a[r][0] < a[m][0]) m = r
        if (m === i) break
        ;[a[m], a[i]] = [a[i], a[m]]
        i = m
      }
    }
    return top
  }
}

// 環状路から各建物入口へ、建物ぎりぎりを避けながら道を引く。
function connectEntrances() {
  const initialRoad = new Uint8Array(COLS * ROWS)
  for (let k = 0; k < cells.length; k += 1) if (cells[k] === '=') initialRoad[k] = 1
  const dist = new Float64Array(COLS * ROWS).fill(Infinity)
  const prev = new Int32Array(COLS * ROWS).fill(-1)
  const heap = new MinHeap()
  for (let k = 0; k < cells.length; k += 1) {
    if (cells[k] === '=') {
      dist[k] = 0
      heap.push(0, k)
    }
  }
  while (heap.size > 0) {
    const [d, k] = heap.pop()
    if (d > dist[k]) continue
    const c = k % COLS
    const r = Math.floor(k / COLS)
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = c + dc
      const y = r + dr
      if (!inside(x, y)) continue
      const q = idx(x, y)
      const ch = cells[q]
      if (BUILDING_CHARS.has(ch) || ch === '~' || ch === '#') continue
      let cost = 1
      if (ch === '=') cost = 0.25
      else if (nearBuilding[q]) cost = 60
      else if (nearBuilding2[q]) cost = 4
      const nd = d + cost
      if (nd >= dist[q]) continue
      dist[q] = nd
      prev[q] = k
      heap.push(nd, q)
    }
  }
  for (const b of BUILDINGS) {
    const [col, row] = entranceOf(b)
    let k = idx(col, row)
    if (cells[k] === '=') continue
    if (!Number.isFinite(dist[k])) throw new Error(`no road path for ${b.id}`)
    let guard = 0
    while (k >= 0 && initialRoad[k] !== 1 && guard < COLS * ROWS) {
      roadDot(k % COLS, Math.floor(k / COLS), 2)
      k = prev[k]
      guard += 1
    }
    if (guard >= COLS * ROWS) throw new Error(`path guard exceeded for ${b.id}`)
  }
}

connectEntrances()

// 道路が一つながりか確認する。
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

const comps = roadComponents()
if (comps.length !== 1) {
  const detail = comps.slice(0, 8).map((comp) => {
    const k = comp[0]
    return `${comp.length}@${k % COLS},${Math.floor(k / COLS)}`
  }).join(' ')
  throw new Error(`road is not one connected component (${comps.length}): ${detail}`)
}

// スポーン: 南門の道。
const SPAWN = { col: 10, row: 90 }
if (cells[idx(SPAWN.col, SPAWN.row)] !== '=') throw new Error('spawn is not road')

// 並木道は環状路の北側、鴨池は池の東岸に置く。
const NAMIKI = { col: 130, row: 24 }
const KAMOIKE = { col: 68, row: 104 }
if (cells[idx(NAMIKI.col, NAMIKI.row)] !== '=') throw new Error('namiki is not road')
if (cells[idx(KAMOIKE.col, KAMOIKE.row)] === '~') throw new Error('kamoike is water')

const rows = []
for (let r = 0; r < ROWS; r += 1) {
  let line = ''
  for (let c = 0; c < COLS; c += 1) line += cells[idx(c, r)]
  rows.push(`  '${line}',`)
}
const data = [
  '// Generated by scripts/build-campus-grid.mjs from artifacts/sfc-campus-source/S__39493634.jpg. Do not edit by hand.',
  `// ${COLS}x${ROWS} cells, ${CELL} units per cell.`,
  `export const CAMPUS_CELL = ${CELL}`,
  `export const CAMPUS_COLS = ${COLS}`,
  `export const CAMPUS_ROWS = ${ROWS}`,
  'export const CAMPUS_GRID: readonly string[] = [',
  rows.join('\n'),
  ']',
  `export const CAMPUS_NAMIKI_CELL = { col: ${NAMIKI.col}, row: ${NAMIKI.row} }`,
  `export const CAMPUS_KAMOIKE_CELL = { col: ${KAMOIKE.col}, row: ${KAMOIKE.row} }`,
  `export const CAMPUS_SPAWN_CELL = { col: ${SPAWN.col}, row: ${SPAWN.row} }`,
  '',
].join('\n')
writeFileSync(OUTPUT, data)
console.log(`generated ${COLS}x${ROWS} grid, ${BUILDINGS.length} buildings, roads=${comps[0].length}, spawn=${SPAWN.col},${SPAWN.row}`)
