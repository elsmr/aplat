import assert from 'node:assert/strict'
import { test } from 'node:test'
import { panels } from '@elsmr/aplat-dashboard/panel'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import { HOLD, follow, hold, letGo, noHand, noTyping, readTouches, typed } from '../src/touch.ts'
import type { Act, Finger, Hand } from '../src/touch.ts'

const PANEL = panels['reterminal-e1003']
const { width: WIDTH, height: HEIGHT } = PANEL

/** `[ms, ...fingers]`: ms after the step before, all fingers that are down now, each as [x, y, id, size]. */
type Step = 'gone' | [ms: number, ...fingers: [x: number, y: number, id?: number, size?: number][]]
type State = { hand: Hand, at: number, acts: readonly Act[] }

/** Does what the timer of the server does, when that many milliseconds go by. */
const pass = ({ hand, at, acts }: State, ms: number): State => {
  const next = hand.is === 'pending' && at + ms >= hand.since + HOLD ? hold(hand) : { hand, acts: [] }
  return { hand: next.hand, at: at + ms, acts: [...acts, ...next.acts] }
}
const step = (state: State, one: Step): State => {
  const { hand, at, acts } = pass(state, one === 'gone' ? 0 : one[0])
  const fingers = one === 'gone' ? [] : one.slice(1).map((finger, i): Finger => {
    const [x, y, id = i, size = 20] = finger as number[]
    return { id, x, y, size }
  })
  const next = one === 'gone' ? letGo(hand, at) : follow(hand, fingers, at)
  return { hand: next.hand, at, acts: [...acts, ...next.acts] }
}
const play = (...steps: Step[]) => playOn(PANEL, ...steps)
const playOn = (panel: Panel, ...steps: Step[]) => steps.reduce(step, { hand: noHand(panel), at: 1000, acts: [] }).acts
const name = (act: Act) => {
  if (act.kind === 'mouse') return `${act.phase} ${act.x} ${act.y}`
  if (act.kind === 'fingers') return `fingers ${act.phase}`
  if (act.kind === 'gesture') return `${act.direction} ${act.edge} ${act.fingers}`
  if (act.kind === 'hold') return `hold ${act.x} ${act.y}`
  return act.kind
}
/** A drag as a page gets it that has nothing to scroll there. */
const asMouse = (act: Act): Act[] => (act.kind !== 'drag' ? [act] : [...(act.isPressed ? [] : [{ kind: 'mouse', phase: 'down', ...act.from } as const]), { kind: 'mouse', phase: 'move', ...act.to }])
const page = (...steps: Step[]) => play(...steps).filter(({ kind }) => kind !== 'ended').flatMap(asMouse).map(name)
const became = (...steps: Step[]) => play(...steps).flatMap((act) => (act.kind === 'ended' ? [act.became] : []))

test('nothing reaches the page while it is not clear what it is', () => {
  assert.deepEqual(page([0, [500, 500]], [100, [526, 500]]), [])
})

test('a quick tap is down and up at once, where it landed', () => {
  assert.deepEqual(page([0, [500, 500]], [50, [520, 510]], [50]), ['down 500 500', 'up 500 500'])
})

test('a finger that stays is pressed, and lifting clicks', () => {
  assert.deepEqual(page([0, [500, 500]], [299, [501, 500]]), [])
  assert.deepEqual(page([0, [500, 500]], [300, [510, 500]]), ['down 500 500'])
  assert.deepEqual(page([0, [500, 500]], [300, [510, 500]], [900]), ['down 500 500', 'up 500 500'])
})

test('a finger that moves far enough drags and never clicks', () => {
  assert.deepEqual(page([0, [500, 500]], [60, [527, 500]], [16, [600, 500]], [16]), ['down 500 500', 'move 527 500', 'move 600 500', 'cancel'])
  assert.deepEqual(page([0, [500, 500]], [320, [510, 500]], [16, [600, 500]], [16]), ['down 500 500', 'move 600 500', 'cancel'])
})

test('a drag ignores other fingers until all are gone', () => {
  const dragging: Step[] = [[0, [500, 500]], [60, [600, 500]]]
  assert.deepEqual(page(...dragging, [200, [600, 500], [900, 900]], [10, [700, 500], [700, 900]], [10, [700, 500]], [10]), ['down 500 500', 'move 600 500', 'move 700 500', 'cancel'])
  assert.deepEqual(page(...dragging, [200, [600, 500], [900, 900]], [10, [900, 900, 1]], [500, [900, 900, 1], [500, 500, 0]], [10, [900, 900, 1]], [10]), ['down 500 500', 'move 600 500', 'cancel'])
})

test('a fast first finger waits for a second one that lands a little later', () => {
  assert.deepEqual(page([0, [60, 500]], [40, [110, 500]], [10, [120, 500], [130, 700]], [40, [220, 500], [230, 700]], [10]), ['fingers start', 'right left 2', 'fingers end'])
  assert.deepEqual(page([0, [500, 500]], [40, [600, 500]], [10]), ['down 500 500', 'move 600 500', 'cancel'])
  assert.deepEqual(page([0, [500, 500]], [40, [600, 500]], [400]), ['down 500 500', 'move 600 500', 'cancel'])
})

test('a second finger that lands late still makes a gesture, but not of a drag that goes on', () => {
  const dragging: Step[] = [[0, [500, 500]], [80, [540, 500]]]
  assert.deepEqual(page(...dragging, [100, [600, 500], [610, 700]], [40, [700, 500], [710, 700]], [10]), ['down 500 500', 'move 540 500', 'cancel', 'fingers start', 'right null 2', 'fingers end'])
  assert.deepEqual(page(...dragging, [200, [600, 500], [610, 700]], [40, [700, 500], [710, 700]], [10]), ['down 500 500', 'move 540 500', 'move 600 500', 'move 700 500', 'cancel'])
})

test('two or three fingers are a gesture as soon as the direction is sure', () => {
  const landed: Step[] = [[0, [800, 700]], [30, [800, 700], [980, 700]]]
  assert.deepEqual(page(...landed, [100, [711, 700], [891, 700]]), ['fingers start'])
  assert.deepEqual(page(...landed, [100, [710, 700], [890, 700]]), ['fingers start', 'left null 2'])
  assert.deepEqual(page(...landed, [100, [890, 700], [1070, 700]]), ['fingers start', 'right null 2'])
  assert.deepEqual(page(...landed, [100, [800, 610], [980, 610]]), ['fingers start', 'up null 2'])
  assert.deepEqual(page([0, [800, 700], [980, 700], [1100, 700]], [100, [800, 790], [980, 790], [1100, 790]]), ['fingers start', 'down null 3'])
})

test('a slanted gesture waits until one direction is one and a half times the other', () => {
  const landed: Step = [0, [800, 700], [980, 700]]
  assert.deepEqual(page(landed, [100, [900, 770], [1080, 770]]), ['fingers start'])
  assert.deepEqual(page(landed, [100, [900, 770], [1080, 770]], [50, [920, 770], [1100, 770]]), ['fingers start', 'right null 2'])
})

test('a third finger that lands does not move the middle', () => {
  assert.deepEqual(page([0, [300, 700], [400, 700]], [20, [300, 700], [400, 700], [1700, 700]], [20, [300, 700], [400, 700]]), ['fingers start'])
})

test('a pressed finger is cancelled by a second one', () => {
  assert.deepEqual(page([0, [500, 500]], [320, [500, 500], [680, 500]], [50, [500, 500]], [50]), ['down 500 500', 'cancel', 'fingers start', 'fingers end'])
})

test('a quick short flick is a gesture when it lifts, a slow one is not', () => {
  const landed: Step = [0, [800, 700], [980, 700]]
  assert.deepEqual(page(landed, [90, [845, 700], [1025, 700]], [0]), ['fingers start', 'right null 2', 'fingers end'])
  assert.deepEqual(page(landed, [80, [845, 700], [1025, 700]], [5, [845, 700]], [10]), ['fingers start', 'right null 2', 'fingers end'])
  assert.deepEqual(page(landed, [91, [845, 700], [1025, 700]], [0]), ['fingers start', 'fingers end'])
  assert.deepEqual(page(landed, [20, [844, 700], [1024, 700]], [0]), ['fingers start', 'fingers end'])
})

test('a gesture that goes away from an edge where a finger landed has that edge', () => {
  const swipe = (x: number, y: number, right: number, down: number) => page([0, [x, y], [x + 1, y]], [200, [x + right, y + down], [x + 1 + right, y + down]])[1]
  assert.equal(swipe(134, 700, 100, 0), 'right left 2')
  assert.equal(swipe(135, 700, 100, 0), 'right null 2')
  assert.equal(swipe(WIDTH - 135, 700, -100, 0), 'left right 2')
  assert.equal(swipe(WIDTH - 137, 700, -100, 0), 'left null 2')
  assert.equal(swipe(900, 134, 0, 100), 'down top 2')
  assert.equal(swipe(900, HEIGHT - 135, 0, -100), 'up bottom 2')
  assert.equal(swipe(134, 134, 100, 0), 'right left 2')
  assert.equal(swipe(900, 134, 100, 0), 'right null 2')
})

test('on a screen with twice as many pixels to a millimetre every distance is twice as long', () => {
  const fine: Panel = { ...PANEL, width: WIDTH * 2, height: HEIGHT * 2, dpi: PANEL.dpi * 2 }
  const on = (...steps: Step[]) => playOn(fine, ...steps).filter(({ kind }) => kind !== 'ended').flatMap(asMouse).map(name)
  assert.deepEqual(on([0, [1000, 1000]], [100, [1053, 1000]]), [])
  assert.deepEqual(on([0, [1000, 1000]], [100, [1054, 1000]]), ['down 1000 1000', 'move 1054 1000'])
  const swipe = (x: number, by: number, ms: number) => on([0, [x, 1000], [x + 1, 1000]], [ms, [x + by, 1000], [x + 1 + by, 1000]], [0])[1]
  assert.deepEqual([swipe(269, 181, 900), swipe(271, 181, 900), swipe(1000, 178, 900)], ['right left 2', 'right null 2', 'fingers end'])
  assert.deepEqual([swipe(1000, 90, 89), swipe(1000, 88, 80), swipe(1000, 90, 92)], ['right null 2', 'fingers end', 'fingers end'])
})

test('a tap of two fingers holds where the first one landed, at once and without a click', () => {
  const [first, both]: Step[] = [[0, [500, 500]], [40, [500, 500], [680, 480]]]
  assert.deepEqual(page(first, both, [60]), ['fingers start', 'fingers end', 'hold 500 500'])
  assert.deepEqual(page(first, both, [60, [510, 505], [690, 480]], [40, [690, 480, 1]], [20]), ['fingers start', 'fingers end', 'hold 500 500'], 'one lifts first')
  assert.deepEqual(page([0, [500, 500], [680, 480]], [16]), ['fingers start', 'fingers end', 'hold 500 500'], 'both in one report')
  assert.deepEqual(became(first, both, [60]), ['tap of 2 fingers'])
})

test('what is no tap of two fingers holds nothing', () => {
  const none = (...steps: Step[]) => assert.ok(!page(...steps).some((one) => one.startsWith('hold')), JSON.stringify(steps))
  const both: Step = [0, [500, 500], [680, 480]]
  none(both, [260])
  none([0, [500, 500]], [120, [500, 500], [680, 480]], [40])
  none(both, [60, [530, 500], [680, 480]], [40])
  none(both, [40, [680, 480, 1]], [60, [710, 480, 1]], [20])
  none([0, [100, 500], [1700, 480]], [60])
  none(both, [30, [500, 500], [680, 480], [860, 490]], [60])
  none(both, [30, [680, 480, 1]], [20, [680, 480, 1], [500, 500, 2]], [40])
  none([0, [500, 500, 0, 90], [680, 480]], [60])
  none([0, [500, 500]], [60])
  none([0, [500, 500]], [40, [600, 500]], [20, [600, 500], [780, 480]], [40])
  none(both, 'gone')
})

test('one gesture per hand', () => {
  assert.deepEqual(page([0, [800, 700], [980, 700]], [50, [700, 700], [880, 700]], [50, [300, 700], [480, 700]], [50, [480, 700, 1]], [500, [480, 700, 1], [900, 700]], [50, [700, 700, 1], [1100, 700]], [50]), ['fingers start', 'left null 2', 'fingers end'])
})

test('fingers that land right after a gesture or a drag are ignored until they lift', () => {
  const drag: Step[] = [[0, [500, 500]], [20, [600, 500]], [20]]
  const swipe: Step[] = [[0, [800, 700], [980, 700]], [50, [700, 700], [880, 700]], [20]]
  for (const before of [drag, swipe]) {
    const done = page(...before)
    assert.deepEqual(page(...before, [149, [500, 500]], [400, [700, 500]], [20]), done)
    assert.deepEqual(page(...before, [150, [500, 500]], [20]), [...done, 'down 500 500', 'up 500 500'])
    assert.deepEqual(page(...before, [100, [500, 500]], [20], [10, [500, 500]], [20]), [...done, 'down 500 500', 'up 500 500'])
  }
  assert.deepEqual(page([0, [500, 500]], [20], [20, [500, 500]], [20]).length, 4)
})

test('four fingers are a palm and nothing they do counts', () => {
  const palm: Step = [10, [500, 500], [600, 500], [700, 500], [800, 500]]
  assert.deepEqual(page(palm, [10, [500, 500]], [500, [500, 500]], [10]), [])
  assert.deepEqual(page([0, [500, 500]], [320, [500, 500]], palm, [10, [500, 500]], [10]), ['down 500 500', 'cancel'])
  assert.deepEqual(page([0, [500, 500], [600, 500]], palm, [10]), ['fingers start', 'fingers end'])
})

test('one large contact is a palm too, unless a finger was dragging already', () => {
  assert.deepEqual(page([0, [500, 500, 0, 30]], [40, [500, 500, 0, 120]], [50]), [])
  assert.deepEqual(page([0, [500, 500, 0, 30]], [400, [500, 500, 0, 120]], [50]), ['down 500 500', 'cancel'])
  assert.deepEqual(page([0, [500, 500]], [60, [600, 500]], [300, [600, 500], [900, 900, 1, 200]], [10, [650, 500], [900, 900, 1, 200]], [10]), ['down 500 500', 'move 600 500', 'move 650 500', 'cancel'])
})

test('a lost connection cancels', () => {
  assert.deepEqual(page('gone', [0, [500, 500]], 'gone'), [])
  assert.deepEqual(page([0, [500, 500]], [320, [500, 500]], 'gone'), ['down 500 500', 'cancel'])
  assert.deepEqual(page([0, [500, 500]], [60, [600, 500]], 'gone'), ['down 500 500', 'move 600 500', 'cancel'])
  assert.deepEqual(page([0, [500, 500], [600, 500]], 'gone'), ['fingers start', 'fingers end'])
})

test('another finger in place of the one before is a new hand', () => {
  assert.deepEqual(page([0, [500, 500, 0]], [50, [900, 900, 1]], [50]), ['down 500 500', 'up 500 500', 'down 900 900', 'up 900 900'])
})

test('every hand ends with what it became', () => {
  assert.deepEqual(play([0, [500, 500]], [40, [500, 500, 0, 33]], [50]).at(-1), { kind: 'ended', became: 'tap', most: 1, largest: 33, ms: 90 })
  assert.deepEqual(became([0, [500, 500]], [320], [10, [500, 500]], [10, [600, 500]], [10], [10, [500, 500]], [10]), ['hold', 'drag from 500 500 to 600 500', 'ignored, too soon'])
  assert.deepEqual(became([0, [500, 9], [600, 9]], [50, [500, 200], [600, 200]], [50]), ['2 fingers down from the top edge'])
  assert.deepEqual(became([0, [500, 500], [600, 500]], [400]), ['2 fingers, no direction'])
  assert.deepEqual(became([0, [1, 1], [2, 2], [3, 3], [4, 4]], [50]), ['palm'])
})

/** Numbers from 0 to 1 that are the same in every run. */
const dice = (seed: number) => () => {
  seed = Math.imul(seed ^ seed >>> 15, seed | 1) + 0x6d2b79f5 | 0
  return ((seed ^ seed >>> 14) >>> 0) / 2 ** 32
}

test('random hands: no click after two fingers, no mouse down without an end', () => {
  const next = dice(4)
  const any = (most: number) => Math.floor(next() * most)
  const nearby = (value: number, most: number) => Math.max(0, Math.min(most - 1, value + any(81) - 40))
  const seen = new Set<string>()
  for (let round = 0; round < 20_000; round++) {
    let state: State = { hand: noHand(PANEL), at: 1000, acts: [] }
    let fingers: Finger[] = []
    let most = 0
    let isDown = false
    const check = () => {
      for (const act of state.acts.flatMap(asMouse)) {
        seen.add(act.kind === 'ended' ? act.became.replace(/.*fingers.*/, 'fingers').replace(/drag.*/, 'drag') : act.kind)
        if (act.kind === 'gesture') assert.ok(most > 1)
        if (act.kind !== 'mouse' && act.kind !== 'cancel') continue
        const isStart = act.kind === 'mouse' && act.phase === 'down'
        assert.equal(isDown, !isStart)
        if (act.kind === 'mouse' && act.phase === 'up') assert.ok(most < 2, 'a click after two fingers')
        isDown = isStart || (act.kind === 'mouse' && act.phase === 'move')
      }
      state = { ...state, acts: [] }
    }
    for (let i = any(25); i >= 0; i--) {
      state = pass(state, any(3) ? any(30) : any(500))
      check()
      const [free] = [0, 1, 2, 3, 4].filter((id) => !fingers.some((one) => one.id === id))
      const what = i ? any(10) : 9
      if (what < 3 && free !== undefined) fingers = [...fingers, { id: free, x: any(WIDTH), y: any(HEIGHT), size: any(75) }]
      else if (what === 3) fingers = fingers.filter((_, at) => at !== any(5))
      else if (what === 9) fingers = []
      else fingers = fingers.map((one) => ({ ...one, x: nearby(one.x, WIDTH), y: nearby(one.y, HEIGHT) }))
      most = Math.max(most, fingers.length)
      const { hand, acts } = what === 8 && !any(10) ? letGo(state.hand, state.at) : follow(state.hand, fingers, state.at)
      state = { ...state, hand, acts }
      check()
      if (hand.is === 'up') [fingers, most] = [[], 0]
    }
    assert.equal(state.hand.is, 'up')
    assert.equal(isDown, false)
  }
  assert.deepEqual([...seen].toSorted(), ['cancel', 'connection lost', 'drag', 'fingers', 'gesture', 'hold', 'ignored, too soon', 'mouse', 'palm', 'tap'])
})

/** What the page hears while the keyboard begins at `top`, null when it is away. */
const onKeys = (...steps: { top: number | null, fingers: Finger[] }[]) => steps.reduce((state, { top, fingers }, i) => {
  const now = typed(PANEL, state.typing, fingers, ({ y }) => top !== null && y >= top)
  const { hand, acts } = follow(state.hand, now.fingers, 1000 + i * 30)
  return { hand, typing: now.typing, acts: [...state.acts, ...acts.filter(({ kind }) => kind !== 'ended').map(name)], isTyping: [...state.isTyping, now.isTyping] }
}, { hand: noHand(PANEL), typing: noTyping, acts: [] as string[], isTyping: [] as boolean[] })

test('on the keyboard every finger is a tap where it landed', () => {
  const [a, b, slipped] = [{ id: 0, x: 300, y: 1000, size: 20 }, { id: 1, x: 700, y: 1100, size: 20 }, { id: 1, x: 760, y: 1120, size: 20 }]
  const keys = (...fingers: Finger[]) => ({ top: 900, fingers })
  const taps = ['down 300 1000', 'up 300 1000', 'down 700 1100', 'up 700 1100']
  assert.deepEqual(onKeys(keys(a), keys(a, b), keys(b), keys()).acts, taps)
  assert.deepEqual(onKeys(keys(a), keys(a, b), keys(a, slipped), keys(a), keys(a), keys()).acts, taps, 'the first one lifts last')
  assert.ok(onKeys(keys(a), keys()).isTyping.every(Boolean))
  assert.deepEqual(onKeys(keys(a), keys(a, b), { top: null, fingers: [a, b] }, { top: null, fingers: [a] }, { top: null, fingers: [] }).acts, taps, 'the keyboard went away under them')
  assert.deepEqual(onKeys(keys({ ...a, size: 200 }), keys()).acts, [], 'a palm')
  assert.deepEqual(onKeys(keys(a), keys({ ...a, x: 400 }), keys({ ...a, x: 310 }), keys()).acts, taps.slice(0, 2), 'one that slides off its key has lifted, and does not come back')
  const above = { id: 0, x: 300, y: 400, size: 20 }
  assert.deepEqual(onKeys(keys(above), keys({ ...above, y: 1000 }), keys({ ...above, y: 1010 }), keys()), { ...onKeys({ top: null, fingers: [above] }, { top: null, fingers: [{ ...above, y: 1000 }] }, { top: null, fingers: [{ ...above, y: 1010 }] }, { top: null, fingers: [] }), typing: noTyping }, 'one that came from the page')
})

test('three fingers at once are a gesture on the keyboard too, and the rest of the hand types nothing', () => {
  const at = (id: number, y: number) => ({ id, x: 300 + id * 180, y, size: 20 })
  const on = (...fingers: Finger[]) => ({ top: 900, fingers })
  const [low, high] = [[0, 1, 2].map((id) => at(id, 1200)), [0, 1, 2].map((id) => at(id, 1080))]
  assert.deepEqual(onKeys(on(...low), on(...high), on(high[0]), on()).acts, ['fingers start', 'up null 3', 'fingers end'])
  assert.deepEqual(onKeys(on(low[0]), on(...low), on(...high), on()).acts, ['fingers start', 'up null 3', 'fingers end'])
  assert.ok(onKeys(on(low[0], low[1]), on()).isTyping.every(Boolean), 'two overlap')
})

test('touches from outside are checked', () => {
  const good = [{ fingers: [{ id: 0, x: 1, y: 2, size: 20 }], ms: 0 }, { fingers: [], ms: 5 }]
  assert.deepEqual(readTouches(PANEL, JSON.stringify(good)), good)
  const [{ fingers: [one] }] = good
  const bad = [{}, [null], [{ fingers: [] }], [{ fingers: [null], ms: 0 }], [{ fingers: Array(6).fill(one), ms: 0 }], [{ fingers: [{ ...one, x: WIDTH }], ms: 0 }], [{ fingers: [{ ...one, size: 256 }], ms: 0 }]]
  for (const list of bad) assert.throws(() => readTouches(PANEL, JSON.stringify(list)))
})
