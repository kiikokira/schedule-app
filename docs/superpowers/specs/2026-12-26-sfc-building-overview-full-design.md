# SFC 2.5Dマップ 建物説明の全文表示 設計

## 背景・問題

SFC 2.5Dマップの建物情報パネルで、概要が「…」で途中省略され全文が読めない（例: Φ館の「…に由来する名称で、…」）。

## 根本原因

`src/lib/sfcFinal25DData.ts` の `conciseOverview` が `truncateConcise(text, 72)` を通して概要を72文字以内へ切り詰めている。
同じ `truncateConcise` は `conciseGroupName`（30文字）と `conciseEquipment`（48文字）でも使われており、設備も24棟で「…」省略が発生している（マスターJSONの原文に `…` は含まれない）。

## 要件

- 全80棟の建物情報パネルで、概要・所属・設備を元データの最後まで表示する（人工的な「…」省略をしない）。
- 概要の先頭 `公式キャンパスマップNo.Nの` 除去と空白正規化は維持する。
- 所属の既存ルール（displayName と同一・包含なら非表示）は維持する。
- 設備は個別設備があればそれのみ、なければ施設群設備を ` / ` 区切りで全件表示する（既存の選択ルールは維持、切り詰めのみ廃止）。
- フィールドのラベル・順序・禁止語フィルタ・写真/リンク非表示などの既存仕様は変更しない。
- マスターJSON（`src/lib/sfcBuildingMaster.json`）・地図JSON・描画コードは変更しない。

## 変更対象

- `src/lib/sfcFinal25DData.ts`: 文字数上限定数と `truncateConcise` を廃止し、正規化のみで返す。
- `src/lib/sfcFinal25DData.test.ts` / `src/components/SfcFinal25DRpg.test.tsx`: 切り詰め前提の期待値を全文期待へ更新し、長文（概要>72文字・設備>48文字）が省略されず表示される回帰テストを追加。

## 検証

- 関連テスト（sfcFinal25DData / SfcFinal25DRpg / sfcBuildingMaster）と `npm run build`。
- 実画面（ヘッドレスChrome、モバイル390×844）でΦ館等のパネルに「…」がなく全文が表示され、パネルがスクロール可能なことを確認。
- mainへプッシュし GitHub Actions デプロイ成功を確認。
