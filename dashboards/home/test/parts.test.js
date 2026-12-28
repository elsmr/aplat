import assert from 'node:assert/strict'
import { test } from 'node:test'
import { field, html, on, option, textOf } from '../parts.js'
import { VIEWS, answersOf } from '../views.js'

test('what comes from the home is escaped, also in what a button does', () => {
  assert.equal(textOf(html`<b>${'<i>'}</b>${false}${null}${[1, 2]}`), '<b>&lt;i&gt;</b>12')
  assert.match(textOf(option('"Soup"', '', true, on('plan', '"><script>', 'A & B'))), /data-arg="&quot;&gt;&lt;script&gt;" data-fails="A &amp; B".*aria-pressed="true".*&quot;Soup&quot;/)
  assert.match(textOf(option('Soup', '', false, '')), /aria-pressed="false"/)
  assert.match(textOf(field('find', { hint: 'Name', value: 'a"b' })), /name="find".*value="a&quot;b"/)
})

test('what is asked is followed once, and its answer stays when nobody asks any more', () => {
  const [started, stopped, tell] = [[], [], {}]
  let heard = 0
  const answers = answersOf({ follow: (connection, action, input, fn) => { started.push(action); tell[action] = fn; return () => stopped.push(action) } }, () => { heard++ })
  const [week, recipe] = [['norish', 'week', { from: 1 }], ['norish', 'recipe', { id: 'a' }]]
  answers.ask([week, false, recipe])
  answers.ask([week, recipe])
  tell.week({ answer: 5, problem: null, at: null })
  answers.ask([recipe])
  assert.deepEqual([started, stopped, heard], [['week', 'recipe'], ['week'], 1])
  assert.equal(answers.answerTo(week).answer, 5)
  assert.equal(answers.answerTo(recipe).answer, null)
  assert.equal(answers.answerTo(undefined).answer, null)
})

test('no two views have a page with the same name', () => {
  const pages = Object.values(VIEWS).flatMap((make) => Object.keys(make({}).pages))
  assert.equal(new Set(pages).size, pages.length)
})
