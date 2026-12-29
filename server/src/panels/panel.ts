import { devices, known as emulated } from '../../../devices/devices.ts'
import type { Chosen, Device, Model, Part, Setting } from '../../../devices/devices.ts'

export type { Chosen, Size } from '../../../devices/devices.ts'
/** A device as a page sees it: turned like its screen, and with `touch` 'none' where that is switched off. */
export type Panel = Device & { touch: 'many' | 'one' | 'none' }

/** Rows of pixels are whole bytes, also when it is turned. */
export const whole = (side: number) => side - side % 8
const panelOf = (device: Device): Panel => ({
  ...device,
  ...(device.listens === 'sometimes' && { width: whole(device.width), height: whole(device.height) }),
  touch: device.parts.find((part) => part.kind === 'touch')?.fingers ?? 'none',
})
const allOf = <Name extends string>(some: Readonly<Record<Name, Device>>) => Object.fromEntries(Object.entries<Device>(some).map(([name, one]) => [name, panelOf(one)])) as Record<Name, Panel>
export const panels: Readonly<Record<Model, Panel>> = allOf(devices)
/** Those that the emulator can show, and that the examples have pictures for. */
export const known = allOf(emulated)

export const pixels = ({ dpi }: Panel, millimetres: number) => Math.round(millimetres * dpi / 25.4)

type InPart = Setting & { part: string }
const settingsIn = (parts: readonly Part[]): ReadonlyMap<string, InPart> => new Map(parts.flatMap(({ name, settings = [] }) => settings.map((one) => [one.name, { ...one, part: name }])))
const ALL = settingsIn(Object.values<Device>(devices).flatMap(({ parts }) => parts))
export const isSetting = (name: string) => ALL.has(name)

/** Null when this value is right, else what it has to be. */
const wrongWith = (setting: Setting, value: unknown): string | null => {
  if (value === setting.usual) return null
  if (setting.type === 'switch') return typeof value === 'boolean' ? null : 'true or false'
  if (setting.type === 'choice') return (setting.options as readonly unknown[]).includes(value) ? null : setting.options.join(' or ')
  return typeof value === 'number' && value >= setting.min && value <= setting.max ? null : `a number from ${setting.min} to ${setting.max}`
}
/** Every screen could have these in its settings before, without an effect where there is no such part. */
const HARMLESS = ['keyboard', 'deepClean']
/** Checks what is set for the parts of a device. What is not said is as usual, and a setting of a part that it does not have is a mistake. */
export const chosenFor = (who: string, { parts }: Pick<Device, 'parts'>, given: Readonly<Record<string, unknown>>): Chosen => {
  const own = settingsIn(parts)
  return Object.fromEntries([...ALL].map(([name, any]) => {
    const setting = own.get(name) ?? any
    const value = given[name] === undefined ? setting.usual : given[name]
    if (value !== setting.usual && !own.has(name) && !HARMLESS.includes(name)) throw new Error(`Leave out "${name}" of ${who}, because it has no ${setting.part.toLowerCase()} that we know.`)
    const right = wrongWith(setting, value)
    if (right) throw new Error(`"${name}" of ${who} must be ${right}.`)
    return [name, value]
  })) as Chosen
}
