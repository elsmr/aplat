import type { Day, Turns } from './words.ts'

export type Plans = Extract<Turns, { plans: unknown }>
type Plan = Plans['plans'][number]
/** From this minute of the day on. The first one of a day is always at 0. */
export type Block = { at: number, dashboard: string }

export const DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']] as const satisfies readonly (readonly [Day, string])[]
export const WHOLE = 24 * 60
/** Nobody drags to the minute. */
export const STEP = 15
const pair = (value: number) => String(value).padStart(2, '0')
/** "07:30". The end of a day is "24:00". */
export const timeOf = (minutes: number) => `${pair(Math.floor(minutes / 60))}:${pair(minutes % 60)}`
export const minutesOf = (time: string) => { const [hour, minute] = time.split(':').map(Number); return hour * 60 + minute }

/** A day from midnight to midnight. What was on last goes on over midnight, so a day whose first time is later begins with that. */
export const blocksOf = ({ blocks }: Pick<Plan, 'blocks'>): Block[] => {
  const all = blocks.map(({ at, dashboard }) => ({ at: minutesOf(at), dashboard })).toSorted((a, b) => a.at - b.at)
  return all[0].at === 0 ? all : [{ at: 0, dashboard: all.at(-1)!.dashboard }, ...all]
}
const planOf = (on: readonly Day[], blocks: readonly Block[]): Plan => ({ on: [...on], blocks: blocks.map(({ at, dashboard }) => ({ at: timeOf(at), dashboard })) })
export const endOf = (blocks: readonly Block[], i: number) => blocks[i + 1]?.at ?? WHOLE

/** Lets this block begin at another time, as far as those beside it leave room. The first one always begins at midnight. */
export const beginAt = (blocks: readonly Block[], i: number, at: number): Block[] => {
  if (i < 1) return [...blocks]
  const [least, most] = [blocks[i - 1].at + STEP, endOf(blocks, i) - STEP]
  return blocks.with(i, { ...blocks[i], at: Math.min(most, Math.max(least, at)) })
}
export const show = (blocks: readonly Block[], i: number, dashboard: string): Block[] => blocks.with(i, { ...blocks[i], dashboard })
/** In the middle, on a quarter of an hour. The second half gets the next dashboard. The same blocks when it is too short. */
export const split = (blocks: readonly Block[], i: number, dashboard: string): Block[] => {
  const [from, to] = [blocks[i].at, endOf(blocks, i)]
  return to - from < 2 * STEP ? [...blocks] : blocks.toSpliced(i + 1, 0, { at: Math.round((from + to) / 2 / STEP) * STEP, dashboard })
}
/** The one before goes on in its place, and after the first one it is the next that begins earlier. */
export const cut = (blocks: readonly Block[], i: number): Block[] => blocks.toSpliced(i, 1).map((one, n) => (n === 0 ? { ...one, at: 0 } : one))

export const withBlocks = (all: Plans, i: number, blocks: readonly Block[]): Plans => ({ ...all, plans: all.plans.with(i, planOf(all.plans[i].on, blocks)) })
const inOrder = (on: readonly Day[]) => DAYS.map(([day]) => day).filter((day) => on.includes(day))
/** Puts a day in this plan or takes it out. It leaves the plan where it was. A plan keeps its last day, and one that loses it to another is gone. */
export const toggleDay = (all: Plans, i: number, day: Day): Plans => {
  const { on } = all.plans[i]
  if (on.includes(day)) return on.length === 1 ? all : { ...all, plans: all.plans.with(i, { ...all.plans[i], on: on.filter((one) => one !== day) }) }
  return { ...all, plans: all.plans.map((plan, n) => ({ ...plan, on: n === i ? inOrder([...plan.on, day]) : plan.on.filter((one) => one !== day) })).filter((plan) => plan.on.length) }
}
export const daysLeft = ({ plans }: Plans): Day[] => DAYS.map(([day]) => day).filter((day) => !plans.some(({ on }) => on.includes(day)))
/** A second day for those that are left, which begins like the first. */
export const addPlan = (all: Plans): Plans => ({ ...all, plans: [...all.plans, { ...all.plans[0], on: daysLeft(all) }] })

/** What a day looks like at first: the first dashboard at night, and all of them after each other from seven to eleven. */
export const firstPlans = (dashboards: readonly string[]): Plans => {
  const [from, to] = [7 * 60, 23 * 60]
  const long = Math.round((to - from) / dashboards.length / STEP) * STEP
  return { plans: [planOf(DAYS.map(([day]) => day), [{ at: 0, dashboard: dashboards[0] }, ...dashboards.map((dashboard, i) => ({ at: from + i * long, dashboard }))])], other: null }
}
