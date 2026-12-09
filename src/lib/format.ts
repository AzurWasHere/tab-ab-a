// Locale-aware parsing and formatting of fixed-point numbers and dates.
// All money is integer cents; rates are integer millionths; percentages are integer hundredths.

export type Lang = 'en' | 'es'

const SEP: Record<Lang, { group: string; dec: string }> = {
  en: { group: ',', dec: '.' },
  es: { group: '.', dec: ',' },
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Parse "1.234,56" (es) or "1,234.56" (en) into an integer scaled by 10^decimals. Null if not a valid number. */
export function parseFixed(input: string, lang: Lang, decimals: number): number | null {
  const { group, dec } = SEP[lang]
  const s = input.trim()
  const m =
    decimals > 0
      ? new RegExp(`^(\\d{1,3}(?:${esc(group)}\\d{3})+|\\d+)(?:${esc(dec)}(\\d{1,${decimals}}))?$`).exec(s)
      : /^(\d+)$/.exec(s)
  if (!m) return null
  const whole = m[1].split(group).join('')
  const frac = (m[2] ?? '').padEnd(decimals, '0')
  const n = Number(whole + frac)
  return Number.isSafeInteger(n) ? n : null
}

/** Format an integer scaled by 10^decimals. trim=true drops trailing zeros of the fraction. */
export function formatFixed(n: number, lang: Lang, decimals: number, trim = false): string {
  const { group, dec } = SEP[lang]
  const neg = n < 0
  const digits = String(Math.abs(n)).padStart(decimals + 1, '0')
  const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+(?!\d))/g, group)
  let frac = digits.slice(digits.length - decimals)
  if (trim) frac = frac.replace(/0+$/, '')
  return (neg ? '-' : '') + whole + (frac ? dec + frac : '')
}

export const money = (cents: number, lang: Lang, cur?: string) =>
  formatFixed(cents, lang, 2) + (cur ? ' ' + cur : '')

// Dates are stored as ISO "YYYY-MM-DD" strings (local calendar days, no time zone).

export function isISODate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const [y, mo, d] = [+m[1], +m[2], +m[3]]
  return y >= 1900 && y <= 2200 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo)
}

export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
export const iso = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`

export function todayISO(now = new Date()): string {
  return iso(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

/** en: MM/DD/YYYY, es: DD/MM/YYYY */
export function formatDate(date: string, lang: Lang): string {
  const [y, m, d] = date.split('-')
  return lang === 'es' ? `${d}/${m}/${y}` : `${m}/${d}/${y}`
}

export function parseDate(input: string, lang: Lang): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(input.trim())
  if (!m) return null
  const [a, b, y] = [+m[1], +m[2], +m[3]]
  const out = lang === 'es' ? iso(y, b, a) : iso(y, a, b)
  return isISODate(out) ? out : null
}
