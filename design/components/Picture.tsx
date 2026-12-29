import { useId } from 'react'
import type { ComponentProps } from 'react'

type Colour = readonly [red: number, green: number, blue: number]
/** What white and black become on a glass, each 0 to 255. */
export type Tones = { paper: Colour; ink: Colour }

/** What a screen shows: the server draws in black and white, and here it gets the paper and ink of that glass, also what is still empty. */
export function Picture({ tones, alt, style, ...image }: Omit<ComponentProps<'img'>, 'id' | 'alt'> & { alt: string; tones?: Tones }) {
  const id = useId()
  const line = (i: number) => ({ type: 'linear' as const, slope: (tones!.paper[i] - tones!.ink[i]) / 255, intercept: tones!.ink[i] / 255 })
  return (
    <>
      {tones && <svg aria-hidden width="0" height="0" className="absolute"><filter id={id} colorInterpolationFilters="sRGB"><feComponentTransfer><feFuncR {...line(0)} /><feFuncG {...line(1)} /><feFuncB {...line(2)} /></feComponentTransfer></filter></svg>}
      <img draggable={false} {...image} alt={alt} style={{ ...style, ...(tones && { filter: `url(#${id})`, background: '#fff' }) }} />
    </>
  )
}
