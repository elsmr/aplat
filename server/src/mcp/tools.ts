import { readFile, readdir } from 'node:fs/promises'
import { names as ICONS } from '../../../kit/icons.js'
import type { Actions } from '../actions/actions.ts'
import type { Samples } from '../actions/visit.ts'
import { readChanges } from '../dashboards/dashboard.ts'
import type { Store } from '../dashboards/store.ts'
import { known as devices, panels } from '../panels/panel.ts'
import type { Panel } from '../panels/panel.ts'
import type { How, Pretended, Trial } from '../rehearse/rehearse.ts'
import { STATES, WAYS, readState, readWay } from '../rehearse/ways.ts'
import type { FetchingScreen } from '../screens/picture.ts'
import { smallestText } from './look.ts'
import type { Look, SafeWay } from './look.ts'
import type { Content, Input, Tool } from './mcp.ts'

type Parts = {
  store: Pick<Store, 'list' | 'open' | 'versions' | 'save' | 'goBack' | 'isBehind'>
  screens: readonly (Pick<FetchingScreen, 'id' | 'panel' | 'every'> & { state: () => { name: string, dashboard: string | null, dashboards: readonly string[], isOnline: boolean, troubles?: Readonly<Record<string, string>> } })[]
  actions: Pick<Actions, 'list'>
  rehearse: (how: Omit<How, 'way'> & { way: SafeWay }) => Trial
  look: Look
  /** Shows the newest version of a dashboard on this screen. */
  show: (screen: string, dashboard: string) => Promise<unknown>
}

const MOST_LETTERS = 60_000
const MOST_VERSIONS = 10
const LONGEST_ASKED = 500
const LONGEST_REPLY = 300

export const INSTRUCTIONS = 'Aplat shows pages on the e-ink screens in a home. You make those pages. Call the tool "start" first: it says how.'

const say = (...lines: readonly string[]): Content[] => [{ type: 'text', text: lines.join('\n') }]
const cut = (text: string) => (text.length > MOST_LETTERS ? `${text.slice(0, MOST_LETTERS)}\n... ${text.length - MOST_LETTERS} more letters` : text)
const json = (value: unknown) => cut(JSON.stringify(value) ?? 'nothing')
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const parse = (bytes: Buffer | null | undefined): Record<string, unknown> => {
  try {
    return Object(JSON.parse(String(bytes)))
  } catch {
    return {}
  }
}

const KIT = new URL('../../../kit/', import.meta.url)
const EXAMPLE = ['dashboard.json', 'index.html', 'sample.json']
/** What a file of the kit says about itself, and of each export its comment and first line. The code behind it is much longer. */
const DOCS = /(?:\/\*\*(?:(?!\*\/)[^])*\*\/\n)?export const [^\n]*|\/\*\*(?:(?!\*\/)[^])*\*\/\n(?=import)/g

const inKit = (path: string) => readFile(new URL(path, KIT), 'utf8')
const examples = async () => (await readdir(new URL('examples/', KIT), { withFileTypes: true })).filter((one) => one.isDirectory()).map(({ name }) => name)
const pictureOf = async (example: string, model: string): Promise<Content> =>
  ({ type: 'image', data: (await readFile(new URL(`pictures/${example}-${model}.png`, KIT))).toString('base64'), mimeType: 'image/png' })

/** The examples with other answers in their place. */
export const mix = (samples: Samples, answers: Samples): Samples => ({ ...samples, ...Object.fromEntries(Object.entries(answers).map(([name, one]) => [name, { ...Object(samples[name]), ...Object(one) }])) })

const readAnswers = (answers: Record<string, unknown>): Samples => {
  if (!Object.values(answers).every(isObject)) throw new Error('"answers" must look like sample.json: { "<connection>": { "<action>": <answer> } }.')
  return answers as Samples
}

const SAFE = WAYS.filter(({ id }) => id !== 'live')
/** What an agent may choose. Undefined when it says nothing. */
const readSafe = (way: unknown): SafeWay | undefined => {
  if (way === undefined) return undefined
  const read = readWay(way)
  if (read === 'live') throw new Error(`Only the person can try a dashboard live, in the app. Choose one of: ${SAFE.map(({ id }) => id).join(', ')}.`)
  return read
}
const MOST_TOLD = 10
/** What would have happened. */
const sayPretended = (all: readonly Pretended[]) => (all.length ? ['Only pretended. On a real screen this would have been done:', ...all.slice(-MOST_TOLD).map(({ connection, action, input }) => `- ${json({ connection, action, input })}`), ...(all.length > MOST_TOLD ? [`- and ${all.length - MOST_TOLD} before`] : [])] : [])

/** The screen that is meant: one of the home, or any size, also of a screen that nobody has. */
const panelFor = (screens: Parts['screens'], { screen, width, height, inches, shades, touch }: Input): { panel: Panel, name: string } => {
  if (width === undefined && height === undefined) {
    const found = screen === undefined ? screens[0] : screens.find(({ id }) => id === screen)
    if (found) return { panel: found.panel, name: found.state().name }
    if (screen !== undefined) throw new Error(`There is no screen "${screen}", only: ${screens.map(({ id }) => id).join(', ') || 'none'}.`)
    return { panel: panels['reterminal-e1003'], name: 'A screen' }
  }
  if (screen !== undefined) throw new Error('Give a "screen" or a size, not both.')
  if (![width, height].every((side) => Number.isInteger(side) && side >= 200 && side <= 4000)) throw new Error('Give "width" and "height" in pixels, each from 200 to 4000.')
  const known = Object.values(devices).find((one) => one.width === width && one.height === height)
  if (!known && !(inches >= 2 && inches <= 60)) throw new Error('Say with "inches" how large this screen is from corner to corner.')
  if (![undefined, 2, 4, 16].includes(shades)) throw new Error('"shades" must be 2, 4 or 16.')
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

/** What `uses` names that is not there, and which examples are missing. */
const missingIn = async (uses: Record<string, unknown>, samples: Record<string, unknown>, actions: Parts['actions']) => {
  const wanted = Object.entries(uses)
  if (!wanted.length) return []
  const all = await actions.list()
  return wanted.flatMap(([id, names]) => {
    const connection = all.find((one) => one.id === id)
    if (!Array.isArray(names)) return [`"uses" in dashboard.json must have a list of actions for "${id}".`]
    return [
      ...(connection ? [] : [`"${id}" in "uses" is not a connection here. That is fine for a page with examples: tell the person.`]),
      ...names.flatMap((name) => {
        const action = connection?.actions.find((one) => one.name === name)
        const isThere = Object.keys(Object(samples[id])).some((key) => key === name || key.startsWith(`${name} `))
        return [
          ...(connection?.actions.length && !action ? [`"${id}" has no action "${name}".`] : []),
          ...(action?.changes || isThere ? [] : [`sample.json has no example answer for "${name}" of "${id}".`]),
        ]
      }),
    ]
  })
}

/** What an agent can do here, in plain words, because an agent reads them. */
export const openTools = ({ store, screens, actions, rehearse, look, show }: Parts): readonly Tool[] => {
  const shownOn = (dashboard: string) => screens.filter((screen) => screen.state().dashboards.includes(dashboard)).map(({ id }) => id)
  const troubleWith = (dashboard: string) => screens.map((screen) => screen.state().troubles?.[dashboard]).find(Boolean)
  const behindOn = (dashboard: string) => shownOn(dashboard).filter((screen) => store.isBehind(dashboard, screen))
  const why = (dashboard: string, asked: string | undefined, by: string | null, reply?: string) =>
    ({ asked: asked?.trim().slice(0, LONGEST_ASKED) || null, by, reply: reply?.trim().slice(0, LONGEST_REPLY) || null, keepFor: shownOn(dashboard) })
  const DASHBOARD = { type: 'string', description: 'The id of the dashboard: small letters, digits and dashes, like washing-clock.' } as const
  const ASKED = { type: 'string', description: 'What the person asked for, in one sentence and in their words. It is kept with this version.' } as const
  const WAY = { type: 'string', description: `Where the data comes from. ${SAFE.map(({ id, what }) => `"${id}": ${what}`).join(' ')} Usually "look", and then an app that is not connected gets made-up data.` } as const
  const VERSION = { type: 'string', description: 'The newest version, that you started from. Leave it out only for a new dashboard.' } as const

  return [
    {
      name: 'start', isReadOnly: true, fields: {},
      description: 'Read this first: how to work, and what a page can use.',
      run: async () => say(await readFile(new URL('start.md', import.meta.url), 'utf8')),
    },
    {
      name: 'kit', isReadOnly: true, fields: { example: { type: 'string', description: 'The id of one example, to get its files and what it looks like.' } },
      description: 'What every page is made of: the rules, the blocks with what they take, the style, the icons, and a list of examples. Then give the example that is nearest to what you make.',
      run: async ({ example }) => {
        const all = await examples()
        if (example === undefined) {
          const [rules, style, ...code] = await Promise.all(['rules.md', 'kit.css', 'blocks.js', 'page.js'].map(inKit))
          const asked = await Promise.all(all.map(async (id) => json({ example: id, asked: JSON.parse(await inKit(`examples/${id}/dashboard.json`)).ask })))
          return [
            ...say(rules), ...say('=== /kit/blocks.js: each comment and the first line behind it', ...code.flatMap((one) => one.match(DOCS) ?? [])),
            ...say(`=== /kit/kit.css\n${style}`), ...say(`Icons: ${ICONS.join(', ')}`), ...say('Examples:', ...asked),
          ]
        }
        if (!all.includes(example)) throw new Error(`There is no example "${example}", only: ${all.join(', ')}.`)
        const files = await Promise.all(EXAMPLE.map(async (path) => say(`=== ${path}\n${cut(await inKit(`examples/${example}/${path}`))}`)))
        return [...files.flat(), ...await Promise.all(['reterminal-e1003', 'trmnl'].map((model) => pictureOf(example, model)))]
      },
    },
    {
      name: 'screens', isReadOnly: true, fields: {},
      description: 'The screens in this home: their size, which dashboards they have, and which of those they show now (dashboard).',
      run: async () => say(...(screens.length ? screens.map(({ id, panel, every, state }) => {
        const { name, dashboard, dashboards, isOnline, troubles } = state()
        return json({ id, name, dashboard, dashboards, isOnline, ...(Object.keys(troubles ?? {}).length && { troubles }), ...sizeOf(panel), changes: panel.listens === 'always' ? 'at once' : `fetches a picture every ${every} minutes, so no clock` })
      }) : ['There are no screens yet. You can still make a dashboard and look at it in any size.'])),
    },
    {
      name: 'connections', isReadOnly: true,
      description: 'The apps in this home that a page can get data from, with what they can do. Give a connection to see the input of each action.',
      fields: { connection: { type: 'string', description: 'The id of one connection.' } },
      run: async ({ connection }) => {
        const all = await actions.list()
        const one = all.find(({ id }) => id === connection)
        if (connection !== undefined && !one) throw new Error(`There is no connection "${connection}", only: ${all.map(({ id }) => id).join(', ') || 'none'}.`)
        if (one) return say(json(one))
        if (!all.length) return say('Nothing is connected yet. Make the page with examples in sample.json, and tell the person what to connect.')
        return say(...all.map(({ actions, ...rest }) => json({ ...rest, actions: actions.map(({ name, what, changes }) => ({ name, what: what.slice(0, 200), ...(changes && { changes }) })) })))
      },
    },
    {
      name: 'try_action', isReadOnly: true, required: ['connection', 'action'],
      description: 'Asks a connection for real, to see what an answer looks like. An action that may change something is only pretended. Without the app the answer is made up from the form of earlier ones.',
      fields: {
        connection: { type: 'string', description: 'The id of the connection.' },
        action: { type: 'string', description: 'The name of the action.' },
        input: { type: 'object', description: 'What the action needs, see connections.' },
        way: WAY,
      },
      run: async ({ connection, action, input = {}, way }) => {
        const one = (await actions.list()).find(({ id }) => id === connection)
        if (!one?.actions.some(({ name }) => name === action)) throw new Error(`There is no action "${action}" of "${connection}". See the tool connections.`)
        const trial = rehearse({ way: readSafe(way) ?? 'look' })
        const answer = await trial.call(connection, action, input)
        return say(...sayPretended(trial.pretended()), ...(trial.madeUp().length ? ['This answer is made up, only its form is right:'] : []), json(answer))
      },
    },
    {
      name: 'dashboards', isReadOnly: true, fields: { dashboard: DASHBOARD },
      description: 'All dashboards. Give one to read its files, its newest version and the versions before.',
      run: async ({ dashboard }) => {
        if (dashboard === undefined) {
          const all = await store.list()
          return say(...(all.length ? all.map(({ id, dashboard, problem }) =>
            json({ id, name: dashboard?.name, onScreens: shownOn(id), ...(behindOn(id).length && { stillAnOlderVersionOn: behindOn(id) }), ...(problem && { problem }), ...(troubleWith(id) && { trouble: troubleWith(id) }) })) : ['There are no dashboards yet.']))
        }
        const { version, files } = await store.open(dashboard)
        const versions = (await store.versions(dashboard)).slice(0, MOST_VERSIONS)
        return [
          ...say(`Newest version: ${version}`, `On screens: ${shownOn(dashboard).join(', ') || 'none'}`, ...versions.map(({ version, at, text, asked, by }) => json({ version, at, text, asked, by }))),
          ...[...files].flatMap(([path, bytes]) => say(`=== ${path}${bytes?.includes(0) ? ` (${bytes.length} bytes, not a text)` : `\n${cut(String(bytes))}`}`)),
        ]
      },
    },
    {
      name: 'write_dashboard', isReadOnly: false, required: ['dashboard', 'files'],
      description: 'Makes a dashboard or changes its files. Every write is a version that you can go back to. No screen changes until show.',
      fields: {
        dashboard: DASHBOARD,
        files: { type: 'object', description: 'The files to write, each with its whole text: { "index.html": "...", "logo.png": { "base64": "..." }, "old.js": null }. null deletes. What you leave out stays. A new dashboard needs index.html, dashboard.json and sample.json.' },
        version: VERSION,
        asked: ASKED,
        reply: { type: 'string', description: 'What you made or changed, for the person: one or two short sentences without words about code. They read it next to the page.' },
      },
      run: async ({ dashboard, files, version = null, asked, reply }, client) => {
        const saved = await store.save(dashboard, version, readChanges(files), why(dashboard, asked, client, reply))
        return say(`Saved as version ${saved}. Now look at it.`)
      },
    },
    {
      name: 'go_back', isReadOnly: false, required: ['dashboard', 'version', 'to'],
      description: 'Makes an older version of a dashboard the newest again. This can be undone in the same way.',
      fields: { dashboard: DASHBOARD, version: VERSION, to: { type: 'string', description: 'The older version, from dashboards.' }, asked: ASKED },
      run: async ({ dashboard, version, to, asked }, client) => say(`Saved as version ${await store.goBack(dashboard, version, to, why(dashboard, asked, client))}.`),
    },
    {
      name: 'look', isReadOnly: true, required: ['dashboard'],
      description: 'A picture of the newest version exactly as a screen shows it, and what is wrong with it: errors, text that is too small or cut off, what does not fit. Look after every write, at each state and in two sizes. Nothing in the home changes: what the page wants to change is pretended and listed.',
      fields: {
        dashboard: DASHBOARD,
        screen: { type: 'string', description: 'The id of a screen. Without this and without a size it is the first screen.' },
        width: { type: 'number', description: 'In pixels, for a screen that is not in this home. 800 x 480 is a TRMNL, 1072 x 1448 a Kindle, 1872 x 1404 a 10.3 inch reTerminal.' },
        height: { type: 'number', description: 'In pixels.' },
        inches: { type: 'number', description: 'From corner to corner. Needed for other sizes than those three.' },
        shades: { type: 'number', description: '2 for only black and white, else 4 or 16 shades of grey.' },
        touch: { type: 'boolean', description: 'Whether that screen can be touched.' },
        answers: { type: 'object', description: 'Other data for this picture only, to see another state: { "<connection>": { "<action>": <answer> } }. What you leave out comes from sample.json, or is made up.' },
        way: WAY,
        state: { type: 'string', description: `Another state of made-up data. ${STATES.map(({ id, what }) => `"${id}": ${what}`).join(' ')}` },
        seed: { type: 'string', description: 'Any word, for other made-up data. The same word gives the same data.' },
      },
      run: async ({ dashboard, answers, way, state, seed, ...size }) => {
        const asked = readSafe(way)
        const isMadeUp = answers !== undefined || state !== undefined
        if (isMadeUp && asked === 'look') throw new Error('"answers" and "state" are only for made-up data, so leave out "way" or make it "made-up".')
        const { panel, name } = panelFor(screens, size)
        const { version, files } = await store.open(dashboard)
        const samples = parse(files.get('sample.json')) as Samples
        const missing = await missingIn(Object(parse(files.get('dashboard.json')).uses), samples, actions)
        const { picture, problems, pretended, madeUp } = await look(dashboard, panel, {
          way: isMadeUp ? 'made-up' : asked, seed, ...(state !== undefined && { state: readState(state) }), ...(answers && { answers: mix(samples, readAnswers(answers)) }),
        })
        const all = [...missing, ...problems]
        return [
          { type: 'image', data: picture.toString('base64'), mimeType: 'image/png' },
          ...say(`${name}: ${json(sizeOf(panel))}`, `Version ${version}`, ...(madeUp.length ? [`Not real, from sample.json or made up: ${madeUp.join(', ')}`] : []), ...sayPretended(pretended), ...(all.length ? ['What is wrong:', ...all.map((one) => `- ${one}`)] : ['No mistakes found. Now judge the picture yourself: is the most important thing the largest, and is every part right and in its place? Then the other states, and another size.'])),
        ]
      },
    },
    {
      name: 'show', isReadOnly: false, required: ['dashboard', 'screen'],
      description: 'Puts the newest version of a dashboard on one screen in the home, now. The dashboards that it has already stay, and people turn between them. Other screens keep theirs. People see it, so do this only when they asked for it.',
      fields: { dashboard: DASHBOARD, screen: { type: 'string', description: 'The id of the screen.' } },
      run: async ({ dashboard, screen }) => {
        await show(screen, dashboard)
        const behind = behindOn(dashboard)
        return say(`"${screen}" shows it now.`, ...(behind.length ? [`Still an older version on: ${behind.join(', ')}.`] : []))
      },
    },
    {
      name: 'done', isReadOnly: true, required: ['dashboard'], fields: { dashboard: DASHBOARD },
      description: 'Says in the app that you are ready with a dashboard. Until then the person cannot choose anything for it there. Not needed after show, which says it too.',
      run: async ({ dashboard }) => {
        const { version } = await store.open(dashboard)
        return say(`The person sees that version ${version} is ready.`)
      },
    },
  ]
}
