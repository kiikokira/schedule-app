# SFCキャンパス資料準拠作り直し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建物27棟を682a＋案内図JPG形状・52ee配置に転記し直し、赤丸パッチ削除と東側衛星模写を加えて再生成する

**Architecture:** 既存パイプライン（`campus-plan.mjs` 表＋`neighborhood.mjs` 陸地→`build-campus-grid.mjs` 検証→`sfcCampusGrid.ts` 再生成）を維持し、入力の建物表と陸地だけを置換する。建物は3群に分割して順次転記し、各群で再生成＋検証する。

**Tech Stack:** TypeScript / Vite 5 / React 18 / Vitest 2 / Node ESM scripts

**Spec:** `docs/superpowers/specs/2026-12-13-sfc-campus-source-remake-design.md`

## Global Constraints
- `COLS=300 ROWS=210 CELL=8`、外周1マス空白維持、許可文字のみ、建物27種・27ID固定。
- `node scripts/build-campus-grid.mjs` の `validate()` 判定式を緩めない（bbox・セル数期待の新仕様追従更新のみ可）。
- `paintBuildingsFromPolygons` の `=` 挙動に触らない（白紙ベースも `=` のため。T1裁定・記録済み）。道路保存は幾何で行う。
- 道路1連結・病院1成分・寮110厳密・私道 col231-233/row166-191 維持・テニス緩衝・全入口到達可能を壊さない。
- 新規陸地は `=` を描かない。`sfcguide2026.pdf` を参照しない。看護医療学部への道より南は変更しない。
- `git add` は対象ファイルのみ、`npm run build` 成功後に `main` push。TDD＋Subagent駆動。

## Review Focus
- 白紙上建物が `=` 除外で全滅しないこと（T1の教訓）。→ Task 3のテストで固定する（mu/psi/phi/gamma/lounge が0マス化していないこと）。
- 建物移動後に道路が分裂・入口到達不能にならないこと。→ Task 3-5の再生成検証で固定する。
- 看護道より南が無変更であること。→ Task 2のテストで固定する（南側プローブの無変更 assertion）。
- 旧ラベル（多目的・学部島）が再発しないこと。→ Task 5の最終grepで固定する。
- 許容外の建物接触（BH・CS・ε3分裂以外）が生じないこと。→ Task 3-5のapartテストで固定する。

---

## File Structure
- `scripts/campus-plan/campus-plan.mjs`: `BUILDING_POLYGONS`（T3-5で全27棟転記）、`ANCHORS`は不変。
- `scripts/campus-plan/neighborhood.mjs`: `SOUTH_FIELDS`（T1で1パッチ除去）、東側新規帯（T2）、既存fillは維持。
- `scripts/build-campus-grid.mjs`: `GOOGLE_BUILDING_EXPECTATIONS` のbbox・セル数追従更新のみ。
- `src/lib/sfcCampusGrid.ts`: 生成物。手編集禁止、再生成のみ。
- Tests: `campus-plan.test.mjs`、`neighborhood.test.mjs`、`sfcCampusGrid.test.ts`、`sfcCampusGridQuery.test.ts`、`sfcCampusLayout.test.ts`。

### Task 1: 赤丸パッチ削除

**Files:**
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/campus-plan/neighborhood.test.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: 現行 `SOUTH_FIELDS` 定義
- Produces: パッチ除去後のグリッド（後続Taskの前提）

- [ ] **Step 1: Write the failing test**

```ts
it('has no field patch where the red circle was', () => {
  for (let r = R0; r <= R1; r += 1) for (let c = C0; c <= C1; c += 1)
    expect(cellAt(c, r)).not.toBe(':');
});
```

（R0/R1/C0/C1は実施者が縮小レンダーで赤丸域を特定して記録する。テニス`:`地・ラベル域と重ならないこと）

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（`:` が残存）

- [ ] **Step 3: Implement in `scripts/campus-plan/neighborhood.mjs`**

`SOUTH_FIELDS` から該当パッチ定義を除去し跡地を `.` にする。他パッチ・テニス・Z/J/R・セミナー・道路に触らない。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功（27件・道路1・寮110）
Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/neighborhood.mjs scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "fix: remove red-circled field patch south of tennis"
```

### Task 2: 東側衛星模写（道より北のみ）

**Files:**
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/campus-plan/neighborhood.test.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: Task 1後のグリッド、既存 reserve（病院・寮・看護・私道）
- Produces: 衛星調東側のグリッド、白三角ゼロ

- [ ] **Step 1: Write the failing tests**

```ts
it('fills the eastern white triangle', () => {
  for (const [c, r] of WHITE_TRIANGLE_PROBES) expect(cellAt(c, r)).not.toBe(' ');
});
it('leaves everything south of the nursing road untouched', () => {
  for (const [c, r] of SOUTH_OF_ROAD_PROBES) expect(cellAt(c, r)).toBe(EXPECTED_CH[c + ',' + r]);
});
```

（WHITE_TRIANGLE_PROBESは画像2の白三角をbbox化。SOUTH_OF_ROAD_PROBESは道南側の現行文字を記録する。境界行番号も記録する）

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（白三角 `' '`）

- [ ] **Step 3: Implement in `scripts/campus-plan/neighborhood.mjs`**

`EAST_HIGHWAY`（見た目だけ・`#`縁＋`.`＋`:`、`=`不可）、`EAST_FIELDS`（`:`＋`.`畦、`'.'`のみ対象）を追加し `applyNeighborhood` で適用。病院・寮・看護・私道・北門道路はreserve除外。森は衛星位置に寄せる。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功・道路1連結維持
Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/neighborhood.mjs scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "feat: satellite-style east rebuild north of nursing road"
```

### Task 3: 建物転記・大学中心10棟

**Files:**
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `scripts/campus-plan/campus-plan.test.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: Task 2後のグリッド、682a詳細形状、52ee配置投影（既存makeMap）
- Produces: 中心10棟の新表＋グリッド（ε/ι/κ/μ/ο/λ/θ/α/ω/ラウンジ）

- [ ] **Step 1: Write the failing tests**

```ts
it('keeps white-paper buildings painted', () => {
  for (const id of ['mu', 'psi', 'phi', 'gamma', 'lounge'])
    expect(buildingsFromGrid().find((b) => b.id === id)!.cells).toBeGreaterThan(0);
});
```

（各棟の682a形状プローブは転記時に追加する。配置は52ee投影値を使う）

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（形状・配置が旧表のまま）

- [ ] **Step 3: Implement in `scripts/campus-plan/campus-plan.mjs`**

対象10棟の `BUILDING_POLYGONS` を682a形状＋52ee配置に置換する。1マス廊下は2マス化。`paintBuildingsFromPolygons` 本体に触らない。`GOOGLE_BUILDING_EXPECTATIONS` の10棟分を追従更新（式不変）。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功（27件・道路1）
Run: `npx vitest run scripts/campus-plan/campus-plan.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/campus-plan.test.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "fix: retranscribe central 10 buildings from barrier-free map"
```

### Task 4: 建物転記・北東＋西8棟

**Files:** Task 3と同じ5ファイル

**Interfaces:**
- Consumes: Task 3後のグリッド・表
- Produces: δ/τ/ψ/φ/γ/Σ/中高/弓道の新表＋グリッド

- [ ] **Step 1: Write the failing tests**

既存apart許容（BH・CS・ε3分裂）を壊さない assertion＋各棟プローブを転記時に追加する。

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement**

Task 3と同手順で8棟を置換する。中高は南縁-道路緩衝を保つ（T1幾何を維持）。期待値を追従更新。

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

### Task 5: 建物転記・南東9棟＋最終検証

**Files:** Task 3と同じ5ファイル ＋ `src/lib/sfcCampusArt.test.ts`（屋根不変の確認のみ）

**Interfaces:**
- Consumes: Task 4後のグリッド・表
- Produces: 全27棟転記完了＋最終検証済みグリッド

- [ ] **Step 1: Write the failing tests**

残り9棟（ζ/ν/セミナー/β/H/看護/警備＋病院・寮の無変更pin）のプローブを追加する。682aに無い棟（病院・寮・警備のいずれか該当時）は現行維持とし、その旨をコメントに記録する。

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement**

同手順で置換・期待値追従更新する。屋根式・クランプに触らない。

- [ ] **Step 4: Run full verification**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功ログ（27件・道路1・寮110）
Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts src/lib/sfcCampusArt.test.ts src/lib/sfcCampusMap.test.ts scripts/campus-plan/`
Expected: PASS
Run: `npm run build`
Expected: 成功
残存grep（多目的・学部島）が否定ガード2件のみであることを確認する。

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/campus-plan.test.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusArt.test.ts
git commit -m "fix: retranscribe southeast 9 buildings, verify full map"
```
