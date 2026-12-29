/**
 * Signs a firmware, so that the screens take it. The private key stays in a file of the owner.
 *
 * `node sign.ts new-key` makes that key, once, and the public half that goes into the firmware.
 * `node sign.ts <image> <time> <version> <signed>` is what `run` calls, see docs/08.
 *
 * APLAT_KEY is the file with the private key, also `/dev/stdin`. KNOWN is the public half that the screens know now: only for the one version that brings
 * them another key.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto'
import type { KeyObject } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname } from 'node:path'

const KEY = process.env.APLAT_KEY ?? `${homedir()}/.config/aplat/firmware.pem`
/** Signed too, so that a firmware for another kind of screen does not fit. */
const KIND = 'reterminal-e1003'
const LONGEST_VERSION = 32

export const publicHalf = (key: KeyObject) => Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x!, 'base64url')

/** The image with in front of it what the screen checks: a signature, and for what: size, time, hash and version. */
export const seal = (image: Buffer, time: number, version: string, key: KeyObject) => {
  const hash = image.subarray(-32)
  if (!createHash('sha256').update(image.subarray(0, -32)).digest().equals(hash)) throw new Error('This image does not end with its hash.')
  if (Buffer.byteLength(version) > LONGEST_VERSION) throw new Error(`The version has at most ${LONGEST_VERSION} bytes.`)
  const signed = Buffer.alloc(40 + LONGEST_VERSION)
  signed.writeUInt32LE(image.length, 0)
  signed.writeUInt32LE(time, 4)
  hash.copy(signed, 8)
  signed.write(version, 40)
  return Buffer.concat([sign(null, Buffer.concat([Buffer.from(KIND), signed]), key), signed, image])
}

type Keys = { key: KeyObject, /** What the screens check with now. */ known: Buffer, /** owner.pub, what they check the next one with. */ next: Buffer }
/** Null when screens can take this firmware, and the one after it too. */
export const wrongKey = (image: Buffer, { key, known, next }: Keys): string | null => {
  if (!publicHalf(key).equals(known)) return 'This is not the key that the screens know, so they would refuse this firmware.'
  return image.includes(next) ? null : 'This firmware was built with another owner.pub. Screens with it would refuse all later ones, and need the cable.'
}

if (import.meta.main) {
  const [image, time, version, signed] = process.argv.slice(2)
  if (image === 'new-key') {
    const { privateKey } = generateKeyPairSync('ed25519')
    mkdirSync(dirname(KEY), { recursive: true, mode: 0o700 })
    writeFileSync(KEY, privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600, flag: 'wx' })
    writeFileSync(new URL('owner.pub', import.meta.url), publicHalf(privateKey))
  } else {
    const [key, made] = [createPrivateKey(readFileSync(KEY)), readFileSync(image)]
    const next = readFileSync(new URL('owner.pub', import.meta.url))
    const wrong = wrongKey(made, { key, known: process.env.KNOWN ? readFileSync(process.env.KNOWN) : next, next })
    if (wrong) throw new Error(wrong)
    writeFileSync(signed, seal(made, Number(time), version, key))
  }
}
