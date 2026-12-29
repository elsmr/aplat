import { Button, Card, Cards, Page, State, Tag } from 'aplat-design'
import { useDashboards, useDrawing, useScreens } from '../api.ts'
import { noScreen, tonesOf } from '../hardware.ts'
import { kept, Lost } from '../parts/Lost.tsx'
import { Maker } from '../parts/Maker.tsx'
import { onScreens } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

function One({ dashboard, screens }: { dashboard: Dashboard, screens: readonly Screen[] }) {
  const { id, name, version, problem, trouble, wantsMore, update } = dashboard
  const picture = useDrawing(problem ? null : `${version}.${id}`, (screens[0] ?? noScreen).panel)
  const on = screens.filter(({ dashboards }) => dashboards.includes(id)).length
  const says = problem || trouble ? 'Does not work' : wantsMore ? 'Asks for more' : update ? 'Update' : null
  return <Card title={name} picture={picture} tones={tonesOf(screens[0] ?? noScreen)} href={`/dashboards/${id}`} moves={`dashboard-${id}`} action={says && <Tag look="ink">{says}</Tag>}><Maker dashboard={dashboard} />{on > 0 && onScreens(on)}</Card>
}

/** All dashboards of a home, whether a screen shows them or not. */
export function DashboardsPage() {
  const [dashboards, screens] = [useDashboards(), useScreens().data]
  return (
    <Page title="Dashboards" actions={<><Button label="Create" icon="build" href="/dashboards/by/you" /><Button label="Install" icon="add" intent="primary" href="/dashboards/by/others" /></>}>
      <Lost queries={[dashboards]} />
      <State query={kept(dashboards)} what="dashboards" empty={{ title: 'Nothing here yet', body: 'Install one that is ready, or create your own.' }}>
        {(all) => screens && <Cards label="Dashboards">{all.map((one) => <li key={one.id}><One dashboard={one} screens={screens} /></li>)}</Cards>}
      </State>
    </Page>
  )
}
