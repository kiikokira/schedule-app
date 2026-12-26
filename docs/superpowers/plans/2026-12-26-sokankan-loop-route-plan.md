# SoKanKan周回ルート化・曲がり改善 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** SoKanKanバスのルートを構内外周を一方向に一周する閉ループへ変更し、道路上・建物非干渉を保ちつつ曲率に応じた減速で曲がりを自然にする。

**Architecture:** `src/lib/sfcShuttleRoute.ts` に解析確定の新接続道路中心線と周回制御点を埋め込み、Chaikin平滑化で `BUS_ROUTE` を生成する。`src/lib/sfcShuttleBus.ts` は単一ループ4停留所の停車と、ルートから事前計算した曲率速度上限（先読み減速）を追加する。描画・地図JSON・GLBは無変更。

**Tech Stack:** TypeScript, Vitest, Canvas 2D（既存構成）

**Spec:** `docs/superpowers/specs/2026-12-26-sokankan-loop-route-design.md`（確定座標: `docs/superpowers/specs/2026-12-26-sokankan-loop-route-geometry.md`）

## Global Constraints

- `public/maps/sfc-final-2.5d.json`、既存道路形状、建物データ、GLB、描画コードは変更しない。
- 既存テストの削除・緩和禁止。`CONNECTOR_CENTERLINE[2]` 前提のグラフテストは点包含による幾何的特定へ更新する。
- 対象ファイルのみ `git add`。既存の未コミット・未追跡ファイルには触れない。
- 定数維持: 巡航110px/s、加減速度55px/s²、最大旋回速度2.2rad/s、停車2.5s、車幅18.82px、車長43.29px。
- 座標は設計座標（1655x1408）。`Point` は `src/lib/sfcFinal25DProjection.ts` の型。

## Review Focus

- 看護停留所（s=0/L）の往復継ぎ目で、到着前に進行方向が反転しないこと（`smoothedAngleAt` は到着まで東向き、停車中に西向きへ旋回）。
- 曲率速度上限がカーブ手前から加速度上限内で効き、1/60sステップの速度変化が5px/s未満に収まること。
- 実走行モーションの `point`/`angle` から作った車体矩形が建物フットプリントと交差しないこと（停車中の看護折り返し回転を含む）。
- 停留所 `stopLengths` が単調増加し、`pointAtLength(BUS_ROUTE, stopLengths[i])` が停留所座標と1e-6以内で一致すること。
- 接続道路リボンが道路97・279・291と接触し、道路グラフが看護側〜本キャンパス側で到達可能なこと。

---

### Task 1: 周回ルート形状・接続道路・停留所

**Files:**
- Modify: `src/lib/sfcShuttleRoute.ts`
- Modify: `src/lib/sfcShuttleRoute.test.ts`

**Interfaces:**
- Consumes: `docs/superpowers/specs/2026-12-26-sokankan-loop-route-geometry.md` の2配列。
- Produces: `CONNECTOR_CENTERLINE`（43点）, `LOOP_CONTROL_POINTS`（175点、非exportでよい）, `BUS_ROUTE`（Chaikin 2回で704点、closed）, `SHUTTLE_STOPS`（nursing (1490,1042.2), sfc-iv (1235.200843,1019.294336), main-hall (818.124204,622.401035), delta (638.939894,271.246311)）。`CONNECTOR_JUNCTION`, `JUNCTION_RADIUS`, `CONNECTOR_WIDTH`, `stopLengths`, `pointAtLength`, `routeLength`, `buildRibbonPolygon`, `buildJunctionPolygon` は契約不変。

- [ ] **Step 1: ルートテストを新仕様に更新・追加（先に失敗させる）**

`src/lib/sfcShuttleRoute.test.ts`:
- 「road polygon graph connects...」の `const idx279 = roadIndexContaining(CONNECTOR_CENTERLINE[2])` を、`CONNECTOR_CENTERLINE` 内で `pointInRings` を満たす点を探索する形へ変更:
  ```ts
  const idx279 = roadIndexContaining(
    CONNECTOR_CENTERLINE.find((p) => roadRings.some((rings) => pointInRings(p, rings)) &&
      roadRings.findIndex((r) => pointInRings(p, r)) === 279) ?? CONNECTOR_CENTERLINE[0],
  )
  ```
  簡潔には `const p279 = CONNECTOR_CENTERLINE.find((p) => pointInRings(p, roadRings[279]))` とし `expect(p279).toBeDefined()`、`expect(roadIndexContaining(p279!)).toBe(279)`、`idx97` は従来どおり `CONNECTOR_CENTERLINE[0]`。ネガティブコントロールと `reachable` は維持。
- 新テストを追加:
  ```ts
  it('bus drives the outer loop in arrow order (sfc-iv -> east -> north/main-hall -> delta -> west -> south)', () => {
    const pts = sampleCenterline(BUS_ROUTE, 2)
    const arcNear = (x: number, y: number) => {
      let best = Number.POSITIVE_INFINITY, bestS = 0, acc = 0
      for (let i = 0; i < pts.length; i++) {
        if (i > 0) acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
        const dd = Math.hypot(pts[i].x - x, pts[i].y - y)
        if (dd < best) { best = dd; bestS = acc }
      }
      return { best, s: bestS }
    }
    const order = [
      [1235.2, 1019.3],  // sfc-iv
      [818.12, 622.4],   // main-hall (east side)
      [853.6, 451.8],    // ring east
      [638.94, 271.25],  // delta (north side, x~639)
      [532, 262.6],      // ring north-west
      [401, 367.7],      // ring west
      [537, 669.6],      // ring south
    ]
    const s = order.map(([x, y]) => arcNear(x, y))
    for (const r of s) expect(r.best).toBeLessThanOrEqual(15)
    for (let i = 1; i < s.length; i++) expect(s[i].s).toBeGreaterThan(s[i - 1].s)
  })

  it('keeps curve radius at least 18px except the nursing turnaround seam', () => {
    const total = BUS_ROUTE_LENGTH
    const step = 3
    const cnt = Math.floor(total / step)
    // s から ±9px の3点の進行角変化から曲率半径を計算（曲率≈0なら∞）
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
    for (let k = 0; k < cnt; k++) {
      const s = k * step
      if (Math.min(s, total - s) < 32) continue
      minR = Math.min(minR, radiusAt(s))
    }
    expect(minR).toBeGreaterThanOrEqual(18)
  })
  ```
- 既存の停留所・ループ・リボン・グラフ・接続道路テストはそのまま残す。

- [ ] **Step 2: テストを実行して失敗を確認**

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts`
Expected: 新ルートテストが失敗（現行ルートは周回順・半径・グラフindexが不一致）。

- [ ] **Step 3: `src/lib/sfcShuttleRoute.ts` を実装**

- ヘッダーコメントを新方針（外周一方向ループ、接続道路西端R24合流、既存道路・JSON不変）に更新。
- `SHUTTLE_STOPS` の `main-hall` を `{ x: 818.124204, y: 622.401035 }`、`delta` を `{ x: 638.939894, y: 271.246311 }`、`sfc-iv` を `{ x: 1235.200843, y: 1019.294336 }` に近傍へ変更（nursing は現行）。実装値は `pointAtLength` によるスナップ座標（丸め差最大約5e-4px、1e-6一致のため）。
- `CONNECTOR_CENTERLINE` を geometry doc の43点配列に差し替え。コメントで「西端R24合流＋R20フィレット、先頭=道路97内部、末尾=道路291内部」を明記。
- `OUTBOUND_ROUTE` を削除し、`LOOP_CONTROL_POINTS`（geometry docの175点、非export）と以下を追加:
  ```ts
  function chaikinOpen(pts: readonly Point[], iterations = 2): Point[] {
    let out: Point[] = pts.map((p) => ({ ...p }))
    for (let it = 0; it < iterations; it++) {
      const next: Point[] = [out[0]]
      for (let i = 0; i < out.length - 1; i++) {
        const a = out[i]
        const b = out[i + 1]
        next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y })
        next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y })
      }
      next.push(out[out.length - 1])
      out = next
    }
    return out
  }
  const LOOP_CLOSED_CONTROL: readonly Point[] = [...LOOP_CONTROL_POINTS, LOOP_CONTROL_POINTS[0]]
  export const BUS_ROUTE: readonly Point[] = chaikinOpen(LOOP_CLOSED_CONTROL, 2)
  ```
  `BUS_ROUTE` は末尾=先頭 (1490,1042.2) の閉ループ（704点）。既存コメントを「外周一方向ループ」に更新。

- [ ] **Step 4: テスト実行**

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts`
Expected: PASS（全件）。停留所の `pointAtLength` 一致が1e-6を超える場合は停留所座標を解析値（9桁）のまま再確認する。

- [ ] **Step 5: コミット**

```powershell
git add src/lib/sfcShuttleRoute.ts src/lib/sfcShuttleRoute.test.ts docs/superpowers/specs/2026-12-26-sokankan-loop-route-design.md docs/superpowers/specs/2026-12-26-sokankan-loop-route-geometry.md docs/superpowers/plans/2026-12-26-sokankan-loop-route-plan.md
git commit -m "feat(sfc-map): SoKanKanルートを構内外周の一方向ループへ変更"
```

---

### Task 2: 単一ループ停車と曲率減速

**Files:**
- Modify: `src/lib/sfcShuttleBus.ts`
- Modify: `src/lib/sfcShuttleBus.test.ts`

**Interfaces:**
- Consumes: Task 1 の `BUS_ROUTE`（closed、704点）, `BUS_ROUTE_LENGTH`, `stopLengths`（4要素、単調増加）。
- Produces: `SHUTTLE_CURVE_SPEED_FACTOR = 1.8`（export）。`createShuttleMotion` の型・オプション・`ShuttleMotionSnapshot` は不変。停車は `stopLengths` のみ（復路ミラー廃止）。

- [ ] **Step 1: バスモーションテストを単一ループ仕様へ更新・追加（先に失敗させる）**

`src/lib/sfcShuttleBus.test.ts`:
- `expectedLoopStopLengths()` を単一ループ4停留所へ:
  ```ts
  function expectedLoopStopLengths(): number[] {
    const wrap = (s: number) => ((s % BUS_ROUTE_LENGTH) + BUS_ROUTE_LENGTH) % BUS_ROUTE_LENGTH
    return stopLengths.map(wrap).sort((a, b) => a - b)
  }
  ```
- 停車順テスト: タイトルを `visits the four loop stops once each in official order, ~2.5s each` に変更。`expect(loopStops).toHaveLength(4)`、各 `stopLengths[i]` 一致（`loopStops[0]`≈`stopLengths[0]`=0 は wrap により 0）。シミュレーションは `dwellStops.length >= 5` で終了、`expect(dwellStops.map((d) => d.stopIndex)).toEqual([0, 1, 2, 3, 0])`。コメントを「看護→SFC-IV→本館→デルタ→看護の5回停車」に更新。ループ末の看護は `wrapped` が 0 に一致する既存ロジックで `stopIndex=0` になること。
- 減速テスト: タイトルから `(incl. return leg)` を外し、4停留所すべてで速度0・停留所位置一致・`maxDecelStep < 5` を維持。
- 新テストを追加:
  ```ts
  it('keeps moving bus footprint clear of every building and slows for curves', () => {
    // 1) 実走行モーション（1/60s）で車体矩形が全建物フットプリントと交差しない。
    // 2) 走行中の速度が曲率半径から求めた上限 2.2*R を超えない（余裕 +2px/s）。
    //    曲率半径はテスト内で BUS_ROUTE を3px刻みサンプルし、±9pxの進行角変化から算出（s=0付近32pxは折り返しのため除外）。
    // 3) 1周に必要な停車（5回）をすべて訪問する（最大400秒）。
  })
  ```
  実装詳細（テスト内）:
  - 建物フットプリントは `mapRaw` から `validateFinal25DMapData` + `frameRings` + `planeToScreen` で既存 `sfcShuttleRoute.test.ts` と同じ手法で取得。矩形-ポリゴン交差は「矩形頂点のポリゴン内包」「ポリゴン頂点の矩形内包」「辺同士の交差」で判定。車体矩形は `SHUTTLE_BUS_WIDTH`/`SHUTTLE_BUS_LENGTH` と `r.point`/`r.angle` から4隅を計算。
  - `createShuttleMotion()`（既定 dwell 2.5s）で `t=0..400`、`DT=1/60` 更新。`r.state !== 'dwell'` かつ `r.speed > 1` のスナップショットで判定（停車中の看護折り返し回転は現行踏襲のため対象外。既定dwellでは走行中衝突0・速度超過0を確認）。
  - 曲率半径: `BUS_ROUTE` を3px刻みで `pointAtLength` サンプルし、各点 s で `s-9`,`s`,`s+9` の3点の進行角差 `dh`（絶対値、π超は2π-dh）から `R = 18 / dh`（`dh < 1e-4` は無限大）。`speed <= 2.2 * R + 2` を確認。
  - 建物交差が見つかった場合は該当位置と建物IDを `expect(...).toEqual([])` の差分で特定できるよう配列に集める。

- [ ] **Step 2: テストを実行して失敗を確認**

Run: `npx vitest run src/lib/sfcShuttleBus.test.ts`
Expected: 停車順（6停留所/7停車前提）や曲率テストが失敗。

- [ ] **Step 3: `src/lib/sfcShuttleBus.ts` を実装**

- export 追加: `export const SHUTTLE_CURVE_SPEED_FACTOR = 1.8`（`SHUTTLE_MAX_TURN_RATE=2.2` に対する旋回追従の余裕。曲率速度上限 `v = 1.8 * R`）。
- モジュールスコープで曲率速度上限テーブルを事前計算:
  - `CURVE_SAMPLE_STEP_PX = 3`
  - `m = Math.max(4, Math.floor(BUS_ROUTE_LENGTH / CURVE_SAMPLE_STEP_PX))`、`ds = BUS_ROUTE_LENGTH / m`
  - `sample[k] = pointAtLength(BUS_ROUTE, k * ds).point`
  - 各 k で `a=sample[(k-3+m)%m]`, `b=sample[k]`, `c=sample[(k+3)%m]` の進行角差 `dh`（[0,π]）→ `R = (6*ds)/dh`（`dh<1e-5` は `Infinity`）
  - `R` を ±3サンプル（7点）移動平均で平滑化
  - `min(k, m-k)*ds < 32` のサンプルは `R=Infinity`（看護折り返し例外）
  - `limit[k] = Math.min(SHUTTLE_CRUISE_SPEED, SHUTTLE_CURVE_SPEED_FACTOR * R_smooth[k])`
  - 後方パス2周で先読み減速: `for (pass=0; pass<2; pass++) for (k=m-1; k>=0; k--) limit[k] = Math.min(limit[k], Math.sqrt(limit[(k+1)%m]^2 + 2*SHUTTLE_ACCELERATION*ds))`
  - テーブルはオプション（`cruiseSpeed`/`acceleration`）に依存しない基準値で作り、`step` 内で `cap = Math.min(cruiseSpeed, limit[idx], limit[(idx+1)%m])`（`idx = Math.floor(s / ds) % m`）として巡航/加減速オプションに追従させる。
- 停車列: 復路ミラー生成を削除し、`stopLengths` を wrap・昇順・重複排除した4停留所のみ:
  ```ts
  const stops: number[] = []
  for (const rawStop of [...stopLengths].sort((a, b) => a - b)) {
    const stop = wrapLength(rawStop)
    if (stops.length === 0 || forwardDistance(stops[stops.length - 1], stop) > 1e-6) stops.push(stop)
  }
  ```
  注: 看護は `stopLengths[0]` が 0 なので `stops[0]=0`。`createShuttleMotion` の開始処理（`startS=0` で dwell 開始）はそのまま成立。
- `step(h)` の速度:
  - 既存の `phaseSpeed` 計算後、`const cap = Math.max(0, Math.min(cruiseSpeed, curveLimitAt(s)))` を算出。
  - `let targetSpeed = Math.min(phaseSpeed, cap)`。速度変化を加速度上限内に収める:
    ```ts
    if (targetSpeed < speed) speed = Math.max(targetSpeed, speed - acceleration * h)
    else speed = Math.min(targetSpeed, speed + acceleration * h)
    ```
  - `const dsStep = speed * h` とし、到着スナップ判定（`dsStep >= remaining || remaining - dsStep < 0.05`）と `legTraveled += dsStep; s = wrapLength(s + dsStep)` に置き換える。
- ヘッダー/`createShuttleMotion` のコメントを「単一ループ4停留所（看護→SFC-IV→本館→デルタ→看護）、曲率に応じた先読み減速」に更新。
- 描画コード（`drawShuttleBus` 以降）は無変更。

- [ ] **Step 4: テスト実行**

Run: `npx vitest run src/lib/sfcShuttleBus.test.ts`
Expected: PASS（全件）。曲率テストで速度超過が出る場合は `curveLimitAt` の補間・テーブル平滑化幅を確認し、`SHUTTLE_CURVE_SPEED_FACTOR` は下げずに（1.8のまま）テーブルで上限を守る。

- [ ] **Step 5: コミット**

```powershell
git add src/lib/sfcShuttleBus.ts src/lib/sfcShuttleBus.test.ts
git commit -m "feat(sfc-map): SoKanKanを単一ループ停車と曲率減速へ対応"
```

---

### Task 3: 全体回帰・ビルド確認

**Files:** 変更なし（検証のみ）

- [ ] **Step 1: 関連テストと全テスト実行**

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts src/lib/sfcShuttleBus.test.ts src/lib/sfcFinal25DArt.test.ts src/lib/sfcFinal25DView.test.ts src/lib/sfcFinal25DProjection.test.ts`
Run: `npm test -- --run`（またはプロジェクトの全テストコマンド）
Expected: 全件PASS。失敗がある場合は既存テストを削除・緩和せず原因を修正。

- [ ] **Step 2: ビルド**

Run: `npm run build`
Expected: 成功。

- [ ] **Step 3: 実画面確認（ヘッドレスChrome、開発サーバー）**

Run: 開発サーバー起動→ヘッドレスChromeでSFC 2.5Dマップを開き、バスが新ルート上（接続道路西端のなめらかな合流、構内外周、赤囲み旧経路を通らない）を走ることをスクリーンショットで確認。モバイル390×844でも確認。確認画像はレポート用に残す（リポジトリにはコミットしない）。

- [ ] **Step 4: mainへマージ・プッシュ**

`git status` で対象外の変更がコミットに含まれないことを確認し、mainブランチへ（必要なら origin/main 起点の作業ブランチから main へ fast-forward）コミットを乗せて `git push origin main`。GitHub Actionsのデプロイ完了を確認する。
