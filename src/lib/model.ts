// Data model, money math, validation and every change the user can make.
// Money is integer cents. Rates are integer millionths (1.085 -> 1085000). Percent is integer hundredths.
import { addDays, daysInMonth, iso, isISODate } from './format'

export type Id = string
export type Person = { id: Id; name: string; left?: string }
export type Category = { id: Id; name: string }
export type Line = { name: string; price: number; people: Id[] }
export type Split =
  | { mode: 'even'; people: Id[] }
  | { mode: 'exact'; shares: Record<Id, number> }
  | { mode: 'percent'; shares: Record<Id, number> }
  | { mode: 'parts'; shares: Record<Id, number> }
  | { mode: 'receipt'; lines: Line[]; tax: number; tip: number }
export type ExpenseData = {
  desc: string
  cat: Id
  cur: string
  rate?: number
  amount: number
  paid: Record<Id, number>
  split: Split
}
export type Expense = ExpenseData & { id: Id; date: string; series?: { id: Id; occ: string } }
export type Freq = 'week' | 'month'
export type Series = { id: Id; freq: Freq; start: string; until?: string; skip: string[]; tpl: ExpenseData }
export type Payment = { id: Id; from: Id; to: Id; amount: number; date: string }
export type Group = {
  id: Id
  name: string
  cur: string
  people: Person[]
  cats: Category[]
  expenses: Expense[]
  payments: Payment[]
  series: Series[]
}
export type Data = { groups: Group[] }

/** Error shown to the user: an i18n key plus values for its placeholders. */
export class UserError extends Error {
  key: string
  params: Record<string, string | number>
  /** Name of the group the problem is in, when loading a file. */
  where?: string
  constructor(key: string, params: Record<string, string | number> = {}) {
    super(key)
    this.key = key
    this.params = params
  }
}

export const OTHER = 'other'
export const newId = () => crypto.randomUUID()
export const clean = (s: string) => s.trim().replace(/\s+/g, ' ')
export const same = (a: string, b: string) => clean(a).toLowerCase() === clean(b).toLowerCase()
export const FAR_FUTURE = '9999-12-31'

// ---------- money math ----------

const collator = new Intl.Collator('en', { sensitivity: 'base' })

/** Ids sorted alphabetically by the person's current name (ties broken by exact name, then id). */
export function alpha(g: Group, ids: Iterable<Id>): Id[] {
  const name = (id: Id) => g.people.find((p) => p.id === id)?.name ?? id
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return [...new Set(ids)].sort((a, b) => collator.compare(name(a), name(b)) || cmp(name(a), name(b)) || cmp(a, b))
}

/** Hand `left` extra cents out one each, in the given order (wrapping if needed). */
function spread(out: Record<Id, number>, left: number, order: Id[]) {
  for (let i = 0; left > 0 && order.length; i++, left--) out[order[i % order.length]]++
}

/** Penny rule: exact share by weight, drop fractions of a cent, leftover cents one each alphabetically. */
export function allocate(g: Group, total: number, weights: Record<Id, number>): Record<Id, number> {
  const ids = alpha(g, Object.keys(weights).filter((id) => weights[id] > 0))
  const W = ids.reduce((s, id) => s + BigInt(weights[id]), 0n)
  const out: Record<Id, number> = {}
  let left = total
  for (const id of ids) {
    out[id] = Number((BigInt(total) * BigInt(weights[id])) / W)
    left -= out[id]
  }
  spread(out, left, ids)
  return out
}

const addInto = (into: Record<Id, number>, from: Record<Id, number>) => {
  for (const [id, v] of Object.entries(from)) into[id] = (into[id] ?? 0) + v
  return into
}
const ones = (ids: Id[]) => Object.fromEntries(ids.map((id) => [id, 1]))
export const sum = (r: Record<Id, number>) => Object.values(r).reduce((a, b) => a + b, 0)

/** Each person's share in the expense's own currency. */
export function shares(g: Group, e: ExpenseData): Record<Id, number> {
  const s = e.split
  switch (s.mode) {
    case 'even':
      return allocate(g, e.amount, ones(s.people))
    case 'exact':
      return { ...s.shares }
    case 'percent':
    case 'parts':
      return allocate(g, e.amount, s.shares)
    case 'receipt': {
      const sub: Record<Id, number> = {}
      for (const l of s.lines) addInto(sub, allocate(g, l.price, ones(l.people)))
      const out = { ...sub }
      addInto(out, allocate(g, s.tax, sub))
      addInto(out, allocate(g, s.tip, sub))
      return out
    }
  }
}

const MICRO = 1_000_000n
/** Convert to home currency, rounding half up. */
export const convertTotal = (cents: number, rate: number) =>
  Number((BigInt(cents) * BigInt(rate) + MICRO / 2n) / MICRO)

/** Convert each part (fractions dropped) so the parts add up to the converted total. */
function convertParts(g: Group, parts: Record<Id, number>, rate: number, total: number) {
  const out: Record<Id, number> = {}
  for (const [id, v] of Object.entries(parts)) out[id] = Number((BigInt(v) * BigInt(rate)) / MICRO)
  spread(out, total - sum(out), alpha(g, Object.keys(parts).filter((id) => parts[id] > 0)))
  return out
}

/** Shares owed, amounts paid and total, all in the group's home currency. */
export function inHome(g: Group, e: ExpenseData) {
  const owed = shares(g, e)
  if (e.cur === g.cur || !e.rate) return { owed, paid: e.paid, total: e.amount }
  const total = convertTotal(e.amount, e.rate)
  return { owed: convertParts(g, owed, e.rate, total), paid: convertParts(g, e.paid, e.rate, total), total }
}

/** Positive: the person is owed money. Negative: the person owes. Home currency. */
export function balances(g: Group): Record<Id, number> {
  const b: Record<Id, number> = Object.fromEntries(g.people.map((p) => [p.id, 0]))
  for (const e of g.expenses) {
    const { owed, paid } = inHome(g, e)
    for (const [id, v] of Object.entries(paid)) b[id] = (b[id] ?? 0) + v
    for (const [id, v] of Object.entries(owed)) b[id] = (b[id] ?? 0) - v
  }
  for (const p of g.payments) {
    b[p.from] = (b[p.from] ?? 0) + p.amount
    b[p.to] = (b[p.to] ?? 0) - p.amount
  }
  return b
}

/** Biggest debtor pays biggest creditor until everyone is even. Ties alphabetically. */
export function settle(g: Group): { from: Id; to: Id; amount: number }[] {
  const b = { ...balances(g) }
  const order = alpha(g, Object.keys(b))
  const pick = (sign: 1 | -1) =>
    order.filter((id) => sign * b[id] > 0).sort((x, y) => sign * (b[y] - b[x]))[0] // stable sort keeps alpha ties
  const out = []
  for (;;) {
    const from = pick(-1)
    const to = pick(1)
    if (!from || !to) break
    const amount = Math.min(-b[from], b[to])
    out.push({ from, to, amount })
    b[from] += amount
    b[to] -= amount
  }
  return out
}

/** Everyone who pays or shares in an expense. */
export function involved(e: ExpenseData): Set<Id> {
  const s = e.split
  const ids = new Set(Object.keys(e.paid))
  if (s.mode === 'even') s.people.forEach((id) => ids.add(id))
  else if (s.mode === 'receipt') s.lines.forEach((l) => l.people.forEach((id) => ids.add(id)))
  else Object.keys(s.shares).forEach((id) => ids.add(id))
  return ids
}

// ---------- repeating expenses ----------

/** Date of the k-th copy (0 = first). Monthly on the 29th-31st uses the last day of shorter months. */
export function occurrence(start: string, freq: Freq, k: number): string {
  if (freq === 'week') return addDays(start, 7 * k)
  const [y, m, d] = start.split('-').map(Number)
  const months = y * 12 + (m - 1) + k
  const ny = Math.floor(months / 12)
  const nm = (months % 12) + 1
  return iso(ny, nm, Math.min(d, daysInMonth(ny, nm)))
}

/** Add every copy due up to today that is not yet in the list. Returns the same object if nothing is due. */
export function materialize(data: Data, today: string): Data {
  let changed = false
  const groups = data.groups.map((g) => {
    const add: Expense[] = []
    for (const s of g.series) {
      const have = new Set(g.expenses.filter((e) => e.series?.id === s.id).map((e) => e.series!.occ))
      const last = s.until && s.until < today ? s.until : today
      for (let k = 0; ; k++) {
        const date = occurrence(s.start, s.freq, k)
        if (date > last) break
        if (!have.has(date) && !s.skip.includes(date))
          add.push({ ...structuredClone(s.tpl), id: `${s.id}@${date}`, date, series: { id: s.id, occ: date } })
      }
    }
    if (!add.length) return g
    changed = true
    return { ...g, expenses: [...g.expenses, ...add] }
  })
  return changed ? { groups } : data
}

// ---------- validation ----------

const isPosInt = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0
const MAX = 1e13 // cents; keeps sums far from float limits

export function checkName(name: string, taken: string[], key: string) {
  if (!clean(name)) throw new UserError(`err.${key}Blank`)
  const hit = taken.find((t) => same(t, name))
  if (hit !== undefined) throw new UserError(`err.${key}Taken`, { name: hit })
}

export const checkCurrency = (cur: string) => {
  if (!/^[A-Z]{3}$/.test(cur)) throw new UserError('err.currency')
}

/**
 * Check an expense (or a repeating template starting on `date` and running until `until`).
 * Throws UserError describing the first problem.
 */
export function checkExpense(g: Group, e: ExpenseData, date: string, until?: string) {
  if (!clean(e.desc)) throw new UserError('err.desc')
  if (!isISODate(date)) throw new UserError('err.date')
  if (until !== undefined && ((until !== FAR_FUTURE && !isISODate(until)) || until < date)) throw new UserError('err.until')
  if (!g.cats.some((c) => c.id === e.cat)) throw new UserError('err.cat')
  checkCurrency(e.cur)
  if (e.cur !== g.cur && !isPosInt(e.rate)) throw new UserError('err.rate')
  if (e.cur === g.cur && e.rate !== undefined) throw new UserError('err.rate')
  if (!isPosInt(e.amount) || e.amount > MAX) throw new UserError('err.amount')
  for (const id of involved(e)) {
    const p = g.people.find((x) => x.id === id)
    if (!p) throw new UserError('err.unknownPerson')
    if (p.left && p.left < date) throw new UserError('err.leftBefore', { name: p.name, date: p.left })
    if (p.left && until !== undefined && p.left < until) throw new UserError('err.leftRepeat', { name: p.name, date: p.left })
  }
  const payers = Object.entries(e.paid)
  if (!payers.length) throw new UserError('err.noPayer')
  if (!payers.every(([, v]) => isPosInt(v))) throw new UserError('err.amount')
  if (sum(e.paid) !== e.amount) throw new UserError('err.paidSum')
  const s = e.split
  const vals = (r: Record<Id, number>) => Object.values(r)
  switch (s.mode) {
    case 'even':
      if (!s.people.length) throw new UserError('err.noSharer')
      break
    case 'exact':
      if (!vals(s.shares).length) throw new UserError('err.noSharer')
      if (!vals(s.shares).every(isPosInt)) throw new UserError('err.amount')
      if (sum(s.shares) !== e.amount) throw new UserError('err.exactSum')
      break
    case 'percent':
      if (!vals(s.shares).length) throw new UserError('err.noSharer')
      if (!vals(s.shares).every(isPosInt)) throw new UserError('err.percent')
      if (sum(s.shares) !== 10000) throw new UserError('err.percentSum')
      break
    case 'parts':
      if (!vals(s.shares).length) throw new UserError('err.noSharer')
      if (!vals(s.shares).every(isPosInt)) throw new UserError('err.parts')
      break
    case 'receipt':
      if (!s.lines.length) throw new UserError('err.noLines')
      for (const l of s.lines) {
        if (!clean(l.name)) throw new UserError('err.lineName')
        if (!isPosInt(l.price)) throw new UserError('err.amount')
        if (!l.people.length) throw new UserError('err.lineSharer', { line: clean(l.name) })
      }
      if (![s.tax, s.tip].every((v) => Number.isSafeInteger(v) && v >= 0)) throw new UserError('err.amount')
      if (s.lines.reduce((a, l) => a + l.price, 0) + s.tax + s.tip !== e.amount) throw new UserError('err.receiptSum')
      break
    default:
      throw new UserError('err.split')
  }
}

export function checkPayment(g: Group, p: Omit<Payment, 'id'>) {
  if (!g.people.some((x) => x.id === p.from) || !g.people.some((x) => x.id === p.to)) throw new UserError('err.unknownPerson')
  if (p.from === p.to) throw new UserError('err.samePerson')
  if (!isPosInt(p.amount) || p.amount > MAX) throw new UserError('err.amount')
  if (!isISODate(p.date)) throw new UserError('err.date')
}

// ---------- changes (each mutates a draft copy of Data; store.ts handles undo and saving) ----------

export function group(d: Data, gid: Id): Group {
  const g = d.groups.find((x) => x.id === gid)
  if (!g) throw new UserError('err.noGroup')
  return g
}

export function addGroup(d: Data, name: string, cur: string, catNames: string[]): Id {
  checkName(name, d.groups.map((g) => g.name), 'group')
  checkCurrency(cur)
  const id = newId()
  const cats = catNames.map((n, i) => ({ id: i === catNames.length - 1 ? OTHER : newId(), name: n }))
  d.groups.push({ id, name: clean(name), cur, people: [], cats, expenses: [], payments: [], series: [] })
  return id
}

export function editGroup(d: Data, gid: Id, name: string, cur: string) {
  const g = group(d, gid)
  checkName(name, d.groups.filter((x) => x !== g).map((x) => x.name), 'group')
  checkCurrency(cur)
  if (cur !== g.cur && (g.expenses.length || g.series.length || g.payments.length)) throw new UserError('err.curLocked')
  g.name = clean(name)
  g.cur = cur
}

export const deleteGroup = (d: Data, gid: Id) => {
  d.groups = d.groups.filter((g) => g.id !== gid)
}

export function addPerson(d: Data, gid: Id, name: string) {
  const g = group(d, gid)
  checkName(name, g.people.map((p) => p.name), 'person')
  g.people.push({ id: newId(), name: clean(name) })
}

const person = (g: Group, pid: Id) => {
  const p = g.people.find((x) => x.id === pid)
  if (!p) throw new UserError('err.unknownPerson')
  return p
}

export function renamePerson(d: Data, gid: Id, pid: Id, name: string) {
  const g = group(d, gid)
  const p = person(g, pid)
  checkName(name, g.people.filter((x) => x !== p).map((x) => x.name), 'person')
  p.name = clean(name)
}

export function setLeft(d: Data, gid: Id, pid: Id, date: string | undefined) {
  const g = group(d, gid)
  const p = person(g, pid)
  if (date !== undefined) {
    if (!isISODate(date)) throw new UserError('err.date')
    const later = g.expenses.filter((e) => e.date > date && involved(e).has(pid)).length
    if (later) throw new UserError('err.leftHasLater', { name: p.name, n: later })
    if (g.series.some((s) => (s.until ?? FAR_FUTURE) > date && involved(s.tpl).has(pid)))
      throw new UserError('err.leftHasSeries', { name: p.name })
  }
  p.left = date
}

export function removePerson(d: Data, gid: Id, pid: Id) {
  const g = group(d, gid)
  const p = person(g, pid)
  const ex = g.expenses.filter((e) => involved(e).has(pid)).length + g.series.filter((s) => involved(s.tpl).has(pid)).length
  const pay = g.payments.filter((x) => x.from === pid || x.to === pid).length
  if (ex || pay) throw new UserError('err.personInUse', { name: p.name, ex, pay })
  g.people = g.people.filter((x) => x !== p)
}

export function addCategory(d: Data, gid: Id, name: string) {
  const g = group(d, gid)
  checkName(name, g.cats.map((c) => c.name), 'cat')
  g.cats.push({ id: newId(), name: clean(name) })
}

export function renameCategory(d: Data, gid: Id, cid: Id, name: string) {
  const g = group(d, gid)
  const c = g.cats.find((x) => x.id === cid)
  if (!c) throw new UserError('err.cat')
  checkName(name, g.cats.filter((x) => x !== c).map((x) => x.name), 'cat')
  c.name = clean(name)
}

export function deleteCategory(d: Data, gid: Id, cid: Id) {
  const g = group(d, gid)
  if (cid === OTHER) throw new UserError('err.otherCat')
  g.cats = g.cats.filter((c) => c.id !== cid)
  for (const e of [...g.expenses, ...g.series.map((s) => s.tpl)]) if (e.cat === cid) e.cat = OTHER
}

export type Repeat = { freq: Freq; until?: string } | undefined
const normalize = (e: ExpenseData): ExpenseData => ({ ...e, desc: clean(e.desc) })

/** New expense, or a new repeating series when `repeat` is set. */
export function addExpense(d: Data, gid: Id, e: ExpenseData, date: string, repeat: Repeat) {
  const g = group(d, gid)
  checkExpense(g, e, date, repeat ? (repeat.until ?? FAR_FUTURE) : undefined)
  if (repeat) g.series.push({ id: newId(), freq: repeat.freq, start: date, until: repeat.until, skip: [], tpl: normalize(e) })
  else g.expenses.push({ ...normalize(e), id: newId(), date })
}

/** End a series just before `occ`, dropping its copies from `occ` on. */
function cutSeries(g: Group, sid: Id, occ: string) {
  const s = g.series.find((x) => x.id === sid)!
  g.expenses = g.expenses.filter((e) => !(e.series?.id === sid && e.series.occ >= occ))
  s.until = addDays(occ, -1)
  if (s.until < s.start) g.series = g.series.filter((x) => x !== s)
}

export type Scope = 'one' | 'later'

export function editExpense(d: Data, gid: Id, id: Id, e: ExpenseData, date: string, repeat: Repeat, scope: Scope) {
  const g = group(d, gid)
  const old = g.expenses.find((x) => x.id === id)
  if (!old) throw new UserError('err.noExpense')
  if (old.series && scope === 'one') {
    checkExpense(g, e, date)
    Object.assign(old, normalize(e), { date })
    if (e.rate === undefined) delete old.rate
    return
  }
  if (old.series) cutSeries(g, old.series.id, old.series.occ)
  else g.expenses = g.expenses.filter((x) => x !== old)
  addExpense(d, gid, e, date, repeat)
}

export function deleteExpense(d: Data, gid: Id, id: Id, scope: Scope) {
  const g = group(d, gid)
  const e = g.expenses.find((x) => x.id === id)
  if (!e) throw new UserError('err.noExpense')
  if (e.series && scope === 'later') return cutSeries(g, e.series.id, e.series.occ)
  if (e.series) g.series.find((s) => s.id === e.series!.id)?.skip.push(e.series.occ)
  g.expenses = g.expenses.filter((x) => x !== e)
}

export function addPayment(d: Data, gid: Id, p: Omit<Payment, 'id'>) {
  const g = group(d, gid)
  checkPayment(g, p)
  g.payments.push({ ...p, id: newId() })
}

export function deletePayment(d: Data, gid: Id, id: Id) {
  const g = group(d, gid)
  g.payments = g.payments.filter((p) => p.id !== id)
}
