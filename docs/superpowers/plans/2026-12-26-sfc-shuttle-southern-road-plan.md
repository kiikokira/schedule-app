# SFC シャトルバス南部新道路・停留所マーカー位置 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 上の旧接続道路を削除し、看護棟南側の新道路へシャトルバスを通し、全停留所マーカーを実際の停車点に一致させる。

**Architecture:** `sfcShuttleRoute.ts` の接続道路・ループ・停留所データを新しい南部道路形状へ差し替え、`sfcFinal25DArt.ts` は新リボンと停車点一致のマーカーのみ描画する。上の旧道路は JSON から3ポリゴン削除し、関連テストの件数・スライス・検証を新契約へ更新する。

**Tech Stack:** TypeScript, Vitest, Canvas2D, JSON（`public/maps/sfc-final-2.5d.json`）, Vite build

**Spec:** `docs/superpowers/specs/2026-12-26-sfc-shuttle-southern-road-design.md`

## Global Constraints

- 既存の無関係な未コミット変更を触らない。`git reset/clean/stash/checkout` 禁止。
- 対象ファイルのみコミットし、`artifacts/tmp-route-inspect/` や既存未追跡物を含めない。
- 座標は設計座標（1655×1408）。色・幅は既存道路に合わせる（`CONNECTOR_WIDTH = 18.82`）。
- 設計値: 新道路制御点17点・始点 `(975.5,1161.5)`・終点 `(1455,1212)`、道路97アプローチ制御点16点（B078/B079回避のため左側帯の内側を通る。具体値は仕様書）、停留所 `nursing (1455,1212)` / `sfc-iv (1251.182607070,1254.563867554)`。
- 停留所オフセットは全廃。マーカー中心 = `stop.point`、ラベルは `stop.point.y - 9`。

## Review Focus

- 新リボンが建物・水域に接触しないこと（中心線だけでなくリボン辺・端を含む）。
- 新ルート全サンプルが既存道路または新リボン上にあり、旧上の道の領域を通らないこと。
- 停留所マーカーが4つとも停車点と完全一致し、描画順・fill数が変わってもラベルが欠けないこと。
- 看護折り返し継ぎ目以外の曲率半径が18px以上を保ち、バスが建物に接触しないこと。
- JSON削除後も道路グラフが道路97〜新リボン〜道路137で接続し、歩行グリッド関連テストが壊れないこと。

---

### Task 1: 新道路・新ルート・JSON削除・描画実装

**Files:**
- Modify: `src/lib/sfcShuttleRoute.ts`
- Modify: `src/lib/sfcFinal25DArt.ts`
- Modify: `public/maps/sfc-final-2.5d.json`
- Test: `src/lib/sfcShuttleRoute.test.ts`

**Interfaces:**
- Consumes: 既存の `chaikinOpen`, `pointAtLength`, `buildRibbonPolygon`, `buildJunctionPolygon` と既存の外周リング制御点。
- Produces: `CONNECTOR_CENTERLINE: readonly Point[]`（平滑化済み68点）、`ROAD97_APPROACH_CENTERLINE`（内部64点）、`BUS_ROUTE`（閉ループ）、`SHUTTLE_STOPS`（4停留所）、`stopLengths`。`CONNECTOR_JUNCTION` / `JUNCTION_RADIUS` は削除。

- [ ] **Step 1: 新契約のテストへ更新（先に失敗確認）**

`src/lib/sfcShuttleRoute.test.ts` を更新する。主な変更:
- import から `CONNECTOR_JUNCTION`, `JUNCTION_RADIUS` を削除。
- 端点テスト: 先頭・末尾とも既存道路ポリゴン距離 ≤2px、末尾は B080 フットプリント境界から ≤60px。
- 建物・水域テスト: 中心線に加え、`buildRibbonPolygon(CONNECTOR_CENTERLINE, CONNECTOR_WIDTH)` と全建物フットプリント／水域が `polygonsTouch` で接触しないことを検証。
- リボン端点重なりテストは開始2px・終了2px内側が既存道路内かつリボン内であることを維持。
- SFC-IV テスト: 停留所が `BUS_ROUTE` 上の最近傍（既存の stopLengths 検証で担保）かつ `CONNECTOR_CENTERLINE` から 0.5px 以内、`(1251.2,1253.5)` の±60px以内。
- 旧上の道路削除テストへ差し替え: 道路総数はデータテストに任せ、`pointInRings({x:1386.65,y:1042.18}, roadRings)` と旧交差点 `(972.2,997.65)` がどの道路にも含まれないこと、および `BUS_ROUTE` の `x > 1050` サンプルがすべて `y > 1200` であることを検証（値を実測に合わせて調整しない。設計値で通らなければ実装を直す）。
- `BUS_ROUTE` が既存道路またはリボン上にあること、閉ループ、停留所弧長単調増加、周回順、曲率半径≥18px（継ぎ目32px除外）を維持。
- 旧 `quadEndCenters` 固定テスト・旧 junction はみ出しテストを削除。
- 道路グラフ接続テスト: ノードを既存道路292件＋新リボンに変更。道路97→新リボン→道路137が到達可能で、リボンが両方と接触することを検証。旧インデックス279/291の固定は削除。

- [ ] **Step 2: テスト失敗を確認**

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts`
Expected: 新道路形状・停留所・道路削除の不一致で FAIL。

- [ ] **Step 3: `sfcShuttleRoute.ts` を実装**

- `CONNECTOR_CENTERLINE` を17制御点（設計書記載）の `chaikinOpen(..., 2)` に変更。
- 道路97アプローチ16制御点（仕様書記載。B078/B079とバス車体が干渉しない左側帯の内側）を定義し、`chaikinOpen(..., 2)` の64点を得る。
- `LOOP_CONTROL_POINTS` を設計書の順（新道路逆順→アプローチ逆順（重複除外）→既存外周→アプローチ正順→新道路正順（先頭除外））で構成。既存の外周リング・トランク・アークの数値は変えない。
- `SHUTTLE_STOPS` を `nursing (1455,1212)`、`sfc-iv (1251.182607070,1254.563867554)` に更新。
- `CONNECTOR_JUNCTION`, `JUNCTION_RADIUS` を削除（`buildJunctionPolygon` は残す）。冒頭コメントを新設計へ更新。

- [ ] **Step 4: `sfcFinal25DArt.ts` を実装**

- import から `buildJunctionPolygon`, `CONNECTOR_JUNCTION`, `JUNCTION_RADIUS` を削除。
- `CONNECTOR_JUNCTION_POLYGON` と描画呼び出しを削除（リボンのみ描画）。
- `SHUTTLE_STOP_MARKER_OFFSETS` を削除し、マーカー円・ラベルを `stop.point.x`, `stop.point.y` 基準で描画。

- [ ] **Step 5: JSON から旧道路3件を削除**

`public/maps/sfc-final-2.5d.json` を Node で読み、`ground.roads` のインデックス279・291・293を削除して `JSON.stringify` で書き戻す（他フィールドは変更しない）。削除対象がそれぞれ旧スタブ・看護北側道路・旧東側道路であることを書き込み前に確認する。

- [ ] **Step 6: ルート・バステストを実行**

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts src/lib/sfcShuttleBus.test.ts`
Expected: PASS（閉ループ・bus collision/overspeedなし）。

---

### Task 2: 描画・データテスト更新と全体テスト

**Files:**
- Modify: `src/lib/sfcFinal25DArt.test.ts`
- Modify: `src/lib/sfcFinal25DView.test.ts`
- Modify: `src/lib/sfcFinal25DData.test.ts`
- Modify: `src/lib/sfcFinal25DProjection.test.ts`

**Interfaces:**
- Consumes: Task 1 の `SHUTTLE_STOPS` と新描画（junctionなし、リボン1＋マーカー8）。
- Produces: 道路292件・fills 1340/2502・マーカー中心一致を検証するテスト。

- [ ] **Step 1: データ・描画テストを新契約へ更新**

- `sfcFinal25DData.test.ts`: `ground.roads` を292件へ。
- `sfcFinal25DProjection.test.ts`: 削除した `CONNECTOR_JUNCTION` の import と、その投影座標検証を削除（`CONNECTOR_CENTERLINE` の画面内検証は残す）。
- `sfcFinal25DArt.test.ts`: 通常 fills 1340、strokes 81、設備ON 2502。sliceを更新（roads 3..295、water 295..297、sports 297..301、connector 301..310、shadows 310..391、buildings 391..）。装備OFFの建物949件は維持。
- 同テストにマーカー中心検証を追加: `SHUTTLE_STOPS` を import し、`drawFinal25DBase` の `arc` op から各停留所について `(stop.point.x, stop.point.y, 7)` と `(...,4.5)` が存在し、`fillText` ラベルが `(stop.point.x, stop.point.y - 9)` に出ることを検証する。
- `sfcFinal25DView.test.ts`: タイトルとコメントを「リボンのみ」に更新し、`roadColoredFills` を `expectedRoadFills + 1` へ。

- [ ] **Step 2: 対象テストを実行**

Run: `npx vitest run src/lib/sfcFinal25DArt.test.ts src/lib/sfcFinal25DView.test.ts src/lib/sfcFinal25DData.test.ts src/lib/sfcFinal25DProjection.test.ts src/lib/sfcFinal25DPlayer.test.ts src/lib/sfcFinal25DEnhancedWalk.test.ts`
Expected: PASS。

- [ ] **Step 3: 全テストとビルド**

Run: `npm test`
Expected: 全テスト PASS。

Run: `npm run build`
Expected: `tsc -b && vite build` 成功。

---

### Task 3: 全体レビューと仕上げ

**Files:**
- Review only（問題があれば Task 1/2 の所有ファイルを修正）。

- [ ] **Step 1: 差分レビュー**

`git diff d2b0c7b..HEAD -- src/lib/sfcShuttleRoute.ts src/lib/sfcFinal25DArt.ts src/lib/sfcShuttleRoute.test.ts src/lib/sfcFinal25DArt.test.ts src/lib/sfcFinal25DView.test.ts src/lib/sfcFinal25DData.test.ts src/lib/sfcFinal25DProjection.test.ts public/maps/sfc-final-2.5d.json` を確認し、Review Focus の5項目と設計書の要件を照合する。旧シンボル（`SHUTTLE_STOP_MARKER_OFFSETS`, `CONNECTOR_JUNCTION`, `JUNCTION_RADIUS`）がソース・テストに残っていないことを `Select-String` で確認。

- [ ] **Step 2: 最終検証**

`npm test` と `npm run build` を再実行し成功を確認。必要なら開発サーバーまたは既存スナップショット手段で2.5Dマップを目視確認し、新道路・4マーカー・旧上路削除を確認する（スクリーンショットは一時フォルダのみ、コミットしない）。

- [ ] **Step 3: 対象ファイルのみコミット**

`git add docs/superpowers/specs/2026-12-26-sfc-shuttle-southern-road-design.md docs/superpowers/plans/2026-12-26-sfc-shuttle-southern-road-plan.md src/lib/sfcShuttleRoute.ts src/lib/sfcFinal25DArt.ts src/lib/sfcShuttleRoute.test.ts src/lib/sfcFinal25DArt.test.ts src/lib/sfcFinal25DView.test.ts src/lib/sfcFinal25DData.test.ts src/lib/sfcFinal25DProjection.test.ts public/maps/sfc-final-2.5d.json` の後、`git status --short` で無関係変更がステージされていないことを確認してコミット。`main` へ push する。
