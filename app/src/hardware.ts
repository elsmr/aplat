import type { ScreenModel } from 'aplat-design'
import { devices } from '../../devices/devices.ts'
import type { Device, Part } from '../../devices/devices.ts'
import type { Screen, Shape } from './words.ts'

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

/** What the buttons do is fixed in the server. */
const BUTTONS: Record<string, string> = { left: 'To the dashboard before', right: 'To the next dashboard', green: 'Cleans the display, or closes a message' }
/** What there is to know of a part now. */
const saysOf = (part: Part, device: Device, { air, battery }: Pick<Screen, 'air' | 'battery'>): string | null => {
  switch (part.kind) {
    case 'display': return `${inchesOf(device)} inch, ${device.width} by ${device.height}`
    case 'touch': return part.fingers === 'many' ? 'Several fingers' : 'One finger'
    case 'button': return BUTTONS[part.id] ?? null
    case 'microphone': return 'Only on after a tap at the screen'
    case 'temperature': return air && `${air.celsius} °C${air.isRoom ? '' : ' inside the device'}`
    case 'humidity': return air && `${air.humidity}%${air.isRoom ? '' : ' inside the device'}`
    case 'battery': return battery?.power === 'none' ? 'Not there' : battery && battery.percent !== null ? `${battery.percent}%` : null
    case 'buzzer': return null
  }
}
export const partsOf = (device: Device, screen: Pick<Screen, 'air' | 'battery'>) => device.parts.map((part) => ({ ...part, says: saysOf(part, device, screen) }))
