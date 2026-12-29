import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openWork, ownAgent } from '../src/app/work.ts'
import type { Tool } from '../src/mcp/mcp.ts'

const open = () => {
  const clock = { now: 1_000_000 }
  const work = openWork({ maker: ownAgent, nameOf: { screen: (id) => ({ hall: 'Hall' })[id] ?? id, app: (id) => ({ ha: 'Home Assistant' })[id] ?? id }, now: () => clock.now })
  const tools = work.watched(['start', 'kit', 'write_dashboard', 'look', 'show', 'done', 'dashboards'].map((name): Tool => ({ name, description: '', fields: {}, isReadOnly: true, run: async () => [{ type: 'text', text: 'done' }] })))
  const use = async (name: string, input = {}, client = 'Claude Code') => {
    clock.now += 1000
    return (await tools.find((one) => one.name === name)!.run(input, client)).map((one) => (one.type === 'text' ? one.text : '')).join('\n')
  }
  return { clock, work, use, jobs: () => work.state().jobs }
}

test('what someone asks waits for their agent, that hears of it and is seen at work', async () => {
  const { work, use, jobs } = open()
  const { id, handOver } = work.ask({ said: ' A quiet clock ', screen: 'hall' })
  assert.equal(handOver, 'Make a dashboard with Aplat: A quiet clock\nIt is for the screen "hall".')
  assert.match(await use('start'), /waits in the app for this: \{"asked":"A quiet clock","dashboard":"a new one","screen":"hall"\}/)
  await use('write_dashboard', { dashboard: 'clock', asked: 'A clock' })
  await use('look', { dashboard: 'clock', screen: 'hall' })
  assert.deepEqual(jobs().map((job) => [job.id, job.said, job.dashboard, job.by, job.steps, job.isOver]), [[id, 'A quiet clock', 'clock', 'Claude Code', ['Reading how Aplat works', 'Writing the page', 'Looking at it on Hall'], false]])
  await use('show', { dashboard: 'clock', screen: 'hall' })
  assert.equal(jobs()[0].isOver, true)
  assert.equal(await use('start'), 'done')
})

test('an agent that nobody asked here is seen too, and one that is silent is done', async () => {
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

test('two dashboards at the same time do not get mixed up', async () => {
  const { work, use, jobs } = open()
  work.ask({ said: 'Larger', dashboard: 'clock' })
  work.ask({ said: 'Something new' })
  await use('write_dashboard', { dashboard: 'clock', version: 'x' }, 'Codex')
  await use('write_dashboard', { dashboard: 'fresh' })
  await use('look', { dashboard: 'clock' }, 'Codex')
  assert.deepEqual(jobs().map(({ dashboard, by, steps }) => [dashboard, by, steps.length]), [['clock', 'Codex', 2], ['fresh', 'Claude Code', 1]])
  assert.throws(() => work.ask({ said: ' ' }), /what it should show/)
  work.stop(jobs()[0].id)
  assert.equal(jobs()[0].isOver, true)
})
