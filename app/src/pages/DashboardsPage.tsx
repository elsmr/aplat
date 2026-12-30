import { Button, Card, Cards, CardsLoading, Page, State, Tag } from '@elsmr/aplat-design'
import { useConnections, useDashboards, useDrawing, useScreens } from '../api.ts'
import { noScreen, tonesOf } from '../hardware.ts'
import { keptWith, Lost } from '../parts/Lost.tsx'
import { Maker } from '../parts/Maker.tsx'
import { onScreens } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

function One({ dashboard, screens }: { dashboard: Dashboard, screens: readonly Screen[] }) {
  const { id, name, version, problem, trouble, wantsMore, update } = dashboard
  const screen = screens[0] ?? noScreen
  const picture = useDrawing(problem ? null : `${version}.${id}`, screen.panel)
  const on = screens.filter(({ dashboards }) => dashboards.includes(id)).length
  const says = problem || trouble ? 'Does not work' : wantsMore ? 'Asks for more' : update ? 'Update' : null
  return <Card title={name} picture={picture} pixels={[screen.panel.width, screen.panel.height]} tones={tonesOf(screen)} href={`dashboards/${id}`} moves={`dashboard-${id}`} action={says && <Tag look="ink">{says}</Tag>}><Maker dashboard={dashboard} />{on > 0 && onScreens(on)}</Card>
}

/** All dashboards of a home, whether a screen shows them or not. */
export function DashboardsPage() {
  const [dashboards, screens] = [useDashboards(), useScreens()]
  // The page of one needs these at once, or its picture has nowhere to move to.
  useConnections()
  const { width, height } = (screens.data?.[0] ?? noScreen).panel
  return (
    <Page title="Dashboards" actions={<><Button label="Create" icon="build" href="dashboards/by/you" /><Button label="Install" icon="add" intent="primary" href="dashboards/by/others" /></>}>
      <Lost queries={[dashboards]} />
      <State query={keptWith(dashboards, screens)} what="dashboards" like={<CardsLoading pixels={[width, height]} hasTags />} empty={{ title: 'Nothing here yet', body: 'Install one that is ready, or create your own.' }}>
        {(all) => <Cards label="Dashboards">{all.map((one) => <li key={one.id}><One dashboard={one} screens={screens.data ?? []} /></li>)}</Cards>}
      </State>
    </Page>
  )
}
