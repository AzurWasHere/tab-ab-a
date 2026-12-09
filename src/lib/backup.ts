// Backup files: write, and read back with full checks so a bad file changes nothing.
import { isISODate } from './format'
import {
  checkCurrency, checkExpense, checkName, checkPayment, FAR_FUTURE, OTHER, UserError,
  type Data, type ExpenseData, type Group, type Split,
} from './model'

export type Backup = { kind: 'all' | 'group'; groups: Group[] }

export const backupText = (kind: Backup['kind'], groups: Group[]) =>
  JSON.stringify({ app: 'tab', version: 1, kind, saved: new Date().toISOString(), groups }, null, 1)

const bad = (): never => {
  throw new UserError('err.file.shape')
}
const str = (v: unknown) => (typeof v === 'string' ? v : bad())
const num = (v: unknown) => (typeof v === 'number' ? v : bad())
const arr = (v: unknown) => (Array.isArray(v) ? v : bad())
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : bad())
const rec = (v: unknown) => Object.fromEntries(Object.entries(obj(v)).map(([k, x]) => [k, num(x)]))
const date = (v: unknown) => (isISODate(str(v)) ? (v as string) : bad())
const opt = <T,>(v: unknown, f: (v: unknown) => T) => (v === undefined ? undefined : f(v))

function expData(v: unknown): ExpenseData {
  const o = obj(v)
  const s = obj(o.split)
  let split: Split
  if (s.mode === 'even') split = { mode: 'even', people: arr(s.people).map(str) }
  else if (s.mode === 'exact' || s.mode === 'percent' || s.mode === 'parts') split = { mode: s.mode, shares: rec(s.shares) }
  else if (s.mode === 'receipt')
    split = {
      mode: 'receipt',
      lines: arr(s.lines).map((l) => {
        const x = obj(l)
        return { name: str(x.name), price: num(x.price), people: arr(x.people).map(str) }
      }),
      tax: num(s.tax),
      tip: num(s.tip),
    }
  else return bad()
  const out: ExpenseData = { desc: str(o.desc), cat: str(o.cat), cur: str(o.cur), amount: num(o.amount), paid: rec(o.paid), split }
  if (o.rate !== undefined) out.rate = num(o.rate)
  return out
}

const unique = (ids: string[]) => {
  if (new Set(ids).size !== ids.length) throw new UserError('err.file.dupId')
}

/** Rebuild a group from untrusted JSON, checking every rule the app enforces. */
function readGroup(v: unknown): Group {
  const o = obj(v)
  const name = str(o.name)
  try {
    const g: Group = {
      id: str(o.id),
      name,
      cur: str(o.cur),
      people: arr(o.people).map((p) => {
        const x = obj(p)
        return { id: str(x.id), name: str(x.name), ...(x.left !== undefined && { left: date(x.left) }) }
      }),
      cats: arr(o.cats).map((c) => ({ id: str(obj(c).id), name: str(obj(c).name) })),
      expenses: [],
      payments: arr(o.payments).map((p) => {
        const x = obj(p)
        return { id: str(x.id), from: str(x.from), to: str(x.to), amount: num(x.amount), date: date(x.date) }
      }),
      series: arr(o.series).map((s) => {
        const x = obj(s)
        const freq = x.freq === 'week' || x.freq === 'month' ? x.freq : bad()
        return { id: str(x.id), freq, start: date(x.start), until: opt(x.until, date), skip: arr(x.skip).map(date), tpl: expData(x.tpl) }
      }),
    }
    g.expenses = arr(o.expenses).map((e) => {
      const x = obj(e)
      const sr = opt(x.series, (s) => ({ id: str(obj(s).id), occ: date(obj(s).occ) }))
      return { ...expData(x), id: str(x.id), date: date(x.date), ...(sr && { series: sr }) }
    })
    checkName(g.name, [], 'group')
    checkCurrency(g.cur)
    g.people.forEach((p, i) => checkName(p.name, g.people.slice(0, i).map((x) => x.name), 'person'))
    g.cats.forEach((c, i) => checkName(c.name, g.cats.slice(0, i).map((x) => x.name), 'cat'))
    if (!g.cats.some((c) => c.id === OTHER)) throw new UserError('err.file.noOther')
    ;[g.people, g.cats, g.expenses, g.payments, g.series].forEach((l) => unique(l.map((x) => x.id)))
    for (const s of g.series) checkExpense(g, s.tpl, s.start, s.until ?? FAR_FUTURE)
    for (const e of g.expenses) {
      if (e.series && !g.series.some((s) => s.id === e.series!.id)) throw new UserError('err.file.shape')
      checkExpense(g, e, e.date)
    }
    g.payments.forEach((p) => checkPayment(g, p))
    return g
  } catch (err) {
    if (err instanceof UserError) err.where = name
    throw err
  }
}

/** Parse a backup file. Throws UserError explaining what is wrong. */
export function readBackup(text: string): Backup {
  let j: unknown
  try {
    j = JSON.parse(text)
  } catch {
    throw new UserError('err.file.json')
  }
  const o = j && typeof j === 'object' ? (j as Record<string, unknown>) : {}
  if (o.app !== 'tab') throw new UserError('err.file.notTab')
  if (o.version !== 1) throw new UserError('err.file.version')
  if (o.kind !== 'all' && o.kind !== 'group') throw new UserError('err.file.notTab')
  const groups = arr(o.groups).map(readGroup)
  if (o.kind === 'group' && groups.length !== 1) throw new UserError('err.file.shape')
  groups.forEach((g, i) => checkName(g.name, groups.slice(0, i).map((x) => x.name), 'group'))
  return { kind: o.kind, groups }
}

/** Name for "keep both": "Trip (2)", "Trip (3)", ... */
export function freeName(d: Data, name: string): string {
  const taken = new Set(d.groups.map((g) => g.name.toLowerCase()))
  for (let n = 2; ; n++) if (!taken.has(`${name} (${n})`.toLowerCase())) return `${name} (${n})`
}
