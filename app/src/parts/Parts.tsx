import { Field, Form, Section } from 'aplat-design'
import type { Setting } from '../../../devices/devices.ts'
import { useChange } from '../api.ts'
import { deviceOf, partsOf } from '../hardware.ts'
import type { Screen } from '../words.ts'

/** One thing that can be set, saved as soon as it changes. */
function One({ screen, setting }: { screen: Screen, setting: Setting }) {
  const change = useChange()
  const { name, label, hint } = setting
  const value = screen[name]
  /** The form has texts where the settings can have a number, and nothing where they have null. */
  const asSaved = (filled: unknown) => (setting.type === 'choice' ? setting.options.find((one) => String(one) === filled) : filled ?? null)
  return (
    <Form autosave values={{ [name]: setting.type === 'choice' ? String(value) : value ?? '' }} onSubmit={(all) => change(`screens/${screen.id}`, { [name]: asSaved(all[name]) })} className="mt-2 gap-1">
      {setting.type === 'switch' ? <Field name={name} label={label} hint={hint} type="switch" />
        : setting.type === 'choice' ? <Field name={name} label={label} hint={hint} type="segmented" options={setting.options.map((one) => ({ value: String(one), label: one === 0 ? 'Off' : String(one) }))} />
        : <Field name={name} label={label} hint={hint} type="number" min={setting.min} max={setting.max} step={setting.step} optional={setting.usual === null} />}
    </Form>
  )
}

/** A browser cannot play what a buzzer does. */
const isPretend = ({ id }: Screen) => id === 'pretend'
/** All that is in a screen, what each says now, and what can be set. What there is comes from the catalog of devices. */
export const Parts = ({ screen }: { screen: Screen }) => (
  <Section title="Parts">
    <ul className="grid gap-x-11 md:grid-cols-2">
      {partsOf(deviceOf(screen), screen).filter(({ kind }) => kind !== 'buzzer' || !isPretend(screen)).map(({ name, says, settings = [] }) => (
        <li key={name} className="border-b py-3 leading-snug">
          <p className="font-medium">{name}</p>
          {says && <p className="text-[0.94em] text-muted-foreground">{says}</p>}
          {settings.filter(({ needs }) => !needs || screen[needs]).map((setting) => <One key={setting.name} screen={screen} setting={setting} />)}
        </li>
      ))}
    </ul>
  </Section>
)
