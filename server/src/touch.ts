import type { Button, Touch } from './protocol.ts'

/** How far two fingers move sideways to turn the page, in pixels: about 13 mm. */
const TURN = 120

type Point = { x: number, y: number }
/** `ignored` lasts until all fingers are up. */
export type Hand = { is: 'up' } | { is: 'ignored' } | ({ is: 'touching' | 'turning' } & Point)
export type Act =
  | ({ kind: 'mouse', phase: Touch['phase'] } & Point)
  | { kind: 'cancel' }
  | { kind: 'press', which: Button['which'] }

export const noHand: Hand = { is: 'up' }

/** What a touch means for the page, given what the hand did before. */
export const follow = (hand: Hand, { phase, fingers, x, y }: Omit<Touch, 'kind'>): { hand: Hand, acts: Act[] } => {
  const letGo: Act[] = hand.is === 'touching' ? [{ kind: 'cancel' }] : []
  if (phase === 'up') return { hand: noHand, acts: hand.is === 'touching' ? [{ kind: 'mouse', phase, x, y }] : [] }
  if (phase === 'down') {
    return fingers > 1
      ? { hand: { is: 'turning', x, y }, acts: letGo }
      : { hand: { is: 'touching', x, y }, acts: [...letGo, { kind: 'mouse', phase, x, y }] }
  }
  if (hand.is === 'touching') {
    return fingers > 1
      ? { hand: { is: 'turning', x, y }, acts: letGo }
      : { hand: { is: 'touching', x, y }, acts: [{ kind: 'mouse', phase, x, y }] }
  }
  if (hand.is !== 'turning') return { hand, acts: [] }
  if (fingers < 2) return { hand: { is: 'ignored' }, acts: [] }
  const [right, down] = [x - hand.x, y - hand.y]
  if (Math.abs(right) < TURN || Math.abs(right) < Math.abs(down)) return { hand, acts: [] }
  return { hand: { is: 'ignored' }, acts: [{ kind: 'press', which: right < 0 ? 'right' : 'left' }] }
}
