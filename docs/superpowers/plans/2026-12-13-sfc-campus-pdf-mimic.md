# SFCキャンパスPDF完全模写 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 病院を撤去し多目的グラウンドを復活させ、全建物を3PDF模写に転記し直して再生成する

**Architecture:** 既存パイプライン（`campus-plan.mjs` 表＋`neighborhood.mjs` 陸地→`build-campus-grid.mjs` 検証→`sfcCampusGrid.ts` 再生成）を維持し、病院撤去・多目的復活・建物表置換を順次行う。各タスクで再生成＋検証する。

**Tech Stack:** TypeScript / Vite 5 / React 18 / Vitest 2 / Node ESM scripts

**Spec:** `docs/superpowers/specs/2026-12-13-sfc-campus-pdf-mimic-design.md`

## Global Constraints
- `COLS=300 ROWS=210 CELL=8`、外周1マス空白維持、許可文字のみ、建物26種・26ID固定（病院削除後）。
- `node scripts/build-campus-grid.mjs` の `validate()` 判定式を緩めない（bbox・セル数期待の新仕様追従更新のみ可。病院条件は削除する）。
- `paintBuildingsFromPolygons` の `=` 挙動に触らない。道路保存は幾何で行う。
- 道路1連結・寮110厳密・私道の完全撤去・テニス緩衝・全入口到達可能を壊さない。
- 新規陸地は `=` を描かない。`sfcguide2026.pdf` を参照しない。看護医療学部への道より南の新規作り込みなし。
- `git add` は対象ファイルのみ、`npm run build` 成功後に `main` push。TDD＋Subagent駆動。

## Review Focus
- 白紙上建物が `=` 除外で全滅しないこと。→ Task 3のテストで固定する（mu/psi/phi/gamma/lounge の0マス化チェック）。
- 病院・私道・広場の残存がないこと。→ Task 1のテストで固定する（文字・`=`・ホットスポット）。
- 多目的が双子2面＋ラベルで存在すること。→ Task 2のテストで固定する。
- 衝突時は道路・検証優先の記録があること。→ Task 3-5のレポート要件として固定する。
- 旧ラベル・旧否定ガードの残存がないこと。→ Task 5の最終grepで固定する。

---

## File Structure
- `scripts/campus-plan/campus-plan.mjs`: `BUILDING_POLYGONS`（T3-5で転記）、病院表の削除（T1）。
- `scripts/campus-plan/neighborhood.mjs`: 病院BOX・広場・私道の除去（T1）、多目的2面目（T2）、小物地形（T2）。
- `scripts/build-campus-grid.mjs`: 病院期待の削除（T1）、多目的期待の復活（T2）、bbox・セル数追従（T3-5）。
- `src/lib/sfcCampusGrid.ts`: 生成物。手編集禁止、再生成のみ。
- `src/lib/sfcCampusMap.ts`: 病院ホットスポットの除去（T1）。
- Tests: `campus-plan.test.mjs`、`neighborhood.test.mjs`、`sfcCampusGrid.test.ts`、`sfcCampusGridQuery.test.ts`、`sfcCampusLayout.test.ts`、`sfcCampusMap.test.ts`。

### Task 1: 病院撤去

**Files:**
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `src/lib/sfcCampusMap.ts`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`, `src/lib/sfcCampusMap.test.ts`

**Interfaces:**
- Consumes: 現行の病院BOX・広場・私道・ホットスポット
- Produces: 病院なしグリッド（26ID・病院条件なしvalidate）

- [ ] **Step 1: Write the failing tests**

```ts
it('has no hospital anywhere', () => {
  expect(CAMPUS_GRID.join('')).not.toContain('1');
  expect(Object.keys(CAMPUS_AREA_CELLS)).not.toContain('湘南慶育病院');
});
```

（私道 `=` の消滅、`=` 総数が私道セル数だけ減少すること、病院ホットスポットなしも追加する）

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusMap.test.ts`
Expected: FAIL（病院残存）

- [ ] **Step 3: Implement**

病院BOX・ポリゴン・広場・私道の描画を除去し跡地を草地 `.` ＋森縁 `#` に戻す。病院表・病院期待・病院validate条件・病院テスト・私道テスト・病院ホットスポットを除去する。`paintBuildingsFromPolygons`・`validate()` 本体に触らない。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功（26件・道路1・寮110・病院なし）
Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusMap.test.ts scripts/campus-plan/`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/neighborhood.mjs scripts/campus-plan/campus-plan.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusMap.ts src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusMap.test.ts scripts/campus-plan/neighborhood.test.mjs
git commit -m "fix: remove hospital site per PDF mimicry"
```

### Task 2: 多目的グラウンド復活＋小物再現

**Files:**
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: Task 1後のグリッド、現行大学グラウンド `:` 地
- Produces: 双子グラウンド＋小物地形のグリッド、多目的ラベル復活

- [ ] **Step 1: Write the failing tests**

```ts
it('has twin grounds with the multipurpose label', () => {
  expect(CAMPUS_AREA_CELLS['多目的グラウンド']).toBeDefined();
});
```

（2面の `:` 存在、旧否定ガード2件の撤去、小物ラベル存在も追加する）

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（多目的なし）

- [ ] **Step 3: Implement**

P1-P3配置で双子2面目の `:` を描き `CAMPUS_AREA_CELLS` に復活させる。否定ガード2件を肯定テストに置換する。小物（プール `~`・駐輪場・ロータリー `:`＋ラベル・像ラベル・バス停ラベル）を地形＋ラベルで再現する（倉庫は省略し記録する）。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功・道路1連結維持
Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/neighborhood.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts scripts/campus-plan/neighborhood.test.mjs
git commit -m "feat: restore multipurpose ground and small features"
```

### Task 3: 建物転記・大学中心10棟

**Files:**
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `scripts/campus-plan/campus-plan.test.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: Task 2後のグリッド、P3詳細平面・P1全体確認、既存makeMap投影
- Produces: 中心10棟の新表＋グリッド（ε/ι/ο/κ/μ/ラウンジ/ω/θ/α/λ）

- [ ] **Step 1: Write the failing tests**

```ts
it('keeps white-paper buildings painted', () => {
  for (const id of ['mu', 'psi', 'phi', 'gamma', 'lounge'])
    expect(buildingsFromGrid().find((b) => b.id === id)!.cells).toBeGreaterThan(0);
});
```

（各棟のP3形状プローブは転記時に追加する）

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement in `scripts/campus-plan/campus-plan.mjs`**

対象10棟の `BUILDING_POLYGONS` をP3形状・P1-P3相対位置に置換する。1マス廊下は2マス化。衝突時は道路・検証優先で逃がし記録する。本体関数に触らない。期待値を追従更新する。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功（26件・道路1）
Run: `npx vitest run scripts/campus-plan/campus-plan.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/campus-plan.test.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "fix: retranscribe central 10 buildings from PDFs"
```

### Task 4: 建物転記・北東＋西8棟

**Files:** Task 3と同じ5ファイル

**Interfaces:**
- Consumes: Task 3後のグリッド・表
- Produces: δ/τ/ψ/φ/γ/Σ/中高/弓道の新表＋グリッド

- [ ] **Step 1: Write the failing tests**

apart許容（BH・CS・ε3分裂）の維持 assertion＋各棟プローブを転記時に追加する。

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement**

Task 3と同手順で8棟を置換する。中高は南縁-道路緩衝を保つ。期待値を追従更新する。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功
Run: `npx vitest run scripts/campus-plan/campus-plan.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/campus-plan.test.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "fix: retranscribe northeast and west 8 buildings"
```

### Task 5: 建物転記・南東8棟＋最終検証

**Files:** Task 3と同じ5ファイル ＋ `src/lib/sfcCampusArt.test.ts`（屋根不変の確認のみ）

**Interfaces:**
- Consumes: Task 4後のグリッド・表
- Produces: 全26棟転記完了＋最終検証済みグリッド

- [ ] **Step 1: Write the failing tests**

残り8棟（ζ/ν/セミナー/β/H/看護/警備/寮pin）のプローブを追加する。P3に無い棟は現行維持とし記録する。

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement**

同手順で置換・期待値追従更新する。屋根式・クランプに触らない。

- [ ] **Step 4: Run full verification**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功ログ（26件・道路1・寮110・病院なし）
Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts src/lib/sfcCampusArt.test.ts src/lib/sfcCampusMap.test.ts scripts/campus-plan/`
Expected: PASS
Run: `npm run build`
Expected: 成功
残存grep（病院・学部島・多目的否定ガード）がゼロであることを確認する。

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/campus-plan.test.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusArt.test.ts
git commit -m "fix: retranscribe southeast 8 buildings, verify full map"
```
