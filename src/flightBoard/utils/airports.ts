import type { BoardLanguage } from '../hooks/useLanguageCycle'

export interface AirportDisplayName {
  en: string
  /** Natural Japanese display name, or null when only English is provided. */
  ja: string | null
}

/**
 * Display names for airport IATA codes. Keyed by uppercase IATA code.
 * English names are city-style board names; Japanese names are natural
 * Japanese names. Entries with `ja: null` intentionally fall back to English.
 */
export const AIRPORT_DISPLAY_NAMES: Record<string, AirportDisplayName> = {
  // Tokyo / major Japanese airports
  HND: { en: 'Tokyo', ja: '東京' },
  NRT: { en: 'Narita', ja: '成田' },
  ITM: { en: 'Osaka', ja: '大阪' },
  KIX: { en: 'Osaka', ja: '大阪' },
  CTS: { en: 'Sapporo', ja: '札幌' },
  FUK: { en: 'Fukuoka', ja: '福岡' },
  OKA: { en: 'Okinawa', ja: '沖縄' },
  NGO: { en: 'Nagoya', ja: '名古屋' },
  KOJ: { en: 'Kagoshima', ja: '鹿児島' },
  SDJ: { en: 'Sendai', ja: '仙台' },
  HIJ: { en: 'Hiroshima', ja: '広島' },
  OKJ: { en: 'Okayama', ja: '岡山' },
  KMQ: { en: 'Komatsu', ja: '小松' },
  TOY: { en: 'Toyama', ja: '富山' },
  AOJ: { en: 'Aomori', ja: '青森' },
  AXT: { en: 'Akita', ja: '秋田' },
  HKD: { en: 'Hakodate', ja: '函館' },
  MMJ: { en: 'Matsumoto', ja: '松本' },
  MYJ: { en: 'Matsuyama', ja: '松山' },
  TAK: { en: 'Takamatsu', ja: '高松' },
  KMI: { en: 'Miyazaki', ja: '宮崎' },
  KOZ: { en: 'Kozushima', ja: '神津島' },
  ASJ: { en: 'Amami', ja: '奄美' },
  OBO: { en: 'Obihiro', ja: '帯広' },
  TKS: { en: 'Tokushima', ja: '徳島' },
  TTJ: { en: 'Tottori', ja: '鳥取' },
  UBJ: { en: 'Ube', ja: '宇部' },
  YGJ: { en: 'Yonago', ja: '米子' },
  IZO: { en: 'Izumo', ja: '出雲' },

  // Asia
  ICN: { en: 'Seoul', ja: 'ソウル' },
  GMP: { en: 'Seoul', ja: 'ソウル' },
  TPE: { en: 'Taipei', ja: '台北' },
  SIN: { en: 'Singapore', ja: 'シンガポール' },
  PVG: { en: 'Shanghai', ja: '上海' },
  PEK: { en: 'Beijing', ja: '北京' },
  HKG: { en: 'Hong Kong', ja: '香港' },
  BKK: { en: 'Bangkok', ja: 'バンコク' },

  // Long-haul / leisure
  JFK: { en: 'New York', ja: 'ニューヨーク' },
  LHR: { en: 'London', ja: 'ロンドン' },
  CDG: { en: 'Paris', ja: 'パリ' },
  GUM: { en: 'Guam', ja: 'グアム' },
  HNL: { en: 'Honolulu', ja: 'ホノルル' },
  LAX: { en: 'Los Angeles', ja: 'ロサンゼルス' },
  SFO: { en: 'San Francisco', ja: 'サンフランシスコ' },
  SEA: { en: 'Seattle', ja: 'シアトル' },
  ORD: { en: 'Chicago', ja: 'シカゴ' },
  YVR: { en: 'Vancouver', ja: 'バンクーバー' },
  SYD: { en: 'Sydney', ja: 'シドニー' },

  // English-only entry: Japanese name is intentionally not invented.
  BZN: { en: 'Bozeman', ja: null },
}

/**
 * Returns the localized display name for an IATA code.
 * - Japanese: uses `ja` when present, otherwise falls back to `en`.
 * - Unknown/empty codes return null so callers keep the raw code/name instead
 *   of inventing a translation.
 */
export function airportDisplayName(
  code: string | null | undefined,
  language: BoardLanguage,
): string | null {
  if (!code) return null
  const normalized = code.trim().toUpperCase()
  if (normalized === '') return null
  if (!Object.prototype.hasOwnProperty.call(AIRPORT_DISPLAY_NAMES, normalized)) {
    return null
  }
  const entry = AIRPORT_DISPLAY_NAMES[normalized]
  if (language === 'ja' && entry.ja !== null) return entry.ja
  return entry.en
}

/**
 * Returns the localized airport display name for a record, preferring the
 * source-provided localized name fields for the active language and falling
 * back to the built-in code lookup (or null for unknown codes).
 */
export function airportDisplayNameForRecord(
  code: string | null | undefined,
  language: BoardLanguage,
  nameJa?: string | null,
  nameEn?: string | null,
): string | null {
  const preferred = language === 'ja' ? nameJa : nameEn
  if (typeof preferred === 'string') {
    const trimmed = preferred.trim()
    if (trimmed !== '') return trimmed
  }
  return airportDisplayName(code, language)
}
