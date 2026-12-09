// App state kept in localStorage: data, undo/redo stacks and the change history.
// Other windows pick up changes through the "storage" event.
import { useSyncExternalStore } from 'react'
import { todayISO, type Lang } from './format'
import { materialize, type Data } from './model'

export type Msg = [key: string, params?: Record<string, string | number>]
type Step = { data: Data; msg: Msg }
export type LogEntry = { t: number; msg: Msg; kind?: 'undo' | 'redo' }
export type State = { data: Data; past: Step[]; future: Step[]; log: LogEntry[] }

const KEY = 'tab-data-v1'
const UNDO_LIMIT = 50
const LOG_LIMIT = 1000
const empty = (): State => ({ data: { groups: [] }, past: [], future: [], log: [] })

let state = load()
let today = todayISO()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as State) : empty()
  } catch {
    return empty()
  }
}

/** Write to localStorage. If full, drop the oldest undo steps and history until it fits. */
function persist(next: State): boolean {
  for (;;) {
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
      state = next
      emit()
      return true
    } catch {
      if (next.past.length) next = { ...next, past: next.past.slice(1) }
      else if (next.log.length > 20) next = { ...next, log: next.log.slice(0, next.log.length >> 1) }
      else return false
    }
  }
}

export class SaveError extends Error {}

/** Apply a change to a copy of the data. Throws UserError from `fn`, or SaveError if storage is full. */
export function act<T>(msg: Msg, fn: (d: Data) => T): T {
  const draft = structuredClone(state.data)
  const result = fn(draft)
  const ok = persist({
    data: materialize(draft, todayISO()),
    past: [...state.past, { data: state.data, msg }].slice(-UNDO_LIMIT),
    future: [],
    log: [{ t: Date.now(), msg }, ...state.log].slice(0, LOG_LIMIT),
  })
  if (!ok) throw new SaveError()
  return result
}

function move(kind: 'undo' | 'redo') {
  const [from, to] = kind === 'undo' ? [state.past, state.future] : [state.future, state.past]
  const step = from.at(-1)
  if (!step) return
  persist({
    data: materialize(step.data, todayISO()),
    [kind === 'undo' ? 'past' : 'future']: from.slice(0, -1),
    [kind === 'undo' ? 'future' : 'past']: [...to, { data: state.data, msg: step.msg }],
    log: [{ t: Date.now(), msg: step.msg, kind }, ...state.log].slice(0, LOG_LIMIT),
  } as State)
}
export const undo = () => move('undo')
export const redo = () => move('redo')

/** Add repeating copies that have become due (on start and when the day changes). */
function catchUp() {
  today = todayISO()
  const data = materialize(state.data, today)
  if (data === state.data) return
  const n = data.groups.reduce((a, g) => a + g.expenses.length, 0) - state.data.groups.reduce((a, g) => a + g.expenses.length, 0)
  persist({ ...state, data, log: [{ t: Date.now(), msg: ['log.due', { n }] as Msg }, ...state.log].slice(0, LOG_LIMIT) })
}

export const useStore = () => useSyncExternalStore(subscribe, () => state)
function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

// ---------- settings (not part of undo) ----------

export type Theme = 'system' | 'light' | 'dark'
export type Settings = { lang: Lang; theme: Theme; group?: string }
const SKEY = 'tab-settings-v1'
const loadSettings = (): Settings => {
  const fallback: Settings = { lang: navigator.language.startsWith('es') ? 'es' : 'en', theme: 'system' }
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(SKEY) ?? '{}') }
  } catch {
    return fallback
  }
}
let settings = loadSettings()
export function setSettings(s: Partial<Settings>) {
  settings = { ...settings, ...s }
  try {
    localStorage.setItem(SKEY, JSON.stringify(settings))
  } catch {
    // settings are a convenience; keep working in memory
  }
  emit()
}
export const useSettings = () => useSyncExternalStore(subscribe, () => settings)

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) state = load()
    if (e.key === SKEY) settings = loadSettings()
    emit()
  })
  catchUp()
  setInterval(() => todayISO() !== today && catchUp(), 30_000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && catchUp())
}
