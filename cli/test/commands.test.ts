import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COMMANDS, THINGS, TOOLS, TYPED } from '../../server/src/commands.ts'
import type { TypedName } from '../../server/src/commands.ts'
import { about, canMiss, jsonSchemaOf } from '../../server/src/contract.ts'
import { helpFor, run } from '../aplat.ts'

/** What it says when someone types this. */
const typed = async (...words: string[]) => {
  const said: string[] = []
  const { log } = console
  console.log = (text) => { said.push(text) }
  try {
    await run(words)
  } finally {
    console.log = log
  }
  return said.join('\n')
}

test('the command and MCP have the same words: a thing, and what to do with it', () => {
  assert.deepEqual(Object.keys(TOOLS).length + Object.keys(TYPED).length, COMMANDS.reduce((sum, one) => sum + Number('typed' in one) + Number('tool' in one), 0), 'no name is there twice')
  const things = Object.keys(THINGS)
  for (const name of Object.keys(TYPED)) assert.ok(!name.includes(' ') || things.includes(name.split(' ')[0]), name)
  for (const name of Object.keys(TOOLS)) assert.ok(!name.includes('_') || things.includes(name.split('_')[0]), name)
})

test('everything that one can give is explained, and MCP gets it as JSON Schema', () => {
  for (const [name, { input }] of [...Object.entries(TYPED), ...Object.entries(TOOLS)]) for (const [field, schema] of Object.entries(input.entries)) assert.ok(about(schema), `${name}: ${field}`)
  const { properties, required, additionalProperties } = jsonSchemaOf(TOOLS.dashboard_look.input) as any
  assert.deepEqual([required, additionalProperties, properties.shades.enum, properties.way.enum], [['dashboard'], false, [2, 4, 16], ['look', 'made-up']])
  for (const { args, input } of Object.values(TYPED)) assert.deepEqual(args.map((one) => canMiss(input.entries[one])), args.map((one) => canMiss(input.entries[one])).toSorted(), 'what one has to give comes first')
})

test('what stays with a person has no tool and no command', () => {
  const names = [...Object.keys(TOOLS), ...Object.keys(TYPED)]
  assert.deepEqual(names.filter((name) => /agree|accept|approve|allow|grant|access|token|key|backup|restore|firmware|upgrade|live|unlock/.test(name)), [])
  // One more is a choice: is it something that an agent may do by itself?
  assert.deepEqual(Object.entries(TOOLS).filter(([, { isReadOnly }]) => !isReadOnly).map(([name]) => name).toSorted(), [
    'dashboard_configure', 'dashboard_copy', 'dashboard_delete', 'dashboard_go_back', 'dashboard_install', 'dashboard_update', 'dashboard_use_block', 'dashboard_write', 'screen_remove', 'screen_schedule', 'screen_show',
  ])
})

test('each level says what there is, and a mistake is said in words', async () => {
  const intro = await typed()
  for (const thing of Object.keys(THINGS)) assert.match(intro, new RegExp(`aplat ${thing} `))
  const help = await typed('dashboard')
  for (const name of Object.keys(TYPED).filter((one) => one.startsWith('dashboard '))) assert.match(help, new RegExp(`aplat ${name}\\b`))
  assert.equal(await typed('dev', '--help'), helpFor(['dashboard dev' as TypedName]))
  for (const [words, problem] of [
    [['nope'], /There is no "aplat nope"\. See: aplat$/], [['dashboard', 'nope'], /There is no "aplat dashboard nope"\. See: aplat dashboard$/], [['dashboard', 'create'], /Give "name": small letters/],
    [['dashboard', 'picture', '--state', 'odd'], /"state" must be one of: usual, empty, many, long, away\./], [['logout', 'now'], /There is too much: now/],
  ] as const) await assert.rejects(run(words), ({ message }: Error) => problem.test(message) || assert.fail(message))
})
