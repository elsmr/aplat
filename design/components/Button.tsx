import { useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode, RefObject } from 'react'
import { Button as Press } from '@base-ui/react/button'
import { cn } from 'cn'
import { Loader2 } from 'lucide-react'
import { Link } from 'wouter'
import { Icon } from './Icon.tsx'
import type { IconName } from './Icon.tsx'
import { notify } from './Messages.tsx'
import { Question } from './Question.tsx'

type Run = { label: string; onClick: () => unknown; /** What will be lost. Asks before running, and the button is red. */ confirm?: string; /** Message shown when it worked. */ done?: string }
export type Action = { icon?: IconName } & ({ label: string; href: string; onClick?: never; confirm?: never; done?: never } | (Run & { href?: never }))
export type Intent = 'primary' | 'secondary' | 'quiet' | 'danger'

/** A link that stays in the app when it can, and else opens beside it. */
export function Anchor({ href, ...props }: { href: string; className?: string; children?: ReactNode; 'aria-current'?: 'page'; 'aria-label'?: string; title?: string }) {
  if (href.startsWith('/')) return <Link href={href} {...props} />
  return <a href={href} {...props} {...(/^https?:/.test(href) && { rel: 'noreferrer', target: '_blank' })} />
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

const intents: Record<Intent, string> = {
  primary: 'border-(--kit-primary-edge) bg-primary px-4 text-primary-foreground hover:bg-(--kit-primary-hover) active:bg-(--kit-primary-pressed)',
  secondary: 'border-input px-4 hover:bg-(--kit-selected)',
  quiet: 'border-transparent px-2.5 hover:bg-(--kit-selected)',
  danger: 'border-(--kit-danger-edge) bg-(--kit-danger-fill) px-4 text-(--kit-on-danger) hover:bg-(--kit-danger-hover) active:bg-(--kit-danger-pressed)',
}

type BareProps = Omit<ComponentProps<'button'>, 'children'> & { label: string; icon?: IconName; /** For what everybody knows, where words would be too many. A screen reader still says the label. */ iconOnly?: boolean; intent?: Intent; /** What it started has not finished. */ busy?: boolean; href?: string }
/** Only looks and can be pressed. For the parts of a form or a dialog that are buttons too. */
export function BareButton({ intent = 'secondary', label, icon, iconOnly = false, busy = false, href, className, ...control }: BareProps) {
  const look = cn(
    'inline-flex h-(--control-h) shrink-0 items-center justify-center gap-2 rounded-lg border bg-clip-padding',
    'text-sm font-medium whitespace-nowrap select-none',
    'transition-colors',
    'disabled:pointer-events-none disabled:opacity-50',
    intents[intent],
    iconOnly && 'w-(--control-h) px-0',
    className,
  )
  const named = { 'aria-label': control['aria-label'] ?? (iconOnly ? label : undefined), title: iconOnly ? label : undefined }
  const inside = <>{busy ? <Loader2 aria-hidden className="size-4.5 animate-spin" /> : icon && <Icon name={icon} />}{!iconOnly && <span>{label}</span>}</>
  if (href !== undefined) return <Anchor href={href} {...named} className={look}>{inside}</Anchor>
  return <Press data-slot="button" aria-busy={busy || undefined} {...control} {...named} className={look}>{inside}</Press>
}

const DESTRUCTIVE = /^(delete|erase|revoke|wipe)\b/i
/** Destructive labels ask even if the author did not say what is lost. Then the question is only the label. */
export const warning = ({ label, onClick, confirm }: Action) => confirm ?? (onClick && DESTRUCTIVE.test(label) ? '' : undefined)

type Look = { intent?: Exclude<Intent, 'danger'>; iconOnly?: boolean; /** Tells apart buttons with the same label, such as one for each app. */ name?: string; className?: string }
/** A Button for an action that comes as data. */
export function ActionButton({ action, intent = 'secondary', iconOnly, name, className }: Look & { action: Action }) {
  const { pending, run } = useRun()
  const [isAsking, setAsking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const place = useKeepPlace(button, isAsking)
  const loss = warning(action)
  const look = { label: action.label, icon: action.icon, iconOnly, className, 'aria-label': name && `${action.label}, ${name}` }
  if (action.href !== undefined) return <BareButton href={action.href} intent={intent} {...look} />
  return (
    <>
      <BareButton ref={button} {...place} {...look} intent={loss !== undefined && intent !== 'quiet' ? 'danger' : intent} busy={pending} aria-haspopup={loss !== undefined ? 'dialog' : undefined} onClick={() => (loss !== undefined ? setAsking(true) : run(action))} />
      {loss !== undefined && <Question title={`${action.label}?`} body={loss} label={action.label} isOpen={isAsking} isBusy={pending} onYes={async () => { await run(action); setAsking(false) }} onNo={() => setAsking(false)} returnTo={button} />}
    </>
  )
}

/** Something happens when you press it. The main one is filled, the usual ones have an edge, and quiet ones are only words. */
export const Button = ({ intent, iconOnly, name, className, ...action }: Action & Look) => <ActionButton action={action as Action} intent={intent} iconOnly={iconOnly} name={name} className={cn('self-start justify-self-start', className)} />
