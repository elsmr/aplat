import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { SKIPS_UNKNOWN, offerMessage, partMessage } from './protocol.ts'
import type { FromScreen, Verdict } from './protocol.ts'

/** What the screen checks: a signature, and for what: size, time, hash and version. `firmware/sign.ts` makes it. */
const SEALED = 136
const PART = 4096

/** A firmware that the owner signed. The screen checks the signature: it does not have to trust this server. */
export type Release = { version: string, sealed: Buffer, image: Buffer }
/** `trial` until the screen has proved that the new version works, then `done`. Until it says so, the old one can come back. */
export type Update = { version: string, step: 'sending' | 'starting' | 'trial' | 'done' | 'failed', percent: number, problem: string | null }

const PROBLEMS: Record<Exclude<Verdict, 'passed'>, string> = {
  'on trial': 'The version that runs now still has to prove itself. Try again in a few minutes.',
  'wrong signature': 'It is not signed with the key that this screen knows.',
  'wrong size': 'It does not fit into the screen.',
  'not newer': 'It is not newer than the version that runs now.',
  'cannot go back': 'This screen could not go back to the old version if the new one fails. Install the bootloader of docs/08 by cable first.',
  damaged: 'It did not arrive whole. Try again.',
  'not written': 'The screen could not store it. Try again.',
}

export const readRelease = (file: Buffer): Release => {
  const [sealed, image] = [file.subarray(0, SEALED), file.subarray(SEALED)]
  const hash = createHash('sha256').update(image.subarray(0, -32)).digest()
  const isWhole = image.length > 32 && sealed.readUInt32LE(64) === image.length && hash.equals(image.subarray(-32)) && hash.equals(sealed.subarray(72, 104))
  if (!isWhole) throw new Error('The file with the new version is not whole. Make it again, see docs/08.')
  return { version: sealed.toString('utf8', 104).replace(/\0+$/, ''), sealed, image }
}

/** The version that came with this Aplat. It is made elsewhere, with the key of the owner, so only a finished Aplat has one. */
const SHIPPED = new URL('../../firmware/aplat.firmware', import.meta.url)
/** All that is in the flash before the firmware: what starts it, and the table of what is where. `firmware/run` makes it. */
const START = new URL('../../firmware/start.bin', import.meta.url)

/** The newest version that a screen can get. A file of the owner next to the settings goes first, also when it is older. */
export const newestRelease = async (settings: string, shipped = SHIPPED): Promise<Release> => {
  const file = await readFile(`${settings}.firmware`).catch(() => readFile(shipped)).catch(() => { throw new Error('There is no new version. Make one first, see docs/08.') })
  return readRelease(file)
}
/** The same version for the installer: one piece, from the first byte of the flash on. */
export const forCable = async ({ image }: Release) => Buffer.concat([await readFile(START), image])

/** The versions of one screen: the one that runs, and the one that it gets. Sends only what the screen asks for, so the page goes on. */
export const openUpdates = (say: (text: string) => void) => {
  /** Null while no screen is connected. */
  let speaks: number | null = null
  let firmware: string | null = null
  let image: Buffer | null = null
  let update: Update | null = null

  const become = (change: Partial<Update>) => {
    if (!update) return
    if (change.step && change.step !== update.step) say(`Version ${update.version}: ${change.problem ?? change.step}`)
    update = { ...update, ...change }
    if (update.step !== 'sending') image = null
  }
  const fail = (problem: string) => become({ step: 'failed', problem })

  return {
    state: () => ({ firmware, update }),
    connect: (hello: { speaks: number, firmware: string }) => {
      speaks = hello.speaks
      firmware = hello.firmware
      if (update?.step === 'sending') fail('The connection was lost. Nothing changed, so start it again.')
      if (update?.step !== 'starting' && update?.step !== 'trial') return
      if (firmware === update.version) become({ step: 'trial' })
      else fail(`It did not prove itself, so the screen went back to ${firmware}.`)
    },
    disconnect: () => {
      speaks = null
      if (update?.step === 'sending') fail('The connection was lost. Nothing changed, so start it again.')
    },
    /** Returns what to send. */
    start: (release: Release): Buffer => {
      if (speaks === null) throw new Error('The screen is offline.')
      if (speaks < SKIPS_UNKNOWN) throw new Error('This screen cannot get a new version over Wi-Fi yet. Install one by cable once, see docs/08.')
      if (update?.step === 'sending') throw new Error(`Version ${update.version} is still under way.`)
      update = { version: release.version, step: 'sending', percent: 0, problem: null }
      image = release.image
      say(`Version ${release.version}: offered, ${firmware} runs`)
      return offerMessage(release.sealed)
    },
    /** Returns what to send, or null. */
    hear: (said: FromScreen): Buffer | null => {
      if (said.kind === 'update' && said.verdict === 'passed') become({ step: 'done' })
      if (said.kind === 'update' && said.verdict !== 'passed') fail(PROBLEMS[said.verdict])
      if (said.kind !== 'wants' || !image) return null
      const { at } = said
      if (at >= image.length) become({ step: 'starting', percent: 100 })
      else become({ percent: Math.floor(at / image.length * 100) })
      return image && partMessage(at, image.subarray(at, at + PART))
    },
  }
}
