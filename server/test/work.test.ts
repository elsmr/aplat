import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openWork } from '../src/app/work.ts'
import type { Tool } from '../src/mcp/mcp.ts'

const open = () => {
  const clock = { now: 1_000_000 }
  const work = openWork({ nameOf: { screen: (id) => ({ hall: 'Hall' })[id] ?? id, app: (id) => ({ ha: 'Home Assistant' })[id] ?? id }, now: () => clock.now })
  const tools = work.watched(['start', 'kit', 'write_dashboard', 'look', 'show', 'done', 'dashboards'].map((name): Tool => ({ name, description: '', fields: {}, isReadOnly: true, run: async () => [{ type: 'text', text: 'done' }] })))
  const use = async (name: string, input = {}, client = 'Claude Code') => {
    clock.now += 1000
    await tools.find((one) => one.name === name)!.run(input, client)
  }
  return { clock, use, jobs: () => work.state().jobs }
}

test('an agent is seen at work from its first step until it shows what it made', async () => {
  const { use, jobs } = open()
  await use('start')
  await use('write_dashboard', { dashboard: 'clock', asked: 'A clock' })
  await use('look', { dashboard: 'clock', screen: 'hall' })
  assert.deepEqual(jobs().map(({ said, dashboard, by, steps, isOver }) => [said, dashboard, by, steps, isOver]), [['A clock', 'clock', 'Claude Code', ['Reading how Aplat works', 'Writing the page', 'Looking at it on Hall'], false]])
  await use('show', { dashboard: 'clock', screen: 'hall' })
  assert.equal(jobs()[0].isOver, true)
})

test('an agent that only reads makes nothing, and one that is silent is done', async () => {
  const { clock, use, jobs } = open()
  await use('dashboards')
  assert.deepEqual(jobs(), [])
  await use('write_dashboard', { dashboard: 'washing', version: 'x', asked: 'Bigger' })
  assert.deepEqual(jobs().map(({ said, dashboard, isOver }) => [said, dashboard, isOver]), [['Bigger', 'washing', false]])
  clock.now += 10 * 60_000
  assert.equal(jobs()[0].isOver, true)
})

test('an agent that says that it is done is over at once, and starts again with its next change', async () => {
  const { use, jobs } = open()
  await use('write_dashboard', { dashboard: 'washing', asked: 'A clock' })
  await use('done', { dashboard: 'washing' })
  await use('look', { dashboard: 'washing' })
  assert.deepEqual(jobs().map(({ said, isOver }) => [said, isOver]), [['A clock', true]])
  await use('write_dashboard', { dashboard: 'washing', version: 'x', asked: 'Bigger' })
  assert.deepEqual(jobs().map(({ said, isOver }) => [said, isOver]), [['A clock', true], ['Bigger', false]])
})

test('two agents at the same time do not get mixed up', async () => {
  const { use, jobs } = open()
  await use('write_dashboard', { dashboard: 'clock', version: 'x' }, 'Codex')
  await use('start')
  await use('write_dashboard', { dashboard: 'fresh' })
  await use('look', { dashboard: 'clock' }, 'Codex')
  assert.deepEqual(jobs().map(({ dashboard, by, steps }) => [dashboard, by, steps.length]), [['clock', 'Codex', 2], ['fresh', 'Claude Code', 2]])
})
