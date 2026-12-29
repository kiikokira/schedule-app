# SFC シャトルバス接続部の走行カクつき解消 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** シャトルバスが新設接続道路へ入出する区間の進行角スパイクと曲率急変を無くし、巡航走行を滑らかにする。

**Architecture:** `src/lib/sfcShuttleRoute.ts` の道路97アプローチ末尾を、`(905,1092)` から接続道路の変曲付近 `CONNECTOR_CENTERLINE[9]` へ合流する3次ベジェ曲線の密サンプル制御点に置き換え、走行ループの接続道路開始インデックスを 0 から 9 に変更する。`CONNECTOR_CENTERLINE` と描画・モーション側のロジックは変更しない。

**Tech Stack:** TypeScript, Vitest

**Spec:** `docs/superpowers/specs/2026-12-29-sfc-shuttle-junction-smooth-design.md`

## Global Constraints

- 元からある無関係な未コミット変更（削除画像・`artifacts/3d/source_blender/world5_forest_source.blend`・`public/rpg/newworld.glb` 等）には触れない。`git reset/clean/stash/checkout` は禁止。
- `.superpowers/`・`artifacts/tmp-route-inspect/`・ユーザー添付画像はコミットしない。
- `git add` はこのタスクで変更した対象ファイルのみに限定する。`git commit` はタスク末に1回行う。
- AI生成画像・合成画像は使わない。
- `CONNECTOR_CENTERLINE` の厳密な座標（始点 `(930.37,1120.89)`、赤X `(1019.25,1180.86)`、終点 `(1455,1212)`）・停留所・既存リング/トランクの制御点は変更しない。
- 既存テストの固定値・インターフェースを壊さない。新しい export は追加しない。

## Review Focus

- ベジェ合流区間の制御点が両端の接線と一致し、Chaikin 平滑化後も接続道路中心線から逸脱しすぎない（約2px以内）こと。
- 西行き・東行きの両方向で角度変化・ジャークの上限テストが合格すること（片方向だけの検証にならないこと）。
- 既存の道路/リボン内・建物非接触・最小曲率半径・ループ順序・停留所テストが維持されること。

---

### Task 1: 接続道路合流カーブの導入と回帰テスト

**Files:**
- Modify: `src/lib/sfcShuttleRoute.ts`
- Test: `src/lib/sfcShuttleRoute.test.ts`

**Interfaces:**
- Consumes: 既存の `BUS_ROUTE`, `BUS_ROUTE_LENGTH`, `pointAtLength`, `CONNECTOR_CENTERLINE`, `chaikinOpen`（同ファイル内）
- Produces: 変更後の `BUS_ROUTE`（export 名・型は不変）と、同ファイル内の `JUNCTION_BLEND_CONTROL_POINTS`

- [ ] **Step 1: 失敗する回帰テストを書く**

`src/lib/sfcShuttleRoute.test.ts` の `keeps curve radius at least 18px except the nursing turnaround seam` テストの直後に、次の2テストを追加する。

```ts
  it('junction into the connector changes heading smoothly on both passes', () => {
    const total = BUS_ROUTE_LENGTH
    const cruiseSpeed = 110
    const frameStep = cruiseSpeed / 60
    const headingAt = (s: number): number => {
      const ahead = pointAtLength(BUS_ROUTE, s + 14).point
      const behind = pointAtLength(BUS_ROUTE, s - 14).point
      return Math.atan2(ahead.y - behind.y, ahead.x - behind.x)
    }
    const deltaDeg = (a: number, b: number): number => {
      let d = ((a - b) * 180) / Math.PI
      while (d > 180) d -= 360
      while (d <= -180) d += 360
      return d
    }
    let maxStepDeg = 0
    let maxJerkDeg = 0
    let prevHeading: number | null = null
    let prevStep: number | null = null
    const frames = Math.floor(total / frameStep)
    for (let k = 0; k < frames; k++) {
      const s = k * frameStep
      const p = pointAtLength(BUS_ROUTE, s).point
      const inJunction = p.x >= 900 && p.x <= 1030 && p.y >= 1080 && p.y <= 1200
      if (!inJunction) {
        prevHeading = null
        prevStep = null
        continue
      }
      const heading = headingAt(s)
      if (prevHeading !== null) {
        const step = deltaDeg(heading, prevHeading)
        maxStepDeg = Math.max(maxStepDeg, Math.abs(step))
        if (prevStep !== null) maxJerkDeg = Math.max(maxJerkDeg, Math.abs(step - prevStep))
        prevStep = step
      }
      prevHeading = heading
    }
    expect(maxStepDeg).toBeLessThanOrEqual(0.8)
    expect(maxJerkDeg).toBeLessThanOrEqual(0.1)
  })

  it('junction blend keeps a wide turning radius at the connector merge', () => {
    const total = BUS_ROUTE_LENGTH
    const radiusAt = (s: number): number => {
      const a = pointAtLength(BUS_ROUTE, s - 9).point
      const b = pointAtLength(BUS_ROUTE, s).point
      const c = pointAtLength(BUS_ROUTE, s + 9).point
      const h1 = Math.atan2(b.y - a.y, b.x - a.x)
      const h2 = Math.atan2(c.y - b.y, c.x - b.x)
      let dh = Math.abs(h2 - h1)
      if (dh > Math.PI) dh = 2 * Math.PI - dh
      return dh < 1e-4 ? Number.POSITIVE_INFINITY : 18 / dh
    }
    let minR = Number.POSITIVE_INFINITY
    for (let s = 0; s < total; s += 1.5) {
      if (Math.min(s, total - s) < 32) continue
      const p = pointAtLength(BUS_ROUTE, s).point
      if (!(p.x > 900 && p.x < 1060 && p.y > 1080 && p.y < 1215)) continue
      minR = Math.min(minR, radiusAt(s))
    }
    expect(minR).toBeGreaterThanOrEqual(200)
  })
```

- [ ] **Step 2: テストが失敗することを確認する**

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts`
Expected: 追加した2テストが FAIL（修正前は maxStepDeg≈1.64、maxJerkDeg≈0.35、minR≈62）。

- [ ] **Step 3: `src/lib/sfcShuttleRoute.ts` を実装する**

1. 先頭コメントの走行ループ生成説明（15〜18行目付近）を、接続道路 `CONNECTOR_CENTERLINE[9]` から合流するベジェ曲線を使う内容へ更新する。
2. `ROAD97_APPROACH_CONTROL_POINTS` を先頭11点（`(838.877,979.994)` 〜 `(905,1092)`）に短縮し、コメントを「外周接続点→合流開始点（11点）」へ更新する。
3. その直後に次の定数とコメントを追加する（数値はこの通りに書く）:

```ts
/** 接続道路の進行角が最大となる合流頂点のインデックス（C[9] = 957.37, 1139.5245871321565）。 */
const CONNECTOR_MERGE_INDEX = 9

/**
 * 道路97アプローチから接続道路へ滑らかに合流する3次ベジェ曲線の密サンプル制御点（28点、弧長2.5px刻み）。
 * P0=(905,1092)（直前区間 (898,1083)→P0 の向き 52.125°）、
 * C1=(921.4885330465958,1113.1995424884803)、C2=(934.5623065914767,1122.7913374024743)、
 * P3=CONNECTOR_CENTERLINE[9]=(957.37,1139.5245871321565)（C[8]→C[9] の向き 36.266°）。
 * P3 で曲率が0になるよう C1 の長さを 26.85688596523358、C2 の長さを P0-P3 間距離の0.4倍に取る。
 */
const JUNCTION_BLEND_CONTROL_POINTS: readonly Point[] = [
  { x: 906.568, y: 1093.994 },
  { x: 908.158, y: 1095.97 },
  { x: 909.771, y: 1097.927 },
  { x: 911.408, y: 1099.863 },
  { x: 913.072, y: 1101.778 },
  { x: 914.762, y: 1103.669 },
  { x: 916.48, y: 1105.535 },
  { x: 918.225, y: 1107.374 },
  { x: 919.999, y: 1109.187 },
  { x: 921.801, y: 1110.972 },
  { x: 923.63, y: 1112.729 },
  { x: 925.485, y: 1114.458 },
  { x: 927.366, y: 1116.159 },
  { x: 929.271, y: 1117.834 },
  { x: 931.198, y: 1119.483 },
  { x: 933.145, y: 1121.108 },
  { x: 935.11, y: 1122.712 },
  { x: 937.091, y: 1124.296 },
  { x: 939.085, y: 1125.862 },
  { x: 941.092, y: 1127.414 },
  { x: 943.108, y: 1128.952 },
  { x: 945.132, y: 1130.48 },
  { x: 947.163, y: 1131.999 },
  { x: 949.199, y: 1133.512 },
  { x: 951.239, y: 1135.019 },
  { x: 953.281, y: 1136.523 },
  { x: 955.325, y: 1138.024 },
  { x: 957.37, y: 1139.5245871321565 },
]
```

4. `ROAD97_APPROACH_CENTERLINE` を次へ変更する:

```ts
const ROAD97_APPROACH_CENTERLINE: readonly Point[] = chaikinOpen(
  [...ROAD97_APPROACH_CONTROL_POINTS, ...JUNCTION_BLEND_CONTROL_POINTS],
  2,
)
```

5. `LOOP_CONTROL_POINTS` の接続道路部分を `CONNECTOR_MERGE_INDEX` 基準へ変更する:

```ts
const LOOP_CONTROL_POINTS: readonly Point[] = [
  ...[...CONNECTOR_CENTERLINE.slice(CONNECTOR_MERGE_INDEX)].reverse(),
  ...[...ROAD97_APPROACH_CENTERLINE].reverse().slice(1),
  ...RING_AND_TRUNK_CONTROL_POINTS,
  ...ROAD97_APPROACH_CENTERLINE,
  ...CONNECTOR_CENTERLINE.slice(CONNECTOR_MERGE_INDEX + 1),
]
```

6. `JUNCTION_BLEND_CONTROL_POINTS` の末尾は `CONNECTOR_CENTERLINE[CONNECTOR_MERGE_INDEX]` と同値（x=957.37, y=1139.5245871321565）であること、`LOOP_CONTROL_POINTS` のコメントを新しい構成へ更新する。既存の `ROAD97_APPROACH_CENTERLINE` のコメント（点数）も実態へ合わせる。

- [ ] **Step 4: テストを実行して合格を確認する**

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts src/lib/sfcShuttleBus.test.ts`
Expected: 両ファイル全テスト PASS（TDD の RED→GREEN を確認）。

- [ ] **Step 5: コミット**

```powershell
git add src/lib/sfcShuttleRoute.ts src/lib/sfcShuttleRoute.test.ts
git commit -m "fix(sfc-map): smooth shuttle junction into connector road"
```

## Final Verification（コントローラ実施）

- 全テスト `npm test -- --reporter=dot` と `npm run build` が成功すること。
- 最終全体レビューを実施し、対象ファイルのみコミット済みであること（無関係な未コミット変更が混入していないこと）を確認する。
- 設計書・実装計画書をコミットし、`main` へ push して GitHub Actions のデプロイ成功を確認する。
