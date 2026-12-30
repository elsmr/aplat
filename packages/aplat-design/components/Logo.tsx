import { cn } from 'cn'
import name from '../logo/logo.svg'
import mark from '../logo/mark.svg'

/** The logo, in the colour of the text around it. `markOnly` is for places that are too small for the name. */
export const Logo = ({ markOnly = false, className }: { markOnly?: boolean; className?: string }) => (
  <span role="img" aria-label="Aplat" style={{ mask: `url("${markOnly ? mark : name}") left / contain no-repeat` }} className={cn('block h-8 bg-current', markOnly ? 'aspect-square' : 'aspect-[438.2/122]', className)} />
)
