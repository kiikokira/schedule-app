// GSIマップ用セーブデータ（legacyとは別キーで分離）。
// localStorageが使えない環境（プライベートブラウズ等）では静かに無効化する。

export type GsiSaveData = {
  x: number
  y: number
  visitedIds: string[]
  updatedAt: number
}

export const GSI_SAVE_KEY = 'sfc-gsi-save-v1'

function isValid(data: unknown): data is GsiSaveData {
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

export function loadGsiSave(): GsiSaveData | null {
  try {
    const raw = window.localStorage.getItem(GSI_SAVE_KEY)
    if (!raw) return null
    const data: unknown = JSON.parse(raw)
    return isValid(data) ? data : null
  } catch {
    return null
  }
}

export function saveGsiSave(data: GsiSaveData): void {
  try {
    window.localStorage.setItem(GSI_SAVE_KEY, JSON.stringify(data))
  } catch {
    // 保存できない環境では無視する（ゲームは継続できる）
  }
}

export function clearGsiSave(): void {
  try {
    window.localStorage.removeItem(GSI_SAVE_KEY)
  } catch {
    // ignore
  }
}
