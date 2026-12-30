import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Bone, wide } from './Bone.tsx'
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

/** In the place of rows that load: of a List with a note below each name and maybe a logo, of a Form in rows, or of Facts. `className` can give them another height. */
export const RowsLoading = ({ of = 'list', count = 3, hasLogo = false, className }: { of?: 'list' | 'form' | 'facts'; count?: number; hasLogo?: boolean; className?: string }) => (
  <ul className={cn(of === 'list' ? 'border-t *:min-h-17 *:border-b' : of === 'form' ? '*:min-h-14' : '*:min-h-13 *:border-b', className)}>{Array.from({ length: count }, (_, i) => (
    <li key={i} className="flex items-center gap-x-4">
      {hasLogo && <Bone className="size-7.5" />}
      {of === 'facts' ? <><Bone className="h-4 w-16" /><Bone className={cn('ml-3 h-4', wide(i))} /></> : <span className="flex flex-1 flex-col gap-2"><Bone className={cn('h-4', wide(i))} />{of === 'list' && <Bone className="h-3 w-20" />}</span>}
      {of === 'form' && <Bone className="h-(--control-h) w-30 rounded-lg" />}
    </li>
  ))}</ul>
)

type Fact = { label: string; icon?: ReactNode; value: ReactNode }
/** What there is to know of one thing. */
export const Facts = ({ items, className }: { items: readonly Fact[]; className?: string }) => (
  <dl className={cn('grid grid-cols-[auto_minmax(0,1fr)] *:flex *:min-h-13 *:items-center *:gap-2.5 *:border-b *:py-1.75', className)}>
    {items.flatMap(({ label, icon, value }) => [<dt key={label} className="pr-9 text-muted-foreground">{icon}{label}</dt>, <dd key={`${label} is`} className="flex-wrap">{value}</dd>])}
  </dl>
)
