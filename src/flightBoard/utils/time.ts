export const MISSING_VALUE = '—'
export const JST_TIME_ZONE = 'Asia/Tokyo'

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date
}

const jstTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: JST_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const jstDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: JST_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Formats an ISO timestamp as `HH:mm` in Asia/Tokyo. Missing/invalid -> `—`. */
export function formatJstTime(iso: string | null | undefined): string {
  const date = parseDate(iso)
  if (!date) return MISSING_VALUE
  const parts = jstTimeFormatter.formatToParts(date)
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`
}

/** Formats an ISO timestamp as `YYYY-MM-DD` in Asia/Tokyo. Missing/invalid -> `—`. */
export function formatJstDate(iso: string | null | undefined): string {
  const date = parseDate(iso)
  if (!date) return MISSING_VALUE
  const parts = jstDateFormatter.formatToParts(date)
  const year = parts.find((part) => part.type === 'year')?.value ?? ''
  const month = parts.find((part) => part.type === 'month')?.value ?? ''
  const day = parts.find((part) => part.type === 'day')?.value ?? ''
  if (!year || !month || !day) return MISSING_VALUE
  return `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
}

/**
 * Formats an ISO timestamp as `YYYY年M月D日 HH:mm` in Asia/Tokyo.
 * Missing/invalid -> `—`.
 */
export function formatJstJapaneseDateTime(
  iso: string | null | undefined,
): string {
  const datePart = formatJstDate(iso)
  const timePart = formatJstTime(iso)
  if (datePart === MISSING_VALUE || timePart === MISSING_VALUE) {
    return MISSING_VALUE
  }
  const [year, month, day] = datePart.split('-')
  return `${year}年${Number(month)}月${Number(day)}日 ${timePart}`
}

/**
 * Difference in whole minutes from `a` to `b` (`b - a`).
 * Returns null when either value is missing or invalid.
 */
export function minutesBetween(
  a: string | null | undefined,
  b: string | null | undefined,
): number | null {
  const start = parseDate(a)
  const end = parseDate(b)
  if (!start || !end) return null
  return Math.round((end.getTime() - start.getTime()) / 60000)
}

export function nowIso(): string {
  return new Date().toISOString()
}
