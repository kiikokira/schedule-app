# SFCキャンパス残件フォローアップ Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 最終レビューで残った小粒5件（東白残り・NURSING_BOX重複・屋根テスト・T1単体テスト・テスト整理）を片付ける

**Architecture:** いずれも小修正。東帯は陸地ポリゴン拡張＋再生成、NURSING_BOXは定数一元化、残り3件はテストのみ同一形状なので1バッチ化する。

**Tech Stack:** TypeScript / Vitest 2 / Node ESM scripts (same repo)

**Spec:** `docs/superpowers/specs/2026-12-13-sfc-campus-4fix-design.md`（T4東帯 cols235-299、T5屋根式）＋ 最終レビュー Minor 6件

## Global Constraints
- `COLS=300 ROWS=210 CELL=8`、外周1マス空白維持、許可文字のみ、建物27種維持。
- `node scripts/build-campus-grid.mjs` の `validate()` 判定式を緩めない（bbox・セル数期待の追従更新のみ可）。
- 道路1連結・病院1成分・寮110厳密・私道維持・テニス緩衝・全入口到達を壊さない。
- 新規陸地は `=` を描かない。`paintBuildingsFromPolygons` の `=` 挙動に触らない（T1裁定）。
- `git add` は対象ファイルのみ、`npm run build` 成功後に `main` push。TDD。

## Review Focus
- 東帯拡張後に道路1連結・寮110・病院1成分が保たれること。→ Task 1のテストで固定する。
- NURSING_BOX一元化後に看護bboxと保護域が一致すること。→ Task 2のテストで固定する。
- テスト整理で既存アサーションの意味が変わらないこと。→ Task 3の差分目視で固定する。

---

### Task 1: 東帯 cols286-298 の白残り解消

**Files:**
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/campus-plan/neighborhood.test.mjs`
- Modify: `src/lib/sfcCampusGrid.test.ts`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)

**Interfaces:**
- Consumes: 現行 `EAST_FOREST_BELT`（cols235-285）＋ `NURSING_BOX` 保護域
- Produces: cols286-298まで埋まったグリッド（外周1マス除く）

- [ ] **Step 1: Write the failing test**

```js
// neighborhood.test.mjs に追加（既存の fills inner white に追記）
expect(rows[30][290]).not.toBe(' ');
```

```ts
// sfcCampusGrid.test.ts の inner voids に [290, 30] を追加
const probes: Array<[number, number]> = [[160, 110], [240, 30], [100, 180], [260, 150], [290, 30]];
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（cols286-298 が `' '`）

- [ ] **Step 3: Implement in `scripts/campus-plan/neighborhood.mjs`**

`EAST_FOREST_BELT` を cols235-298（外周1マス手前まで）に拡張。`NURSING_BOX` 保護済みのため重なりは除外される。`node scripts/build-campus-grid.mjs` で再生成し validate 緑を確認。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/neighborhood.mjs scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "fix: extend east forest belt to cover cols286-298"
```

### Task 2: NURSING_BOX重複定数の一元化

**Files:**
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/campus-plan/neighborhood.test.mjs`（同期アサーション追加なら）
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated、グリッド変化なし想定)

**Interfaces:**
- Consumes: `neighborhood.mjs` の `NURSING_BOX`＋ `build-campus-grid.mjs` の nursing bbox期待
- Produces: 両者が単一真実源で一致する状態

- [ ] **Step 1: Write the failing test**

```js
// neighborhood.test.mjs に追加
it('keeps NURSING_BOX in sync with the grid nursing bbox', () => {
  // build-campus-grid.mjs の nursing 期待bboxと一致すること
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs`
Expected: FAIL（同期手段が存在しない＝テスト自体が書けない、または定数比較で不一致）

- [ ] **Step 3: Implement**

共有定数化（`campus-plan.mjs` に `NURSING_RECT` を置き両者import）または同期アサーションのいずれか、工数小さい方を1つ選ぶ。グリッド内容が変わらないことを `git diff src/lib/sfcCampusGrid.ts` 空で確認（変わったら要因を報告）。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/neighborhood.mjs scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.ts
git commit -m "refactor: single-source NURSING_BOX between grid and reserve"
```

### Task 3: テスト整理バッチ（屋根・T1・HB）

**Files:**
- Modify: `src/lib/sfcCampusArt.test.ts`
- Modify: `scripts/campus-plan/campus-plan.test.mjs`
- Modify: `src/lib/sfcCampusGrid.test.ts`
- Modify: `scripts/campus-plan/neighborhood.mjs`（HB_FILL戻り値captureの1行のみ、挙動不変）

**Interfaces:**
- Consumes: Task 1-2後のグリッド・テスト群
- Produces: 意味不変のまま整理されたテスト群（本番挙動の変更なし）

- [ ] **Step 1: Write the changes (test-only, TDD RED不要)**

以下4点を1バッチで適用する（いずれもアサーションの意味は変えない）:
1. `sfcCampusArt.test.ts:48` の等価式を `b.h < 18` 分岐対応の条件式にする（49-50行の真アサーションは維持）。
2. `campus-plan.test.mjs:256-263` のC-tongue単体テストの合成道路をライブ footprint 内（row 48-49）に移動、または名を south-tongue 回帰ピンと明記する。
3. `sfcCampusGrid.test.ts:151-156` の多目的/HBテストを `describe('junior-high road buffer')` から独立 `describe` へ移動。重複 `cellsIn`/`bboxOf` は既存 `buildingsFromGrid` 系ヘルパーに寄せられる場合のみ寄せる（無理なら移動のみ）。
4. `neighborhood.mjs:121` の `HB_FILL` paint戻り値を対称に capture（ログ用、挙動不変）。

- [ ] **Step 2: Run tests to verify they pass**

Run: `npx vitest run scripts/campus-plan/campus-plan.test.mjs scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusArt.test.ts`
Expected: PASS（件数は現行と同一＋todo 1）

- [ ] **Step 3: Commit**

```bash
git add src/lib/sfcCampusArt.test.ts scripts/campus-plan/campus-plan.test.mjs src/lib/sfcCampusGrid.test.ts scripts/campus-plan/neighborhood.mjs
git commit -m "test: condition roof pin, live-footprint road test, tidy grid describes"
```
