import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { KEY, pretendNorish, uuid } from '../server/test/pretend-norish.ts'
import { startAplat } from './aplat.ts'
import { box, files, hasBox, middleOf } from './pages.ts'
import { addScreen } from './screen.ts'

const [ON, OLD, SWITCH, TICKED, TICK, DONE] = [0, 1, 2, 3, 4, 5]
const MILK = uuid(1)
/** Two boxes to press, for the lamp and for the milk on the list, and one for each thing that is so. */
const PAGE = `<div id="is"></div>${box(SWITCH)}${box(TICK)}<script>
  const boxes = ${JSON.stringify([ON, OLD, SWITCH, TICKED].map(box))}
  let things = {}
  const milk = () => things.shopping?.items.find(({ id }) => id === '${MILK}')
  home.listen((view) => {
    things = view.things
    const { lamp } = things
    document.querySelector('#is').innerHTML = [lamp?.isOn && boxes[${ON}], lamp?.oldSince && boxes[${OLD}], milk()?.done && boxes[${TICKED}]].filter(Boolean).join('')
  })
  addEventListener('click', ({ clientX }) => {
    if (clientX < 900) home.act('lamp', 'switch', !things.lamp.isOn).then(() => document.body.insertAdjacentHTML('beforeend', '${box(DONE)}'))
    else home.act('shopping', 'tick', { item: milk().id, done: true })
  })
</script>`

test('a lamp and a shopping list follow the home, also when it goes away and comes back', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  const kitchen = await pretendNorish()
  t.after(kitchen.stop)
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  const wrong = await fetch(aplat.at('api/connections/house'), { method: 'POST', body: JSON.stringify({ kind: 'home-assistant', fields: { url: home.url, token: 'wrong' } }) })
  assert.deepEqual([wrong.status, await wrong.json()], [400, { problem: 'Home Assistant refuses the token.' }])
  await aplat.ask('connections/house', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  await aplat.ask('connections/norish', { kind: 'norish', fields: { url: kitchen.url, key: KEY } })
  await aplat.ask('dashboards/lamps', { version: null, files: files('Lamps', PAGE, { needs: { lamp: { kind: 'light', can: ['switch'] }, shopping: { kind: 'list', can: ['tick'] } } }) })
  await aplat.ask('screens/kitchen', { dashboard: 'lamps' })
  await screen.shows('a page that has nothing yet', hasBox(SWITCH, TICK))
  await aplat.ask('dashboards/lamps/need', { need: 'lamp', from: 'house', thing: 'light.lamp' })
  await aplat.ask('dashboards/lamps/need', { need: 'shopping', from: 'norish', thing: 'groceries' })
  await screen.shows('that the lamp is on', hasBox(ON, SWITCH, TICK))

  home.set('light.lamp', 'off')
  await screen.shows('that someone switched it off', hasBox(SWITCH, TICK))
  await screen.tap(...middleOf(TICK))
  await screen.shows('that it is ticked off', hasBox(SWITCH, TICKED, TICK))
  assert.ok(kitchen.data.groceries.find(({ id }) => id === MILK)!.isDone)

  await home.stop()
  await aplat.says(/Home Assistant is away/)
  await screen.shows('that what it knows of the lamp is old', hasBox(OLD, SWITCH, TICKED, TICK))
  const again = await pretendHome(home.port)
  t.after(again.stop)
  await screen.shows('the lamp as it is now', hasBox(ON, SWITCH, TICKED, TICK))
  await screen.tap(...middleOf(SWITCH))
  await screen.shows('that the home did it', hasBox(ON, SWITCH, TICKED, TICK, DONE))
  assert.deepEqual(again.heard.filter(({ type }) => type === 'call_service').map(({ service, target }) => [service, target]), [['turn_off', { entity_id: 'light.lamp' }]])
})
