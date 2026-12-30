import { Alert, Bone, Page, Popover, RowsLoading, Screen as Drawn, State, Tabs, Tag } from '@elsmr/aplat-design'
import { useParams } from 'wouter'
import { ask, useDashboards, useGlass, useNear, useRefresh, useScreens } from '../api.ts'
import { deviceOf, drawingOf, noScreen } from '../hardware.ts'
import { go } from '../moving.ts'
import { Device } from '../parts/Device.tsx'
import { FirstStep } from '../parts/FirstStep.tsx'
import { Above, Gone, hasFailed, kept, Lost } from '../parts/Lost.tsx'
import { Shows } from '../parts/Shows.tsx'
import { awayOf, canUpdate, isWaiting } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

const two = 'grid items-start gap-x-14 gap-y-7.5'
const most: [string, string] = ['100cqw', '34rem']
function OneScreen({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] }) {
  const refresh = useRefresh()
  const [picture] = useGlass([screen])
  const newest = useNear().data?.firmware ?? null
  const { id, name } = screen
  const isNew = isWaiting(screen) && id !== 'pretend'
  const drawn = <div className="@container"><Drawn screen={drawingOf(screen)} picture={picture} moves={`screen-${id}`} within={most} /></div>
  const remove = { label: 'Remove this screen', icon: 'delete', confirm: 'Its dashboards stay here.', done: `${name} is removed`, onClick: async () => { await ask(`screens/${id}`, {}, 'DELETE'); await go('./', true); void refresh() } } as const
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

const Loading = ({ screen }: { screen: Pick<Screen, 'model' | 'panel' | 'name'> }) => (
  <div className="flex flex-col gap-6.5">
    <div className="flex h-11 items-center gap-6.5 border-b"><Bone className="h-4 w-30" /><Bone className="h-4 w-18" /></div>
    <div className={`${two} lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]`}><div className="@container"><Drawn screen={drawingOf(screen)} picture={undefined} alt="" within={most} /></div><div className="flex flex-col gap-3"><div className="flex h-(--control-h) items-center"><Bone className="h-5 w-32" /></div><RowsLoading className="*:min-h-22.5" /></div></div>
  </div>
)
export function ScreenPage() {
  const { id } = useParams<{ id: string }>()
  const [screens, dashboards] = [useScreens(), useDashboards()]
  const screen = screens.data?.find((one) => one.id === id)
  // Without the dashboards it has their ids and not their names.
  if (screen && dashboards.isFetched) return <><Above><Lost queries={[screens]} /></Above><OneScreen key={id} screen={screen} dashboards={dashboards.data ?? []} /></>
  if (screens.data && !screen) return <Gone what="screen" body="Did you remove it? Then you can add it again." back={{ label: 'Screens', href: './' }} />
  const query = { ...kept(screens), data: undefined }
  return <Page title="Screen" isLoading={!hasFailed(screens)} back={{ label: 'Screens', href: './' }}><State query={query} what="screen" like={<Loading screen={screen ?? noScreen} />}>{() => null}</State></Page>
}
