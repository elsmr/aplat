import type { ReactNode } from 'react'
import { cn } from 'cn'
import { AppLogo } from './AppLogo.tsx'
import { ActionButton } from './Button.tsx'
import type { Action } from './Button.tsx'

type Props = {
  name: string
  /** An SVG file. */
  logo: string
  /** What a dashboard can show from it. */
  what: string
  isConnected?: boolean
  /** Connects it, or ends that. */
  action: Action
  /** What it needs first, such as a Form for its key. */
  children?: ReactNode
  /** The same in two lists, and it moves from one to the other. */
  moves?: string
  className?: string
}
/** An app that brings data, with its logo. One that is connected is calm: how to end that shows when you point at it. */
export const Connection = ({ name, logo, what, isConnected = false, action, children, moves, className }: Props) => (
  <div style={{ viewTransitionName: moves }} className={cn('group grid min-h-18 w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-4 border-b py-3 leading-snug', className)}>
    <AppLogo src={logo} />
    <div><p className="font-medium">{name}</p><p className="text-[0.94em] text-muted-foreground">{what}</p></div>
    {!children && <ActionButton action={action} name={name} intent={isConnected ? 'quiet' : 'secondary'} className={cn(isConnected && 'pointer-fine:not-focus-visible:not-group-hover:opacity-0')} />}
    {children && <div className="col-span-full pt-2.5">{children}</div>}
  </div>
)
