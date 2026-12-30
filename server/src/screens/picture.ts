import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import type { IncomingHttpHeaders, IncomingMessage } from 'node:http'
import { text } from 'node:stream/consumers'
import { setTimeout as wait } from 'node:timers/promises'
import * as v from 'valibot'
import { inShades } from '@elsmr/eink-emulator'
import type { Meter } from '../battery.ts'
import { readOr } from '@elsmr/aplat-core'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import { png } from '../png.ts'

export { inShades }
/** Said to whoever looks at a page, and of one that a screen should show. */
export const EMPTY = 'The page is empty.'
export const isEmpty = (pixels: Uint8Array) => pixels.every((byte) => byte === pixels[0])

const MOST_FOR_LOG = 100_000
/** In seconds. A page needs a few to open. */
const AGAIN = 5
/** How long a short address works after someone last looked at it, and how long a device that nobody knows is remembered. */
const FEW_MINUTES = 10 * 60_000
/** Short addresses are typed by hand, so without letters that look like others. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'
const LENGTH = 6
/** After a press the page can change more than once, so the picture goes out when two in a row are the same. */
const [LOOK_AGAIN, MOST_FOR_PRESS] = [150, 3000]

/** How far the picture is turned clockwise, for a screen that hangs upright or upside down. */
export type Turn = 0 | 90 | 180 | 270
export type FetchingScreen = {
  id: string
  key: Buffer
  /** As the page sees it, so with width and height swapped when it is turned by 90 or 270. */
  panel: Panel
  /** Minutes between two pictures. */
  every: number
  turn: Turn
  /** Of a TRMNL device that may ask for the key. */
  mac: string | null
  battery: Meter
  /** The page as blue, green, red and alpha. Null while it may still miss something, `isFresh` when it only just opened. */
  capture: () => Promise<{ colours: Buffer, isFresh: boolean } | null>
  /** Someone pressed there, in pixels of the picture. */
  press: (at: { x: number, y: number }) => Promise<void>
}
/** Which keys a device has used, also before a restart. */
export type UsedKeys = { all: readonly string[], keep: (all: readonly string[]) => Promise<void> }
export type Seen = { at: Date, volts: number | null }
/** A TRMNL device that asked for a key and is not in the settings. */
export type Stranger = { mac: string, at: number }
type Answer = { code: number, type: string, body: string | Buffer, more?: Record<string, string | number> }

export const holds = (key: Buffer, said: unknown) =>
  typeof said === 'string' && /^[0-9a-f]{64}$/i.test(said) && timingSafeEqual(Buffer.from(said, 'hex'), key)

/** What a device writes about itself, safe to show: without keys, on one line each. */
const LOGS = v.object({ logs: v.array(v.object({ message: v.optional(v.unknown()) })) })
const readLog = (body: string) => {
  const told = readOr(LOGS, body, null)
  return told?.logs.slice(0, 20).map(({ message }) => JSON.stringify(String(message).replace(/[0-9a-f]{64}/gi, '...').slice(0, 300))) ?? ['something that is not a log']
}

const hearsFingers = ({ panel }: FetchingScreen) => panel.touch !== 'none'
/** Of the picture, which lies as the glass does. */
const sizeOf = ({ panel: { width, height }, turn }: FetchingScreen) => (turn % 180 ? { width: height, height: width } : { width, height })
/** For the browser of an e-reader, which can be very old. Its key only opens this screen. */
const glassPage = (screen: FetchingScreen) => {
  const [{ width, height }, key] = [sizeOf(screen), screen.key.toString('hex')]
  return `<!doctype html>
<meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Aplat</title>
<style>body{margin:0;background:#fff}img{display:block;width:100%}</style>
<img id="glass" alt="">
<script>
var glass = document.getElementById('glass'), isBusy = false
function load(more) { glass.src = 'picture.png?key=${key}' + more }
// The first picture can take a moment.
glass.onerror = function () { setTimeout(function () { load('&at=' + new Date().getTime()) }, ${AGAIN * 1000}) }
load('')
glass.onclick = function (event) {
  if (isBusy) return
  isBusy = true
  var box = glass.getBoundingClientRect()
  var x = Math.floor((event.clientX - box.left) / (box.right - box.left) * ${width}), y = Math.floor((event.clientY - box.top) / (box.bottom - box.top) * ${height})
  var request = new XMLHttpRequest()
  request.open('POST', 'press?key=${key}&x=' + x + '&y=' + y, true)
  request.onreadystatechange = function () {
    if (request.readyState !== 4) return
    isBusy = false
    if (request.status === 200) load('&name=' + request.responseText)
  }
  request.send(null)
}
</script>
`
}
const ONLY_ITSELF = "default-src 'none'; img-src 'self'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"

const openPicture = (screen: FetchingScreen, lastSeen: Date | null = null) => {
  const { panel, turn, battery } = screen
  let seen = lastSeen
  let last: { name: string, image: Buffer } | null = null
  return {
    ...screen,
    seen: (): Seen | null => seen && { at: seen, volts: battery.state().volts },
    last: () => last,
    hear: (headers: IncomingHttpHeaders) => {
      const volts = Number(headers['battery-voltage'])
      seen = new Date()
      if (!(volts > 0 && volts < 100)) return
      battery.hear({ power: headers['battery-charging'] === '1' ? 'charging' : headers['usb-connected'] === 'true' ? 'usb' : 'battery', volts })
    },
    /** Null when there is nothing worth showing yet. */
    draw: async () => {
      const page = await screen.capture()
      if (page?.colours.length !== panel.width * panel.height * 4) return null
      const { size, bits, pixels } = inShades(panel, turn, page.colours)
      if (page.isFresh && isEmpty(pixels)) return null
      const image = png(size, pixels, bits)
      last = { name: createHash('sha256').update(image).digest('hex').slice(0, 16), image }
      return last
    },
  }
}

/** Tells which key was used without showing it. Another device or a new key is another one. */
const markOf = ({ mac, key }: FetchingScreen) => createHash('sha256').update(`${mac} `).update(key).digest('hex')

const json = (body: object): Answer => ({ code: 200, type: 'application/json', body: JSON.stringify(body) })
const notYet: Answer = { code: 503, type: 'text/plain', body: 'The page is still loading.\n', more: { 'retry-after': AGAIN, refresh: AGAIN } }

/** For screens that wake now and then and fetch a picture: a TRMNL device, or anything that can show an address. */
export const openPictures = (screens: readonly FetchingScreen[], log: (who: string, text: string) => void, { all, keep }: UsedKeys) => {
  let pictures: readonly ReturnType<typeof openPicture>[] = screens.map((one) => openPicture(one))
  /** One whose shape changes is taken away and comes back, and was seen all the same. */
  let taken: ReturnType<typeof openPicture> | undefined
  let used = all
  let strangers: readonly Stranger[] = []
  let addresses: readonly { screen: string, code: string, until: number }[] = []
  const soon = () => Date.now() + FEW_MINUTES

  const use = async (picture: ReturnType<typeof openPicture>, headers: IncomingHttpHeaders) => {
    picture.hear(headers)
    if (!picture.mac || used.includes(markOf(picture))) return
    used = [...used, markOf(picture)]
    await keep(used).catch(({ message }) => log(picture.id, `Nobody will remember that this key was used: ${message}`))
  }

  /** Anyone can claim to have an address, so the key is only given until a device uses it. */
  const setUp = (mac: string): Answer | null => {
    const picture = pictures.find((one) => one.mac === mac)
    if (picture && !used.includes(markOf(picture))) {
      log(picture.id, 'The device got its key')
      return json({ status: 200, api_key: picture.key.toString('hex'), friendly_id: picture.id, is_paired: true })
    }
    if (picture) log(picture.id, 'The device asks for its key again. To allow that, give its screen a new key')
    else if (/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac)) {
      if (!strangers.some((one) => one.mac === mac)) log('server', `A device wants to be set up. If it is yours, add "mac": "${mac}" to its screen`)
      strangers = [...strangers.filter((one) => one.mac !== mac), { mac, at: Date.now() }].slice(-5)
    }
    return null
  }

  /** The name of the picture that a press leads to. */
  const pressed = async (picture: ReturnType<typeof openPicture>, at: { x: number, y: number }) => {
    const before = picture.last()?.name
    await picture.press(at)
    const end = Date.now() + MOST_FOR_PRESS
    for (let last = before; ;) {
      await wait(LOOK_AGAIN)
      const name = (await picture.draw())?.name
      if (Date.now() > end || (name && name !== before && name === last)) return name ?? before
      last = name
    }
  }

  return {
    put: (screen: FetchingScreen) => {
      const seen = taken?.id === screen.id && taken.key.equals(screen.key) ? taken.seen()?.at : null
      pictures = [...pictures.filter(({ id }) => id !== screen.id), openPicture(screen, seen)]
    },
    take: (id: string) => {
      taken = pictures.find((one) => one.id === id)
      pictures = pictures.filter((one) => one.id !== id)
    },
    strangers: () => strangers.filter(({ mac, at }) => at > Date.now() - FEW_MINUTES && !pictures.some((one) => one.mac === mac)).map(({ mac }) => mac),
    /** The path of a short address that leads a browser to the picture of this screen, for a few minutes. */
    invite: (screen: string) => {
      const known = addresses.find((one) => one.screen === screen && one.until > Date.now())
      const code = known?.code ?? Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('')
      addresses = [...addresses.filter((one) => one.screen !== screen && one.until > Date.now()), { screen, code, until: soon() }]
      return `/${code}`
    },
    /** When a device last asked for something, and its battery. Null when it never did. */
    seen: (id: string) => pictures.find((one) => one.id === id)?.seen() ?? null,
    /** Null when the request is not for us, or has no right to an answer. */
    answer: async (request: IncomingMessage): Promise<Answer | null> => {
      const { method, headers } = request
      const url = URL.parse(request.url ?? '', 'http://screen')
      const route = `${method} ${url?.pathname}`
      if (route === 'GET /api/setup') return setUp(String(headers.id).toUpperCase())

      const invited = method === 'GET' && addresses.find(({ code, until }) => url?.pathname.toLowerCase() === `/${code}` && until > Date.now())
      const guest = invited && pictures.find(({ id }) => id === invited.screen)
      if (guest) return { code: 302, type: 'text/plain', body: '', more: { location: `/screens/${guest.id}/${hearsFingers(guest) ? 'glass' : 'picture.png'}?key=${guest.key.toString('hex')}` } }

      const token = headers['access-token'] ?? url?.searchParams.get('key')
      const picture = pictures.find(({ key }) => holds(key, token))
      if (!picture) return null
      if (route === 'GET /api/display') {
        await use(picture, headers)
        const drawn = await picture.draw()
        if (!drawn) return notYet
        // The device keeps pictures by `filename` and does not fetch one that it has.
        return json({ status: 0, image_url: `http://${headers.host}/screens/${picture.id}/picture.png?name=${drawn.name}`, filename: drawn.name, refresh_rate: picture.every * 60 })
      }
      // Someone can say later that it has touch, or has not. Its browser stays open, and comes by here with the next picture.
      const isPage = headers.accept?.includes('text/html')
      if (route === `GET /screens/${picture.id}/glass`) {
        if (!hearsFingers(picture)) return { code: 302, type: 'text/plain', body: '', more: { location: `picture.png${url!.search}` } }
        return { code: 200, type: 'text/html; charset=utf-8', body: glassPage(picture), more: { refresh: picture.every * 60, 'content-security-policy': ONLY_ITSELF, 'referrer-policy': 'no-referrer' } }
      }
      if (route === `POST /screens/${picture.id}/press`) {
        const [x, y] = ['x', 'y'].map((name) => Number(url?.searchParams.get(name) || NaN))
        const { width, height } = sizeOf(picture)
        const isOn = Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < width && y < height
        if (!hearsFingers(picture) || !isOn) return { code: 400, type: 'text/plain', body: 'Not on the glass\n' }
        await use(picture, headers)
        const name = await pressed(picture, { x, y })
        return name ? { code: 200, type: 'text/plain', body: name } : notYet
      }
      if (route === `GET /screens/${picture.id}/picture.png`) {
        if (isPage && url?.searchParams.has('key') && hearsFingers(picture)) return { code: 302, type: 'text/plain', body: '', more: { location: `glass${url.search}` } }
        await use(picture, headers)
        const last = picture.last()
        const drawn = last && url?.searchParams.get('name') === last.name ? last : await picture.draw()
        return drawn ? { code: 200, type: 'image/png', body: drawn.image, more: { refresh: picture.every * 60 } } : notYet
      }
      if (route === 'POST /api/log') {
        if (!(Number(headers['content-length']) <= MOST_FOR_LOG)) return { code: 413, type: 'text/plain', body: 'Too long\n' }
        await use(picture, headers)
        for (const line of readLog(await text(request))) log(picture.id, `The device writes: ${line}`)
        return { code: 200, type: 'text/plain', body: 'Done\n' }
      }
      return null
    },
  }
}
