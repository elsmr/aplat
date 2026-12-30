import { useLayoutEffect, useRef, useState } from 'react'
import { Button, Icon } from '@elsmr/aplat-design'
import { cn } from 'cn'
import type { Found } from '../install.ts'
import type { Line } from './useInstaller.ts'

const timeOf = (seconds: number) => `${Math.floor(seconds / 60)}:${`${seconds % 60}`.padStart(2, '0')}`
/** Near enough to the end to follow what comes. */
const NEAR = 32

/** Only when the person asks for it, because the file has the password of the Wi-Fi in it. */
const save = ({ copy, mac }: Found) => {
  const address = URL.createObjectURL(new Blob([new Uint8Array(copy)]))
  Object.assign(document.createElement('a'), { href: address, download: `old-settings-${mac.replaceAll(':', '')}.bin` }).click()
  setTimeout(() => URL.revokeObjectURL(address), 60_000)
}

/** What the page does in grey, and what the screen says in black. */
export const Log = ({ lines, className }: { lines: readonly Line[], className?: string }) => {
  const list = useRef<HTMLOListElement>(null)
  const isFollowing = useRef(true)
  const [isCopied, setCopied] = useState(false)
  useLayoutEffect(() => { if (isFollowing.current) list.current?.scrollTo(0, list.current.scrollHeight) }, [lines])
  const copy = async () => {
    await navigator.clipboard.writeText(lines.map(({ seconds, text }) => `${timeOf(seconds)}  ${text}`).join('\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 2_000)
  }
  return (
    <section aria-labelledby="log" className={className}>
      <div className="flex items-center justify-between border-b"><h2 id="log" className="font-medium">Log</h2><Button intent="quiet" label={isCopied ? 'Copied' : 'Copy'} onClick={copy} className="-mr-2.5" /></div>
      <ol ref={list} tabIndex={0} aria-labelledby="log" onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => { isFollowing.current = scrollHeight - scrollTop - clientHeight < NEAR }} className="h-42 overflow-y-auto py-2 font-mono text-[0.8125rem] leading-relaxed text-muted-foreground">
        {lines.map(({ seconds, text, isFromScreen, copied }, i) => <li key={i} className="grid grid-cols-[3rem_minmax(0,1fr)]"><time>{timeOf(seconds)}</time><span className={cn('wrap-anywhere', isFromScreen && 'text-foreground')}>{text}{copied && <button type="button" onClick={() => save(copied)} className="link ml-3 inline-flex items-center gap-1.5"><Icon name="download" className="size-3.5" />Save</button>}</span></li>)}
      </ol>
    </section>
  )
}
