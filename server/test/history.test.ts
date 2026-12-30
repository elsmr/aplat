import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openMeter } from '../src/battery.ts'
import { noHistory, openHistories } from '../src/history.ts'

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000]
const START = Date.parse('2026-12-01T00:00:00Z')
const at = (after: number) => new Date(START + after).toISOString()

/** The server from `from` on. `run` beats every minute until then, as it does while the computer is awake. */
const opened = (from = 0, disk: unknown = null) => {
  const files: string[] = []
  const histories = openHistories(disk, async (all) => { files.push(JSON.stringify(all)) }, START + from)
  const kitchen = histories.of('kitchen')
  const run = async (since: number, to: number) => { for (let now = since; now <= to; now += MINUTE) await histories.beat(START + now) }
  return { histories, kitchen, files, run, here: (after: number) => kitchen.here(START + after), gone: (after: number) => kitchen.gone(START + after), away: (now: number) => kitchen.read(START + now).away, disk: () => JSON.parse(files.at(-1)!) }
}

test('the battery is kept at each change, and once more after a restart only when it is another', async () => {
  const { kitchen, run, disk } = opened()
  kitchen.battery({ power: 'battery', percent: 80 }, START)
  kitchen.battery({ power: 'battery', percent: 75 }, START + HOUR)
  await run(0, HOUR)
  const again = opened(2 * HOUR, disk()).kitchen
  again.battery({ power: 'battery', percent: 75 }, START + 2 * HOUR)
  again.battery({ power: 'charging', percent: 75 }, START + 3 * HOUR)
  assert.deepEqual(again.read(START + 3 * HOUR), {
    since: at(0), away: [], wifi: [],
    battery: [{ at: at(0), percent: 80, power: 'battery' }, { at: at(HOUR), percent: 75, power: 'battery' }, { at: at(3 * HOUR), percent: 75, power: 'charging' }],
  })
})

test('a screen that charges is not fuller because the server started again', async () => {
  const { kitchen, here, run, disk } = opened()
  here(0)
  kitchen.battery({ power: 'charging', percent: 45 }, START)
  await run(0, HOUR)
  const meter = openMeter(opened(HOUR + MINUTE, disk()).kitchen.level())
  meter.hear({ power: 'charging', volts: 3.96 }, START + HOUR + MINUTE)
  assert.deepEqual(meter.state().battery, { power: 'charging', percent: 45 })
})

test('a screen is offline until it is back, and a moment does not count', async () => {
  const { here, gone, away } = opened()
  here(0)
  gone(MINUTE)
  here(MINUTE + 20_000)
  assert.deepEqual(away(2 * MINUTE), [])
  gone(2 * MINUTE)
  assert.deepEqual(away(3 * MINUTE), [{ from: at(2 * MINUTE), to: null, isServer: false }])
  here(4 * MINUTE)
  assert.deepEqual(away(5 * MINUTE), [{ from: at(2 * MINUTE), to: at(4 * MINUTE), isServer: false }])
})

test('a restart of the server is not the fault of the screen, unless that stays away', async () => {
  const { here, run, disk } = opened()
  here(0)
  await run(0, HOUR)
  const seen = 60 * MINUTE
  const back = opened(2 * HOUR, disk())
  back.here(2 * HOUR + 10_000)
  assert.deepEqual(back.away(2 * HOUR + MINUTE), [{ from: at(seen), to: at(2 * HOUR + 10_000), isServer: true }])
  const late = opened(2 * HOUR, disk())
  await late.run(2 * HOUR, 3 * HOUR)
  late.here(3 * HOUR)
  assert.deepEqual(late.away(3 * HOUR), [{ from: at(seen), to: at(2 * HOUR), isServer: true }, { from: at(2 * HOUR), to: at(3 * HOUR), isServer: false }])
  const quick = opened(seen + 5000, disk())
  quick.here(seen + 10_000)
  assert.deepEqual(quick.away(2 * HOUR), [], 'a quick restart is nothing')
})

test('a screen that was already away stays away while the server restarts', async () => {
  const { here, gone, run, disk } = opened()
  here(0)
  gone(MINUTE)
  await run(MINUTE, HOUR)
  const again = opened(HOUR + MINUTE, disk())
  again.here(2 * HOUR)
  assert.deepEqual(again.away(2 * HOUR), [{ from: at(MINUTE), to: at(2 * HOUR), isServer: false }])
})

test('while the computer sleeps the server is off, also when it wakes up now and then', async () => {
  const { here, gone, run, away } = opened()
  here(0)
  await run(0, HOUR)
  gone(HOUR + 10_000)
  await run(2 * HOUR, 2 * HOUR)
  await run(3 * HOUR, 3 * HOUR)
  here(3 * HOUR + 20_000)
  assert.deepEqual(away(4 * HOUR), [{ from: at(HOUR + 10_000), to: at(3 * HOUR + 20_000), isServer: true }])
})

test('Wi-Fi is kept once an hour, and not while the screen does not know it', () => {
  const { kitchen } = opened()
  for (let minute = 0; minute <= 120; minute++) kitchen.wifi(minute < 5 ? 0 : -75, START + minute * MINUTE)
  assert.deepEqual(kitchen.read(START + 2 * HOUR).wifi, [{ at: at(5 * MINUTE), bars: 2 }, { at: at(65 * MINUTE), bars: 2 }])
})

test('30 days are kept, and the level that they begin with', async () => {
  const { kitchen, here, gone, histories, disk } = opened()
  here(0)
  for (let day = 0; day < 40; day++) {
    kitchen.battery({ power: 'battery', percent: day }, START + day * DAY)
    kitchen.wifi(-50, START + day * DAY)
  }
  gone(39 * DAY)
  await histories.beat(START + 39.5 * DAY)
  const { since, battery, wifi, away } = kitchen.read(START + 39.5 * DAY)
  assert.deepEqual([since, battery[0].at, battery.length, wifi[0].at], [at(9.5 * DAY), at(9 * DAY), 31, at(10 * DAY)])
  assert.ok(away.every(({ to }) => to === null || to > since!))
  assert.equal(disk().kitchen.battery.length, 31)
})

test('it is written when something is new, and else every five minutes', async () => {
  const { here, run, files, gone } = opened()
  here(0)
  await run(0, 14 * MINUTE)
  assert.equal(files.length, 3)
  gone(14 * MINUTE)
  await run(15 * MINUTE, 15 * MINUTE)
  assert.equal(files.length, 4)
})

test('what could not be written goes with the next beat', async () => {
  let isFull = true
  const files: unknown[] = []
  const histories = openHistories(null, async (all) => { if (isFull) throw new Error('The disk is full.'); files.push(all) }, START)
  histories.of('kitchen').here(START)
  await assert.rejects(histories.beat(START), /disk is full/)
  isFull = false
  await histories.beat(START + MINUTE)
  assert.equal(files.length, 1)
})

test('a screen only has its own, and one that is gone takes it along', async () => {
  const { histories, kitchen, here, disk } = opened()
  here(0)
  histories.of('hall').battery({ power: 'full', percent: 100 }, START)
  await histories.forget('hall', START)
  assert.deepEqual([histories.of('hall').read(START), Object.keys(disk())], [noHistory(), ['kitchen']])
  assert.equal(kitchen.read(START).since, at(0))
})

test('a new screen with the id of one that is gone does not begin at its battery', async () => {
  const { kitchen, run, disk } = opened()
  kitchen.battery({ power: 'battery', percent: 45 }, START)
  await run(0, HOUR)
  const again = opened(HOUR, disk())
  assert.equal(again.kitchen.level()?.exact, 45)
  await again.histories.forget('kitchen', START + HOUR)
  assert.equal(again.kitchen.level(), null)
})

test('one that only fetches pictures is never away', async () => {
  const { kitchen, run, disk } = opened()
  kitchen.battery({ power: 'battery', percent: 50 }, START)
  await run(0, HOUR)
  assert.deepEqual(opened(DAY, disk()).away(DAY), [])
})
