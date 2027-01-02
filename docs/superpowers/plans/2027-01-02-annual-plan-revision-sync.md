# Annual Plan Revision + Sync v3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 年間計画をユーザーの新表に改訂し、全冊の保存期限・開始日を v3 一回きり同期で表の日付に揃える。

**Architecture:** `ANNUAL_PLAN_BOOKS` の日付改訂（解釈70・ファイナル演習を追加、除外リスト空化）→ `annualPlanSync.ts` に v3 関数（対象＝改訂後全冊＋LEAP特殊対象、フラグ `schedule-app-annual-plan-sync-v3`）→ App ゲートで v1→v2→v3 の順に実行。

**Tech Stack:** TypeScript / React 18 / Dexie / Vitest

**Spec:** `docs/superpowers/specs/2027-01-02-annual-plan-revision-sync-design.md`

## Global Constraints

- 日付の正はユーザーの表（Spec の期間表）。`src/data/schedule.ts` の `SCHEDULE` は変更しない。
- `EXCLUDED_PLAN_BOOK_IDS` は空リストにする。LEAP は `ANNUAL_PLAN_BOOKS` に追加しない。
- v1/v2 同期のフラグ・挙動は変えない。v3 の対象に LEAP 特殊対象（2027-01-02 〜 2028-02-05）を含む。
- 未登録本の新規作成・削除済みエントリ復活・カスタム本の変更はしない。`note` / `completed` は保持。
- 旧日付前提の既存テストは、改訂後の正しい前提で期待値を更新する（アサーションを弱めない）。

## Review Focus

- 改訂後の期間が表と1日単位で一致し、メインの連続性（前日の翌日から開始）に欠落・重なりが無いこと（Task 1 のテストで固定）。
- v3 実行後に全冊（LEAP含む）の本・保存エントリが表の日付になり、v1/v2 の旧値が残らないこと（Task 2/3 のテストで固定）。
- 年間計画画面・今日の学習目標が改訂後の期間で正しく本を選ぶこと（Task 1 のテスト更新で固定）。

---

### Task 1: 年間計画データの改訂

**Files:**
- Modify: `src/data/annualPlan.ts`
- Test: `src/data/annualPlan.test.ts`、`src/lib/annualPlan.test.ts`、`src/screens/AnnualPlanScreen.test.tsx`、`src/components/TodayStudyGoals.test.tsx`、`src/lib/annualPlanSync.test.ts`（期待値の日付更新のみ）

**Interfaces:**
- Produces: 改訂後の `ANNUAL_PLAN_BOOKS`（全15冊＋過去問2冊の構成は維持しつつ2冊追加で17冊）、`EXCLUDED_PLAN_BOOK_IDS = []`。`PREP_PHASE` / `PAST_EXAM_PHASE` は既存値のまま（表と一致）。

- [ ] **Step 1: Write the failing test**

`src/data/annualPlan.test.ts` の期間表テストを改訂後の期待値に更新する（メイン10冊の開始・終了、並行3冊、除外リスト空・解釈70とファイナル演習が `annualPlanBook()` で引けること）。まず現行コードで失敗することを確認する。

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/data/annualPlan.test.ts`
Expected: FAIL（旧日付のまま）

- [ ] **Step 3: Revise `src/data/annualPlan.ts`**

Spec の期間表どおりに日付を変更し、`nyumon-kaishaku-70`（main、2027-01-03〜2027-01-20）と `final-enshu-polaris-2`（main、2027-02-07〜2027-02-26）を追加する。新規2冊の seed（tracking/unitLabel/workItems/shortTitle）は `CATALOG` の実データ（totalPages等）と表の1日目標に沿って決め、判断をレポートに書く。`EXCLUDED_PLAN_BOOK_IDS` は空にする。`defineBook` の並び順は計画順（メイン→並行→過去問の既存構成に合わせ、メインの時系列位置に挿入）。

- [ ] **Step 4: Update affected existing tests and verify**

旧日付（例: The Rules 1 = 2027-01-04〜01-23）を前提にしたテストを、意図を保ったまま改訂後の代表日に差し替える: `src/lib/annualPlan.test.ts`、`src/screens/AnnualPlanScreen.test.tsx`、`src/components/TodayStudyGoals.test.tsx`、および `src/lib/annualPlanSync.test.ts` の期待値（The Rules 1 の日付等。v1/v2 の挙動テスト自体は変更しない）。

Run: `npm test`（全テスト）
Expected: PASS（この時点では App ゲートは v1/v2 のまま。LEAP の最終値は v2 の SCHEDULE 値のままであることを前提にテストが通ること）

- [ ] **Step 5: Commit** — しない（コントローラー）。

### Task 2: v3 同期ロジック

**Files:**
- Modify: `src/lib/annualPlanSync.ts`
- Test: `src/lib/annualPlanSync.test.ts`

**Interfaces:**
- Consumes: 改訂後の `ANNUAL_PLAN_BOOKS`（Task 1）。
- Produces: `export const ANNUAL_PLAN_SYNC_V3_KEY = 'schedule-app-annual-plan-sync-v3'`、`export async function syncAnnualPlanRevisionOnce(nowIso?: string): Promise<boolean>`。対象＝`ANNUAL_PLAN_BOOKS` 全冊（plannedStartDate/plannedEndDate）＋LEAP 特殊対象（catalogId `leap`、2027-01-02 〜 2028-02-05）。

- [ ] **Step 1: Write the failing test**

v3 の describe を追加する。最低限:

1. 解釈70（2027-01-03/2027-01-20）、ファイナル演習（2027-02-07/2027-02-26）、改訂後の The Rules 1（2027-01-21/2027-02-06）、速読英熟語（2027-01-04/2027-03-18）の本が表の日付に上書きされる。
2. LEAP の本・保存エントリが 2027-01-02/2028-02-05 になる。
3. 保存エントリも同期され `note` / `completed` を保持する。カスタム本・保存スケジュールが無い場合の扱いは v1/v2 と同じ（新規作成・既定固定化なし）。
4. フラグ後の手編集を二度と上書きしない。対象0件でもフラグが立つ。`getItem` 例外時は同期せずフラグなし。

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/annualPlanSync.test.ts`
Expected: FAIL（v3 関数が存在しない）

- [ ] **Step 3: Implement `syncAnnualPlanRevisionOnce`**

共有ヘルパーの対象リストに LEAP 特殊対象を加えた形で実装する。判定順・フラグ・検証作法は v1/v2 と同じ。既存の v1/v2 テストは無変更で緑を維持する。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/annualPlanSync.test.ts`
Expected: PASS（全件）

- [ ] **Step 5: Commit** — しない（コントローラー）。

### Task 3: App ゲートへの v3 配線と統合テスト更新

**Files:**
- Modify: `src/App.tsx`（ゲート effect で v2 の後に v3 を await）
- Test: `src/App.test.tsx`

**Interfaces:**
- Consumes: `syncAnnualPlanRevisionOnce`（Task 2）。
- Produces: 起動時に v1→v2→v3 の順で同期し、最終状態が改訂表の日付になる App。

- [ ] **Step 1: Write the failing test**

統合テストを追加・更新する: 古い日付の LEAP 本・解釈70本・Rules1本と古い保存エントリを仕込み、起動後に LEAP が 2028-02-05、解釈70が 2027-01-20、Rules1が 2027-02-06（いずれも表の日付）で表示・DB双方が更新されていることを確認する。既存の v2 用 LEAP テストは v3 後の最終値に合わせて更新する。

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/App.test.tsx`
Expected: FAIL（v3 未配線のため旧値が残る）

- [ ] **Step 3: Wire v3 into the gate**

既存 try 内、v2 の後に `await syncAnnualPlanRevisionOnce()` を追加する。fail-open は従来通り。

- [ ] **Step 4: Run tests and build**

Run: `npx vitest run src/App.test.tsx src/lib/annualPlanSync.test.ts` の後に `npm test`、続いて `npm run build`
Expected: 全 PASS / ビルド成功

- [ ] **Step 5: Commit** — しない（コントローラー）。
