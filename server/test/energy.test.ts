import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openActions } from '../src/actions/actions.ts'
import { metersIn, rowsOf, spanOf } from '../src/connections/home-assistant/energy.ts'
import { homeAssistant } from '../src/connections/home-assistant/source.ts'
import { TOKEN, pretendHome } from './pretend-home.ts'

const HOUR = 3_600_000
const NOW = new Date(2026, 11, 27, 13, 20)
const METERS = { from: ['in'], sun: ['sun'], to: ['out'] }
const partsOf = (start: Date, hours: number, ...changes: (number | null)[]) => changes.map((change, i) => ({ start: +start + i * hours * HOUR, end: +start + (i + 1) * hours * HOUR, change }))

test('the owner filled in the meters, in the old way or the new one', () => {
  const sun = { type: 'solar', stat_energy_from: 's' }
  assert.deepEqual(metersIn({ energy_sources: [{ type: 'grid', stat_energy_from: 'a', stat_energy_to: null }, { type: 'grid', stat_energy_from: null, stat_energy_to: 'b' }, sun, { type: 'gas', stat_energy_from: 'g' }] }),
    { from: ['a'], sun: ['s'], to: ['b'], hasBattery: false })
  assert.deepEqual(metersIn({ energy_sources: [{ type: 'grid', flow_from: [{ stat_energy_from: 'day' }, { stat_energy_from: 'night' }], flow_to: [{ stat_energy_to: 'b' }] }, sun, { type: 'battery' }] }),
    { from: ['day', 'night'], sun: ['s'], to: ['b'], hasBattery: true })
  assert.deepEqual(metersIn(null), { from: [], sun: [], to: [], hasBattery: false })
})

test('what is asked becomes whole hours, days or months, never in the future', () => {
  const span = (input: Record<string, unknown>) => { const { starts, until } = spanOf(input, NOW); return [starts.length, starts[0], until] }
  assert.deepEqual(span({ period: 'hour' }), [13, new Date(2026, 11, 27), new Date(2026, 11, 27, 13)])
  assert.deepEqual(span({}), [30, new Date(2026, 10, 28), new Date(2026, 11, 28)])
  assert.deepEqual(span({ period: 'month' }), [12, new Date(2026, 0, 1), new Date(2027, 0, 1)])
  assert.deepEqual(span({ period: 'month', start: '2026-05-10', end: '2026-06-01' }), [1, new Date(2026, 4, 1), new Date(2026, 5, 1)])
  assert.deepEqual(span({ period: 'hour', start: '2026-12-29', end: '2026-12-30' })[0], 0)
  assert.throws(() => spanOf({ period: 'week' }, NOW), /"period" must be hour, day, month/)
  assert.throws(() => spanOf({ period: 'hour', start: '2026-01-01' }, NOW), /at most 400 rows/)
  assert.throws(() => spanOf({ start: '2026-12-26', end: '2026-12-25' }, NOW), /"end" must be after/)
})

test('a meter that jumps is not known, also when the rest of the month hides it', () => {
  const asked = spanOf({ period: 'month', start: '2026-05-01', end: '2026-08-01' }, NOW)
  const may = new Date(2026, 4, 1, 12)
  const days = (from: Date, ...changes: (number | null)[]) => partsOf(from, 24, ...changes)
  const rows = rowsOf({
    in: [...days(may, 500, -839, 400), ...days(new Date(2026, 5, 1, 12), 839, 10), ...days(new Date(2026, 6, 1, 12), 10, -0.01, 5)],
    sun: [may, new Date(2026, 5, 1, 12), new Date(2026, 6, 1, 12)].flatMap((at) => days(at, 8)), out: [may, new Date(2026, 5, 1, 12), new Date(2026, 6, 1, 12)].flatMap((at) => days(at, 3)),
  }, METERS, asked)
  assert.deepEqual(rows.map(({ start, ...row }) => [start.slice(0, 7), row]), [
    ['2026-05', { from: null, sun: 8, to: 3, used: null }], ['2026-06', { from: null, sun: 8, to: 3, used: null }], ['2026-07', { from: 14.99, sun: 8, to: 3, used: 19.99 }],
  ])
})

test('what is not there is not known, and nothing goes to the grid that the sun did not make', () => {
  const asked = spanOf({ period: 'hour', start: new Date(2026, 11, 27, 8).toISOString() }, NOW)
  const at = asked.starts[0]
  const statistics = { in: partsOf(at, 1, 1, 1, 1, null), sun: partsOf(at, 1, 2, 0.5, 0.5), out: partsOf(at, 1, 0.5, 0.55, 2, 0) }
  assert.deepEqual(rowsOf(statistics, METERS, asked).map(({ used }) => used), [2.5, 0.95, null, null, null])
  assert.deepEqual(rowsOf(statistics, { ...METERS, sun: [], to: [] }, asked)[0], { start: rowsOf(statistics, METERS, asked)[0].start, from: 1, sun: 0, to: 0, used: 1 })
  assert.equal(rowsOf(statistics, METERS, asked, true)[0].used, null)
})

test('a page asks the pretend home for its energy', async (t) => {
  const house = await pretendHome()
  t.after(house.stop)
  const { offer, close } = homeAssistant.open(null, { url: house.url, token: TOKEN }, [], () => {}, () => {})
  t.after(close)
  const actions = openActions({ connected: () => [{ id: 'ha', name: 'ha', offer: offer!, problem: null }] })
  const ask = async (input: object) => Object(await actions.looking.call('ha', 'energy_history', input))
  const days = { period: 'day', start: '2026-05-01', end: '2026-05-04' }
  assert.deepEqual((await ask(days)).rows.map(({ start, ...row }: { start: string }) => [start.slice(0, 10), row]),
    ['2026-05-01', '2026-05-02', '2026-05-03'].map((day) => [day, { from: 9.6, sun: 2.5, to: 0.2, used: 11.9 }]))
  const { id, start_time, end_time, ...asked } = house.heard.at(-1)!
  assert.deepEqual(asked, { type: 'recorder/statistics_during_period', statistic_ids: ['sensor.grid_in', 'sensor.sun', 'sensor.grid_out'], period: 'hour', units: { energy: 'kWh' }, types: ['change'] })
  assert.deepEqual([start_time, end_time], [new Date(2026, 4, 1).toISOString(), new Date(2026, 4, 4).toISOString()])

  house.meters['sensor.grid_in'] = (hour) => (+hour === +new Date(2026, 4, 2, 9) ? -839 : 0.4)
  assert.deepEqual((await ask({ ...days, end: '2026-05-03' })).rows.map(({ used }: { used: number }) => used), [11.9, null])
  assert.deepEqual((await ask({ period: 'month', start: '2026-04-01', end: '2026-06-01' })).rows.map(({ from, used }: Record<string, number>) => [from, used]), [[288, 357], [null, null]])
  assert.deepEqual((await ask({ ...days, end: '2026-05-02', meters: { from: ['sensor.sun'] } })).rows[0].used, 2.5)

  await assert.rejects(ask({ meters: { from: [] } }), /no energy dashboard yet/)
  house.broken.add('energy/get_prefs')
  await assert.rejects(ask({ period: 'month' }), /not ready/)
})
