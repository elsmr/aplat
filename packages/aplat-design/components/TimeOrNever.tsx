import type { Value } from './Form.tsx'
import { Choose } from './Choose.tsx'
import { cn } from 'cn'
import { box } from './Field.tsx'

type Props = { shared: { id: string; onBlur: () => void; 'aria-invalid': boolean; 'aria-required': boolean; 'aria-describedby'?: string }; label: string; usual: string; value: Value | undefined; onChange: (value: Value) => void }
/** For a Field of type "time": every day at a time, or never. */
export const TimeOrNever = ({ shared, label, usual, value, onChange }: Props) => (
  <span className="flex gap-2 *:w-auto">
    <Choose shared={shared} label={label} options={[{ value: 'daily', label: 'Every day' }, { value: 'never', label: 'Never' }]} value={value === false ? 'never' : 'daily'} onChange={(next) => onChange(next === 'never' ? false : usual)} />
    {value !== false && <input type="time" aria-label={`${label}, at`} value={String(value ?? usual)} onChange={({ target }) => onChange(target.value)} className={cn(box, 'px-3')} />}
  </span>
)
