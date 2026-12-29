import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { startAplat } from './aplat.ts'
import { openBrowser } from './browser.ts'
import { box, files } from './pages.ts'
import { addScreen } from './screen.ts'

const BASE = '/api/hassio_ingress/tok_1'

test('inside Home Assistant all pages are under a longer address, and nothing asks for another one', async () => {
  await using aplat = await startAplat()
  using _screen = await addScreen(aplat, 'Kitchen')
  await aplat.ask('dashboards/home', { version: null, files: files('Home', box(0)) })
  await aplat.ask('screens/kitchen', { dashboard: 'home' })
  /** Home Assistant, that has nothing of Aplat at its other addresses. */
  let lost: readonly string[] = []
  const home = createServer(async (request, response) => {
    if (!request.url!.startsWith(`${BASE}/`)) {
      lost = [...lost, `${request.method} ${request.url}`]
      return response.writeHead(404).end()
    }
    const { method, headers: { accept = '' } } = request
    const body = method === 'GET' ? undefined : Buffer.concat(await request.toArray())
    const answer = await aplat.get(request.url!.slice(BASE.length + 1), { method, body, redirect: 'manual', headers: { accept, 'x-ingress-path': BASE } }).catch(() => null)
    // At the end Aplat stops while the page still asks.
    if (!answer) return response.destroy()
    response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? '' }).end(Buffer.from(await answer.arrayBuffer()))
  })
  await new Promise<void>((resolve) => { home.listen(0, '127.0.0.1', resolve) })
  try {
    await using browser = await openBrowser({ ...aplat, port: (home.address() as AddressInfo).port })
    const pathNow = () => browser.run('location.pathname')
    await browser.open(`${BASE.slice(1)}/`)
    await browser.press('Kitchen')
    await browser.sees('What it shows')
    assert.equal(await pathNow(), `${BASE}/screens/kitchen`)
    for (const [page, words] of [['Dashboards', 'Home'], ['Data', 'Nothing is connected yet'], ['Connect', 'Home Assistant'], ['Settings', 'Backup']]) {
      await browser.press(page)
      await browser.sees(words)
      assert.ok((await pathNow()).startsWith(`${BASE}/`))
    }
    await browser.open(`${BASE.slice(1)}/screens/kitchen`)
    await browser.sees('What it shows')
    await browser.run('history.back()')
    await browser.sees('Backup')
    assert.deepEqual([lost, browser.errors()], [[], []])
    const wrong = await browser.run(`[...document.querySelectorAll('a[href], img[src]')].map((one) => one.href ?? one.src).filter((one) => new URL(one).origin === location.origin && !new URL(one).pathname.startsWith('${BASE}/'))`)
    assert.deepEqual(wrong, [], 'also for a link in a new tab')
  } finally {
    home.closeAllConnections()
    home.close()
  }
})
