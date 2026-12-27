/** A plain page around the installer, to try it and to copy from. Another page draws it for people. */
import { NOT_IN_THE_LIST, REACHED, Stuck, WAY_BACK, askAplat, choose, install, look, ways } from './src/install.ts'
import type { Found, Given, Step, Tell, Way } from './src/install.ts'

const STEPS: Record<Step, string> = {
  find: 'Looking at the screen',
  copy: 'Copying its old settings',
  write: 'Putting Aplat on it. Leave the cable in',
  start: 'Starting it',
  join: 'Joining your Wi-Fi',
}
const $ = <Kind extends HTMLElement>(id: string) => document.getElementById(id) as Kind
const form = $<HTMLFormElement>('form')
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement

const say = (step: string, next = '') => { $('step').textContent = [step, next].filter(Boolean).join(' ') }
const anchor = (words: string, address: string) => Object.assign(document.createElement('a'), { textContent: words, href: address, rel: 'noreferrer' })

let isBusy = false
let port: SerialPort | null = null
let found: Found | null = null
let given: Given | null = null

const askForWifi = (isAsked: boolean) => {
  $('known').hidden = isAsked
  const ask = $<HTMLFieldSetElement>('ask')
  ask.hidden = ask.disabled = !isAsked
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
  } finally {
    isBusy = false
    $('progress').hidden = true
    for (const button of buttons) button.disabled = false
  }
}

const connect = (way: Way) => during(async () => {
  const pretend = import.meta.env.DEV && new URLSearchParams(location.search).has('pretend')
  port = pretend ? (await import('./test/pretend-in-page.ts')).pretendPort() : await choose(way)
  found = await look(port, tell)
  $('found').textContent = found.runs === 'aplat' ? 'This screen has Aplat already. This puts the newest one on it.' : 'This is a reTerminal E1003. Aplat takes the place of what is on it now.'
  $('save').hidden = found.runs === 'aplat' || found.runs === 'half'
  $('sure').hidden = found.runs !== 'unknown'
  $('wifi').textContent = found.wifi
  askForWifi(!found.wifi)
  form.hidden = false
  say('')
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
  void during(async () => {
    const answer = await fetch(`./firmware/${given!.version}.bin`)
    if (!answer.ok) throw new Stuck('image')
    const { reached } = await install(port!, {
      image: await answer.bytes(),
      found: found!,
      wifi: $('ask').hidden ? undefined : { name: field('wifi').value, password: field('password').value },
      link: given!,
      isSure: field('isSure').checked,
    }, tell)
    say(REACHED[reached][0], REACHED[reached][1])
    const isWifiWrong = reached === 'no-wifi'
    form.hidden = !isWifiWrong
    if (isWifiWrong) askForWifi(true)
  })
}

$('connect').onclick = () => connect('serial')
$('other-way').onclick = () => connect('usb')
$('another').onclick = () => askForWifi(true)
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
