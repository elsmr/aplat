import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Bone } from './Bone.tsx'
import { Anchor } from './Button.tsx'
import { Screen } from './Screen.tsx'
import type { Source } from './Picture.tsx'
import type { ScreenModel } from './Screen.tsx'

export type OnShelf = { screen: ScreenModel; picture: Source; /** What it shows, or what is wrong. */ says: string; /** At the end of the line, such as its battery. */ more?: ReactNode; href: string; moves?: string }

const shelf = 'mx-[calc(50%-50vw)] flex snap-x snap-proximity items-end gap-6.5 overflow-x-auto px-(--edge) pt-2 pb-6.5 -outline-offset-2! [--edge:1rem] [--inch:2.15rem] [scroll-padding:0_var(--edge)] md:gap-11 md:[--edge:max(var(--pad),calc((100vw-var(--kit-max-width))/2+var(--pad)))] md:[--inch:3.175rem]'
/** All screens of a home in one line, on one scale and with the same ground below them. It goes from edge to edge of the window, and what does not fit scrolls sideways. */
export const Shelf = ({ screens, className }: { screens: readonly OnShelf[]; className?: string }) => (
  <ul
    tabIndex={0} aria-label="Your screens"
    className={cn(shelf, className)}
  >
    {screens.map(({ screen, picture, says, more, href, moves }) => (
      <li key={href} className="w-min shrink-0 snap-start">
        <Anchor href={href} className="group block rounded-md">
          <Screen screen={screen} picture={picture} alt="" moves={moves} className="outline-offset-3 outline-foreground group-hover:outline-3" />
          <span className="mt-3 flex min-h-13.5 items-center justify-between gap-3 leading-snug">
            <span className="min-w-0"><span className="block truncate font-medium">{screen.name}</span><span className="block truncate text-xs text-muted-foreground">{says}</span></span>
            {more && <span className="flex shrink-0 items-center gap-1.25 text-xs text-muted-foreground">{more}</span>}
          </span>
        </Anchor>
      </li>
    ))}
  </ul>
)
/** In the place of a Shelf that loads, with one screen like this. */
export const ShelfLoading = ({ screen }: { screen: ScreenModel }) => (
  <div className={shelf}><div className="w-min shrink-0"><Screen screen={screen} picture={undefined} alt="" /><span className="mt-3 flex min-h-13.5 flex-col justify-center gap-2"><Bone className="h-4 w-28" /><Bone className="h-3 w-20" /></span></div></div>
)
