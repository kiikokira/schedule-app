import { useEffect, useMemo, useState } from 'react'
import CoverImage from '../components/CoverImage'
import { useBooks } from '../hooks/useBooks'
import { useRecords } from '../hooks/useRecords'
import { useCycleRecords } from '../hooks/useCycleRecords'
import { listAvailability, type AvailabilitySlot } from '../data/dayplanStore'
import { CATALOG } from '../data/catalog'
import {
  ANNUAL_PLAN_BOOKS,
  EXCLUDED_PLAN_BOOK_IDS,
  PAST_EXAM_PHASE,
  PAST_EXAM_PERIOD_GOALS,
  PAST_EXAM_WEEKDAYS,
  PREP_PHASE,
  annualPlanBook,
  type AnnualPlanBook,
} from '../data/annualPlan'
import {
  bookForPlan,
  buildMonthCells,
  buildPlanWarnings,
  isFinalReviewDate,
  planPhaseOf,
  progressSummaryForPlan,
  tokyoTodayStr,
  type AnnualPlanInput,
  type MonthCell,
} from '../lib/annualPlan'
import { formatJaFullDate, parseDate, type BookData } from '../lib/progress'

const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土'] as const

const srOnlyStyle = {
  position: 'absolute' as const,
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap' as const,
  border: 0,
}

const sectionStyle = {
  marginTop: 12,
  border: '1px solid var(--border)',
  borderRadius: 12,
  padding: 12,
  background: 'var(--surface)',
  maxWidth: '100%',
  boxSizing: 'border-box' as const,
}

function phaseLabel(date: string): string {
  const phase = planPhaseOf(date)
  if (phase === 'before') return '開始前（フェーズ1開始前）'
  if (phase === 'prep') {
    return isFinalReviewDate(date)
      ? 'フェーズ1：基礎・応用の参考書学習（最終確認・遅れ回収）'
      : 'フェーズ1：基礎・応用の参考書学習'
  }
  if (phase === 'past-exam') {
    return isFinalReviewDate(date)
      ? 'フェーズ3：最終確認（2028/2/1〜2028/2/5）'
      : 'フェーズ2：SFC過去問演習（過去問フェーズ）'
  }
  return '計画完了（終了後）'
}

function planByTitle(title: string | null): AnnualPlanBook | undefined {
  if (!title) return undefined
  return ANNUAL_PLAN_BOOKS.find((b) => b.title === title)
}

function coverUrlForPlan(plan: AnnualPlanBook | undefined, books: BookData[]): string | null {
  if (!plan) return null
  const book = bookForPlan(plan.id, books)
  if (book?.coverUrl) return book.coverUrl
  return CATALOG.find((c) => c.id === plan.id)?.coverSrc ?? null
}

function pastExamEntryForDate(date: string) {
  if (planPhaseOf(date) !== 'past-exam') return undefined
  return PAST_EXAM_WEEKDAYS.find((w) => w.day === parseDate(date).getDay())
}

function pastExamPlanForDate(date: string): AnnualPlanBook | undefined {
  const entry = pastExamEntryForDate(date)
  return entry?.bookId !== undefined ? annualPlanBook(entry.bookId) : undefined
}

function pastExamShortLabel(date: string): string | null {
  const entry = pastExamEntryForDate(date)
  if (!entry) return null
  if (entry.subject === 'english') return 'SFC英語'
  if (entry.subject === 'essay') return '小論文'
  return '休養'
}

function ProgressBar({ pct }: { pct: number }) {
  return (
    <div
      aria-hidden="true"
      style={{
        marginTop: 6,
        height: 8,
        borderRadius: 4,
        background: 'var(--surface-2)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: `${pct}%`,
          height: '100%',
          background: 'var(--accent)',
        }}
      />
    </div>
  )
}

type Props = {
  onBack: () => void
  today?: string
  nowMin?: number
}

export default function AnnualPlanScreen({ onBack, today, nowMin }: Props) {
  const resolvedToday = today ?? tokyoTodayStr()
  const { books } = useBooks()
  const { records } = useRecords()
  const { cycleRecords } = useCycleRecords()
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const loaded = await listAvailability()
        if (!cancelled) setAvailability(loaded)
      } catch {
        if (!cancelled) setAvailability([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const input: AnnualPlanInput = useMemo(
    () => ({
      today: resolvedToday,
      ...(nowMin !== undefined ? { nowMin } : {}),
      books,
      records,
      cycleRecords,
      availability,
    }),
    [resolvedToday, nowMin, books, records, cycleRecords, availability],
  )

  const warnings = useMemo(() => buildPlanWarnings(input), [input])
  const warningCount = warnings.reduce((sum, w) => sum + w.messages.length, 0)

  const initialYear = Number(resolvedToday.slice(0, 4))
  const initialMonth = Number(resolvedToday.slice(5, 7))
  const [monthState, setMonthState] = useState({
    year: Number.isFinite(initialYear) && initialYear > 0 ? initialYear : 2027,
    month: Number.isFinite(initialMonth) && initialMonth >= 1 && initialMonth <= 12 ? initialMonth : 1,
  })
  const [selectedDate, setSelectedDate] = useState(resolvedToday)

  const cells: MonthCell[] = useMemo(
    () => buildMonthCells(monthState.year, monthState.month, input),
    [monthState, input],
  )

  const moveMonth = (delta: number) => {
    setMonthState((prev) => {
      const total = prev.year * 12 + (prev.month - 1) + delta
      return {
        year: Math.floor(total / 12),
        month: ((total % 12) + 12) % 12 + 1,
      }
    })
  }

  const selectedPhase = planPhaseOf(selectedDate)
  const selectedFinal = isFinalReviewDate(selectedDate)
  const selectedMainPlan = ANNUAL_PLAN_BOOKS.find(
    (p) =>
      p.role === 'main' &&
      selectedDate >= p.plannedStartDate &&
      selectedDate <= p.plannedEndDate,
  )
  const selectedParallelPlan = ANNUAL_PLAN_BOOKS.find(
    (p) =>
      p.role === 'parallel' &&
      selectedDate >= p.plannedStartDate &&
      selectedDate <= p.plannedEndDate,
  )
  const selectedIsBuffer = selectedPhase === 'prep' && !selectedMainPlan && !selectedFinal
  const selectedPastEntry = pastExamEntryForDate(selectedDate)
  const selectedPastBook = pastExamPlanForDate(selectedDate)

  const mainProgress = selectedMainPlan
    ? progressSummaryForPlan(selectedMainPlan.id, books, records, cycleRecords)
    : null
  const parallelProgress = selectedParallelPlan
    ? progressSummaryForPlan(selectedParallelPlan.id, books, records, cycleRecords)
    : null

  const pastExamBooks = ANNUAL_PLAN_BOOKS.filter((p) => p.role === 'past-exam')
  const excludedTitles = EXCLUDED_PLAN_BOOK_IDS.map(
    (id) => CATALOG.find((c) => c.id === id)?.title ?? id,
  )

  return (
    <div
      data-testid="annual-plan-screen"
      style={{ maxWidth: 720, width: '100%', margin: '0 auto', padding: 16, boxSizing: 'border-box' }}
    >
      <button
        data-testid="annual-plan-back"
        type="button"
        onClick={onBack}
        style={{ minHeight: 44, padding: '0 12px' }}
      >
        ← ホームへ
      </button>
      <h1 style={{ fontSize: 20, margin: '12px 0 0' }}>年間計画</h1>

      <section data-testid="annual-plan-summary" style={sectionStyle}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>{formatJaFullDate(resolvedToday)}</div>
        <div style={{ fontSize: 13, marginTop: 4 }}>
          現在フェーズ：{phaseLabel(resolvedToday)}
        </div>
        <div style={{ fontSize: 13, marginTop: 4, color: 'var(--text-dim)' }}>
          警告 {warningCount}件
        </div>
      </section>

      <section data-testid="annual-plan-phase1" style={sectionStyle}>
        <h2 style={{ fontSize: 16, margin: '0 0 4px' }}>
          フェーズ1：基礎・応用の参考書学習（2026/12/30〜2027/8/6）
        </h2>
        <p style={{ fontSize: 12, color: 'var(--text-dim)', margin: '0 0 8px' }}>
          メイン参考書を直列で進め、期間中は並行参考書をあわせて学習します。期間の隙間は予備日、2027/7/25〜2027/8/6は最終確認・遅れ回収です。
        </p>

        <div data-testid="annual-plan-calendar">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <button
              data-testid="annual-plan-prev-month"
              type="button"
              onClick={() => moveMonth(-1)}
              aria-label="前月"
              style={{
                width: 44,
                height: 44,
                minWidth: 44,
                minHeight: 44,
                borderRadius: 999,
                border: '1px solid var(--border)',
                background: 'var(--surface)',
                fontSize: 22,
                lineHeight: 1,
                cursor: 'pointer',
              }}
            >
              ‹
            </button>
            <span
              data-testid="annual-plan-month-label"
              style={{ fontSize: 22, fontWeight: 700, textAlign: 'center', flex: 1 }}
            >
              {monthState.year}年{monthState.month}月
            </span>
            <button
              data-testid="annual-plan-next-month"
              type="button"
              onClick={() => moveMonth(1)}
              aria-label="翌月"
              style={{
                width: 44,
                height: 44,
                minWidth: 44,
                minHeight: 44,
                borderRadius: 999,
                border: '1px solid var(--border)',
                background: 'var(--surface)',
                fontSize: 22,
                lineHeight: 1,
                cursor: 'pointer',
              }}
            >
              ›
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
              gap: 3,
              marginBottom: 4,
            }}
          >
            {WEEKDAY_LABELS.map((label, index) => (
              <span
                key={label}
                style={{
                  fontSize: 12,
                  textAlign: 'center',
                  fontWeight: 700,
                  color:
                    index === 0 ? 'var(--danger)' : index === 6 ? '#2563eb' : 'var(--text)',
                }}
              >
                {label}
              </span>
            ))}
          </div>

          {Array.from({ length: Math.ceil(cells.length / 7) }, (_, weekIndex) => {
            const weekCells = cells.slice(weekIndex * 7, weekIndex * 7 + 7)
            const weekPlans = weekCells.map((cell) =>
              cell.date ? planByTitle(cell.mainTitle) : undefined,
            )
            const segments: {
              plan: AnnualPlanBook
              parallel: AnnualPlanBook | undefined
              startCol: number
              endCol: number
            }[] = []
            let scanCol = 0
            while (scanCol < weekCells.length) {
              const plan = weekPlans[scanCol]
              if (!plan) {
                scanCol += 1
                continue
              }
              let endCol = scanCol
              while (
                endCol + 1 < weekCells.length &&
                weekPlans[endCol + 1]?.id === plan.id
              ) {
                endCol += 1
              }
              if (endCol - scanCol + 1 >= 2) {
                const parallel = planByTitle(weekCells[scanCol].parallelTitle)
                segments.push({ plan, parallel, startCol: scanCol, endCol })
              }
              scanCol = endCol + 1
            }
            const segmentByCol = new Map<number, { plan: AnnualPlanBook; startDate: string }>()
            for (const seg of segments) {
              const startDate = weekCells[seg.startCol].date as string
              for (let c = seg.startCol; c <= seg.endCol; c++) {
                segmentByCol.set(c, { plan: seg.plan, startDate })
              }
            }
            return (
              <div key={`week-${weekIndex}`} style={{ position: 'relative' }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                    gap: 3,
                  }}
                >
            {weekCells.map((cell, colIndex) => {
              const index = weekIndex * 7 + colIndex
              if (!cell.date || cell.day === null) {
                return (
                  <div
                    key={`pad-${index}`}
                    data-testid={`annual-plan-cell-pad-${index}`}
                    aria-hidden="true"
                    style={{ minHeight: 44 }}
                  />
                )
              }
              const isSelected = cell.date === selectedDate
              const weekdayIndex = index % 7
              const segment = segmentByCol.get(colIndex)
              const weekdayColor =
                weekdayIndex === 0
                  ? 'var(--danger)'
                  : weekdayIndex === 6
                    ? '#2563eb'
                    : 'var(--text)'
              const mainPlan = planByTitle(cell.mainTitle)
              const parallelPlan = planByTitle(cell.parallelTitle)
              const pastPlan = pastExamPlanForDate(cell.date)
              const pastLabel = pastExamShortLabel(cell.date)

              const ariaParts = [cell.date]
              if (mainPlan) ariaParts.push(mainPlan.shortTitle)
              if (parallelPlan) ariaParts.push(parallelPlan.shortTitle)
              if (pastPlan) ariaParts.push(pastPlan.shortTitle)
              if (cell.isBuffer) ariaParts.push('予備日')
              if (cell.isFinalReview) ariaParts.push('最終確認')

              return (
                <button
                  key={cell.date}
                  data-testid={`annual-plan-cell-${cell.date}`}
                  type="button"
                  onClick={() => setSelectedDate(cell.date as string)}
                  aria-label={ariaParts.join(' ')}
                  aria-pressed={isSelected}
                  style={{
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2,
                    minHeight: 84,
                    minWidth: 0,
                    padding: '3px 2px',
                    fontSize: 10,
                    lineHeight: 1.15,
                    textAlign: 'center',
                    overflow: 'hidden',
                    borderRadius: 8,
                    boxSizing: 'border-box',
                    cursor: 'pointer',
                    border: isSelected
                      ? '2px solid var(--accent)'
                      : '1px solid var(--border)',
                    background: isSelected ? 'var(--surface-2)' : 'var(--surface)',
                    color: weekdayColor,
                    fontWeight: cell.isToday ? 700 : 400,
                  }}
                >
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 2,
                      minHeight: 16,
                    }}
                  >
                    <span
                      style={
                        cell.isToday
                          ? {
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 18,
                              height: 18,
                              borderRadius: 999,
                              background: 'var(--accent)',
                              color: '#fff',
                              fontWeight: 700,
                              fontSize: 10,
                            }
                          : { fontWeight: 600, fontSize: 10 }
                      }
                    >
                      {cell.day}
                    </span>
                    {cell.isToday && (
                      <span style={{ fontSize: 8, color: 'var(--accent)', fontWeight: 700 }}>
                        今日
                      </span>
                    )}
                  </span>

                  {mainPlan && segment ? (
                    <>
                      <span aria-hidden="true" style={{ height: 54, width: '100%', flexShrink: 0 }} />
                      <span style={srOnlyStyle}>{mainPlan.shortTitle}</span>
                    </>
                  ) : mainPlan ? (
                    <span
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        minHeight: 54,
                        maxWidth: '100%',
                      }}
                    >
                      <span
                        data-testid={`annual-plan-cell-cover-${cell.date}-main`}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 1,
                          maxWidth: '100%',
                        }}
                      >
                        <CoverImage
                          src={coverUrlForPlan(mainPlan, books)}
                          alt={`${mainPlan.shortTitle}の表紙`}
                          width={24}
                          height={34}
                        />
                        <span
                          style={{
                            fontSize: 9,
                            lineHeight: 1.05,
                            overflowWrap: 'anywhere',
                            wordBreak: 'break-word',
                            maxWidth: '100%',
                            textAlign: 'center',
                          }}
                        >
                          {mainPlan.shortTitle}
                        </span>
                      </span>
                    </span>
                  ) : null}

                  {parallelPlan && segment ? (
                    <>
                      <span aria-hidden="true" style={{ height: 38, width: '100%', flexShrink: 0 }} />
                      <span style={srOnlyStyle}>{parallelPlan.shortTitle}</span>
                    </>
                  ) : parallelPlan ? (
                    <span
                      data-testid={`annual-plan-cell-cover-${cell.date}-parallel`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 1,
                        maxWidth: '100%',
                      }}
                    >
                      <CoverImage
                        src={coverUrlForPlan(parallelPlan, books)}
                        alt={`${parallelPlan.shortTitle}の表紙`}
                        width={18}
                        height={26}
                      />
                      <span
                        style={{
                          fontSize: 8,
                          lineHeight: 1.05,
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                          maxWidth: '100%',
                          textAlign: 'center',
                          color: 'var(--text-dim)',
                        }}
                      >
                        {parallelPlan.shortTitle}
                      </span>
                    </span>
                  ) : null}

                  {pastPlan && (
                    <span
                      data-testid={`annual-plan-cell-cover-${cell.date}-past`}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 1,
                        maxWidth: '100%',
                      }}
                    >
                      <CoverImage
                        src={coverUrlForPlan(pastPlan, books)}
                        alt={`${pastPlan.shortTitle}の表紙`}
                        width={22}
                        height={30}
                      />
                    </span>
                  )}

                  {pastLabel && <span style={{ fontSize: 8 }}>{pastLabel}</span>}
                  {cell.isBuffer && <span style={{ fontSize: 9 }}>予備</span>}
                  {cell.isFinalReview && <span style={{ fontSize: 9 }}>最終確認</span>}
                  {cell.hasWarning && (
                    <span
                      aria-hidden="true"
                      style={{
                        position: 'absolute',
                        top: 3,
                        right: 3,
                        width: 5,
                        height: 5,
                        borderRadius: 999,
                        background: 'var(--danger)',
                      }}
                    />
                  )}
                </button>
              )
            })}
                </div>
                {segments.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'grid',
                      gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
                      gap: 3,
                      pointerEvents: 'none',
                      zIndex: 2,
                    }}
                  >
                    {segments.map((seg) => {
                      const startDate = weekCells[seg.startCol].date as string
                      const endDate = weekCells[seg.endCol].date as string
                      const showLeftHead = startDate <= seg.plan.plannedStartDate
                      const showRightHead = endDate >= seg.plan.plannedEndDate
                      return (
                        <div
                          key={`${seg.plan.id}-${seg.startCol}`}
                          data-testid={`annual-plan-range-${seg.plan.id}-${startDate}`}
                          style={{
                            gridColumn: `${seg.startCol + 1} / ${seg.endCol + 2}`,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 2,
                            padding: '24px 2px 0',
                            minWidth: 0,
                            boxSizing: 'border-box',
                          }}
                        >
                          <div
                            data-testid={`annual-plan-range-arrow-${seg.plan.id}-${startDate}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              width: '100%',
                            }}
                          >
                            {showLeftHead && (
                              <span
                                data-testid={`annual-plan-range-arrow-left-${seg.plan.id}-${startDate}`}
                                aria-hidden="true"
                                style={{
                                  width: 0,
                                  height: 0,
                                  borderTop: '5px solid transparent',
                                  borderBottom: '5px solid transparent',
                                  borderRight: '7px solid var(--accent)',
                                  flexShrink: 0,
                                }}
                              />
                            )}
                            <span
                              aria-hidden="true"
                              style={{
                                flex: 1,
                                height: 4,
                                borderRadius: 2,
                                background: 'var(--accent)',
                              }}
                            />
                            {showRightHead && (
                              <span
                                data-testid={`annual-plan-range-arrow-right-${seg.plan.id}-${startDate}`}
                                aria-hidden="true"
                                style={{
                                  width: 0,
                                  height: 0,
                                  borderTop: '5px solid transparent',
                                  borderBottom: '5px solid transparent',
                                  borderLeft: '7px solid var(--accent)',
                                  flexShrink: 0,
                                }}
                              />
                            )}
                          </div>
                          <div
                            data-testid={`annual-plan-range-books-${seg.plan.id}-${startDate}`}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              justifyContent: 'center',
                              gap: 8,
                              maxWidth: '100%',
                              minWidth: 0,
                            }}
                          >
                            <span
                              data-testid={`annual-plan-range-cover-${seg.plan.id}-${startDate}`}
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                gap: 1,
                                minWidth: 0,
                                maxWidth: '50%',
                              }}
                            >
                              <CoverImage
                                src={coverUrlForPlan(seg.plan, books)}
                                alt={`${seg.plan.shortTitle}の表紙`}
                                width={26}
                                height={36}
                              />
                              <span
                                style={{
                                  fontSize: 8,
                                  lineHeight: 1.05,
                                  minHeight: 17,
                                  fontWeight: 700,
                                  color: '#1e3a8a',
                                  overflowWrap: 'anywhere',
                                  wordBreak: 'break-word',
                                  textAlign: 'center',
                                }}
                              >
                                {seg.plan.shortTitle}
                              </span>
                            </span>
                            {seg.parallel && (
                              <span
                                data-testid={`annual-plan-range-parallel-${seg.plan.id}-${startDate}`}
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center',
                                  gap: 1,
                                  minWidth: 0,
                                  maxWidth: '50%',
                                }}
                              >
                                <span
                                  data-testid={`annual-plan-range-parallel-cover-${seg.plan.id}-${startDate}`}
                                  style={{ display: 'inline-flex', flexShrink: 0 }}
                                >
                                  <CoverImage
                                    src={coverUrlForPlan(seg.parallel, books)}
                                    alt={`${seg.parallel.shortTitle}の表紙`}
                                    width={26}
                                    height={36}
                                  />
                                </span>
                                <span
                                  style={{
                                    fontSize: 8,
                                    lineHeight: 1.05,
                                    minHeight: 17,
                                    color: 'var(--text-dim)',
                                    overflowWrap: 'anywhere',
                                    wordBreak: 'break-word',
                                    textAlign: 'center',
                                  }}
                                >
                                  {seg.parallel.shortTitle}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}

          <div
            data-testid="annual-plan-day-detail"
            style={{
              marginTop: 12,
              borderTop: '1px solid var(--border)',
              paddingTop: 10,
              fontSize: 13,
            }}
          >
            <div style={{ fontWeight: 700 }}>
              {formatJaFullDate(selectedDate)}（{selectedDate}）
            </div>
            <div style={{ marginTop: 4 }}>フェーズ：{phaseLabel(selectedDate)}</div>
            {selectedPhase === 'past-exam' ? (
              <>
                {selectedFinal && <div style={{ marginTop: 4 }}>最終確認・遅れ回収</div>}
                {selectedPastEntry && (
                  <div style={{ marginTop: 4 }}>{selectedPastEntry.task}</div>
                )}
                {selectedPastBook && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      marginTop: 6,
                    }}
                  >
                    <CoverImage
                      src={coverUrlForPlan(selectedPastBook, books)}
                      alt={`${selectedPastBook.shortTitle}の表紙`}
                      width={44}
                      height={62}
                    />
                    <div>
                      過去問教材：{selectedPastBook.shortTitle}（{selectedPastBook.title}）
                    </div>
                  </div>
                )}
                {!selectedPastEntry && <div style={{ marginTop: 4 }}>過去問フェーズ</div>}
              </>
            ) : (
              <>
                {selectedMainPlan && mainProgress ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 12,
                      marginTop: 8,
                    }}
                  >
                    <CoverImage
                      src={coverUrlForPlan(selectedMainPlan, books)}
                      alt={`${selectedMainPlan.shortTitle}の表紙`}
                      width={56}
                      height={80}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div>
                        メイン参考書：{selectedMainPlan.shortTitle}（{selectedMainPlan.title}）
                      </div>
                      <div
                        data-testid={`annual-plan-progress-${selectedMainPlan.id}`}
                        style={{ marginTop: 4 }}
                      >
                        進捗：{mainProgress.done} / {mainProgress.total ?? '-'}（
                        {mainProgress.pct}%）
                      </div>
                      <ProgressBar pct={mainProgress.pct} />
                      <div style={{ marginTop: 4 }}>
                        予定終了日：{selectedMainPlan.plannedEndDate}
                      </div>
                    </div>
                  </div>
                ) : selectedFinal ? (
                  <div style={{ marginTop: 4 }}>最終確認・遅れ回収</div>
                ) : selectedIsBuffer ? (
                  <div style={{ marginTop: 4 }}>予備日（休養・復習・遅れ回収）</div>
                ) : selectedPhase === 'before' ? (
                  <div style={{ marginTop: 4 }}>開始前（{PREP_PHASE.start}から開始）</div>
                ) : (
                  <div style={{ marginTop: 4 }}>計画完了</div>
                )}

                {selectedParallelPlan && parallelProgress && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 10,
                      marginTop: 8,
                    }}
                  >
                    <CoverImage
                      src={coverUrlForPlan(selectedParallelPlan, books)}
                      alt={`${selectedParallelPlan.shortTitle}の表紙`}
                      width={44}
                      height={62}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div>
                        並行参考書：{selectedParallelPlan.shortTitle}（
                        {selectedParallelPlan.title}）
                      </div>
                      <div
                        data-testid={`annual-plan-progress-${selectedParallelPlan.id}`}
                        style={{ marginTop: 4 }}
                      >
                        進捗：{parallelProgress.done} / {parallelProgress.total ?? '-'}（
                        {parallelProgress.pct}%）
                      </div>
                      <ProgressBar pct={parallelProgress.pct} />
                      <div style={{ marginTop: 4 }}>
                        予定終了日：{selectedParallelPlan.plannedEndDate}
                      </div>
                    </div>
                  </div>
                )}
                {selectedIsBuffer && selectedParallelPlan && (
                  <div style={{ marginTop: 4 }}>予備日</div>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      <section data-testid="annual-plan-phase2" style={sectionStyle}>
        <h2 style={{ fontSize: 16, margin: '0 0 4px' }}>
          フェーズ2：SFC過去問演習（2027/8/7〜2028/2/5）
        </h2>
        <p
          data-testid="annual-plan-past-exam-start"
          style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}
        >
          過去問開始日：2027年8月7日
        </p>
        <div data-testid="annual-plan-weekday-table" style={{ maxWidth: '100%' }}>
          {[...PAST_EXAM_WEEKDAYS]
            .sort((a, b) => a.day - b.day)
            .map((entry) => {
              const book =
                entry.bookId !== undefined ? annualPlanBook(entry.bookId) : undefined
              const badgeColor =
                entry.day === 0
                  ? 'var(--danger)'
                  : entry.day === 6
                    ? '#2563eb'
                    : 'var(--text)'
              return (
                <div
                  key={entry.day}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: book ? '32px 42px 1fr' : '32px 1fr',
                    alignItems: 'center',
                    columnGap: 8,
                    padding: '8px 0',
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 32,
                      height: 32,
                      borderRadius: 999,
                      background: 'var(--surface-2)',
                      color: badgeColor,
                      fontSize: 13,
                      fontWeight: 700,
                    }}
                  >
                    {WEEKDAY_LABELS[entry.day]}
                  </span>
                  {book && (
                    <span
                      data-testid={`annual-plan-weekday-cover-${entry.day}`}
                      style={{ display: 'inline-flex', justifyContent: 'center' }}
                    >
                      <CoverImage
                        src={coverUrlForPlan(book, books)}
                        alt={`${book.shortTitle}の表紙`}
                        width={30}
                        height={42}
                      />
                    </span>
                  )}
                  <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{entry.task}</div>
                    {book && (
                      <div
                        style={{
                          fontSize: 11,
                          color: 'var(--text-dim)',
                          marginTop: 2,
                        }}
                      >
                        {book.shortTitle}
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
        </div>

        <div style={{ marginTop: 12 }}>
          <h3 style={{ fontSize: 14, margin: '0 0 6px' }}>過去問教材</h3>
          {pastExamBooks.map((book) => (
            <div
              key={book.id}
              data-testid={`annual-plan-past-book-${book.id}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: 8,
                marginTop: 6,
                border: '1px solid var(--border)',
                borderRadius: 8,
                background: 'var(--surface-2)',
              }}
            >
              <span
                data-testid={`annual-plan-past-book-cover-${book.id}`}
                style={{ display: 'inline-flex', flexShrink: 0 }}
              >
                <CoverImage
                  src={coverUrlForPlan(book, books)}
                  alt={`${book.shortTitle}の表紙`}
                  width={48}
                  height={68}
                />
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{book.shortTitle}</div>
                <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 2 }}>
                  {book.title}
                </div>
                <div style={{ fontSize: 12, marginTop: 4 }}>
                  開始日：{book.plannedStartDate} ／ 最終期限：{PAST_EXAM_PHASE.end}
                </div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ marginTop: 12 }}>
          <h3 style={{ fontSize: 14, margin: '0 0 6px' }}>時期別目標</h3>
          {PAST_EXAM_PERIOD_GOALS.map((period) => (
            <div
              key={period.label}
              style={{
                padding: 8,
                marginTop: 6,
                border: '1px solid var(--border)',
                borderRadius: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, fontWeight: 700 }}>{period.label}</span>
                <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                  {period.start} 〜 {period.end}
                </span>
              </div>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 12 }}>
                {period.goals.map((goal) => (
                  <li key={goal} style={{ marginTop: 2 }}>
                    {goal}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section data-testid="annual-plan-phase3" style={sectionStyle}>
        <h2 style={{ fontSize: 16, margin: '0 0 4px' }}>
          フェーズ3：最終確認（2028/2/1〜2028/2/5）
        </h2>
        <p style={{ fontSize: 13, margin: 0 }}>
          2028年2月1日から2月5日は最終確認の期間です。新しい参考書には手を出さず、既習範囲と過去問の間違いを確認し、無理な詰め込みを行わないでください。
        </p>
      </section>

      <section data-testid="annual-plan-warnings" style={sectionStyle}>
        <h2 style={{ fontSize: 16, margin: '0 0 8px' }}>警告一覧</h2>
        {warnings.length === 0 ? (
          <p style={{ fontSize: 13, margin: 0 }}>現在、期限・時間の警告はありません</p>
        ) : (
          warnings.map((warning) => {
            const plan = annualPlanBook(warning.planId)
            return (
              <div
                key={warning.planId}
                style={{ padding: '8px 0', borderTop: '1px solid var(--border)', fontSize: 13 }}
              >
                <div style={{ fontWeight: 700 }}>
                  {plan ? `${plan.shortTitle}（${warning.title}）` : warning.title}
                </div>
                <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                  {warning.messages.map((message) => (
                    <li key={message} style={{ marginTop: 2 }}>
                      {message}
                    </li>
                  ))}
                </ul>
              </div>
            )
          })
        )}
      </section>

      <section data-testid="annual-plan-excluded" style={sectionStyle}>
        <h2 style={{ fontSize: 16, margin: '0 0 4px' }}>計画外参考書</h2>
        <p style={{ fontSize: 13, margin: '0 0 8px' }}>2026年で終了・計画外（データは保持）</p>
        <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13 }}>
          {excludedTitles.map((title) => (
            <li key={title} style={{ marginTop: 4 }}>
              {title}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
