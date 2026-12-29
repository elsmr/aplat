import { Field, Form, Section } from 'aplat-design'
import type { Setting } from '../../../devices/devices.ts'
import { useChange } from '../api.ts'
import { deviceOf, partsOf } from '../hardware.ts'
import type { Screen } from '../words.ts'

/** A form is a container, and one of those has no width of its own. */
const form = '[container-type:normal]! w-auto max-w-full flex-row flex-wrap items-center gap-x-4 gap-y-0 md:justify-end [&>div:last-child]:min-h-0 md:[&>div:last-child]:order-first [&_[role=status]]:min-h-0'
/** Its label, its control and, below those, its hint. */
const inRow = 'flex-row flex-wrap items-center gap-x-3 md:justify-end [&>p]:basis-full md:[&>p]:text-right'
/** One thing that can be set, saved as soon as it changes. */
function One({ screen, part, setting }: { screen: Screen, part: string, setting: Setting }) {
  const change = useChange()
  const { name, label, hint } = setting
  const value = screen[name]
  /** The form has texts where the settings can have a number, and nothing where they have null. */
  const asSaved = (filled: unknown) => (setting.type === 'choice' ? setting.options.find((one) => String(one) === filled) : filled ?? null)
  return (
    <Form autosave values={{ [name]: setting.type === 'choice' ? String(value) : value ?? '' }} onSubmit={(all) => change(`screens/${screen.id}`, { [name]: asSaved(all[name]) })} className={form}>
      {setting.type === 'switch' ? <Field name={name} label={label} hint={hint} type="switch" className={label === part ? 'gap-0 [&_label]:sr-only' : undefined} />
        : setting.type === 'choice' ? <Field name={name} label={label} hint={hint} type="segmented" options={setting.options.map((one) => ({ value: String(one), label: one === 0 ? 'Off' : String(one) }))} className={inRow} />
        : <Field name={name} label={label} hint={hint} type="number" min={setting.min} max={setting.max} step={setting.step} unit={setting.unit} optional={setting.usual === null} className={inRow} />}
    </Form>
  )
}

/** A browser cannot play what a buzzer does. */
const isPretend = ({ id }: Screen) => id === 'pretend'
/** What is in a screen, what each part says now, and what can be set. What there is comes from the catalog of devices. */
export const HardwareList = ({ screen }: { screen: Screen }) => (
  <Section title="Hardware">
    <ul>
      {partsOf(deviceOf(screen), screen).filter(({ kind }) => kind !== 'buzzer' || !isPretend(screen)).map(({ name, says, settings = [] }) => (
        <li key={name} className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b py-2 leading-snug">
          <p className="flex flex-wrap items-baseline gap-x-3"><span className="font-medium">{name}</span>{says && <span className="text-[0.94em] text-muted-foreground">{says}</span>}</p>
          {settings.length > 0 && <div className="flex flex-wrap items-center gap-x-8 gap-y-2 md:justify-end">{settings.filter(({ needs }) => !needs || screen[needs]).map((setting) => <One key={setting.name} screen={screen} part={name} setting={setting} />)}</div>}
        </li>
      ))}
    </ul>
  </Section>
)
