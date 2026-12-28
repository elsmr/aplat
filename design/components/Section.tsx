import { createContext, useContext, useId } from 'react'
import type { ReactNode } from 'react'
import { cn } from 'cn'
import { ActionButton } from './Button.tsx'
import type { Action } from './Button.tsx'

const Level = createContext(2)
/** The heading level that fits here. */
export const useHeading = () => `h${Math.min(6, useContext(Level))}` as 'h2'

/** A part of a page. Sections in it get the next heading level. */
export function Section({ title, body, actions, className, children }: { title: string; body?: string; actions?: Action[]; className?: string; children?: ReactNode }) {
  const [level, id, Heading] = [useContext(Level), useId(), useHeading()]
  return (
    <section aria-labelledby={id} className={cn('flex flex-col gap-4', className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex flex-col gap-1">
          <Heading id={id} className={cn('font-heading', level === 2 ? 'text-lg' : 'text-base font-semibold')}>{title}</Heading>
          {body && <p className="max-w-prose text-base text-muted-foreground">{body}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions.map((action) => <ActionButton key={action.label} action={action} />)}</div>}
      </div>
      <div className="flex min-w-0 flex-col gap-4"><Level value={level + 1}>{children}</Level></div>
    </section>
  )
}
