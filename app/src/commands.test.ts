import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SCRIPTS } from '../../cli/folder.ts'
import { TYPED } from '../../server/src/commands.ts'
import { DEV, PUSH, SKILLS, get, login, show } from './commands.ts'

test('every command that the app shows exists, in this form', () => {
  for (const command of [SKILLS, login('192.168.0.5:4180'), get('home'), show('kitchen', 'home')]) {
    const [runs, program, ...words] = command.split(' ')
    const [name, typed] = Object.entries(TYPED).find(([one]) => `${words.join(' ')} `.startsWith(`${one} `)) ?? []
    assert.ok(['npx @elsmr/aplat', 'pnpm aplat'].includes(`${runs} ${program}`) && typed && name, command)
    assert.ok(words.length - name.split(' ').length <= typed.args.length, command)
  }
  for (const command of [DEV, PUSH]) assert.ok(Object.hasOwn(SCRIPTS, command.replace('pnpm ', '')), command)
})
