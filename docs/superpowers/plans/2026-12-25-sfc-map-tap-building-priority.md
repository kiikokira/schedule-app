# SFCマップ タップ判定を建物優先にする Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建物をタップしたとき、隣の建物の名前ラベルに当たって誤選択しないよう、屋根（建物形状）のピッキングをラベル判定より優先する。

**Architecture:** `sfcFinal25DView.ts` の `selectAt` の判定順を入れ替えるだけ。屋根に当たればその建物、屋根に当たらなければ従来どおりラベルで選択、どちらにも当たらなければ選択解除。

**Tech Stack:** TypeScript、Vitest/jsdom。

## Global Constraints
- `npm run build` 成功後にコミット。対象ファイルのみ。pushはコントローラが origin/main へ cherry-pick し Deploy 成功まで確認する。
- ラベルの配置・描画・選択ハイライト・一覧からの選択は変更しない。

## Review Focus
- ラベルが別の建物の屋根に重なっている場所をタップした場合、屋根側の建物が選ばれること（Task 1でテスト）。
- 空き地にあるラベル（屋根が下に無い位置）をタップした場合も、その建物が選ばれること（フォールバック維持、Task 1でテスト）。
- ラベルも屋根も無い場所では従来どおり選択解除になること（Task 1）。

---

### Task 1: selectAt の判定順を屋根優先に入れ替え

**Files:**
- Modify: `src/lib/sfcFinal25DView.ts`（`selectAt`、現行1122行付近）
- Test: `src/lib/sfcFinal25DView.test.ts`

**Interfaces:**
- Consumes: 既存の `picker.pickAtScreen(mapPt)` と `findPlacedLabelAt(lastPlacedLabels, p)`、`canvasToMap`。
- Produces: `selectAt` の順序 = 屋根ピッキング → ラベル → null。シグネチャ・コールバック（`onSelect`）は無変更。

- [ ] **Step 1: Write the failing tests**

Viewテストに次を追加する（既存のsetupController/pointer helperの流儀に従う）:
1. 建物Aのラベルボックスが建物Bの屋根に重なる位置をタップ → Bが選択される（現行コードではAになるため失敗する）。
2. 屋根の無い場所にあるラベルをタップ → その建物が選択される（フォールバック確認。現行でも通る回帰防止）。
3. 何も無い場所をタップ → `onSelect(null)`（従来どおり）。

- [ ] **Step 2: Run tests to verify failure**

`npx vitest run src/lib/sfcFinal25DView.test.ts` — テスト1が現行コードで失敗することを確認。

- [ ] **Step 3: Implement**

`selectAt` を次の順序に書き換える: mapPt を求めて `picker.pickAtScreen` → hit があれば即選択。無ければ `findPlacedLabelAt` → `label.buildingId` があれば選択。最後に `onSelect(null)`。コメントも新しい優先順位に合わせて更新する。

- [ ] **Step 4: Run tests**

対象スイート＋フルテスト＋ `npm run build` 成功を確認。

- [ ] **Step 5: Commit**

`git add src/lib/sfcFinal25DView.ts src/lib/sfcFinal25DView.test.ts`、メッセージ: `fix(sfc-map): タップ選択は建物形状をラベルより優先する`（auto-save の場合はそのコミットで可。無関係な dirty ファイルは含めない）。

## 完了条件
- 全テストとビルド成功。コントローラが cherry-pick push し Deploy 成功、配信サイトでタップ選択が屋根優先になることを確認する。
