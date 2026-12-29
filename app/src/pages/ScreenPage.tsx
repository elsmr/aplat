import { Alert, Page, Popover, Screen as Drawn, State, Tabs, Tag } from 'aplat-design'
import { useParams } from 'wouter'
import { useChange, useDashboards, useGlass, useNear, useScreens } from '../api.ts'
import { deviceOf, drawingOf } from '../hardware.ts'
import { go } from '../moving.ts'
import { Device } from '../parts/Device.tsx'
import { FirstStep } from '../parts/FirstStep.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { Shows } from '../parts/Shows.tsx'
import { awayOf, canUpdate, isWaiting } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

const two = 'grid items-start gap-x-14 gap-y-7.5'
function OneScreen({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] }) {
  const change = useChange()
  const [picture] = useGlass([screen])
  const newest = useNear().data?.firmware ?? null
  const { id, name } = screen
  const isNew = isWaiting(screen) && id !== 'pretend'
  const drawn = <div className="@container"><Drawn screen={drawingOf(screen)} picture={picture} moves={`screen-${id}`} within={['100cqw', '34rem']} /></div>
  const remove = { label: 'Remove this screen', icon: 'delete', confirm: 'Its dashboards stay here.', done: `${name} is removed`, onClick: () => change(`screens/${id}`, {}, 'DELETE').then(() => go('./', true)) } as const
  return (
    <Page
      title={name} back={{ label: 'Screens', href: './' }} actions={isNew && <Popover label="More" icon="more" iconOnly items={[remove]} />}
      tags={<><Tag look={screen.isOnline ? 'plain' : 'line'}>{awayOf(screen) ?? 'Connected'}</Tag>{canUpdate(screen, newest) && <Tag look="ink">Update</Tag>}</>}
    >
      {Object.values(screen.troubles).map((trouble) => <Alert key={trouble} tone="danger" title={trouble} action={{ label: 'Report a problem', href: 'settings/report' }} />)}
      {isNew && <div className={`${two} lg:grid-cols-2`}><FirstStep screen={screen} shows={dashboards.find((one) => one.id === screen.dashboard)?.name ?? null} />{drawn}</div>}
      {isNew ? (deviceOf(screen).joins !== 'cable' || !screen.dashboard) && <Shows screen={screen} dashboards={dashboards} /> : (
        <Tabs
          label="About this screen"
          items={[
            { label: 'What it shows', icon: 'schedule', content: <div className={`${two} lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]`}>{drawn}<Shows screen={screen} dashboards={dashboards} /></div> },
            { label: 'Device', icon: 'device', content: <Device screen={screen} dashboards={dashboards} newest={newest} /> },
          ]}
        />
      )}
    </Page>
  )
}

export function ScreenPage() {
  const { id } = useParams<{ id: string }>()
  const [screens, dashboards] = [useScreens(), useDashboards()]
  const screen = screens.data?.find((one) => one.id === id)
  // Without the dashboards it has their ids and not their names.
  if (screen && !dashboards.isPending) return <><Lost queries={[screens]} /><OneScreen key={id} screen={screen} dashboards={dashboards.data ?? []} /></>
  const query = { ...kept(screens), data: undefined, ...(screens.data && !screen && { error: new Error('There is no such screen.'), isPending: false }) }
  return <Page title="Screen" back={{ label: 'Screens', href: './' }}><State query={query} what="screen">{() => null}</State></Page>
}
