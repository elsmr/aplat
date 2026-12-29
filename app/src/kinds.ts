import { useState } from 'react'
import { deviceOf, hardware, noScreen, shapeOf } from './hardware.ts'
import type { Screen } from './words.ts'

export type Kind = Pick<Screen, 'name' | 'model' | 'panel'>
const keyOf = ({ model, panel: { width, height } }: Kind) => `${model} ${width} ${height}`
const labelOf = (kind: Kind) => {
  const { name, width, height } = deviceOf(kind)
  const isTurned = (width > height) !== (kind.panel.width > kind.panel.height)
  return kind.model === 'other' ? kind.name : `${name}${isTurned ? (width > height ? ', tall' : ', wide') : ''}`
}
/** The kinds of screens that somebody has, and then all others, each once. */
const kindsFor = (screens: readonly Kind[]): readonly Kind[] => {
  const all = [...screens, ...hardware.map((device) => ({ name: device.name, model: device.model, panel: shapeOf(device, false) }))]
  return all.filter((one, i) => all.findIndex((other) => keyOf(other) === keyOf(one)) === i)
}
/** What a dashboard is drawn for: the kind of screen that somebody has, or an E1003 for who has none, until they choose another. */
export const useKind = (screens: readonly Screen[]) => {
  const kinds = kindsFor(screens)
  const [chosen, choose] = useState<string>()
  const screen = kinds.find((one) => keyOf(one) === chosen) ?? screens[0] ?? noScreen
  return { screen, kind: keyOf(screen), choose, options: kinds.map((one) => ({ value: keyOf(one), label: labelOf(one) })) }
}
