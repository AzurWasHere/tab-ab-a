// One modal question at a time, answered with a button. Native <dialog> handles focus trapping and Esc.
import { useEffect, useRef, useState } from 'react'

type Option = { label: string; value: string }
type Question = { text: string; options: Option[]; resolve: (v: string | null) => void }

let show: (q: Question) => void = () => {}

/** Ask the user; resolves with the chosen value, or null on Esc / Cancel. */
export const ask = (text: string, options: Option[]) =>
  new Promise<string | null>((resolve) => show({ text, options, resolve }))

export function AskHost({ cancel }: { cancel: string }) {
  const [q, setQ] = useState<Question | null>(null)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    show = setQ
  }, [])
  useEffect(() => {
    if (!q || ref.current?.open) return
    ref.current?.showModal()
    // Safe default: Cancel has focus, so Enter never confirms a destructive choice by accident.
    ref.current?.querySelector<HTMLButtonElement>('[data-cancel]')?.focus()
  }, [q])
  const answer = (v: string | null) => {
    ref.current?.close()
    q?.resolve(v)
    setQ(null)
  }
  return (
    <dialog ref={ref} aria-labelledby="ask-text" onCancel={(e) => (e.preventDefault(), answer(null))}>
      {q && (
        <>
          <p id="ask-text">{q.text}</p>
          <div className="row">
            {q.options.map((o, i) => (
              <button key={o.value} className={i === 0 ? 'primary' : ''} onClick={() => answer(o.value)}>
                {o.label}
              </button>
            ))}
            <button onClick={() => answer(null)} data-cancel="">{cancel}</button>
          </div>
        </>
      )}
    </dialog>
  )
}
