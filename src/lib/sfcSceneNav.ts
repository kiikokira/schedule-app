// インタラクタブルを「何が起きるか」に変換する。SfcCampusRpg はこの結果だけで分岐し、
// 暗転中の連打は呼び出し側で無視する。

import { getScene, type Interactable, type SceneId } from './sfcScene'

export type NavResult =
  | { kind: 'transition'; to: { scene: SceneId; x: number; y: number }; label: string }
  | { kind: 'quest' }
  | { kind: 'info' }
  | { kind: 'elevator' }
  | null

export const FADE_OUT_MS = 300
export const FADE_HOLD_MS = 400
export const FADE_IN_MS = 300

export function navFor(item: Interactable | null): NavResult {
  if (!item) return null
  if (item.kind === 'portal') {
    if (!item.to) return null
    return { kind: 'transition', to: item.to, label: getScene(item.to.scene).title }
  }
  if (item.kind === 'quest') return { kind: 'quest' }
  if (item.panel === 'elevator') return { kind: 'elevator' }
  return { kind: 'info' }
}
