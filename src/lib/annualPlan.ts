import {
  ANNUAL_PLAN_BOOKS,
  PREP_PHASE,
  PAST_EXAM_PHASE,
  PAST_EXAM_WEEKDAYS,
  PAST_EXAM_PERIOD_GOALS,
  annualPlanBook,
  type AnnualPlanBook,
  type AnnualTracking,
} from '../data/annualPlan'
import type { AvailabilitySlot } from '../data/dayplanStore'
import { addDays, minutesPerPageFor, slotsForDate } from './dayplan'
import { isLeapBook } from './leap'
import {
  parseDate,
  daysBetween,
  calcTotalDone,
  calcCycleDonePairs,
  cycleGrandTotal,
  scoreCycleOnDate,
  type BookData,
  type ProgressRecordData,
  type CycleRecordData,
} from './progress'
import { isTestStudyId } from './testStudy'

export type PlanGoalStatus =
  | 'done'
  | 'not_started'
  | 'overdue'
  | 'rest'
  | 'behind'
  | 'caution'
  | 'on_track'

export type GoalRole = 'main' | 'parallel' | 'past-exam' | 'leap'

export type StudyGoalCard = {
  planId: string
  role: GoalRole
  title: string
  shortTitle: string
  coverUrl?: string
  bookId?: string
  registered: boolean
  tracking: AnnualTracking
  unitLabel: string
  total: number | null
  done: number
  remaining: number | null
  doneToday: number
  todayTarget: number | null
  todayRemaining: number | null
  todayRangeLabel: string | null
  todayUnitNumbers: number[]
  workItems: string[]
  plannedStartDate: string
  plannedEndDate: string
  originalDeadline: string | null
  effectiveDeadline: string | null
  daysLeftToDeadline: number | null
  progressPct: number
  status: PlanGoalStatus
  behindAmount: number
  warnings: string[]
  isStudyDay: boolean
  isReviewDay: boolean
}

export type SlotInfo = {
  role: 'main' | 'parallel'
  status: 'active' | 'buffer' | 'final-review' | 'rest' | 'before-start' | 'after-end'
  planId?: string
  message: string
}

export type PastExamDayTask = {
  subject: 'english' | 'essay' | 'rest'
  bookId?: string
  task: string
  periodLabel: string
  periodGoals: string[]
}

export type TodayAnnualGoals = {
  today: string
  phase: 'before' | 'prep' | 'past-exam' | 'after'
  isStudyDay: boolean
  isFinalReview: boolean
  cards: StudyGoalCard[]
  leap: StudyGoalCard | null
  slots: SlotInfo[]
  pastExamTask: PastExamDayTask | null
  notice: string | null
}

export type AnnualPlanInput = {
  today: string
  books: BookData[]
  records: ProgressRecordData[]
  cycleRecords: CycleRecordData[]
  availability: AvailabilitySlot[]
  nowMin?: number
}

export type TimelineRow = {
  kind: 'period' | 'buffer' | 'final-review'
  start: string
  end: string
  mainBookId?: string
  parallelBookIds: string[]
}

export type MonthCell = {
  date: string | null
  day: number | null
  phase: 'prep' | 'past-exam' | 'before' | 'after' | null
  mainTitle: string | null
  parallelTitle: string | null
  isToday: boolean
  isBuffer: boolean
  isFinalReview: boolean
  hasWarning: boolean
}

const TOKYO_OFFSET_MS = 9 * 60 * 60 * 1000

// Asia/Tokyo は夏時間なし（常に UTC+9）。
export function tokyoTodayStr(now: Date = new Date()): string {
  const d = new Date(now.getTime() + TOKYO_OFFSET_MS)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function tokyoNowMin(now: Date = new Date()): number {
  const d = new Date(now.getTime() + TOKYO_OFFSET_MS)
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}

export type PlanPhase = 'before' | 'prep' | 'past-exam' | 'after'

export function planPhaseOf(date: string): PlanPhase {
  if (date < PREP_PHASE.start) return 'before'
  if (date <= PREP_PHASE.end) return 'prep'
  if (date <= PAST_EXAM_PHASE.end) return 'past-exam'
  return 'after'
}

export function isFinalReviewDate(date: string): boolean {
  const phase = planPhaseOf(date)
  if (phase === 'prep') {
    return date >= PREP_PHASE.finalReviewStart && date <= PREP_PHASE.end
  }
  if (phase === 'past-exam') {
    return date >= PAST_EXAM_PHASE.finalReviewStart && date <= PAST_EXAM_PHASE.end
  }
  return false
}

export function bookForPlan(planId: string, books: BookData[]): BookData | undefined {
  const plan = annualPlanBook(planId)
  if (!plan) return undefined
  return books.find(
    (b) => b.catalogId === plan.id || (b.catalogId === undefined && b.title === plan.title),
  )
}

export function leapBookIdsOf(books: BookData[]): Set<string> {
  return new Set(books.filter((b) => isLeapBook(b)).map((b) => b.id))
}

function normalMinutesOfSlots(
  slots: { startMin: number; endMin: number; bookId?: string }[],
  leapBookIds: Set<string>,
  nowMin?: number,
): number {
  let total = 0
  for (const s of slots) {
    if (!(s.endMin > s.startMin)) continue
    if (isTestStudyId(s.bookId ?? '')) continue
    if (s.bookId && leapBookIds.has(s.bookId)) continue
    const start = nowMin === undefined ? s.startMin : Math.max(s.startMin, nowMin)
    if (s.endMin > start) total += s.endMin - start
  }
  return Math.max(0, total)
}

export function normalStudyMinutesOn(
  date: string,
  availability: AvailabilitySlot[],
  leapBookIds: Set<string>,
  nowMin?: number,
): number {
  if (parseDate(date).getDay() === 0) return 0
  if (availability.length === 0) return 0
  return normalMinutesOfSlots(slotsForDate(availability, date), leapBookIds, nowMin)
}

export function studyDayInfo(
  date: string,
  availability: AvailabilitySlot[],
  leapBookIds: Set<string>,
): { studyDay: boolean; capacityMin: number } {
  if (parseDate(date).getDay() === 0) return { studyDay: false, capacityMin: 0 }
  if (availability.length === 0) return { studyDay: true, capacityMin: 0 }
  const capacityMin = normalMinutesOfSlots(
    slotsForDate(availability, date),
    leapBookIds,
  )
  return capacityMin > 0
    ? { studyDay: true, capacityMin }
    : { studyDay: false, capacityMin: 0 }
}

export function remainingStudyDays(
  from: string,
  to: string,
  availability: AvailabilitySlot[],
  leapBookIds: Set<string> = new Set(),
): number {
  if (from > to) return 0
  let count = 0
  let cursor = from
  while (cursor <= to) {
    if (studyDayInfo(cursor, availability, leapBookIds).studyDay) count += 1
    cursor = addDays(cursor, 1)
  }
  return count
}

type EngineContext = {
  input: AnnualPlanInput
  leapBookIds: Set<string>
  todayStudyDay: boolean
}

function unitNumbersForRecord(r: CycleRecordData, totalUnits: number): number[] {
  if (!Number.isInteger(r.unitFrom) || !Number.isInteger(r.unitTo)) return []
  if (!Number.isInteger(r.round) || r.round < 1) return []
  if (r.unitFrom < 1 || r.unitTo < 1) return []
  const lo = Math.max(1, Math.min(r.unitFrom, r.unitTo))
  const hi = Math.min(totalUnits, Math.max(r.unitFrom, r.unitTo))
  if (hi < lo) return []
  const out: number[] = []
  for (let u = lo; u <= hi; u++) out.push(u)
  return out
}

function evaluatePlan(plan: AnnualPlanBook, ctx: EngineContext): StudyGoalCard {
  const { today, books, records, cycleRecords, availability, nowMin } = ctx.input
  const book = bookForPlan(plan.id, books)
  const tracking = plan.tracking
  const unitLabel = plan.unitLabel
  const total = tracking === 'pages' ? plan.totalPages : (plan.totalUnits ?? null)
  const inPeriod = today >= plan.plannedStartDate && today <= plan.plannedEndDate

  let done = 0
  let doneToday = 0
  let remaining: number | null = 0
  let undoneUnits: number[] = []

  if (tracking === 'pages') {
    done = book ? calcTotalDone(book, records) : 0
    doneToday = book
      ? records
          .filter((r) => r.bookId === book.id && r.date === today)
          .reduce((sum, r) => sum + r.pages, 0)
      : 0
    remaining = Math.max(0, (total ?? 0) - done)
  } else {
    const totalUnits = total ?? 0
    const covered = new Set<number>()
    const coveredToday = new Set<number>()
    if (book && totalUnits > 0) {
      for (const r of cycleRecords) {
        if (r.bookId !== book.id) continue
        for (const n of unitNumbersForRecord(r, totalUnits)) {
          covered.add(n)
          if (r.date === today) coveredToday.add(n)
        }
      }
    }
    done = covered.size
    doneToday = coveredToday.size
    for (let u = 1; u <= totalUnits; u++) {
      if (!covered.has(u)) undoneUnits.push(u)
    }
    remaining = total === null ? null : undoneUnits.length
  }

  const D =
    today <= plan.plannedEndDate
      ? remainingStudyDays(today, plan.plannedEndDate, availability, ctx.leapBookIds)
      : 0
  const studyDay = ctx.todayStudyDay

  const remainingBeforeToday =
    total === null ? 0 : Math.max(0, total - (done - doneToday))
  const pattern = plan.reviewPattern
  const patternCycle = pattern ? pattern.new + pattern.review : 0
  let isReviewDay = false
  let newSlotsRemaining = 0
  let patternBehindAmount = 0
  if (pattern && patternCycle > 0 && today >= plan.plannedStartDate) {
    let indexBeforeToday = 0
    let cursor = plan.plannedStartDate
    while (cursor < today) {
      if (studyDayInfo(cursor, availability, ctx.leapBookIds).studyDay) {
        indexBeforeToday += 1
      }
      cursor = addDays(cursor, 1)
    }
    if (inPeriod) {
      isReviewDay = studyDay && indexBeforeToday % patternCycle >= pattern.new
      let idx = indexBeforeToday
      cursor = today
      while (cursor <= plan.plannedEndDate) {
        const isStudy =
          cursor === today
            ? studyDay
            : studyDayInfo(cursor, availability, ctx.leapBookIds).studyDay
        if (isStudy) {
          if (idx % patternCycle < pattern.new) newSlotsRemaining += 1
          idx += 1
        }
        cursor = addDays(cursor, 1)
      }
    }
    if (total !== null && total > 0) {
      patternBehindAmount = Math.max(0, remainingBeforeToday - newSlotsRemaining)
    }
  }

  let todayTarget = 0
  let todayRemaining = 0
  if (inPeriod && studyDay && D > 0 && remaining !== null && remaining > 0) {
    if (pattern && patternCycle > 0) {
      const remainingPrev = remainingBeforeToday
      if (remainingPrev <= newSlotsRemaining) {
        if (!isReviewDay) {
          todayTarget = remainingPrev > 0 ? 1 : 0
        }
        todayRemaining = Math.max(
          0,
          Math.min(todayTarget, remainingPrev) - doneToday,
        )
      } else {
        todayTarget =
          remainingPrev > 0
            ? Math.min(remainingPrev, Math.ceil(remainingPrev / D))
            : 0
        todayRemaining = Math.max(0, todayTarget - doneToday)
      }
    } else if (remainingBeforeToday > 0) {
      todayTarget = Math.min(remainingBeforeToday, Math.ceil(remainingBeforeToday / D))
      todayRemaining = Math.max(0, todayTarget - doneToday)
    }
  }

  let todayRangeLabel: string | null = null
  let todayUnitNumbers: number[] = []
  if (tracking === 'pages') {
    if (todayRemaining > 0) {
      const start = done + 1
      const end = done + todayRemaining
      todayRangeLabel = start === end ? `P.${start}` : `P.${start}〜${end}`
    }
  } else {
    todayUnitNumbers = undoneUnits.slice(0, todayRemaining)
    if (todayRemaining > 0 && todayUnitNumbers.length > 0) {
      const first = todayUnitNumbers[0]
      const last = todayUnitNumbers[todayUnitNumbers.length - 1]
      todayRangeLabel =
        todayUnitNumbers.length === 1
          ? `第${first}${unitLabel}`
          : `第${first}〜${last}${unitLabel}`
    }
  }

  const originalDeadline = book?.deadline ?? null
  const effectiveDeadline = plan.effectiveDeadline ?? originalDeadline
  const daysLeftToDeadline = effectiveDeadline
    ? daysBetween(today, effectiveDeadline)
    : null

  const warnings: string[] = []
  if (remaining !== null && remaining > 0) {
    if (today > plan.plannedEndDate) warnings.push('予定終了日を過ぎています')
    if (effectiveDeadline !== null && today > effectiveDeadline) {
      warnings.push('登録期限を過ぎています')
    }
  }
  if (
    remaining !== null &&
    remaining > 0 &&
    originalDeadline !== null &&
    originalDeadline < plan.plannedEndDate
  ) {
    warnings.push(
      `登録期限（${originalDeadline}）より計画終了日が${daysBetween(originalDeadline, plan.plannedEndDate)}日遅い`,
    )
  }
  if (inPeriod && remaining !== null && remaining > 0 && D === 0) {
    warnings.push('残りの学習可能日がありません')
  }
  if (
    tracking === 'pages' &&
    inPeriod &&
    remaining !== null &&
    remaining > 0 &&
    availability.length > 0
  ) {
    const mpp = minutesPerPageFor(plan.subject, book?.minutesPerPage)
    if (todayRemaining > 0) {
      const requiredToday = todayRemaining * mpp
      const availableToday = normalStudyMinutesOn(
        today,
        availability,
        ctx.leapBookIds,
        nowMin,
      )
      if (requiredToday > availableToday) {
        warnings.push(
          `今日の残り時間では足りません（必要 ${Math.ceil(requiredToday)}分 / 残り ${Math.floor(availableToday)}分）`,
        )
      }
    }
    const requiredTotal = remaining * mpp
    let capacityTotal = 0
    if (today <= plan.plannedEndDate) {
      let cursor = today
      while (cursor <= plan.plannedEndDate) {
        capacityTotal += normalStudyMinutesOn(
          cursor,
          availability,
          ctx.leapBookIds,
          cursor === today ? nowMin : undefined,
        )
        cursor = addDays(cursor, 1)
      }
    }
    if (requiredTotal > capacityTotal) {
      warnings.push(
        `期間内の学習時間が不足しています（不足 ${Math.ceil(requiredTotal - capacityTotal)}分）`,
      )
    }
  }

  let behindAmount = 0
  if (pattern && patternCycle > 0) {
    if (total !== null && total > 0 && today >= plan.plannedStartDate) {
      behindAmount = patternBehindAmount
    }
  } else if (total !== null && total > 0 && today >= plan.plannedStartDate) {
    const totalDays = remainingStudyDays(
      plan.plannedStartDate,
      plan.plannedEndDate,
      availability,
      ctx.leapBookIds,
    )
    const yesterday = addDays(today, -1)
    const elapsedEnd =
      yesterday < plan.plannedEndDate ? yesterday : plan.plannedEndDate
    const elapsed =
      elapsedEnd >= plan.plannedStartDate
        ? remainingStudyDays(
            plan.plannedStartDate,
            elapsedEnd,
            availability,
            ctx.leapBookIds,
          )
        : 0
    const plannedCum =
      totalDays > 0 ? Math.min(total, Math.ceil((total * elapsed) / totalDays)) : 0
    const donePrevDay = done - doneToday
    behindAmount = Math.max(0, plannedCum - donePrevDay)
  }

  let status: PlanGoalStatus
  if (remaining === 0) {
    status = 'done'
  } else if (
    today > plan.plannedEndDate ||
    (effectiveDeadline !== null && today > effectiveDeadline)
  ) {
    status = 'overdue'
  } else if (!studyDay) {
    status = 'rest'
  } else if (behindAmount > 0) {
    status = 'behind'
  } else if (warnings.length > 0) {
    status = 'caution'
  } else {
    status = 'on_track'
  }

  const progressPct =
    total !== null && total > 0
      ? Math.min(100, Math.round((done / total) * 100))
      : 0

  return {
    planId: plan.id,
    role: plan.role,
    title: plan.title,
    shortTitle: plan.shortTitle,
    ...(book?.coverUrl !== undefined ? { coverUrl: book.coverUrl } : {}),
    ...(book ? { bookId: book.id } : {}),
    registered: book !== undefined,
    tracking,
    unitLabel,
    total,
    done,
    remaining,
    doneToday,
    todayTarget,
    todayRemaining,
    todayRangeLabel,
    todayUnitNumbers,
    workItems: [...plan.workItems],
    plannedStartDate: plan.plannedStartDate,
    plannedEndDate: plan.plannedEndDate,
    originalDeadline,
    effectiveDeadline,
    daysLeftToDeadline,
    progressPct,
    status,
    behindAmount,
    warnings,
    isStudyDay: studyDay,
    isReviewDay,
  }
}

function pastExamPeriodOf(date: string) {
  const found = PAST_EXAM_PERIOD_GOALS.find(
    (p) => date >= p.start && date <= p.end,
  )
  if (found) return found
  return date < PAST_EXAM_PERIOD_GOALS[0].start
    ? PAST_EXAM_PERIOD_GOALS[0]
    : PAST_EXAM_PERIOD_GOALS[PAST_EXAM_PERIOD_GOALS.length - 1]
}

function buildLeapCard(
  input: AnnualPlanInput,
  studyDay: boolean,
): StudyGoalCard | null {
  const { books, cycleRecords, today } = input
  const book = books.find((b) => isLeapBook(b))
  if (!book) return null
  const recs = cycleRecords.filter((r) => r.bookId === book.id)
  const total = cycleGrandTotal(book)
  const done = calcCycleDonePairs(book, recs)
  const doneToday = scoreCycleOnDate(today, recs)
  const remaining = Math.max(0, total - done)
  const progressPct =
    total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0
  return {
    planId: 'leap',
    role: 'leap',
    title: book.title,
    shortTitle: 'LEAP',
    ...(book.coverUrl !== undefined ? { coverUrl: book.coverUrl } : {}),
    bookId: book.id,
    registered: true,
    tracking: 'units',
    unitLabel: '語',
    total,
    done,
    remaining,
    doneToday,
    todayTarget: null,
    todayRemaining: null,
    todayRangeLabel: null,
    todayUnitNumbers: [],
    workItems: ['既存のLEAP専用時間で継続'],
    plannedStartDate: book.startDate,
    plannedEndDate: book.deadline,
    originalDeadline: book.deadline,
    effectiveDeadline: book.deadline,
    daysLeftToDeadline: daysBetween(today, book.deadline),
    progressPct,
    status: total > 0 && done >= total ? 'done' : 'on_track',
    behindAmount: 0,
    warnings: [],
    isStudyDay: studyDay,
    isReviewDay: false,
  }
}

function buildPastExamCard(
  plan: AnnualPlanBook,
  task: string,
  input: AnnualPlanInput,
  studyDay: boolean,
): StudyGoalCard {
  const { today, books, cycleRecords } = input
  const book = bookForPlan(plan.id, books)
  const rows = book ? cycleRecords.filter((r) => r.bookId === book.id) : []
  const done = rows.length
  const doneToday = rows.filter((r) => r.date === today).length
  const isFinalReview = isFinalReviewDate(today)
  const todayTarget = isFinalReview ? 0 : 1
  const todayRemaining = Math.max(0, todayTarget - doneToday)
  const originalDeadline = book?.deadline ?? null
  const effectiveDeadline = originalDeadline
  const warnings: string[] = []
  if (effectiveDeadline !== null && today > effectiveDeadline) {
    warnings.push('登録期限を過ぎています')
  }
  if (today > PAST_EXAM_PHASE.end) warnings.push('予定終了日を過ぎています')
  const period = pastExamPeriodOf(today)
  const overdue =
    today > PAST_EXAM_PHASE.end ||
    (effectiveDeadline !== null && today > effectiveDeadline)
  return {
    planId: plan.id,
    role: 'past-exam',
    title: plan.title,
    shortTitle: plan.shortTitle,
    ...(book?.coverUrl !== undefined ? { coverUrl: book.coverUrl } : {}),
    ...(book ? { bookId: book.id } : {}),
    registered: book !== undefined,
    tracking: 'units',
    unitLabel: '回',
    total: null,
    done,
    remaining: null,
    doneToday,
    todayTarget,
    todayRemaining,
    todayRangeLabel: todayRemaining > 0 ? '1回分' : null,
    todayUnitNumbers: [],
    workItems: isFinalReview ? [...period.goals] : [task],
    plannedStartDate: PAST_EXAM_PHASE.start,
    plannedEndDate: PAST_EXAM_PHASE.end,
    originalDeadline,
    effectiveDeadline,
    daysLeftToDeadline: effectiveDeadline
      ? daysBetween(today, effectiveDeadline)
      : null,
    progressPct: 0,
    status: overdue ? 'overdue' : 'on_track',
    behindAmount: 0,
    warnings,
    isStudyDay: studyDay,
    isReviewDay: false,
  }
}

export function computeTodayGoals(input: AnnualPlanInput): TodayAnnualGoals {
  const { today, books, availability } = input
  const leapBookIds = leapBookIdsOf(books)
  const phase = planPhaseOf(today)
  const isFinalReview = isFinalReviewDate(today)
  const studyDay = studyDayInfo(today, availability, leapBookIds).studyDay
  const ctx: EngineContext = { input, leapBookIds, todayStudyDay: studyDay }

  const activePlanOf = (role: 'main' | 'parallel'): AnnualPlanBook | undefined =>
    ANNUAL_PLAN_BOOKS.find(
      (p) =>
        p.role === role &&
        today >= p.plannedStartDate &&
        today <= p.plannedEndDate,
    )

  const cards: StudyGoalCard[] = []
  if (phase === 'prep') {
    for (const role of ['main', 'parallel'] as const) {
      const plan = activePlanOf(role)
      if (plan) cards.push(evaluatePlan(plan, ctx))
    }
  }

  let slots: SlotInfo[] = []
  let notice: string | null = null

  if (phase === 'before') {
    slots = [
      { role: 'main', status: 'before-start', message: '開始前' },
      { role: 'parallel', status: 'before-start', message: '開始前' },
    ]
    notice = '2026年12月30日から開始'
  } else if (phase === 'prep') {
    slots = (['main', 'parallel'] as const).map((role): SlotInfo => {
      const plan = activePlanOf(role)
      if (plan) {
        return { role, status: 'active', planId: plan.id, message: plan.title }
      }
      if (isFinalReview) {
        return { role, status: 'final-review', message: '最終確認・遅れ回収' }
      }
      return { role, status: 'buffer', message: '予備日' }
    })
    const mainSlot = slots.find((s) => s.role === 'main')
    const isSunday = parseDate(today).getDay() === 0
    if (isSunday || mainSlot?.status === 'buffer') {
      notice = '今日は予備日（休養・復習・遅れ回収）'
    }
  } else if (phase === 'after') {
    slots = [
      { role: 'main', status: 'after-end', message: '計画完了' },
      { role: 'parallel', status: 'after-end', message: '計画完了' },
    ]
  }

  let pastExamTask: PastExamDayTask | null = null
  if (phase === 'past-exam') {
    slots = []
    const weekday = parseDate(today).getDay()
    const entry = PAST_EXAM_WEEKDAYS.find((w) => w.day === weekday)
    const period = pastExamPeriodOf(today)
    if (entry) {
      pastExamTask = {
        subject: entry.subject,
        ...(entry.bookId !== undefined ? { bookId: entry.bookId } : {}),
        task: entry.task,
        periodLabel: period.label,
        periodGoals: [...period.goals],
      }
      if (entry.bookId) {
        const plan = annualPlanBook(entry.bookId)
        if (plan) cards.push(buildPastExamCard(plan, entry.task, input, studyDay))
      } else {
        notice = '今日は予備日（休養）'
      }
    }
  }

  const leap =
    phase === 'prep' || phase === 'past-exam'
      ? buildLeapCard(input, studyDay)
      : null

  return {
    today,
    phase,
    isStudyDay: studyDay,
    isFinalReview,
    cards,
    leap,
    slots,
    pastExamTask,
    notice,
  }
}

export function buildPlanWarnings(
  input: AnnualPlanInput,
): { planId: string; title: string; messages: string[] }[] {
  const leapBookIds = leapBookIdsOf(input.books)
  const todayStudyDay = studyDayInfo(
    input.today,
    input.availability,
    leapBookIds,
  ).studyDay
  const ctx: EngineContext = { input, leapBookIds, todayStudyDay }
  const out: { planId: string; title: string; messages: string[] }[] = []
  for (const plan of ANNUAL_PLAN_BOOKS) {
    if (plan.role === 'past-exam') continue
    const card = evaluatePlan(plan, ctx)
    if (card.warnings.length > 0) {
      out.push({ planId: plan.id, title: plan.title, messages: card.warnings })
    }
  }
  return out
}

export function buildPlanTimeline(): TimelineRow[] {
  const mains = ANNUAL_PLAN_BOOKS.filter(
    (p) => p.role === 'main' && p.plannedStartDate <= PREP_PHASE.end,
  ).sort((a, b) => a.plannedStartDate.localeCompare(b.plannedStartDate))
  const parallels = ANNUAL_PLAN_BOOKS.filter((p) => p.role === 'parallel')
  const parallelIdsFor = (start: string, end: string): string[] =>
    parallels
      .filter((p) => p.plannedStartDate <= end && p.plannedEndDate >= start)
      .sort((a, b) => a.plannedStartDate.localeCompare(b.plannedStartDate))
      .map((p) => p.id)

  const rows: TimelineRow[] = []
  let cursor = PREP_PHASE.start

  const pushBufferDays = (from: string, to: string) => {
    let d = from
    while (d <= to) {
      rows.push({
        kind: 'buffer',
        start: d,
        end: d,
        parallelBookIds: parallelIdsFor(d, d),
      })
      d = addDays(d, 1)
    }
  }

  for (const main of mains) {
    if (main.plannedStartDate > cursor) {
      const gapEnd = addDays(main.plannedStartDate, -1)
      pushBufferDays(cursor, gapEnd <= PREP_PHASE.end ? gapEnd : PREP_PHASE.end)
    }
    rows.push({
      kind: 'period',
      start: main.plannedStartDate,
      end: main.plannedEndDate,
      mainBookId: main.id,
      parallelBookIds: parallelIdsFor(main.plannedStartDate, main.plannedEndDate),
    })
    cursor = addDays(main.plannedEndDate, 1)
  }

  if (cursor <= PREP_PHASE.end) {
    if (cursor < PREP_PHASE.finalReviewStart) {
      const bufferEnd = addDays(PREP_PHASE.finalReviewStart, -1)
      pushBufferDays(cursor, bufferEnd <= PREP_PHASE.end ? bufferEnd : PREP_PHASE.end)
      cursor = addDays(bufferEnd, 1)
    }
    if (cursor <= PREP_PHASE.end) {
      rows.push({
        kind: 'final-review',
        start: cursor,
        end: PREP_PHASE.end,
        parallelBookIds: parallelIdsFor(cursor, PREP_PHASE.end),
      })
    }
  }

  return rows
}

const EMPTY_MONTH_CELL: MonthCell = {
  date: null,
  day: null,
  phase: null,
  mainTitle: null,
  parallelTitle: null,
  isToday: false,
  isBuffer: false,
  isFinalReview: false,
  hasWarning: false,
}

export function buildMonthCells(
  year: number,
  month: number,
  input: AnnualPlanInput,
): MonthCell[] {
  const firstWeekday = new Date(year, month - 1, 1).getDay()
  const daysInMonth = new Date(year, month, 0).getDate()
  const leapBookIds = leapBookIdsOf(input.books)
  const { nowMin: _nowMin, ...baseInput } = input

  const cells: MonthCell[] = []
  for (let i = 0; i < firstWeekday; i++) cells.push({ ...EMPTY_MONTH_CELL })

  const monthPlan = (role: 'main' | 'parallel', date: string) =>
    ANNUAL_PLAN_BOOKS.find(
      (p) =>
        p.role === role &&
        date >= p.plannedStartDate &&
        date <= p.plannedEndDate,
    )

  const hasWarningOn = (date: string): boolean => {
    const todayStudyDay = studyDayInfo(
      date,
      input.availability,
      leapBookIds,
    ).studyDay
    const ctx: EngineContext = {
      input: { ...baseInput, today: date },
      leapBookIds,
      todayStudyDay,
    }
    for (const plan of ANNUAL_PLAN_BOOKS) {
      if (plan.role === 'past-exam') continue
      if (date < plan.plannedStartDate) continue
      const active = date <= plan.plannedEndDate
      const pastEnd = date > plan.plannedEndDate
      if (!active && !pastEnd) continue
      const card = evaluatePlan(plan, ctx)
      if (active) {
        if (card.warnings.length > 0) return true
      } else if (card.remaining !== null && card.remaining > 0) {
        return true
      }
    }
    return false
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const phase = planPhaseOf(date)
    const mainPlan = monthPlan('main', date)
    const parallelPlan = monthPlan('parallel', date)
    const isFinalReview = isFinalReviewDate(date)
    cells.push({
      date,
      day,
      phase,
      mainTitle: mainPlan?.title ?? null,
      parallelTitle: parallelPlan?.title ?? null,
      isToday: date === input.today,
      isBuffer: phase === 'prep' && !mainPlan && !isFinalReview,
      isFinalReview,
      hasWarning: hasWarningOn(date),
    })
  }

  while (cells.length % 7 !== 0) cells.push({ ...EMPTY_MONTH_CELL })
  return cells
}

export function progressSummaryForPlan(
  planId: string,
  books: BookData[],
  records: ProgressRecordData[],
  cycleRecords: CycleRecordData[],
): { done: number; total: number | null; pct: number } {
  const plan = annualPlanBook(planId)
  if (!plan) return { done: 0, total: null, pct: 0 }
  const book = bookForPlan(planId, books)
  if (plan.tracking === 'pages') {
    const total = plan.totalPages
    const done = book ? calcTotalDone(book, records) : 0
    return {
      done,
      total,
      pct: total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0,
    }
  }
  const total = plan.totalUnits ?? null
  const unitTotal = total ?? 0
  const covered = new Set<number>()
  if (book && unitTotal > 0) {
    for (const r of cycleRecords) {
      if (r.bookId !== book.id) continue
      for (const n of unitNumbersForRecord(r, unitTotal)) covered.add(n)
    }
  }
  const done = covered.size
  return {
    done,
    total,
    pct:
      total !== null && total > 0
        ? Math.min(100, Math.round((done / total) * 100))
        : 0,
  }
}
