import { Button, Field, Form, Orientation, Page, State, Status, useParams } from 'aplat-design'
import { ScreenPage as Frame } from 'aplat-design/designs/parts/pages'
import { useChange, useDashboards, useGlass, useScreens } from '../api.ts'
import { drawingOf, factsOf } from '../hardware.ts'
import { go } from '../moving.ts'
import { Examples } from '../parts/Examples.tsx'
import { FirstStep } from '../parts/FirstStep.tsx'
import { kept, Lost } from '../parts/Lost.tsx'
import { Make } from '../parts/Make.tsx'
import { Order } from '../parts/Order.tsx'
import { UpdateNote } from '../parts/UpdateNote.tsx'
import { awayOf, batteryOf, isWaiting } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'
import { movesOf } from './ScreensPage.tsx'

const FEW = 4
const TAPS = [{ value: '0', label: 'Off' }, ...['1', '2', '3', '4', '5', '6'].map((value) => ({ value, label: value }))]

function OneScreen({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] }) {
  const change = useChange()
  const [picture] = useGlass([screen])
  const { id, name, turn, panel, model } = screen
  const isPretend = id === 'pretend'
  const isEmpty = !screen.dashboard && !screen.hasUrl
  const isReader = model === 'kindle-paperwhite-3'
  const isUpright = panel.height > panel.width
  const others = dashboards.filter((one) => !one.problem && !screen.dashboards.includes(one.id))
  const show = (dashboard: string) => change(`screens/${id}`, { dashboard })
  return (
    <Frame
      title={isEmpty ? `What should ${name} show?` : name} screen={drawingOf(screen)} picture={picture} moves={movesOf(screen)}
      about={<>
        <p className="text-muted-foreground">{factsOf(screen)}</p>
        {batteryOf(screen) && <p className="text-muted-foreground">{batteryOf(screen)}</p>}
        {!isWaiting(screen) && <Status tone={screen.isOnline ? 'neutral' : 'danger'}>{awayOf(screen) ?? 'It is connected'}</Status>}
        {Object.values(screen.troubles ?? {}).map((trouble) => <Status key={trouble} tone="danger">{trouble}</Status>)}
        <UpdateNote screen={screen} />
        <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
          {!isPretend && <Form autosave values={{ name }} onSubmit={(all: { name: string }) => change(`screens/${id}`, all)} className="w-48 flex-row items-end"><Field name="name" label="Name" maxLength={60} className="w-44 shrink-0" /></Form>}
          <Orientation value={isUpright ? 'portrait' : 'landscape'} onChange={(way) => change(`screens/${id}`, { turn: (way === 'portrait') === isReader ? 0 : 90 })} className="self-end" />
          <Button label="Turn it around" onClick={() => change(`screens/${id}`, { turn: (turn + 180) % 360 })} className="self-end" />
        </div>
        {panel.isLive && (
          <Form autosave values={{ touch: panel.touch }} onSubmit={(all: { touch: boolean }) => change(`screens/${id}`, all)} className="mt-2 w-full max-w-72"><Field name="touch" label="You can press things on it" type="switch" optional /></Form>
        )}
        {panel.isLive && panel.touch && (
          <Form autosave values={{ keyboard: screen.keyboard }} onSubmit={(all: Pick<Screen, 'keyboard'>) => change(`screens/${id}`, all)} className="mt-2 w-full max-w-72"><Field name="keyboard" label="Keyboard" type="segmented" options={['QWERTY', 'AZERTY']} /></Form>
        )}
        {panel.isLive && panel.touch && !isPretend && (
          <Form autosave values={{ click: String(screen.click) }} onSubmit={({ click }: { click: string }) => change(`screens/${id}`, { click: Number(click) })} className="mt-2 w-full max-w-md"><Field name="click" label="Tap sound" hint="Tap the screen to hear it. Quiet from 22:00 to 7:00 and on battery." type="segmented" options={TAPS} /></Form>
        )}
        {isEmpty && others.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-x-5.5 gap-y-3">{others.slice(0, FEW).map((one) => <Button key={one.id} label={`Show ${one.name}`} intent="primary" onClick={() => show(one.id)} />)}</div>
        )}
      </>}
    >
      {isWaiting(screen) && !isPretend && <FirstStep screen={screen} />}
      {screen.dashboards.length > 0 && <Order screen={screen} dashboards={dashboards} />}
      {isEmpty && <><Make title={others.length ? 'Or make something new' : 'Say it, or start from an example'} screen={id} /><Examples title="Examples" screen={screen} /></>}
      {!isPretend && <Button label="Remove this screen" intent="quiet" confirm="It keeps its last picture. Its dashboards stay here." done={`${name} is removed`} onClick={() => change(`screens/${id}`, {}, 'DELETE').then(() => go('/', true))} className="self-start" />}
    </Frame>
  )
}

export function ScreenPage() {
  const { id } = useParams<{ id: string }>()
  const [screens, dashboards] = [useScreens(), useDashboards()]
  const screen = screens.data?.find((one) => one.id === id)
  if (screen) return <><Lost queries={[screens]} /><OneScreen key={id} screen={screen} dashboards={dashboards.data ?? []} /></>
  const query = { ...kept(screens), data: undefined, ...(screens.data && { error: new Error('There is no such screen.'), isPending: false }) }
  return <Page title="Screen"><State query={query} what="screen">{() => null}</State></Page>
}
