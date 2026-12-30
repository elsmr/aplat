import type { ReactNode } from 'react'
import { Tabs as Base } from '@base-ui/react/tabs'
import { cn } from 'cn'
import { Icon } from './Icon.tsx'
import type { IconName } from './Icon.tsx'

type Props = { label: string; items: { label: string; icon?: IconName; content: ReactNode }[]; className?: string }
/** Parts of one page of which one shows. The open one has a thick line. */
export const Tabs = ({ label, items, className }: Props) => (
  <Base.Root defaultValue={0} className={cn('flex flex-col gap-6.5', className)}>
    <Base.List aria-label={label} className="flex gap-6.5 overflow-x-auto border-b">
      {items.map((item, i) => (
        <Base.Tab key={item.label} value={i} className="relative inline-flex h-11 items-center gap-2 text-sm font-medium whitespace-nowrap text-muted-foreground outline-offset-[-3px]! after:absolute after:inset-x-0 after:bottom-0 after:h-0.75 hover:text-foreground data-active:text-foreground data-active:after:bg-foreground">{item.icon && <Icon name={item.icon} />}{item.label}</Base.Tab>
      ))}
    </Base.List>
    {items.map((item, i) => <Base.Panel key={item.label} value={i} className="min-w-0 flex-1 text-base outline-none">{item.content}</Base.Panel>)}
  </Base.Root>
)
