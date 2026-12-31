import { db } from '../db/database'
import type { BookData } from './progress'

export const POLARIS2_MIGRATION_KEY = 'schedule-app-annual-plan-polaris2-migrated-v1'
export const POLARIS2_DEADLINE = '2027-01-02'

const isPolaris2 = (book: BookData): boolean =>
  book.catalogId === 'eibunpo-polaris-2' || (book.title ?? '').includes('英文法ポラリス2')

export async function migratePolaris2DeadlineOnce(nowIso?: string): Promise<boolean> {
  try {
    if (localStorage.getItem(POLARIS2_MIGRATION_KEY) !== null) return false
  } catch {
    // localStorage が読めない環境では移行しない（多重更新防止）
    return false
  }

  const books = await db.books.toArray()
  const targets = books.filter((b) => isPolaris2(b) && b.deadline !== POLARIS2_DEADLINE)
  const updatedAt = nowIso ?? new Date().toISOString()
  for (const book of targets) {
    await db.books.update(book.id, { deadline: POLARIS2_DEADLINE, updatedAt })
  }

  try {
    localStorage.setItem(POLARIS2_MIGRATION_KEY, '1')
  } catch {
    // 保存失敗は起動を壊さない
  }

  return targets.length > 0
}
