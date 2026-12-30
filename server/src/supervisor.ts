import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { basename, dirname, resolve } from 'node:path'
import * as v from 'valibot'
import { LOOSELY, NAMED, readJson, readOr } from '@elsmr/aplat-core'

/** Only in the image for Home Assistant: the file in which `docker/start` leaves the token that comes with each start. In the environment every process of Chromium would have it. */
const FILE = process.env.APLAT_HOME_TOKEN
/** Aplat runs as an app in Home Assistant, also when that gives it no token. */
export const isApp = FILE !== undefined
const TOKEN = FILE !== undefined && existsSync(FILE) ? readFileSync(FILE, 'utf8') : ''
if (FILE !== undefined) rmSync(FILE, { force: true })

/** From here the home sends who signed in there. Another app in its network could only have this number with a trick, and could then come in at every app of that home. */
const INGRESS = '172.30.32.2'
const SUPERVISOR = 'http://supervisor'
const HOME = `${SUPERVISOR}/core`
/** The home that Aplat runs in, null when it does not run in one. */
export const ownHome = TOKEN ? { url: HOME, token: TOKEN } : null

/** The old text stays until the new one is there. Not the `write` of form.ts, that needs the door, and the door needs this file. */
const write = (path: string, text: string) => {
  writeFileSync(`${path}.new`, text, { mode: 0o600, flush: true })
  renameSync(`${path}.new`, path)
}
const isOwn = (text: string) => readOr(v.object({ url: v.literal(HOME) }), text, null) !== null
/** What is in the file of a connection, for a copy. The token of the home that Aplat runs in is worth nothing elsewhere, and there is a new one at the next start. */
export const withoutToken = (text: string) => (isOwn(text) ? JSON.stringify({ url: HOME }) : text)

/** Connects the home that it runs in, once, in settings that nobody used yet. Later starts only give the new token. Who disconnects it stays without. */
export const connectOwnHome = (file: string, home = ownHome) => {
  if (!home) return
  const { isNew, ...settings } = readJson(NAMED, readFileSync(file, 'utf8'))
  const files = Object.values(v.parse(LOOSELY, settings.connections)).map((one) => v.parse(LOOSELY, one).access).filter((access) => typeof access === 'string').map((access) => resolve(dirname(file), access))
  const own = files.filter((path) => existsSync(path) && isOwn(readFileSync(path, 'utf8')))
  const secret = `${file}.ha.secret`
  for (const path of own.length || !isNew ? own : [secret]) write(path, JSON.stringify(home))
  if (!own.length && isNew) write(file, `${JSON.stringify({ ...settings, connections: { ha: { kind: 'home-assistant', access: basename(secret) } } }, null, 2)}\n`)
}

/** Where the pages of Aplat are in the browser, like "/api/hassio_ingress/abc/". Whoever makes this up only gets a page that finds nothing. */
export const baseIn = ({ 'x-ingress-path': path }: IncomingMessage['headers']) => (typeof path === 'string' && /^(\/[\w-]+)+$/.test(path) ? `${path}/` : '/')

/** Whether it comes from somebody who signed in at Home Assistant as an admin. `isHere` is for tests. */
export const isThroughHome = ({ socket, headers }: Pick<IncomingMessage, 'headers'> & { socket: { remoteAddress?: string } }, isHere = isApp) =>
  isHere && [INGRESS, `::ffff:${INGRESS}`].includes(socket.remoteAddress ?? '') && String(headers['x-remote-user-groups']).split(',').includes('system-admin')

/** Nothing starts an app again that ends by itself. */
export const restartApp = async () => {
  if (!TOKEN) throw new Error('Start Aplat again in Home Assistant: Settings, Apps, Aplat.')
  const { ok, status } = await fetch(`${SUPERVISOR}/addons/self/restart`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } })
  if (!ok) throw new Error(`Home Assistant does not start Aplat again: ${status}`)
}
