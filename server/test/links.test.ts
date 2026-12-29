import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Asking, News } from '../src/actions/actions.ts'
import { idIn, linked } from '../src/actions/links.ts'

const all = [{ name: 'house', id: 'ha' }, { name: 'cabin', id: 'cabin' }]

test('what a page asks "ha" goes to the home that was chosen for it, and with none nobody hears of it', async () => {
  const heard: string[] = []
  const actions: Asking = {
    list: async () => [],
    call: async (id, name) => { heard.push(`${id} ${name}`) },
    follow: (id, name) => { heard.push(`${id} ${name}`); return () => {} },
  }
  for (const links of [undefined, { ha: 'house' }, { ha: 'cabin' }]) {
    const one = linked(actions, (app) => idIn(links, app, all))
    await one.call('ha', 'states', {})
    one.follow('ha', 'states', {}, {}, () => {})
  }
  assert.deepEqual(heard.splice(0), ['ha states', 'ha states', 'ha states', 'ha states', 'cabin states', 'cabin states'])
  for (const links of [{ ha: null }, { ha: 'gone' }]) {
    const one = linked(actions, (app) => idIn(links, app, all))
    await assert.rejects(one.call('ha', 'states', {}), /"Home Assistant" is switched off for this dashboard/)
    const news = await new Promise<News>((done) => { one.follow('ha', 'states', {}, {}, done) })
    assert.deepEqual([news.answer, news.isAsked, /switched off/.test(news.problem!)], [null, false, true])
  }
  assert.deepEqual(heard, [])
})
