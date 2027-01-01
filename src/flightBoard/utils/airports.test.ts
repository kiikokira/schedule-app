import { describe, expect, it } from 'vitest'
import {
  AIRPORT_DISPLAY_NAMES,
  airportDisplayName,
} from './airports'

describe('AIRPORT_DISPLAY_NAMES', () => {
  it('contains English and natural Japanese names for key airports', () => {
    expect(AIRPORT_DISPLAY_NAMES.HND).toEqual({ en: 'Tokyo', ja: '東京' })
    expect(AIRPORT_DISPLAY_NAMES.ITM).toEqual({ en: 'Osaka', ja: '大阪' })
    expect(AIRPORT_DISPLAY_NAMES.CTS).toEqual({ en: 'Sapporo', ja: '札幌' })
    expect(AIRPORT_DISPLAY_NAMES.FUK).toEqual({ en: 'Fukuoka', ja: '福岡' })
    expect(AIRPORT_DISPLAY_NAMES.ICN).toEqual({ en: 'Seoul', ja: 'ソウル' })
    expect(AIRPORT_DISPLAY_NAMES.TPE).toEqual({ en: 'Taipei', ja: '台北' })
    expect(AIRPORT_DISPLAY_NAMES.SIN).toEqual({
      en: 'Singapore',
      ja: 'シンガポール',
    })
    expect(AIRPORT_DISPLAY_NAMES.JFK).toEqual({
      en: 'New York',
      ja: 'ニューヨーク',
    })
    expect(AIRPORT_DISPLAY_NAMES.LHR).toEqual({
      en: 'London',
      ja: 'ロンドン',
    })
    expect(AIRPORT_DISPLAY_NAMES.CDG).toEqual({ en: 'Paris', ja: 'パリ' })
  })

  it('covers all demo route codes with a Japanese name', () => {
    const demoCodes = [
      'HND',
      'ITM',
      'CTS',
      'FUK',
      'OKA',
      'JFK',
      'LHR',
      'CDG',
      'SIN',
    ]
    for (const code of demoCodes) {
      const entry = AIRPORT_DISPLAY_NAMES[code]
      expect(entry).toBeDefined()
      expect(entry.en.length).toBeGreaterThan(0)
      expect(entry.ja).not.toBeNull()
    }
  })

  it('includes common Japanese and international airports', () => {
    const codes = [
      'NRT',
      'KIX',
      'NGO',
      'GMP',
      'PVG',
      'PEK',
      'HKG',
      'BKK',
      'GUM',
      'HNL',
      'LAX',
      'SFO',
      'SEA',
      'ORD',
      'YVR',
      'SYD',
      'KOJ',
      'SDJ',
      'HIJ',
      'HKD',
    ]
    for (const code of codes) {
      expect(AIRPORT_DISPLAY_NAMES[code]).toBeDefined()
    }
  })
})

describe('airportDisplayName', () => {
  it('returns English names in English and Japanese names in Japanese', () => {
    expect(airportDisplayName('HND', 'en')).toBe('Tokyo')
    expect(airportDisplayName('HND', 'ja')).toBe('東京')
    expect(airportDisplayName('JFK', 'en')).toBe('New York')
    expect(airportDisplayName('JFK', 'ja')).toBe('ニューヨーク')
  })

  it('normalizes lowercase and whitespace around codes', () => {
    expect(airportDisplayName(' hnd ', 'en')).toBe('Tokyo')
    expect(airportDisplayName('cts', 'ja')).toBe('札幌')
  })

  it('returns null for unknown or missing codes without inventing a name', () => {
    expect(airportDisplayName('ZZZ', 'en')).toBeNull()
    expect(airportDisplayName('ZZZ', 'ja')).toBeNull()
    expect(airportDisplayName('', 'ja')).toBeNull()
    expect(airportDisplayName('   ', 'en')).toBeNull()
    expect(airportDisplayName(null, 'en')).toBeNull()
    expect(airportDisplayName(undefined, 'ja')).toBeNull()
  })

  it('ignores object prototype keys', () => {
    expect(airportDisplayName('constructor', 'en')).toBeNull()
    expect(airportDisplayName('toString', 'ja')).toBeNull()
    expect(airportDisplayName('__proto__', 'ja')).toBeNull()
  })

  it('falls back to English when ja is null even in Japanese mode', () => {
    expect(AIRPORT_DISPLAY_NAMES.BZN.ja).toBeNull()
    expect(airportDisplayName('BZN', 'en')).toBe('Bozeman')
    expect(airportDisplayName('BZN', 'ja')).toBe('Bozeman')
  })
})
