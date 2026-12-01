# SFCキャンパス理想図再現 v2 — 実装計画

日付: 2026-12-01
設計: `docs/superpowers/specs/2026-12-01-campus-ideal-v2-design.md`
ベース: `60c2967`

## Task 1: グリッド生成の作り直し

- `scripts/build-campus-grid.mjs` を300×210へ拡張。
- 26頂点の閉じた環状路、25建物の複数矩形、池、グラウンド、森を明示座標で描く。
- 建物入口から環状路までDijkstraで接続し、道路が1連結成分であることを生成時に検証。
- 生成物 `src/lib/sfcCampusGrid.ts` を更新（並木道・鴨池・スポーン座標を含む）。

## Task 2: 描画と全体マップ

- `src/lib/sfcCampusArt.ts`: 森を濃緑、グラウンドを明るい芝、テニスコートを青緑に変更。
- `src/lib/sfcCampusLabels.ts`: ラベルを拡大（建物20px・エリア32px）。
- `src/components/SfcCampusFullMap.tsx`: 既定幅900px、拡大/縮小ボタンと横スクロール。
- `src/lib/sfcCampusMap.ts`: エリアラベルと看護医療の説明を新配置へ更新。

## Task 3: テストと検証

- 次元・許可文字・環状路・非矩形建物・拡大ボタンのテストを更新。
- `npx vitest run` 全件、`npm run build`、ブラウザで全体マップを目視確認。
- 対象ファイルのみコミットし `main` へプッシュ。
