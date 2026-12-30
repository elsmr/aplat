import { readFile, readdir } from 'node:fs/promises'
import { names as ICONS } from '@elsmr/aplat-kit/icons.js'
import type { Actions } from '../actions/actions.ts'
import { listExamples } from '../app/examples.ts'
import { ABOUT, CHOSEN, chosenIn, readChanges, readChosen } from '@elsmr/aplat-dashboard'
import type { Dashboard } from '@elsmr/aplat-dashboard'
import type { Store } from '../dashboards/store.ts'
import { known as devices, panels } from '@elsmr/aplat-dashboard/panel'
import type { Panel } from '@elsmr/aplat-dashboard/panel'
import type { How, Pretended, Trial } from '../rehearse/rehearse.ts'
import type { FetchingScreen } from '../screens/picture.ts'
import type { Turns } from '@elsmr/aplat-api/schedule'
import { smallestText } from '@elsmr/aplat-dashboard/check'
import type { Look } from './look.ts'
import type { ToolInput, ToolOutput } from '@elsmr/aplat-api'
import { say } from './mcp.ts'
import type { Content, Doers } from './mcp.ts'

type Parts = {
  store: Pick<Store, 'list' | 'open' | 'read' | 'versions' | 'save' | 'goBack' | 'isBehind'>
  screens: readonly (Pick<FetchingScreen, 'id' | 'panel' | 'every'> & { state: () => { name: string, dashboard: string | null, dashboards: readonly string[], turns: Turns | null, isOnline: boolean, troubles?: Readonly<Record<string, string>> } })[]
  actions: Pick<Actions, 'list'>
  rehearse: (how: How) => Trial
  look: Look
  /** Shows the newest version of a dashboard on this screen. */
  show: (screen: string, dashboard: string) => Promise<unknown>
  /** Does what the app does with this command under `/api`, with the same checks. */
  app: (command: string, body?: object) => Promise<any>
  /** What is on the glass of a screen now, as a PNG. */
  glassOf: (screen: string) => Buffer
}

const MOST_LETTERS = 60_000
/** Of all files together, for who did not ask for some of them. */
const MOST_AT_ONCE = 120_000
const MOST_VERSIONS = 10
const MOST_OFFERED = 30
const LONGEST_ASKED = 500
const LONGEST_REPLY = 300

export const INSTRUCTIONS = 'Aplat shows pages on the e-ink screens in a home. You make those pages. Call the tool "start" first: it says how.'

const cut = (text: string) => (text.length > MOST_LETTERS ? `${text.slice(0, MOST_LETTERS)}\n... ${text.length - MOST_LETTERS} more letters` : text)
const json = (value: unknown) => cut(JSON.stringify(value) ?? 'nothing')

const KIT = new URL('../../../kit/', import.meta.url)
const SKILLS = new URL('../../../skills/', import.meta.url)
const EXAMPLE = [ABOUT, 'index.html']
/** What a file of the kit says about itself, and of each export its comment and first line. The code behind it is much longer. */
const DOCS = /(?:\/\*\*(?:(?!\*\/)[^])*\*\/\n)?export const [^\n]*|\/\*\*(?:(?!\*\/)[^])*\*\/\n(?=import)/g

/** The same text that an agent without this server reads. What is above it is only for finding it. */
const skill = async (path: string) => (await readFile(new URL(path, SKILLS), 'utf8')).replace(/^---\n[^]*?\n---\n+/, '')
const inKit = (path: string) => readFile(new URL(path, import.meta.resolve('@elsmr/aplat-kit/kit.css')), 'utf8')
const examples = async () => (await readdir(new URL('examples/', KIT), { withFileTypes: true })).filter((one) => one.isDirectory()).map(({ name }) => name)
const pictureOf = async (example: string, model: string): Promise<Content> =>
  ({ type: 'image', data: (await readFile(new URL(`pictures/${example}-${model}.png`, KIT))).toString('base64'), mimeType: 'image/png' })

const MOST_TOLD = 10
/** What would have happened. */
const sayPretended = (all: readonly Omit<Pretended, 'at'>[]) => (all.length ? ['Only pretended. On a real screen this would have been done:', ...all.slice(-MOST_TOLD).map(({ connection, action, input }) => `- ${json({ connection, action, input })}`), ...(all.length > MOST_TOLD ? [`- and ${all.length - MOST_TOLD} before`] : [])] : [])

const isSide = (side: number | undefined): side is number => Number.isInteger(side) && side! >= 200 && side! <= 4000
/** The screen that is meant: one of the home, or any size, also of a screen that nobody has. */
const panelFor = (screens: Parts['screens'], { screen, width, height, inches, shades, touch }: Partial<ToolInput<'dashboard_look'>>): { panel: Panel, name: string } => {
  if (width === undefined && height === undefined) {
    const found = screen === undefined ? screens[0] : screens.find(({ id }) => id === screen)
    if (found) return { panel: found.panel, name: found.state().name }
    if (screen !== undefined) throw new Error(`There is no screen "${screen}", only: ${screens.map(({ id }) => id).join(', ') || 'none'}.`)
    return { panel: panels['reterminal-e1003'], name: 'A screen' }
  }
  if (screen !== undefined) throw new Error('Give a "screen" or a size, not both.')
  if (!isSide(width) || !isSide(height)) throw new Error('Give "width" and "height" in pixels, each from 200 to 4000.')
  const known = Object.values(devices).find((one) => one.width === width && one.height === height)
  if (!known && !(inches && inches >= 2 && inches <= 60)) throw new Error('Say with "inches" how large this screen is from corner to corner.')
  const usual = known ?? { ...panels.trmnl, width: Math.ceil(width / 8) * 8, height }
  return {
    panel: { ...usual, dpi: inches ? Math.round(Math.hypot(width, height) / inches) : usual.dpi, shades: shades ?? usual.shades, touch: touch === undefined ? usual.touch : touch ? 'one' : 'none' },
    name: 'A screen',
  }
}

const sizeOf = (panel: Panel) => ({
  width: panel.width, height: panel.height, dpi: panel.dpi, millimetres: [panel.width, panel.height].map((side) => Math.round(side / panel.dpi * 25.4)).join(' x '),
  shades: panel.shades, touch: panel.touch !== 'none', smallestText: `${smallestText(panel)} px`,
})

/** What a dashboard names that is not there. */
const missingIn = async (uses: Dashboard['uses'], actions: Parts['actions']) => {
  const wanted = Object.entries(uses)
  if (!wanted.length) return []
  const all = await actions.list()
  return wanted.flatMap(([id, names]) => {
    const connection = all.find((one) => one.id === id)
    if (!connection) return [`"${id}" in "connections" is not an app that this Aplat knows. The page is only seen with data in "answers": tell the person.`]
    return names.filter((name) => connection.actions.length && !connection.actions.some((one) => one.name === name)).map((name) => `"${id}" has no action "${name}".`)
  })
}

type Ours = 'start' | 'kit' | 'screen_list' | 'screen_show' | 'connection_list' | 'connection_try' | 'dashboard_list' | 'dashboard_get' | 'dashboard_write' | 'dashboard_go_back' | 'dashboard_look' | 'dashboard_done'
  | 'dashboard_copy' | 'dashboard_delete' | 'dashboard_configure' | 'screen_remove' | 'screen_schedule' | 'screen_picture'
const asItIs = (content: readonly Content[]) => content
type Offer = { id: string, from: string, label: string }
const fitting = ({ id, from, label }: Offer) => ({ connection: from, id, label })
const lineEach = (all: object, before = '') => Object.entries(all).filter(([, one]) => one !== null).map(([name, one]) => `- ${before} ${name}: ${json(one)}`.replace('-  ', '- '))
const lines = (all: readonly unknown[], none: string) => say(...(all.length ? all.map(json) : [none]))

/** What the tools do that are not about dashboards of others. */
export const openTools = ({ store, screens, actions, rehearse, look, show, app, glassOf }: Parts): Pick<Doers, Ours> => {
  const shownOn = (dashboard: string) => screens.filter((screen) => screen.state().dashboards.includes(dashboard)).map(({ id }) => id)
  const troubleWith = (dashboard: string) => screens.map((screen) => screen.state().troubles?.[dashboard]).find(Boolean)
  const behindOn = (dashboard: string) => shownOn(dashboard).filter((screen) => store.isBehind(dashboard, screen))
  /** Only what somebody chose, without what is usual. */
  const chosenBy = async (dashboard: string) => chosenIn((await store.open(dashboard)).files.get(CHOSEN)?.toString())
  const why = (dashboard: string, asked: string | undefined, by: string | null, reply?: string) =>
    ({ asked: asked?.trim().slice(0, LONGEST_ASKED) || null, by, reply: reply?.trim().slice(0, LONGEST_REPLY) || null, keepFor: shownOn(dashboard) })

  const screenNow = (id: string) => {
    const found = screens.find((one) => one.id === id)
    if (!found) throw new Error(`There is no screen "${id}", only: ${screens.map((one) => one.id).join(', ') || 'none'}.`)
    const { dashboards, turns } = found.state()
    return { screen: id, dashboards: [...dashboards], turns }
  }
  const sayScreen = ({ screen, dashboards, turns }: ToolOutput<'screen_schedule'>) => say(
    `"${screen}" has, in this order: ${dashboards.join(', ') || 'nothing'}.`,
    turns === null ? 'It goes to the next one only when somebody turns it.' : 'every' in turns ? `It goes to the next one every ${turns.every} ${turns.unit}.` : `What comes when: ${json(turns)}`,
  )

  return {
    start: { run: async () => say(await readFile(new URL('start.md', import.meta.url), 'utf8'), await skill('aplat-dashboard/files.md')), tell: asItIs },
    kit: {
      run: async ({ example }) => {
        const all = await examples()
        if (example === undefined) {
          const [rules, style, ...code] = await Promise.all([skill('e-ink-pages/SKILL.md'), ...['kit.css', 'blocks.js', 'page.js'].map(inKit)])
          const asked = (await listExamples()).filter(({ id }) => all.includes(id)).map(({ id, ask }) => json({ example: id, asked: ask }))
          return [
            ...say(rules), ...say('=== /kit/blocks.js: each comment and the first line behind it', ...code.flatMap((one) => one.match(DOCS) ?? [])),
            ...say(`=== /kit/kit.css\n${style}`), ...say(`Icons: ${ICONS.join(', ')}`), ...say('Examples:', ...asked),
          ]
        }
        if (!all.includes(example)) throw new Error(`There is no example "${example}", only: ${all.join(', ')}.`)
        const files = await Promise.all(EXAMPLE.map(async (path) => say(`=== ${path}\n${cut(await readFile(new URL(`examples/${example}/${path}`, KIT), 'utf8'))}`)))
        return [...files.flat(), ...await Promise.all(['reterminal-e1003', 'trmnl'].map((model) => pictureOf(example, model)))]
      },
      tell: asItIs,
    },
    screen_list: {
      run: async () => ({ screens: screens.map(({ id, panel, every, state }) => {
        const { name, dashboard, dashboards, isOnline, troubles } = state()
        return { id, name, dashboard, dashboards: [...dashboards], isOnline, ...(Object.keys(troubles ?? {}).length && { troubles }), ...sizeOf(panel), changes: panel.listens === 'always' ? 'at once' : `fetches a picture every ${every} minutes, so no clock` }
      }) }),
      tell: ({ screens }) => lines(screens, 'There are no screens yet. You can still make a dashboard and look at it in any size.'),
    },
    screen_show: {
      run: async ({ dashboard, screen }) => {
        await show(screen, dashboard)
        return { screen, stillAnOlderVersionOn: behindOn(dashboard) }
      },
      tell: ({ screen, stillAnOlderVersionOn: behind }) => say(`"${screen}" shows it now.`, ...(behind.length ? [`Still an older version on: ${behind.join(', ')}.`] : [])),
    },
    connection_list: {
      run: async ({ connection }) => {
        const all = await actions.list()
        const one = all.find(({ id }) => id === connection)
        if (connection !== undefined && !one) throw new Error(`There is no connection "${connection}", only: ${all.map(({ id }) => id).join(', ') || 'none'}.`)
        if (one) return { connections: [{ ...one, actions: [...one.actions] }] }
        return { connections: all.map(({ actions, ...rest }) => ({ ...rest, actions: actions.map(({ name, what, changes }) => ({ name, what: what.slice(0, 200), ...(changes && { changes }) })) })) }
      },
      tell: ({ connections }) => lines(connections, 'Nothing is connected yet. Make the page and look at it in Demo, and tell the person what to connect.'),
    },
    connection_try: {
      run: async ({ connection, action, input = {} }) => {
        const one = (await actions.list()).find(({ id }) => id === connection)
        if (!one?.actions.some(({ name }) => name === action)) throw new Error(`There is no action "${action}" of "${connection}". See connection_list.`)
        const trial = rehearse({ way: 'look' })
        const answer = await trial.call(connection, action, input)
        return { answer, isMadeUp: trial.madeUp().length > 0, pretended: [...trial.pretended()] }
      },
      tell: ({ answer, isMadeUp, pretended }) => say(...sayPretended(pretended), ...(isMadeUp ? ['This answer is made up, only its form is right:'] : []), json(answer)),
    },
    dashboard_list: {
      run: async () => ({ dashboards: (await store.list()).map(({ id, dashboard, problem }) => {
        const [behind, trouble] = [behindOn(id), troubleWith(id)]
        return { id, name: dashboard?.name, onScreens: shownOn(id), ...(behind.length && { stillAnOlderVersionOn: behind }), ...(problem && { problem }), ...(trouble && { trouble }) }
      }) }),
      tell: ({ dashboards }) => lines(dashboards, 'There are no dashboards yet.'),
    },
    dashboard_get: {
      run: async ({ dashboard, files: asked }) => {
        const { version, files } = await store.open(dashboard)
        const all = [...files].map(([path, bytes]) => ({ path, text: bytes?.includes(0) ? null : String(bytes), bytes: bytes?.length ?? 0 }))
        const unknown = asked?.filter((path) => !files.has(path)) ?? []
        if (unknown.length) throw new Error(`"${dashboard}" has no ${unknown.join(', ')}, only: ${[...files.keys()].join(', ')}.`)
        const isLarge = all.reduce((sum, { text }) => sum + (text?.length ?? 0), 0) > MOST_AT_ONCE
        const isGiven = ({ path }: { path: string }) => (asked ? asked.includes(path) : !isLarge || path === ABOUT)
        return {
          version: String(version), onScreens: shownOn(dashboard),
          versions: (await store.versions(dashboard)).slice(0, MOST_VERSIONS).map(({ version, at, text, asked, by }) => ({ version, at, text, asked, by })),
          files: all.filter(isGiven), others: all.filter((one) => !isGiven(one)).map(({ path, bytes }) => ({ path, bytes })),
        }
      },
      tell: ({ version, onScreens, versions, files, others }) => [
        ...say(`Newest version: ${version}`, `On screens: ${onScreens.join(', ') || 'none'}`, ...versions.map(json)),
        ...files.flatMap(({ path, text, bytes }) => say(`=== ${path}${text === null ? ` (${bytes} bytes, not a text)` : `\n${cut(text)}`}`)),
        ...(others.length ? say(`Its other files. Ask for those that you need with "files":\n${others.map(({ path, bytes }) => `${path} (${bytes} bytes)`).join('\n')}`) : []),
      ],
    },
    dashboard_write: {
      run: async ({ dashboard, files, version = null, asked, reply }, client) => ({ version: await store.save(dashboard, version, readChanges(files), why(dashboard, asked, client, reply)) }),
      tell: ({ version }) => say(`Saved as version ${version}. Now look at it.`),
    },
    dashboard_go_back: {
      run: async ({ dashboard, version, to, asked }, client) => ({ version: await store.goBack(dashboard, version, to, why(dashboard, asked, client)) }),
      tell: ({ version }) => say(`Saved as version ${version}.`),
    },
    dashboard_look: {
      run: async ({ dashboard, answers, way, state, at, ...size }) => {
        const isMadeUp = answers !== undefined || state !== undefined || at !== undefined
        if (isMadeUp && way === 'look') throw new Error('"answers", "state" and "at" are only for Demo, so leave out "way" or make it "made-up".')
        const { panel, name } = panelFor(screens, size)
        const { version } = await store.open(dashboard)
        const missing = await missingIn((await store.read(dashboard)).uses, actions)
        const isDemo = isMadeUp || way === 'made-up'
        const { picture, problems, pretended, madeUp } = await look(dashboard, panel, { way: isMadeUp ? 'made-up' : way, ...(state !== undefined && { state }), ...(at !== undefined && { at }), ...(answers && { answers }) })
        const all = [...missing, ...problems]
        return [
          { type: 'image', data: picture.toString('base64'), mimeType: 'image/png' },
          ...say(`${name}: ${json(sizeOf(panel))}`, `Version ${version}`, ...(isDemo ? ['In Demo: nothing on it is real.'] : madeUp.length ? [`Not real, because it is not connected: ${madeUp.join(', ')}`] : []), ...sayPretended(pretended), ...(all.length ? ['What is wrong:', ...all.map((one) => `- ${one}`)] : ['No mistakes found. Now judge the picture yourself: is the most important thing the largest, and is every part right and in its place? Then the other states, and another size.'])),
        ]
      },
      tell: asItIs,
    },
    dashboard_copy: {
      run: ({ dashboard, name }) => app('POST dashboards', { copy: dashboard, ...(name !== undefined && { name }) }),
      tell: ({ id, version }) => say(`It is "${id}", version ${version}. No screen has it yet.`),
    },
    dashboard_delete: {
      run: async ({ dashboard }) => {
        const wasOn = shownOn(dashboard)
        await app(`DELETE dashboards/${dashboard}`)
        return { id: dashboard, wasOn }
      },
      tell: ({ id, wasOn }) => say(`"${id}" is gone${wasOn.length ? `, also from ${wasOn.join(', ')}` : ''}. For 30 days the person can put it back: Dashboards, Deleted.`),
    },
    dashboard_configure: {
      run: async ({ dashboard, choices: wanted, things }) => {
        const [{ needs, choices }, before] = [await store.read(dashboard), await app(`GET dashboards/${dashboard}/choices`)]
        const chosen = wanted && readChosen(choices, { ...await chosenBy(dashboard), ...wanted })
        const { mayChange } = await app('GET things')
        for (const name of Object.keys(things ?? {})) if (!mayChange && needs[name]?.can.length) throw new Error(`"${name}" could change something at home, and that is switched off. Only the person can switch it on: Data, in the app.`)
        for (const [need, { connection, id }] of Object.entries(things ?? {})) await app(`POST dashboards/${dashboard}/need`, { need, from: connection, thing: id })
        if (chosen) await app(`POST dashboards/${dashboard}`, { version: (await store.open(dashboard)).version, files: { [CHOSEN]: `${JSON.stringify(chosen, null, 2)}\n` } })
        const [now, offers, given] = [chosen ? await app(`GET dashboards/${dashboard}/choices`) : before, await app(`GET dashboards/${dashboard}/offers`), (await app('GET dashboards')).find(({ id }: { id: string }) => id === dashboard)]
        return {
          version: given.version, choices: now.choices, chosen: now.chosen, offers: now.offers,
          things: given.needs.filter((one: { many?: boolean }) => !one.many).map(({ name, ask, kind, now: has }: { name: string, ask?: string, kind: string, now: Offer | null }) =>
            ({ name, asks: ask ?? kind, now: has && fitting(has), fits: offers[name].slice(0, MOST_OFFERED).map(fitting) })),
        }
      },
      tell: ({ version, choices, chosen, offers, things }) => say(
        `Version ${version}`, 'What there is to choose:', ...lineEach(choices), `Chosen now, or the usual: ${json(chosen)}`, ...lineEach(offers, 'What fits for'),
        ...(things.length ? ['Things of the home that it has a name for:', ...things.map(json)] : []),
      ),
    },
    screen_remove: {
      run: async ({ dashboard, screen }) => {
        const { dashboards } = screenNow(screen)
        if (!dashboards.includes(dashboard)) throw new Error(`"${screen}" does not have "${dashboard}", only: ${dashboards.join(', ') || 'nothing'}.`)
        await app(`POST screens/${screen}`, { dashboards: dashboards.filter((one) => one !== dashboard) })
        return screenNow(screen)
      },
      tell: sayScreen,
    },
    screen_schedule: {
      run: async ({ screen, order, every, unit, plans, other, manual }) => {
        const { dashboards } = screenNow(screen)
        if ([every, plans, manual || undefined].filter((one) => one !== undefined).length > 1) throw new Error('Take one of "every", "plans" and "manual".')
        if (order && !dashboards.every((one) => order.includes(one))) throw new Error(`"order" must have each of its dashboards: ${dashboards.join(', ') || 'none'}. One goes off it with screen_remove.`)
        const turns = every !== undefined ? { every, unit } : plans !== undefined ? { plans, other: other ?? null } : manual ? null : undefined
        if (order || turns !== undefined) await app(`POST screens/${screen}`, { ...(order && { dashboards: order }), ...(turns !== undefined && { turns }) })
        return screenNow(screen)
      },
      tell: sayScreen,
    },
    screen_picture: { run: async ({ screen }) => { screenNow(screen); return [{ type: 'image', data: glassOf(screen).toString('base64'), mimeType: 'image/png' }] }, tell: asItIs },
    dashboard_done: {
      run: async ({ dashboard }) => ({ version: String((await store.open(dashboard)).version) }),
      tell: ({ version }) => say(`The person sees that version ${version} is ready.`),
    },
  }
}
