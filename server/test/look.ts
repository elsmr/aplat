/** Taps through the prototype on a screen for some minutes. After each rest it compares the page, what was sent and what is in the chip. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { inflateSync } from 'node:zlib'
import { panels } from '../src/panels/panel.ts'

const [id = 'pretend', minutes = '5', server = 'http://127.0.0.1:4180'] = process.argv.slice(2)
const { width: WIDTH, height: HEIGHT } = panels['reterminal-e1003']
const folder = `${tmpdir()}/look-${id}`
const ROW = WIDTH / 8
/** Places in the prototype where there is something to touch: tiles, moods, sliders, tabs, Back and the large buttons below. */
const SPOTS = [[353, 928], [860, 928], [256, 1190], [536, 1190], [817, 1190], [1098, 1190], [1379, 1190], [1656, 1190], [880, 1349], [992, 1349], [184, 117], [184, 117], [184, 117], [926, 1130], [400, 400], [900, 400], [1400, 400], [400, 700], [1000, 700], [1500, 700]]

type Step = { fingers: { id: number, x: number, y: number, size: number }[], ms: number }
const any = (most: number) => Math.floor(Math.random() * most)
/** Fingers 180 pixels apart, the first one at x and y. */
const down = (count: number, [x, y]: number[], ms: number): Step => ({ fingers: Array.from({ length: count }, (_, id) => ({ id, x: x + id * 180, y, size: 20 })), ms })
const up = (ms: number): Step => ({ fingers: [], ms })
const tap = (at: number[]): Step[] => [down(1, at, any(400)), up(20 + any(150))]
const drag = (count: number, [x, y]: number[], [toX, toY]: number[]): Step[] => [
  down(count, [x, y], any(400)),
  ...Array.from({ length: 12 }, (_, i) => down(count, [Math.round(x + (toX - x) * (i + 1) / 12), Math.round(y + (toY - y) * (i + 1) / 12)], 17)),
  up(17),
]
/** Left, right, down from the top edge, up, and right from the left edge. */
const SWIPES = [[[1300, 700], [500, 700]], [[500, 700], [1300, 700]], [[800, 20], [800, 600]], [[800, 900], [800, 300]], [[20, 700], [600, 700]]]
const something = () => {
  const dice = any(10)
  if (dice < 5) return tap(SPOTS[any(SPOTS.length)])
  if (dice < 7) return tap([any(WIDTH), any(HEIGHT)])
  if (dice < 9) {
    const [from, to] = SWIPES[any(SWIPES.length)]
    return drag(2, from, to)
  }
  const y = 300 + any(900)
  return drag(1, [300 + any(1200), y], [300 + any(1200), y])
}

const get = async (what: string) => {
  const answer = await fetch(`${server}/screens/${id}/${what}.png`)
  const png = Buffer.from(await answer.arrayBuffer())
  if (!answer.ok) throw new Error(png.toString().trim())
  const start = png.indexOf('IDAT') + 4
  const rows = inflateSync(png.subarray(start, start + png.readUInt32BE(start - 8)))
  return { png, bits: Buffer.concat(Array.from({ length: HEIGHT }, (_, y) => rows.subarray(y * (ROW + 1) + 1, (y + 1) * (ROW + 1)))) }
}
type Shot = Awaited<ReturnType<typeof get>>

/** The rows and bytes in which two pictures differ, as text. Empty when they are the same. */
const difference = (a: Shot, b: Shot) => {
  const at = Array.from(a.bits.keys()).filter((i) => a.bits[i] !== b.bits[i])
  if (!at.length) return ''
  const columns = at.map((i) => i % ROW)
  const [left, right] = [columns.reduce((x, y) => Math.min(x, y)), columns.reduce((x, y) => Math.max(x, y))]
  return `y ${Math.floor(at[0] / ROW)} to ${Math.floor(at.at(-1)! / ROW)}, x ${left * 8} to ${right * 8 + 7}, ${at.length} bytes`
}

/** Waits until the server is content with the ink, at most 10 seconds. */
const rest = async () => {
  for (let i = 0; i < 20; i++) {
    await wait(500)
    const [page, sent] = [await get('page'), await get('sent')]
    if (!difference(page, sent)) return
  }
}

const look = async () => {
  await rest()
  const shots = { chip: await get('chip'), sent: await get('sent'), page: await get('page') }
  return { shots, comparing: difference(shots.page, shots.sent), device: difference(shots.sent, shots.chip) }
}

/** The page may change while the chip is read, so only a difference that is still there later counts. */
const lookTwice = async () => {
  const first = await look()
  if (!first.comparing && !first.device) return first
  await wait(3000)
  return look()
}

mkdirSync(folder, { recursive: true })
const end = Date.now() + Number(minutes) * 60_000
let [round, wrong] = [0, 0]
while (Date.now() < end) {
  round++
  const steps = Array.from({ length: 1 + any(4) }, something).flat()
  const played = await fetch(`${server}/screens/${id}/touch`, { method: 'POST', body: JSON.stringify(steps) })
  if (!played.ok) throw new Error(await played.text())
  const { shots, comparing, device } = await lookTwice()
  if (!comparing && !device) continue
  wrong++
  for (const [name, { png }] of Object.entries(shots)) writeFileSync(`${folder}/${round}-${name}.png`, png)
  writeFileSync(`${folder}/${round}-touches.json`, JSON.stringify(steps))
  if (comparing) console.log(`${round}: the server sent something else than the page: ${comparing}`)
  if (device) console.log(`${round}: the chip has something else than was sent: ${device}`)
}
console.log(`${round} rests, ${wrong} with a difference${wrong ? `, pictures in ${folder}` : ''}`)
