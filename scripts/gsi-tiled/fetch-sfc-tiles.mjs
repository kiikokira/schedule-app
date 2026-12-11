// SFC周辺のGSIベクトルタイル(experimental_bvmap, z16)を公式エンドポイントから取得する。
// 登録不要・無料の公開データ。原本PBFは artifacts/gsi-sfc/raw/ に保存し、変更しない。
// 取得元・取得日・URL・サイズを manifest.json に記録する。
// 使い方: node scripts/gsi-tiled/fetch-sfc-tiles.mjs [--bbox 139.41,35.38,139.45,35.40] [--z 16]
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const RAW_DIR = join(ROOT, 'artifacts', 'gsi-sfc', 'raw')
const MANIFEST = join(ROOT, 'artifacts', 'gsi-sfc', 'manifest.json')

const BASE_URL = 'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap'

function arg(name, fallback) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : fallback
}

function lonToX(lon, z) {
  return Math.floor(((lon + 180) / 360) * 2 ** z)
}

function latToY(lat, z) {
  const rad = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z)
}

async function download(url, dest) {
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`fetch failed ${res.status}: ${url}`)
  await pipeline(res.body, createWriteStream(dest))
}

async function main() {
  const [minLon, minLat, maxLon, maxLat] = arg('--bbox', '139.41,35.38,139.45,35.40').split(',').map(Number)
  const z = Number(arg('--z', '16'))
  const x0 = lonToX(minLon, z)
  const x1 = lonToX(maxLon, z)
  // WebメルカトルYは北が小さい。緯度max(北)→y小。
  const y0 = latToY(maxLat, z)
  const y1 = latToY(minLat, z)
  mkdirSync(RAW_DIR, { recursive: true })
  let manifest = { tiles: [] }
  try {
    manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'))
  } catch { /* 初回は新規作成 */ }
  const seen = new Map(manifest.tiles.map((t) => [`${t.z}/${t.x}/${t.y}`, t]))
  const fetchedAt = new Date().toISOString()
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const key = `${z}/${x}/${y}`
      const dest = join(RAW_DIR, `${z}_${x}_${y}.pbf`)
      if (!existsSync(dest)) {
        await download(`${BASE_URL}/${key}.pbf`, dest)
        console.log(`fetched ${key}`)
      }
      const { size } = await import('node:fs').then((fs) => fs.statSync(dest))
      seen.set(key, { z, x, y, url: `${BASE_URL}/${key}.pbf`, file: `raw/${z}_${x}_${y}.pbf`, bytes: size, fetchedAt })
    }
  }
  manifest.endpoint = BASE_URL
  manifest.zoom = z
  manifest.bbox = [minLon, minLat, maxLon, maxLat]
  manifest.tiles = [...seen.values()]
  manifest.note = '国土地理院ベクトルタイル提供実験（experimental_bvmap）。基本測量成果ではない。コンテンツ利用規約に従い出典明示して利用する。'
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n')
  console.log(`tiles: ${manifest.tiles.length}, manifest: ${MANIFEST}`)
}

await main()
