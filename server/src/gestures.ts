import type { Pushes } from './protocol.ts'

/** What a hand did, as far as one can hear it. `hold` is a tap of two fingers too, and `turn` a list that shows its next rows. */
export const ANSWERS = ['up', 'down', 'left', 'right', 'home', 'hold', 'turn'] as const
export type Answer = typeof ANSWERS[number]
type Sounds = Readonly<Record<Answer, Pushes>>

/** The same limits as in `protocol/src/sound.rs`: no louder than the softest click, no tone, and soon over. */
const [LONGEST_PUSH, LEAST_REST, MOST_PUSHES, LONGEST] = [100, 2, 12, 80]
export const isGentle = (pushes: unknown): pushes is Pushes => Array.isArray(pushes) && pushes.length > 0 && pushes.length <= MOST_PUSHES
  && pushes.every((one) => Array.isArray(one) && one.length === 2 && Number.isInteger(one[0]) && one[0] >= 1 && one[0] <= LONGEST_PUSH && one[1] >= LEAST_REST && one[1] <= 32)
  && pushes.reduce((sum, [push, rest]) => sum + push / 1000 + rest, 0) <= LONGEST

/** Pushes of one strength, with these rests between them. After the last one nothing follows. */
const ticks = (push: number, ...rests: readonly number[]): Pushes => [...rests.map((rest) => [push, rest] as const), [push, LEAST_REST]]
/** Rests that get shorter sound like going up, and longer ones like going down. Nobody heard any of these yet. */
export const SETS: readonly Sounds[] = [
  /** Single ticks that one can count. */
  {
    up: ticks(70, 22, 14, 9), down: ticks(70, 9, 14, 22),
    left: ticks(70, 26, 14), right: ticks(70, 14, 26),
    home: [...ticks(70, 16, 10, 6).slice(0, -1), [70, 28], [100, LEAST_REST]],
    hold: ticks(80, 18), turn: ticks(40),
  },
  /** So close together that they run into each other, like a finger over cloth. */
  {
    up: ticks(45, 9, 8, 7, 6, 5, 4, 3.5, 3), down: ticks(45, 3, 3.5, 4, 5, 6, 7, 8, 9),
    left: ticks(45, 8, 6, 4.5, 3.5), right: ticks(45, 3.5, 4.5, 6, 8),
    home: [...ticks(45, 8, 6.5, 5, 4, 3.5, 3).slice(0, -1), [45, 30], [90, LEAST_REST]],
    hold: ticks(60, 6, 6), turn: ticks(30, 4),
  },
  /** The first one again as soft as it goes, with the direction in the strength too. */
  {
    up: [[30, 18], [40, 12], [55, LEAST_REST]], down: [[55, 12], [40, 18], [30, LEAST_REST]],
    left: [[35, 20], [50, LEAST_REST]], right: [[50, 20], [35, LEAST_REST]],
    home: [[30, 14], [40, 9], [50, 26], [70, LEAST_REST]],
    hold: ticks(45, 14), turn: ticks(25),
  },
]
