# SFC キャンパス写真ギャラリー フォローアップ 実装計画

## 背景
- 本番（GitHub Pages `/schedule-app/`、Vite `base: './'`）で画像URLが `/images/sfc-campus/...` の絶対パスのため 404 となり「写真を読み込めませんでした」になる。ローカル（ルート配信）では再現しない。
- ユーザー要望: ギャラリーは画像だけにして見やすく（前へ・次へ・一時停止・カウンター等のオーバーレイを削除）。建物タップ時は対象建物をマップ画面の中央（モバイル縦はボトムシートを除いた領域の中央）へ移動。

## Task 1: ギャラリーの配信ベース相対URL化と画像のみ表示
- 対象: `src/lib/sfcCampusGallery.ts`, `src/lib/sfcCampusGallery.test.ts`, `src/components/SfcCampusGallery.tsx`, `SfcCampusGallery.css`, `SfcCampusGallery.test.tsx`
- `src` / `srcSet` を `import.meta.env.BASE_URL` 基準の相対URLにする（例: 本番 `./images/sfc-campus/...`、dev/test `/images/sfc-campus/...`）。既存の `resolveBaseRelativePhotoUrl` と同方針。`sizes="100vw"` 等は維持。
- UIは写真のみ: prev/nextボタン、一時停止/再生ボタン、カウンター、ドット、タイトル、下部スクリムを削除。自動切替（6秒・クロスフェード・循環）、スワイプ、ArrowLeft/Right/Home/End、ホバー/タッチ/フォーカス/非表示での一時停止、エラー表示、reduced-motion（フェードなし即時切替、自動切替は継続）は維持。
- 既存の reduced-motion の「初期一時停止」は再生ボタン削除に伴い廃止し、視差効果を減らす環境では「アニメーションなしで自動切替を継続」に変更する。
- テストを新仕様に更新。BASE_URL='./' で src/srcSet が './images/...' になる検証を含める。

## Task 2: 建物タップで中央寄せ
- 対象: `src/components/SfcFinal25DRpg.tsx`, `src/components/SfcFinal25DRpg.test.tsx`, `SfcFinal25DRpg.test.tsx`
- キャンバス/ラベルの建物選択時（onSelect）に `focusBuilding(bid, { bottomInset })` を呼ぶ。bottomInset は既存の `pickFromList` と同じ算出（モバイル縦はマップ高さ×0.44、それ以外0）。`pickFromList` と共通化する。
- 建物選択の既存挙動（パネル表示・選択ハイライト・ラベル）は維持。空白タップの選択解除は従来どおり。
- 統合テスト: ギャラリーが画像のみ（旧コントロールなし・画像あり）であること、既存の建物フォーカス系テストと合わせて回帰確認。

## Task 3: コントローラー検証・本番反映
- 全対象テスト・`npm run build`・本番相当（`/schedule-app/` サブパス）での画像表示確認・実ブラウザ確認・最終全体レビュー・push・Actions確認。
