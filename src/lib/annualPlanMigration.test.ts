import { describe, it, expect, beforeEach, vi } from 'vitest'
import { db } from '../db/database'
import type { BookData } from './progress'
import { POLARIS2_MIGRATION_KEY, migratePolaris2DeadlineOnce } from './annualPlanMigration'

const makeBook = (overrides: Partial<BookData> = {}): BookData => ({
  id: 'book-polaris-2',
  title: '英文法ポラリス2',
  subject: '英語',
  totalPages: 320,
  catalogId: 'eibunpo-polaris-2',
  startDate: '2026-12-30',
  deadline: '2026-10-10',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  minutesPerPage: 2,
  priority: 1,
  ...overrides,
})

describe('migratePolaris2DeadlineOnce', () => {
  beforeEach(async () => {
    await db.books.clear()
    localStorage.clear()
  })

  it('sets the flag even when no book exists, and does not update a book added later', async () => {
    const first = await migratePolaris2DeadlineOnce('2027-01-01T00:00:00.000Z')
    expect(first).toBe(false)
    expect(localStorage.getItem(POLARIS2_MIGRATION_KEY)).toBe('1')

    await db.books.add(makeBook())
    const second = await migratePolaris2DeadlineOnce('2027-01-01T00:00:01.000Z')
    expect(second).toBe(false)
    expect((await db.books.get('book-polaris-2'))?.deadline).toBe('2026-10-10')
  })

  it('updates only the Polaris 2 deadline and preserves other fields and other books', async () => {
    const polaris = makeBook()
    const other = makeBook({
      id: 'book-other',
      title: '他の参考書',
      catalogId: 'the-rules-1',
      deadline: '2027-01-23',
    })
    await db.books.bulkAdd([polaris, other])

    const changed = await migratePolaris2DeadlineOnce('2027-01-01T00:00:00.000Z')
    expect(changed).toBe(true)
    expect(localStorage.getItem(POLARIS2_MIGRATION_KEY)).toBe('1')

    const updated = await db.books.get('book-polaris-2')
    expect(updated).toEqual({
      ...polaris,
      deadline: '2027-01-02',
      updatedAt: '2027-01-01T00:00:00.000Z',
    })
    expect(await db.books.get('book-other')).toEqual(other)
  })

  it('matches by title when catalogId is absent', async () => {
    await db.books.add(makeBook({ catalogId: undefined, title: '英文法ポラリス2 (改訂版)' }))
    const changed = await migratePolaris2DeadlineOnce('2027-01-01T00:00:00.000Z')
    expect(changed).toBe(true)
    expect((await db.books.get('book-polaris-2'))?.deadline).toBe('2027-01-02')
  })

  it('does not overwrite a deadline the user changed after migration', async () => {
    localStorage.setItem(POLARIS2_MIGRATION_KEY, '1')
    await db.books.add(makeBook({ deadline: '2027-01-10' }))

    const changed = await migratePolaris2DeadlineOnce('2027-01-01T00:00:00.000Z')
    expect(changed).toBe(false)
    expect((await db.books.get('book-polaris-2'))?.deadline).toBe('2027-01-10')
  })

  it('returns false on the second run', async () => {
    await db.books.add(makeBook())
    expect(await migratePolaris2DeadlineOnce('2027-01-01T00:00:00.000Z')).toBe(true)
    expect(await migratePolaris2DeadlineOnce('2027-01-01T00:00:01.000Z')).toBe(false)
  })

  it('does not update when localStorage throws', async () => {
    await db.books.add(makeBook())
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    try {
      const changed = await migratePolaris2DeadlineOnce('2027-01-01T00:00:00.000Z')
      expect(changed).toBe(false)
      expect((await db.books.get('book-polaris-2'))?.deadline).toBe('2026-10-10')
    } finally {
      spy.mockRestore()
    }
  })
})
