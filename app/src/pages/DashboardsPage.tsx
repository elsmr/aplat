import { Button, Page, Screen, Section, State } from 'aplat-design'
import { Anchor } from 'etikit/behaviour'
import { useChange, useDashboards, useDeleted, useDrawing, useScreens } from '../api.ts'
import { drawingOf, noScreen } from '../hardware.ts'
import { Examples } from '../parts/Examples.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { Make } from '../parts/Make.tsx'
import { listOf } from '../words.ts'
import type { Dashboard, Screen as OneScreen } from '../words.ts'

function One({ dashboard: { id, name, version, problem, wantsMore }, screens }: { dashboard: Dashboard, screens: readonly OneScreen[] }) {
  const on = screens.filter(({ dashboards }) => dashboards.includes(id))
  const screen = on[0] ?? screens[0] ?? noScreen
  const picture = useDrawing(problem ? null : `${version}.${id}`, screen.panel)
  return (
    <Anchor href={`/dashboards/${id}`} className="group block rounded-md outline-offset-8 outline-ring focus-visible:outline-3">
      <Screen bare screen={drawingOf(screen)} picture={picture} alt="" moves={`dashboard-${id}`} within={['100cqw', '12rem']} className="outline-offset-3 outline-foreground group-hover:outline-3" />
      <span className="mt-3 block font-medium">{name}</span>
      <span className="block text-muted-foreground">{problem ? 'Does not work' : wantsMore ? 'Asks for more' : on.length ? `On ${listOf(on.map((one) => one.name))}` : 'Not on a screen'}</span>
    </Anchor>
  )
}

const FEW = 5
/** What someone deleted is only out of sight. */
function Deleted() {
  const change = useChange()
  const { data } = useDeleted()
  if (!data?.length) return null
  return <div className="flex flex-wrap items-center gap-x-5.5 gap-y-1"><span className="text-muted-foreground">Deleted</span>{data.slice(0, FEW).map(({ id, name }) => <Button key={id} label={`Put ${name} back`} intent="quiet" done={`${name} is back`} onClick={() => change(`dashboards/${id}/put-back`)} />)}</div>
}

/** All dashboards of a home, whether a screen shows them or not. */
export function DashboardsPage() {
  const [dashboards, screens] = [useDashboards(), useScreens()]
  const has = Boolean(dashboards.data?.length)
  return (
    <Page title="Dashboards" className="gap-10 md:gap-13 md:pt-3.5 md:pb-7 [&>header]:sr-only">
      <Lost queries={[dashboards]} />
      <Make title={has ? 'Make a dashboard' : 'Make your first dashboard'} />
      {(has || dashboards.error) && (
        <Section title="Yours" className="@container">
          <State query={kept(dashboards)} what="dashboards">{(all) => <ul className="flex flex-wrap items-end gap-x-9 gap-y-8">{all.map((one) => <li key={one.id} className="w-min"><One dashboard={one} screens={screens.data ?? []} /></li>)}</ul>}</State>
        </Section>
      )}
      <Examples title="Start from an example" />
      <Deleted />
      <p className="text-muted-foreground">Did someone send you one? <a href="/dashboards/by/others" className="link">Open the file</a>. You see it with made-up data first.</p>
    </Page>
  )
}
