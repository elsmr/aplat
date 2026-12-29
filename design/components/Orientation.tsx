import { useId } from 'react'
import { RectangleHorizontal, RectangleVertical } from 'lucide-react'
import { cn } from 'cn'
import { segments } from './Segmented.tsx'

const ways = [['landscape', 'Landscape', RectangleHorizontal], ['portrait', 'Portrait', RectangleVertical]] as const

/** Which way up a screen hangs. */
export const Orientation = ({ value, onChange, className }: { value: 'landscape' | 'portrait'; onChange: (value: 'landscape' | 'portrait') => void; className?: string }) => {
  const name = useId()
  return (
    <div role="radiogroup" aria-label="Which way up" className={cn(segments.box, className)}>
      {ways.map(([way, label, Icon]) => (
        <label key={way} title={label} className={cn(segments.option, 'px-3')}>
          <input type="radio" name={name} aria-label={label} checked={way === value} onChange={() => onChange(way)} className={segments.input} />
          <Icon aria-hidden className="size-5.5" />
        </label>
      ))}
    </div>
  )
}
