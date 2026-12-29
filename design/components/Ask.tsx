import { useState } from 'react'
import type { FormEvent } from 'react'
import { cn } from 'cn'
import { BareButton, Button, useRun } from './Button.tsx'

type Props = {
  /** What to say here. It is also its name for a screen reader. */
  label: string
  /** On the button. Without it nothing is sent, and `onChange` finds things while someone types. */
  send?: string
  /** What was typed stays when this fails. */
  onSend?: (text: string) => unknown
  /** While the agent works, the button stops it. */
  onStop?: () => unknown
  value?: string
  onChange?: (text: string) => void
  className?: string
}
/** Where you say what you want, in your own words. It grows with them. Enter sends, Shift and Enter makes a new line. */
export const Ask = ({ label, send, onSend, onStop, value, onChange, className }: Props) => {
  const [typed, setTyped] = useState('')
  const { pending, run } = useRun()
  const text = value ?? typed
  const change = (next: string) => { setTyped(next); onChange?.(next) }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (send && onSend && !onStop && text.trim() && await run({ label: send, onClick: () => onSend(text.trim()) })) change('')
  }
  return (
    <form onSubmit={submit} className={cn('flex items-end gap-3 rounded-2xl bg-surface p-2 pl-4.5 ring-1 ring-border ring-inset focus-within:ring-2 focus-within:ring-foreground', className)}>
      <textarea
        rows={1} aria-label={label} placeholder={label} value={text} onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }}
        className="field-sizing-content max-h-45 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-2 text-[1.12em] leading-snug outline-none placeholder:text-muted-foreground placeholder:opacity-100"
      />
      {onStop ? <Button label="Stop" intent="primary" onClick={onStop} />
        : send && <BareButton type="submit" intent="primary" label={send} busy={pending} className={cn(!text.trim() && 'border-transparent bg-background text-muted-foreground hover:bg-background')} />}
    </form>
  )
}
