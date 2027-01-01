import { describe, it, expect } from 'vitest'
import type { BookData, ProgressRecordData, CycleRecordData } from './progress'
import {
  parseDate,
  formatDate,
  calcCycleDonePairs,
  cycleGrandTotal,
} from './progress'
import type { AvailabilitySlot } from '../data/dayplanStore'
import { TEST_STUDY_ID } from './testStudy'
import { ANNUAL_PLAN_BOOKS, PREP_PHASE, POLARIS2_EFFECTIVE_DEADLINE } from '../data/annualPlan'
import {
  computeTodayGoals,
  buildPlanWarnings,
  studyDayInfo,
  remainingStudyDays,
  normalStudyMinutesOn,
  tokyoTodayStr,
  tokyoNowMin,
  bookForPlan,
  planPhaseOf,
  buildPlanTimeline,
  buildMonthCells,
  progressSummaryForPlan,
  type AnnualPlanInput,
} from './annualPlan'

let bookSeq = 0
const makeBook = (overrides: Partial<BookData> = {}): BookData => {
  bookSeq += 1
  return {
    id: `book-${bookSeq}`,
    title: 'テスト本',
    subject: '英語',
    totalPages: 300,
    startDate: '2026-12-01',
    deadline: '2028-02-05',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  }
}

const planBook = (planId: string, overrides: Partial<BookData> = {}): BookData => {
  const plan = ANNUAL_PLAN_BOOKS.find((p) => p.id === planId)!
  return makeBook({
    catalogId: planId,
    title: plan.title,
    subject: plan.subject,
    totalPages: plan.totalPages,
    ...overrides,
  })
}

let slotSeq = 0
const slot = (
  overrides: Partial<AvailabilitySlot> & Pick<AvailabilitySlot, 'start' | 'end'>,
): AvailabilitySlot => {
  slotSeq += 1
  return {
    id: `slot-${slotSeq}`,
    weekday: null,
    date: null,
    ...overrides,
  }
}

const weekdayAvailability = (): AvailabilitySlot[] =>
  [1, 2, 3, 4, 5, 6].map((w) => slot({ weekday: w, start: '20:00', end: '22:00' }))

const makeInput = (
  today: string,
  overrides: Partial<AnnualPlanInput> = {},
): AnnualPlanInput => ({
  today,
  books: [],
  records: [],
  cycleRecords: [],
  availability: weekdayAvailability(),
  ...overrides,
})

const nextDay = (date: string): string => {
  const d = parseDate(date)
  d.setDate(d.getDate() + 1)
  return formatDate(d)
}

const pageRecord = (
  bookId: string,
  date: string,
  pages: number,
  id = `r-${bookId}-${date}-${pages}`,
): ProgressRecordData => ({ id, bookId, date, pages })

const cycleRecord = (
  bookId: string,
  date: string,
  unitFrom: number,
  unitTo: number,
  round = 1,
  id = `c-${bookId}-${date}-${unitFrom}-${unitTo}-${round}`,
): CycleRecordData => ({ id, bookId, date, unitFrom, unitTo, round })

describe('annualPlan engine (Task 2)', () => {
  it('2026-12-31 は英文法ポラリス2がメインに出て、金曜(1/1)も学習日に数える', () => {
    const res = computeTodayGoals(makeInput('2026-12-31'))
    expect(res.phase).toBe('prep')
    const mainCards = res.cards.filter((c) => c.role === 'main')
    expect(mainCards).toHaveLength(1)
    const card = mainCards[0]
    expect(card.planId).toBe('eibunpo-polaris-2')
    expect(card.registered).toBe(false)
    expect(card.total).toBe(320)
    expect(card.todayTarget).toBe(107)
    expect(card.todayRemaining).toBe(107)
    expect(card.todayRangeLabel).toBe('P.1〜107')
    expect(card.originalDeadline).toBeNull()
    expect(card.effectiveDeadline).toBe(POLARIS2_EFFECTIVE_DEADLINE)
    expect(res.slots).toHaveLength(2)
    const mainSlot = res.slots.find((s) => s.role === 'main')!
    expect(mainSlot.status).toBe('active')
    expect(mainSlot.planId).toBe('eibunpo-polaris-2')
    const parallelSlot = res.slots.find((s) => s.role === 'parallel')!
    expect(parallelSlot.status).toBe('buffer')
    expect(parallelSlot.message).toBe('予備日')
    expect(res.isStudyDay).toBe(true)
    expect(res.leap).toBeNull()
    expect(res.pastExamTask).toBeNull()
  })

  it('2027-01-03 は新規開始日ではない（予備日）', () => {
    const res = computeTodayGoals(makeInput('2027-01-03'))
    expect(res.phase).toBe('prep')
    expect(res.cards).toEqual([])
    expect(res.slots).toHaveLength(2)
    const main = res.slots.find((s) => s.role === 'main')!
    const parallel = res.slots.find((s) => s.role === 'parallel')!
    expect(main.status).toBe('buffer')
    expect(main.message).toBe('予備日')
    expect(parallel.status).toBe('buffer')
    expect(parallel.message).toBe('予備日')
    expect(res.notice).toContain('予備日')
    expect(res.isStudyDay).toBe(false)
  })

  it('2027-01-04 は The Rules 1 と 速読英熟語 が開始', () => {
    const res = computeTodayGoals(makeInput('2027-01-04'))
    expect(res.cards.map((c) => c.role)).toEqual(['main', 'parallel'])
    const main = res.cards.find((c) => c.role === 'main')!
    const parallel = res.cards.find((c) => c.role === 'parallel')!
    expect(main.planId).toBe('the-rules-1')
    expect(parallel.planId).toBe('sokudoku-eijukugo')
    expect(main.tracking).toBe('units')
    expect(main.todayTarget).toBe(1)
    expect(main.todayRemaining).toBe(1)
    expect(main.todayUnitNumbers[0]).toBe(1)
    expect(main.todayRangeLabel).toBe('第1題')
    expect(main.isReviewDay).toBe(false)
    expect(parallel.tracking).toBe('units')
    expect(parallel.todayTarget).toBe(1)
    expect(parallel.todayUnitNumbers[0]).toBe(1)
    expect(parallel.todayRangeLabel).toBe('第1英文')
  })

  it('2027-01-25 は The Rules 2、2027-02-15 は英文法ファイナル、2027-03-31 は英検EX、2027-06-03 はリンガメタリカ', () => {
    const cases: [string, string, string][] = [
      ['2027-01-25', 'the-rules-2', 'sokudoku-eijukugo'],
      ['2027-02-15', 'final-mondai-nankan', 'sokudoku-eijukugo'],
      ['2027-03-31', 'yatteokitai-500', 'eiken-jun1-tanjukugo'],
      ['2027-06-03', 'porepore', 'lingua-metallica'],
    ]
    for (const [today, mainId, parallelId] of cases) {
      const res = computeTodayGoals(makeInput(today))
      expect(res.cards.find((c) => c.role === 'main')?.planId).toBe(mainId)
      expect(res.cards.find((c) => c.role === 'parallel')?.planId).toBe(parallelId)
      expect(res.slots.find((s) => s.role === 'main')?.planId).toBe(mainId)
      expect(res.slots.find((s) => s.role === 'parallel')?.planId).toBe(parallelId)
    }
  })

  it('メインと並行は同時に2冊出ない', () => {
    for (const role of ['main', 'parallel'] as const) {
      const plans = ANNUAL_PLAN_BOOKS.filter((p) => p.role === role)
      for (let i = 0; i < plans.length; i++) {
        for (let j = i + 1; j < plans.length; j++) {
          const overlap =
            plans[i].plannedStartDate <= plans[j].plannedEndDate &&
            plans[j].plannedStartDate <= plans[i].plannedEndDate
          expect(overlap).toBe(false)
        }
      }
    }
    let cursor = PREP_PHASE.start
    let days = 0
    while (cursor <= PREP_PHASE.end) {
      days += 1
      const res = computeTodayGoals(makeInput(cursor))
      expect(res.cards.filter((c) => c.role === 'main').length).toBeLessThanOrEqual(1)
      expect(res.cards.filter((c) => c.role === 'parallel').length).toBeLessThanOrEqual(1)
      expect(res.slots.filter((s) => s.role === 'main')).toHaveLength(1)
      expect(res.slots.filter((s) => s.role === 'parallel')).toHaveLength(1)
      cursor = nextDay(cursor)
    }
    expect(days).toBe(220)
  })

  it('日曜は基本の学習日数に含めない', () => {
    const sunday = computeTodayGoals(makeInput('2027-01-10'))
    const card = sunday.cards.find((c) => c.role === 'main')!
    expect(card.planId).toBe('the-rules-1')
    expect(card.isStudyDay).toBe(false)
    expect(card.status).toBe('rest')
    expect(card.todayTarget).toBe(0)
    expect(card.todayRemaining).toBe(0)
    expect(card.todayUnitNumbers).toEqual([])
    expect(card.todayRangeLabel).toBeNull()
    expect(sunday.isStudyDay).toBe(false)
    expect(sunday.notice).toBe('今日は予備日（休養・復習・遅れ回収）')
    for (const d of [
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
      '2027-01-09',
    ]) {
      const r = computeTodayGoals(makeInput(d))
      const c = r.cards.find((x) => x.role === 'main')!
      expect(c.todayTarget).toBe(1)
    }
    const avail = weekdayAvailability()
    expect(remainingStudyDays('2027-01-04', '2027-01-09', avail, new Set())).toBe(6)
    expect(remainingStudyDays('2027-01-10', '2027-01-16', avail, new Set())).toBe(6)
    expect(remainingStudyDays('2027-01-10', '2027-01-10', avail, new Set())).toBe(0)
    expect(remainingStudyDays('2027-01-09', '2027-01-04', avail, new Set())).toBe(0)
    expect(studyDayInfo('2027-01-10', avail, new Set())).toEqual({
      studyDay: false,
      capacityMin: 0,
    })
  })

  it('LEAPは計画カードにならず、LEAP固定枠は学習可能時間から除外される', () => {
    const leapBook = makeBook({
      id: 'leap-book',
      title: '改訂版 必携 英単語 LEAP',
      catalogId: 'leap',
      studyMode: 'cycles',
      totalUnits: 2300,
      targetRounds: 3,
    })
    const leapIds = new Set(['leap-book'])
    const mondayOnly = [
      slot({ weekday: 1, start: '18:00', end: '19:00', bookId: 'leap-book' }),
      slot({ weekday: 1, start: '19:00', end: '20:00', bookId: TEST_STUDY_ID }),
    ]
    expect(studyDayInfo('2027-01-04', mondayOnly, leapIds)).toEqual({
      studyDay: false,
      capacityMin: 0,
    })
    expect(normalStudyMinutesOn('2027-01-04', mondayOnly, leapIds)).toBe(0)

    const res = computeTodayGoals(
      makeInput('2027-01-04', { books: [leapBook], availability: mondayOnly }),
    )
    expect(res.leap).not.toBeNull()
    expect(res.leap?.role).toBe('leap')
    expect(res.leap?.bookId).toBe('leap-book')
    expect(res.leap?.isStudyDay).toBe(false)
    expect(res.leap?.total).toBe(6900)
    expect(res.cards.some((c) => c.role === 'leap')).toBe(false)
    expect(res.cards.every((c) => c.planId !== 'leap' && c.bookId !== 'leap-book')).toBe(true)
    expect(res.cards.find((c) => c.role === 'main')?.status).toBe('rest')

    const mixed = [
      ...weekdayAvailability(),
      slot({ weekday: 1, start: '18:00', end: '19:00', bookId: 'leap-book' }),
      slot({ weekday: 1, start: '19:00', end: '19:30', bookId: TEST_STUDY_ID }),
    ]
    expect(studyDayInfo('2027-01-04', mixed, leapIds)).toEqual({
      studyDay: true,
      capacityMin: 120,
    })
    expect(normalStudyMinutesOn('2027-01-04', mixed, leapIds)).toBe(120)
  })

  it('ページ進捗の記録で残り目標が即時更新される', () => {
    const book = planBook('eibunpo-polaris-2', { deadline: '2027-01-02' })
    const withToday = computeTodayGoals(
      makeInput('2026-12-31', {
        books: [book],
        records: [pageRecord(book.id, '2026-12-31', 10)],
      }),
    )
    const card = withToday.cards.find((c) => c.role === 'main')!
    expect(card.registered).toBe(true)
    expect(card.bookId).toBe(book.id)
    expect(card.todayTarget).toBe(107)
    expect(card.doneToday).toBe(10)
    expect(card.todayRemaining).toBe(97)
    expect(card.todayRangeLabel).toBe('P.11〜107')
    expect(card.done).toBe(10)
    expect(card.remaining).toBe(310)
    expect(card.progressPct).toBe(3)

    const withPrev = computeTodayGoals(
      makeInput('2026-12-31', {
        books: [book],
        records: [pageRecord(book.id, '2026-12-30', 10)],
      }),
    )
    const card2 = withPrev.cards.find((c) => c.role === 'main')!
    expect(card2.doneToday).toBe(0)
    expect(card2.done).toBe(10)
    expect(card2.todayTarget).toBe(104)
    expect(card2.todayRemaining).toBe(104)
    expect(card2.todayRangeLabel).toBe('P.11〜114')

    const nearDone = planBook('eibunpo-polaris-2', {
      deadline: '2027-01-02',
      initialDonePages: 319,
    })
    const single = computeTodayGoals(makeInput('2027-01-02', { books: [nearDone] }))
    const singleCard = single.cards.find((c) => c.role === 'main')!
    expect(singleCard.done).toBe(319)
    expect(singleCard.todayTarget).toBe(1)
    expect(singleCard.todayRemaining).toBe(1)
    expect(singleCard.todayRangeLabel).toBe('P.320')
  })

  it('単位記録で残り目標が即時更新され、未完了は完了扱いされない', () => {
    const rules = planBook('the-rules-1')
    const r1 = computeTodayGoals(
      makeInput('2027-01-04', {
        books: [rules],
        cycleRecords: [cycleRecord(rules.id, '2027-01-04', 1, 1)],
      }),
    )
    const main = r1.cards.find((c) => c.role === 'main')!
    expect(main.tracking).toBe('units')
    expect(main.total).toBe(12)
    expect(main.done).toBe(1)
    expect(main.doneToday).toBe(1)
    expect(main.remaining).toBe(11)
    expect(main.todayTarget).toBe(1)
    expect(main.todayRemaining).toBe(0)
    expect(main.todayUnitNumbers).toEqual([])
    expect(main.todayRangeLabel).toBeNull()
    expect(main.status).not.toBe('done')

    const polaris = planBook('eibunpo-polaris-2', { deadline: '2027-01-02' })
    const done = computeTodayGoals(
      makeInput('2026-12-31', {
        books: [polaris],
        records: [pageRecord(polaris.id, '2026-12-31', 320)],
      }),
    )
    const doneCard = done.cards.find((c) => c.role === 'main')!
    expect(doneCard.status).toBe('done')
    expect(doneCard.todayTarget).toBe(0)
    expect(doneCard.todayRemaining).toBe(0)
    expect(doneCard.remaining).toBe(0)
    expect(doneCard.todayRangeLabel).toBeNull()

    const over = computeTodayGoals(
      makeInput('2026-12-31', {
        books: [polaris],
        records: [pageRecord(polaris.id, '2026-12-31', 400)],
      }),
    )
    const overCard = over.cards.find((c) => c.role === 'main')!
    expect(overCard.status).toBe('done')
    expect(overCard.remaining).toBe(0)
    expect(overCard.todayTarget).toBe(0)
    expect(overCard.todayRemaining).toBe(0)
    expect(overCard.progressPct).toBe(100)
    expect(overCard.doneToday).toBe(400)

    // 過剰な単位記録は1..12にクランプされ、他カードに影響しない
    const overUnits = computeTodayGoals(
      makeInput('2027-01-04', {
        books: [rules],
        cycleRecords: [cycleRecord(rules.id, '2027-01-04', 1, 99)],
      }),
    )
    const rulesCard = overUnits.cards.find((c) => c.planId === 'the-rules-1')!
    expect(rulesCard.done).toBe(12)
    expect(rulesCard.remaining).toBe(0)
    expect(rulesCard.status).toBe('done')
    expect(rulesCard.todayRemaining).toBe(0)
    const sok = overUnits.cards.find((c) => c.planId === 'sokudoku-eijukugo')!
    expect(sok.done).toBe(0)
    expect(sok.todayTarget).toBe(1)
    expect(sok.todayRemaining).toBe(1)
    expect(sok.todayUnitNumbers).toEqual([1])

    // 周回が違っても同じ番号は1回だけ数える
    const multiRound = computeTodayGoals(
      makeInput('2027-01-10', {
        books: [rules],
        cycleRecords: [
          cycleRecord(rules.id, '2027-01-05', 1, 3, 1, 'r1'),
          cycleRecord(rules.id, '2027-01-06', 1, 3, 2, 'r2'),
        ],
      }),
    )
    expect(multiRound.cards.find((c) => c.role === 'main')!.done).toBe(3)

    // 最終日: 未完了番号は完了済みを除いた昇順、複数ラベル
    const lastDay = computeTodayGoals(
      makeInput('2027-01-23', {
        books: [rules],
        cycleRecords: [
          cycleRecord(rules.id, '2027-01-10', 1, 3, 1, 'a'),
          cycleRecord(rules.id, '2027-01-11', 5, 6, 1, 'b'),
        ],
      }),
    )
    const lastCard = lastDay.cards.find((c) => c.role === 'main')!
    expect(lastCard.done).toBe(5)
    expect(lastCard.todayTarget).toBe(7)
    expect(lastCard.todayRemaining).toBe(7)
    expect(lastCard.todayUnitNumbers).toEqual([4, 7, 8, 9, 10, 11, 12])
    expect(lastCard.todayRangeLabel).toBe('第4〜12題')
  })

  it('元の期限と計画終了日を区別し、期限が早い本に警告を出す', () => {
    const sok = planBook('sokudoku-eijukugo', { deadline: '2027-02-10' })
    const res = computeTodayGoals(makeInput('2027-01-04', { books: [sok] }))
    const card = res.cards.find((c) => c.role === 'parallel')!
    expect(card.planId).toBe('sokudoku-eijukugo')
    expect(card.originalDeadline).toBe('2027-02-10')
    expect(card.effectiveDeadline).toBe('2027-02-10')
    expect(card.plannedEndDate).toBe('2027-03-30')
    expect(card.warnings).toContain('登録期限（2027-02-10）より計画終了日が48日遅い')
    expect(card.status).toBe('caution')
    expect(card.daysLeftToDeadline).toBe(37)

    const polaris = planBook('eibunpo-polaris-2', { deadline: '2026-12-20' })
    const pr = computeTodayGoals(makeInput('2026-12-31', { books: [polaris] }))
    const pc = pr.cards.find((c) => c.role === 'main')!
    expect(pc.originalDeadline).toBe('2026-12-20')
    expect(pc.effectiveDeadline).toBe('2027-01-02')
    expect(pc.plannedEndDate).toBe('2027-01-02')
    expect(pc.daysLeftToDeadline).toBe(2)
    expect(pc.warnings).toContain('登録期限（2026-12-20）より計画終了日が13日遅い')
  })

  it('期限超過とD=0の警告', () => {
    const jan3 = computeTodayGoals(makeInput('2027-01-03'))
    expect(jan3.cards.find((c) => c.planId === 'eibunpo-polaris-2')).toBeUndefined()
    expect(jan3.slots.find((s) => s.role === 'main')!.status).toBe('buffer')

    const closed = [
      ...weekdayAvailability(),
      slot({ date: '2027-01-23', start: '20:00', end: '20:00' }),
    ]
    const lastDay = computeTodayGoals(makeInput('2027-01-23', { availability: closed }))
    const card = lastDay.cards.find((c) => c.role === 'main')!
    expect(card.planId).toBe('the-rules-1')
    expect(card.warnings).toContain('残りの学習可能日がありません')
    expect(card.todayTarget).toBe(0)
    expect(card.todayRemaining).toBe(0)
    expect(card.status).toBe('rest')

    const overdue = buildPlanWarnings(makeInput('2027-01-24'))
    const polaris = overdue.find((w) => w.planId === 'eibunpo-polaris-2')!
    expect(polaris.messages).toContain('予定終了日を過ぎています')
    expect(polaris.messages).toContain('登録期限を過ぎています')
    const rules = overdue.find((w) => w.planId === 'the-rules-1')!
    expect(rules.messages).toContain('予定終了日を過ぎています')
  })

  it('時間不足警告はページ型のみで、LEAP・テスト固定枠を除外して判定する', () => {
    const leapBook = makeBook({
      id: 'leap-1',
      title: 'LEAP',
      catalogId: 'leap',
      studyMode: 'cycles',
      totalUnits: 2300,
      targetRounds: 3,
    })
    const polaris = planBook('eibunpo-polaris-2', {
      deadline: '2027-01-02',
      minutesPerPage: 2,
    })
    const avail: AvailabilitySlot[] = [
      ...weekdayAvailability(),
      slot({ date: '2026-12-31', start: '20:00', end: '20:30' }),
      slot({ date: '2026-12-31', start: '20:30', end: '21:30', bookId: 'leap-1' }),
      slot({ date: '2026-12-31', start: '21:30', end: '22:30', bookId: TEST_STUDY_ID }),
    ]
    const res = computeTodayGoals(
      makeInput('2026-12-31', { books: [polaris, leapBook], availability: avail }),
    )
    const card = res.cards.find((c) => c.role === 'main')!
    expect(card.todayRemaining).toBe(107)
    expect(card.warnings).toContain('今日の残り時間では足りません（必要 214分 / 残り 30分）')
    expect(card.warnings).toContain('期間内の学習時間が不足しています（不足 370分）')
    expect(card.status).toBe('behind')

    const clipped = computeTodayGoals(
      makeInput('2026-12-31', {
        books: [polaris, leapBook],
        availability: avail,
        nowMin: 21 * 60,
      }),
    )
    const clippedCard = clipped.cards.find((c) => c.role === 'main')!
    expect(clippedCard.warnings).toContain('今日の残り時間では足りません（必要 214分 / 残り 0分）')
    expect(clippedCard.warnings).toContain('期間内の学習時間が不足しています（不足 400分）')

    const tiny = [1, 2, 3, 4, 5, 6].map((w) =>
      slot({ weekday: w, start: '20:00', end: '20:10' }),
    )
    const unitsRes = computeTodayGoals(makeInput('2027-01-04', { availability: tiny }))
    const rulesCard = unitsRes.cards.find((c) => c.role === 'main')!
    expect(rulesCard.tracking).toBe('units')
    expect(rulesCard.todayRemaining).toBe(1)
    expect(rulesCard.warnings.some((w) => w.includes('時間'))).toBe(false)
  })

  it('availabilityが空なら月〜土フォールバック、壊れた枠は無視', () => {
    expect(studyDayInfo('2027-01-04', [], new Set()).studyDay).toBe(true)
    expect(studyDayInfo('2027-01-09', [], new Set()).studyDay).toBe(true)
    expect(studyDayInfo('2027-01-10', [], new Set()).studyDay).toBe(false)
    const broken = [
      slot({ weekday: 1, start: '20:00', end: '20:00' }),
      slot({ weekday: 2, start: '21:00', end: '20:00' }),
    ]
    expect(studyDayInfo('2027-01-04', broken, new Set())).toEqual({
      studyDay: false,
      capacityMin: 0,
    })
    expect(studyDayInfo('2027-01-05', broken, new Set())).toEqual({
      studyDay: false,
      capacityMin: 0,
    })
    expect(normalStudyMinutesOn('2027-01-04', broken, new Set())).toBe(0)
    const okAndBroken = [
      slot({ weekday: 1, start: '20:00', end: '20:00' }),
      slot({ weekday: 1, start: '20:00', end: '20:45' }),
    ]
    expect(studyDayInfo('2027-01-04', okAndBroken, new Set())).toEqual({
      studyDay: true,
      capacityMin: 45,
    })
    expect(normalStudyMinutesOn('2027-01-04', [], new Set())).toBe(0)
    const day = [slot({ weekday: 4, start: '20:00', end: '22:00' })]
    expect(normalStudyMinutesOn('2026-12-31', day, new Set(), 21 * 60)).toBe(60)
    expect(normalStudyMinutesOn('2026-12-31', day, new Set(), 23 * 60)).toBe(0)
    const res = computeTodayGoals(makeInput('2027-01-04', { availability: [] }))
    expect(res.isStudyDay).toBe(true)
    expect(res.cards.find((c) => c.role === 'main')!.isStudyDay).toBe(true)
  })

  it('booksに同じcatalogIdが複数あっても最初の1冊だけ参照する', () => {
    const first = makeBook({
      id: 'first',
      catalogId: 'eibunpo-polaris-2',
      title: '英文法ポラリス2（応用レベル）',
      deadline: '2027-01-02',
      initialDonePages: 100,
    })
    const second = makeBook({
      id: 'second',
      catalogId: 'eibunpo-polaris-2',
      title: '英文法ポラリス2（応用レベル）',
      deadline: '2027-01-02',
      initialDonePages: 200,
    })
    const res = computeTodayGoals(
      makeInput('2026-12-31', {
        books: [first, second],
        records: [
          pageRecord('first', '2026-12-31', 10, 'r1'),
          pageRecord('second', '2026-12-31', 50, 'r2'),
        ],
      }),
    )
    const card = res.cards.find((c) => c.role === 'main')!
    expect(card.bookId).toBe('first')
    expect(card.done).toBe(110)
    expect(card.doneToday).toBe(10)
    expect(card.remaining).toBe(210)

    const byTitle = makeBook({
      id: 'by-title',
      title: '英文法ポラリス2（応用レベル）',
      deadline: '2027-01-02',
    })
    const wrongCatalog = makeBook({
      id: 'wrong-catalog',
      catalogId: 'other',
      title: '英文法ポラリス2（応用レベル）',
      deadline: '2027-01-02',
    })
    const res2 = computeTodayGoals(
      makeInput('2026-12-31', { books: [wrongCatalog, byTitle] }),
    )
    expect(res2.cards.find((c) => c.role === 'main')!.bookId).toBe('by-title')
    expect(bookForPlan('eibunpo-polaris-2', [wrongCatalog, byTitle])?.id).toBe('by-title')
    expect(bookForPlan('unknown-plan', [wrongCatalog, byTitle])).toBeUndefined()
  })

  it('buildPlanWarnings が期間超過・元期限遅れ・時間不足の本だけ返す', () => {
    const books = [
      planBook('eibunpo-polaris-2', { deadline: '2027-01-02' }),
      planBook('sokudoku-eijukugo', { deadline: '2027-02-10' }),
    ]
    const res = buildPlanWarnings(makeInput('2026-12-31', { books }))
    expect(res.map((r) => r.planId)).toEqual(['eibunpo-polaris-2', 'sokudoku-eijukugo'])
    expect(res[0].title).toBe('英文法ポラリス2（応用レベル）')
    // 文法の既定は3分/ページ: 107*3=321分、320*3=960分 / 期間容量360分
    expect(res[0].messages).toContain('今日の残り時間では足りません（必要 321分 / 残り 120分）')
    expect(res[0].messages).toContain('期間内の学習時間が不足しています（不足 600分）')
    expect(res[1].messages).toContain('登録期限（2027-02-10）より計画終了日が48日遅い')

    const overdue = buildPlanWarnings(makeInput('2027-01-24'))
    expect(overdue.map((r) => r.planId).sort()).toEqual([
      'eibunpo-polaris-2',
      'the-rules-1',
    ])
  })

  it('availabilityが空のときは時間不足警告を出さない', () => {
    const polaris = planBook('eibunpo-polaris-2', { deadline: '2027-01-02' })
    const input = makeInput('2026-12-31', { books: [polaris], availability: [] })
    const res = computeTodayGoals(input)
    const card = res.cards.find((c) => c.role === 'main')!
    expect(card.planId).toBe('eibunpo-polaris-2')
    expect(card.remaining).toBeGreaterThan(0)
    expect(card.todayRemaining).toBeGreaterThan(0)
    expect(card.warnings.some((w) => w.includes('時間'))).toBe(false)
    expect(card.warnings.some((w) => w.includes('不足'))).toBe(false)
    const warnings = buildPlanWarnings(input)
    expect(warnings.flatMap((w) => w.messages).some((m) => m.includes('時間'))).toBe(false)
    expect(warnings.find((w) => w.planId === 'eibunpo-polaris-2')).toBeUndefined()
  })

  it('完了済みのページ型本は元の期限が計画終了日より早くても期限遅れ警告を出さない', () => {
    const total =
      ANNUAL_PLAN_BOOKS.find((p) => p.id === 'eibunpo-polaris-2')!.totalPages
    const polaris = planBook('eibunpo-polaris-2', {
      deadline: '2026-12-20',
      initialDonePages: total,
    })
    const input = makeInput('2026-12-31', { books: [polaris] })
    const res = computeTodayGoals(input)
    const card = res.cards.find((c) => c.role === 'main')!
    expect(card.planId).toBe('eibunpo-polaris-2')
    expect(card.remaining).toBe(0)
    expect(card.status).toBe('done')
    expect(card.originalDeadline).toBe('2026-12-20')
    expect(card.plannedEndDate).toBe('2027-01-02')
    expect(card.warnings.some((w) => w.includes('登録期限（2026-12-20）'))).toBe(false)
    expect(card.warnings).toEqual([])
    expect(
      buildPlanWarnings(input).find((w) => w.planId === 'eibunpo-polaris-2'),
    ).toBeUndefined()
  })

  it('tokyoTodayStr は Asia/Tokyo の日付を返す', () => {
    expect(tokyoTodayStr(new Date('2026-12-31T15:30:00Z'))).toBe('2027-01-01')
    expect(tokyoTodayStr(new Date('2026-12-31T14:59:00Z'))).toBe('2026-12-31')
    expect(tokyoNowMin(new Date('2026-12-31T15:30:00Z'))).toBe(30)
    expect(tokyoNowMin(new Date('2026-12-31T00:00:00Z'))).toBe(9 * 60)
  })

  it('フェーズ境界とslots・最終確認・notice', () => {
    expect(planPhaseOf('2026-12-29')).toBe('before')
    expect(planPhaseOf('2026-12-30')).toBe('prep')
    expect(planPhaseOf('2027-08-06')).toBe('prep')
    expect(planPhaseOf('2027-08-07')).toBe('past-exam')
    expect(planPhaseOf('2028-02-05')).toBe('past-exam')
    expect(planPhaseOf('2028-02-06')).toBe('after')

    const before = computeTodayGoals(makeInput('2026-12-29'))
    expect(before.phase).toBe('before')
    expect(before.cards).toEqual([])
    expect(before.slots.map((s) => [s.role, s.status, s.message])).toEqual([
      ['main', 'before-start', '開始前'],
      ['parallel', 'before-start', '開始前'],
    ])
    expect(before.notice).toBe('2026年12月30日から開始')
    expect(before.isFinalReview).toBe(false)

    const after = computeTodayGoals(makeInput('2028-02-06'))
    expect(after.phase).toBe('after')
    expect(after.cards).toEqual([])
    expect(after.slots.map((s) => [s.role, s.status, s.message])).toEqual([
      ['main', 'after-end', '計画完了'],
      ['parallel', 'after-end', '計画完了'],
    ])
    expect(after.isFinalReview).toBe(false)

    const past = computeTodayGoals(makeInput('2027-08-07'))
    expect(past.phase).toBe('past-exam')
    expect(past.cards).toHaveLength(1)
    expect(past.cards[0].role).toBe('past-exam')
    expect(past.slots).toEqual([])
    expect(past.pastExamTask?.subject).toBe('essay')
    expect(past.leap).toBeNull()
    expect(past.isFinalReview).toBe(false)
    expect(computeTodayGoals(makeInput('2028-02-01')).isFinalReview).toBe(true)

    const finalReview = computeTodayGoals(makeInput('2027-07-25'))
    expect(finalReview.phase).toBe('prep')
    expect(finalReview.isFinalReview).toBe(true)
    const mainSlot = finalReview.slots.find((s) => s.role === 'main')!
    expect(mainSlot.status).toBe('final-review')
    expect(mainSlot.message).toBe('最終確認・遅れ回収')
    expect(finalReview.cards.find((c) => c.role === 'main')).toBeUndefined()
    expect(finalReview.cards.find((c) => c.role === 'parallel')!.planId).toBe(
      'lingua-metallica',
    )
    expect(finalReview.notice).toContain('予備日')
  })
})

describe('annualPlan engine (Task 3)', () => {
  const titleOf = (planId: string): string =>
    ANNUAL_PLAN_BOOKS.find((b) => b.id === planId)!.title

  it('The Rulesは18学習日を新規12・復習6に配分する', () => {
    const rules = planBook('the-rules-1')
    let newDays = 0
    let reviewDays = 0
    let cursor = '2027-01-04'
    while (cursor <= '2027-01-23') {
      const res = computeTodayGoals(makeInput(cursor, { books: [rules] }))
      const card = res.cards.find((c) => c.role === 'main')!
      if (card.isStudyDay) {
        if (card.isReviewDay) reviewDays += 1
        else newDays += 1
      } else {
        expect(card.isReviewDay).toBe(false)
        expect(card.todayTarget).toBe(0)
      }
      cursor = nextDay(cursor)
    }
    expect(newDays).toBe(12)
    expect(reviewDays).toBe(6)

    const d4 = computeTodayGoals(makeInput('2027-01-04', { books: [rules] })).cards.find(
      (c) => c.role === 'main',
    )!
    expect(d4.todayTarget).toBe(1)
    expect(d4.isReviewDay).toBe(false)
    const d5 = computeTodayGoals(makeInput('2027-01-05', { books: [rules] })).cards.find(
      (c) => c.role === 'main',
    )!
    expect(d5.todayTarget).toBe(1)

    // 順調（1/4, 1/5 記録済み）なら 1/6 は復習日で新規目標0
    const onSchedule = computeTodayGoals(
      makeInput('2027-01-06', {
        books: [rules],
        cycleRecords: [
          cycleRecord(rules.id, '2027-01-04', 1, 1, 1, 'r1'),
          cycleRecord(rules.id, '2027-01-05', 2, 2, 1, 'r2'),
        ],
      }),
    ).cards.find((c) => c.role === 'main')!
    expect(onSchedule.isReviewDay).toBe(true)
    expect(onSchedule.todayTarget).toBe(0)
    expect(onSchedule.todayRemaining).toBe(0)
    expect(onSchedule.behindAmount).toBe(0)
    expect(onSchedule.status).toBe('on_track')

    // 未完了のまま復習日に来た想定では遅れ回収として新規を割り当てる
    const behind = computeTodayGoals(
      makeInput('2027-01-06', { books: [rules] }),
    ).cards.find((c) => c.role === 'main')!
    expect(behind.isReviewDay).toBe(true)
    expect(behind.todayTarget).toBeGreaterThanOrEqual(1)
    expect(behind.todayRemaining).toBe(1)
    expect(behind.behindAmount).toBeGreaterThan(0)
    expect(behind.status).toBe('behind')

    // 1/4 に1題記録済みなら残り0
    const recordedToday = computeTodayGoals(
      makeInput('2027-01-04', {
        books: [rules],
        cycleRecords: [cycleRecord(rules.id, '2027-01-04', 1, 1)],
      }),
    ).cards.find((c) => c.role === 'main')!
    expect(recordedToday.done).toBe(1)
    expect(recordedToday.doneToday).toBe(1)
    expect(recordedToday.todayTarget).toBe(1)
    expect(recordedToday.todayRemaining).toBe(0)
    expect(recordedToday.status).not.toBe('done')
  })

  it('復習パターン型の完了は12題すべて記録したとき', () => {
    const rules = planBook('the-rules-1')
    const eleven = computeTodayGoals(
      makeInput('2027-01-04', {
        books: [rules],
        cycleRecords: [cycleRecord(rules.id, '2027-01-04', 1, 11, 1, 'a')],
      }),
    ).cards.find((c) => c.role === 'main')!
    expect(eleven.done).toBe(11)
    expect(eleven.remaining).toBe(1)
    expect(eleven.status).not.toBe('done')

    const twelve = computeTodayGoals(
      makeInput('2027-01-04', {
        books: [rules],
        cycleRecords: [
          cycleRecord(rules.id, '2027-01-04', 1, 11, 1, 'a'),
          cycleRecord(rules.id, '2027-01-04', 12, 12, 1, 'b'),
        ],
      }),
    ).cards.find((c) => c.role === 'main')!
    expect(twelve.done).toBe(12)
    expect(twelve.remaining).toBe(0)
    expect(twelve.todayTarget).toBe(0)
    expect(twelve.status).toBe('done')
  })

  it('LEAPカードは既存の周回計算を読むだけで計画カードに混ざらない', () => {
    const leapBook = makeBook({
      id: 'leap-1',
      title: '改訂版 必携 英単語 LEAP',
      catalogId: 'leap',
      studyMode: 'cycles',
      totalUnits: 2300,
      targetRounds: 3,
      startDate: '2026-12-01',
      deadline: '2027-06-30',
    })
    const leapRecords = [
      cycleRecord('leap-1', '2026-12-31', 1, 100, 1, 'l1'),
      cycleRecord('leap-1', '2027-01-04', 1, 10, 1, 'l2'),
      cycleRecord('leap-1', '2027-01-04', 101, 120, 1, 'l3'),
    ]
    const res = computeTodayGoals(
      makeInput('2027-01-04', { books: [leapBook], cycleRecords: leapRecords }),
    )
    const leap = res.leap!
    expect(leap).not.toBeNull()
    expect(leap.role).toBe('leap')
    expect(leap.planId).toBe('leap')
    expect(leap.bookId).toBe('leap-1')
    expect(leap.title).toBe(leapBook.title)
    expect(leap.registered).toBe(true)
    expect(leap.total).toBe(cycleGrandTotal(leapBook))
    expect(leap.total).toBe(6900)
    expect(leap.done).toBe(calcCycleDonePairs(leapBook, leapRecords))
    expect(leap.done).toBe(130)
    expect(leap.doneToday).toBe(30)
    expect(leap.remaining).toBe(6770)
    expect(leap.todayTarget).toBeNull()
    expect(leap.todayRemaining).toBeNull()
    expect(leap.todayRangeLabel).toBeNull()
    expect(leap.todayUnitNumbers).toEqual([])
    expect(leap.workItems).toEqual(['既存のLEAP専用時間で継続'])
    expect(leap.plannedStartDate).toBe('2026-12-01')
    expect(leap.plannedEndDate).toBe('2027-06-30')
    expect(leap.originalDeadline).toBe('2027-06-30')
    expect(leap.effectiveDeadline).toBe('2027-06-30')
    expect(leap.status).toBe('on_track')
    expect(leap.behindAmount).toBe(0)
    expect(leap.warnings).toEqual([])
    expect(res.cards.some((c) => c.role === 'leap' || c.planId === 'leap')).toBe(false)
    expect(res.cards.map((c) => c.role)).toEqual(['main', 'parallel'])

    const none = computeTodayGoals(makeInput('2027-01-04'))
    expect(none.leap).toBeNull()

    const completed = makeBook({
      id: 'leap-2',
      title: 'LEAP',
      catalogId: 'leap',
      studyMode: 'cycles',
      totalUnits: 2300,
      targetRounds: 3,
      initialDoneUnits: 6900,
    })
    const doneRes = computeTodayGoals(makeInput('2027-01-04', { books: [completed] }))
    expect(doneRes.leap?.done).toBe(6900)
    expect(doneRes.leap?.remaining).toBe(0)
    expect(doneRes.leap?.status).toBe('done')
  })

  it('LEAPカードは休養日や過去問フェーズの日曜でも表示され、isStudyDayだけがfalseになる', () => {
    const leapBook = makeBook({
      id: 'leap-rest',
      title: '改訂版 必携 英単語 LEAP',
      catalogId: 'leap',
      studyMode: 'cycles',
      totalUnits: 2300,
      targetRounds: 3,
      startDate: '2026-12-01',
      deadline: '2027-06-30',
    })
    const leapRecords = [cycleRecord('leap-rest', '2026-12-31', 1, 50, 1, 'r1')]

    // 準備フェーズの日曜（2027-01-10）: メインはrestだがLEAPは表示
    const sunday = computeTodayGoals(
      makeInput('2027-01-10', { books: [leapBook], cycleRecords: leapRecords }),
    )
    expect(sunday.isStudyDay).toBe(false)
    expect(sunday.leap).not.toBeNull()
    expect(sunday.leap?.role).toBe('leap')
    expect(sunday.leap?.total).toBe(6900)
    expect(sunday.leap?.done).toBe(50)
    expect(sunday.leap?.isStudyDay).toBe(false)
    expect(sunday.leap?.status).toBe('on_track')
    expect(sunday.cards.some((c) => c.role === 'leap')).toBe(false)
    expect(sunday.cards.find((c) => c.role === 'main')?.status).toBe('rest')

    // 過去問フェーズの日曜（2027-08-08）: カードは空・restだがLEAPは継続
    const pastSunday = computeTodayGoals(
      makeInput('2027-08-08', { books: [leapBook], cycleRecords: leapRecords }),
    )
    expect(pastSunday.phase).toBe('past-exam')
    expect(pastSunday.cards).toEqual([])
    expect(pastSunday.notice).toBe('今日は予備日（休養）')
    expect(pastSunday.leap).not.toBeNull()
    expect(pastSunday.leap?.role).toBe('leap')
    expect(pastSunday.leap?.bookId).toBe('leap-rest')
    expect(pastSunday.leap?.isStudyDay).toBe(false)

    // 通常学習時間がLEAP/テスト固定枠のみの日も同様に表示
    const leapOnly = [
      slot({ weekday: 1, start: '18:00', end: '19:00', bookId: 'leap-rest' }),
      slot({ weekday: 1, start: '19:00', end: '20:00', bookId: TEST_STUDY_ID }),
    ]
    const noNormal = computeTodayGoals(
      makeInput('2027-01-04', { books: [leapBook], availability: leapOnly }),
    )
    expect(noNormal.isStudyDay).toBe(false)
    expect(noNormal.leap?.role).toBe('leap')
    expect(noNormal.leap?.isStudyDay).toBe(false)
  })

  it('2027-08-07から過去問フェーズに切り替わり、8/6以前は過去問を表示しない', () => {
    const before = computeTodayGoals(makeInput('2027-08-06'))
    expect(before.phase).toBe('prep')
    expect(before.pastExamTask).toBeNull()
    expect(before.cards.some((c) => c.role === 'past-exam')).toBe(false)

    const sat = computeTodayGoals(makeInput('2027-08-07'))
    expect(sat.phase).toBe('past-exam')
    expect(sat.slots).toEqual([])
    expect(sat.isFinalReview).toBe(false)
    expect(sat.pastExamTask).toMatchObject({
      subject: 'essay',
      bookId: 'sfc-shoronbun',
      task: '小論文・答案作成と見直し',
      periodLabel: '8〜9月',
    })
    expect(sat.pastExamTask!.periodGoals).toHaveLength(3)
    expect(sat.pastExamTask!.periodGoals).toContain('過去問の出題傾向を把握')
    expect(sat.cards).toHaveLength(1)
    const satCard = sat.cards[0]
    expect(satCard.role).toBe('past-exam')
    expect(satCard.planId).toBe('sfc-shoronbun')
    expect(satCard.registered).toBe(false)
    expect(satCard.bookId).toBeUndefined()
    expect(satCard.tracking).toBe('units')
    expect(satCard.unitLabel).toBe('回')
    expect(satCard.total).toBeNull()
    expect(satCard.remaining).toBeNull()
    expect(satCard.done).toBe(0)
    expect(satCard.doneToday).toBe(0)
    expect(satCard.todayTarget).toBe(1)
    expect(satCard.todayRemaining).toBe(1)
    expect(satCard.todayRangeLabel).toBe('1回分')
    expect(satCard.todayUnitNumbers).toEqual([])
    expect(satCard.workItems).toEqual(['小論文・答案作成と見直し'])
    expect(satCard.plannedStartDate).toBe('2027-08-07')
    expect(satCard.plannedEndDate).toBe('2028-02-05')
    expect(satCard.originalDeadline).toBeNull()
    expect(satCard.effectiveDeadline).toBeNull()
    expect(satCard.progressPct).toBe(0)
    expect(satCard.status).toBe('on_track')
    expect(satCard.behindAmount).toBe(0)
    expect(satCard.warnings).toEqual([])
    expect(sat.notice).toBeNull()

    const mon = computeTodayGoals(makeInput('2027-08-09'))
    expect(mon.phase).toBe('past-exam')
    expect(mon.pastExamTask).toMatchObject({ subject: 'english', bookId: 'sfc-eigo-kakomon' })
    expect(mon.cards).toHaveLength(1)
    expect(mon.cards[0].planId).toBe('sfc-eigo-kakomon')
    expect(mon.cards[0].workItems).toEqual(['SFC英語・過去問演習'])

    const sun = computeTodayGoals(makeInput('2027-08-08'))
    expect(sun.phase).toBe('past-exam')
    expect(sun.cards).toEqual([])
    expect(sun.pastExamTask).toMatchObject({ subject: 'rest' })
    expect(sun.pastExamTask?.bookId).toBeUndefined()
    expect(sun.notice).toBe('今日は予備日（休養）')
    expect(sun.isStudyDay).toBe(false)

    // LEAP は過去問フェーズでも継続
    const leapBook = makeBook({
      id: 'leap-1',
      title: 'LEAP',
      catalogId: 'leap',
      studyMode: 'cycles',
      totalUnits: 2300,
      targetRounds: 3,
    })
    const withLeap = computeTodayGoals(makeInput('2027-08-07', { books: [leapBook] }))
    expect(withLeap.leap?.role).toBe('leap')
    expect(withLeap.leap?.total).toBe(6900)
    expect(withLeap.cards.map((c) => c.role)).toEqual(['past-exam'])

    const finalReview = computeTodayGoals(makeInput('2028-02-01'))
    expect(finalReview.phase).toBe('past-exam')
    expect(finalReview.isFinalReview).toBe(true)
    expect(finalReview.pastExamTask).toMatchObject({
      subject: 'essay',
      bookId: 'sfc-shoronbun',
      periodLabel: '2/1〜2/5',
    })
    const frCard = finalReview.cards[0]
    expect(frCard.role).toBe('past-exam')
    expect(frCard.todayTarget).toBe(0)
    expect(frCard.todayRemaining).toBe(0)
    expect(frCard.todayRangeLabel).toBeNull()
    expect(frCard.workItems).toEqual([
      '新しい参考書には手を出さない',
      '既習範囲と過去問の間違いを確認する',
      '無理な詰め込みを行わない',
    ])
    expect(frCard.status).toBe('on_track')

    const oct = computeTodayGoals(makeInput('2027-10-01'))
    expect(oct.pastExamTask?.periodLabel).toBe('10〜11月')
  })

  it('過去問カードは1回分を記録すると回数が増える', () => {
    const book = planBook('sfc-eigo-kakomon', { deadline: '2028-02-05' })
    const one = computeTodayGoals(
      makeInput('2027-08-09', {
        books: [book],
        cycleRecords: [cycleRecord(book.id, '2027-08-09', 1, 1, 1, 'p1')],
      }),
    )
    const card = one.cards.find((c) => c.role === 'past-exam')!
    expect(card.registered).toBe(true)
    expect(card.bookId).toBe(book.id)
    expect(card.done).toBe(1)
    expect(card.doneToday).toBe(1)
    expect(card.todayTarget).toBe(1)
    expect(card.todayRemaining).toBe(0)
    expect(card.todayRangeLabel).toBeNull()
    expect(card.originalDeadline).toBe('2028-02-05')
    expect(card.effectiveDeadline).toBe('2028-02-05')
    expect(card.daysLeftToDeadline).toBe(180)
    expect(card.status).toBe('on_track')

    // 全round・全日付の行数を数える
    const multi = computeTodayGoals(
      makeInput('2027-08-09', {
        books: [book],
        cycleRecords: [
          cycleRecord(book.id, '2027-08-03', 1, 1, 1, 'm1'),
          cycleRecord(book.id, '2027-08-06', 1, 1, 2, 'm2'),
          cycleRecord(book.id, '2027-08-09', 1, 1, 1, 'm3'),
        ],
      }),
    )
    const multiCard = multi.cards.find((c) => c.role === 'past-exam')!
    expect(multiCard.done).toBe(3)
    expect(multiCard.doneToday).toBe(1)
    expect(multiCard.todayRemaining).toBe(0)

    const overdueBook = planBook('sfc-eigo-kakomon', { deadline: '2027-08-08' })
    const over = computeTodayGoals(makeInput('2027-08-09', { books: [overdueBook] }))
    const overCard = over.cards.find((c) => c.role === 'past-exam')!
    expect(overCard.status).toBe('overdue')
    expect(overCard.daysLeftToDeadline).toBe(-1)
    expect(overCard.warnings).toContain('登録期限を過ぎています')
  })

  it('タイムラインは準備フェーズを隙間なく区切り、bufferとfinal-reviewを含む', () => {
    const rows = buildPlanTimeline()
    expect(rows[0].start).toBe('2026-12-30')
    expect(rows[rows.length - 1].end).toBe('2027-08-06')
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].start).toBe(nextDay(rows[i - 1].end))
    }

    const buffers = rows.filter((r) => r.kind === 'buffer')
    expect(buffers.map((r) => r.start)).toEqual([
      '2027-01-03',
      '2027-01-24',
      '2027-02-14',
      '2027-03-07',
      '2027-03-28',
      '2027-04-25',
      '2027-05-16',
      '2027-06-13',
      '2027-07-04',
    ])
    expect(buffers.every((r) => r.start === r.end)).toBe(true)
    expect(buffers.find((r) => r.start === '2027-01-03')!.parallelBookIds).toEqual([])
    expect(buffers.find((r) => r.start === '2027-01-24')!.parallelBookIds).toEqual([
      'sokudoku-eijukugo',
    ])
    expect(buffers.find((r) => r.start === '2027-04-25')!.parallelBookIds).toEqual([
      'eiken-jun1-tanjukugo',
    ])
    expect(buffers.find((r) => r.start === '2027-06-13')!.parallelBookIds).toEqual([
      'lingua-metallica',
    ])

    const finalReviews = rows.filter((r) => r.kind === 'final-review')
    expect(finalReviews).toHaveLength(1)
    expect(finalReviews[0]).toMatchObject({
      kind: 'final-review',
      start: '2027-07-25',
      end: '2027-08-06',
      parallelBookIds: ['lingua-metallica'],
    })
    expect(finalReviews[0].mainBookId).toBeUndefined()

    const periods = rows.filter((r) => r.kind === 'period')
    expect(periods).toHaveLength(10)
    expect(periods[0]).toMatchObject({
      kind: 'period',
      start: '2026-12-30',
      end: '2027-01-02',
      mainBookId: 'eibunpo-polaris-2',
      parallelBookIds: [],
    })
    expect(periods[1]).toMatchObject({
      start: '2027-01-04',
      end: '2027-01-23',
      mainBookId: 'the-rules-1',
      parallelBookIds: ['sokudoku-eijukugo'],
    })
    const lateMarch = periods.find((r) => r.mainBookId === 'yatteokitai-500')!
    expect(lateMarch.parallelBookIds).toEqual([
      'sokudoku-eijukugo',
      'eiken-jun1-tanjukugo',
    ])
    const hyper = periods.find((r) => r.mainBookId === 'hyper-training-3')!
    expect(hyper.start).toBe('2027-07-05')
    expect(hyper.end).toBe('2027-07-24')
    expect(hyper.parallelBookIds).toEqual(['lingua-metallica'])
  })

  it('月間カレンダーは日曜始まりの7列で、フェーズ・参考書・予備日・最終確認を返す', () => {
    const dec = buildMonthCells(2026, 12, makeInput('2026-12-31'))
    expect(dec).toHaveLength(35)
    expect(dec[0]).toEqual({
      date: null,
      day: null,
      phase: null,
      mainTitle: null,
      parallelTitle: null,
      isToday: false,
      isBuffer: false,
      isFinalReview: false,
      hasWarning: false,
    })
    expect(dec[1].date).toBeNull()
    expect(dec.filter((c) => c.date === null)).toHaveLength(4)
    const d31 = dec.find((c) => c.date === '2026-12-31')!
    expect(d31).toMatchObject({
      day: 31,
      phase: 'prep',
      mainTitle: titleOf('eibunpo-polaris-2'),
      parallelTitle: null,
      isToday: true,
      isBuffer: false,
      isFinalReview: false,
    })
    const d30 = dec.find((c) => c.date === '2026-12-30')!
    expect(d30.mainTitle).toBe(titleOf('eibunpo-polaris-2'))
    expect(d30.isToday).toBe(false)
    const d29 = dec.find((c) => c.date === '2026-12-29')!
    expect(d29).toMatchObject({
      phase: 'before',
      mainTitle: null,
      parallelTitle: null,
      hasWarning: false,
    })

    const jan = buildMonthCells(2027, 1, makeInput('2027-01-15'))
    expect(jan).toHaveLength(42)
    expect(jan[0].date).toBeNull()
    const jan3 = jan.find((c) => c.date === '2027-01-03')!
    expect(jan3).toMatchObject({
      phase: 'prep',
      mainTitle: null,
      parallelTitle: null,
      isBuffer: true,
      isFinalReview: false,
    })
    const jan4 = jan.find((c) => c.date === '2027-01-04')!
    expect(jan4).toMatchObject({
      phase: 'prep',
      mainTitle: titleOf('the-rules-1'),
      parallelTitle: titleOf('sokudoku-eijukugo'),
      isBuffer: false,
      isToday: false,
    })
    expect(jan.find((c) => c.date === '2027-01-15')!.isToday).toBe(true)
    const jan24 = jan.find((c) => c.date === '2027-01-24')!
    expect(jan24).toMatchObject({
      mainTitle: null,
      parallelTitle: titleOf('sokudoku-eijukugo'),
      isBuffer: true,
    })
    const jan25 = jan.find((c) => c.date === '2027-01-25')!
    expect(jan25).toMatchObject({
      mainTitle: titleOf('the-rules-2'),
      parallelTitle: titleOf('sokudoku-eijukugo'),
      isBuffer: false,
    })

    const aug = buildMonthCells(2027, 8, makeInput('2027-08-07'))
    expect(aug).toHaveLength(35)
    expect(aug[0].date).toBe('2027-08-01')
    const aug6 = aug.find((c) => c.date === '2027-08-06')!
    expect(aug6).toMatchObject({
      phase: 'prep',
      mainTitle: null,
      parallelTitle: titleOf('lingua-metallica'),
      isFinalReview: true,
      isBuffer: false,
    })
    const aug7 = aug.find((c) => c.date === '2027-08-07')!
    expect(aug7).toMatchObject({
      phase: 'past-exam',
      mainTitle: null,
      parallelTitle: null,
      isFinalReview: false,
      isBuffer: false,
      isToday: true,
    })
    expect(aug.find((c) => c.date === '2027-08-08')!.phase).toBe('past-exam')

    const feb = buildMonthCells(2028, 2, makeInput('2028-02-03'))
    expect(feb).toHaveLength(35)
    expect(feb[0].date).toBeNull()
    expect(feb[1].date).toBeNull()
    expect(feb[2].date).toBe('2028-02-01')
    for (const date of [
      '2028-02-01',
      '2028-02-02',
      '2028-02-03',
      '2028-02-04',
      '2028-02-05',
    ]) {
      const cell = feb.find((c) => c.date === date)!
      expect(cell.phase).toBe('past-exam')
      expect(cell.isFinalReview).toBe(true)
      expect(cell.isBuffer).toBe(false)
      expect(cell.mainTitle).toBeNull()
      expect(cell.parallelTitle).toBeNull()
    }
    expect(feb.find((c) => c.date === '2028-02-03')!.isToday).toBe(true)
    const feb6 = feb.find((c) => c.date === '2028-02-06')!
    expect(feb6).toMatchObject({
      phase: 'after',
      isFinalReview: false,
      isBuffer: false,
      mainTitle: null,
      parallelTitle: null,
      isToday: false,
    })
  })

  it('月間カレンダーのhasWarningはアクティブ本の警告とplannedEnd超過の未完了を示す', () => {
    const sok = planBook('sokudoku-eijukugo', { deadline: '2027-02-10' })
    const polaris = planBook('eibunpo-polaris-2', { deadline: '2027-01-02' })
    const input = makeInput('2027-01-15', {
      books: [sok, polaris],
      records: [pageRecord(polaris.id, '2026-12-30', 320)],
    })
    const jan = buildMonthCells(2027, 1, input)
    expect(jan.find((c) => c.date === '2027-01-03')!.hasWarning).toBe(false)
    expect(jan.find((c) => c.date === '2027-01-04')!.hasWarning).toBe(true)

    const mar = buildMonthCells(2027, 3, input)
    expect(mar.find((c) => c.date === '2027-03-30')!.hasWarning).toBe(true)
    expect(mar.find((c) => c.date === '2027-03-31')!.hasWarning).toBe(true)
  })

  it('progressSummaryForPlan は計画単位の進捗サマリを返す', () => {
    const rules = planBook('the-rules-1')
    expect(
      progressSummaryForPlan(
        'the-rules-1',
        [rules],
        [],
        [cycleRecord(rules.id, '2027-01-04', 1, 3, 1, 'p1')],
      ),
    ).toEqual({ done: 3, total: 12, pct: 25 })
    expect(progressSummaryForPlan('the-rules-1', [], [], [])).toEqual({
      done: 0,
      total: 12,
      pct: 0,
    })
    const polaris = planBook('eibunpo-polaris-2', { initialDonePages: 100 })
    expect(
      progressSummaryForPlan(
        'eibunpo-polaris-2',
        [polaris],
        [pageRecord(polaris.id, '2026-12-30', 10)],
        [],
      ),
    ).toEqual({ done: 110, total: 320, pct: 34 })
  })
})
