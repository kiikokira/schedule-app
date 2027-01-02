import { db } from '../db/database'
import { ANNUAL_PLAN_BOOKS, type AnnualPlanBook } from '../data/annualPlan'
import { loadSchedule, saveSchedule } from '../data/scheduleStore'
import type { ScheduleEntry } from '../data/schedule'
import type { BookData } from './progress'

export const ANNUAL_PLAN_SYNC_KEY = 'schedule-app-annual-plan-sync-v1'

const SCHEDULE_STORAGE_KEY = 'schedule-app-schedule'

const planForBook = (book: BookData): AnnualPlanBook | undefined =>
  book.catalogId !== undefined
    ? ANNUAL_PLAN_BOOKS.find((plan) => plan.id === book.catalogId)
    : ANNUAL_PLAN_BOOKS.find((plan) => plan.title === book.title)

function isScheduleEntry(value: unknown): value is ScheduleEntry {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    (typeof v.catalogId === 'string' || typeof v.bookId === 'string') &&
    typeof v.startDate === 'string' &&
    typeof v.deadline === 'string' &&
    (v.note === undefined || typeof v.note === 'string') &&
    (v.completed === undefined || typeof v.completed === 'boolean')
  )
}

// loadSchedule は保存データが無い／壊れている場合にデフォルト SCHEDULE を返すため、
// エントリ側を触る前に保存済みデータの有無と正しさを自分で確認する。
const hasValidStoredSchedule = (): boolean => {
  try {
    const raw = localStorage.getItem(SCHEDULE_STORAGE_KEY)
    if (!raw) return false
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.every(isScheduleEntry)
  } catch {
    return false
  }
}

export async function syncAnnualPlanScheduleOnce(nowIso?: string): Promise<boolean> {
  try {
    if (localStorage.getItem(ANNUAL_PLAN_SYNC_KEY) !== null) return false
  } catch {
    // localStorage が読めない環境では同期しない（多重更新防止）
    return false
  }

  const updatedAt = nowIso ?? new Date().toISOString()
  const books = await db.books.toArray()
  const planByBookId = new Map<string, AnnualPlanBook>()
  let changed = false

  for (const book of books) {
    const plan = planForBook(book)
    if (!plan) continue
    planByBookId.set(book.id, plan)
    if (book.startDate !== plan.plannedStartDate || book.deadline !== plan.plannedEndDate) {
      await db.books.update(book.id, {
        startDate: plan.plannedStartDate,
        deadline: plan.plannedEndDate,
        updatedAt,
      })
      changed = true
    }
  }

  if (hasValidStoredSchedule()) {
    let entriesChanged = false
    const next = loadSchedule().map((entry) => {
      const plan =
        ANNUAL_PLAN_BOOKS.find((p) => entry.catalogId !== undefined && p.id === entry.catalogId) ??
        (entry.bookId !== undefined ? planByBookId.get(entry.bookId) : undefined)
      if (!plan) return entry
      if (entry.startDate === plan.plannedStartDate && entry.deadline === plan.plannedEndDate) {
        return entry
      }
      entriesChanged = true
      return { ...entry, startDate: plan.plannedStartDate, deadline: plan.plannedEndDate }
    })
    if (entriesChanged) {
      saveSchedule(next)
      changed = true
    }
  }

  try {
    localStorage.setItem(ANNUAL_PLAN_SYNC_KEY, '1')
  } catch {
    // 保存失敗は起動を壊さない
  }

  return changed
}
