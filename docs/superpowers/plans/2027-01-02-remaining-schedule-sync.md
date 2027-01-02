# Remaining Schedule Sync v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 年間計画に含まれない3冊（LEAP／入門 英文解釈の技術70／ファイナル演習ポラリス2）の開始日・期限を `SCHEDULE` の最新値に一度だけ同期し、年間計画の本は v1 の値を維持する。

**Architecture:** `src/lib/annualPlanSync.ts` に v2 関数 `syncRemainingScheduleOnce` を追加（フラグ `schedule-app-schedule-sync-v2`）。対象は `SCHEDULE` にあり `ANNUAL_PLAN_BOOKS` に無い catalogId のエントリで、本と保存スケジュールエントリの両方を v1 と同じ作法で更新する。App 起動ゲートで v1 の後に順に実行する。

**Tech Stack:** TypeScript / React 18 / Dexie (IndexedDB) / Vitest + fake-indexeddb

**Spec:** `docs/superpowers/specs/2027-01-02-remaining-schedule-sync-design.md`

## Global Constraints

- 正となる日付は `src/data/schedule.ts` の `SCHEDULE` のみ（対象3冊分）。`SCHEDULE` 自体は変更しない。
- 年間計画の本は v2 で一切変更しない（フラグ・本・保存エントリとも）。
- 未登録の本を新規作成しない。削除済みエントリを復活させない。カスタム本は変更しない。
- v1 同期（`syncAnnualPlanScheduleOnce`）の挙動と既存テストを変えない。
- localStorage が読めない環境では同期せずフラグも立てない。

## Review Focus

- v2 実行後に年間計画の本・保存エントリが `SCHEDULE` 値に巻き戻らないこと（Task 1 のテストで固定）。
- フラグ設定後の手編集が二度と上書きされないこと（Task 1 のテストで固定）。
- 保存スケジュールが無い／壊れている場合に既定 `SCHEDULE` を固定化しないこと（Task 1 のテストで固定）。
- v1 と v2 の両方が走る起動順序で、どちらか片方が例外でも描画が始まること（Task 2 で固定）。

---

### Task 1: 残り3冊の同期ロジック `syncRemainingScheduleOnce`

**Files:**
- Modify: `src/lib/annualPlanSync.ts`
- Test: `src/lib/annualPlanSync.test.ts`（既存ファイルに describe を追加）

**Interfaces:**
- Consumes: `SCHEDULE`（`src/data/schedule.ts`）、`ANNUAL_PLAN_BOOKS`（`src/data/annualPlan.ts`）、`CATALOG`（`src/data/catalog.ts`、タイトルフォールバック用）、`db.books`、`loadSchedule` / `saveSchedule`（`src/data/scheduleStore.ts`）。
- Produces: `export const REMAINING_SCHEDULE_SYNC_KEY = 'schedule-app-schedule-sync-v2'`、`export async function syncRemainingScheduleOnce(nowIso?: string): Promise<boolean>`（本またはエントリを変更したら `true`）。

- [ ] **Step 1: Write the failing test**

`src/lib/annualPlanSync.test.ts` に v2 の describe を追加する。最低限:

1. catalogId 一致の leap／nyumon-kaishaku-70／final-enshu-polaris-2 の本が `SCHEDULE` の日付（leap `2026-10-06`/`2026-10-25`、入門 `2026-10-01`/`2026-11-30`、ファイナル演習 `2026-10-11`/`2027-01-10`）に上書きされ、`updatedAt` は渡した `nowIso`、他フィールド不変。
2. 年間計画の本（例: ポラリス2、期限 `2027-01-02`）は v2 で変更されない（本・保存エントリとも）。
3. catalogId が無いがタイトルがカタログタイトルと一致する leap の本も上書きされる。カスタム本は不変。
4. 保存スケジュールの catalogId エントリ（leap 等）が `SCHEDULE` 値になり `note` / `completed` を保持する。年間計画エントリは不変。
5. フラグ設定後は手編集を二度と上書きしない（戻り値 `false`）。対象0件でもフラグが立つ。
6. 保存スケジュールが壊れている／無い場合でも本は同期し、保存キーを新規作成しない。
7. `getItem` 例外時は同期せずフラグも立たない。

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/annualPlanSync.test.ts`
Expected: FAIL（`syncRemainingScheduleOnce` が存在しない）

- [ ] **Step 3: Implement `syncRemainingScheduleOnce`**

対象リスト = `SCHEDULE` のうち `ANNUAL_PLAN_BOOKS` に catalogId が無いエントリ。判定順・フラグ・保存スケジュール検証は v1 と同じ作法（ファイル内ヘルパーの共有可）。タイトルフォールバックは `CATALOG` のタイトルと完全一致、catalogId 欠落時のみ。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/annualPlanSync.test.ts`
Expected: PASS（v1 の既存テスト含め全件）

- [ ] **Step 5: Commit** — しない（コントローラーがレビュー後にコミット）。

### Task 2: App 起動ゲートへの v2 配線

**Files:**
- Modify: `src/App.tsx`（起動ゲート effect 内で v1 の後に v2 を実行）
- Test: `src/App.test.tsx`（統合テストを1件追加）

**Interfaces:**
- Consumes: `syncRemainingScheduleOnce`（Task 1）。
- Produces: 起動時に v1→v2 の順で同期してから描画する App（失敗しても描画継続）。

- [ ] **Step 1: Write the failing test**

古い日付の LEAP 本と古い leap 保存エントリを仕込み、App 描画後に同期後の期限（`2026-10-25`）が表示され、DB の本も更新され、ポラリス2等の年間計画本は `SCHEDULE` 値に巻き戻らないことを確認する統合テストを追加する。

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/App.test.tsx`
Expected: FAIL（LEAP が旧日付のまま）

- [ ] **Step 3: Wire v2 into the gate effect in `src/App.tsx`**

既存ゲート effect の try 内で `syncAnnualPlanScheduleOnce()` の後に `syncRemainingScheduleOnce()` を await する。catch/finally（fail-open）は従来通り。

- [ ] **Step 4: Run tests and build**

Run: `npx vitest run src/App.test.tsx src/lib/annualPlanSync.test.ts` の後に `npm test`、続いて `npm run build`
Expected: 全 PASS / ビルド成功

- [ ] **Step 5: Commit** — しない（コントローラーがレビュー後にコミット）。
