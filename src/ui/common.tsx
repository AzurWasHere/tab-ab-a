import { useState } from 'react'
import { STRINGS } from '../i18n'
import { formatDate, isISODate, money, type Lang } from '../lib/format'
import { UserError } from '../lib/model'
import { act, SaveError, useSettings, type Msg } from '../lib/store'

export function translate(lang: Lang, key: string, params: Record<string, string | number> = {}): string {
  const s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key
  return s.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = params[k]
    if (typeof v === 'string' && isISODate(v)) return formatDate(v, lang)
    return v === undefined ? '' : String(v)
  })
}

export function useT() {
  const { lang } = useSettings()
  return {
    lang,
    t: (key: string, params?: Record<string, string | number>) => translate(lang, key, params),
    m: (cents: number, cur?: string) => money(cents, lang, cur),
    d: (date: string) => formatDate(date, lang),
  }
}

export function errText(lang: Lang, err: unknown): string {
  if (err instanceof UserError) return (err.where ? err.where + ': ' : '') + translate(lang, err.key, err.params)
  if (err instanceof SaveError) return translate(lang, 'err.save')
  console.error(err)
  return translate(lang, 'err.unexpected')
}

/** Run a change; returns true on success, or shows the error. */
export function useRun() {
  const { lang } = useSettings()
  const [error, setError] = useState('')
  const run = <T,>(msg: Msg, fn: Parameters<typeof act<T>>[1]): boolean => {
    try {
      act(msg, fn)
      setError('')
      return true
    } catch (err) {
      setError(errText(lang, err))
      return false
    }
  }
  return { error, setError, run }
}

/** Error region read out by screen readers when it changes. */
export const Alert = ({ text }: { text: string }) => (
  <p role="alert" className={text ? 'error' : 'error empty'}>
    {text}
  </p>
)

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
