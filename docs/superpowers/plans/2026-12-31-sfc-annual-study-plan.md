# 慶應SFC年間学習スケジュール Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2026-12-30〜2028-02-05 のSFC学習計画を、ホーム上部の「今日の学習目標」カードと新規「年間計画」画面で、既存の進捗DB・時間割と連動して表示・自動再計算する。

**Architecture:** 静的計画定義（`src/data/annualPlan.ts`）＋純関数エンジン（`src/lib/annualPlan.ts`）を新設し、既存Dexie（books / records / cycleRecords / availability）は読み取り専用（書き込みは既存関数経由のみ）で使う。ホームに `TodayStudyGoals`、新ルート `annual-plan` に `AnnualPlanScreen` を追加。既存 `dayplan` / `schedule` / `TodayPlanScreen` / LEAP計算 / DBスキーマは変更しない。

**Tech Stack:** React 18, Vite, TypeScript, Dexie 4, Vitest + Testing Library + fake-indexeddb（新規依存なし）

**Spec:** `docs/superpowers/specs/2026-12-31-sfc-annual-study-plan-design.md`（必ず両方読む）

## Global Constraints

- 新規パッケージ追加禁止、`src/db/database.ts` のスキーマ変更禁止、`src/db/backup.ts` 変更禁止。
- 変更禁止: `src/data/schedule.ts`, `src/data/scheduleStore.ts`, `src/lib/dayplan.ts`, `src/screens/TodayPlanScreen.tsx`, `src/screens/PlanScreen.tsx`, `src/lib/leap.ts`, `src/lib/progress.ts`。
- 既存 `books` / `records` / `cycleRecords` / `availability` の既存行を削除・上書きしない。availability に枠を追加しない。
- 例外は英文法ポラリス2の `deadline` を一度だけ 2027-01-02 に補正する移行のみ（Task 4）。
- テストは既存の様式（Vitest, `test/setup.ts` の fake-indexeddb、Testing Library、日本語UI文言、`data-testid`）に合わせる。
- 各タスクのコミットは `git add` にそのタスクの対象ファイルだけを明示列挙する（`git add -A` / `git add .` 禁止、未コミットの既存変更を混ぜない）。`git reset --hard` / `git clean` / `git stash` 禁止。
- 最終タスク完了時に `npm test`（関連）と `npm run build` が通ったら、AGENTS.md の恒常ルールに従い変更対象ファイルのみコミットして `main` を push する（push が非fast-forwardなら無理に上書きせず報告）。
- 「今日」は `Asia/Tokyo` の YYYY-MM-DD。日付計算は既存 `progress.ts` の `parseDate/formatDate/daysBetween` と同じローカル日付文字列方式で行う。
- UI文言・testidは下記タスクの指定どおり。モバイル: 1カラム、横スクロールなし、ボタンは最小44px高、文字は12px以上。

## Review Focus

1. availability が空・壊れた枠（end<=start／bookId が存在しない本）→ クラッシュせず、空配列なら月〜土フォールバック、壊れた枠は無視。担当: Task 2。
2. 同一 catalogId の本がDBに複数ある／未登録 → 進捗は決定的に1冊（最初の一致）を参照し、表示・読み込みだけで自動作成しない。担当: Task 2, 5。
3. 期間外・日曜・予定を超える過剰記録 → `todayRemaining` は0未満にならず、残量は0で頭打ち、他参考書を完了扱いにしない。担当: Task 2, 3。
4. 記録済みの既存本がページモードで、計画が単位型 → 既存本のモードを変更せず `cycleRecords` を計画の正として読む。担当: Task 2, 5。
5. 月・年境界（2026-12 → 2027-01、2027-12 → 2028-01）と 2027-08-06/07、2028-02-05/06 の境界日でフェーズ・カレンダーがずれない。担当: Task 3, 6。

---

### Task 1: 年間計画の静的定義

**Files:**
- Create: `src/data/annualPlan.ts`
- Test: `src/data/annualPlan.test.ts`

**Interfaces:**
- Produces:
  - `type AnnualPlanRole = 'main' | 'parallel' | 'past-exam'`
  - `type AnnualTracking = 'pages' | 'units'`
  - `type AnnualPlanBook = { id: string; title: string; shortTitle: string; subject: string; role: AnnualPlanRole; plannedStartDate: string; plannedEndDate: string; totalPages: number; tracking: AnnualTracking; totalUnits?: number; unitLabel: string; workItems: string[]; reviewPattern?: { new: number; review: number }; effectiveDeadline?: string }`
  - `ANNUAL_PLAN_BOOKS: AnnualPlanBook[]`（仕様書§4の15冊。title は `CATALOG` の title と完全一致させる。shortTitle は ポラリス2 / The Rules 1〜4 / 英文法ファイナル / やっておきたい500 / ポレポレ / やっておきたい700 / ハイパートレーニング3 / 速読英熟語 / 英検準1級EX / リンガメタリカ / SFC英語過去問 / 小論文過去問）
  - `annualPlanBook(id: string): AnnualPlanBook | undefined`
  - `EXCLUDED_PLAN_BOOK_IDS: readonly string[]`（`nyumon-kaishaku-70`, `final-enshu-polaris-2`）
  - `PREP_PHASE = { start: '2026-12-30', end: '2027-08-06', finalReviewStart: '2027-07-25' }`
  - `PAST_EXAM_PHASE = { start: '2027-08-07', end: '2028-02-05', finalReviewStart: '2028-02-01' }`
  - `type PastExamWeekday = { day: number; subject: 'english' | 'essay' | 'rest'; bookId?: string; task: string }`, `PAST_EXAM_WEEKDAYS: PastExamWeekday[]`（day は 0=日…6=土。設計書§4.3の表どおり、日は subject 'rest'）
  - `type PastExamPeriodGoal = { start: string; end: string; label: string; goals: string[] }`, `PAST_EXAM_PERIOD_GOALS: PastExamPeriodGoal[]`（設計書§4.3の4区分）
  - `POLARIS2_EFFECTIVE_DEADLINE = '2027-01-02'`

- [ ] **Step 1: Write the failing test** `src/data/annualPlan.test.ts`

```ts
import { CATALOG } from './catalog'
import {
  ANNUAL_PLAN_BOOKS, EXCLUDED_PLAN_BOOK_IDS, PAST_EXAM_WEEKDAYS, PAST_EXAM_PERIOD_GOALS,
  PREP_PHASE, PAST_EXAM_PHASE, annualPlanBook,
} from './annualPlan'

it('15冊の計画定義があり、catalogの題名・総ページ数と一致する', () => {
  expect(ANNUAL_PLAN_BOOKS).toHaveLength(15)
  expect(ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'main')).toHaveLength(10)
  expect(ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'parallel')).toHaveLength(3)
  expect(ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'past-exam')).toHaveLength(2)
  for (const p of ANNUAL_PLAN_BOOKS) {
    const c = CATALOG.find((x) => x.id === p.id)!
    expect(c).toBeTruthy()
    expect(c.title).toBe(p.title)
    expect(c.totalPages).toBe(p.totalPages)
  }
})
it('確定日程どおりで、メイン同士・並行同士が重複しない', () => {
  const main = ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'main')
  const parallel = ANNUAL_PLAN_BOOKS.filter((b) => b.role === 'parallel')
  expect(main.map((b) => [b.id, b.plannedStartDate, b.plannedEndDate])).toEqual([
    ['eibunpo-polaris-2', '2026-12-30', '2027-01-02'],
    ['the-rules-1', '2027-01-04', '2027-01-23'],
    ['the-rules-2', '2027-01-25', '2027-02-13'],
    ['final-mondai-nankan', '2027-02-15', '2027-03-06'],
    ['the-rules-3', '2027-03-08', '2027-03-27'],
    ['yatteokitai-500', '2027-03-29', '2027-04-24'],
    ['the-rules-4', '2027-04-26', '2027-05-15'],
    ['porepore', '2027-05-17', '2027-06-12'],
    ['yatteokitai-700', '2027-06-14', '2027-07-03'],
    ['hyper-training-3', '2027-07-05', '2027-07-24'],
  ])
  expect(parallel.map((b) => [b.id, b.plannedStartDate, b.plannedEndDate])).toEqual([
    ['sokudoku-eijukugo', '2027-01-04', '2027-03-30'],
    ['eiken-jun1-tanjukugo', '2027-03-31', '2027-06-02'],
    ['lingua-metallica', '2027-06-03', '2027-08-06'],
  ])
  for (let i = 1; i < main.length; i++) expect(main[i].plannedStartDate > main[i - 1].plannedEndDate).toBe(true)
  for (let i = 1; i < parallel.length; i++) expect(parallel[i].plannedStartDate > parallel[i - 1].plannedEndDate).toBe(true)
  for (const b of ANNUAL_PLAN_BOOKS) expect(b.plannedEndDate <= '2027-08-06' || b.role === 'past-exam').toBe(true)
})
it('単位型の総数・復習パターン・除外ID・過去問曜日・フェーズ', () => {
  expect(annualPlanBook('the-rules-1')!.totalUnits).toBe(12)
  expect(annualPlanBook('the-rules-1')!.reviewPattern).toEqual({ new: 2, review: 1 })
  expect(annualPlanBook('final-mondai-nankan')!.totalUnits).toBe(10)
  expect(annualPlanBook('yatteokitai-500')!.totalUnits).toBe(20)
  expect(annualPlanBook('porepore')!.totalUnits).toBe(50)
  expect(annualPlanBook('yatteokitai-700')!.totalUnits).toBe(15)
  expect(annualPlanBook('hyper-training-3')!.totalUnits).toBe(12)
  expect(annualPlanBook('sokudoku-eijukugo')!.totalUnits).toBe(74)
  expect(annualPlanBook('eibunpo-polaris-2')!.effectiveDeadline).toBe('2027-01-02')
  expect(EXCLUDED_PLAN_BOOK_IDS).toEqual(['nyumon-kaishaku-70', 'final-enshu-polaris-2'])
  expect(EXCLUDED_PLAN_BOOK_IDS.some((id) => annualPlanBook(id))).toBe(false)
  expect(PAST_EXAM_WEEKDAYS.map((w) => [w.day, w.subject])).toEqual([[0,'rest'],[1,'english'],[2,'essay'],[3,'english'],[4,'essay'],[5,'english'],[6,'essay']])
  expect(PREP_PHASE).toEqual({ start: '2026-12-30', end: '2027-08-06', finalReviewStart: '2027-07-25' })
  expect(PAST_EXAM_PHASE).toEqual({ start: '2027-08-07', end: '2028-02-05', finalReviewStart: '2028-02-01' })
  expect(PAST_EXAM_PERIOD_GOALS.map((g) => [g.start, g.end])).toEqual([
    ['2027-08-01', '2027-09-30'], ['2027-10-01', '2027-11-30'], ['2027-12-01', '2028-01-31'], ['2028-02-01', '2028-02-05'],
  ])
})
```

- [ ] **Step 2: Run test to verify it fails**: `npx vitest run src/data/annualPlan.test.ts` → FAIL（モジュールなし）
- [ ] **Step 3: Implement `src/data/annualPlan.ts`** — 設計書§4.1の表と上のテスト値をそのまま定義。時刻・現在日時に依存しない純粋な定数モジュールにする（`Date` 使用禁止）。`title` は `CATALOG` から引いてもよい。
- [ ] **Step 4: Run test to verify it passes**: 同コマンド → PASS
- [ ] **Step 5: Commit**（対象2ファイルのみ）
  `git add src/data/annualPlan.ts src/data/annualPlan.test.ts && git commit -m "feat(annual-plan): add annual study plan definitions"`

---

### Task 2: エンジン前半（学習日・フェーズ・ページ/単位の今日目標・状態・警告）

**Files:**
- Create: `src/lib/annualPlan.ts`
- Test: `src/lib/annualPlan.test.ts`

**Interfaces:**
- Consumes: Task 1 の全export、`progress.ts`（`BookData, ProgressRecordData, CycleRecordData, parseDate, formatDate, daysBetween, calcTotalDone, calcCycleDonePairs, cycleGrandTotal`）、`dayplan.ts`（`slotsForDate`）、`dayplanStore.ts`（`AvailabilitySlot`）、`leap.ts`（`isLeapBook`）、`testStudy.ts`（`isTestStudyId`）、`coverUrl` は使わない。
- Produces:
  - `type PlanGoalStatus = 'done' | 'not_started' | 'overdue' | 'rest' | 'behind' | 'caution' | 'on_track'`
  - `type GoalRole = 'main' | 'parallel' | 'past-exam' | 'leap'`
  - `type StudyGoalCard = { planId: string; role: GoalRole; title: string; shortTitle: string; coverUrl?: string; bookId?: string; registered: boolean; tracking: AnnualTracking; unitLabel: string; total: number | null; done: number; remaining: number | null; doneToday: number; todayTarget: number | null; todayRemaining: number | null; todayRangeLabel: string | null; todayUnitNumbers: number[]; workItems: string[]; plannedStartDate: string; plannedEndDate: string; originalDeadline: string | null; effectiveDeadline: string | null; daysLeftToDeadline: number | null; progressPct: number; status: PlanGoalStatus; behindAmount: number; warnings: string[]; isStudyDay: boolean; isReviewDay: boolean }`
  - `type SlotInfo = { role: 'main' | 'parallel'; status: 'active' | 'buffer' | 'final-review' | 'rest' | 'before-start' | 'after-end'; planId?: string; message: string }`
  - `type PastExamDayTask = { subject: 'english' | 'essay' | 'rest'; bookId?: string; task: string; periodLabel: string; periodGoals: string[] }`
  - `type TodayAnnualGoals = { today: string; phase: 'before' | 'prep' | 'past-exam' | 'after'; isStudyDay: boolean; isFinalReview: boolean; cards: StudyGoalCard[]; leap: StudyGoalCard | null; slots: SlotInfo[]; pastExamTask: PastExamDayTask | null; notice: string | null }`
  - `type AnnualPlanInput = { today: string; books: BookData[]; records: ProgressRecordData[]; cycleRecords: CycleRecordData[]; availability: AvailabilitySlot[]; nowMin?: number }`
  - `tokyoTodayStr(now?: Date): string`
  - `tokyoNowMin(now?: Date): number`
  - `studyDayInfo(date: string, availability: AvailabilitySlot[], leapBookIds: Set<string>): { studyDay: boolean; capacityMin: number }`
  - `computeTodayGoals(input: AnnualPlanInput): TodayAnnualGoals`
  - `buildPlanWarnings(input: AnnualPlanInput): { planId: string; title: string; messages: string[] }[]`（警告がある本のみ）
  - `normalStudyMinutesOn(date: string, availability: AvailabilitySlot[], leapBookIds: Set<string>, nowMin?: number): number`
  - Task 3 が使う内部ヘルパーも同名でexport可: `bookForPlan(planId, books)`, `planPhaseOf(date)`

**Rules（設計書§5.1〜5.3の実装値）:**
- 本の照合: `books.find(b => b.catalogId === plan.id || (b.catalogId === undefined && b.title === plan.title))` の最初の1件。LEAP本のID集合は `books.filter(isLeapBook).map(b => b.id)`。
- `studyDayInfo`: 日曜(day===0)は常に false。通常分数 = `slotsForDate(availability, date)` のうち `endMin > startMin` かつ `!isTestStudyId(slot.bookId ?? '')` かつ `!(slot.bookId && leapBookIds.has(slot.bookId))` の合計分。`availability.length === 0` のときだけ月〜土を `studyDay:true` とするフォールバック。分数は0以上。
- `remainingStudyDays(from, to)`: from〜to の学習日数（from含む、to含む、時系列で from>to は0）。
- ページ型の今日目標（設計書§5.2の式どおり）: `doneAll = calcTotalDone(book, records)`（book未登録は0）、`doneToday = Σ records(bookId, date===today).pages`、`remainingBeforeToday = max(0, total-(doneAll-doneToday))`、`D = remainingStudyDays(today, plannedEnd)`。学習日で期間内・D>0・残ありのときのみ `todayTarget = min(remainingBeforeToday, ceil(remainingBeforeToday/D))`、それ以外0。`todayRemaining = max(0, todayTarget - doneToday)`。範囲ラベルは `todayRemaining>0` のとき `` `P.${doneAll+1}〜${doneAll+todayRemaining}` ``（1ページなら `P.${doneAll+1}`）。`doneToday` は total を超えてもそのまま集計してよいが `remaining = max(0,total - doneAll)`。
- 単位型: 対象bookの `cycleRecords` から unitFrom〜unitTo の整数集合（1..totalUnits にクランプ、全round対象）を作る。`done = set.size`、`doneToday` = date===today の記録が覆う番号の集合サイズ。未完了番号 = 1..total のうち集合に無いものを昇順。`todayTarget` はページ型と同じ式（復習パターン型はTask 3で上書き）。`todayUnitNumbers = 未完了番号.slice(0, todayRemaining)`、ラベルは1個なら `` `第${n}${unitLabel}` ``、複数なら `` `第${a}〜${b}${unitLabel}` ``（例 `第3〜4題`、`第2〜3英文`）。
- 復習パターン型以外は Task 2 の時点で上記の式を実装（reviewPattern の分岐は Task 3 で追加するが、Task 2 のテストは復習パターン型の基本ケース＝初日1題だけ確認してよい）。
- `originalDeadline = book?.deadline ?? null`。`effectiveDeadline = plan.effectiveDeadline ?? originalDeadline`。`daysLeftToDeadline = effectiveDeadline ? daysBetween(today, effectiveDeadline) : null`。
- 状態（優先順）: 期間内の本のみカード化。`remaining === 0` → done。`today > plannedEnd || (effectiveDeadline && today > effectiveDeadline)` → overdue。`!studyDay` → rest。`behindAmount > 0`（またはTask 3の復習パターン遅れ）→ behind。警告（時間不足・元期限<計画終了・D=0残あり）あり → caution。それ以外 on_track。
- `behindAmount`: 今日より前の最後の学習日までの予定累計 = `ceil(total × 経過学習日数 ÷ 期間全体の学習日数)`（経過学習日数は plannedStart〜その日、期間全体は plannedStart〜plannedEnd。学習日数0なら0）。`donePrevDay = done - doneToday`。`behindAmount = max(0, plannedCum - donePrevDay)`。today < plannedStart なら behindAmount 0。
- 時間不足警告はページ型のみ（設計書§5.3）。今日の残り必要分 `todayRemaining × minutesPerPageFor(subject, book?.minutesPerPage)` が `normalStudyMinutesOn(today, availability, leapIds, nowMin)` を超える場合、および期間全体 `remaining × minutesPerPageFor(...)` が 今日〜plannedEnd の通常学習可能分数合計（`nowMin` 指定時は今日だけ過去分を除く）を超える場合。警告文言に不足分数（切り上げ整数）を含める。例: `今日の残り時間では足りません（必要 120分 / 残り 85分）`、`期間内の学習時間が不足しています（不足 240分）`。
- 元期限警告: `originalDeadline && originalDeadline < plannedEnd` → `` `登録期限（${originalDeadline}）より計画終了日が${daysBetween(originalDeadline, plannedEnd)}日遅い` ``。期限超過時は `予定終了日を過ぎています` / `登録期限を過ぎています`。D=0残あり: `残りの学習可能日がありません`。
- slots: 準備フェーズ内で main/parallel それぞれ、その日に該当する本があれば `{status:'active', planId}`。無ければ main は 7/25〜8/6 なら final-review（message `最終確認・遅れ回収`）、それ以外の期間内の空白日は buffer（`予備日`）。`phase==='before'` は before-start（`開始前`）、`'after'` は after-end（`計画完了`）。phase は today < 2026-12-30 → before、<=2027-08-06 → prep、<=2028-02-05 → past-exam、それ以降 after。`isFinalReview` は prep の 7/25〜8/6 または past-exam の 2/1〜2/5。
- 日曜/学習日でない日: 期間内カードは返すが `status:'rest'`（done/overdue は除く）、`todayTarget:0, todayRemaining:0`。カードがある日の Sunday で notice `今日は予備日（休養・復習・遅れ回収）`。buffer の日も notice に `予備日` を含める。before は `2026年12月30日から開始`。
- Task 2 では `leap: null`、`pastExamTask: null`、past-exam フェーズのカードは空配列（Task 3で実装）。`computeTodayGoals` が prep フェーズの main/parallel カードを返す。

- [ ] **Step 1: Write failing tests** `src/lib/annualPlan.test.ts`（fixtures: `makeBook(overrides)`, `availability` は月〜土 20:00-22:00 の weekday 枠＋LEAP固定枠を必要に応じ追加。空配列フォールバックも別テスト）。必須テスト名と主なアサーション:
  - `2026-12-31 は英文法ポラリス2がメインに出て、金曜(1/1)も学習日に数える`: avail 月〜土、today 12/31 → main card `eibunpo-polaris-2`, `todayTarget === 107`（D=12/31,1/1,1/2 の3日）, cards に main は1枚のみ。
  - `2027-01-03 は新規開始日ではない（予備日）`: cards 空、slots 両方 buffer か、main status 'buffer'、parallel は開始前で buffer。
  - `2027-01-04 は The Rules 1 と 速読英熟語 が開始`: main `the-rules-1`, parallel `sokudoku-eijukugo`、1/4 の Rules は `todayTarget===1, todayUnitNumbers[0]===1`、速読英熟語も `todayUnitNumbers[0]===1`。
  - `2027-01-25 は The Rules 2、2027-02-15 は英文法ファイナル、2027-03-31 は英検EX、2027-06-03 はリンガメタリカ`: 各日で main/parallel の planId を検証。
  - `メインと並行は同時に2冊出ない`: 全計画期間の全日付をループ（約420日）し、各日 `cards.filter(c=>c.role==='main').length<=1`、`parallel<=1`、重なり期間の日付が存在しないことも検証。
  - `日曜は基本の学習日数に含めない`: 2027-01-10(日) は rest、1/4〜1/9 の6日で Rules の target が1、D 計算のテスト。
  - `LEAPは計画カードにならず、LEAP固定枠は学習可能時間から除外される`: leap book + 月曜全枠がLEAP固定 → 月曜は studyDay false（他枠なし）。
  - `ページ進捗の記録で残り目標が即時更新される`: 12/31 ポラリス2 doneToday=10 → todayTarget 107 のまま todayRemaining 97、範囲 `P.11〜107`（doneAll=10）。
  - `単位記録で残り目標が即時更新され、未完了は完了扱いされない`: Rules 1/4 に round1 1-1 記録 → done 1、todayRemaining 0、status not done。12/31 ポラリス2 320p完了 → done、今日の目標0。過剰記録（400p）→ remaining 0、todayRemaining 0、他カードに影響なし。
  - `元の期限と計画終了日を区別し、期限が早い本に警告を出す`: 速読英熟語 book.deadline='2027-02-10' → card.originalDeadline='2027-02-10', plannedEnd='2027-03-30', warnings に `登録期限（2027-02-10）より計画終了日が48日遅い`、status は behind でなければ caution。
  - `期限超過とD=0の警告`: ポラリス2未完了で today 2027-01-03（期間外なのでカードに出ない→slots buffer）。期間内最終日を日曜/空きなしにするケース: Rules1 plannedEnd 1/23 は土曜なので、availability で 1/23 の枠を空にし 1/23 時点で残あり → 学習日でない or D=0 → 警告 `残りの学習可能日がありません` を含む。overdue は 1/24 に別途 `buildPlanWarnings` か最終日超過で検証（plannedEnd 後の日は cards に出ないため `buildPlanWarnings` で overdue 警告を検証）。
  - `時間不足警告はページ型のみで、LEAP・テスト固定枠を除外して判定する`: 12/31 にポラリス2残320p, minutesPerPage 2 → 今日の通常残り枠 30分 → `今日の残り時間では足りません` 警告。LEAP枠は分数に含めない。単位型カードには時間警告なし。
  - `availabilityが空なら月〜土フォールバック、壊れた枠は無視`: [] → 月〜土 studyDay true、end<=start の枠は容量0。
  - `booksに同じcatalogIdが複数あっても最初の1冊だけ参照する`。
  - `buildPlanWarnings が期間超過・元期限遅れ・時間不足の本だけ返す`。
  - `tokyoTodayStr は Asia/Tokyo の日付を返す`: `new Date('2026-12-31T15:30:00Z')` → `'2027-01-01'`。
- [ ] **Step 2: Run tests to verify they fail**: `npx vitest run src/lib/annualPlan.test.ts` → FAIL
- [ ] **Step 3: Implement `src/lib/annualPlan.ts`**（上記シグネチャ・ルール）。純関数。既存 `progress.ts` の関数を再利用し、重複実装しない。
- [ ] **Step 4: Run tests to verify they pass**: 同コマンド → PASS
- [ ] **Step 5: Commit**
  `git add src/lib/annualPlan.ts src/lib/annualPlan.test.ts && git commit -m "feat(annual-plan): add study-day and daily-goal engine"`

---

### Task 3: エンジン後半（The Rules復習パターン・LEAPカード・過去問フェーズ・タイムライン・月間カレンダー）

**Files:**
- Modify: `src/lib/annualPlan.ts`
- Test: `src/lib/annualPlan.test.ts`（追記）

**Interfaces:**
- Produces（Task 2 の型に追加/実装）:
  - `LEAP_TOTAL_ROUNDS_FALLBACK` は不要。LEAPカードは `leap: StudyGoalCard | null` を `computeTodayGoals` が返す（role 'leap'、total=cycleGrandTotal、done=calcCycleDonePairs、doneToday=今日のcycleRecords数値合計、todayTarget=null、todayRemaining=null、todayRangeLabel=null、status=done or on_track、workItems=`['既存のLEAP専用時間で継続']`、plannedStartDate/End=book の startDate/deadline、warnings=[]）。LEAP book未登録なら null。LEAPカードは `cards` には含めない。
  - `buildPlanTimeline(): TimelineRow[]`、`type TimelineRow = { kind: 'period' | 'buffer' | 'final-review'; start: string; end: string; mainBookId?: string; parallelBookIds: string[] }` — 準備フェーズ 2026-12-30〜2027-08-06 を日付順に隙間なく区切る: main期間行（parallelBookIds はその期間に重なる並行本）、メインの隙間は buffer 行（`start===end` の1日、parallelBookIds はその日の並行本）、7/25〜8/6 は final-review 行（mainBookId なし、parallel は lingua-metallica）。
  - `buildMonthCells(year: number, month: number, input: AnnualPlanInput): MonthCell[]`、`type MonthCell = { date: string | null; day: number | null; phase: 'prep' | 'past-exam' | 'before' | 'after' | null; mainTitle: string | null; parallelTitle: string | null; isToday: boolean; isBuffer: boolean; isFinalReview: boolean; hasWarning: boolean }` — 日曜始まり7列、月初前と月末後は `{date:null, day:null, ...}` で埋める。各実日はその日のメイン/並行計画タイトル（shortTitle ではなく title でも可、UIではshortTitle表示可）、buffer はメイン期間外かつ準備フェーズ内で 7/25以降は isFinalReview。hasWarning はその日にアクティブな本の warnings が空でない、またはその日がアクティブ本の plannedEnd を過ぎて未完了（overdue 期間中）。`input.today` は isToday 判定のみに使用。
- **復習パターン型（The Rules 1〜4）の上書きルール**（設計書§5.2）:
  - 学習日は開始日から数え、`index % (new+review) < new` を新規日、それ以外を復習日とする（[新規,新規,復習]）。学習日でなければ目標0（共通のrestルール）。
  - `beforeDone = done - doneToday`、`remainingPrev = max(0,total-beforeDone)`。
  - `newSlotsRemaining` = 今日〜plannedEnd の学習日のうち新規日にあたる日数（今日が新規日なら今日を含む）。
  - 順調（`remainingPrev <= newSlotsRemaining`）: 今日が新規日なら `todayTarget = remainingPrev > 0 ? 1 : 0`、復習日なら0。`todayRemaining = max(0, min(todayTarget, remainingPrev) - doneToday)`。`isReviewDay = true`（復習日）。
  - 遅れ（`remainingPrev > newSlotsRemaining`）: `todayTarget = remainingPrev > 0 ? min(remainingPrev, ceil(remainingPrev / D)) : 0`（復習日でも新規を割当てる）。`todayRemaining = max(0, todayTarget - doneToday)`。`behindAmount = max(0, remainingPrev - newSlotsRemaining)`（behind 状態にもなる）。順調時の behindAmount は0。
  - D=0 のときは両ケースとも target 0。
  - 完了は12題すべての番号が集合に含まれるとき。
- **過去問フェーズ**（today 2027-08-07〜2028-02-05）:
  - `phase='past-exam'`、slots=[]、leap は通常どおり（LEAP継続）。`pastExamTask`: 曜日（`parseDate(today).getDay()`）で `PAST_EXAM_WEEKDAYS` を引き、該当 bookId の本があれば `cards` に1枚（role 'past-exam'、total=null、remaining=null、done=その本の cycleRecords 行数（全round）、doneToday=今日の行数、tracking='units'、unitLabel='回'、todayTarget = 2/1〜2/5 なら0、それ以外1、todayRemaining = max(0, todayTarget - doneToday)、todayRangeLabel = todayRemaining>0 ? '1回分' : null、todayUnitNumbers=[]、workItems=曜日タスク内容または2/1〜2/5は最終確認3項目、plannedStartDate='2027-08-07'、plannedEndDate='2028-02-05'、originalDeadline=book?.deadline ?? null、effectiveDeadline 同、progressPct=0、status= done? なし: todayTarget0 かつ最終確認なら on_track、期限内は on_track/rest（日曜は subject rest）。warnings は元期限<計画終了の判定なし、`today > effectiveDeadline` なら overdue）。日曜は cards 空、`notice='今日は予備日（休養）'`。
  - `periodLabel` / `periodGoals` は `PAST_EXAM_PERIOD_GOALS` から該当期間を選択（8/7〜9/30 は最初の区分）。
  - 8/6 以前は `pastExamTask === null` かつ past-exam カードは出さない。
- **`buildMonthCells`** は Task 3 のテストで 2026年12月（先頭パディングあり）、2027年1月、2027年8月（8/6まで準備・8/7から過去問）、2028年2月（2/1〜2/5 final-review、2/6以降 after）を検証。
- **タイムライン**のテスト: 最初の行 start='2026-12-30'、最後の行 end='2027-08-06'、行が連続（previous.end+1日 === next.start）、buffer 行が 1/3, 1/24, 2/14, 3/7, 3/28, 4/25, 5/16, 6/13, 7/4 の9日、final-review 行が 7/25〜8/6 で parallelBookIds=['lingua-metallica']。

- [ ] **Step 1: Write failing tests（上記の振る舞いごとに1テスト以上）**
  - `The Rulesは18学習日を新規12・復習6に配分する`: 1/4〜1/23 の各日で studyDay の pattern を数えると新規12・復習6。1/4 target1、1/5 target1、1/6(isReviewDay) target0。未完了のまま 1/6 に来た想定（1/4,1/5 未記録）では todayTarget >= 1。1/4 に1-1記録済みなら todayRemaining 0。
  - `復習パターン型の完了は12題すべて記録したとき`: 1..11 → not done、12追加 → done。
  - `LEAPカードは既存の周回計算を読むだけで計画カードに混ざらない`: leap book(cycles, totalUnits 2300, targetRounds 3) + cycleRecords → leap.total 6900, done 計算一致、cards に role 'leap' なし、未登録なら leap null。
  - `2027-08-07から過去問フェーズに切り替わり、8/6以前は過去問を表示しない`: 8/6 → pastExamTask null、8/7(土) → subject 'essay'・bookId 'sfc-shoronbun'、8/9(月) → 'english'、8/8(日) → cards 空・rest、periodLabel は 8〜9月。2027-02-01 → todayTarget 0・workItems に「新しい参考書には手を出さない」を含む。
  - `過去問カードは1回分を記録すると回数が増える`（cycleRecords 1行で done 1, todayRemaining 0）。
  - `タイムライン` と `月間カレンダー` の上記検証。
- [ ] **Step 2: Run tests to verify they fail**（新規テストのみ FAIL）: `npx vitest run src/lib/annualPlan.test.ts`
- [ ] **Step 3: Implement** 上記を `src/lib/annualPlan.ts` に追加。Task 2 のテストが全て引き続き通るよう、復習パターン変更で既存テスト（1/4 初日 target1）が壊れないことを確認。
- [ ] **Step 4: Run tests to verify they pass**: 同コマンド → PASS
- [ ] **Step 5: Commit**
  `git add src/lib/annualPlan.ts src/lib/annualPlan.test.ts && git commit -m "feat(annual-plan): add review pattern, past-exam phase and calendars"`

---

### Task 4: 英文法ポラリス2期限の一度きり移行

**Files:**
- Create: `src/lib/annualPlanMigration.ts`
- Test: `src/lib/annualPlanMigration.test.ts`
- Modify: `src/App.tsx`（起動時 effect で呼ぶ）

**Interfaces:**
- Produces: `POLARIS2_MIGRATION_KEY = 'schedule-app-annual-plan-polaris2-migrated-v1'`
- `migratePolaris2DeadlineOnce(nowIso?: string): Promise<boolean>` — localStorage にフラグが無いときだけ実行: `db.books` から `catalogId === 'eibunpo-polaris-2'` または `title.includes('英文法ポラリス2')` の全行を探し、`deadline !== '2027-01-02'` の行だけ `deadline: '2027-01-02', updatedAt: nowIso ?? new Date().toISOString()` で更新（他の項目は保持）。最後に必ずフラグを `'1'` で保存（本が無くても保存）。フラグが既にあれば何もしない。localStorage 例外は握りつぶし、その場合はフラグが読めないので実行しない（多重更新しない）。
- App.tsx: 既存の起動時 effect 群の並びに `useEffect(() => { void migratePolaris2DeadlineOnce().catch(() => {}) }, [])` を追加。**`useBooks` の refresh は不要（Home 等は次回マウント時に読み直す）** が、App の `refresh` を呼びたい場合は既存 `const { books, refresh } = useBooks()` の `refresh` を依存にして `await migrate...; if (changed) await refresh()` としてもよい。

- [ ] **Step 1: Write failing test** `src/lib/annualPlanMigration.test.ts`（beforeEach で `db.books.clear(); localStorage.clear()`）
  - 本が無い: 戻り値 false、フラグが立つ。その後ポラリス2を追加して再度呼んでも更新されない。
  - 期限 2026-10-10 のポラリス2 → 2027-01-02 に更新、他項目・他の本の deadline は不変、フラグが立つ。
  - フラグが既にある状態でユーザーが期限を 2027-01-10 に変更 → 再実行しても 2027-01-10 のまま。
  - 2回目実行は false。
- [ ] **Step 2: Run test → FAIL**: `npx vitest run src/lib/annualPlanMigration.test.ts`
- [ ] **Step 3: Implement** 上記。App.tsx へ effect 追加。
- [ ] **Step 4: Run tests → PASS** 同コマンド、`npx vitest run src/App.test.tsx` も PASS
- [ ] **Step 5: Commit**
  `git add src/lib/annualPlanMigration.ts src/lib/annualPlanMigration.test.ts src/App.tsx && git commit -m "feat(annual-plan): migrate Polaris 2 deadline once"`

---

### Task 5: ホーム上部「今日の学習目標」セクション

**Files:**
- Create: `src/components/StudyGoalCard.tsx`, `src/components/TodayStudyGoals.tsx`, `src/components/TodayStudyGoals.test.tsx`
- Modify: `src/screens/HomeScreen.tsx`（Props に `onOpenAnnualPlan?: () => void` 追加、`PenaltyBanner` の直後に `<TodayStudyGoals ... />` を挿入）

**Interfaces:**
- `StudyGoalCard`（default export）props:
  `{ card: StudyGoalCard; onRecordPages?: (pages: number) => Promise<void>; onRecordUnits?: () => Promise<void>; onRecordPastExam?: () => Promise<void>; disabled?: boolean }`
  - 表示: `data-testid={`goal-card-${card.role}`}` の `<section>`。表紙は `CoverImage`（width 48, height 68、src は `card.coverUrl ?? null`）。タイトル (`goal-card-${role}-title`)、状態バッジ (`-status`、ラベル: done 完了 / not_started 開始前 / overdue 期限超過 / rest 予備日 / behind 遅延 / caution 要注意 / on_track 順調)、今日の目標 (`-target`、ページ型 `107ページ`、単位型 `1題` など、LEAPは「既存のLEAP専用時間で継続」、null時は「—」)、範囲 (`-range`、`card.todayRangeLabel ?? '—'`)、作業リスト（`workItems`）、進捗バー（`<progress value={done} max={total} />` か divバー、`-progress`）、現在までの進捗 (`-done`、`done / total` 不明時は `done回`)、今日の達成数 (`-today-done`)、今日の残り目標 (`-remaining`)、全体の残り (`-overall-remaining`、null時は `未設定`)、予定終了日 (`-planned-end`)、登録上の最終期限 (`-deadline`、null時は `未登録`)、残日数 (`-days-left`、null時は `—`、負数は `N日超過`)、警告 (`-warnings`、あり時のみ)。カードrole==='past-exam' は「計画終了日」表示も可。
  - 記録操作: ページ型は `<input data-testid="goal-card-pages-input" aria-label="今日のページ数" />`（初期値 = `Math.max(1, card.todayRemaining ?? 0)`、`card.todayRemaining` が0なら1。`todayRemaining===0 && todayIsNotDone?` は無効化）と `<button data-testid="goal-card-pages-record">記録</button>`。単位型は `card.todayUnitNumbers.length>0` のとき `<button data-testid="goal-card-units-record">今日の分を記録</button>`。past-exam は `card.todayRemaining>0` のとき `<button data-testid="goal-card-past-exam-record">1回分を記録</button>`。role==='leap' は記録操作なし。
  - ボタン高さは最小44px、カードは1カラム。
- `TodayStudyGoals`（default export）props:
  `{ today?: string; nowMin?: number; books: BookData[]; records: ProgressRecordData[]; cycleRecords: CycleRecordData[]; addProgress: (bookId: string, date: string, pages: number, recordedAt?: string, pageFrom?: number, pageTo?: number) => Promise<void>; addCycle: (rec: CycleRecordData) => Promise<void>; createBook: (book: BookData, isNew: boolean) => Promise<void>; onOpenAnnualPlan?: () => void }`
  - 内部で `listAvailability()` を mount 時と記録成功後に再取得（`useState<AvailabilitySlot[]>`）。`today ?? tokyoTodayStr()`、`nowMin ?? tokyoNowMin()`（テストから固定可）。
  - `<section data-testid="today-goals-section">`、見出し `data-testid="today-goals-title"` テキスト「今日の学習目標」、日付 `data-testid="today-goals-date"`（`formatJaFullDate(today)`）、リンク/ボタン `data-testid="today-goals-open-annual-plan"` テキスト「年間計画を見る ›」→ `onOpenAnnualPlan?.()`。
  - `computeTodayGoals` の結果を描画: notice を `data-testid="today-goals-notice"` に表示。`cards` を順に `StudyGoalCard` で表示（main→parallel→past-exam）。`leap` があれば `goal-card-leap`。`slots` で status が 'active' でないものは `data-testid={`goal-slot-${slot.role}`}` に `slot.message` を表示（例: main=予備日、final-review=最終確認・遅れ回収、before-start=開始前）。phase==='before' は日付と「2026年12月30日から開始」のみ（カードなし）。
  - クイック記録ヘルパー `ensurePlanBook(planId)`: 対象 plan の既存本（`bookForPlan` と同じ照合）があればその `bookId` を返す。無ければ `CATALOG.find(id)` から `BookData` を作成し `createBook(b, true)` して id を返す:
    `{ id: crypto.randomUUID(), title: plan.title, subject: plan.subject, totalPages: plan.totalPages, coverUrl: catalog?.coverSrc, catalogId: plan.id, startDate: plan.plannedStartDate, deadline: plan.effectiveDeadline ?? scheduleEntryOf(plan.id)?.deadline ?? plan.plannedEndDate, createdAt: nowIso, updatedAt: nowIso, ...(plan.tracking==='units' ? { studyMode: 'cycles' as const, totalUnits: plan.totalUnits, targetRounds: 1 } : {}) }`
  - `onRecordPages(pages)`: `ensurePlanBook` → `await addProgress(bookId, today, pages)` → availability再取得。0以下/非整数は無視。
  - `onRecordUnits()`: `ensurePlanBook` → 今日の残り番号 `nums = card.todayUnitNumbers` が空なら何もしない → `await addCycle({ id: crypto.randomUUID(), bookId, date: today, unitFrom: Math.min(...nums), unitTo: Math.max(...nums), round: 1, recordedAt: new Date().toISOString() })`。
  - `onRecordPastExam()`: `ensurePlanBook`（plan.tracking は units だが totalUnits 未設定なので cycles にせず通常ページ本として作成、`studyMode` なし）→ `await addCycle({ id, bookId, date: today, unitFrom: 1, unitTo: 1, round: 1, recordedAt })`。
  - 注意: 既存本がページモードのまま単位型計画にクイック記録しても、作成はせずその bookId に `cycleRecords` を追加する（既存本のモードは変更しない）。
- `HomeScreen.tsx`: `type Props` に `onOpenAnnualPlan?: () => void` を追加し、`return (<div ...>` の `PenaltyBanner` の直後（`Section` 群より前）に:
  ```tsx
  <TodayStudyGoals
    books={books}
    records={records}
    cycleRecords={cycleRecords}
    addProgress={addProgress}
    addCycle={addCycle}
    createBook={saveBook}
    onOpenAnnualPlan={onOpenAnnualPlan}
  />
  ```
  を挿入。import 追加。

- [ ] **Step 1: Write failing test** `src/components/TodayStudyGoals.test.tsx`（fake-indexeddb。`renderGoals(propsOverrides)` ヘルパーは `vi.fn()` の addProgress/addCycle/createBook と固定 availability をセットアップし、`today`, `nowMin: 22*60` を渡す。availability は月〜土 20:00-22:00 を `db.availability.bulkAdd`。）
  - `2027-01-04 にメイン The Rules 1・並行 速読英熟語・LEAPカードを表示し、記録で更新される`: 実 addProgress/addCycle を使う小さなラッパー（`useState` なしで DB書き込み＋再レンダリング用に props を更新する harness コンポーネント）で、`goal-card-main-title` に The Rules 1、`goal-card-parallel-title` に 速読英熟語、`goal-card-units-record` クリック → main の `-today-done` が 1 に更新、`goal-card-leap` は LEAP本があるとき表示。
  - `未登録の参考書はクイック記録で初めて作成される`: createBook スパイ呼び出し引数（catalogId, deadline, studyMode等）と addProgress 呼び出しを検証。読み込みだけでは呼ばれない。
  - `2027-01-03 は予備日として表示され、新規開始日にならない`: notice に「予備日」、goal-card-main なし、`goal-slot-main` に「予備日」。
  - `進捗が即時更新され残り目標が0未満にならない`: ポラリス2既存本+320p記録済み → todayRemaining相当が0、完了バッジ。
  - `2027-08-09 は過去問の英語カード、2027-02-02 は最終確認の小論文カード`.
- [ ] **Step 2: Run test → FAIL**: `npx vitest run src/components/TodayStudyGoals.test.tsx`
- [ ] **Step 3: Implement** 上記3ファイル変更。
- [ ] **Step 4: Run tests → PASS**: `npx vitest run src/components/TodayStudyGoals.test.tsx src/screens/HomeScreen.test.tsx src/lib/annualPlan.test.ts`。HomeScreen テストが新セクションのボタン・文言と衝突して落ちた場合のみ、テストの意図を変えずに重複しない testid/文言（例: 既存テストが `記録` ボタンを一意に取るなら新カードのボタン文言は「今日の分を記録」等）を調整する。既存テストの削除・アサーション緩和はしない。
- [ ] **Step 5: Commit**
  `git add src/components/StudyGoalCard.tsx src/components/TodayStudyGoals.tsx src/components/TodayStudyGoals.test.tsx src/screens/HomeScreen.tsx && git commit -m "feat(annual-plan): show today's study goals on home"`

---

### Task 6: 年間計画画面 `AnnualPlanScreen`

**Files:**
- Create: `src/screens/AnnualPlanScreen.tsx`, `src/screens/AnnualPlanScreen.test.tsx`

**Interfaces:**
- `default function AnnualPlanScreen({ onBack, today, nowMin }: { onBack: () => void; today?: string; nowMin?: number })`
  - データ: `useBooks()`, `useRecords()`, `useCycleRecords()`, `listAvailability()`（mount時）。`today ?? tokyoTodayStr()`、`nowMin ?? undefined` を `AnnualPlanInput` に渡す。
  - `data-testid="annual-plan-screen"` ルート、`data-testid="annual-plan-back"` ボタン（「← ホームへ」）→ `onBack()`。
  - 上部サマリ `data-testid="annual-plan-summary"`: 今日の日付（formatJaFullDate）、現在フェーズ名、警告件数。
  - フェーズ1 `data-testid="annual-plan-phase1"`: 見出し「フェーズ1：基礎・応用の参考書学習（2026/12/30〜2027/8/6）」、`buildPlanTimeline()` の行を `data-testid={`annual-plan-row-${index}`}` で表示（期間、メイン参考書名 or 予備日/最終確認、並行参考書名、予定終了日、進捗（今の入力データから `computeTodayGoals({...input, today: row.end || row.start})` ではなく簡易に `buildPlanWarnings`/カードから計算した `done/total` を表示。実装は `progressSummaryForPlan(planId, books, records, cycleRecords)` を annualPlan.ts に追加してよい: `{ done, total, pct }`）。各期間行に `data-testid={`annual-plan-progress-${mainBookId}`}`（`done / total`）。
  - フェーズ2 `data-testid="annual-plan-phase2"`: 見出し「フェーズ2：SFC過去問演習（2027/8/7〜2028/2/5）」、曜日別タスク表 `data-testid="annual-plan-weekday-table"`（日〜土の7行、内容文言）、過去問教材2冊（タイトル・開始日・最終期限 2028-02-05）、時期別目標4区分、`data-testid="annual-plan-past-exam-start"` に「過去問開始日：2027年8月7日」。
  - フェーズ3 `data-testid="annual-plan-phase3"`: 「フェーズ3：最終確認（2028/2/1〜2028/2/5）」と説明。
  - 月間カレンダー `data-testid="annual-plan-calendar"`: 初期表示は today の年月。`annual-plan-prev-month` / `annual-plan-next-month` ボタン、`annual-plan-month-label`（例 `2027年1月`）、曜日ヘッダ（日〜土）、セル `data-testid={`annual-plan-cell-${date}`}`（`date` は YYYY-MM-DD、パディングは `annual-plan-cell-pad-${index}`）。セルには日付・メイン参考書の shortTitle・並行参考書の shortTitle（小さく）・予備日なら「予備」・最終確認なら「最終確認」・今日なら強調。セルクリックで `data-testid="annual-plan-day-detail"` にその日の詳細（日付、フェーズ、メイン/並行または予備日/最終確認、過去問期なら曜日タスク）を表示。セルは `<button>` にしてキーボード操作可・最小高さ44px。
  - 警告一覧 `data-testid="annual-plan-warnings"`: `buildPlanWarnings(input)` の各本のメッセージ。0件なら「現在、期限・時間の警告はありません」。
  - 計画外 `data-testid="annual-plan-excluded"`: 除外2冊のタイトル（`CATALOG` から）と「2026年で終了・計画外（データは保持）」。
  - モバイル: 1カラム、`overflowX` を作らない（カレンダーは7等分グリッド、セル内テキストは折り返しまたは省略）。

- [ ] **Step 1: Write failing test** `src/screens/AnnualPlanScreen.test.tsx`（fake-indexeddb、availability 月〜土 20:00-22:00、`today="2027-01-04"`）
  - `タイムラインに15冊の計画と予備日・最終確認が出る`: phase1 内に The Rules 1、速読英熟語、`annual-plan-row-*` 数、予備日行、フェーズ2見出し、曜日別タスク表、「過去問開始日：2027年8月7日」、フェーズ3見出し。`annual-plan-excluded` に除外2冊。
  - `月間カレンダーは2027年1月から始まり、前月・翌月に移動できる`: label `2027年1月`、セル `annual-plan-cell-2027-01-04` をクリック → day-detail に The Rules 1 と 速読英熟語。prev → `2026年12月`、next 2回 → `2027年1月`、`annual-plan-cell-2026-12-31` のクリックでポラリス2。
  - `警告一覧に期限の遅れが表示される`: 速読英熟語 book (deadline 2027-02-10) + 他0 → warnings に「登録期限（2027-02-10）より計画終了日が48日遅い」。警告0件時は「現在、期限・時間の警告はありません」。
  - `戻るボタンでonBackが呼ばれる`。
  - `2027-08-07の日付で過去問フェーズの詳細が出る`（セル/サマリ）。
- [ ] **Step 2: Run test → FAIL**: `npx vitest run src/screens/AnnualPlanScreen.test.tsx`
- [ ] **Step 3: Implement** `AnnualPlanScreen.tsx`（と必要なら `src/lib/annualPlan.ts` に `progressSummaryForPlan` を追加し、そのテストも追記。既存の annualPlan.test.ts は引き続き通す）。スタイルは既存の `var(--surface)`, `var(--border)`, `var(--text-dim)` とインラインstyle、必要なら `src/styles.css` に最小クラス追加（変更するならコミットに含める）。
- [ ] **Step 4: Run tests → PASS**: 同コマンド
- [ ] **Step 5: Commit**
  `git add src/screens/AnnualPlanScreen.tsx src/screens/AnnualPlanScreen.test.tsx src/lib/annualPlan.ts src/lib/annualPlan.test.ts`（`src/styles.css` 変更時は追加）

---

### Task 7: ルーティング結線・全体検証・仕上げ

**Files:**
- Modify: `src/App.tsx`（Route に `{ name: 'annual-plan' }` 追加、`home` の `HomeScreen` に `onOpenAnnualPlan={() => setRoute({ name: 'annual-plan' })}` を渡す、`route.name === 'annual-plan'` で `<AnnualPlanScreen onBack={() => setRoute({ name: 'home' })} />`、footer は既存の `route.name !== 'home'` の「ホーム」ボタンが出るので追加ボタン不要）
- Modify: `src/App.test.tsx`（テスト追加）

- [ ] **Step 1: Write failing test** `src/App.test.tsx` に追記:
  ```ts
  it('navigates home -> annual plan -> back', async () => {
    render(<App />)
    fireEvent.click(await screen.findByTestId('today-goals-open-annual-plan'))
    expect(await screen.findByTestId('annual-plan-screen')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('annual-plan-back'))
    expect(await screen.findByTestId('today-goals-section')).toBeInTheDocument()
  })
  ```
- [ ] **Step 2: Run test → FAIL**: `npx vitest run src/App.test.tsx`
- [ ] **Step 3: Implement** App.tsx の結線。
- [ ] **Step 4: Run test → PASS** 同コマンド
- [ ] **Step 5: 全体検証**（`package.json` scripts）
  - `npx vitest run src/data/annualPlan.test.ts src/lib/annualPlan.test.ts src/lib/annualPlanMigration.test.ts src/components/TodayStudyGoals.test.tsx src/screens/AnnualPlanScreen.test.tsx src/screens/HomeScreen.test.tsx src/App.test.tsx src/db/backup.test.ts src/db/database.test.ts` → 全PASS
  - 可能なら `npm test` 全体 → 既存テストに回帰がないこと（時間がかかる場合も実行し、失敗が今回変更由来か既存由来かを切り分けて報告）
  - `npx tsc -b --noEmit`（または `npm run build`）→ 成功。`npm run build` は必須（AGENTS.md）。
  - `git status --short` で、今回の変更ファイル以外の未コミット変更（既存の大量の untracked/deleted 等）に触れていないことを確認。
- [ ] **Step 6: Commit & push**（AGENTS.md の恒常ルール）
  - 今回変更したファイルだけを `git add` で明示列挙してコミット（例: `feat(annual-plan): add annual plan screen and home routing`。設計書・計画書も `docs/superpowers/...` の該当2ファイルのみ含める）。
  - `git pull --rebase` はせず、まず `git push origin main`。非fast-forwardで拒否された場合のみ `git fetch origin && git log --oneline HEAD..origin/main` を確認し、リモートに他者の変更があれば rebase せず状況を報告（破壊的操作禁止）。
- [ ] **Step 7: 最終報告**（仕様書§15の11項目を日本語で簡潔に。テスト・ビルド結果、警告・未解決点、モバイル確認範囲を明記）

---

## Self-Review チェック結果（記入済み）

- Spec coverage: 仕様§1〜§15の全項目を Task 1〜7 に対応（§5の各参考書の計算→Task2/3、§6過去問→Task3/6、§7学習日→Task2、§8カード→Task5、§9計算→Task2/3、§10期限→Task2/4、§11画面→Task6、§12保護→Global Constraints/Task7、§13テスト→各Task+Task7）。§6の「実際の過去問収録年度・問題数の調査」はリポジトリから確認不能のため設計どおり非ゴール（未確認として画面は手動回数記録）。
- Type consistency: 型名・関数名・testid はタスク間で統一（`StudyGoalCard` 型とコンポーネント名が同一なのは意図どおり。コンポーネントは `src/components/StudyGoalCard.tsx` の default export、型は `src/lib/annualPlan.ts`）。
- Review Focus 1〜5 は各担当タスクのテストに含めた。
