import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Asking } from '../src/actions/actions.ts'
import { Gone, openScenes } from '../src/actions/scenes.ts'

const scene = (id: string, name: string, has?: readonly string[]) => ({ entity_id: id, state: 'x', attributes: { friendly_name: name, entity_id: has } })
const ALL = [scene('scene.night', 'Night', ['light.a', 'lock.front']), scene('scene.film', 'Film', ['light.a']), scene('scene.leave', 'Leave', ['alarm_control_panel.home']), scene('scene.hue', 'Aurora'), scene('scene.away', 'Away', ['light.a', 'group.outside'])]
const GROUPS = [scene('group.outside', 'Outside', ['cover.a', 'group.doors']), scene('group.doors', 'Doors', ['group.outside', 'lock.front'])]

const open = () => {
  const [does, looks] = [{ name: 'call_service', what: '', input: {}, changes: true }, { name: 'states', what: '', input: {}, changes: false }]
  const heard: unknown[] = []
  const answers: { home: () => unknown, does: () => Promise<unknown> } = { home: () => ALL, does: async () => null }
  const actions: Asking = {
    list: async () => [{ id: 'ha', name: '', isConnected: true, actions: [does, looks], problem: null }, { id: 'hut', name: '', isConnected: true, actions: [], problem: 'It is away.' }, { id: 'todoist', name: '', isConnected: true, actions: [looks], problem: null }],
    call: async (app, action, input) => {
      if (action === 'states') return Object(input).kind === 'group' ? GROUPS : answers.home()
      heard.push([app, input])
      return answers.does()
    },
    follow: () => () => {},
  }
  return { heard, answers, scenes: openScenes(actions, () => [{ id: 'ha', name: 'house' }, { id: 'hut', name: 'hut' }, { id: 'todoist', name: 'tasks' }]) }
}

test('the scenes of each home, without those that have a lock or an alarm in them', async () => {
  const { scenes } = open()
  assert.deepEqual(await scenes.list(), { house: [{ id: 'scene.hue', name: 'Aurora' }, { id: 'scene.film', name: 'Film' }], hut: null })
})

test('a scene starts once while it is under way, and what is gone or got a lock in it never starts', async () => {
  const { scenes, heard, answers } = open()
  const film = { from: 'house', id: 'scene.film', name: 'Film' }
  assert.deepEqual(await Promise.all([scenes.start(film), scenes.start(film)]), [true, false])
  assert.equal(await scenes.start(film), true)
  assert.deepEqual(heard, Array(2).fill(['ha', { domain: 'scene', service: 'turn_on', target: { entity_id: 'scene.film' } }]))
  for (const one of [{ ...film, id: 'scene.night' }, { ...film, id: 'scene.leave' }, { ...film, id: 'scene.away' }, { ...film, id: 'lock.front' }, { ...film, from: 'cabin' }]) await assert.rejects(scenes.start(one), Gone)
  answers.home = () => [scene('scene.film', 'Film', ['light.a', 'LOCK.front'])]
  await assert.rejects(scenes.start(film), Gone)
  answers.home = () => [scene('lock.front', 'Front door')]
  await assert.rejects(scenes.start({ ...film, id: 'lock.front' }), /never gets locks/)
  assert.equal(heard.length, 2)
  answers.home = () => ALL
  answers.does = async () => { throw new Error('It is busy.') }
  await assert.rejects(scenes.start(film), (error: Error) => !(error instanceof Gone))
  answers.does = async () => null
  assert.equal(await scenes.start(film), true, 'after a failure it can start again')
})
