import { cn } from 'cn'
import { Icon } from './Icon.tsx'
import type { IconName } from './Icon.tsx'

const looks = { plain: 'bg-subtle', line: 'text-muted-foreground ring-1 ring-input ring-inset', ink: 'bg-primary text-primary-foreground' }
/** One or two words about the thing beside it, such as "Built in". `line` is for what is less sure or less ours, `ink` for what asks for something. */
export const Tag = ({ children, look = 'plain', icon, className }: { children: string; look?: keyof typeof looks; icon?: IconName; className?: string }) => (
  <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-full px-2.25 py-1.25 text-[0.8125rem] leading-none font-medium whitespace-nowrap', looks[look], className)}>{icon && <Icon name={icon} className="size-3.25" />}{children}</span>
)
