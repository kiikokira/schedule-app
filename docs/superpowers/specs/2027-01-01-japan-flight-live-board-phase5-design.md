# Japan Flight LIVE BOARD Phase 5 設計 — 実データ接続・安全性検証

## 目的
既存実装を維持しつつ、実際の航空データを安全に取得できる状態（サーバー側月80回ハードリミット、
サーバー管理の残数/リセット日表示、提供元更新時刻と取得時刻の区別）を整える。
APIキー・プロキシが未設定のため、実API取得検証は行わず DEMO のままにする。

## 確認した Aviationstack 仕様（2027-01時点）
- 無料枠: 100リクエスト/月、非商用、クレジットカード不要。超過は自動課金の対象になり得るため80回で自主停止。
- 無料で使える主なエンドポイント: `/v1/flights`（リアルタイム）、参照系（airports等）。
- 有料（Basic以上）: 履歴（`flight_date`）、`flight_schedules` / `flightsFuture`（将来便・時刻表）、`routes`。
- `/v1/flights` は `dep_iata=HND` / `arr_iata=HND` でフィルタ可。`limit` 最大100。ページングは `offset`（各ページ1リクエスト）。
- ゲート/ターミナルはレスポンスに含まれるが提供率は保証されない（null時はアプリで `—`）。
- 位置・高度・速度（`live`）は有料上位プランのみ（無料では null）。
- データ更新は30〜60秒遅延。`sourceUpdatedAt` に相当する documented フィールドは無いため null を表示（捏造しない）。

## 方式
### サーバー側（新規 `workers/flight-board-proxy/`）
- Cloudflare Worker + Durable Object（単一インスタンス `global`）で月間カウンタを原子的に管理。
- UTC 月（`YYYY-MM`）単位。上限 80（`HARD_MONTHLY_LIMIT = 80`）。
- `/flights?direction=departure|arrival&iata=HND`:
  - 入力検証、HNDのみ許可。
  - 上流呼び出し前にカウンタを1消費（失敗時も戻さない＝安全側、リトライなし）。残0なら 429 + quota を返し上流へ通信しない。
  - 上流 `aviationstack.com/v1/flights` に `access_key`(server secret), `dep_iata`/`arr_iata`=HND, `limit=100`。
  - 200: `{ data: payload.data, quota: { limit, used, remaining, resetAt, period } }`。失敗: 502等のJSON。
- `/quota`: 上流通信なしで残数・リセット日時を返す。
- Durable Object の単一インスタンス + `storage.transaction` で複数端末同時アクセスでも二重消費しない。
- 自動リトライなし。既存の `docs/flight-board-proxy.md` を実装コードに合わせて更新し、Vercel等の代替には
  同等の原子的ストアが必要と明記。

### クライアント側（既存構成を維持して拡張）
- `FlightDataProvider` に任意 `getQuota(signal?): Promise<ServerQuota | null>` を追加。
  プロバイダは `/quota` を取得（404等は null）。`/flights` 応答の `quota` も採用可能。
- クライアント側 `MONTHLY_LIMIT` を 80 に統一し、`resetAt`/次回リセット日計算ヘルパを追加。
- `useFlightBoard` に `serverQuota` / `quotaResetAt` を追加。LIVE時はマウント・更新後にサーバーquotaを取得し、
  サーバー値がある場合は表示と更新可否判定に優先使用（サーバーが最終権威）。429/エラー時は前回データ保持。
- ヘッダー: 月間残り（サーバー値があればサーバー基準と明示）/80、リセット日を表示。
  最終取得時刻とデータ提供元更新時刻を別々に表示（提供元時刻が無い場合は `—`）。
- DEMOデータの `sourceUpdatedAt` は `null` に修正（取得時刻を提供元更新時刻として捏造しない）。
- 自動更新は既定OFF維持（`VITE_FLIGHT_AUTO_REFRESH === '1'` のみ）。10分間隔設定は維持。
- 既存のテスト期待値（100→80等）を更新し、新規テストを追加。

## 非目標
- 外部サービス登録・APIキー取得・プロキシの実デプロイ
- 公式羽田サイトのスクレイピング/比較実データ取得（規約未確認のため）
- 有料プラン機能（将来便/履歴/位置）

## 検証
- サーバー quota ロジックの単体テスト（80上限、月リセット、同時/連続消費、カウント単位、429で上流未呼び出し）
- クライアント provider/hook/UI テスト、`npm run build`、既存 App テスト。
- 実API通信: キー/プロキシ未設定のため未実施（最終報告で明記）。
