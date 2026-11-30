# SFCキャンパスRPG 建物・HUD・視野の修正 設計書

- 日付: 2026-11-30
- 対象: SFCキャンパス2D RPG（`src/components/SfcCampusRpg.tsx`、`SfcCampusCanvas.tsx`、`src/lib/sfcCampusArt.ts` ほか）
- 状態: 承認済み

## 1. 目的と背景

ユーザーから次の6点が指摘された（添付スクリーンショット3枚）。

1. 建物が地面（緑）と混ざって食われ、歪んで見える。
2. ドアが建物に付いておらず浮いている。
3. 全体マップで建物に樹木が重なる。
4. HUDバーがキャラを覆い、キャラが見えない。
5. 地上・地下とも視野（ズーム）が狭い。
6. 地下でキャラがオブジェクトより大きい。

## 2. 根本原因

- **建物**: `drawBuildingBody` が `fillIn` で建物文字マスのみを塗る。トレース由来のマスクは穴・斜め欠けが多く（実測: bbox充填率 `S`=35%、`M`=71%、`T`=66%）、屋根・壁の内部に地面が透ける。輪郭もマス単位でギザギザになる。
- **ドア**: `drawEntrance` が bbox 下端中央（`b.x + b.w/2`）基準で、実際の壁の南端・入口マスと一致しない。
- **樹木**: `placeTrees` が中心セルしか建物判定せず、`drawTrees` が建物の後に描かれるため、樹冠半径（13〜28）が隣接建物マスへはみ出す。
- **HUD**: `hudInset = 110 / scene.zoom` の固定値。実測 HUD 高は屋外84px・屋内126px（フロア名行があるとさらに高い）。
- **ズーム**: `ZOOM=1.4`、`INTERIOR_ZOOM=1.7`。
- **屋内キャラ**: 一律 `0.75` 倍で、机（16×8）よりまだ大きい。

## 3. ゴール

1. 建物が整形された屋根・壁・窓を持つシルエットで描かれ、地面が透けない。
2. ドア・庇・階段が実際の壁の南端と入口位置に密着する。
3. 樹木・装飾が建物のフットプリントに重ならない。
4. HUD の実高を測り、キャラが常に HUD の下に隠れない。
5. 屋外・屋内とも視野を広げる。
6. 屋内（特に地下）でキャラを家具より小さく描く。

## 4. 非ゴール

- 図書館以外の建物の内部を作らない（Eで何も出さない既存挙動を維持）。
- EXP 計算を変えない（`seasonStore` が唯一の原資）。
- クエスト枠4件など既存挙動を変えない。
- 地形・道路・グリッドの形状そのものは作り直さない。

## 5. 設計

### 5.1 建物フットプリントの導出（`sfcCampusArt.ts`）

建物文字マスクから、行ごとの `left`/`right` 列を持つ `BuildingFootprint` を導出する。

```ts
type BuildingFootprint = {
  rows: { row: number; col0: number; col1: number }[]  // 建物文字が存在する行のみ
  minCol: number; maxCol: number; minRow: number; maxRow: number
}
```

- 行ごとに、その建物文字が現れる最小列・最大列を取り、その間を塗る。
- 斜め欠け・内部の穴は行スパンで埋まるため、屋根・壁が途切れない。
- 建物ごとに一度だけ計算してキャッシュする（`buildingFootprints()`）。

`drawBuildingBody` は `fillIn` の代わりに `fillFootprint(x, y, w, h)` を使う。これは指定矩形とフットプリント行スパンの交差だけを `fillRect` する。

### 5.2 ドアの位置（`drawEntrance`）

入口 x を含む列について、フットプリントの最も南の行を探し、その下端を壁の南端とする。

```
doorY = max over rows where col0 <= entranceCol <= col1 of (row + 1) * CAMPUS_CELL
```

扉・庇・階段はこの `doorY` に合わせて描く。入口マスがフットプリント外なら bbox 下端へフォールバックする。

### 5.3 樹木・装飾の配置（`placeTrees` / `drawProps`）

- `placeTrees` の採用条件に「樹冠円（中心 `(x, y)`、半径 `r*1.1`）が建物フットプリントの矩形群と交差しない」を追加する。
- 既存の「幹が草地」「3×3に道・建物・水がない」条件は維持する。
- これにより描画順に依存せず、樹冠が建物に重ならない。
- `drawProps` のベンチ・街灯は既存の `roadsideGrass()`（草地のみ）のままでよいが、建物フットプリントとの距離判定を追加する。

### 5.4 HUD 実高の計測（`SfcCampusRpg.tsx` / `SfcCampusCanvas.tsx`）

- HUD コンテナに `ref` を付け、`ResizeObserver` で高さ（CSS px）を取得する。
- `SfcCampusCanvas` に `hudHeight` prop を渡す。
- カメラ clamp は `hudInset = (hudHeight + 12) / scene.zoom` を使う。
- 初期値は屋外 96px、屋内 140px。計測後すぐ更新される。

### 5.5 ズーム（`sfcCampusMap.ts` / `sfcScene.ts`）

- `ZOOM: 1.4 → 1.1`
- `INTERIOR_ZOOM: 1.7 → 1.3`

### 5.6 屋内キャラの縮小（`SfcCampusCanvas.tsx`）

- `scene.isIndoor ? 0.75 : 1` を `scene.isIndoor ? interiorScale(scene.id) : 1` に変更。
- `mu-b1` は `0.5`、それ以外の屋内は `0.58` とする（地下をより小さく）。

## 6. テスト

- `sfcCampusArt.test.ts`:
  - 既存の「窓は南面壁の中」「花は草地のみ」「樹木は草地・道路/建物/水を避ける」を維持。
  - 新規: 全建物で、フットプリント行スパン内の各セルが建物文字であること。
  - 新規: 樹冠円が建物フットプリントと交差しないこと。
- `sfcCampusMovement.test.ts`: `clampCamera` の既存仕様は不変。
- 新規: `interiorScale('mu-b1') < interiorScale('mu-1f') < 1`。

## 7. アンチゴール

- 建物の内部に地面色（`grass*`）が 1px でも透ける。
- ドアが壁から浮く、または壁の外に完全に出る。
- 樹冠が建物の上に乗る。
- HUD 計測後もキャラが HUD の下に隠れる。
- 既存テスト・ビルドが壊れる。
