import { Field, Form, Section } from 'aplat-design'
import { cn } from 'cn'
import type { Setting } from '../../../devices/devices.ts'
import { useChange, useDashboards, useScenes } from '../api.ts'
import { choicesOf, deviceOf, partsOf } from '../hardware.ts'
import type { Screen } from '../words.ts'

/** A form is a container, and one of those has no width of its own. */
const form = '[container-type:normal]! max-w-full flex-row flex-wrap items-center gap-x-4 gap-y-0 max-md:gap-x-0 md:w-auto max-md:[&>div:last-child]:basis-full md:justify-end [&>div:last-child]:min-h-0 md:[&>div:last-child]:order-first [&_[role=status]]:min-h-0'
/** Its label, its control and, below those, its hint. */
const inRow = 'flex-row flex-wrap items-center gap-x-3 md:justify-end [&>p]:basis-full md:[&>p]:text-right'
/** One thing that can be set, saved as soon as it changes. */
function One({ screen, part, setting }: { screen: Screen, part: string, setting: Setting }) {
  const change = useChange()
  const { name, label, hint } = setting
  /** Then it needs no words of its own, and on a phone it stands beside the name of the part. */
  const isNamed = label === part
  const value = screen[name]
  /** The form has texts where the settings can have a number, and nothing where they have null. */
  const asSaved = (filled: unknown) => (setting.type === 'choice' ? setting.options.find((one) => String(one) === filled) : filled ?? null)
  return (
    <Form autosave values={{ [name]: setting.type === 'choice' ? String(value) : value ?? '' }} onSubmit={(all) => change(`screens/${screen.id}`, { [name]: asSaved(all[name]) })} className={cn(form, isNamed && 'w-auto')}>
      {setting.type === 'switch' ? <Field name={name} label={label} hint={hint} type="switch" className={isNamed ? 'gap-0 [&_label]:sr-only' : 'max-md:grow'} />
        : setting.type === 'choice' ? <Field name={name} label={label} hint={hint} type="segmented" options={setting.options.map((one) => ({ value: String(one), label: one === 0 ? 'Off' : String(one) }))} className={inRow} />
        : <Field name={name} label={label} hint={hint} type="number" min={setting.min} max={setting.max} step={setting.step} unit={setting.unit} optional={setting.usual === null} className={inRow} />}
    </Form>
  )
}

/** What a button does, saved as soon as someone chooses. */
function OneButton({ screen, id, name }: { screen: Screen, id: string, name: string }) {
  const change = useChange()
  const [dashboards, scenes] = [useDashboards().data ?? [], useScenes().data]
  const { value, options, problem } = choicesOf(screen.buttons[id], screen, dashboards, scenes)
  return (
    <Form autosave values={{ [id]: value }} onSubmit={(all) => change(`screens/${screen.id}`, { buttons: { [id]: options.find((one) => one.value === all[id])!.does } })} className={form}>
      <Field name={id} label={name} hint={problem ?? undefined} type="select" options={options} className="w-64 max-w-full [&>label]:sr-only md:[&>p]:text-right" />
    </Form>
  )
}

/** A browser cannot play what a buzzer does. */
const isPretend = ({ id }: Screen) => id === 'pretend'
/** What is in a screen, what each part says now, and what can be set. What there is comes from the catalog of devices. */
export const HardwareList = ({ screen }: { screen: Screen }) => (
  <Section title="Hardware">
    <ul>
      {partsOf(deviceOf(screen), screen).filter(({ kind }) => kind !== 'buzzer' || !isPretend(screen)).map(({ name, says, settings = [], ...part }) => (
        <li key={name} className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b py-2 leading-snug">
          <p className="flex flex-wrap items-baseline gap-x-3"><span className="font-medium">{name}</span>{says && <span className="text-[0.94em] text-muted-foreground">{says}</span>}</p>
          {part.kind === 'button' && <OneButton screen={screen} id={part.id} name={name} />}
          {settings.length > 0 && <div className="contents md:flex md:flex-wrap md:items-center md:justify-end md:gap-x-8 md:gap-y-2">{settings.filter(({ needs }) => !needs || screen[needs]).map((setting) => <One key={setting.name} screen={screen} part={name} setting={setting} />)}</div>}
        </li>
      ))}
    </ul>
  </Section>
)
