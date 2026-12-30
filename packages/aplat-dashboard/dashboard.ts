import * as v from 'valibot'
import { LOOSELY, NAMED, read, readJson, readOr } from '@elsmr/aplat-core'
import { ACTIONS, MANY, isMany, rightsOf } from '@elsmr/aplat-kit'
import type { Kind, ManyKind } from '@elsmr/aplat-kit'

/** The file that says what a dashboard is: that of a package, with a field "aplat". See docs/15-packages.md. */
export const ABOUT = 'package.json'
/** The same from before dashboards were packages. It is only read: old versions and backups have it. */
export const OLD_ABOUT = 'dashboard.json'
/** What one home chose. It is written beside the package and never goes with it. */
export const CHOSEN = 'choices.json'
/** For the files that a person added, like pictures. No package may have it, so nothing in it is ever replaced by one, or goes to others. */
export const OWN = 'own/'
/** Many disks do not know capitals, so `Own/` would be the same folder. */
export const isOwn = (path: string) => path.toLowerCase() === CHOSEN || path.toLowerCase().startsWith(OWN)

/** Null deletes a file. What is not named stays. */
export type Changes = ReadonlyMap<string, Buffer | null>

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const isObject = (json: unknown): json is object => typeof json === 'object' && json !== null && !Array.isArray(json)

/** The name of its folder is also the start of its address, so it has to be right for both. */
export const isDashboard = (name: unknown): name is string => typeof name === 'string' && /^(?!xn--)[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(name)

const textOf = (most: number) => { const how = `A text here has 1 to ${most} letters.`; return v.pipe(v.string(), v.minLength(1, how), v.maxLength(most, how)) }
const TEXT = textOf(200)
/** Never with a dot in front, or out of the folder. */
const FILE = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/
const list = <const T extends v.GenericSchema>(name: RegExp, how: string, one: T) => v.record(v.pipe(v.string(), v.regex(name, ({ input }) => `The name "${input}" ${how}`)), one)
const told = <const T extends v.GenericSchema>(schema: T, description: string) => v.pipe(schema, v.description(description))

/** Else TypeScript gives each kind of choice the fields of all others, as `undefined`, and `in` tells them apart no more. */
const apart = <T>(one: T) => one

/** Something of a home that an app knows, as a page needs it. */
const PICKED = v.looseObject({ id: TEXT, name: TEXT })
export type Picked = { id: string, name: string }

const FROM = v.union([v.strictTuple([TEXT, TEXT, v.record(v.string(), v.unknown())]), v.strictTuple([TEXT, TEXT])], '"from" of a choice must be like ["ha", "states", { "kind": "calendar" }].')
/**
 * What someone chooses for a dashboard, so that nothing of one home is in its page: one of a few words (`of`), pictures in its
 * folder (`files`), things that an app gives as the answer to `from`, or else a text. Until then it is the first word, no
 * picture, or the `example`, and nothing for a `from` without one. `none` says what a page does while none of `many` is chosen, for one that is right then.
 */
const CHOICE = v.pipe(
  v.object({
    ask: told(TEXT, 'What someone chooses, in a few words.'), of: v.optional(told(v.pipe(v.array(TEXT), v.minLength(2, '"of" of a choice needs at least two texts.')), 'One of these. The first is usual.')),
    files: v.optional(told(v.literal('image'), 'Own pictures.')), from: v.optional(told(FROM, 'Things that an app knows: [connection, action, input]. The page gets { id, name }, or null until someone chose.')),
    many: v.optional(told(v.boolean(), 'Some of them. Then the page gets a list.'), false), none: v.optional(told(TEXT, 'What the page does while nothing of "many" is chosen.')),
    example: v.optional(told(v.union([TEXT, PICKED, v.array(PICKED)]), 'What the page gets until someone chose. Only a text needs it.')),
  }),
  v.check(({ of, files, from }) => [of, files, from].filter((one) => one !== undefined).length <= 1, 'A choice can only have one of "of", "files" and "from".'),
  v.check(({ from, many, none }) => !(many || none) || (from !== undefined && many), 'A choice can only have "many" with "from", and "none" with "many".'),
  v.check(({ of, files, from, example }) => of !== undefined || files !== undefined || from !== undefined || typeof example === 'string', 'A choice needs "of", "files" or "from", or as "example" a text.'),
  v.check(({ from, many, example }) => !from || example === undefined || (many ? Array.isArray(example) && example.length > 0 : typeof example === 'object' && !Array.isArray(example)), 'The "example" of a choice with "from" must be like { "id": "calendar.ada", "name": "Ada" }, with "many" a list of those.'),
  v.transform(({ ask, of, files, from, many, example, none }) => {
    if (of) return apart({ ask, of })
    if (files) return apart({ ask, files })
    if (!from) return apart({ ask, example: example as string })
    const [connection, action, input = {}] = from
    return apart({ ask, from: [connection, action, input] as const, many, ...(example !== undefined && { example: example as Picked | Picked[] }), ...(none !== undefined && { none }) })
  }),
)
export type Choice = v.InferOutput<typeof CHOICE>

/** What a dashboard asks for under a name of its own. Without an optional one it is still whole. With `many` it is everything of this kind that the home has, now and later. `ask` says to a person what it is, in a few words. */
export type Need = { can: readonly string[], ask?: string } & ({ kind: Kind, optional: boolean, many?: false } | { kind: ManyKind, optional: true, many: true })
/** What a dashboard can do with the messages of its screen. Opening one belongs to `read`. */
export const MAIL: readonly string[] = ['read', 'seen']

/** `required` only when the dashboard is of no use without. */
const THING = v.pipe(
  v.object({
    kind: v.picklist(Object.keys(ACTIONS) as Kind[]), can: v.optional(told(v.array(v.string()), 'What it may do with it, like dim, set, mode, start, tick or play.'), []), ask: v.optional(told(TEXT, 'What it is, for who chooses it.')),
    many: v.optional(told(v.boolean(), 'All of this kind that the home has, now and later. Not for scenes and sensors.'), false), required: v.optional(told(v.boolean(), 'Only when it is of no use without this. Not with "many".'), false),
  }),
  v.check(({ kind, can }) => can.every((what) => rightsOf(kind).includes(what)), ({ input: { kind } }) => `A ${kind} in "things" can only have in "can": ${rightsOf(kind).join(', ') || 'nothing'}.`),
  v.check(({ kind, many }) => !many || isMany(kind), `"many" in "things" is only for: ${MANY.join(', ')}.`),
  v.check(({ many, required }) => !many || !required, 'What has "many" in "things" cannot be "required": a home can have none.'),
  v.transform(({ kind, can, ask, many, required }): Need => {
    const shared = { can, ...(ask !== undefined && { ask }) }
    return many && isMany(kind) ? { ...shared, kind, optional: true, many: true } : { ...shared, kind, optional: !required }
  }),
)

const APLAT = v.object({
  title: told(textOf(100), 'What people read.'),
  ask: v.optional(told(v.unknown(), 'What someone would say to an agent to get it.')),
  connections: v.optional(told(v.record(v.string(), v.object({
    actions: v.array(v.string()), required: v.optional(told(v.boolean(), 'Only when it is of no use without this app.'), false),
  })), 'The apps that it asks, by their id. A page can call nothing else.'), {}),
  things: v.optional(told(list(/^[a-z0-9][a-z0-9.-]{0,39}$/, 'in "things" may only have small letters, digits, dots and dashes.', THING), 'What it shows and switches of the home, each under a name of its own.'), {}),
  choices: v.optional(told(list(/^[a-z][a-zA-Z0-9]{0,39}$/, 'in "choices" may only have letters and digits, the first a small one.', CHOICE), 'What someone chooses, because it is different in each home.'), {}),
  messages: v.optional(told(v.array(v.picklist(MAIL)), 'What it does with the messages of its screen.'), []),
  alone: v.optional(told(v.pipe(v.array(v.pipe(v.string(), v.regex(/^(?!\/\/)[\w./?=&%+-]{0,200}$/, '"alone" must have addresses in this dashboard, like ["", "?page=week"].'))), v.maxLength(3, '"alone" can have at most 3 addresses.')), 'Its addresses that a screen keeps for when the server is away.'), ['']),
  block: v.nullish(told(v.pipe(TEXT, v.regex(FILE, '"block" must be the name of a file of this dashboard, like "bus.js".'), v.endsWith('.js', '"block" must be the name of a file of this dashboard, like "bus.js".')), 'The file with one part that other dashboards can use.')),
})
/** What npm knows is only read, and never a reason to refuse one. */
const nameIn = (value: unknown) => (v.is(TEXT, value) && value.trim() ? value.trim() : null)
/** npm also has it as one text, like "Ada <ada@example.org> (https://example.org)". */
const authorIn = (author: unknown) => nameIn(typeof author === 'string' ? author.replace(/\s*[<(].*$/s, '') : Object(author).name)

/** The package.json of a dashboard. `package.schema.json`, for editors, is made from it. */
export const PACKAGE = v.object({
  name: v.optional(v.unknown()), version: v.optional(v.unknown()), author: v.optional(v.unknown()), repository: v.optional(v.unknown()),
  description: v.optional(told(v.pipe(v.string(), v.maxLength(300, 'The "description" is one sentence of at most 300 letters.')), 'One sentence, that people read before they install it.'), ''),
  aplat: APLAT,
})
const DASHBOARD = v.pipe(PACKAGE, v.transform(({ name, version, author, repository, description, aplat: { title, connections, things, choices, messages, alone, block } }) => ({
  /** `author` is only a name, `release` what its maker calls this version, `called` its name for npm, and `directory` where it is in its repository. All of that only says so itself. */
  name: title, about: description, author: authorIn(author), release: nameIn(version), called: nameIn(name), directory: nameIn(Object(repository).directory),
  /** What it asks to do with the messages of its screen, and the addresses of its pages that a screen keeps for when the server is away. */
  messages, alone,
  /** The file with the one part that other dashboards can use, then the page is only its example. */
  block: block ?? null, choices: choices as Readonly<Record<string, Choice>>, needs: things as Readonly<Record<string, Need>>,
  /** The actions of apps that it uses, and those of these apps that it is whole without. */
  uses: Object.fromEntries(Object.entries(connections).map(([app, { actions }]) => [app, actions])) as Readonly<Record<string, readonly string[]>>,
  optional: Object.keys(connections).filter((app) => !connections[app].required) as readonly string[],
})))
/** What a dashboard says about itself. It names things in its own words, the owner connects them. */
export type Dashboard = Readonly<v.InferOutput<typeof DASHBOARD>>

const PICTURES = v.array(v.pipe(TEXT, v.regex(FILE)))
/** What can be chosen for one choice. */
const valueOf = (choice: Choice): v.GenericSchema => ('of' in choice ? v.picklist(choice.of) : 'files' in choice ? PICTURES : !('from' in choice) ? TEXT : choice.many ? v.pipe(v.array(PICKED), v.minLength(1)) : PICKED)
const howOf = (choice: Choice) => ('of' in choice ? `must be one of: ${choice.of.join(', ')}.` : 'files' in choice ? 'must be a list of files of the dashboard, like ["own/lake.jpg"].' : !('from' in choice) ? 'must be a text of 1 to 200 letters.'
  : choice.many ? 'must be a list like [{ "id": "calendar.ada", "name": "Ada" }].' : 'must be like { "id": "calendar.ada", "name": "Ada" }.')
/** What was chosen, by the name of the choice. It is in choices.json. */
export type Chosen = Readonly<Record<string, string | readonly string[] | Picked | readonly Picked[] | null>>

/** What the page uses as long as nobody chose. */
export const usualOf = (choice: Choice): Chosen[string] => ('of' in choice ? choice.of[0] : 'files' in choice ? [] : choice.example ?? ('from' in choice && choice.many ? [] : null))

/** Checks answers that someone gives. Only what was chosen is in it. */
export const readChosen = (choices: Dashboard['choices'], given: unknown): Chosen => {
  const how = 'The choices must be a list like { "hours": "12 hours" }.'
  need(!Array.isArray(given), how)
  const all = read(v.record(v.string(), v.unknown(), how), given)
  for (const [name, value] of Object.entries(all)) {
    if (!Object.hasOwn(choices, name)) throw new Error(`There is no choice "${name}", only: ${Object.keys(choices).join(', ') || 'none'}.`)
    need(v.is(valueOf(choices[name]), value), `"${name}" ${howOf(choices[name])}`)
  }
  return all as Chosen
}

/** The text of a choices.json. One that is not right counts as empty: a page is never away for it. */
export const chosenIn = (text: string | null | undefined): Readonly<Record<string, unknown>> => {
  return readOr(NAMED, text ?? '{}', {})
}
/** Of what was chosen, all that this version still has and takes. */
export const choicesFitting = (choices: Dashboard['choices'], chosen: Readonly<Record<string, unknown>>): Chosen =>
  Object.fromEntries(Object.entries(chosen).filter(([name, value]) => Object.hasOwn(choices, name) && v.is(valueOf(choices[name]), value))) as Chosen
/** The pictures that were chosen from the folder. */
export const picturesIn = (choices: Dashboard['choices'], chosen: Readonly<Record<string, unknown>>): string[] =>
  Object.entries(choicesFitting(choices, chosen)).flatMap(([name, value]) => ('files' in choices[name] ? [...value as readonly string[]] : []))
/** For the page itself: each choice with what was chosen, or the usual when there is nothing or it does not fit any more. */
export const choicesFor = (choices: Dashboard['choices'], text: string | null): Chosen => {
  const fitting = choicesFitting(choices, chosenIn(text))
  return Object.fromEntries(Object.entries(choices).map(([name, choice]) => [name, Object.hasOwn(fitting, name) ? fitting[name] : usualOf(choice)]))
}

const jsonIn = (text: string, file: string) => readJson(LOOSELY, text, `${file} is not valid JSON.`)

/** Without what counts for nothing beside the rest, that is wrong in some that people have. An editor marks it, a page is never away for it. */
const onlyWhatCounts = (choice: unknown): unknown => {
  if (!isObject(choice)) return choice
  const { ask, of, files, from, many, none, example, ...more } = choice as Record<string, unknown>
  const [first, ...others] = Object.entries({ of, files, from }).filter(([, one]) => one !== undefined)
  if (others.length) return choice
  if (!first) return { ...more, ask, example }
  if (first[0] !== 'from') return { ...more, ask, [first[0]]: first[1] }
  return Array.isArray(from) && !Array.isArray(from[2]) ? { ...choice, from: from.slice(0, from[2] === null ? 2 : 3) } : { ...choice, from: null }
}
const LISTS = ['connections', 'things', 'choices']

/** Reads the package.json of a dashboard. A field that it does not know is passed over, because it can be of a newer Aplat. */
export const readPackage = (text: string): Dashboard => {
  const given = jsonIn(text, ABOUT)
  if (!isObject(given.aplat)) throw new Error('package.json needs an "aplat" with at least a "title".')
  const all = given.aplat as Record<string, unknown>
  const wrong = LISTS.find((name) => Array.isArray(all[name]))
  need(!wrong, `In package.json: "aplat.${wrong}" must have a name for each, like { "name": { ... } }, and is no list.`)
  try {
    return read(DASHBOARD, { ...given, aplat: { ...all, ...(isObject(all.choices) && { choices: each(all.choices as Record<string, unknown>, onlyWhatCounts) }) } })
  } catch (error) {
    throw new Error(`In package.json: ${(error as Error).message}`)
  }
}

const each = <T, U>(all: Readonly<Record<string, T>>, change: (one: T, name: string) => U): Record<string, U> => Object.fromEntries(Object.entries(all).map(([name, one]) => [name, change(one, name)]))

/** Whether this package.json is that of a dashboard. A folder from before can have one for something else. */
export const isPackage = (text: string): boolean => isObject(readOr(v.object({ aplat: v.unknown() }), text, null)?.aplat)

/** The same package under a name of its own, and of whoever makes it now. */
export const renamed = (about: string, id: string, title: string): string => {
  const { author: _, repository: _from, aplat, ...others } = readJson(v.looseObject({ aplat: v.looseObject({}) }), about)
  return `${JSON.stringify({ ...others, name: `aplat-${id}`, version: '0.1.0', aplat: { ...aplat, title } }, null, 2)}\n`
}

const isEmpty = (json: unknown) => isObject(json) && !Object.keys(json).length

/** The package.json for the dashboard.json of one from before. Nothing else knows that form. */
export const fromOld = (id: string, old: string): string => {
  const { name, about, uses = {}, optional = [], needs = {}, choices, messages, alone, block } = jsonIn(old, OLD_ABOUT) as Record<string, any>
  const required = (isRequired: boolean) => (isRequired ? { required: true } : {})
  const connections = isObject(uses) ? each(uses as Record<string, unknown>, (actions, app) => ({ actions, ...required(![optional].flat().includes(app)) })) : uses
  const things = isObject(needs) ? each(needs as Record<string, any>, (wish) => { const { optional: isOptional = false, ...rest } = Object(wish); return { ...rest, ...required(!isOptional && !rest.many) } }) : needs
  return `${JSON.stringify({
    name: `aplat-${id}`, description: about, type: 'module',
    aplat: { title: name, ...(isEmpty(connections) ? {} : { connections }), ...(isEmpty(things) ? {} : { things }), choices, messages, alone, block },
  }, null, 2)}\n`
}

/** Reads a list like { "index.html": "<p>text", "logo.png": { "base64": "..." }, "old.js": null }. */
export const readChanges = (files: unknown): Changes => {
  need(isObject(files) && Object.keys(files).length, '"files" must be a list of file names, each with its text.')
  return new Map(Object.entries(files as object).map(([path, content]) => {
    need(path.length <= 200 && FILE.test(path), `The file name "${path}" may only have letters, digits, dots, dashes and underscores, and not start with a dot.`)
    const small = [ABOUT, OLD_ABOUT, CHOSEN, 'index.html', OWN].find((one) => !path.startsWith(one) && (one === OWN ? path.toLowerCase().startsWith(one) : path.toLowerCase() === one))
    need(!small, `Write "${small}" in small letters.`)
    const { base64 } = Object(content)
    if (content === null) return [path, null]
    if (typeof content === 'string') return [path, Buffer.from(content)]
    need(typeof base64 === 'string', `The file "${path}" must be a text, { "base64": "..." } or null.`)
    return [path, Buffer.from(base64, 'base64')]
  }))
}
