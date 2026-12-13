// pdf-campus map save data (separated from legacy and GSI keys).
// localStorageが使えない環境（プライベートブラウズ等）では静かに無効化する。

export type PdfWorldSaveData = {
  x: number
  y: number
  visitedIds: string[]
  updatedAt: number
}

export const PDF_WORLD_SAVE_KEY = 'sfc-pdf-save-v1'

function isValid(data: unknown): data is PdfWorldSaveData {
  if (typeof data !== 'object' || data === null) return false
  const d = data as Record<string, unknown>
  return (
    typeof d.x === 'number' &&
    Number.isFinite(d.x) &&
    typeof d.y === 'number' &&
    Number.isFinite(d.y) &&
    Array.isArray(d.visitedIds) &&
    d.visitedIds.every((v) => typeof v === 'string') &&
    typeof d.updatedAt === 'number'
  )
}

export function loadPdfWorldSave(): PdfWorldSaveData | null {
  try {
    const raw = window.localStorage.getItem(PDF_WORLD_SAVE_KEY)
    if (!raw) return null
    const data: unknown = JSON.parse(raw)
    return isValid(data) ? data : null
  } catch {
    return null
  }
}

export function savePdfWorldSave(data: PdfWorldSaveData): void {
  try {
    window.localStorage.setItem(PDF_WORLD_SAVE_KEY, JSON.stringify(data))
  } catch {
    // 保存できない環境では無視する（ゲームは継続できる）
  }
}

export function clearPdfWorldSave(): void {
  try {
    window.localStorage.removeItem(PDF_WORLD_SAVE_KEY)
  } catch {
    // ignore
  }
}
