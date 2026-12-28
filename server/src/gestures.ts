import type { Ticks } from './protocol.ts'

/** What a hand did, as far as one can hear it. `hold` is a tap of two fingers too, and `turn` a list that shows its next rows. */
export const ANSWERS = ['up', 'down', 'left', 'right', 'home', 'hold', 'turn'] as const
export type Answer = typeof ANSWERS[number]
type Sounds = Readonly<Record<Answer, Ticks>>

/** The same limits as in `protocol/src/sound.rs`: no tick louder than the third click, no tone, and soon over. In microseconds and milliseconds. */
const [LONGEST_PUSH, MOST_PUSHES, PERIOD, LEAST_REST, MOST_TICKS, LONGEST] = [20, 4, 0.37, 2, 10, 80]
const isUpTo = (value: unknown, most: number) => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= most
export const isSoft = (ticks: unknown): ticks is Ticks => Array.isArray(ticks) && ticks.length > 0 && ticks.length <= MOST_TICKS
  && ticks.every((one) => Array.isArray(one) && one.length === 3 && isUpTo(one[0], LONGEST_PUSH) && isUpTo(one[1], MOST_PUSHES) && one[2] >= LEAST_REST && one[2] <= LONGEST)
  && ticks.reduce((sum, [, count, rest]) => sum + count * PERIOD + rest, 0) <= LONGEST

/** The third click, that he chose for a tap, and softer ones of the same kind. */
const [FULL, SOFT, FAINT] = [[20, 4], [20, 2], [12, 2]] as const
type Strength = readonly [push: number, count: number]
/** Ticks with these rests between them. */
const ticks = (each: Strength, ...rests: readonly number[]): Ticks => [...rests, LEAST_REST].map((rest) => [...each, rest] as const)
/** Two ticks are only heard as two when there is so much between them. Holding always has that, so that nobody takes it for the click of a tap. In milliseconds. */
export const APART = 50
/** Rests that get shorter sound like going up, and longer ones like going down. Nobody heard any of these yet. */
export const SETS: readonly Sounds[] = [
  /** Ticks that one can count. */
  {
    up: ticks(SOFT, 20, 13, 8), down: ticks(SOFT, 8, 13, 20),
    left: ticks(SOFT, 26, 13), right: ticks(SOFT, 13, 26),
    home: [...ticks(SOFT, 15, 10).slice(0, -1), [...SOFT, 26], [...FULL, LEAST_REST]],
    hold: ticks(FULL, 60), turn: ticks(FAINT),
  },
  /** So close together that they run into each other, like a finger over cloth. */
  {
    up: ticks(FAINT, 9, 8, 7, 6, 5, 4, 3, 2.5), down: ticks(FAINT, 2.5, 3, 4, 5, 6, 7, 8, 9),
    left: ticks(FAINT, 8, 6, 4.5, 3), right: ticks(FAINT, 3, 4.5, 6, 8),
    home: [...ticks(FAINT, 8, 6, 4.5, 3).slice(0, -1), [...FAINT, 28], [...FULL, LEAST_REST]],
    hold: [...ticks(FAINT, 5, 5).slice(0, -1), [...FAINT, 52], [...FULL, LEAST_REST]], turn: ticks(FAINT, 4),
  },
  /** Fewer, and the direction is in the strength: what rises gets stronger. */
  {
    up: [[...FAINT, 16], [...SOFT, 11], [...FULL, LEAST_REST]], down: [[...FULL, 11], [...SOFT, 16], [...FAINT, LEAST_REST]],
    left: [[...FAINT, 20], [...SOFT, LEAST_REST]], right: [[...SOFT, 20], [...FAINT, LEAST_REST]],
    home: [[...FAINT, 13], [...SOFT, 9], [...SOFT, 26], [...FULL, LEAST_REST]],
    hold: [[...FULL, 55], [...SOFT, LEAST_REST]], turn: [[FAINT[0], 1, LEAST_REST]],
  },
]
/** The one he chose by ear on the kitchen screen. */
export const USUAL = SETS[2]
