// legacyキャンパスRPG用の位置セーブ（GSIとは別キーで分離）。
// localStorageが使えない環境（プライベートブラウズ等）では静かに無効化する。
// GSIのキー・形式には一切触れないこと。

export type CampusSaveData = {
  x: number
  y: number
  sceneId: string
  visitedIds: string[]
  updatedAt: number
}

export const CAMPUS_SAVE_KEY = 'sfc-campus-save-v1'

function isValid(data: unknown): data is CampusSaveData {
  if (typeof data !== 'object' || data === null) return false
  const d = data as Record<string, unknown>
  return (
    typeof d.x === 'number' &&
    Number.isFinite(d.x) &&
    typeof d.y === 'number' &&
    Number.isFinite(d.y) &&
    typeof d.sceneId === 'string' &&
    d.sceneId.length > 0 &&
    Array.isArray(d.visitedIds) &&
    d.visitedIds.every((v) => typeof v === 'string') &&
    typeof d.updatedAt === 'number'
  )
}

export function loadCampusSave(): CampusSaveData | null {
  try {
    const raw = window.localStorage.getItem(CAMPUS_SAVE_KEY)
    if (!raw) return null
    const data: unknown = JSON.parse(raw)
    return isValid(data) ? data : null
  } catch {
    return null
  }
}

export function saveCampusSave(data: CampusSaveData): void {
  try {
    window.localStorage.setItem(CAMPUS_SAVE_KEY, JSON.stringify(data))
  } catch {
    // 保存できない環境では無視する（ゲームは継続できる）
  }
}

export function clearCampusSave(): void {
  try {
    window.localStorage.removeItem(CAMPUS_SAVE_KEY)
  } catch {
    // ignore
  }
}
