/**
 * For `docker/measure`.
 *
 * node measure.mjs folder <folder> <count>       a data folder with that many screens, each with another example of the kit
 * node measure.mjs touch <count> <touches>       is all of those screens, and touches when it gets SIGUSR1
 */
import { createHmac, randomBytes } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

const ALL = ['morning', 'cook', 'desk', 'week', 'film']
const PORT = Number(process.env.PORT ?? 4180)
/** Turns black and back at every click, wherever it is. */
const CORNER = `<div id="bench" style="position:fixed;right:0;bottom:0;width:320px;height:160px;background:#fff"></div>
<script>addEventListener('click', () => { const { style } = document.querySelector('#bench'); style.background = style.background === 'rgb(0, 0, 0)' ? '#fff' : '#000' })</script>`
const keyOf = (i) => String(i + 1).repeat(64)
const macOf = (key, ...parts) => parts.reduce((mac, part) => mac.update(part), createHmac('sha256', key).update('screen')).digest()

const makeFolder = (folder, count) => {
  mkdirSync(`${folder}/dashboards`, { recursive: true })
  const ids = ALL.slice(0, count)
  for (const id of ids) {
    cpSync(new URL(`../kit/examples/${id}`, import.meta.url), `${folder}/dashboards/${id}`, { recursive: true })
    const page = `${folder}/dashboards/${id}/index.html`
    writeFileSync(page, readFileSync(page, 'utf8') + CORNER)
  }
  writeFileSync(`${folder}/screens.json`, JSON.stringify({ port: PORT, screens: ids.map((id, i) => ({ id, name: id, key: keyOf(i), dashboard: id })) }))
}

/** Is a screen. Gives what taps it, and `picture`, that ends when it has something to show. */
export const connect = async (id, key) => {
  const socket = new WebSocket(`ws://127.0.0.1:${PORT}/screen`)
  socket.binaryType = 'arraybuffer'
  const { promise, resolve } = Promise.withResolvers()
  let first = () => {}
  const shown = Promise.withResolvers()
  socket.addEventListener('close', () => { console.log(`${id} lost its connection`); process.exit(1) })
  socket.addEventListener('message', ({ data }) => {
    const said = Buffer.from(data)
    if (said[0] === 1) {
      const nonce = randomBytes(32)
      socket.send(Buffer.concat([Buffer.of(2, 3), Buffer.alloc(4), Buffer.of(id.length), Buffer.from(id), Buffer.of(1, 98), nonce, macOf(key, said.subarray(2), nonce)]))
    }
    if (said[0] === 3) resolve()
    if (said[0] !== 4 && said[0] !== 11) return
    shown.resolve()
    first(performance.now())
    setTimeout(() => socket.send(Buffer.concat([Buffer.of(5), said.subarray(1, 5)])), 5)
  })
  await promise
  const finger = Buffer.from([0, 0, 0, 0, 0, 20])
  finger.writeUInt16LE(1800, 1)
  finger.writeUInt16LE(1390, 3)
  /** From the finger that leaves the glass to the first changed area that arrives. */
  const tap = async () => {
    socket.send(Buffer.concat([Buffer.of(6, 1), finger]))
    await wait(40)
    const start = performance.now()
    const end = await new Promise((done) => { first = done; socket.send(Buffer.of(6, 0)); setTimeout(done, 2000, null) })
    first = () => {}
    await wait(120 + Math.random() * 30)
    return end && end - start
  }
  return Object.assign(tap, { picture: shown.promise })
}

const touch = async (count, touches) => {
  const taps = await Promise.all(ALL.slice(0, count).map((id, i) => connect(id, Buffer.from(keyOf(i), 'hex'))))
  console.log('connected')
  setInterval(() => {}, 1e6)
  process.on('SIGTERM', () => process.exit(0))
  process.once('SIGUSR1', async () => {
    const times = []
    for (let i = 0; i < touches; i++) times.push(await taps[i % count]())
    const good = times.filter(Boolean).sort((a, b) => a - b)
    const at = (part) => good[Math.floor((good.length - 1) * part)]?.toFixed(1)
    console.log(`touched ${good.length} of ${touches}: middle ${at(0.5)} ms, 95% ${at(0.95)} ms, most ${at(1)} ms`)
  })
}

const [, , what, ...more] = process.argv
if (what === 'folder') makeFolder(more[0], Number(more[1]))
if (what === 'touch') await touch(...more.map(Number))
