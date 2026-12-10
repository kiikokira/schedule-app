# 寮の移設 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**目標:**  misplaced な寮（Q）を中高グラウンド東から正しい北門側へ、ジェネレーター経由で移設する

**構成:** 病院の前例にならう：`applyNeighborhood` の後段上書きで旧Qセルを消去し、新寮フットプリントを描画してから `node scripts/build-campus-grid.mjs` で再生成する。PDF自体が間違いのため、QはPDF整合性検証（面積比・マーカー近傍）から除外する。下流（ラベル・入口・ホットスポット）は自動追従する。

**技術スタック:** Node.js ESM 生成スクリプト、TypeScript、Vitest（`npm test`）、Vite ビルド（`npm run build`）

**仕様:** docs/superpowers/specs/2026-12-10-dormitory-relocation-design.md

## 全体制約

- 旧Q跡地（cols 54〜63・rows 72〜96）は草地 `.` に戻す。周囲の `:`/`=` は不変。
- 新寮ゾーンは北門道路の東（cols 195〜225・rows 165〜185周辺）。病院私道（cols 231〜233・rows 166〜191）と病院クリアリングは不可侵。
- QはPDF面積比（0.8〜1.2）とマーカー近傍（10マス）チェックから除外。その他の検証はgreenを維持（道路1連結・全入口到達可能）。
- 300x210グリッド、新規文字種なし、新規建物IDなし、`carvePassages`不使用。
- `src/lib/sfcCampusGrid.ts` の手編集は禁止。必ず再生成する。
- `git add` は対象ファイルのみ。`npm run build` 成功後のみ `main` へpushする。

## レビュー観点

- 新寮の入口に到達できない（空白・森に囲まれ歩行可能マスに接していない）のに、プレイヤーは寮の玄関まで歩けるはず → Task 1で生成器の全入口到達可能検証に加え、寮ホットスポットが新フットプリントの30マス以内にあるテストで固定する。
- 旧跡地にQが残っている（消去漏れ）のに、プレイヤーは並木道付近に寮がないはず → Task 1でグリッドテスト（cols 45〜70・rows 65〜100に `Q` ゼロ）で固定する。
- 新寮が私道・病院クリアリング・池・道路に重なっているのに、これらのロックは守られるはず → Task 1で上書きの単体テスト（描画セルは事前に陸地だったことの表明）に加え、新Qのbboxが cols 190〜230・rows 160〜190 内にあるグリッドテストで固定する。
- 変更で道路が2成分に分断されているのに、マップは通行可能なはず → Task 1で既存の生成器の道路1連結検証と `=` 成分数のグリッドテストで固定する。
- 再生成後に寮ホットスポット・ラベルが消えている／旧跡地を指したままなのに、プレイヤーは北門の寮を期待するはず → Task 2でマップテスト（寮ホットスポット到達可能かつ旧跡地中心 (58, 84) から50マス超）で固定する。

---

### Task 1: 寮移設の上書き＋再生成

**ファイル:**
- 変更: `scripts/campus-plan/neighborhood.mjs`
- 変更: `scripts/build-campus-grid.mjs`
- 変更: `src/lib/sfcCampusGrid.ts`（再生成のみ、手編集禁止）
- テスト: `scripts/campus-plan/neighborhood.test.mjs`
- テスト: `src/lib/sfcCampusGrid.test.ts`

**インターフェース:**
- 使うもの: `buildGrid({ polys, mediaBox, markers, markerIds, islandPolygon, anchors }) -> { rows, buildings, cells }` と `pruneRoads(rows, { spawn, buildingChars }) -> { rows, pruned }`（不変）。
- 作るもの: 移設後のQを含む `applyNeighborhood(rows) -> { rows, addedLand, hospitalCells }`、再生成された `CAMPUS_GRID: readonly string[]`（300文字×210行）。

- [ ] **Step 1: 失敗するテストを書く**

```js
it('relocates the dormitory away from the junior-high ground', () => {
  const { rows } = applyNeighborhood(baseRows)
  const oldSite = rows.slice(65, 101).map((line) => line.slice(45, 71)).join('')
  expect(oldSite).not.toContain('Q')
})
```

```ts
it('puts the dormitory by the North Gate inside its zone', () => {
  const cells: Array<[number, number]> = []
  CAMPUS_GRID.forEach((line, r) => {
    for (let c = 0; c < line.length; c += 1) if (line[c] === 'Q') cells.push([c, r])
  })
  expect(cells.length).toBeGreaterThan(0)
  for (const [c, r] of cells) {
    expect(c).toBeGreaterThanOrEqual(190)
    expect(c).toBeLessThanOrEqual(230)
    expect(r).toBeGreaterThanOrEqual(160)
    expect(r).toBeLessThanOrEqual(190)
  }
})
```

- [ ] **Step 2: テストが失敗することを確認する**

実行: `npm test -- scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts`
期待: FAIL（旧跡地にQが残っている、北門ゾーンにQがない）

- [ ] **Step 3: `scripts/campus-plan/neighborhood.mjs` に `DORM_RELOCATION` 上書きを実装する**

全 `Q` セルを `.` に消去し、新寮 rect を描画する（正確な rect は案内図＋Google衛星で決め、報告に記録する。描画先が空白の場合のみその下に陸地を足す。`=`・`~`・`1`・他建物は上書きしない）。`scripts/build-campus-grid.mjs` で `dormitory` をPDF面積比とマーカー近傍チェックから除外する（PDFマーカー自体が誤りのため、コメントに理由を書く）。

- [ ] **Step 4: 再生成してテストが通ることを確認する**

実行: `node scripts/build-campus-grid.mjs`
期待: 検証green（道路1連結・病院チェック・全入口到達可能）

実行: `npm test -- scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts`
期待: PASS

- [ ] **Step 5: コミットする**

```bash
git add scripts/campus-plan/neighborhood.mjs scripts/build-campus-grid.mjs scripts/campus-plan/neighborhood.test.mjs src/lib/sfcCampusGrid.test.ts src/lib/sfcCampusGrid.ts
git commit -m "fix: relocate dormitory from junior-high ground to North Gate"
```

### Task 2: 下流の検証とリリース

**ファイル:**
- 変更: `src/lib/sfcCampusMap.test.ts`（表明が必要な場合のみ。コード変更は不要の見込み）

**インターフェース:**
- 使うもの: Task 1で再生成された `CAMPUS_GRID` と `CAMPUS_AREA_CELLS`。
- 作るもの: `main` 上の検証済みリリース。

- [ ] **Step 1: 失敗するテストを書く**

```ts
it('keeps the dormitory hotspot reachable at its new site', () => {
  const hotspot = HOTSPOTS.find((h) => h.id === 'dormitory')!
  expect(Math.hypot(hotspot.x - 58 * 8, hotspot.y - 84 * 8)).toBeGreaterThan(50 * 8)
})
```

- [ ] **Step 2: テストを実行して確認する**

実行: `npm test -- src/lib/sfcCampusMap.test.ts`
期待: 修正前はFAIL（ホットスポットが旧跡地のまま）。不要ならコード変更なしでPASSを確認する

- [ ] **Step 3: 全テストとビルドを検証する**

実行: `npm test`
期待: PASS（全ファイル）

実行: `npm run build`
期待: PASS（`dist/` が生成される）

- [ ] **Step 4: 対象ファイルのみコミットしてpushする**

```bash
git add src/lib/sfcCampusMap.test.ts docs/superpowers/specs/2026-12-10-dormitory-relocation-design.md docs/superpowers/plans/2026-12-10-dormitory-relocation.md
git commit -m "fix: verify dormitory relocation and release"
git push origin main
```
