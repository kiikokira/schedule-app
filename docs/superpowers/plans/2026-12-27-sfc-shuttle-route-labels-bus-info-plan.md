# SFC シャトルバス ルート修正・停留所ラベル・バス説明 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** シャトルバスの南部道路を青線＝赤X通過へ、南西側を赤矢印どおりへ修正し、2か所の停留所名を停車点の下に読みやすく表示し、バスタップで建物と同じ情報パネルにバス説明を表示する。

**Architecture:** Task 1 で `sfcShuttleRoute.ts` の接続道路・アプローチ・外周リング・SFC-IV停留所を差し替える。Task 2 で停留所ラベルを静的キャッシュから画面空間の最終ラベル層（`drawShuttleStopLabels`）へ移す。Task 3 でビューにバス当たり判定と `onSelectShuttle` を追加し、`SfcFinal25DRpg.tsx` に `selectedShuttle` とバス説明パネルを追加する。各タスクは前タスク完了後に順番に実行する。

**Tech Stack:** TypeScript, React, Vitest, Canvas2D, Vite build

**Spec:** `docs/superpowers/specs/2026-12-27-sfc-shuttle-route-labels-bus-info-design.md`

## Global Constraints

- 既存の無関係な未コミット変更を触らない。`git reset/clean/stash/checkout` 禁止。
- 対象ファイルのみ編集・コミットする。`artifacts/tmp-route-inspect/`・`.superpowers/`・無関係ファイルを含めない。
- 座標は設計座標（1655×1408）。`CONNECTOR_WIDTH = 18.82`、`RED_X_INTERSECTION = (1019.25, 1180.86)`。
- 仕様書の数値（WEST/EAST/APPROACH/ARROW、SFC-IV停留所、オフセット、説明文）をそのまま使う。数値をテストに合わせて緩めない。
- 既存の `onSelect(bid | null)` の契約は変えない（既存テストを壊さない）。
- ユーザー指定の実装フロー: fresh implementer → task review → 修正 → 最終全体レビュー → `npm test` / `npm run build` → 対象ファイルのみコミット → `main` push → GitHub Actions デプロイ確認。

## Review Focus

- 赤Xが接続道路の厳密な頂点で、バスルートも赤Xから0.01px未満にあること。青線偏差・矢印偏差が仕様内で、リボンが建物・水域に触れないこと。
- 新ルート全区間が既存道路またはリボン上にあり、曲率半径18px以上・停留所順・閉ループが維持されること。SFC-IV停留所が新ルート上の最近傍点であること。
- 停留所ラベルが建物・影より後に描かれ、デルタ館・本館は停車点の下（低倍率では最低 `fontPx+6` px 下）に表示され、静的キャッシュにラベルが残っていないこと。fills数が1340/2502のままであること。
- バスタップは GLB ready のときだけ有効で、44px以上のタップ領域を持ち、屋根・ラベルより優先されること。建物タップ・空タップ・ラベルタップの既存動作が変わらないこと。
- バス説明パネルが建物パネルと同一UIで表示され、建物選択・空タップ・閉じる・一覧選択で排他制御が正しく働くこと。未確認の運賃・時刻等を追加していないこと。

---

### Task 1: ルート・接続道路・アプローチ・SFC-IV停留所の差し替え

**Files:**
- Modify: `src/lib/sfcShuttleRoute.ts`
- Test: `src/lib/sfcShuttleRoute.test.ts`

**Interfaces:**
- Consumes: 既存の `chaikinOpen`, `routeLength`, `pointAtLength`, `buildRibbonPolygon`, 既存外周リング制御点。
- Produces: `CONNECTOR_CENTERLINE`（91点、赤Xをインデックス27に持つ）、`ROAD97_APPROACH_CENTERLINE`（内部56点）、`BUS_ROUTE`（1560点・閉ループ）、`SHUTTLE_STOPS`（`sfc-iv` を `(1251.508884973683, 1248.992647143612)` に更新）、`RED_X_INTERSECTION`（export してテストから参照可能にする）。

- [ ] **Step 1: 仕様書の数値でテストを先に更新し、失敗を確認する**

`src/lib/sfcShuttleRoute.test.ts`:
- import に `RED_X_INTERSECTION` を追加。
- 赤Xテストを追加: `CONNECTOR_CENTERLINE` が `RED_X_INTERSECTION` と完全一致する頂点を含み、`BUS_ROUTE` から赤Xまでの最短距離が `0.01` 未満。
- 青線テストを追加: 画像2から抽出した設計座標の代表サンプル（下記）について、各点から `CONNECTOR_CENTERLINE` への最短距離が `2px` 以下。接続道路側の全区間サンプル（x 932〜1255）から青線折れ線への最短距離も `2px` 以下。

```ts
const BLUE_LINE_SAMPLES = [
  { x: 930.3679671366708, y: 1120.8930719788364 },
  { x: 945.2114446750337, y: 1128.802834220689 },
  { x: 961.1151706089939, y: 1142.8720191606792 },
  { x: 977.0188965429539, y: 1155.0210003818252 },
  { x: 992.9226224769142, y: 1165.1020699057551 },
  { x: 1008.8263484108744, y: 1173.558351667586 },
  { x: 1019.4288323668479, y: 1180.6483346294708 },
  { x: 1035.3325583008082, y: 1190.9509661209595 },
  { x: 1056.537526212755, y: 1204.3554651582729 },
  { x: 1077.7424941247018, y: 1215.3227825524382 },
  { x: 1098.9474620366489, y: 1224.2591152439802 },
  { x: 1120.1524299485957, y: 1232.6415430166253 },
  { x: 1146.68, y: 1237.75 },
  { x: 1173.2, y: 1240.9 },
  { x: 1204.9, y: 1245.5 },
  { x: 1236.8, y: 1247.9 },
  { x: 1252.675, y: 1249.0875 },
]
```

  ※中間の青線サンプルは画像2抽出値（5px刻み64点）の近傍値を代表として使う。偏差上限は `2px`。
- 赤矢印テストを追加: ARROW 13点の折れ線をテスト内に定義し、矢印の描画範囲（x 440〜553, y 550〜675）の `BUS_ROUTE` 1px刻みサンプルから矢印折れ線への最大距離、および矢印13点から `BUS_ROUTE` への最大距離がそれぞれ `1.5px` 以下。矢印終端 `(553,666)` より先の `(566.9,680.2)` へ向かう区間は対象外。
- SFC-IVテスト: 停留所が `CONNECTOR_CENTERLINE` から `0.5px` 以内かつ、`pointAtLength(BUS_ROUTE, stopLengths[1]).point` と1e-6以内で一致すること（既存の stopLengths 検証でも担保）。公式予測点±60pxボックスは維持。
- 公開API・既存の不変条件（端点、建物・水域非接触、道路上、閉ループ、停留所順、周回順、曲率、道路グラフ接続）はそのまま維持する。

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts`
Expected: 新ルート・SFC-IV座標・赤X/青線/矢印の不一致で FAIL。

- [ ] **Step 2: `sfcShuttleRoute.ts` を実装する**

- 冒頭コメントを新設計（2026-12-27: 青線・赤X・赤矢印）へ更新。
- `export const RED_X_INTERSECTION: Point = { x: 1019.25, y: 1180.86 }` を追加。
- `CONNECTOR_CONTROL_POINTS`（17点）を廃止し、`CONNECTOR_WEST_CONTROL_POINTS`（7点、`RED_X_INTERSECTION` を最後に含む）と `CONNECTOR_EAST_CONTROL_POINTS`（16点、`RED_X_INTERSECTION` を先頭に含む）を定義。
- `CONNECTOR_CENTERLINE` を `[...chaikinOpen(CONNECTOR_WEST_CONTROL_POINTS, 2), ...chaikinOpen(CONNECTOR_EAST_CONTROL_POINTS, 2).slice(1)]` に変更（91点）。
- `ROAD97_APPROACH_CONTROL_POINTS` を仕様書の14点に変更（56点）。終端は `(915,1103) (922,1115) (930.37,1120.89)` とし、接続道路始端の接線にアプローチ終端の向きを合わせて接続部の曲率半径を約61pxに保つ（既存のバス曲率減速テスト対策）。
- `RING_AND_TRUNK_CONTROL_POINTS` の `(425.5,524.2)` と `(566.9,680.2)` の間を、`ARROW_CONTROL_POINTS`（13点、仕様書記載）へ差し替える。`(437.4,553.7)`〜`(537,669.6)` の旧8点を削除する。他の制御点は変更しない。
- `SHUTTLE_STOPS` の `sfc-iv` を `{ x: 1251.508884973683, y: 1248.992647143612 }` に更新。
- `LOOP_CONTROL_POINTS` の構成順はそのまま（新 `CONNECTOR_CENTERLINE`・アプローチ・リングを参照）。

- [ ] **Step 3: ルート・バステストを実行する**

Run: `npx vitest run src/lib/sfcShuttleRoute.test.ts src/lib/sfcShuttleBus.test.ts`
Expected: PASS。車体衝突0・曲率速度違反0・停留所訪問 `[0,1,2,3,0]` を確認。

---

### Task 2: 停留所ラベルを画面空間の最前面へ移動し、デルタ館・本館は停車点の下へ配置

**Files:**
- Modify: `src/lib/sfcFinal25DArt.ts`
- Modify: `src/lib/sfcFinal25DView.ts`
- Test: `src/lib/sfcFinal25DArt.test.ts`
- Test: `src/lib/sfcFinal25DView.test.ts`

**Interfaces:**
- Consumes: `SHUTTLE_STOPS`、`mapToCanvas`、`Final25DCamera`、`Final25DViewport`、既存 `FONT_STACK`。
- Produces: `drawShuttleStopLabels(ctx: CanvasRenderingContext2D, cam: Final25DCamera, viewport: Final25DViewport): void`（`sfcFinal25DArt.ts` から export）。`render()` の `drawFinal25DLabels(...)` 直後に呼ぶ。

- [ ] **Step 1: テストを更新・追加し、失敗を確認する**

`src/lib/sfcFinal25DArt.test.ts`:
- 既存「draws every shuttle stop marker and label centered on SHUTTLE_STOPS point (no offset)」を「drawFinal25DBase は停留所マーカー円のみを描き、ラベルは描かない」へ更新: `drawFinal25DBase(ctx, data, { showEquipment: false })` の `arc` が各停留所 `(point.x, point.y, 7)` と `(..., 4.5)`、合計8個。`fillText` に停留所ラベルが含まれないこと。
- `drawShuttleStopLabels` のテストを追加: `cam = { cx: 813, cy: 731, scale: 1.5, fitScale: 0.5 }`、`viewport = { width: 1600, height: 1200 }` で呼ぶ。
  - 4停留所すべてで `strokeText` と `fillText` が同座標に出る。`fillStyle === '#1f3d34'`、`strokeStyle === '#ffffff'`、`lineWidth === 3`、`font` が `700 ...px` でサイズ18px（クランプ上限）。
  - `delta` のラベル中心は `mapToCanvas` による停車点＋ `(0, 19*1.5)` と一致（画面距離が `fontPx+6` 以上あるため）。`main-hall` は `(0, 20*1.5)` 下。`nursing`/`sfc-iv` は停車点より上。
  - `cam.scale = 0.5` の低倍率では、`delta` のラベル中心 y が停車点画面 y + `fontPx + 6`（フォント13pxなら19px）より下になり、上方向の停留所は上に `fontPx + 6` 以上離れる。
- fills数テスト（1340 / 2502）は変更しない。

`src/lib/sfcFinal25DView.test.ts`:
- 既存「bakes the connector road ribbon only ... and stop markers into drawFinal25DBase」のラベル検証を更新: `drawFinal25DBase` の textOps に停留所ラベルが含まれず、リボン＋マーカーは残る。
- コントローラの描画テストを追加: ready な GLB で `setupController` 後、`h.textOps`（`SoKanKan` 除外の fillTexts）に4停留所のラベルがそれぞれ1回以上含まれ、同じ `textOps` 配列内で建物ラベルより後（インデックスが大きい）に描かれる。座標は `drawShuttleStopLabels` と同じ（`mapToCanvas` と `cam.scale` から計算）で、`delta` が停車点画面 y より下、`main-hall` が下にあること。

Run: `npx vitest run src/lib/sfcFinal25DArt.test.ts src/lib/sfcFinal25DView.test.ts`
Expected: ラベルが静的レイヤーに残っている・画面空間に出ない・位置が違うため FAIL。

- [ ] **Step 2: `sfcFinal25DArt.ts` を実装する**

- `drawShuttleConnectorLayer` から `ctx.font` 以降のラベル描画を削除し、マーカー円（外側リング7px・内側4.5px）のみ残す。不要になった `SHUTTLE_STOP_LABEL_FILL` は `drawShuttleStopLabels` 用に残す。
- 定数を追加:
  - `SHUTTLE_STOP_LABEL_BASE_PX = 13`、`SHUTTLE_STOP_LABEL_MIN_PX = 13`、`SHUTTLE_STOP_LABEL_MAX_PX = 18`
  - `SHUTTLE_STOP_LABEL_OFFSETS: Record<ShuttleStopId, { x: number; y: number }>` = `nursing {x:0,y:-16}`, `sfc-iv {x:0,y:-16}`, `main-hall {x:0,y:20}`, `delta {x:0,y:19}`
  - `SHUTTLE_STOP_LABEL_MIN_GAP = 6`（最低画面距離 `fontPx + 6`）
- `export function shuttleStopLabelFontSizePx(cam)`（任意）または内部関数で `Math.max(13, Math.min(18, 13 * cam.scale))`。
- `export function drawShuttleStopLabels(ctx, cam, viewport)`:
  - 各 stop について `fontPx` を算出。
  - `stopScreen = mapToCanvas(cam, viewport, stop.point)`、`base = mapToCanvas(cam, viewport, { x: stop.point.x + off.x, y: stop.point.y + off.y })`。
  - `minDy = fontPx + SHUTTLE_STOP_LABEL_MIN_GAP`。`off.y > 0` なら `sy = Math.max(base.y, stopScreen.y + minDy)`、`off.y < 0` なら `sy = Math.min(base.y, stopScreen.y - minDy)`、`off.x === 0` なので `sx = base.x`。
  - `ctx.save()`、`ctx.font = '700 ' + fontPx + 'px ' + FONT_STACK`、`ctx.textAlign='center'`、`ctx.textBaseline='middle'`、`ctx.lineJoin='round'`、`ctx.lineWidth=3`、`ctx.strokeStyle='#ffffff'`、`ctx.fillStyle='#1f3d34'`。`strokeText` が関数なら先に描き、`fillText` を描く。`ctx.restore()`。
- 既存の `drawFinal25DBase` の fills 数・順序は変えない。

- [ ] **Step 3: `sfcFinal25DView.ts` に組み込む**

- import に `drawShuttleStopLabels` を追加。
- `render()` の `lastPlacedLabels = drawFinal25DLabels(...)` の直後に `drawShuttleStopLabels(ctx, cam, viewport)` を呼ぶ。

- [ ] **Step 4: 対象テストを実行する**

Run: `npx vitest run src/lib/sfcFinal25DArt.test.ts src/lib/sfcFinal25DView.test.ts`
Expected: PASS。

---

### Task 3: バスタップ判定と建物共通のバス説明パネル

**Files:**
- Modify: `src/lib/sfcFinal25DData.ts`
- Modify: `src/lib/sfcFinal25DView.ts`
- Modify: `src/components/SfcFinal25DRpg.tsx`
- Test: `src/lib/sfcFinal25DData.test.ts`
- Test: `src/lib/sfcFinal25DView.test.ts`
- Test: `src/components/SfcFinal25DRpg.test.tsx`

**Interfaces:**
- Consumes: `SHUTTLE_STOPS`、`shuttleGlbDrawRect`、`SHUTTLE_BUS_WIDTH`、`mapToCanvas`、`Final25DBuildingInfo`。
- Produces: `describeShuttleBusInfo(): Final25DBuildingInfo`（`sfcFinal25DData.ts`）、`Final25DViewOptions.onSelectShuttle?: () => void`、コンポーネントの `selectedShuttle` と `data-selection-kind` 付き情報パネル。

- [ ] **Step 1: テストを追加し、失敗を確認する**

`src/lib/sfcFinal25DView.test.ts`:
- `LabelViewOptions` に `onSelectShuttle?: () => void` を追加し、`setupController` から `createFinal25DViewController` へ渡す。`ControllerHarness` に `onSelectShuttle: ReturnType<typeof vi.fn>` を追加（デフォルトは `vi.fn()`）。
- バスタップテストを追加（`stubReducedMotion(true)` で看護停留所に静止、ready な fake GLB）:
  - バススプライト中心の画面座標（`shuttleGlbDrawRect` → `mapToCanvas`）をタップ → `onSelect` が `null` で1回、`onSelectShuttle` が1回呼ばれる。
  - 矩形中心から22px以内（44pxタップ領域の端）でも当たる。中心から縦に23px以上離れた点では当たらない。
  - GLB が `loading` のときはバス位置をタップしても `onSelectShuttle` が呼ばれない。
  - バス位置に建物の屋根が重なるような合成ケース（またはバス矩形内で屋根が当たる点を探索）でも、バスが優先される。難しければ「矩形内タップで `onSelect` が建物IDで呼ばれず `null`」を確認する。
- 既存の建物選択・ラベル・空白タップのテストは変更せず PASS を維持する。

`src/lib/sfcFinal25DData.test.ts`:
- `describeShuttleBusInfo()` のテストを追加: `title === '鴨池急行 SoKanKan'`、`statusLabel === '構内シャトルバス'`、`hasInformationPanel === true`、`photoMode === 'no_photo'`、`photoUrl === null`。`fields` のラベル順が `['概要','運行経路','停留所']`、値が仕様書の文言と一致（運行経路・停留所は `SHUTTLE_STOPS` と整合）。`lines` が `fields` と一致。

`src/components/SfcFinal25DRpg.test.tsx`:
- テストを追加:
  - `controllerCreateOptions.at(-1).onSelectShuttle` が関数として渡されている。
  - `act(() => { (controllerCreateOptions.at(-1) as { onSelectShuttle: () => void }).onSelectShuttle() })` で `sfc-final25d-panel` が表示され、タイトルが `鴨池急行 SoKanKan`、`data-selection-kind="shuttle"`、ステータス `構内シャトルバス`、説明リストに「概要」「運行経路」「停留所」があり、運行経路が `看護医療学部 → SFC-IV → 本館 → デルタ館 → 看護医療学部`、写真枠に「写真なし」、閉じるボタンが44px。`getByRole('dialog', { name: '施設情報' })` がパネル。
  - 閉じるボタンでパネルが消える。
  - バスパネル表示中に一覧から建物（例: `B080`）を選ぶと、`data-selection-kind="building"` の建物パネルへ切り替わり、タイトルが建物名になる（バスパネルは残らない）。
  - 建物パネル表示中に `onSelectShuttle` を呼ぶとバスパネルへ切り替わる。

Run: `npx vitest run src/lib/sfcFinal25DView.test.ts src/lib/sfcFinal25DData.test.ts src/components/SfcFinal25DRpg.test.tsx`
Expected: 新API・パネル未実装のため FAIL。

- [ ] **Step 2: `sfcFinal25DData.ts` に `describeShuttleBusInfo` を実装する**

- `import { SHUTTLE_STOPS } from './sfcShuttleRoute'` を追加（循環importがないことを確認）。
- `export function describeShuttleBusInfo(): Final25DBuildingInfo` を追加。仕様書の値で `fields: Final25DBuildingField[]` を作り、`lines: fields.map((f) => `${f.label}: ${f.value}`)`。写真関連は `photoMode: 'no_photo'`、`photoUrl: null`、`photoAlt: 'バス写真なし'`、`photoStatus: '写真なし'`、その他写真メタは `null`/空配列、`facilityId: null`、`entityCategory: 'unknown'`、`entityCategoryLabel: categoryLabelOf('unknown')`、`sourceLinks: []`、`officialPhotoLinks: []`、`photoGallery: []`。

- [ ] **Step 3: `sfcFinal25DView.ts` にバスタップを実装する**

- import に `shuttleGlbDrawRect` と `mapToCanvas` を追加。
- `Final25DViewOptions` に `onSelectShuttle?: () => void` を追加。
- バス当たり判定ヘルパー（内部）:
  ```ts
  function isPointOnShuttle(p: Point): boolean {
    if (shuttleGlbRenderer.getState().state !== 'ready') return false
    const r = shuttleGlbDrawRect(shuttleSnapshot.point, shuttleSnapshot.angle, SHUTTLE_BUS_WIDTH, 1)
    const tl = mapToCanvas(cam, viewport, { x: r.destX, y: r.destY })
    const br = mapToCanvas(cam, viewport, { x: r.destX + r.destW, y: r.destY + r.destH })
    const cx = (tl.x + br.x) / 2
    const cy = (tl.y + br.y) / 2
    const halfW = Math.max((br.x - tl.x) / 2, 22)
    const halfH = Math.max((br.y - tl.y) / 2, 22)
    return Math.abs(p.x - cx) <= halfW && Math.abs(p.y - cy) <= halfH
  }
  ```
- `selectAt(p, shuttleHit = isPointOnShuttle(p))` の先頭で `if (shuttleHit) { options.onSelect(null); options.onSelectShuttle?.(); return }`。それ以降の屋根・ラベル・空白処理は変更しない。タッチ操作の `handleTap` は280ms遅延の前に `const shuttleHitAtTap = isPointOnShuttle(p)` を確定し、遅延後の `selectAt(p, shuttleHitAtTap)` へ渡す（遅延中のバス移動で当たり判定が外れないようにする）。
- 描画・カメラ・ラベル処理は Task 2 のまま維持する。

- [ ] **Step 4: `SfcFinal25DRpg.tsx` にバス選択状態とパネルを実装する**

- `const [selectedShuttle, setSelectedShuttle] = useState(false)` を追加。データ再読込 effect（`setSelectedBid(null)` の箇所）で `setSelectedShuttle(false)`。
- `onSelect` コールバック: `setSelectedBid(bid); setSelectedShuttle(false)`。`onSelectShuttle: () => { setSelectedBid(null); setSelectedShuttle(true) }` を `createFinal25DViewController` に渡す。
- `selectedInfo` を `selectedBuilding ? describeBuildingInfo(selectedBuilding) : selectedShuttle ? describeShuttleBusInfo() : null` に変更（`useMemo` 依存も更新）。
- 横向きパネル: `landscapePanelEpisode = (selectedBid ?? (selectedShuttle ? 'shuttle' : null)) && isLandscapeMobile && !prefersReducedMotion ? (selectedBid ?? 'shuttle') : null`。入場 effect の条件も `!selectedBid && !selectedShuttle` に更新。`handleClosePanel` は `setSelectedBid(null); setSelectedShuttle(false)`。`pickFromList` は `setSelectedShuttle(false)` を追加。
- `refreshLabels` effect の依存配列へ `selectedShuttle` を追加。
- パネル条件を `selectedInfo?.hasInformationPanel ? (...)` に変更し、`data-selection-kind={selectedShuttle ? 'shuttle' : 'building'}` を追加。`<BuildingPanelPhoto key={selectedBuilding?.bid ?? (selectedShuttle ? 'shuttle' : '')} info={selectedInfo} />`。
- 写真なしのバスでも `BuildingPanelPhoto` が「写真なし」を表示するため専用分岐は不要。建物パネルの既存表示・テストを壊さない。

- [ ] **Step 5: 対象テストを実行する**

Run: `npx vitest run src/lib/sfcFinal25DView.test.ts src/lib/sfcFinal25DData.test.ts src/components/SfcFinal25DRpg.test.tsx`
Expected: PASS。

---

### Task 4: 全体検証・最終レビュー・コミット・デプロイ確認

**Files:**
- Review only（問題があれば各タスクの所有ファイルを修正）。

- [ ] **Step 1: 全テストとビルド**

Run: `npm test`
Expected: 全テスト PASS。

Run: `npm run build`
Expected: `tsc -b && vite build` 成功。

- [ ] **Step 2: 最終全体レビュー**

`git diff add460a -- <対象ファイル>` を Review Focus と仕様書へ照合する。fresh なレビュー担当へ最終全体レビューを依頼し、Critical / Important が残らないことを確認する。

- [ ] **Step 3: 対象ファイルのみコミットして main へ push**

`git status --short` で無関係な変更が混ざっていないことを確認し、仕様書・計画・対象ソース・対象テストのみ `git add` してコミットする。`git push origin main` 後、GitHub Actions の Deploy to GitHub Pages が成功したことを確認する。
