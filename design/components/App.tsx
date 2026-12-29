import { useEffect, useState } from 'react'
import type { ComponentType } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { cn } from 'cn'
import { PanelLeft } from 'lucide-react'
import { Route, Switch, useLocation } from 'wouter'
import { Anchor } from './Button.tsx'
import { Logo } from './Logo.tsx'
import { Messages } from './Messages.tsx'
import { ModeSwitch } from './ModeSwitch.tsx'
import { Page } from './Page.tsx'

type NavItem = { label: string; href: string }

function Nav({ label = 'Main', items, others = [], look, current, list, className }: { label?: string; items: readonly NavItem[]; /** Places that are not in it. */ others?: readonly NavItem[]; look: string; /** Added for the page that is open. */ current: string; list?: string; className?: string }) {
  const [path] = useLocation()
  const inside = (to: string) => path === to || path.startsWith(`${to.replace(/\/$/, '')}/`)
  return (
    <nav aria-label={label} className={className}>
      <ul className={cn('flex w-full min-w-0 flex-col gap-0.5', list)}>
        {items.map(({ label, href }) => {
          // The longest match wins, so "/" is not current on every page.
          const isCurrent = inside(href) && ![...items, ...others].some((other) => other.href.length > href.length && inside(other.href))
          return <li key={href} className="relative"><Anchor href={href} aria-current={isCurrent ? 'page' : undefined} className={cn('flex min-h-8 items-center rounded-md text-sm font-medium', look, isCurrent && current)}><span className="truncate">{label}</span></Anchor></li>
        })}
      </ul>
    </nav>
  )
}

/** The places as a menu, for where they do not fit on the line on top. */
function Menu({ nav, aside }: { nav: readonly NavItem[]; aside: readonly NavItem[] }) {
  const [isOpen, setOpen] = useState(false)
  const [path] = useLocation()
  // Not on a click: who uses this can take over the clicks on links.
  useEffect(() => setOpen(false), [path])
  return (
    <Dialog.Root open={isOpen} onOpenChange={setOpen}>
      <Dialog.Trigger aria-label="Open menu" className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-muted min-[22rem]:hidden"><PanelLeft className="size-4" /></Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/10 transition-opacity duration-150 supports-backdrop-filter:backdrop-blur-xs data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed inset-y-0 left-0 z-50 flex h-full w-3/4 flex-col border-r bg-background p-6 text-sm text-popover-foreground shadow-lg transition duration-200 ease-in-out data-ending-style:-translate-x-10 data-ending-style:opacity-0 data-starting-style:-translate-x-10 data-starting-style:opacity-0">
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <Nav items={nav} others={aside} look="text-lg" current="underline decoration-3 underline-offset-8" />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const bar = 'after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.75 hover:after:bg-foreground/40'

type Props = { /** Path to component. Read ":id" with useParams() of wouter. */ pages: Record<string, ComponentType>; nav: readonly NavItem[]; /** Places that people seldom need, small at the end of every page. */ aside?: readonly NavItem[] }
/** The frame around everything, once: one line on top with the few places there are. Only where they do not fit they are in a menu. */
export const App = ({ pages, nav, aside = [] }: Props) => (
  <>
    <div className="on-page flex min-h-svh w-full flex-col text-base">
      {/* It moves focus itself, so that no #main entry ends up in the history of the browser. */}
      <a href="#main" onClick={(event) => { event.preventDefault(); document.getElementById('main')?.focus() }} className="fixed top-2 left-2 z-50 -translate-y-20 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground opacity-0 focus:translate-y-0 focus:opacity-100">Skip to content</a>
      <header className="mx-auto flex h-14 w-full max-w-(--kit-max-width) items-center px-4 [view-transition-name:top] md:h-19 md:px-(--pad)">
        <Logo className="h-5.5 md:h-7" />
        <span className="ml-auto" />
        <Nav items={nav} others={aside} look={bar} current="after:bg-foreground hover:after:bg-foreground" list="flex-row gap-4 md:gap-7.5" className="max-[22rem]:hidden" />
        <Menu nav={nav} aside={aside} />
      </header>
      <Switch>
        {Object.entries(pages).map(([path, Component]) => <Route key={path} path={path} component={Component} />)}
        <Route><Page title="Page not found" back={nav[0]}><p className="text-base text-muted-foreground">This address does not exist. It may have moved.</p></Page></Route>
      </Switch>
      <footer className="mx-auto flex min-h-11 gap-x-4 w-full max-w-(--kit-max-width) items-start justify-between px-4 pb-3 md:px-(--pad)"><Nav label="More" items={aside} others={nav} look="min-h-6 font-normal text-muted-foreground hover:text-foreground" current="text-foreground" list="flex-row flex-wrap gap-x-5" /><ModeSwitch /></footer>
    </div>
    <Messages />
  </>
)
