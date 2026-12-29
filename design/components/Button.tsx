import { useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode, RefObject } from 'react'
import { Button as Press } from '@base-ui/react/button'
import { cn } from 'cn'
import { Loader2 } from 'lucide-react'
import { Link } from 'wouter'
import { notify } from './Messages.tsx'
import { Question } from './Question.tsx'

type Run = { label: string; onClick: () => unknown; /** What will be lost. Asks before running, and the button is red. */ confirm?: string; /** Message shown when it worked. */ done?: string }
export type Action = { label: string; href: string; onClick?: never; confirm?: never; done?: never } | (Run & { href?: never })
export type Intent = 'primary' | 'secondary' | 'quiet' | 'danger'

/** A link that stays in the app when it can. */
export function Anchor({ href, ...props }: { href: string; className?: string; children?: ReactNode; 'aria-current'?: 'page'; 'aria-label'?: string }) {
  if (href.startsWith('/')) return <Link href={href} {...props} />
  return <a href={href} {...props} {...(/^https?:/.test(href) && { rel: 'noreferrer' })} />
}

export const messageOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'Check your connection and try again.')

/** Runs one thing at a time, and says what came of it. */
export function useRun() {
  const [pending, setPending] = useState(false)
  // A second click can arrive before React has rendered the pending state.
  const running = useRef(false)
  const run = async (action: Pick<Run, 'label' | 'onClick' | 'done'>): Promise<boolean> => {
    if (running.current) return false
    running.current = true
    try {
      const result = action.onClick()
      if (result instanceof Promise) {
        setPending(true)
        await result
      }
      if (action.done) notify(action.done)
      return true
    } catch (error) {
      notify(`Could not finish: ${action.label}`, { body: messageOf(error), action: { label: 'Try again', onClick: () => run(action) } })
      return false
    } finally {
      running.current = false
      setPending(false)
    }
  }
  return { pending, run }
}

const shownButtons = (node: ParentNode) => [...node.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)')].filter((e) => e.checkVisibility())
function* climb(node: Element): Generator<Element> { if (node.parentElement && node !== document.body) { yield node; yield* climb(node.parentElement) } }
const siblings = (node: Element, side: 'nextElementSibling' | 'previousElementSibling'): Element[] => { const next = node[side]; return next ? [next, ...siblings(next, side)] : [] }
/** An action can remove the row its own button is in. Focus then moves to the same button in the next row, else the previous one, else the nearest heading. */
function useKeepPlace(button: RefObject<HTMLElement | null>, isAsking: boolean) {
  const holds = useRef(false)
  // From opening its question until focus is back on the button.
  if (isAsking) holds.current = true
  useLayoutEffect(() => () => {
    const node = button.current
    if (!node || !(holds.current || document.activeElement === node)) return
    // React removes the row right after this, so its place has to be noted now.
    const around = [...climb(node)].map((row) => ({ row, parent: row.parentElement!, index: shownButtons(row).indexOf(node), next: siblings(row, 'nextElementSibling'), before: siblings(row, 'previousElementSibling') }))
    // A closing dialog gives focus back a little later, to a button that no longer exists.
    ;[0, 60, 200, 450].forEach((ms) => setTimeout(() => {
      const place = around.find(({ row, parent }) => !row.isConnected && parent.isConnected)
      if (!place || (document.activeElement && document.activeElement !== document.body)) return
      const row = [...place.next, ...place.before].find((e) => e.isConnected && e.tagName === place.row.tagName && shownButtons(e).length)
      const heading = [place.parent, ...climb(place.parent)].map((e) => e.querySelector<HTMLElement>('h1, h2, h3, h4, h5, h6')).find(Boolean)
      if (!row && heading) heading.tabIndex = -1
      const target = row ? shownButtons(row).at(Math.min(place.index, shownButtons(row).length - 1)) : heading
      target?.focus()
    }, ms))
  }, [])
  return { onFocus: () => { holds.current = false } }
}

const text = 'border-transparent underline underline-offset-5 hover:decoration-current'
const intents: Record<Intent, string> = {
  primary: 'border-(--kit-primary-edge) bg-primary px-4.5 text-primary-foreground hover:bg-(--kit-primary-hover) active:bg-(--kit-primary-pressed)',
  secondary: `${text} decoration-foreground/40 decoration-2`,
  quiet: `${text} font-normal text-muted-foreground decoration-foreground/40 decoration-1 hover:text-foreground`,
  danger: 'border-(--kit-danger-edge) bg-(--kit-danger-fill) px-4.5 text-(--kit-on-danger) hover:bg-(--kit-danger-hover) active:bg-(--kit-danger-pressed)',
}

type BareProps = Omit<ComponentProps<'button'>, 'children'> & { label: string; intent?: Intent; /** What it started has not finished. */ busy?: boolean; href?: string }
/** Only looks and can be pressed. For the parts of a form or a dialog that are buttons too. */
export function BareButton({ intent = 'secondary', label, busy = false, href, className, ...control }: BareProps) {
  const look = cn(
    'inline-flex h-(--control-h) shrink-0 items-center justify-center gap-1.5 rounded-lg border bg-clip-padding',
    'text-sm font-medium whitespace-nowrap select-none',
    'transition-colors outline-offset-3 outline-ring focus-visible:outline-3',
    'disabled:pointer-events-none disabled:opacity-50',
    intents[intent],
    className,
  )
  if (href !== undefined) return <Anchor href={href} aria-label={control['aria-label']} className={look}>{label}</Anchor>
  return <Press data-slot="button" aria-busy={busy || undefined} {...control} className={look}>{busy && <Loader2 aria-hidden className="size-4 animate-spin" />}{label}</Press>
}

const DESTRUCTIVE = /^(delete|erase|revoke|wipe)\b/i
/** Destructive labels ask even if the author did not say what is lost. Then the question is only the label. */
const warning = ({ label, onClick, confirm }: Action) => confirm ?? (onClick && DESTRUCTIVE.test(label) ? '' : undefined)

type Look = { intent?: Exclude<Intent, 'danger'>; /** Tells apart buttons with the same label, such as one for each app. */ name?: string; className?: string }
/** A Button for an action that comes as data. */
export function ActionButton({ action, intent = 'secondary', name, className }: Look & { action: Action }) {
  const { pending, run } = useRun()
  const [isAsking, setAsking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const place = useKeepPlace(button, isAsking)
  const loss = warning(action)
  const look = { label: action.label, className, 'aria-label': name && `${action.label}, ${name}` }
  if (action.href !== undefined) return <BareButton href={action.href} intent={intent} {...look} />
  return (
    <>
      <BareButton ref={button} {...place} {...look} intent={loss !== undefined && intent !== 'quiet' ? 'danger' : intent} busy={pending} aria-haspopup={loss !== undefined ? 'dialog' : undefined} onClick={() => (loss !== undefined ? setAsking(true) : run(action))} />
      {loss !== undefined && <Question title={`${action.label}?`} body={loss} label={action.label} isOpen={isAsking} isBusy={pending} onYes={async () => { await run(action); setAsking(false) }} onNo={() => setAsking(false)} returnTo={button} />}
    </>
  )
}

/** Something happens when you press it. The main one is filled, all others are underlined words. */
export const Button = ({ intent, name, className, ...action }: Action & Look) => <ActionButton action={action as Action} intent={intent} name={name} className={cn('self-start justify-self-start', className)} />
