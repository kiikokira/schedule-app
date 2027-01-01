# Japan Flight LIVE BOARD 設計（短期版）

## 目的とスコープ
既存スケジュール管理アプリ（React 18 + Vite 5 + TypeScript, GitHub Pages 静的配信, PWA）に、
羽田空港（HND）の出発・到着便を表示する空港案内板風の独立ページを追加する。
既存画面・ルーティング・PWA・データ保存には手を入れない（`App.tsx` への最小の追加のみ）。

## 確定条件（指示書より）
- HND、出発/到着、国内/国際、日本語基本＋英語併記、Asia/Tokyo、iPhone/Android/PC
- 無料ソースのみ、有料契約・新規外部サービス登録は行わない
- 実在しない運航情報を LIVE として表示しない（DEMO / STALE / ERROR を明示）
- APIキーをフロントバンドルに含めない

## 調査結果
- `src/App.tsx` は `Route` ユニオン + `useState` による画面切替。`src/screens/` に画面が並ぶ。
- サーバー側（Cloudflare Workers / Vercel Functions / GitHub Actions API 等）は未整備。
- `vite-plugin-pwa` が precache と runtimeCaching を担当。
- Aviationstack 無料枠: 100リクエスト/月、リアルタイム便のみ。`timetable` は無料1回/60秒制限、
  位置・高度・速度（live）は有料上位プランのみ。CORS とキー秘匿のためブラウザ直叩きは不可。

## 方式
1. **データ層の分離**: `src/flightBoard/` に `types`, `utils`, `providers`, `services`, `hooks`, `components` を配置。
   `FlightDataProvider` インターフェースで `fetchDepartures` / `fetchArrivals` を抽象化。
2. **DEMO プロバイダ**: HND を模した架空サンプルデータ。全レコード `source: 'demo'`、画面に DEMO バッジ。
   LIVE へ切り替わった場合、DEMO データは一切マージしない。
3. **LIVE プロバイダ**: `VITE_FLIGHT_PROXY_URL`（公開URL・秘密ではない）が設定されている場合のみ有効。
   同一オリジン配下のプロキシ（例: `/api/flights`）に `direction` と `iata=HND` を渡す。
   プロキシ実装（Cloudflare Worker 等）は同梱サンプルを `docs/flight-board-proxy.md` に記載し、
   実キーは環境変数 `AVIATIONSTACK_API_KEY` でプロキシ側に保持する。
4. **正規化**: Aviationstack の `flights` レスポンスを `FlightRecord` に変換。snake_case フィールドのみ利用。
   取得不能値は null。便名+日付+出発/到着IATA から安定ID生成。`flight.iata` が空のものは除外。
   codeshared の重複は運航便（`flight.iata` がある主レコード）を優先して整理。
5. **ステータス**: API の `flight_status`（scheduled/active/landed/cancelled/incident/diverted）と
   時刻情報のみを根拠にマッピング。「搭乗中」などは明示情報がない限り表示しない。
   遅延は scheduled と estimated の差が正の時のみ算出。ゲート変更は前回スナップショットとの比較で
   両方確認できた場合のみ `gateChanged` を true にする。
6. **更新**: 時計用 1秒 interval とデータ取得を完全分離。表示中（`document.visibilityState === 'visible'`）
   かつページ表示中のみ、10分間隔で自動取得。単一の in-flight ガード。手動更新は 60 秒クールダウン。
   失敗時は前回成功データを保持し STALE/ERROR を表示。localStorage キャッシュ（TTL 30分表示用）。
   月間リクエスト概算（10分間隔×2方向 = 12/h → 展示利用 4h/日で約2,880/月）が無料枠を超えるため、
   **LIVE 既定は自動更新オフ（手動更新のみ）とし、自動更新は明示的に有効化された場合のみ**にする。
   これにより無料枠100回/月を超えない（1日1回×2方向×30日=60回）。枠超過防止カウンタを localStorage に保持。
7. **UI**: 黒基調・白文字・黄色強調・緑=正常/赤=欠航・遅延。PC は横長テーブル、スマホは横スクロールを
   基本とし列を詰め込まない。行更新時に短いハイライト。検索・便詳細モーダル。ヘッダーは1秒時計＋最终取得時刻。
8. **導線**: `app-header` に「羽田 LIVE BOARD」ボタンを追加し `route = { name: 'flight-board' }` へ。
   既存フッターや画面遷移は変更しない。

## 非目標
- 航空機位置マップの実装（データ構造のみ将来対応）
- 外部サービス登録・有料API契約・プロキシのデプロイ
- 既存画面のリデザイン

## 検証
- 単体テスト（正規化/ステータス/差分/重複/キャッシュ/フィルタ/画面/時計分離）
- `npm run build` と対象テスト、既存アプリ主要テストの回帰確認

## 未確定・要ユーザー操作
- プロキシの実デプロイと `AVIATIONSTACK_API_KEY` 設定（指示書により勝手に登録しない）
