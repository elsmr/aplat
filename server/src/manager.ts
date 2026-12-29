import { randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import type { Actions } from './actions/actions.ts'
import type { Answers, Sent } from './api.ts'
import { appIdOf, appWith, catalog, search, withIds } from './actions/catalog.ts'
import { LINKS, idIn, linked, mayTake, withoutConnection } from './actions/links.ts'
import type { App } from './actions/catalog.ts'
import type { Scenes } from './actions/scenes.ts'
import { filesOf, listExamples } from './app/examples.ts'
import { panelIn } from './app/preview.ts'
import type { openPreviews } from './app/preview.ts'
import type { openWork } from './app/work.ts'
import { findOut } from './connections/app/find.ts'
import { answerIn, openSignIns, problemOf, signInOf } from './connections/app/sign-in.ts'
import type { SignedIn } from './connections/app/sign-in.ts'
import { Refused, doorOf } from './connections/app/web.ts'
import * as v from 'valibot'
import { readJson } from './contract.ts'
import { ABOUT, CHOSEN, OLD_ABOUT, choicesFor, fromOld, isOwn, isPackage, readChanges, renamed } from './dashboards/dashboard.ts'
import type { Picked } from './dashboards/dashboard.ts'
import { APLAT } from './names.ts'
import { readTurns, startingNow, timesOf, withTimes } from './screens/schedule.ts'
import type { Sharing } from './share/share.ts'
import { Outdated, oneAtATime } from './dashboards/store.ts'
import type { Store } from './dashboards/store.ts'
import { FORM } from './form.ts'
import { ANSWERS, SETS, isSoft } from './gestures.ts'
import type { Answer } from './gestures.ts'
import type { OpenScreen } from './server.ts'
import type { openRehearsals } from './rehearse/rehearsals.ts'
import { isSetting } from './panels/panel.ts'
import { withBack } from './screens/round.ts'
import type { Lost } from './screens/round.ts'
import { readWay } from './rehearse/ways.ts'
import { APPS, SOURCES, addScreen, changeAsking, changeHome, changeScreen, isWebPage, readSettings, removeScreen, withoutThings } from './settings.ts'
import type { Owned, Screen } from './settings.ts'
import { suggestionFor } from './things/allowed.ts'
import type { connect } from './things/allowed.ts'
import { rightsOf } from './things/kinds.ts'
import type { Field, Need, Source } from './things/kinds.ts'
import { ownHome } from './supervisor.ts'
import { replace, secretIn, tryOut } from './things/things.ts'
import type { Configured, Things } from './things/things.ts'
import type { Newest } from './newest.ts'
import type { openReach } from './reach.ts'
import { newestRelease } from './update.ts'

type Parts = {
  /** The settings, which also hold the keys. */
  file: string
  store: Store
  screens: readonly Pick<OpenScreen, 'id' | 'state' | 'become' | 'reload' | 'update' | 'sounds'>[]
  connected: (dashboard: string, needs: Readonly<Record<string, Need>>) => Pick<ReturnType<typeof connect>, 'needs'>
  home: Pick<Things, 'now' | 'stateOf' | 'offer'>
  actions: Pick<Actions, 'list'>
  scenes: Pick<Scenes, 'list' | 'check'>
  owned: () => Owned
  /** Uses this from now on. `changed` is the connection that got another secret. */
  own: (next: Owned, changed?: string) => void
  /** Opens a new screen, or one again whose shape changed. */
  put: (screen: Screen) => void
  take: (id: string) => void
  /** The address of the page that installs over USB, when the settings have none. Null when there is none at all. */
  installer: () => Promise<string | null>
  /** Devices that asked for a key and are not in the settings. */
  near: () => { strangers: readonly string[] }
  reach: ReturnType<typeof openReach>['tell']
  newest: Newest
  /** The path of a short address that a browser can open for this screen, for a few minutes. */
  invite: (id: string) => string
  work: ReturnType<typeof openWork>
  rehearsals: Pick<ReturnType<typeof openRehearsals>, 'open'>
  previews: ReturnType<typeof openPreviews>
  /** Who made it, where it is from and whether there is a newer one. */
  whence: Sharing['whence']
  /** Saves a copy. When the first is from others it may do what that may, and no more. */
  /** Whether nobody said yes to this version yet, or to the newest. Then it gets nothing, and no screen that has another one gets it. */
  waits?: (id: string, version?: string) => boolean
  saveCopy: (from: string, to: string, save: () => Promise<string>) => Promise<string>
  lookForUpdates: Sharing['lookForUpdates']
}

/** What a connection that sends messages has to remember. Secret. */
export const keptFileOf = (file: string, name: string) => `${file}.${name}.messages`
/** The folder for what a connection keeps to ask less, like pictures. */
export const folderOf = (file: string, name: string) => `${file}.${name}.kept`
/** Which keys devices have used, not the keys themselves. */
export const usedFileOf = (file: string) => `${file}.used-keys`
/** How dashboards are tried, and what answers of apps look like. */
export const triesFileOf = (file: string) => `${file}.tries`
/** The settings of an Aplat that nobody set up yet. What is left of another one beside it says that somebody did. */
export const firstSettings = (file: string) => {
  const isNew = !readdirSync(dirname(file)).some((one) => one === 'dashboards' || one.startsWith(`${basename(file)}.`))
  return `${JSON.stringify({ form: FORM, port: 4180, ...(isNew && { isNew }), screens: [] }, null, 2)}\n`
}
/** Who may open Aplat from elsewhere: only the hash of each key. */
export const devicesFileOf = (file: string) => `${file}.devices`
/** What dashboards keep for themselves on each screen. */
export const pocketsFileOf = (file: string) => `${file}.pockets`
/** What pages can look back at of each screen. */
export const historyFileOf = (file: string) => `${file}.history`

export const parse = (body: string): Record<string, unknown> => {
  try {
    return Object(JSON.parse(body))
  } catch {
    throw new Error('This is not valid JSON.')
  }
}

/** For `satisfies`: the same answer, as it arrives. */
const sent = <T>(value: T) => value as Sent<T>

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}

/** "Küche, links" becomes "kuche-links". Empty when nothing is left of it. */
/** A new dashboard begins with one that comes with Aplat, or with one that is here. */
const NEW = v.union([v.strictObject({ example: v.string() }), v.strictObject({ copy: v.string(), name: v.optional(v.pipe(v.string(), v.maxLength(100))) })], 'Give an "example", or "copy" with the id of a dashboard.')
const idFrom = (text: string) => text.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').slice(0, 28).replace(/^-|-$/g, '')

const LONGEST_ASKED = 300
type Values = Readonly<Record<string, unknown>>
const hasSecret = (fields: readonly Field[]) => fields.some(({ isSecret }) => isSecret)

/** What is in the file of a connection, null without one or when it is gone. */
const secretOf = ({ access }: Pick<Configured, 'access'>) => {
  try {
    return access && secretIn(access)
  } catch {
    return null
  }
}
/** What is filled in for a connection, with its secret. Nothing when the file with it is gone, so that it can be filled in again. */
const valuesOf = ({ source, settings, access }: Configured): Values => {
  const all = Object(access ? secretOf({ access }) : settings)
  return Object.fromEntries(source.fields.flatMap(({ name }) => (all[name] === undefined ? [] : [[name, all[name]]])))
}
/** An address can have a password in it. */
const withoutPassword = (address: unknown) => {
  if (!isWebPage(address)) return null
  const { origin, pathname } = new URL(address as string)
  return origin + pathname
}
const shownOf = (one: Configured) => {
  const values = valuesOf(one)
  return Object.fromEntries(one.source.fields.filter(({ isSecret, type }) => !isSecret || type === 'addresses').map(({ name, type }) =>
    [name, (type === 'addresses' ? Object.keys(Object(values[name])) : type === 'address' ? withoutPassword(values[name]) : values[name]) ?? null]))
}

const isAddress = (value: unknown) => isWebPage(value) && withoutPassword(value)!.replace(/\/$/, '') === new URL(value as string).href.replace(/\/$/, '')
/** Where an app is. For an app at home the owner gives only the start, or all of it. */
const addressFor = (app: App | null, given: unknown) => {
  if (app && !app.address.includes('{address}')) return app.address
  const start = String(given ?? '').trim()
  need(isAddress(start), '"address" must start with http:// or https://, without a password or anything after a ? or #.')
  if (!app) return start
  const end = app.address.replace('{address}', '')
  return start.replace(/\/+$/, '').endsWith(end) ? start : start.replace(/\/+$/, '') + end
}

/** Those that were there and the new ones. Null takes one away. */
const addressesOf = (old: unknown, given: unknown) => {
  const all = Object.entries({ ...Object(old), ...Object(given) }).filter(([, address]) => address !== null)
  return all.length ? Object.fromEntries(all) : undefined
}

/** What is left empty stays as it was. Not a secret when the address changes: it would go to someone else. */
const fillIn = (fields: readonly Field[], old: Values, given: unknown): Values => {
  const all = Object(given)
  for (const name of Object.keys(all)) need(fields.some((one) => one.name === name), `There is no field "${name}".`)
  const filled = fields.map((field) => {
    const value = typeof all[field.name] === 'string' ? all[field.name].trim() : all[field.name]
    if (field.type === 'addresses') return { ...field, value: addressesOf(old[field.name], value) }
    return { ...field, value: [undefined, null, ''].includes(value) ? old[field.name] : value }
  })
  const isMoved = filled.some(({ name, type, value }) => type === 'address' && old[name] !== undefined && withoutPassword(value) !== withoutPassword(old[name]))
  const again = filled.filter(({ name, isSecret }) => isSecret && isMoved && old[name] && !all[name]).map(({ label }) => label)
  need(!again.length, `The address is another one, so fill this in again: ${again.join(', ')}.`)
  const empty = filled.filter(({ value, isOptional }) => value === undefined && !isOptional).map(({ label }) => label)
  need(!empty.length, `Fill this in too: ${empty.join(', ')}.`)
  for (const { label, type, value } of filled.filter(({ value }) => value !== undefined)) {
    if (type === 'number') need(Number.isFinite(value), `"${label}" must be a number.`)
    else if (type !== 'addresses') need(typeof value === 'string', `"${label}" must be a text.`)
    if (type === 'address') need(isAddress(value), `"${label}" must start with http:// or https://, without a password or anything after a ? or #.`)
  }
  return Object.fromEntries(filled.filter(({ value }) => value !== undefined).map(({ name, value }) => [name, value]))
}

/** The commands under /api. */
export const openManager = ({ file, store, screens, connected, home, actions, scenes, owned, own, put, take, installer: usualInstaller, near, reach, newest, invite, work, previews, rehearsals, whence, waits = () => false, saveCopy, lookForUpdates }: Parts) => {
  const inTurn = oneAtATime()
  /** Trying a connection can take a while, and must not hold up the screens. */
  const connectionsInTurn = oneAtATime()
  const read = (text: string) => readSettings(text, dirname(file))

  const chooseAsking = ({ asks }: Record<string, unknown>) => inTurn(async () => {
    if (typeof asks !== 'boolean') throw new Error('"asks" must be true or false.')
    await replace(file, changeAsking(await readFile(file, 'utf8'), asks))
    newest.choose(asks)
    return newest.tell()
  })

  const nextIn = (text: string, id: string) => {
    const settings = read(text)
    return [...settings.screens, settings.pretend].find((one) => one?.id === id)
  }
  const inSettings = async (id: string) => nextIn(await readFile(file, 'utf8'), id)
  /** `shape` changes what the page has to fit on, so then the screen starts again. */
  const reshape = (id: string, shape: Record<string, unknown>) => inTurn(async () => {
    const text = changeScreen(await readFile(file, 'utf8'), id, shape)
    const next = nextIn(text, id)
    need(next && screens.some((one) => one.id === id), `The screen "${id}" is new in the settings. Restart the server first.`)
    await replace(file, text)
    put(next!)
  })
  const changeAll = async (id: string, { turn, touch, mac, every, ...more }: Record<string, unknown>) => {
    for (const one of Object.values(Object(more.buttons)).map(Object)) if (one.does === 'scene') await scenes.check(one)
    const shape = Object.fromEntries(Object.entries({ turn, touch, mac, every }).filter(([, value]) => value !== undefined))
    if (Object.keys(shape).length) await reshape(id, shape)
    return Object.keys(more).length || !Object.keys(shape).length ? change(id, more) : stateOf(id)
  }
  const stateOf = (id: string) => {
    const screen = screens.find((one) => one.id === id)
    if (!screen) throw new Error(`There is no screen "${id}".`)
    return screen.state()
  }
  /** It has nothing on it yet. Whoever puts Aplat on it by cable gives the `key`. */
  const add = ({ name, model, size, touch, turn, mac, key = randomBytes(32).toString('hex') }: Record<string, unknown>) => inTurn(async () => {
    need(typeof name === 'string' && name.trim(), '"name" must be a text.')
    const text = await readFile(file, 'utf8')
    const taken = [...read(text).screens.map((one) => one.id), 'pretend']
    const start = idFrom(String(name)) || 'screen'
    const id = [start, ...taken.map((_, i) => `${start}-${i + 2}`)].find((one) => !taken.includes(one))!
    const next = addScreen(text, { id, name: String(name).trim(), key, model, size, touch, turn, mac })
    const screen = nextIn(next, id)!
    await replace(file, next)
    put(screen)
    return stateOf(id)
  })
  const removeOne = (id: string) => inTurn(async () => {
    const text = await readFile(file, 'utf8')
    need(read(text).screens.some((one) => one.id === id), `There is no screen "${id}" in the settings.`)
    await replace(file, removeScreen(text, id))
    take(id)
    return { id }
  })
  /** What the page that installs over USB has to know. It has the key, so the app gives it to that page and never puts it into an address. */
  const forInstaller = async (id: string) => {
    const text = await readFile(file, 'utf8')
    const screen = read(text).screens.find((one) => one.id === id)
    if (screen?.panel.joins !== 'cable') throw new Error('Our own software is not for this screen.')
    const { installer } = parse(text)
    return { installer: isWebPage(installer) ? installer : await usualInstaller(), given: { id, key: screen.key.toString('hex'), version: process.env.APLAT_VERSION ?? 'dev' } }
  }

  /** Who chooses a dashboard for a screen gets the newest version there. Other screens keep theirs. */
  const change = (id: string, { name, dashboard, dashboards, turns, pinch, buttons, ...more }: Values) => inTurn(async () => {
    const wanted = { name, dashboard, dashboards, turns: Object(turns).every === undefined ? turns : startingNow(readTurns('it', turns, null), stateOf(id).dashboard, new Date()), pinch, buttons: buttons === undefined ? undefined : { ...stateOf(id).buttons, ...Object(buttons) }, ...Object.fromEntries(Object.entries(more).filter(([one]) => isSetting(one))) }
    if (Object.values(wanted).every((one) => one === undefined)) throw new Error('Give a "name", a "dashboard", "dashboards", "turns", "pinch", "buttons" or a setting of one of its parts, like "click".')
    if (dashboards !== undefined && !Array.isArray(dashboards)) throw new Error('"dashboards" must be a list of names of dashboards.')
    if (name !== undefined && (typeof name !== 'string' || !name)) throw new Error('"name" must be a text.')
    if (dashboard !== undefined && dashboard !== null && typeof dashboard !== 'string') throw new Error('"dashboard" must be the name of a dashboard, or null for the url in the settings.')
    const before = screens.find((one) => one.id === id)?.state().dashboards ?? []
    const chosen = [...new Set<string>([dashboard, ...dashboards ?? []])].filter((one) => one && (one === dashboard || !before.includes(one)))
    for (const one of chosen) await store.read(one)
    // `nextIn` reads the result, so what is wrong in it is never kept.
    const text = changeScreen(await readFile(file, 'utf8'), id, wanted as Parameters<typeof changeScreen>[2])
    const next = nextIn(text, id)
    const screen = screens.find((one) => one.id === id)
    if (!screen || !next) throw new Error(`The screen "${id}" is new in the settings. Restart the server first.`)
    await replace(file, text)
    const newer = []
    for (const one of chosen) if (!waits(one) && await store.reveal(one, id) && before.includes(one)) newer.push(one)
    screen.become(next, dashboard !== undefined)
    newer.forEach(screen.reload)
    return screen.state()
  })

  /** Only one screen, and only when someone asks for it. */
  const startUpdate = async (id: string) => {
    const screen = screens.find((one) => one.id === id)
    if (!screen) throw new Error(`There is no screen "${id}".`)
    screen.update(await newestRelease(file))
    return screen.state()
  }

  /** Lets hear what gestures sound like. A `set` stays until the server starts again. `ticks` are for trying others. */
  const playSounds = (id: string, { set, name, ticks }: Values) => {
    const screen = screens.find((one) => one.id === id)
    if (!screen) throw new Error(`There is no screen "${id}".`)
    const isAnswer = ANSWERS.includes(name as Answer)
    if (set !== undefined && !SETS[Number(set) - 1]) throw new Error(`"set" must be a number from 1 to ${SETS.length}.`)
    if (name !== undefined && !isAnswer) throw new Error(`"name" must be one of: ${ANSWERS.join(', ')}.`)
    if (ticks !== undefined && !isSoft(ticks)) throw new Error('"ticks" must be a list like [[20, 2, 14], [20, 4, 2]]: 1 to 10 times pushes of 1 to 20 microseconds, 1 to 4 of them, and the rest after those, at least 2 milliseconds. All of it at most 80.')
    if (set !== undefined) screen.sounds.choose(Number(set))
    screen.sounds.play(name === undefined ? undefined : [name as Answer], ticks === undefined ? undefined : [ticks])
    return { plays: ticks ? ['ticks'] : name ? [name] : ANSWERS }
  }

  /** Loads a dashboard again where it is shown, when there is something new. */
  const saved = async (id: string, base: unknown, saving: Promise<string>) => {
    const version = await saving
    if (version !== base) for (const screen of screens) if (screen.state().dashboards.includes(id)) screen.reload(id)
    return { version }
  }

  /** The newest version that a person can give to a screen. */
  const newestFirmware = () => newestRelease(file).then(({ version }) => version, () => null)

  /** Every screen that shows this dashboard keeps the version that it has. */
  const keepFor = (id: string) => screens.filter((one) => one.state().dashboards.includes(id)).map((one) => one.id)
  const startFrom = async (example: string) => {
    const known = (await listExamples()).find((one) => one.id === example)
    if (!known) throw new Error(`There is no example "${example}".`)
    const taken = [...await store.list(), ...await store.deleted()].map(({ id }) => id)
    const id = [example, ...taken.map((_, i) => `${example}-${i + 2}`)].find((one) => !taken.includes(one))!
    const version = await store.save(id, null, await filesOf(example), { asked: known.ask, by: APLAT, reply: known.about })
    const { needs } = await store.read(id)
    /** Whoever switched it off by hand keeps it so. */
    if (Object.values(needs).some(({ many, can }) => many && can.length)) await changeOwned(({ mayChange = true }) => ({ mayChange }))
    return { id, version }
  }
  /** A dashboard of its own with the same files, choices and connections. What the first may not do, the copy may not either. */
  const copyOf = async (from: string, given?: string) => {
    const [{ files }, { name }, others] = [await store.open(from), await store.read(from), [...await store.list(), ...await store.deleted()].map((one) => one.id)]
    const title = given?.trim() || `${name} 2`
    const start = idFrom(title) || from
    const id = [start, ...others.map((_, i) => `${start}-${i + 2}`)].find((one) => !others.includes(one))!
    const about = String(files.get(ABOUT))
    const mine = [...files].flatMap(([path, bytes]) => (bytes && path !== OLD_ABOUT ? [[path, bytes] as const] : []))
    const version = await saveCopy(from, id, () => store.save(id, null, new Map([...mine, [ABOUT, Buffer.from(renamed(isPackage(about) ? about : fromOld(from, String(files.get(OLD_ABOUT))), id, title))]]), { asked: `A copy of “${name}”` }))
    await changeOwned(({ dashboards, messages, links }) => ({
      ...(links[from] && { links: { ...links, [id]: links[from] } }),
      ...(dashboards[from] && { dashboards: { ...dashboards, [id]: dashboards[from] } }),
      ...(Object(messages.dashboards)[from] && { messages: { ...messages, dashboards: { ...messages.dashboards, [id]: messages.dashboards[from] } } }),
    }))
    return { id, version }
  }
  const backTo = async (id: string, to: unknown) => {
    const { asked } = (await store.versions(id)).find(({ version }) => version === to) ?? {}
    return asked ? (asked.startsWith('Back to “') ? asked : `Back to “${asked}”`) : null
  }
  /** First off the screens, so that none of them has a page that is gone. */
  const removeDashboard = async (id: string) => {
    await store.read(id).catch(async (error) => { if (!(await store.list()).some((one) => one.id === id)) throw error })
    const deleted = await store.deleted()
    const lost: Lost[] = []
    for (const { id: screen, state } of screens.filter((one) => one.state().dashboards.includes(id))) {
      const [before, { dashboard: shown }] = [(await inSettings(screen))!, state()]
      await change(screen, { dashboards: before.dashboards.filter((one) => one !== id) })
      const { dashboard: next, dashboards: left } = (await inSettings(screen))!
      const order = deleted.reduce((all, one) => {
        const same = one.on.find((other) => other.screen === screen)
        return (same && withBack(one.id, same, { ...before, dashboards: all })) ?? all
      }, before.dashboards)
      lost.push({ screen, order, left, next, wasShown: shown === id, times: timesOf(before.turns, id) })
    }
    await store.remove(id, lost)
    return { id, screens: lost.map(({ screen }) => screen) }
  }
  const putBack = async (id: string) => {
    const on: string[] = []
    for (const one of await store.putBack(id)) {
      const [screen, now] = [screens.find((other) => other.id === one.screen), await inSettings(one.screen)]
      const dashboards = screen && now && withBack(id, one, now)
      if (!dashboards) continue
      const lost = one.times ?? (one.from ? timesOf(readTurns('it', { from: { [id]: one.from } }, null), id) : [])
      const turns = withTimes(now.turns, lost)
      await change(one.screen, { dashboards, ...(one.wasShown && screen.state().dashboard === one.next && { dashboard: id }), ...(turns && { turns }) })
      on.push(one.screen)
    }
    return { id, screens: on }
  }
  /** With `keep`, screens go on with what they have until someone shows them the newest. They always do when that waits for a yes. */
  const goBack = async (id: string, { version, to, keep }: Record<string, unknown>) =>
    (keep || waits(id, String(to)) ? { version: await store.goBack(id, version, to, { asked: await backTo(id, to), keepFor: keepFor(id) }) } : saved(id, version, store.goBack(id, version, to)))

  const changeOwned = (change: Parameters<typeof changeHome>[1], changed?: string) => inTurn(async () => {
    const text = changeHome(await readFile(file, 'utf8'), change)
    const { things, rights, mail, links } = read(text)
    await replace(file, text)
    own({ things, rights, mail, links }, changed)
  })

  const usersOf = (names: readonly string[]) =>
    [...owned().rights].filter(([, needs]) => [...needs.values()].some(({ thing }) => names.includes(thing))).map(([dashboard]) => dashboard)
  const things = () => {
    const seen = home.now().things
    return [...owned().things.allowed].map(([name, { from, id, kind, can }]) =>
      ({ name, label: seen[name]?.label ?? name, from, id, kind, can, possible: rightsOf(kind), usedBy: usersOf([name]) }))
  }
  const thing = (name: string) => {
    const found = things().find((one) => one.name === name)
    if (!found) throw new Error(`There is no thing "${name}".`)
    return found
  }

  /** All connections, with the id that dashboards use. */
  const apps = () => withIds([...owned().things.connections].map(([name, one]) => ({ name, ...one })))
  const connection = (name: string) => {
    const known = owned().things.connections.get(name)
    if (!known) throw new Error(`There is no connection "${name}".`)
    const chosen = things().filter(({ from }) => from === name).map((one) => one.name)
    const { id, title } = apps().find((one) => one.name === name)!
    const problem = problemOf(secretOf(known))
    return { name, id, title, kind: known.source.kind, ...home.stateOf(name), ...(problem && { state: 'signed-out' as const, problem }), fields: shownOf(known), things: chosen, usedBy: usersOf(chosen) }
  }
  /** The dashboards that take it for an app. */
  const takersOf = async (name: string) =>
    (await Promise.all((await store.list()).map(async ({ id }) => (await linksFor(id).catch(() => [])).filter((one) => one.connection === name).map(({ app }) => ({ dashboard: id, app }))))).flat()
  /** The dashboards that get something from it: by a thing that was given, or because it is what they take for an app. */
  const usedOf = async (name: string) => [...new Set([...connection(name).usedBy, ...(await takersOf(name)).map(({ dashboard }) => dashboard)])]
  const connections = async () => ({
    connections: await Promise.all([...owned().things.connections.keys()].map(async (name) => ({ ...connection(name), usedBy: await usedOf(name) }))),
    kinds: SOURCES.map(({ kind, label, fields }) => ({ kind, label, fields })),
  })

  const secretFileOf = (name: string) => `${file}.${name}.secret`

  /** Adds one when it says a kind, else changes the one that is there. It is tried first, and only saved when it works. */
  const saveConnection = (name: string, { kind, fields }: Record<string, unknown>) => connectionsInTurn(async () => {
    const known = owned().things.connections.get(name)
    need(known || kind !== undefined, `There is no connection "${name}". Give a "kind" to add it.`)
    need(!known || kind === undefined, `There already is a connection "${name}".`)
    const source = known?.source ?? SOURCES.find((one) => one.kind === kind)
    if (!source) throw new Error(`"kind" must be one of: ${SOURCES.map((one) => one.kind).join(', ')}.`)
    return keep(name, source, fillIn(source.fields, known ? valuesOf(known) : {}, fields))
  })
  /** `more` is what the settings say besides the secret. */
  const keep = async (name: string, source: Source, values: Values, more = {}) => {
    const secret = hasSecret(source.fields) ? values : null
    const entry = { kind: source.kind, ...more, ...(secret ? { access: basename(secretFileOf(name)) } : values) }
    const change: Parameters<typeof changeHome>[1] = (settings) => ({ connections: { ...settings.connections, [name]: { ...settings.connections[name], ...entry } } })
    await tryOut(read(changeHome(await readFile(file, 'utf8'), change)).things.connections.get(name)!, secret)
    if (secret) await replace(secretFileOf(name), JSON.stringify(secret), 0o600)
    await changeOwned(change, name)
    return connection(name)
  }

  /** Never the id of an app in the catalog that is not connected: a dashboard would take it for that app. */
  const freeName = (wish: string, app?: App | null) => {
    const start = idFrom(wish) || 'app'
    const taken = [...apps().flatMap(({ id, name }) => [id, name]), ...catalog.map(({ id }) => id).filter((id) => id !== app?.id)]
    return [start, ...taken.map((_, i) => `${start}-${i + 2}`)].find((one) => !taken.includes(one))!
  }
  const signIns = openSignIns<{ title: string }>()
  /**
   * Connects an app of the catalog, again when it is connected already and this is not `another`, or finds out by itself what is at an address.
   * An app that wants a sign-in is saved after it. Until then the answer has only the address where the person signs in.
   */
  const connectApp = ({ app: id, address, key: given = '', send, fields, another = false, title }: Record<string, unknown>) => connectionsInTurn(async () => {
    need(typeof another === 'boolean', '"another" must be true or false.')
    need(title === undefined || (typeof title === 'string' && title.trim() && title.length <= 40), '"title" must be a name of at most 40 letters.')
    const same = apps().filter((one) => appIdOf(one) === id)
    const before = id === undefined || another ? undefined : apps().find((one) => one.id === id)
    const called = title !== undefined ? { title: String(title).trim() } : another && same.length ? { title: `${appWith(id)?.name ?? id} ${same.length + 1}` } : {}
    const old = address === undefined && !given && before ? Object(secretOf(before)) : {}
    const again = signInOf(old) ? String(old.url) : null
    if (id === 'ha' && ownHome && !same.length && address === undefined && !given && fields === undefined) return keep(freeName('ha', appWith('ha')), SOURCES.find(({ kind }) => kind === 'home-assistant')!, ownHome, called)
    const app = id === undefined ? null : appWith(id) ?? (before && appWith(appIdOf(before))) ?? (again ? null : undefined)
    if (app === undefined) throw new Error(`The catalog has no app "${id}". Give only its "address".`)
    const known = before?.name
    const builtIn = SOURCES.find(({ kind }) => kind === app?.connect)
    if (builtIn && fields !== undefined) return keep(known ?? freeName(app!.id, app), builtIn, fillIn(builtIn.fields, before ? valuesOf(before) : {}, fields), called)
    const key = typeof given === 'string' ? given.trim() : given
    need(!app?.key || key || app.connect === 'sign-in', `Give the "key" too. ${app?.key?.help}`)
    const url = again ?? addressFor(app, address)
    if (builtIn) return keep(known ?? freeName(app!.id, app), builtIn, fillIn(builtIn.fields, {}, Object.fromEntries(builtIn.fields.map(({ name, isSecret }) => [name, isSecret ? key : url]))), called)
    const door = doorOf({ url, key, send: app?.key?.send ?? send })
    const connect = async (signIn?: SignedIn) => {
      const found = app ? { kind: app.connect === 'sign-in' ? 'mcp' : app.connect, url, label: app.name } : await findOut(doorOf({ ...door, signIn }))
      return keep(known ?? freeName(app?.id ?? found.label, app), APPS.find(({ kind }) => kind === found.kind)!, { ...door, url: found.url, signIn }, { label: found.label, app: app?.id, docs: app?.docs, check: app?.check, ...called })
    }
    try {
      return await connect()
    } catch (error) {
      if (!(error instanceof Refused) || !error.wants) throw error
      const { port } = read(await readFile(file, 'utf8'))
      const wish = app?.signIn && { ...app.signIn, resource: app.signIn.resource.replace('{address}', new URL(url).origin) }
      return { signIn: await signIns.start(error.wants, `http://127.0.0.1:${port}/signed-in`, (signIn) => connectionsInTurn(() => connect(signIn)), wish) }
    }
  })
  const searched = (text: string) => {
    const connected = new Map(apps().map(({ id, name }) => [id, name]))
    /** The home that it runs in needs no address and no key. */
    const own = ownHome && !connected.has('ha') ? { address: ownHome.url, key: null } : {}
    return search(text).map(({ check, ...app }) => ({ ...app, ...(app.id === 'ha' && own), connection: connected.get(app.id) ?? null }))
  }

  /** The apps that a dashboard can use, each with the connections of it that there are, and which one it takes. */
  const linksFor = async (id: string) => {
    const { uses, needs } = await store.read(id)
    const [all, links] = [apps(), owned().links[id] ?? {}]
    const kinds = new Set(Object.values(needs).map(({ kind }) => kind))
    // It names no app for the things of a home, so it is every app that can have such things.
    const giving = all.filter(({ source }) => source.kinds.some((kind) => kinds.has(kind))).map(appIdOf)
    return [...new Set([...Object.keys(uses), ...giving])].map((app) => {
      const options = all.filter((one) => appIdOf(one) === app || one.id === app)
      const chosen = Object.hasOwn(links, app) ? links[app] : null
      return {
        app, name: appWith(app)?.name ?? options[0]?.title ?? app, options: options.map(({ name, title }) => ({ connection: name, title, state: home.stateOf(name).state })),
        /** What was chosen. While nobody chose it is the first, and `isChosen` is false. */
        connection: Object.hasOwn(links, app) ? options.find((one) => one.name === chosen)?.name ?? null : options.find((one) => one.id === app)?.name ?? options[0]?.name ?? null,
        isChosen: Object.hasOwn(links, app),
      }
    })
  }
  const link = async (id: string, wishes: Record<string, string | null>) => {
    const known = await linksFor(id)
    for (const [app, connection] of Object.entries(wishes)) {
      const one = known.find((other) => other.app === app)
      if (!one) throw new Error(`"${id}" does not use "${app}", only: ${known.map((other) => other.app).join(', ') || 'none'}.`)
      if (connection !== null && !one.options.some((option) => option.connection === connection)) throw new Error(`"${connection}" is no connection of ${one.name}, only: ${one.options.map((option) => option.connection).join(', ') || 'none'}.`)
    }
    await changeOwned(({ links }) => ({ links: { ...links, [id]: { ...links[id], ...wishes } } }))
    for (const screen of screens) if (screen.state().dashboards.includes(id)) screen.reload(id)
    return linksFor(id)
  }
  const removeConnection = (name: string) => connectionsInTurn(async () => {
    const [{ things: gone }, usedBy, takers] = [connection(name), await usedOf(name), await takersOf(name)]
    const app = appIdOf(apps().find((one) => one.name === name)!)
    const isLast = apps().filter((one) => appIdOf(one) === app).length === 1
    await changeOwned(({ connections: { [name]: _, ...rest }, ...settings }) => ({ connections: rest, links: withoutConnection(settings.links, name, takers, isLast), ...withoutThings(settings, (one) => settings.things[one]?.from === name) }))
    await Promise.all([secretFileOf(name), keptFileOf(file, name), folderOf(file, name)].map((one) => rm(one, { force: true, recursive: true })))
    // A page that asked only once would go on with what it got.
    for (const screen of screens) for (const id of screen.state().dashboards) if (usedBy.includes(id)) screen.reload(id)
    return { things: gone, usedBy }
  })

  const offered = async (name: string) => {
    connection(name)
    const chosen = things().filter(({ from }) => from === name)
    return (await home.offer(name)).map((one) => ({ ...one, possible: rightsOf(one.kind), names: chosen.filter(({ id }) => id === one.id).map((thing) => thing.name) }))
  }

  /** Chooses a thing when it says where it comes from, else changes the one that is there. */
  const saveThing = async (name: string, { from, id, can }: Record<string, unknown>) => {
    const isNew = from !== undefined || id !== undefined
    if (isNew) {
      need(typeof from === 'string' && (await offered(from)).some((one) => one.id === id), `"${from}" does not offer this thing.`)
    }
    await changeOwned(({ things }) => {
      const known = Object.hasOwn(things, name)
      need(isNew || known, `There is no thing "${name}". Give "from" and "id" to choose it.`)
      need(!isNew || !known, `There already is a thing "${name}".`)
      need(isNew || can !== undefined, 'Give in "can" what may be done with it.')
      return { things: { ...things, [name]: isNew ? { from, id, can } : { ...things[name], can } } }
    })
    return thing(name)
  }
  const removeThing = async (name: string) => {
    const { usedBy } = thing(name)
    await changeOwned((settings) => withoutThings(settings, (one) => one === name))
    return { usedBy }
  }

  const allow = async ({ mayChange }: Record<string, unknown>) => {
    need(typeof mayChange === 'boolean', '"mayChange" must be true or false.')
    await changeOwned(() => ({ mayChange }))
    return { mayChange }
  }

  const needsOf = (id: string, needs: Readonly<Record<string, Need>>) => {
    const all = things()
    return connected(id, needs).needs.map((one) => {
      const now = all.find(({ name }) => name === one.thing)
      return { ...one, now: now ? { from: now.from, id: now.id, label: now.label } : null, suggestion: 'many' in one || now ? null : suggestionFor(one, all) }
    })
  }
  /** Connects only the needs that are named. Null lets go of one. */
  const connectNeeds = async (id: string, wishes: Record<string, unknown>) => {
    const { needs } = await store.read(id)
    need(Object.keys(wishes).length, 'Name a need of the dashboard, with a "thing" and what it "can", or null.')
    await changeOwned(({ dashboards }) => {
      const known = owned().things.allowed
      const given = Object.entries(wishes).map(([name, wish]) => {
        need(Object.hasOwn(needs, name), `"${id}" has no need "${name}".`)
        need(!needs[name].many, `"${name}" of "${id}" gets everything of its kind by itself.`)
        if (wish === null) return [name, undefined]
        const { thing, can = [] } = Object(wish)
        const found = known.get(thing)
        if (!found) throw new Error(`"${name}" must have a "thing" that you chose before.`)
        need(found.kind === needs[name].kind, `"${name}" must be a ${needs[name].kind}, but "${thing}" is a ${found.kind}.`)
        need(Array.isArray(can) && can.every((what) => needs[name].can.includes(what)), `"${name}" only asks for: ${needs[name].can.join(', ') || 'nothing'}.`)
        need(can.every((what: string) => found.can.includes(what)), `"${thing}" only allows: ${found.can.join(', ') || 'nothing'}.`)
        return [name, { thing, can }]
      })
      return { dashboards: { ...dashboards, [id]: { ...dashboards[id], ...Object.fromEntries(given) } } }
    })
    return needsOf(id, needs)
  }

  const idFor = (id: string, app: string) => idIn(owned().links[id], app, apps())
  /** What each need of a dashboard could get, from everything that is connected. */
  const offersFor = async (id: string) => {
    const { needs } = await store.read(id)
    const names = [...owned().things.connections].filter(([, { source }]) => SOURCES.includes(source)).map(([name]) => name)
    const all = (await Promise.all(names.map((from) => home.offer(from).then((offers) => offers.map((one) => ({ ...one, from })), () => [])))).flat()
    return Object.fromEntries(Object.entries(needs).map(([name, { kind }]) => [name, all.filter((one) => one.kind === kind && mayTake(owned().links[id], one.from, apps())).map(({ id, from, label }) => ({ id, from, label }))]))
  }
  /** Gives a need what the person chose, with all that it asks for. The key of the app says what is allowed. */
  const giveNeed = async (id: string, { need: name, from, thing }: Record<string, unknown>) => {
    const { needs } = await store.read(id)
    const wish = typeof name === 'string' && Object.hasOwn(needs, name) ? needs[name] : null
    if (!wish) throw new Error(`"${id}" has no need "${name}".`)
    need(!wish.many, `"${name}" of "${id}" gets everything of its kind by itself.`)
    const offer = (await offered(String(from))).find((one) => one.id === thing)
    if (offer?.kind !== wish.kind) throw new Error(`"${from}" does not offer this.`)
    if (!mayTake(owned().links[id], String(from), apps())) throw new Error(`"${id}" does not use the connection "${from}". Choose it there first.`)
    await changeOwned((settings) => {
      const known = Object.keys(settings.things).find((one) => settings.things[one].from === from && settings.things[one].id === thing)
      const taken = Object.keys(settings.things)
      const own = known ?? [name as string, ...taken.map((_, i) => `${name}-${i + 2}`)].find((one) => !taken.includes(one))!
      const can = [...new Set([...(settings.things[own]?.can ?? []), ...wish.can])]
      return {
        things: { ...settings.things, [own]: { from, id: thing, can } },
        dashboards: { ...settings.dashboards, [id]: { ...settings.dashboards[id], [name as string]: { thing: own, can: wish.can } } },
        ...(wish.can.length ? { mayChange: true } : {}),
      }
    })
    return needsOf(id, needs)
  }

  /** Things of an app under the names that people gave them, whatever its answer looks like. */
  const pickedFrom = (answer: unknown): Picked[] => (Array.isArray(answer) ? answer : Object.values(Object(answer)).find(Array.isArray) ?? []).flatMap((one: unknown) => {
    const { id, entity_id, uid, name, title, attributes } = Object(one)
    const own = id ?? entity_id ?? uid
    return own ? [{ id: String(own), name: String(name ?? title ?? Object(attributes).friendly_name ?? own) }] : []
  })
  /** What someone can choose for this dashboard, with what is chosen now, and for each choice from an app what that has. */
  const choicesOf = async (id: string) => {
    const [{ choices, uses }, chosen, all] = [await store.read(id), await store.file(id, CHOSEN), await actions.list()]
    // Only looks: the page can be from someone else, and name an action that changes something.
    const look = linked(rehearsals.open({ way: 'look' }), (app) => idFor(id, app))
    const asked = await Promise.all(Object.entries(choices).map(async ([name, choice]) => {
      if (!('from' in choice)) return null
      const [app, action, input] = choice.from
      const isThere = Object.hasOwn(uses, app) && all.some((one) => one.id === idFor(id, app) && one.isConnected && one.actions.some(({ name, changes }) => name === action && !changes))
      return [name, isThere ? await look.call(app, action, input).then(pickedFrom, () => null) : null] as const
    }))
    return { choices, chosen: choicesFor(choices, chosen?.bytes.toString() ?? null), offers: Object.fromEntries(asked.filter((one) => one !== null)) }
  }

  /** In the app it is Live or in Demo. Whoever does not say it only looks. */
  const startPreview = ({ dashboard, version, way = 'look', ...size }: Record<string, unknown>) => {
    const what = `${String(version)}.${String(dashboard)}`
    need(/^[0-9a-f]{40}\.[a-z0-9-]+$/.test(what), 'Say which "version" of which "dashboard" to open.')
    return { id: previews.start(what, panelIn(new URLSearchParams(size as Record<string, string>)), { way: readWay(way) }) }
  }

  const messagesOf = (id: string, can: readonly string[]) => {
    const waiting = can.filter((what) => !owned().mail.get(id)?.includes(what))
    return { can, problem: waiting.length ? `Waits for you to allow: ${waiting.join(', ')}.` : null }
  }
  const allowMessages = async (id: string, { can }: Record<string, unknown>) => {
    const { messages: asked } = await store.read(id)
    need(Array.isArray(can) && can.every((what) => asked.includes(what)), `Give in "can" a list. "${id}" only asks for: ${asked.join(', ') || 'nothing'}.`)
    await changeOwned(({ messages }) => ({ messages: { ...messages, dashboards: { ...messages.dashboards, [id]: can } } }))
    return messagesOf(id, asked)
  }

  /** On the first screen where it has any. */
  const troubleOf = (id: string) => screens.map((screen) => screen.state().troubles?.[id]).find(Boolean) ?? null
  const list = async () => Promise.all((await store.list()).map(async ({ id, version, dashboard, problem }) =>
    ({ id, name: dashboard?.name ?? id, about: dashboard?.about ?? '', uses: dashboard?.uses ?? {}, optional: dashboard?.optional ?? [], version, choices: dashboard?.choices ?? {}, needs: dashboard ? needsOf(id, dashboard.needs) : [], messages: messagesOf(id, dashboard?.messages ?? []), problem, trouble: troubleOf(id), ...await whence(id, dashboard, version) })))

  const carryOut = (method: string, path: string, body: string): unknown => {
    const { pathname, searchParams } = new URL(path, 'http://localhost')
    if (`${method} ${pathname}` === 'GET /api/signed-in') return signIns.finish(searchParams)
    if (`${method} ${pathname}` === 'GET /api/newest') return newest.tell(searchParams.has('now'))
    if (`${method} ${pathname}` === 'POST /api/newest') return chooseAsking(parse(body))
    if (`${method} ${pathname}` === 'GET /api/reach') return reach(searchParams.get('from'), searchParams.get('address')) satisfies Promise<Answers['GET reach']>
    if (`${method} ${pathname}` === 'POST /api/signed-in') {
      const { signIn, address } = parse(body)
      return signIns.finish(answerIn(address, signIn)) satisfies Promise<Answers['POST signed-in']>
    }
    const [, what, id, more = ''] = pathname.match(/^\/api\/(screens|dashboards|connections|things|catalog|actions|examples|near|work|previews|deleted|scenes)(?:\/([a-z0-9.-]+)(\/connections|\/versions|\/back|\/needs|\/messages|\/things|\/update|\/invite|\/installer|\/offers|\/need|\/choices|\/put-back|\/sounds)?)?$/) ?? []
    const route = `${method} ${what}${id ? '/id' : ''}${more}`
    if (route === 'GET screens') return sent(screens.map((screen) => screen.state())) satisfies Answers['GET screens']
    if (route === 'POST screens') return add(parse(body)).then(sent) satisfies Promise<Answers['POST screens']>
    if (route === 'POST screens/id') return changeAll(id, parse(body))
    if (route === 'DELETE screens/id') return removeOne(id)
    if (route === 'POST screens/id/invite') return { path: invite(stateOf(id).id) } satisfies Answers['POST screens/id/invite']
    if (route === 'POST screens/id/installer') return forInstaller(id) satisfies Promise<Answers['POST screens/id/installer']>
    if (route === 'GET near') return newestFirmware().then((firmware) => ({ ...near(), firmware })) satisfies Promise<Answers['GET near']>
    if (route === 'GET examples') return listExamples() satisfies Promise<Answers['GET examples']>
    if (route === 'GET work') return work.state() satisfies Answers['GET work']
    if (route === 'POST previews') return startPreview(parse(body)) satisfies Answers['POST previews']
    if (route === 'POST previews/id') return { touched: previews.touch(id, parse(body)) ?? id }
    if (route === 'DELETE previews/id') return { closed: previews.stop(id) ?? id }
    if (route === 'DELETE dashboards/id') return removeDashboard(id)
    if (route === 'POST dashboards/id/put-back') return putBack(id)
    if (route === 'GET scenes') return scenes.list() satisfies Promise<Answers['GET scenes']>
    if (route === 'GET deleted') return store.deleted() satisfies Promise<Answers['GET deleted']>
    if (route === 'POST dashboards') {
      const wish = readJson(NEW, body)
      return ('copy' in wish ? copyOf(wish.copy, wish.name) : startFrom(wish.example)) satisfies Promise<Answers['POST dashboards']>
    }
    if (route === 'GET dashboards/id/choices') return choicesOf(id) satisfies Promise<Answers['GET dashboards/id/choices']>
    if (route === 'GET dashboards/id/offers') return offersFor(id) satisfies Promise<Answers['GET dashboards/id/offers']>
    if (route === 'POST dashboards/id/need') return giveNeed(id, parse(body))
    if (route === 'POST screens/id/update') return startUpdate(id)
    if (route === 'POST screens/id/sounds') return playSounds(id, parse(body))
    if (route === 'GET dashboards') void lookForUpdates().catch(() => {})
    if (route === 'GET dashboards') return list() satisfies Promise<Answers['GET dashboards']>
    if (route === 'GET dashboards/id/versions') return store.versions(id) satisfies Promise<Answers['GET dashboards/id/versions']>
    if (route === 'GET dashboards/id/connections') return linksFor(id) satisfies Promise<Answers['GET dashboards/id/connections']>
    if (route === 'POST dashboards/id/connections') return link(id, readJson(LINKS, body)) satisfies Promise<Answers['GET dashboards/id/connections']>
    if (route === 'POST dashboards/id/needs') return connectNeeds(id, parse(body))
    if (route === 'POST dashboards/id/messages') return allowMessages(id, parse(body))
    if (route === 'GET connections') return connections().then(sent) satisfies Promise<Answers['GET connections']>
    if (route === 'POST connections') return connectApp(parse(body)).then(sent) satisfies Promise<Answers['POST connections']>
    if (route === 'GET catalog') return searched(searchParams.get('search') ?? '') satisfies Answers['GET catalog']
    if (route === 'GET actions') return actions.list()
    if (route === 'POST connections/id') return saveConnection(id, parse(body))
    if (route === 'DELETE connections/id') return removeConnection(id)
    if (route === 'GET connections/id/things') return offered(id)
    if (route === 'GET things') return { mayChange: owned().things.mayChange, things: things() }
    if (route === 'POST things') return allow(parse(body))
    if (route === 'POST things/id') return saveThing(id, parse(body))
    if (route === 'DELETE things/id') return removeThing(id)
    if (route === 'POST dashboards/id/back') return goBack(id, parse(body))
    if (route === 'POST dashboards/id') {
      const { version, files, keep, asked } = parse(body)
      const [changes, isKept] = [readChanges(files), Boolean(keep) || waits(id)]
      const saving = store.save(id, version, changes, { asked: typeof asked === 'string' ? asked.slice(0, LONGEST_ASKED) : null, ...(isKept ? { keepFor: keepFor(id) } : {}) })
      // What somebody chose counts at once for each page that hangs somewhere, also for an older one.
      return isKept && ![...changes.keys()].every(isOwn) ? saving.then((next) => ({ version: next })) : saved(id, version, saving)
    }
    return undefined
  }

  const manage = async (method: string, path: string, body: string): Promise<{ code: number, body: unknown }> => {
    try {
      const answer = await carryOut(method, path, body)
      return answer === undefined ? { code: 404, body: { problem: 'There is no such command.' } } : { code: 200, body: answer }
    } catch (error) {
      return { code: error instanceof Outdated ? 409 : 400, body: { problem: (error as Error).message } }
    }
  }
  /** Somebody owns it from now on. Every change of the settings says so too. */
  return Object.assign(manage, { begun: () => changeOwned(() => ({})) })
}
