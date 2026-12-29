import { Alert, Button, Page, ScreenPage, State, Status, Wall } from 'aplat-design'
import { useDashboards, useDrawing, useGlass, useNear, useNewest, useScreens } from '../api.ts'
import { drawingOf, drawn, factsOf, hardware, hintOf, shapeOf } from '../hardware.ts'
import { Examples } from '../parts/Examples.tsx'
import { Help } from '../parts/Help.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { Make } from '../parts/Make.tsx'
import { UpdateNote } from '../parts/UpdateNote.tsx'
import { awayOf, batteryOf, isWrong, showsOf } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

const trmnl = hardware.find(({ joins }) => joins === 'trmnl')!
const usual = hardware[0]

/** The first visit: the screen that asked for this server, or what to do without one. */
function NoScreens() {
  const isNear = Boolean(useNear().data?.strangers.length)
  const screen = isNear ? trmnl : usual
  const picture = useDrawing('_example.time', shapeOf(screen, false))
  return (
    <ScreenPage
      title="Add your first screen" screen={drawn(screen, screen.name, screen)} picture={picture} moves="new"
      about={<>
        <p className="max-w-[46ch] text-pretty">{isNear ? `There is a TRMNL on your network, ${hintOf(screen)}. ` : 'An e-ink screen, or an old e-reader. '}Or make a dashboard first, and add a screen later.</p>
        <div className="mt-4.5 flex flex-wrap items-center gap-x-5.5 gap-y-3">
          <Button label={isNear ? 'Add the TRMNL' : 'Add a screen'} intent="primary" href={isNear ? '/screens/add?near' : '/screens/add'} />
          {isNear && <Button label="Another screen" href="/screens/add" />}
          <Button label="Restore a backup" href="/settings/backup" />
        </div>
      </>}
    >
      <Make title="Make something new" />
      <Examples title="Or start from one of these" />
    </ScreenPage>
  )
}

const placeOf = ({ id, dashboard }: Screen) => (dashboard ? `/dashboards/${dashboard}?on=${id}` : `/screens/${id}`)
export const movesOf = ({ id, dashboard }: Pick<Screen, 'id' | 'dashboard'>) => (dashboard ? `dashboard-${dashboard}` : `screen-${id}`)

/** Most homes have one screen, so that one gets the room. */
function OneScreen({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] }) {
  const [picture] = useGlass([screen])
  const shown = dashboards.find(({ id }) => id === screen.dashboard)
  const state = awayOf(screen)
  return (
    <ScreenPage
      title={screen.name} screen={drawingOf(screen)} picture={picture} moves={movesOf(screen)}
      about={<>
        <p>{showsOf(screen, dashboards)}</p>
        <p className="text-muted-foreground">{factsOf(screen)}</p>
        {batteryOf(screen) && <p className="text-muted-foreground">{batteryOf(screen)}</p>}
        {state && <Status tone={screen.lastSeen ? 'danger' : 'neutral'}>{state}</Status>}
        {Object.values(screen.troubles ?? {}).map((trouble) => <Status key={trouble} tone="danger">{trouble}</Status>)}
        {isWrong(screen) && <Help />}
        <UpdateNote screen={screen} />
        <div className="mt-4.5 flex flex-wrap items-center gap-x-5.5 gap-y-3">
          <Button label={shown ? `Change ${shown.name}` : 'Put something on it'} intent="primary" href={placeOf(screen)} />
          <Button label={`Set up ${screen.name}`} href={`/screens/${screen.id}`} />
          <Button label="Add a screen" href="/screens/add" />
        </div>
      </>}
    >
      <Make title="Make something new" />
      <Examples title="Or start from one of these" />
    </ScreenPage>
  )
}

function ManyScreens({ screens, dashboards }: { screens: readonly Screen[], dashboards: readonly Dashboard[] }) {
  const pictures = useGlass(screens)
  /** Two can show the same, and only one of them can move to its page. */
  const isFirst = (screen: Screen, i: number) => screens.findIndex((one) => movesOf(one) === movesOf(screen)) === i
  return (
    <Page title="Screens" className="gap-10 md:gap-13 md:pt-3.5 md:pb-7 [&>header]:sr-only">
      <Wall
        add={{ label: 'Add a screen', href: '/screens/add' }}
        screens={screens.map((screen, i) => ({
          screen: drawingOf(screen), picture: pictures[i], href: placeOf(screen), moves: isFirst(screen, i) ? movesOf(screen) : undefined,
          says: awayOf(screen) ?? dashboards.find(({ id }) => id === screen.dashboard)?.name ?? showsOf(screen, dashboards),
        }))}
      />
      {screens.some(isWrong) && <Help />}
      <Make title="Make something new" />
      <Examples title="Or start from one of these" />
    </Page>
  )
}

export function ScreensPage() {
  const [screens, dashboards, newest] = [useScreens(), useDashboards(), useNewest().data?.newest]
  if (!screens.data) return <Page title="Screens" className="[&>header]:sr-only"><State query={screens} what="screens">{() => null}</State></Page>
  const props = { dashboards: dashboards.data ?? [] }
  return (
    <>
      <Lost queries={[kept(screens), screens]} />
      {newest && <Alert title={`Aplat ${newest} is there`} action={{ label: 'See how to get it', href: '/settings/about' }} />}
      {!screens.data.length ? <NoScreens /> : screens.data.length === 1 ? <OneScreen screen={screens.data[0]} {...props} /> : <ManyScreens screens={screens.data} {...props} />}
    </>
  )
}
