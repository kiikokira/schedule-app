import { useCallback, useEffect, useMemo, useState } from 'react'
import StudyGoalCard from './StudyGoalCard'
import {
  bookForPlan,
  computeTodayGoals,
  tokyoNowMin,
  tokyoTodayStr,
  type StudyGoalCard as StudyGoalCardData,
} from '../lib/annualPlan'
import { annualPlanBook } from '../data/annualPlan'
import { CATALOG } from '../data/catalog'
import { listAvailability, type AvailabilitySlot } from '../data/dayplanStore'
import { loadSchedule } from '../data/scheduleStore'
import {
  formatJaFullDate,
  type BookData,
  type CycleRecordData,
  type ProgressRecordData,
} from '../lib/progress'

type Props = {
  today?: string
  nowMin?: number
  books: BookData[]
  records: ProgressRecordData[]
  cycleRecords: CycleRecordData[]
  addProgress: (
    bookId: string,
    date: string,
    pages: number,
    recordedAt?: string,
    pageFrom?: number,
    pageTo?: number,
  ) => Promise<void>
  addCycle: (rec: CycleRecordData) => Promise<void>
  createBook: (book: BookData, isNew: boolean) => Promise<void>
  onOpenAnnualPlan?: () => void
}

export default function TodayStudyGoals({
  today,
  nowMin,
  books,
  records,
  cycleRecords,
  addProgress,
  addCycle,
  createBook,
  onOpenAnnualPlan,
}: Props) {
  const resolvedToday = today ?? tokyoTodayStr()
  const resolvedNowMin = nowMin ?? tokyoNowMin()
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([])

  const refreshAvailability = useCallback(async () => {
    try {
      setAvailability(await listAvailability())
    } catch {
      setAvailability([])
    }
  }, [])

  useEffect(() => {
    void refreshAvailability()
  }, [refreshAvailability])

  const goals = useMemo(
    () =>
      computeTodayGoals({
        today: resolvedToday,
        nowMin: resolvedNowMin,
        books,
        records,
        cycleRecords,
        availability,
      }),
    [resolvedToday, resolvedNowMin, books, records, cycleRecords, availability],
  )

  // クイック記録のときだけ未登録本を作成する（表示時には一切作成しない）。
  const ensurePlanBook = useCallback(
    async (planId: string): Promise<string | null> => {
      const existing = bookForPlan(planId, books)
      if (existing) return existing.id
      const plan = annualPlanBook(planId)
      if (!plan) return null
      const catalog = CATALOG.find((c) => c.id === plan.id)
      const nowIso = new Date().toISOString()
      const scheduleDeadline = loadSchedule().find((e) => e.catalogId === plan.id)?.deadline
      const book: BookData = {
        id: crypto.randomUUID(),
        title: plan.title,
        subject: plan.subject,
        totalPages: plan.totalPages,
        coverUrl: catalog?.coverSrc,
        catalogId: plan.id,
        startDate: plan.plannedStartDate,
        deadline: plan.effectiveDeadline ?? scheduleDeadline ?? plan.plannedEndDate,
        createdAt: nowIso,
        updatedAt: nowIso,
        ...(plan.tracking === 'units' && plan.totalUnits !== undefined
          ? { studyMode: 'cycles' as const, totalUnits: plan.totalUnits, targetRounds: 1 }
          : {}),
      }
      await createBook(book, true)
      return book.id
    },
    [books, createBook],
  )

  const handleRecordPages = useCallback(
    async (card: StudyGoalCardData, pages: number) => {
      if (!Number.isInteger(pages) || pages <= 0) return
      const bookId = await ensurePlanBook(card.planId)
      if (!bookId) return
      await addProgress(bookId, resolvedToday, pages)
      await refreshAvailability()
    },
    [addProgress, ensurePlanBook, refreshAvailability, resolvedToday],
  )

  const handleRecordUnits = useCallback(
    async (card: StudyGoalCardData) => {
      const nums = card.todayUnitNumbers
      if (nums.length === 0) return
      const bookId = await ensurePlanBook(card.planId)
      if (!bookId) return
      await addCycle({
        id: crypto.randomUUID(),
        bookId,
        date: resolvedToday,
        unitFrom: Math.min(...nums),
        unitTo: Math.max(...nums),
        round: 1,
        recordedAt: new Date().toISOString(),
      })
      await refreshAvailability()
    },
    [addCycle, ensurePlanBook, refreshAvailability, resolvedToday],
  )

  const handleRecordPastExam = useCallback(
    async (card: StudyGoalCardData) => {
      const bookId = await ensurePlanBook(card.planId)
      if (!bookId) return
      await addCycle({
        id: crypto.randomUUID(),
        bookId,
        date: resolvedToday,
        unitFrom: 1,
        unitTo: 1,
        round: 1,
        recordedAt: new Date().toISOString(),
      })
      await refreshAvailability()
    },
    [addCycle, ensurePlanBook, refreshAvailability, resolvedToday],
  )

  return (
    <section
      data-testid="today-goals-section"
      style={{
        marginBottom: 16,
        padding: '10px 12px',
        borderRadius: 8,
        background: 'var(--surface)',
        border: '1px solid var(--border)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          marginBottom: 8,
        }}
      >
        <h2 data-testid="today-goals-title" style={{ fontSize: 16, margin: 0 }}>
          今日の学習目標
        </h2>
        <span data-testid="today-goals-date" style={{ fontSize: 12, color: 'var(--text-dim)' }}>
          {formatJaFullDate(resolvedToday)}
        </span>
        <button
          data-testid="today-goals-open-annual-plan"
          type="button"
          onClick={() => onOpenAnnualPlan?.()}
          style={{ minHeight: 44, padding: '0 12px', marginLeft: 'auto' }}
        >
          年間計画を見る ›
        </button>
      </div>

      {goals.notice && (
        <p
          data-testid="today-goals-notice"
          style={{ fontSize: 13, color: 'var(--text-dim)', margin: '0 0 8px' }}
        >
          {goals.notice}
        </p>
      )}

      {goals.phase !== 'before' && (
        <>
          {goals.cards.map((card) => (
            <StudyGoalCard
              key={`${card.role}-${card.planId}`}
              card={card}
              onRecordPages={(pages) => handleRecordPages(card, pages)}
              onRecordUnits={() => handleRecordUnits(card)}
              onRecordPastExam={() => handleRecordPastExam(card)}
            />
          ))}
          {goals.leap && <StudyGoalCard card={goals.leap} />}
          {goals.slots
            .filter((slot) => slot.status !== 'active')
            .map((slot) => (
              <div
                key={slot.role}
                data-testid={`goal-slot-${slot.role}`}
                style={{
                  padding: '8px 12px',
                  marginBottom: 8,
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  background: 'var(--surface)',
                  fontSize: 13,
                  color: 'var(--text-dim)',
                }}
              >
                {slot.message}
              </div>
            ))}
        </>
      )}
    </section>
  )
}
