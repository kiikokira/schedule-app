import '@testing-library/jest-dom/vitest'
import { vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { configure } from '@testing-library/react'

// Windows上の並行テストで非同期DB操作が遅れることがあるため、waitFor等の
// 既定タイムアウトを引き上げて計測環境依存のflakyを避ける
configure({ asyncUtilTimeout: 5000 })

// jsdom は window.scrollTo を実装していないため、警告ではなく何もしない関数にする。
window.scrollTo = () => {}

// jsdom には IndexedDB が無いため、fake-indexeddb で代替する
import 'fake-indexeddb/auto'

// jsdom には Canvas が無いため、グラフ描画はダミーに差し替える
vi.mock('react-chartjs-2', () => ({
  Line: ({ children }: { children?: ReactNode }) =>
    createElement('div', { 'data-testid': 'line-mock' }, children),
}))

// jsdom の getContext は未実装警告を出すため、既定では null を返す。
// Canvas を実際に検証するテストは、各テスト内で getContext を上書きする。
vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)

// vite-plugin-pwa の仮想モジュールは vitest では解決されないためモックする
vi.mock('virtual:pwa-register', () => ({
  registerSW: vi.fn().mockResolvedValue({}),
}))