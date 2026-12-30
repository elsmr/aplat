import { createContext, useContext, useEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { cn } from 'cn'
import { useLocation } from 'wouter'
import { Bone } from './Bone.tsx'
import { Anchor } from './Button.tsx'
import { Icon } from './Icon.tsx'

let visited: string | null = null
const Whole = createContext<{ title: string; isLoading: boolean; heading: RefObject<HTMLHeadingElement | null> }>(null!)

/** The part of the screen that is this page. It names the window, and needs one PageTitle in it. The link that skips the menu leads here. */
export function Main({ title, isLoading = false, className, children }: { title: string; /** The title only says what kind of thing it is, because its name is not there yet. Nobody sees that. */ isLoading?: boolean; className?: string; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [path] = useLocation()
  useEffect(() => { document.title = `${title} · Aplat` }, [title])
  useEffect(() => {
    if (visited !== null && visited !== path) {
      window.scrollTo(0, 0)
      heading.current?.focus({ preventScroll: true })
    }
    visited = path
  }, [path])
  return <Whole value={{ title, isLoading, heading }}><main id="main" tabIndex={-1} className={cn('outline-none', className)}>{children}</main></Whole>
}
/** The h1. After a navigation it takes focus, so that a screen reader says where someone is. */
export const PageTitle = ({ className }: { className?: string }) => {
  const { title, isLoading, heading } = useContext(Whole)
  return <h1 ref={heading} tabIndex={-1} className={cn('font-heading text-xl text-balance', className)}>{isLoading ? <><span className="sr-only">{title}</span><span className="loading-in block"><Bone className="h-[0.8em] w-48" /></span></> : title}</h1>
}

type Props = { title: string; isLoading?: boolean; body?: string; back?: { label: string; href: string }; /** Beside the title: what it is, as a Tag. */ tags?: ReactNode; /** At the end of that line: what someone can do here. */ actions?: ReactNode; className?: string; children: ReactNode }
/** A page that people work in: its title, and what it is about. */
export const Page = ({ title, isLoading, body, back, tags, actions, className, children }: Props) => (
  <Main title={title} isLoading={isLoading} className={cn('mx-auto flex w-full max-w-(--kit-max-width) flex-1 flex-col gap-6.5 p-4 pb-14 md:px-(--pad) md:pt-3.5 md:pb-22', className)}>
    <header className="flex flex-col gap-2">
      {back && <Anchor href={back.href} className="inline-flex min-h-6 items-center gap-1.5 self-start rounded-md pr-1 text-xs text-muted-foreground hover:text-foreground"><Icon name="back" />{back.label}</Anchor>}
      <div className="flex flex-wrap items-center justify-between gap-x-4.5 gap-y-3">
        <div className="flex min-h-10.5 min-w-0 flex-wrap items-center gap-3"><PageTitle className="min-w-0" />{tags}</div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {body && <p className="max-w-prose text-base text-muted-foreground">{body}</p>}
    </header>
    {children}
  </Main>
)
