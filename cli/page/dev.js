import { openDevice } from '/aplat/emulator/canvas.js'
import { canDraw, drawPage } from './draw.js'
import { filterPage } from './filter.js'
import { followPage, forGlass } from './glass.js'

/** Of the room: the paper is a light grey next to the white of a monitor, as it is next to a sheet of paper. */
const LIGHT = 1.73
/** In that light a white housing would be as white as the monitor, and the page would seem grey in it. */
const WHITE_HOUSING = [0.41, 0.41, 0.41]
/** The first is the real home, and only there for who did `aplat login`. All others are made up. */
const LIVE = 'live'
const STATES = { [LIVE]: 'Live', usual: 'Demo', empty: 'Demo, nothing in it', many: 'Demo, a lot', long: 'Demo, long words', away: 'Demo, apps away' }
const STILL = 1200
const MOST_FOR_STILL = 12_000
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const find = (id) => document.getElementById(id)

const asked = new URLSearchParams(location.search)
/** Only the glass, dot for dot and without anything around it: for `aplat dashboard picture`. */
const isPlain = asked.has('plain')
const about = async () => (await fetch('/aplat/about.json')).json()
const { devices, smallest, home, ...first } = await about()
const name = Object.hasOwn(devices, asked.get('screen')) ? asked.get('screen') : Object.keys(devices)[0]
const { [LIVE]: real, ...made } = STATES
const states = home ? { [LIVE]: real, ...made } : made
const state = Object.hasOwn(states, asked.get('state')) ? asked.get('state') : 'usual'
const isLive = state === LIVE
const device = devices[name]
const { width, height, dpi, shades, parts, listens } = device
const touch = parts.some(({ kind }) => kind === 'touch')

const choose = (id, all, chosen) => {
  const select = find(id)
  select.append(...Object.entries(all).map(([value, text]) => new Option(text, value, false, value === chosen)))
  select.onchange = () => {
    asked.set(id, select.value)
    location.search = asked
  }
}
choose('state', states, state)
choose('screen', Object.fromEntries(Object.entries(devices).map(([id, one]) => [id, one.name])), name)

let problems = []
/** The terminal shows it too, because an agent reads there. */
const send = (what) => fetch('/aplat/told', { method: 'POST', body: JSON.stringify({ ...what, screen: name, state: STATES[state] }) })
const add = (more) => {
  problems = [...new Set([...problems, ...more])]
  find('problems').textContent = problems.join('\n')
}
const tell = (problem) => {
  if (problems.includes(problem)) return
  add([problem])
  void send({ problems: [problem] })
}
const forget = () => {
  problems = []
  find('problems').textContent = ''
}
const entitle = ({ title, problem }) => {
  document.title = title
  document.querySelector('h1').textContent = title
  if (problem) tell(problem)
}

const drawing = isPlain ? null : await canDraw()
/** What `bridge.js` takes from here, for the page. `measure` comes from there. */
globalThis.forPage = {
  screen: { name: isLive ? 'aplat dev' : 'Demo', width, height, dpi, shades, touch, isLive: listens === 'always' }, state, isLive, now: asked.get('at') ?? undefined, tell, smallest: smallest[name],
  isShifted: drawing?.isShifted ?? false,
  changed: () => { changedAt = performance.now() },
  measure: null, turn: null, clean: null,
}
let changedAt = performance.now()

const frame = document.createElement('iframe')
frame.title = 'The dashboard'
if (!touch) frame.style.pointerEvents = 'none'
/** What someone does not see of the page: too small, cut off, not there. */
const look = async () => {
  const end = performance.now() + MOST_FOR_STILL
  const isStill = () => frame.contentDocument?.readyState === 'complete' && forPage.measure && performance.now() - changedAt > STILL
  while (!isStill() && performance.now() < end) await wait(50)
  await frame.contentDocument?.fonts.ready
  return { found: forPage.measure?.() ?? null, isRestless: !isStill() }
}
/** Ends with all that is wrong, in words. `aplat dashboard picture` waits for it. */
const lookAgain = async () => {
  add(await (await send(await look())).json())
  return problems
}

const parent = document.createElement('main')
document.body.append(parent)
document.documentElement.classList.toggle('plain', isPlain)
const MILLIMETRES = 25.4
/** Around the glass, for the bar on top too. */
const [BESIDE, ABOVE] = [24, 70]
/** How many pixels of this monitor one dot of the screen gets, so that nothing between them makes letters soft and gives photos a pattern. 0 when the glass is too large for that. */
const whole = Math.floor(Math.min((innerWidth - BESIDE) / (width / devicePixelRatio), (innerHeight - ABOVE - BESIDE) / (height / devicePixelRatio)))
/** The housing gets what is left. */
const housingFor = ({ top, left, ...frame }) => {
  if (!whole) return { ...frame, top, left }
  const mm = dpi * whole / MILLIMETRES / devicePixelRatio
  const [across, down] = [(innerWidth - BESIDE) / mm, (innerHeight - ABOVE) / mm]
  const [beside, above] = [Math.min(left, (across - width / dpi * MILLIMETRES) / 2), Math.min(top, (down - height / dpi * MILLIMETRES) / 2)]
  return { ...frame, left: beside, top: above, width: Math.min(frame.width - 2 * (left - beside), across), height: Math.min(frame.height - 2 * (top - above), down) }
}
const bare = { width: width / dpi * MILLIMETRES, height: height / dpi * MILLIMETRES, left: 0, top: 0, radius: 0, colour: [1, 1, 1] }
const frameOf = isPlain ? bare : housingFor({ ...device.frame, ...(device.housing === 'light' && { colour: WHITE_HOUSING }) })
const { canvas, change } = openDevice(parent, { ...forGlass(device), frame: frameOf }, {
  light: LIGHT, ...((isPlain || whole > 0) && { monitorDpi: isPlain ? dpi * devicePixelRatio : dpi * whole }),
  onButton: (button) => { if (button === 'green') forPage.clean(); else forPage.turn?.(button === 'left' ? -1 : 1) },
})
const glass = drawing && followPage(forGlass(device), change)
if (glass) drawPage(canvas, frame, device, glass.draw)
else filterPage(canvas, frame, device, { light: LIGHT, isPlain })
forPage.clean = () => glass?.clean()
frame.addEventListener('load', () => { globalThis.looked = lookAgain() })
entitle(first)

forPage.saved = async () => {
  forget()
  forPage.measure = null
  entitle(await about())
  frame.contentWindow.location.reload()
}
/** In Live the page hears it on the connection that it has: a browser opens only a few. */
forPage.watch = () => { new EventSource('/aplat/changes').onmessage = () => forPage.saved() }
if (!isLive) forPage.watch()
frame.src = '/'
