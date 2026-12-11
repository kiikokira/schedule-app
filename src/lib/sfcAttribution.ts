// 出典・承認番号の表示文言の準備（UI配線前の純粋関数）。
// GSI承認後の表示「承認番号＋出所の常時表示」に対応するための文言生成のみ。
// 既存ゲームの表示は変更しない。

export type AttributionInput = {
  /** 承認番号（例：R○情使 第○号）。未承認の段階では空のままにする。 */
  approvalNo?: string
  /** GSI由来を使う場合true。Keio由来のみの場合は別文言を使う。 */
  usesGsi?: boolean
  /** GSIベクトルタイル提供実験のデータを使う場合true（基本測量成果ではない） */
  usesGsiVectorTiles?: boolean
  /** Keio由来を使う場合true（許諾確認後のみtrueにする）。 */
  usesKeio?: boolean
}

export function gsiCreditLine(input: AttributionInput): string {
  if (!input.usesGsi) return ''
  return '基盤地図情報（国土地理院）を加工して作成'
}

/** ベクトルタイル提供実験データ用の出典文言。承認番号は不要（基本測量成果ではない）。 */
export function gsiVectorTileCreditLine(input: AttributionInput): string {
  if (!input.usesGsiVectorTiles) return ''
  return '国土地理院ベクトルタイル提供実験を加工して作成'
}

export function approvalLine(input: AttributionInput): string {
  if (!input.usesGsi || !input.approvalNo?.trim()) return ''
  return `測量法に基づく国土地理院長承認（使用） ${input.approvalNo.trim()}`
}

export function keioCreditLine(input: AttributionInput): string {
  if (!input.usesKeio) return ''
  // 許諾条件の文言は回答後に確定させる。ここでは暫定の出所のみ。
  return '湘南藤沢キャンパスマップ・バリアフリーマップ（慶應義塾）を参考に作成〔許諾条件確認中〕'
}

/** 地図表示中に常時表示すべき行の一覧（空行なし）。 */
export function attributionLines(input: AttributionInput): string[] {
  return [approvalLine(input), gsiCreditLine(input), gsiVectorTileCreditLine(input), keioCreditLine(input)].filter((s) => s.length > 0)
}
