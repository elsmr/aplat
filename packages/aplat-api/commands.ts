import * as v from 'valibot'
import { STATES, WAYS } from './ways.ts'
import { DAYS, TURNS, UNITS } from './schedule.ts'

/**
 * All that one can ask of Aplat from outside of the app: first a thing, then what to do with it. The command `aplat` (cli/aplat.ts) and the tools
 * that agents get over MCP (`server/src/mcp/tools.ts`, `server/src/share/tools.ts`) are both made from this list, with their help, checks and types.
 */
export const THINGS = { dashboard: 'Make, see and publish dashboards', screen: 'What is on your screens', connection: 'The data that a page can use' } as const

const words = (text: string) => v.pipe(v.string(), v.description(text))
const maybe = (text: string) => v.optional(words(text))
const flag = (text: string) => v.optional(v.pipe(v.boolean(), v.description(text)))
const number = (text: string) => v.optional(v.pipe(v.number(), v.description(text)))
const anything = v.record(v.string(), v.unknown())
const nothing = v.strictObject({})

/** It also becomes a part of an address, so it has nothing else in it. */
const id = (text: string) => v.pipe(v.string(), v.regex(/^[a-z0-9-]{1,40}$/, 'An id has only small letters, digits and dashes.'), v.description(text))
const DASHBOARD = id('The id of the dashboard: small letters, digits and dashes, like washing-clock.')
const SCREEN = id('The id of the screen.')
const VERSION = 'The newest version, that you started from.'
const ASKED = maybe('What the person asked for, in one sentence and in their words. It is kept with this version.')
const SAFE = WAYS.filter(({ id }) => id !== 'live')
const ONLY_SAFE = `Only the person can try a dashboard live, in the app. Choose one of: ${SAFE.map(({ id }) => id).join(', ')}.`
export const KINDS = ['reterminal-e1003', 'trmnl', 'kindle-paperwhite-3'] as const
const STATE = v.picklist(STATES.map(({ id }) => id))
const FOLDER = maybe('the folder of the dashboard, else this one')
const LIVE = flag('asks your real apps, after aplat login. What would change something is only pretended')

/** What an agent reads and sees. For what is only text there is no better form. */
export const CONTENT = v.variant('type', [v.object({ type: v.literal('text'), text: v.string() }), v.object({ type: v.literal('image'), data: v.string(), mimeType: v.string() })])
const READ = v.array(CONTENT)
const SAVED = v.object({ version: v.string() })
const PUT = v.object({ folder: v.string() })
const ACTION = v.object({ name: v.string(), what: v.string(), changes: v.optional(v.boolean()), input: v.optional(v.unknown()) })
const CONNECTIONS = v.object({ connections: v.array(v.looseObject({ id: v.string(), name: v.optional(v.string()), actions: v.array(ACTION) })) })

const DASHBOARDS = v.object({ dashboards: v.array(v.object({ id: v.string(), name: v.optional(v.string()), onScreens: v.array(v.string()), stillAnOlderVersionOn: v.optional(v.array(v.string())), problem: v.optional(v.string()), trouble: v.optional(v.string()) })) })
const SCREENS = v.object({ screens: v.array(v.looseObject({ id: v.string(), name: v.string(), dashboard: v.nullable(v.string()), dashboards: v.array(v.string()), isOnline: v.boolean() })) })
const SHOWN = v.object({ screen: v.string(), stillAnOlderVersionOn: v.array(v.string()) })

/** One of these: it is another version now, it waits for a yes at an address, or somebody changed it here. */
const UPDATED = v.union([v.object({ version: v.string() }), v.object({ asks: v.string() }), v.object({ isChanged: v.literal(true) })])
const COPIED = v.object({ id: v.string(), version: v.string() })
const FITS = v.object({ connection: v.string(), id: v.string(), label: v.string() })
const GONE = v.object({ id: v.string(), wasOn: v.array(v.string()) })
const ON_SCREEN = v.object({ screen: v.string(), dashboards: v.array(v.string()), turns: v.nullable(TURNS) })
/** What only a person does, in the app. No tool and no command has it. */
export const ONLY_A_PERSON = ['say yes to a dashboard from others', 'who has access', 'keys and addresses of connections', 'whether anything may change something at home', 'backup and restore', 'updates of Aplat and of screens', 'trying a dashboard live'] as const

type Schema = v.GenericSchema
type Input = Schema & { entries: Readonly<Record<string, Schema>> }
/** What one types: `args` are those of `input` that stand behind it in this order, all others are options like `--port`. */
type Typed = { says: string, args: readonly string[], input: Input, output: Schema, /** Works only after `aplat login`. */ needsLogin?: true }
/** What an agent has. It is called like `dashboard_look`. */
type ForAgents = { says: string, input: Input, output: Schema, isReadOnly: boolean }
type Command = { thing: keyof typeof THINGS | null, verb: string, typed?: Typed, tool?: ForAgents }

export const COMMANDS = [
  {
    thing: 'dashboard', verb: 'list',
    typed: { says: 'the dashboards in your Aplat', args: [], input: nothing, output: DASHBOARDS, needsLogin: true },
    tool: {
      says: 'All dashboards, with the screens that have them.', isReadOnly: true, input: nothing, output: DASHBOARDS,
    },
  },
  {
    thing: 'dashboard', verb: 'get',
    typed: {
      says: 'puts one in a folder: of your Aplat, of a repository, or from a zip', args: ['from', 'folder'],
      input: v.strictObject({ from: words('its name or address'), folder: maybe('which one, when there is more than one at that address') }), output: PUT,
    },
    tool: {
      says: 'The files of a dashboard, its newest version and the versions before. Of a large one it only names the files: then ask for those that you need.', isReadOnly: true,
      input: v.strictObject({ dashboard: DASHBOARD, files: v.optional(v.pipe(v.array(v.string()), v.description('Only these, like ["app.js", "style.css"].'))) }),
      output: v.object({
        version: v.string(), onScreens: v.array(v.string()), versions: v.array(v.object({ version: v.string(), at: v.string(), text: v.string(), asked: v.nullable(v.string()), by: v.nullable(v.string()) })),
        files: v.array(v.object({ path: v.string(), text: v.nullable(v.string()), bytes: v.number() })),
        others: v.array(v.object({ path: v.string(), bytes: v.number() })),
      }),
    },
  },
  {
    thing: 'dashboard', verb: 'dev',
    typed: {
      says: 'shows it as on the screen, and follows every save', args: ['folder'],
      input: v.strictObject({ folder: FOLDER, port: maybe('usually 4190'), 'no-open': flag('does not open the browser') }), output: v.object({ address: v.string() }),
    },
  },
  {
    thing: 'dashboard', verb: 'picture',
    typed: {
      says: 'writes a picture of it, and says what is wrong', args: ['folder'],
      input: v.strictObject({
        folder: FOLDER, on: v.optional(v.pipe(v.picklist(KINDS), v.description(`which kind of screen: ${KINDS.join(', ')}`))), state: v.optional(v.pipe(STATE, v.description(`made-up data: ${STATES.map(({ id }) => id).join(', ')}`))),
        at: maybe('as at 18:00, or at 2026-12-29T18:00'), out: maybe('usually .aplat/picture.png in the folder'), browser: maybe('a Chrome, Edge or Chromium, when it is not found. Or set APLAT_BROWSER'),
      }),
      output: v.object({ file: v.string(), problems: v.array(v.string()) }),
    },
  },
  {
    thing: 'dashboard', verb: 'publish',
    typed: {
      says: 'puts the folder in your Aplat, as a new version', args: ['folder'], needsLogin: true,
      input: v.strictObject({ folder: FOLDER, as: maybe('under another name than its own'), over: flag('takes the place of what somebody changed in Aplat. That stays as a version') }),
      output: v.object({ address: v.string(), id: v.string(), version: v.string(), isWaiting: v.boolean() }),
    },
  },
  {
    thing: 'dashboard', verb: 'write',
    tool: {
      says: 'Makes a dashboard or changes its files. Every write is a version that you can go back to. No screen changes until screen_show.', isReadOnly: false,
      input: v.strictObject({
        dashboard: DASHBOARD,
        files: v.pipe(anything, v.description('The files to write, each with its whole text: { "index.html": "...", "logo.png": { "base64": "..." }, "old.js": null }. null deletes. What you leave out stays. A new dashboard needs index.html and package.json.')),
        version: maybe(`${VERSION} Leave it out only for a new dashboard.`), asked: ASKED,
        reply: maybe('What you made or changed, for the person: one or two short sentences without words about code. They read it next to the page.'),
      }),
      output: SAVED,
    },
  },
  {
    thing: 'dashboard', verb: 'go_back',
    tool: {
      says: 'Makes an older version of a dashboard the newest again. This can be undone in the same way.', isReadOnly: false,
      input: v.strictObject({ dashboard: DASHBOARD, version: words(VERSION), to: words('The older version, from dashboard_get.'), asked: ASKED }), output: SAVED,
    },
  },
  {
    thing: 'dashboard', verb: 'look',
    tool: {
      says: 'A picture of the newest version exactly as a screen shows it, and what is wrong with it: errors, text that is too small or cut off, what does not fit. Look after every write, at each state and in two sizes. Nothing in the home changes: what the page wants to change is pretended and listed.', isReadOnly: true,
      input: v.strictObject({
        dashboard: DASHBOARD, screen: maybe('The id of a screen. Without this and without a size it is the first screen.'),
        width: number('In pixels, for a screen that is not in this home. 800 x 480 is a TRMNL, 1072 x 1448 a Kindle, 1872 x 1404 a 10.3 inch reTerminal.'), height: number('In pixels.'),
        inches: number('From corner to corner. Needed for other sizes than those three.'), shades: v.optional(v.pipe(v.picklist([2, 4, 16], '"shades" must be 2, 4 or 16.'), v.description('2 for only black and white, else 4 or 16 shades of grey.'))), touch: flag('Whether that screen can be touched.'),
        answers: v.optional(v.pipe(v.record(v.string(), anything, '"answers" must be like { "<connection>": { "<action>": <answer> } }.'), v.description('Other data for this picture only, to see another state: { "<connection>": { "<action>": <answer> } }. What you leave out is that of Demo.'))),
        way: v.optional(v.pipe(v.picklist(SAFE.map(({ id }) => id as 'look' | 'made-up'), ONLY_SAFE), v.description(`Where the data comes from. ${SAFE.map(({ id, what }) => `"${id}": ${what}`).join(' ')} Usually "look", and then an app that is not connected gets made-up data.`))),
        at: v.optional(v.pipe(v.string(), v.regex(/^\d{4}-(0\d|1[0-2])-[0-3]\dT([01]\d|2[0-3]):[0-5]\d$/, '"at" must be a moment, like "2026-12-29T07:00".'), v.description('As it is at this moment, like "2026-12-29T07:00". Only in Demo.'))),
        state: v.optional(v.pipe(STATE, v.description(`Another state of made-up data. ${STATES.map(({ id, what }) => `"${id}": ${what}`).join(' ')}`))),
      }),
      output: READ,
    },
  },
  {
    thing: 'dashboard', verb: 'done',
    tool: {
      says: 'Says in the app that you are ready with a dashboard. Until then the person cannot choose anything for it there. Not needed after screen_show, which says it too.', isReadOnly: true,
      input: v.strictObject({ dashboard: DASHBOARD }), output: SAVED,
    },
  },
  {
    thing: 'dashboard', verb: 'share',
    tool: {
      says: 'Gives a dashboard as a zip, to put in a public git repository or to send. It is the package as it is, without what was chosen, connections, keys and versions. It says where a key or an address is in it. Nothing is sent.', isReadOnly: true,
      input: v.strictObject({ dashboard: DASHBOARD }), output: READ,
    },
  },
  {
    thing: 'dashboard', verb: 'install',
    typed: {
      says: 'opens one of a public repository in your Aplat, where it waits for your yes', args: ['address', 'folder'], needsLogin: true,
      input: v.strictObject({ address: words('of the repository or of a folder in it'), folder: maybe('which one, when there are more') }), output: READ,
    },
    tool: {
      says: 'Opens a dashboard from a public git repository in Demo, with made-up data, and says what it would read and change here. Then again with its "id" to make its choices. It is not saved until the person says yes on a page.', isReadOnly: false,
      input: v.strictObject({
        address: maybe('The address of the repository or of a folder in it, like https://github.com/ada/walls. Only one that the person gave.'), folder: maybe('Which one, when there are several in it.'),
        id: maybe('What this tool called it the first time.'), choices: v.optional(v.pipe(anything, v.description('What was chosen, in the form of the example of each choice.'))),
      }),
      output: READ,
    },
  },
  {
    thing: 'dashboard', verb: 'update',
    typed: { says: 'brings the newest version of one from a repository', args: ['dashboard'], needsLogin: true, input: v.strictObject({ dashboard: words('its id, from aplat dashboard list'), over: flag('also when somebody changed it in Aplat. That stays as a version') }), output: UPDATED },
    tool: {
      says: 'Brings the newest version of a dashboard that came from a repository. What the person chose stays. When it wants more than before it waits for the yes of the person.', isReadOnly: false,
      input: v.strictObject({ dashboard: DASHBOARD, over: flag('Also when it was changed here, by the person or by an agent. Ask the person first. What it was stays as a version.') }), output: UPDATED,
    },
  },
  {
    thing: 'dashboard', verb: 'copy',
    typed: { says: 'one more in your Aplat, with the same choices and connections', args: ['dashboard', 'name'], needsLogin: true, input: v.strictObject({ dashboard: words('its id, from aplat dashboard list'), name: maybe('what people read, like "Week of Ada"') }), output: COPIED },
    tool: {
      says: 'Makes a dashboard of its own from another one, with the same files, choices and connections. The first stays as it is.', isReadOnly: false,
      input: v.strictObject({ dashboard: DASHBOARD, name: maybe('What people read, like "Week of Ada".') }), output: COPIED,
    },
  },
  {
    thing: 'dashboard', verb: 'delete',
    typed: { says: 'takes one out of your Aplat. For 30 days the app can put it back', args: ['dashboard'], needsLogin: true, input: v.strictObject({ dashboard: words('its id, from aplat dashboard list') }), output: GONE },
    tool: {
      says: 'Takes a dashboard off all screens and out of Aplat. The person can put it back in the app for 30 days. Only when they asked for it.', isReadOnly: false,
      input: v.strictObject({ dashboard: DASHBOARD }), output: GONE,
    },
  },
  {
    thing: 'dashboard', verb: 'configure',
    tool: {
      says: 'Sets the choices of a dashboard, and which thing of the home it uses under each name that it has for one. Without either it says what there is to set, what is set now and what fits. Only what you name changes.', isReadOnly: false,
      input: v.strictObject({
        dashboard: DASHBOARD, choices: v.optional(v.pipe(anything, v.description('Like { "hours": "12 hours", "washer": { "id": "sensor.washer", "name": "Washing machine" } }.'))),
        things: v.optional(v.pipe(v.record(v.string(), v.strictObject({ connection: v.string(), id: v.string() })), v.description('Like { "kitchen.lamp": { "connection": "house", "id": "light.kitchen" } }.'))),
      }),
      output: v.object({ version: v.nullable(v.string()), choices: anything, chosen: anything, offers: anything, things: v.array(v.object({ name: v.string(), asks: v.string(), now: v.nullable(FITS), fits: v.array(FITS) })) }),
    },
  },
  {
    thing: 'dashboard', verb: 'use_block',
    tool: {
      says: 'Puts the part of a block into another dashboard, with what it uses. Then you only have to call it in the page. The part can do all that this page can.', isReadOnly: false,
      input: v.strictObject({ block: words('The id of the dashboard that is a block.'), dashboard: words('The id of the dashboard that gets it.'), version: words('The newest version of that dashboard.') }), output: READ,
    },
  },
  {
    thing: 'screen', verb: 'list',
    typed: { says: 'your screens, and what is on them', args: [], input: nothing, output: SCREENS, needsLogin: true },
    tool: {
      says: 'The screens in this home: their size, which dashboards they have, and which of those they show now (dashboard).', isReadOnly: true, input: nothing, output: SCREENS,
    },
  },
  {
    thing: 'screen', verb: 'show',
    typed: { says: 'puts a dashboard on a screen, now', args: ['screen', 'dashboard'], input: v.strictObject({ screen: words('its id, from aplat screen list'), dashboard: words('its id, from aplat dashboard list') }), output: SHOWN, needsLogin: true },
    tool: {
      says: 'Puts the newest version of a dashboard on one screen in the home, now. The dashboards that it has already stay, and people turn between them. Other screens keep theirs. People see it, so do this only when they asked for it.', isReadOnly: false,
      input: v.strictObject({ dashboard: DASHBOARD, screen: SCREEN }), output: SHOWN,
    },
  },
  {
    thing: 'screen', verb: 'remove',
    typed: { says: 'takes a dashboard off a screen', args: ['screen', 'dashboard'], needsLogin: true, input: v.strictObject({ screen: words('its id, from aplat screen list'), dashboard: words('its id, from aplat dashboard list') }), output: ON_SCREEN },
    tool: { says: 'Takes a dashboard off a screen. It stays in Aplat.', isReadOnly: false, input: v.strictObject({ dashboard: DASHBOARD, screen: SCREEN }), output: ON_SCREEN },
  },
  {
    thing: 'screen', verb: 'schedule',
    typed: {
      says: 'when it goes from one dashboard to the next. Without an option it says what is set', args: ['screen'], needsLogin: true,
      input: v.strictObject({
        screen: words('its id, from aplat screen list'), order: maybe('its dashboards in this order: month,home. New ones come on it'), every: maybe('the next one after 20m, 2h or 1d'),
        at: maybe('each at its time of the day: month=07:00,home=21:30'), on: maybe(`only on these days: ${DAYS.join(',')}`), other: maybe('with --on, what shows on the other days'), manual: flag('only when somebody turns it'),
      }), output: ON_SCREEN,
    },
    tool: {
      says: 'Sets the order of the dashboards on a screen, and when it goes from one to the next: every so long, at times of the day on days of the week, or only when somebody turns it. A time of today that is past counts at once, unless somebody turned the screen after it. Whoever turns by hand keeps that until the next time. Without any of these it says what is set.', isReadOnly: false,
      input: v.strictObject({
        screen: SCREEN, order: v.optional(v.pipe(v.array(v.string()), v.description('The ids of all its dashboards, in the order in which they come. One that it does not have yet comes on it, and the screen goes on with what it shows now.'))), every: number('The next one every so many minutes, or of `unit`.'), unit: v.optional(v.pipe(v.picklist(UNITS), v.description('With "days" it changes at midnight.'))),
        plans: v.optional(v.pipe(v.array(v.strictObject({ on: v.array(v.picklist(DAYS)), blocks: v.array(v.strictObject({ at: v.string(), dashboard: v.string() })) })), v.description('What comes when, for some days of the week, like [{ "on": ["mon", "tue"], "blocks": [{ "at": "07:00", "dashboard": "month" }, { "at": "09:00", "dashboard": "home" }] }]. Each day is in one plan at most.'))),
        other: maybe('With "plans": the dashboard that is on it on days without a plan. Else nothing changes then.'), manual: flag('Only when somebody turns it.'),
      }), output: ON_SCREEN,
    },
  },
  {
    thing: 'screen', verb: 'picture',
    typed: { says: 'what is on it now, as a picture', args: ['screen'], needsLogin: true, input: v.strictObject({ screen: words('its id, from aplat screen list'), out: maybe('usually <screen>.png') }), output: v.object({ file: v.string() }) },
    tool: { says: 'What is on a screen now, as a picture.', isReadOnly: true, input: v.strictObject({ screen: SCREEN }), output: READ },
  },
  {
    thing: 'connection', verb: 'list',
    typed: { says: 'the apps, and what one can ask them', args: [], input: v.strictObject({ live: LIVE }), output: CONNECTIONS },
    tool: {
      says: 'The apps in this home that a page can get data from, with what they can do. Give a connection to see the input of each action.', isReadOnly: true,
      input: v.strictObject({ connection: maybe('The id of one connection.') }), output: CONNECTIONS,
    },
  },
  {
    thing: 'connection', verb: 'try',
    typed: {
      says: 'what an app answers', args: ['connection', 'action', 'input'],
      input: v.strictObject({ connection: words('its id, like calendar'), action: words('its name, like list_events'), input: maybe('what it needs, as JSON'), live: LIVE }), output: v.object({ answer: v.unknown() }),
    },
    tool: {
      says: 'Asks a connection for real, to see what an answer looks like. An action that may change something is only pretended. Without the app the answer is that of Demo, or made up from the form of earlier ones.', isReadOnly: true,
      input: v.strictObject({ connection: words('The id of the connection.'), action: words('The name of the action.'), input: v.optional(v.pipe(anything, v.description('What the action needs, see connection_list.'))) }),
      output: v.object({ answer: v.unknown(), isMadeUp: v.boolean(), pretended: v.array(v.object({ connection: v.string(), action: v.string(), input: v.unknown() })) }),
    },
  },
  { thing: null, verb: 'login', typed: { says: 'connects this computer to your Aplat, for real data', args: ['address'], input: v.strictObject({ address: maybe('at which you open Aplat, like 192.168.0.5:4180') }), output: v.object({ address: v.string() }) } },
  { thing: null, verb: 'logout', typed: { says: 'ends that', args: [], input: nothing, output: v.object({ address: v.nullable(v.string()), isTold: v.boolean() }) } },
  { thing: null, verb: 'skills', typed: { says: 'teaches your coding agent to make good dashboards', args: [], input: nothing, output: v.object({ skills: v.array(v.string()), folders: v.array(v.string()) }) } },
  { thing: null, verb: 'start', tool: { says: 'Read this first: how to work, and what a page can use.', isReadOnly: true, input: nothing, output: READ } },
  {
    thing: null, verb: 'kit',
    tool: {
      says: 'What every page is made of: the rules, the blocks with what they take, the style, the icons, and a list of examples. Then give the example that is nearest to what you make.', isReadOnly: true,
      input: v.strictObject({ example: maybe('The id of one example, to get its files and what it looks like.') }), output: READ,
    },
  },
] as const satisfies readonly Command[]

type All = typeof COMMANDS[number]
type NameOf<One, Between extends string> = One extends { thing: infer T extends string, verb: infer V extends string } ? `${T}${Between}${V}` : One extends { verb: infer V extends string } ? V : never
/** By name, like `dashboard_look`. */
type Tools = { [One in Extract<All, { tool: ForAgents }> as NameOf<One, '_'>]: One['tool'] }
/** By what one types, like `dashboard dev`. */
type TypedOnes = { [One in Extract<All, { typed: Typed }> as NameOf<One, ' '>]: One['typed'] }
export type ToolName = keyof Tools
export type TypedName = keyof TypedOnes
export type ToolInput<Name extends ToolName> = v.InferOutput<Tools[Name]['input']>
export type ToolOutput<Name extends ToolName> = v.InferOutput<Tools[Name]['output']>
export type TypedInput<Name extends TypedName> = v.InferOutput<TypedOnes[Name]['input']>
export type TypedOutput<Name extends TypedName> = v.InferOutput<TypedOnes[Name]['output']>

const all: readonly Command[] = COMMANDS
export const TOOLS = Object.fromEntries(all.flatMap(({ thing, verb, tool }) => (tool ? [[thing ? `${thing}_${verb}` : verb, tool]] : []))) as Readonly<Record<ToolName, ForAgents>>
export const TYPED = Object.fromEntries(all.flatMap(({ thing, verb, typed }) => (typed ? [[thing ? `${thing} ${verb}` : verb, typed]] : []))) as Readonly<Record<TypedName, Typed>>

type Both<Name> = Name extends `${infer Thing}_${infer Verb}` ? `${Thing} ${Verb}` extends TypedName ? Name : never : never
/** Those that a program can use too, with the key that somebody said yes to. The rest is for agents, with a key of their own. */
export type UseName = { [Name in ToolName]: Both<Name> }[ToolName]
export const USES = (Object.keys(TOOLS) as ToolName[]).filter((name) => Object.hasOwn(TYPED, name.replace('_', ' '))) as readonly UseName[]

/** What `aplat dashboard publish` gives to Aplat, and gets back. `version` is the one it started from, null when it never was there. `isFromOthers` is what the folder says of itself. */
export const PUBLISH = v.strictObject({ files: anything, version: v.nullable(v.string()), isOver: v.boolean(), isFromOthers: v.boolean() })
export const PUBLISHED = v.object({ version: v.string(), isWaiting: v.boolean() })
export type Publish = v.InferOutput<typeof PUBLISH>
export type Published = v.InferOutput<typeof PUBLISHED>
