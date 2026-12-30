import { use, useEffect, useState } from 'react'
import { Switch } from '@base-ui/react/switch'
import { cn } from 'cn'
import { Choose } from './Choose.tsx'
import { FormContext } from './Form.tsx'
import type { Value } from './Form.tsx'
import { NumberInput } from './NumberInput.tsx'
import { TimeOrNever } from './TimeOrNever.tsx'
import { Segmented, optionList } from './Segmented.tsx'
import type { Option } from './Segmented.tsx'
import { ToneIcon } from './Status.tsx'

type Without<K extends string> = { [P in K]?: never }
type Props = { name: string; label: string; hint?: string; className?: string } & (
  | ({ type?: 'text' | 'password'; maxLength?: number; placeholder?: string; /** It may stay empty. */ optional?: boolean } & Without<'options' | 'min' | 'max' | 'step' | 'unit'>)
  | ({ type: 'number'; min?: number; max?: number; /** Adds buttons that change the number by this much. */ step?: number; /** Behind the number, such as "°C". */ unit?: string; /** It may stay empty. */ optional?: boolean } & Without<'options' | 'maxLength' | 'placeholder'>)
  | ({ /** A select with more than 10 options can be searched. */ type: 'select' | 'segmented'; options: readonly Option[] } & Without<'optional' | 'min' | 'max' | 'maxLength' | 'placeholder' | 'step' | 'unit'>)
  | ({ type: 'slider'; min: number; max: number; /** Said instead of the lowest number. */ none?: string } & Without<'optional' | 'options' | 'maxLength' | 'placeholder' | 'step' | 'unit'>)
  | ({ /** A time of the day, or false for never. `usual` is what it becomes when someone wants one again. */ type: 'time'; usual: string } & Without<'optional' | 'options' | 'min' | 'max' | 'maxLength' | 'placeholder' | 'step' | 'unit'>)
  | ({ type: 'switch' } & Without<'optional' | 'options' | 'min' | 'max' | 'maxLength' | 'placeholder' | 'step' | 'unit'>)
)

/** The message for a value that cannot be saved, or undefined. */
const problem = ({ type = 'text', label, min, max, maxLength = 200, optional }: Props, value: Value | undefined): string | undefined => {
  const text = String(value ?? '').trim()
  // These have only valid positions.
  if (type === 'switch' || type === 'slider' || (type === 'time' && value === false)) return undefined
  if (!text) return optional ? undefined : `${label} is required.`
  if (type === 'number' && !Number.isFinite(Number(text))) return 'Enter a number.'
  if (min !== undefined && Number(text) < min) return `Enter ${min} or more.`
  if (max !== undefined && Number(text) > max) return `Enter ${max} or less.`
  if ((type === 'text' || type === 'password') && text.length > maxLength) return `Use at most ${maxLength} characters. This has ${text.length}.`
}
const read = ({ type }: Props, value: Value | undefined) =>
  (type === 'switch' ? value === true : type === 'time' && value === false ? false : type === 'number' || type === 'slider' ? (value === undefined || value === '' ? undefined : Number(value)) : typeof value === 'string' ? value.trim() : value ?? '')

/** What every box to fill in has, also those that open a list. */
export const box = 'flex h-(--control-h) w-full min-w-0 items-center rounded-lg border border-input bg-surface text-base disabled:opacity-50 aria-invalid:border-danger'

/** One thing someone fills in: its name, the control for its type, a hint, and what is wrong with it. Only in a Form. */
export function Field(props: Props) {
  const { name, label, hint, type = 'text', className } = props
  const form = use(FormContext)
  if (!form) throw new Error(`Put <Field name="${name}"> inside a <Form>.`)
  const [isLeft, setLeft] = useState(false)
  const latest = JSON.stringify(props)
  useEffect(() => form.register(name, { label, problem: (value) => problem(props, value), read: (value) => read(props, value) }), [latest])
  // Apart from the above, so that a field that changes keeps its place among the others.
  useEffect(() => () => form.forget(name), [name])

  const id = `${form.id}-${name}`
  const value = form.values[name]
  const text = String(value ?? '')
  const set = (next: Value | null) => form.set(name, next ?? '')
  // Not before someone had a chance to fill it in.
  const wrong = form.isTried || (isLeft && text) ? problem(props, value) : undefined
  const said = { 'aria-invalid': !!wrong, 'aria-required': type !== 'switch' && type !== 'slider' && !props.optional, 'aria-describedby': [hint && `${id}-hint`, wrong && `${id}-error`].filter(Boolean).join(' ') || undefined }
  const shared = { ...said, id, onBlur: () => setLeft(true) }
  const small = 'text-xs text-muted-foreground'
  const below = (
    <>
      {hint && <p id={`${id}-hint`} className={small}>{hint}</p>}
      {wrong && <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm font-medium text-danger"><ToneIcon tone="danger" className="mt-[calc((1lh-1rem)/2)]" />{wrong}</p>}
    </>
  )
  if (type === 'switch')
    return (
      <div data-row={form.isRows || undefined} className={cn('flex flex-row-reverse justify-between gap-3', form.isRows && 'min-h-14 items-center py-1.75', className)}>
        <Switch.Root {...shared} checked={value === true} onCheckedChange={set} className="relative inline-flex h-[18.4px] w-[32px] shrink-0 items-center rounded-full border border-transparent transition-all after:absolute after:-inset-x-3 after:-inset-y-2 data-checked:border-(--kit-primary-edge) data-checked:bg-primary data-unchecked:bg-input">
          <Switch.Thumb className="pointer-events-none block size-4 rounded-full bg-background transition-transform data-checked:translate-x-[calc(100%-2px)] data-checked:bg-primary-foreground" />
        </Switch.Root>
        <div className="flex flex-col gap-1"><label htmlFor={id} className={cn('flex items-center gap-2 leading-snug select-none', form.isRows ? 'text-base' : 'text-sm font-medium')}>{label}</label>{below}</div>
      </div>
    )
  const control = (
    <>
      {type === 'segmented' ? <Segmented {...said} aria-labelledby={`${id}-label`} firstId={id} options={props.options!} value={text} onChange={set} />
        : type === 'select' ? <Choose shared={shared} label={label} options={optionList(props.options!)} value={text} onChange={set} />
        : type === 'time' ? <TimeOrNever shared={shared} label={label} usual={'usual' in props ? props.usual : ''} value={value} onChange={set} />
        : type === 'slider' ? <input {...shared} type="range" min={props.min} max={props.max} value={text} aria-valuetext={Number(text) === props.min && 'none' in props ? props.none : undefined} onChange={(event) => set(Number(event.target.value))} className="h-(--control-h) w-32 cursor-pointer accent-foreground" />
        : type === 'number' ? <NumberInput shared={shared} min={props.min} max={props.max} step={props.step} unit={props.unit} value={value} onChange={set} />
        : <input {...shared} type={type} autoComplete={type === 'password' ? 'current-password' : undefined} placeholder={props.placeholder} value={text} onChange={(event) => set(event.target.value)} className={cn(box, 'px-2.5 py-1 placeholder:text-muted-foreground')} />}
    </>
  )
  const named = form.isRows ? 'text-base' : small
  const title = type === 'segmented' ? <span id={`${id}-label`} className={named}>{label}</span> : <label htmlFor={id} id={`${id}-label`} className={cn('select-none', named)}>{label}</label>
  if (form.isRows)
    return (
      <div data-row className={cn('flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.75', className)}>
        {title}
        <div className={cn('ml-auto flex max-w-full min-w-0 justify-end', type === 'select' ? '*:w-auto' : type !== 'segmented' && type !== 'slider' && type !== 'time' && 'w-50')}>{control}</div>
        {(hint || wrong) && <div className="flex basis-full flex-col gap-1">{below}</div>}
      </div>
    )
  return <div className={cn('flex flex-col gap-1', className)}>{title}{control}{below}</div>
}

/** Fields side by side. */
export const FieldRow = ({ className, children }: { className?: string; children: React.ReactNode }) => <div className={cn('grid grid-cols-1 items-start gap-x-4 gap-y-5 @xs:grid-flow-col @xs:auto-cols-fr', className)}>{children}</div>
