# 残り参考書スケジュール同期 v2 設計書

- 日付: 2027-01-02
- 種別: 小規模な変更（前回 `2027-01-02-annual-plan-schedule-sync-design.md` のフォローアップ）

## 意図と理由

前回の年間計画同期は、年間計画（`ANNUAL_PLAN_BOOKS`）に含まれる本だけを対象とし、含まれない LEAP・入門 英文解釈の技術70・ファイナル演習ポラリス2 は保存日付のまま据え置いた。その後ユーザーから「参考書の期限が最新のスケジュールに置き換わっていないので最新の期限にして」と指示があり、対象外だった3冊も最新スケジュールへ揃えることになった。

## 目標

- 年間計画に無いが `SCHEDULE`（`src/data/schedule.ts`）にある3冊（`leap`、`nyumon-kaishaku-70`、`final-enshu-polaris-2`）の開始日・期限を、本（IndexedDB）と保存スケジュール（localStorage）の両方で `SCHEDULE` の値に一度だけ上書きする。
  - leap: 2026-10-06 〜 2026-10-25
  - nyumon-kaishaku-70: 2026-10-01 〜 2026-11-30
  - final-enshu-polaris-2: 2026-10-11 〜 2027-01-10
- 年間計画の本は v1 同期の値を維持する（`SCHEDULE` の値では上書きしない。例: ポラリス2は 2027-01-02 のまま）。

## 非目標

- カスタム本（カタログに無い本）の日付変更。
- 未登録の本の新規作成、削除済みエントリの復活。
- 期限切れの本への「今日からの再計算」などの自動延長（延長は既存の「期限切れを再調整」機能の担当）。

## 制約

- v1 同期（`syncAnnualPlanScheduleOnce`、フラグ `schedule-app-annual-plan-sync-v1`）の挙動は変えない。既存テストが緑のままであること。
- v2 は専用フラグ `schedule-app-schedule-sync-v2` で一度きり判定する。localStorage が読めない環境では同期しない。
- App の起動ゲート内で v1 の後に v2 を順に実行し、失敗しても描画を継続する（既存の fail-open を維持）。
- スケジュールエントリの `note` / `completed` は保持する。

## 進め方（採用案）

`src/lib/annualPlanSync.ts` に共有ヘルパーで対象リストを差し替えられる形に寄せ、v2 関数 `syncRemainingScheduleOnce(nowIso?): Promise<boolean>` を追加する。対象特定は v1 と同じ作法（catalogId 一致、欠落時はカタログタイトル一致フォールバック）で、対象は「`SCHEDULE` にあり `ANNUAL_PLAN_BOOKS` に無い catalogId」のエントリ。

## 却下した案

- v1 の対象に3冊の日付を混ぜてフラグを再利用する案: v1 フラグ設定済みの端末では二度と走らないため却下。
- 期限切れ分を今日基準で自動延長する案: 「最新スケジュールへの置き換え」とは別問題であり、既存の再調整機能と重複するため却下。
