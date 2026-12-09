import { useState, type FormEvent } from 'react'
import { backupText, freeName, readBackup } from '../lib/backup'
import { parseDate, parseFixed, todayISO } from '../lib/format'
import * as M from '../lib/model'
import { setSettings, useStore } from '../lib/store'
import { xlsx, type Cell } from '../lib/xlsx'
import { ask } from './Ask'
import { Alert, download, errText, translate, useRun, useT } from './common'
import { ExpenseForm } from './ExpenseForm'

const nameOf = (g: M.Group, id: M.Id) => g.people.find((p) => p.id === id)?.name ?? '?'

// ---------- expenses, search and summary ----------

export function ExpensesView({ g }: { g: M.Group }) {
  const { t, m, d, lang } = useT()
  const { error, run } = useRun()
  const [editing, setEditing] = useState<M.Expense | 'new' | null>(null)
  const [q, setQ] = useState('')
  const [who, setWho] = useState('')
  const [cat, setCat] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  if (editing)
    return <ExpenseForm g={g} editing={editing === 'new' ? undefined : editing} onDone={() => setEditing(null)} />

  const fromISO = from.trim() ? parseDate(from, lang) : ''
  const toISO = to.trim() ? parseDate(to, lang) : ''
  const needle = M.clean(q).toLowerCase()
  const list = g.expenses
    .filter(
      (e) =>
        (!needle ||
          e.desc.toLowerCase().includes(needle) ||
          (e.split.mode === 'receipt' && e.split.lines.some((l) => l.name.toLowerCase().includes(needle)))) &&
        (!who || M.involved(e).has(who)) &&
        (!cat || e.cat === cat) &&
        (!fromISO || e.date >= fromISO) &&
        (!toISO || e.date <= toISO),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || a.desc.localeCompare(b.desc))
    .map((e) => ({ e, h: M.inHome(g, e) }))
  const total = list.reduce((a, x) => a + x.h.total, 0)
  const byCat = new Map<string, number>()
  const byMonth = new Map<string, number>()
  for (const { e, h } of list) {
    const c = g.cats.find((x) => x.id === e.cat)?.name ?? '?'
    byCat.set(c, (byCat.get(c) ?? 0) + h.total)
    byMonth.set(e.date.slice(0, 7), (byMonth.get(e.date.slice(0, 7)) ?? 0) + h.total)
  }
  const monthName = (ym: string) =>
    new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(ym + '-01T00:00:00Z'))

  async function del(e: M.Expense) {
    let scope: M.Scope = 'one'
    if (e.series) {
      const a = await ask(t('ask.deleteScope', { name: e.desc }), [
        { label: t('scope.one'), value: 'one' },
        { label: t('scope.later'), value: 'later' },
      ])
      if (!a) return
      scope = a as M.Scope
    }
    run(['log.deleteExpense', { name: e.desc, g: g.name }], (data) => M.deleteExpense(data, g.id, e.id, scope))
  }

  return (
    <>
      <div className="row between">
        <h2>{t('nav.expenses')}</h2>
        <button className="primary" onClick={() => setEditing('new')} disabled={!g.people.length}>
          {t('exp.add')}
        </button>
      </div>
      {!g.people.length && <p className="muted">{t('exp.needPeople')}</p>}
      <Alert text={error} />
      <div role="search" className="card filters" aria-label={t('filter.title')}>
        <label>
          {t('filter.text')}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <label>
          {t('filter.person')}
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">{t('filter.all')}</option>
            {g.people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label>
          {t('filter.cat')}
          <select value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">{t('filter.all')}</option>
            {g.cats.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label>
          {t('filter.from')} <span className="muted">({t('datePattern')})</span>
          <input value={from} onChange={(e) => setFrom(e.target.value)} inputMode="numeric" aria-invalid={fromISO === null} />
        </label>
        <label>
          {t('filter.to')} <span className="muted">({t('datePattern')})</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} inputMode="numeric" aria-invalid={toISO === null} />
        </label>
        <Alert text={fromISO === null || toISO === null ? t('err.filterDate') : ''} />
      </div>
      <p aria-live="polite">
        <strong>{t('exp.listed', { n: list.length, total: m(total, g.cur) })}</strong>
      </p>
      <ul className="items">
        {list.map(({ e, h }) => (
          <li key={e.id} className="item">
            <div>
              <div>
                <strong>{e.desc}</strong>
                {e.series && <span className="tag">{t('exp.repeats')}</span>}
              </div>
              <div className="muted">
                {d(e.date)} · {g.cats.find((c) => c.id === e.cat)?.name} · {t('exp.paidByShort')}{' '}
                {M.alpha(g, Object.keys(e.paid)).map((id) => nameOf(g, id)).join(', ')}
              </div>
            </div>
            <div className="amount">
              {m(e.amount, e.cur)}
              {e.cur !== g.cur && <div className="muted">{m(h.total, g.cur)}</div>}
            </div>
            <div className="row">
              <button onClick={() => setEditing(e)} aria-label={t('editNamed', { name: e.desc })}>{t('edit')}</button>
              <button onClick={() => del(e)} aria-label={t('deleteNamed', { name: e.desc })}>{t('delete')}</button>
            </div>
          </li>
        ))}
      </ul>
      {list.length > 0 && (
        <section aria-labelledby="sum-title">
          <h2 id="sum-title">{t('sum.title')}</h2>
          <p className="muted">{t('sum.hint')}</p>
          <div className="grid">
            <table>
              <caption>{t('sum.byCat')}</caption>
              <tbody>
                {[...byCat].sort((a, b) => b[1] - a[1]).map(([c, v]) => (
                  <tr key={c}><th scope="row">{c}</th><td className="amount">{m(v, g.cur)}</td></tr>
                ))}
              </tbody>
            </table>
            <table>
              <caption>{t('sum.byMonth')}</caption>
              <tbody>
                {[...byMonth].sort((a, b) => b[0].localeCompare(a[0])).map(([ym, v]) => (
                  <tr key={ym}><th scope="row">{monthName(ym)}</th><td className="amount">{m(v, g.cur)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}

// ---------- people ----------

function PersonRow({ g, p }: { g: M.Group; p: M.Person }) {
  const { t, d, lang } = useT()
  const { error, setError, run } = useRun()
  const [mode, setMode] = useState<'' | 'rename' | 'left'>('')
  const [text, setText] = useState('')
  const close = (ok: boolean) => ok && setMode('')

  function submit(ev: FormEvent) {
    ev.preventDefault()
    if (mode === 'rename') close(run(['log.renamePerson', { name: p.name, to: M.clean(text), g: g.name }], (data) => M.renamePerson(data, g.id, p.id, text)))
    else {
      const date = parseDate(text, lang)
      if (!date) return setError(t('err.dateText'))
      close(run(['log.leftPerson', { name: p.name, date, g: g.name }], (data) => M.setLeft(data, g.id, p.id, date)))
    }
  }

  return (
    <li className="item">
      <div>
        <strong>{p.name}</strong>
        {p.left && <span className="tag">{t('people.leftOn', { date: p.left })}</span>}
      </div>
      {mode ? (
        <form onSubmit={submit} className="row">
          <label>
            {mode === 'rename' ? t('people.newName') : <>{t('people.leftDate')} <span className="muted">({t('datePattern')})</span></>}
            <input value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </label>
          <button type="submit" className="primary">{t('save')}</button>
          <button type="button" onClick={() => (setMode(''), setError(''))}>{t('cancel')}</button>
        </form>
      ) : (
        <div className="row">
          <button onClick={() => (setMode('rename'), setText(p.name))} aria-label={t('renameNamed', { name: p.name })}>{t('rename')}</button>
          {p.left ? (
            <button onClick={() => run(['log.backPerson', { name: p.name, g: g.name }], (data) => M.setLeft(data, g.id, p.id, undefined))}>
              {t('people.back')}
            </button>
          ) : (
            <button onClick={() => (setMode('left'), setText(d(todayISO())))} aria-label={t('people.markLeftNamed', { name: p.name })}>
              {t('people.markLeft')}
            </button>
          )}
          <button onClick={() => run(['log.removePerson', { name: p.name, g: g.name }], (data) => M.removePerson(data, g.id, p.id))} aria-label={t('removeNamed', { name: p.name })}>
            {t('remove')}
          </button>
        </div>
      )}
      <Alert text={error} />
    </li>
  )
}

export function PeopleView({ g }: { g: M.Group }) {
  const { t } = useT()
  const { error, run } = useRun()
  const [name, setName] = useState('')
  return (
    <>
      <h2>{t('nav.people')}</h2>
      <form
        className="card row"
        onSubmit={(e) => {
          e.preventDefault()
          if (run(['log.addPerson', { name: M.clean(name), g: g.name }], (data) => M.addPerson(data, g.id, name))) setName('')
        }}
      >
        <label>
          {t('people.name')}
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="submit" className="primary">{t('people.add')}</button>
        <Alert text={error} />
      </form>
      <ul className="items">
        {g.people.map((p) => (
          <PersonRow key={p.id} g={g} p={p} />
        ))}
      </ul>
    </>
  )
}

// ---------- balances, settle up, payments ----------

export function BalancesView({ g }: { g: M.Group }) {
  const { t, m, d, lang } = useT()
  const { error, setError, run } = useRun()
  const b = M.balances(g)
  const plan = M.settle(g)
  const [from, setFrom] = useState(g.people[0]?.id ?? '')
  const [to, setTo] = useState(g.people[1]?.id ?? '')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(d(todayISO()))

  const pay = (p: Omit<M.Payment, 'id'>) =>
    run(['log.payment', { from: nameOf(g, p.from), to: nameOf(g, p.to), amount: m(p.amount, g.cur), g: g.name }], (data) => M.addPayment(data, g.id, p))

  function submit(ev: FormEvent) {
    ev.preventDefault()
    const cents = parseFixed(amount, lang, 2)
    const iso = parseDate(date, lang)
    if (!cents) return setError(t('err.amountText', { value: amount }))
    if (!iso) return setError(t('err.dateText'))
    if (pay({ from, to, amount: cents, date: iso })) setAmount('')
  }

  return (
    <>
      <h2>{t('bal.title')}</h2>
      <table>
        <caption className="sr-only">{t('bal.title')}</caption>
        <tbody>
          {M.alpha(g, Object.keys(b)).map((id) => (
            <tr key={id}>
              <th scope="row">{nameOf(g, id)}</th>
              <td className={b[id] > 0 ? 'amount pos' : b[id] < 0 ? 'amount neg' : 'amount'}>
                {b[id] > 0 ? t('bal.owed', { amount: m(b[id], g.cur) }) : b[id] < 0 ? t('bal.owes', { amount: m(-b[id], g.cur) }) : t('bal.even')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>{t('settle.title')}</h2>
      <Alert text={error} />
      {plan.length === 0 ? (
        <p>{t('settle.none')}</p>
      ) : (
        <ul className="items">
          {plan.map((s) => (
            <li key={s.from + s.to} className="item">
              <span>{t('settle.line', { from: nameOf(g, s.from), to: nameOf(g, s.to), amount: m(s.amount, g.cur) })}</span>
              <button onClick={() => pay({ ...s, date: todayISO() })}>{t('settle.paid')}</button>
            </li>
          ))}
        </ul>
      )}

      <h2>{t('pay.title')}</h2>
      <form className="card grid" onSubmit={submit}>
        <label>
          {t('pay.from')}
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {g.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>
          {t('pay.to')}
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            {g.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>
          {t('exp.amount')} ({g.cur})
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          {t('exp.date')} <span className="muted">({t('datePattern')})</span>
          <input value={date} onChange={(e) => setDate(e.target.value)} inputMode="numeric" />
        </label>
        <button type="submit" className="primary">{t('pay.add')}</button>
      </form>
      <ul className="items">
        {[...g.payments].sort((a, b) => b.date.localeCompare(a.date)).map((p) => (
          <li key={p.id} className="item">
            <span>
              {d(p.date)} · {t('pay.line', { from: nameOf(g, p.from), to: nameOf(g, p.to), amount: m(p.amount, g.cur) })}
            </span>
            <button
              onClick={() => run(['log.deletePayment', { from: nameOf(g, p.from), to: nameOf(g, p.to), amount: m(p.amount, g.cur), g: g.name }], (data) => M.deletePayment(data, g.id, p.id))}
            >
              {t('delete')}
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

// ---------- categories ----------

function CategoryRow({ g, c }: { g: M.Group; c: M.Category }) {
  const { t } = useT()
  const { error, run } = useRun()
  const [text, setText] = useState<string | null>(null)
  return (
    <li className="item">
      {text === null ? (
        <>
          <strong>{c.name}</strong>
          <div className="row">
            <button onClick={() => setText(c.name)} aria-label={t('renameNamed', { name: c.name })}>{t('rename')}</button>
            {c.id !== M.OTHER && (
              <button onClick={() => run(['log.deleteCat', { name: c.name, g: g.name }], (data) => M.deleteCategory(data, g.id, c.id))} aria-label={t('deleteNamed', { name: c.name })}>
                {t('delete')}
              </button>
            )}
          </div>
        </>
      ) : (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (run(['log.renameCat', { name: c.name, to: M.clean(text), g: g.name }], (data) => M.renameCategory(data, g.id, c.id, text))) setText(null)
          }}
        >
          <label>
            {t('people.newName')}
            <input value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          </label>
          <button type="submit" className="primary">{t('save')}</button>
          <button type="button" onClick={() => setText(null)}>{t('cancel')}</button>
        </form>
      )}
      <Alert text={error} />
    </li>
  )
}

export function CategoriesView({ g }: { g: M.Group }) {
  const { t } = useT()
  const { error, run } = useRun()
  const [name, setName] = useState('')
  return (
    <>
      <h2>{t('nav.cats')}</h2>
      <p className="muted">{t('cat.hint')}</p>
      <form
        className="card row"
        onSubmit={(e) => {
          e.preventDefault()
          if (run(['log.addCat', { name: M.clean(name), g: g.name }], (data) => M.addCategory(data, g.id, name))) setName('')
        }}
      >
        <label>
          {t('cat.name')}
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <button type="submit" className="primary">{t('cat.add')}</button>
        <Alert text={error} />
      </form>
      <ul className="items">
        {g.cats.map((c) => <CategoryRow key={c.id} g={g} c={c} />)}
      </ul>
    </>
  )
}

// ---------- groups ----------

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'MXN', 'CAD', 'AUD', 'JPY', 'CHF', 'ARS', 'COP', 'CLP', 'BRL', 'PEN', 'CNY', 'INR']

export function GroupForm({ g, onDone }: { g?: M.Group; onDone: (id?: string) => void }) {
  const { t, lang } = useT()
  const { error, run } = useRun()
  const [name, setName] = useState(g?.name ?? '')
  const [cur, setCur] = useState(g?.cur ?? (lang === 'es' ? 'EUR' : 'USD'))
  function submit(ev: FormEvent) {
    ev.preventDefault()
    const c = cur.trim().toUpperCase()
    let id: string | undefined
    const ok = g
      ? run(['log.editGroup', { g: M.clean(name) }], (data) => M.editGroup(data, g.id, name, c))
      : run(['log.addGroup', { g: M.clean(name) }], (data) => {
          id = M.addGroup(data, name, c, ['food', 'travel', 'housing', 'fun', 'other'].map((k) => translate(lang, 'cat.' + k)))
        })
    if (ok) onDone(id)
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>{g ? t('group.edit') : t('group.new')}</h2>
      <div className="grid">
        <label>
          {t('group.name')}
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus={!g} />
        </label>
        <label>
          {t('group.cur')}
          <input value={cur} onChange={(e) => setCur(e.target.value)} list="currencies" maxLength={3} autoCapitalize="characters" />
        </label>
      </div>
      {g && <p className="muted">{t('group.curHint')}</p>}
      <Alert text={error} />
      <div className="row">
        <button type="submit" className="primary">{t('save')}</button>
        <button type="button" onClick={() => onDone()}>{t('cancel')}</button>
      </div>
    </form>
  )
}

export function GroupView({ g }: { g: M.Group }) {
  const { t } = useT()
  const { error, run } = useRun()
  const [key, setKey] = useState(0)
  async function del() {
    const a = await ask(t('ask.deleteGroup', { g: g.name }), [{ label: t('group.delete'), value: 'yes' }])
    if (a) run(['log.deleteGroup', { g: g.name }], (data) => M.deleteGroup(data, g.id))
  }
  return (
    <>
      <GroupForm key={key} g={g} onDone={() => setKey(key + 1)} />
      <Alert text={error} />
      <button className="danger" onClick={del}>{t('group.delete')}</button>
    </>
  )
}

// ---------- history ----------

export function HistoryView() {
  const { t, lang } = useT()
  const { log } = useStore()
  const fmt = new Intl.DateTimeFormat(lang === 'es' ? 'es-ES' : 'en-US', { dateStyle: 'short', timeStyle: 'medium' })
  return (
    <>
      <h2>{t('nav.history')}</h2>
      {!log.length && <p>{t('history.empty')}</p>}
      <ol className="items">
        {log.map((l, i) => (
          <li key={log.length - i} className="item">
            <span>
              {l.kind && <strong>{t('history.' + l.kind)} </strong>}
              {t(l.msg[0], l.msg[1])}
            </span>
            <time dateTime={new Date(l.t).toISOString()} className="muted">{fmt.format(l.t)}</time>
          </li>
        ))}
      </ol>
    </>
  )
}

// ---------- backup, load, spreadsheet ----------

const fileSafe = (s: string) => s.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'tab'

export function DataView({ g }: { g?: M.Group }) {
  const { t, lang } = useT()
  const { data } = useStore()
  const { error, setError, run } = useRun()
  const [status, setStatus] = useState('')
  const json = 'application/json'

  async function load(file: File) {
    setStatus('')
    let b
    try {
      b = readBackup(await file.text())
    } catch (err) {
      return setError(errText(lang, err))
    }
    if (b.kind === 'all') {
      const a = await ask(t('ask.replaceAll', { n: b.groups.length }), [{ label: t('load.replaceAll'), value: 'yes' }])
      if (!a || !run(['log.loadAll'], (d) => void (d.groups = b.groups))) return
      setSettings({ group: b.groups[0]?.id })
    } else {
      const ng = { ...b.groups[0], id: M.newId() }
      const old = data.groups.find((x) => M.same(x.name, ng.name))
      let choice = 'add'
      if (old) {
        const a = await ask(t('ask.groupExists', { g: old.name }), [
          { label: t('load.replace'), value: 'replace' },
          { label: t('load.both'), value: 'both' },
        ])
        if (!a) return
        choice = a
      }
      const ok = run(['log.loadGroup', { g: ng.name }], (d) => {
        if (choice === 'replace') d.groups = d.groups.map((x) => (x.id === old!.id ? ng : x))
        else d.groups.push({ ...ng, name: choice === 'both' ? freeName(d, ng.name) : ng.name })
      })
      if (!ok) return
      setSettings({ group: ng.id })
    }
    setStatus(t('load.done'))
  }

  function exportSheet(g: M.Group) {
    const people = M.alpha(g, g.people.map((p) => p.id))
    const head: Cell[] = [
      t('exp.date'), t('exp.desc'), t('exp.cat'), t('exp.amount'), t('exp.cur'), t('xls.rate'), t('xls.home', { cur: g.cur }),
      ...people.map((id) => t('xls.paid', { name: nameOf(g, id) })),
      ...people.map((id) => t('xls.share', { name: nameOf(g, id) })),
    ]
    const rows = [...g.expenses].sort((a, b) => a.date.localeCompare(b.date)).map((e): Cell[] => {
      const h = M.inHome(g, e)
      return [
        { date: e.date }, e.desc, g.cats.find((c) => c.id === e.cat)?.name ?? '', { money: e.amount }, e.cur,
        e.cur !== g.cur && e.rate ? e.rate / 1e6 : '', { money: h.total },
        ...people.map((id): Cell => (h.paid[id] ? { money: h.paid[id] } : '')),
        ...people.map((id): Cell => (h.owed[id] ? { money: h.owed[id] } : '')),
      ]
    })
    download(`${fileSafe(g.name)}.xlsx`, xlsx([head, ...rows], g.name), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  }

  return (
    <>
      <h2>{t('nav.data')}</h2>
      <div className="card">
        <h3>{t('data.backup')}</h3>
        <div className="row">
          <button onClick={() => download(`tab-backup-${todayISO()}.json`, backupText('all', data.groups), json)}>{t('data.saveAll')}</button>
          {g && (
            <button onClick={() => download(`tab-${fileSafe(g.name)}-${todayISO()}.json`, backupText('group', [g]), json)}>
              {t('data.saveGroup', { g: g.name })}
            </button>
          )}
        </div>
      </div>
      <div className="card">
        <h3>{t('data.load')}</h3>
        <label>
          {t('data.chooseFile')}
          <input type="file" accept=".json,application/json" onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void load(file)
          }} />
        </label>
        <p className="muted">{t('data.loadHint')}</p>
        <Alert text={error} />
        <p role="status">{status}</p>
      </div>
      {g && (
        <div className="card">
          <h3>{t('data.sheet')}</h3>
          <button onClick={() => exportSheet(g)}>{t('data.export', { g: g.name })}</button>
        </div>
      )}
    </>
  )
}

