import { describe, expect, it } from 'vitest'
import {
  formatJstDate,
  formatJstJapaneseDateTime,
  formatJstTime,
  MISSING_VALUE,
  minutesBetween,
  nowIso,
} from './time'

describe('formatJstTime', () => {
  it('converts UTC to Asia/Tokyo HH:mm', () => {
    expect(formatJstTime('2027-01-01T00:00:00.000Z')).toBe('09:00')
    expect(formatJstTime('2027-01-01T03:07:00.000Z')).toBe('12:07')
  })

  it('handles midnight boundary in JST', () => {
    expect(formatJstTime('2027-01-01T15:00:00.000Z')).toBe('00:00')
    expect(formatJstTime('2027-01-01T14:59:00.000Z')).toBe('23:59')
  })

  it('returns missing marker for null, undefined, empty and invalid values', () => {
    expect(formatJstTime(null)).toBe(MISSING_VALUE)
    expect(formatJstTime(undefined)).toBe(MISSING_VALUE)
    expect(formatJstTime('')).toBe(MISSING_VALUE)
    expect(formatJstTime('not-a-date')).toBe(MISSING_VALUE)
  })
})

describe('formatJstDate', () => {
  it('formats YYYY-MM-DD in Asia/Tokyo', () => {
    expect(formatJstDate('2027-01-01T00:00:00.000Z')).toBe('2027-01-01')
    expect(formatJstDate('2027-01-01T14:59:59.000Z')).toBe('2027-01-01')
    expect(formatJstDate('2027-01-01T15:00:00.000Z')).toBe('2027-01-02')
  })

  it('returns missing marker for missing or invalid values', () => {
    expect(formatJstDate(null)).toBe(MISSING_VALUE)
    expect(formatJstDate(undefined)).toBe(MISSING_VALUE)
    expect(formatJstDate('bad')).toBe(MISSING_VALUE)
  })
})

describe('formatJstJapaneseDateTime', () => {
  it('formats YYYY年M月D日 HH:mm in Asia/Tokyo', () => {
    expect(formatJstJapaneseDateTime('2027-01-31T15:00:00.000Z')).toBe(
      '2027年2月1日 00:00',
    )
    expect(formatJstJapaneseDateTime('2027-01-15T00:00:00.000Z')).toBe(
      '2027年1月15日 09:00',
    )
  })

  it('returns missing marker for missing or invalid values', () => {
    expect(formatJstJapaneseDateTime(null)).toBe(MISSING_VALUE)
    expect(formatJstJapaneseDateTime(undefined)).toBe(MISSING_VALUE)
    expect(formatJstJapaneseDateTime('bad')).toBe(MISSING_VALUE)
  })
})

describe('minutesBetween', () => {
  it('returns positive minutes when b is after a', () => {
    expect(
      minutesBetween(
        '2027-01-01T10:00:00.000Z',
        '2027-01-01T10:25:00.000Z',
      ),
    ).toBe(25)
  })

  it('returns negative minutes when b is before a and zero when equal', () => {
    expect(
      minutesBetween(
        '2027-01-01T10:30:00.000Z',
        '2027-01-01T10:00:00.000Z',
      ),
    ).toBe(-30)
    expect(
      minutesBetween(
        '2027-01-01T10:00:00.000Z',
        '2027-01-01T10:00:00.000Z',
      ),
    ).toBe(0)
  })

  it('returns null when either input is missing or invalid', () => {
    expect(minutesBetween(null, '2027-01-01T10:00:00.000Z')).toBeNull()
    expect(minutesBetween('2027-01-01T10:00:00.000Z', null)).toBeNull()
    expect(minutesBetween('bad', '2027-01-01T10:00:00.000Z')).toBeNull()
  })
})

describe('nowIso', () => {
  it('returns a parseable ISO timestamp', () => {
    const iso = nowIso()
    expect(Number.isNaN(new Date(iso).getTime())).toBe(false)
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })
})
