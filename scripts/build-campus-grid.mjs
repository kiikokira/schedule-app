// 全キャンパス図から SFC キャンパスRPG の地形グリッドを生成する。
// 地形（道路・池・草地）は色分類、建物は資料図を元にした矩形を直接書き込む。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = join(ROOT, 'artifacts', 'sfc-campus-source', 'full-campus.png')
const OUTPUT = join(ROOT, 'src', 'lib', 'sfcCampusGrid.ts')

const CELL = 8
const COLS = 252
const ROWS = 198
const CROP = { x0: 0.012, x1: 0.705, y0: 0.085, y1: 0.82 }
const SAMPLE = [0.1, 0.3, 0.5, 0.7, 0.9]
const WALL = 6
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]

// 建物文字 / id / 名前 / グリッド矩形（c0, r0, c1, r1）。
// 資料: スクリーンショット_30-11-2026_18956_.jpeg（全体図・番号1-26）
//      スクリーンショット_30-11-2026_18828_.jpeg（全体平面図）
const BUILDINGS = [
  { ch: 'A', id: 'alpha', name: 'Α本館', rect: [126, 100, 142, 114] },
  { ch: 'W', id: 'omega', name: 'Ω大講義室棟', rect: [148, 104, 166, 118] },
  { ch: 'M', id: 'mu', name: 'Μメディアセンター', rect: [122, 76, 152, 94] },
  { ch: 'K', id: 'kappa', name: 'κ館', rect: [120, 48, 134, 62] },
  { ch: 'E', id: 'epsilon', name: 'ε館', rect: [136, 52, 150, 66] },
  { ch: 'I', id: 'iota', name: 'ι館', rect: [152, 56, 166, 70] },
  { ch: 'O', id: 'omicron', name: 'ο館', rect: [168, 60, 182, 74] },
  { ch: 'L', id: 'lambda', name: 'λ館', rect: [184, 66, 198, 80] },
  { ch: 'T', id: 'theta', name: 'Θ大講義室棟', rect: [154, 119, 174, 139] },
  { ch: 'D', id: 'delta', name: 'Δ棟', rect: [100, 38, 116, 52] },
  { ch: 'Y', id: 'tau', name: 'τ大学院棟', rect: [148, 18, 168, 36] },
  { ch: 'P', id: 'psi', name: 'Ψ棟（クラブハウス棟）', rect: [198, 20, 214, 36] },
  { ch: 'F', id: 'phi', name: 'Φ棟（クラブハウス棟）', rect: [208, 56, 224, 72] },
  { ch: 'G', id: 'gamma', name: 'Γ館（体育館）', rect: [224, 36, 240, 54] },
  { ch: 'S', id: 'sigma-cafeteria', name: 'Σ館（生協・食堂）', rect: [72, 18, 94, 36] },
  { ch: 'U', id: 'lounge', name: '学生ラウンジ', rect: [106, 70, 120, 82] },
  { ch: 'N', id: 'nursing', name: '看護医療学部校舎', rect: [64, 70, 84, 88] },
  { ch: 'V', id: 'innovation', name: 'SFCイノベーションビレッジ', rect: [190, 118, 208, 138] },
  { ch: 'R', id: 'seminar', name: 'セミナーハウス', rect: [92, 108, 112, 124] },
  { ch: 'J', id: 'nu', name: 'ν棟', rect: [72, 92, 90, 108] },
  { ch: 'Z', id: 'zeta', name: 'Ζゼータ棟（研究棟）', rect: [96, 94, 114, 106] },
  { ch: 'B', id: 'beta', name: 'βヴィレッジ', rect: [194, 90, 226, 116] },
  { ch: 'C', id: 'junior-high', name: '中等部・高等部', rect: [30, 38, 66, 62] },
  { ch: 'Q', id: 'dormitory', name: '湘南藤沢国際学生寮', rect: [166, 150, 186, 166] },
  { ch: 'H', id: 'h-village', name: 'Hヴィレッジ', rect: [214, 120, 234, 140] },
]
const BUILDING_CHARS = new Set(BUILDINGS.map((b) => b.ch))

const inside = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS
const idx = (c, r) => r * COLS + c

function classify(r, g, b) {
  if (b > 205 && g > 165 && r < 190) return 'c'
  if (r > 225 && g > 225 && b > 225) return 'w'
  if (r > 205 && g > 195 && b < 180) return 'y'
  if (r < 110 && g < 110 && b < 110) return 'd'
  if (g > r + 25 && g > b + 25) return 'g'
  return '.'
}

function sampleCell(png, c, r) {
  const counts = { w: 0, y: 0, c: 0, d: 0, g: 0, '.': 0 }
  for (const fy of SAMPLE) {
    for (const fx of SAMPLE) {
      const x = Math.floor((CROP.x0 + ((c + fx) / COLS) * (CROP.x1 - CROP.x0)) * png.width)
      const y = Math.floor((CROP.y0 + ((r + fy) / ROWS) * (CROP.y1 - CROP.y0)) * png.height)
      const i = (y * png.width + x) * 4
      counts[classify(png.data[i], png.data[i + 1], png.data[i + 2])] += 1
    }
  }
  let best = '.'
  for (const k of Object.keys(counts)) if (counts[k] > counts[best]) best = k
  return best
}

function components(cells, match) {
  const seen = new Uint8Array(COLS * ROWS)
  const out = []
  for (let k = 0; k < cells.length; k += 1) {
    if (seen[k] || !match(cells[k])) continue
    const comp = []
    const stack = [k]
    seen[k] = 1
    while (stack.length) {
      const p = stack.pop()
      comp.push(p)
      const c = p % COLS
      const r = Math.floor(p / COLS)
      for (const [dc, dr] of DIRS4) {
        const nc = c + dc
        const nr = r + dr
        if (!inside(nc, nr)) continue
        const q = idx(nc, nr)
        if (!seen[q] && match(cells[q])) {
          seen[q] = 1
          stack.push(q)
        }
      }
    }
    out.push(comp)
  }
  return out
}

function findSpawn(cells) {
  const target = { c: 126, r: ROWS - 10 }
  for (let radius = 0; radius < 60; radius += 1) {
    for (let dr = -radius; dr <= radius; dr += 1) {
      for (let dc = -radius; dc <= radius; dc += 1) {
        const c = target.c + dc
        const r = target.r + dr
        if (!inside(c, r) || cells[idx(c, r)] !== '=') continue
        const wide = DIRS8.every(([wdc, wdr]) => inside(c + wdc, r + wdr) && cells[idx(c + wdc, r + wdr)] === '=')
        if (wide) return { col: c, row: r }
      }
    }
  }
  throw new Error('no road near the south gate')
}

function buildGrid(png) {
  const cells = new Array(COLS * ROWS)
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) cells[idx(c, r)] = sampleCell(png, c, r)
  }

  // 小さな白色の穴を道路で埋める。
  for (const comp of components(cells, (ch) => ch !== 'w')) {
    if (comp.length > 160) continue
    if (comp.some((k) => {
      const c = k % COLS
      const r = Math.floor(k / COLS)
      return c === 0 || r === 0 || c === COLS - 1 || r === ROWS - 1
    })) continue
    if (!comp.every((k) => cells[k] === '.' || cells[k] === 'd' || cells[k] === 'y')) continue
    for (const k of comp) cells[k] = 'w'
  }

  const pondComps = components(cells, (ch) => ch === 'c').sort((a, b) => b.length - a.length)
  const pond = new Set(pondComps[0] ?? [])

  for (let k = 0; k < cells.length; k += 1) {
    if (cells[k] === 'w') cells[k] = '='
    else if (cells[k] === 'y') cells[k] = ':'
    else if (cells[k] === 'c') cells[k] = '~'
    else cells[k] = '.'
  }
  for (const k of pond) cells[k] = '~'
  for (const comp of pondComps.slice(1)) for (const k of comp) cells[k] = '.'

  // 建物を矩形で書き込む（道路・池より優先）。
  for (const b of BUILDINGS) {
    const [c0, r0, c1, r1] = b.rect
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        if (inside(c, r)) cells[idx(c, r)] = b.ch
      }
    }
  }

  // 1マス幅の道は半径6の当たり判定で通れないため、2マス幅以上に広げる。
  for (let pass = 0; pass < 3; pass += 1) {
    for (let r = 1; r < ROWS - 1; r += 1) {
      for (let c = 1; c < COLS - 1; c += 1) {
        if (cells[idx(c, r)] !== '=') continue
        const blocks = [
          [[0, 0], [1, 0], [0, 1], [1, 1]],
          [[-1, 0], [0, 0], [-1, 1], [0, 1]],
          [[0, -1], [1, -1], [0, 0], [1, 0]],
          [[-1, -1], [0, -1], [-1, 0], [0, 0]],
        ]
        const ok = blocks.some((block) => block.every(([dc, dr]) => {
          const x = c + dc
          const y = r + dr
          return inside(x, y) && cells[idx(x, y)] === '='
        }))
        if (ok) continue
        for (const block of blocks) {
          const targets = block.filter(([dc, dr]) => !(dc === 0 && dr === 0))
          if (!targets.every(([dc, dr]) => {
            const x = c + dc
            const y = r + dr
            return inside(x, y) && !BUILDING_CHARS.has(cells[idx(x, y)]) && cells[idx(x, y)] !== '~' && cells[idx(x, y)] !== '#'
          })) continue
          for (const [dc, dr] of targets) cells[idx(c + dc, r + dr)] = '='
          break
        }
      }
    }
  }

  // 各建物の南側に入口用の広い道を作る。
  for (const b of BUILDINGS) {
    const [c0, c1, , r1] = b.rect
    const col = Math.round((c0 + c1) / 2)
    for (let r = r1 + 1; r <= r1 + 3; r += 1) {
      for (let c = col - 1; c <= col + 1; c += 1) {
        if (!inside(c, r)) continue
        const ch = cells[idx(c, r)]
        if (BUILDING_CHARS.has(ch) || ch === '~' || ch === '#') continue
        cells[idx(c, r)] = '='
      }
    }
  }

  // スポーンを含む道路成分だけを残し、他は草地にして孤島をなくす。
  const spawn = findSpawn(cells)
  const mainRoad = new Set()
  {
    const stack = [idx(spawn.col, spawn.row)]
    mainRoad.add(stack[0])
    while (stack.length) {
      const p = stack.pop()
      const c = p % COLS
      const r = Math.floor(p / COLS)
      for (const [dc, dr] of DIRS4) {
        const x = c + dc
        const y = r + dr
        if (!inside(x, y)) continue
        const q = idx(x, y)
        if (mainRoad.has(q) || cells[q] !== '=') continue
        mainRoad.add(q)
        stack.push(q)
      }
    }
  }
  for (let k = 0; k < cells.length; k += 1) {
    if (cells[k] === '=' && !mainRoad.has(k)) cells[k] = '.'
  }

  // 各建物の入口からスポーンの道路へ道を繋ぐ。
  for (const b of BUILDINGS) {
    const [c0, c1, , r1] = b.rect
    const col = Math.round((c0 + c1) / 2)
    let row = r1 + 2
    while (row < ROWS && BUILDING_CHARS.has(cells[idx(col, row)])) row += 1
    if (row >= ROWS) continue
    let target = -1
    let best = Infinity
    for (const k of mainRoad) {
      const c = k % COLS
      const r = Math.floor(k / COLS)
      const d = Math.abs(c - col) + Math.abs(r - row)
      if (d < best) { best = d; target = k }
    }
    if (target < 0) continue
    const tc = target % COLS
    const tr = Math.floor(target / COLS)
    for (let c = Math.min(col, tc); c <= Math.max(col, tc); c += 1) {
      if (inside(c, row) && !BUILDING_CHARS.has(cells[idx(c, row)]) && cells[idx(c, row)] !== '~') cells[idx(c, row)] = '='
    }
    for (let r = Math.min(row, tr); r <= Math.max(row, tr); r += 1) {
      if (inside(tc, r) && !BUILDING_CHARS.has(cells[idx(tc, r)]) && cells[idx(tc, r)] !== '~') cells[idx(tc, r)] = '='
    }
  }

  // 外枠を崖にし、その内側を砂地にする。
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const ch = cells[idx(c, r)]
      if (BUILDING_CHARS.has(ch)) continue
      const dist = Math.min(c, r, COLS - 1 - c, ROWS - 1 - r)
      if (dist < WALL) cells[idx(c, r)] = '#'
      else if (dist === WALL && ch !== '=' && ch !== '~') cells[idx(c, r)] = ':'
    }
  }
  for (let r = 0; r < ROWS; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      if (cells[idx(c, r)] !== '.') continue
      if (DIRS8.some(([dc, dr]) => inside(c + dc, r + dr) && cells[idx(c + dc, r + dr)] === '~')) {
        cells[idx(c, r)] = ':'
      }
    }
  }
  return { cells, pond, spawn }
}

function findSpecial(cells, pond) {
  const roads = cells.map((ch) => ch === '=')
  let namiki = null
  for (let c = 0; c < COLS; c += 1) {
    for (let r = 0; r < ROWS; r += 1) {
      if (!roads[idx(c, r)] || (r > 0 && roads[idx(c, r - 1)])) continue
      let end = r
      while (end + 1 < ROWS && roads[idx(c, end + 1)]) end += 1
      const len = end - r + 1
      if (!namiki || len > namiki.len) namiki = { len, col: c, row: r + Math.floor((len - 1) / 2) }
    }
  }
  let pcx = 0
  let pcy = 0
  for (const k of pond) {
    pcx += k % COLS
    pcy += Math.floor(k / COLS)
  }
  pcx /= pond.size || 1
  pcy /= pond.size || 1
  let kamoike = null
  for (const k of pond) {
    const c = k % COLS
    const r = Math.floor(k / COLS)
    for (const [dc, dr] of DIRS8) {
      const x = c + dc
      const y = r + dr
      if (!inside(x, y) || cells[idx(x, y)] !== ':' || x <= pcx) continue
      const d = (x - pcx) ** 2 + (y - pcy) ** 2
      if (!kamoike || d < kamoike.d) kamoike = { d, col: x, row: y }
    }
  }
  // 南門付近の道路をスポーンにする。
  let spawn = null
  const target = { c: 126, r: ROWS - 10 }
  for (let radius = 0; radius < 40 && !spawn; radius += 1) {
    for (let dr = -radius; dr <= radius && !spawn; dr += 1) {
      for (let dc = -radius; dc <= radius; dc += 1) {
        const c = target.c + dc
        const r = target.r + dr
        if (!inside(c, r) || cells[idx(c, r)] !== '=') continue
        const wide = DIRS8.every(([dc, dr]) => inside(c + dc, r + dr) && cells[idx(c + dc, r + dr)] === '=')
        if (wide) { spawn = { col: c, row: r }; break }
      }
    }
  }
  if (!spawn) throw new Error('no road near the south gate')
  return {
    namiki: namiki ? { col: namiki.col, row: namiki.row } : { col: 1, row: 1 },
    kamoike: kamoike ? { col: kamoike.col, row: kamoike.row } : { col: 1, row: 1 },
    spawn,
  }
}

const png = PNG.sync.read(readFileSync(SOURCE))
const { cells, pond } = buildGrid(png)
const special = findSpecial(cells, pond)
const lines = []
for (let r = 0; r < ROWS; r += 1) {
  let line = ''
  for (let c = 0; c < COLS; c += 1) line += cells[idx(c, r)]
  lines.push(`  '${line}',`)
}
const data = [
  '// Generated by scripts/build-campus-grid.mjs from artifacts/sfc-campus-source/full-campus.png. Do not edit by hand.',
  `export const CAMPUS_CELL = ${CELL}`,
  `export const CAMPUS_COLS = ${COLS}`,
  `export const CAMPUS_ROWS = ${ROWS}`,
  'export const CAMPUS_GRID: readonly string[] = [',
  lines.join('\n'),
  ']',
  `export const CAMPUS_NAMIKI_CELL = { col: ${special.namiki.col}, row: ${special.namiki.row} }`,
  `export const CAMPUS_KAMOIKE_CELL = { col: ${special.kamoike.col}, row: ${special.kamoike.row} }`,
  `export const CAMPUS_SPAWN_CELL = { col: ${special.spawn.col}, row: ${special.spawn.row} }`,
  '',
].join('\n')
writeFileSync(OUTPUT, data)
console.log(`generated ${COLS}x${ROWS} grid from ${png.width}x${png.height} source, spawn=${special.spawn.col},${special.spawn.row}`)
