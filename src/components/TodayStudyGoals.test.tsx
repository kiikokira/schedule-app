import { useState } from 'react'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { beforeEach, describe, it, expect, vi } from 'vitest'
import { db } from '../db/database'
import TodayStudyGoals from './TodayStudyGoals'
import { CATALOG } from '../data/catalog'
import { resetSchedule, saveSchedule } from '../data/scheduleStore'
import type { BookData, CycleRecordData, ProgressRecordData } from '../lib/progress'

const catalogOf = (id: string) => CATALOG.find((c) => c.id === id)!

const makeBook = (overrides: Partial<BookData> = {}): BookData => ({
  id: 'book-1',
  title: 'テスト本',
  subject: '英語',
  totalPages: 300,
  startDate: '2026-12-01',
  deadline: '2028-02-05',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
})

// DB書き込み相当の状態更新を行う harness（実フックと同じく props を更新して再計算させる）。
function Harness({
  today,
  initialBooks = [],
  initialRecords = [],
  initialCycleRecords = [],
  addProgressSpy,
  addCycleSpy,
  createBookSpy,
  onOpenAnnualPlan,
}: {
  today: string
  initialBooks?: BookData[]
  initialRecords?: ProgressRecordData[]
  initialCycleRecords?: CycleRecordData[]
  addProgressSpy?: ReturnType<typeof vi.fn>
  addCycleSpy?: ReturnType<typeof vi.fn>
  createBookSpy?: ReturnType<typeof vi.fn>
  onOpenAnnualPlan?: () => void
}) {
  const [books, setBooks] = useState<BookData[]>(initialBooks)
  const [records, setRecords] = useState<ProgressRecordData[]>(initialRecords)
  const [cycleRecords, setCycleRecords] = useState<CycleRecordData[]>(initialCycleRecords)

  const addProgress = async (
    bookId: string,
    date: string,
    pages: number,
    recordedAt?: string,
    pageFrom?: number,
    pageTo?: number,
  ) => {
    addProgressSpy?.(bookId, date, pages, recordedAt, pageFrom, pageTo)
    setRecords((prev) => {
      const idx = prev.findIndex((r) => r.bookId === bookId && r.date === date)
      if (idx >= 0) {
        const next = [...prev]
        next[idx] = { ...next[idx], pages }
        return next
      }
      return [...prev, { id: `harness-record-${prev.length + 1}`, bookId, date, pages }]
    })
  }

  const addCycle = async (rec: CycleRecordData) => {
    addCycleSpy?.(rec)
    setCycleRecords((prev) => [...prev, rec])
  }

  const createBook = async (book: BookData, isNew: boolean) => {
    createBookSpy?.(book, isNew)
    setBooks((prev) => (prev.some((b) => b.id === book.id) ? prev : [...prev, book]))
  }

  return (
    <TodayStudyGoals
      today={today}
      nowMin={22 * 60}
      books={books}
      records={records}
      cycleRecords={cycleRecords}
      addProgress={addProgress}
      addCycle={addCycle}
      createBook={createBook}
      onOpenAnnualPlan={onOpenAnnualPlan}
    />
  )
}

function renderGoals(overrides: Partial<React.ComponentProps<typeof TodayStudyGoals>> = {}) {
  const props: React.ComponentProps<typeof TodayStudyGoals> = {
    books: [],
    records: [],
    cycleRecords: [],
    addProgress: vi.fn(async () => {}),
    addCycle: vi.fn(async () => {}),
    createBook: vi.fn(async () => {}),
    today: '2027-01-04',
    nowMin: 22 * 60,
    ...overrides,
  }
  render(<TodayStudyGoals {...props} />)
  return props
}

beforeEach(async () => {
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
  await db.availability.clear()
  await db.availability.bulkAdd(
    [1, 2, 3, 4, 5, 6].map((w) => ({
      id: `avail-${w}`,
      weekday: w,
      date: null,
      start: '20:00',
      end: '22:00',
    })),
  )
  resetSchedule()
})

describe('TodayStudyGoals', () => {
  it('2027-01-21 にメイン The Rules 1・並行 速読英熟語・LEAPカードを表示し、記録で更新される', async () => {
    const leapBook = makeBook({
      id: 'leap-1',
      catalogId: 'leap',
      title: catalogOf('leap').title,
      studyMode: 'cycles',
      totalUnits: 2300,
      targetRounds: 3,
    })
    render(<Harness today="2027-01-21" initialBooks={[leapBook]} />)

    const main = await screen.findByTestId('goal-card-main')
    expect(within(main).getByTestId('goal-card-main-title')).toHaveTextContent(
      catalogOf('the-rules-1').title,
    )
    const parallel = screen.getByTestId('goal-card-parallel')
    expect(within(parallel).getByTestId('goal-card-parallel-title')).toHaveTextContent(
      '速読英熟語',
    )

    const leap = screen.getByTestId('goal-card-leap')
    expect(leap).toHaveTextContent('LEAP')
    expect(within(leap).getByTestId('goal-card-leap-target')).toHaveTextContent(
      '既存のLEAP専用時間で継続',
    )
    expect(within(leap).queryByTestId('goal-card-units-record')).toBeNull()
    expect(within(leap).queryByTestId('goal-card-pages-record')).toBeNull()

    expect(within(main).getByTestId('goal-card-main-today-done')).toHaveTextContent('0')
    fireEvent.click(within(main).getByTestId('goal-card-units-record'))
    await waitFor(() =>
      expect(within(main).getByTestId('goal-card-main-today-done')).toHaveTextContent('1'),
    )
    // 並行側は未記録のまま
    expect(within(parallel).getByTestId('goal-card-parallel-today-done')).toHaveTextContent('0')
  })

  it('未登録の参考書はクイック記録で初めて作成される', async () => {
    saveSchedule([])
    const createBook = vi.fn(async () => {})
    const addCycle = vi.fn(async () => {})
    const addProgress = vi.fn(async () => {})
    render(
      <Harness
        today="2027-01-21"
        createBookSpy={createBook}
        addCycleSpy={addCycle}
        addProgressSpy={addProgress}
      />,
    )

    const main = await screen.findByTestId('goal-card-main')
    // 読み込みだけでは作成しない
    expect(createBook).not.toHaveBeenCalled()
    expect(addCycle).not.toHaveBeenCalled()
    expect(addProgress).not.toHaveBeenCalled()

    fireEvent.click(within(main).getByTestId('goal-card-units-record'))

    await waitFor(() => expect(createBook).toHaveBeenCalledTimes(1))
    const created = (createBook.mock.calls as unknown as [BookData, boolean][])[0][0]
    const catalog = catalogOf('the-rules-1')
    expect(created).toMatchObject({
      title: catalog.title,
      subject: catalog.subject,
      totalPages: catalog.totalPages,
      coverUrl: catalog.coverSrc,
      catalogId: 'the-rules-1',
      startDate: '2027-01-21',
      deadline: '2027-02-10',
      studyMode: 'cycles',
      totalUnits: 12,
      targetRounds: 1,
    })
    expect(typeof created.id).toBe('string')
    expect(created.id.length).toBeGreaterThan(0)
    expect((createBook.mock.calls as unknown as [BookData, boolean][])[0][1]).toBe(true)
    await waitFor(() => expect(addCycle).toHaveBeenCalledTimes(1))
    expect(addCycle).toHaveBeenCalledWith(
      expect.objectContaining({
        bookId: created.id,
        date: '2027-01-21',
        unitFrom: 1,
        unitTo: 1,
        round: 1,
      }),
    )
    await waitFor(() =>
      expect(within(main).getByTestId('goal-card-main-today-done')).toHaveTextContent('1'),
    )
  })

  it('未登録のページ本は effectiveDeadline で作成され、記録で今日の達成数が更新される', async () => {
    const createBook = vi.fn(async () => {})
    const addProgress = vi.fn(async () => {})
    render(<Harness today="2026-12-31" createBookSpy={createBook} addProgressSpy={addProgress} />)

    const main = await screen.findByTestId('goal-card-main')
    expect(within(main).getByTestId('goal-card-main-title')).toHaveTextContent('ポラリス2')
    const input = within(main).getByTestId('goal-card-pages-input') as HTMLInputElement
    expect(input.value).toBe('107')
    expect(createBook).not.toHaveBeenCalled()

    fireEvent.click(within(main).getByTestId('goal-card-pages-record'))

    await waitFor(() => expect(createBook).toHaveBeenCalledTimes(1))
    const created = (createBook.mock.calls as unknown as [BookData, boolean][])[0][0]
    expect(created).toMatchObject({
      catalogId: 'eibunpo-polaris-2',
      startDate: '2026-12-30',
      deadline: '2027-01-02',
    })
    expect(created.studyMode).toBeUndefined()
    await waitFor(() => expect(addProgress).toHaveBeenCalledTimes(1))
    expect((addProgress.mock.calls as unknown as unknown[][])[0].slice(0, 3)).toEqual([
      created.id,
      '2026-12-31',
      107,
    ])
    await waitFor(() =>
      expect(within(main).getByTestId('goal-card-main-today-done')).toHaveTextContent('107'),
    )
    await waitFor(() =>
      expect(within(main).getByTestId('goal-card-main-remaining')).toHaveTextContent('0'),
    )
  })

  it('effectiveDeadline がない未登録本は保存済みスケジュールではなく静的 scheduleEntryOf の期限で作成される', async () => {
    saveSchedule([
      { catalogId: 'the-rules-1', startDate: '2026-11-11', deadline: '2027-03-01' },
    ])
    const createBook = vi.fn(async () => {})
    const addCycle = vi.fn(async () => {})
    renderGoals({ createBook, addCycle, today: '2027-01-21' })

    const main = await screen.findByTestId('goal-card-main')
    fireEvent.click(within(main).getByTestId('goal-card-units-record'))
    await waitFor(() => expect(createBook).toHaveBeenCalledTimes(1))
    const created = (createBook.mock.calls as unknown as [BookData, boolean][])[0][0]
    expect(created.catalogId).toBe('the-rules-1')
    expect(created.deadline).toBe('2027-02-10')
  })

  it('2027-07-24 はメインの予備日として表示され、新規開始日にならない', async () => {
    renderGoals({ today: '2027-07-24' })
    expect(await screen.findByTestId('today-goals-notice')).toHaveTextContent('予備日')
    expect(screen.queryByTestId('goal-card-main')).toBeNull()
    expect(screen.getByTestId('goal-slot-main')).toHaveTextContent('予備日')
    // 並行のリンガメタリカはアクティブなため予備日スロットは出ず、カードが出る
    expect(screen.queryByTestId('goal-slot-parallel')).toBeNull()
    expect(screen.getByTestId('goal-card-parallel')).toBeInTheDocument()
  })

  it('進捗が即時更新され残り目標が0未満にならない: ポラリス2既存本+320p記録済みで完了バッジ', async () => {
    const polaris = catalogOf('eibunpo-polaris-2')
    const book = makeBook({
      id: 'b-polaris',
      catalogId: 'eibunpo-polaris-2',
      title: polaris.title,
      totalPages: polaris.totalPages,
      deadline: '2027-01-02',
    })
    const records: ProgressRecordData[] = [
      { id: 'r1', bookId: 'b-polaris', date: '2026-12-31', pages: 320 },
    ]
    render(<Harness today="2026-12-31" initialBooks={[book]} initialRecords={records} />)
    const main = await screen.findByTestId('goal-card-main')
    expect(within(main).getByTestId('goal-card-main-status')).toHaveTextContent('完了')
    expect(within(main).getByTestId('goal-card-main-remaining')).toHaveTextContent('0')
    expect(within(main).getByTestId('goal-card-main-overall-remaining')).toHaveTextContent('0')
    expect(within(main).getByTestId('goal-card-main-done')).toHaveTextContent('320 / 320')
    const button = within(main).getByTestId('goal-card-pages-record') as HTMLButtonElement
    expect(button.disabled).toBe(true)
  })

  it('2027-08-09 は過去問の英語カードで1回分を記録でき、再記録ボタンが消える', async () => {
    saveSchedule([])
    const createBook = vi.fn(async () => {})
    const addCycle = vi.fn(async () => {})
    render(
      <Harness today="2027-08-09" createBookSpy={createBook} addCycleSpy={addCycle} />,
    )
    const card = await screen.findByTestId('goal-card-past-exam')
    expect(within(card).getByTestId('goal-card-past-exam-title')).toHaveTextContent('SFC英語')
    const button = within(card).getByTestId('goal-card-past-exam-record')
    expect(button).toHaveTextContent('1回分を記録')
    fireEvent.click(button)
    await waitFor(() => expect(createBook).toHaveBeenCalledTimes(1))
    const created = (createBook.mock.calls as unknown as [BookData, boolean][])[0][0]
    expect(created.catalogId).toBe('sfc-eigo-kakomon')
    expect(created.studyMode).toBeUndefined()
    expect(created.totalUnits).toBeUndefined()
    await waitFor(() => expect(addCycle).toHaveBeenCalledTimes(1))
    expect(addCycle).toHaveBeenCalledWith(
      expect.objectContaining({
        bookId: created.id,
        date: '2027-08-09',
        unitFrom: 1,
        unitTo: 1,
        round: 1,
      }),
    )
    await waitFor(() =>
      expect(within(card).getByTestId('goal-card-past-exam-today-done')).toHaveTextContent('1'),
    )
    await waitFor(() =>
      expect(within(card).queryByTestId('goal-card-past-exam-record')).toBeNull(),
    )
  })

  it('2028-02-01 は最終確認の小論文カードで記録ボタンが出ない', async () => {
    renderGoals({ today: '2028-02-01' })
    const card = await screen.findByTestId('goal-card-past-exam')
    expect(within(card).getByTestId('goal-card-past-exam-title')).toHaveTextContent('小論文')
    expect(card).toHaveTextContent('新しい参考書には手を出さない')
    expect(within(card).queryByTestId('goal-card-past-exam-record')).toBeNull()
    expect(within(card).getByTestId('goal-card-past-exam-target')).toHaveTextContent('0')
  })

  it('開始前は日付と開始日通知のみでカードが出ない', async () => {
    renderGoals({ today: '2026-12-29' })
    expect(await screen.findByTestId('today-goals-date')).toHaveTextContent('2026年12月29日')
    expect(screen.getByTestId('today-goals-notice')).toHaveTextContent('2026年12月30日から開始')
    expect(screen.getByTestId('today-goals-title')).toHaveTextContent('今日の学習目標')
    expect(screen.queryByTestId('goal-card-main')).toBeNull()
    expect(screen.queryByTestId('goal-slot-main')).toBeNull()
  })

  it('年間計画リンクを押すと onOpenAnnualPlan が呼ばれる', async () => {
    const onOpenAnnualPlan = vi.fn()
    renderGoals({ onOpenAnnualPlan })
    const link = await screen.findByTestId('today-goals-open-annual-plan')
    expect(link).toHaveTextContent('年間計画を見る')
    fireEvent.click(link)
    expect(onOpenAnnualPlan).toHaveBeenCalledTimes(1)
  })

  it('既存のページモード本でも単位クイック記録は作成せず cycleRecords を追加する', async () => {
    const sokudoku = catalogOf('sokudoku-eijukugo')
    const book = makeBook({
      id: 'sok-1',
      catalogId: 'sokudoku-eijukugo',
      title: sokudoku.title,
      totalPages: sokudoku.totalPages,
    })
    const createBook = vi.fn(async () => {})
    const addCycle = vi.fn(async () => {})
    renderGoals({ books: [book], createBook, addCycle })
    const parallel = await screen.findByTestId('goal-card-parallel')
    fireEvent.click(within(parallel).getByTestId('goal-card-units-record'))
    await waitFor(() => expect(addCycle).toHaveBeenCalledTimes(1))
    expect(createBook).not.toHaveBeenCalled()
    expect(addCycle).toHaveBeenCalledWith(
      expect.objectContaining({ bookId: 'sok-1', date: '2027-01-04', unitFrom: 1, unitTo: 2 }),
    )
  })

  it('ページ数が0のときは作成も記録もしない', async () => {
    const createBook = vi.fn(async () => {})
    const addProgress = vi.fn(async () => {})
    render(<Harness today="2026-12-31" createBookSpy={createBook} addProgressSpy={addProgress} />)
    const main = await screen.findByTestId('goal-card-main')
    const input = within(main).getByTestId('goal-card-pages-input')
    fireEvent.change(input, { target: { value: '0' } })
    fireEvent.click(within(main).getByTestId('goal-card-pages-record'))
    // 少し待っても呼ばれないことを確認する
    await new Promise((r) => setTimeout(r, 50))
    expect(createBook).not.toHaveBeenCalled()
    expect(addProgress).not.toHaveBeenCalled()
  })

  it('ページのクイック記録を同日に2回行うと上書きせず累計になる', async () => {
    const addProgress = vi.fn(async () => {})
    render(<Harness today="2026-12-31" addProgressSpy={addProgress} />)
    const main = await screen.findByTestId('goal-card-main')
    // 1回目: 20ページを増分として記録（doneToday=0 + 20）
    fireEvent.change(within(main).getByTestId('goal-card-pages-input'), {
      target: { value: '20' },
    })
    fireEvent.click(within(main).getByTestId('goal-card-pages-record'))
    await waitFor(() => expect(addProgress).toHaveBeenCalledTimes(1))
    expect((addProgress.mock.calls as unknown as unknown[][])[0].slice(0, 3)).toEqual([
      expect.any(String),
      '2026-12-31',
      20,
    ])
    await waitFor(() =>
      expect(within(main).getByTestId('goal-card-main-today-done')).toHaveTextContent('20'),
    )
    await waitFor(() =>
      expect(within(main).getByTestId('goal-card-pages-record')).not.toBeDisabled(),
    )
    // 2回目: 15ページ追加 → 今日の累計は35（15で上書きしない）
    fireEvent.change(within(main).getByTestId('goal-card-pages-input'), {
      target: { value: '15' },
    })
    fireEvent.click(within(main).getByTestId('goal-card-pages-record'))
    await waitFor(() => expect(addProgress).toHaveBeenCalledTimes(2))
    expect((addProgress.mock.calls as unknown as unknown[][])[1].slice(0, 3)).toEqual([
      expect.any(String),
      '2026-12-31',
      35,
    ])
    await waitFor(() =>
      expect(within(main).getByTestId('goal-card-main-today-done')).toHaveTextContent('35'),
    )
  })

  it('既存の今日の記録がある状態でクイック記録すると上書きせず加算される', async () => {
    const polaris = catalogOf('eibunpo-polaris-2')
    const book = makeBook({
      id: 'b-polaris',
      catalogId: 'eibunpo-polaris-2',
      title: polaris.title,
      totalPages: polaris.totalPages,
      deadline: '2027-01-02',
    })
    const records: ProgressRecordData[] = [
      { id: 'r1', bookId: 'b-polaris', date: '2026-12-31', pages: 50 },
    ]
    const addProgress = vi.fn(async () => {})
    render(
      <Harness
        today="2026-12-31"
        initialBooks={[book]}
        initialRecords={records}
        addProgressSpy={addProgress}
      />,
    )
    const main = await screen.findByTestId('goal-card-main')
    expect(within(main).getByTestId('goal-card-main-today-done')).toHaveTextContent('50')
    // 10ページ追加 → 今日の累計は60（10で上書きしない）
    fireEvent.change(within(main).getByTestId('goal-card-pages-input'), {
      target: { value: '10' },
    })
    fireEvent.click(within(main).getByTestId('goal-card-pages-record'))
    await waitFor(() => expect(addProgress).toHaveBeenCalledTimes(1))
    expect((addProgress.mock.calls as unknown as unknown[][])[0].slice(0, 3)).toEqual([
      'b-polaris',
      '2026-12-31',
      60,
    ])
    await waitFor(() =>
      expect(within(main).getByTestId('goal-card-main-today-done')).toHaveTextContent('60'),
    )
  })
})
