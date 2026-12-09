import { describe, expect, it } from 'vitest'
import { backupText, readBackup } from './backup'
import { formatFixed, parseDate, parseFixed } from './format'
import * as M from './model'
import { zip } from './xlsx'

function setup(cur = 'USD') {
  const d: M.Data = { groups: [] }
  const gid = M.addGroup(d, 'Trip', cur, ['Food', 'Other'])
  for (const n of ['Cy', 'bob', 'Ann']) M.addPerson(d, gid, n)
  const g = M.group(d, gid)
  const [cy, bob, ann] = g.people.map((p) => p.id)
  return { d, gid, g, ann, bob, cy }
}
const base = (paid: Record<string, number>, amount: number, split: M.Split): M.ExpenseData => ({
  desc: 'x', cat: M.OTHER, cur: 'USD', amount, paid, split,
})

describe('format', () => {
  it('parses and formats by language', () => {
    expect(parseFixed('1,234.56', 'en', 2)).toBe(123456)
    expect(parseFixed('1.234,56', 'es', 2)).toBe(123456)
    expect(parseFixed('1234,5', 'es', 2)).toBe(123450)
    for (const bad of ['1.234', 'abc', '-5', '1,2,3', '12.345', '1.5e3', ''])
      expect(parseFixed(bad, 'en', 2), bad).toBeNull()
    expect(parseFixed('1,085', 'es', 6)).toBe(1085000)
    expect(parseFixed('2', 'es', 0)).toBe(2)
    expect(parseFixed('2,5', 'es', 0)).toBeNull()
    expect(formatFixed(123456, 'es', 2)).toBe('1.234,56')
    expect(formatFixed(5, 'en', 2)).toBe('0.05')
    expect(formatFixed(-123456789, 'en', 2)).toBe('-1,234,567.89')
    expect(parseDate('31/12/2026', 'es')).toBe('2026-12-31')
    expect(parseDate('12/31/2026', 'en')).toBe('2026-12-31')
    expect(parseDate('31/02/2026', 'es')).toBeNull()
  })
})

describe('penny rule', () => {
  it('even split gives leftover cents alphabetically by name', () => {
    const { g, ann, bob, cy } = setup()
    expect(M.shares(g, base({ [ann]: 100 }, 100, { mode: 'even', people: [cy, bob, ann] }))).toEqual({ [ann]: 34, [bob]: 33, [cy]: 33 })
  })
  it('percent and parts', () => {
    const { g, ann, bob, cy } = setup()
    expect(M.shares(g, base({ [ann]: 1001 }, 1001, { mode: 'percent', shares: { [ann]: 3333, [bob]: 3333, [cy]: 3334 } })))
      .toEqual({ [ann]: 334, [bob]: 334, [cy]: 333 })
    expect(M.shares(g, base({ [ann]: 1000 }, 1000, { mode: 'parts', shares: { [ann]: 2, [bob]: 1 } }))).toEqual({ [ann]: 667, [bob]: 333 })
  })
  it('receipt shares tax and tip by line totals', () => {
    const { g, ann, bob } = setup()
    const e = base({ [bob]: 1801 }, 1801, {
      mode: 'receipt', tax: 100, tip: 200,
      lines: [{ name: 'Pizza', price: 1000, people: [ann, bob] }, { name: 'Beer', price: 501, people: [bob] }],
    })
    expect(M.shares(g, e)).toEqual({ [ann]: 601, [bob]: 1200 })
  })
  it('converts currencies keeping totals exact', () => {
    const { g, ann, bob, cy } = setup()
    const e = { ...base({ [bob]: 1000 }, 1000, { mode: 'even', people: [ann, bob, cy] }), cur: 'EUR', rate: 1085000 }
    const h = M.inHome(g, e)
    expect(h.total).toBe(1085)
    expect(h.owed).toEqual({ [ann]: 363, [bob]: 361, [cy]: 361 })
    expect(h.paid).toEqual({ [bob]: 1085 })
    expect(M.convertTotal(1, 500000)).toBe(1) // half a cent rounds up
  })
  it('totals always add up', () => {
    const { g, ann, bob, cy } = setup()
    for (let amount = 1; amount < 400; amount += 7)
      for (const rate of [1, 333333, 1085000, 987654321]) {
        const e = { ...base({ [ann]: amount }, amount, { mode: 'parts', shares: { [ann]: 3, [bob]: 5, [cy]: 7 } }), cur: 'EUR', rate }
        const h = M.inHome(g, e)
        expect(M.sum(h.owed)).toBe(h.total)
        expect(M.sum(h.paid)).toBe(h.total)
      }
  })
})

describe('balances and settling', () => {
  it('settles biggest debtor to biggest creditor', () => {
    const { d, gid, ann, bob, cy } = setup()
    M.addExpense(d, gid, base({ [ann]: 3000 }, 3000, { mode: 'exact', shares: { [bob]: 1000, [cy]: 2000 } }), '2026-01-01', undefined)
    const g = M.group(d, gid)
    expect(M.settle(g)).toEqual([{ from: cy, to: ann, amount: 2000 }, { from: bob, to: ann, amount: 1000 }])
    M.addPayment(d, gid, { from: cy, to: ann, amount: 2000, date: '2026-01-02' })
    expect(M.balances(g)).toEqual({ [ann]: 1000, [bob]: -1000, [cy]: 0 })
  })
})

describe('validation', () => {
  it('rejects bad expenses', () => {
    const { d, gid, ann, bob } = setup()
    const add = (e: M.ExpenseData) => () => M.addExpense(d, gid, e, '2026-01-01', undefined)
    expect(add(base({ [ann]: 100 }, 100, { mode: 'exact', shares: { [ann]: 50, [bob]: 49 } }))).toThrow('err.exactSum')
    expect(add(base({ [ann]: 99 }, 100, { mode: 'even', people: [ann] }))).toThrow('err.paidSum')
    expect(add(base({ [ann]: 0 }, 0, { mode: 'even', people: [ann] }))).toThrow('err.amount')
    expect(add(base({ [ann]: 100 }, 100, { mode: 'percent', shares: { [ann]: 5000 } }))).toThrow('err.percentSum')
  })
  it('people', () => {
    const { d, gid, ann, bob } = setup()
    expect(() => M.addPerson(d, gid, '  ANN ')).toThrow('err.personTaken')
    expect(() => M.addPerson(d, gid, '   ')).toThrow('err.personBlank')
    M.addExpense(d, gid, base({ [ann]: 100 }, 100, { mode: 'even', people: [ann, bob] }), '2026-03-01', undefined)
    expect(() => M.removePerson(d, gid, bob)).toThrow('err.personInUse')
    expect(() => M.setLeft(d, gid, bob, '2026-02-01')).toThrow('err.leftHasLater')
    M.setLeft(d, gid, bob, '2026-03-01')
    expect(() => M.addExpense(d, gid, base({ [ann]: 100 }, 100, { mode: 'even', people: [bob] }), '2026-03-02', undefined)).toThrow('err.leftBefore')
  })
})

describe('repeating', () => {
  it('monthly uses last day of short months', () => {
    expect([0, 1, 2, 13].map((k) => M.occurrence('2027-01-31', 'month', k))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2028-02-29'])
  })
  it('materializes, skips deleted copies and splits on edit', () => {
    const { d, gid, ann } = setup()
    const e = base({ [ann]: 100 }, 100, { mode: 'even', people: [ann] })
    M.addExpense(d, gid, e, '2026-01-01', { freq: 'week' })
    let data = M.materialize(d, '2026-01-22')
    let g = data.groups[0]
    expect(g.expenses.map((x) => x.date)).toEqual(['2026-01-01', '2026-01-08', '2026-01-15', '2026-01-22'])
    expect(M.materialize(data, '2026-01-22')).toBe(data)
    M.deleteExpense(data, gid, g.expenses[1].id, 'one')
    data = M.materialize(data, '2026-01-22')
    expect(data.groups[0].expenses).toHaveLength(3)
    M.editExpense(data, gid, data.groups[0].expenses[1].id, { ...e, desc: 'new' }, '2026-01-15', { freq: 'week' }, 'later')
    data = M.materialize(data, '2026-01-29')
    g = data.groups[0]
    expect(g.expenses.map((x) => `${x.date} ${x.desc}`).sort()).toEqual(['2026-01-01 x', '2026-01-15 new', '2026-01-22 new', '2026-01-29 new'])
  })
})

describe('backup', () => {
  it('round-trips and rejects damaged files', () => {
    const { d, gid, ann } = setup()
    M.addExpense(d, gid, base({ [ann]: 100 }, 100, { mode: 'even', people: [ann] }), '2026-01-01', undefined)
    const text = backupText('all', d.groups)
    expect(readBackup(text).groups).toEqual(JSON.parse(JSON.stringify(d.groups)))
    expect(() => readBackup('{oops')).toThrow('err.file.json')
    expect(() => readBackup('{"app":"other"}')).toThrow('err.file.notTab')
    expect(() => readBackup(text.replace('"amount": 100', '"amount": 99'))).toThrow()
  })
})

it('zip has valid structure', () => {
  const z = zip([['a.txt', 'hello']])
  const v = new DataView(z.buffer)
  expect(v.getUint32(0, true)).toBe(0x04034b50)
  expect(v.getUint32(z.length - 22, true)).toBe(0x06054b50)
  expect(v.getUint32(14, true)).toBe(0x3610a686) // crc32("hello")
})
