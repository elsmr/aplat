import { Anchor, Button, Field, Form, Picture, Popover, Section, Segmented, Sortable, Tag } from 'aplat-design'
import { useChange, useDrawing } from '../api.ts'
import { tonesOf } from '../hardware.ts'
import type { Dashboard, Screen } from '../words.ts'

function One({ screen, id, dashboard }: { screen: Screen, id: string, dashboard: Dashboard | undefined }) {
  const change = useChange()
  const picture = useDrawing(dashboard ? `${dashboard.version}.${id}` : null, screen.panel)
  const name = dashboard?.name ?? id
  return (
    <>
      <Picture tones={tonesOf(screen)} src={picture} alt="" style={{ aspectRatio: `${screen.panel.width}/${screen.panel.height}` }} className="max-h-16 w-21.5 shrink-0 rounded-md bg-(--kit-paper) object-contain ring-1 ring-border" />
      <Anchor href={`/dashboards/${id}`} className="min-w-0 flex-1 font-medium wrap-anywhere underline-offset-4 hover:underline">{name}</Anchor>
      {screen.dashboard === id ? <Tag>Now</Tag> : <Button label="Show now" name={name} intent="quiet" onClick={() => change(`screens/${screen.id}`, { dashboard: id })} className="self-center" />}
      <Button label="Take off" icon="takeOff" iconOnly name={name} intent="quiet" onClick={() => change(`screens/${screen.id}`, { dashboards: screen.dashboards.filter((one) => one !== id) })} className="self-center max-sm:-mr-2" />
    </>
  )
}

const HOUR = 60
const USUAL = 20
type Every = { count: number, unit: string }
/** When the next dashboard comes. Someone can always go on by hand too. */
function Cycle({ screen: { id, turns }, nameOf }: { screen: Screen, nameOf: (dashboard: string) => string }) {
  const change = useChange()
  const become = (next: object | null) => change(`screens/${id}`, { turns: next })
  const every = !turns || !('every' in turns) ? USUAL : turns.every * (turns.unit === 'days' ? 24 * HOUR : turns.unit === 'hours' ? HOUR : 1)
  const inHours = every % HOUR === 0
  return (
    <Section title="Cycle dashboards" actions={<Segmented label="Cycle dashboards" options={['Manual', 'Schedule']} value={turns ? 'Schedule' : 'Manual'} onChange={(way) => { void become(way === 'Manual' ? null : { every: USUAL }) }} className="self-auto" />}>
      {turns && 'every' in turns && (
        <Form<Every> autosave values={{ count: inHours ? every / HOUR : every, unit: inHours ? 'hours' : 'minutes' }} onSubmit={({ count, unit }) => become({ every: count * (unit === 'hours' ? HOUR : 1) })} className="flex-row flex-wrap items-center gap-3 [&_label]:sr-only">
          <span>Next dashboard every</span><Field name="count" label="How many" type="number" min={1} max={inHours ? 24 : 1440} className="w-21" /><Field name="unit" label="Minutes or hours" type="select" options={['minutes', 'hours']} className="w-32" />
        </Form>
      )}
      {turns && 'plans' in turns && turns.plans.map(({ on, blocks }) => <p key={on.join()}>{`${on.length === 7 ? 'Every day' : on.join(', ')}: ${blocks.map(({ at, dashboard }) => `${nameOf(dashboard)} from ${at}`).join(', ')}`}</p>)}
    </Section>
  )
}

/** The dashboards of a screen in their order, and when they change. */
export function Shows({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] }) {
  const change = useChange()
  const { id, name, dashboards: on } = screen
  const others = dashboards.filter((one) => !one.problem && !on.includes(one.id))
  const nameOf = (id: string) => dashboards.find((one) => one.id === id)?.name ?? id
  const add = (dashboard: string) => change(`screens/${id}`, on.length ? { dashboards: [...on, dashboard] } : { dashboard })
  return (
    <div className="flex flex-col gap-8.5">
      <Section title="Dashboards" actions={others.length ? <Popover label="Add" icon="add" items={others.map((one) => ({ label: one.name, onClick: () => add(one.id) }))} /> : <Button label="Install" icon="add" href="/dashboards/by/others" />} className="gap-3">
        {on.length > 0
          ? <Sortable label={`On ${name}`} items={on.map((one) => ({ id: one, name: nameOf(one) }))} onSort={(next) => change(`screens/${id}`, { dashboards: next })}>{(one) => <One id={one} screen={screen} dashboard={dashboards.find((dashboard) => dashboard.id === one)} />}</Sortable>
          : <p className="border-y py-6 text-muted-foreground">{screen.hasUrl ? 'It shows a page of your own.' : 'Nothing on it yet.'}</p>}
      </Section>
      {on.length > 1 && <Cycle screen={screen} nameOf={nameOf} />}
    </div>
  )
}
