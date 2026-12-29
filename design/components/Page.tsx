import { createContext, useContext, useEffect, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { cn } from 'cn'
import { ChevronLeft } from 'lucide-react'
import { useLocation } from 'wouter'
import { Anchor } from './Button.tsx'

let visited: string | null = null
const Whole = createContext<{ title: string; heading: RefObject<HTMLHeadingElement | null> }>(null!)

/** The part of the screen that is this page. It names the window, and needs one PageTitle in it. The link that skips the menu leads here. */
export function Main({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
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
  return <Whole value={{ title, heading }}><main id="main" tabIndex={-1} className={cn('outline-none', className)}>{children}</main></Whole>
}
/** The h1. After a navigation it takes focus, so that a screen reader says where someone is. */
export const PageTitle = ({ className }: { className?: string }) => {
  const { title, heading } = useContext(Whole)
  return <h1 ref={heading} tabIndex={-1} className={cn('font-heading text-xl text-balance', className)}>{title}</h1>
}

type Props = { title: string; body?: string; back?: { label: string; href: string }; className?: string; children: ReactNode }
/** A page that people work in: its title, and what it is about. */
export const Page = ({ title, body, back, className, children }: Props) => (
  <Main title={title} className={cn('mx-auto flex w-full max-w-(--kit-max-width) flex-1 flex-col gap-6 p-4 md:p-(--pad)', className)}>
    <header className="flex flex-col gap-2">
      {back && <Anchor href={back.href} className="-ml-1 inline-flex min-h-6 items-center gap-1 self-start rounded-md pr-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft aria-hidden className="size-4" />{back.label}</Anchor>}
      <PageTitle className="min-w-0" />
      {body && <p className="max-w-prose text-base text-muted-foreground">{body}</p>}
    </header>
    {children}
  </Main>
)
