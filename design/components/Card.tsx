import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Anchor } from './Button.tsx'
import { Picture } from './Picture.tsx'
import type { Tones } from './Picture.tsx'

type Props = { title: string; picture: string; tones?: Tones; href?: string; /** The same as `moves` of the Screen on its page. */ moves?: string; /** Beside the title. */ action?: ReactNode; /** Below it: tags, and a few quiet words. */ children?: ReactNode; className?: string }
/** A dashboard in a list: what is on the glass, its name, and what there is to know. With a `href` all of it is the link. */
export const Card = ({ title, picture, tones, href, moves, action, children, className }: Props) => {
  const inside = (
    <>
      <Picture tones={tones} src={picture} alt="" style={{ viewTransitionName: moves }} className="block h-auto w-full rounded-md bg-(--kit-paper) ring-1 ring-border outline-offset-3 outline-foreground group-hover/link:outline-3" />
      <span className="flex min-h-8 items-center justify-between gap-3 font-medium"><span className="min-w-0 wrap-anywhere">{title}</span>{action}</span>
      {children && <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">{children}</span>}
    </>
  )
  const look = cn('flex flex-col gap-2', className)
  return href ? <Anchor href={href} className={cn('group/link rounded-md', look)}>{inside}</Anchor> : <div className={look}>{inside}</div>
}
/** Cards side by side, as many as fit. */
export const Cards = ({ label, children }: { label?: string; children: ReactNode }) => <ul aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15.5rem),1fr))] gap-x-7 gap-y-7.5">{children}</ul>
