import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PICTURES } from '../../things/connection.ts'
import type { Picture } from '../../things/connection.ts'

/** In bytes. Room for the photos of 500 recipes when each has 400 kB. */
const MOST = 200_000_000
const FILE = /^([0-9a-f]{64})\.([a-z]+)$/
const PRIVATE = 0o600

type One = { file: string, size: number }

/** Keeps pictures on the disk, by their address. What is behind an address never changes, so nothing is asked twice, also not after a restart. Those that came first go first. */
export const openAlbum = (folder: string, most = MOST) => {
  const nameOf = (address: string) => createHash('sha256').update(address).digest('hex')
  const read = async () => {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    const files = (await readdir(folder)).filter((file) => FILE.test(file))
    const all = await Promise.all(files.map(async (file) => ({ file, is: await stat(join(folder, file)) })))
    return new Map(all.toSorted((a, b) => a.is.mtimeMs - b.is.mtimeMs).map(({ file, is }): [string, One] => [FILE.exec(file)![1], { file, size: is.size }]))
  }
  let known: Promise<Map<string, One>> | null = null
  const all = () => known ??= read().catch((error) => { known = null; throw error })

  return {
    /** Null when it is not there. */
    get: async (address: string): Promise<Picture | null> => {
      const one = (await all()).get(nameOf(address))
      const bytes = one && await readFile(join(folder, one.file)).catch(() => null)
      return bytes?.length ? { type: `image/${FILE.exec(one!.file)![2]}`, bytes } : null
    },
    keep: async (address: string, { type, bytes }: Picture) => {
      if (!PICTURES.includes(type)) return
      const [album, name] = [await all(), nameOf(address)]
      const file = `${name}.${type.slice('image/'.length)}`
      const whole = join(folder, file)
      await writeFile(`${whole}.new`, bytes, { mode: PRIVATE })
      await rename(`${whole}.new`, whole)
      album.delete(name)
      album.set(name, { file, size: bytes.length })
      let total = [...album.values()].reduce((sum, { size }) => sum + size, 0)
      for (const [oldest, { file, size }] of album) {
        if (total <= most) break
        total -= size
        album.delete(oldest)
        await rm(join(folder, file), { force: true })
      }
    },
  }
}
