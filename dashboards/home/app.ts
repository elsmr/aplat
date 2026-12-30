import type { Battery, Message, Status } from '/kit/aplat.d.ts'
import { SAID_YES, changeOf, conditionOf, homeOf, inPlaces, isClose, isUnchanged, levelAt, levelsFor, readingsOf, reasonOf, valueOf, withClock, withWishes } from './things.ts'
import type { Light, News, Readings, Wish, Wishes } from './things.ts'
import { batteryMark, connectionMark, html, icon, leads, on, opens, overText, overTexts, plural, textOf, ticking } from './parts.ts'
import type { Timer } from './parts.ts'
import { VIEWS, answersOf } from './views.ts'
import type { App, Ask, Choices, Leaving, Says, View } from './views.ts'
import { dock, onlyRead } from './home.ts'
import { lightsOf } from './lights.ts'
import { newestLetter } from './screen.ts'
import './cat/cat.ts'

/** Neither is there when the page is opened by itself. */
const { home: given, aplat }: Partial<Pick<Window, 'home' | 'aplat'>> = window
/** What the groceries and the like are called at home, when that is another name than here. */
let names: Readonly<Record<string, string>> = {}
const atHome = (name: string) => names[name] ?? name
const source = given && { ...given, act: (name: string, what: string, value: unknown) => given.act(atHome(name), what, value), fresh: (name: string) => given.fresh?.(atHome(name)) }
/** The one page to show and nothing else, for a screen that keeps it. */
const asked = new URLSearchParams(location.search).get('page')
/** What someone chose for this page: what differs in each home. */
const choices: Choices = await fetch('choices.json').then((response) => (response.ok ? response.json() : {})).catch(() => ({}))

/** All at once, or the digits of a clock would come one picture later than the page. */
await Promise.allSettled([...document.fonts].map((font) => font.load()))

/** What the server keeps for this screen, also when it starts again. All of it is read once, before the first drawing. */
const KEPT = ['tiles', 'rooms', 'air', 'quiet', 'timers', 'cooking', 'digits']
const stored: Readonly<Record<string, any>> = Object.fromEntries(await Promise.all(KEPT.map(async (name) => [name, await aplat?.kept?.(name).catch(() => null) ?? null])))
/** An older or newer page may have kept it in another form. Then it is as if there is nothing. */
const kept = (name: string, isRight: (value: any) => boolean = () => true) => { try { return stored[name] !== null && isRight(stored[name]) ? stored[name] : null } catch { return null } }
const keep = (name: string, value: unknown) => aplat?.keep?.(name, value)?.catch(console.error)

const LEAVING = 60_000
/** Something needs a moment to tell what it did. Until then the page shows what was asked. */
const SETTLE = 1000
/** A lamp that brightens slowly says every level on the way, and heating tells it after seconds. One that never says what was asked shows after this what it has, and that it did not change. */
const SLOW_SETTLE = 6000
/** A valve on a battery only listens now and then. */
const HEAT_SETTLE = 30_000
/** Between two orders while a finger moves. More would be refused in a room with many lamps, and the last order is the one that counts. */
const SEND_EVERY = 300
/** After a finger lifts, for as long as it can still turn out to be one of a gesture. */
const SURE_AFTER = 60
/** For a lamp that nobody saw on before. */
const USUAL_LEVEL = 70
/** A timer that runs asks once more for so long. */
const ASKS = 5000
const PROBLEM_STAYS = 10_000
/** A timer that was over so long before the page started again is of no use to anyone. */
const OVER_FOR = 3_600_000
/** A first finger that turns out to be a gesture within this time did not mean the slider. */
const LATE = 500
/** In CSS pixels. Less can be a finger that rolls. */
const MOVED = 22
/** How far a key moves a slider. */
const KEY_STEP = 5
const START = 'Home'

type Levels = Readonly<Record<string, number>>
type ViewName = keyof typeof VIEWS
/** Where a finger was, and on which page. */
type Spot = { x: number, top: number, bottom: number, page: string | undefined }
type Late = readonly [key: string, wish: Wish]
type State = {
  problem: { title: string, reason: string, spot: Spot | null, end: number, late: readonly Late[] } | null
  stack: readonly string[], timers: readonly Timer[], asking: { end: number, until: number } | null, leaving: Leaving
} & { readonly [V in ViewName]: StateOf<V> }
type StateOf<V extends ViewName> = Parameters<typeof VIEWS[V]>[0]['my']

/** What was heard last, and what the page draws from, which waits for the minute. */
let newest: News = { things: {}, status: null, battery: null }
let drawn: News & { minute: number | null } = { ...newest, minute: null }
let readings: Readings = {}
/** What was asked and is not there yet: `{ value, before }` by the name of a light, by "list item", or by "thing field". */
let wishes: Wishes = {}
/** What each lamp had when it was last on. */
let lastLevels: Levels = {}
/** The messages for this screen, the newest first. */
let mail: readonly Message[] = []
let home = homeOf({}, new Date())
let condition = conditionOf(null, null, new Date())
/** Each view puts its own beside this, once there are any. */
let state = {
  /** What did not work and why, and where the finger was: `{ title, reason, spot, end, late }`. `spot` is null when that page is gone, and `late` are the wishes that nothing came of. */
  problem: null,
  /** Pages on top of Home, the last one is shown. A page is a name, or a name and what it is about: `Light:kitchen`. */
  stack: [],
  /** `{ end, minutes, name }`, and the `end` of the one that was asked to stop: that takes a second tap. */
  timers: (kept('timers', (timers: readonly Timer[]) => timers.every(({ end }) => Number.isFinite(end))) ?? []).filter(({ end }: Timer) => Date.now() - end < OVER_FOR), asking: null,
  /** `end` is when everything goes off, `before` the lamps as they were then. */
  leaving: null,
} as unknown as State

const between = (low: number, x: number, high: number) => Math.min(high, Math.max(low, x))
/** `Recipe:12` is the page `Recipe` about "12". */
const partsOf = (page: string): { name: string, about: string | undefined } => { const [name, ...about] = page.split(':'); return { name, about: about.join(':') || undefined } }
const viewOf = (name: string) => Object.values(made).find(({ pages }) => Object.hasOwn(pages, name))
const page = () => partsOf(state.stack.at(-1) ?? START)
const isOpenable = (address: string) => {
  const { name, about = '' } = partsOf(address)
  const view = viewOf(name)
  return view !== undefined && (view.pages[name].isThere?.(about) ?? true)
}
const isGone = () => state.leaving?.before != null

/** For so long after a touch someone is still there. The panel stays on for as long. */
const STAYS = 20_000
/** When someone last did something. A page that just started still gets its things one by one, so that counts too. */
let lastTouch = Date.now()
const isInUse = () => Date.now() - lastTouch < STAYS || Object.keys(wishes).length > 0 || state.problem !== null || (state.leaving !== null && !isGone())
const catchUp = () => { drawn = withClock(drawn, newest, readings, Date.now(), isInUse()) }

const isOver = ({ end }: Timer) => end <= Date.now()
const isAsking = ({ end }: Timer) => state.asking?.end === end && Date.now() < state.asking.until
const timerText = (timer: Timer) => (isOver(timer) ? overText(timer) : isAsking(timer) ? 'Stop?' : ticking(timer.end))
/** Every timer as a button that stops it, on any page. One that still runs asks first. */
const timerChips = () => { const texts = overTexts(state.timers); return state.timers.map((timer, i) => html`<button class="pill dark" ${on('stopTimer', timer.end, 'The timer did not stop')}>${icon('timer')}${isOver(timer) ? texts[i] : timerText(timer)}</button>`) }

const says = <S extends keyof Says>(view: S) => (made[view].says?.() ?? null) as Says[S]
/** None while someone wants it quiet. What is urgent covers the whole screen, and that is not up to a page. */
const mailNow = () => (says('screen').isQuiet ? [] : mail)
/** What wants attention on any page, the most important first. `hasTimers`: the page shows those itself. */
const notice = (hasTimers = false) => {
  const [timer] = hasTimers ? [] : state.timers
  if (timer && isOver(timer)) return html`<button class="note" ${on('stopTimer', timer.end, 'The timer did not stop')}>${icon('timer')}<span>${overText(timer)}</span>${icon('check')}</button>`
  return newestLetter(mailNow()) || (timer && html`<button class="note" ${leads('Clock')}>${icon('timer')}<span>${ticking(timer.end)}</span></button>`)
}
/** What is worth knowing of the screen now, in the same place on every page, and all of it in quick settings. Nothing when all is well. */
const corner = () => {
  const { name } = page()
  const { battery: power, connection } = condition
  const shows = <T extends { isWorth: boolean }>(what: string, one: T | null) => one && name !== what && (one.isWorth || name === 'Quick') ? one : null
  const [fan, charge] = [shows('Connection', connection), shows('Battery', power)]
  const marks = [...fan ? [['Connection', connectionMark(fan.state, 54)] as const] : [], ...charge ? [['Battery', batteryMark(charge, 42)] as const] : []]
  return marks.length > 0 && html`<div class="corner">${marks.map(([to, mark]) => html`<button ${opens(to)} aria-label="${to}">${mark}</button>`)}</div>`
}
/** What did not work, at the finger that asked for it. */
const problem = () => {
  if (!state.problem) return ''
  const { title, reason, spot } = state.problem
  const bubble = (look: string, style: string) => html`<button class="problem ${look}" data-problem="off" style="${style}">${icon('circle-alert', 72)}<span><b>${title}</b>${reason}</span></button>`
  if (!spot) return bubble('below', 'left:80px;top:220px')
  const { x, top, bottom } = spot
  const isBelow = top < 420
  const side = x < 936 ? `left:${between(80, x - 160, 900)}px` : `right:${between(80, 1872 - x - 160, 900)}px`
  return html`${bubble(isBelow ? 'below' : 'above', `${side};${isBelow ? `top:${bottom + 30}px` : `bottom:${1404 - top + 30}px`}`)}
    <i class="tip ${isBelow ? 'below' : 'above'}" style="left:${between(130, x, 1742) - 24}px;${isBelow ? `top:${bottom + 8}px` : `bottom:${1404 - top + 8}px`}"></i>`
}

/** A smaller screen than the page was made for has no touch and gets a new picture only now and then. */
const isOnlyRead = () => innerWidth < 1872 || innerHeight < 1404

const screen = document.querySelector('#screen')!
let shown = ''
/** Whether Home shows, as the server knows it. */
let told: boolean | null = null
let held: (Slide & { wishesAt: (level: number) => Levels, level: number | null, isSure: boolean, x: number, y: number }) | null = null
let isPressed = false

/** An `input` stays the same one, with what was typed, and the keyboard with it. */
const replace = (next: string) => {
  const typed = [...screen.querySelectorAll<HTMLInputElement>('input[name]')]
  const focused = document.activeElement
  screen.innerHTML = next
  typed.forEach((one) => screen.querySelector(`input[name="${CSS.escape(one.name)}"]`)?.replaceWith(one))
  typed.find((one) => one === focused)?.focus()
}
/** Draws only what differs, and never while a finger is on a button: a button that is replaced is not clicked. */
const draw = () => {
  if (isPressed && held === null) return
  catchUp()
  home = homeOf(withWishes(drawn.things, wishes), new Date(), { eatAt: choices.dinner, isCooking: says('food').isCooking, places: state.lights.places, calendars: choices.calendars?.map(({ id }) => id) })
  condition = conditionOf(drawn.status, drawn.battery, new Date())
  state = { ...state, stack: (asked ? [asked] : state.stack).filter(isOpenable) }
  heard.ask(Object.values(made).flatMap((view) => Object.values(view.asks?.() ?? {})))
  const { name, about = '' } = page()
  const own = viewOf(name)!.pages[name]
  const isStart = name === START
  const message = !isStart && !['Messages', 'Quiet', 'Quick'].includes(name) && notice(own.hasTimers)
  const bar = () => html`<header class="bar"><button data-back aria-label="${own.back?.[1] ?? 'Back'}">${icon(own.back?.[0] ?? 'arrow-left', 80)}</button><h2>${own.title?.(about) ?? name}</h2>${message}${(!message || own.keepsAside) && own.aside?.(about)}</header>`
  const next = textOf(isOnlyRead() ? onlyRead({ home, mail: mailNow(), battery: drawn.battery })
    : html`<div class="on-${name.toLowerCase()} ${asked ? 'kept' : ''}"><div class="page">${own.draw(about)}</div>${!isStart && bar()}${own.hasDock && dock(appOf.home)}${corner()}${problem()}</div>`)
  if (next !== shown) {
    replace(next)
    sayOnce()
    if (!isOnlyRead()) own.drawn?.(screen.querySelector('.page')!, about)
  }
  shown = next
  if (told !== isStart) aplat?.pages?.(1, isStart ? 0 : null, goHome)
  told = isStart
}
const goHome = () => {
  set({ stack: [] })
  freshen(START)
}
/** What is old since the same moment comes from the same app, and once is enough. */
const sayOnce = () => {
  const all = [...screen.querySelectorAll('.old')]
  all.filter(({ textContent: text }, i) => all.findIndex((other) => other.textContent === text) < i).forEach((one) => one.remove())
}
const set = (change: object) => { state = { ...state, ...change }; draw() }
/** Where the last finger landed, and how high the thing under it is. */
let touched = { x: 936, top: 1092, bottom: 1292 }
/** `error` is what the home said, `thing` what it was about. */
const failed = (title: string, error: string, thing: string, spot: Spot, late: readonly Late[] = []) => set({ problem: { title, reason: reasonOf(error, atHome(thing), newest.status), spot: spot.page === state.stack.at(-1) ? spot : null, end: Date.now() + PROBLEM_STAYS, late } })
const spotNow = (): Spot => ({ ...touched, page: state.stack.at(-1) })
/** What came of a wish, once the home had the time for it. */
type Asked = { late: Promise<Late | null> }
const lateOf = async (done: unknown) => (typeof done === 'object' && done !== null && 'late' in done ? (done as Asked).late : null)
/** Says at the finger what did not work, also when it was only a yes. */
const trying = async (work: () => unknown, title: string, thing = '') => {
  const spot = spotNow()
  try {
    const late = await lateOf(await work())
    if (late) failed(title, SAID_YES, thing, spot, [late])
  } catch (error) {
    console.error(error)
    failed(title, (error as Error).message, thing, spot)
  }
}

/**
 * Shows it at once and asks for it. Fails with the reason when nothing newer was asked meanwhile.
 * `late` in what it gives comes after `settle`: null, or the key and the wish when nothing came of it.
 */
const wish = async (key: string, value: unknown, ask: () => unknown, settle = SETTLE): Promise<Asked | undefined> => {
  const earlier = wishes[key] as Wish | undefined
  const one: { -readonly [K in keyof Wish]: Wish[K] } = { value, before: [valueOf(newest.things, key), ...(earlier ? [earlier.value, ...(earlier.before ?? [])] : [])].filter((each) => each !== undefined) }
  const drop = () => { if (wishes[key] === one) wishes = Object.fromEntries(Object.entries(wishes).filter(([other]) => other !== key)) }
  /** The newest last, because a group and its lamps can both be asked. */
  const { [key]: _, ...others } = wishes
  wishes = { ...others, [key]: one }
  draw()
  try {
    await ask()
    one.isDone = true
    return { late: new Promise((resolve) => {
      setTimeout(() => {
        const isLate = wishes[key] === one && isUnchanged(newest.things, key, one)
        drop()
        draw()
        resolve(isLate ? [key, one] : null)
      }, settle)
    }) }
  } catch (error) {
    const isNewest = wishes[key] === one
    drop()
    if (isNewest) throw error
  }
}
/** For heating, air and what plays. */
const act = async (name: string, what: string, value: unknown) => {
  const thing = newest.things[name]
  const change = changeOf(what, value, thing && 'state' in thing ? thing.state : undefined)
  const ask = () => source?.act(name, what, value)
  return change ? wish(`${name} ${change[0]}`, change[1], ask, thing?.kind === 'climate' ? HEAT_SETTLE : SLOW_SETTLE) : ask()
}
const isLevel = (name: string, level: number) => { const thing = newest.things[name]; return thing?.kind === 'light' && isClose(level, thing.level) }
/** Takes levels by the name of the lamp. `isSure` asks also for what the lamp has already, as far as we know. So does one that nobody heard of for a while. `who` is for the words when it fails. */
const dim = async (levels: Levels, isSure = false, who: string | null = null) => {
  const spot = spotNow()
  const changed = Object.keys(levels).map(home.lightNamed).filter(({ name, level, oldSince }) => (isSure || oldSince || levels[name] !== level || !isLevel(name, levels[name])))
  const asked = changed.map(({ name }) => wish(name, levels[name], () => source?.act(name, 'dim', levels[name]), SLOW_SETTLE))
  const title = (some: readonly Light[]) => `${some.length === 1 ? some[0].label : who && some.length === changed.length ? who : plural(some.length, 'lamp')} did not change`
  const answers = await Promise.allSettled(asked)
  const refused = answers.flatMap((one, i) => (one.status === 'rejected' ? [{ ...changed[i], error: one.reason.message }] : []))
  if (refused.length) failed(title(refused), refused[0].error, refused[0].name, spot)
  const late = (await Promise.all(answers.map((one) => (one.status === 'fulfilled' && one.value ? one.value.late : Promise.resolve(null))))).flatMap((one, i) => (one ? [{ ...changed[i], one }] : []))
  if (late.length) failed(title(late), SAID_YES, late[0].name, spot, late.map(({ one }) => one))
}
/** What they have this second, also when the page shows it only with the next minute. */
const levelsNow = (lamps: readonly Light[]): Levels => Object.fromEntries(lamps.map(({ name, level }) => { const thing = newest.things[name]; return [name, thing?.kind === 'light' && !(name in wishes) ? thing.level : level] }))
/** All off, or each as it was when it was last on. */
const turnOver = (target: string) => {
  const { levelOf, levelsAt, nameOf } = lightsOf(home)
  const usual = (name: string) => lastLevels[name] ?? (home.lightNamed(name).isDimmable ? USUAL_LEVEL : 100)
  return dim(levelOf(target) ? levelsAt(target, 0) : Object.fromEntries(Object.keys(levelsAt(target, 100)).map((name) => [name, usual(name)])), false, nameOf(target))
}
const dimTo = (target: string, level: number) => { const { levelsAt, nameOf } = lightsOf(home); return dim(levelsAt(target, level), true, nameOf(target)) }
const setMood = (name: string) => {
  const mood = home.moods.find((one) => one.name === name)
  if (!mood?.scene) return dim(mood?.levels ?? {})
  const { key } = mood.scene
  return trying(() => wish(key, new Date().toISOString(), () => source?.act(key, 'start', true), SLOW_SETTLE), `${name} did not start`, key)
}
const leave = (what: string) => {
  if (what === 'start') return set({ stack: [], leaving: state.leaving ?? { end: Date.now() + LEAVING, before: null } })
  if (what === 'now') {
    set({ leaving: { end: Date.now(), ...state.leaving, before: levelsNow(home.lamps) } })
    return dim({ ...levelsFor(home.lamps, 0), ...Object.fromEntries(home.groups.withOthers.map((name) => [name, 0])) })
  }
  const before = state.leaving?.before
  set({ leaving: null })
  if (before) void dim(before)
}

/** What someone sees there comes from an app that is only asked now and then, so it is asked again when someone looks. */
const LOOKS_AT: Readonly<Record<string, readonly string[]>> = { Home: ['meals'], Food: ['groceries', 'meals'], Groceries: ['groceries'], Plan: ['meals'] }
/** After so long without a finger, someone who touches the screen looks at it anew. */
const AWAY_FOR = 60_000
const freshen = (name: string) => LOOKS_AT[name]?.forEach((thing) => source?.fresh(thing))

const openPage = (address: string, below = state.stack) => {
  const { name, about = '' } = partsOf(address)
  if (below.at(-1) === address) return
  state = { ...state, problem: null, stack: name === START ? [] : [...below, address] }
  viewOf(name)?.pages[name].opened?.(about)
  freshen(name)
  draw()
}
/** The server rings when one is over, also while another page shows. Fails when it will not. */
const setTimers = (timers: readonly Timer[]) => {
  void keep('timers', timers.length ? timers : null)
  set({ timers, asking: null })
  return aplat?.ring?.(timers.map(({ end }) => end))
}
const back = () => {
  set({ problem: null, stack: state.stack.slice(0, -1) })
  freshen(page().name)
}
const addTimer = (minutes: number | string, name = '') => setTimers([...state.timers, { end: Date.now() + Number(minutes) * 60_000, minutes: Number(minutes), name }].toSorted((a, b) => a.end - b.end))
/** What a button does on every page, by the name in `data-do`. */
const does: Readonly<Record<string, (arg: string) => unknown>> = {
  setMood, leave, turnOver,
  go: (address: string) => openPage(address, []),
  dimTo: (arg) => { const [level, ...target] = arg.split(' '); return dimTo(target.join(' '), Number(level)) },
  addTimer: (minutes) => addTimer(minutes),
  stopTimer: (at) => {
    const end = Number(at)
    const timer = state.timers.find((one) => one.end === end)
    if (!timer) return
    if (isOver(timer) || isAsking(timer)) return setTimers(state.timers.filter((one) => one !== timer))
    set({ asking: { end, until: Date.now() + ASKS } })
  },
}
/** The view that shows goes before what every page has. */
const doIt = ({ do: name = '', arg = '', fails }: DOMStringMap) => {
  const view = viewOf(page().name)!
  const title = fails ?? 'That did not work'
  if (name !== 'act') return trying(() => (view.does?.[name] ?? does[name])(arg), title, view.thing)
  const [thing, what, value] = JSON.parse(arg)
  return trying(() => act(thing, what, value), title, thing)
}

/** What a sure gesture of two or more fingers does. Every one of them can also be done with a button. */
const gesture = ({ direction, fingers }: { direction: string, fingers: number }) => {
  /** The server goes Home then, from any page. */
  if (direction === 'up' && fingers === 3) return
  const isQuick = state.stack.at(-1) === 'Quick'
  if (direction === 'down' && !isQuick) return openPage('Quick')
  if (direction === 'left' && !state.stack.length) return openPage('Apps')
  if ((direction === 'up' && isQuick) || (direction === 'right' && state.stack.length)) back()
}
/** Two fingers never give a `pointerdown`. In the capture phase, so that whatever draws because of it knows. */
for (const what of ['fingers', 'gesture', 'hold', 'keydown', 'input']) addEventListener(what, () => { lastTouch = Date.now() }, true)
addEventListener('gesture', ({ detail }) => gesture(detail))

/** What stands under a large slider, by the first word in `data-slide`. `wishesFor` is what it shows and asks at each level, `now` is what they have. */
type Slider = {
  wishesFor: (target: string) => (level: number) => Levels, send: (key: string, level: number) => Promise<unknown> | undefined, end: (target: string, wishes: Levels) => unknown
  now: (target: string) => () => unknown
}
type Slide = { slide: string, target: string, kind: Slider }
const SLIDERS: Readonly<Record<string, Slider>> = {
  light: {
    /** From the home as it was before the finger: at 0 all lamps are off, and a finger that goes up again would light every one. */
    wishesFor: (target) => { const { levelsAt } = lightsOf(home); return (level) => levelsAt(target, level) },
    send: (name, level) => source?.act(name, 'dim', level), end: (target, levels) => dim(levels, true, lightsOf(home).nameOf(target)),
    now: (target) => { const levels = levelsNow(lightsOf(home).lampsOf(target)); return () => dim(levels, true) },
  },
  volume: {
    wishesFor: (name) => (level) => ({ [`${name} volume`]: level }), send: (key, level) => source?.act(key.split(' ')[0], 'volume', level),
    end: (name, { [`${name} volume`]: level }) => trying(() => act(name, 'volume', level), 'The volume did not change', name),
    now: (name) => { const volume = home.speakers.find((one) => one.name === name)?.volume; return () => act(name, 'volume', volume) },
  },
}
const slideOf = ({ dataset: { slide = '' } }: HTMLElement): Slide => { const { name, about = '' } = partsOf(slide); return { slide, target: about, kind: SLIDERS[name] } }
/** What a slider changed before it turned out that the finger was the first of a gesture. */
let undo: { at: number, restore: () => unknown, wishes: Wishes, isSent: boolean } | null = null
/** For the next order while a finger moves, and for the last one after it lifted. */
let sending: ReturnType<typeof setTimeout> | null = null
const stopSending = () => { if (sending) clearTimeout(sending); sending = null }
addEventListener('fingers', ({ detail }) => {
  if (detail.phase !== 'start') return
  held = null
  stopSending()
  if (undo && performance.now() - undo.at < LATE) {
    wishes = undo.wishes
    if (undo.isSent) undo.restore()
    else draw()
  }
  undo = null
})
/** Orders on the way may fail: the last one tells. */
const sendOnTheWay = () => {
  sending = null
  if (!held || held.level === null) return
  if (undo) undo = { ...undo, isSent: true }
  for (const [key, level] of Object.entries(held.wishesAt(held.level))) held.kind.send(key, level)?.catch(() => {})
}
const slideTo = (clientY: number) => {
  if (!held) return
  const line = screen.querySelector(`[data-slide="${CSS.escape(held.slide)}"]`)?.getBoundingClientRect()
  const level = line && levelAt(line.bottom - clientY, { left: 0, width: line.height })
  if (level === undefined || level === held.level) return
  held = { ...held, level }
  const wanted = Object.entries(held.wishesAt(level)).map(([key, value]) => [key, { value }] as const)
  // From those before the finger: a lamp that only switches is asked at both ends and not in between, and nothing would end that wish.
  wishes = Object.fromEntries([...Object.entries(undo?.wishes ?? wishes).filter(([key]) => !wanted.some(([other]) => other === key)), ...wanted])
  draw()
  sending ??= setTimeout(sendOnTheWay, SEND_EVERY)
}

/** Null for what is no element, like the document. */
const elementOf = ({ target }: Event) => (target instanceof HTMLElement || target instanceof SVGElement ? target : null)
document.addEventListener('hold', ({ detail }) => {
  isPressed = false
  openPage(detail)
})
document.addEventListener('pointerdown', (event) => {
  isPressed = true
  if (Date.now() - lastTouch > AWAY_FOR) freshen(page().name)
  lastTouch = Date.now()
  const thing = elementOf(event)?.closest('button, [data-slide], .field')
  if (thing) touched = { x: event.clientX, top: thing.getBoundingClientRect().top, bottom: Math.min(thing.getBoundingClientRect().bottom, 1200) }
  const slide = elementOf(event)?.closest<HTMLElement>('[data-slide]')
  if (!slide) return
  event.preventDefault()
  touched = { x: event.clientX, top: event.clientY - 20, bottom: event.clientY + 20 }
  const { kind, target, ...rest } = slideOf(slide)
  held = { ...rest, kind, target, wishesAt: kind.wishesFor(target), level: null, isSure: false, x: event.clientX, y: event.clientY }
  undo = { at: performance.now(), restore: held.kind.now(held.target), wishes, isSent: false }
})
document.addEventListener('pointermove', ({ clientX, clientY }) => {
  if (!held || (!held.isSure && Math.hypot(clientX - held.x, clientY - held.y) < MOVED)) return
  held = { ...held, isSure: true }
  slideTo(clientY)
})
for (const end of ['pointerup', 'pointercancel'] as const) document.addEventListener(end, ({ clientX }) => {
  /** A finger that was taken away lifts outside the page. */
  if (held && !held.isSure && clientX >= 0) slideTo(held.y)
  if (held && held.level !== null) {
    const { kind, target, wishesAt, level } = held
    stopSending()
    sending = setTimeout(() => { sending = null; kind.end(target, wishesAt(level)) }, SURE_AFTER)
  }
  held = null
  isPressed = false
  setTimeout(draw)
})
document.addEventListener('click', (event) => {
  const d = elementOf(event)?.closest('button')?.dataset
  if (!d) return
  if (d.do) void doIt(d)
  if (d.open) openPage(d.open)
  if ('back' in d) back()
  if (d.problem) set({ problem: null })
  if (d.letter) source?.messages.open(d.letter)
  if (d.seen) source?.messages.seen(d.seen)
})
document.addEventListener('keydown', (event) => {
  const [key, target] = [event.key, elementOf(event)]
  if (target?.matches('input')) return
  if (key === 'ArrowLeft' && state.stack.length) back()
  if (key === 'ArrowRight' && !state.stack.length) openPage('Apps')
  const slide = target?.closest<HTMLElement>('[data-slide]')
  if (!slide || !['ArrowUp', 'ArrowDown'].includes(key)) return
  const { slide: name, target: what, kind } = slideOf(slide)
  kind.end(what, kind.wishesFor(what)(between(0, Number(slide.getAttribute('aria-valuenow')) + (key === 'ArrowUp' ? KEY_STEP : -KEY_STEP), 100)))
  screen.querySelector<HTMLElement>(`[data-slide="${CSS.escape(name)}"]`)?.focus()
})

const viewNow = (): View | undefined => viewOf(page().name)
document.addEventListener('input', ({ target }) => { if (target instanceof HTMLInputElement) viewNow()?.typed?.[target.name]?.(target.value) })
/** The black key of a field. It closes the keyboard, unless the field is for one thing after another. */
document.addEventListener('keydown', (event) => {
  const { key, target } = event
  if (key !== 'Enter' || !(target instanceof HTMLInputElement) || !target.name) return
  const text = target.value.trim()
  if ('many' in target.dataset) {
    event.preventDefault()
    target.value = ''
  }
  const view = viewNow()
  if (text) void trying(() => view?.entered?.[target.name]?.(text), view?.fails?.[target.name]?.(text) ?? `${text} did not work`, view?.thing)
})
/** A page has less room while there is a keyboard. */
document.addEventListener('focusin', ({ target }) => setTimeout(() => {
  if (document.activeElement === target && target instanceof HTMLInputElement) viewNow()?.focused?.[target.name]?.()
  draw()
}))
document.addEventListener('focusout', () => setTimeout(draw))

setInterval(() => {
  if (state.leaving && !isGone() && state.leaving.end <= Date.now()) void leave('now')
  if (state.problem && state.problem.end <= Date.now()) set({ problem: null })
  Object.values(made).forEach((view) => view.everySecond?.())
  draw()
}, 1000)

type Asks = ReturnType<NonNullable<View['asks']>>
const named = (asks: Asks = {}) => asks as Readonly<Record<string, Ask | false | null | undefined>>
/** What a view gets, see `views.ts`. `home`, `my`, `page` and the like are always the newest, so read them where they are needed. */
const appFor = <V extends ViewName>(name: V): App<StateOf<V>> => ({
  source, aplat, choices, act, wish, kept, keep, timerChips, timerText, addTimer, open: openPage, back,
  isTyping: (field) => document.activeElement instanceof HTMLInputElement && document.activeElement.name === field,
  get home() { return home },
  /** A thing as it is this second, for what a view does by itself: `home` can be a minute old. */
  newest: (name) => newest.things[name],
  get page() { return page() },
  get timers() { return state.timers },
  get leaving() { return state.leaving },
  get mail() { return mailNow() },
  get condition() { return condition },
  get my() { return state[name] },
  set: (change) => set({ [name]: { ...state[name], ...change } }),
  /** An ask itself is as good as its name. */
  answer: (key) => heard.answerTo(typeof key === 'string' ? named(made[name].asks?.())[key] : key),
  says,
  /** Something that a button of any view does. */
  do: (does, arg) => Object.values(made).find((view) => view.does && Object.hasOwn(view.does, does))?.does?.[does](arg ?? ''),
  apps: () => Object.values(made).flatMap((view) => view.apps?.() ?? []),
  finds: (text) => Object.values(made).flatMap((view) => view.finds?.(text) ?? []),
  letter: () => newestLetter(mailNow()),
})
const heard: ReturnType<typeof answersOf> = answersOf(aplat, () => setTimeout(draw))
const appOf = Object.fromEntries(Object.keys(VIEWS).map((name) => [name, appFor(name as ViewName)])) as { readonly [V in ViewName]: App<StateOf<V>> }
const made = Object.fromEntries(Object.entries(VIEWS).map(([name, make]) => [name, (make as (app: App) => View)(appOf[name as ViewName] as App)])) as Readonly<Record<ViewName, View>>
state = { ...Object.fromEntries(Object.entries(made).map(([name, view]) => [name, view.state ?? {}])), ...state } as State

const isThere = (key: string, { value, isDone }: Wish) => {
  const { things } = newest
  if (!isDone) return false
  if (things[key]?.kind === 'light') return isClose(things[key].level, Number(value))
  const [name, field] = key.split(' ')
  return ['climate', 'fan', 'media'].includes(things[name]?.kind) && Object(things[name])[field] === value
}
/** Somebody or something else changed it since, and that is what counts. */
const isMoved = (key: string, { value, before = [], isDone }: Wish) => isDone && before.length > 0 && ['climate', 'scene'].includes(newest.things[key.split(' ')[0]]?.kind) && valueOf(newest.things, key) !== undefined && !isUnchanged(newest.things, key, { value, before })
source?.listen((heard) => {
  const { things, ...found } = inPlaces(heard.things)
  names = found.names
  newest = { ...newest, things }
  readings = readingsOf(readings, things, Date.now())
  // While a wish waits the page shows all at once, so that nothing it had before comes back when the wish goes.
  catchUp()
  wishes = Object.fromEntries(Object.entries(wishes).filter(([key, one]) => !isThere(key, one) && !isMoved(key, one)))
  // A slow one that came after all.
  if (state.problem?.late.length && state.problem.late.every(([key, one]) => !isUnchanged(things, key, one))) state = { ...state, problem: null }
  lastLevels = { ...lastLevels, ...Object.fromEntries(Object.entries(things).flatMap(([name, thing]) => (thing.kind === 'light' && thing.level > 0 && !(name in wishes) ? [[name, thing.level]] : []))) }
  draw()
})
source?.messages?.listen((letters: readonly Message[]) => {
  mail = letters
  draw()
})
aplat?.status?.listen((status: Status) => {
  newest = { ...newest, status }
  draw()
})
source?.battery?.listen((battery: Battery) => {
  newest = { ...newest, battery }
  draw()
})
draw()
