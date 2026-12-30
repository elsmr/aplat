import { useId, useSyncExternalStore } from 'react'
import { cn } from 'cn'

const root = () => document.documentElement
const watch = (changed: () => void) => {
  const observer = new MutationObserver(changed)
  observer.observe(root(), { attributes: true, attributeFilter: ['data-mode'] })
  return () => observer.disconnect()
}
/** mode.js paints it. */
const choose = (mode: string) => {
  root().dataset.mode = mode
  // Where storage is blocked the choice holds until the page is closed.
  try { localStorage.setItem('aplat-mode', mode) } catch {}
}

const [LIGHT, DARK] = ['#eeeeee', '#222222']
const options = [['system', 'System', `linear-gradient(105deg, ${LIGHT} 50%, ${DARK} 50%)`], ['light', 'Light', LIGHT], ['dark', 'Dark', DARK]] as const
/** The choice between light, dark and what the computer has. */
export function Appearance() {
  const chosen = useSyncExternalStore(watch, () => root().dataset.mode)
  const name = useId()
  return (
    <div role="radiogroup" aria-label="Appearance" className="flex flex-wrap gap-4">
      {options.map(([mode, label, background]) => (
        <label key={mode} className="flex w-34.5 cursor-pointer flex-col items-center gap-2.25 max-sm:w-26">
          <span style={{ background }} className={cn('h-22 w-full rounded-xl', chosen === mode ? 'ring-3 ring-foreground' : 'ring-1 ring-input')} />
          <span className="flex items-center gap-1.75"><input type="radio" name={name} value={mode} checked={chosen === mode} onChange={() => choose(mode)} className="size-4 accent-foreground" />{label}</span>
        </label>
      ))}
    </div>
  )
}
