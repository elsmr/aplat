import { Anchor, Button, Picture, Popover, Section, Sortable, Tag } from '@elsmr/aplat-design'
import { useChange, useDrawing } from '../api.ts'
import { tonesOf } from '../hardware.ts'
import type { Dashboard, Screen } from '../words.ts'
import { Cycle } from './Cycle.tsx'

function One({ screen, id, dashboard }: { screen: Screen, id: string, dashboard: Dashboard | undefined }) {
  const change = useChange()
  const picture = useDrawing(dashboard ? `${dashboard.version}.${id}` : null, screen.panel)
  const name = dashboard?.name ?? id
  return (
    <>
      <Picture tones={tonesOf(screen)} src={picture} alt="" style={{ aspectRatio: `${screen.panel.width}/${screen.panel.height}` }} className="max-h-16 w-21.5 shrink-0 rounded-md bg-(--kit-paper) object-contain ring-1 ring-border" />
      <Anchor href={`dashboards/${id}`} className="min-w-0 flex-1 font-medium wrap-anywhere underline-offset-4 hover:underline">{name}</Anchor>
      {screen.dashboard === id ? <Tag>Now</Tag> : <Button label="Show now" name={name} intent="quiet" onClick={() => change(`screens/${screen.id}`, { dashboard: id })} className="self-center" />}
      <Button label="Take off" icon="takeOff" iconOnly name={name} intent="quiet" onClick={() => change(`screens/${screen.id}`, { dashboards: screen.dashboards.filter((one) => one !== id) })} className="self-center max-sm:-mr-2" />
    </>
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
      <Section title="Dashboards" actions={others.length ? <Popover label="Add" icon="add" items={others.map((one) => ({ label: one.name, onClick: () => add(one.id) }))} /> : <Button label="Install" icon="add" href="dashboards/by/others" />} className="gap-3">
        {on.length > 0
          ? <Sortable label={`On ${name}`} items={on.map((one) => ({ id: one, name: nameOf(one) }))} onSort={(next) => change(`screens/${id}`, { dashboards: next })}>{(one) => <One id={one} screen={screen} dashboard={dashboards.find((dashboard) => dashboard.id === one)} />}</Sortable>
          : <p className="border-y py-6 text-muted-foreground">{screen.hasUrl ? 'It shows a page of your own.' : 'Nothing on it yet.'}</p>}
      </Section>
      {on.length > 1 && <Cycle screen={screen} nameOf={nameOf} />}
    </div>
  )
}
