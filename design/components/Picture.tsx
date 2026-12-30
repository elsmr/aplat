import { useId } from 'react'
import type { ComponentProps } from 'react'
import { cn } from 'cn'

type Colour = readonly [red: number, green: number, blue: number]
/** What white and black become on a glass, each 0 to 255. */
export type Tones = { paper: Colour; ink: Colour }

/** Paper that waits. */
const EMPTY = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E'
/** Paper with a small sign in the middle: a picture with a line through it. */
const NONE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -60 144 144" fill="none" stroke="#777" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m2 2 20 20M10.4 10.4a2 2 0 1 1-2.8-2.8M13.5 13.5 6 21M18 12l3 3M3.6 3.6A2 2 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.6 0 1-.2 1.4-.6M21 15V5a2 2 0 0 0-2-2H9"/></svg>')}`

/** An address, null where there is no picture, and undefined while it loads. */
export type Source = string | null | undefined

/** What a screen shows: the server draws in black and white, and here it gets the paper and ink of that glass, also what is still empty. */
export function Picture({ src, tones, alt, style, className, ...image }: Omit<ComponentProps<'img'>, 'id' | 'alt' | 'src'> & { src: Source; alt: string; tones?: Tones }) {
  const id = useId()
  const line = (i: number) => ({ type: 'linear' as const, slope: (tones!.paper[i] - tones!.ink[i]) / 255, intercept: tones!.ink[i] / 255 })
  return (
    <>
      {tones && <svg aria-hidden width="0" height="0" className="absolute"><filter id={id} colorInterpolationFilters="sRGB"><feComponentTransfer><feFuncR {...line(0)} /><feFuncG {...line(1)} /><feFuncB {...line(2)} /></feComponentTransfer></filter></svg>}
      <img draggable={false} {...image} src={src === undefined ? EMPTY : src ?? NONE} alt={src === null && alt ? 'There is no picture' : alt} className={cn(src === undefined && 'loading-paper', className)} style={{ ...style, ...(tones && { filter: `url(#${id})`, background: '#fff' }) }} />
    </>
  )
}
