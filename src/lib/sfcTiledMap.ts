// Tiled JSON（subset）→ ゲーム用マップ要素への変換。加算のみ、既存マップの置換はしない。
// 対応範囲: orthogonal / tilelayer(data配列) / objectgroup(point・rect・polygon)。
// 既存Scene型との互換: { mapW, mapH, blockers, hotspots, labels, spawn } を返す。
// 既定の表示はlegacy維持のため、本モジュールは ?sfcmap=tiled 時のみ使う。

export type TiledRect = { x: number; y: number; w: number; h: number }
export type TiledBlocker = { kind: 'rect'; x: number; y: number; w: number; h: number }
export type TiledHotspotKind = 'quest' | 'today' | 'info'
export type TiledHotspot = { id: string; x: number; y: number; r: number; title: string; kind: TiledHotspotKind }
export type TiledLabel = { text: string; x: number; y: number; kind: 'building' | 'area' }

export type TiledSceneData = {
  mapW: number
  mapH: number
  cell: number
  cols: number
  rows: number
  /** tilelayer(GID配列)。描画・検証用に保持する（parse時にサイズ検証済み）。 */
  tiles: readonly number[]
  blockers: TiledBlocker[]
  hotspots: TiledHotspot[]
  labels: TiledLabel[]
  spawn: { x: number; y: number } | null
}

type JsonValue = Record<string, unknown>

function isRecord(v: unknown): v is JsonValue {
  return typeof v === 'object' && v !== null
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback
}

function propKind(obj: JsonValue): string {
  const props = obj.properties
  if (!Array.isArray(props)) return ''
  for (const p of props) {
    if (isRecord(p) && str(p.name) === 'kind') return str(p.value)
  }
  return ''
}

function propTitle(obj: JsonValue, fallback: string): string {
  const props = obj.properties
  if (!Array.isArray(props)) return fallback
  for (const p of props) {
    if (isRecord(p) && (str(p.name) === 'title' || str(p.name) === 'text')) {
      const v = str(p.value)
      if (v) return v
    }
  }
  return fallback
}

function polygonBBox(points: Array<{ x: number; y: number }>): TiledRect | null {
  if (points.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) }
}

/** Tiled JSONの最小検証。legacy既定を壊さないため、不正は例外で止める。 */
export function parseTiledScene(json: unknown): TiledSceneData {
  if (!isRecord(json)) throw new Error('tiled: root must be an object')
  if (str(json.orientation) !== 'orthogonal') throw new Error('tiled: only orthogonal is supported')
  if (str(json.type) !== 'map') throw new Error('tiled: type must be map')
  const cols = num(json.width)
  const rows = num(json.height)
  const cell = num(json.tilewidth)
  const cellH = num(json.tileheight)
  if (!Number.isInteger(cols) || cols <= 0) throw new Error('tiled: invalid width')
  if (!Number.isInteger(rows) || rows <= 0) throw new Error('tiled: invalid height')
  if (cell <= 0 || cellH <= 0 || cell !== cellH) throw new Error('tiled: square tiles required')
  const layers = json.layers
  if (!Array.isArray(layers)) throw new Error('tiled: layers must be an array')

  const blockers: TiledBlocker[] = []
  const hotspots: TiledHotspot[] = []
  const labels: TiledLabel[] = []
  let spawn: { x: number; y: number } | null = null
  let tiles: readonly number[] = []

  for (const layer of layers) {
    if (!isRecord(layer)) continue
    if (str(layer.type) === 'tilelayer') {
      const data = layer.data
      // base64/compressed 形式（Tiledの既定エクスポート）は未対応。
      // パイプライン側は無圧縮配列で生成すること。エディタで開く場合はCSV形式で保存し直す。
      if (typeof data === 'string') {
        throw new Error(`tiled: tilelayer ${str(layer.name)} is base64/compressed; re-export with CSV (array) encoding`)
      }
      if (!Array.isArray(data)) throw new Error(`tiled: tilelayer ${str(layer.name)} data must be an array`)
      if (data.length !== cols * rows) throw new Error(`tiled: tilelayer ${str(layer.name)} size mismatch`)
      // 描画用のタイルデータは最初のtilelayerを採用する（現行パイプラインはground単層）。
      if (tiles.length === 0) tiles = data as number[]
      continue
    }
    if (str(layer.type) !== 'objectgroup') continue
    const objects = layer.objects
    if (!Array.isArray(objects)) continue
    const layerName = str(layer.name)
    for (const o of objects) {
      if (!isRecord(o)) continue
      const x = num(o.x)
      const y = num(o.y)
      const w = num(o.width)
      const h = num(o.height)
      const name = str(o.name, `${layerName}-${num(o.id)}`)
      if (layerName === 'collision') {
        if (Array.isArray(o.polygon)) {
          const pts = (o.polygon as unknown[])
            .filter(isRecord)
            .map((p) => ({ x: x + num(p.x), y: y + num(p.y) }))
          const box = polygonBBox(pts)
          if (box) blockers.push({ kind: 'rect', ...box })
          continue
        }
        if (w > 0 && h > 0) blockers.push({ kind: 'rect', x, y, w, h })
        continue
      }
      if (layerName === 'spawn_quest') {
        const kind = propKind(o)
        if (kind === 'spawn') {
          spawn ??= { x, y }
          continue
        }
        const title = propTitle(o, name)
        const hotspotKind: TiledHotspotKind = kind === 'quest' ? 'quest' : kind === 'today' ? 'today' : 'info'
        hotspots.push({ id: name, x, y, r: 40, title, kind: hotspotKind })
        continue
      }
      if (layerName === 'labels') {
        if (name) labels.push({ text: name, x, y, kind: 'building' })
      }
    }
  }

  return { mapW: cols * cell, mapH: rows * cell, cell, cols, rows, tiles, blockers, hotspots, labels, spawn }
}
