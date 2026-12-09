import { useState, type FormEvent } from 'react'
import { formatFixed, parseDate, parseFixed, todayISO } from '../lib/format'
import * as M from '../lib/model'
import { ask } from './Ask'
import { Alert, errText, useRun, useT } from './common'

type Mode = M.Split['mode']
const MODES: Mode[] = ['even', 'exact', 'percent', 'parts', 'receipt']
type LineF = { name: string; price: string; people: M.Id[] }
type Form = {
  desc: string; date: string; cat: M.Id; cur: string; rate: string; mode: Mode; amount: string
  multi: boolean; payer: M.Id; paid: Record<M.Id, string>
  even: M.Id[]; vals: Record<M.Id, string>
  lines: LineF[]; tax: string; tip: string
  repeat: '' | M.Freq; until: string
}

const toggle = (list: M.Id[], id: M.Id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
const mapVals = (r: Record<M.Id, number>, f: (v: number) => string) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, f(v)]))

export function ExpenseForm({ g, editing, onDone }: { g: M.Group; editing?: M.Expense; onDone: () => void }) {
  const { t, lang, m, d } = useT()
  const { error, setError, run } = useRun()
  const money = (c: number) => formatFixed(c, lang, 2)
  const series = editing?.series && g.series.find((s) => s.id === editing.series!.id)

  const [f, setF] = useState<Form>(() => {
    const active = g.people.filter((p) => !p.left || p.left >= todayISO()).map((p) => p.id)
    if (!editing)
      return {
        desc: '', date: d(todayISO()), cat: g.cats[0]?.id ?? M.OTHER, cur: g.cur, rate: '', mode: 'even', amount: '',
        multi: false, payer: active[0] ?? '', paid: {}, even: active, vals: {},
        lines: [{ name: '', price: '', people: active }], tax: '', tip: '', repeat: '', until: '',
      }
    const e = editing
    const s = e.split
    const payers = Object.keys(e.paid)
    return {
      desc: e.desc, date: d(e.date), cat: e.cat, cur: e.cur, rate: e.rate ? formatFixed(e.rate, lang, 6, true) : '',
      mode: s.mode, amount: money(e.amount),
      multi: payers.length > 1, payer: payers[0], paid: mapVals(e.paid, money),
      even: s.mode === 'even' ? s.people : active,
      vals: s.mode === 'exact' ? mapVals(s.shares, money) : s.mode === 'percent' ? mapVals(s.shares, (v) => formatFixed(v, lang, 2, true)) : s.mode === 'parts' ? mapVals(s.shares, String) : {},
      lines: s.mode === 'receipt' ? s.lines.map((l) => ({ name: l.name, price: money(l.price), people: l.people })) : [{ name: '', price: '', people: active }],
      tax: s.mode === 'receipt' ? money(s.tax) : '', tip: s.mode === 'receipt' ? money(s.tip) : '',
      repeat: series?.freq ?? '', until: series?.until ? d(series.until) : '',
    }
  })
  const set = (p: Partial<Form>) => setF((old) => ({ ...old, ...p }))

  // People who can take part on the chosen date, plus anyone already in this expense.
  const dateISO = parseDate(f.date, lang) ?? todayISO()
  const inIt = editing ? M.involved(editing) : new Set<M.Id>()
  const people = g.people.filter((p) => !p.left || p.left >= dateISO || inIt.has(p.id))
  const shown = new Set(people.map((p) => p.id))

  function build() {
    const num = (s: string, dec: number, key: string) => {
      const v = parseFixed(s, lang, dec)
      if (v === null) throw new M.UserError(key, { value: s.trim() })
      return v
    }
    const amt = (s: string) => {
      const v = num(s, 2, 'err.amountText')
      if (v <= 0) throw new M.UserError('err.amountText', { value: s.trim() })
      return v
    }
    const optional = (s: string) => (s.trim() ? num(s, 2, 'err.amountText') : 0)
    const filled = (r: Record<M.Id, string>, conv: (s: string) => number) => {
      const out: Record<M.Id, number> = {}
      for (const [id, s] of Object.entries(r)) if (shown.has(id) && s.trim() && conv(s) > 0) out[id] = conv(s)
      return out
    }
    const date = parseDate(f.date, lang)
    if (!date) throw new M.UserError('err.dateText')
    const cur = f.cur.trim().toUpperCase()
    M.checkCurrency(cur)
    let split: M.Split
    if (f.mode === 'even') split = { mode: 'even', people: f.even.filter((id) => shown.has(id)) }
    else if (f.mode === 'exact') split = { mode: 'exact', shares: filled(f.vals, (s) => num(s, 2, 'err.amountText')) }
    else if (f.mode === 'percent') split = { mode: 'percent', shares: filled(f.vals, (s) => num(s, 2, 'err.percentText')) }
    else if (f.mode === 'parts') split = { mode: 'parts', shares: filled(f.vals, (s) => num(s, 0, 'err.parts')) }
    else
      split = {
        mode: 'receipt',
        lines: f.lines.map((l) => ({ name: l.name, price: amt(l.price), people: l.people.filter((id) => shown.has(id)) })),
        tax: optional(f.tax),
        tip: optional(f.tip),
      }
    const amount = split.mode === 'receipt' ? split.lines.reduce((a, l) => a + l.price, 0) + split.tax + split.tip : amt(f.amount)
    const paid = f.multi ? filled(f.paid, (s) => num(s, 2, 'err.amountText')) : f.payer ? { [f.payer]: amount } : {}
    const e: M.ExpenseData = { desc: f.desc, cat: f.cat, cur, amount, paid, split }
    if (cur !== g.cur) {
      e.rate = num(f.rate, 6, 'err.rateText')
      if (!e.rate) throw new M.UserError('err.rateText', { value: f.rate })
    }
    let until: string | undefined
    if (f.repeat && f.until.trim()) {
      until = parseDate(f.until, lang) ?? undefined
      if (!until) throw new M.UserError('err.dateText')
    }
    return { e, date, repeat: f.repeat ? { freq: f.repeat, until } : undefined }
  }

  let preview: { owed: Record<M.Id, number>; home?: Record<M.Id, number>; total: number; homeTotal: number } | null = null
  try {
    const b = build()
    M.checkExpense(g, b.e, b.date)
    const h = M.inHome(g, b.e)
    preview = { owed: M.shares(g, b.e), home: b.e.cur !== g.cur ? h.owed : undefined, total: b.e.amount, homeTotal: h.total }
  } catch {
    preview = null
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault()
    let b: ReturnType<typeof build>
    try {
      b = build()
    } catch (err) {
      return setError(errText(lang, err))
    }
    let scope: M.Scope = 'later'
    if (editing?.series) {
      const a = await ask(t('ask.editScope'), [
        { label: t('scope.one'), value: 'one' },
        { label: t('scope.later'), value: 'later' },
      ])
      if (!a) return
      scope = a as M.Scope
    }
    const msg: [string, Record<string, string>] = [editing ? 'log.editExpense' : 'log.addExpense', { name: M.clean(b.e.desc), g: g.name }]
    const ok = run(msg, (data) =>
      editing ? M.editExpense(data, g.id, editing.id, b.e, b.date, b.repeat, scope) : M.addExpense(data, g.id, b.e, b.date, b.repeat),
    )
    if (ok) onDone()
  }

  const cur = f.cur.trim().toUpperCase()
  const sumOf = (r: Record<M.Id, string>, dec: number) =>
    Object.entries(r).reduce((a, [id, s]) => a + (shown.has(id) ? (parseFixed(s, lang, dec) ?? 0) : 0), 0)
  const suffix = f.mode === 'percent' ? '%' : f.mode === 'parts' ? t('exp.partsUnit') : cur
  const name = (id: M.Id) => g.people.find((p) => p.id === id)?.name ?? '?'

  return (
    <form onSubmit={submit} aria-labelledby="ef-title" className="card" noValidate>
      <h2 id="ef-title">{editing ? t('exp.edit') : t('exp.add')}</h2>
      {editing?.series && <p className="muted">{t('exp.isRepeat')}</p>}
      <div className="grid">
        <label>
          {t('exp.desc')}
          <input value={f.desc} onChange={(e) => set({ desc: e.target.value })} autoFocus />
        </label>
        <label>
          {t('exp.date')} <span className="muted">({t('datePattern')})</span>
          <input value={f.date} onChange={(e) => set({ date: e.target.value })} inputMode="numeric" />
        </label>
        <label>
          {t('exp.cat')}
          <select value={f.cat} onChange={(e) => set({ cat: e.target.value })}>
            {g.cats.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label>
          {t('exp.cur')}
          <input value={f.cur} onChange={(e) => set({ cur: e.target.value })} list="currencies" maxLength={3} autoCapitalize="characters" />
        </label>
        {cur !== g.cur && (
          <label>
            {t('exp.rate', { cur: cur || '?', home: g.cur })}
            <input value={f.rate} onChange={(e) => set({ rate: e.target.value })} inputMode="decimal" placeholder={formatFixed(1085000, lang, 6, true)} />
          </label>
        )}
      </div>

      <fieldset>
        <legend>{t('exp.splitHow')}</legend>
        <div className="row">
          {MODES.map((mode) => (
            <label key={mode} className="inline">
              <input type="radio" name="mode" checked={f.mode === mode} onChange={() => set({ mode, vals: {} })} />
              {t('mode.' + mode)}
            </label>
          ))}
        </div>
      </fieldset>

      {f.mode !== 'receipt' ? (
        <label>
          {t('exp.amount')} ({cur})
          <input value={f.amount} onChange={(e) => set({ amount: e.target.value })} inputMode="decimal" />
        </label>
      ) : (
        <fieldset>
          <legend>{t('exp.receipt')}</legend>
          {f.lines.map((l, i) => {
            const setLine = (p: Partial<LineF>) => set({ lines: f.lines.map((x, j) => (j === i ? { ...x, ...p } : x)) })
            return (
              <fieldset key={i} className="line">
                <legend>{t('exp.line', { n: i + 1 })}</legend>
                <div className="row">
                  <label>
                    {t('exp.lineName')}
                    <input value={l.name} onChange={(e) => setLine({ name: e.target.value })} />
                  </label>
                  <label>
                    {t('exp.price')} ({cur})
                    <input value={l.price} onChange={(e) => setLine({ price: e.target.value })} inputMode="decimal" />
                  </label>
                </div>
                <div className="row" role="group" aria-label={t('exp.lineWho', { n: i + 1 })}>
                  {people.map((p) => (
                    <label key={p.id} className="inline">
                      <input type="checkbox" checked={l.people.includes(p.id)} onChange={() => setLine({ people: toggle(l.people, p.id) })} />
                      {p.name}
                    </label>
                  ))}
                </div>
                {f.lines.length > 1 && (
                  <button type="button" onClick={() => set({ lines: f.lines.filter((_, j) => j !== i) })}>
                    {t('exp.removeLine', { n: i + 1 })}
                  </button>
                )}
              </fieldset>
            )
          })}
          <button type="button" onClick={() => set({ lines: [...f.lines, { name: '', price: '', people: people.map((p) => p.id) }] })}>
            {t('exp.addLine')}
          </button>
          <div className="row">
            <label>
              {t('exp.tax')} ({cur})
              <input value={f.tax} onChange={(e) => set({ tax: e.target.value })} inputMode="decimal" placeholder="0" />
            </label>
            <label>
              {t('exp.tip')} ({cur})
              <input value={f.tip} onChange={(e) => set({ tip: e.target.value })} inputMode="decimal" placeholder="0" />
            </label>
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend>{t('exp.paidBy')}</legend>
        <label className="inline">
          <input type="checkbox" checked={f.multi} onChange={(e) => set({ multi: e.target.checked })} />
          {t('exp.multi')}
        </label>
        {!f.multi ? (
          <label>
            {t('exp.payer')}
            <select value={f.payer} onChange={(e) => set({ payer: e.target.value })}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <div className="grid">
              {people.map((p) => (
                <label key={p.id}>
                  {p.name} ({cur})
                  <input value={f.paid[p.id] ?? ''} onChange={(e) => set({ paid: { ...f.paid, [p.id]: e.target.value } })} inputMode="decimal" />
                </label>
              ))}
            </div>
            <p className="muted">{t('exp.paidSoFar', { sum: m(sumOf(f.paid, 2), cur) })}</p>
          </>
        )}
      </fieldset>

      {f.mode !== 'receipt' && (
        <fieldset>
          <legend>{t('exp.sharedBy')}</legend>
          {f.mode === 'even' ? (
            <div className="row">
              {people.map((p) => (
                <label key={p.id} className="inline">
                  <input type="checkbox" checked={f.even.includes(p.id)} onChange={() => set({ even: toggle(f.even, p.id) })} />
                  {p.name}
                </label>
              ))}
            </div>
          ) : (
            <>
              <div className="grid">
                {people.map((p) => (
                  <label key={p.id}>
                    {p.name} ({suffix})
                    <input value={f.vals[p.id] ?? ''} onChange={(e) => set({ vals: { ...f.vals, [p.id]: e.target.value } })} inputMode={f.mode === 'parts' ? 'numeric' : 'decimal'} />
                  </label>
                ))}
              </div>
              {f.mode === 'exact' && <p className="muted">{t('exp.assigned', { sum: m(sumOf(f.vals, 2), cur) })}</p>}
              {f.mode === 'percent' && <p className="muted">{t('exp.pctTotal', { sum: formatFixed(sumOf(f.vals, 2), lang, 2) })}</p>}
              <p className="muted">{t('exp.blankHint')}</p>
            </>
          )}
        </fieldset>
      )}

      <fieldset>
        <legend>{t('exp.repeat')}</legend>
        <div className="row">
          <label>
            {t('exp.every')}
            <select value={f.repeat} onChange={(e) => set({ repeat: e.target.value as Form['repeat'] })}>
              <option value="">{t('repeat.none')}</option>
              <option value="week">{t('repeat.week')}</option>
              <option value="month">{t('repeat.month')}</option>
            </select>
          </label>
          {f.repeat && (
            <label>
              {t('exp.until')} <span className="muted">({t('datePattern')}, {t('exp.untilHint')})</span>
              <input value={f.until} onChange={(e) => set({ until: e.target.value })} inputMode="numeric" />
            </label>
          )}
        </div>
        {editing?.series && <p className="muted">{t('exp.repeatOneHint')}</p>}
      </fieldset>

      {preview && (
        <section aria-label={t('exp.preview')} className="preview">
          <h3>{t('exp.preview')}</h3>
          <p>{t('exp.total')}: {m(preview.total, cur)}{preview.home && ` = ${m(preview.homeTotal, g.cur)}`}</p>
          <ul>
            {M.alpha(g, Object.keys(preview.owed)).map((id) => (
              <li key={id}>
                {name(id)}: {m(preview!.owed[id], cur)}
                {preview!.home && ` = ${m(preview!.home[id] ?? 0, g.cur)}`}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Alert text={error} />
      <div className="row">
        <button type="submit" className="primary">{t('save')}</button>
        <button type="button" onClick={onDone}>{t('cancel')}</button>
      </div>
    </form>
  )
}
