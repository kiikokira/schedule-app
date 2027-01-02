import { db } from '../db/database'
import { ANNUAL_PLAN_BOOKS } from '../data/annualPlan'
import { CATALOG } from '../data/catalog'
import { loadSchedule, saveSchedule } from '../data/scheduleStore'
import { SCHEDULE, type ScheduleEntry } from '../data/schedule'
import type { BookData } from './progress'

export const ANNUAL_PLAN_SYNC_KEY = 'schedule-app-annual-plan-sync-v1'
export const REMAINING_SCHEDULE_SYNC_KEY = 'schedule-app-schedule-sync-v2'
export const ANNUAL_PLAN_SYNC_V3_KEY = 'schedule-app-annual-plan-sync-v3'

const SCHEDULE_STORAGE_KEY = 'schedule-app-schedule'

type SyncTarget = {
  catalogId: string
  title?: string
  startDate: string
  deadline: string
}

const targetForBook = (book: BookData, targets: SyncTarget[]): SyncTarget | undefined =>
  book.catalogId !== undefined
    ? targets.find((target) => target.catalogId === book.catalogId)
    : targets.find((target) => target.title !== undefined && target.title === book.title)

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

async function syncScheduleOnce(
  flagKey: string,
  targets: SyncTarget[],
  nowIso?: string,
): Promise<boolean> {
  try {
    if (localStorage.getItem(flagKey) !== null) return false
  } catch {
    // localStorage が読めない環境では同期しない（多重更新防止）
    return false
  }

  const updatedAt = nowIso ?? new Date().toISOString()
  const books = await db.books.toArray()
  const targetByBookId = new Map<string, SyncTarget>()
  let changed = false

  for (const book of books) {
    const target = targetForBook(book, targets)
    if (!target) continue
    targetByBookId.set(book.id, target)
    if (book.startDate !== target.startDate || book.deadline !== target.deadline) {
      await db.books.update(book.id, {
        startDate: target.startDate,
        deadline: target.deadline,
        updatedAt,
      })
      changed = true
    }
  }

  if (hasValidStoredSchedule()) {
    let entriesChanged = false
    const next = loadSchedule().map((entry) => {
      // bookId があれば catalogId にはフォールバックしない（entryKey と同じく bookId 優先）
      const target =
        entry.bookId !== undefined
          ? targetByBookId.get(entry.bookId)
          : targets.find((t) => entry.catalogId !== undefined && t.catalogId === entry.catalogId)
      if (!target) return entry
      if (entry.startDate === target.startDate && entry.deadline === target.deadline) {
        return entry
      }
      entriesChanged = true
      return { ...entry, startDate: target.startDate, deadline: target.deadline }
    })
    if (entriesChanged) {
      saveSchedule(next)
      changed = true
    }
  }

  try {
    localStorage.setItem(flagKey, '1')
  } catch {
    // 保存失敗は起動を壊さない
  }

  return changed
}

export async function syncAnnualPlanScheduleOnce(nowIso?: string): Promise<boolean> {
  const targets: SyncTarget[] = ANNUAL_PLAN_BOOKS.map((plan) => ({
    catalogId: plan.id,
    title: plan.title,
    startDate: plan.plannedStartDate,
    deadline: plan.plannedEndDate,
  }))
  return syncScheduleOnce(ANNUAL_PLAN_SYNC_KEY, targets, nowIso)
}

export async function syncAnnualPlanRevisionOnce(nowIso?: string): Promise<boolean> {
  // LEAP は ANNUAL_PLAN_BOOKS に含めない設計のため、v3 の特殊対象として追加する
  const leapTitle = CATALOG.find((c) => c.id === 'leap')?.title
  const targets: SyncTarget[] = [
    ...ANNUAL_PLAN_BOOKS.map((plan) => ({
      catalogId: plan.id,
      title: plan.title,
      startDate: plan.plannedStartDate,
      deadline: plan.plannedEndDate,
    })),
    {
      catalogId: 'leap',
      title: leapTitle,
      startDate: '2027-01-02',
      deadline: '2028-02-05',
    },
  ]
  return syncScheduleOnce(ANNUAL_PLAN_SYNC_V3_KEY, targets, nowIso)
}

export async function syncRemainingScheduleOnce(nowIso?: string): Promise<boolean> {
  const annualPlanCatalogIds = new Set(ANNUAL_PLAN_BOOKS.map((plan) => plan.id))
  const targets: SyncTarget[] = SCHEDULE.flatMap((entry) => {
    if (entry.catalogId === undefined || annualPlanCatalogIds.has(entry.catalogId)) return []
    const catalog = CATALOG.find((c) => c.id === entry.catalogId)
    return [
      {
        catalogId: entry.catalogId,
        title: catalog?.title,
        startDate: entry.startDate,
        deadline: entry.deadline,
      },
    ]
  })
  return syncScheduleOnce(REMAINING_SCHEDULE_SYNC_KEY, targets, nowIso)
}
