import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TYPED } from '../../server/src/commands.ts'
import { DEV, PUBLISH, SKILLS, create, get, login, show } from './commands.ts'

/** Those that one can also type shorter. */
const SHORT: Readonly<Record<string, string>> = { dev: 'dashboard dev' }

test('every command that the app shows exists, in this form', () => {
  for (const command of [SKILLS, DEV, login('192.168.0.5:4180'), create(), create('home'), get('home'), PUBLISH, show('kitchen', 'home')]) {
    const [program, ...words] = command.split(' ')
    const called = Object.keys(TYPED).find((name) => `${words.join(' ')} `.startsWith(`${name} `))
    const typed = Object.entries(TYPED).find(([name]) => name === (called ?? SHORT[words[0]]))?.[1]
    assert.ok(program === 'aplat' && typed, command)
    const rest = words.slice(called?.split(' ').length ?? 1)
    const at = rest.findIndex((word) => word.startsWith('--'))
    const [args, options] = at < 0 ? [rest, []] : [rest.slice(0, at), rest.slice(at).filter((word) => word.startsWith('--')).map((word) => word.slice(2))]
    assert.ok(args.length <= typed.args.length && options.every((one) => Object.hasOwn(typed.input.entries, one) && !typed.args.includes(one)), command)
  }
})
