// localStorage に保存されているアプリ設定・APIキー・進行データをバックアップ/復元する。
// ホーム画面アプリと Safari は iOS で保存領域が分離されるため、端末内の移行には
// IndexedDB（Dexie）だけでなく localStorage の全キーも引き継ぐ必要がある。

export type LocalStorageSnapshot = Record<string, string>

export function snapshotLocalStorage(): LocalStorageSnapshot {
  const out: LocalStorageSnapshot = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key === null) continue
      const value = localStorage.getItem(key)
      if (value !== null) out[key] = value
    }
  } catch {
    // localStorage が使えない環境では空のスナップショットを返す
  }
  return out
}

export function restoreLocalStorageSnapshot(snapshot: LocalStorageSnapshot): void {
  try {
    localStorage.clear()
    for (const [key, value] of Object.entries(snapshot)) {
      if (typeof value === 'string') localStorage.setItem(key, value)
    }
  } catch {
    // localStorage が使えない環境では何もしない
  }
}
