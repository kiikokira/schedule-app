// GSI GMLの検査レポート生成（読み取り専用・原本不変更）。
// 使い方: node scripts/gsi-tiled/inspect-gml.mjs --in <xxx.gml> --out <report.json>
// 外部依存なし。取得後のファイル名・作成日・srsName・地物数を記録する。
// GML未取得の状態では実行しない（本スクリプトは取得後の検証用）。
import { readFileSync, writeFileSync } from 'node:fs'

function arg(name) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function collectSrsNames(text) {
  const out = new Map()
  for (const m of text.matchAll(/srsName="([^"]+)"/g)) {
    out.set(m[1], (out.get(m[1]) ?? 0) + 1)
  }
  return [...out.entries()].map(([name, count]) => ({ name, count }))
}

function countTag(text, tag) {
  const re = new RegExp(`<${tag}[\\s>]`, 'g')
  let n = 0
  while (re.exec(text)) n += 1
  return n
}

function bboxFromPosLists(text, maxLists = 20000) {
  // posListは「緯度 経度」または「X Y(m)」の並び。範囲だけを概算する。
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let lists = 0
  for (const m of text.matchAll(/<gml:posList>([^<]+)<\/gml:posList>/g)) {
    lists += 1
    if (lists > maxLists) break
    const nums = m[1].trim().split(/\s+/).map(Number).filter(Number.isFinite)
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const a = nums[i]
      const b = nums[i + 1]
      if (a < minX) minX = a
      if (a > maxX) maxX = a
      if (b < minY) minY = b
      if (b > maxY) maxY = b
    }
  }
  if (!Number.isFinite(minX)) return null
  return { minA: minX, minB: minY, maxA: maxX, maxB: maxY, lists }
}

function main() {
  const input = arg('--in')
  const output = arg('--out') ?? 'gml-report.json'
  if (!input) throw new Error('usage: inspect-gml.mjs --in <xxx.gml> [--out <report.json>]')
  const text = readFileSync(input, 'utf8')
  const report = {
    file: input,
    bytes: Buffer.byteLength(text),
    srsNames: collectSrsNames(text),
    // JPGIS/GMLでは地物が名前空間付きタグで現れる。完全な型判定は仕様書と実ファイルで行う。
    // ここでは代表タグの出現回数を記録する（0でも異常ではない）。
    tagHints: {
      Curve: countTag(text, 'gml:Curve'),
      Surface: countTag(text, 'gml:Surface'),
      posList: countTag(text, 'gml:posList'),
    },
    keywordHints: {
      // 日本語名称が属性値として含まれる場合の目安（JPGISではコード値が主体のため参考値）
      道路縁: text.split('道路縁').length - 1,
      水涯線: text.split('水涯線').length - 1,
      建築物の外周線: text.split('建築物の外周線').length - 1,
    },
    bboxGuess: bboxFromPosLists(text),
    note: '座標値の解釈（緯度経度か平面直角か）はsrsNameと仕様書で確定すること。水平のdatum変換は行わない。',
  }
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n')
  console.log(`report: ${output}`)
}

main()
