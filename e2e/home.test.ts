import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TOKEN, pretendHome } from '../server/test/pretend-home.ts'
import { startAplat } from './aplat.ts'
import { box, files, hasBox, middleOf } from './pages.ts'
import { addScreen } from './screen.ts'

const [ON, OLD, SWITCH, TICKED, TICK, DONE] = [0, 1, 2, 3, 4, 5]
const LIST = { domain: 'todo', target: { entity_id: 'todo.shopping' } }
/** Two boxes to press, for the lamp and for the milk on the list, and one for each thing that is so. */
const PAGE = `<div id="is"></div>${box(SWITCH)}${box(TICK)}<script>
  const boxes = ${JSON.stringify([ON, OLD, SWITCH, TICKED].map(box))}
  let things = {}
  let milk = null
  const show = () => {
    const { lamp } = things
    document.querySelector('#is').innerHTML = [lamp?.isOn && boxes[${ON}], lamp?.oldSince && boxes[${OLD}], milk?.status === 'completed' && boxes[${TICKED}]].filter(Boolean).join('')
  }
  home.listen((view) => { things = view.things; show() })
  aplat.follow('ha', 'ask_service', ${JSON.stringify({ ...LIST, service: 'get_items' })}, ({ answer }) => { milk = answer?.['todo.shopping'].items.find(({ summary }) => summary === 'Milk'); show() })
  addEventListener('click', ({ clientX }) => {
    if (clientX < 900) home.act('lamp', 'switch', !things.lamp.isOn).then(() => document.body.insertAdjacentHTML('beforeend', '${box(DONE)}'))
    else aplat.call('ha', 'call_service', { ...${JSON.stringify({ ...LIST, service: 'update_item' })}, data: { item: milk.uid, status: 'completed' } })
  })
</script>`

/** What it was told to do, without what was only asked. */
const orders = ({ heard }: Awaited<ReturnType<typeof pretendHome>>) => heard.filter(({ type, service }) => type === 'call_service' && service !== 'get_items').map(({ service, target }) => [service, target])

test('a lamp and a shopping list follow the home, also when it goes away and comes back', async (t) => {
  const home = await pretendHome()
  t.after(home.stop)
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  const wrong = await aplat.get('api/connections/house', { method: 'POST', body: JSON.stringify({ kind: 'home-assistant', fields: { url: home.url, token: 'wrong' } }) })
  assert.deepEqual([wrong.status, await wrong.json()], [400, { problem: 'Home Assistant refuses the token.' }])
  await aplat.ask('connections/house', { kind: 'home-assistant', fields: { url: home.url, token: TOKEN } })
  await aplat.ask('dashboards/lamps', { version: null, files: files('Lamps', PAGE, { things: { lamp: { kind: 'light', can: ['switch'] } }, connections: { ha: { actions: ['ask_service', 'call_service'] } } }) })
  await aplat.ask('screens/kitchen', { dashboard: 'lamps' })
  await screen.shows('a page that has nothing yet', hasBox(SWITCH, TICK))
  await aplat.ask('dashboards/lamps/need', { need: 'lamp', from: 'house', thing: 'light.lamp' })
  await screen.shows('that the lamp is on', hasBox(ON, SWITCH, TICK))

  home.set('light.lamp', 'off')
  await screen.shows('that someone switched it off', hasBox(SWITCH, TICK))
  await screen.tap(...middleOf(TICK))
  await screen.shows('that it is ticked off', hasBox(SWITCH, TICKED, TICK))
  assert.deepEqual(orders(home), [['update_item', { entity_id: 'todo.shopping' }]])

  await home.stop()
  await aplat.says(/Home Assistant is offline/)
  await screen.shows('that what it knows of the lamp is old', hasBox(OLD, SWITCH, TICKED, TICK))
  const again = await pretendHome(home.port)
  t.after(again.stop)
  await screen.shows('the lamp as it is now', hasBox(ON, SWITCH, TICKED, TICK))
  await screen.tap(...middleOf(SWITCH))
  await screen.shows('that the home did it', hasBox(ON, SWITCH, TICKED, TICK, DONE))
  assert.deepEqual(orders(again), [['turn_off', { entity_id: 'light.lamp' }]])
})
