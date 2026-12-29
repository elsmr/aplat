import { MAIL } from '../messages/messages.ts'
import { ACTIONS, MANY, isMany, rightsOf } from '../things/kinds.ts'
import type { Kind, Need } from '../things/kinds.ts'

/** Something of a home that an app knows, as a page needs it. */
export type Picked = { id: string, name: string }
/**
 * What someone chooses for a dashboard, so that nothing of one home is in its page: one of a few words (`of`), pictures in its
 * folder (`files`), things that an app gives as the answer to `from`, or else a text. Until then it is the first word, no
 * picture, or the `example`, and nothing for a `from` without one. `none` says what a page does while none of `many` is chosen, for one that is right then.
 */
export type Choice = { ask: string } & (
  | { of: readonly string[] } | { files: 'image' } | { example: string }
  | { from: readonly [connection: string, action: string, input: object], example?: Picked | readonly Picked[], many: boolean, none?: string })
/** What was chosen, by the name of the choice. It is in choices.json. */
export type Chosen = Readonly<Record<string, string | readonly string[] | Picked | readonly Picked[] | null>>

/** The file that says what a dashboard is: that of a package, with a field "aplat". See docs/15-packages.md. */
export const ABOUT = 'package.json'
/** The same from before dashboards were packages. It is only read: old versions and backups have it. */
export const OLD_ABOUT = 'dashboard.json'

/** What a dashboard says about itself. It names things in its own words, the owner connects them. `messages` is what it asks to do with those of its screen, `uses` the actions of apps that it uses, `optional` those of these apps that it is whole without, `alone` the addresses of its pages that a screen keeps for when the server is away. `block` is the file with the one part that other dashboards can use, then the page is only its example. `author` is only a name, and `release` what its maker calls this version. */
export type Dashboard = {
  name: string, about: string, choices: Readonly<Record<string, Choice>>, uses: Readonly<Record<string, readonly string[]>>, optional: readonly string[], needs: Readonly<Record<string, Need>>
  messages: readonly string[], alone: readonly string[], block: string | null, author: string | null, release: string | null
}
/** What one home chose. It is written beside the package and never goes with it. */
export const CHOSEN = 'choices.json'
/** For the files that a person added, like pictures. No package may have it, so nothing in it is ever replaced by one, or goes to others. */
export const OWN = 'own/'
export const isOwn = (path: string) => path === CHOSEN || path.startsWith(OWN)

/** Null deletes a file. What is not named stays. */
export type Changes = ReadonlyMap<string, Buffer | null>

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const isObject = (json: unknown): json is object => typeof json === 'object' && json !== null && !Array.isArray(json)

/** The name of its folder is also the start of its address, so it has to be right for both. */
export const isDashboard = (name: unknown): name is string => typeof name === 'string' && /^(?!xn--)[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(name)

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200
const isPicked = (value: unknown): value is Picked => isObject(value) && isText(Object(value).id) && isText(Object(value).name)
/** Never with a dot in front, or out of the folder. */
const FILE = /^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/

/** Why this cannot be chosen, null when it can. */
const wrongIn = (choice: Choice, value: unknown): string | null => {
  if ('of' in choice) return choice.of.includes(value as string) ? null : `must be one of: ${choice.of.join(', ')}`
  if ('files' in choice) return Array.isArray(value) && value.every((one) => isText(one) && FILE.test(one)) ? null : 'must be a list of files of the dashboard, like ["photos/lake.jpg"]'
  if (!('from' in choice)) return isText(value) ? null : 'must be a text of at most 200 letters'
  if (choice.many) return Array.isArray(value) && value.length > 0 && value.every(isPicked) ? null : 'must be a list like [{ "id": "calendar.ada", "name": "Ada" }]'
  return isPicked(value) ? null : 'must be like { "id": "calendar.ada", "name": "Ada" }'
}

const readChoice = (name: string, given: unknown): Choice => {
  const { ask, of, files, from, many = false, example, none } = Object(given)
  const say = `The choice "${name}" in package.json`
  need(/^[a-z][a-zA-Z0-9]{0,39}$/.test(name), `${say} may only have letters and digits in its name, the first a small one.`)
  need(isText(ask), `${say} needs an "ask": what someone chooses, in a few words.`)
  need([of, files, from].filter((one) => one !== undefined).length <= 1, `${say} can only have one of "of", "files" and "from".`)
  if (of !== undefined) {
    need(Array.isArray(of) && of.length > 1 && of.every(isText), `${say} needs in "of" at least two texts.`)
    return { ask, of: [...of] }
  }
  if (files !== undefined) {
    need(files === 'image', `${say} can only have "image" in "files".`)
    return { ask, files }
  }
  need(from === undefined || (Array.isArray(from) && isText(from[0]) && isText(from[1]) && isObject(from[2] ?? {})), `${say} needs a "from" like ["ha", "states", { "kind": "calendar" }].`)
  need(typeof many === 'boolean', `"many" of the choice "${name}" must be true or false.`)
  need(none === undefined || (many && isText(none)), `"none" of the choice "${name}" must be a few words, and only with "many".`)
  const choice: Choice = from === undefined ? { ask, example } : { ask, from: [from[0], from[1], from[2] ?? {}], many, ...(example !== undefined && { example }), ...(none !== undefined && { none }) }
  const wrong = from !== undefined && example === undefined ? null : wrongIn(choice, example)
  need(!wrong, `The "example" of the choice "${name}" ${wrong}.`)
  return choice
}

/** What the page uses as long as nobody chose. */
export const usualOf = (choice: Choice): Chosen[string] => ('of' in choice ? choice.of[0] : 'files' in choice ? [] : choice.example ?? ('from' in choice && choice.many ? [] : null))

/** Checks the text of choices.json, or answers that someone gives. Only what was chosen is in it. */
export const readChosen = (choices: Dashboard['choices'], given: unknown): Chosen => {
  need(isObject(given), 'The choices must be a list like { "hours": "12 hours" }.')
  return Object.fromEntries(Object.entries(given as object).map(([name, value]) => {
    if (!Object.hasOwn(choices, name)) throw new Error(`There is no choice "${name}", only: ${Object.keys(choices).join(', ') || 'none'}.`)
    const wrong = wrongIn(choices[name], value)
    need(!wrong, `"${name}" ${wrong}.`)
    return [name, value]
  }))
}

/** The pictures that were chosen from the folder. */
export const picturesIn = (choices: Dashboard['choices'], chosen: unknown): string[] =>
  Object.entries(choicesFitting(choices, chosen)).flatMap(([name, value]) => ('files' in choices[name] ? [...value as readonly string[]] : []))

/** Of what was chosen, all that this version still has and takes. */
export const choicesFitting = (choices: Dashboard['choices'], chosen: unknown): Chosen =>
  Object.fromEntries(Object.entries(Object(chosen)).filter(([name, value]) => Object.hasOwn(choices, name) && !wrongIn(choices[name], value))) as Chosen

/** For the page itself: each choice with what was chosen, or the usual when there is nothing or it does not fit any more. */
export const choicesFor = (choices: Dashboard['choices'], text: string | null): Chosen => {
  const chosen = (() => {
    try {
      return Object(JSON.parse(text ?? '{}'))
    } catch {
      return {}
    }
  })()
  return Object.fromEntries(Object.entries(choices).map(([name, choice]) => [name, wrongIn(choice, chosen[name]) ? usualOf(choice) : chosen[name]]))
}

const isPlace = (address: unknown) => typeof address === 'string' && /^(?!\/\/)[\w./?=&%+-]{0,200}$/.test(address)

const jsonIn = (text: string, file: string): Record<string, unknown> => {
  try {
    return Object(JSON.parse(text))
  } catch {
    throw new Error(`${file} is not valid JSON.`)
  }
}

const readThing = (name: string, given: unknown): Need => {
  const { kind, can = [], ask, required = false, many = false } = Object(given)
  const say = `"${name}" in "things"`
  need(/^[a-z0-9][a-z0-9.-]{0,39}$/.test(name), `${say} may only have small letters, digits, dots and dashes in its name.`)
  need(typeof kind === 'string' && Object.hasOwn(ACTIONS, kind), `${say} needs a "kind": ${Object.keys(ACTIONS).join(', ')}.`)
  const possible = rightsOf(kind as Kind)
  need(Array.isArray(can) && can.every((what) => possible.includes(what)), `${say} can only have in "can": ${possible.join(', ') || 'nothing'}.`)
  need(typeof required === 'boolean', `"required" of ${say} must be true or false.`)
  need(typeof many === 'boolean' && (!many || isMany(kind)), `"many" of ${say} must be true or false, and true only for: ${MANY.join(', ')}.`)
  need(!many || !required, `${say} cannot be "required" with "many": a home can have none.`)
  need(ask === undefined || isText(ask), `"ask" of ${say} must be a few words.`)
  const shared = { can: [...can], ...(ask !== undefined && { ask }) }
  return many && isMany(kind) ? { ...shared, kind, optional: true, many: true } : { ...shared, kind: kind as Kind, optional: !required }
}
const each = <T, U>(all: Readonly<Record<string, T>>, change: (one: T, name: string) => U): Record<string, U> => Object.fromEntries(Object.entries(all).map(([name, one]) => [name, change(one, name)]))

/** npm also has it as one text, like "Ada <ada@example.org> (https://example.org)". */
const authorIn = (author: unknown) => {
  const name = typeof author === 'string' ? author.replace(/\s*[<(].*$/s, '') : Object(author).name
  return isText(name) && name.trim() ? name.trim() : null
}

/** Reads the package.json of a dashboard. What it does not know stays unsaid. */
export const readPackage = (text: string): Dashboard => {
  const { description: about = '', author, version, aplat } = jsonIn(text, ABOUT)
  if (!isObject(aplat)) throw new Error('package.json needs an "aplat" with at least a "title".')
  const { title, connections = {}, things = {}, choices = {}, messages = [], alone = [''], block = null } = aplat as Record<string, any>
  need(typeof title === 'string' && title && title.length <= 100, '"aplat" in package.json needs a "title" of at most 100 letters.')
  if (typeof about !== 'string' || about.length > 300) throw new Error('"description" in package.json must be a sentence of at most 300 letters.')
  const isConnection = ({ actions, required = false }: any) => Array.isArray(actions) && actions.every((one) => typeof one === 'string') && typeof required === 'boolean'
  need(isObject(connections) && Object.values(connections).every((one) => isObject(one) && isConnection(one)), '"connections" in package.json must be a list like { "norish": { "actions": ["list_groceries"] } }, with "required": true for one that it is of no use without.')
  need(isObject(choices), '"choices" in package.json must be a list of names, each with an "ask".')
  need(isObject(things), '"things" in package.json must be a list of names, each with a "kind".')
  need(Array.isArray(messages) && messages.every((what) => MAIL.includes(what)), `"messages" in package.json must be a list with some of: ${MAIL.join(', ')}.`)
  need(Array.isArray(alone) && alone.length <= 3 && alone.every(isPlace), '"alone" in package.json must be a list of at most 3 addresses in this dashboard, like ["", "?page=week"].')
  need(block === null || (isText(block) && FILE.test(block) && block.endsWith('.js')), '"block" in package.json must be the name of a file of this dashboard, like "bus.js".')
  return {
    name: title, about, author: authorIn(author), release: isText(version) ? version : null, alone: [...alone], block, messages: [...messages],
    choices: each(choices, (one, name) => readChoice(name, one)),
    uses: each(connections as Record<string, { actions: string[] }>, ({ actions }) => [...actions]),
    optional: Object.keys(connections).filter((app) => !connections[app].required),
    needs: each(things, (one, name) => readThing(name, one)),
  }
}

/** Whether this package.json is that of a dashboard. A folder from before can have one for something else. */
export const isPackage = (text: string): boolean => {
  try {
    return isObject(Object(JSON.parse(text)).aplat)
  } catch {
    return false
  }
}

/** The same package under a name of its own, and of whoever makes it now. */
export const renamed = (about: string, id: string, title: string): string => {
  const { author: _, repository: _from, aplat, ...others } = JSON.parse(about)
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
    const { base64 } = Object(content)
    if (content === null) return [path, null]
    if (typeof content === 'string') return [path, Buffer.from(content)]
    need(typeof base64 === 'string', `The file "${path}" must be a text, { "base64": "..." } or null.`)
    return [path, Buffer.from(base64, 'base64')]
  }))
}
