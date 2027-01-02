# 年間計画スケジュール同期（一回きり強制反映）設計書

- 日付: 2027-01-02
- 種別: 小規模な変更

## 意図と理由

最新の学習スケジュールである年間計画（`src/data/annualPlan.ts` の `ANNUAL_PLAN_BOOKS`）が、ホーム・今日の計画・スケジュール画面に反映されていない。原因は期限の保存先が画面ごとに分かれていることにある。

- ホームの「学習スケジュール」は localStorage の保存スケジュール（`loadSchedule()` の `entry.deadline`）を表示する。コード内の `SCHEDULE` を更新しても、保存済みエントリのカスタム日付は残り続ける（既存の移行 `migrateOldDefaults` は旧デフォルトの完全一致のみ対象）。
- 参考書本体の期限・開始日は IndexedDB の `books` 側にあり、自動同期されない。
- 年間計画画面だけが `ANNUAL_PLAN_BOOKS` の静的データを直接表示するため、他画面と食い違う。

## 目標

- 年間計画の日付（`plannedStartDate` / `plannedEndDate`）を、保存済みの本と保存スケジュールの両方へ一度だけ強制反映し、すべての画面で最新のスケジュールが表示されるようにする。
- 反映後は従来通り、ユーザーが本・スケジュール画面で日付を編集できる（同期は二度と走らない）。

## 非目標

- 年間計画に含まれない本（LEAP、入門 英文解釈の技術70、大学入試問題集 ファイナル演習ポラリス2、カスタム本）の日付変更。これらは現行の保存値を維持する。
- 年間計画にあるが未登録の本の新規作成（登録は従来通りスケジュール画面の「適用」が担う）。
- 削除済みスケジュールエントリの復活。

## 制約

- 既存のポラリス2一回きり移行（`migratePolaris2DeadlineOnce`、期限 2027-01-02）は年間計画の値と同じ期限を設定するため、本同期に包含される。App での呼び出しは本同期に置き換える（関数とテストは残す）。
- localStorage が読めない環境では同期しない（多重更新防止を優先する既存方針に合わせる）。

## 進め方（採用案）

App 起動時に、画面を描画する前に一度だけ同期するゲートを置く。

1. `src/lib/annualPlanSync.ts` に `syncAnnualPlanScheduleOnce()` を新設する。
   - フラグキー `schedule-app-annual-plan-sync-v1` が存在すれば何もしない。
   - 対象本の特定: `book.catalogId === plan.id`、または `book.title === plan.title`（catalogId が無い旧データ向けのフォールバック）。
   - IndexedDB の `books` を対象本ごとに `startDate = plannedStartDate`、`deadline = plannedEndDate`、`updatedAt = now` で更新する。
   - localStorage の保存スケジュール（`schedule-app-schedule`）の各エントリを、catalogId 一致、または bookId 経由で対象本に解決できる場合に `startDate` / `deadline` を上書きする。`note` / `completed` は保持する。
   - 対象が0件でもフラグを立て、次回起動以降は実行しない。
2. `src/App.tsx` で起動時 effect により同期を完了させてから本体を描画する（失敗しても描画は継続する）。これにより各画面の `loadSchedule()` / `useBooks()` が同期後の値を読む。
3. テストを `src/lib/annualPlanSync.test.ts` に追加する。

## 却下した案

- `SCHEDULE`（全18冊）を正とする案: ポラリス2期限が 2026-10-10 に戻り、年間計画の 2027-01-02 と矛盾するため却下（ユーザー判断で年間計画を正と決定）。
- `loadSchedule()` 内で毎回年間計画へ寄せる案: ユーザーの手編集を毎回上書きしてしまい、編集機能が壊れるため却下。
- ポラリス2移行と同方式で画面マウント後に同期する案: マウント済み画面が古い表示のまま残るため却下。描画ゲートで確実に追随させる。
