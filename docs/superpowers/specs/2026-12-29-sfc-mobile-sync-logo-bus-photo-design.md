# SFC シャトルバス修正のスマホ反映・慶應ロゴ復旧・バス実写真差し替え 設計書

## 目的

2026-12-28 に実装・デプロイした SFC 2.5D マップのシャトルバス修正（赤矢印追従・南部接続道路の平滑化・バス実写真追加）がスマートフォンで反映されていない問題を直し、次の2点を追加で満たす。

1. ホーム画面上部の慶應ロゴがスマートフォンで表示されない状態を復旧する。
2. バス実写真をユーザー指定の実写真 `src/o3072204815149224428.jpg` に差し替える。

## 調査で確定した原因（systematic-debugging）

ライブ配信物（`index.html`・`sw.js`・`assets/sfcFinal25DModeBridge-*.js`・`keiologo.png`）は最新ビルドと一致しており、サーバー側のデプロイ漏れではない。スマホ側で古い表示・壊れたロゴが残る原因は次の3点。

1. **マップJSONのキャッシュキーが固定**: `loadFinal25DMapData()` は `${BASE_URL}maps/sfc-final-2.5d.json?v=${FINAL25D_DATA_VERSION}` を取得し、Service Worker の runtimeCaching（`gsi-maps`, `CacheFirst`）が URL 単位でキャッシュする。`sfc-final-2.5d.json` は 2026-12-26 に変更された（南部接続道路の旧ポリゴン削除）が `FINAL25D_DATA_VERSION` は `phase3c-final-20261224-official-orientation` のまま。端末に旧JSONが残ると、JSを更新しても古い道路形状が表示され続ける。
2. **PWAの更新チェックが初回ロード時のみ**: `src/pwa.ts` は `registerSW({ immediate: true })` のみ。`vite-plugin-pwa` の autoUpdate は「ページが生きている間に新SWの activated を検知したとき」はリロードするが、iOSのインストール済みPWAがバックグラウンドから復帰しただけではページの再読み込みも `registration.update()` も行われない。そのため修正済みJSチャンクへ切り替わらない。
3. **慶應ロゴが precache 対象外**: `public/keiologo.png` は `vite.config.ts` の `includeAssets` に含まれず、dist の `sw.js` の precache 一覧に存在しない。オフライン/キャッシュ済みシェルで起動するとロゴだけ取得に失敗し、壊れた画像アイコンになる。参照も `./keiologo.png` のハードコードで、配信ベース（`import.meta.env.BASE_URL`）を使っていない。

## 要件（受け入れ条件）

### 1. スマホへの更新反映とロゴ復旧

- `vite.config.ts` の `VitePWA` に `includeAssets: ['keiologo.png']` を追加し、`npm run build` 後の `dist/sw.js` の precache manifest に `keiologo.png` が含まれるようにする。
- `src/screens/HomeScreen.tsx` のロゴ `src` を `${import.meta.env.BASE_URL}keiologo.png` にする（`BASE_URL` は `./` なので解決結果は同じでも配信ベースに追従）。
- `src/pwa.ts` で `registerSW` の `onRegisteredSW` フックから更新監視を設定する。
  - `document` の `visibilitychange`（`visibilityState === 'visible'` のときのみ）、`window` の `pageshow`、`window` の `online` で `registration.update()` を呼ぶ。`update()` の reject は握りつぶしてアプリを壊さない。
  - `navigator.serviceWorker` の `controllerchange` を監視し、**セットアップ時点で既に controller が存在していた場合のみ**一度だけリロードする（初回インストール時の `clientsClaim` でリロードしない）。
  - テストしやすいように、更新監視のセットアップ関数を export し、リロード処理・window/document/navigator を差し替え可能にする（または同等のテスト可能な構造にする）。
  - 新規 `src/pwa.test.ts` で、可視時の `visibilitychange` / `pageshow` / `online` で `update()` が呼ばれること、非表示時は呼ばれないこと、controller ありの `controllerchange` で1回だけリロードされること、controller なし（初回）ではリロードされないこと、`update()` 失敗を無視することを検証する。
- `FINAL25D_DATA_VERSION` を `phase3c-final-20261229-shuttle-route` へ更新し、キャッシュ済み旧JSONを確実に置き換える。`src/lib/sfcFinal25DData.test.ts` に新バージョン値を検証するアサーションを追加する。
- `src/screens/HomeScreen.test.tsx` のロゴテストを維持（`src` に `keiologo.png` を含み、`alt` が `慶應義塾大学ロゴ`）。

### 2. バス実写真の差し替え

- 原画像: `C:\anki\スケジュール管理アプリ\src\o3072204815149224428.jpg`（3072×2048 RGB JPEG、白いローザ車両「鴨池 EXPRESS 急行」「SoKanKan」ロゴ・世302・神奈川中央交通表記の実在車両の実写真）。
- Pillow で 800×533 へ縮小し RGB WebP（品質85）化する。トリミング・合成・描画付加はしない。
- 次の2ファイルへ同一内容で保存する（パスは変更しない）:
  - `src/assets/sfc-buildings/shuttle-bus-sokankan.webp`
  - `public/images/sfc-buildings/shuttle-bus-sokankan.webp`
- `describeShuttleBusInfo()` を次の値へ更新する:
  - `photoMode: 'local_image'`
  - `photoUrl`: 従来どおり `resolveBaseRelativePhotoUrl('/images/sfc-buildings/shuttle-bus-sokankan.webp')`
  - `photoAlt: '慶應義塾大学SFCの鴨池急行SoKanKan（急行バス）の実写真'`
  - `photoStatus: '写真あり（実写真）'`
  - `photoCategory: null`
  - `photoAttribution: 'ユーザー提供写真'`
  - `photoLicense: '権利状態未確認'`
  - `photoSourceUrl: null`
  - `officialPhotoPageUrl: null`
  - `photoGallery: []`
  - `officialPhotoLinks: []`
  - `sourceLinks: []`
  - 関数の JSDoc コメントもユーザー提供写真の実態へ更新し、旧K2インタビュー記事の出典・権利表記を削除する。
- `public/images/sfc-buildings/ATTRIBUTION.md`:
  - 冒頭のバス実写真の説明（2026-12-28追加分）を、2026-12-29にユーザー提供写真へ差し替えた実態へ更新する（ファイル数57点は維持）。
  - 末尾の「2026-12-28 追加 バス実写真1点（ユーザー指示）」節を、ユーザー提供写真（原ファイル `src/o3072204815149224428.jpg`、著作者・出典ページ・ライセンスは未確認、権利者許可は主張しない、800×533 RGB WebP品質85、加工は縮小・WebP化のみ、AI生成・合成画像不使用）の内容へ書き換える。旧K2記事URL・K2写真を現在の出典として記載しない。
- テスト更新:
  - `src/lib/sfcFinal25DData.test.ts` の `describeShuttleBusInfo` テストを上記の値へ更新する。
  - `src/components/SfcFinal25DRpg.test.tsx` のシャトルパネルテストで `alt` と出典表示（`ユーザー提供写真` と `権利状態未確認`）を検証する。
  - 既存の `src/lib/sfcBuildingMaster.test.ts` はファイル名据え置きのため変更不要だが実行確認する。

## 制約

- 元からある無関係な未コミット変更（削除画像・`artifacts/3d/source_blender/world5_forest_source.blend`・`public/rpg/newworld.glb` 等）には触れない。`git reset/clean/stash/checkout` は禁止。
- `.superpowers/`・`artifacts/tmp-route-inspect/`・ユーザー添付画像 `src/o3072204815149224428.jpg`・`src/S__41492482.jpg` 等はコミットしない。
- AI生成画像・合成画像は使用しない。バス写真は実写真。
- 実装は fresh implementer → task review → 修正 → 最終全体レビュー。各タスクは対象ファイルのみコミットする。
- 全テスト成功と `npm run build` 成功後に `main` へ push し、GitHub Actions のデプロイ成功を確認する。
