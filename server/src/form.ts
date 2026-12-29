/**
 * The form of all files next to the settings, and of the settings. One number counts for all of them: `form` in screens.json,
 * and without it that is the first.
 *
 * It only goes up when Aplat would read an old file wrongly. A new field that may be missing is no new form. `form` and `port`
 * stay where they are in every form, because an older Aplat has to find them.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { basename, dirname, join } from 'node:path'
import { POLICY, plainPage } from './door.ts'

/** The texts of all files by their name. */
export type Texts = ReadonlyMap<string, string>
/** From one form to the next. It gets the name of the settings, and gives all files that there are after it. */
export type Step = (old: Texts, settings: string) => Texts
/** The first one makes form 2. None is ever taken out, so that whoever skipped versions comes along. */
const STEPS: readonly Step[] = [
  /** Nothing in these files is other than before, but dashboards can have a package.json since, and an Aplat of form 1 cannot read that. */
  (old) => old,
]
export const FORM = STEPS.length + 1

const USUAL_PORT = 4180
/** Fetched again, or not read by us: the model for speech, pictures, and signed firmware. */
export const OTHERS = /\.(speech|kept|firmware|new)$/
/** What a test puts in between, to cut the power. */
export const disk = { copyFileSync, mkdirSync, renameSync, rmSync, writeFileSync }
export type Disk = typeof disk

export const readIn = (text: string): Record<string, unknown> => {
  try {
    return Object(JSON.parse(text))
  } catch {
    throw new Error('This is not valid JSON.')
  }
}
export const formOf = (text: string): number => {
  const { form = 1 } = readIn(text)
  if (!Number.isInteger(form) || Number(form) < 1) throw new Error('"form" must be a number.')
  return Number(form)
}
const portOf = (text: string) => {
  const { port } = readIn(text)
  return Number.isInteger(port) && Number(port) > 0 && Number(port) < 65536 ? Number(port) : USUAL_PORT
}

/** The files with secrets of connections can have any name, when someone wrote the settings by hand. */
export const namedIn = (settings: string) => Object.values(Object(readIn(settings).connections)).flatMap((one) => {
  const { access } = Object(one)
  return typeof access === 'string' && access === basename(access) && !access.startsWith('.') ? [access] : []
})
/** The names of all files of ours in the folder of the settings, those first. Not the dashboards: those are in git. */
export const namesOf = (file: string): readonly string[] => {
  const name = basename(file)
  const own = new Set([name, ...namedIn(readFileSync(file, 'utf8'))])
  const found = readdirSync(dirname(file), { withFileTypes: true }).filter((one) => one.isFile() && (own.has(one.name) || one.name.startsWith(`${name}.`)) && !OTHERS.test(one.name))
  return found.map((one) => one.name).toSorted((a, b) => Number(b === name) - Number(a === name))
}
export const textsOf = (file: string): Texts => new Map(namesOf(file).map((name) => [name, readFileSync(join(dirname(file), name), 'utf8')]))

/** The same files in the form of this Aplat. The settings say so themselves. */
export const renewed = (texts: Texts, settings: string, steps: readonly Step[] = STEPS): Texts => {
  const next = steps.slice(formOf(texts.get(settings)!) - 1).reduce((old, step) => step(old, settings), texts)
  const { form: _, ...all } = readIn(next.get(settings)!)
  return new Map([...next, [settings, `${JSON.stringify({ form: steps.length + 1, ...all }, null, 2)}\n`]])
}

export const PRIVATE = { file: 0o600, folder: 0o700 }
/** Whoever reads it sees the old text or the new one. */
const write = (path: string, text: string, { writeFileSync, renameSync }: Disk) => {
  writeFileSync(`${path}.new`, text, { mode: PRIVATE.file, flush: true })
  renameSync(`${path}.new`, path)
}
const beforeForm = (form: number) => `before-${form}`
export const isBefore = /^before-\d+$/
/** While its files are not all there yet, and while the new ones are being written. */
const [COMING, UNDER_WAY] = ['.new', '.now']

/**
 * Brings the files next to the settings to the form of this Aplat, or says that they are from a newer one and touches nothing.
 *
 * The files from before stay in a folder beside them. The settings are written last, so as long as they have the old number
 * the power went in between: then the old files come back, and it begins again.
 */
export const bringUp = (file: string, steps: readonly Step[] = STEPS, by: Disk = disk): 'ready' | 'newer' => {
  const [folder, name] = [dirname(file), basename(file)]
  const at = (...path: readonly string[]) => join(folder, ...path)
  const form = formOf(readFileSync(file, 'utf8'))
  if (form > steps.length + 1) return 'newer'

  const finish = (before: string) => {
    for (const old of readdirSync(folder)) if (isBefore.test(old)) by.rmSync(at(old), { recursive: true, force: true })
    by.renameSync(at(before + UNDER_WAY), at(before))
  }
  for (const one of readdirSync(folder)) if (isBefore.test(one.slice(0, -COMING.length)) && one.endsWith(COMING)) by.rmSync(at(one), { recursive: true, force: true })
  const begun = readdirSync(folder).find((one) => isBefore.test(one.slice(0, -UNDER_WAY.length)) && one.endsWith(UNDER_WAY))?.slice(0, -UNDER_WAY.length)
  if (begun && begun !== beforeForm(form)) finish(begun)
  if (form === steps.length + 1) return 'ready'

  const before = beforeForm(form)
  if (begun === before) {
    const old = readdirSync(at(before + UNDER_WAY))
    for (const one of namesOf(file)) if (!old.includes(one)) by.rmSync(at(one), { force: true })
    for (const one of old) write(at(one), readFileSync(at(before + UNDER_WAY, one), 'utf8'), by)
  } else {
    by.mkdirSync(at(before + COMING), { mode: PRIVATE.folder })
    for (const one of namesOf(file)) {
      by.copyFileSync(at(one), at(before + COMING, one))
      chmodSync(at(before + COMING, one), PRIVATE.file)
    }
    by.renameSync(at(before + COMING), at(before + UNDER_WAY))
  }

  const old = textsOf(file)
  const next = renewed(old, name, steps)
  for (const [one, text] of next) if (one !== name && text !== old.get(one)) write(at(one), text, by)
  for (const one of old.keys()) if (!next.has(one)) by.rmSync(at(one), { force: true })
  write(file, next.get(name)!, by)
  finish(before)
  return 'ready'
}

/** One page for everybody, in the place of Aplat. It says no more than what to do. */
export const showNewer = (file: string) => {
  const before = existsSync(join(dirname(file), beforeForm(FORM)))
  const said = `Nothing was changed. Update Aplat, and all is as it was.${before ? ` The folder "${beforeForm(FORM)}" beside the settings has the files from before the update.` : ''}`
  const page = plainPage('These settings are from a newer Aplat', said)
  const port = portOf(readFileSync(file, 'utf8'))
  return createServer((_, response) => { response.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...POLICY }).end(page) }).listen(port)
}
