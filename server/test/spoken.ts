/** Spoken words in the fields of pages that draw themselves anew, on a pretend screen. The words come from here, so it needs no model. In `server/`: `electron test/spoken.ts`. */
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { app } from 'electron'
import './temp.ts'
import { serve } from '../src/server.ts'
import { withDemo } from '@elsmr/aplat-kit/demo/script'
import { readPackage } from '../src/dashboards/dashboard.ts'
import { readSettings } from '../src/settings.ts'
import type { News } from '../src/voice/stream.ts'

const page = (script: string) => `<!doctype html><meta charset="utf-8"><style>input { font: 48px system-ui; width: 1000px }</style><main><input name="it" id="it"></main><script>
  told = []
  const field = () => document.querySelector('#it')
  addEventListener('input', () => told.push(field().value))
  const anew = () => { const old = field(), next = old.cloneNode(); next.value = old.value; old.replaceWith(next); next.focus() }
  ${script}
</script>`
/** What pages do with their field when someone types. */
const PAGES = {
  'takes the field out and in again': `addEventListener('input', () => { const one = field(); one.replaceWith(one.cloneNode()); field().replaceWith(one); one.focus() })`,
  'puts a new field in its place': `addEventListener('input', anew)`,
  'draws anew all the time': `setInterval(() => { const { selectionStart: from, selectionEnd: to } = field(); if (document.activeElement !== field()) return; anew(); field().setSelectionRange(from, to) }, 70)`,
  'sets the value': `addEventListener('input', () => { field().value = field().value })`,
  'changes the text': `addEventListener('input', () => { field().value = field().value.toUpperCase() })`,
}
/** As the stream tells it: what may still change is told anew each time, and sometimes it is something else. */
const SAID: readonly News[] = [
  { sure: '', maybe: 'Her' }, { sure: '', maybe: 'Hertensteak met' }, { sure: '', maybe: 'Hertensteak met kaas' },
  { sure: 'Hertensteak met kaas', maybe: 'en' }, { sure: '', maybe: 'en zal' }, { sure: 'en zalm', maybe: '', instead: ['Zalf', 'Hertenkalf'] },
]
const SHOWN = ['Her', 'Hertensteak met', 'Hertensteak met kaas', 'Hertensteak met kaas en', 'Hertensteak met kaas en zal', 'Hertensteak met kaas en zalm']

const freePort = () => new Promise<number>((resolve) => {
  const server = createServer().listen(0, () => { const { port } = server.address() as AddressInfo; server.close(() => resolve(port)) })
})
const until = async (what: string, isTrue: () => unknown, most = 8000) => {
  const end = performance.now() + most
  while (!await isTrue()) {
    assert.ok(performance.now() < end, `waited too long: ${what}`)
    await wait(20)
  }
}

const run = async () => {
  const [folder, port] = [mkdtempSync(`${tmpdir()}/spoken-`), await freePort()]
  const file = `${folder}/screens.json`
  const log = console.log
  console.log = () => {}
  cpSync('../dashboards/home', `${folder}/dashboards/home`, { recursive: true })
  const start = `${folder}/dashboards/home/index.html`
  writeFileSync(start, withDemo(readFileSync(start, 'utf8'), { dashboard: readPackage(readFileSync('../dashboards/home/package.json', 'utf8')), screen: {} }))
  writeFileSync(file, JSON.stringify({ port, screens: [], pretend: `http://home.localhost:${port}/`, mayChange: true }))
  const { screens: [screen] } = await serve(readSettings(readFileSync(file, 'utf8')), file)
  const command = async (path: string, body: object) => assert.equal((await fetch(`http://127.0.0.1:${port}/api/${path}`, { method: 'POST', body: JSON.stringify(body) })).status, 200)
  const inPage = (code: string) => screen.page()?.mainFrame.executeJavaScript(code).catch(() => null)
  const KEYS = `document.querySelector('[popover]')?.shadowRoot`
  const does = (what: string) => `(${KEYS})?.querySelector('[data-does=${what}]')`
  const tap = async (find: string) => {
    await until(find, () => inPage(`Boolean(${find})`))
    const spot = await inPage(`(({ left, right, top, bottom }) => ({ x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2) }))((${find}).getBoundingClientRect())`) as { x: number, y: number }
    screen.touch([{ id: 0, size: 20, ...spot }])
    await wait(60)
    screen.touch([])
    await wait(200)
  }
  /** Listens in the place of the microphone and the model. */
  const speak = async (field: string, before: string, after: string, isLoud: boolean) => {
    const contents = screen.page()!
    let listening = 0
    contents.ipc.removeHandler('keys:open')
    contents.ipc.removeAllListeners('voice:listen')
    contents.ipc.handle('keys:open', () => ({ look: readFileSync('../packages/aplat-kit/keyboard.css', 'utf8'), mm: 8.9, hears: true }))
    contents.ipc.on('voice:listen', (_, number) => { listening = number })
    await tap(field)
    await until('the key', () => inPage(`Boolean(${does('listen')})`))
    if (before + after) await inPage(`{ const one = ${field}; one.value = ${JSON.stringify(before + after)}; one.setSelectionRange(${before.length}, ${before.length}) }; 0`)
    await tap(does('listen'))
    await until('Listening', () => inPage(`Boolean(${does('enough')})`))
    const wantedFor = (text: string) => `${before}${before ? text.replace('H', 'h') : text}${after}`
    const same = (text: unknown, wanted: string) => (isLoud ? String(text).toLowerCase() === wanted.toLowerCase() : text === wanted)
    for (const [i, news] of SAID.entries()) {
      contents.send('voice:news', listening, news)
      await wait(300)
      const [is, wanted] = [await inPage(`${field}.value`), wantedFor(SHOWN[i])]
      assert.ok(same(is, wanted), `"${is}" and not "${wanted}"`)
    }
    contents.send('voice:end', listening, null)
    await until('one tap can take it back', () => inPage(`Boolean(${does('back')})`))
    assert.ok(same(await inPage(`${field}.value`), wantedFor(SHOWN.at(-1)!)))
    const other = (text: string) => `[...(${KEYS})?.querySelectorAll('[data-instead]') ?? []].find(({ dataset }) => dataset.instead === '${text}')`
    await tap(other('Zalf'))
    assert.ok(same(await inPage(`${field}.value`), `${before}${before ? 'zalf' : 'Zalf'}${after}`), `another one takes the place of all that was said, not ${await inPage(`${field}.value`)}`)
    await until('the rest stays there', () => inPage(`Boolean(${other('Hertenkalf')}) && !${other('Zalf')}`))
    return async () => {
      await tap(does('back'))
      const is = await inPage(`${field}.value`)
      assert.ok(same(is, before + after), `"${is}" is left and not "${before + after}"`)
    }
  }
  const problems: string[] = []
  const check = async (what: string, act: () => Promise<void>) => {
    await act().then(() => log(`ok: ${what}`), (error) => { problems.push(what); log(`NOT ok: ${what}: ${error.message}`) })
  }

  const button = (word: string) => `[...document.querySelectorAll('button')].find((one) => one.textContent.trim().startsWith('${word}'))`
  await until('Home', () => inPage(`Boolean(${button('Food')})`), 20_000)
  await wait(1000)
  await tap(button('Food'))
  await check('Search recipes of Home', async () => {
    const field = `document.querySelector('input[name=recipes]')`
    await until('the field', () => inPage(`Boolean(${field})`))
    await inPage(`lists = new Set(); new MutationObserver(() => lists.add(document.querySelector('.hits')?.textContent)).observe(document.body, { childList: true, subtree: true }); 0`)
    await (await speak(field, '', '', false))()
    assert.ok(await inPage('lists.size') as number <= 6, `the list below changed ${await inPage('lists.size')} times`)
  })
  for (const [name, script] of Object.entries(PAGES)) {
    const id = name.replaceAll(' ', '-')
    await command(`dashboards/${id}`, { version: null, files: { 'dashboard.json': `{"name":"${name}"}`, 'index.html': page(script) } })
    await command('screens/pretend', { dashboard: id })
    await until(name, () => inPage(`typeof told === 'object' && location.host.includes('${id}')`))
    await wait(500)
    await check(`a page that ${name}`, async () => {
      const takeBack = await speak(`document.querySelector('#it')`, 'Twee ', ' voor zondag', name === 'changes the text')
      const told = await inPage('told') as string[]
      assert.deepEqual(told.map((one) => one.toLowerCase()), ['twee hertensteak met kaas voor zondag', 'twee hertensteak met kaas en zalm voor zondag', 'twee zalf voor zondag'], 'it hears only what is sure')
      await takeBack()
    })
  }
  assert.deepEqual(problems, [])
}

app.setPath('userData', mkdtempSync(`${tmpdir()}/spoken-data-`))
app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})
app.whenReady().then(run).then(() => app.exit(0), (error) => {
  process.stderr.write(`${error.stack}\n`)
  app.exit(1)
})
