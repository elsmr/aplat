import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Anchor } from './Button.tsx'

/** Things below each other, with a thin line between them. Put a Row in it for each. */
export const List = ({ label, className, children }: { label?: string; className?: string; children: ReactNode }) => <ul aria-label={label} className={cn('border-t', className)}>{children}</ul>

type RowProps = { /** An icon or a small picture. */ before?: ReactNode; title: string; note?: ReactNode; href?: string; className?: string; /** What someone can do with it, or a Tag. */ children?: ReactNode }
export const Row = ({ before, title, note, href, className, children }: RowProps) => (
  <li className={cn('flex min-h-17 items-center gap-x-4 border-b py-3', className)}>
    {before}
    <div className="min-w-0 flex-1 leading-snug">
      <p className="font-medium wrap-anywhere">{href ? <Anchor href={href} className="hover:underline underline-offset-4">{title}</Anchor> : title}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
    {children && <div className="flex shrink-0 items-center gap-1">{children}</div>}
  </li>
)

type Fact = { label: string; icon?: ReactNode; value: ReactNode }
/** What there is to know of one thing. */
export const Facts = ({ items, className }: { items: readonly Fact[]; className?: string }) => (
  <dl className={cn('grid grid-cols-[auto_minmax(0,1fr)] *:flex *:min-h-13 *:items-center *:gap-2.5 *:border-b *:py-1.75', className)}>
    {items.flatMap(({ label, icon, value }) => [<dt key={label} className="pr-9 text-muted-foreground">{icon}{label}</dt>, <dd key={`${label} is`} className="flex-wrap">{value}</dd>])}
  </dl>
)
