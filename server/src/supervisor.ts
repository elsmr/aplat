import { readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { basename, dirname, resolve } from 'node:path'
import * as v from 'valibot'
import { LOOSELY, readJson } from './contract.ts'
import { readIn } from './form.ts'

/** Home Assistant gives this to an app that it runs, another one at each start. */
const TOKEN = process.env.SUPERVISOR_TOKEN
// What we start, like git, has no use for it. It is there under an older name too.
delete process.env.SUPERVISOR_TOKEN
delete process.env.HASSIO_TOKEN

/** Aplat runs as an app in Home Assistant. */
export const isApp = TOKEN !== undefined
/** From here the home sends who signed in there. Nobody else can have this number in the network of the apps. */
const INGRESS = '172.30.32.2'
const SUPERVISOR = 'http://supervisor'
/** The home that Aplat runs in, null when it does not run in one. */
export const ownHome = isApp ? { url: `${SUPERVISOR}/core`, token: TOKEN } : null

/** Connects the home that it runs in, once, in settings that nobody used yet. Later starts only give the new token. Who disconnects it stays without. */
export const connectOwnHome = (file: string, home = ownHome) => {
  if (!home) return
  const settings = readIn(readFileSync(file, 'utf8'))
  const known = Object.values(v.parse(LOOSELY, settings.connections)).flatMap((one) => { const { access } = v.parse(LOOSELY, one); return typeof access === 'string' ? [resolve(dirname(file), access)] : [] })
  const write = (path: string) => writeFileSync(path, JSON.stringify(home), { mode: 0o600 })
  const isOwn = (path: string) => {
    try {
      return readJson(LOOSELY, readFileSync(path, 'utf8')).url === home.url
    } catch {
      return false
    }
  }
  const own = known.filter(isOwn)
  if (own.length) return own.forEach(write)
  if (!settings.isNew) return
  const path = `${file}.ha.secret`
  write(path)
  const { isNew: _, ...rest } = settings
  writeFileSync(file, `${JSON.stringify({ ...rest, connections: { ha: { kind: 'home-assistant', access: basename(path) } } }, null, 2)}\n`)
}

/** Where the pages of Aplat are in the browser, like "/api/hassio_ingress/abc/". Whoever makes this up only gets a page that finds nothing. */
export const baseIn = ({ 'x-ingress-path': path }: IncomingMessage['headers']) => (typeof path === 'string' && /^(\/[\w-]+)+$/.test(path) ? `${path}/` : '/')

/** Whether it comes from somebody who signed in at Home Assistant as an admin. `isHere` is for tests. */
export const isThroughHome = ({ socket, headers }: Pick<IncomingMessage, 'headers'> & { socket: { remoteAddress?: string } }, isHere = isApp) =>
  isHere && [INGRESS, `::ffff:${INGRESS}`].includes(socket.remoteAddress ?? '') && String(headers['x-remote-user-groups']).split(',').includes('system-admin')

/** Nothing starts an app again that ends by itself. */
export const restartApp = async () => {
  const { ok, status } = await fetch(`${SUPERVISOR}/addons/self/restart`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } })
  if (!ok) throw new Error(`Home Assistant does not start Aplat again: ${status}`)
}
