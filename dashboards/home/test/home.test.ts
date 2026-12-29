import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { test } from 'node:test'
import type { Event, Kind, Meal, Thing } from '/kit/aplat.d.ts'
import { climate, nextAir, warmer } from '../climate.ts'
import { amountFor } from '../food.ts'
import { glancesOf, momentOf } from '../home.ts'
import { textOf } from '../parts.ts'
import { changed, rowsOf, withAway } from '../quick.ts'
import { chargesIn, lengthOf, lineOf, nextMorning, sinceOf } from '../screen.ts'
import { homeOf } from '../things.ts'
import { openDemo } from '../../../kit/demo/demo.js'
import { readPackage } from '../../../server/src/dashboards/dashboard.ts'
import { DIGITS, monthOf, time } from '../time.ts'
import type { Things } from '../things.ts'

const at = (clock: string) => new Date(`2026-12-28T${clock}`)
const CAN: Partial<Record<Kind, readonly string[]>> = { light: ['dim'], scene: ['start'], list: ['tick'] }
/** Only with what a test is about. */
const thing = <K extends Kind>(kind: K, fields: Partial<Omit<Thing<K>, 'kind'>>) => ({ kind, label: null, can: CAN[kind] ?? [], isThere: true, oldSince: null, ...fields }) as unknown as Thing<K>
const light = (level: number) => thing('light', { level, isOn: level > 0 })
const scene = () => thing('scene', { startedAt: null })
const calendar = (...events: readonly (readonly [title: string, start: string, end?: string])[]) => thing('calendar', { events: events.map(([title, start, end = start]): Event => ({ title, start: start.length > 10 ? new Date(start).toISOString() : start, end: end.length > 10 ? new Date(end).toISOString() : end, place: '' })) })
const meals = (...all: readonly (readonly [day: string, title: string, recipe?: string])[]) => thing('meals', { meals: all.map(([day, title, recipe = null]): Meal => ({ day, moment: 'dinner', title, people: 4, recipe, picture: null })) })
const scenes = { 'mood.morning': scene(), 'mood.cooking': scene(), 'mood.dining': scene(), 'mood.tv': scene(), 'mood.bed': scene() }
type Given = Parameters<typeof momentOf>[0]
const given = (things: Things, clock: string, more: Partial<Given> = {}): Given => ({ home: homeOf(things, at(clock)), says: {}, timers: [], leaving: null, condition: {}, ...more })
const said = (things: Things, clock: string, more?: Partial<Given>) => { const { label, what, then, acts } = momentOf(given(things, clock, more), at(clock)); return { label, what: textOf(what), then, acts: acts.map(({ text }) => text) } }

test('the day goes from the first appointment to bed', () => {
  const things = { ...scenes, 'living.sofa': light(0), 'calendar.1': calendar(['Call', '2026-12-28T09:30'], ['Friends', '2026-12-29T19:30']) }
  assert.deepEqual(said(things, '07:20'), { label: 'Today at 09:30', what: 'Call', then: '', acts: ['I am leaving'] })
  assert.deepEqual(said(things, '20:30'), { label: '', what: 'Good evening', then: '', acts: [] })
  assert.deepEqual(said({ ...things, 'living.sofa': light(40) }, '23:05'), { label: '', what: '1 lamp on', then: 'Living', acts: ['To bed', 'All off'] })
  assert.equal(said(things, '23:05').what, 'Good night')
})

test('dinner is its name and one button', () => {
  const dinner = { title: 'Soup', recipe: 'soup', minutes: 25, people: 4, picture: null }
  const things = { ...scenes, meals: meals(['2026-12-28', 'Soup', 'soup']), 'kitchen.table': light(0) }
  const says = { food: { dinner, isCooking: false } }
  assert.deepEqual(said(things, '17:45', { says }), { label: '', what: 'Soup', then: '', acts: ['Start cooking'] })
  assert.deepEqual(said(things, '17:45', { says: { food: { dinner, isCooking: true } } }).acts, ['Go on cooking'])
  assert.deepEqual(said({ meals: meals() }, '17:45'), { label: '', what: 'Good afternoon', then: '', acts: ['Choose a recipe'] })
})

test('leaving goes before everything, and nothing connected still gives a page', () => {
  const things = { 'living.sofa': light(40) }
  assert.match(said(things, '17:45', { leaving: { end: Date.now() + 60_000, before: null } }).what, /^Leaving in /)
  assert.deepEqual(said(things, '17:45', { leaving: { end: 0, before: { 'living.sofa': 40 } } }).acts, ['I am back'])
  assert.deepEqual(said({}, '10:00'), { label: '', what: 'Good morning', then: '', acts: [] })
  assert.deepEqual(glancesOf(given({}, '10:00'), at('10:00')), [])
})

test('beside it stand three things that are not said already, what is wrong and timers first', () => {
  const things = { 'calendar.1': calendar(['Paper', '2026-12-28', '2026-12-29'], ['Call', '2026-12-28T09:30'], ['Friends', '2026-12-29T19:30']) }
  const titles = (more?: Partial<Given>) => glancesOf(given(things, '07:20', more), at('07:20')).map(({ title, about }) => [textOf(title), about])
  assert.deepEqual(titles(), [['Paper', 'Today']])
  const energy = { sign: 'zap', title: '620 W', about: 'In use' }
  const old = thing('calendar', { ...calendar(['Friends', '2026-12-29T19:30']), oldSince: '2026-12-28T06:00:00.000Z' })
  assert.deepEqual(glancesOf(given({ 'calendar.1': old }, '07:20'), at('07:20')).map(({ about }) => about), ['Friends'])
  assert.deepEqual(titles({ says: { energy }, condition: { awayName: 'Norish' }, timers: [{ end: at('07:30').getTime() }] }).map(([, about]) => about), ['Timer', 'No answer', 'In use'])
})

test('energy always has a place, also beside a message and a timer', () => {
  const says = { energy: { sign: 'zap', title: '620 W', about: 'In use' } }
  const things = { 'calendar.1': calendar(['Paper', '2026-12-28', '2026-12-29'], ['Call', '2026-12-28T16:30']), groceries: thing('list', { items: [{ id: '1', text: 'Milk', group: null, done: false }] }) }
  const titles = (places?: number, timers: Given['timers'] = [], mail: Given['mail'] = []) => glancesOf(given(things, '14:10', { says, timers, mail }), at('14:10'), places).map(({ sign }) => sign)
  assert.deepEqual([titles(), titles(1), titles(3, [{ end: at('14:20').getTime() }], [{ id: '1', title: 'Washing is done', text: '', at: at('14:00').toISOString(), hasMore: false }])], [['calendar-days', 'zap'], ['zap'], ['bell', 'timer', 'zap']])
})

test('tiles move, widen and never take more than four rows', () => {
  assert.deepEqual(changed.move(['a', 'b', 'c'], 0, 1), ['b', 'a', 'c'])
  assert.deepEqual(changed.move(['a', 'b'], 0, -1), ['a', 'b'])
  assert.deepEqual(changed.widen(['a', 'b*'], 1), ['a', 'b'])
  assert.equal(rowsOf(['a', 'b', 'c', 'd*']), 2)
  const full = Array.from({ length: 16 }, (_, i) => `${i}`)
  assert.equal(changed.add(full, 'more'), full)
  assert.equal(changed.widen(full, 0), full)
})

test('heating goes by half degrees between 10 and 25, and a tap on the ventilation goes through all that it has', () => {
  assert.deepEqual([warmer({ target: 20.5 }, 1), warmer({ target: 25 }, 1), warmer({ target: 10 }, -1), warmer({ target: null }, 1), warmer({ target: 20.3 }, 1)], [21, 25, 10, 20.5, 21])
  const modes = ['auto', 'low', 'medium', 'high', 'away']
  assert.deepEqual([...modes, null].map((mode) => nextAir({ mode, modes, speeds: [] }).value), ['low', 'medium', 'high', 'away', 'auto', 'auto'])
  assert.equal(nextAir({ mode: 'low', modes: ['away', 'low'], speeds: [] }).value, 'away')
  const speeds = [25, 50, 75, 100]
  assert.deepEqual([0, 25, 40, 50, 100].map((speed) => nextAir({ mode: null, modes: [], speed, speeds }).value), [25, 50, 75, 75, 25], 'one in between belongs to the next one up')
  assert.deepEqual(nextAir({ mode: 'auto', modes: ['auto'], speed: 40, speeds }), { what: 'speed', value: 25, text: '25\u00a0%' })
})

test('a month begins on Monday', () => {
  const days = monthOf(new Date(2026, 11, 28))
  assert.deepEqual([days.length, days[0], days[1]?.getDate(), days.at(-1)?.getDate()], [32, null, 1, 31])
})

test('an appointment stands once on Home', () => {
  const things = { ...scenes, 'calendar.1': calendar(['Bread', '2026-12-28T16:00'], ['Dinner for six', '2026-12-28T18:30'], ['Call', '2026-12-28T21:00']) }
  const now = at('14:10')
  assert.equal(momentOf(given(things, '14:10'), now).what, 'Bread')
  assert.deepEqual(glancesOf(given(things, '14:10'), now).map(({ about }) => about), ['Dinner for six'])
})

test('quiet lasts until seven in the morning', () => {
  assert.deepEqual(['22:00', '06:59'].map((clock) => new Date(nextMorning(at(clock))).toLocaleString('sv')), ['2026-12-29 07:00:00', '2026-12-28 07:00:00'])
})

test('what the battery did follows from its changes', () => {
  const battery = ([['06:00', 40, 'battery'], ['08:00', 30, 'battery'], ['09:00', 30, 'charging'], ['11:00', 100, 'full'], ['12:00', 100, 'usb'], ['13:00', 100, 'battery'], ['15:00', 90, 'battery']] satisfies [string, number, string][]).map(([clock, percent, power]) => ({ at: at(clock).toISOString(), percent, power }))
  assert.deepEqual([sinceOf(battery), sinceOf(battery.slice(0, 5)), sinceOf([])], [battery[5].at, battery[2].at, null])
  assert.deepEqual([chargesIn(battery, at('00:00').getTime()), chargesIn(battery, at('10:00').getTime())], [1, 0])
  assert.deepEqual(lineOf(battery, at('07:00').getTime(), at('16:00').getTime()).filter((_, i, { length }) => [0, 1, 2, length - 1].includes(i)), [[at('07:00').getTime(), 35, false], [at('08:00').getTime(), 30, false], [at('09:00').getTime(), 30, true], [at('16:00').getTime(), 90, false]])
  assert.deepEqual([0.2, 4, 60, 130, 5000].map((minutes) => lengthOf(minutes * 60_000)), ['1 min', '4 min', '1 h', '2 h 10 min', '3 days'])
})

type Fan = Partial<Omit<Thing<'fan'>, 'kind'>>
type Climate = Parameters<typeof climate>[0]
/** A view with a home of its own, that remembers what it was told to do. */
const running = (make: typeof climate, { mode, kept, acts = () => Promise.resolve(), fan = { mode, modes: ['auto', 'low', 'high'], can: ['mode'] }, newest = fan }: { mode?: Fan['mode'], kept?: Climate['my']['airUntil'], acts?: () => Promise<unknown>, fan?: Fan, newest?: Fan }) => {
  const did: unknown[] = []
  const app = {
    my: null, home: homeOf({ air: thing('fan', { isOn: true, ...fan }) }, new Date()),
    newest: () => thing('fan', newest), kept: () => kept, keep: (name: string, value: unknown) => did.push(['keep', name, value]), act: (...what: readonly unknown[]) => { did.push(what); return acts() }, set: (change: Partial<Climate['my']>) => { app.my = { ...app.my, ...change } },
  } as unknown as { -readonly [Name in keyof Climate]: Climate[Name] }
  const view = make(app)
  app.my = view.state!
  return { view, app, did }
}
const settled = () => new Promise((resolve) => { setImmediate(resolve) })

test('High for a while ends by itself, also after a restart, and only when it still is High', async () => {
  const over = { end: Date.now() - 1000, before: 'low', minutes: 30 }
  const late = running(climate, { mode: 'high', kept: over })
  late.view.everySecond?.()
  late.view.everySecond?.()
  await settled()
  assert.deepEqual(late.did, [['air', 'mode', 'low'], ['keep', 'air', null]])
  const changed = running(climate, { mode: 'low', kept: over })
  changed.view.everySecond?.()
  assert.deepEqual(changed.did, [['keep', 'air', null]])
  const justChanged = running(climate, { mode: 'high', newest: { mode: 'low' }, kept: over })
  justChanged.view.everySecond?.()
  assert.deepEqual(justChanged.did, [['keep', 'air', null]])
  const justAsked = running(climate, { mode: 'low', newest: { mode: 'high' }, kept: over })
  justAsked.view.everySecond?.()
  assert.deepEqual(justAsked.did, [['keep', 'air', null]])
  const old = running(climate, { mode: 'auto', newest: { mode: 'low' }, kept: null })
  await old.view.does?.airFor('30')
  assert.equal(old.app.my.airUntil?.before, 'low')
  const going = running(climate, { mode: 'high', kept: { ...over, end: Date.now() + 60_000 } })
  going.view.everySecond?.()
  assert.deepEqual(going.did, [])
  assert.match(textOf(going.view.pages.Air.draw('')), /1 min more/)
  const lower = running(climate, { mode: 'low', kept: { ...over, end: Date.now() + 60_000 } })
  assert.doesNotMatch(textOf(lower.view.pages.Air.draw('')), /min more/)
  const refused = running(climate, { mode: 'high', kept: over, acts: () => Promise.reject(new Error('away')) })
  refused.view.everySecond?.()
  await settled()
  assert.deepEqual([refused.did, refused.app.my.airUntil], [[['air', 'mode', 'low']], over])
})

test('ventilation with a speed is set in its steps, and goes back to what it was', async () => {
  const fan = { mode: null, modes: [], speed: 40, speeds: [25, 50, 75, 100], can: ['speed'] }
  const { view, app, did } = running(climate, { fan })
  assert.match(textOf(view.pages.Air.draw('')), /100\s%.*75\s%.*50\s%.*25\s%.*40\s%/s)
  await view.does?.airFor('30')
  assert.deepEqual([did.at(-1), app.my.airUntil?.before], [['air', 'speed', 100], 40])
  const late = running(climate, { fan: { ...fan, speed: 100 }, kept: { end: Date.now() - 1000, before: 40, minutes: 30 } })
  late.view.everySecond?.()
  await settled()
  assert.deepEqual(late.did, [['air', 'speed', 40], ['keep', 'air', null]])
})

test('cooking lasts around the time that people eat, and longer while someone cooks', () => {
  const things = { meals: meals(['2026-12-28', 'Soup', 'soup']), 'calendar.1': calendar(['Call', '2026-12-28T21:30']) }
  const partAt = (clock: string, more?: Parameters<typeof homeOf>[2]) => homeOf(things, at(clock), more).part
  assert.deepEqual(['16:59', '17:00', '20:29', '20:30'].map((clock) => partAt(clock)), ['Afternoon', 'Cooking', 'Cooking', 'Evening'])
  assert.deepEqual(['18:29', '18:30', '21:59', '22:00'].map((clock) => partAt(clock, { eatAt: '20:30' })), ['Afternoon', 'Cooking', 'Cooking', 'Evening'])
  assert.deepEqual(['15:00', '18:30'].map((clock) => partAt(clock, { eatAt: '17:00' })), ['Cooking', 'Evening'])
  assert.deepEqual(['16:00', '21:40', '23:00'].map((clock) => partAt(clock, { isCooking: true })), ['Afternoon', 'Cooking', 'Night'])
  assert.equal(partAt('17:00', { eatAt: 'late' }), 'Cooking')
  assert.deepEqual([homeOf(things, at('19:10')).focus.what, homeOf(things, at('20:45')).focus.what, homeOf(things, at('20:45'), { isCooking: true }).focus.what], ['Soup', 'Call', 'Soup'])
})

test('tiles of what is away keep their place', () => {
  const before = ['heat*', 'air*', 'light:living', 'timer', 'music', 'wifi']
  const shown = ['timer', 'wifi']
  assert.deepEqual(withAway(before, shown, shown), before)
  assert.deepEqual(withAway(before, shown, ['wifi', 'timer']), ['heat*', 'air*', 'light:living', 'wifi', 'timer', 'music'])
  assert.deepEqual(withAway(before, shown, ['timer*', 'wifi', 'clean']), ['heat*', 'air*', 'light:living', 'timer*', 'music', 'wifi', 'clean'])
  assert.deepEqual(withAway(before, shown, ['wifi']), ['heat*', 'air*', 'light:living', 'music', 'wifi'])
})

test('a timer that is over takes the large place and says which one it is', () => {
  const now = at('17:45')
  const timers = [{ end: 1, minutes: 8, name: 'Soup, step 2' }, { end: 2, minutes: 5, name: '' }, { end: now.getTime() + 60_000, minutes: 9, name: 'Soup, step 3' }]
  assert.deepEqual(said({}, '17:45', { timers }), { label: 'Time is up', what: 'Soup, step 2', then: 'and 5 min', acts: ['Stop'] })
  assert.deepEqual(glancesOf(given({}, '17:45', { timers }), now).map(({ about }) => about), ['Soup, step 3'])
})

test('for more people eggs go by halves and flour does not', () => {
  assert.deepEqual([amountFor(3, null, 1.25), amountFor(1, 'piece', 0.25), amountFor(1 / 3, null, 1), amountFor(100, 'gram', 1.25)], [4, 0.5, 1 / 3, 125])
})

test('a scene of the pretend home leaves the other rooms as they are', async () => {
  const { home } = openDemo({ dashboard: readPackage(readFileSync(new URL('../package.json', import.meta.url), 'utf8')), screen: {} } as Parameters<typeof openDemo>[0])
  let lamps: Readonly<Record<string, number>>
  home.listen(({ things }: { things: Things }) => { lamps = Object.fromEntries(Object.entries(things).flatMap(([name, one]) => (one.kind === 'light' ? [[`${one.area}.${name}`, one.level]] : []))) })
  await settled()
  const roomsOf = async (mood: string) => {
    const before = lamps
    await home.act(mood, 'start', true)
    return [...new Set(Object.keys(lamps).filter((name) => lamps[name] !== before[name]).map((name) => name.split('.')[0]))]
  }
  assert.deepEqual([await roomsOf('mood.cooking'), await roomsOf('mood.dining'), await roomsOf('mood.tv')], [['Kitchen'], ['Kitchen', 'Dining room'], ['Living room']])
})

test('every letter of the clock has a font of a few kB, and a letter that nobody has any more is the usual one', () => {
  const css = readFileSync(new URL('../clock.css', import.meta.url), 'utf8')
  for (const name of DIGITS) {
    assert.match(css, new RegExp(`font-family: clock-${name}; src: url\\(fonts/clock-${name}.woff2\\)`))
    assert.ok(statSync(new URL(`../fonts/clock-${name}.woff2`, import.meta.url)).size < 4096)
  }
  const digitsFor = (saved: string) => time({ kept: (_, isRight) => (isRight?.(saved) ? saved : null) } as Parameters<typeof time>[0]).state?.digits
  assert.deepEqual([digitsFor('slab'), digitsFor('gone')], ['slab', DIGITS[0]])
})
