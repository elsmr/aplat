import type { ReactNode } from 'react'
import { NumberField } from '@base-ui/react/number-field'
import { cn } from 'cn'
import { Minus, Plus } from 'lucide-react'
import { box } from './Field.tsx'

const button = 'flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-all hover:bg-muted hover:text-foreground active:translate-y-px disabled:opacity-50 [&_svg]:size-4'
type Shared = { id: string; onBlur: () => void; 'aria-invalid': boolean; 'aria-required': boolean; 'aria-describedby'?: string }
/** For a Field of type "number". */
export const NumberInput = ({ shared: { id, ...shared }, value, min, max, step, unit, onChange }: { shared: Shared; value?: string | number | boolean; min?: number; max?: number; step?: number; unit?: string; onChange: (value: number | null) => void }): ReactNode => (
  // Out of range is an error that someone sees. Without allowOutOfRange the number would change by itself.
  <NumberField.Root data-group id={id} value={value === undefined || value === '' ? null : Number(value)} onValueChange={onChange} min={min} max={max} step={step} allowOutOfRange format={{ maximumFractionDigits: 6 }} className={cn(box, 'bg-(--kit-field) has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-aria-invalid:border-danger has-aria-invalid:ring-3 has-aria-invalid:ring-danger/20', step && 'w-44 max-w-full')}>
    <NumberField.Input {...shared} data-inner className={cn('h-8 w-full min-w-0 flex-1 px-2.5 py-1', step && 'pr-1.5')} />
    {unit && <span className="pr-1 text-muted-foreground">{unit}</span>}
    {step && (
      <div className="mr-[0.075rem] flex items-center gap-1">
        <NumberField.Decrement aria-label="Less" className={button}><Minus aria-hidden /></NumberField.Decrement>
        <NumberField.Increment aria-label="More" className={button}><Plus aria-hidden /></NumberField.Increment>
      </div>
    )}
  </NumberField.Root>
)
