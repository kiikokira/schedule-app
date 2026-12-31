import { it, expect, beforeEach } from 'vitest'
import { backupValidationError, exportBackup, importBackup, validateBackup } from './backup'
import { loadSchedule, saveSchedule } from '../data/scheduleStore'
import { db } from './database'

const book = {
  id: 'b1',
  title: '単語帳',
  totalPages: 100,
  startDate: '2026-01-01',
  deadline: '2026-01-11',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}
const record = { id: 'r1', bookId: 'b1', date: '2026-01-05', pages: 10 }

beforeEach(async () => {
  await db.books.clear()
  await db.records.clear()
  await db.cycleRecords.clear()
})

it('accepts a well-formed backup', () => {
  const data: unknown = { exportedAt: '2026-01-05T00:00:00.000Z', books: [book], records: [record] }
  expect(validateBackup(data)).toBe(true)
})

it('rejects missing records array', () => {
  const data = { exportedAt: '2026-01-05T00:00:00.000Z', books: [book] }
  expect(validateBackup(data)).toBe(false)
})

it('rejects books with invalid page count', () => {
  const data = { exportedAt: '2026-01-05T00:00:00.000Z', books: [{ ...book, totalPages: 0 }], records: [] }
  expect(validateBackup(data)).toBe(false)
})

it('rejects records referencing missing book', () => {
  const data = { exportedAt: '2026-01-05T00:00:00.000Z', books: [], records: [record] }
  expect(validateBackup(data)).toBe(false)
})

it('cycleRecords を含めて保存・復元できる', async () => {
  const data = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [{ ...book, studyMode: 'cycles', totalUnits: 10, targetRounds: 3 }],
    records: [],
    cycleRecords: [
      { id: 'c1', bookId: 'b1', date: '2026-01-05', unitFrom: 1, unitTo: 4, round: 1 },
    ],
  }
  expect(validateBackup(data)).toBe(true)
  await importBackup(data as any)
  expect(await db.cycleRecords.count()).toBe(1)
})

it('cycleRecords のない古いバックアップも受け付ける', () => {
  const old = { exportedAt: '2026-01-05T00:00:00.000Z', books: [book], records: [record] }
  expect(validateBackup(old)).toBe(true)
})

it('rejects books with unsafe coverUrl', () => {
  const data: unknown = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [{ ...book, coverUrl: 'javascript:alert(1)' }],
    records: [],
  }
  expect(validateBackup(data)).toBe(false)
})

it("rejects exportedAt:'not-a-date'", () => {
  const data: unknown = { exportedAt: 'not-a-date', books: [book], records: [record] }
  expect(validateBackup(data)).toBe(false)
})

it('rejects books over the 10000 limit', () => {
  const many = Array(10001).fill(book)
  const data: unknown = { exportedAt: '2026-01-05T00:00:00.000Z', books: many, records: [] }
  expect(validateBackup(data)).toBe(false)
})

it('accepts books at the 10000 boundary', () => {
  const many = Array(10000).fill(book)
  const data: unknown = { exportedAt: '2026-01-05T00:00:00.000Z', books: many, records: [] }
  expect(validateBackup(data)).toBe(true)
})

it('rejects availability with weekday:99', () => {
  const data: unknown = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [book],
    records: [],
    availability: [{ id: 'a1', weekday: 99, date: null, start: '09:00', end: '10:00' }],
  }
  expect(validateBackup(data)).toBe(false)
})

it('rejects chatMessages with text 10001 chars', () => {
  const data: unknown = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [book],
    records: [],
    chatMessages: [{ id: 'm1', text: 'a'.repeat(10001) }],
  }
  expect(validateBackup(data)).toBe(false)
})

it('範囲付きpages記録を受け入れる', () => {
  const data: unknown = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [book],
    records: [{ ...record, pages: 17, pageFrom: 120, pageTo: 136 }],
  }
  expect(validateBackup(data)).toBe(true)
})

it('開始＞終了の範囲記録を拒否する', () => {
  const data: unknown = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [book],
    records: [{ ...record, pages: 17, pageFrom: 136, pageTo: 120 }],
  }
  expect(validateBackup(data)).toBe(false)
})
it('backupValidationError は不正な項目を日本語で返す', () => {
  const data: unknown = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [{ ...book, coverUrl: 'http://example.com/cover.jpg' }],
    records: [],
  }
  expect(backupValidationError(data)).toContain('参考書 1 件目')
  expect(backupValidationError(data)).toContain('表紙URL')
  expect(backupValidationError({ exportedAt: '2026-01-05T00:00:00.000Z', books: [book], records: [] })).toBeNull()
})

it('exportBackup はスケジュール・学習可能時間・調整・チャット履歴も書き出して復元できる', async () => {
  await db.availability.clear()
  await db.adjustments.clear()
  await db.chatMessages.clear()
  await db.books.add(book)
  await db.availability.add({ id: 'a1', weekday: 1, date: null, start: '09:00', end: '10:00' })
  await db.adjustments.add({ id: 'j1', date: '2026-01-05', bookId: 'b1', kind: 'priority', value: 1 })
  await db.chatMessages.add({ id: 'm1', at: '2026-01-05T00:00:00.000Z', role: 'user', text: 'こんにちは' })
  saveSchedule([{ catalogId: 'c1', startDate: '2026-01-01', deadline: '2026-02-01' }])

  const exported = await exportBackup()
  expect(validateBackup(exported)).toBe(true)
  expect(exported.schedule).toEqual([{ catalogId: 'c1', startDate: '2026-01-01', deadline: '2026-02-01' }])
  expect(exported.availability).toHaveLength(1)
  expect(exported.adjustments).toHaveLength(1)
  expect(exported.chatMessages).toHaveLength(1)

  await db.books.clear()
  await db.availability.clear()
  await db.adjustments.clear()
  await db.chatMessages.clear()
  saveSchedule([])
  await importBackup(exported)
  expect(await db.books.count()).toBe(1)
  expect(await db.availability.count()).toBe(1)
  expect(await db.adjustments.count()).toBe(1)
  expect(await db.chatMessages.count()).toBe(1)
  expect(loadSchedule()).toEqual([{ catalogId: 'c1', startDate: '2026-01-01', deadline: '2026-02-01' }])
})

it('逆順（unitFrom > unitTo）の周回記録を含むバックアップを受け付けて復元できる', async () => {
  const data = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [{ ...book, studyMode: 'cycles', totalUnits: 100, targetRounds: 3 }],
    records: [],
    cycleRecords: [
      { id: 'c1', bookId: 'b1', date: '2026-01-05', unitFrom: 20, unitTo: 11, round: 1 },
    ],
  }
  expect(validateBackup(data)).toBe(true)
  expect(backupValidationError(data)).toBeNull()
  await importBackup(data as any)
  const saved = await db.cycleRecords.toArray()
  expect(saved).toHaveLength(1)
  expect(saved[0].unitFrom).toBe(20)
  expect(saved[0].unitTo).toBe(11)
})

it('exportBackup はペナルティ・ゴーストログ・スナップショット・localStorage も完全に復元できる', async () => {
  await db.penalties.clear()
  await db.ghostLogs.clear()
  await db.snapshots.clear()
  localStorage.clear()
  await db.books.add(book)
  await db.penalties.put({
    id: '2026-01-04',
    date: '2026-01-04',
    missingBookIds: ['b1'],
    pageDebt: 310,
    unitDebt: { b1: 2 },
    points: 115,
    severity: 'normal',
    createdAt: '2026-01-05T00:00:00.000Z',
  })
  await db.ghostLogs.add({ id: 'g1', date: '2026-01-04', atMs: 123, total: 0 })
  await db.snapshots.put({ id: 'auto-latest', exportedAt: '2026-01-05T00:00:00.000Z', books: [], records: [], cycleRecords: [], availability: [], adjustments: [], chatMessages: [], schedule: [] })
  localStorage.setItem('ai-settings', JSON.stringify({ endpoint: 'https://x.test/v1/chat/completions', apiKey: 'secret', model: 'm' }))
  localStorage.setItem('penalty-settings', JSON.stringify({ severity: 'strict', enabledBanner: false }))
  localStorage.setItem('schedule-app-season', '{"season":1}')
  saveSchedule([{ catalogId: 'c1', startDate: '2026-01-01', deadline: '2026-02-01' }])

  const exported = await exportBackup()
  expect(validateBackup(exported)).toBe(true)
  expect(exported.ghostLogs).toHaveLength(1)
  expect(exported.penalties).toHaveLength(1)
  expect(exported.snapshots).toHaveLength(1)
  expect(exported.localStorage?.['ai-settings']).toContain('secret')

  await db.books.clear()
  await db.penalties.clear()
  await db.ghostLogs.clear()
  await db.snapshots.clear()
  localStorage.clear()

  await importBackup(exported)
  expect(await db.penalties.count()).toBe(1)
  expect((await db.penalties.get('2026-01-04'))?.pageDebt).toBe(310)
  expect(await db.ghostLogs.count()).toBe(1)
  expect(await db.snapshots.count()).toBe(1)
  expect(localStorage.getItem('ai-settings')).toContain('secret')
  expect(localStorage.getItem('penalty-settings')).toContain('strict')
  expect(localStorage.getItem('schedule-app-season')).toBe('{"season":1}')
  expect(loadSchedule()).toEqual([{ catalogId: 'c1', startDate: '2026-01-01', deadline: '2026-02-01' }])
})

it('ペナルティの形式が不正なら理由付きで拒否する', () => {
  const data: unknown = {
    exportedAt: '2026-01-05T00:00:00.000Z',
    books: [],
    records: [],
    penalties: [{ id: 'p1', date: '2026-01-04', missingBookIds: [], pageDebt: 'x' }],
  }
  expect(validateBackup(data)).toBe(false)
  expect(backupValidationError(data)).toContain('ペナルティ 1 件目')
})
