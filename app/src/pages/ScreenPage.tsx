import { Alert, Page, Screen as Drawn, State, Tabs, Tag } from 'aplat-design'
import { useParams } from 'wouter'
import { useDashboards, useGlass, useNear, useScreens } from '../api.ts'
import { drawingOf } from '../hardware.ts'
import { Device } from '../parts/Device.tsx'
import { FirstStep } from '../parts/FirstStep.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { Shows } from '../parts/Shows.tsx'
import { awayOf, canUpdate, isWaiting } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

function OneScreen({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] }) {
  const [picture] = useGlass([screen])
  const newest = useNear().data?.firmware ?? null
  const isPretend = screen.id === 'pretend'
  return (
    <Page
      title={screen.name} back={{ label: 'Screens', href: '/' }}
      tags={<><Tag look={screen.isOnline ? 'plain' : 'line'}>{awayOf(screen) ?? 'Connected'}</Tag>{canUpdate(screen, newest) && <Tag look="ink">Update</Tag>}</>}
    >
      {Object.values(screen.troubles).map((trouble) => <Alert key={trouble} tone="danger" title={trouble} action={{ label: 'Report a problem', href: '/settings/report' }} />)}
      {isWaiting(screen) && !isPretend && <FirstStep screen={screen} />}
      <Tabs
        label="About this screen"
        items={[
          { label: 'What it shows', icon: 'schedule', content: (
            <div className="grid items-start gap-x-14 gap-y-7.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
              <div className="@container"><Drawn screen={drawingOf(screen)} picture={picture} moves={`screen-${screen.id}`} within={['100cqw', '34rem']} /></div>
              <Shows screen={screen} dashboards={dashboards} />
            </div>
          ) },
          { label: 'Device', icon: 'device', content: <Device screen={screen} dashboards={dashboards} newest={newest} /> },
        ]}
      />
    </Page>
  )
}

export function ScreenPage() {
  const { id } = useParams<{ id: string }>()
  const [screens, dashboards] = [useScreens(), useDashboards()]
  const screen = screens.data?.find((one) => one.id === id)
  if (screen) return <><Lost queries={[screens]} /><OneScreen key={id} screen={screen} dashboards={dashboards.data ?? []} /></>
  const query = { ...kept(screens), data: undefined, ...(screens.data && { error: new Error('There is no such screen.'), isPending: false }) }
  return <Page title="Screen" back={{ label: 'Screens', href: '/' }}><State query={query} what="screen">{() => null}</State></Page>
}
