# SFC 2.5Dマップ現実感向上 実行計画

Spec: 添付プロンプト「SFC 2.5Dマップ現実感向上プロジェクト」（2027-01-02 ユーザー添付）
対象: スマホ/ホームの2.5Dマップ静的描画レイヤー `src/lib/sfcFinal25DArt.ts`（Canvas2D、データは `public/maps/sfc-final-2.5d.json`）

## Global Constraints（全タスク共通・仕様§8/§11/§13から転記）

- 建物・道路・鴨池・グラウンドの位置/回転/大きさ/形状を変更しない。建物の新規追加・削除なし。
- バスルート・バス停・方位・カメラ投影・マップ座標系・建物ラベル位置を変更しない。
- データJSON（`public/maps/sfc-final-2.5d.json`）は変更しない。描画側（Artレイヤー）の色・質感・陰影のみ変更。
- 画面構成（ヘッダー/タイトル/ボタン/写真スライドショー/コンパス）は変更しない。
- 確認できない道路標示・窓・屋上設備を架空で追加しない（仕様§3-3/§4-2/§4-3）。
- 外部テクスチャ画像の追加なし（ライセンス・容量・モバイル性能）。手続き的（プロシージャル）描画で質感を作る。
- 決定論的であること: 同じ入力に対して毎回同じ描画（Math.random不使用、シード付き疑似乱数）。
- 既存テスト（`src/lib/sfcFinal25DArt.test.ts` のFakeCtx）を壊さない。新規Canvas APIを使う場合はfeature-detectし、テストFakeCtxにスタブを追加する。
- 静的レイヤーはオフスクリーンキャッシュされるため、追加描画は数千ops以内に抑える。
- コミットは対象ファイルのみ。`npm run build` 成功後に `main` へプッシュ（AGENTS.md運用ルール）。

## Rulings（計画策定時のcontroller裁定）

1. 対象はCanvas2Dの2.5Dマップのみ。GLB/aerial/一人称シーン（Phase25-29でテクスチャ化済み・スマホではブロックされる）は対象外。
2. PBRマップはCanvas2Dに存在しないため、手続き的ノイズ/グラデーションで質感を模す。真のPBRはGLB側の既存作業としてParked。
3. 道路の白線・横断歩道等の新規標示は、位置の検証データが無いため追加しない（Parked）。代わりに既存fill familyのアスファルト/舗装質感と縁取りで区別する。
4. 樹木は2.5Dデータに樹木レイヤーが無い（green_areasのみ）ため、新規樹木は追加しない（Parked）。森林感は緑地の色ムラで表現。
5. 作業ブランチは `main`（AGENTS.md恒常指示による。プッシュ前の許可取り不要）。

## Task 1: 地面の質感（背景・芝生/緑地・運動施設・境界）

Files: `src/lib/sfcFinal25DArt.ts`, `src/lib/sfcFinal25DArt.test.ts`
- 背景（アイボリー一色）を、色ムラのある自然な地表トーンに置き換える（大きな弱いパッチ＋細かいspeckle）。基本色は現行 `#eceee2` 系から大きく逸脱しない。
- green_areas: 既存fillの上に、決定論的な多層speckle（明/暗の緑、土色、落ち葉色を少量）で質感を付け、shape内クリップ。均一緑にしない。色は現行 `#8fc79b` を±10%以内で変化。
- sports_facilities: 薄い質感speckleのみ。
- 地面境界: green_areas / sports_facilities の縁に半透明の暗いストローク（芝生と舗装の境界を自然に）。
- 既存drawFinal25DBaseの描画順序は維持。ラベル描画には触れない。
- テスト: 描画opsに複数の緑系fillが現れること、2回描いてopsが同一（決定論）、既存テスト全通過。

## Task 2: 道路・通路・水面の質感

Files: `src/lib/sfcFinal25DArt.ts`, `src/lib/sfcFinal25DArt.test.ts`
- roads: 既存fill family（`#fbfaf5` / `rgb(222,224,225)` / `rgb(186,226,248)`）ごとに、舗装/アスファルト質感speckle＋縁ストローク（縁石相当の薄い影）で「白い線」感を解消。色相は変えない（暗くしすぎない）。
- water（鴨池）: ベタ青をやめ、形状クリップした縦グラデーション（浅い水色→深い青緑）＋水際ストローク＋少量の波紋arc。アニメーションなし（静的キャッシュと整合）。
- SoKanKan接続道路（drawShuttleConnectorLayer）には触れない。
- テスト: roads描画で縁ストロークとspeckleが現れる、waterでグラデーション/複数階調のfillが現れる、決定論性、既存テスト全通過。

## Task 3: 建物のマテリアル感（外壁・屋根・帯）

Files: `src/lib/sfcFinal25DArt.ts`, `src/lib/sfcFinal25DArt.test.ts`
- 純粋関数 `shadeFinal25DColor(color, factor)` をexport（hex/rgb入力対応、factorで明度調整）。単体テストを追加。
- 建物ごとにbidのハッシュから決定的に ±5% 以内の色調ゆらぎを roof/wall/band に適用（8パレット一律感の緩和。ランダム色は禁止＝ハッシュ由来のみ）。
- 壁: 垂直グラデーション（上部明→下部暗）で陰影。グラデーションが使えない環境では単色fallback。
- 屋根: speckle質感＋内側パラペット相当の半透明ストローク。
- band: 既存band形状を活かし、わずかな暗色overlayでガラス帯の奥行き。窓の新規追加はしない。
- 形状・配置・影パスには触れない。テスト: shade関数の単体テスト、建物描画で複数階調が現れる、決定論性。

## Task 4: 接地・光の最終調整（建物基部の接触影）

Files: `src/lib/sfcFinal25DArt.ts`, `src/lib/sfcFinal25DArt.test.ts`
- 建物ごとに、壁の下端周辺に薄い接触影（AO相当）を描き、浮いて見えないようにする。既存shadowsレイヤーは維持し、濃すぎない（alpha控えめ）。
- 全体として白飛ばし感が無いことを確認（壁の最明部を現行色より明るくしない）。
- テスト: 接触影のopsが現れる、既存テスト全通過。

## Task 5: 最終検証・ビルド・プッシュ

- `npx vitest run src/lib/sfcFinal25DArt.test.ts src/lib/sfcFinal25DData.test.ts src/components/SfcFinal25DRpg.test.tsx` 等の関連テスト通過。
- `npm run build` 成功。
- 変更ファイルのみコミットし `main` へプッシュ。
- 完了報告（仕様§14形式）を作成。
