// Phase 25: share Final25DPlayerState between 2.5D, aerial-photo and
// first-person views through the same tab. No game data is modified.
import type { Final25DPlayerState } from './sfcFinal25DPlayer'

export const SFC_MODE_BRIDGE_KEY = 'sfc-final25d-mode-bridge-v2'

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.sessionStorage
  } catch {
    return null
  }
}

export function saveSharedPlayerState(state: Final25DPlayerState | null | undefined): void {
  if (!state) return
  const s = storage()
  if (!s) return
  try {
    s.setItem(
      SFC_MODE_BRIDGE_KEY,
      JSON.stringify({
        version: 1,
        savedAt: Date.now(),
        state,
      }),
    )
  } catch {
    // Storage full or blocked: mode sync is best-effort only.
  }
}

export function loadSharedPlayerState(): Final25DPlayerState | null {
  const s = storage()
  if (!s) return null
  try {
    const raw = s.getItem(SFC_MODE_BRIDGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { version?: unknown; state?: unknown }
    if (parsed.version !== 1 || !parsed.state || typeof parsed.state !== 'object') return null
    const st = parsed.state as Partial<Final25DPlayerState>
    if (
      !Number.isFinite(st.x) ||
      !Number.isFinite(st.y) ||
      (st.mode !== 'outdoor' && st.mode !== 'indoor')
    ) {
      return null
    }
    return st as Final25DPlayerState
  } catch {
    return null
  }
}

export function clearSharedPlayerState(): void {
  const s = storage()
  if (!s) return
  try {
    s.removeItem(SFC_MODE_BRIDGE_KEY)
  } catch {
    // ignore
  }
}
