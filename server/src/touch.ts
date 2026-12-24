import { HEIGHT, WIDTH } from './areas.ts'
import type { Button, Touch } from './protocol.ts'

/** How far two fingers move sideways to turn the page, in pixels: about 13 mm. */
const TURN = 120

type Point = { x: number, y: number }
type Finger = Omit<Touch, 'kind'>
/** `held`: a first finger that the page does not know of yet. `turned`: two fingers that did their work, until all are up. */
export type Hand = { is: 'up' } | { is: 'turned' } | { is: 'touching' } | { is: 'turning', from: Point } | { is: 'held', from: Point, to: Point }
export type Act =
  | ({ kind: 'mouse', phase: Touch['phase'] } & Point)
  | { kind: 'cancel' }
  | { kind: 'fingers', phase: 'start' | 'end' }
  | { kind: 'press', which: Button['which'] }
type Next = { hand: Hand, acts: readonly Act[] }

export const noHand: Hand = { is: 'up' }

const mouse = (phase: Touch['phase'], { x, y }: Point): Act => ({ kind: 'mouse', phase, x, y })
const isMoved = (from: Point, to: Point) => from.x !== to.x || from.y !== to.y

/** No second finger came in time: tells the page about the first. */
export const release = (hand: Hand): Next => {
  if (hand.is !== 'held') return { hand, acts: [] }
  return { hand: { is: 'touching' }, acts: [mouse('down', hand.from), ...(isMoved(hand.from, hand.to) ? [mouse('move', hand.to)] : [])] }
}

/** The hand is gone without a word, and nothing on the page may be clicked by that. */
export const letGo = (hand: Hand): Next => {
  if (hand.is === 'touching') return { hand: noHand, acts: [{ kind: 'cancel' }] }
  if (hand.is === 'turning' || hand.is === 'turned') return { hand: noHand, acts: [{ kind: 'fingers', phase: 'end' }] }
  return { hand: noHand, acts: [] }
}

const begin = ({ fingers, x, y }: Finger): Next => (fingers > 1
  ? { hand: { is: 'turning', from: { x, y } }, acts: [{ kind: 'fingers', phase: 'start' }] }
  : { hand: { is: 'held', from: { x, y }, to: { x, y } }, acts: [] })

const lift = (hand: Hand, at: Point): Next => {
  if (hand.is !== 'held' && hand.is !== 'touching') return letGo(hand)
  return { hand: noHand, acts: [...release(hand).acts, mouse('up', at)] }
}

const turn = (from: Point, { fingers, x, y }: Finger): Next => {
  if (fingers < 2) return { hand: { is: 'turned' }, acts: [] }
  const [right, down] = [x - from.x, y - from.y]
  if (Math.abs(right) < TURN || Math.abs(right) < Math.abs(down)) return { hand: { is: 'turning', from }, acts: [] }
  return { hand: { is: 'turned' }, acts: [{ kind: 'press', which: right < 0 ? 'right' : 'left' }] }
}

/** What a touch means for the page, given what the hand did before. */
export const follow = (hand: Hand, finger: Finger): Next => {
  const { phase, fingers, x, y } = finger
  if (phase === 'up') return lift(hand, { x, y })
  if (phase === 'down' || (fingers > 1 && (hand.is === 'held' || hand.is === 'touching'))) {
    const next = begin(finger)
    return { ...next, acts: [...letGo(hand).acts, ...next.acts] }
  }
  if (hand.is === 'held') return { hand: { ...hand, to: { x, y } }, acts: [] }
  if (hand.is === 'touching') return { hand, acts: [mouse('move', { x, y })] }
  if (hand.is === 'turning') return turn(hand.from, finger)
  return { hand, acts: [] }
}

/** Reads a list like [{"phase": "down", "fingers": 1, "x": 10, "y": 20, "ms": 0}]. `ms` is the pause before each one. */
export const readFingers = (json: string): (Finger & { ms: number })[] => {
  const isUpTo = (value: unknown, most: number) => Number.isInteger(value) && (value as number) >= 0 && (value as number) < most
  const list = JSON.parse(json)
  const isGood = Array.isArray(list) && list.every((one) => ['down', 'move', 'up'].includes(one?.phase)
    && isUpTo(one.fingers, 11) && isUpTo(one.x, WIDTH) && isUpTo(one.y, HEIGHT) && isUpTo(one.ms, 60_000))
  if (!isGood) throw new Error('Every touch needs phase (down, move or up), fingers, x, y and ms.')
  return list.map(({ phase, fingers, x, y, ms }) => ({ phase, fingers, x, y, ms }))
}
