import { describe, expect, it } from 'vitest'
import {
  BOARD_LABELS,
  formatTimeSubLabel,
  gateChangedLabel,
  getBoardLabels,
  routeTagLabel,
} from './labels'
import type { BoardLanguage } from '../hooks/useLanguageCycle'

type Shape = Record<string, unknown>

function assertSameShape(
  en: unknown,
  ja: unknown,
  path: string,
): string[] {
  const errors: string[] = []
  if (typeof en === 'function' && typeof ja === 'function') {
    return errors
  }
  if (typeof en !== typeof ja) {
    errors.push(`${path}: type mismatch (${typeof en} vs ${typeof ja})`)
    return errors
  }
  if (typeof en === 'string') {
    if (en.trim().length === 0) errors.push(`${path} (en): empty string`)
    if (typeof ja === 'string' && ja.trim().length === 0) {
      errors.push(`${path} (ja): empty string`)
    }
    return errors
  }
  if (en && ja && typeof en === 'object' && typeof ja === 'object') {
    const enObj = en as Shape
    const jaObj = ja as Shape
    const enKeys = Object.keys(enObj).sort()
    const jaKeys = Object.keys(jaObj).sort()
    if (enKeys.join(',') !== jaKeys.join(',')) {
      errors.push(
        `${path}: keys differ (${enKeys.join(',')} vs ${jaKeys.join(',')})`,
      )
      return errors
    }
    for (const key of enKeys) {
      errors.push(
        ...assertSameShape(enObj[key], jaObj[key], `${path}.${key}`),
      )
    }
    return errors
  }
  return errors
}

function sampleFunction(language: BoardLanguage, path: string): string {
  const labels = getBoardLabels(language)
  switch (path) {
    case 'header.airportCodeAria':
      return labels.header.airportCodeAria('HND')
    case 'header.clockAria':
      return labels.header.clockAria('12:34:56')
    case 'header.lastFetched':
      return labels.header.lastFetched('2027-01-01 12:00')
    case 'header.sourceUpdated':
      return labels.header.sourceUpdated('2027-01-01 12:00')
    case 'header.quotaUsage':
      return labels.header.quotaUsage(12, 100)
    case 'header.quotaRemaining':
      return labels.header.quotaRemaining(88, 100)
    case 'header.quotaNextReset':
      return labels.header.quotaNextReset('2027-02-01 00:00')
    case 'header.quotaBlocked':
      return labels.header.quotaBlocked(0, 1)
    case 'header.cooldownBlocked':
      return labels.header.cooldownBlocked(30)
    case 'table.gateChanged':
      return labels.table.gateChanged('A12')
    case 'screen.resultSummary':
      return labels.screen.resultSummary(3, 10)
    case 'modal.gateChange':
      return labels.modal.gateChange('A12')
    default:
      throw new Error(`No sample for ${path}`)
  }
}

function collectStrings(value: unknown, path: string, out: string[]): void {
  if (typeof value === 'string') {
    out.push(`${path}=${value}`)
    return
  }
  if (typeof value === 'function') {
    out.push(`${path}=${sampleFunction('en', path)}`)
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Shape)) {
      collectStrings(child, path ? `${path}.${key}` : key, out)
    }
  }
}

function collectJaStrings(value: unknown, path: string, out: string[]): void {
  if (typeof value === 'string') {
    out.push(`${path}=${value}`)
    return
  }
  if (typeof value === 'function') {
    out.push(`${path}=${sampleFunction('ja', path)}`)
    return
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Shape)) {
      collectJaStrings(child, path ? `${path}.${key}` : key, out)
    }
  }
}

describe('BOARD_LABELS dictionaries', () => {
  it('has the same complete non-empty structure in EN and JA', () => {
    expect(assertSameShape(BOARD_LABELS.en, BOARD_LABELS.ja, 'labels')).toEqual(
      [],
    )
  })

  it('returns the requested language dictionary with EN fallback', () => {
    expect(getBoardLabels('en')).toBe(BOARD_LABELS.en)
    expect(getBoardLabels('ja')).toBe(BOARD_LABELS.ja)
    expect(getBoardLabels('fr' as BoardLanguage)).toBe(BOARD_LABELS.en)
  })

  it('provides English-only strings in EN and Japanese strings in JA', () => {
    const enStrings: string[] = []
    const jaStrings: string[] = []
    collectStrings(BOARD_LABELS.en, '', enStrings)
    collectJaStrings(BOARD_LABELS.ja, '', jaStrings)
    expect(enStrings.some((entry) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(entry))).toBe(
      false,
    )
    expect(
      jaStrings.some((entry) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(entry)),
    ).toBe(true)
  })

  it('matches the spec directions and route filters', () => {
    expect(BOARD_LABELS.en.filters.directions).toEqual({
      departure: 'DEPARTURES',
      arrival: 'ARRIVALS',
    })
    expect(BOARD_LABELS.ja.filters.directions).toEqual({
      departure: '出発',
      arrival: '到着',
    })
    expect(BOARD_LABELS.en.filters.routes).toEqual({
      all: 'ALL',
      domestic: 'DOMESTIC',
      international: 'INTERNATIONAL',
    })
    expect(BOARD_LABELS.ja.filters.routes).toEqual({
      all: 'すべて',
      domestic: '国内線',
      international: '国際線',
    })
  })

  it('matches the spec column headers for both directions', () => {
    expect(BOARD_LABELS.en.table.columns).toMatchObject({
      time: 'TIME',
      destination: 'DESTINATION',
      airline: 'AIRLINE',
      flight: 'FLIGHT',
      codeshare: 'CODESHARE',
      terminal: 'TERMINAL',
      gate: 'GATE',
      information: 'INFORMATION',
      scheduled: 'SCHEDULED',
      estimated: 'ESTIMATED',
      origin: 'ORIGIN',
      remarks: 'REMARKS',
      status: 'STATUS',
    })
    expect(BOARD_LABELS.ja.table.columns).toMatchObject({
      time: '時刻',
      destination: '行先',
      airline: '航空会社',
      flight: '便名',
      codeshare: 'コードシェア便',
      terminal: 'ターミナル',
      gate: '搭乗口',
      information: '運航情報',
      scheduled: '定刻',
      estimated: '推定時刻',
      origin: '出発地',
      remarks: '備考',
      status: '到着状況',
    })
  })

  it('matches route tags, time sublabels and gate changes', () => {
    expect(routeTagLabel('domestic', 'en')).toBe('DOMESTIC')
    expect(routeTagLabel('international', 'en')).toBe('INTERNATIONAL')
    expect(routeTagLabel('domestic', 'ja')).toBe('国内線')
    expect(routeTagLabel('international', 'ja')).toBe('国際線')

    expect(formatTimeSubLabel('estimated', '12:30', 'en')).toBe(
      'Estimated 12:30',
    )
    expect(formatTimeSubLabel('actual', '12:45', 'en')).toBe('Actual 12:45')
    expect(formatTimeSubLabel('estimated', '12:30', 'ja')).toBe('推定 12:30')
    expect(formatTimeSubLabel('actual', '12:45', 'ja')).toBe('実績 12:45')

    expect(gateChangedLabel('A12', 'en')).toBe('Changed (was A12)')
    expect(gateChangedLabel('A12', 'ja')).toBe('変更（旧 A12）')
  })

  it('matches the header title/subtitle and key labels', () => {
    expect(BOARD_LABELS.en.header.title).toBe('HANEDA AIRPORT')
    expect(BOARD_LABELS.en.header.subtitle).toBe('TOKYO INTERNATIONAL AIRPORT')
    expect(BOARD_LABELS.ja.header.title).toBe('羽田空港')
    expect(BOARD_LABELS.ja.header.subtitle).toBe('東京国際空港')

    expect(BOARD_LABELS.ja.header.back).toBe('← 戻る')
    expect(BOARD_LABELS.en.header.back).toBe('← Back')
    expect(BOARD_LABELS.ja.header.clockLabel).toBe('JST 日本時間')
    expect(BOARD_LABELS.en.header.clockLabel).toBe('JST (Japan Standard Time)')
    expect(BOARD_LABELS.en.header.lastFetched('X')).toBe('Last fetched: X')
    expect(BOARD_LABELS.ja.header.lastFetched('X')).toBe('最終取得: X')
    expect(BOARD_LABELS.en.header.sourceUpdated('X')).toBe(
      'Source updated: X',
    )
    expect(BOARD_LABELS.ja.header.sourceUpdated('X')).toBe('データ提供元更新: X')

    expect(BOARD_LABELS.en.header.quotaUsage(3, 100)).toBe(
      'Monthly usage: 3/100',
    )
    expect(BOARD_LABELS.ja.header.quotaUsage(3, 100)).toBe(
      '月間利用回数: 3/100回',
    )
    expect(BOARD_LABELS.en.header.quotaRemaining(97, 100)).toBe(
      'Remaining: 97/100',
    )
    expect(BOARD_LABELS.ja.header.quotaRemaining(97, 100)).toBe(
      '残り: 97/100回',
    )
    expect(BOARD_LABELS.en.header.quotaNextReset('X')).toBe('Next reset: X')
    expect(BOARD_LABELS.ja.header.quotaNextReset('X')).toBe('次回リセット: X')
    expect(BOARD_LABELS.en.header.quotaServerManaged).toBe('Server-managed')
    expect(BOARD_LABELS.ja.header.quotaServerManaged).toBe('サーバー管理')
    expect(BOARD_LABELS.ja.header.quotaResetBasis).toBe(
      'リセット基準: 毎月1日・日本時間',
    )
    expect(BOARD_LABELS.en.header.quotaCaveat).toContain('Aviationstack')
    expect(BOARD_LABELS.ja.header.quotaCaveat).toContain('Aviationstack')
    expect(BOARD_LABELS.en.header.demoNoNetwork).toBe('DEMO (no network)')
    expect(BOARD_LABELS.ja.header.demoNoNetwork).toBe('DEMO（通信なし）')
    expect(BOARD_LABELS.en.header.demoNotice).toContain('DEMO')
    expect(BOARD_LABELS.ja.header.demoNotice).toContain('DEMO')
    expect(BOARD_LABELS.en.header.liveNotice).toContain('Aviationstack')
    expect(BOARD_LABELS.ja.header.liveNotice).toContain('Aviationstack')
    expect(BOARD_LABELS.ja.header.officialNotice).toBe(
      '羽田空港公式サイトの運行情報を表示しています',
    )
    expect(BOARD_LABELS.ja.header.officialNotice).not.toContain('Aviationstack')
    expect(BOARD_LABELS.en.header.officialNotice).toContain('official Haneda')
  })

  it('preserves numeric values in formatted quota and cooldown messages', () => {
    expect(gateChangedLabel('G105', 'en')).toContain('G105')
    expect(gateChangedLabel('G105', 'ja')).toContain('G105')

    expect(BOARD_LABELS.en.header.quotaBlocked(0, 1)).toContain('0')
    expect(BOARD_LABELS.en.header.quotaBlocked(0, 1)).toContain('1')
    expect(BOARD_LABELS.ja.header.quotaBlocked(0, 2)).toContain('0')
    expect(BOARD_LABELS.ja.header.quotaBlocked(0, 2)).toContain('2')

    expect(BOARD_LABELS.en.header.cooldownBlocked(30)).toContain('30')
    expect(BOARD_LABELS.ja.header.cooldownBlocked(30)).toContain('30')

    expect(BOARD_LABELS.en.screen.resultSummary(4, 12)).toContain('4')
    expect(BOARD_LABELS.en.screen.resultSummary(4, 12)).toContain('12')
    expect(BOARD_LABELS.ja.screen.resultSummary(4, 12)).toContain('4')
    expect(BOARD_LABELS.ja.screen.resultSummary(4, 12)).toContain('12')
  })

  it('provides search, screen state, footer and modal labels', () => {
    expect(BOARD_LABELS.en.filters.searchLabel).toBe('Search')
    expect(BOARD_LABELS.ja.filters.searchLabel).toBe('検索')
    expect(BOARD_LABELS.en.filters.searchClearAria).toBe('Clear search')
    expect(BOARD_LABELS.ja.filters.searchClearAria).toBe('検索をクリア')

    for (const language of ['en', 'ja'] as const) {
      const labels = getBoardLabels(language)
      expect(labels.screen.loadingTitle.length).toBeGreaterThan(0)
      expect(labels.screen.loadingBody.length).toBeGreaterThan(0)
      expect(labels.screen.errorTitle.length).toBeGreaterThan(0)
      expect(labels.screen.errorBody.length).toBeGreaterThan(0)
      expect(labels.screen.errorHint.length).toBeGreaterThan(0)
      expect(labels.screen.emptyTitle.length).toBeGreaterThan(0)
      expect(labels.screen.emptyBody.length).toBeGreaterThan(0)
      expect(labels.screen.filterEmptyTitle.length).toBeGreaterThan(0)
      expect(labels.screen.filterEmptyBody.length).toBeGreaterThan(0)
      expect(labels.screen.footer.length).toBeGreaterThan(0)
      expect(labels.screen.directionEmptyTitle.departure.length).toBeGreaterThan(
        0,
      )
      expect(labels.screen.directionEmptyTitle.arrival.length).toBeGreaterThan(0)
      expect(labels.modal.title.length).toBeGreaterThan(0)
      expect(labels.modal.closeAria.length).toBeGreaterThan(0)
      expect(Object.keys(labels.modal.fields).length).toBe(25)
    }

    expect(BOARD_LABELS.en.modal.title).toBe('Flight details')
    expect(BOARD_LABELS.ja.modal.title).toBe('便詳細')
    expect(BOARD_LABELS.en.modal.closeAria).toBe('Close')
    expect(BOARD_LABELS.ja.modal.closeAria).toBe('閉じる')
    expect(BOARD_LABELS.en.modal.gateChange('A12')).toBe('(was: A12)')
    expect(BOARD_LABELS.ja.modal.gateChange('A12')).toBe('（旧: A12）')
    expect(BOARD_LABELS.en.modal.sources.demo).toContain('DEMO')
    expect(BOARD_LABELS.ja.modal.sources.demo).toContain('DEMO')
    expect(BOARD_LABELS.en.modal.sources.aviationstack).toContain('LIVE')
    expect(BOARD_LABELS.ja.modal.sources.aviationstack).toContain('LIVE')
    expect(BOARD_LABELS.en.modal.sources['haneda-official']).toContain('LIVE')
    expect(BOARD_LABELS.en.modal.sources['haneda-official']).toContain('official Haneda')
    expect(BOARD_LABELS.ja.modal.sources['haneda-official']).toBe(
      'LIVE（羽田空港公式サイト）',
    )
  })
})
