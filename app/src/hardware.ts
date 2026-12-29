import type { ScreenModel } from 'aplat-design'
import { devices } from '../../devices/devices.ts'
import type { Device, Does, Part } from '../../devices/devices.ts'
import type { Scenes } from './api.ts'
import type { Dashboard, Screen, Shape } from './words.ts'

/** `model` is that in the settings of the server. */
export type Hardware = Device & { model: string }
export const hardware: readonly Hardware[] = Object.entries<Device>(devices).map(([model, device]) => ({ ...device, model }))
/** Any screen with a browser, with a size of its own. */
export const anyScreen = (size: Pick<Device, 'width' | 'height' | 'dpi' | 'shades'>): Hardware => ({ ...devices['kobo-clara'], ...size, name: 'Your screen', housing: 'light', hasChin: false, model: 'other' })
export const deviceOf = ({ model, panel }: Pick<Screen, 'model' | 'panel'>): Hardware => hardware.find((one) => one.model === model) ?? anyScreen({ ...panel, shades: panel.shades as Device['shades'] })

const E1003 = devices['reterminal-e1003']
/** For who has no screen yet. */
export const noScreen = { panel: { width: E1003.width, height: E1003.height, dpi: E1003.dpi, shades: E1003.shades, touch: true, isLive: true }, model: 'reterminal-e1003', name: 'a 10 inch screen' }

export const inchesOf = ({ width, height, dpi }: Pick<Shape, 'width' | 'height' | 'dpi'>) => Math.round(Math.hypot(width, height) / dpi * 10) / 10
/** How to draw this one. */
export const drawn = ({ housing, hasChin }: Device, name: string, { width, height, dpi }: Pick<Shape, 'width' | 'height' | 'dpi'>): ScreenModel =>
  ({ name, pixels: [width, height], inches: inchesOf({ width, height, dpi }), housing, chin: hasChin && height > width })
export const drawingOf = (screen: Pick<Screen, 'model' | 'panel' | 'name'>) => drawn(deviceOf(screen), screen.name, screen.panel)

/** The mark for what nobody saw working yet, wherever someone chooses or sees a device. */
const MARK = 'untested'
export const factsOf = (screen: Pick<Screen, 'model' | 'panel'>) => {
  const { model, name, isTried } = deviceOf(screen)
  return [model === 'other' ? null : name, `${inchesOf(screen.panel)} inch`, screen.panel.touch ? 'touch' : null, isTried ? null : MARK].filter(Boolean).join(', ')
}
const hasTouch = ({ parts }: Device) => parts.some(({ kind }) => kind === 'touch')
export const hintOf = (device: Device) => [`${inchesOf(device)} inch`, hasTouch(device) ? 'touch' : null, device.isTried ? null : MARK].filter(Boolean).join(', ')

const whole = (side: number) => side - side % 8
/** What pages see on this hardware, before the server has it. */
export const shapeOf = (device: Device, isTurned: boolean): Shape => {
  const isLive = device.listens === 'always'
  const [width, height] = isTurned ? [device.height, device.width] : [device.width, device.height]
  return { width: whole(width), height: isLive && !isTurned ? height : whole(height), dpi: device.dpi, shades: device.shades, touch: hasTouch(device), isLive }
}

/** What there is to know of a part now. */
const saysOf = (part: Part, device: Device, { air }: Pick<Screen, 'air'>): string | null => {
  switch (part.kind) {
    case 'display': return `${inchesOf(device)} inch, ${device.width} by ${device.height}`
    case 'button': return part.usual.does === 'clean' ? 'Closes a message first' : null
    case 'microphone': return 'Only on after a tap at the screen'
    case 'temperature': return air && `${air.celsius} °C${air.isRoom ? '' : ' inside the device'}`
    case 'humidity': return air && `${air.humidity}%${air.isRoom ? '' : ' inside the device'}`
    default: return null
  }
}
/** Without the battery, which stands beside the name of a screen. */
export const partsOf = (device: Device, screen: Pick<Screen, 'air'>) => device.parts.filter(({ kind }) => kind !== 'battery').map((part) => ({ ...part, says: saysOf(part, device, screen) }))

const PLAIN = [['previous', 'Previous dashboard'], ['next', 'Next dashboard'], ['clean', 'Clean the display'], ['nothing', 'Nothing']] as const
const keyOf = (does: Does) => [does.does, 'from' in does && does.from, 'id' in does && does.id].filter(Boolean).join(' ')
/** What someone can choose for a button of this screen, what it does now, and what is wrong with that. What is chosen stays in the list, also when it is gone. */
export const choicesOf = (now: Does, { name: screen, dashboards: on }: Pick<Screen, 'name' | 'dashboards'>, dashboards: readonly Pick<Dashboard, 'id' | 'name'>[], scenes: Scenes | undefined) => {
  const nameOf = (id: string) => dashboards.find((one) => one.id === id)?.name ?? id
  const labelOf = (does: Does) => (does.does === 'dashboard' ? `Show ${nameOf(does.id)}` : does.does === 'scene' ? `Start ${does.name}` : PLAIN.find(([one]) => one === does.does)![1])
  const plain = PLAIN.map(([does]): Does => ({ does }))
  const there: Does[] = [
    ...plain.slice(0, 2), ...on.map((id) => ({ does: 'dashboard', id }) as const),
    ...Object.entries(scenes ?? {}).flatMap(([from, all]) => (all ?? []).map((one) => ({ does: 'scene', from, ...one }) as const)), ...plain.slice(2),
  ]
  const isThere = there.some((one) => keyOf(one) === keyOf(now))
  const isAway = now.does === 'scene' && (!scenes || scenes[now.from] === null)
  const problem = isThere || isAway ? null : now.does === 'dashboard' ? `${nameOf(now.id)} is not on ${screen}, so this does nothing` : now.does === 'scene' ? `${now.name} is gone, so this does nothing` : null
  return { value: keyOf(now), problem, options: (isThere ? there : [...there, now]).map((does) => ({ value: keyOf(does), label: labelOf(does), does })) }
}
/** What goes to the next dashboard by hand, in words. Null when nothing does. */
export const turnsOn = (parts: readonly Part[], { buttons, touch }: Pick<Screen, 'buttons' | 'touch'>) => {
  const names = parts.flatMap((part) => (part.kind === 'button' && ['previous', 'next'].includes(buttons[part.id]?.does) ? [part.name.toLowerCase().replace(/ button$/, '')] : []))
  const own = names.length ? `Its ${names.join(' and ')} button` : null
  const hand = touch && parts.some((part) => part.kind === 'touch' && part.fingers === 'many') ? 'two fingers' : null
  if (!own) return hand && 'Two fingers go to the next one.'
  return `${own}${hand ? `, or ${hand},` : ''} ${hand || names.length > 1 ? 'go' : 'goes'} to the next one.`
}
