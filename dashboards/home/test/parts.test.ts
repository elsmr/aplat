import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { field, html, on, option, overTexts, paintAll, textOf } from '../parts.ts'
import { VIEWS, answersOf } from '../views.ts'
import type { App, Ask } from '../views.ts'
import type { Aplat, News } from '/kit/aplat.d.ts'

type Tell = Record<string | number, (news: News) => void>
const news = (answer: unknown, more: Partial<News> = {}): News => ({ answer, problem: null, at: null, isSample: false, ...more })
/** An app that notes what is asked, and can be told what to say. */
const followed = (nameOf: (action: string, input: any) => string | number) => {
  const [started, stopped, tell]: [(string | number)[], (string | number)[], Tell] = [[], [], {}]
  const follow: Aplat['follow'] = (_, action, input, fn) => { const name = nameOf(action, input); started.push(name); tell[name] = fn; return () => { stopped.push(name) } }
  return { follow, started, stopped, tell }
}

test('what comes from the home is escaped, also in what a button does', () => {
  assert.equal(textOf(html`<b>${'<i>'}</b>${false}${null}${[1, 2]}`), '<b>&lt;i&gt;</b>12')
  assert.match(textOf(option('"Soup"', '', true, on('plan', '"><script>', 'A & B'))), /data-arg="&quot;&gt;&lt;script&gt;" data-fails="A &amp; B".*aria-pressed="true".*&quot;Soup&quot;/)
  assert.match(textOf(option('Soup', '', false, html``)), /aria-pressed="false"/)
  assert.match(textOf(field('find', { hint: 'Name', value: 'a"b' })), /name="find".*value="a&quot;b"/)
})

test('what is asked is followed once, and its answer stays when nobody asks any more', () => {
  const { follow, started, stopped, tell } = followed((action) => action)
  let heard = 0
  const answers = answersOf({ follow }, () => { heard++ })
  const [week, recipe]: Ask[] = [['norish', 'week', { from: 1 }], ['norish', 'recipe', { id: 'a' }]]
  answers.ask([week, false, recipe])
  answers.ask([week, recipe])
  tell.week(news(5))
  answers.ask([recipe])
  assert.deepEqual([started, stopped, heard], [['week', 'recipe'], ['week'], 1])
  assert.equal(answers.answerTo(week).answer, 5)
  assert.equal(answers.answerTo(recipe).answer, null)
  assert.equal(answers.answerTo(undefined).answer, null)
})

test('no two views have a page with the same name', () => {
  const pages = Object.values(VIEWS).flatMap((make) => Object.keys((make as (app: App) => { pages: object })({} as App).pages))
  assert.equal(new Set(pages).size, pages.length)
})

test('a kept answer is not asked again until it is old, and what is asked now is never dropped', () => {
  const { follow, started, tell } = followed((_, { id }) => id)
  const answers = answersOf({ follow }, () => {})
  const picture = (id: number, every = 60): Ask => ['norish', 'get_picture', { id }, every, true]
  const all = Array.from({ length: 80 }, (_, id) => picture(id))
  answers.ask(all)
  all.forEach((_, id) => tell[id](news(`picture ${id}`, { at: new Date().toISOString() })))
  answers.ask(all)
  assert.equal(started.length, 80)
  assert.ok(all.every((ask, id) => answers.answerTo(ask).answer === `picture ${id}`))
  tell[0](news('old', { at: new Date(Date.now() - 61_000).toISOString() }))
  answers.ask(all)
  assert.equal(started.length, 81)
})

test('an example of an app that is not connected is no answer', () => {
  const { follow, tell } = followed((action) => action)
  const answers = answersOf({ follow }, () => {})
  const ask: Ask = ['ha', 'energy_history', {}]
  answers.ask([ask])
  tell.energy_history(news({ rows: [] }, { isSample: true }))
  assert.equal(answers.answerTo(ask).answer, null)
})

test('a photo that was there before is there at once when the page is drawn again', async () => {
  registerHooks({ resolve: (name, context, next) => (name === '/kit/picture.js' ? { url: 'data:text/javascript,export const paint = (canvas) => { canvas.isPainted = true }', shortCircuit: true } : next(name, context)) })
  const canvas = (): { dataset: object, isConnected: boolean, isPainted?: boolean } => ({ dataset: {}, isConnected: false })
  const [first, second] = [canvas(), canvas()]
  const pageWith = (one: object) => ({ querySelectorAll: () => [one] }) as unknown as ParentNode
  await paintAll(pageWith(first), 'canvas', ['soup'])
  void paintAll(pageWith(second), 'canvas', ['soup'])
  assert.deepEqual([first.isPainted, second.isPainted], [true, true])
})

test('timers next to each other say only what differs', () => {
  const named = (...names: readonly string[]) => names.map((name) => ({ name, minutes: 5 }))
  assert.deepEqual(overTexts(named('Soup, step 1', 'Soup, step 2')), ['Step 1 is up', 'Step 2 is up'])
  assert.deepEqual(overTexts(named('Soup, step 1', '')), ['Soup, step 1 is up', '5 min is up'])
  assert.deepEqual(overTexts(named('Soup, step 1', 'Soup, step 2', 'Soup, step 3')), ['Step 1', 'Step 2', 'Step 3'])
  assert.deepEqual(overTexts([]), [])
})
