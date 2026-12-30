import { useRef, useState } from 'react'
import { Button, DayBar, Dropdown, Field, Form, notify, Section, Segmented } from '@elsmr/aplat-design'
import { useChange } from '../api.ts'
import { DAYS, STEP, addPlan, beginAt, blocksOf, cut, daysLeft, endOf, firstPlans, minutesOf, show, split, timeOf, toggleDay, withBlocks } from '../schedule.ts'
import type { Block, Plans } from '../schedule.ts'
import type { Screen } from '../words.ts'

type Every = { every: number, unit: 'minutes' | 'hours' | 'days' }
const USUAL: Every = { every: 20, unit: 'minutes' }
const MOST = { minutes: 1440, hours: 168, days: 365 }
const input = 'h-(--control-h) rounded-lg border border-input bg-surface px-3 disabled:opacity-50'

type DayProps = { blocks: readonly Block[], options: { value: string, label: string }[], onChange: (blocks: readonly Block[]) => void }
/** One day, and what someone can change of the block that is open. */
function OneDay({ blocks: saved, options, onChange }: DayProps) {
  /** While someone drags. The ref has it before the next drawing, for an arrow key that moves and lets go at once. */
  const [dragged, setDragged] = useState<readonly Block[] | null>(null)
  const latest = useRef(dragged)
  const drag = (now: readonly Block[] | null) => { latest.current = now; setDragged(now) }
  const [at, open] = useState(0)
  const blocks = dragged ?? saved
  const i = Math.min(at, blocks.length - 1)
  const nameOf = (dashboard: string) => options.find(({ value }) => value === dashboard)?.label ?? dashboard
  const next = options[(options.findIndex(({ value }) => value === blocks[i].dashboard) + 1) % options.length].value
  const become = (all: readonly Block[], opened = i) => { onChange(all); open(opened) }
  /** A time that is only half typed is empty. */
  const begin = (n: number, time: string) => { if (time) become(beginAt(blocks, n, minutesOf(time))) }
  return (
    <>
      <DayBar label="A day" step={STEP} blocks={blocks.map((one) => ({ at: one.at, name: nameOf(one.dashboard), from: timeOf(one.at) }))} open={i} onOpen={open} onMove={(n, minutes) => { open(n); drag(beginAt(latest.current ?? saved, n, minutes)) }} onDone={() => { const moved = latest.current; drag(null); if (moved) onChange(moved) }} />
      <div className="flex flex-wrap items-center gap-3">
        <Dropdown label="Dashboard" options={options} value={blocks[i].dashboard} onChange={(dashboard) => become(show(blocks, i, dashboard))} />
        <span>from</span><input type="time" aria-label="From" step={STEP * 60} value={timeOf(blocks[i].at)} disabled={i === 0} onChange={({ target }) => begin(i, target.value)} className={input} />
        <span>to</span><input type="time" aria-label="To" step={STEP * 60} value={timeOf(endOf(blocks, i) % (24 * 60))} disabled={i === blocks.length - 1} onChange={({ target }) => begin(i + 1, target.value)} className={input} />
        <Button label="Split" icon="add" intent="quiet" onClick={() => become(split(blocks, i, next), i + 1)} className="self-center" />
        {blocks.length > 1 && <Button label="Take it out" icon="delete" iconOnly intent="quiet" onClick={() => become(cut(blocks, i), Math.max(0, i - 1))} className="self-center" />}
      </div>
    </>
  )
}

/** No dashboard can be called like this. */
const NOTHING = '*'
/** Times of the day, on days of the week. */
function Custom({ plans, options, onChange }: { plans: Plans, options: DayProps['options'], onChange: (plans: Plans) => void }) {
  const left = daysLeft(plans)
  return (
    <div className="flex flex-col gap-7">
      {plans.plans.map((plan, i) => (
        <div key={i} className="flex flex-col gap-3.5">
          <OneDay blocks={blocksOf(plan)} options={options} onChange={(blocks) => onChange(withBlocks(plans, i, blocks))} />
          <div role="group" aria-label="Days" className="flex flex-wrap gap-1.5">
            {DAYS.map(([day, name]) => <button key={day} type="button" aria-label={name} aria-pressed={plan.on.includes(day)} onClick={() => onChange(toggleDay(plans, i, day))} className="size-10 rounded-full border border-input text-[0.875rem] font-medium hover:bg-(--kit-selected) aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">{name[0]}</button>)}
          </div>
        </div>
      ))}
      {left.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <span>On other days</span>
          <Dropdown label="On other days" options={[{ value: NOTHING, label: 'nothing changes' }, ...options]} value={plans.other ?? NOTHING} onChange={(other) => onChange({ ...plans, other: other === NOTHING ? null : other })} />
          <Button label="Plan them" icon="add" intent="quiet" onClick={() => onChange(addPlan(plans))} className="self-center" />
        </div>
      )}
    </div>
  )
}

/** When the next dashboard comes. Someone can always go on by hand too. */
export function Cycle({ screen: { id, turns: saved, dashboards }, nameOf }: { screen: Screen, nameOf: (dashboard: string) => string }) {
  const change = useChange()
  /** What someone chose counts here at once, until the server says it too. */
  const [chosen, choose] = useState<Screen['turns'] | undefined>()
  const newest = useRef({})
  const before = useRef<Promise<unknown>>(Promise.resolve())
  const turns = chosen === undefined ? saved : chosen
  /** One after the other, and only the newest: an answer to an older one must not take back what came after it. */
  const become = (next: Screen['turns']) => {
    const mine = newest.current = {}
    choose(next)
    const sent = before.current.catch(() => {}).then(() => (newest.current === mine ? change(`screens/${id}`, { turns: next }) : null))
    before.current = sent
    return sent.finally(() => { if (newest.current === mine) choose(undefined) })
  }
  const press = (next: Screen['turns']) => { become(next).catch(({ message }: Error) => notify('It goes on as before', { body: message })) }
  const options = dashboards.map((one) => ({ value: one, label: nameOf(one) }))
  const isCustom = turns !== null && 'plans' in turns
  return (
    <Section title="Cycle dashboards" actions={<Segmented label="Cycle dashboards" options={['Manual', 'Schedule']} value={turns ? 'Schedule' : 'Manual'} onChange={(way) => press(way === 'Manual' ? null : USUAL)} className="self-auto" />}>
      {turns && (
        <div role="radiogroup" aria-label="Schedule" className="flex gap-4.5 text-xs">
          {[['Simple', false], ['Custom', true]].map(([name, is]) => <label key={String(name)} className="flex cursor-pointer items-center gap-1.75"><input type="radio" name="schedule" checked={is === isCustom} onChange={() => press(is ? firstPlans(dashboards) : USUAL)} className="size-4.25 accent-foreground" />{name}</label>)}
        </div>
      )}
      {turns && 'every' in turns && (
        <Form<Every> autosave values={{ every: turns.every, unit: turns.unit }} onSubmit={become} className="flex-row flex-wrap items-center gap-3 [&_label]:sr-only">
          <span>Next dashboard every</span><Field name="every" label="How many" type="number" min={1} max={MOST[turns.unit]} className="w-21" /><Field name="unit" label="Minutes, hours or days" type="select" options={['minutes', 'hours', 'days']} className="w-32" />
        </Form>
      )}
      {isCustom && <Custom plans={turns} options={options} onChange={press} />}
    </Section>
  )
}
