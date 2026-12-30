/** What goes into the flash of a screen, and what is in it. Pure, without a cable. */
import * as v from 'valibot'
import type { ByCable } from '../../devices/devices.ts'
import { Stuck } from './stuck.ts'

export type Wifi = { name: string, password: string }
/** `hasBattery` is false for a screen whose battery was taken out, see docs/01. */
export type Settings = Link & {
  /** Null when nobody knows it yet. Our firmware then waits for it on the cable. */
  wifi: Wifi | null
  hasBattery?: boolean
}
export type Part = { address: number, data: Uint8Array }
/**
 * What is on a screen: our software, other software for this device, ours that was only half written, or it does not say.
 */
export type Runs = 'aplat' | 'other' | 'half' | 'unknown'

export const TABLE = 0x8000
export const TABLE_BYTES = 0x1000
const SETTINGS = { at: 0x9000, bytes: 0x4000 }
/** Which of the two places for the firmware starts. Empty means the first. */
const CHOICE = { at: 0xd000, bytes: 0x2000 }
export const FIRMWARE = 0x10000
const IMAGE = 0xe9
/** As the header of an image says them. */
const CHIPS = { 'ESP32-S3': 9 } as const satisfies Record<ByCable['chip'], number>
const SIZES = { '16MB': 4, '32MB': 5 } as const satisfies Record<ByCable['flash'], number>
/** `esp_app_desc` comes after the headers of the image and of its first part. */
const NAME = { at: 0x50, bytes: 32 }

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes).replace(/\0.*$/s, '')
const bytesIn = (value: string) => new TextEncoder().encode(value).length
const erased = (bytes: number) => new Uint8Array(bytes).fill(0xff)

const isLine = (value: string, least: number, most: number) => !/[\r\n]/.test(value) && bytesIn(value) >= least && bytesIn(value) <= most

const LINE = v.pipe(v.string(), v.check((value) => isLine(value, 1, 64)))
const isServer = (value: string) => {
  const [, host, port] = value.match(/^([^\s:]+):(\d{1,5})$/) ?? []
  return Boolean(host) && isLine(host, 1, 64) && Number(port) >= 1 && Number(port) <= 0xffff
}
const LINK = v.object({ server: v.pipe(v.string(), v.check(isServer)), id: LINE, key: v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/i)) })
/** What Aplat gives this page. The version is its own, and says which firmware fits. An Aplat from before there was more than one device says no model. */
const GIVEN = v.object({ ...LINK.entries, model: v.optional(LINE), /** The newest one that it knows for the screen. */ firmware: v.optional(v.nullable(LINE)), version: v.pipe(v.string(), v.regex(/^\w[\w.-]{0,31}$/)) })
/** Where the screen finds its server, and what makes the two trust each other. `server` is as the screen reaches it, like `192.168.1.10:4180`, and `key` is a new one for each screen. */
export type Link = v.InferOutput<typeof LINK>
export type Given = v.InferOutput<typeof GIVEN>

/** Never says what is wrong, because the key could be in that. */
const linkIn = <const S extends typeof LINK | typeof GIVEN>(schema: S, value: unknown): v.InferOutput<S> => {
  const told = v.safeParse(schema, value)
  if (!told.success) throw new Stuck('link')
  return told.output
}

/** @param message from another page, so it can be anything */
export const givenIn = (message: unknown): Given => linkIn(GIVEN, message)

export const checkedWifi = ({ name, password }: Wifi): Wifi => {
  if (!isLine(name, 1, 32)) throw new Stuck('wifi-name')
  if (!isLine(password, 8, 63)) throw new Stuck('wifi-password')
  return { name, password }
}

/** The settings partition, as `protocol/src/settings.rs` reads it. */
export const settingsPart = ({ wifi, hasBattery = true, ...link }: Settings): Part => {
  const known = wifi && checkedWifi(wifi)
  const all = { ...(known && { wifi: known.name, password: known.password }), ...linkIn(LINK, link), ...(hasBattery ? {} : { battery: 'none' }) }
  const data = erased(SETTINGS.bytes)
  data.set(new TextEncoder().encode(Object.entries(all).map(([key, value]) => `${key}=${value}\n`).join('')))
  return { address: SETTINGS.at, data }
}

const partitionsIn = (table: Uint8Array) => {
  const view = new DataView(table.buffer, table.byteOffset, table.byteLength)
  const rows = Array.from({ length: Math.floor(table.length / 32) }, (_, i) => i * 32)
  const end = rows.findIndex((at) => view.getUint16(at) !== 0xaa50)
  return rows.slice(0, end < 0 ? rows.length : end).map((at) =>
    ({ name: text(table.subarray(at + 12, at + 28)), isFirmware: table[at + 2] === 0, address: view.getUint32(at + 4, true), bytes: view.getUint32(at + 8, true) }))
}

/** Where the software of a screen starts, and so where its settings end. */
export const firmwareAt = (table: Uint8Array, { settingsEnd }: Pick<ByCable, 'settingsEnd'>) => {
  const first = Math.min(...partitionsIn(table).filter(({ isFirmware }) => isFirmware).map(({ address }) => address))
  return first >= FIRMWARE && first <= settingsEnd && first % 0x10000 === 0 ? first : settingsEnd
}

const isOurs = (table: Uint8Array) => partitionsIn(table).some(({ name, address }) => name === 'settings' && address === SETTINGS.at)
const isOurFirmware = (start: Uint8Array, name: string) => start[0] === IMAGE && text(start.subarray(NAME.at, NAME.at + NAME.bytes)) === name

const isWifi = ({ name, password }: Partial<Wifi>) => isLine(name ?? '', 1, 32) && isLine(password ?? '', 8, 63)
const utf8 = (bytes: Uint8Array) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return ''
  }
}

/** Reads one of the settings that we wrote, also when nothing else of ours is there yet. */
const ours = (start: Uint8Array, name: string) => {
  const settings = start.subarray(SETTINGS.at, SETTINGS.at + SETTINGS.bytes)
  const end = settings.indexOf(0xff)
  const lines = utf8(settings.subarray(0, end < 0 ? undefined : end)).split(/\r?\n/)
  return lines.find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1)
}
const ourWifi = (start: Uint8Array): Wifi | null => {
  const wifi = { name: ours(start, 'wifi'), password: ours(start, 'password') }
  return isWifi(wifi) ? wifi as Wifi : null
}

/**
 * The Wi-Fi that Espressif's own library keeps, for all software that uses it. The format is that of ESP-IDF's
 * `nvs_flash`: pages with a map of what is valid, and rows of 32 bytes, some followed by their data.
 */
const theirWifi = (nvs: Uint8Array): Wifi | null => {
  const [PAGE, ROW, FIRST, ROWS, VALID, BLOBS] = [4096, 32, 64, 126, 2, [0x41, 0x42]]
  const pages = Array.from({ length: Math.floor(nvs.length / PAGE) }, (_, i) => nvs.subarray(i * PAGE, (i + 1) * PAGE))
    .map((page) => ({ page, view: new DataView(page.buffer, page.byteOffset, PAGE) }))
    .filter(({ view }) => view.getUint32(0, true) !== 0xffffffff)
    .sort((a, b) => a.view.getUint32(4, true) - b.view.getUint32(4, true))
  const rows = pages.flatMap(({ page, view }) => {
    const found: { space: number, type: number, key: string, small: number, data: Uint8Array }[] = []
    for (let i = 0; i < ROWS;) {
      const at = FIRST + i * ROW
      const isValid = ((page[ROW + (i >> 2)] >> (i % 4 * 2)) & 3) === VALID
      if (isValid) found.push({ space: page[at], type: page[at + 1], key: text(page.subarray(at + 8, at + 24)), small: page[at + 24], data: page.subarray(at + ROW, at + ROW + view.getUint16(at + 24, true)) })
      i += isValid ? Math.max(1, page[at + 2]) : 1
    }
    return found
  })
  const space = rows.find(({ space, key }) => space === 0 && key === 'nvs.net80211')?.small
  const last = (key: string) => rows.findLast((row) => row.space === space && row.key === key && BLOBS.includes(row.type))?.data
  const [name, password] = [last('sta.ssid'), last('sta.pswd')]
  if (!name || name.length < 4 || !password) return null
  const end = password.indexOf(0)
  const wifi = { name: utf8(name.subarray(4, 4 + name[0])), password: utf8(password.subarray(0, end < 0 ? undefined : end)) }
  return isWifi(wifi) ? wifi : null
}

/** @param start the flash from 0 to at least the end of the settings */
export const wifiOn = (start: Uint8Array): Wifi | null => {
  const nvs = partitionsIn(start.subarray(TABLE, TABLE + TABLE_BYTES)).find(({ name }) => name === 'nvs')
  return ourWifi(start) ?? (nvs ? theirWifi(start.subarray(nvs.address, nvs.address + nvs.bytes)) : null)
}

/** Only our own settings can say that there is none. */
export const hasBatteryOn = (start: Uint8Array) => ours(start, 'battery') !== 'none'

/**
 * @param start the flash from 0 to where the software starts that the table names
 * @param software the first piece of that software
 */
export const runsOn = (start: Uint8Array, software: Uint8Array, { firmware, knownBy }: Pick<ByCable, 'firmware' | 'knownBy'>): Runs => {
  if (isOurs(start.subarray(TABLE, TABLE + TABLE_BYTES))) return 'aplat'
  if (ourWifi(start) || isOurFirmware(start.length > FIRMWARE ? start.subarray(FIRMWARE) : software, firmware)) return 'half'
  return knownBy.test(new TextDecoder('latin1').decode(software)) ? 'other' : 'unknown'
}

/**
 * Takes apart what `firmware/run` makes with `IMAGE`, and refuses it when it is damaged or for something else.
 *
 * The order counts when the cable is pulled out halfway. The settings come first, so that the next try finds the Wi-Fi
 * again, which was where they are now. The table comes last: until then the screen still says what it was.
 */
export const partsOf = async (image: Uint8Array, settings: Settings, device: Pick<ByCable, 'chip' | 'flash' | 'firmware'>): Promise<Part[]> => {
  const [bootloader, table, firmware] = [image.slice(0, TABLE), image.slice(TABLE, TABLE + TABLE_BYTES), image.slice(FIRMWARE)]
  const isForUs = (part: Uint8Array) => part[0] === IMAGE && part[12] === CHIPS[device.chip] && part[3] >> 4 === SIZES[device.flash]
  const place = partitionsIn(table).find(({ address, isFirmware }) => isFirmware && address === FIRMWARE)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', firmware.slice(0, -32)))
  const isWhole = firmware.length > 32 && firmware.subarray(-32).every((byte, i) => byte === hash[i])
  if (!isForUs(bootloader) || !isOurs(table) || !isOurFirmware(firmware, device.firmware) || !isForUs(firmware) || !isWhole || !place || firmware.length > place.bytes) throw new Stuck('image')
  return [
    settingsPart(settings),
    { address: FIRMWARE, data: firmware },
    { address: CHOICE.at, data: erased(CHOICE.bytes) },
    { address: 0, data: bootloader },
    { address: TABLE, data: table },
  ]
}
