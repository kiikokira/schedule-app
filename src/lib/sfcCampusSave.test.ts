import { describe, expect, it, beforeEach } from 'vitest'
import { CAMPUS_SAVE_KEY, clearCampusSave, loadCampusSave, saveCampusSave } from './sfcCampusSave'
import { GSI_SAVE_KEY } from './sfcGsiSave'

describe('sfcCampusSave', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('保存と読み込みができる', () => {
    saveCampusSave({ x: 100, y: 200, sceneId: 'campus', visitedIds: [], updatedAt: 123 })
    expect(loadCampusSave()).toEqual({ x: 100, y: 200, sceneId: 'campus', visitedIds: [], updatedAt: 123 })
  })

  it('未保存ならnull', () => {
    expect(loadCampusSave()).toBeNull()
  })

  it('壊れたデータはnullとして扱う', () => {
    window.localStorage.setItem(CAMPUS_SAVE_KEY, '{broken')
    expect(loadCampusSave()).toBeNull()
    window.localStorage.setItem(CAMPUS_SAVE_KEY, JSON.stringify({ x: 'a', y: 1, sceneId: 'campus', visitedIds: [], updatedAt: 1 }))
    expect(loadCampusSave()).toBeNull()
    window.localStorage.setItem(CAMPUS_SAVE_KEY, JSON.stringify({ x: 1, y: NaN, sceneId: 'campus', visitedIds: [], updatedAt: 1 }))
    // JSON化でNaNはnullになるため不正扱い
    expect(loadCampusSave()).toBeNull()
    window.localStorage.setItem(CAMPUS_SAVE_KEY, JSON.stringify({ x: 1, y: 2, sceneId: 'campus', visitedIds: [1], updatedAt: 1 }))
    expect(loadCampusSave()).toBeNull()
  })

  it('GSIキーとは分離されている', () => {
    expect(CAMPUS_SAVE_KEY).not.toBe(GSI_SAVE_KEY)
    saveCampusSave({ x: 1, y: 2, sceneId: 'campus', visitedIds: [], updatedAt: 0 })
    expect(window.localStorage.getItem(GSI_SAVE_KEY)).toBeNull()
    clearCampusSave()
    expect(loadCampusSave()).toBeNull()
  })
})
