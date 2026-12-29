import type { ReactNode } from 'react'
import { Tabs as Base } from '@base-ui/react/tabs'
import { cn } from 'cn'

type Props = { label: string; items: { label: string; content: ReactNode }[]; className?: string }
/** Parts of one page of which one shows. The open one has a thick line. */
export const Tabs = ({ label, items, className }: Props) => (
  <Base.Root defaultValue={0} className={cn('flex flex-col gap-4', className)}>
    <div className="-mx-1 max-w-full overflow-x-auto px-1">
      <Base.List aria-label={label} className="inline-flex h-(--control-h) w-fit items-center justify-center gap-6">
        {items.map((item, i) => (
          <Base.Tab key={item.label} value={i} className="relative inline-flex h-[calc(100%-1px)] items-center justify-center border border-transparent py-0.5 text-sm font-medium whitespace-nowrap text-muted-foreground outline-ring transition-all after:absolute after:inset-x-0 after:bottom-1 after:h-0.75 after:bg-foreground after:opacity-0 after:transition-opacity hover:text-foreground focus-visible:outline-3 focus-visible:-outline-offset-3 data-active:text-foreground data-active:after:opacity-100">{item.label}</Base.Tab>
        ))}
      </Base.List>
    </div>
    {items.map((item, i) => <Base.Panel key={item.label} value={i} className="flex-1 text-base outline-none">{item.content}</Base.Panel>)}
  </Base.Root>
)
