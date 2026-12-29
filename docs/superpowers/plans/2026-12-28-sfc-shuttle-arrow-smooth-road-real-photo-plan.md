# SFC 2.5Dマップ シャトルバス 赤矢印追従・接続道路平滑化・実写真追加 実装計画

> 各タスクは fresh implementer → task review → 修正。最後に全体レビュー。設計は `docs/superpowers/specs/2026-12-28-sfc-shuttle-arrow-smooth-road-real-photo-design.md`。

## Task 1: 赤矢印追従と接続道路の平滑化（`sfcShuttleRoute`）

対象: `src/lib/sfcShuttleRoute.ts`, `src/lib/sfcShuttleRoute.test.ts`（必要なら `src/lib/sfcShuttleBus.test.ts` は確認のみ）

1. `ARROW_CONTROL_POINTS` を設計書の26点へ差し替え、`RING_AND_TRUNK_CONTROL_POINTS` から旧 `(566.9,680.2)`・`(597.8,688)`・`(628.7,695.8)` を削除してターゲット終点から `(659.7,703.5)` へ直接つなぐ。ファイル冒頭コメントも更新。
2. `CONNECTOR_WEST_CONTROL_POINTS` / `CONNECTOR_EAST_CONTROL_POINTS` と Chaikin 連結を廃止し、設計書の区分的5次多項式（C2 at red X）を約3px刻みでサンプルして `CONNECTOR_CENTERLINE` を生成。先頭 `(930.37,1120.89)`、赤X `(1019.25,1180.86)`、末尾 `(1455,1212)` を厳密に含む。`RED_X_INTERSECTION` は据え置き。ファイル冒頭コメント更新。
3. `sfcShuttleRoute.test.ts`:
   - 矢印テストをターゲット26点ベースへ更新（設計書の双方向偏差・範囲 `x 426〜616, y 540〜702`）。
   - 赤Xテストを「厳密な頂点」「BUS_ROUTE距離<0.01」へ更新し、index 27・91点固定を削除。
   - 接続道路の曲率半径下限100pxテストを追加。
   - 青線双方向≤2px、建物・水面非接触、全ルートが道路またはリボン内、停留所順・閉ループ・曲率18px以上は維持。
4. `npx vitest run src/lib/sfcShuttleRoute.test.ts src/lib/sfcShuttleBus.test.ts` を成功させる。

## Task 2: バス実写真アセットと写真メタデータ

対象: `src/assets/sfc-buildings/shuttle-bus-sokankan.webp`, `public/images/sfc-buildings/shuttle-bus-sokankan.webp`, `public/images/sfc-buildings/ATTRIBUTION.md`, `src/lib/sfcFinal25DData.ts`, `src/lib/sfcFinal25DData.test.ts`

1. 原画像 `https://www.k2.keio.ac.jp/interview/files/2025/3/22/Omae_web02.jpg` を取得（既に `C:\Users\temp_admin\AppData\Local\Temp\opencode\k2imgs\Omae_web02.jpg` に取得済み）。Pillowで800×533へ縮小しRGB WebP品質85で両ディレクトリへ保存。
2. `ATTRIBUTION.md` の冒頭説明を57点へ更新し、バス実写真の出典・権利状態（公式サイト掲載・権利留保・再利用条件未確認、ユーザー指示2026-12-28で追加、権利者許可は主張しない）を追記。
3. `describeShuttleBusInfo()` を設計書の値へ更新（`resolveBaseRelativePhotoUrl` を使う）。テスト更新。
4. `npx vitest run src/lib/sfcFinal25DData.test.ts` を成功させる。

## Task 3: バスパネルの写真表示と帰属表示

対象: `src/components/SfcFinal25DRpg.tsx`, `src/components/SfcFinal25DRpg.test.tsx`

1. バス写真の `data-image-type` を `shuttle_bus_photo` にする。バスパネルで画像キャプション下に `sfc-final25d-panel-photo-attribution` を表示する（既存建物パネルの表示・テストは変えない）。
2. シャトルパネルテストを実写真表示・src・alt・出典表示の検証へ更新。
3. `npx vitest run src/components/SfcFinal25DRpg.test.tsx` を成功させる。

## Task 4: 最終検証

- `npm test`（全テスト）と `npm run build`。
- 全体レビュー（設計・差分・テスト・未コミット対象の混入なし）。
- 対象ファイルのみコミットし `main` へ push、GitHub Actions デプロイ成功を確認。
