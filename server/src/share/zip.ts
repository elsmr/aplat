import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'
import type { Several } from '../api.ts'
import { ABOUT } from '../dashboards/dashboard.ts'
import { MOST_BYTES, MOST_FILES, NONE, folderOf, foldersIn, isWanted, readFolder } from './package.ts'
import type { Files } from './package.ts'
import type { Taken } from './repository.ts'

const [HEAD, ENTRY, END] = [0x04034b50, 0x02014b50, 0x06054b50]
const [STORED, DEFLATED] = [0, 8]
const [END_SIZE, LONGEST_COMMENT] = [22, 65_535]
/** Names are UTF-8. */
const UTF8 = 0x800
const [FILE, LINK] = [0o100000, 0o120000]
/** The first day that a zip knows, so that the same files give the same zip. */
const DAY = 0x21

/** `read` fails when it unpacks to more than `most`. */
export type Entry = { path: string, isFile: boolean, size: number, read: (most: number) => Buffer }

const bad = (): never => { throw new Error('This is not a zip that Aplat can read.') }
/** Whatever is wrong inside is said in our words. */
const careful = <T>(work: () => T): T => {
  try {
    return work()
  } catch {
    return bad()
  }
}

/** What is in a zip, without unpacking it. It can come from anywhere, so nothing in it is believed: all reads stay inside, and only `read` unpacks, with a limit. */
export const entriesOf = (zip: Buffer): Entry[] => careful(() => {
  const from = Math.max(0, zip.length - END_SIZE - LONGEST_COMMENT)
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06'))
  if (end < from || zip.readUInt32LE(end) !== END) return bad()
  let at = zip.readUInt32LE(end + 16)
  return Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
    if (zip.readUInt32LE(at) !== ENTRY) bad()
    const [flags, method, sum, packed, size] = [zip.readUInt16LE(at + 8), zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 16), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 24)]
    const [name, extra, comment, mode, start] = [zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 38) >>> 16, zip.readUInt32LE(at + 42)]
    const path = zip.subarray(at + 46, at + 46 + name).toString()
    at += 46 + name + extra + comment
    const read = (most: number) => careful(() => {
      if (flags & 1 || ![STORED, DEFLATED].includes(method) || zip.readUInt32LE(start) !== HEAD) return bad()
      const inside = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28)
      const bytes = zip.subarray(inside, inside + packed)
      const file = method === STORED ? bytes : inflateRawSync(bytes, { maxOutputLength: Math.max(1, most) })
      return file.length !== size || file.length > most || crc32(file) !== sum ? bad() : Buffer.from(file)
    })
    return { path, isFile: (mode & 0o170000) !== LINK, size, read }
  }).filter(({ path }) => !path.endsWith('/'))
})

const numbers = (...all: readonly (readonly [value: number, bytes: 2 | 4])[]) => Buffer.concat(all.map(([value, bytes]) => { const one = Buffer.alloc(bytes); one.writeUIntLE(value, 0, bytes); return one }))
/** These files in a folder with this name. */
export const zipOf = (folder: string, files: Files): Buffer => {
  const all = [...files].map(([path, bytes]) => {
    const [name, packed] = [Buffer.from(`${folder}/${path}`), deflateRawSync(bytes)]
    const about = numbers([20, 2], [UTF8, 2], [DEFLATED, 2], [0, 2], [DAY, 2], [crc32(bytes), 4], [packed.length, 4], [bytes.length, 4], [name.length, 2], [0, 2])
    return { name, about, whole: Buffer.concat([numbers([HEAD, 4]), about, name, packed]) }
  })
  let at = 0
  const list = Buffer.concat(all.map(({ name, about, whole }) => {
    const start = at
    at += whole.length
    return Buffer.concat([numbers([ENTRY, 4], [0x0314, 2]), about, numbers([0, 2], [0, 2], [0, 2], [((FILE | 0o644) << 16) >>> 0, 4], [start, 4]), name])
  }))
  return Buffer.concat([...all.map(({ whole }) => whole), list, numbers([END, 4], [0, 2], [0, 2], [all.length, 2], [all.length, 2], [list.length, 4], [at, 4], [0, 2])])
}

/** A dashboard from a zip that someone gives, or the folders to choose from. The same rules as for one from a repository. */
export const fromZip = (zip: Buffer, chosen?: string): Taken | Several => {
  const all = entriesOf(zip)
  const folders = foldersIn(all.filter(({ isFile }) => isFile).map(({ path }) => path))
  if (!folders.length) throw new Error(NONE)
  let room = MOST_BYTES
  const unpack = ({ path, size, read }: Entry) => {
    if (size > room) throw new Error(`This is too large: at most ${MOST_BYTES / 1_000_000} MB.`)
    const bytes = read(room)
    room -= bytes.length
    return [path, bytes] as const
  }
  const abouts = new Map(folders.map((folder) => [folder, unpack(all.find(({ path }) => path === (folder ? `${folder}/${ABOUT}` : ABOUT))!)[1].toString()]))
  const folder = folderOf(abouts, '', chosen)
  if (typeof folder !== 'string') return { address: '', folders: folder }
  const start = folder && `${folder}/`
  const own = all.filter(({ path }) => path.startsWith(start)).map((one) => ({ ...one, path: one.path.slice(start.length) }))
  if (!own.every(({ isFile }) => isFile)) throw new Error('There is a link in it, and that is never followed.')
  const wanted = own.filter(({ path }) => isWanted(path))
  if (wanted.length > MOST_FILES) throw new Error(`There are too many files in it: at most ${MOST_FILES}.`)
  return { ...readFolder(new Map(wanted.map(unpack))), origin: null, left: own.filter(({ path }) => !isWanted(path)).map(({ path }) => path) }
}
