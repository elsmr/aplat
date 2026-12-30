import { cn } from 'cn'
import { ActionButton } from './Button.tsx'
import type { Action } from './Button.tsx'
import { ToneIcon } from './Status.tsx'
import type { Tone } from './Status.tsx'

const soft: Record<Tone, string> = { neutral: 'bg-(--kit-selected)', success: 'bg-(--kit-success-soft)', warning: 'bg-(--kit-warning-soft)', danger: 'bg-(--kit-danger-soft)' }

/** Stays on the page. For the result of an action use notify(). */
export const Alert = ({ title, body, tone = 'neutral', action, className }: { title: string; body?: string; tone?: Tone; action?: Action; className?: string }) => (
  <div role="note" className={cn('flex flex-wrap items-start gap-x-3 gap-y-3 rounded-2xl px-4 py-3', soft[tone], className)}>
    <ToneIcon tone={tone} className="mt-0.5" />
    <div className="min-w-48 flex-1"><p className="text-base font-semibold">{title}</p>{body && <p className="text-base text-muted-foreground">{body}</p>}</div>
    {action && <ActionButton action={action} className="self-start" />}
  </div>
)
