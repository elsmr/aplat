import type { ReactNode } from 'react'
import { Bone, wide } from './Bone.tsx'
import { useHeading } from './Section.tsx'

/** What to do, one after the other. */
export const Steps = ({ items }: { items: readonly { title: string; content: ReactNode }[] }) => {
  const Heading = useHeading()
  return (
    <ol className="flex flex-col">
      {items.map(({ title, content }, i) => (
        <li key={title} className="relative grid grid-cols-[1.875rem_minmax(0,1fr)] gap-x-4 pb-7.5 last:pb-0 not-last:before:absolute not-last:before:top-9 not-last:before:bottom-1.5 not-last:before:left-3.5 not-last:before:w-0.5 not-last:before:bg-border">
          <span aria-hidden className="grid size-7.5 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground">{i + 1}</span>
          <div className="flex min-w-0 flex-col gap-3"><Heading className="leading-7.5 font-medium">{title}</Heading>{content}</div>
        </li>
      ))}
    </ol>
  )
}
/** In the place of Steps that load. */
export const StepsLoading = ({ count = 3 }: { count?: number }) => (
  <div className="flex flex-col gap-7.5">{Array.from({ length: count }, (_, i) => (
    <div key={i} className="grid grid-cols-[1.875rem_minmax(0,1fr)] gap-x-4"><Bone className="size-7.5 rounded-full" /><div className="flex flex-col gap-3 pt-1.5"><Bone className={`h-4 ${wide(i)}`} /><Bone className="h-18 rounded-xl" /></div></div>
  ))}</div>
)
