// Tiled JSONからプレビューPNGを生成する（目視確認用・ゲーム外）。
// 使い方: node scripts/gsi-tiled/render-preview.mjs
// 出力: artifacts/gsi-sfc/preview-full.png（全体1px=1セル）、preview-center.png（中央4x）
// 色は既存CAMPUS_PALETTEに合わせ、ゲーム内drawGsiBaseと同系統にする。
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const IN = join(ROOT, 'artifacts', 'gsi-sfc', 'sfc_gsi_tiled.json')

const C = {
  ground: [0x3f, 0x8a, 0x46],
  groundDark: [0x2f, 0x6b, 0x3a],
  road: [0x8f, 0x89, 0x7e],
  roadLight: [0xb8, 0xb2, 0xa6],
  water: [0x2f, 0x86, 0xb5],
  building: [0x6f, 0x73, 0x77],
  buildingDark: [0x4a, 0x4d, 0x50],
}

function hash2(c, r) {
  let h = (c * 73856093) ^ (r * 19349663)
  h ^= h >> 13
  h = Math.imul(h, 0x5bd1e995)
  h ^= h >> 15
  return (h >>> 0) / 4294967296
}

function paint(png, data, W, H, scale, ox, oy, vw, vh) {
  for (let y = 0; y < vh; y++) {
    for (let x = 0; x < vw; x++) {
      const c = ox + Math.floor(x / scale)
      const r = oy + Math.floor(y / scale)
      let rgb = C.ground
      if (c >= 0 && r >= 0 && c < W && r < H) {
        const v = data[r * W + c]
        if (v === 2) rgb = (c + r) % 2 === 0 ? C.road : C.roadLight
        else if (v === 3) rgb = C.water
        else if (v === 4) rgb = hash2(c, r) < 0.5 ? C.building : C.buildingDark
        else if (hash2(c, r) < 0.18) rgb = C.groundDark
      }
      const i = (y * vw + x) * 4
      png.data[i] = rgb[0]
      png.data[i + 1] = rgb[1]
      png.data[i + 2] = rgb[2]
      png.data[i + 3] = 255
    }
  }
}

function main() {
  const t = JSON.parse(readFileSync(IN, 'utf8'))
  const data = t.layers[0].data
  const W = t.width
  const H = t.height
  // 全体
  const full = new PNG({ width: W, height: H })
  paint(full, data, W, H, 1, 0, 0, W, H)
  writeFileSync(join(ROOT, 'artifacts', 'gsi-sfc', 'preview-full.png'), PNG.sync.write(full))
  // 中央4x（キャンパス中心付近 120x105 セル）
  const scale = 4
  const vw = 120 * scale
  const vh = 105 * scale
  const center = new PNG({ width: vw, height: vh })
  paint(center, data, W, H, scale, 90, 52, vw, vh)
  writeFileSync(join(ROOT, 'artifacts', 'gsi-sfc', 'preview-center.png'), PNG.sync.write(center))
  console.log('previews written')
}

main()
