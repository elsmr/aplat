import { useId } from 'react'
import { Combobox } from '@base-ui/react/combobox'
import { Select } from '@base-ui/react/select'
import { cn } from 'cn'
import { Check, ChevronDown } from 'lucide-react'
import { box } from './Field.tsx'

type Shared = { id: string; onBlur?: () => void; 'aria-invalid'?: boolean; 'aria-required'?: boolean; 'aria-describedby'?: string; 'aria-labelledby'?: string }
type Props = { shared: Shared; label: string; options: { value: string; label: string; hint?: string }[]; value: string; onChange: (value: string) => void }

const moves = 'origin-(--transform-origin) duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95'
const popup = `${moves} max-h-(--available-height) w-(--anchor-width) rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10`
const item = 'relative flex min-h-(--option-h) w-full cursor-default items-center rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-muted'
const chosen = <span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center"><Check className="size-4" /></span>
const down = <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
const MANY = 10

/** For a Field of type "select". From more than ten options on they can be searched. */
export const Choose = (props: Props) => (props.options.length > MANY ? <Searchable {...props} /> : <Short {...props} />)

const Short = ({ shared, options, value, onChange }: Props) => (
  <Select.Root value={value || null} items={options} onValueChange={(next) => onChange(next ?? '')}>
    <Select.Trigger {...shared} data-box className={cn(box, 'justify-between gap-1.5 py-2 pr-2 pl-2.5 whitespace-nowrap select-none data-placeholder:text-muted-foreground')}>
      <Select.Value placeholder="Choose" className="line-clamp-1 flex flex-1 items-center gap-1.5 text-left" />{down}
    </Select.Trigger>
    <Select.Portal>
      <Select.Positioner sideOffset={4} alignItemWithTrigger={false} className="isolate z-50">
        <Select.Popup className={cn(popup, 'relative min-w-36 overflow-x-hidden overflow-y-auto')}>
          <Select.List>
            {options.map((o) => (
              <Select.Item key={o.value} value={o.value} className={cn(item, 'gap-1.5')}>
                <Select.ItemText className="flex flex-1 shrink-0 flex-col whitespace-nowrap">{o.label}{o.hint && <span className="text-xs text-muted-foreground">{o.hint}</span>}</Select.ItemText>
                <Select.ItemIndicator render={chosen} />
              </Select.Item>
            ))}
          </Select.List>
        </Select.Popup>
      </Select.Positioner>
    </Select.Portal>
  </Select.Root>
)

/** The search box is inside the popup. Beside it, Base UI hides the rest of the page from screen readers (mui/base-ui#6071). */
const Searchable = ({ shared, label, options, value, onChange }: Props) => (
  <Combobox.Root items={options} value={options.find((o) => o.value === value) ?? null} onValueChange={(next) => onChange(next?.value ?? '')}>
    <Combobox.Trigger {...shared} data-box aria-labelledby={`${shared.id}-label ${shared.id}`} className={cn(box, 'justify-between gap-1.5 bg-clip-padding px-2.5 whitespace-nowrap select-none hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground', !value && 'text-muted-foreground')}>
      <Combobox.Value placeholder="Choose" />{down}
    </Combobox.Trigger>
    <Combobox.Portal>
      <Combobox.Positioner align="start" sideOffset={6} className="isolate z-50">
        <Combobox.Popup aria-label={label} className={cn(popup, 'group relative max-w-(--available-width) min-w-[calc(var(--anchor-width)+--spacing(7))] overflow-hidden')}>
          <div className="p-1 pb-0"><Combobox.Input placeholder="Search" aria-label={`Search ${label.toLowerCase()}`} className="h-(--control-h) w-full rounded-lg border border-input bg-(--kit-field) px-2.5 text-base placeholder:text-muted-foreground md:text-sm" /></div>
          <Combobox.Empty className="hidden w-full justify-center py-2 text-center text-sm text-muted-foreground group-data-empty:flex">No match.</Combobox.Empty>
          <Combobox.List className="max-h-[min(calc(--spacing(72)---spacing(9)),calc(var(--available-height)---spacing(9)))] scroll-py-1 overflow-y-auto overscroll-contain p-1 [scrollbar-width:none] data-empty:p-0">
            {(o: { value: string; label: string }) => <Combobox.Item key={o.value} value={o} className={cn(item, 'gap-2')}>{o.label}<Combobox.ItemIndicator render={chosen} /></Combobox.Item>}
          </Combobox.List>
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  </Combobox.Root>
)

/** A choice by itself, that counts at once. In a Form it is a Field of type "select". */
export const Dropdown = ({ label, options, value, onChange, className }: { /** Only for a screen reader. */ label: string; options: Props['options']; value: string; onChange: (value: string) => void; className?: string }) => {
  const id = useId()
  return <span className={cn('inline-flex max-w-full *:w-auto', className)}><span id={`${id}-label`} className="sr-only w-px!">{label}</span><Choose shared={{ id, 'aria-labelledby': `${id}-label ${id}` }} label={label} options={options} value={value} onChange={onChange} /></span>
}
