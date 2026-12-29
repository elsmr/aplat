import type { ReactNode } from 'react'
import { Main } from './Page.tsx'

/** As high as the window: words on the left, a screen as large as it fits on the right. On a phone the screen comes first. Its `columns` go on what is in it. */
export const Stage = ({ title, children }: { title: string; children: ReactNode }) => (
  <Main title={title} className="mx-auto w-full max-w-(--kit-max-width) p-4 [--high:42svh] md:h-[calc(100svh-7.5rem)] md:px-(--pad) md:pt-1.5 md:pb-3 md:[--high:calc(100svh-13rem)]">{children}</Main>
)
export const columns = 'grid gap-x-13 gap-y-4.5 md:h-full md:grid-cols-[clamp(20rem,30vw,27rem)_minmax(0,1fr)]'
