import { useRef, useState } from 'react'
import { Menu } from '@base-ui/react/menu'
import { cn } from 'cn'
import { Anchor, BareButton, useRun, warning } from './Button.tsx'
import type { Action, Intent } from './Button.tsx'
import { Icon } from './Icon.tsx'
import type { IconName } from './Icon.tsx'
import { Question } from './Question.tsx'
import { Tag } from './Tag.tsx'

const item = 'flex min-h-(--option-h) w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm font-medium select-none data-highlighted:bg-(--kit-selected)'

type Props = {
  /** On the button. With `iconOnly` only a screen reader says it. */
  label: string
  icon?: IconName
  iconOnly?: boolean
  intent?: Exclude<Intent, 'danger'>
  /** Links and actions. A `tag` says how it is now. */
  items: readonly (Action & { tag?: string })[]
  /** Opens as soon as someone points at it. For what people only want to read. */
  onHover?: boolean
  side?: 'top' | 'bottom'
  align?: 'start' | 'end'
  className?: string
}
/** A small list that floats, for what is seldom needed. Arrow keys go through it, and Escape closes it. */
export function Popover({ label, icon, iconOnly, intent, items, onHover = false, side = 'bottom', align = 'end', className }: Props) {
  const { pending, run } = useRun()
  // The list closes before the question is there, so the question cannot be in it.
  const [asked, ask] = useState<Action | null>(null)
  const [isAsking, setAsking] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const choose = (action: Action) => {
    if (action.href !== undefined) return
    if (warning(action) === undefined) return run(action)
    ask(action)
    setAsking(true)
  }
  return (
    <>
      <Menu.Root modal={false}>
        <Menu.Trigger openOnHover={onHover} closeDelay={150} render={<BareButton ref={button} label={label} icon={icon} iconOnly={iconOnly} intent={intent} busy={pending} className={cn(onHover && '[&>span]:border-b-2 [&>span]:border-dotted [&>span]:border-input', className)} />} />
        <Menu.Portal>
          <Menu.Positioner side={side} align={align} sideOffset={6} collisionPadding={16} className="isolate z-40">
            <Menu.Popup className="on-page max-h-(--available-height) min-w-64 origin-(--transform-origin) overflow-y-auto rounded-xl bg-popover p-2 text-popover-foreground shadow-md ring-1 ring-border outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0">
              {items.map(({ tag, ...action }) => {
                const inside = <>{action.icon && <Icon name={action.icon} />}{action.label}{tag && <Tag className="ml-auto">{tag}</Tag>}</>
                return action.href !== undefined
                  ? <Menu.LinkItem key={action.label} closeOnClick render={<Anchor href={action.href} />} className={item}>{inside}</Menu.LinkItem>
                  : <Menu.Item key={action.label} onClick={() => { void choose(action) }} className={item}>{inside}</Menu.Item>
              })}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {asked && <Question title={`${asked.label}?`} body={warning(asked)} label={asked.label} isOpen={isAsking} isBusy={pending} onYes={async () => { if (asked.onClick) await run(asked); setAsking(false) }} onNo={() => setAsking(false)} returnTo={button} />}
    </>
  )
}
