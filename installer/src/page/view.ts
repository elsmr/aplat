/** What the page can show, and in which words. Pure. */
import { builtAt, versionOf } from '@elsmr/aplat-design/version'
import { Stuck, wordsOf } from '../install.ts'
import type { Found, Network, OnCable, Reached, Step, Wifi } from '../install.ts'

export type Stage =
  /** Nothing can be done here. */
  | { at: 'nothing' }
  /** Opened by a person and not by an Aplat. */
  | { at: 'alone' }
  | { at: 'connect', /** The person did not find it in the list of the browser. */ isMissing: boolean }
  | { at: 'working', done: number }
  /** It has Aplat already. */
  | { at: 'known', hasWifi: boolean, version: string | null }
  | { at: 'ready', found: Found }
  | { at: 'wifi', networks: readonly Network[], /** The screen itself can listen again. */ canLook: boolean, /** What did not work, to correct it. */ typed?: Wifi }
  | { at: 'works' }
  | { at: 'lost' }
export type View = { title: string, text?: string, isTrouble?: boolean, stage: Stage }

const STEPS: Record<Step, readonly [title: string, text: string]> = {
  find: ['Looking at the screen', 'Leave the cable in.'],
  copy: ['Copying its old settings', 'So that it keeps its Wi-Fi.'],
  write: ['Putting Aplat on it', 'Leave the cable in.'],
  start: ['Starting it', 'Leave the cable in.'],
  join: ['Joining your Wi-Fi', 'Leave the cable in.'],
  reach: ['Looking for Aplat', 'This can take a minute.'],
}
/** Which part of the whole each step is, so that the ink only rises. */
export type Plan = Partial<Record<Step, readonly [from: number, to: number]>>
export const LOOK: Plan = { find: [0, 0.1], copy: [0.1, 1] }
export const INSTALL: Plan = { write: [0, 0.8], start: [0.8, 0.85], join: [0.85, 1] }
/** Both in one go. */
export const UPDATE: Plan = { find: [0, 0.05], copy: [0.05, 0.25], write: [0.25, 0.85], start: [0.85, 0.9], join: [0.9, 1] }
export const LINK: Plan = { join: [0, 0.5], reach: [0.5, 1] }

export const working = (title: string, text: string, done: number): View => ({ title, text, stage: { at: 'working', done: Math.min(1, Math.max(0, done)) } })
export const stepOf = (plan: Plan, step: Step, done: number): View => {
  const [from, to] = plan[step] ?? [0, 0]
  return working(...STEPS[step], from + (to - from) * done)
}

export const OPENING: View = { title: 'Put Aplat on your screen', stage: { at: 'nothing' } }
export const ALONE: View = { title: 'Open your Aplat first', text: 'Press “Add a screen” there. It opens this page and tells it what the screen has to know.', stage: { at: 'alone' } }
export const connectTo = ({ name, cable }: OnCable): View => ({ title: `Connect your ${name}`, text: cable.plugIn, stage: { at: 'connect', isMissing: false } })
export const known = (hasWifi: boolean, version: string | null): View => ({ title: 'This screen has Aplat already', stage: { at: 'known', hasWifi, version } })
/** Like "1.4.0, 30 December". */
export const nameOf = (version: string) => [version.replace(builtAt(version), '').trim(), builtAt(version) && versionOf(version)].filter(Boolean).join(', ')
/** Null when nobody can tell. */
export const isNewer = (newest: string | null | undefined, version: string | null) => (newest && version && builtAt(newest) && builtAt(version) ? builtAt(newest) > builtAt(version) : null)
export const readyFor = (found: Found, { name }: OnCable): View =>
  ({ title: found.runs === 'unknown' ? `Is this a ${name}?` : 'Ready to install', stage: { at: 'ready', found } })

export const isWifiTrouble = (reached: Reached) => ['no-wifi', 'not-found', 'security', 'password', 'no-address'].includes(reached)

/** After an error: what is true, and the way on from there. `before` is what the person saw when it began. */
export const troubleOf = (error: unknown, device: OnCable, before: View, typed?: Wifi): View => {
  if (!(error instanceof Stuck)) return { title: 'Something went wrong here', text: 'Load this page again.', isTrouble: true, stage: { at: 'nothing' } }
  const [title, text] = wordsOf(error.why, device)
  const stageAfter = (): Stage => {
    switch (error.why) {
      case 'no-browser': case 'link': case 'other-model': return { at: 'nothing' }
      case 'not-kept': return before.stage.at === 'known' ? before.stage : { at: 'known', hasWifi: true, version: null }
      case 'wifi-name': case 'wifi-password': case 'unsure': return before.stage.at === 'wifi' ? { ...before.stage, typed } : before.stage
      default: return { at: 'connect', isMissing: error.why === 'not-chosen' }
    }
  }
  return { title, text, isTrouble: true, stage: stageAfter() }
}
