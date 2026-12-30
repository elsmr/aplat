import { createHash, randomBytes } from 'node:crypto'
import type { Live } from '../actions/actions.ts'
import type { Uses } from '../actions/visit.ts'
import type { Dashboard as Told, Origin, Release, Share, Updated } from '../api.ts'
import * as v from 'valibot'
import { readJson } from '@elsmr/aplat-core'
import { ABOUT, CHOSEN, OLD_ABOUT, fromOld, isDashboard, isOwn, isPackage, readChosen } from '@elsmr/aplat-dashboard'
import type { Dashboard } from '@elsmr/aplat-dashboard'
import { OTHERS, oneAtATime } from '../dashboards/store.ts'
import { typed } from '@elsmr/aplat-dashboard/types'
import type { Store } from '../dashboards/store.ts'
import type { Look } from '../mcp/look.ts'
import { known as devices } from '@elsmr/aplat-dashboard/panel'
import { APLAT } from '../names.ts'
import { idsOf, startsIn } from './guard.ts'
import { everyIn, join } from './grants.ts'
import type { Grants } from './grants.ts'
import { isWanted, kindOf } from '@elsmr/aplat-dashboard/package'
import type { Files, Package } from '@elsmr/aplat-dashboard/package'
import { secretsOf } from './secrets.ts'
import { fromRepository, newerOf, releasesOf } from '@elsmr/aplat-dashboard/repository'
import type { Given } from '../requests.ts'
import { say } from './words.ts'
import type { Count } from './words.ts'
import { openUpdates } from './updates.ts'
import { fromZip, zipOf } from '@elsmr/aplat-dashboard/zip'

type Whence = Pick<Told, 'from' | 'madeBy' | 'author' | 'source' | 'release' | 'update' | 'wantsMore'>
type Seen = { screen: string, picture: Buffer, problems: readonly string[] }
/** Not saved: it came from someone. `left` is what no page can have, so it stays where it was. `updates` is the version here that it takes the place of. */
type Waiting = Package & { seen: readonly Seen[], into: Into | null, origin: Origin | null, left: readonly string[], updates: { name: string, base: unknown } | null }
/** The page of our own that a part from someone else goes into. */
type Into = { name: string, base: unknown, by: string | null }
type Repositories = { bring: typeof fromRepository, newer: typeof newerOf, releases: typeof releasesOf }
type Parts = {
  store: Pick<Store, 'open' | 'save' | 'versions' | 'read' | 'file' | 'idsOf' | 'ownOf' | 'photosIn' | 'changesTo' | 'takenFrom' | 'originOf' | 'begunBy' | 'list' | 'reveal'>
  repositories?: Repositories
  look: Look
  actions: Pick<Live, 'list' | 'ids'>
  /** Keys and addresses of the apps. */
  secrets: () => readonly string[]
  grants: Grants
  /** How many things of each kind there are in this home, null when nobody can say. */
  count: () => Promise<Count>
  /** The screens that show this dashboard. They keep what they have until someone shows them the newest. */
  shownOn: (dashboard: string) => readonly string[]
  /** Whether the owner once gave something to a dashboard with this name. */
  hasRights: (dashboard: string) => boolean
  /** A dashboard that was here already is another one now, or may do more, so its pages have to start again. */
  given: (dashboard: string) => void
  /** Whether this Aplat may look for newer versions by itself. */
  mayAsk?: () => boolean
}

const MOST_WAITING = 10
/** Whoever starts from one of ours has this name in its first version. */
const OURS = 'https://github.com/elsmr/aplat'

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const textIn = (files: Files, path: string) => files.get(path)?.toString() ?? ''
const withFile = (files: Files, path: string, text: string): Files => new Map([...files, [path, Buffer.from(text)]])
const without = (files: Files, isGone: (path: string) => boolean): Files => new Map([...files].filter(([path]) => !isGone(path)))
/** To change one field and leave all others as they are, also those that we do not know. */
const WHOLE = v.looseObject({ aplat: v.looseObject({ connections: v.optional(v.record(v.string(), v.looseObject({})), {}) }) })

/** Where a browser shows the files of an origin. Only GitHub says the same everywhere, elsewhere it is the repository. */
export const sourceOf = ({ address, folder, version, commit }: Origin) => {
  const start = address.replace(/\.git$/, '')
  return start.startsWith('https://github.com/') ? `${start}/tree/${version ?? commit}${folder && `/${encodeURI(folder)}`}` : start
}

/** Dashboards that go to others and come from others. */
export const openSharing = ({ store, repositories = { bring: fromRepository, newer: newerOf, releases: releasesOf }, look, actions, secrets, grants, count, shownOn, hasRights, given: tellGiven, mayAsk = () => false }: Parts) => {
  let waiting: ReadonlyMap<string, Waiting> = new Map()
  /** Two yeses at once could else give one name to both. */
  const inTurn = oneAtATime()

  /** Looks at it in Demo in each size, and keeps it until the server stops or others came after it. */
  const hold = async ({ dashboard, files, into = null, origin = null, left = [], updates = null }: Package & Partial<Waiting>, id = `shared-${randomBytes(6).toString('hex')}`) => {
    const put = (seen: readonly Seen[]) => { waiting = new Map([...[...waiting].filter(([other]) => other !== id).slice(1 - MOST_WAITING), [id, { dashboard, files, seen, into, origin, left, updates }]]) }
    put([])
    let seen: readonly Seen[] = []
    for (const [screen, panel] of Object.entries(devices)) {
      const { picture, problems } = await look(id, panel, { way: 'made-up' })
      seen = [...seen, { screen, picture, problems }]
    }
    put(seen)
    return { id, seen }
  }
  const held = (id: string) => {
    const one = waiting.get(id)
    if (!one) throw new Error(`"${id}" is not here any more. Install it again.`)
    return one
  }

  /** The package as it is: what a page can have, without what is only of this home. Versions, connections and keys were never in the folder. */
  const packageOf = async (name: string): Promise<Files> => {
    const [{ files }, own] = [await store.open(name), await store.ownOf(name)]
    const all: Files = new Map([...files].flatMap(([path, bytes]) => (bytes && isWanted(path) && !own.includes(path) ? [[path, bytes] as const] : [])))
    if (isPackage(textIn(all, ABOUT))) return all
    return withFile(without(all, (path) => [OLD_ABOUT, 'sample.json'].includes(path)), ABOUT, fromOld(name, textIn(all, OLD_ABOUT)))
  }
  const share = async (name: string): Promise<Share> => ({
    file: `/shared/${name}.zip`,
    found: [...secretsOf(await packageOf(name), secrets()), ...(await store.photosIn(name)).map((path) => ({ path, line: 0, text: path, what: 'photo' as const }))],
  })

  const markOf = (words: readonly string[]) => createHash('sha256').update(JSON.stringify(words)).digest('hex').slice(0, 16)
  /** An app that nobody here knows gets no yes in advance: later it could be any app with that name. */
  const knownIn = (uses: Uses): Uses => {
    const all = actions.ids()
    return Object.fromEntries(Object.entries(uses).filter(([app]) => all.includes(app)))
  }
  /** Only asks when it matters. */
  const countFor = async (needs: Dashboard['needs']) => (Object.keys(everyIn(needs)).length ? count() : {})
  /** What it was called by its maker, or the first number behind that which nobody has. */
  const freeName = async ({ dashboard }: Package) => {
    const called = (dashboard.called ?? dashboard.name).replace(/^@[^/]*\//, '').replace(/^aplat-/, '')
    const start = called.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').slice(0, 28).replace(/^-|-$/g, '') || 'shared'
    const isFree = async (name: string) => isDashboard(name) && !(await store.versions(name)).length && !hasRights(name)
    for (let i = 1; ; i++) if (await isFree(i === 1 ? start : `${start}-${i}`)) return i === 1 ? start : `${start}-${i}`
  }
  /** For a newer version of one that is here it is what was chosen for that. */
  const chosenFor = async ({ files, updates }: Waiting) => (updates ? (await store.file(updates.name, CHOSEN))?.bytes.toString() : files.get(CHOSEN)?.toString()) ?? null
  const told = async (id: string) => {
    const one = held(id)
    const starts = startsIn(one.dashboard, await chosenFor(one))
    const own = say(one.dashboard, await actions.list(), starts, await countFor(one.dashboard.needs), one.into !== null)
    const words = one.into ? [`A part from someone else goes into "${one.into.name}". From then on it can do all that this page may:`, ...own] : own
    const { name, about, author, release, uses, choices, needs } = one.dashboard
    return {
      mark: markOf(words), uses, starts: idsOf(starts), every: everyIn(needs), from: one.origin, left: one.left, isPart: one.into !== null, id, name, about, author, choices, words, seen: one.seen, kind: kindOf(one.dashboard),
      release: one.origin?.version ?? (release && `v${release}`), source: one.origin && sourceOf(one.origin), updates: one.updates?.name ?? null, suggested: one.updates?.name ?? one.into?.name ?? await freeName(one),
    }
  }
  /** From the address of a repository, or from a zip. Nothing is saved and no app is asked. With several in it and no `folder` it only says which. */
  const take = async ({ address, zip = '', folder }: Given<'POST shared'>) => {
    const found = address !== undefined ? await repositories.bring(address, folder) : fromZip(Buffer.from(zip, 'base64'), folder)
    return 'folders' in found ? found : told((await hold(found)).id)
  }
  const choose = async (id: string, given: unknown) => {
    const one = held(id)
    need(!one.into, 'This is a part for a page that has its choices already.')
    const { choices } = one.dashboard
    need(!one.files.has(CHOSEN), 'The choices were made already. Install it again to choose others.')
    await hold({ ...one, files: withFile(one.files, CHOSEN, `${JSON.stringify(readChosen(choices, given), null, 2)}\n`) }, id)
    return told(id)
  }

  /** What it wants more than it may. The list of dashboards needs it, so it never waits for an app. */
  const moreFor = (id: string, dashboard: Dashboard, chosenText: string | null) => {
    const every = grants.waitingEvery(id, dashboard.needs)
    const chosen = startsIn(dashboard, chosenText)
    const starts = Object.fromEntries(Object.entries(grants.waitingStarts(id, idsOf(chosen))).map(([app, ids]) => [app, chosen[app].filter((one) => ids.includes(one.id))]))
    const uses = knownIn(grants.waiting(id, dashboard.uses))
    return { uses, starts, every, chosen, isMore: grants.waits(id) || [uses, starts, every].some((one) => Object.keys(one).length) }
  }
  /** What still waits for a yes: a dashboard that came in, or one that uses more than it may. */
  const asking = async (id: string) => {
    if (waiting.has(id)) return { ...await told(id), isNew: true }
    const dashboard = await store.read(id)
    const { name, about, author, release, uses, needs, messages } = dashboard
    const more = moreFor(id, dashboard, (await store.file(id, CHOSEN))?.bytes.toString() ?? null)
    need(more.isMore, `"${name}" does not wait for anything.`)
    const wanted = Object.fromEntries(Object.entries(needs).filter(([, { many, kind }]) => many && Object.hasOwn(more.every, kind)))
    // Nobody said yes to this one yet, so all of it is said, also what it gets of what it was given before.
    const waits = grants.waits(id)
    const words = say(waits ? { uses, needs, messages } : { uses: more.uses, needs: wanted, messages: [] }, await actions.list(), more.starts, await countFor(wanted), waits && hasRights(id))
    const from = grants.fromOf(id)
    return { mark: markOf(words), uses, starts: idsOf(more.chosen), every: everyIn(needs), from, left: [], isPart: false, id, name, about, author, source: from && sourceOf(from), release: from?.version ?? (release && `v${release}`), suggested: id, updates: null, isNew: false, words, seen: [] }
  }

  /** Only for the person, and only for what they saw: `mark` is that of the words. */
  const agree = (id: string, { name, mark }: Given<'POST shared/id'>): Promise<string> => inTurn(async () => {
    const isNew = waiting.has(id)
    const asked = await asking(id)
    need(asked.mark === mark, 'It asks for something else than you saw. Load this page again.')
    const given = knownIn(asked.uses)
    if (!isNew) {
      const [, ...before] = await store.idsOf(id)
      await grants.give(id, { uses: given, starts: asked.starts, every: asked.every }, before)
      tellGiven(id)
      return id
    }
    const { files, into, updates, origin } = held(id)
    const target = updates?.name ?? into?.name ?? name
    if (!isDashboard(target)) throw new Error('Give it a name of small letters, digits and dashes, at most 32.')
    need(updates || into || (!(await store.versions(target)).length && !hasRights(target)), `There is or was a dashboard "${target}". Give this one another name.`)
    if (updates) need((await store.versions(target))[0]?.version === updates.base, `"${target}" was changed meanwhile. Press "Update" again.`)
    const base = updates?.base ?? into?.base ?? null
    await grants.giveWith(target, base as string | null, { uses: given, starts: asked.starts, every: asked.every, from: into ? null : asked.from }, await store.idsOf(target), async () =>
      store.save(target, base, updates ? await store.changesTo(target, files) : files, { by: into?.by ?? OTHERS, from: into ? null : origin, hasOthers: true, ...(!updates && { keepFor: shownOn(target) }) }))
    waiting = new Map([...waiting].filter(([other]) => other !== id))
    if (updates) tellGiven(target)
    return target
  })

  /** Where the files of a dashboard are from, and whether they are still those. Null for one of our own, also when only a part of it is from others. */
  const takenFrom = async (id: string) => (grants.isFromOthers(id) ? store.takenFrom(id, grants.fromOf(id)) : null)
  const originOf = async (id: string) => {
    const taken = await takenFrom(id)
    if (!taken) throw new Error(`"${id}" is not from a repository, so there are no versions of it elsewhere.`)
    return taken
  }
  const releases = async (id: string) => {
    const { origin } = await originOf(id)
    return { now: origin.commit, all: await repositories.releases(origin) }
  }
  /**
   * Brings another version. It keeps what someone chose. What it may do stays the same, and when that is not enough it waits for a yes.
   * Changes of the person go only when they say so, and stay in the versions.
   */
  const update = async (id: string, { version, to, isSure }: Given<'POST dashboards/id/update'>): Promise<Updated> => {
    const { origin, isChanged } = await originOf(id)
    need((await store.versions(id))[0]?.version === version, `"${id}" was changed meanwhile. Load this page again.`)
    if (isChanged && !isSure) return { isChanged: true }
    const all: readonly Release[] = to === undefined && origin.branch ? [] : await repositories.releases(origin)
    const wanted = to === undefined ? await repositories.newer(origin) ?? null : all.find(({ commit }) => commit === to) ?? null
    if (!wanted) throw new Error(to === undefined ? 'There is nothing newer.' : 'Its repository does not have this version.')
    const found = await repositories.bring(origin.address, origin.folder, wanted)
    if ('folders' in found) throw new Error('This version does not have this dashboard.')
    const next: Origin | null = found.origin && { ...found.origin, ...(origin.branch && { branch: origin.branch }) }
    return inTurn(async (): Promise<Updated> => {
      const chosen = (await store.file(id, CHOSEN))?.bytes.toString() ?? null
      if (moreFor(id, found.dashboard, chosen).isMore) return { asks: (await hold({ ...found, origin: next, updates: { name: id, base: version } })).id }
      const saved = await grants.giveWith(id, version as string, grants.keepFor(id, next), await store.idsOf(id), async () => store.save(id, version, await store.changesTo(id, found.files), { by: OTHERS, from: next }))
      tellGiven(id)
      return { version: saved }
    })
  }

  /** Puts the part of a block in a folder of another dashboard. A part from someone else waits for a yes first, because it can then do all that this page may. */
  const useBlock = async (block: string, name: string, base: unknown, by: string | null) => {
    const [from, to] = [await store.open(block), await store.open(name)]
    const [part, page] = [await store.read(block), await store.read(name)]
    if (!part.block) throw new Error(`"${block}" is not a block.`)
    need(to.version === base, `"${name}" was changed after the version that you started from. Look at the newest version first.`)
    const own = ['index.html', ABOUT, OLD_ABOUT, CHOSEN]
    const uses = join(page.uses, grants.of(block, part.uses))
    const text = String(to.files.get(ABOUT) ?? '')
    const about = readJson(WHOLE, isPackage(text) ? text : fromOld(name, String(to.files.get(OLD_ABOUT))))
    const connections = { ...Object.fromEntries(Object.entries(uses).map(([app, actions]) => [app, { ...about.aplat.connections[app], actions }])) }
    const parts = [...from.files].flatMap(([path, bytes]) => (own.includes(path) || !bytes ? [] : [[`blocks/${block}/${path}`, bytes] as const]))
    const files: Files = new Map([...parts, [ABOUT, Buffer.from(`${JSON.stringify({ ...about, aplat: { ...about.aplat, connections } }, null, 2)}\n`)]])
    const said = { address: `./blocks/${block}/${part.block}`, code: String(from.files.get(part.block)) }
    if (!grants.isFromOthers(block)) return { ...said, id: null, version: await store.save(name, base, files, { by, keepFor: shownOn(name) }) }
    const all: Files = new Map([...[...to.files].flatMap(([path, bytes]) => (bytes && path !== OLD_ABOUT ? [[path, bytes] as const] : [])), ...files])
    return { ...said, version: null, id: (await hold({ dashboard: { ...page, uses }, files: all, into: { name, base, by } })).id }
  }

  /** Whether a dashboard of this home waits for another yes. */
  const wantsMore = async (id: string) => {
    if (!grants.isFromOthers(id)) return false
    try {
      return moreFor(id, await store.read(id), (await store.file(id, CHOSEN))?.bytes.toString() ?? null).isMore
    } catch {
      return false
    }
  }

  /**
   * Saves what a computer publishes. One from others waits for a yes the first time, and later when it wants more than it may, and the
   * screens keep the version before until then. All else they show at once.
   */
  const publish = (id: string, base: string | null, isTheirs: boolean, save: (keepFor: readonly string[]) => Promise<string>) => inTurn(async () => {
    const screens = shownOn(id)
    const version = await (isTheirs && !grants.isFromOthers(id) ? grants.giveWith(id, base, { waits: true }, await store.idsOf(id), () => save(screens)) : save(screens))
    const isWaiting = await wantsMore(id)
    if (!isWaiting) {
      for (const screen of screens) await store.reveal(id, screen)
      tellGiven(id)
    }
    return { version, isWaiting }
  })

  /** Only where it is from, that the list asks all the time. */
  const cameFrom = async (id: string, version?: string | null) => (grants.isFromOthers(id) ? await store.originOf(id, version) ?? grants.fromOf(id) : null)
  const updates = openUpdates({
    newer: (origin) => repositories.newer(origin), mayAsk,
    installed: async () => new Map((await Promise.all((await store.list()).map(async ({ id, version }) => [id, await cameFrom(id, version).catch(() => null)] as const))).flatMap(([id, origin]) => (origin ? [[id, origin] as const] : []))),
  })
  /** Who made a dashboard of this home, where it is from, and whether there is a newer one. */
  const whence = async (id: string, dashboard: Dashboard | null, version?: string | null): Promise<Whence> => {
    const [from, by] = [await cameFrom(id, version), await store.begunBy(id)]
    const madeBy = from || by === OTHERS ? 'others' : by === APLAT ? 'aplat' : 'you'
    // Where they were until December 2026.
    const directory = madeBy === 'aplat' ? dashboard?.directory?.replace(/^kit\/examples\//, 'dashboards/') : null
    return {
      from, madeBy, author: dashboard?.author ?? null, wantsMore: await wantsMore(id),
      source: from ? sourceOf(from) : directory ? sourceOf({ address: OURS, folder: directory, commit: 'main' }) : null,
      release: from ? from.version ?? null : dashboard?.release ? `v${dashboard.release}` : null, update: from && updates.of(id, from.commit),
    }
  }

  /** One that git cannot read is still in the list, and so are all others. */
  const asKnown = (id: string): Whence => ({ from: grants.fromOf(id), madeBy: grants.isFromOthers(id) ? 'others' : 'you', author: null, source: null, release: null, update: null, wantsMore: false })

  return {
    /** `version` is the newest, when that is known. */
    whence: (id: string, dashboard: Dashboard | null, version?: string | null) => whence(id, dashboard, version).catch(() => asKnown(id)), lookForUpdates: updates.look, share, take, choose, asking, agree, useBlock, takenFrom, releases, update, publish,
    /** What to save for another version of the package here. What the person chose and added stays. */
    changesFor: store.changesTo,
    /** What came from others and nobody said yes to yet. */
    strangers: () => [...waiting.values()].filter(({ into }) => !into).map(({ files }) => without(files, isOwn)),
    /** The files of one that waits, for its page. */
    has: (id: string) => waiting.has(id),
    read: async (id: string) => held(id).dashboard,
    file: async (id: string, path: string) => {
      const { files, updates } = held(id)
      return updates && isOwn(path) ? store.file(updates.name, path) : typed(path, files.get(path) ?? null)
    },
    /** What "Download" gives. */
    zip: async (name: string) => zipOf(name, await packageOf(name)),
  }
}
export type Sharing = ReturnType<typeof openSharing>
