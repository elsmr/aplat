import type { ReactNode } from 'react'
import { Main, PageTitle } from './Page.tsx'
import { Screen } from './Screen.tsx'
import type { ScreenModel } from './Screen.tsx'

type Props = { title: string; screen: ScreenModel; picture: string; moves: string; /** What there is to know and to do. */ about: ReactNode; children: ReactNode }
/** A page about one screen: large, with its title beside it, and below that what else there is. */
export const ScreenPage = ({ title, screen, picture, moves, about, children }: Props) => (
  <Main title={title} className="mx-auto flex w-full max-w-(--kit-max-width) flex-col gap-10 p-4 md:gap-13 md:px-(--pad) md:pb-7">
    <section className="@container">
      <div className="grid items-center gap-x-13 gap-y-5 @3xl:grid-cols-[auto_minmax(0,1fr)]">
        <Screen screen={screen} picture={picture} moves={moves} within={['max(52cqw, min(100cqw, 30rem))', 'max(15.5rem, 40svh)']} />
        <div className="flex flex-col items-start gap-1.5"><PageTitle />{about}</div>
      </div>
    </section>
    {children}
  </Main>
)

/** As high as the window: words on the left, a screen as large as it fits on the right. On a phone the screen comes first. Its `columns` go on what is in it. */
export const Stage = ({ title, children }: { title: string; children: ReactNode }) => (
  <Main title={title} className="mx-auto w-full max-w-(--kit-max-width) p-4 [--high:42svh] md:h-[calc(100svh-7.5rem)] md:px-(--pad) md:pt-1.5 md:pb-0 md:[--high:calc(100svh-13rem)]">{children}</Main>
)
export const columns = 'grid gap-x-13 gap-y-4.5 md:h-full md:grid-cols-[clamp(20rem,30vw,27rem)_minmax(0,1fr)]'
