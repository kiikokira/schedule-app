# SFCキャンパス4点修正 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** パイプライン再生成で中高はみ出し・H/β/病院欠け・誤表記・白空白を直し衛星通り地形にする

**Architecture:** `scripts/campus-plan/` のポリゴン・陸地表だけを直し `node scripts/build-campus-grid.mjs` で `src/lib/sfcCampusGrid.ts` を再生成する。描画崩れは `sfcCampusArt.ts` の最小クランプで止める。検証式は緩めない。

**Tech Stack:** TypeScript / Vite 5 / React 18 / Vitest 2 / Node ESM scripts (`campus-plan.mjs`, `neighborhood.mjs`, `build-campus-grid.mjs`)

**Spec:** `docs/superpowers/specs/2026-12-13-sfc-campus-4fix-design.md`

## Global Constraints
- `COLS=300 ROWS=210 CELL=8`、外周1マス空白維持、許可文字のみ、建物27種維持。
- `node scripts/build-campus-grid.mjs` の `validate()` 判定式を緩めない（bbox・セル数期待の新仕様追従更新のみ可）。
- 道路1連結・病院1成分100マス以上・寮110マス厳密・私道 `col231-233/row166-191` 道路維持・テニス緩衝・全入口到達可能を壊さない。
- 新規陸地は `=` を描かない（`.`/`:`/`#`のみ）。`sfcguide2026.pdf` を参照しない。
- `git add` は対象ファイルのみ、`npm run build` 成功後に `main` push（許可不要）。
- TDD: 先に落ちるテスト→実装→緑化→commitの順を守る。

## Review Focus
- 南道路とC南縁の間に歩行1マスが残り、入口が歩行可能であること。→ Task1のテストで固定する。
- H/Bが矩形寄り単一成分で、BH以外の異字接触がないこと。→ Task2のテストで固定する。
- 病院が矩形100マス以上1成分で、旧名残存がないこと。→ Task3のテストで固定する。
- 新陸地が道路を分裂させず、外周空白を破らないこと。→ Task4のテストで固定する。
- 小片建物でも屋根が壁をはみ出さないこと。→ Task5のテストで固定する。

---

## File Structure
- `scripts/campus-plan/campus-plan.mjs`: 地形分類＋`BUILDING_POLYGONS`＋`ANCHORS`/`AREA_KINDS`。T1/T2/T3の表修正点。
- `scripts/campus-plan/neighborhood.mjs`: `LAND_EXTENSION`・病院・寮・T4の森/田畑帯。T2/T3/T4の陸地修正点。
- `scripts/build-campus-grid.mjs`: `GOOGLE_BUILDING_EXPECTATIONS` のbbox・セル数期待。表変更時の追従更新のみ。
- `src/lib/sfcCampusGrid.ts`: 生成物。手編集禁止、再生成のみ。
- `src/lib/sfcCampusMap.ts`: `CAMPUS_AREA_CELLS['看護医療学部島']` 参照の改名点。
- `src/lib/sfcCampusArt.ts`: `drawBuildingBody` の屋根クランプ。T5のみ。
- Tests: `scripts/campus-plan/campus-plan.test.mjs`, `neighborhood.test.mjs`, `src/lib/sfcCampusGrid.test.ts`, `sfcCampusGridQuery.test.ts`, `sfcCampusLayout.test.ts`, `sfcCampusArt.test.ts`, `sfcCampusMap.test.ts`.

### Task 1: 中高はみ出し＋道路保存

**Files:**
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `scripts/campus-plan/campus-plan.test.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: `BUILDING_POLYGONS`, `paintBuildingsFromPolygons(grid)`, `buildGrid()`
- Produces: C南縁-道路1マス緩衝の `CAMPUS_GRID`; 後続Taskはこのグリッドを前提にする

- [ ] **Step 1: Write the failing test**

```js
// campus-plan.test.mjs に追加
it('junior-high never paints over roads', () => {
  const terrain = blankTerrainGrid();
  for (let c = 30; c <= 110; c++) terrain[56 * COLS + c] = '=';
  const grid = paintBuildingsFromPolygons(terrain.slice());
  for (let c = 30; c <= 110; c++) expect(grid[56 * COLS + c]).toBe('=');
});
```

```ts
// sfcCampusGrid.test.ts に追加（再生成後に緑化）
it('keeps a walkable gap south of junior-high', () => {
  const box = bboxOf('junior-high');
  for (let c = box.c0; c <= box.c1; c += 1) {
    expect(cellAt(c, box.r1 + 1)).not.toBe('C');
    expect(isRoadCell(cellAt(c, box.r1 + 2)) || cellAt(c, box.r1 + 1) === '.').toBe(true);
  }
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run scripts/campus-plan/campus-plan.test.mjs src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（道路上書き・緩衝なし）

- [ ] **Step 3: Implement in `scripts/campus-plan/campus-plan.mjs`**

`paintBuildingsFromPolygons` の許可を `if (cur !== '.' && cur !== ':') continue;` に変更（`=` 除外・グローバル）。`BUILDING_POLYGONS['junior-high']` の `box.h: 42→39`・南端pointsの `y>=0.93` を `0.90` 以下に圧縮し、1マス廊下を2マス化。`build-campus-grid.mjs` の junior-high期待bboxを `[9,5,77,56]`→南端-3に追従更新。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功ログ（建物27件・道路1連結）
Run: `npx vitest run scripts/campus-plan/campus-plan.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/campus-plan.test.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "fix: keep junior-high off roads and preserve pavement"
```

### Task 2: 多目的削除＋H/β完全化

**Files:**
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: Task1後の `CAMPUS_GRID`、`AREA_KINDS`、`HOSPITAL_DRIVEWAY` 定数
- Produces: 多目的なし・H/B矩形化の `CAMPUS_GRID`; `CAMPUS_AREA_CELLS` から多目的消滅

- [ ] **Step 1: Write the failing test**

```ts
it('has no multipurpose ground label and fills the H/B white hole', () => {
  expect(CAMPUS_GRID.join('')).not.toContain('多目的');
  const { CAMPUS_AREA_CELLS } = await import('./sfcCampusGrid');
  expect('多目的グラウンド' in CAMPUS_AREA_CELLS).toBe(false);
  for (let r = 106; r <= 114; r += 1) for (let c = 154; c <= 164; c += 1)
    expect(cellAt(c, r)).not.toBe(' ');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（ラベル残存・白抜け `' '`）

- [ ] **Step 3: Implement**

`campus-plan.mjs` から `ANCHORS.多目的グラウンド` と `AREA_KINDS.多目的グラウンド` を削除。`BUILDING_POLYGONS['h-village'/'beta']` の段差pointsを0.05刻み以下に緩和し充填率向上。`neighborhood.mjs` に `HB_FILL=[[154,106],[164,106],[164,114],[154,114]]` を `.` 埋立として追加（`' '` のみ対象）。`GOOGLE_BUILDING_EXPECTATIONS` のH/B bbox・セル数を新表に追従。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功
Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusLayout.test.ts src/lib/sfcCampusGridQuery.test.ts`
Expected: PASS（BH接触のみ許容）

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/neighborhood.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "fix: drop multipurpose ground and complete H/B villages"
```

### Task 3: 病院矩形化＋看護改名

**Files:**
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Modify: `src/lib/sfcCampusMap.ts`
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`, `src/lib/sfcCampusMap.test.ts`

**Interfaces:**
- Consumes: Task2後のグリッド、`HOSPITAL_BOX/POLYGON`、`CAMPUS_AREA_CELLS`
- Produces: 矩形病院＋ `看護医療学部` キーのグリッド

- [ ] **Step 1: Write the failing test**

```ts
it('has a solid hospital and the renamed nursing area', () => {
  const hospital = buildingsFromGrid().find((b) => b.id === 'hospital')!;
  expect(hospital.cells).toBeGreaterThanOrEqual(140);
  expect(hospital.cells).toBeGreaterThan((hospital.c1 - hospital.c0 + 1) * (hospital.r1 - hospital.r0 + 1) * 0.6);
  const { CAMPUS_AREA_CELLS } = await import('./sfcCampusGrid');
  expect('看護医療学部' in CAMPUS_AREA_CELLS).toBe(true);
  expect('看護医療学部島' in CAMPUS_AREA_CELLS).toBe(false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（斜帯充填率不足・旧名残存）

- [ ] **Step 3: Implement**

`neighborhood.mjs`: `HOSPITAL_BOX={col219,row149,w21,h16}`・pointsをL字浅め8-10点・充填率0.7以上に置換。`campus-plan.mjs` の `BUILDING_POLYGONS.hospital` も同値に同期。`ANCHORS/AREA_KINDS` の `看護医療学部島`→`看護医療学部` 改名。`sfcCampusMap.ts` の `CAMPUS_AREA_CELLS['看護医療学部島']` とコメントを改名。`GOOGLE_BUILDING_EXPECTATIONS.hospital` のbbox・セル数（例140-240）を追従。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功（病院1成分）
Run: `npx vitest run src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusMap.test.ts src/lib/sfcCampusLayout.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/neighborhood.mjs scripts/campus-plan/campus-plan.mjs scripts/build-campus-grid.mjs src/lib/sfcCampusMap.ts src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusMap.test.ts
git commit -m "fix: solid hospital block and rename nursing area"
```

### Task 4: 白空白リアル地面化

**Files:**
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/campus-plan/neighborhood.test.mjs`
- Modify: `src/lib/sfcCampusGrid.ts` (regenerated)
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: Task3後のグリッド、`applyNeighborhood(rows)`
- Produces: 内周白ゼロ・東森/南田畑のグリッド

- [ ] **Step 1: Write the failing test**

```js
// neighborhood.test.mjs に追加
it('fills inner white without touching the border', () => {
  const sea = () => Array.from({ length: ROWS }, () => ' '.repeat(COLS));
  const { rows } = applyNeighborhood(sea());
  expect(rows[110][160]).not.toBe(' ');
  expect(rows[30][240]).not.toBe(' ');
});
```

```ts
// sfcCampusGrid.test.ts に追加
it('keeps inner campus free of blank voids', () => {
  const probes: Array<[number, number]> = [[160, 110], [240, 30], [100, 180], [260, 150]];
  for (const [c, r] of probes) expect(cellAt(c, r)).not.toBe(' ');
  expect(CAMPUS_GRID[0][150]).toBe(' ');
  expect(CAMPUS_GRID[209][150]).toBe(' ');
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（内周 `' '` 残存）

- [ ] **Step 3: Implement in `neighborhood.mjs`**

`EAST_FOREST_BELT`（cols235-285 rows15-170を `#` 外縁＋`.` 残し）・`SOUTH_FIELDS`（3-4枚の `:` 20x12＋1マス `.` 畦、`'.'` のみ描画）・`NORTH_RIM`（rows8-18の `' '`→`.`/`#`）を追加し `applyNeighborhood` で適用。`=` は描かない。外周1マスに触れないガード付き。田畑は既存建物・池・道路・私道を上書きしない。

- [ ] **Step 4: Regenerate and run tests**

Run: `node scripts/build-campus-grid.mjs`
Expected: 成功・道路1連結維持ログ
Run: `npx vitest run scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/neighborhood.mjs scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "feat: natural forest and field infill for blank voids"
```

### Task 5: 屋根壁クランプ＋最終検証

**Files:**
- Modify: `src/lib/sfcCampusArt.ts`
- Modify: `src/lib/sfcCampusArt.test.ts`
- Test: `src/lib/sfcCampusLayout.test.ts`, `src/components/SfcCampusFullMap.test.tsx`

**Interfaces:**
- Consumes: Task4までの最終 `CAMPUS_LAYOUT.buildings`
- Produces: 重なりゼロ描画＋ green build

- [ ] **Step 1: Write the failing test**

```ts
it('never lets roof exceed wall height', () => {
  for (const b of CAMPUS_LAYOUT.buildings) {
    const roofH = Math.min(b.h - 6, Math.max(12, Math.round(b.h * 0.55)));
    expect(roofH).toBeLessThan(b.h);
    expect(b.h - roofH).toBeGreaterThanOrEqual(0);
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/sfcCampusArt.test.ts`
Expected: FAIL（現行 `max(30,h*0.62)` で小片がはみ出す）

- [ ] **Step 3: Implement `drawBuildingBody` clamp in `src/lib/sfcCampusArt.ts`**

`roofHeight` を `Math.min(h-6, Math.max(12, Math.round(h*0.55)))` にし、`h<18` は壁・窓・庇を描かない平屋根分岐を追加。`wallH<6` なら壁省略。

- [ ] **Step 4: Run full verification**

Run: `npx vitest run src/lib/sfcCampus* src/components/Sfc* scripts/campus-plan/`
Expected: PASS
Run: `npm run build`
Expected: 成功
Run: `grep -R "多目的グラウンド\|看護医療学部島" src scripts | wc -l`
Expected: `0`

- [ ] **Step 5: Commit**

```bash
git add src/lib/sfcCampusArt.ts src/lib/sfcCampusArt.test.ts
git commit -m "fix: clamp campus roofs to stop wall overlap"
```

