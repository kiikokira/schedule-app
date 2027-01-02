import type {
  DomesticOrInternational,
  FlightDirection,
  FlightRecord,
  FlightStatus,
} from '../types/flight'
import { statusLabelEn, statusLabelJa } from '../utils/status'

/**
 * Optional local airport name lookup used for text search (records store IATA
 * codes only). Includes Japanese and English names for common HND routes.
 */
export const AIRPORT_NAMES: Readonly<Record<string, readonly string[]>> = {
  HND: ['Tokyo Haneda', 'Haneda', '羽田', '東京'],
  NRT: ['Tokyo Narita', 'Narita', '成田'],
  KIX: ['Kansai', 'Osaka Kansai', '関西'],
  ITM: ['Osaka Itami', 'Itami', '伊丹', '大阪'],
  CTS: ['New Chitose', 'Sapporo', '新千歳', '札幌'],
  FUK: ['Fukuoka', '福岡'],
  OKA: ['Naha', 'Okinawa', '那覇', '沖縄'],
  NGO: ['Chubu Centrair', 'Nagoya', '中部', '名古屋'],
  KOJ: ['Kagoshima', '鹿児島'],
  SDJ: ['Sendai', '仙台'],
  HIJ: ['Hiroshima', '広島'],
  OKJ: ['Okayama', '岡山'],
  KMQ: ['Komatsu', '小松'],
  TOY: ['Toyama', '富山'],
  AOJ: ['Aomori', '青森'],
  AXT: ['Akita', '秋田'],
  HKD: ['Hakodate', '函館'],
  MMJ: ['Matsumoto', '松本'],
  MYJ: ['Matsuyama', '松山'],
  TAK: ['Takamatsu', '高松'],
  KMI: ['Miyazaki', '宮崎'],
  KOZ: ['Kozushima', '神津島'],
  ASJ: ['Amami', '奄美'],
  OBO: ['Obihiro', '帯広'],
  TKS: ['Tokushima', '徳島'],
  TTJ: ['Tottori', '鳥取'],
  UBJ: ['Yamaguchi Ube', '宇部', '山口'],
  YGJ: ['Yonago', '米子'],
  IZO: ['Izumo', '出雲'],
  JFK: ['New York', 'John F Kennedy', 'ニューヨーク'],
  LHR: ['London', 'Heathrow', 'ロンドン'],
  CDG: ['Paris', 'Charles de Gaulle', 'パリ'],
  SIN: ['Singapore', 'Changi', 'シンガポール'],
  ICN: ['Seoul', 'Incheon', 'ソウル', '仁川'],
  GMP: ['Seoul Gimpo', '金浦'],
  PVG: ['Shanghai', 'Pudong', '上海'],
  PEK: ['Beijing', '北京'],
  HKG: ['Hong Kong', '香港'],
  TPE: ['Taipei', 'Taoyuan', '台北', '桃園'],
  BKK: ['Bangkok', 'バンコク'],
  GUM: ['Guam', 'グアム'],
  HNL: ['Honolulu', 'ホノルル'],
  LAX: ['Los Angeles', 'ロサンゼルス'],
  SFO: ['San Francisco', 'サンフランシスコ'],
  SEA: ['Seattle', 'シアトル'],
  ORD: ['Chicago', 'シカゴ'],
  YVR: ['Vancouver', 'バンクーバー'],
  SYD: ['Sydney', 'シドニー'],
}

export interface FlightFilter {
  /** Free text: flight number, airline, airport IATA/name, status label, remarks. */
  text?: string | null
  /** `'all'`, null or undefined disables the status filter. */
  status?: FlightStatus | 'all' | null
  /** `'all'`, null or undefined disables the direction filter. */
  direction?: FlightDirection | 'all' | null
  /** `'all'`, null or undefined disables the route type filter. */
  domesticOrInternational?: DomesticOrInternational | 'all' | null
}

function normalizeText(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase()
}

function airportNamesFor(code: string | null): readonly string[] {
  if (!code) return []
  return AIRPORT_NAMES[code.toUpperCase()] ?? []
}

/** Builds the lowercased searchable text for one record. */
export function buildSearchText(flight: FlightRecord): string {
  const parts: Array<string | null | undefined> = [
    flight.flightNumber,
    flight.airlineName,
    flight.airlineCode,
    flight.codeshareText,
    flight.origin,
    flight.destination,
    flight.originNameJa,
    flight.originNameEn,
    flight.destinationNameJa,
    flight.destinationNameEn,
    ...airportNamesFor(flight.origin),
    ...airportNamesFor(flight.destination),
    flight.status,
    statusLabelJa(flight.status),
    statusLabelEn(flight.status),
    flight.remarks,
  ]
  return normalizeText(parts.filter((part): part is string => Boolean(part)).join(' '))
}

/**
 * Case-insensitive text match. Whitespace-separated tokens are ANDed so
 * queries like `NH 14` or `羽田 欠航` work. Empty query matches everything.
 */
export function matchesFlightText(
  flight: FlightRecord,
  query: string | null | undefined,
): boolean {
  if (!query) return true
  const tokens = normalizeText(query)
    .split(/\s+/)
    .filter((token) => token.length > 0)
  if (tokens.length === 0) return true
  const haystack = buildSearchText(flight)
  return tokens.every((token) => haystack.includes(token))
}

function matchesOptionalFilter<T extends string>(
  value: T,
  filter: T | 'all' | null | undefined,
): boolean {
  if (filter === undefined || filter === null || filter === 'all') return true
  return value === filter
}

/**
 * Local-only filtering and search. Never performs API calls.
 */
export function filterFlights(
  flights: readonly FlightRecord[],
  filter: FlightFilter = {},
): FlightRecord[] {
  return flights.filter((flight) => {
    if (!matchesFlightText(flight, filter.text)) return false
    if (!matchesOptionalFilter(flight.status, filter.status)) return false
    if (!matchesOptionalFilter(flight.direction, filter.direction)) return false
    if (
      !matchesOptionalFilter(
        flight.domesticOrInternational,
        filter.domesticOrInternational,
      )
    ) {
      return false
    }
    return true
  })
}
