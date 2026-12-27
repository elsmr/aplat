import type { Tried } from './Preview.tsx'

const WAYS = [{ way: 'look', name: 'Look only', what: 'Real data. What you press is only pretended.' }, { way: 'live', name: 'Live', what: 'Real data, and what you press happens for real.' }]
const STATES = [['usual', 'As usual'], ['empty', 'Nothing there'], ['many', 'A lot'], ['long', 'Long texts'], ['missing', 'Things missing'], ['away', 'App away']] as const

/** How the preview is: with the real home, live, or with made-up data in one of its states. */
export const Try = ({ tried: { way, state = 'usual' }, onChange }: { tried: Tried, onChange: (tried: Tried) => void }) => (
  <div className="relative">
    <select
      aria-label="How to try it" value={way === 'made-up' ? state : way}
      onChange={({ target: { value } }) => onChange(WAYS.some((one) => one.way === value) ? { way: value } : { way: 'made-up', state: value })}
      className="h-(--control-h) w-fit max-w-full cursor-pointer rounded-lg border-0 bg-transparent pr-1 font-medium outline-ring focus-visible:outline-3"
    >
      {WAYS.map(({ way, name }) => <option key={way} value={way}>{name}</option>)}
      <optgroup label="Made-up data">{STATES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</optgroup>
    </select>
    <p className="text-xs text-muted-foreground xl:absolute xl:top-9.5 xl:right-0 xl:w-max">{WAYS.find((one) => one.way === way)?.what ?? 'Nothing is real, so you see how it copes.'}</p>
  </div>
)
