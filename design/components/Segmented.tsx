import { useId } from 'react'
import type { ComponentProps } from 'react'
import { cn } from 'cn'

export type Option<V extends string = string> = V | { value: V; label: string; /** What choosing it means. */ hint?: string }
export const optionList = <V extends string>(options: readonly Option<V>[]) => options.map((o): { value: V; label: string; hint?: string } => (typeof o === 'string' ? { value: o, label: o } : o))

/** Also for a group of icons, see Orientation. */
export const segments = {
  box: 'inline-flex max-w-full items-stretch self-start overflow-x-auto rounded-lg bg-surface ring-1 ring-border ring-inset',
  option: cn(
    'relative flex min-h-10 shrink-0 grow items-center justify-center gap-1.5 rounded-lg px-3.5',
    'text-sm font-medium whitespace-nowrap text-muted-foreground hover:text-foreground',
    'has-checked:bg-primary has-checked:text-primary-foreground',
    'outline-ring has-focus-visible:z-1 has-focus-visible:-outline-offset-5 has-focus-visible:outline-2 has-checked:has-focus-visible:outline-primary-foreground',
  ),
  input: 'absolute inset-0 m-0 size-full cursor-pointer opacity-0',
}

type Props<V extends string> = Omit<ComponentProps<'div'>, 'onChange'> & { label?: string; options: readonly Option<V>[]; value: V; onChange: (value: V) => void; /** Of the first option. */ firstId?: string }
/** One choice out of a few, all visible: the chosen one is filled. Arrow keys choose. Also the segmented Field. */
export function Segmented<V extends string>({ label, options, value, onChange, firstId, className, ...group }: Props<V>) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={label} {...group} className={cn(segments.box, className)}>
      {optionList(options).map((o, i) => (
        <label key={o.value} className={segments.option}>
          <input id={i === 0 ? firstId : undefined} type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} className={segments.input} />
          {o.label}{o.hint && <span className="font-normal">{o.hint}</span>}
        </label>
      ))}
    </div>
  )
}
