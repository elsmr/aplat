import type { ScreenModel } from 'aplat-design'
import type { Screen, Shape } from './words.ts'

/** How a screen gets its page: our own software over a cable, the address of this server in its settings, or an address that it opens. */
export type Path = 'cable' | 'trmnl' | 'browser' | 'other'
export type Hardware = ScreenModel & {
  /** The `model` in the settings of the server. */
  model: 'reterminal-e1003' | 'trmnl' | 'kindle-paperwhite-3' | 'other'
  path: Path
  shades: 2 | 4 | 16
  isPopular?: boolean
}

const dark = { housing: 'dark' } as const
const reader = { housing: 'dark', chin: true, shades: 16, path: 'browser', model: 'other' } as const
export const hardware: readonly Hardware[] = [
  { name: 'reTerminal E1003', pixels: [1872, 1404], inches: 10.3, shades: 2, model: 'reterminal-e1003', path: 'cable', isPopular: true },
  { name: 'TRMNL', pixels: [800, 480], inches: 7.5, shades: 2, model: 'trmnl', path: 'trmnl', isPopular: true, ...dark },
  { ...reader, name: 'Kindle Paperwhite 3', pixels: [1072, 1448], inches: 6, model: 'kindle-paperwhite-3', isPopular: true },
  { ...reader, name: 'Kobo Clara', pixels: [1072, 1448], inches: 6, isPopular: true },
  { ...reader, name: 'Kobo Libra', pixels: [1264, 1680], inches: 7 },
  { ...reader, name: 'Boox Note', pixels: [1404, 1872], inches: 10.3, chin: false },
  { name: 'reTerminal E1001', pixels: [800, 480], inches: 7.5, shades: 2, model: 'other', path: 'other' },
  { name: 'Inkplate 10', pixels: [1200, 825], inches: 9.7, shades: 4, model: 'other', path: 'other' },
  { name: 'Inkplate 6', pixels: [800, 600], inches: 6, shades: 4, model: 'other', path: 'other' },
  { name: 'M5Paper', pixels: [540, 960], inches: 4.7, shades: 16, model: 'other', path: 'other' },
]

/** Only what someone saw working. */
export const triedOf = (path: Path) => ({
  cable: null,
  trmnl: 'Nobody tried this with a real TRMNL yet, only with a pretend one.',
  browser: 'Nobody tried this with a real one yet. It should work, because it only has to show a picture in its browser.',
  other: 'We never tried this one. It works if its software can load a picture from an address again and again.',
})[path]

const GENERIC: Shape = { width: 1872, height: 1404, dpi: 227, shades: 2, touch: true, isLive: true }
/** For who has no screen yet: that of the reTerminal E1003. */
export const noScreen = { panel: GENERIC, model: 'reterminal-e1003', name: 'a 10 inch screen' }

const inchesOf = ({ width, height, dpi }: Shape) => Math.round(Math.hypot(width, height) / dpi * 10) / 10
const known = ({ model, panel }: Pick<Screen, 'model' | 'panel'>) =>
  hardware.find((one) => one.model === model && (model !== 'other' || [...one.pixels].sort().join() === [panel.width, panel.height].sort().join()))

/** How to draw this screen. */
export const drawingOf = (screen: Pick<Screen, 'model' | 'panel' | 'name'>): ScreenModel => {
  const { housing, chin } = known(screen) ?? {}
  const { width, height } = screen.panel
  return { name: screen.name, pixels: [width, height], inches: inchesOf(screen.panel), housing, chin: chin && height > width }
}
export const factsOf = (screen: Pick<Screen, 'model' | 'panel'>) => {
  const { panel, model } = screen
  return `${[model === 'other' ? null : known(screen)?.name, `${inchesOf(panel)} inch`, panel.touch ? 'touch' : null].filter(Boolean).join(', ')}`
}
export const pathOf = (screen: Pick<Screen, 'model' | 'panel'>): Path => known(screen)?.path ?? 'browser'

const whole = (side: number) => side - side % 8
/** What pages see on this hardware, before the server has it. */
export const shapeOf = ({ pixels: [across, down], inches, shades, model }: Pick<Hardware, 'pixels' | 'inches' | 'shades' | 'model'>, isTurned: boolean): Shape => {
  const isLive = model === 'reterminal-e1003'
  const [width, height] = isTurned ? [down, across] : [across, down]
  return { width: whole(width), height: isLive && !isTurned ? height : whole(height), dpi: Math.round(Math.hypot(across, down) / inches), shades, touch: isLive, isLive }
}
