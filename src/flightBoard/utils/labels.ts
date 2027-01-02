import type { BoardLanguage } from '../hooks/useLanguageCycle'
import type { FlightDirection, FlightSource } from '../types/flight'

export type RouteFilterLabelKey = 'all' | 'domestic' | 'international'
export type RouteTypeKey = 'domestic' | 'international'
export type TimeSubLabelKind = 'estimated' | 'actual'

export interface BoardColumnLabels {
  time: string
  destination: string
  airline: string
  flight: string
  codeshare: string
  terminal: string
  gate: string
  information: string
  scheduled: string
  estimated: string
  origin: string
  remarks: string
  status: string
}

export interface BoardModalFieldLabels {
  flightNumber: string
  airlineName: string
  airlineCode: string
  codeshareText: string
  flightDate: string
  direction: string
  routeType: string
  origin: string
  destination: string
  status: string
  scheduledTime: string
  estimatedTime: string
  actualTime: string
  terminal: string
  gate: string
  aircraftType: string
  remarks: string
  latitude: string
  longitude: string
  altitude: string
  speed: string
  source: string
  fetchedAt: string
  sourceUpdatedAt: string
  flightId: string
}

export interface BoardLabels {
  header: {
    title: string
    subtitle: string
    airportCodeAria: (code: string) => string
    clockAria: (time: string) => string
    clockLabel: string
    back: string
    demoNotice: string
    liveNotice: string
    /** Official Haneda Airport source notice shown instead of liveNotice. */
    officialNotice: string
    lastFetched: (value: string) => string
    sourceUpdated: (value: string) => string
    refresh: string
    refreshDeparture: string
    refreshArrival: string
    refreshing: string
    quotaUsage: (used: number, limit: number) => string
    quotaRemaining: (remaining: number, limit: number) => string
    quotaServerManaged: string
    quotaNextReset: (value: string) => string
    quotaResetBasis: string
    quotaCaveat: string
    demoNoNetwork: string
    quotaBlocked: (remaining: number, needed: number) => string
    cooldownBlocked: (seconds: number) => string
  }
  filters: {
    regionAria: string
    directionGroupAria: string
    directions: Record<FlightDirection, string>
    routeGroupAria: string
    routes: Record<RouteFilterLabelKey, string>
    searchLabel: string
    searchPlaceholder: string
    searchClearAria: string
  }
  table: {
    regionAria: string
    captions: Record<FlightDirection, string>
    columns: BoardColumnLabels
    routes: Record<RouteTypeKey, string>
    timeSub: Record<TimeSubLabelKind, string>
    gateChanged: (from: string) => string
    rowTooltip: string
  }
  screen: {
    errorBannerTitle: string
    errorBannerBody: string
    loadingTitle: string
    loadingBody: string
    errorTitle: string
    errorBody: string
    errorHint: string
    emptyTitle: string
    emptyBody: string
    directionEmptyTitle: Record<FlightDirection, string>
    directionEmptyBody: string
    filterEmptyTitle: string
    filterEmptyBody: string
    resultSummary: (shown: number, total: number) => string
    footer: string
  }
  modal: {
    title: string
    closeAria: string
    fields: BoardModalFieldLabels
    directions: Record<FlightDirection, string>
    routes: Record<RouteTypeKey, string>
    sources: Record<FlightSource, string>
    gateChange: (from: string) => string
  }
}

const EN: BoardLabels = {
  header: {
    title: 'HANEDA AIRPORT',
    subtitle: 'TOKYO INTERNATIONAL AIRPORT',
    airportCodeAria: (code) => `Airport code ${code}`,
    clockAria: (time) => `Current time ${time} JST`,
    clockLabel: 'JST (Japan Standard Time)',
    back: '← Back',
    demoNotice: 'DEMO DISPLAY: Not real flight information',
    liveNotice:
      'Live flights (Aviationstack coverage only — not all flights)',
    officialNotice:
      'Showing flight information from the official Haneda Airport website',
    lastFetched: (value) => `Last fetched: ${value}`,
    sourceUpdated: (value) => `Source updated: ${value}`,
    refresh: 'Refresh',
    refreshDeparture: 'Refresh Departures',
    refreshArrival: 'Refresh Arrivals',
    refreshing: 'Refreshing…',
    quotaUsage: (used, limit) => `Monthly usage: ${used}/${limit}`,
    quotaRemaining: (remaining, limit) =>
      `Remaining: ${remaining}/${limit}`,
    quotaServerManaged: 'Server-managed',
    quotaNextReset: (value) => `Next reset: ${value}`,
    quotaResetBasis: 'Reset basis: 1st of every month (JST)',
    quotaCaveat:
      "May not match Aviationstack's own quota reset date",
    demoNoNetwork: 'DEMO (no network)',
    quotaBlocked: (remaining, needed) =>
      `Cannot refresh: ${remaining} requests remaining (${needed} required per refresh)`,
    cooldownBlocked: (seconds) =>
      `Cooling down. You can refresh again in ${seconds}s`,
  },
  filters: {
    regionAria: 'Display switch and search',
    directionGroupAria: 'Switch between departures and arrivals',
    directions: {
      departure: 'DEPARTURES',
      arrival: 'ARRIVALS',
    },
    routeGroupAria: 'Filter domestic and international flights',
    routes: {
      all: 'ALL',
      domestic: 'DOMESTIC',
      international: 'INTERNATIONAL',
    },
    searchLabel: 'Search',
    searchPlaceholder: 'Flight no., airline, destination, status',
    searchClearAria: 'Clear search',
  },
  table: {
    regionAria: 'Flight list',
    captions: {
      departure: 'Haneda Airport departures',
      arrival: 'Haneda Airport arrivals',
    },
    columns: {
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
    },
    routes: {
      domestic: 'DOMESTIC',
      international: 'INTERNATIONAL',
    },
    timeSub: {
      estimated: 'Estimated',
      actual: 'Actual',
    },
    gateChanged: (from) => `Changed (was ${from})`,
    rowTooltip: 'Click to show flight details',
  },
  screen: {
    errorBannerTitle: 'ERROR: Refresh failed.',
    errorBannerBody: 'Showing previously fetched data.',
    loadingTitle: 'Loading…',
    loadingBody: 'Loading flight information.',
    errorTitle: 'Fetch error',
    errorBody: 'Could not fetch flight information.',
    errorHint: 'Try again with the Refresh button.',
    emptyTitle: 'No flights available',
    emptyBody: 'There is no flight information to display right now.',
    directionEmptyTitle: {
      departure: 'No departures available',
      arrival: 'No arrivals available',
    },
    directionEmptyBody: 'There is no flight information for this direction.',
    filterEmptyTitle: 'No flights match your criteria',
    filterEmptyBody: 'Try changing your search or filter.',
    resultSummary: (shown, total) =>
      `Showing ${shown} of ${total} flights`,
    footer:
      'All times are shown in Japan Standard Time (Asia/Tokyo). Flight status may change.',
  },
  modal: {
    title: 'Flight details',
    closeAria: 'Close',
    fields: {
      flightNumber: 'Flight number',
      airlineName: 'Airline',
      airlineCode: 'Airline code',
      codeshareText: 'Codeshare',
      flightDate: 'Flight date',
      direction: 'Direction',
      routeType: 'Domestic / International',
      origin: 'Origin',
      destination: 'Destination',
      status: 'Status',
      scheduledTime: 'Scheduled (JST)',
      estimatedTime: 'Estimated (JST)',
      actualTime: 'Actual (JST)',
      terminal: 'Terminal',
      gate: 'Gate',
      aircraftType: 'Aircraft',
      remarks: 'Remarks',
      latitude: 'Latitude',
      longitude: 'Longitude',
      altitude: 'Altitude',
      speed: 'Speed',
      source: 'Data source',
      fetchedAt: 'Last fetched (JST)',
      sourceUpdatedAt: 'Source updated (JST)',
      flightId: 'Flight ID',
    },
    directions: {
      departure: 'DEPARTURES',
      arrival: 'ARRIVALS',
    },
    routes: {
      domestic: 'DOMESTIC',
      international: 'INTERNATIONAL',
    },
    sources: {
      demo: 'DEMO (fictional sample data)',
      aviationstack: 'LIVE (via Aviationstack / proxy)',
      'haneda-official': 'LIVE (official Haneda Airport website)',
    },
    gateChange: (from) => `(was: ${from})`,
  },
}

const JA: BoardLabels = {
  header: {
    title: '羽田空港',
    subtitle: '東京国際空港',
    airportCodeAria: (code) => `空港コード ${code}`,
    clockAria: (time) => `現在時刻 ${time} JST`,
    clockLabel: 'JST 日本時間',
    back: '← 戻る',
    demoNotice: 'DEMO表示：実在の運航情報ではありません',
    liveNotice:
      'リアルタイム取得便（Aviationstackの取得範囲のみ・全便を網羅しません）',
    officialNotice: '羽田空港公式サイトの運行情報を表示しています',
    lastFetched: (value) => `最終取得: ${value}`,
    sourceUpdated: (value) => `データ提供元更新: ${value}`,
    refresh: '更新',
    refreshDeparture: '出発を更新',
    refreshArrival: '到着を更新',
    refreshing: '更新中…',
    quotaUsage: (used, limit) => `月間利用回数: ${used}/${limit}回`,
    quotaRemaining: (remaining, limit) => `残り: ${remaining}/${limit}回`,
    quotaServerManaged: 'サーバー管理',
    quotaNextReset: (value) => `次回リセット: ${value}`,
    quotaResetBasis: 'リセット基準: 毎月1日・日本時間',
    quotaCaveat:
      'Aviationstack側の利用枠リセット日とは一致しない場合があります',
    demoNoNetwork: 'DEMO（通信なし）',
    quotaBlocked: (remaining, needed) =>
      `リクエストの残りが${remaining}回のため更新できません（1回の更新に${needed}回必要）`,
    cooldownBlocked: (seconds) =>
      `クールダウン中です。あと${seconds}秒後に更新できます`,
  },
  filters: {
    regionAria: '表示切替と検索',
    directionGroupAria: '出発・到着の切替',
    directions: {
      departure: '出発',
      arrival: '到着',
    },
    routeGroupAria: '国内・国際の絞り込み',
    routes: {
      all: 'すべて',
      domestic: '国内線',
      international: '国際線',
    },
    searchLabel: '検索',
    searchPlaceholder: '便名・航空会社・行先・ステータス',
    searchClearAria: '検索をクリア',
  },
  table: {
    regionAria: '便一覧',
    captions: {
      departure: '羽田空港 出発便一覧',
      arrival: '羽田空港 到着便一覧',
    },
    columns: {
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
    },
    routes: {
      domestic: '国内線',
      international: '国際線',
    },
    timeSub: {
      estimated: '推定',
      actual: '実績',
    },
    gateChanged: (from) => `変更（旧 ${from}）`,
    rowTooltip: 'クリックで便の詳細を表示',
  },
  screen: {
    errorBannerTitle: 'ERROR: 更新に失敗しました。',
    errorBannerBody: '前回取得したデータを表示しています。',
    loadingTitle: '読み込み中…',
    loadingBody: '運航情報を読み込んでいます。',
    errorTitle: '取得エラー',
    errorBody: '運航情報を取得できませんでした。',
    errorHint: '「更新」ボタンで再取得を試してください。',
    emptyTitle: '表示できる便がありません',
    emptyBody: '現在、表示できる運航情報はありません。',
    directionEmptyTitle: {
      departure: '出発便がありません',
      arrival: '到着便がありません',
    },
    directionEmptyBody: 'この方向の運航情報はありません。',
    filterEmptyTitle: '条件に一致する便がありません',
    filterEmptyBody: '検索条件やフィルターを変更してください。',
    resultSummary: (shown, total) =>
      `表示中 ${shown} 件 / 全 ${total} 件`,
    footer:
      '全時刻は日本時間 (Asia/Tokyo) 表示です。運航状況は変更される場合があります。',
  },
  modal: {
    title: '便詳細',
    closeAria: '閉じる',
    fields: {
      flightNumber: '便名',
      airlineName: '航空会社',
      airlineCode: '航空会社コード',
      codeshareText: 'コードシェア便',
      flightDate: '運航日',
      direction: '方向',
      routeType: '国内 / 国際',
      origin: '出発地',
      destination: '到着地',
      status: 'ステータス',
      scheduledTime: '定刻 (JST)',
      estimatedTime: '推定時刻 (JST)',
      actualTime: '実績時刻 (JST)',
      terminal: 'ターミナル',
      gate: '搭乗口',
      aircraftType: '機材',
      remarks: '備考',
      latitude: '緯度',
      longitude: '経度',
      altitude: '高度',
      speed: '速度',
      source: 'データソース',
      fetchedAt: '最終取得 (JST)',
      sourceUpdatedAt: '元データ更新 (JST)',
      flightId: '便ID',
    },
    directions: {
      departure: '出発',
      arrival: '到着',
    },
    routes: {
      domestic: '国内線',
      international: '国際線',
    },
    sources: {
      demo: 'DEMO（架空のサンプルデータ）',
      aviationstack: 'LIVE（Aviationstack / プロキシ経由）',
      'haneda-official': 'LIVE（羽田空港公式サイト）',
    },
    gateChange: (from) => `（旧: ${from}）`,
  },
}

export const BOARD_LABELS: Record<BoardLanguage, BoardLabels> = {
  en: EN,
  ja: JA,
}

/** Returns the label set for the active board language. */
export function getBoardLabels(language: BoardLanguage): BoardLabels {
  return BOARD_LABELS[language] ?? BOARD_LABELS.en
}

/** Formats a time sublabel such as `Actual 12:30` / `実績 12:30`. */
export function formatTimeSubLabel(
  kind: TimeSubLabelKind,
  time: string,
  language: BoardLanguage,
): string {
  const labels = getBoardLabels(language)
  return `${labels.table.timeSub[kind]} ${time}`
}

/** Formats the gate-changed note shown in table rows. */
export function gateChangedLabel(
  from: string,
  language: BoardLanguage,
): string {
  return getBoardLabels(language).table.gateChanged(from)
}

/** Returns the localized route tag (domestic/international). */
export function routeTagLabel(
  route: RouteTypeKey,
  language: BoardLanguage,
): string {
  return getBoardLabels(language).table.routes[route]
}
