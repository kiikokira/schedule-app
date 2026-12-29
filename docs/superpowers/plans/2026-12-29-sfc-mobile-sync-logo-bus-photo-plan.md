# SFC シャトルバス修正のスマホ反映・慶應ロゴ復旧・バス実写真差し替え 実装計画

> 各タスクは fresh implementer → task review → 修正。最後に全体レビュー。設計は `docs/superpowers/specs/2026-12-29-sfc-mobile-sync-logo-bus-photo-design.md`。作業ディレクトリは `C:\anki\スケジュール管理アプリ`（branch `main`）。

## Global Constraints

- 元からある無関係な未コミット変更（削除画像・`artifacts/3d/source_blender/world5_forest_source.blend`・`public/rpg/newworld.glb` 等）には触れない。`git reset/clean/stash/checkout` は禁止。
- `.superpowers/`・`artifacts/tmp-route-inspect/`・ユーザー添付画像 `src/o3072204815149224428.jpg`・`src/S__41492482.jpg` 等はコミットしない。
- `git add` は各タスクで変更した対象ファイルのみに限定する。`git commit` は各タスク末に1回行う。
- AI生成画像・合成画像は使用しない。バス写真は実写真。
- 既存のテスト環境では `virtual:pwa-register` が `test/setup.ts` でモックされている。新規テストはそれを踏まえて実装する。

## Task 1: PWA更新反映・ロゴprecache復旧・マップJSONキャッシュ更新

対象: `src/pwa.ts`, `src/pwa.test.ts`（新規）, `vite.config.ts`, `src/screens/HomeScreen.tsx`, `src/lib/sfcFinal25DData.ts`（`FINAL25D_DATA_VERSION` のみ）, `src/lib/sfcFinal25DData.test.ts`（バージョン検証のみ）

1. `vite.config.ts`: `VitePWA({...})` に `includeAssets: ['keiologo.png']` を追加する（他の設定は変えない）。
2. `src/screens/HomeScreen.tsx`: `hero-logo` の `src` を `./keiologo.png` から `` `${import.meta.env.BASE_URL}keiologo.png` `` へ変更する（他は変えない）。
3. `src/pwa.ts`:
   - `registerSW()` は `virtual:pwa-register` の `registerSW` を `immediate: true` と `onRegisteredSW(_swUrl, registration)` 付きで呼ぶ。`registration` が渡されたら更新監視をセットアップする。
   - 更新監視ロジックをテスト可能な関数として export する（例: `setupPwaUpdateMonitoring(registration, env?)`）。要件:
     - `document.addEventListener('visibilitychange', ...)`: `document.visibilityState === 'visible'` のときだけ `registration.update()` を呼ぶ。
     - `window.addEventListener('pageshow', ...)` と `window.addEventListener('online', ...)`: `registration.update()` を呼ぶ。
     - `registration.update()` の reject / 同期例外は握りつぶし、unhandled rejection やアプリ停止を起こさない。
     - `navigator.serviceWorker` が存在する環境では `controllerchange` を監視し、関数セットアップ時点で `navigator.serviceWorker.controller` が非 null だった場合のみ `reload()` を一度だけ呼ぶ（`reloaded` フラグで多重リロード防止）。初回インストール（controller が null）ではリロードしない。
     - `reload` や `window`/`document`/`navigator` 相当は引数で差し替え可能にして単体テストできるようにする。
4. `src/pwa.test.ts` を新規作成し、`virtual:pwa-register` のモックを使って次を検証する:
   - `registerSW()` が `immediate: true` と `onRegisteredSW` を渡し、登録された `registration.update` が呼ばれる経路が配線されていること。
   - 可視時の `visibilitychange`・`pageshow`・`online` で `update()` が呼ばれること。
   - 非表示（`visibilityState === 'hidden'`）の `visibilitychange` では呼ばれないこと。
   - `update()` が reject しても例外・unhandled rejection にならないこと。
   - controller が存在する状態での `controllerchange` で `reload` が1回だけ呼ばれること。
   - controller が null の初回インストール相当では `controllerchange` で `reload` が呼ばれないこと。
5. `src/lib/sfcFinal25DData.ts`: `FINAL25D_DATA_VERSION` を `'phase3c-final-20261229-shuttle-route'` に変更する。
6. `src/lib/sfcFinal25DData.test.ts`: `FINAL25D_DATA_VERSION` が `'phase3c-final-20261229-shuttle-route'` であることを検証するアサーションへ更新/追加する。
7. テスト実行: `npx vitest run src/pwa.test.ts src/screens/HomeScreen.test.tsx src/lib/sfcFinal25DData.test.ts` を成功させる。コミット前に `npx vitest run src/pwa.test.ts` を含む関連テストを再確認する。

## Task 2: バス実写真の差し替え・出典更新・テスト更新

対象: `src/assets/sfc-buildings/shuttle-bus-sokankan.webp`, `public/images/sfc-buildings/shuttle-bus-sokankan.webp`, `public/images/sfc-buildings/ATTRIBUTION.md`, `src/lib/sfcFinal25DData.ts`（`describeShuttleBusInfo` と JSDoc）, `src/lib/sfcFinal25DData.test.ts`, `src/components/SfcFinal25DRpg.test.tsx`

1. 原画像 `C:\anki\スケジュール管理アプリ\src\o3072204815149224428.jpg`（3072×2048 RGB JPEG）を Pillow で開き、800×533 へ縮小して RGB WebP（quality=85）として次の2パスへ保存する:
   - `src/assets/sfc-buildings/shuttle-bus-sokankan.webp`
   - `public/images/sfc-buildings/shuttle-bus-sokankan.webp`
   保存後に両ファイルの寸法（800×533）・モード（RGB）・同一内容であることを確認する。原画像はコミットしない。
2. `public/images/sfc-buildings/ATTRIBUTION.md`:
   - 冒頭の「2026-12-28（ユーザー指示）で追加したバス実写真1点」の項を、2026-12-29にユーザー提供写真へ差し替えた内容へ更新する（ファイル数57点は維持）。
   - 末尾の「2026-12-28 追加 バス実写真1点（ユーザー指示）」節を書き換え、次を明記する: ファイル `shuttle-bus-sokankan.webp`（2パス同一画像）、内容は白いローザ車両「鴨池 EXPRESS 急行」「SoKanKan」ロゴ・世302・神奈川中央交通表記の実在車両の実写真、著作者・出典はユーザー提供写真（原ファイル `src/o3072204815149224428.jpg`）、出典ページ・著作者・ライセンスは未確認、権利者許可は主張しない、ユーザー指示（2026-12-28）で差し替え、加工は800×533への縮小とRGB WebP（品質85）化のみでトリミング・合成・描画付加なし、AI生成・合成画像・手続き型画像は不使用。旧K2インタビュー記事URL・旧写真を現在の出典として残さない。節タイトルは `## 2026-12-29 差し替え バス実写真1点（ユーザー提供）` とする。
3. `src/lib/sfcFinal25DData.ts` の `describeShuttleBusInfo()`:
   - JSDoc をユーザー提供写真の実態へ更新し、旧K2記事の記述を削除する。
   - `shuttlePhotoSourceUrl` と旧K2 URL・旧出典文言を削除し、値を次へ変更する:
     - `photoAlt: '慶應義塾大学SFCの鴨池急行SoKanKan（急行バス）の実写真'`
     - `photoAttribution: 'ユーザー提供写真'`
     - `photoLicense: '権利状態未確認'`
     - `photoSourceUrl: null`
     - `officialPhotoPageUrl: null`
     - `sourceLinks: []`
   - その他（`photoMode: 'local_image'`, `photoUrl: resolveBaseRelativePhotoUrl('/images/sfc-buildings/shuttle-bus-sokankan.webp')`, `photoStatus: '写真あり（実写真）'`, `photoCategory: null`, `photoGallery: []`, `officialPhotoLinks: []`, `fields`・`lines` 等）は現状維持。
4. `src/lib/sfcFinal25DData.test.ts` の `describe('Task 3 shuttle bus info (describeShuttleBusInfo)', ...)` を上記の新しい値へ更新する（旧K2 URLの変数・sourceLinks の期待値を削除/変更）。
5. `src/components/SfcFinal25DRpg.test.tsx` のシャトルパネルテストで、`alt` を新しい文言へ、出典表示のアサーションを `ユーザー提供写真` と `権利状態未確認` の検証へ更新する。
6. テスト実行: `npx vitest run src/lib/sfcFinal25DData.test.ts src/components/SfcFinal25DRpg.test.tsx src/lib/sfcBuildingMaster.test.ts` を成功させる。

## Task 3: 最終検証（コントローラ実施）

- 全テスト `npm test -- --reporter=dot` と `npm run build` が成功すること。
- ビルド後の `dist/sw.js` に `keiologo.png` が precache されていること、`dist/assets` の新バス写真が差し替わっていることを確認する。
- 最終全体レビューを実施し、対象ファイルのみコミット済みであること（無関係な未コミット変更が混入していないこと）を確認する。
- `main` へ push し、GitHub Actions のデプロイ成功とライブ配信物（index.html / sw.js / 新バス写真 / keiologo.png）を確認する。
