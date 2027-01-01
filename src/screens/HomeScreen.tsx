import { useEffect, useMemo, useState, type ChangeEvent, type CompositionEvent } from 'react'
import CoverImage from '../components/CoverImage'
import HomeQueueCarousel, { type QueueItem } from '../components/HomeQueueCarousel'
import TodayStudyGoals from '../components/TodayStudyGoals'
import { useBooks } from '../hooks/useBooks'
import { useRecords } from '../hooks/useRecords'
import {
  calcTotalDone,
  calcCycleDonePairs,
  cycleGrandTotal,
  currentCycleRound,
  expandCyclePairs,
  calcCycleDailyTarget,
  calcRequiredPerDay,
  calcScheduleStatus,
  currentRound,
  daysBetween,
  overallDiagnosis,
  combinedActivityOnDate,
  totalCycleUnits,
  pagesRecordsForTotals,
  cycleRecordsForTotals,
  calcStreakDays,
  todayStr,
  type BookData,
  type CycleRecordData,
  type ProgressRecordData,
} from '../lib/progress'
import { useCycleRecords } from '../hooks/useCycleRecords'
import { totalPagesToRank, rankToDeviation, totalActivity, RANK_POPULATION } from '../lib/ranking'
import { CATALOG, type CatalogBook } from '../data/catalog'
import { isLeapBook } from '../lib/leap'
import { EXAM_END_DATE, quoteOf } from '../data/quotes'
import { getPenaltySettings, listPenalties, type PenaltyEvent } from '../data/penaltyStore'
import { summarizeRecentPenalties } from '../lib/penaltyEvaluate'
import { loadSchedule, saveSchedule, syncEntryDatesForBook } from '../data/scheduleStore'
import { loadSeasonState, recordSeasonDay } from '../data/seasonStore'
import { seasonDayIndex } from '../lib/seasonLeague'
import { listAvailability } from '../data/dayplanStore'
import { earliestFeasibleDeadline, effectiveSpeed } from '../lib/dayplan'
import {
  advanceSchedule,
  entryKey,
  selectNowAndNext,
  sortScheduleEntries,
  type ScheduleEntry,
} from '../data/schedule'

const STATUS_LABEL: Record<string, string> = {
  done: '完了',
  behind: '遅れ',
  scheduled: '順調',
}

const ROUND_BADGE_COUNT = 5

// iPhone日本語キーボード対応：変換中は値を書き換えず確定時に全角→半角化する。
// type="number" は全角入力を消してしまうためtext＋正規化で受ける。
function normalizeNumericInput(s: string): string {
  return s.replace(/[０-９]/g, (ch) => String('０１２３４５６７８９'.indexOf(ch)))
}

function isComposingEvent(e: ChangeEvent<HTMLInputElement>): boolean {
  return (e.nativeEvent as { isComposing?: boolean } | undefined)?.isComposing === true
}

function handleNumericInputChange(e: ChangeEvent<HTMLInputElement>, set: (v: string) => void): void {
  const v = e.target.value
  if (isComposingEvent(e)) {
    set(v)
    return
  }
  set(normalizeNumericInput(v))
}

function handleNumericCompositionEnd(e: CompositionEvent<HTMLInputElement>, set: (v: string) => void): void {
  set(normalizeNumericInput(e.currentTarget.value))
}

type Props = {
  onOpenBook: (id: string) => void
  onRanking?: () => void
  onMyPage?: () => void
  onSchool?: () => void
  onPenalty?: () => void
  onOpenAnnualPlan?: () => void
}

function findRegistered(
  books: BookData[],
  catalogId: string | undefined,
  title: string | undefined,
): BookData | undefined {
  return books.find(
    (b) =>
      b.catalogId === catalogId ||
      (b.catalogId === undefined && title !== undefined && b.title === title),
  )
}

function resolveEntry(
  books: BookData[],
  entry: ScheduleEntry,
): { catalogBook: CatalogBook | undefined; registered: BookData | undefined } {
  if (entry.bookId) {
    return { catalogBook: undefined, registered: books.find((b) => b.id === entry.bookId) }
  }
  const catalogBook = CATALOG.find((c) => c.id === entry.catalogId)
  return {
    catalogBook,
    registered: findRegistered(books, entry.catalogId, catalogBook?.title),
  }
}

type ExtendProposal = {
  bookId: string
  title: string
  oldDeadline: string
  newDeadline: string | null
  plusDays: number | null
}

function HeroHeader({ today }: { today: string }) {
  const rawDays = daysBetween(today, EXAM_END_DATE)
  const days = Math.max(rawDays, 0)
  const months = Math.round(days / 30)
  if (rawDays <= 0) {
    const shortCopy = rawDays < 0 ? '入学試験は終了しました' : '入学試験は当日です'
    return (
      <section
        data-testid="hero-header"
        className="hero-card"
        style={{
          marginTop: 8,
          marginBottom: 8,
        }}
      >
        <p data-testid="hero-countdown" className="hero-countdown" style={{ fontSize: 18, fontWeight: 700, margin: '4px 0 0' }}>
          {shortCopy}
        </p>
      </section>
    )
  }
  return (
    <section
      data-testid="hero-header"
      className="hero-card"
      style={{
        marginTop: 8,
        marginBottom: 8,
      }}
    >
      <p data-testid="hero-countdown" className="hero-countdown" style={{ fontSize: 14, margin: '4px 0 0' }}>
        <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>入学試験日まであと </span>
        <span data-testid="hero-countdown-days" style={{ fontSize: 40, fontWeight: 800 }}>{days}日</span>
        <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>（約{months}か月）</span>
      </p>
    </section>
  )
}

type ScheduleRowProps = {
  entry: ScheduleEntry
  catalogBook: CatalogBook | undefined
  registered: BookData | undefined
  records: ProgressRecordData[]
  cycleRecords: CycleRecordData[]
  today: string
  hasNext: boolean
  round: number | undefined
  isCompleted?: boolean
  showAdvance?: boolean
  onOpen: (id: string) => void
  onRecord: (key: string, pages: number) => void
  onAdvance: (key: string) => void
}

function ScheduleRow({
  entry,
  catalogBook,
  registered,
  records,
  cycleRecords,
  today,
  hasNext,
  round,
  isCompleted = false,
  showAdvance = true,
  onOpen,
  onRecord,
  onAdvance,
}: ScheduleRowProps) {
  const [pagesInput, setPagesInput] = useState('')
  const key = entryKey(entry)
  const prefix = isCompleted ? 'completed-row' : 'schedule-row'
  const roundTestId = isCompleted
    ? `completed-round-${key}`
    : `round-badge-${key}`
  const recordTestId = isCompleted
    ? `completed-record-${key}`
    : `row-record-${key}`
  const title = catalogBook?.title ?? registered?.title ?? key
  const isCycle = registered?.studyMode === 'cycles'
  const bookCycleRecords =
    isCycle && registered
      ? cycleRecords.filter((r) => r.bookId === registered.id)
      : []
  const cycleDone =
    isCycle && registered ? calcCycleDonePairs(registered, bookCycleRecords) : 0
  const done = registered ? (isCycle ? cycleDone : calcTotalDone(registered, records)) : 0
  const cycleTotal = isCycle && registered ? cycleGrandTotal(registered) : 0
  const status = registered
    ? calcScheduleStatus(
        {
          ...registered,
          totalPages: isCycle ? cycleTotal : registered.totalPages,
          startDate: entry.startDate,
          deadline: entry.deadline,
        },
        done,
        today,
      )
    : 'unregistered'
  const remainingDays = daysBetween(today, entry.deadline)
  const daysLabel =
    remainingDays >= 0 ? `あと ${remainingDays} 日` : `${-remainingDays} 日超過`
  const todayRecord = registered
    ? records.find((r) => r.bookId === registered.id && r.date === today)
    : undefined
  const todayRecordPages = todayRecord?.pages ?? 0
  const previewTodayPages = (() => {
    const p = Number(pagesInput)
    if (Number.isInteger(p) && p >= 1) return p
    return todayRecordPages
  })()
  const totalPages = isCycle
    ? cycleTotal
    : (registered?.totalPages ?? catalogBook?.totalPages ?? 0)
  const progress = totalPages > 0 ? (done / totalPages) * 100 : 0
  const cycleRequiredPerDay =
    isCycle && registered ? calcCycleDailyTarget(registered, cycleDone, remainingDays) : 0
  const requiredPerDay = isCycle
    ? cycleRequiredPerDay
    : calcRequiredPerDay(
        { totalPages },
        done - todayRecordPages,
        previewTodayPages,
        remainingDays,
      )
  const requiredUnit = isCycle
    ? registered && isLeapBook(registered)
      ? '語'
      : '区画'
    : 'ページ'

  const handleRecord = () => {
    const pages = Number(normalizeNumericInput(pagesInput.trim()))
    if (Number.isInteger(pages) && pages >= 1) {
      if (
        !window.confirm(
          `「${title}」を ${pages} ページで記録しますか？`,
        )
      ) {
        return
      }
      setPagesInput('')
      onRecord(key, pages)
    }
  }

  const infoBlock = (
    <>
      <CoverImage
        src={registered?.coverUrl ?? catalogBook?.coverSrc ?? null}
        width={40}
        height={56}
      />
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700 }}>
          {title}
          {round !== undefined && (
            <span
              data-testid={roundTestId}
              style={{
                display: 'inline-block',
                marginLeft: 6,
                fontSize: 11,
                fontWeight: 700,
                lineHeight: '18px',
                padding: '0 8px',
                borderRadius: 999,
                color: 'var(--accent)',
                border: '1px solid var(--accent)',
              }}
            >
              {round}周目中
            </span>
          )}
        </div>
        <div style={{ color: 'var(--text-dim)', fontSize: 12 }}>
          期限 {entry.deadline}（{daysLabel}）
          {entry.note ? `（${entry.note}）` : ''} /{' '}
          {status === 'unregistered' ? '未登録' : STATUS_LABEL[status]}
        </div>
        <div style={{ color: 'var(--text-dim)', fontSize: 12 }}>
          期限まで1日あたり {requiredPerDay} {requiredUnit}
        </div>
      </div>
    </>
  )

  return (
    <div
      data-testid={`${prefix}-${key}`}
      style={{
        padding: '8px 12px',
        marginBottom: 8,
        border: '1px solid var(--border)',
        borderRadius: 8,
        background: status === 'behind' ? '#fdeaea' : 'var(--surface)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {registered ? (
          <button
            data-testid={`${prefix}-open-${key}`}
            type="button"
            onClick={() => onOpen(registered.id)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flex: 1,
              textAlign: 'left',
              border: 'none',
              background: 'transparent',
              padding: 0,
              cursor: 'pointer',
            }}
          >
            {infoBlock}
          </button>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
            {infoBlock}
          </div>
        )}
        {registered && status === 'done' && hasNext && showAdvance && (
          <button
            data-testid={`advance-next-${key}`}
            type="button"
            onClick={() => void onAdvance(key)}
            style={{ flexShrink: 0 }}
          >
            完了
          </button>
        )}
      </div>
      <div
        role="progressbar"
        aria-valuenow={Math.round(progress)}
        aria-valuemin={0}
        aria-valuemax={100}
        data-testid={`row-progressbar-${key}`}
        style={{
          height: 8,
          borderRadius: 4,
          background: 'var(--cover-placeholder)',
          marginTop: 8,
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            width: `${progress}%`,
            height: '100%',
            background: status === 'done' ? '#2f9e63' : 'var(--accent-strong)',
          }}
        />
      </div>
      <p
        data-testid={`row-progress-pct-${key}`}
        style={{ fontSize: 12, textAlign: 'right', margin: '2px 0 0', color: 'var(--text-dim)' }}
      >
        {Math.round(progress)}%
      </p>
      <div
        style={{
          display: 'flex',
          gap: 8,
          marginTop: 8,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        {isCycle ? (
          <div style={{ fontSize: 12, color: 'var(--text-dim)', flex: 1 }}>
            範囲の記録は本の画面で（{requiredUnit}）
          </div>
        ) : (
          <>
            <input
              data-testid={`row-progress-input-${key}`}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              value={pagesInput}
              onChange={(e) => handleNumericInputChange(e, setPagesInput)}
              onCompositionEnd={(e) => handleNumericCompositionEnd(e, setPagesInput)}
              placeholder="今日のページ数"
              style={{ flex: 1, minWidth: 96, fontSize: 16 }}
            />
            <button
              data-testid={recordTestId}
              type="button"
              onClick={() => void handleRecord()}
            >
              記録
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// 直近7日の集計は共有ヘルパー summarizeRecentPenalties に寄せる。
function PenaltyBanner({ onPenalty }: { onPenalty?: () => void }) {
  const [events, setEvents] = useState<PenaltyEvent[] | null>(null)
  const [enabled, setEnabled] = useState(true)
  useEffect(() => {
    let cancelled = false
    try {
      setEnabled(getPenaltySettings().enabledBanner)
    } catch {
      setEnabled(true)
    }
    void listPenalties()
      .then((all) => {
        if (!cancelled) setEvents(all)
      })
      .catch(() => {
        if (!cancelled) setEvents([])
      })
    return () => {
      cancelled = true
    }
  }, [])
  if (!enabled || events === null) return null
  const today = todayStr()
  const { outstanding, totalPoints, streak, rank } = summarizeRecentPenalties(events, today)
  if (outstanding > 0 || totalPoints > 0) {
    const rankIsBad = rank === 'D' || (rank as string) === 'E'
    return (
      <div
        data-testid="penalty-banner"
        style={{
          marginBottom: 8,
          padding: '8px 10px',
          borderRadius: 10,
          background: '#fef2f2',
          border: '1px solid #f0a0a0',
          fontSize: 13,
          maxWidth: '100%',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 4,
          }}
        >
          <span style={{ fontSize: 13, color: '#111' }}>
            <span style={{ fontWeight: 700, fontSize: 13, color: '#b91c1c' }}>
              サボり残あり!{' '}
            </span>
            借金{' '}
            <span style={{ fontSize: 18, fontWeight: 800, color: '#111' }}>
              {outstanding}
            </span>
            ページ
          </span>
          <span style={{ fontSize: 11, color: '#6b7280' }}>
            連続 {streak}日
          </span>
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
            marginTop: 6,
          }}
        >
          <span
            style={{
              fontSize: 11,
              background: '#fff',
              border: '1px solid #f0a0a0',
              borderRadius: 999,
              padding: '1px 8px',
              color: '#7f1d1d',
            }}
          >
            罰Pt {totalPoints}
          </span>
          <span
            style={{
              fontSize: 11,
              background: '#fff',
              border: '1px solid #d1d5db',
              borderRadius: 999,
              padding: '1px 8px',
              color: rankIsBad ? '#b91c1c' : '#374151',
            }}
          >
            ランク {rank}
          </span>
          <button
            data-testid="penalty-open"
            type="button"
            onClick={() => onPenalty?.()}
            style={{
              width: 'auto',
              flexShrink: 0,
              marginLeft: 'auto',
              padding: '6px 12px',
              minHeight: 36,
              fontSize: 13,
              fontWeight: 700,
              background: '#b91c1c',
              color: '#fff',
              borderRadius: 8,
              border: 'none',
            }}
          >
            取り返しクエストを見る
          </button>
        </div>
      </div>
    )
  }
  return (
    <div
      data-testid="penalty-banner-ok"
      style={{
        marginBottom: 8,
        padding: '6px 12px',
        borderRadius: 8,
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        fontSize: 12,
        color: 'var(--text-dim)',
      }}
    >
      連続{streak}日継続中
    </div>
  )
}

export default function HomeScreen({ onOpenBook, onRanking, onMyPage, onSchool, onPenalty, onOpenAnnualPlan }: Props) {
  const { books, saveBook, loaded: booksLoaded } = useBooks()
  const { records, addProgress } = useRecords()
  const { cycleRecords, addCycle } = useCycleRecords()
  const today = todayStr()
  const todayQuote = quoteOf(today)
  const [schedule, setSchedule] = useState<ScheduleEntry[]>(loadSchedule)
  const completedEntries = schedule.filter((e) => e.completed)
  const scheduled = sortScheduleEntries(
    schedule.filter((e) => !e.completed),
    today,
  )

  const remainingOf = (entry: ScheduleEntry): number => {
    const view = resolveEntry(books, entry)
    if (!view.registered) return view.catalogBook?.totalPages ?? 0
    if (view.registered.studyMode === 'cycles') {
      const done = calcCycleDonePairs(
        view.registered,
        cycleRecords.filter((r) => r.bookId === view.registered!.id),
      )
      return Math.max(cycleGrandTotal(view.registered) - done, 0)
    }
    const total = view.registered.totalPages ?? view.catalogBook?.totalPages ?? 0
    return Math.max(total - calcTotalDone(view.registered, records), 0)
  }
  const { now, next } = selectNowAndNext(schedule, today, remainingOf)
  const nowNextKeys = new Set<string>([
    ...(now ? [entryKey(now)] : []),
    ...(next ? [entryKey(next)] : []),
  ])
  const queue: QueueItem[] = scheduled
    .filter((entry) => !nowNextKeys.has(entryKey(entry)))
    .slice(0, 4)
    .map((entry) => {
      const view = resolveEntry(books, entry)
      const registered = view.registered
      const catalogBook = view.catalogBook
      const isCycle = registered?.studyMode === 'cycles'
      const bookCycleRecords =
        isCycle && registered
          ? cycleRecords.filter((r) => r.bookId === registered.id)
          : []
      const done = registered
        ? isCycle
          ? calcCycleDonePairs(registered, bookCycleRecords)
          : calcTotalDone(registered, records)
        : 0
      const total =
        isCycle && registered
          ? cycleGrandTotal(registered)
          : (registered?.totalPages ?? catalogBook?.totalPages ?? 0)
      const progressPct = total > 0 ? Math.min((done / total) * 100, 100) : 0
      const title = catalogBook?.title ?? registered?.title ?? entryKey(entry)
      const cover = registered?.coverUrl ?? catalogBook?.coverSrc ?? null
      const remainingDays = daysBetween(today, entry.deadline)
      const daysLabel =
        remainingDays >= 0 ? `あと ${remainingDays} 日` : `${-remainingDays} 日超過`
      const meta = `期限 ${entry.deadline}（${daysLabel}）`
      return { key: entryKey(entry), title, cover, meta, progressPct }
    })

  const [extendProposals, setExtendProposals] = useState<ExtendProposal[] | null>(null)
  const [extendDoneMessage, setExtendDoneMessage] = useState<string | null>(null)

  // 期限切れ・未完了の本（通常ページ・反復とも）。反復は区画×周回の単位で残量を見る。
  const overdueExtendTargets: { entry: ScheduleEntry; book: BookData; remaining: number }[] =
    scheduled.flatMap((entry) => {
      const view = resolveEntry(books, entry)
      const b = view.registered
      if (!b) return []
      const isCycle = b.studyMode === 'cycles'
      const total = isCycle
        ? cycleGrandTotal(b)
        : (b.totalPages ?? view.catalogBook?.totalPages ?? 0)
      const done = isCycle
        ? calcCycleDonePairs(
            b,
            cycleRecords.filter((r) => r.bookId === b.id),
          )
        : calcTotalDone(b, records)
      if (!(total > 0) || !(done < total)) return []
      if (!(entry.deadline < today)) return []
      return [{ entry, book: b, remaining: total - done }]
    })

  const handleAdvance = async (finishedKey: string) => {
    const marked = schedule.map((e) =>
      entryKey(e) === finishedKey ? { ...e, completed: true } : e,
    )
    const updatedSchedule = advanceSchedule(marked, today, finishedKey)
    saveSchedule(updatedSchedule)
    setSchedule(updatedSchedule)
    const finishedIndex = schedule.findIndex(
      (e) => entryKey(e) === finishedKey,
    )
    const nextEntry =
      finishedIndex !== -1 ? updatedSchedule[finishedIndex + 1] : undefined
    if (!nextEntry) return
    const next = resolveEntry(books, nextEntry)
    if (next.registered) {
      await saveBook(
        {
          ...next.registered,
          startDate: nextEntry.startDate,
          deadline: nextEntry.deadline,
          updatedAt: new Date().toISOString(),
        },
        false,
      )
    }
  }

  const handleBulkExtendOpen = async () => {
    setExtendDoneMessage(null)
    const availability = await listAvailability()
    setExtendProposals(
      overdueExtendTargets.map((t) => {
        const newDeadline = earliestFeasibleDeadline({
          remainingPages: t.remaining,
          minutesPerPage: effectiveSpeed(t.book.minutesPerPage, t.book.subject),
          availability,
          today,
        })
        return {
          bookId: t.book.id,
          title: t.book.title,
          oldDeadline: t.entry.deadline,
          newDeadline,
          plusDays: newDeadline === null ? null : daysBetween(t.entry.deadline, newDeadline),
        }
      }),
    )
  }

  const handleBulkExtendApply = async () => {
    if (!extendProposals) return
    let nextSchedule = schedule
    let count = 0
    for (const p of extendProposals) {
      if (p.newDeadline === null) continue
      const b = books.find((x) => x.id === p.bookId)
      if (!b) continue
      await saveBook({ ...b, deadline: p.newDeadline, updatedAt: new Date().toISOString() }, false)
      nextSchedule = syncEntryDatesForBook(nextSchedule, {
        id: b.id,
        catalogId: b.catalogId,
        startDate: b.startDate,
        deadline: p.newDeadline,
      })
      count += 1
    }
    saveSchedule(nextSchedule)
    setSchedule(nextSchedule)
    setExtendProposals(null)
    setExtendDoneMessage(`期限を延長しました（${count}冊）`)
  }

  const handleRowRecord = async (key: string, pages: number) => {    const entry = schedule.find((e) => entryKey(e) === key)
    if (!entry) return
    if (entry.bookId) {
      const registeredBook = schedule.find((e) => entryKey(e) === key) && books.find((b) => b.id === entry.bookId)
      if (!registeredBook) return
      // 反復本は区画で数えるため、ホーム行からのページ記録は受け付けない。
      if (registeredBook.studyMode === 'cycles') return
      await addProgress(registeredBook.id, today, pages)
      return
    }
    const catalogBook = CATALOG.find((c) => c.id === entry.catalogId)
    if (!catalogBook) return
    const registeredBook = findRegistered(books, entry.catalogId, catalogBook.title)
    let bookId = registeredBook?.id
    if (!bookId) {
      const nowIso = new Date().toISOString()
      const newBook: BookData = {
        id: crypto.randomUUID(),
        title: catalogBook.title,
        subject: catalogBook.subject,
        totalPages: catalogBook.totalPages,
        coverUrl: catalogBook.coverSrc,
        catalogId: entry.catalogId,
        startDate: entry.startDate,
        deadline: entry.deadline,
        createdAt: nowIso,
        updatedAt: nowIso,
      }
      await saveBook(newBook, true)
      bookId = newBook.id
    }
    await addProgress(bookId, today, pages)
  }

  const diagnosis = overallDiagnosis(books, records, today)

  const dailyQuota = Math.max(1, diagnosis.requiredPerDay)
  // 集計は現存する本に属する行だけにする（反復本への誤ページ記録・削除済み本の残留を除外）。
  const validRecords = useMemo(() => pagesRecordsForTotals(records, books), [records, books])
  const validCycles = useMemo(() => cycleRecordsForTotals(cycleRecords, books), [cycleRecords, books])
  const streakScores: Record<string, number> = {}
  for (const d of new Set([...validRecords.map((r) => r.date), ...validCycles.map((r) => r.date)])) {
    streakScores[d] = combinedActivityOnDate(d, validRecords, validCycles)
  }
  const streak = calcStreakDays(streakScores, dailyQuota, today)
  const totalPages = totalActivity(validRecords) + totalCycleUnits(validCycles)
  const rank = totalPagesToRank(totalPages, today)
  const deviation = rankToDeviation(rank)
  const season = (() => {
    try {
      return loadSeasonState(today)
    } catch {
      return { seasonId: '2026-09-01', div: 10, exp: 0, days: {} as Record<string, number> }
    }
  })()
  const seasonRemain = (() => {
    try {
      return 28 - seasonDayIndex(today)
    } catch {
      return 28
    }
  })()

  useEffect(() => {
    try {
      const pages = combinedActivityOnDate(today, validRecords, validCycles)
      recordSeasonDay(today, pages, streak.streak) // 全国・EXP用に残す
      // リーグ進行は syncLeagueSlot（枠確定時）のみ。syncLeagueDayは呼ばない
    } catch { /* national-only fallback */ }
  }, [validRecords, validCycles, today, streak.streak])

  // 削除済みの参考書を指すbookIdエントリの残留を掃除する。
  // booksLoaded が false の間（DB読み込み前）は何もしない。
  useEffect(() => {
    if (!booksLoaded) return
    const ids = new Set(books.map((b) => b.id))
    if (!schedule.some((e) => e.bookId && !ids.has(e.bookId))) return
    const cleaned = schedule.filter((e) => !e.bookId || ids.has(e.bookId))
    saveSchedule(cleaned)
    setSchedule(cleaned)
  }, [booksLoaded, books, schedule])

  return (
    <div style={{ padding: 16 }}>
      <img
        data-testid="hero-logo"
        src={`${import.meta.env.BASE_URL}keiologo.png`}
        alt="慶應義塾大学ロゴ"
        style={{ height: 80, width: 'auto', maxWidth: '100%', display: 'block', margin: '0 auto' }}
      />
      <HeroHeader today={today} />
      <PenaltyBanner onPenalty={onPenalty} />
      <TodayStudyGoals
        books={books}
        records={records}
        cycleRecords={cycleRecords}
        addProgress={addProgress}
        addCycle={addCycle}
        createBook={saveBook}
        onOpenAnnualPlan={onOpenAnnualPlan}
      />
      {todayQuote && (
        <div
          data-testid="today-quote-block"
          style={{
            marginBottom: 10,
            padding: '8px 10px',
            borderRadius: 12,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
          }}
        >
          <p
            data-testid="today-quote"
            style={{ fontSize: 14, fontWeight: 600, fontStyle: 'italic', margin: '0 0 4px' }}
          >
            {todayQuote.text}
          </p>
          <p
            data-testid="today-quote-explanation"
            style={{ fontSize: 11, color: 'var(--text-dim)', margin: '0 0 4px' }}
          >
            （{todayQuote.explanation}）
          </p>
          <p
            data-testid="today-quote-by"
            style={{ fontSize: 11, textAlign: 'right', color: 'var(--text-dim)', margin: 0 }}
          >
            by {todayQuote.author}（{todayQuote.role}）
          </p>
        </div>
      )}

      {(() => {
        if (!now && !next) return null
        const nowView = now ? resolveEntry(books, now) : { catalogBook: undefined, registered: undefined }
        const nowIsCycle = nowView.registered?.studyMode === 'cycles'
        const nowCycleRecords =
          nowIsCycle && nowView.registered
            ? cycleRecords.filter((r) => r.bookId === nowView.registered!.id)
            : []
        const nowTotal =
          nowView.registered && nowIsCycle
            ? cycleGrandTotal(nowView.registered)
            : (nowView.registered?.totalPages ?? nowView.catalogBook?.totalPages ?? 0)
        const nowDone = nowView.registered
          ? nowIsCycle
            ? calcCycleDonePairs(nowView.registered, nowCycleRecords)
            : calcTotalDone(nowView.registered, records)
          : 0
        const nowRound =
          nowView.registered?.studyMode === 'cycles' && nowView.registered
            ? currentCycleRound(nowView.registered, nowCycleRecords)
            : nowTotal > 0
              ? currentRound(nowDone, nowTotal)
              : 1
        const nowCyclePairs = nowIsCycle ? expandCyclePairs(nowCycleRecords) : new Set<string>()
        const nowCycleUnits =
          nowIsCycle && nowView.registered ? (nowView.registered.totalUnits ?? 0) : 0
        const nowCycleCovered = (() => {
          if (!nowIsCycle || nowCycleUnits <= 0) return 0
          let covered = 0
          for (let u = 1; u <= nowCycleUnits; u++) {
            if (nowCyclePairs.has(`${u}:${nowRound}`)) covered++
          }
          return covered
        })()
        const nowInRound = nowIsCycle
          ? nowCycleCovered
          : nowTotal > 0
            ? nowDone - (nowRound - 1) * nowTotal
            : 0
        const nowPercent = nowIsCycle
          ? nowCycleUnits > 0
            ? Math.min(Math.round((nowCycleCovered / nowCycleUnits) * 100), 100)
            : 0
          : nowTotal > 0
            ? Math.min(Math.round((nowInRound / nowTotal) * 100), 100)
            : 0
        const nowProgress = nowView.registered ? nowPercent : 0
        const nextView = next ? resolveEntry(books, next) : { catalogBook: undefined, registered: undefined }
        const nowTitle = nowView.catalogBook?.title ?? nowView.registered?.title
        const nextTitle = nextView.catalogBook?.title ?? nextView.registered?.title
        const nowCover = nowView.registered?.coverUrl ?? nowView.catalogBook?.coverSrc ?? null
        const nextCover = nextView.registered?.coverUrl ?? nextView.catalogBook?.coverSrc ?? null
        const labelStyle = {
          flex: 1,
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: 1,
          color: 'var(--accent)',
          margin: 0,
          textAlign: 'center' as const,
        }
        const titleStyle = {
          flex: 1,
          fontSize: 11,
          textAlign: 'center' as const,
          margin: 0,
          lineHeight: 1.3,
          minHeight: '2.6em',
        }
        const rowStyle = {
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 12,
        }
        const arrowColStyle = { width: 44 }
        return (
          <section
            data-testid="now-next-section"
            style={{
              marginBottom: 24,
              padding: 16,
              borderRadius: 12,
              background: 'var(--surface)',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={rowStyle}>
                <p style={labelStyle}>NOW</p>
                {next && (
                  <>
                    <span style={arrowColStyle} />
                    <p style={labelStyle}>NEXT</p>
                  </>
                )}
              </div>
              <div data-testid="now-next-cover-row" style={rowStyle}>
                <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
                  <CoverImage src={nowCover} width={64} height={90} />
                </div>
                {next && (
                  <>
                    <span
                      data-testid="now-next-arrow"
                      style={{
                        ...arrowColStyle,
                        textAlign: 'center',
                        fontSize: 32,
                        fontWeight: 700,
                        color: 'var(--accent)',
                        lineHeight: 1,
                      }}
                    >
                      →
                    </span>
                    <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
                      <CoverImage src={nextCover} width={64} height={90} />
                    </div>
                  </>
                )}
              </div>
              <div style={{ ...rowStyle, alignItems: 'flex-start' }}>
                <p data-testid="now-next-now-title" style={titleStyle}>
                  {nowTitle}
                </p>
                {next && (
                  <>
                    <span style={arrowColStyle} />
                    <p data-testid="now-next-next-title" style={titleStyle}>
                      {nextTitle}
                    </p>
                  </>
                )}
              </div>
              <div style={{ ...rowStyle, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
                  <div data-testid="now-next-progress" style={{ width: 64 }}>
                    <div
                      style={{
                        height: 6,
                        borderRadius: 3,
                        background: 'var(--border)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${nowProgress}%`,
                          height: '100%',
                          background: 'var(--accent)',
                        }}
                      />
                    </div>
                    <p style={{ fontSize: 10, textAlign: 'center', margin: 2 }}>
                      {nowProgress}%
                    </p>
                  </div>
                </div>
                {next && (
                  <>
                    <span style={arrowColStyle} />
                    <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
                      <div
                        data-testid="now-next-progress-spacer"
                        aria-hidden="true"
                        style={{ width: 64, visibility: 'hidden' }}
                      >
                        <div
                          style={{
                            height: 6,
                            borderRadius: 3,
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: '0%',
                              height: '100%',
                            }}
                          />
                        </div>
                        <p style={{ fontSize: 10, textAlign: 'center', margin: 2 }}>
                          0%
                        </p>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>
        )
      })()}

      {queue.length > 0 && <HomeQueueCarousel items={queue} />}

      <section data-testid="ranking-card" style={{ marginTop: 8, marginBottom: 8, padding: '10px 12px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}>
        <div style={{ fontWeight: 800, fontSize: 16 }}>仮想全国ランキング</div>
        <div data-testid="ranking-summary" style={{ fontSize: 14 }}>
          全国{RANK_POPULATION.toLocaleString()}人中 {rank.toLocaleString()}位（偏差値{deviation}）
        </div>
        <button data-testid="ranking-open" type="button" onClick={() => onRanking?.()}>
          順位を見る
        </button>
        <button data-testid="mypage-open" type="button" onClick={() => onMyPage?.()} style={{ marginLeft: 8 }}>
          マイページ
        </button>
        <div data-testid="season-banner" style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>今季Div.{season.div} 残り{seasonRemain}節 順位はリーグタブで</div>
      </section>
      <button data-testid="home-school-open" type="button" onClick={() => onSchool?.()} className="hero-subtle" style={{ fontSize: 12, color: 'var(--text-dim)', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer' }}>
        学校の日程 ▶
      </button>

      {books.length > 0 &&
        (diagnosis.behind ? (
          <div
            data-testid="overall-pace-banner"
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 8,
              background: '#fdeaea',
              border: '1px solid #f5c6c6',
              fontSize: 13,
            }}
          >
            現在のペースだと間に合いません。期限まで均等にすると1日{' '}
            {diagnosis.requiredPerDay} ページ
          </div>
        ) : (
          <div
            data-testid="overall-pace-banner-ok"
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              fontSize: 13,
              color: 'var(--text-dim)',
            }}
          >
            現在のペースで間に合いそうです。期限まで1日 {diagnosis.requiredPerDay}{' '}
            ページを続けましょう
          </div>
        ))}

      <section data-testid="schedule-section" style={{ marginBottom: 24 }}>
        <h2 style={{ fontSize: 16 }}>学習スケジュール</h2>
        <p style={{ color: 'var(--text-dim)', fontSize: 13 }}>
          期限が近い順。遅れている参考書が上に表示されます。
        </p>
        {overdueExtendTargets.length > 0 && extendProposals === null && (
          <button
            data-testid="bulk-extend-open"
            type="button"
            style={{ marginBottom: 8 }}
            onClick={() => void handleBulkExtendOpen()}
          >
            期限切れを再調整
          </button>
        )}
        {extendProposals !== null && (
          <div
            data-testid="bulk-extend-panel"
            style={{
              marginBottom: 8,
              padding: '10px 12px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
            }}
          >
            {extendProposals.map((p) => (
              <div
                key={p.bookId}
                data-testid={`bulk-extend-row-${p.bookId}`}
                style={{ fontSize: 14, marginBottom: 4 }}
              >
                {p.title} {p.oldDeadline} →{' '}
                {p.newDeadline === null
                  ? '算出できませんでした'
                  : `${p.newDeadline}（+${p.plusDays}日）`}
              </div>
            ))}
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              {extendProposals.some((p) => p.newDeadline !== null) && (
                <button
                  data-testid="bulk-extend-apply"
                  type="button"
                  onClick={() => void handleBulkExtendApply()}
                >
                  延長して反映
                </button>
              )}
              <button data-testid="bulk-extend-cancel" type="button" onClick={() => setExtendProposals(null)}>
                やめる
              </button>
            </div>
          </div>
        )}
        {extendDoneMessage !== null && (
          <p data-testid="bulk-extend-done" style={{ fontSize: 13, color: 'var(--text-dim)' }}>
            {extendDoneMessage}
          </p>
        )}
        {scheduled.map((entry, index) => {
          const rowView = resolveEntry(books, entry)
          const originalIndex = schedule.findIndex(
            (e) => entryKey(e) === entryKey(entry),
          )
          const hasNext =
            originalIndex !== -1 && originalIndex + 1 < schedule.length
          const rowIsCycle = rowView.registered?.studyMode === 'cycles'
          const rowCycleRecords =
            rowIsCycle && rowView.registered
              ? cycleRecords.filter((r) => r.bookId === rowView.registered!.id)
              : []
          const done = rowView.registered
            ? rowIsCycle
              ? calcCycleDonePairs(rowView.registered, rowCycleRecords)
              : calcTotalDone(rowView.registered, records)
            : 0
          const total =
            rowView.registered && rowIsCycle
              ? cycleGrandTotal(rowView.registered)
              : (rowView.registered?.totalPages ?? rowView.catalogBook?.totalPages ?? 0)
          const round =
            index < ROUND_BADGE_COUNT && total > 0
              ? rowIsCycle && rowView.registered
                ? currentCycleRound(rowView.registered, rowCycleRecords)
                : currentRound(done, total)
              : undefined
          return (
            <ScheduleRow
              key={entryKey(entry)}
              entry={entry}
              catalogBook={rowView.catalogBook}
              registered={rowView.registered}
              records={records}
              cycleRecords={cycleRecords}
              today={today}
              hasNext={hasNext}
              round={round}
              onOpen={onOpenBook}
              onRecord={(key, pages) =>
                void handleRowRecord(key, pages)
              }
              onAdvance={(key) => void handleAdvance(key)}
            />
          )
        })}
        {completedEntries.length > 0 && (
          <>
            <h2 style={{ fontSize: 16 }}>完了済みの参考書</h2>
            {completedEntries.map((entry) => {
              const rowView = resolveEntry(books, entry)
              const completedIsCycle = rowView.registered?.studyMode === 'cycles'
              const completedCycleRecords =
                completedIsCycle && rowView.registered
                  ? cycleRecords.filter((r) => r.bookId === rowView.registered!.id)
                  : []
              const done = rowView.registered
                ? completedIsCycle
                  ? calcCycleDonePairs(rowView.registered, completedCycleRecords)
                  : calcTotalDone(rowView.registered, records)
                : 0
              const total =
                rowView.registered && completedIsCycle
                  ? cycleGrandTotal(rowView.registered)
                  : (rowView.registered?.totalPages ?? rowView.catalogBook?.totalPages ?? 0)
              const completedRoundValue =
                completedIsCycle && rowView.registered
                  ? currentCycleRound(rowView.registered, completedCycleRecords)
                  : currentRound(done, total)
              const completedRound =
                total > 0 && completedRoundValue > 1
                  ? completedRoundValue
                  : undefined
              return (
                <ScheduleRow
                  key={entryKey(entry)}
                  entry={entry}
                  catalogBook={rowView.catalogBook}
                  registered={rowView.registered}
                  records={records}
                  cycleRecords={cycleRecords}
                  today={today}
                  hasNext={false}
                  round={completedRound}
                  isCompleted
                  showAdvance={false}
                  onOpen={onOpenBook}
                  onRecord={(key, pages) =>
                    void handleRowRecord(key, pages)
                  }
                  onAdvance={(key) => void handleAdvance(key)}
                />
              )
            })}
          </>
        )}
      </section>
    </div>
  )
}
