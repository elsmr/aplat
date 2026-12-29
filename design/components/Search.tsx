import { Search as Glass } from 'lucide-react'
import { cn } from 'cn'
import { box } from './Field.tsx'

/** Finds things while someone types. The label is also what stands in it. */
export const Search = ({ label, value, onChange, className }: { label: string; value: string; onChange: (value: string) => void; className?: string }) => (
  <div className={cn('relative', className)}>
    <Glass aria-hidden className="pointer-events-none absolute top-3 left-3 size-4.5 text-muted-foreground" />
    <input type="search" aria-label={label} placeholder={label} value={value} onChange={(event) => onChange(event.target.value)} className={cn(box, 'pr-2.5 pl-10 placeholder:text-muted-foreground')} />
  </div>
)
