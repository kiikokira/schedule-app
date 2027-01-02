import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import { db } from './db/database'
import { todayStr } from './lib/progress'
import App from './App'

it('renders app title', async () => {
  render(<App />)
  expect(await screen.findByText('スケジュール管理')).toBeInTheDocument()
})

it('does not show a mypage button in the footer nav', async () => {
  render(<App />)
  await screen.findByText('スケジュール管理')
  expect(screen.queryByTestId('nav-mypage')).toBeNull()
})

it('navigates to the today plan screen from home', async () => {
  render(<App />)
  // 空き時間が無いので empty 表示でも遷移自体を確認
  fireEvent.click(await screen.findByTestId('nav-today'))
  expect(await screen.findByTestId('today-plan-screen')).toBeInTheDocument()
})

it('prunes past overrides before rendering the availability screens', async () => {
  await db.availability.add({
    id: 'today-a',
    weekday: null,
    date: todayStr(),
    start: '21:00',
    end: '23:00',
  })
  await db.availability.add({
    id: 'past-b',
    weekday: null,
    date: '2020-01-01',
    start: '21:00',
    end: '23:00',
  })
  render(<App />)
  await waitFor(async () => {
    const ids = (await db.availability.toArray()).map((s) => s.id).sort()
    expect(ids).toEqual(['today-a'])
  })
})

it('navigates to the adjustment AI screen from home', async () => {
  render(<App />)
  fireEvent.click(await screen.findByTestId('nav-ai'))
  expect(await screen.findByTestId('chat-screen')).toBeInTheDocument()
})

it('navigates between the AI chat and history screens', async () => {
  render(<App />)
  fireEvent.click(await screen.findByTestId('nav-ai'))
  await screen.findByTestId('chat-screen')
  fireEvent.click(await screen.findByTestId('history-toggle'))
  expect(await screen.findByTestId('history-screen')).toBeInTheDocument()
  fireEvent.click(screen.getByTestId('history-back'))
  expect(await screen.findByTestId('chat-screen')).toBeInTheDocument()
})

it('does not show school schedule in the today plan screen', async () => {
  render(<App />)
  fireEvent.click(await screen.findByTestId('nav-today'))
  await screen.findByTestId('today-plan-screen')
  expect(screen.queryByTestId('school-events-section')).not.toBeInTheDocument()
  expect(screen.queryByTestId('school-events-toggle')).not.toBeInTheDocument()
})

it('does not show japan nav on home', async () => {
  render(<App />)
  await screen.findByText('スケジュール管理')
  expect(screen.queryByTestId('nav-japan')).toBeNull()
})

it('navigates to the japan match screen from plan via japan toggle', async () => {
  render(<App />)
  fireEvent.click(await screen.findByTestId('nav-plan'))
  fireEvent.click(await screen.findByTestId('japan-toggle'))
  expect(await screen.findByTestId('japan-page')).toBeInTheDocument()
})

  it('navigates to the school page from home top and back to home', async () => {
    render(<App />)
    fireEvent.click(await screen.findByTestId('home-school-open'))
    expect(await screen.findByTestId('school-page')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('school-back'))
    expect(await screen.findByTestId('ranking-card')).toBeInTheDocument()
  })

it('navigates to the ranking screen from home via ranking open', async () => {
  render(<App />)
  fireEvent.click(await screen.findByTestId('ranking-open'))
  expect(await screen.findByTestId('ranking-page')).toBeInTheDocument()
})

it('shows no update dot', async () => {
  localStorage.setItem('schedule-app-last-seen-build', 'old-build')
  render(<App />)
  await screen.findByText('スケジュール管理')
  expect(screen.queryByTestId('update-dot')).not.toBeInTheDocument()
})

it('navigates mypage -> breakdown -> back', async () => {
  render(<App />)
  fireEvent.click(await screen.findByTestId('mypage-open'))
  fireEvent.click(await screen.findByTestId('mypage-breakdown-open'))
  expect(await screen.findByTestId('breakdown-page')).toBeInTheDocument()
  fireEvent.click(screen.getByTestId('breakdown-back'))
  expect(await screen.findByTestId('mypage-page')).toBeInTheDocument()
})

it('breakdown rows are display-only (no book detail navigation)', async () => {
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
  const today = todayStr()
  const now = new Date().toISOString()
  await db.books.add({ id: 'b1', title: 'LEAP', totalPages: 100, startDate: today, deadline: today, createdAt: now, updatedAt: now })
  await db.records.add({ id: 'r1', bookId: 'b1', date: today, pages: 5 })
  render(<App />)
  fireEvent.click(await screen.findByTestId('mypage-open'))
  fireEvent.click(await screen.findByTestId('mypage-breakdown-open'))
  const row = await screen.findByTestId('breakdown-row-b1')
  expect(row.tagName).toBe('DIV')
  expect(screen.queryByTestId('book-title')).toBeNull()
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
})

it('renders home immediately without any opening animation', async () => {
  localStorage.clear()
  render(<App />)
  expect(await screen.findByText('スケジュール管理')).toBeInTheDocument()
  expect(screen.queryByTestId('keio-opening')).toBeNull()
  expect(localStorage.getItem('keio-opening-last-shown')).toBeNull()
  const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {})
  render(<App />)
  expect(await screen.findByText('スケジュール管理')).toBeInTheDocument()
  expect(screen.queryByTestId('keio-opening')).toBeNull()
  getItem.mockRestore()
  setItem.mockRestore()
})

it('navigates home -> annual plan -> back', async () => {
  render(<App />)
  fireEvent.click(await screen.findByTestId('today-goals-open-annual-plan'))
  expect(await screen.findByTestId('annual-plan-screen')).toBeInTheDocument()
  fireEvent.click(screen.getByTestId('annual-plan-back'))
  expect(await screen.findByTestId('today-goals-section')).toBeInTheDocument()
})

it('navigates today -> penalty -> today', async () => {
  render(<App />)
  fireEvent.click(await screen.findByTestId('nav-today'))
  await screen.findByTestId('today-plan-screen')
  fireEvent.click(screen.getByTestId('penalty-open'))
  expect(await screen.findByTestId('penalty-page')).toBeInTheDocument()
  fireEvent.click(screen.getByTestId('penalty-back'))
  expect(await screen.findByTestId('today-plan-screen')).toBeInTheDocument()
})

it('syncs annual plan dates into the stored book and schedule before rendering home', async () => {
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
  localStorage.clear()
  const now = '2026-12-01T00:00:00.000Z'
  await db.books.add({
    id: 'book-polaris-2',
    title: '英文法ポラリス2（応用レベル）',
    subject: '文法',
    totalPages: 320,
    catalogId: 'eibunpo-polaris-2',
    startDate: '2026-01-01',
    deadline: '2026-02-01',
    createdAt: now,
    updatedAt: now,
  })
  localStorage.setItem(
    'schedule-app-schedule',
    JSON.stringify([
      { catalogId: 'eibunpo-polaris-2', startDate: '2026-01-01', deadline: '2026-02-01' },
    ]),
  )

  render(<App />)

  await waitFor(() => {
    expect(screen.getByText(/期限 2027-01-02（/)).toBeInTheDocument()
  })
  expect(screen.queryByText(/期限 2026-02-01（/)).toBeNull()
  const book = await db.books.get('book-polaris-2')
  expect(book?.startDate).toBe('2026-12-30')
  expect(book?.deadline).toBe('2027-01-02')
})

it('syncs remaining schedule dates after the annual plan sync before rendering home', async () => {
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
  localStorage.clear()
  const now = '2026-12-01T00:00:00.000Z'
  await db.books.bulkAdd([
    {
      id: 'book-leap',
      title: '改訂版 必携 英単語 LEAP',
      subject: '英単語',
      totalPages: 576,
      catalogId: 'leap',
      startDate: '2026-01-01',
      deadline: '2026-02-01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'book-polaris-2',
      title: '英文法ポラリス2（応用レベル）',
      subject: '文法',
      totalPages: 320,
      catalogId: 'eibunpo-polaris-2',
      startDate: '2026-01-01',
      deadline: '2026-02-01',
      createdAt: now,
      updatedAt: now,
    },
  ])
  localStorage.setItem(
    'schedule-app-schedule',
    JSON.stringify([
      { catalogId: 'leap', startDate: '2026-01-01', deadline: '2026-02-01' },
      { catalogId: 'eibunpo-polaris-2', startDate: '2026-01-01', deadline: '2026-02-01' },
    ]),
  )

  render(<App />)

  // v2 が SCHEDULE の日付（2026-10-06〜2026-10-25）を入れた後に v3 が改訂表の日付で上書きする
  await waitFor(() => {
    expect(screen.getAllByText(/期限 2028-02-05（/).length).toBeGreaterThan(0)
  })
  expect(screen.queryByText(/期限 2026-02-01（/)).toBeNull()
  const leap = await db.books.get('book-leap')
  expect(leap?.startDate).toBe('2027-01-02')
  expect(leap?.deadline).toBe('2028-02-05')
  // 年間計画の本は SCHEDULE の値に巻き戻らない（改訂後の年間計画の日付のまま）
  const polaris = await db.books.get('book-polaris-2')
  expect(polaris?.startDate).toBe('2026-12-30')
  expect(polaris?.deadline).toBe('2027-01-02')
  const schedule = JSON.parse(localStorage.getItem('schedule-app-schedule') ?? '[]') as {
    catalogId?: string
    startDate: string
    deadline: string
  }[]
  expect(schedule.find((e) => e.catalogId === 'leap')).toMatchObject({
    startDate: '2027-01-02',
    deadline: '2028-02-05',
  })
  expect(schedule.find((e) => e.catalogId === 'eibunpo-polaris-2')).toMatchObject({
    startDate: '2026-12-30',
    deadline: '2027-01-02',
  })
})

it('syncs the revised annual plan dates (v3) into books, schedule, and home display after v1 and v2', async () => {
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
  localStorage.clear()
  const now = '2026-12-01T00:00:00.000Z'
  await db.books.bulkAdd([
    {
      id: 'book-leap',
      title: '改訂版 必携 英単語 LEAP',
      subject: '英単語',
      totalPages: 576,
      catalogId: 'leap',
      startDate: '2026-01-01',
      deadline: '2026-02-01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'book-kaishaku-70',
      title: '入門 英文解釈の技術70',
      subject: '構文・解釈',
      totalPages: 197,
      catalogId: 'nyumon-kaishaku-70',
      startDate: '2026-01-01',
      deadline: '2026-02-01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'book-rules-1',
      title: '関正生のThe Rules英語長文問題集1 入試基礎',
      subject: '長文',
      totalPages: 208,
      catalogId: 'the-rules-1',
      startDate: '2026-01-01',
      deadline: '2026-02-01',
      createdAt: now,
      updatedAt: now,
    },
  ])
  localStorage.setItem(
    'schedule-app-schedule',
    JSON.stringify([
      { catalogId: 'leap', startDate: '2026-01-01', deadline: '2026-02-01' },
      { catalogId: 'nyumon-kaishaku-70', startDate: '2026-01-01', deadline: '2026-02-01' },
      { catalogId: 'the-rules-1', startDate: '2026-01-01', deadline: '2026-02-01' },
    ]),
  )

  render(<App />)

  // 表示: 改訂表の期限になっている
  await waitFor(() => {
    expect(screen.getAllByText(/期限 2028-02-05（/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/期限 2027-01-20（/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/期限 2027-02-06（/).length).toBeGreaterThan(0)
  })
  expect(screen.queryByText(/期限 2026-02-01（/)).toBeNull()

  // DB の本: 改訂表の日付になっている
  const leap = await db.books.get('book-leap')
  expect(leap?.startDate).toBe('2027-01-02')
  expect(leap?.deadline).toBe('2028-02-05')
  const kaishaku70 = await db.books.get('book-kaishaku-70')
  expect(kaishaku70?.startDate).toBe('2027-01-03')
  expect(kaishaku70?.deadline).toBe('2027-01-20')
  const rules1 = await db.books.get('book-rules-1')
  expect(rules1?.startDate).toBe('2027-01-21')
  expect(rules1?.deadline).toBe('2027-02-06')

  // 保存スケジュール: 改訂表の日付になっている
  const schedule = JSON.parse(localStorage.getItem('schedule-app-schedule') ?? '[]') as {
    catalogId?: string
    startDate: string
    deadline: string
  }[]
  expect(schedule.find((e) => e.catalogId === 'leap')).toMatchObject({
    startDate: '2027-01-02',
    deadline: '2028-02-05',
  })
  expect(schedule.find((e) => e.catalogId === 'nyumon-kaishaku-70')).toMatchObject({
    startDate: '2027-01-03',
    deadline: '2027-01-20',
  })
  expect(schedule.find((e) => e.catalogId === 'the-rules-1')).toMatchObject({
    startDate: '2027-01-21',
    deadline: '2027-02-06',
  })
})

it('takes the automatic snapshot only after the annual plan sync', async () => {
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
  await db.snapshots.clear()
  localStorage.clear()
  const now = '2026-12-01T00:00:00.000Z'
  await db.books.add({
    id: 'book-polaris-2',
    title: '英文法ポラリス2（応用レベル）',
    subject: '文法',
    totalPages: 320,
    catalogId: 'eibunpo-polaris-2',
    startDate: '2026-01-01',
    deadline: '2026-02-01',
    createdAt: now,
    updatedAt: now,
  })

  render(<App />)

  await waitFor(async () => {
    const snap = await db.snapshots.get('auto-latest')
    expect(snap?.books.find((b) => b.id === 'book-polaris-2')?.deadline).toBe('2027-01-02')
  })
})
