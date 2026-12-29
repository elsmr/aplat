import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { fromServer } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { openNews } from './news.ts'

const APLAT = fileURLToPath(new URL('../cli/aplat.ts', import.meta.url))
const CHROMIUM = fileURLToPath(new URL('../cli/test/chromium.ts', import.meta.url))
const PACKAGE = { name: 'aplat-try', aplat: { title: 'Try', things: { lamp: { kind: 'light', can: ['dim'] } } } }
const PAGE = `<!doctype html><title>Try</title><link rel="stylesheet" href="/kit/kit.css">
<style>button { position: absolute; left: 200px; top: 200px; width: 600px } p { position: absolute; left: 200px; top: 600px }</style>
<button>Lamp</button><p>As it was</p>
<script>
home.listen(({ things }) => { document.querySelector('button').textContent = 'Lamp ' + things.lamp.level })
document.querySelector('button').onclick = () => home.act('lamp', 'dim', 70)
</script>`

const openFolder = () => {
  const folder = mkdtempSync(`${tmpdir()}/aplat-dev-`)
  mkdirSync(`${folder}/try`)
  writeFileSync(`${folder}/try/package.json`, JSON.stringify(PACKAGE))
  writeFileSync(`${folder}/try/index.html`, PAGE)
  return { folder, [Symbol.dispose]: () => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }) }
}

/** `aplat dev`, as somebody starts it. */
const startDev = async (folder: string) => {
  const news = openNews()
  let said: readonly string[] = []
  const child = spawn(process.execPath, [APLAT, 'dev', `${folder}/try`, '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] })
  createInterface(child.stdout).on('line', (line) => { said = [...said, line]; news.tell() })
  const says = (words: RegExp) => news.until(`aplat dev says ${words}`, () => said.map((line) => line.match(words)).find(Boolean), undefined, () => `\n${said.join('\n')}`)
  const [, port] = await says(/localhost:(\d+)/)
  return { port: Number(port), says, [Symbol.asyncDispose]: async () => { child.kill(); await once(child, 'exit') } }
}

/** With the emulator, where the browser can draw a page into a canvas, and with the filter, where it cannot. */
for (const [how, given] of Object.entries({ 'in the emulator': ['--enable-blink-features=CanvasDrawElement'], 'behind the filter': [] })) {
  test(`a dashboard is seen, pressed and followed ${how}, without an Aplat`, async () => {
    using files = openFolder()
    await using dev = await startDev(files.folder)
    await using browser = await openBrowser({ folder: files.folder, port: dev.port } as Parameters<typeof openBrowser>[0], 'browser', { host: `localhost:${dev.port}`, given })
    await browser.open('')
    await browser.sees('Try')
    const until = (code: string) => browser.run(`new Promise((done, fail) => {
      const end = performance.now() + 15_000
      const again = () => { const is = (() => { try { return ${code} } catch { return false } })(); if (is) done(is); else if (performance.now() > end) fail(new Error(${JSON.stringify(code)})); else setTimeout(again, 20) }
      again()
    })`)
    const words = 'frames[0].document.body.innerText'
    await until(`${words}.includes('Lamp 0')`)
    const press = async (left = 20): Promise<void> => {
      assert.ok(left, 'The lamp does not hear a press.')
      await browser.pressAt(await browser.run(`(() => {
        const [glass, one] = [document.querySelector('main canvas:last-of-type'), frames[0].document.querySelector('button')].map((element) => element.getBoundingClientRect())
        const scale = glass.width / frames[0].innerWidth
        return { x: Math.round(glass.x + (one.x + one.width / 2) * scale), y: Math.round(glass.y + (one.y + one.height / 2) * scale) }
      })()`))
      // Chromium drops what someone presses while a page is not drawn yet.
      if (!await browser.run(`new Promise((done) => { setTimeout(() => done(${words}.includes('Lamp 70')), 300) })`)) return press(left - 1)
    }
    await press()
    if (given.length) await until(`(() => {
      const glass = document.querySelector('main canvas:last-of-type')
      const { data } = glass.getContext('2d').getImageData(200, 600, 200, 60)
      return data.some((part, i) => i % 4 === 0 && part < 100)
    })()`)
    writeFileSync(`${files.folder}/try/index.html`, PAGE.replace('As it was', 'Saved').replace('<script>', '<script>\nsetTimeout(() => { nothing.there() })'))
    await until(`${words}.includes('Saved')`)
    await dev.says(/Error in the page: .*nothing is not defined \(index\.html, line 5\)/)
  })
}

test('a picture has the dots of the screen, and says what is wrong', async () => {
  using files = openFolder()
  // For a browser with the arguments of Chrome. The Electron of the tests wants to know its program too.
  const browser = `${files.folder}/chromium`
  writeFileSync(browser, `#!/bin/sh\nexec "${fromServer('electron')}" "${CHROMIUM}" "$@"\n`, { mode: 0o755 })
  writeFileSync(`${files.folder}/try/index.html`, PAGE.replace('<p>', '<p style="font-size: 9px">').replace('</p>', '</p><h1 style="position: absolute; left: 20px; top: 20px">Hidden</h1><div style="position: absolute; inset: 0 50% 80% 0; background: #000"></div>'))
  const run = (...more: string[]) => new Promise<{ out: string, code: number }>((done) => {
    execFile(process.execPath, [APLAT, 'dashboard', 'picture', `${files.folder}/try`, ...more], (error, out, problem) => done({ out: out + problem, code: Number(error?.code ?? 0) }))
  })
  const { out, code } = await run('--browser', browser, '--on', 'trmnl')
  assert.equal(code, 1, out)
  assert.match(out, /"As it was" is too small to read: 9 px/)
  assert.match(out, /"Hidden" is behind something else/)
  const picture = readFileSync(`${files.folder}/try/.aplat/picture.png`)
  assert.deepEqual([picture.readUInt32BE(16), picture.readUInt32BE(20)], [800, 480])
  assert.match((await run('--browser', '/nowhere')).out, /^There is no browser at \/nowhere/)
})
