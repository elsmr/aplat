import { createContext, useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { cn } from 'cn'
import { ActionButton, BareButton, messageOf } from './Button.tsx'
import { notify } from './Messages.tsx'
import { Status, ToneIcon } from './Status.tsx'

export type Value = string | number | boolean
/** What a Form needs to know of a field. `problem` says what is wrong with a value, `read` makes it what the form sends. */
export type Known = { label: string; problem: (value: Value | undefined) => string | undefined; read: (value: Value | undefined) => Value | undefined }
type Shared = { id: string; values: Record<string, Value>; /** Someone wanted to send it. */ isTried: boolean; /** Each name stands on the left of its control. */ isRows: boolean; set: (name: string, value: Value) => void; register: (name: string, field: Known) => void; forget: (name: string) => void }
export const FormContext = createContext<Shared | null>(null)

type Props<T extends object> = {
  /** Return the promise of the request. If it rejects, the form stays filled in and shows the error. */
  onSubmit: (values: T) => unknown
  /** Starting values, by field name. */
  values?: Partial<T>
  /** Hears every change, also of values that are empty or not valid yet. For a view beside the form. */
  onChange?: (values: Partial<T>) => void
  /** Each name on the left and its control on the right, instead of below it. For settings. */
  rows?: boolean
  className?: string
  children: ReactNode
} & (
  | { /** Label of the button: what happens, such as "Add screen". */ submit: string; /** Message shown when it worked. */ done?: string; autosave?: never }
  | { /** Saves each change by itself and says so below the fields. */ autosave: true; submit?: never; done?: never }
)

const PAUSE = 600
type Outcome = 'saving' | 'saved' | { failed: string }
/** Fields that are sent together, or save themselves. */
export function Form<T extends object = Record<string, any>>({ submit, autosave, onSubmit, onChange, values: initial, done, rows = false, className, children }: Props<T>) {
  const id = useId()
  const fields = useRef(new Map<string, Known>())
  const running = useRef(false)
  const [values, setValues] = useState(() => ({ ...initial }) as Record<string, Value>)
  const [isTried, setTried] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const latest = useRef(values)
  const saved = useRef(values)
  latest.current = values
  useEffect(() => onChange?.(values as Partial<T>), [values])

  const invalid = () => [...fields.current].find(([name, field]) => field.problem(latest.current[name]))
  const clean = () => Object.fromEntries([...fields.current].map(([name, field]) => [name, field.read(latest.current[name])]))

  /** Saves what is there now. True when it worked. */
  const save = async (): Promise<boolean> => {
    if (running.current) return false
    const sent = latest.current
    running.current = true
    setOutcome('saving')
    try {
      await onSubmit({ ...initial, ...clean() } as T)
      saved.current = sent
      setOutcome('saved')
      return true
    } catch (reason) {
      setOutcome({ failed: messageOf(reason) })
      return false
    } finally {
      running.current = false
    }
  }

  const saveChanges = async () => {
    if (running.current || saved.current === latest.current) return
    setTried(true)
    if (invalid()) return
    // What changed while it was saving still has to go out.
    if (await save()) await saveChanges()
  }
  const saveNow = useRef(saveChanges)
  saveNow.current = saveChanges
  useEffect(() => {
    if (!autosave) return
    const timer = setTimeout(() => saveNow.current(), PAUSE)
    return () => clearTimeout(timer)
  }, [autosave, values])
  // Leaving the page must not lose the last change.
  useEffect(() => () => { if (autosave) void saveNow.current() }, [autosave])

  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (autosave) return saveChanges()
    if (running.current) return
    setTried(true)
    const wrong = invalid()
    if (wrong) return document.getElementById(`${id}-${wrong[0]}`)?.focus()
    if (!(await save())) return
    setTried(false)
    if (done) notify(done)
    if (!initial) setValues({})
  }

  const shared: Shared = {
    id, values, isTried, isRows: rows,
    set: (name, value) => setValues((current) => (current[name] === value ? current : { ...current, [name]: value })),
    register: (name, field) => { fields.current.set(name, field) },
    forget: (name) => { fields.current.delete(name) },
  }
  const failed = outcome !== null && typeof outcome === 'object' ? outcome.failed : null
  const waiting = autosave && isTried ? invalid()?.[1] : undefined
  const said = waiting ? `Not saved. Check "${waiting.label}".` : failed ? `Not saved. ${failed}` : outcome === 'saving' || (autosave && saved.current !== values) ? 'Saving' : outcome === 'saved' ? 'Saved' : ''
  return (
    // A field may still tidy its value when it loses focus, so saving waits for that.
    <form noValidate onSubmit={send} onBlur={autosave && (() => { setTimeout(() => saveNow.current()) })} className={cn('@container flex w-full max-w-[34rem] flex-col', rows ? 'gap-0' : 'gap-5', className)}>
      <FormContext value={shared}>{children}</FormContext>
      {autosave
        ? <div className="-mt-1 flex min-h-7 flex-wrap items-center gap-3"><Status tone={waiting || failed ? 'danger' : 'neutral'}>{said}</Status>{failed && !waiting && <ActionButton action={{ label: 'Try again', onClick: saveChanges }} />}</div>
        : (
          <>
            {failed && <p role="alert" className="flex items-start gap-2 text-base"><ToneIcon tone="danger" className="mt-1" /><span><strong className="font-semibold">Could not finish: {submit}.</strong> {failed}</span></p>}
            <div className="flex gap-2"><BareButton type="submit" intent="primary" label={submit!} busy={outcome === 'saving'} /></div>
          </>
        )}
    </form>
  )
}
