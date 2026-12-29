import type { CSSProperties } from 'react'
import { cn } from 'cn'
import { Anchor, Button } from './Button.tsx'
import { Screen, sizeOf } from './Screen.tsx'
import type { ScreenModel } from './Screen.tsx'

export type OnWall = { screen: ScreenModel; picture: string; /** What it shows, or what it waits for. */ says: string; href: string; moves?: string }

/** Between two screens, and what the link to add one takes, in rem. */
const [GAP, ADD] = [3, 8.25]
/** One scale for all, so that they fit side by side. On a phone the widest one fills a line. Many screens go on the next line before they get too small to read. */
const scaleOf = (screens: OnWall[]) => {
  const [across, down] = [0, 1].map((side) => screens.map(({ screen }) => sizeOf(screen).whole[side]))
  const sum = across.reduce((total, inches) => total + inches, 0)
  return {
    '--narrow': `calc(100cqw / ${Math.max(...across)})`,
    '--wide': `max(1.25rem, min((100cqw - ${GAP * screens.length + ADD}rem) / ${sum}, max(14.5rem, 34svh) / ${Math.max(...down)}))`,
  } as CSSProperties
}

/** All screens of a home, side by side and to scale. Each one leads to what it shows. */
export const Wall = ({ screens, add, className }: { screens: OnWall[]; add?: { label: string; href: string }; className?: string }) => (
  <div className={cn('@container', className)}>
    <div style={scaleOf(screens)} className="flex flex-wrap items-end gap-x-12 gap-y-7 [--inch:var(--narrow)] @3xl:[--inch:var(--wide)]">
      <ul aria-label="Screens" className="contents">
        {screens.map(({ screen, picture, says, href, moves }) => (
          <li key={href} className="w-min">
            <Anchor href={href} className="group block rounded-md outline-offset-8 outline-ring focus-visible:outline-3">
              <Screen screen={screen} picture={picture} alt="" moves={moves} className="outline-offset-3 outline-foreground group-hover:outline-3" />
              <span className="mt-3 block font-medium">{screen.name}</span>
              <span className="block text-muted-foreground">{says}</span>
            </Anchor>
          </li>
        ))}
      </ul>
      {add && <Button {...add} className="-mb-2 self-end @3xl:ml-auto" />}
    </div>
  </div>
)
