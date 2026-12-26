# SFC 2.5Dマップ 建物説明の全文表示 実装計画

**Goal:** SFC 2.5Dマップの建物情報パネルで、概要・所属・設備を「…」で切り詰めず、全80棟で元データを最後まで表示する。

**Root cause:** `src/lib/sfcFinal25DData.ts` の `conciseOverview` / `conciseGroupName` / `conciseEquipment` が `truncateConcise(text, max)`（72 / 30 / 48文字）で切り詰めている。

**Spec:** `docs/superpowers/specs/2026-12-26-sfc-building-overview-full-design.md`

## Global Constraints

- `src/lib/sfcBuildingMaster.json`・地図JSON・描画コードは変更しない。
- 対象ファイルのみ `git add`。既存の未コミット・未追跡ファイルには触れない。
- フィールドのラベル・順序・禁止語（`出典`・`B###` 等）検査・写真/リンク仕様は不変。
- テストは切り詰め前提の期待値を全文期待へ更新する（禁止語検査等の既存検証は緩和しない）。

## Task 1: 概要・所属・設備の全文表示

**Files:**
- Modify: `src/lib/sfcFinal25DData.ts`
- Modify: `src/lib/sfcFinal25DData.test.ts`
- Modify: `src/components/SfcFinal25DRpg.test.tsx`

- [ ] **Step 1:** テストを先に更新し RED を確認（`expectedTruncate` 廃止、概要/所属/設備がマスター原文の正規化結果と完全一致、概要>72文字・設備>48文字の建物が省略されないこと、全80棟の各フィールド値が人工的な `…` で終わらないこと、B016・B071等の長文概要が全文表示されること）。
- [ ] **Step 2:** `sfcFinal25DData.ts` から文字数上限定数と `truncateConcise` を削除し、`conciseOverview` / `conciseGroupName` / `conciseEquipment` を正規化のみで返すよう変更。`formula` 先頭除去・所属の同一/包含非表示・設備の個別優先ルールは維持。
- [ ] **Step 3:** `npx vitest run src/lib/sfcFinal25DData.test.ts src/components/SfcFinal25DRpg.test.tsx src/lib/sfcBuildingMaster.test.ts` と `npm run build` を成功させる。
- [ ] **Step 4:** 対象3ファイルのみコミット（`fix(sfc-map): 建物情報パネルの概要・所属・設備を省略せず全文表示`）。

## Task 2: 全体回帰・実画面確認・ビルド・デプロイ

- 関連テスト全体・全テスト・`npm run build`。
- ヘッドレスChrome（モバイル390×844含む）で建物パネルの全文表示（Φ館/B016等）とスクロールを確認、画像はリポジトリ外へ保存。
- 最終全体レビュー、mainへプッシュ、GitHub Actions デプロイ成功確認。
