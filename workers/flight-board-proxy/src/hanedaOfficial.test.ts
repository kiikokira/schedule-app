import {
  HANEDA_COMPANY_LIST_URLS,
  HANEDA_CITY_LIST_URLS,
  HANEDA_FLIGHT_CACHE_TTL_MS,
  HANEDA_STATIC_CACHE_TTL_MS,
  HANEDA_TIMEOUT_MS,
  buildCityLookup,
  buildCompanyLookup,
  dedupeOfficialFlights,
  jstDateKey,
  mapOfficialStatus,
  normalizeOfficialDateKey,
  officialFlightToRecord,
  parseJstDateTime,
  parseOfficialUpdatedAt,
} from './hanedaOfficial.js'

const FETCHED_AT = '2026-10-02T03:00:00.000Z'
const SOURCE_UPDATED_AT = '2026-10-02T14:49:37.000Z'

const domesticCityList = {
  ja: {
    items: [
      {
        text: '北海道',
        children: [
          { text: '札幌（新千歳）', value: 'SPK', airportCode: 'CTS' },
          { text: '函館', value: 'HKD' },
        ],
      },
      {
        text: '沖縄',
        children: [{ text: '那覇', value: 'OKA', airportCode: 'OKA' }],
      },
    ],
  },
  en: {
    items: [
      {
        text: 'Hokkaido',
        children: [
          { text: 'Sapporo (New Chitose)', value: 'SPK', airportCode: 'CTS' },
          { text: 'Hakodate', value: 'HKD' },
        ],
      },
      {
        text: 'Okinawa',
        children: [{ text: 'Naha', value: 'OKA', airportCode: 'OKA' }],
      },
    ],
  },
}

const internationalCityList = {
  ja: {
    items: [
      {
        text: 'アジア',
        children: [
          { text: 'ソウル（仁川）', value: 'ICN', airportCode: 'ICN' },
          { text: '上海（浦東）', value: 'PVG', airportCode: 'PVG' },
        ],
      },
    ],
  },
  en: {
    items: [
      {
        text: 'Asia',
        children: [
          { text: 'Seoul (Incheon)', value: 'ICN', airportCode: 'ICN' },
          { text: 'Shanghai (Pudong)', value: 'PVG', airportCode: 'PVG' },
        ],
      },
    ],
  },
}

const domesticCompanyList = {
  ja: {
    items: [
      { text: '日本航空', value: 'JAL', value02: 'JL' },
      { text: '全日空', value: 'ANA', value02: 'NH' },
    ],
  },
  en: {
    items: [
      { text: 'Japan Airlines', value: 'JAL', value02: 'JL' },
      { text: 'All Nippon Airways', value: 'ANA', value02: 'NH' },
    ],
  },
}

const internationalCompanyList = {
  ja: {
    items: [{ text: 'カタール航空', value: 'QTR', value02: 'QR' }],
  },
  en: {
    items: [{ text: 'Qatar Airways', value: 'QTR', value02: 'QR' }],
  },
}

const cityLookup = buildCityLookup(domesticCityList, internationalCityList)
const companyLookup = buildCompanyLookup(domesticCompanyList, internationalCompanyList)

function baseDepartureItem(overrides: Record<string, any> = {}) {
  return {
    flightType: 'domestic',
    direction: 'departure',
    area_name: '札幌（新千歳）',
    via_area_name: '',
    airlines: [
      { airline: 'JAL', flightNumber: 'JL501' },
      { airline: 'ANA', flightNumber: 'NH4701' },
    ],
    date: { key: '20261002', display_date: '2026/10/02', change_date: '-' },
    on_time: '08:00',
    change_time: '-',
    terminal: { terminal: 'T1' },
    status: { color: '4', text: 'Departed', category: 'departed', reason: '' },
    options: [
      { type: 'checkpoint', title: 'Security Check', items: [{ name: 'A' }] },
      { type: 'gate', title: 'Gate', items: [{ name: '54' }] },
    ],
    ...overrides,
  }
}

function normalize(item: any, overrides: Record<string, any> = {}) {
  return officialFlightToRecord(item, {
    direction: item && item.direction,
    fetchedAt: FETCHED_AT,
    cityLookup,
    companyLookup,
    sourceUpdatedAt: SOURCE_UPDATED_AT,
    ...overrides,
  })
}

describe('hanedaOfficial constants and lookup builders', () => {
  it('exposes the documented endpoint URLs and cache/timeout constants', () => {
    expect(HANEDA_CITY_LIST_URLS).toEqual({
      domestic:
        'https://www.tokyo-haneda.com/site_resource/flight/data/dms/city_list_search.json',
      international:
        'https://www.tokyo-haneda.com/site_resource/flight/data/int/city_list_search.json',
    })
    expect(HANEDA_COMPANY_LIST_URLS).toEqual({
      domestic:
        'https://www.tokyo-haneda.com/site_resource/flight/data/dms/company_list_search.json',
      international:
        'https://www.tokyo-haneda.com/site_resource/flight/data/int/company_list_search.json',
    })
    expect(HANEDA_STATIC_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000)
    expect(HANEDA_FLIGHT_CACHE_TTL_MS).toBe(60_000)
    expect(HANEDA_TIMEOUT_MS).toBe(10_000)
  })

  it('builds the city lookup from Japanese area text, preferring airportCode and matching English by code', () => {
    expect(cityLookup.get('札幌（新千歳）')).toEqual({
      code: 'CTS',
      ja: '札幌（新千歳）',
      en: 'Sapporo (New Chitose)',
    })
    // Falls back to value when airportCode is absent.
    expect(cityLookup.get('函館')).toEqual({
      code: 'HKD',
      ja: '函館',
      en: 'Hakodate',
    })
    expect(cityLookup.get('ソウル（仁川）')).toEqual({
      code: 'ICN',
      ja: 'ソウル（仁川）',
      en: 'Seoul (Incheon)',
    })
  })

  it('builds the company lookup keyed by value with IATA value02 and bilingual names', () => {
    expect(companyLookup.get('JAL')).toEqual({
      iata: 'JL',
      ja: '日本航空',
      en: 'Japan Airlines',
    })
    expect(companyLookup.get('QTR')).toEqual({
      iata: 'QR',
      ja: 'カタール航空',
      en: 'Qatar Airways',
    })
  })

  it('handles missing sections/items while building lookups', () => {
    expect(buildCityLookup(null as never, {} as never).size).toBe(0)
    expect(buildCompanyLookup(null as never).size).toBe(0)
    const onlyEnCompany = buildCompanyLookup({
      en: { items: [{ text: 'Test Air', value: 'TST', value02: 'TT' }] },
    })
    expect(onlyEnCompany.get('TST')).toEqual({
      iata: 'TT',
      ja: null,
      en: 'Test Air',
    })
  })

  it('normalizes date keys in all documented source formats', () => {
    expect(normalizeOfficialDateKey('20261002')).toBe('2026-10-02')
    expect(normalizeOfficialDateKey('2026/10/02')).toBe('2026-10-02')
    expect(normalizeOfficialDateKey('2026-10-02')).toBe('2026-10-02')
    expect(normalizeOfficialDateKey('2026-02-30')).toBeNull()
    expect(normalizeOfficialDateKey('-')).toBeNull()
    expect(normalizeOfficialDateKey('')).toBeNull()
  })

  it('computes the JST search date key across the UTC/GMT day boundary', () => {
    expect(jstDateKey(new Date('2027-01-01T14:59:59.000Z'))).toBe('20270101')
    expect(jstDateKey(new Date('2027-01-01T15:00:00.000Z'))).toBe('20270102')
    expect(jstDateKey(new Date('2026-12-31T15:00:00.000Z'))).toBe('20270101')
  })

  it('converts local Haneda times to true JST ISO instants across the GMT day boundary', () => {
    expect(parseJstDateTime('20261002', '00:05')).toBe('2026-10-01T15:05:00.000Z')
    expect(parseJstDateTime('2026/10/02', '08:00')).toBe('2026-10-01T23:00:00.000Z')
    expect(parseJstDateTime('20261002', '23:59')).toBe('2026-10-02T14:59:00.000Z')
    // 24:10 rolls into the next JST service day.
    expect(parseJstDateTime('20261002', '24:10')).toBe('2026-10-02T15:10:00.000Z')
    expect(parseJstDateTime('20261002', '-')).toBeNull()
    expect(parseJstDateTime('-', '08:00')).toBeNull()
    expect(parseJstDateTime('20261002', '25:99')).toBeNull()
  })

  it('parses response date.date as JST ISO and rejects invalid values', () => {
    expect(parseOfficialUpdatedAt('2026/10/02 23:49:37')).toBe(
      '2026-10-02T14:49:37.000Z',
    )
    expect(parseOfficialUpdatedAt('2027/01/01 00:30:00')).toBe(
      '2026-12-31T15:30:00.000Z',
    )
    expect(parseOfficialUpdatedAt('2026/02/30 12:00:00')).toBeNull()
    expect(parseOfficialUpdatedAt('not a date')).toBeNull()
    expect(parseOfficialUpdatedAt('')).toBeNull()
  })
})

describe('hanedaOfficial status mapping', () => {
  it.each([
    [{ category: 'canceled', text: 'Canceled' }, 'departure', 'Cancelled'],
    [{ category: 'cancelled', text: 'Cancelled' }, 'departure', 'Cancelled'],
    [{ category: 'arrived', text: 'Arrived' }, 'arrival', 'Arrived'],
    [{ category: 'departed', text: 'Departed' }, 'departure', 'Departed'],
    [{ category: 'departed', text: 'Departed' }, 'arrival', 'Active'],
    [{ category: 'delayed', text: 'Delayed' }, 'departure', 'Delayed'],
    [{ category: '', text: '搭乗中' }, 'departure', 'Boarding'],
    [{ category: '', text: '搭乗終了' }, 'departure', 'FinalBoarding'],
    [{ category: '', text: '最終搭乗案内' }, 'departure', 'FinalBoarding'],
    [{ category: '', text: '最終搭乗' }, 'departure', 'FinalBoarding'],
    [{ category: '', text: '目的地変更' }, 'arrival', 'Diverted'],
    [{ category: 'unknown', text: '何か' }, 'departure', 'Scheduled'],
    [{ category: '', text: '' }, 'departure', 'Scheduled'],
    [{}, 'arrival', 'Scheduled'],
  ] as Array<[Record<string, unknown>, string, string]>)(
    'maps %o (%s) to %s',
    (status, direction, expected) => {
      expect(mapOfficialStatus(status, direction)).toBe(expected)
    },
  )

  it('never infers Boarding from the scheduled time', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-02T00:00:00.000Z')) // 09:00 JST
    const record = normalize(
      baseDepartureItem({
        on_time: '09:00',
        status: { category: '', text: '', reason: '' },
      }),
    )
    expect(record.status).toBe('Scheduled')
    vi.useRealTimers()
  })
})

describe('officialFlightToRecord normalization', () => {
  it('maps a domestic departure with primary airline, codeshare, city names, gate and JST time', () => {
    const record = normalize(baseDepartureItem())
    expect(record).toEqual({
      flightId: 'departure|20261002|JL501|08:00|HND|CTS',
      flightDate: '2026-10-02',
      direction: 'departure',
      flightNumber: 'JL501',
      airlineName: 'Japan Airlines',
      airlineCode: 'JL',
      airlineLogoUrl: null,
      codeshareText: 'NH4701',
      origin: 'HND',
      destination: 'CTS',
      originNameJa: null,
      originNameEn: null,
      destinationNameJa: '札幌（新千歳）',
      destinationNameEn: 'Sapporo (New Chitose)',
      domesticOrInternational: 'domestic',
      scheduledTime: '2026-10-01T23:00:00.000Z',
      estimatedTime: null,
      actualTime: null,
      terminal: 'T1',
      gate: '54',
      status: 'Departed',
      remarks: null,
      aircraftType: null,
      latitude: null,
      longitude: null,
      altitude: null,
      speed: null,
      source: 'haneda-official',
      sourceUpdatedAt: SOURCE_UPDATED_AT,
      fetchedAt: FETCHED_AT,
    })
  })

  it('maps an international arrival with changed date/time, codeshare list and no gate', () => {
    const item = {
      flightType: 'international',
      direction: 'arrival',
      area_name: 'ソウル（仁川）',
      via_area_name: '',
      airlines: [
        { airline: 'QTR', flightNumber: 'QR812' },
        { airline: 'JAL', flightNumber: 'JL4824' },
        { airline: 'LAN', flightNumber: 'LA6041' },
      ],
      date: { key: '20261002', change_date: '20261001' },
      on_time: '00:05',
      change_time: '23:57',
      terminal: { terminal: 'T3' },
      status: { category: 'arrived', text: 'Arrived', reason: '' },
      options: [{ type: 'modelCode', title: 'Aircraft', items: [{ name: '77W' }] }],
    }
    const record = normalize(item, { direction: 'arrival' })
    expect(record).toMatchObject({
      flightId: 'arrival|20261002|QR812|00:05|ICN|HND',
      flightDate: '2026-10-02',
      direction: 'arrival',
      flightNumber: 'QR812',
      airlineName: 'Qatar Airways',
      airlineCode: 'QR',
      codeshareText: 'JL4824, LA6041',
      origin: 'ICN',
      destination: 'HND',
      originNameJa: 'ソウル（仁川）',
      originNameEn: 'Seoul (Incheon)',
      destinationNameJa: null,
      destinationNameEn: null,
      domesticOrInternational: 'international',
      scheduledTime: '2026-10-01T15:05:00.000Z',
      estimatedTime: '2026-10-01T14:57:00.000Z',
      actualTime: null,
      terminal: 'T3',
      gate: null,
      status: 'Arrived',
      remarks: null,
      source: 'haneda-official',
      sourceUpdatedAt: SOURCE_UPDATED_AT,
      fetchedAt: FETCHED_AT,
    })
  })

  it('uses date.key for estimatedTime when change_date is "-"', () => {
    const record = normalize(
      baseDepartureItem({ change_time: '08:15', date: { key: '20261002', change_date: '-' } }),
    )
    expect(record.scheduledTime).toBe('2026-10-01T23:00:00.000Z')
    expect(record.estimatedTime).toBe('2026-10-01T23:15:00.000Z')
  })

  it('maps gate by type gateDep or Japanese title ゲート/搭乗口', () => {
    const byType = normalize(
      baseDepartureItem({
        options: [{ type: 'gateDep', title: 'Dep', items: [{ name: '105' }] }],
      }),
    )
    expect(byType.gate).toBe('105')

    const byGateTitle = normalize(
      baseDepartureItem({
        options: [{ type: 'other', title: '搭乗ゲート', items: [{ name: 'C' }] }],
      }),
    )
    expect(byGateTitle.gate).toBe('C')

    const byBoardingTitle = normalize(
      baseDepartureItem({
        options: [{ type: 'other', title: '搭乗口情報', items: [{ name: 'D1' }] }],
      }),
    )
    expect(byBoardingTitle.gate).toBe('D1')

    const noItems = normalize(
      baseDepartureItem({ options: [{ type: 'gate', title: 'Gate', items: [] }] }),
    )
    expect(noItems.gate).toBeNull()
  })

  it('uses null codeshareText for a single listed flight', () => {
    const record = normalize(
      baseDepartureItem({ airlines: [{ airline: 'JAL', flightNumber: 'JL127' }] }),
    )
    expect(record.codeshareText).toBeNull()
  })

  it('falls back to the airline code and flight-number prefix when company lookup misses', () => {
    const record = normalize(
      baseDepartureItem({
        airlines: [{ airline: 'ZZZ', flightNumber: 'ZZ123' }],
      }),
    )
    expect(record.airlineName).toBe('ZZZ')
    expect(record.airlineCode).toBe('ZZ')
    expect(record.codeshareText).toBeNull()
  })

  it('falls back to the airline code when the company English name is missing', () => {
    const lookup = new Map([['JAL', { iata: 'JL', ja: '日本航空', en: null }]])
    const record = normalize(baseDepartureItem(), { companyLookup: lookup })
    expect(record.airlineName).toBe('JAL')
    expect(record.airlineCode).toBe('JL')
  })

  it('handles missing airlines gracefully', () => {
    const record = normalize(baseDepartureItem({ airlines: [] }))
    expect(record.airlineName).toBeNull()
    expect(record.airlineCode).toBeNull()
    expect(record.flightNumber).toBeNull()
    expect(record.codeshareText).toBeNull()
    expect(record.flightId).toBe('departure|20261002||08:00|HND|CTS')
  })

  it('falls back to the raw area name for unknown cities and leaves translated names null', () => {
    const record = normalize(baseDepartureItem({ area_name: '未知の空港' }))
    expect(record.destination).toBe('未知の空港')
    expect(record.destinationNameJa).toBeNull()
    expect(record.destinationNameEn).toBeNull()
    expect(record.origin).toBe('HND')
  })

  it('treats a missing area name as null origin/destination on the non-HND side', () => {
    const arrival = normalize(baseDepartureItem({ area_name: '-', direction: 'arrival' }), {
      direction: 'arrival',
    })
    expect(arrival.origin).toBeNull()
    expect(arrival.destination).toBe('HND')
  })

  it('builds remarks from reason, unrecognized status text and via_area_name', () => {
    const unknown = normalize(
      baseDepartureItem({
        status: { category: 'mystery', text: '独自ステータス', reason: 'Other' },
        via_area_name: '経由地',
      }),
    )
    expect(unknown.status).toBe('Scheduled')
    expect(unknown.remarks).toBe('Other / 独自ステータス / 経由地')

    const recognized = normalize(
      baseDepartureItem({
        status: { category: 'canceled', text: 'Canceled', reason: 'Weather' },
        via_area_name: '-',
      }),
    )
    expect(recognized.status).toBe('Cancelled')
    expect(recognized.remarks).toBe('Weather')

    const specialText = normalize(
      baseDepartureItem({
        status: { category: '', text: '搭乗中', reason: '' },
        via_area_name: '',
      }),
    )
    expect(specialText.status).toBe('Boarding')
    expect(specialText.remarks).toBeNull()
  })

  it('normalizes domestic/international/unknown flight types and missing options/terminal', () => {
    const intl = normalize(baseDepartureItem({ flightType: 'international' }))
    expect(intl.domesticOrInternational).toBe('international')
    const unknownType = normalize(
      baseDepartureItem({ flightType: '-', terminal: null, options: null }),
    )
    expect(unknownType.domesticOrInternational).toBe('unknown')
    expect(unknownType.terminal).toBeNull()
    expect(unknownType.gate).toBeNull()
  })

  it('converts a relative primary icon_url to an absolute official logo URL', () => {
    const record = normalize(
      baseDepartureItem({
        airlines: [
          {
            airline: 'JAL',
            flightNumber: 'JL501',
            icon_url: '/site_resource/flight/img/logo/domestic/jal.png',
          },
          {
            airline: 'ANA',
            flightNumber: 'NH4701',
            icon_url: '/site_resource/flight/img/logo/domestic/ana.png',
          },
        ],
      }),
    )
    expect(record.airlineLogoUrl).toBe(
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/domestic/jal.png',
    )
  })

  it('accepts official absolute https logo URLs and strips query/hash', () => {
    const www = normalize(
      baseDepartureItem({
        airlines: [
          {
            airline: 'JAL',
            flightNumber: 'JL501',
            icon_url:
              'https://www.tokyo-haneda.com/site_resource/flight/img/logo/jal.png?v=2#frag',
          },
        ],
      }),
    )
    expect(www.airlineLogoUrl).toBe(
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/jal.png',
    )

    const apex = normalize(
      baseDepartureItem({
        airlines: [
          {
            airline: 'JAL',
            flightNumber: 'JL501',
            icon_url: 'https://tokyo-haneda.com/site_resource/flight/img/logo/jal.png',
          },
        ],
      }),
    )
    expect(apex.airlineLogoUrl).toBe(
      'https://tokyo-haneda.com/site_resource/flight/img/logo/jal.png',
    )
  })

  it.each([
    ['missing icon_url', undefined],
    ['empty icon_url', ''],
    ['non-string icon_url', 42],
    ['external host', 'https://example.com/site_resource/flight/img/logo/jal.png'],
    ['http official host', 'http://www.tokyo-haneda.com/site_resource/flight/img/logo/jal.png'],
    ['wrong official path', 'https://www.tokyo-haneda.com/other/logo/jal.png'],
    ['relative wrong path', '/other/logo/jal.png'],
    ['protocol-relative external', '//example.com/site_resource/flight/img/logo/jal.png'],
    ['javascript scheme', 'javascript:alert(1)'],
  ])('maps %s to a null airlineLogoUrl', (_label, iconUrl) => {
    const record = normalize(
      baseDepartureItem({
        airlines: [{ airline: 'JAL', flightNumber: 'JL501', icon_url: iconUrl }],
      }),
    )
    expect(record.airlineLogoUrl).toBeNull()
    // Existing normalization is otherwise unchanged.
    expect(record.airlineName).toBe('Japan Airlines')
    expect(record.airlineCode).toBe('JL')
    expect(record.flightNumber).toBe('JL501')
  })

  it('returns null for non-object source items', () => {
    expect(normalize(null)).toBeNull()
    expect(normalize('bad')).toBeNull()
    expect(normalize([])).toBeNull()
  })
})

describe('dedupeOfficialFlights', () => {
  it('keeps the first record for each flightId and handles empty lists', () => {
    expect(dedupeOfficialFlights([])).toEqual([])
    const first = normalize(baseDepartureItem())
    const duplicate = normalize(baseDepartureItem({ status: { category: 'delayed', text: 'Delayed' } }))
    const other = normalize(baseDepartureItem({ date: { key: '20261003' } }))
    const deduped = dedupeOfficialFlights([first, duplicate, other])
    expect(deduped).toHaveLength(2)
    expect(deduped[0]).toBe(first)
    expect(deduped[1]).toBe(other)
  })
})
