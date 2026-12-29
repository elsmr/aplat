import type { CSSProperties } from 'react'
import { cn } from 'cn'

export type ScreenModel = {
  name: string
  pixels: [across: number, down: number]
  /** Of the glass, from corner to corner. */
  inches: number
  housing?: 'light' | 'dark'
  /** The edge below the glass is wider, as on an e-reader. */
  chin?: boolean
}

/** Of the housing around the glass, in inches. */
const [EDGE, CHIN] = [0.24, 0.5]
/** Of the glass, and with the housing around it: across and down, in inches. */
export const sizeOf = ({ pixels: [across, down], inches, chin }: ScreenModel) => {
  const [x, y] = [across, down].map((pixels) => (pixels * inches) / Math.hypot(across, down))
  return { glass: [x, y], whole: [x + 2 * EDGE, y + EDGE + (chin ? CHIN : EDGE)] }
}

type Props = {
  screen: ScreenModel
  picture: string
  /** What the picture says to someone who cannot see it. Empty where that is written beside it. */
  alt?: string
  /** The most room it may take, across and down, such as ['100cqw', '40svh']. Without it `--inch` says how large an inch is, as in a Wall. */
  within?: [across: string, down: string]
  /** Only the glass. */
  bare?: boolean
  /** The same on two pages, and it moves from one to the other. */
  moves?: string
  className?: string
}
/** A screen with its real picture, drawn to scale. */
export const Screen = ({ screen, picture, alt = `What ${screen.name} shows`, within, bare = false, moves, className }: Props) => {
  const { glass, whole } = sizeOf(screen)
  const [across, down] = bare ? glass : whole
  const inch = (inches: number) => `calc(var(--inch) * ${inches})`
  return (
    <span
      style={{ ...(within && { '--inch': `min(${within[0]} / ${across}, ${within[1]} / ${down})` }), ...(!bare && { padding: inch(EDGE), paddingBottom: inch(screen.chin ? CHIN : EDGE), borderRadius: inch(0.1) }), viewTransitionName: moves && `frame-${moves}` } as CSSProperties}
      className={cn('block w-fit shrink-0 bg-(--kit-paper) ring-1 ring-border', screen.housing === 'dark' && !bare && 'bg-(--kit-housing)', bare && 'overflow-hidden rounded-sm', className)}
    >
      <img
        src={picture} alt={alt} style={{ width: inch(glass[0]), height: inch(glass[1]), viewTransitionName: moves }}
        className={cn('block max-w-none bg-(--kit-paper) object-cover', !bare && screen.housing !== 'dark' && 'ring-1 ring-poster/15')}
      />
    </span>
  )
}
