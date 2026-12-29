import { useId, useSyncExternalStore } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { segments } from './Segmented.tsx'

const root = document.documentElement
const watch = (changed: () => void) => {
  const observer = new MutationObserver(changed)
  observer.observe(root, { attributes: true, attributeFilter: ['data-mode'] })
  return () => observer.disconnect()
}
/** mode.js paints it. */
const choose = (mode: string) => {
  root.dataset.mode = mode
  // Where storage is blocked the choice holds until the page is closed.
  try { localStorage.setItem('aplat-mode', mode) } catch {}
}

const options = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Monitor]] as const
/** The choice between light, dark and what the computer has. */
export function ModeSwitch() {
  const chosen = useSyncExternalStore(watch, () => root.dataset.mode)
  const name = useId()
  return (
    <div role="radiogroup" aria-label="Theme" className="inline-flex shrink-0 gap-0.5 text-muted-foreground">
      {options.map(([mode, label, Icon]) => (
        <label key={mode} title={label} className="relative grid size-6 place-items-center rounded-md outline-offset-1 outline-ring hover:text-foreground has-checked:bg-(--kit-selected) has-checked:text-foreground has-checked:ring-1 has-checked:ring-input has-focus-visible:outline-2">
          <input type="radio" name={name} value={mode} aria-label={label} checked={chosen === mode} onChange={() => choose(mode)} className={segments.input} />
          <Icon aria-hidden className="size-3.5" />
        </label>
      ))}
    </div>
  )
}
