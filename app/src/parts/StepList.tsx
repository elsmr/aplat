import { cn } from 'etikit/behaviour'

/** What an agent did, the last is what it does now. As in Talk of the design system. */
export const StepList = ({ steps }: { steps: readonly string[] }) => (
  <ul className="space-y-0.5">{steps.map((step, i) => <li key={`${i} ${step}`} className="flex items-baseline gap-2.5"><span aria-hidden className={cn('size-2.25 shrink-0 border-2 border-foreground', i < steps.length - 1 && 'bg-foreground')} />{step}</li>)}</ul>
)
