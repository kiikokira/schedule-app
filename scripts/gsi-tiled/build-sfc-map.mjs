// GSIベクトルタイル(experimental_bvmap) → SFCゲーム用Tiled JSON 変換。
// 原本PBF不変更・既存マップ上書きなし。出力は artifacts/gsi-sfc/ 配下の別ファイル。
// 使い方: node scripts/gsi-tiled/build-sfc-map.mjs
// 前提: artifacts/gsi-sfc/raw/*.pbf 取得済み、qgis_process同梱のogr2ogrが使えること。
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GID, diffAgainstLegacy, rasterize, toTiledJson } from './geojson-to-tiled.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const GSI_DIR = join(ROOT, 'artifacts', 'gsi-sfc')
const PUBLIC_MAPS_DIR = join(ROOT, 'public', 'maps')
const RAW_DIR = join(GSI_DIR, 'raw')
const WORK_DIR = join(GSI_DIR, 'work')
const OGR2OGR = 'C:\\Program Files\\QGIS 3.44.16\\bin\\ogr2ogr.exe'
const OGRINFO = 'C:\\Program Files\\QGIS 3.44.16\\bin\\ogrinfo.exe'

// ゲーム枠：300×210セル×8m ＝ 2400×1680m（既存グリッドと同一寸法・同一縮尺）
const CELL = 8
const COLS = 300
const ROWS = 210
// SFC中心付近（鴨池付近 35.3883,139.4279 を含む枠の南西角・北東角の目安）
const FRAME_LONLAT = [139.4145, 35.3805, 139.4425, 35.3965]

function ogr(args, input) {
  return execFileSync(OGR2OGR, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function lonToX3857(lon) {
  return (lon * 20037508.34) / 180
}
function latToY3857(lat) {
  const rad = (lat * Math.PI) / 180
  return (Math.log(Math.tan(Math.PI / 4 + rad / 2)) / Math.PI) * 20037508.34
}

function readJson(p) {
  return JSON.parse(readFileSync(p, 'utf8'))
}

function main() {
  mkdirSync(WORK_DIR, { recursive: true })
  const manifest = JSON.parse(readFileSync(join(GSI_DIR, 'manifest.json'), 'utf8'))
  const tiles = manifest.tiles.map((t) => join(RAW_DIR, `${t.z}_${t.x}_${t.y}.pbf`))
  if (tiles.length === 0) throw new Error('no raw tiles. run fetch-sfc-tiles.mjs first')
  for (const t of tiles) {
    if (!existsSync(t)) throw new Error(`missing raw tile: ${t}`)
  }

  // 1) レイヤ別に結合（3857のまま）。常に作り直す（冪等）。
  // タイル毎に存在するレイヤが異なるため、ogrinfoで検出してから抽出する。
  const layers = ['building', 'road', 'waterarea', 'river', 'label']
  const merged = {}
  for (const layer of layers) merged[layer] = join(WORK_DIR, `merged_${layer}_3857.geojson`)
  const created = new Set()
  for (const t of tiles) {
    const info = execFileSync(OGRINFO, ['-so', t], { encoding: 'utf8' })
    const present = new Set([...info.matchAll(/^(\d+): (\w+) /gm)].map((m) => m[2]))
    for (const layer of layers) {
      if (!present.has(layer)) continue
      const args = [...(created.has(layer) ? ['-update', '-append'] : []), '-f', 'GeoJSON', merged[layer], t, layer, '-nln', layer]
      ogr(args)
      created.add(layer)
    }
  }

  // 2) 6677へ再投影（datum変換はGDAL定義どおり1回のみ。JGD11/24間の水平変換は行わない）
  const proj = {}
  const missingLayers = []
  for (const layer of layers) {
    if (!existsSync(merged[layer])) {
      missingLayers.push(layer)
      continue
    }
    const out = join(WORK_DIR, `merged_${layer}_6677.geojson`)
    ogr(['-f', 'GeoJSON', out, merged[layer], '-t_srs', 'EPSG:6677'])
    proj[layer] = out
  }

  // 3) kind付与＋ジオメトリ国勢調査（合成ではなく実データの集計）
  const features = []
  const census = {}
  const pushKind = (layer, kind) => {
    if (!proj[layer]) return
    const fc = readJson(proj[layer])
    for (const f of fc.features) {
      const gt = f.geometry?.type ?? '(none)'
      census[`${layer}/${gt}`] = (census[`${layer}/${gt}`] ?? 0) + 1
      if (kind === 'label') {
        features.push({ type: 'Feature', properties: { kind, text: String(f.properties?.knj ?? '') }, geometry: f.geometry })
      } else {
        features.push({ type: 'Feature', properties: { kind, name: `${layer}` }, geometry: f.geometry })
      }
    }
  }
  pushKind('building', 'building')
  pushKind('waterarea', 'water')
  pushKind('river', 'water')
  pushKind('road', 'road')
  pushKind('label', 'label')

  // 4) ゲーム枠の決定：SFC中心（鴨池付近 35.3883,139.4279）を6677に変換し、
  // 2400×1680m（300×210セル×8m）の枠中心に据える。データ範囲依存にしない。
  const centerSrc = join(WORK_DIR, 'campus_center_4326.geojson')
  writeFileSync(
    centerSrc,
    JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [139.4279, 35.3883] } }] }),
  )
  const centerDst = join(WORK_DIR, 'campus_center_6677.geojson')
  ogr(['-f', 'GeoJSON', centerDst, centerSrc, '-t_srs', 'EPSG:6677'])
  const [ccx, ccy] = readJson(centerDst).features[0].geometry.coordinates
  const origin = { x: Math.floor((ccx - (COLS * CELL) / 2) / CELL) * CELL, y: Math.floor((ccy - (ROWS * CELL) / 2) / CELL) * CELL }
  const frame = { minX: origin.x, minY: origin.y, maxX: origin.x + COLS * CELL, maxY: origin.y + ROWS * CELL }
  const campusCenter6677 = { x: ccx, y: ccy }
  const eachCoord = (g, fn) => {
    if (!g) return
    if (g.type === 'Point') fn(g.coordinates)
    else if (g.type === 'LineString' || g.type === 'MultiPoint') g.coordinates.forEach(fn)
    else if (g.type === 'Polygon' || g.type === 'MultiLineString') g.coordinates.forEach((r) => r.forEach(fn))
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((p) => p.forEach((r) => r.forEach(fn)))
    else if (g.type === 'GeometryCollection') (g.geometries ?? []).forEach((part) => eachCoord(part, fn))
  }
  const outOfFrame = { building: 0, water: 0, road: 0 }
  for (const f of features) {
    const kind = f.properties?.kind
    if (kind !== 'building' && kind !== 'water' && kind !== 'road') continue
    let inside = false
    eachCoord(f.geometry, ([x, y]) => {
      if (x >= frame.minX && x <= frame.maxX && y >= frame.minY && y <= frame.maxY) inside = true
    })
    if (!inside) outOfFrame[kind] = (outOfFrame[kind] ?? 0) + 1
  }

  // 5) ラスタライズ＋Tiled JSON化
  const stats = { skipped: [] }
  const grid = rasterize(features, { cell: CELL, cols: COLS, rows: ROWS, origin, roadHalfWidth: 3, waterHalfWidth: 3, stats })
  // スポーン：枠南端中央に最も近い道路セル（南門想定・ゲーム設計の暫定値）
  const bottomCenter = { c: Math.floor(COLS / 2), r: ROWS - 1 }
  let spawnCell = null
  let spawnDist = Infinity
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (grid[r * COLS + c] !== GID.road) continue
      const d = Math.hypot(c - bottomCenter.c, (r - bottomCenter.r) * 2)
      if (d < spawnDist) {
        spawnDist = d
        spawnCell = { c, r }
      }
    }
  }
  const spawnFeatures =
    spawnCell === null
      ? []
      : [
          {
            type: 'Feature',
            properties: { kind: 'spawn', name: 'spawn' },
            geometry: { type: 'Point', coordinates: [origin.x + (spawnCell.c + 0.5) * CELL, origin.y + (ROWS - 1 - spawnCell.r + 0.5) * CELL] },
          },
        ]
  const tileFeatures = [
    ...features.filter((f) => ['building', 'water'].includes(f.properties?.kind)),
    ...features.filter((f) => ['spawn', 'quest', 'label'].includes(f.properties?.kind)),
    ...spawnFeatures,
  ]
  const tiled = toTiledJson(grid, { cell: CELL, cols: COLS, rows: ROWS, origin, features: tileFeatures, stats })
  // collisionはグリッド行ランから生成（tilelayerと完全一致・既存blockerRectsと同方式）。
  // 地物bbox方式は使わない（L字欠けの過剰ブロックと隣接タイル重複を避けるため）。
  const runs = []
  for (let r = 0; r < ROWS; r++) {
    let c = 0
    while (c < COLS) {
      const v = grid[r * COLS + c]
      if (v === GID.building || v === GID.water) {
        let c1 = c
        while (c1 + 1 < COLS) {
          const nv = grid[r * COLS + c1 + 1]
          if (nv !== GID.building && nv !== GID.water) break
          c1 += 1
        }
        runs.push({ x: c * CELL, y: r * CELL, width: (c1 - c + 1) * CELL, height: CELL })
        c = c1 + 1
      } else {
        c += 1
      }
    }
  }
  const collisionLayer = tiled.layers.find((l) => l.name === 'collision')
  collisionLayer.objects = runs.map((r, i) => ({ id: i + 1, name: `block-${i}`, ...r, rotation: 0, visible: true }))
  tiled.nextobjectid = runs.length + tiled.layers.find((l) => l.name === 'spawn_quest').objects.length + tiled.layers.find((l) => l.name === 'labels').objects.length + 1
  mkdirSync(PUBLIC_MAPS_DIR, { recursive: true })
  const tiledPath = join(PUBLIC_MAPS_DIR, 'sfc_gsi_tiled.json')
  writeFileSync(tiledPath, JSON.stringify(tiled))

  // 6) 既存グリッドとの構造比較（同一300×210・同一縮尺の前提）
  const gridTs = readFileSync(join(ROOT, 'src', 'lib', 'sfcCampusGrid.ts'), 'utf8')
  const legacyRows = [...gridTs.matchAll(/^  '([^']*)',$/gm)].map((m) => m[1]).filter((r) => r.length === COLS)
  if (legacyRows.length !== ROWS) throw new Error(`legacy grid parse failed: ${legacyRows.length} rows`)
  const diff = diffAgainstLegacy(grid, legacyRows)

  // 道路の連結成分（8近傍）を数える
  const roadIdx = []
  for (let i = 0; i < grid.length; i++) if (grid[i] === GID.road) roadIdx.push(i)
  const roadSet = new Set(roadIdx)
  let roadComponents = 0
  const seen = new Set()
  for (const s of roadIdx) {
    if (seen.has(s)) continue
    roadComponents += 1
    const stack = [s]
    seen.add(s)
    while (stack.length) {
      const cur = stack.pop()
      const cc = cur % COLS
      const rr = (cur - cc) / COLS
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue
          const nc = cc + dc
          const nr = rr + dr
          if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue
          const nx = nr * COLS + nc
          if (roadSet.has(nx) && !seen.has(nx)) {
            seen.add(nx)
            stack.push(nx)
          }
        }
      }
    }
  }

  const kindCount = {}
  for (const f of features) {
    const k = `${f.properties?.kind ?? '(none)'}/${f.geometry?.type ?? '(none)'}`
    kindCount[k] = (kindCount[k] ?? 0) + 1
  }
  const report = {
    generatedAt: new Date().toISOString(),
    source: {
      endpoint: 'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap',
      zoom: 16,
      tileCount: tiles.length,
      fetchBboxLonLat: FRAME_LONLAT,
      note: '国土地理院ベクトルタイル提供実験。基本測量成果ではない。コンテンツ利用規約に従い出典明示して利用。',
    },
    crs: {
      source: 'EPSG:3857（実ファイルのLayer SRSで確認。軸順 east,north）',
      target: 'EPSG:6677（平面直角IX系。実ファイル確認後に確定する候補として採用）',
      transforms: '3857→6677をGDAL定義どおり1回のみ。JGD11/24間の水平変換なし。',
      axisOrder: 'GeoJSONは[easting, northing]（RFC 7946）。ogrinfoのAXIS ORDER[1,2]で確認。',
    },
    frame: { cell: CELL, cols: COLS, rows: ROWS, origin, ...frame },
    campusCenterLonLat: [139.4279, 35.3883],
    campusCenter6677,
    missingLayers,
    census,
    kindCount,
    skipped: stats.skipped.length,
    skippedSample: stats.skipped.slice(0, 20),
    outOfFrame,
    spawnCell,
    diff,
    roadComponents,
    checks: {
      hasBuildings: diff.tiledBuilding > 0,
      hasWater: diff.tiledWater > 0,
      hasRoads: diff.tiledRoad > 0,
      roadConnected: roadComponents === 1,
      spawnOnRoad: spawnCell !== null,
    },
  }
  const reportPath = join(GSI_DIR, 'diff-report.json')
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n')

  manifest.processing = {
    builtAt: report.generatedAt,
    steps: ['merge per-layer GeoJSON (3857)', 'reproject to EPSG:6677', 'assign kind', 'rasterize 8m north-up', 'toTiledJson', 'diffAgainstLegacy', 'publish to public/maps'],
    outputs: ['public/maps/sfc_gsi_tiled.json', 'diff-report.json'],
  }
  writeFileSync(join(GSI_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  console.log(JSON.stringify({ tiled: tiledPath, report: reportPath, diff, roadComponents, skipped: stats.skipped.length }, null, 2))
}

await main()
