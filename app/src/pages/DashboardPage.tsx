import { useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, Bone, Button, Dropdown, notify, Page, Popover, Screen as Drawn, Segmented, State } from '@elsmr/aplat-design'
import { useParams } from 'wouter'
import { ask, useChange, useConnections, useDashboards, useRefresh, useScreens } from '../api.ts'
import { drawingOf, noScreen } from '../hardware.ts'
import { useKind } from '../kinds.ts'
import { go } from '../moving.ts'
import { Above, Gone, hasFailed, keptWith, Lost } from '../parts/Lost.tsx'
import { Maker, useAppNames } from '../parts/Maker.tsx'
import { LARGE, Preview } from '../parts/Preview.tsx'
import { Update } from '../parts/Update.tsx'
import { behindOn, listOf, missingIn, onScreens } from '../words.ts'
import type { Answers, Dashboard, Found, Screen } from '../words.ts'

const WHAT: Record<Found['what'], string> = { key: 'a key', mail: 'a mail address', computer: 'the address of a computer', photo: 'photos that you may have added' }
/** Gives it as a zip. What others could read in it that is of this home is said, and stops nobody. */
function useDownload({ id }: Dashboard) {
  const [found, setFound] = useState<readonly Found[]>([])
  const download = async () => {
    const zip = await ask<Answers['GET share/id']>(`share/${id}`)
    setFound(zip.found)
    location.assign(`.${zip.file}`)
  }
  const says = found.length > 0 && <Alert tone="warning" title={`It has ${listOf([...new Set(found.map(({ what }) => WHAT[what]))])} in it`} body={`Whoever gets the zip can see that: ${listOf([...new Set(found.map(({ path, line }) => (line ? `${path}, line ${line}` : path)))])}.`} />
  return { download, says }
}

function useDelete({ id, name }: Dashboard) {
  const [change, refresh] = [useChange(), useRefresh()]
  /** The kit leaves a message with an action open, so this closes it. */
  const undo = (event?: MouseEvent) => {
    const message = (event?.currentTarget as Element | undefined)?.closest('[data-slot=toast]')
    message?.querySelector<HTMLElement>('[data-slot=toast-close]')?.click()
    change(`dashboards/${id}/put-back`).catch(({ message }: Error) => notify(`${name} is not back`, { body: message }))
  }
  return async () => {
    await ask(`dashboards/${id}`, {}, 'DELETE')
    // Away first, because here there is nothing left to ask for.
    await go('dashboards', true)
    void refresh()
    void notify(`${name} is deleted`, { action: { label: 'Undo', onClick: undo } })
  }
}

/** On which screens it is. A small thing, because a dashboard does not belong to one. */
function OnScreens({ dashboard: { id, name }, screens }: { dashboard: Dashboard, screens: readonly Screen[] }) {
  const change = useChange()
  const has = (screen: Screen) => screen.dashboards.includes(id)
  if (!screens.length) return <Button label="Add a screen" icon="add" intent="quiet" href="screens/add" />
  return (
    <Popover
      label={onScreens(screens.filter(has).length)} icon="screen" intent="quiet" onHover side="top"
      items={screens.toSorted((a, b) => Number(has(b)) - Number(has(a))).map((screen) => (has(screen)
        ? { label: screen.name, icon: 'chosen', href: `screens/${screen.id}`, ...(screen.dashboard === id && { tag: 'Now' }) }
        : { label: `Show on ${screen.name}`, icon: 'add', done: `${name} is on ${screen.name}`, onClick: () => change(`screens/${screen.id}`, { dashboard: id }) }))}
    />
  )
}

function OneDashboard({ dashboard, screens }: { dashboard: Dashboard, screens: readonly Screen[] }) {
  const { id, name, version, uses, needs, problem, trouble, wantsMore, source } = dashboard
  const [change, nameOf, connections] = [useChange(), useAppNames(), useConnections().data]
  const { screen, options, kind, choose } = useKind(screens)
  const [{ download, says }, remove] = [useDownload(dashboard), useDelete(dashboard)]
  const missing = connections ? missingIn(dashboard, connections) : []
  const waits = needs.some((need) => need.problem !== null)
  const [chosen, setWay] = useState<string>()
  const way = chosen ?? (missing.length ? 'Demo' : 'Live')
  const hasData = Object.keys(uses).length > 0 || needs.length > 0
  const on = screens.filter(({ dashboards }) => dashboards.includes(id)).map((one) => one.name)
  const configure = `dashboards/${id}/configure`
  return (
    <Page
      title={name} back={{ label: 'Dashboards', href: 'dashboards' }} tags={<><Maker dashboard={dashboard} /><Update dashboard={dashboard} /></>} className="gap-5"
      actions={<>
        <Button label="Configure" icon="configure" href={configure} /><Button label="Build" icon="build" href={`dashboards/${id}/build`} />
        <Button label="Download" icon="download" onClick={download} />
        <Popover label="More" icon="more" iconOnly items={[
          ...(source ? [{ label: 'View source', icon: 'source', href: source } as const] : []),
          { label: 'Make a copy', icon: 'copy', onClick: async () => { void go(`dashboards/${(await change<Answers['POST dashboards']>('dashboards', { copy: id })).id}`) } },
          { label: 'Delete', icon: 'delete', confirm: `${on.length ? `It goes off ${listOf(on)}. ` : ''}Its versions stay, so you can put it back.`, onClick: remove },
        ]} />
      </>}
    >
      {says}
      {problem ? <Alert tone="danger" title={problem} body="No screen can show the newest version." action={{ label: 'Go back to an older one', href: configure }} /> : trouble && <Alert tone="warning" title={trouble} action={{ label: 'Report a problem', href: 'settings/report' }} />}
      {wantsMore && <Alert title="It asks for more than you said yes to" body="It goes on without that until you say yes." action={{ label: 'See what it asks', href: `dashboards/shared/${id}` }} />}
      {missing.length > 0 && <Alert title={`It needs ${listOf(missing.map(nameOf))}`} body="Until that is connected you see it in Demo." action={{ label: 'Connect', href: configure }} />}
      {waits && !missing.length && <Alert title="It waits for you to choose what it shows" action={{ label: 'Choose', href: configure }} />}
      {behindOn(screens, id).map((one) => <Alert key={one.id} title={`${one.name} shows an older version`} action={{ label: 'Show this one', done: `${one.name} shows this version`, onClick: () => change(`screens/${one.id}`, { dashboard: id }) }} />)}
      {version && !problem && (
        <div className="@container flex justify-center">
          <div className="grid min-w-[min(100cqw,35rem)] justify-items-center gap-3.5">
            <Preview key={`${kind} ${way}`} shown={{ id, version }} screen={screen} way={way === 'Demo' ? 'made-up' : 'live'} moves={`dashboard-${id}`} />
            <div className="flex w-0 min-w-full flex-wrap items-center gap-x-3 gap-y-2.5">
              {hasData && <><Segmented label="Data" options={['Live', 'Demo']} value={way} onChange={setWay} className="self-auto" /><span className="min-w-0 flex-1 text-xs text-muted-foreground">{way === 'Live' ? 'Your real data. What you press happens.' : 'Made-up data. Press what you like.'}</span></>}
              <span className="ml-auto flex flex-wrap items-center gap-1"><Dropdown label="Kind of screen" options={options} value={kind} onChange={choose} /><OnScreens dashboard={dashboard} screens={screens} /></span>
            </div>
          </div>
        </div>
      )}
    </Page>
  )
}

/** Around each page of one dashboard, for while it is not there. */
export function WithDashboard({ like, actions, className, children }: { /** Its shape, while it loads, and that of its buttons. */ like: ReactNode, actions?: ReactNode, className?: string, children: (dashboard: Dashboard, screens: readonly Screen[]) => ReactNode }) {
  const { id } = useParams<{ id: string }>()
  const [dashboards, screens, connections] = [useDashboards(), useScreens(), useConnections()]
  const found = dashboards.data?.find((one) => one.id === id)
  // Without these it would say for a moment that everything is missing.
  const isUnsure = !connections.isFetched && found && Object.keys(found.uses).length > 0
  if (found && screens.data && !isUnsure) return <><Above><Lost queries={[dashboards]} /></Above>{children(found, screens.data)}</>
  if (dashboards.data && !found) return <Gone what="dashboard" body="Did you delete it? Then you can put it back at Install, below the others." back={{ label: 'Dashboards', href: 'dashboards' }} />
  const query = { ...keptWith(dashboards, screens), data: undefined }
  const isLoading = !hasFailed(dashboards, screens)
  return <Page title="Dashboard" className={className} isLoading={isLoading} back={{ label: 'Dashboards', href: 'dashboards' }} actions={isLoading && actions}><State query={query} what="dashboard" like={like}>{() => null}</State></Page>
}
const Loading = () => <div className="@container flex justify-center"><Drawn screen={drawingOf(useScreens().data?.[0] ?? noScreen)} picture={undefined} alt="" within={LARGE} /></div>
export const DashboardPage = () => <WithDashboard className="gap-5" like={<Loading />} actions={<span className="loading-in flex flex-wrap gap-2">{['w-31', 'w-23', 'w-33', 'w-(--control-h)'].map((width) => <Bone key={width} className={`h-(--control-h) rounded-lg ${width}`} />)}</span>}>{(dashboard, screens) => <OneDashboard key={dashboard.id} dashboard={dashboard} screens={screens} />}</WithDashboard>
