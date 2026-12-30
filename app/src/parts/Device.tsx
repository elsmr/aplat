import { useRef } from 'react'
import { Button, Facts, Field, Form, Icon, Section, Segmented, Status } from '@elsmr/aplat-design'
import { versionOf } from '@elsmr/aplat-design/version'
import type { Setting } from '@elsmr/eink-devices'
import { ask, useChange, useRefresh, useScenes } from '../api.ts'
import { choicesOf, deviceOf, factsOf } from '../hardware.ts'
import { go } from '../moving.ts'
import { batteryOf, canUpdate, updateOf } from '../words.ts'
import type { Dashboard, Screen } from '../words.ts'

const SIGNAL = ['Very weak', 'Weak', 'Good', 'Very good']
/** What it is, and how it is now. */
function About({ screen, newest }: { screen: Screen, newest: string | null }) {
  const change = useChange()
  const { air, bars, firmware, update } = screen
  const says = updateOf(screen)
  const battery = batteryOf(screen)
  const isUnderWay = update !== null && !['done', 'failed'].includes(update.step)
  const hears = deviceOf(screen).parts.some(({ kind }) => kind === 'microphone')
  const can = canUpdate(screen, newest)
  return (
    <Section title="About it">
      <Facts items={[
        { label: 'Model', value: factsOf(screen) },
        ...(battery ? [{ label: 'Battery', icon: <Icon name="battery" />, value: battery }] : []),
        ...(bars ? [{ label: 'Wi-Fi', icon: <Icon name="wifi" />, value: SIGNAL[bars - 1] }] : []),
        ...(air ? [{ label: air.isRoom ? 'Room' : 'Inside it', icon: <Icon name="temperature" />, value: `${air.celsius} °C, humidity ${air.humidity}%` }] : []),
        ...(hears ? [{ label: 'Microphone', icon: <Icon name="microphone" />, value: 'Only on after a tap at the screen' }] : []),
        ...(firmware ? [{ label: 'Version', icon: <Icon name="version" />, value: <>{versionOf(firmware)}{can && <Button label={says ? 'Try again' : 'Update'} intent="primary" onClick={() => change(`screens/${screen.id}/update`)} className="ml-auto h-8.5 self-center" />}</> }] : []),
      ]} />
      {says && <Status tone={update!.step === 'failed' ? 'danger' : 'neutral'}>{says}</Status>}
      {isUnderWay && <progress aria-label="The new version" max={100} value={update.percent} className="h-1.5 w-full accent-foreground" />}
    </Section>
  )
}

/** One thing that can be set. A choice of numbers is a slider. */
const One = ({ setting }: { setting: Setting }) => {
  const { name, label, hint } = setting
  if (setting.type === 'switch') return <Field name={name} label={label} hint={hint} type="switch" />
  if (setting.type === 'time') return <Field name={name} label={label} hint={hint} type="time" usual={setting.usual} />
  if (setting.type === 'number') return <Field name={name} label={label} hint={hint} type="number" min={setting.min} max={setting.max} step={setting.step} unit={setting.unit} optional={setting.usual === null} />
  const numbers = setting.options.filter((one) => typeof one === 'number')
  if (numbers.length === setting.options.length) return <Field name={name} label={label} hint={hint} type="slider" min={Math.min(...numbers)} max={Math.max(...numbers)} none="Off" />
  return <Field name={name} label={label} hint={hint} type="select" options={setting.options.map(String)} />
}

type Values = Record<string, string | number | boolean | undefined>
/** A browser cannot play what a buzzer does. */
const isPretend = ({ id }: Pick<Screen, 'id'>) => id === 'pretend'
/** All that a person can set for it. What there is comes from the catalog of devices. */
function Settings({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] }) {
  const [change, refresh] = [useChange(), useRefresh()]
  const scenes = useScenes().data
  const { id, name, turn, panel } = screen
  const parts = deviceOf(screen).parts.filter(({ kind }) => kind !== 'buzzer' || !isPretend(screen))
  const settings = parts.flatMap(({ settings = [] }) => settings)
  const buttons = parts.flatMap((part) => (part.kind === 'button' ? [{ id: part.id, name: part.name, ...choicesOf(screen.buttons[part.id], screen, dashboards, scenes) }] : []))
  const isTall = panel.height > panel.width
  /** How it hangs without a turn. */
  const isBuiltTall = isTall === (turn % 180 === 0)
  const values: Values = { name, ...(screen.every !== null && { every: screen.every }), ...Object.fromEntries(buttons.map(({ id, value }) => [id, value])), ...Object.fromEntries(settings.map((one) => [one.name, screen[one.name] ?? ''])) }
  const last = useRef(values)
  /** Only what this person changed, because an agent or another browser can change the rest meanwhile. */
  const save = async (all: Values) => {
    const next = Object.entries(all).filter(([what, value]) => value !== last.current[what] && !(value === undefined && last.current[what] === ''))
    const does = next.flatMap(([what, value]) => buttons.filter((one) => one.id === what).map(({ id, options }) => [id, options.find((one) => one.value === value)!.does]))
    const plain = next.filter(([what]) => !buttons.some((one) => one.id === what)).map(([what, value]) => [what, value ?? null])
    if (next.length) await change(`screens/${id}`, { ...Object.fromEntries(plain), ...(does.length && { buttons: Object.fromEntries(does) }) })
    last.current = all
  }
  return (
    <Section title="Settings">
      <Form<Values> autosave rows values={values} onSubmit={save} className="max-w-none [&>[data-row]]:border-b [&>:last-child]:mt-3">
        {!isPretend(screen) && <Field name="name" label="Name" maxLength={60} />}
        <div data-row className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.75">
          How it hangs
          <span className="ml-auto flex gap-2">
            <Segmented label="How it hangs" options={['Wide', 'Tall']} value={isTall ? 'Tall' : 'Wide'} onChange={(way) => { void change(`screens/${id}`, { turn: (way === 'Tall') === isBuiltTall ? 0 : 90 }) }} />
            <Button label="Turn it around" icon="turn" iconOnly onClick={() => change(`screens/${id}`, { turn: (turn + 180) % 360 })} />
          </span>
        </div>
        {buttons.map(({ id, name, options, problem }) => <Field key={id} name={id} label={name} hint={problem ?? undefined} type="select" options={options} />)}
        {screen.every !== null && <Field name="every" label="New picture every" type="number" min={1} max={1440} unit="minutes" />}
        {settings.filter(({ needs }) => !needs || screen[needs]).map((setting) => <One key={setting.name} setting={setting} />)}
      </Form>
      {!isPretend(screen) && <Button label="Remove this screen" icon="delete" intent="quiet" confirm="It keeps its last picture. Its dashboards stay here." done={`${name} is removed`} onClick={async () => { await ask(`screens/${id}`, {}, 'DELETE'); await go('./', true); void refresh() }} className="-ml-2.5" />}
    </Section>
  )
}

/** The hardware of a screen: what it is, and what can be set. */
export const Device = ({ screen, dashboards, newest }: { screen: Screen, dashboards: readonly Dashboard[], newest: string | null }) => (
  <div className="grid items-start gap-x-14 gap-y-8.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]"><About screen={screen} newest={newest} /><Settings screen={screen} dashboards={dashboards} /></div>
)
