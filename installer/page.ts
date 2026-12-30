/** The page around the installer. One thing leads on each step: the title says what is true, and the black button is what to do. */
import { NOT_IN_THE_LIST, REACHED, Stuck, WAY_BACK, askAplat, choose, connectBy, greet, install, knownPort, look, ways } from './src/install.ts'
import type { Cable, Found, Given, Network, Reached, Step, Tell, Way, Wifi } from './src/install.ts'

const STEPS: Record<Step, readonly [title: string, text?: string]> = {
  find: ['Looking at the screen'],
  copy: ['Copying its old settings', 'So that it keeps its Wi-Fi.'],
  write: ['Putting Aplat on it', 'Leave the cable in.'],
  start: ['Starting it'],
  join: ['Joining your Wi-Fi'],
  reach: ['Looking for Aplat', 'This can take a minute.'],
}
const CONNECT = ['Connect your screen', 'Plug it into this computer, slide the switch on its back to ON and press the green button on top.'] as const
const WIFI_TROUBLES: readonly (Reached | null)[] = ['no-wifi', 'not-found', 'security', 'password', 'no-address']
/** After an installation the screen needs a moment before it answers. */
const HELLOS_AFTER_START = 12
const OTHER = 'Another name'
const $ = <Kind extends HTMLElement>(id: string) => document.getElementById(id) as Kind
const form = $<HTMLFormElement>('form')
const wifiForm = $<HTMLFormElement>('wifi')
const field = (of: HTMLFormElement, name: string) => of.elements.namedItem(name) as HTMLInputElement

type Speaker = 'page' | 'screen' | 'trouble'
const SPEAKERS: Record<Speaker, string> = { page: '', screen: 'The screen says', trouble: 'This did not work' }
const lead = ([title, text = '']: readonly [title: string, text?: string], speaker: Speaker = 'page') => {
  $('speaker').textContent = SPEAKERS[speaker]
  $('title').textContent = title
  $('text').textContent = text
  $('lead').classList.toggle('failed', speaker === 'trouble')
}
const anchor = (words: string, address: string) => Object.assign(document.createElement('a'), { textContent: words, href: address, rel: 'noreferrer' })

let isBusy = false
let port: SerialPort | null = null
let found: Found | null = null
let given: Given | null = null
/** Null when the software on the screen does not speak over the cable. */
let cable: Cable | null = null
let hasWifi = false

const PARTS = ['choose', 'again', 'form', 'wifi', 'end'] as const
const show = (...ids: (typeof PARTS)[number][]) => {
  for (const id of PARTS) $(id).hidden = !ids.includes(id)
}
/** The one that opened this page. It can be closed in the meantime. */
const aplat = () => { const opener: Window | null = window.opener; return opener && !opener.closed ? opener : null }
const hangUp = async () => {
  const last = cable
  cable = null
  await last?.close()
}

const work = (title: readonly [title: string, text?: string], done: number) => {
  if ($('title').textContent !== title[0]) lead(title)
  document.body.classList.add('busy')
  $('work').hidden = false
  $<HTMLProgressElement>('progress').value = done
}
const tell: Tell = ({ step, done }) => work(STEPS[step], done)

/** One piece of work at a time, with its progress and what to do when it does not go on. */
const during = async (does: () => Promise<void>) => {
  if (isBusy) return
  isBusy = true
  const buttons = [...document.querySelectorAll('button')]
  for (const button of buttons) button.disabled = true
  $('help').hidden = true
  try {
    await does()
  } catch (error) {
    const { say, next, why } = error instanceof Stuck ? error : { say: 'Something went wrong here.', next: 'Load this page again.', why: null }
    lead([say, next], 'trouble')
    $('help').hidden = why !== 'not-chosen'
    $('other-way').hidden = why !== 'not-chosen' || ways().length < 2
    if (why === 'cut-off') await hangUp()
    if (why === 'not-kept') show('again')
    /** The way out of everything but a slip of the pen. */
    else if (why !== 'unsure' && why !== 'wifi-name' && why !== 'wifi-password') show('choose')
  } finally {
    isBusy = false
    document.body.classList.remove('busy')
    $('work').hidden = true
    for (const button of buttons) button.disabled = false
    $('title').focus()
  }
}

const strength = (dbm: number) => (dbm >= -60 ? 'strong' : dbm >= -75 ? 'good' : 'weak')
const showNetworks = (networks: readonly Network[]) => {
  const rows = [...networks, null].map((network) => {
    const choice = Object.assign(document.createElement('input'), { type: 'radio', name: 'network', value: network?.name ?? '', disabled: network?.canJoin === false, required: true })
    choice.onchange = () => { $('other').hidden = !!network }
    const note = Object.assign(document.createElement('span'), { className: 'quiet' })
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
  else showNetworks(await cable.networks((done) => work(['Looking for networks', 'The screen says which ones it hears.'], done)))
  $('look').hidden = !cable
  show('wifi')
}

/** Says how it ended, and what is left to do. */
const end = async (reached: Reached | null) => {
  if (reached === null || WIFI_TROUBLES.includes(reached)) {
    cable ??= (await greet(port!, HELLOS_AFTER_START))?.cable ?? null
    if ($('wifi').hidden) await askForWifi()
    return reached === null ? lead(['Which Wi-Fi?']) : lead(REACHED[reached], 'screen')
  }
  const isGood = reached === 'server'
  if (isGood) await hangUp()
  const [title, next] = REACHED[reached]
  lead(reached === 'no-server' ? [title, `${next} The screen keeps looking by itself, also without the cable.`] : [title, next], isGood ? 'page' : 'screen')
  $('picture').hidden = !isGood
  $('retry').hidden = isGood
  $('back').hidden = !aplat()
  const isBackFirst = reached !== 'no-server' && aplat() !== null
  $('back').classList.toggle('main', isBackFirst)
  $('retry').classList.toggle('main', !isBackFirst)
  $('back').parentElement!.prepend($(isBackFirst ? 'back' : 'retry'))
  show('end')
}
const join = (wifi?: Wifi) => during(async () => {
  cable ??= (await greet(port!, HELLOS_AFTER_START))?.cable ?? null
  if (!cable) throw new Stuck('silent')
  await end(await connectBy(cable, { link: given!, wifi }, tell))
})

const lookInside = async () => {
  await hangUp()
  found = await look(port!, tell)
  const isOurs = found.runs === 'aplat' || found.runs === 'half'
  lead(isOurs ? ['Put the newest Aplat on it'] : ['Put Aplat on this screen', `Aplat takes the place of what is on it now.${found.wifi ? ` It keeps its Wi-Fi, ${found.wifi}.` : ''}`])
  if (found.runs === 'unknown') lead(['Is this a reTerminal E1003?', 'It does not say which screen it is. Aplat only works on that one.'])
  $('save').hidden = isOurs
  $('sure').hidden = found.runs !== 'unknown'
  $('known').hidden = !found.wifi
  show('form')
}

const connectTo = (find: () => Promise<SerialPort>) => during(async () => {
  await hangUp()
  port = await find()
  tell({ step: 'find', done: 0 })
  const met = await greet(port)
  if (!met) return lookInside()
  cable = met.cable
  hasWifi = met.ready === 'set'
  lead(['This screen has Aplat already', 'It only has to know yours.'])
  show('again')
})
const isPretend = import.meta.env.DEV && new URLSearchParams(location.search).has('pretend')
const connect = (way: Way) => connectTo(async () => (isPretend ? (await import('./test/pretend-in-page.ts')).pretendPort() : choose(way)))
/** Without a press, when the page waits for a choice and there is only one to make. */
const goOn = async () => {
  const known = isPretend ? null : await knownPort()
  if (known && given && !isBusy && !$('choose').hidden) await connectTo(async () => known)
}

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
$('look').onclick = () => during(async () => {
  await askForWifi()
  lead(['Which Wi-Fi?'])
})
/** A page that another one opened may close itself, and the browser then shows that one. */
$('back').onclick = () => {
  aplat()?.focus()
  close()
}
addEventListener('beforeunload', (event) => { if (isBusy) event.preventDefault() })

$('help').append(...NOT_IN_THE_LIST.map((one) => {
  const row = document.createElement('li')
  row.append(Object.assign(document.createElement('b'), { textContent: one.when }), `${one.next} `, ...('link' in one ? [anchor('How', one.link)] : []))
  return row
}))
$('way-back').append(`${WAY_BACK.say} `, anchor('Their page', WAY_BACK.link))
await during(async () => {
  if (!ways().length && !import.meta.env.DEV) throw new Stuck('no-browser')
  given = await askAplat()
  if (!given) return lead(['Open your Aplat first', 'Press “Add a screen” there. It opens this page and tells it what the screen has to know.'])
  $('server').textContent = `The screen will talk to Aplat at ${given.server}.`
  lead(CONNECT)
  show('choose')
})
if (ways().includes('serial')) navigator.serial.addEventListener('connect', goOn)
await goOn()
