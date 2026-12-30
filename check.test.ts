import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TABLE, checksFor, everyFile, testsFor } from './check.ts'

const tests = everyFile().filter((file) => /^(server|packages|e2e)\/.*\.test\.(ts|js)$/.test(file))
/** What everything depends on, so all of it runs. */
const FOR_ALL = ['.oxlintrc.json', 'check.test.ts', 'check.ts', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'rust-toolchain.toml']

test('each file has a line in the table, except those that everything depends on', () => {
  assert.deepEqual(everyFile().filter((file) => !TABLE.some(([known]) => known.test(file))).toSorted(), FOR_ALL)
  assert.ok(checksFor(['something/new.zig']).includes('protocol'), 'what no line knows runs everything')
})

test('what both sides share checks both', () => {
  assert.deepEqual(['server types', 'app types'].filter((one) => !checksFor(['server/src/api.ts']).includes(one)), [])
  assert.ok(testsFor(['protocol/tests/messages.txt'], tests).includes('server/test/protocol.test.ts'))
  assert.ok(checksFor(['protocol/tests/messages.txt']).includes('protocol'))
})

test('a test runs for what it imports through others, and for what it reads', () => {
  assert.ok(testsFor(['server/src/door.ts'], tests).includes('server/test/door.test.ts'))
  assert.ok(testsFor(['skills/e-ink-pages/SKILL.md'], tests).includes('server/test/mcp.test.ts'))
  assert.ok(testsFor(['packages/eink-devices/devices.ts'], tests).includes('server/test/settings.test.ts'), 'also from a package')
  assert.ok(!testsFor(['server/src/voice/level.ts'], tests).includes('server/test/door.test.ts'))
  assert.deepEqual(testsFor(['e2e/home.test.ts'], tests), ['e2e/home.test.ts'])
})
