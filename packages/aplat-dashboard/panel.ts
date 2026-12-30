/** What a page sees of a device. */
import { devices, known as emulated } from '@elsmr/eink-devices'
import type { Device, Model } from '@elsmr/eink-devices'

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
