// GeoJSON(EPSG:6677, m) → Tiled JSON(8pxグリッド)変換＋既存グリッドとの差分集計。
// 原本不変更・既存マップ上書きなし。GSI由来GMLは直接読まず、
// qgis_process/GDALでGeoJSON化した後の入力を想定する。
// 使い方: node scripts/gsi-tiled/geojson-to-tiled.mjs --in <clip_6677.geojson> --out <sfc_tiled.json> --report <diff.json>
// テストは scripts/gsi-tiled/geojson-to-tiled.test.mjs を参照。
//
// 座標の約束（Tiled仕様との整合用）：
// - 入力GeoJSON座標は [easting, northing]（m、RFC 7946順）。GDAL/QGISのGeoJSON出力で要確認。
// - ラスタライズ後の row 0 は北端（TiledのY-down・既存グリッドと同一）。origin は南西の最小角。
// - 1セル = cell(m) = cell(px)。すなわち 1m = 1px。

export const CELL_DEFAULT = 8
export const COLS_DEFAULT = 300
export const ROWS_DEFAULT = 210

// GID割当（タイルセットなしの素朴なID。描画側はID→色に読み替える）
export const GID = { ground: 1, road: 2, water: 3, building: 4 }

function pointInRing(x, y, ring) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function pointInPolygon(x, y, polys) {
  // polys: [ [ [x,y],... ] , ... ]（外輪＋穴）。穴は除外する。
  if (polys.length === 0) return false
  if (!pointInRing(x, y, polys[0])) return false
  for (let k = 1; k < polys.length; k++) {
    if (pointInRing(x, y, polys[k])) return false
  }
  return true
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/**
 * features: GeoJSON Feature[]（座標はm、EPSG:6677想定）
 * feature.properties.kind: 'ground' | 'road' | 'water' | 'building' | 'spawn' | 'quest' | 'label'
 * origin: { x, y } = グリッド(0,0)に対応するm座標（最小角）
 */
export function rasterize(features, { cell = CELL_DEFAULT, cols = COLS_DEFAULT, rows = ROWS_DEFAULT, origin = { x: 0, y: 0 }, roadHalfWidth = 2, waterHalfWidth = 3, buildingLineHalfWidth = 2, stats = undefined } = {}) {
  const grid = new Int8Array(cols * rows).fill(GID.ground)
  const put = (c, r, gid) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return
    const i = r * cols + c
    if (orderOf(gid) >= orderOf(grid[i])) grid[i] = gid
  }
  // 優先度：建物 > 道路 > 水 > 地面。
  // 道路と水域の重なりは橋・土手として道路を優先し、歩行網の分断を防ぐ。
  const orderOf = (gid) => (gid === GID.building ? 3 : gid === GID.road ? 2 : gid === GID.water ? 1 : 0)
  const skipped = stats && Array.isArray(stats.skipped) ? stats.skipped : null
  const skip = (index, reason) => {
    if (skipped) skipped.push({ index, reason })
  }

  const cellCenter = (c, r) => ({ x: origin.x + (c + 0.5) * cell, y: origin.y + (rows - 1 - r + 0.5) * cell })
  // m範囲→列範囲（東向きはTiledと同方向）
  const colRange = (minX, maxX) => [
    Math.max(0, Math.floor((minX - origin.x) / cell)),
    Math.min(cols - 1, Math.floor((maxX - origin.x) / cell)),
  ]
  // m範囲→行範囲（北がrow 0。TiledのY-down・既存グリッドと同一）
  const rowRange = (minY, maxY) => [
    Math.max(0, rows - 1 - Math.floor((maxY - origin.y) / cell)),
    Math.min(rows - 1, rows - 1 - Math.floor((minY - origin.y) / cell)),
  ]

  for (let fi = 0; fi < features.length; fi += 1) {
    const f = features[fi]
    const kind = f?.properties?.kind
    const g = f?.geometry
    if (!g) {
      skip(fi, 'no-geometry')
      continue
    }
    if (kind === 'ground' || kind === undefined) continue // 既定fillのため処理不要
    paint(fi, kind, g)
  }

  // kind×geometry別の塗り分け。GeometryCollectionは構成要素ごとに再帰する。
  function paint(fi, kind, g) {
    if (g.type === 'GeometryCollection') {
      for (const part of g.geometries ?? []) paint(fi, kind, part)
      return
    }
    if (kind === 'building' && (g.type === 'Polygon' || g.type === 'MultiPolygon')) {
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
      for (const poly of polys) {
        // bboxで走査範囲を絞る
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const ring of poly) for (const [x, y] of ring) {
          if (x < minX) minX = x
          if (y < minY) minY = y
          if (x > maxX) maxX = x
          if (y > maxY) maxY = y
        }
        const [c0, c1] = colRange(minX, maxX)
        const [r0, r1] = rowRange(minY, maxY)
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            const p = cellCenter(c, r)
            if (pointInPolygon(p.x, p.y, poly)) put(c, r, GID.building)
          }
        }
      }
    } else if (kind === 'water' && (g.type === 'Polygon' || g.type === 'MultiPolygon' || g.type === 'LineString' || g.type === 'MultiLineString')) {
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : null
      if (lines) {
        for (const line of lines) {
          let minX = Infinity
          let minY = Infinity
          let maxX = -Infinity
          let maxY = -Infinity
          for (const [x, y] of line) {
            if (x < minX) minX = x
            if (y < minY) minY = y
            if (x > maxX) maxX = x
            if (y > maxY) maxY = y
          }
          const pad = waterHalfWidth + cell
          const [c0, c1] = colRange(minX - pad, maxX + pad)
          const [r0, r1] = rowRange(minY - pad, maxY + pad)
          for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
              const p = cellCenter(c, r)
              for (let i = 0; i + 1 < line.length; i++) {
                if (distToSegment(p.x, p.y, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]) <= waterHalfWidth) {
                  put(c, r, GID.water)
                  break
                }
              }
            }
          }
        }
      } else {
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
        for (const poly of polys) {
          let minX = Infinity
          let minY = Infinity
          let maxX = -Infinity
          let maxY = -Infinity
          for (const ring of poly) for (const [x, y] of ring) {
            if (x < minX) minX = x
            if (y < minY) minY = y
            if (x > maxX) maxX = x
            if (y > maxY) maxY = y
          }
          const [c0, c1] = colRange(minX, maxX)
          const [r0, r1] = rowRange(minY, maxY)
          for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
              const p = cellCenter(c, r)
              if (pointInPolygon(p.x, p.y, poly)) put(c, r, GID.water)
            }
          }
        }
      }
    } else if (kind === 'road' && (g.type === 'LineString' || g.type === 'MultiLineString' || g.type === 'Polygon' || g.type === 'MultiPolygon')) {
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : null
      if (lines) {
        for (const line of lines) {
          let minX = Infinity
          let minY = Infinity
          let maxX = -Infinity
          let maxY = -Infinity
          for (const [x, y] of line) {
            if (x < minX) minX = x
            if (y < minY) minY = y
            if (x > maxX) maxX = x
            if (y > maxY) maxY = y
          }
          const pad = roadHalfWidth + cell
          const [c0, c1] = colRange(minX - pad, maxX + pad)
          const [r0, r1] = rowRange(minY - pad, maxY + pad)
          for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
              const p = cellCenter(c, r)
              for (let i = 0; i + 1 < line.length; i++) {
                if (distToSegment(p.x, p.y, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]) <= roadHalfWidth) {
                  put(c, r, GID.road)
                  break
                }
              }
            }
          }
        }
      } else {
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
        for (const poly of polys) {
          let minX = Infinity
          let minY = Infinity
          let maxX = -Infinity
          let maxY = -Infinity
          for (const ring of poly) for (const [x, y] of ring) {
            if (x < minX) minX = x
            if (y < minY) minY = y
            if (x > maxX) maxX = x
            if (y > maxY) maxY = y
          }
          const [c0, c1] = colRange(minX, maxX)
          const [r0, r1] = rowRange(minY, maxY)
          for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
              const p = cellCenter(c, r)
              if (pointInPolygon(p.x, p.y, poly)) put(c, r, GID.road)
            }
          }
        }
      }
    } else if ((kind === 'spawn' || kind === 'quest' || kind === 'label') && g.type === 'Point') {
      return // ラスタには塗らず、objectgroup側で扱う
    } else if (kind === 'building' && (g.type === 'LineString' || g.type === 'MultiLineString')) {
      // 建物外周線（面を持たない線地物）。面と重なる分は無害に上書きされる。
      const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates
      for (const line of lines) {
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const [x, y] of line) {
          if (x < minX) minX = x
          if (y < minY) minY = y
          if (x > maxX) maxX = x
          if (y > maxY) maxY = y
        }
        const pad = buildingLineHalfWidth + cell
        const [c0, c1] = colRange(minX - pad, maxX + pad)
        const [r0, r1] = rowRange(minY - pad, maxY + pad)
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            const p = cellCenter(c, r)
            for (let i = 0; i + 1 < line.length; i++) {
              if (distToSegment(p.x, p.y, line[i][0], line[i][1], line[i + 1][0], line[i + 1][1]) <= buildingLineHalfWidth) {
                put(c, r, GID.building)
                break
              }
            }
          }
        }
      }
    } else {
      skip(fi, `unsupported-kind-geometry:${String(kind)}/${String(g.type)}`)
    }
  }
  return grid
}

export function toTiledJson(grid, { cell = CELL_DEFAULT, cols = COLS_DEFAULT, rows = ROWS_DEFAULT, features = [], origin = { x: 0, y: 0 }, stats = undefined } = {}) {
  const data = [...grid]
  const collision = []
  const spawnQuest = []
  const labels = []
  let id = 1
  const skipped = stats && Array.isArray(stats.skipped) ? stats.skipped : null
  // m → px。Xは東向きのまま、Yは北が上になるよう反転（TiledのY-downと一致）。
  // 1セル = cell(m) = cell(px) のため 1m = 1px。
  const toX = (mx) => mx - origin.x
  const toY = (my) => rows * cell - (my - origin.y)

  for (let fi = 0; fi < features.length; fi += 1) {
    const f = features[fi]
    const kind = f?.properties?.kind
    const g = f?.geometry
    if (!g) {
      if (skipped) skipped.push({ index: fi, reason: 'no-geometry' })
      continue
    }
    if ((kind === 'building' || kind === 'water') && (g.type === 'Polygon' || g.type === 'MultiPolygon')) {
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
      for (const poly of polys) {
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        for (const [x, y] of poly[0]) {
          if (x < minX) minX = x
          if (y < minY) minY = y
          if (x > maxX) maxX = x
          if (y > maxY) maxY = y
        }
        collision.push({
          id: id++,
          name: String(f.properties?.name ?? kind),
          x: toX(minX),
          y: toY(maxY),
          width: Math.max(cell, maxX - minX),
          height: Math.max(cell, maxY - minY),
          rotation: 0,
          visible: true,
        })
      }
    } else if ((kind === 'spawn' || kind === 'quest') && g.type === 'Point') {
      spawnQuest.push({
        id: id++,
        name: String(f.properties?.name ?? kind),
        point: true,
        x: toX(g.coordinates[0]),
        y: toY(g.coordinates[1]),
        width: 0,
        height: 0,
        rotation: 0,
        visible: true,
        properties: [
          { name: 'kind', type: 'string', value: kind },
          { name: 'title', type: 'string', value: String(f.properties?.title ?? f.properties?.name ?? kind) },
        ],
      })
    } else if (kind === 'label' && g.type === 'Point') {
      const lx = toX(g.coordinates[0])
      const ly = toY(g.coordinates[1])
      // 枠外ラベルは除外（描画・地名解決の対象外とし、数を記録する）
      if (lx < 0 || ly < 0 || lx > cols * cell || ly > rows * cell) {
        if (skipped) skipped.push({ index: fi, reason: 'out-of-frame-label' })
        continue
      }
      labels.push({
        id: id++,
        name: String(f.properties?.text ?? ''),
        point: true,
        x: lx,
        y: ly,
        width: 0,
        height: 0,
        rotation: 0,
        visible: true,
      })
    }
  }

  return {
    type: 'map',
    version: '1.10',
    tiledversion: '1.10.2',
    orientation: 'orthogonal',
    renderorder: 'right-down',
    width: cols,
    height: rows,
    tilewidth: cell,
    tileheight: cell,
    infinite: false,
    nextlayerid: 10,
    nextobjectid: id,
    layers: [
      { id: 1, name: 'ground', type: 'tilelayer', x: 0, y: 0, width: cols, height: rows, visible: true, opacity: 1, data },
      { id: 2, name: 'collision', type: 'objectgroup', draworder: 'index', x: 0, y: 0, visible: true, opacity: 1, objects: collision },
      { id: 3, name: 'spawn_quest', type: 'objectgroup', draworder: 'index', x: 0, y: 0, visible: true, opacity: 1, objects: spawnQuest },
      { id: 4, name: 'labels', type: 'objectgroup', draworder: 'index', x: 0, y: 0, visible: true, opacity: 1, objects: labels },
    ],
    properties: [{ name: 'cellMeters', type: 'int', value: cell }],
  }
}

/** 既存グリッド文字とTiled GIDの対応で差分を数える（検証用・原本不変更）。 */
export function diffAgainstLegacy(grid, legacyRows) {
  const gidOf = (ch) => (ch === '=' ? GID.road : ch === '~' ? GID.water : ch === '.' || ch === ':' || ch === ';' ? GID.ground : ch === ' ' || ch === '#' ? 0 : GID.building)
  const count = { road: 0, water: 0, building: 0, ground: 0, tiledRoad: 0, tiledWater: 0, tiledBuilding: 0, tiledGround: 0, mismatch: 0, total: 0 }
  for (let r = 0; r < ROWS_DEFAULT; r++) {
    const row = legacyRows[r] ?? ''
    for (let c = 0; c < COLS_DEFAULT; c++) {
      const legacy = gidOf(row[c] ?? ' ')
      const tiled = grid[r * COLS_DEFAULT + c]
      count.total += 1
      if (legacy === GID.road) count.road += 1
      if (legacy === GID.water) count.water += 1
      if (legacy === GID.building) count.building += 1
      if (legacy === GID.ground) count.ground += 1
      if (tiled === GID.road) count.tiledRoad += 1
      if (tiled === GID.water) count.tiledWater += 1
      if (tiled === GID.building) count.tiledBuilding += 1
      if (tiled === GID.ground) count.tiledGround += 1
      // 外周' '/森'#'は比較対象外（tiled側はground初期値のため）
      if (legacy === 0) continue
      if (legacy !== tiled) count.mismatch += 1
    }
  }
  return count
}
