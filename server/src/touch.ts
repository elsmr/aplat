import { pixels } from './panels/panel.ts'
import type { Panel, Size } from './panels/panel.ts'

/** After this long a finger that stays shows as pressed. A second finger that comes sooner makes a gesture, and the page never hears of the first. */
export const HOLD = 300
/** Two fingers of one hand land at most this far apart in time. Until then even a fast first finger is no drag. */
const UNEVEN = 60
/** A second finger that lands this soon still makes a gesture of what looked like a drag. */
const LATE = 250
/** `protocol/src/tap.rs` has the same `DRAG`, `PALM_SIZE` and `QUIET`, so that a screen clicks for what is a tap here. All distances are in millimetres. On the reTerminal E1003 they are 27, 90, 45 and 135 pixels. */
const DRAG = 3
const SURE = 10.1
const FLICK = 5
/** A flick is at least so fast that it goes `FLICK` in this many milliseconds. */
const FAST = 90
const STRAIGHT = 1.5
const EDGE = 15.1
const PALM = 4
/** Contact size as the screen reports it. Measured on the kitchen screen: fingertips 7 to 37, a palm 99 to 255. */
const PALM_SIZE = 70
/** Fingers that land this soon after a gesture or a drag still belong to it. */
const QUIET = 150
/** Two fingers that land and lift within this time without going anywhere are a tap of two. A slow second finger is none. */
const TWO_TAP = 250
const TOGETHER = 100
/** Two fingers of one hand are not further apart, in millimetres. */
const HAND = 90
/** So many at once are a gesture, also on the keyboard. */
export const THREE = 3
/** Before that, a finger was on its way to what was there before. The screen needs most of this time to change. */
const COVERED = 500
/** In millimetres: more than a finger slips when it types, and less than a key is wide. */
const AWAY = 10

export type Finger = { id: number, x: number, y: number, size: number }
export type Edge = 'left' | 'right' | 'top' | 'bottom'
export type Gesture = { direction: 'left' | 'right' | 'up' | 'down', edge: Edge | null, fingers: number }
export type Point = { x: number, y: number }
/** What is known of a hand from the first finger that lands to the last one that lifts. */
type Seen = {
  panel: Panel, first: Finger, fingers: readonly Finger[], edges: readonly Edge[], since: number, most: number, largest: number
  /** All that landed, each where it did, when the last one did, and how far any of them went from there. */
  landed: readonly Finger[], landedAt: number, strayed: number
}
/** `over`: nothing it does counts any more. `isTold`: the page knows of several fingers and must hear when they are gone. */
export type Hand =
  | { is: 'up', panel: Panel, quietUntil: number }
  | Seen & { is: 'pending' | 'holding' | 'dragging' }
  | Seen & { is: 'gesturing', moved: Point, from: number }
  | Seen & { is: 'over', became: string, isTold: boolean }
type Down = Exclude<Hand, { is: 'up' }>
type Pressing = Seen & { is: 'pending' | 'holding' | 'dragging' }
type Gesturing = Extract<Hand, { is: 'gesturing' }>
export type Act =
  | { kind: 'mouse', phase: 'down' | 'move' | 'up' } & Point
  /** A finger that goes further than a tap. `isPressed`: the page has a mouse down for it already. */
  | { kind: 'drag', from: Point, to: Point, isPressed: boolean }
  | { kind: 'cancel' }
  /** A tap of two fingers, where the first one landed. It is the same as holding. */
  | { kind: 'hold' } & Point
  | { kind: 'fingers', phase: 'start' | 'end' }
  | { kind: 'gesture' } & Gesture
  | { kind: 'ended', became: string, most: number, largest: number, ms: number }
type Next = { hand: Hand, acts: readonly Act[] }

export const noHand = (panel: Panel): Hand => ({ is: 'up', panel, quietUntil: 0 })

const cancel: Act = { kind: 'cancel' }
const start: Act = { kind: 'fingers', phase: 'start' }
const end: Act = { kind: 'fingers', phase: 'end' }
const mouse = (phase: 'down' | 'move' | 'up', { x, y }: Point): Act => ({ kind: 'mouse', phase, x, y })
const pointOf = ({ x, y }: Point): Point => ({ x, y })
const find = (fingers: readonly Finger[], id: number) => fingers.find((one) => one.id === id)
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

const edgesAt = (panel: Panel) => ({ x, y }: Point): Edge[] => {
  const edge = pixels(panel, EDGE)
  return [
    ...(x < edge ? ['left' as const] : []),
    ...(x >= panel.width - edge ? ['right' as const] : []),
    ...(y < edge ? ['top' as const] : []),
    ...(y >= panel.height - edge ? ['bottom' as const] : []),
  ]
}

const see = (before: Seen, fingers: readonly Finger[], at: number): Seen => {
  const landed = fingers.filter(({ id }) => !find(before.fingers, id))
  const all = [...before.landed, ...landed]
  return {
    ...before,
    fingers,
    edges: [...new Set([...before.edges, ...landed.flatMap(edgesAt(before.panel))])],
    most: Math.max(before.most, fingers.length),
    largest: Math.max(before.largest, ...fingers.map(({ size }) => size)),
    landed: all,
    landedAt: landed.length ? at : before.landedAt,
    strayed: Math.max(before.strayed, ...fingers.map((one) => distance(one, all.findLast(({ id }) => id === one.id)!))),
  }
}

const isTapOfTwo = ({ panel, landed, landedAt, since, most, strayed }: Seen, at: number) =>
  most === 2 && landed.length === 2 && landedAt - since <= TOGETHER && at - since <= TWO_TAP
  && strayed < pixels(panel, DRAG) && distance(landed[0], landed[1]) <= pixels(panel, HAND)

/** How far the middle of the fingers went. One that just landed or lifted does not count, it would make the middle jump. */
const add = (moved: Point, before: readonly Finger[], after: readonly Finger[]): Point => {
  const pairs = after.flatMap((to) => {
    const from = find(before, to.id)
    return from ? [{ x: to.x - from.x, y: to.y - from.y }] : []
  })
  const mean = (of: (point: Point) => number) => pairs.reduce((sum, pair) => sum + of(pair), 0) / Math.max(pairs.length, 1)
  return { x: moved.x + mean(({ x }) => x), y: moved.y + mean(({ y }) => y) }
}

const directionOf = ({ x, y }: Point, least: number): Gesture['direction'] | null => {
  const [across, along] = [Math.abs(x), Math.abs(y)]
  if (Math.max(across, along) < least) return null
  if (across >= along * STRAIGHT) return x < 0 ? 'left' : 'right'
  if (along >= across * STRAIGHT) return y < 0 ? 'up' : 'down'
  return null
}

const BEHIND = { left: 'right', right: 'left', up: 'bottom', down: 'top' } as const

const finishGesture = (hand: Gesturing, direction: Gesture['direction']): Next => {
  const edge = hand.edges.find((one) => one === BEHIND[direction]) ?? null
  const became = `${hand.most} fingers ${direction}${edge ? ` from the ${edge} edge` : ''}`
  return { hand: { ...hand, is: 'over', became, isTold: true }, acts: [{ kind: 'gesture', direction, edge, fingers: hand.most }] }
}

/** Fewer than two fingers are left: this was a flick, or it was nothing. */
const flick = (hand: Gesturing, at: number): Next => {
  const least = pixels(hand.panel, FLICK)
  const isFast = Math.hypot(hand.moved.x, hand.moved.y) >= least / FAST * (at - hand.from)
  const direction = isFast ? directionOf(hand.moved, least) : null
  if (direction) return finishGesture(hand, direction)
  return { hand: { ...hand, is: 'over', became: `${hand.most} fingers, no direction`, isTold: true }, acts: [] }
}

const gesture = (hand: Gesturing, fingers: readonly Finger[], at: number): Next => {
  if (fingers.length < 2) return flick({ ...hand, ...see(hand, fingers, at) }, at)
  const next = { ...hand, ...see(hand, fingers, at), moved: add(hand.moved, hand.fingers, fingers) }
  const direction = directionOf(next.moved, pixels(hand.panel, SURE))
  return direction ? finishGesture(next, direction) : { hand: next, acts: [] }
}

/** For the log: where a drag went, to see whether it was meant as something else. */
const dragged = ({ first, fingers }: Seen) => {
  const last = find(fingers, first.id) ?? first
  return `drag from ${first.x} ${first.y} to ${last.x} ${last.y}`
}

const drag = (hand: Down, fingers: readonly Finger[], at: number): Next => {
  const [before, now] = [find(hand.fingers, hand.first.id), find(fingers, hand.first.id)]
  const seen = see(hand, fingers, at)
  if (!before || !now) return { hand: { ...seen, is: 'over', became: dragged(hand), isTold: false }, acts: [cancel] }
  return { hand: { ...seen, is: 'dragging' }, acts: distance(before, now) ? [mouse('move', now)] : [] }
}

/** What has to stop on the page when a hand no longer counts. */
const stop = (hand: Down): Act[] => {
  if (hand.is === 'holding' || hand.is === 'dragging') return [cancel]
  return hand.is === 'gesturing' || (hand.is === 'over' && hand.isTold) ? [end] : []
}

const beginDrag = (hand: Pressing): Next => {
  const [now] = hand.fingers
  return { hand: { ...hand, is: 'dragging' }, acts: [{ kind: 'drag', from: pointOf(hand.first), to: pointOf(now), isPressed: hand.is === 'holding' }] }
}

const hasMoved = ({ panel, first, fingers }: Seen) => distance(first, fingers[0]) >= pixels(panel, DRAG)

const change = (hand: Down, fingers: readonly Finger[], at: number): Next => {
  const seen = see(hand, fingers, at)
  if (hand.is === 'over') return { hand: { ...hand, ...seen }, acts: [] }
  const isLate = hand.most > 1 || at - hand.since >= LATE
  if (hand.is === 'dragging' && (fingers.length < 2 || isLate)) return drag(hand, fingers, at)
  if (fingers.length >= PALM || seen.largest >= PALM_SIZE) return { hand: { ...seen, is: 'over', became: 'palm', isTold: false }, acts: stop(hand) }
  if (hand.is === 'gesturing') return gesture(hand, fingers, at)
  if (fingers.length > 1) return { hand: { ...seen, is: 'gesturing', moved: { x: 0, y: 0 }, from: at }, acts: [...stop(hand), start] }
  if (!hasMoved(seen) || at - hand.since < UNEVEN) return { hand: { ...hand, ...seen }, acts: [] }
  return beginDrag({ ...hand, ...seen })
}

const IGNORED = 'ignored, too soon'

const land = ({ panel, quietUntil }: Extract<Hand, { is: 'up' }>, fingers: readonly Finger[], at: number): Next => {
  const [first] = fingers
  const seen = see({ panel, first, fingers: [], edges: [], since: at, most: 0, largest: 0, landed: [], landedAt: at, strayed: 0 }, fingers, at)
  if (at < quietUntil) return { hand: { ...seen, is: 'over', became: IGNORED, isTold: false }, acts: [] }
  return change({ ...seen, is: 'pending' }, fingers, at)
}

const ended = ({ most, largest, since }: Seen, became: string, at: number): Act => ({ kind: 'ended', became, most, largest, ms: Math.round(at - since) })

const lift = (hand: Down, at: number): Next => {
  const { panel, first } = hand
  if (hand.is === 'pending' && hasMoved(hand)) {
    const dragged = beginDrag(hand)
    const next = lift(dragged.hand as Down, at)
    return { hand: next.hand, acts: [...dragged.acts, ...next.acts] }
  }
  if (hand.is === 'pending') return { hand: noHand(panel), acts: [mouse('down', first), mouse('up', first), ended(hand, 'tap', at)] }
  if (hand.is === 'holding') return { hand: noHand(panel), acts: [mouse('up', first), ended(hand, 'hold', at)] }
  if (hand.is === 'gesturing') {
    const { hand: over, acts } = flick(hand, at)
    const next = lift(over as Down, at)
    return { hand: next.hand, acts: [...acts, ...next.acts] }
  }
  if (hand.is === 'over' && hand.isTold && isTapOfTwo(hand, at)) {
    const { x, y } = hand.landed[0]
    return { hand: { is: 'up', panel, quietUntil: at + QUIET }, acts: [...stop(hand), { kind: 'hold', x, y }, ended(hand, 'tap of 2 fingers', at)] }
  }
  const became = hand.is === 'over' ? hand.became : dragged(hand)
  return { hand: { is: 'up', panel, quietUntil: became === IGNORED ? 0 : at + QUIET }, acts: [...stop(hand), ended(hand, became, at)] }
}

/** What all fingers that are on the screen now mean for the page, given what the hand did before. `at` is in milliseconds. */
export const follow = (hand: Hand, fingers: readonly Finger[], at: number): Next => {
  if (hand.is === 'up') return fingers.length ? land(hand, fingers, at) : { hand, acts: [] }
  if (!fingers.length) return lift(hand, at)
  if (fingers.some(({ id }) => find(hand.fingers, id))) return change(hand, fingers, at)
  const lifted = lift(hand, at)
  const landed = follow(lifted.hand, fingers, at)
  return { hand: landed.hand, acts: [...lifted.acts, ...landed.acts] }
}

/** The fingers that are on the screen, each where it landed. `newest` is the last one that landed on a key. */
export type Typing = { landed: readonly (Finger & { isKey: boolean, isAway: boolean })[], newest: number | null, isGesture: boolean }
export const noTyping: Typing = { landed: [], newest: null, isGesture: false }

/**
 * On the keyboard every finger is a tap of its own, there where it landed: two that overlap are two letters and no gesture, and one that slips is no drag.
 * One that goes further than `AWAY` is off its key, and counts as lifted.
 * Three at once are a gesture there too, so that the way Home works everywhere.
 * Gives the `fingers` that `follow` should hear of. When it `isTyping`, nothing about them belongs in the log.
 */
export const typed = (panel: Panel, before: Typing, fingers: readonly Finger[], isOnKey: (finger: Finger) => boolean) => {
  const known = (id: number) => before.landed.find((one) => one.id === id)
  const landed = fingers.map((one) => {
    const first = known(one.id) ?? { ...one, isKey: isOnKey(one), isAway: false }
    return { ...first, size: one.size, isAway: first.isAway || distance(first, one) > pixels(panel, AWAY) }
  })
  const newest = landed.findLast(({ id, isKey }) => isKey && !known(id))?.id ?? before.newest
  const others = fingers.filter((_, i) => !landed[i].isKey)
  const isGesture = fingers.length > 0 && (before.isGesture || fingers.length >= THREE)
  const isTyping = !isGesture && !others.length && [...before.landed, ...landed].some(({ isKey }) => isKey)
  const pressed = landed.filter(({ id, isAway }) => id === newest && !isAway).map(({ isKey, isAway, ...finger }) => finger)
  return { typing: { landed, newest, isGesture }, isTyping, fingers: isGesture ? fingers : isTyping ? pressed : others }
}

/** To be called when a hand is still pending `HOLD` ms after it landed. */
export const hold = (hand: Hand): Next => {
  if (hand.is !== 'pending') return { hand, acts: [] }
  return hasMoved(hand) ? beginDrag(hand) : { hand: { ...hand, is: 'holding' }, acts: [mouse('down', hand.first)] }
}

/** The hand is gone without a word, and nothing on the page may be clicked by that. */
export const letGo = (hand: Hand, at: number): Next =>
  (hand.is === 'up' ? { hand, acts: [] } : { hand: noHand(hand.panel), acts: [...stop(hand), ended(hand, 'connection lost', at)] })

/** The hand did something that is over now, and what it does until it lifts means nothing. */
export const spend = (hand: Hand, became: string): Next =>
  (hand.is === 'up' ? { hand, acts: [] } : { hand: { ...hand, is: 'over', became, isTold: false }, acts: stop(hand) })

/** Another page takes the place of this one. Fingers that are on the screen do nothing on either, and new ones only after `COVERED`. */
export const cut = (hand: Hand, at: number): Next =>
  (hand.is === 'up' ? { hand: { ...hand, quietUntil: at + COVERED }, acts: [] } : spend(hand, hand.is === 'over' ? hand.became : 'cut off by another page'))

/** Reads a list like [{"fingers": [{"id": 0, "x": 10, "y": 20, "size": 20}], "ms": 0}]. `ms` is the pause before each one. */
export const readTouches = ({ width, height }: Size, json: string): { fingers: Finger[], ms: number }[] => {
  const isBelow = (value: unknown, most: number) => Number.isInteger(value) && (value as number) >= 0 && (value as number) < most
  const isFinger = (one: Partial<Finger> | null) => isBelow(one?.id, 256) && isBelow(one?.x, width) && isBelow(one?.y, height) && isBelow(one?.size, 256)
  const list = JSON.parse(json)
  const isGood = Array.isArray(list) && list.every((one) =>
    Array.isArray(one?.fingers) && one.fingers.length <= 5 && one.fingers.every(isFinger) && isBelow(one.ms, 60_000))
  if (!isGood) throw new Error('Every touch needs ms and fingers: at most 5, each with id, x, y and size.')
  return list.map(({ fingers, ms }) => ({ fingers: fingers.map(({ id, x, y, size }: Finger) => ({ id, x, y, size })), ms }))
}
