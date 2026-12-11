# SFCキャンパスGoogle基準作り直し Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建物フットプリントをGoogleマップ基準に作り直し、一目で分かる全体マップにする。

**Architecture:** 建物だけ分類器をPDF割付から正規化ポリゴン表の直接描画に切り替える（道路・池・陸地のPDF経路は不変）。検証をPDF面積比・マーカー近傍からGoogle実測の期待値に置き換えて再生成する。下流は導出のまま自動追従する。

**Tech Stack:** Node.js ESM 生成スクリプト、TypeScript、Vitest（`npm test`）、Vite ビルド（`npm run build`）。

**Spec:** docs/superpowers/specs/2026-12-10-sfc-campus-google-remake-design.md

## Global Constraints

- 正本はGoogleマップ＋案内図JPG。PDFで形状を上書きしない。
- 位置は正確に、サイズだけ視認下限まで拡大する。無秩序な誇張はしない。
- 生成物`src/lib/sfcCampusGrid.ts`をコミット、資料はコミットしない。
- 対象ファイルのみ`git add`し`npm run build`成功後に`main`へpush（AGENTS.md運用通り）。
- 300x210・1マス8単位・文字種追加なし。新規ID・新規文字種は原則作らない。
- `carvePassages`不使用。`;`/`court*`・パレットは触らない。
- 病院・陸地・私道の形状変更なし（私道：列231〜233・行166〜191）。
- テニス緩衝1マス維持。ベンチ・街灯削除は維持。
- `src/lib/sfcCampusGrid.ts`の手編集は禁止。必ず再生成する。

## Review Focus

- 転記ミスで建物が誤位置に描かれる（座標の符号・反転ミス）のに、プレイヤーはGoogle通りの位置を期待する → Task 2で独立した2度目の読み取りによるbbox包含テストで固定する。
- 拡大した建物が隣接道路を飲み込んで道路が分断されるのに、マップは通行可能なはず → Task 2で道路1連結の生成検証＋グリッドテストで固定する。
- 無効化しきれなかったPDF割付が建物を残し、二重描画・誤ラベルになるのに、建物はポリゴン表のみが正のはず → Task 1で「建物セルは全てポリゴン描画由来」テストで固定する。
- 拡大で建物が囲まれ入口に到達できなくなるのに、全ホットスポット到達可能なはず → Task 2で全入口到達可能の生成検証で固定する。
- 陸地が外周に接して壁が見える・外に出られるのに、端は自然に切れて見えない壁のはず → Task 3で外周空白テスト＋`isWalkable`範囲外不可テストで固定する。

---

### Task 1: 建物ポリゴン表と分類器の切り替え

**Files:**
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Test: `scripts/campus-plan/campus-plan.test.mjs`

**Interfaces:**
- Consumes: `buildGrid({ polys, mediaBox, markers, markerIds, islandPolygon, anchors })` の現行シグネチャ（変更なし）。
- Produces: `BUILDING_POLYGONS: Record<buildingId, normalizedPolygon>` と `paintBuildingsFromPolygons(grid)`。Task 2が検証・再生成で使う。

- [ ] **Step 1: Write the failing tests**

```js
it('paints buildings only from the polygon table', () => {
  const grid = paintBuildingsFromPolygons(blankTerrainGrid())
  expect(allBuildingCellsFrom(grid)).toEqual(polygonPaintedCells(grid))
})
```

```js
it('enlarges sub-floor buildings to the legibility minimum in place', () => {
  const LEGIBILITY_MIN = 3 // cells; spec allows 3-4, implementer fixes the value here
  expect(minDimension(paintedNuCells())).toBeGreaterThanOrEqual(LEGIBILITY_MIN)
})
```
（テスト内のfixture・ヘルパー名は実装者がテストファイル内で定義する）

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- scripts/campus-plan/campus-plan.test.mjs`
Expected: FAIL（`BUILDING_POLYGONS` が存在しない）

- [ ] **Step 3: Implement `BUILDING_POLYGONS` and `paintBuildingsFromPolygons(grid)` in `scripts/campus-plan/campus-plan.mjs`**

Googleマップ＋案内図JPGから27ID＋小施設の正規化ポリゴンを転記する（`HOSPITAL_POLYGON`方式）。27IDに属さない建物を見つけたら描画せず報告に記録する（新規ID・新規文字種は原則作らない）。建物描画は最後に行い道路・池・私道・テニス緩衝を上書きしない。視認下限（幅・高さとも最低3〜4マス、中心位置を保持）と密集部優先順位（サイズ維持＞2マスまでずらし＞道路調整＞下限割れは記録）を適用する。建物に対するPDF割付（`assignBuildings`・`CLUSTER_GAP`・`MARKER_MAX_DIST`経路）は無効化する。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- scripts/campus-plan/campus-plan.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/campus-plan.test.mjs
git commit -m "feat: paint campus buildings from Google-based polygon table"
```

### Task 2: 検証の書き換えと再生成

**Files:**
- Modify: `scripts/build-campus-grid.mjs`
- Modify: `src/lib/sfcCampusGrid.ts`（再生成のみ、手編集禁止）
- Test: `src/lib/sfcCampusGrid.test.ts`

**Interfaces:**
- Consumes: Task 1の`BUILDING_POLYGONS`と`paintBuildingsFromPolygons`。
- Produces: 再生成された`CAMPUS_GRID`。Task 3が下流検証で使う。

- [ ] **Step 1: Write the failing tests**

```ts
it('matches the independently read Google expectations per building', () => {
  for (const exp of GOOGLE_EXPECTATIONS) {
    expect(cellsIn(bboxOf(exp.id))).toContain(exp.probeCell)
  }
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（旧PDF由来グリッドがGoogle期待値に合わない）

- [ ] **Step 3: Rewrite validation in `scripts/build-campus-grid.mjs` and regenerate**

PDF面積比・マーカー近傍チェックを削除し、建物ごとの期待bbox・セル数範囲チェックを追加する（期待値は描画とは別の独立した読み取りで取得し、セル数±25%・bbox包含を許容。転記に使った値の記録は不可）。病院・道路1連結・外周空白・全入口到達可能のチェックは維持する。`node scripts/build-campus-grid.mjs`で再生成する。

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- src/lib/sfcCampusGrid.test.ts scripts/campus-plan/`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/build-campus-grid.mjs src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts
git commit -m "feat: regenerate campus grid from Google-based polygons"
```

### Task 3: 下流・外周・リリース

**Files:**
- Modify: `src/lib/sfcCampusMap.test.ts`（必要な表明のみ。コード変更は不要の見込み）
- Modify: `src/lib/sfcCampusArt.test.ts`（必要な表明のみ）

**Interfaces:**
- Consumes: Task 2の再生成`CAMPUS_GRID`。
- Produces: `main`上の検証済みリリース。

- [ ] **Step 1: Write the failing tests**

```ts
it('keeps the outer ring blank so the invisible walls hold', () => {
  expect(allOuterRing(CAMPUS_GRID)).toEqual(' ')
})
```

- [ ] **Step 2: Run tests to verify current state**

Run: `npm test -- src/lib/sfcCampusMap.test.ts src/lib/sfcCampusArt.test.ts`
Expected: 導出が正しければPASSのまま。FAILした箇所だけ期待値を新グリッド実測に更新する（手編集はテスト期待値のみ）

- [ ] **Step 3: Verify full suite and build**

Run: `npm test`
Expected: PASS（全ファイル）

Run: `npm run build`
Expected: PASS（`dist/`が生成される）

- [ ] **Step 4: Commit target files only and push**

```bash
git add src/lib/sfcCampusMap.test.ts src/lib/sfcCampusArt.test.ts
git commit -m "feat: verify Google-based campus map and release"
git push origin main
```
