import type { CSSProperties, ReactElement } from 'react'
import { cn } from 'cn'
import { Picture } from './Picture.tsx'
import type { Source, Tones } from './Picture.tsx'

export type ScreenModel = {
  name: string
  pixels: [across: number, down: number]
  /** Of the glass, from corner to corner. */
  inches: number
  housing?: 'light' | 'dark'
  /** The edge below the glass is wider, as on an e-reader. */
  chin?: boolean
  tones?: Tones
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
  /** An image, or something drawn here for a screen that nobody has yet. */
  picture: Source | ReactElement
  /** What the picture says to someone who cannot see it. Empty where that is written beside it. */
  alt?: string
  /** The most room it may take, across and down, such as ['100cqw', '40svh']. Without it `--inch` says how large an inch is, as in a Wall. */
  within?: [across: string, down: string]
  /** Then it is never larger than next to this one, with the same room. */
  nextTo?: ScreenModel
  /** Only the glass. */
  bare?: boolean
  /** The same on two pages, and it moves from one to the other. */
  moves?: string
  className?: string
}
/** A screen with its real picture, drawn to scale. */
export const Screen = ({ screen, picture, alt = `What ${screen.name} shows`, within, nextTo, bare = false, moves, className }: Props) => {
  const { glass, whole } = sizeOf(screen)
  const [across, down] = bare ? glass : whole
  const widest = Math.max(across, nextTo ? sizeOf(nextTo).whole[0] : 0)
  const inch = (inches: number) => `calc(var(--inch) * ${inches})`
  return (
    <span
      style={{ ...(within && { '--inch': `min(${within[0]} / ${widest}, ${within[1]} / ${down})` }), ...(!bare && { padding: inch(EDGE), paddingBottom: inch(screen.chin ? CHIN : EDGE), borderRadius: inch(0.1) }), viewTransitionName: moves && `frame-${moves}` } as CSSProperties}
      className={cn('block w-fit shrink-0 ring-1', bare ? 'bg-(--kit-paper) ring-border' : screen.housing === 'dark' ? 'bg-(--kit-housing) ring-(--kit-housing)' : 'bg-(--kit-house) ring-(--kit-house-line)', bare && 'overflow-hidden rounded-sm', className)}
    >
      {typeof picture !== 'object' || picture === null
        ? <Picture tones={screen.tones} src={picture} alt={alt} style={{ width: inch(glass[0]), height: inch(glass[1]), viewTransitionName: moves }} className="block max-w-none bg-(--kit-paper) object-cover" />
        : <span style={{ width: inch(glass[0]), height: inch(glass[1]), viewTransitionName: moves }} className="block overflow-hidden bg-(--kit-paper) text-(--kit-ink)">{picture}</span>}
    </span>
  )
}
