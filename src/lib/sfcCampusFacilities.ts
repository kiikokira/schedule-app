// SFCキャンパス施設レイヤー + GSIラベル分割（Phase 12 Task 1）。
// 新規ファイルのみ。既存 sfcGsiScene / FullMap / RPG には触れない。
// 座標の出典は public/maps/sfc_gsi_tiled.json の labels レイヤー実測値のみ。
// 未確認施設は座標を作らず x/y = -1・confidence 'unknown' とする。

/** 施設位置の確度。unknown は地図上に表示もジャンプもしない。 */
export type Confidence = 'high' | 'medium' | 'low' | 'unknown'

/** キャンパス施設アンカー。layer は常に 'campus'（surroundings 側は別扱い）。 */
export type FacilityAnchor = {
  id: string
  name: string
  kind: string
  x: number
  y: number
  source: string
  basis: string
  confidence: Confidence
  layer: 'campus'
  gsiLabel?: string
}

/** 分割後のラベル1件。id は重複名でも一意になるよう採番する。 */
export type SplitLabel = { id: string; text: string; x: number; y: number }

/** Interactable 互換（scene.interactables へそのまま渡せる形）。 */
export type FacilityInteractable = {
  id: string
  x: number
  y: number
  r: number
  title: string
  kind: 'panel'
}

/**
 * カメラ可動範囲＝キャンパス集中域。
 * sfcGsiScene.GSI_CAMPUS_FOCUS_BOUNDS と同値（循環import回避のため値で再掲）。
 */
export const CAMPUS_FOCUS_BOUNDS: { minX: number; maxX: number; minY: number; maxY: number } = {
  minX: 800,
  maxX: 1600,
  minY: 432,
  maxY: 1232,
}

/**
 * キャンパス側GSIラベル許可リスト（tiled JSON labels レイヤーの knj 表記と完全一致）。
 * 実測で存在確認済み: labels 32件中の6件。surroundings = これ以外すべて。
 */
export const CAMPUS_LABEL_NAMES: readonly string[] = [
  '慶應義塾大学湘南藤沢キャンパス',
  '私立慶應義塾湘南藤沢中等部',
  '私立慶應義塾湘南藤沢高等部',
  '慶應大',
  '湘南慶育病院',
  '藤沢慶応前郵便局',
]

/** 施設インタラクタブルの半径（GSIラベル由来の既存値 r=30 に合わせる）。 */
export const FACILITY_INTERACTABLE_RADIUS = 30

/**
 * 施設アンカー16件。
 * - high 5件: GSIラベル実測点（整数に丸め）をそのまま使う。慶應大は
 *   キャンパスと同一点の略称ラベル（GSI由来の重複点、座標の創作ではない）。
 * - medium 1件: 藤沢慶応前郵便局（近隣だがキャンパス外・フォーカス域外）。
 * - unknown 10件: GSIラベルなし候補。x/y = -1 で座標を作らない。
 */
export const FACILITY_ANCHORS: readonly FacilityAnchor[] = [
  {
    id: 'sfc-campus',
    name: '慶應義塾大学湘南藤沢キャンパス',
    kind: 'university',
    x: 1149,
    y: 840,
    source: 'gsi-label',
    basis: 'tiled labels point "慶應義塾大学湘南藤沢キャンパス" (1149.24, 840.43) rounded',
    confidence: 'high',
    layer: 'campus',
    gsiLabel: '慶應義塾大学湘南藤沢キャンパス',
  },
  {
    id: 'sfc-junior-high',
    name: '私立慶應義塾湘南藤沢中等部',
    kind: 'school',
    x: 1016,
    y: 1102,
    source: 'gsi-label',
    basis: 'tiled labels point "私立慶應義塾湘南藤沢中等部" (1016.21, 1101.64) rounded',
    confidence: 'high',
    layer: 'campus',
    gsiLabel: '私立慶應義塾湘南藤沢中等部',
  },
  {
    id: 'sfc-senior-high',
    name: '私立慶應義塾湘南藤沢高等部',
    kind: 'school',
    x: 1016,
    y: 1113,
    source: 'gsi-label',
    basis: 'tiled labels point "私立慶應義塾湘南藤沢高等部" (1016.17, 1112.80) rounded',
    confidence: 'high',
    layer: 'campus',
    gsiLabel: '私立慶應義塾湘南藤沢高等部',
  },
  {
    id: 'sfc-keio-abbr',
    name: '慶應大',
    kind: 'university',
    x: 1149,
    y: 840,
    source: 'gsi-label',
    basis: 'tiled labels point "慶應大" (1149.24, 840.43) rounded; same point as campus (GSI abbreviation label)',
    confidence: 'high',
    layer: 'campus',
    gsiLabel: '慶應大',
  },
  {
    id: 'sfc-hospital',
    name: '湘南慶育病院',
    kind: 'hospital',
    x: 1506,
    y: 542,
    source: 'gsi-label',
    basis: 'tiled labels point "湘南慶育病院" (1506.09, 542.30) rounded; area anchor',
    confidence: 'high',
    layer: 'campus',
    gsiLabel: '湘南慶育病院',
  },
  {
    id: 'sfc-post-office',
    name: '藤沢慶応前郵便局',
    kind: 'post-office',
    x: 1612,
    y: 692,
    source: 'gsi-label',
    basis: 'tiled labels point "藤沢慶応前郵便局" (1612.33, 691.80) rounded; off-campus nearby (outside focus bounds)',
    confidence: 'medium',
    layer: 'campus',
    gsiLabel: '藤沢慶応前郵便局',
  },
  ...unknownAnchor('unknown-alpha-hall', 'Α館', 'hall'),
  ...unknownAnchor('unknown-mu-hall', 'Μ館', 'hall'),
  ...unknownAnchor('unknown-sigma-hall', 'Σ館', 'hall'),
  ...unknownAnchor('unknown-kamoike', '鴨池', 'pond'),
  ...unknownAnchor('unknown-univ-ground', '大学G', 'ground'),
  ...unknownAnchor('unknown-jhsh-ground', '中高G', 'ground'),
  ...unknownAnchor('unknown-nursing', '看護', 'school'),
  ...unknownAnchor('unknown-beta', 'β', 'hall'),
  ...unknownAnchor('unknown-h', 'H', 'hall'),
  ...unknownAnchor('unknown-dorm', '寮', 'dorm'),
]

function unknownAnchor(id: string, name: string, kind: string): [FacilityAnchor] {
  return [
    {
      id,
      name,
      kind,
      x: -1,
      y: -1,
      source: 'unverified',
      basis: 'no GSI label; position unconfirmed (x/y = -1 sentinel, never shown or jumped)',
      confidence: 'unknown',
      layer: 'campus',
    },
  ]
}

/** GSIラベル群をキャンパス/周辺に分割する。周辺 = 許可リスト外すべて。 */
export function splitLabels(labels: readonly { text: string; x: number; y: number }[]): {
  campus: SplitLabel[]
  surroundings: SplitLabel[]
} {
  const campus: SplitLabel[] = []
  const surroundings: SplitLabel[] = []
  const counts = new Map<string, number>()
  for (const l of labels) counts.set(l.text, (counts.get(l.text) ?? 0) + 1)
  const seen = new Map<string, number>()
  for (const l of labels) {
    const n = (seen.get(l.text) ?? 0) + 1
    seen.set(l.text, n)
    // 同名が複数ある場合（打戻x2・遠藤x2）は -1/-2 …で一意化。単独は text のまま。
    const id = (counts.get(l.text) ?? 0) > 1 ? `${l.text}-${n}` : l.text
    const entry: SplitLabel = { id, text: l.text, x: l.x, y: l.y }
    if (CAMPUS_LABEL_NAMES.includes(l.text)) campus.push(entry)
    else surroundings.push(entry)
  }
  return { campus, surroundings }
}

/** high 確度のアンカーのみ Interactable 化する（medium/unknown は出さない）。 */
export function toFacilityInteractables(anchors: readonly FacilityAnchor[]): FacilityInteractable[] {
  return anchors
    .filter((a) => a.confidence === 'high')
    .map((a) => ({
      id: a.id,
      x: a.x,
      y: a.y,
      r: FACILITY_INTERACTABLE_RADIUS,
      title: a.name,
      kind: 'panel' as const,
    }))
}
