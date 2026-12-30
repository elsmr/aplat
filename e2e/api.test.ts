import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { startAplat } from './aplat.ts'
import { openNews } from './news.ts'
import { files } from './pages.ts'
import { addScreen } from './screen.ts'

const API = fileURLToPath(new URL('../packages/aplat-api/', import.meta.url))
/** The examples of the README, as a stranger puts them behind each other. */
const EXAMPLES = [...readFileSync(`${API}README.md`, 'utf8').matchAll(/^```js\n([^]*?)^```$/gm)].map(([, code]) => code).join('\n')

test('a script of somebody else does what the README says', async () => {
  await using aplat = await startAplat()
  using screen = await addScreen(aplat, 'Kitchen')
  await aplat.ask('dashboards/month', { version: null, files: files('Month', '<p>Month') })
  const news = openNews()
  let said: readonly string[] = []
  const child = spawn(process.execPath, ['--input-type=module', '--eval', EXAMPLES.replace("'192.168.0.5'", `'127.0.0.1:${aplat.port}'`)], { cwd: API, stdio: ['ignore', 'pipe', 'inherit'] })
  createInterface(child.stdout).on('line', (line) => { said = [...said, line]; news.tell() })
  const says = (words: RegExp) => news.until(`it says ${words}`, () => said.map((line) => line.match(words)).find(Boolean), undefined, () => `\n${said.join('\n')}`)
  const [, sign, page] = await says(/^Say yes to ([A-Z]{4}) at (.*)$/)
  assert.equal(page, aplat.at('settings/access').replace(/\/$/, ''))
  const [wish] = await aplat.ask('wishes')
  assert.deepEqual([wish.name, wish.sign], ['Night light', sign])
  await aplat.ask(`wishes/${wish.id}`, {})
  await says(/^There is no screen "hall" in the settings\.$/)
  assert.deepEqual((await aplat.ask('screens')).map(({ dashboard }: { dashboard: string }) => dashboard), ['month'])
  assert.ok(screen)
})
