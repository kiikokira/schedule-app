import { describe, expect, it, beforeEach } from 'vitest'
import { GSI_SAVE_KEY, clearGsiSave, loadGsiSave, saveGsiSave } from './sfcGsiSave'

describe('sfcGsiSave', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('保存と読み込みができる', () => {
    saveGsiSave({ x: 100, y: 200, visitedIds: ['a', 'b'], updatedAt: 123 })
    expect(loadGsiSave()).toEqual({ x: 100, y: 200, visitedIds: ['a', 'b'], updatedAt: 123 })
  })

  it('未保存ならnull', () => {
    expect(loadGsiSave()).toBeNull()
  })

  it('壊れたデータはnullとして扱う', () => {
    window.localStorage.setItem(GSI_SAVE_KEY, '{broken')
    expect(loadGsiSave()).toBeNull()
    window.localStorage.setItem(GSI_SAVE_KEY, JSON.stringify({ x: 'a', y: 1, visitedIds: [], updatedAt: 1 }))
    expect(loadGsiSave()).toBeNull()
  })

  it('legacyキーとは分離されている', () => {
    expect(GSI_SAVE_KEY).not.toContain('season')
    saveGsiSave({ x: 1, y: 2, visitedIds: [], updatedAt: 0 })
    clearGsiSave()
    expect(loadGsiSave()).toBeNull()
  })
})
