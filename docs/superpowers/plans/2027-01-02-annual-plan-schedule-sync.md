# Annual Plan Schedule Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 年間計画（`ANNUAL_PLAN_BOOKS`）の日付を、保存済みの本（IndexedDB）と保存スケジュール（localStorage）へ一度だけ強制反映し、すべての画面が最新スケジュールを表示するようにする。

**Architecture:** `src/lib/annualPlanSync.ts` の `syncAnnualPlanScheduleOnce()` がフラグキー `schedule-app-annual-plan-sync-v1` の有無で一度きり判定し、catalogId／タイトル一致で対象本とスケジュールエントリの日付を年間計画値に上書きする。App は起動時 effect で同期完了を待ってから本体を描画し、各画面が同期後の値を読む。

**Tech Stack:** TypeScript / React 18 / Dexie (IndexedDB) / Vitest + fake-indexeddb

**Spec:** `docs/superpowers/specs/2027-01-02-annual-plan-schedule-sync-design.md`

## Global Constraints

- 正となる日付は `src/data/annualPlan.ts` の `ANNUAL_PLAN_BOOKS` の `plannedStartDate` / `plannedEndDate` のみ。`src/data/schedule.ts` の `SCHEDULE` は変更しない。
- 年間計画に無い本（LEAP、入門 英文解釈の技術70、ファイナル演習ポラリス2、カスタム本）は一切変更しない。
- 未登録の本を新規作成しない。削除済みスケジュールエントリを復活させない。
- スケジュールエントリの `note` / `completed` は保持する。
- localStorage が読めない環境では同期せず、フラグも立てない（既存 `migratePolaris2DeadlineOnce` の方針に合わせる）。
- 既存の `migratePolaris2DeadlineOnce`（`src/lib/annualPlanMigration.ts`）とそのテストは削除・変更しない。App からの呼び出しだけ同期に置き換える。

## Review Focus

- catalogId を持たない旧データの本（タイトル一致フォールバック）: タイトルが年間計画の `title` と完全一致する本だけが対象になり、別本が誤って上書きされないこと（Task 1 のテストで固定）。
- bookId エントリのみでスケジュールに残るカスタム登録本: bookId → 本 → catalogId の解決で年間計画本に当たる場合だけ日付が寄り、custom 本は不変であること（Task 1 のテストで固定）。
- フラグ設定後にユーザーが日付を手編集した場合: 二度と上書きされないこと（Task 1 のテストで固定）。
- localStorage 保存スケジュールが壊れている／無い場合: 本の同期だけでも完了し、エラーで起動を壊さないこと（Task 1 のテストで固定）。
- 同期ゲートで App 描画が遅れる／失敗する場合: 失敗しても描画が始まること（Task 2 で固定）。

---

### Task 1: 年間計画同期ロジック `annualPlanSync`

**Files:**
- Create: `src/lib/annualPlanSync.ts`
- Test: `src/lib/annualPlanSync.test.ts`

**Interfaces:**
- Consumes: `ANNUAL_PLAN_BOOKS` / `AnnualPlanBook`（`src/data/annualPlan.ts`）。`db.books`（`src/db/database.ts`）。保存スケジュールのキー `schedule-app-schedule`（`src/data/scheduleStore.ts` の `loadSchedule` / `saveSchedule` を再利用して読み書きする）。
- Produces: `export const ANNUAL_PLAN_SYNC_KEY = 'schedule-app-annual-plan-sync-v1'`、`export async function syncAnnualPlanScheduleOnce(nowIso?: string): Promise<boolean>`（本またはエントリを変更したら `true`）。

- [ ] **Step 1: Write the failing test**

`src/lib/annualPlanSync.test.ts` を、既存 `src/lib/annualPlanMigration.test.ts` の作法（`makeBook` ヘルパー、`beforeEach` で `db.books.clear()` + `localStorage.clear()`）で書く。最低限次のケースを含める:

1. catalogId 一致の本の日付が年間計画値（例: ポラリス2 `startDate '2026-12-30'` / `deadline '2027-01-02'`、The Rules 1 `2027-01-04` / `2027-01-23`）に上書きされ、`updatedAt` は渡した `nowIso` になり、他フィールドは不変。
2. catalogId が無いがタイトルが年間計画の `title` と一致する本も上書きされる。タイトルの違う本（LEAP 等）は不変。
3. 保存スケジュールの catalogId エントリの日付が年間計画値になり、`note` / `completed` が保持される。年間計画に無いエントリ（leap 等）は不変。
4. bookId エントリが年間計画本を指す場合はその本の年間計画値に寄る。custom 本（catalogId 無し＋タイトル不一致）のエントリは不変。
5. フラグ設定後は、日付を手で変えても二度と上書きされない（戻り値 `false`）。
6. 対象が無くてもフラグが立ち、戻り値は `false`。
7. 保存スケジュールが壊れている（`'{broken'`）場合でも本の同期は完了し、例外にならない。
8. localStorage の `getItem` が例外を投げる環境では同期せずフラグも立たない（`vi.spyOn(Storage.prototype, 'getItem')` 等で再現）。

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/annualPlanSync.test.ts`
Expected: FAIL（`annualPlanSync` モジュールが存在しない）

- [ ] **Step 3: Implement `syncAnnualPlanScheduleOnce`**

`src/lib/annualPlanSync.ts` に実装する。判定順: フラグ確認 → 本の読み込みと対象特定（`catalogId === plan.id`、fallback `book.title === plan.title`）→ 本の更新 → スケジュールエントリ解決（`entry.catalogId`、または `entry.bookId` → 対象本の catalogId／タイトル）→ エントリ更新（`loadSchedule` / `saveSchedule` 使用、ただし保存データが不正な場合は例外にせずエントリ側をスキップ。保存キー `schedule-app-schedule` が存在しない場合はエントリ側を触らない＝デフォルト SCHEDULE を保存して固定しない）→ フラグ設定。フラグ設定と `getItem` の失敗時は早期 return し、既存移行の作法に合わせる。

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/annualPlanSync.test.ts src/lib/annualPlanMigration.test.ts`
Expected: PASS（既存移行テストも不変で PASS）

- [ ] **Step 5: Commit (implementer does not commit; controller commits after review per AGENTS.md "対象ファイルのみコミット")**

### Task 2: App 起動ゲートと移行呼び出しの置き換え

**Files:**
- Modify: `src/App.tsx`（`migratePolaris2DeadlineOnce` の import と起動 effect を `syncAnnualPlanScheduleOnce` に置き換え、同期完了まで本体描画を保留する `useState` ゲートを追加）

**Interfaces:**
- Consumes: `syncAnnualPlanScheduleOnce`（Task 1）。
- Produces: 同期完了（成功・失敗いずれでも）後に通常描画が始まる App。失敗時はコンソールにエラーを出すだけで描画を継続する。

- [ ] **Step 1: Write the failing test**

既存の `src/App.test.tsx` の作法で、古い日付のポラリス2本と古い保存スケジュールを仕込んだ状態で App を描画し、同期後の日付（ホームに表示される期限）が出ることを `findByText` 等で確認するテストを追加する（既存テストの命名・待機作法に合わせる）。

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/App.test.tsx`
Expected: FAIL（新しいテストで古い日付が表示され続ける）

- [ ] **Step 3: Implement the gate in `src/App.tsx`**

`migratePolaris2DeadlineOnce` の effect を置き換える: 起動時に `syncAnnualPlanScheduleOnce()` を実行し、完了（例外時は catch）後に `setReady(true)` する。`ready` が `false` の間は本体（header / main / footer）を描画しない最小のプレースホルダを返す。他の起動時 effect（自動バックアップ等）は従来通りでよい。

- [ ] **Step 4: Run tests and build**

Run: `npx vitest run src/App.test.tsx src/lib/annualPlanSync.test.ts` の後に `npm test`（全テスト）
Expected: PASS

Run: `npm run build`
Expected: 成功（TypeScript エラーなし）

- [ ] **Step 5: Commit (implementer does not commit; controller commits after review per AGENTS.md "対象ファイルのみコミット")**
