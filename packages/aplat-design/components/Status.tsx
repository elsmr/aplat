import { cn } from 'cn'
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react'

export type Tone = 'neutral' | 'success' | 'warning' | 'danger'
const icons = { neutral: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert }
const inks: Record<Tone, string> = { neutral: 'text-foreground', success: 'text-success', warning: 'text-warning', danger: 'text-danger' }
/** The icon of a tone, in its colour. */
export const ToneIcon = ({ tone, className }: { tone: Tone; className?: string }) => {
  const Icon = icons[tone]
  return <Icon aria-hidden className={cn('size-4 shrink-0', inks[tone], className)} />
}

/** One line that changes by itself, such as "Saved" or "2 problems". Screen readers hear each change, so keep it on the page while it is empty. */
export const Status = ({ children, tone = 'neutral', className }: { children?: string; tone?: Tone; className?: string }) => (
  <p role="status" className={cn('flex min-h-5 items-center gap-1.5 text-sm text-muted-foreground', className)}>{children && <>{tone !== 'neutral' && <ToneIcon tone={tone} />}{children}</>}</p>
)
