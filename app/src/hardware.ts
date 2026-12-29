import type { ScreenModel, Tones } from 'aplat-design'
import { devices, ownParts } from '../../devices/devices.ts'
import type { Device, Does, Emulated } from '../../devices/devices.ts'
import { onMonitor } from '../../emulator/glass.js'
import type { Dashboard, Scenes, Screen, Shape } from './words.ts'

/** `model` is that in the settings of the server. */
export type Hardware = Device & { model: string }
export const hardware: readonly Hardware[] = Object.entries<Device>(devices).map(([model, device]) => ({ ...device, model }))
/** Any screen with a browser, with a size of its own. */
export const anyScreen = (size: Pick<Device, 'width' | 'height' | 'dpi' | 'shades'>): Hardware => ({ ...devices['kobo-clara'], ...size, name: 'Your screen', housing: 'light', hasChin: false, parts: ownParts, model: 'other' })
export const deviceOf = ({ model, panel }: Pick<Screen, 'model' | 'panel'>): Hardware => hardware.find((one) => one.model === model) ?? anyScreen({ ...panel, shades: panel.shades as Device['shades'] })

const E1003 = devices['reterminal-e1003']
/** For who has no screen yet. A dashboard is drawn for the kind of screen that somebody has, or else for this one. */
export const noScreen = { panel: { width: E1003.width, height: E1003.height, dpi: E1003.dpi, shades: E1003.shades, touch: true, isLive: true }, model: 'reterminal-e1003', name: 'a 10 inch screen' }

/** A room in which paper is nearly as bright as the page around it. With 1 a white sheet would be as bright as a monitor can be, and e-ink dark next to it. */
export const LIGHT = 1.73
/** Of a screen whose glass nobody described it is that of an e-reader. */
export const glassOf = ({ model }: Pick<Screen, 'model'>): Emulated['glass'] => Object.entries<Device | Emulated>(devices).flatMap(([name, device]) => (name === model && 'glass' in device ? [device.glass] : []))[0] ?? devices['kindle-paperwhite-3'].glass
/** This kind of screen for the emulator, only its glass. One that hangs on its side has its columns the other way, and there the smallest step will do. */
export const emulatedOf = ({ model, panel }: Pick<Screen, 'model' | 'panel'>): Emulated => {
  const { width, height, dpi } = panel
  const device = deviceOf({ model, panel })
  const isAsBuilt = device.width === width && device.height === height
  return {
    ...device, width, height, dpi, ...(!isAsBuilt && { columns: { step: 8, from: 'left' }, rows: { step: 8 } }), glass: glassOf({ model }),
    frame: { width: width / dpi * 25.4, height: height / dpi * 25.4, left: 0, top: 0, radius: 0, colour: [0, 0, 0] },
  }
}
export const tonesOf = (screen: Pick<Screen, 'model'>): Tones => {
  const [paper, ink] = [glassOf(screen).paper, glassOf(screen).ink].map((colour) => onMonitor(colour, LIGHT) as unknown as Tones['paper'])
  return { paper, ink }
}

export const inchesOf = ({ width, height, dpi }: Pick<Shape, 'width' | 'height' | 'dpi'>) => Math.round(Math.hypot(width, height) / dpi * 10) / 10
/** How to draw this one. */
export const drawn = ({ model, housing, hasChin }: Hardware, name: string, { width, height, dpi }: Pick<Shape, 'width' | 'height' | 'dpi'>): ScreenModel =>
  ({ name, pixels: [width, height], inches: inchesOf({ width, height, dpi }), housing, chin: hasChin && height > width, tones: tonesOf({ model }) })
export const drawingOf = (screen: Pick<Screen, 'model' | 'panel' | 'name'>) => drawn(deviceOf(screen), screen.name, screen.panel)

export const factsOf = (screen: Pick<Screen, 'model' | 'panel'>) => {
  const { model, name } = deviceOf(screen)
  return [model === 'other' ? null : name, `${inchesOf(screen.panel)} inch`, screen.panel.touch ? 'touch' : null].filter(Boolean).join(', ')
}
/** Until someone says something else. */
const hasTouch = ({ parts }: Device) => parts.some(({ kind, settings = [] }) => kind === 'touch' && settings.some((one) => one.name === 'touch' && one.usual))
export const hintOf = (device: Device) => `${[`${inchesOf(device)} inch`, hasTouch(device) ? 'touch' : null].filter(Boolean).join(', ')}${device.joins === 'cable' ? '. Needs a USB cable once' : ''}`

const whole = (side: number) => side - side % 8
/** What pages see on this hardware, before the server has it. */
export const shapeOf = (device: Device, isTurned: boolean): Shape => {
  const isLive = device.listens === 'always'
  const [width, height] = isTurned ? [device.height, device.width] : [device.width, device.height]
  return { width: whole(width), height: isLive && !isTurned ? height : whole(height), dpi: device.dpi, shades: device.shades, touch: hasTouch(device), isLive }
}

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
