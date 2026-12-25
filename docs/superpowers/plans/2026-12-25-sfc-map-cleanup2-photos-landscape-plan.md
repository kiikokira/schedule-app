# SFC 2.5Dマップ追加改善（写真表示・横向きパネル・キャラ/全体表示削除）

## Global Constraints
- 根拠（Phase 1証拠）: 建物写真URLは `/images/sfc-buildings/*.webp` 絶対パス。デプロイ先 `https://kiikokira.github.io/schedule-app/` ではルート直下が404、同ファイルはサブパス付きで200。vite base は `./`。
- `npm run build` 成功後にコミット。対象ファイルのみコミット。push はコントローラが origin/main へ cherry-pick で行い（ローカルmainは履歴が分岐しているため前回方式を踏襲）、デプロイworkflowの成功まで確認する。デプロイ失敗時の再実行は重複アーティファクトで再失敗するため、再実行ではなく新規空コミットで再デプロイすること。

## Task 1: 建物写真が表示されるようにする
- 原因: `src/lib/sfcBuildingMaster.json` の photo.url が `/images/...` 絶対パスで、サブパス配信（GitHub Pages `schedule-app/`）では404になる（全43棟で「画像を読み込めませんでした」）。
- 修正: `src/lib/sfcFinal25DData.ts` の `describeBuildingInfo` で photoUrl および photoGallery の各 url を、配信ベースに相対化する（`import.meta.env.BASE_URL` を前置し先頭 `/` を取り除く形。BASE_URL が `./` の場合は `./images/...`、テスト環境の `/` の場合は従来どおり `/images/...` になること）。master JSON 自体は変更しない。
- SfcFinal25D の範囲で他に絶対パス画像URLが無いか grep で確認し、あれば同じ規則で直す（Aerial/GSI等の他画面は対象外）。
- テスト: BASE_URL 前提で解決後URLが `/images/...` にならない（相対）ことを検証するテストを追加/更新する。既存の写真関連テスト（gallery/フォールバック等）が壊れないこと。全テスト通過。

## Task 2: 横向き時の建物説明パネルを見やすくする
- 現状: スマホ横向きではボトムシート（maxHeight 44%）が画面の大半を覆い、上部が切れて読みにくい（2枚目画像）。
- 修正: `SfcFinal25DRpg.tsx` で横向き（width>height のモバイル）を検出し（既存の resize リスナーに isLandscape を追加）、その場合はデスクトップ風の右側パネルにする: 右端配置・上下マージンあり・幅は min(320px, 44%) 程度・maxHeight はほぼ全面・overflowY auto。縦向きは現行ボトムシートのまま。
- `pickFromList` の bottomInset は横向きパネル時は 0 にする（一覧から選んだ建物がパネル下に隠れないように）。
- テスト: 横向きviewportでパネルが右側スタイル（bottomシートでない）になること、縦向きは従来どおりであること。

## Task 3: キャラ（プレイヤー）と「全体表示」ボタンを削除
- 全体表示ボタン（`sfc-final25d-fit`）をヘッダーから削除する。
- キャラ削除の裁定: コントローラへの `player` オプション渡し自体を止める（スプライトだけでなくスポーン・カメラ追随・キーボード移動・館内入退館もこの画面から消える地図ビューワー専用化）。`sfcFinal25DView.ts` のプレイヤーAPI・描画は変更しない（他経路/テストのため残す）。
- 付随整理: player state/refs、館内オーバーレイの描画条件（player不在では到達不可になるため描画自体を除去してよい）、`onPlayerChange`/`onInteractionChange` の受け取り、航空ボタンへの player 受け渡し（null渡しでよい）。死んだ import/state は削除側に寄せる。ただし `SfcFinal25DIndoorMap.tsx` 本体ファイルは削除しない。
- 初期カメラは全向きで fit になる（player不在のため intro 自動フォーカスなし）。ピンチアウトでも fit が下限。
- テスト: プレイヤー前提のテスト（スポーン/移動/Enter-E入退館/HUD捕捉/館内）は削除または「存在しないこと」へ置換する。全体表示ボタン不存在も確認。View単体のプレイヤーテストは無傷で通ること。

## 完了条件
- 対象テストと `npm run build` 成功。コミットは対象ファイルのみ。
- コントローラが origin/main へ cherry-pick push し、Deploy workflow の成功と配信チャンクの更新を確認する。
