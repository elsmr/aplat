/**
 * One file with all of an Aplat: a line of JSON with every file next to the settings, and after it the dashboards as a git bundle.
 * All keys are in it. Not in it is what can be fetched or made again, see `OTHERS` in form.ts, and the folder `shared`.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import type { WriteStream } from 'node:fs'
import { mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { basename, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import * as v from 'valibot'
import type { Answers } from './api.ts'
import { oneAtATime, openBundle, openStore } from './dashboards/store.ts'
import type { Store } from './dashboards/store.ts'
import { LOOSELY, read, readJson, readOr } from '@elsmr/aplat-core'
import { devicesIn } from './door.ts'
import type { Known } from './door.ts'
import { FORM, OTHERS, PRIVATE, disk, formOf, isBefore, namedIn, readIn, renewed, textsOf } from './form.ts'
import type { Disk } from './form.ts'
import { readSettings } from './settings.ts'
import { withoutToken } from './supervisor.ts'

/** How this file is written, not what is in it. */
const COPY = 1
const MOST_FILES = 100_000_000
const MOST_BYTES = 2_000_000_000
const DASHBOARDS = 'dashboards'
/** While it comes in, once it is complete, and while it takes the place of the old. */
const [COMING, WAITS, UNDER_WAY] = ['put-back.new', 'put-back', 'put-back.now']
/** The files from before a copy was put back. */
export const BEFORE = 'before-copy'
const LEAVING = `${BEFORE}.now`
/** Names in the folder that no file of a connection can have. */
const TAKEN = /^(bundle|dashboards|shared|before-.*|put-back.*|\..*)$/

const need = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const NONE = 'This is not a copy of an Aplat.'
const DAMAGED = 'This copy is damaged. Take another one.'

const HEAD = v.object({ aplat: v.literal('copy', NONE), settings: v.string(NONE), copy: v.literal(COPY, 'This copy is from a newer Aplat. Update this one first.'), files: v.optional(LOOSELY, {}) })

const lineOf = (file: string) => `${JSON.stringify({ aplat: 'copy', copy: COPY, form: FORM, settings: basename(file), made: new Date().toISOString(), files: Object.fromEntries([...textsOf(file)].map(([name, text]) => [name, withoutToken(text)])) })}\n`

/** Sends it, or fails before it said anything. A copy that breaks off never looks like a whole one: git finds that out. */
export const giveCopy = async (file: string, store: Pick<Store, 'bundle'>, response: ServerResponse) => {
  const [line, bundle] = [lineOf(file), await store.bundle()]
  response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="aplat-${new Date().toISOString().slice(0, 10)}.copy"`, 'cache-control': 'no-store' })
  response.write(line)
  await pipeline(bundle, response, { end: false })
  if (await bundle.isWhole) response.end()
  else response.destroy()
}

/** The line at the start, and all after it goes into `rest`. */
const divide = async (from: AsyncIterable<Buffer>, rest: WriteStream) => {
  let start: readonly Buffer[] = []
  let line: string | null = null
  let [count, length] = [0, 0]
  await pipeline(from, async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      count += chunk.length
      need(count <= MOST_BYTES, 'This is too large for a copy.')
      if (line !== null) {
        yield chunk
        continue
      }
      const end = chunk.indexOf('\n')
      const part = end < 0 ? chunk : chunk.subarray(0, end)
      start = [...start, part]
      length += part.length
      need(length <= MOST_FILES && start[0].toString('latin1', 0, 1) === '{', NONE)
      if (end < 0) continue
      line = Buffer.concat(start).toString()
      yield chunk.subarray(end + 1)
    }
  }, rest)
  return line
}

/** The files of a copy in the form of this Aplat, when all of them can be read. */
const readLine = (line: string | null, own: string): ReadonlyMap<string, string> => {
  const { settings, files } = read(HEAD, readOr(LOOSELY, line ?? '', {}))
  const texts = Object.entries(files).map(([name, one]) => [name, read(v.string(DAMAGED), one)] as const)
  const text = read(v.string(DAMAGED), files[settings])
  need(formOf(text) <= FORM, 'This copy is from a newer Aplat. Update this one first.')
  const named = namedIn(text)
  for (const [name] of texts) need(name === basename(name) && !TAKEN.test(name) && !OTHERS.test(name) && (name === settings || name.startsWith(`${settings}.`) || named.includes(name)), DAMAGED)
  for (const [name, one] of texts) {
    readJson(v.union([v.null(), v.looseObject({}), v.array(v.unknown())]), one, `${DAMAGED} "${name}" in it cannot be read.`)
  }
  need(settings === own, `The settings in this copy are called "${settings}", and here they are "${own}".`)
  return renewed(new Map(texts), own)
}

type Told = Omit<Answers['POST copy'], 'restarts'>
const inTurn = oneAtATime()
/**
 * Reads a copy completely, and leaves it beside the settings for the next start. Until then nothing changes. It keeps the
 * port of this Aplat, and `me`, the browser that brought it, may still come in.
 */
export const takeCopy = (file: string, from: AsyncIterable<Buffer>, { port, me }: { port: number, me: Known | null }): Promise<Told> => inTurn(async () => {
  const at = (...path: readonly string[]) => join(dirname(file), ...path)
  await rm(at(COMING), { recursive: true, force: true })
  try {
    await mkdir(at(COMING), { mode: PRIVATE.folder })
    const bundle = at(COMING, 'bundle')
    const line = await divide(from, (await open(bundle, 'wx', PRIVATE.file)).createWriteStream())
    const name = basename(file)
    const texts = readLine(line, name)
    const { isNew: _, ...all } = readIn(texts.get(name)!)
    const settings = `${JSON.stringify({ ...all, port }, null, 2)}\n`
    const { screens } = readSettings(settings, at(COMING))
    const devices = `${name}.devices`
    const known = devicesIn(readJson(v.unknown(), texts.get(devices) ?? '[]'))
    const files = new Map([...texts, [name, settings], [devices, JSON.stringify([...known.filter(({ id }) => id !== me?.id), ...(me ? [me] : [])])]])
    for (const [one, text] of files) await writeFile(at(COMING, one), text, { mode: PRIVATE.file, flush: true })
    await openBundle(bundle, at(COMING, DASHBOARDS)).catch(() => { throw new Error(DAMAGED) })
    await rm(bundle)
    const dashboards = await openStore(at(COMING, DASHBOARDS)).list()
    await rm(at(WAITS), { recursive: true, force: true })
    await rename(at(COMING), at(WAITS))
    return { screens: screens.map((one) => one.name), dashboards: dashboards.map(({ id, dashboard }) => dashboard?.name ?? id), broken: dashboards.filter(({ problem }) => problem).map(({ id }) => id) }
  } catch (error) {
    await rm(at(COMING), { recursive: true, force: true })
    throw error
  }
})

/** Everything that a copy takes the place of, the settings last. */
const placesOf = (folder: string, name: string) => {
  const named = existsSync(join(folder, name)) ? namedIn(readFileSync(join(folder, name), 'utf8')) : []
  return [...readdirSync(folder).filter((one) => one === DASHBOARDS || named.includes(one) || (one.startsWith(`${name}.`) && !/\.(speech|firmware)$/.test(one))), ...(existsSync(join(folder, name)) ? [name] : [])]
}
/**
 * Puts a copy that waits in the place of what is there, before anything is opened. What was there goes to `before-copy`.
 * When the power goes in between, the next start does the rest: first all old files leave, and only then the new ones come.
 */
export const putBack = (file: string, by: Disk = disk) => {
  const [folder, name] = [dirname(file), basename(file)]
  const at = (...path: readonly string[]) => join(folder, ...path)
  if (!existsSync(folder)) return
  if (existsSync(at(COMING))) by.rmSync(at(COMING), { recursive: true, force: true })
  if (existsSync(at(WAITS)) && !existsSync(at(UNDER_WAY))) {
    if (!existsSync(at(LEAVING))) by.mkdirSync(at(LEAVING), { mode: PRIVATE.folder })
    for (const one of placesOf(folder, name)) by.renameSync(at(one), at(LEAVING, one))
    by.renameSync(at(WAITS), at(UNDER_WAY))
  }
  if (!existsSync(at(UNDER_WAY))) return
  if (existsSync(at(LEAVING))) {
    by.rmSync(at(BEFORE), { recursive: true, force: true })
    by.renameSync(at(LEAVING), at(BEFORE))
  }
  for (const one of readdirSync(at(UNDER_WAY)).toSorted((a, b) => Number(a === name) - Number(b === name))) by.renameSync(at(UNDER_WAY, one), at(one))
  by.rmSync(at(UNDER_WAY), { recursive: true, force: true })
}

/** The folders with files from before, that have keys in them too. Of each kind there is one at most. */
export const listBefore = async (file: string): Promise<Answers['GET aplat']['before']> => {
  const found = (await readdir(dirname(file))).filter((one) => one === BEFORE || isBefore.test(one))
  return Promise.all(found.map(async (folder) => ({ folder, at: (await stat(join(dirname(file), folder))).mtime.toISOString() })))
}
