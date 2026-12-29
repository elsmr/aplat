/** A plain page around the installer, to try it and to copy from. Another page draws it for people. */
import { NOT_IN_THE_LIST, REACHED, Stuck, WAY_BACK, askAplat, choose, connectBy, greet, install, look, ways } from './src/install.ts'
import type { Cable, Found, Given, Network, Reached, Step, Tell, Way, Wifi } from './src/install.ts'

const STEPS: Record<Step, string> = {
  find: 'Looking at the screen',
  copy: 'Copying its old settings',
  write: 'Putting Aplat on it. Leave the cable in',
  start: 'Starting it',
  join: 'Joining your Wi-Fi',
  reach: 'Looking for Aplat',
}
const WIFI_TROUBLES: readonly (Reached | null)[] = ['no-wifi', 'not-found', 'security', 'password', 'no-address']
/** After an installation the screen needs a moment before it answers. */
const HELLOS_AFTER_START = 12
const OTHER = 'Another name'
const $ = <Kind extends HTMLElement>(id: string) => document.getElementById(id) as Kind
const form = $<HTMLFormElement>('form')
const wifiForm = $<HTMLFormElement>('wifi')
const field = (of: HTMLFormElement, name: string) => of.elements.namedItem(name) as HTMLInputElement

const say = (step: string, next = '') => { $('step').textContent = [step, next].filter(Boolean).join(' ') }
const anchor = (words: string, address: string) => Object.assign(document.createElement('a'), { textContent: words, href: address, rel: 'noreferrer' })

let isBusy = false
let port: SerialPort | null = null
let found: Found | null = null
let given: Given | null = null
/** Null when the software on the screen does not speak over the cable. */
let cable: Cable | null = null
let hasWifi = false

/** One thing at a time to do for the person. */
const show = (...ids: ('choose' | 'again' | 'form' | 'wifi' | 'keeps-looking')[]) => {
  for (const id of ['choose', 'again', 'form', 'wifi', 'keeps-looking'] as const) $(id).hidden = !ids.includes(id)
}
const showWords = (words: readonly [string, string] | null) => {
  $('said').hidden = !words
  $('said').querySelector('b')!.textContent = words?.[0] ?? ''
  $('said').querySelector('span')!.textContent = words?.[1] ?? ''
}
const hangUp = async () => {
  const last = cable
  cable = null
  await last?.close()
}

const tell: Tell = ({ step, done }) => {
  say(`${STEPS[step]} …`)
  $<HTMLProgressElement>('progress').value = done
}

/** One piece of work at a time, with its progress and what to do when it does not go on. */
const during = async (work: () => Promise<void>) => {
  if (isBusy) return
  isBusy = true
  const buttons = [...document.querySelectorAll('button')]
  for (const button of buttons) button.disabled = true
  $('stuck').textContent = ''
  showWords(null)
  $('help').hidden = true
  $('progress').hidden = false
  try {
    await work()
  } catch (error) {
    say('')
    const { say: is, next, why } = error instanceof Stuck ? error : { say: 'Something went wrong here.', next: 'Load this page again.', why: null }
    $('stuck').textContent = `${is} ${next}`
    $('help').hidden = why !== 'not-chosen'
    $('other-way').hidden = why !== 'not-chosen' || ways().length < 2
    if (why === 'cut-off') await hangUp()
    if (why === 'not-kept') show('again')
    /** The way out of everything but a slip of the pen. */
    if (why !== 'unsure' && why !== 'wifi-name' && why !== 'wifi-password') $('choose').hidden = false
  } finally {
    isBusy = false
    $('progress').hidden = true
    for (const button of buttons) button.disabled = false
  }
}

const strength = (dbm: number) => (dbm >= -60 ? 'strong' : dbm >= -75 ? 'good' : 'weak')
const showNetworks = (networks: readonly Network[]) => {
  const rows = [...networks, null].map((network) => {
    const choice = Object.assign(document.createElement('input'), { type: 'radio', name: 'network', value: network?.name ?? '', disabled: network?.canJoin === false, required: true })
    choice.onchange = () => { $('other').hidden = !!network }
    const note = document.createElement('span')
    note.textContent = !network ? '' : network.canJoin ? strength(network.dbm) : 'needs WPA2 in the router'
    const row = document.createElement('label')
    row.append(choice, network?.name ?? OTHER, note)
    return row
  })
  $('networks').replaceChildren(...rows)
  $('networks').hidden = !networks.length
  $('other').hidden = !!networks.length
  if (!networks.length) rows[0].querySelector('input')!.checked = true
}
const askForWifi = async () => {
  if (!cable) showNetworks([])
  else {
    say('Looking for networks …')
    showNetworks(await cable.networks((done) => { $<HTMLProgressElement>('progress').value = done }))
  }
  $('look').hidden = !cable
  say('')
  show('wifi')
}

/** Says how it ended, and what is left to do. */
const end = async (reached: Reached | null) => {
  say('')
  if (reached === null || WIFI_TROUBLES.includes(reached)) {
    cable ??= (await greet(port!, HELLOS_AFTER_START))?.cable ?? null
    if (reached !== null) showWords(REACHED[reached])
    if ($('wifi').hidden) return askForWifi()
    return
  }
  showWords(REACHED[reached])
  if (reached === 'server') {
    await hangUp()
    show()
  } else show('keeps-looking')
}
const join = (wifi?: Wifi) => during(async () => {
  cable ??= (await greet(port!, HELLOS_AFTER_START))?.cable ?? null
  if (!cable) throw new Stuck('silent')
  await end(await connectBy(cable, { link: given!, wifi }, tell))
})

const lookInside = async () => {
  await hangUp()
  found = await look(port!, tell)
  $('found').textContent = found.runs === 'aplat' ? 'This puts the newest Aplat on the screen.' : 'This is a reTerminal E1003. Aplat takes the place of what is on it now.'
  $('save').hidden = found.runs === 'aplat' || found.runs === 'half'
  $('sure').hidden = found.runs !== 'unknown'
  $('known').hidden = !found.wifi
  $('name').textContent = found.wifi
  say('')
  show('form')
}

const connect = (way: Way) => during(async () => {
  const pretend = import.meta.env.DEV && new URLSearchParams(location.search).has('pretend')
  await hangUp()
  port = pretend ? (await import('./test/pretend-in-page.ts')).pretendPort() : await choose(way)
  tell({ step: 'find', done: 0 })
  const met = await greet(port)
  if (!met) return lookInside()
  cable = met.cable
  hasWifi = met.ready === 'set'
  say('')
  show('again')
})

const putOn = (wifi?: Wifi | null) => during(async () => {
  const answer = await fetch(`./firmware/${given!.version}.bin`)
  if (!answer.ok) throw new Stuck('image')
  const { reached } = await install(port!, { image: await answer.bytes(), found: found!, wifi, link: given!, isSure: field(form, 'isSure').checked }, tell)
  show()
  await end(reached)
})

/** Only when the person asks for it, because the file has the password of the Wi-Fi in it. */
$('save').onclick = () => {
  const { copy, mac } = found!
  const address = URL.createObjectURL(new Blob([new Uint8Array(copy)]))
  Object.assign(document.createElement('a'), { href: address, download: `old-settings-${mac.replaceAll(':', '')}.bin` }).click()
  setTimeout(() => URL.revokeObjectURL(address), 60_000)
}

form.onsubmit = (event) => {
  event.preventDefault()
  void putOn(field(form, 'wantsOther').checked ? null : undefined)
}
wifiForm.onsubmit = (event) => {
  event.preventDefault()
  const wifi = { name: field(wifiForm, 'network').value || field(wifiForm, 'other').value, password: field(wifiForm, 'password').value }
  void (cable ? join(wifi) : putOn(wifi))
}

$('connect').onclick = () => connect('serial')
$('other-way').onclick = () => connect('usb')
$('join').onclick = () => (hasWifi ? join() : during(() => end(null)))
$('retry').onclick = () => join()
$('renew').onclick = () => during(lookInside)
$('look').onclick = () => during(askForWifi)
addEventListener('beforeunload', (event) => { if (isBusy) event.preventDefault() })

$('help').append(...NOT_IN_THE_LIST.map((one) => {
  const row = document.createElement('li')
  row.append(`${one.when}: ${one.next} `, ...('link' in one ? [anchor('How', one.link)] : []))
  return row
}))
$('back').append(`${WAY_BACK.say} `, anchor('Their page', WAY_BACK.link))
$<HTMLButtonElement>('connect').disabled = true
void during(async () => {
  if (!ways().length && !import.meta.env.DEV) throw new Stuck('no-browser')
  given = await askAplat()
  $('server').textContent = given ? `The screen will talk to Aplat at ${given.server}.` : 'Open your Aplat and press "Add a screen". It opens this page and tells it what the screen has to know.'
}).then(() => { $<HTMLButtonElement>('connect').disabled = !given })
