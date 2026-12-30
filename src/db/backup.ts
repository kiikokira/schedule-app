import { db } from './database'
import { loadSchedule, saveSchedule } from '../data/scheduleStore'
import { isSafeCoverUrl } from '../lib/coverUrl'
import type { BookData, ProgressRecordData, CycleRecordData } from '../lib/progress'
import type { AvailabilitySlot, Adjustment } from '../data/dayplanStore'
import type { ChatHistoryEntry } from '../data/chatHistoryStore'
import type { ScheduleEntry } from '../data/schedule'

export type BackupData = {
  exportedAt: string
  books: BookData[]
  records: ProgressRecordData[]
  cycleRecords: CycleRecordData[]
  availability?: AvailabilitySlot[]
  adjustments?: Adjustment[]
  chatMessages?: ChatHistoryEntry[]
  schedule?: ScheduleEntry[]
}

export async function exportBackup(): Promise<BackupData> {
  return {
    exportedAt: new Date().toISOString(),
    books: await db.books.toArray(),
    records: await db.records.toArray(),
    cycleRecords: await db.cycleRecords.toArray(),
    availability: await db.availability.toArray(),
    adjustments: await db.adjustments.toArray(),
    chatMessages: await db.chatMessages.toArray(),
    schedule: loadSchedule(),
  }
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isRealDateString(s: string): boolean {
  if (!DATE_RE.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  if (m < 1 || m > 12 || d < 1 || d > 31) return false
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

export function backupValidationError(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return 'バックアップの形式が正しくありません'
  const d = data as Partial<BackupData>
  if (typeof d.exportedAt !== 'string' || isNaN(Date.parse(d.exportedAt))) return '書き出し日時が正しくありません'
  if (!Array.isArray(d.books) || !Array.isArray(d.records)) return '参考書または進捗データがありません'
  const cycles = (d as Partial<BackupData>).cycleRecords ?? []
  if (!Array.isArray(cycles)) return '周回記録の形式が正しくありません'
  if (d.books.length > 10000 || d.records.length > 50000 || cycles.length > 50000) return 'データ件数が上限を超えています'
  const bookIds = new Set<string>()
  for (let i = 0; i < d.books.length; i++) {
    const b = d.books[i]
    const label = `参考書 ${i + 1} 件目`
    if (!b || typeof b.id !== 'string' || b.id.length > 200) return `${label}: IDが不正です`
    if (typeof b.title !== 'string' || b.title.length > 200) return `${label}: タイトルが不正です`
    if (typeof b.totalPages !== 'number' || b.totalPages < 1) return `${label}: 総ページ数が不正です`
    if (typeof b.startDate !== 'string' || typeof b.deadline !== 'string') return `${label}: 開始日または期限が不正です`
    const subject = (b as { subject?: unknown }).subject
    if (subject !== undefined && (typeof subject !== 'string' || subject.length > 2000)) return `${label}: 科目が不正です`
    const note = (b as { note?: unknown }).note
    if (note !== undefined && (typeof note !== 'string' || note.length > 2000)) return `${label}: メモが不正です`
    const coverUrl = (b as { coverUrl?: unknown }).coverUrl
    if (coverUrl !== undefined && coverUrl !== null) {
      if (typeof coverUrl !== 'string' || !isSafeCoverUrl(coverUrl)) return `${label}: 表紙URLが不正です`
    }
    bookIds.add(b.id)
  }
  for (let i = 0; i < d.records.length; i++) {
    const r = d.records[i]
    const label = `進捗 ${i + 1} 件目`
    if (!r || typeof r.id !== 'string' || r.id.length > 200) return `${label}: IDが不正です`
    if (typeof r.bookId !== 'string' || r.bookId.length > 200 || !bookIds.has(r.bookId)) {
      return `${label}: 参考書IDが不正です`
    }
    if (typeof r.date !== 'string') return `${label}: 日付が不正です`
    if (typeof r.pages !== 'number' || r.pages < 1) return `${label}: ページ数が不正です`
    const pageFrom = (r as { pageFrom?: unknown }).pageFrom
    const pageTo = (r as { pageTo?: unknown }).pageTo
    if (pageFrom !== undefined || pageTo !== undefined) {
      if (typeof pageFrom !== 'number' || typeof pageTo !== 'number') return `${label}: ページ範囲が不正です`
      if (!Number.isInteger(pageFrom) || !Number.isInteger(pageTo)) return `${label}: ページ範囲が不正です`
      if (pageFrom < 1 || pageTo < 1) return `${label}: ページ範囲が不正です`
      if (pageFrom > pageTo) return `${label}: ページ範囲が不正です`
    }
  }
  for (let i = 0; i < cycles.length; i++) {
    const c = cycles[i]
    const label = `周回記録 ${i + 1} 件目`
    if (!c || typeof c.id !== 'string' || c.id.length > 200) return `${label}: IDが不正です`
    if (typeof c.bookId !== 'string' || c.bookId.length > 200 || !bookIds.has(c.bookId)) {
      return `${label}: 参考書IDが不正です`
    }
    if (typeof c.date !== 'string') return `${label}: 日付が不正です`
    if (typeof c.unitFrom !== 'number' || typeof c.unitTo !== 'number') return `${label}: 区画範囲が不正です`
    if (typeof c.round !== 'number') return `${label}: 周回数が不正です`
    // アプリ本体は逆順入力（unitFrom > unitTo）を許容しており、集計は Math.min/Math.max で扱う。
    // 既存データのバックアップを弾かないよう、逆順は不正としない。
    if (c.round < 1) return `${label}: 周回数が不正です`
  }
  // 自動バックアップ由来の拡張項目は任意（旧形式ファイルも読める）
  const ext = d as Record<string, unknown>
  const availability = ext['availability'] as unknown
  const adjustments = ext['adjustments'] as unknown
  const chatMessages = ext['chatMessages'] as unknown
  const schedule = ext['schedule'] as unknown
  const extNames: Array<[unknown, string]> = [
    [availability, '学習可能時間'],
    [adjustments, '日別調整'],
    [chatMessages, 'チャット履歴'],
    [schedule, 'スケジュール'],
  ]
  for (const [v, name] of extNames) {
    if (v !== undefined && !Array.isArray(v)) return `${name}の形式が正しくありません`
  }
  if (Array.isArray(availability)) {
    if (availability.length > 5000) return '学習可能時間の件数が上限を超えています'
    for (let i = 0; i < availability.length; i++) {
      const a = availability[i]
      const label = `学習可能時間 ${i + 1} 件目`
      if (typeof a !== 'object' || a === null) return `${label}: 形式が不正です`
      const slot = a as Record<string, unknown>
      if (typeof slot['id'] !== 'string' || (slot['id'] as string).length > 200) return `${label}: IDが不正です`
      const weekday = slot['weekday']
      if (weekday !== null && !(typeof weekday === 'number' && Number.isInteger(weekday) && weekday >= 0 && weekday <= 6)) {
        return `${label}: 曜日が不正です`
      }
      const date = slot['date']
      if (date !== null && !(typeof date === 'string' && isRealDateString(date))) return `${label}: 日付が不正です`
      if (typeof slot['start'] !== 'string' || !TIME_RE.test(slot['start'] as string)) return `${label}: 開始時刻が不正です`
      if (typeof slot['end'] !== 'string' || !TIME_RE.test(slot['end'] as string)) return `${label}: 終了時刻が不正です`
      if (slot['bookId'] !== undefined && (typeof slot['bookId'] !== 'string' || (slot['bookId'] as string).length > 200)) {
        return `${label}: 参考書IDが不正です`
      }
    }
  }
  if (Array.isArray(adjustments)) {
    if (adjustments.length > 5000) return '日別調整の件数が上限を超えています'
    for (let i = 0; i < adjustments.length; i++) {
      const j = adjustments[i]
      const label = `日別調整 ${i + 1} 件目`
      if (typeof j !== 'object' || j === null) return `${label}: 形式が不正です`
      const adj = j as Record<string, unknown>
      if (typeof adj['id'] !== 'string' || (adj['id'] as string).length > 200) return `${label}: IDが不正です`
      if (typeof adj['date'] !== 'string') return `${label}: 日付が不正です`
      if (typeof adj['bookId'] !== 'string' || (adj['bookId'] as string).length > 200) return `${label}: 参考書IDが不正です`
      if (adj['kind'] !== 'priority' && adj['kind'] !== 'ratio') return `${label}: 種類が不正です`
      if (typeof adj['value'] !== 'number' || !Number.isFinite(adj['value'] as number)) return `${label}: 値が不正です`
    }
  }
  if (Array.isArray(chatMessages)) {
    if (chatMessages.length > 1000) return 'チャット履歴の件数が上限を超えています'
    for (let i = 0; i < chatMessages.length; i++) {
      const m = chatMessages[i]
      const label = `チャット履歴 ${i + 1} 件目`
      if (typeof m !== 'object' || m === null) return `${label}: 形式が不正です`
      const msg = m as Record<string, unknown>
      if (typeof msg['id'] !== 'string' || (msg['id'] as string).length > 200) return `${label}: IDが不正です`
      if (typeof msg['text'] !== 'string' || (msg['text'] as string).length > 10000) return `${label}: 本文が長すぎるか不正です`
      if (msg['role'] !== undefined && msg['role'] !== 'user' && msg['role'] !== 'assistant' && msg['role'] !== 'system') {
        return `${label}: 発言者が不正です`
      }
    }
  }
  if (Array.isArray(schedule)) {
    if (schedule.length > 5000) return 'スケジュールの件数が上限を超えています'
    for (let i = 0; i < schedule.length; i++) {
      const s = schedule[i]
      const label = `スケジュール ${i + 1} 件目`
      if (typeof s !== 'object' || s === null) return `${label}: 形式が不正です`
      const entry = s as Record<string, unknown>
      if (entry['id'] !== undefined && (typeof entry['id'] !== 'string' || (entry['id'] as string).length > 200)) {
        return `${label}: IDが不正です`
      }
      if (entry['title'] !== undefined && (typeof entry['title'] !== 'string' || (entry['title'] as string).length > 200)) {
        return `${label}: タイトルが不正です`
      }
    }
  }
  return null
}

export function validateBackup(data: unknown): data is BackupData {
  return backupValidationError(data) === null
}

export async function importBackup(
  data: BackupData,
): Promise<{ books: number; records: number }> {
  const cycleRecords = (data as Partial<BackupData>).cycleRecords ?? []
  const ext = data as Partial<{
    availability: AvailabilitySlot[]
    adjustments: Adjustment[]
    chatMessages: ChatHistoryEntry[]
    schedule: ScheduleEntry[]
  }>
  // Dexieの型付けは1トランザクション5テーブルまでのため2回に分ける
  await db.transaction('rw', db.books, db.records, db.cycleRecords, async () => {
    await db.books.clear()
    await db.records.clear()
    await db.cycleRecords.clear()
    await db.books.bulkAdd(data.books)
    await db.records.bulkAdd(data.records)
    await db.cycleRecords.bulkAdd(cycleRecords)
  })
  if (ext.availability || ext.adjustments || ext.chatMessages) {
    await db.transaction('rw', db.availability, db.adjustments, db.chatMessages, async () => {
      await db.availability.clear()
      await db.adjustments.clear()
      await db.chatMessages.clear()
      await db.availability.bulkAdd(ext.availability ?? [])
      await db.adjustments.bulkAdd(ext.adjustments ?? [])
      await db.chatMessages.bulkAdd(ext.chatMessages ?? [])
    })
  }
  if (ext.schedule) saveSchedule(ext.schedule)
  return { books: data.books.length, records: data.records.length }
}