import type { ReactNode } from 'react'

/** What to do, one after the other. */
export const Steps = ({ items }: { items: readonly { title: string; content: ReactNode }[] }) => (
  <ol className="flex flex-col">
    {items.map(({ title, content }, i) => (
      <li key={title} className="relative grid grid-cols-[1.875rem_minmax(0,1fr)] gap-x-4 pb-7.5 last:pb-0 not-last:before:absolute not-last:before:top-9 not-last:before:bottom-1.5 not-last:before:left-3.5 not-last:before:w-0.5 not-last:before:bg-border">
        <span aria-hidden className="grid size-7.5 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground">{i + 1}</span>
        <div className="flex min-w-0 flex-col gap-3"><h3 className="leading-7.5 font-medium">{title}</h3>{content}</div>
      </li>
    ))}
  </ol>
)
