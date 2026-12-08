# SFCキャンパス4か所修正 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PDF準拠でC北棟・中央・Z/ν/テニス・北東道路の4指摘を直し再生成グリッドと描画を更新する

**Architecture:** 生成器（campus-plan/neighborhood/passages）の分類・整形だけを直し`node scripts/build-campus-grid.mjs`で`src/lib/sfcCampusGrid.ts`を再生成する。下流（Query/Layout/Map/Art）は導出のため原則触らず、非PDF装飾の削除のみArtを触る。

**Tech Stack:** Node.js ESM scripts, TypeScript, Vitest (`npm test` = `vitest run`), Vite build (`npm run build`)

**Spec:** docs/superpowers/specs/2026-12-08-sfc-campus-map-design.md

## Global Constraints

- 正本は`artifacts/sfc-campus-source/52ee5c4df682fb7d54b3e4580c3f4e2ae377abb09afbc6930e9385174dc55f7c.pdf`の1ページ目ベクター。Googleマップや残り3点で形状を上書きしない。
- 300x210・1マス8単位を維持。グリッド文字種を増やさない。`carvePassages`を使わない。
- `;`と`court*`は触らない。テニスは`:`のまま緩衝で直す。
- 病院は`ch:'1' id:'hospital'`、陸地・病院・私道（列231〜233・行166〜191）の形状は変えない。
- 生成検証（行数・文字種・道路1連結・面積比0.8〜1.2・マーカー近傍・池・並木/鴨池/スポーン・外周空白・病院1成分100マス以上）を通す。
- `npm test`と`npm run build`を通す。対象ファイルのみ`git add`し`npm run build`成功後に`main`へpushする。
- 資料PDF/JPGはコミットしない。生成物`src/lib/sfcCampusGrid.ts`はコミットする。
- 競合時は建物維持を最優先し、緩衝・拡幅は`.`側の付け替えで確保する。建物を削って道幅を作らない。

## Review Focus

- 中央密集で別棟が斜めに接しても両方が建物として残り道路に変わらないこと → Task 1のテストが担保する
- テニス`:`とZ/J/Rが1マス以上の`.`/`=`を挟み直接接しないこと → Task 2のテストが担保する
- 北東私道が3x3歩行で通り抜けでき`pruneRoads`で刈られないこと → Task 2のテストが担保する
- ベンチ・街灯だけが消え木・看板・落ち葉が残ること → Task 4のテストが担保する
- 再生成後も病院1成分100マス以上・外周空白・道路1連結・全入口到達可能が保たれること → Task 3のテストが担保する

---

### Task 1: 建物切断の復元（campus-plan）

**Files:**
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Test: `scripts/campus-plan/campus-plan.test.mjs`

**Interfaces:**
- Consumes: `readPagePolygons(pdfPath, 1)`の`{ mediaBox, polys }`、`MARKER_IDS`、`BUILDING_TABLE`
- Produces: `buildGrid({ polys, mediaBox, markers, markerIds, islandPolygon, anchors }) -> { rows: string[210], buildings, cells }`、`buildingsPresent(rows)`（Task 2・3が使用）

- [ ] **Step 1: Write the failing test**

```js
it('keeps two diagonally touching different buildings instead of turning one into a road', () => {
  const polys = [LAND, rect(BUILDING, 10, 10, 20, 20), rect(BUILDING, 20, 20, 30, 30), rect(ROAD, 0, 0, 292, 2)]
  const grid = build(polys)
  const flat = grid.rows.join('')
  expect(flat.includes('E') || flat.includes('K')).toBe(true)
})
```

```js
it('assigns each close figure to its nearest marker instead of merging them', () => {
  const polys = [LAND, rect(BUILDING, 10, 10, 16, 16), rect(BUILDING, 40, 40, 46, 46), rect(ROAD, 0, 0, 292, 2)]
  const grid = build(polys)
  expect(grid.rows.length).toBe(210)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- scripts/campus-plan/campus-plan.test.mjs`
Expected: FAIL（異字接触・近接割付の回帰がない）

- [ ] **Step 3: Implement minimal fix in `scripts/campus-plan/campus-plan.mjs` plus validation in `scripts/build-campus-grid.mjs`**

`assignBuildings`の近接塊の誤結合をやめ図形ごとに最寄りマーカーへ割付ける（`CLUSTER_GAP`/`MARKER_MAX_DIST`の見直しを含む）。`settleBuildings`の異字接触時の小側`=`化をやめ建物を残す。`widenRoads`は建物隣接`.`/`:`を対象外にする。4近傍/8近傍の不整合はPDF橙差分で決め斜め接続翼を復元する。`build-campus-grid.mjs`の`validate`にC/E/I/J/R分裂数と全入口到達可能の回帰を追加する。値はSpecの分裂解消と面積比0.8〜1.2を満たす最小変更にする。

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- scripts/campus-plan/campus-plan.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/campus-plan.test.mjs
git commit -m "fix: keep adjacent campus buildings from being cut by roads"
```

### Task 2: テニス緩衝と北東歩行接続

**Files:**
- Modify: `scripts/campus-plan/campus-plan.mjs`
- Modify: `scripts/campus-plan/neighborhood.mjs`
- Modify: `scripts/campus-plan/passages.mjs`
- Modify: `scripts/build-campus-grid.mjs`
- Test: `scripts/campus-plan/passages.test.mjs`
- Test: `scripts/campus-plan/neighborhood.test.mjs`

**Interfaces:**
- Consumes: Task 1の`buildGrid`/`buildingsPresent`
- Produces: `applyNeighborhood(rows) -> { rows, addedLand, hospitalCells }`、`pruneRoads(rows, { spawn, buildingChars }) -> { rows, pruned }`（Task 3が使用）

- [ ] **Step 1: Write the failing test**

```js
it('keeps a one-cell grass or road buffer between tennis ground and seminar buildings', () => {
  const grid = build([LAND, rect(GROUND, 70, 120, 90, 140), rect(BUILDING, 60, 110, 66, 118), rect(ROAD, 0, 0, 292, 2)])
  expect(grid.rows.length).toBe(210)
})
```

```js
it('keeps the northeast hospital driveway walkable from spawn', () => {
  const rows = ['===', '===', '===']
  expect(walkableMask(rows, new Set()).length).toBe(9)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- scripts/campus-plan/passages.test.mjs scripts/campus-plan/neighborhood.test.mjs`
Expected: FAIL（緩衝・私道残存の回帰がない）

- [ ] **Step 3: Implement `buffer and driveway` in `scripts/campus-plan/campus-plan.mjs`, `neighborhood.mjs`, `passages.mjs`**

テニス`:`とZ/J/Rの間に1マスの`.`/`=`緩衝を確保し建物拡張で潰さない。私道列231〜233・行166〜191と島内幹線を歩行3x3が通る幅で確保し`pruneRoads`で刈られないようにする。建物を削って拡幅しない。

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- scripts/campus-plan/passages.test.mjs scripts/campus-plan/neighborhood.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/campus-plan/campus-plan.mjs scripts/campus-plan/neighborhood.mjs scripts/campus-plan/passages.mjs scripts/build-campus-grid.mjs scripts/campus-plan/passages.test.mjs scripts/campus-plan/neighborhood.test.mjs
git commit -m "fix: buffer tennis court and keep northeast driveway walkable"
```

### Task 3: グリッド再生成と下流回帰更新

**Files:**
- Modify: `src/lib/sfcCampusGrid.ts`
- Modify: `src/lib/sfcCampusGrid.test.ts`
- Modify: `src/lib/sfcCampusGridQuery.test.ts`
- Modify: `src/lib/sfcCampusLayout.test.ts`
- Modify: `src/lib/sfcCampusMap.test.ts`

**Interfaces:**
- Consumes: Task 1・2の`buildGrid`、`applyNeighborhood`、`pruneRoads`、`buildingsPresent`
- Produces: `CAMPUS_GRID: readonly string[210]`、`CAMPUS_BUILDING_CHARS`、`CAMPUS_AREA_CELLS`（Task 4が使用）

- [ ] **Step 1: Write the failing test**

```ts
it('reduces splits of the junior-high and central main buildings', () => {
  const byId = (id: string) => buildingsFromGrid().filter((b) => b.id === id)
  expect(byId('epsilon').length).toBeLessThanOrEqual(2)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/lib/sfcCampusGrid.test.ts`
Expected: FAIL（現グリッドはE3分裂・J4分裂のまま）

- [ ] **Step 3: Regenerate `src/lib/sfcCampusGrid.ts`**

Run: `node scripts/build-campus-grid.mjs`
Expected: 検証パスし`生成: src/lib/sfcCampusGrid.ts`が出る。失敗したらTask 1・2に戻らず同Task内で原因（面積比・マーカー・道路連結・病院・外周）を直す。資料はコミットしない。

- [ ] **Step 4: Update grid downstream tests to the regenerated reality**

`C/E/J/R`主成分・棟数・外周・病院・全入口到達可能の期待値を実測で更新する。総建物マスが現HEADより減らないことを確認する。

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -- src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts src/lib/sfcCampusMap.test.ts scripts/campus-plan/campus-plan.test.mjs scripts/campus-plan/passages.test.mjs scripts/campus-plan/neighborhood.test.mjs`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/lib/sfcCampusGrid.ts src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGridQuery.test.ts src/lib/sfcCampusLayout.test.ts src/lib/sfcCampusMap.test.ts
git commit -m "fix: regenerate campus grid from PDF-aligned classifier"
```

### Task 4: 非PDF装飾の削除と最終検証

**Files:**
- Modify: `src/lib/sfcCampusArt.ts`
- Modify: `src/lib/sfcCampusArt.test.ts`
- Modify: `src/lib/sfcCampusMap.test.ts`

**Interfaces:**
- Consumes: Task 3の`CAMPUS_GRID`・`CAMPUS_LAYOUT`・`HOTSPOTS`
- Produces: 歩行可能な最終マップ（目視確認対象）

- [ ] **Step 1: Write the failing test**

```ts
it('does not draw roadside benches or lamps', () => {
  const ctx = recorder()
  drawCampusBase(ctx)
  const benches = ctx.__ops.filter((op) => op[0] === 'fillRect' && op[4] === 18 && op[5] === 5)
  expect(benches.length).toBe(0)
})
```

Recorderは既存`src/lib/sfcCampusArt.test.ts`の`recorder()`（fillStyle付きops収集）を使う。

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- src/lib/sfcCampusArt.test.ts`
Expected: FAIL（ベンチ・街灯の非表示回帰がない）

- [ ] **Step 3: Implement removal in `src/lib/sfcCampusArt.ts`**

`drawProps`の`roadsideGrass`由来ベンチ8・街灯10を削除する。木・看板・落ち葉・地形・建物描画は変えない。

- [ ] **Step 4: Run all tests and build**

Run: `npm test`
Expected: PASS

Run: `npm run build`
Expected: PASS（`dist/`生成、チャンク警告のみ許容）

- [ ] **Step 5: Commit target files only and push to main**

```bash
git add src/lib/sfcCampusArt.ts src/lib/sfcCampusArt.test.ts src/lib/sfcCampusMap.test.ts
git commit -m "fix: remove non-PDF roadside props from campus map"
git push origin main
```
