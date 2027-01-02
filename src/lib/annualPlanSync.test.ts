import { describe, it, expect, beforeEach, vi } from 'vitest'
import { db } from '../db/database'
import type { BookData } from './progress'
import type { ScheduleEntry } from '../data/schedule'
import {
  ANNUAL_PLAN_SYNC_KEY,
  ANNUAL_PLAN_SYNC_V3_KEY,
  REMAINING_SCHEDULE_SYNC_KEY,
  syncAnnualPlanRevisionOnce,
  syncAnnualPlanScheduleOnce,
  syncRemainingScheduleOnce,
} from './annualPlanSync'

const SCHEDULE_STORAGE_KEY = 'schedule-app-schedule'
const NOW = '2027-01-01T00:00:00.000Z'

const makeBook = (overrides: Partial<BookData> = {}): BookData => ({
  id: 'book-polaris-2',
  title: '英文法ポラリス2（応用レベル）',
  subject: '文法',
  totalPages: 320,
  catalogId: 'eibunpo-polaris-2',
  startDate: '2026-01-01',
  deadline: '2026-02-01',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  minutesPerPage: 2,
  priority: 1,
  ...overrides,
})

const storedSchedule = (): ScheduleEntry[] =>
  JSON.parse(localStorage.getItem(SCHEDULE_STORAGE_KEY) ?? 'null') as ScheduleEntry[]

describe('syncAnnualPlanScheduleOnce', () => {
  beforeEach(async () => {
    await db.books.clear()
    localStorage.clear()
  })

  it('overwrites catalogId-matched books with annual plan dates and leaves other books unchanged', async () => {
    const polaris = makeBook()
    const rules1 = makeBook({
      id: 'book-rules-1',
      title: '関正生のThe Rules英語長文問題集1 入試基礎',
      catalogId: 'the-rules-1',
      startDate: '2026-03-01',
      deadline: '2026-04-01',
    })
    const leap = makeBook({
      id: 'book-leap',
      title: 'LEAP英文',
      catalogId: 'leap',
    })
    await db.books.bulkAdd([polaris, rules1, leap])

    const changed = await syncAnnualPlanScheduleOnce(NOW)

    expect(changed).toBe(true)
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_KEY)).toBe('1')
    expect(await db.books.get('book-polaris-2')).toEqual({
      ...polaris,
      startDate: '2026-12-30',
      deadline: '2027-01-02',
      updatedAt: NOW,
    })
    expect(await db.books.get('book-rules-1')).toEqual({
      ...rules1,
      startDate: '2027-01-21',
      deadline: '2027-02-06',
      updatedAt: NOW,
    })
    expect(await db.books.get('book-leap')).toEqual(leap)
    // 保存スケジュールが無い場合はデフォルト SCHEDULE を固定しない
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBeNull()
  })

  it('matches a book without catalogId by exact annual plan title', async () => {
    const titled = makeBook({ catalogId: undefined })
    const other = makeBook({
      id: 'book-other',
      title: '違うタイトルの本',
      catalogId: undefined,
    })
    await db.books.bulkAdd([titled, other])

    const changed = await syncAnnualPlanScheduleOnce(NOW)

    expect(changed).toBe(true)
    const updated = await db.books.get('book-polaris-2')
    expect(updated?.startDate).toBe('2026-12-30')
    expect(updated?.deadline).toBe('2027-01-02')
    expect(updated?.updatedAt).toBe(NOW)
    expect(await db.books.get('book-other')).toEqual(other)
  })

  it('overwrites catalogId schedule entries, preserving note/completed and other entries', async () => {
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        {
          catalogId: 'eibunpo-polaris-2',
          startDate: '2026-01-01',
          deadline: '2026-02-01',
          note: 'メモ',
          completed: true,
        },
        { catalogId: 'the-rules-1', startDate: '2026-03-01', deadline: '2026-04-01' },
        { catalogId: 'leap', startDate: '2026-05-01', deadline: '2026-06-01', note: 'そのまま' },
      ]),
    )

    const changed = await syncAnnualPlanScheduleOnce(NOW)

    expect(changed).toBe(true)
    expect(storedSchedule()).toEqual([
      {
        catalogId: 'eibunpo-polaris-2',
        startDate: '2026-12-30',
        deadline: '2027-01-02',
        note: 'メモ',
        completed: true,
      },
      { catalogId: 'the-rules-1', startDate: '2027-01-21', deadline: '2027-02-06' },
      { catalogId: 'leap', startDate: '2026-05-01', deadline: '2026-06-01', note: 'そのまま' },
    ])
  })

  it('resolves bookId entries through their annual plan book and leaves custom book entries unchanged', async () => {
    await db.books.bulkAdd([
      makeBook(),
      makeBook({
        id: 'book-title-only',
        title: '関正生のThe Rules英語長文問題集1 入試基礎',
        catalogId: undefined,
      }),
      makeBook({ id: 'book-custom', title: 'カスタム本', catalogId: undefined }),
    ])
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        { bookId: 'book-polaris-2', startDate: '2026-01-01', deadline: '2026-02-01', note: 'A' },
        { bookId: 'book-title-only', startDate: '2026-03-01', deadline: '2026-04-01' },
        { bookId: 'book-custom', startDate: '2026-05-01', deadline: '2026-06-01', completed: false },
      ]),
    )

    const changed = await syncAnnualPlanScheduleOnce(NOW)

    expect(changed).toBe(true)
    expect(storedSchedule()).toEqual([
      { bookId: 'book-polaris-2', startDate: '2026-12-30', deadline: '2027-01-02', note: 'A' },
      { bookId: 'book-title-only', startDate: '2027-01-21', deadline: '2027-02-06' },
      { bookId: 'book-custom', startDate: '2026-05-01', deadline: '2026-06-01', completed: false },
    ])
  })

  it('does not overwrite dates changed after the flag is set', async () => {
    await db.books.add(makeBook())
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([{ catalogId: 'eibunpo-polaris-2', startDate: '2026-01-01', deadline: '2026-02-01' }]),
    )
    expect(await syncAnnualPlanScheduleOnce(NOW)).toBe(true)

    await db.books.update('book-polaris-2', { startDate: '2027-02-01', deadline: '2027-03-01' })
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([{ catalogId: 'eibunpo-polaris-2', startDate: '2027-02-01', deadline: '2027-03-01' }]),
    )

    const changed = await syncAnnualPlanScheduleOnce('2027-01-02T00:00:00.000Z')
    expect(changed).toBe(false)
    expect((await db.books.get('book-polaris-2'))?.deadline).toBe('2027-03-01')
    expect(storedSchedule()[0].deadline).toBe('2027-03-01')
  })

  it('sets the flag and returns false when there is nothing to sync', async () => {
    const changed = await syncAnnualPlanScheduleOnce(NOW)

    expect(changed).toBe(false)
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_KEY)).toBe('1')
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBeNull()

    await db.books.add(makeBook())
    expect(await syncAnnualPlanScheduleOnce('2027-01-02T00:00:00.000Z')).toBe(false)
    expect((await db.books.get('book-polaris-2'))?.deadline).toBe('2026-02-01')
  })

  it('still syncs books when the stored schedule is broken', async () => {
    await db.books.add(makeBook())
    localStorage.setItem(SCHEDULE_STORAGE_KEY, '{broken')

    const changed = await syncAnnualPlanScheduleOnce(NOW)

    expect(changed).toBe(true)
    expect((await db.books.get('book-polaris-2'))?.deadline).toBe('2027-01-02')
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_KEY)).toBe('1')
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBe('{broken')
  })

  it('does not sync or set the flag when localStorage.getItem throws', async () => {
    await db.books.add(makeBook())
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    try {
      const changed = await syncAnnualPlanScheduleOnce(NOW)
      expect(changed).toBe(false)
    } finally {
      spy.mockRestore()
    }

    expect((await db.books.get('book-polaris-2'))?.deadline).toBe('2026-02-01')
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_KEY)).toBeNull()
  })
})

describe('syncRemainingScheduleOnce', () => {
  beforeEach(async () => {
    await db.books.clear()
    localStorage.clear()
  })

  it('overwrites LEAP (the only remaining book) with SCHEDULE dates and leaves annual plan books unchanged', async () => {
    const leap = makeBook({
      id: 'book-leap',
      title: '改訂版 必携 英単語 LEAP',
      catalogId: 'leap',
    })
    const nyumon = makeBook({
      id: 'book-nyumon',
      title: '入門 英文解釈の技術70',
      catalogId: 'nyumon-kaishaku-70',
    })
    const finalEnsyu = makeBook({
      id: 'book-final-enshu',
      title: '大学入試問題集 関正生の英文法ファイナル演習ポラリス［2 応用レベル］',
      catalogId: 'final-enshu-polaris-2',
    })
    const polaris = makeBook()
    await db.books.bulkAdd([leap, nyumon, finalEnsyu, polaris])

    const changed = await syncRemainingScheduleOnce(NOW)

    expect(changed).toBe(true)
    expect(localStorage.getItem(REMAINING_SCHEDULE_SYNC_KEY)).toBe('1')
    expect(await db.books.get('book-leap')).toEqual({
      ...leap,
      startDate: '2026-10-06',
      deadline: '2026-10-25',
      updatedAt: NOW,
    })
    // 解釈70・ファイナル演習は改訂で年間計画に含まれるため、v2では変更しない
    expect(await db.books.get('book-nyumon')).toEqual(nyumon)
    expect(await db.books.get('book-final-enshu')).toEqual(finalEnsyu)
    expect(await db.books.get('book-polaris-2')).toEqual(polaris)
    // 保存スケジュールが無い場合はデフォルト SCHEDULE を固定しない
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBeNull()
  })

  it('matches a book without catalogId by exact catalog title and leaves custom books unchanged', async () => {
    const titled = makeBook({
      id: 'book-leap-title-only',
      title: '改訂版 必携 英単語 LEAP',
      catalogId: undefined,
    })
    const custom = makeBook({
      id: 'book-custom',
      title: 'カスタム本',
      catalogId: undefined,
    })
    const wrongTitle = makeBook({
      id: 'book-wrong-title',
      title: 'LEAP英文',
      catalogId: undefined,
    })
    await db.books.bulkAdd([titled, custom, wrongTitle])

    const changed = await syncRemainingScheduleOnce(NOW)

    expect(changed).toBe(true)
    const updated = await db.books.get('book-leap-title-only')
    expect(updated?.startDate).toBe('2026-10-06')
    expect(updated?.deadline).toBe('2026-10-25')
    expect(updated?.updatedAt).toBe(NOW)
    expect(updated?.catalogId).toBeUndefined()
    expect(await db.books.get('book-custom')).toEqual(custom)
    expect(await db.books.get('book-wrong-title')).toEqual(wrongTitle)
  })

  it('overwrites catalogId schedule entries for the remaining books, preserving note/completed and annual plan entries', async () => {
    const polaris = makeBook()
    const leapTitleOnly = makeBook({
      id: 'book-leap-title-only',
      title: '改訂版 必携 英単語 LEAP',
      catalogId: undefined,
    })
    await db.books.bulkAdd([polaris, leapTitleOnly])
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        {
          catalogId: 'leap',
          startDate: '2026-01-01',
          deadline: '2026-02-01',
          note: 'メモ',
          completed: true,
        },
        { catalogId: 'nyumon-kaishaku-70', startDate: '2026-03-01', deadline: '2026-04-01' },
        {
          catalogId: 'final-enshu-polaris-2',
          startDate: '2026-05-01',
          deadline: '2026-06-01',
          completed: false,
        },
        { catalogId: 'eibunpo-polaris-2', startDate: '2026-12-30', deadline: '2027-01-02', note: 'そのまま' },
        { bookId: 'book-leap-title-only', startDate: '2026-07-01', deadline: '2026-08-01', note: 'B' },
        { bookId: 'book-polaris-2', startDate: '2026-09-01', deadline: '2026-10-01' },
      ]),
    )

    const changed = await syncRemainingScheduleOnce(NOW)

    expect(changed).toBe(true)
    expect(storedSchedule()).toEqual([
      {
        catalogId: 'leap',
        startDate: '2026-10-06',
        deadline: '2026-10-25',
        note: 'メモ',
        completed: true,
      },
      // 解釈70・ファイナル演習は年間計画に含まれるためv2では変更しない（入力値のまま）
      { catalogId: 'nyumon-kaishaku-70', startDate: '2026-03-01', deadline: '2026-04-01' },
      {
        catalogId: 'final-enshu-polaris-2',
        startDate: '2026-05-01',
        deadline: '2026-06-01',
        completed: false,
      },
      { catalogId: 'eibunpo-polaris-2', startDate: '2026-12-30', deadline: '2027-01-02', note: 'そのまま' },
      { bookId: 'book-leap-title-only', startDate: '2026-10-06', deadline: '2026-10-25', note: 'B' },
      { bookId: 'book-polaris-2', startDate: '2026-09-01', deadline: '2026-10-01' },
    ])
    // 年間計画の本そのものも v2 では変更しない
    expect(await db.books.get('book-polaris-2')).toEqual(polaris)
  })

  it('does not overwrite dates changed after the v2 flag is set', async () => {
    await db.books.add(
      makeBook({ id: 'book-leap', title: '改訂版 必携 英単語 LEAP', catalogId: 'leap' }),
    )
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([{ catalogId: 'leap', startDate: '2026-01-01', deadline: '2026-02-01' }]),
    )
    expect(await syncRemainingScheduleOnce(NOW)).toBe(true)

    await db.books.update('book-leap', { startDate: '2027-02-01', deadline: '2027-03-01' })
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([{ catalogId: 'leap', startDate: '2027-02-01', deadline: '2027-03-01' }]),
    )

    const changed = await syncRemainingScheduleOnce('2027-01-02T00:00:00.000Z')
    expect(changed).toBe(false)
    expect((await db.books.get('book-leap'))?.deadline).toBe('2027-03-01')
    expect(storedSchedule()[0].deadline).toBe('2027-03-01')
  })

  it('sets the v2 flag and returns false when there is nothing to sync', async () => {
    const changed = await syncRemainingScheduleOnce(NOW)

    expect(changed).toBe(false)
    expect(localStorage.getItem(REMAINING_SCHEDULE_SYNC_KEY)).toBe('1')
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBeNull()
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_KEY)).toBeNull()

    await db.books.add(
      makeBook({ id: 'book-leap', title: '改訂版 必携 英単語 LEAP', catalogId: 'leap' }),
    )
    expect(await syncRemainingScheduleOnce('2027-01-02T00:00:00.000Z')).toBe(false)
    expect((await db.books.get('book-leap'))?.deadline).toBe('2026-02-01')
  })

  it('still syncs books when the stored schedule is broken and does not create the schedule key', async () => {
    await db.books.add(
      makeBook({ id: 'book-leap', title: '改訂版 必携 英単語 LEAP', catalogId: 'leap' }),
    )
    localStorage.setItem(SCHEDULE_STORAGE_KEY, '{broken')

    const changed = await syncRemainingScheduleOnce(NOW)

    expect(changed).toBe(true)
    expect((await db.books.get('book-leap'))?.deadline).toBe('2026-10-25')
    expect(localStorage.getItem(REMAINING_SCHEDULE_SYNC_KEY)).toBe('1')
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBe('{broken')
  })

  it('does not sync or set the v2 flag when localStorage.getItem throws', async () => {
    await db.books.add(
      makeBook({ id: 'book-leap', title: '改訂版 必携 英単語 LEAP', catalogId: 'leap' }),
    )
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    try {
      const changed = await syncRemainingScheduleOnce(NOW)
      expect(changed).toBe(false)
    } finally {
      spy.mockRestore()
    }

    expect((await db.books.get('book-leap'))?.deadline).toBe('2026-02-01')
    expect(localStorage.getItem(REMAINING_SCHEDULE_SYNC_KEY)).toBeNull()
  })

  it('does not overwrite a both-keys entry whose bookId is an annual plan book, even if its catalogId is a remaining book', async () => {
    await db.books.add(makeBook())
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        {
          bookId: 'book-polaris-2',
          catalogId: 'leap',
          startDate: '2026-01-01',
          deadline: '2026-02-01',
          note: '年間計画の本のエントリ',
        },
      ]),
    )

    const changed = await syncRemainingScheduleOnce(NOW)

    expect(changed).toBe(false)
    expect(storedSchedule()).toEqual([
      {
        bookId: 'book-polaris-2',
        catalogId: 'leap',
        startDate: '2026-01-01',
        deadline: '2026-02-01',
        note: '年間計画の本のエントリ',
      },
    ])
  })

  it('overwrites a both-keys entry by bookId with leap SCHEDULE dates, even if its catalogId is an annual plan book', async () => {
    await db.books.add(
      makeBook({ id: 'book-leap', title: '改訂版 必携 英単語 LEAP', catalogId: 'leap' }),
    )
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        {
          bookId: 'book-leap',
          catalogId: 'eibunpo-polaris-2',
          startDate: '2026-01-01',
          deadline: '2026-02-01',
          note: 'LEAPのエントリ',
          completed: true,
        },
      ]),
    )

    const changed = await syncRemainingScheduleOnce(NOW)

    expect(changed).toBe(true)
    expect(storedSchedule()).toEqual([
      {
        bookId: 'book-leap',
        catalogId: 'eibunpo-polaris-2',
        startDate: '2026-10-06',
        deadline: '2026-10-25',
        note: 'LEAPのエントリ',
        completed: true,
      },
    ])
  })

  it('v1 does not overwrite a both-keys entry whose bookId is a remaining book, even if its catalogId is an annual plan book', async () => {
    await db.books.add(
      makeBook({ id: 'book-leap', title: '改訂版 必携 英単語 LEAP', catalogId: 'leap' }),
    )
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        {
          bookId: 'book-leap',
          catalogId: 'eibunpo-polaris-2',
          startDate: '2026-01-01',
          deadline: '2026-02-01',
          note: 'LEAPのエントリ',
        },
      ]),
    )

    const changed = await syncAnnualPlanScheduleOnce(NOW)

    expect(changed).toBe(false)
    expect(storedSchedule()).toEqual([
      {
        bookId: 'book-leap',
        catalogId: 'eibunpo-polaris-2',
        startDate: '2026-01-01',
        deadline: '2026-02-01',
        note: 'LEAPのエントリ',
      },
    ])
  })
})

describe('syncAnnualPlanRevisionOnce (v3)', () => {
  beforeEach(async () => {
    await db.books.clear()
    localStorage.clear()
  })

  it('overwrites books with the revised annual plan dates (解釈70 / ファイナル演習 / The Rules 1 / 速読英熟語)', async () => {
    const nyumon = makeBook({
      id: 'book-nyumon',
      title: '入門 英文解釈の技術70',
      catalogId: 'nyumon-kaishaku-70',
      startDate: '2026-01-01',
      deadline: '2026-02-01',
    })
    const finalEnsyu = makeBook({
      id: 'book-final-enshu',
      title: '大学入試問題集 関正生の英文法ファイナル演習ポラリス［2 応用レベル］',
      catalogId: 'final-enshu-polaris-2',
      startDate: '2026-01-01',
      deadline: '2026-02-01',
    })
    const rules1 = makeBook({
      id: 'book-rules-1',
      title: '関正生のThe Rules英語長文問題集1 入試基礎',
      catalogId: 'the-rules-1',
      startDate: '2026-01-21',
      deadline: '2026-03-01',
    })
    const sokudoku = makeBook({
      id: 'book-sokudoku',
      title: '速読英熟語［改訂版］',
      catalogId: 'sokudoku-eijukugo',
      startDate: '2026-01-04',
      deadline: '2026-03-18',
    })
    const custom = makeBook({ id: 'book-custom', title: 'カスタム本', catalogId: undefined })
    await db.books.bulkAdd([nyumon, finalEnsyu, rules1, sokudoku, custom])

    const changed = await syncAnnualPlanRevisionOnce(NOW)

    expect(changed).toBe(true)
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_V3_KEY)).toBe('1')
    expect(await db.books.get('book-nyumon')).toEqual({
      ...nyumon,
      startDate: '2027-01-03',
      deadline: '2027-01-20',
      updatedAt: NOW,
    })
    expect(await db.books.get('book-final-enshu')).toEqual({
      ...finalEnsyu,
      startDate: '2027-02-07',
      deadline: '2027-02-26',
      updatedAt: NOW,
    })
    expect(await db.books.get('book-rules-1')).toEqual({
      ...rules1,
      startDate: '2027-01-21',
      deadline: '2027-02-06',
      updatedAt: NOW,
    })
    expect(await db.books.get('book-sokudoku')).toEqual({
      ...sokudoku,
      startDate: '2027-01-04',
      deadline: '2027-03-18',
      updatedAt: NOW,
    })
    expect(await db.books.get('book-custom')).toEqual(custom)
    // 保存スケジュールが無い場合はデフォルト SCHEDULE を固定しない
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBeNull()
  })

  it('overwrites LEAP book and stored entries with 2027-01-02 / 2028-02-05, preserving note/completed', async () => {
    const leap = makeBook({
      id: 'book-leap',
      title: '改訂版 必携 英単語 LEAP',
      catalogId: 'leap',
      startDate: '2026-10-06',
      deadline: '2026-10-25',
    })
    const leapTitleOnly = makeBook({
      id: 'book-leap-title-only',
      title: '改訂版 必携 英単語 LEAP',
      catalogId: undefined,
      startDate: '2026-01-01',
      deadline: '2026-02-01',
    })
    await db.books.bulkAdd([leap, leapTitleOnly])
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        {
          catalogId: 'leap',
          startDate: '2026-10-06',
          deadline: '2026-10-25',
          note: 'メモ',
          completed: true,
        },
        { bookId: 'book-leap', startDate: '2026-01-01', deadline: '2026-02-01', note: 'B' },
        { bookId: 'book-leap-title-only', startDate: '2026-03-01', deadline: '2026-04-01' },
      ]),
    )

    const changed = await syncAnnualPlanRevisionOnce(NOW)

    expect(changed).toBe(true)
    expect(await db.books.get('book-leap')).toEqual({
      ...leap,
      startDate: '2027-01-02',
      deadline: '2028-02-05',
      updatedAt: NOW,
    })
    expect(await db.books.get('book-leap-title-only')).toEqual({
      ...leapTitleOnly,
      startDate: '2027-01-02',
      deadline: '2028-02-05',
      updatedAt: NOW,
    })
    expect(storedSchedule()).toEqual([
      {
        catalogId: 'leap',
        startDate: '2027-01-02',
        deadline: '2028-02-05',
        note: 'メモ',
        completed: true,
      },
      { bookId: 'book-leap', startDate: '2027-01-02', deadline: '2028-02-05', note: 'B' },
      { bookId: 'book-leap-title-only', startDate: '2027-01-02', deadline: '2028-02-05' },
    ])
  })

  it('syncs stored schedule entries (bookId-first) preserving note/completed and leaves custom entries unchanged', async () => {
    await db.books.bulkAdd([
      makeBook({
        id: 'book-nyumon',
        title: '入門 英文解釈の技術70',
        catalogId: 'nyumon-kaishaku-70',
      }),
      makeBook({ id: 'book-custom', title: 'カスタム本', catalogId: undefined }),
    ])
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        {
          catalogId: 'nyumon-kaishaku-70',
          startDate: '2026-01-01',
          deadline: '2026-02-01',
          note: 'メモ',
          completed: false,
        },
        { bookId: 'book-nyumon', startDate: '2026-03-01', deadline: '2026-04-01', note: 'A' },
        { bookId: 'book-custom', startDate: '2026-05-01', deadline: '2026-06-01', completed: true },
        { catalogId: 'the-rules-1', startDate: '2026-01-01', deadline: '2026-02-01' },
      ]),
    )

    const changed = await syncAnnualPlanRevisionOnce(NOW)

    expect(changed).toBe(true)
    expect(storedSchedule()).toEqual([
      {
        catalogId: 'nyumon-kaishaku-70',
        startDate: '2027-01-03',
        deadline: '2027-01-20',
        note: 'メモ',
        completed: false,
      },
      { bookId: 'book-nyumon', startDate: '2027-01-03', deadline: '2027-01-20', note: 'A' },
      { bookId: 'book-custom', startDate: '2026-05-01', deadline: '2026-06-01', completed: true },
      { catalogId: 'the-rules-1', startDate: '2027-01-21', deadline: '2027-02-06' },
    ])
    // 未登録の本は新規作成しない（保存エントリのみの the-rules-1 本は作られない）
    expect(await db.books.count()).toBe(2)
    expect(await db.books.get('book-custom')).toEqual(
      expect.objectContaining({ title: 'カスタム本', startDate: '2026-01-01', deadline: '2026-02-01' }),
    )
  })

  it('does not overwrite dates changed after the v3 flag is set', async () => {
    await db.books.add(
      makeBook({ id: 'book-leap', title: '改訂版 必携 英単語 LEAP', catalogId: 'leap' }),
    )
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([{ catalogId: 'leap', startDate: '2026-01-01', deadline: '2026-02-01' }]),
    )
    expect(await syncAnnualPlanRevisionOnce(NOW)).toBe(true)

    await db.books.update('book-leap', { startDate: '2027-02-01', deadline: '2027-03-01' })
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([{ catalogId: 'leap', startDate: '2027-02-01', deadline: '2027-03-01' }]),
    )

    const changed = await syncAnnualPlanRevisionOnce('2027-01-02T00:00:00.000Z')
    expect(changed).toBe(false)
    expect((await db.books.get('book-leap'))?.deadline).toBe('2027-03-01')
    expect(storedSchedule()[0].deadline).toBe('2027-03-01')
  })

  it('sets the v3 flag and returns false when there is nothing to sync, without creating books or schedule', async () => {
    const changed = await syncAnnualPlanRevisionOnce(NOW)

    expect(changed).toBe(false)
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_V3_KEY)).toBe('1')
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBeNull()
    expect(await db.books.count()).toBe(0)

    await db.books.add(
      makeBook({
        id: 'book-nyumon',
        title: '入門 英文解釈の技術70',
        catalogId: 'nyumon-kaishaku-70',
      }),
    )
    expect(await syncAnnualPlanRevisionOnce('2027-01-02T00:00:00.000Z')).toBe(false)
    expect((await db.books.get('book-nyumon'))?.deadline).toBe('2026-02-01')
  })

  it('still syncs books when the stored schedule is broken and does not create the schedule key', async () => {
    await db.books.add(
      makeBook({
        id: 'book-nyumon',
        title: '入門 英文解釈の技術70',
        catalogId: 'nyumon-kaishaku-70',
      }),
    )
    localStorage.setItem(SCHEDULE_STORAGE_KEY, '{broken')

    const changed = await syncAnnualPlanRevisionOnce(NOW)

    expect(changed).toBe(true)
    expect((await db.books.get('book-nyumon'))?.deadline).toBe('2027-01-20')
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_V3_KEY)).toBe('1')
    expect(localStorage.getItem(SCHEDULE_STORAGE_KEY)).toBe('{broken')
  })

  it('does not sync or set the v3 flag when localStorage.getItem throws', async () => {
    await db.books.add(
      makeBook({
        id: 'book-nyumon',
        title: '入門 英文解釈の技術70',
        catalogId: 'nyumon-kaishaku-70',
      }),
    )
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    try {
      const changed = await syncAnnualPlanRevisionOnce(NOW)
      expect(changed).toBe(false)
    } finally {
      spy.mockRestore()
    }

    expect((await db.books.get('book-nyumon'))?.deadline).toBe('2026-02-01')
    expect(localStorage.getItem(ANNUAL_PLAN_SYNC_V3_KEY)).toBeNull()
  })

  it('does not overwrite a both-keys entry whose bookId is a custom book, even if its catalogId is a v3 target, and overwrites by bookId when the book is a v3 target', async () => {
    await db.books.bulkAdd([
      makeBook({ id: 'book-custom', title: 'カスタム本', catalogId: undefined }),
      makeBook({ id: 'book-leap', title: '改訂版 必携 英単語 LEAP', catalogId: 'leap' }),
    ])
    localStorage.setItem(
      SCHEDULE_STORAGE_KEY,
      JSON.stringify([
        {
          bookId: 'book-custom',
          catalogId: 'leap',
          startDate: '2026-01-01',
          deadline: '2026-02-01',
          note: 'カスタムのエントリ',
        },
        {
          bookId: 'book-leap',
          catalogId: 'nyumon-kaishaku-70',
          startDate: '2026-01-01',
          deadline: '2026-02-01',
          completed: true,
        },
      ]),
    )

    const changed = await syncAnnualPlanRevisionOnce(NOW)

    expect(changed).toBe(true)
    expect(storedSchedule()).toEqual([
      {
        bookId: 'book-custom',
        catalogId: 'leap',
        startDate: '2026-01-01',
        deadline: '2026-02-01',
        note: 'カスタムのエントリ',
      },
      {
        bookId: 'book-leap',
        catalogId: 'nyumon-kaishaku-70',
        startDate: '2027-01-02',
        deadline: '2028-02-05',
        completed: true,
      },
    ])
  })
})
