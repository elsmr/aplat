import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { startAplat } from './aplat.ts'
import { box, files, hasBox, middleOf } from './pages.ts'
import { addScreen } from './screen.ts'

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

test('after a restart a screen goes on with the dashboard that it had by its schedule', { timeout: 60_000 }, async (t) => {
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  for (const [i, id] of ['one', 'two'].entries()) await aplat.ask(`dashboards/${id}`, { version: null, files: files(id, box(i)) })
  await aplat.ask('screens/kitchen', { dashboards: ['one', 'two'], dashboard: 'one', turns: { every: 3, unit: 'hours' } })
  /** Only the glass, because with several dashboards it has dots that the page does not have. */
  const sees = (what: string, isIt: (glass: Buffer) => boolean) => aplat.until(`the glass has ${what}`, () => isIt(screen.glass()))
  await sees('the first', hasBox(0))
  screen.press('right')
  await sees('the second', hasBox(1))
  const isKept = () => existsSync(`${aplat.folder}/screens.json.pockets`) && aplat.read('screens.json.pockets').includes('"shown":"two"')
  while (!isKept()) await wait(50, null, { signal: t.signal })
  await aplat.startAgain()
  await aplat.until('the screen is back', () => screen.connections() === 2)
  assert.equal((await aplat.ask('screens'))[0].dashboard, 'two')
  await sees('the second still', hasBox(1))
})
