import { useEffect, useState } from 'react'
import { redo, setSettings, undo, useSettings, useStore, type Theme } from './lib/store'
import { AskHost } from './ui/Ask'
import { useT } from './ui/common'
import { BalancesView, CategoriesView, CURRENCIES, DataView, ExpensesView, GroupForm, GroupView, HistoryView, PeopleView } from './ui/Views'
import './App.css'

const TABS = ['expenses', 'balances', 'people', 'cats', 'group', 'history', 'data'] as const
type Tab = (typeof TABS)[number]

export default function App() {
  const { data, past, future } = useStore()
  const settings = useSettings()
  const { t, lang } = useT()
  const [tab, setTab] = useState<Tab>('expenses')
  const [creating, setCreating] = useState(false)
  const g = data.groups.find((x) => x.id === settings.group) ?? data.groups[0]

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dataset.theme = settings.theme
    document.title = 'Tab'
  }, [lang, settings.theme])

  const needsGroup = tab !== 'history' && tab !== 'data'
  const step = (list: typeof past) => list.at(-1)?.msg

  return (
    <>
      <a href="#main" className="skip">{t('skip')}</a>
      <header>
        <div className="row between">
          <h1>Tab</h1>
          <div className="row">
            <label className="inline">
              <span className="sr-only">{t('lang')}</span>
              <select value={lang} onChange={(e) => setSettings({ lang: e.target.value as 'en' | 'es' })} aria-label={t('lang')}>
                <option value="en">English</option>
                <option value="es">Español</option>
              </select>
            </label>
            <label className="inline">
              <span className="sr-only">{t('theme')}</span>
              <select value={settings.theme} onChange={(e) => setSettings({ theme: e.target.value as Theme })} aria-label={t('theme')}>
                <option value="system">{t('theme.system')}</option>
                <option value="light">{t('theme.light')}</option>
                <option value="dark">{t('theme.dark')}</option>
              </select>
            </label>
          </div>
        </div>
        <div className="row">
          {data.groups.length > 0 && (
            <label className="inline">
              {t('group.current')}
              <select value={g?.id} onChange={(e) => (setSettings({ group: e.target.value }), setCreating(false))}>
                {data.groups.map((x) => (
                  <option key={x.id} value={x.id}>{x.name} ({x.cur})</option>
                ))}
              </select>
            </label>
          )}
          <button onClick={() => setCreating(true)}>{t('group.new')}</button>
          <button onClick={undo} disabled={!past.length} title={step(past) && t(step(past)![0], step(past)![1])}>
            {t('undo')}
          </button>
          <button onClick={redo} disabled={!future.length} title={step(future) && t(step(future)![0], step(future)![1])}>
            {t('redo')}
          </button>
        </div>
        <nav aria-label={t('nav.label')}>
          {TABS.map((k) => (
            <button key={k} aria-current={tab === k && !creating ? 'page' : undefined} onClick={() => (setTab(k), setCreating(false))}>
              {t('nav.' + k)}
            </button>
          ))}
        </nav>
      </header>
      <main id="main">
        {creating || (!g && needsGroup) ? (
          <>
            {!g && <p>{t('welcome')}</p>}
            <GroupForm
              onDone={(id) => {
                if (id) setSettings({ group: id })
                setCreating(false)
              }}
            />
          </>
        ) : !g ? (
          tab === 'history' ? <HistoryView /> : <DataView />
        ) : (
          <div key={g.id}>
            {tab === 'expenses' && <ExpensesView g={g} />}
            {tab === 'balances' && <BalancesView g={g} />}
            {tab === 'people' && <PeopleView g={g} />}
            {tab === 'cats' && <CategoriesView g={g} />}
            {tab === 'group' && <GroupView g={g} />}
            {tab === 'history' && <HistoryView />}
            {tab === 'data' && <DataView g={g} />}
          </div>
        )}
      </main>
      <datalist id="currencies">
        {CURRENCIES.map((c) => <option key={c} value={c} />)}
      </datalist>
      <AskHost cancel={t('cancel')} />
    </>
  )
}
