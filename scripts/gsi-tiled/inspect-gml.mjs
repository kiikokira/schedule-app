// GSI GMLの検査レポート生成（読み取り専用・原本不変更）。
// 使い方: node scripts/gsi-tiled/inspect-gml.mjs --in <xxx.gml> --out <report.json>
// 外部依存なし。取得後のファイル名・作成日・srsName・地物数を記録する。
// GML未取得の状態では実行しない（本スクリプトは取得後の検証用）。
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function arg(name) {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

export function collectSrsNames(text) {
  const out = new Map()
  // GMLの属性値は通常ダブルクォートだが、単一クォートのファイルに備えて両対応する。
  for (const m of text.matchAll(/srsName=(?:"([^"]+)"|'([^']+)')/g)) {
    const name = m[1] ?? m[2]
    out.set(name, (out.get(name) ?? 0) + 1)
  }
  return [...out.entries()].map(([name, count]) => ({ name, count }))
}

export function countTag(text, tag) {
  // `<gml:Curve>` だけでなく自己終了 `<gml:Curve/>` も数える。
  const re = new RegExp(`<${tag}(?=[\\s>/])`, 'g')
  let n = 0
  while (re.exec(text)) n += 1
  return n
}

export function bboxFromPosLists(text, maxLists = 20000) {
  // posListは「緯度 経度」または「X Y(m)」の並び。範囲だけを概算する。
  // 軸順・単位の解釈は srsName と仕様書で確定すること（ここでは A/B の中立名で返す）。
  let minA = Infinity
  let minB = Infinity
  let maxA = -Infinity
  let maxB = -Infinity
  let lists = 0
  let oddTails = 0
  let emptyLists = 0
  for (const m of text.matchAll(/<gml:posList>([^<]*)<\/gml:posList>/g)) {
    lists += 1
    if (lists > maxLists) break
    const nums = m[1].trim().split(/\s+/).filter((s) => s.length > 0).map(Number).filter(Number.isFinite)
    if (nums.length === 0) {
      emptyLists += 1
      continue
    }
    if (nums.length % 2 === 1) oddTails += 1
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const a = nums[i]
      const b = nums[i + 1]
      if (a < minA) minA = a
      if (a > maxA) maxA = a
      if (b < minB) minB = b
      if (b > maxB) maxB = b
    }
  }
  if (!Number.isFinite(minA)) return null
  return { minA, minB, maxA, maxB, lists, oddTails, emptyLists }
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

const isMain = process.argv[1] === fileURLToPath(import.meta.url)
if (isMain) main()
