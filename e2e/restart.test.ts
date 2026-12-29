import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { startAplat } from './aplat.ts'
import { box, files, hasBox, middleOf } from './pages.ts'
import { addScreen, isWhite } from './screen.ts'

/** Each tap goes one box further, and where it is stays. */
const PAGE = `<div id="is"></div><script>
  const boxes = ${JSON.stringify([0, 1, 2, 3, 4, 5].map(box))}
  let at = 0
  const show = () => { document.querySelector('#is').innerHTML = boxes[at] }
  addEventListener('click', () => { at += 1; aplat.keep('at', at).then(show) })
  aplat.kept('at').then((kept) => { at = kept ?? 0; show(); home.listen(() => {}) })
</script>`

test('the power of the server goes, and the screen goes on where it was', async () => {
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  await aplat.ask('dashboards/count', { version: null, files: files('Count', PAGE) })
  await aplat.ask('screens/kitchen', { dashboard: 'count' })
  await screen.shows('the start', hasBox(0))
  await screen.tap(...middleOf(3))
  const before = await screen.shows('one further', hasBox(1))

  const changes = screen.changes()
  await aplat.startAgain()
  await aplat.until('the screen is back', () => screen.connections() === 2)
  await screen.shows('what it had', hasBox(1))
  assert.ok(screen.glass().equals(before))
  assert.equal(screen.changes(), changes, 'and nothing else in between')
  await screen.tap(...middleOf(3))
  await screen.shows('two further', hasBox(2))
})

test('after a restart a screen goes on with the dashboard that it had by its schedule', async () => {
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  for (const [i, id] of ['one', 'two'].entries()) await aplat.ask(`dashboards/${id}`, { version: null, files: files(id, box(i)) })
  await aplat.ask('screens/kitchen', { dashboards: ['one', 'two'], dashboard: 'one', turns: { every: 3, unit: 'hours' } })
  const shown = async () => (await aplat.ask('screens'))[0].dashboard
  await screen.shows('the first', (glass) => !isWhite(glass))
  screen.press('right')
  const isKept = () => { try { return aplat.read('screens.json.pockets').includes('"shown":"two"') } catch { return false } }
  for (const end = performance.now() + 10_000; !isKept() && performance.now() < end;) await wait(50)
  assert.equal(await shown(), 'two')
  await aplat.startAgain()
  assert.equal(await shown(), 'two')
})
