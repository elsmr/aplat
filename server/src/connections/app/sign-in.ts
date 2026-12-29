import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import * as oauth from 'oauth4webapi'
import * as v from 'valibot'
import { LOOSELY, maybe, readJson } from '../../contract.ts'
import { bytesOf } from '../../things/kinds.ts'
import type { SecretFile } from '../../things/kinds.ts'

/** What a sign-in gave. It is in the secret file of its connection. Without `access` it is over. */
/** The types are those of the library, and it reads the rest of them. */
const SERVER = v.custom<oauth.AuthorizationServer>((one) => v.is(v.object({ issuer: v.string(), token_endpoint: v.optional(v.string()) }), one))
const CLIENT = v.custom<oauth.Client>((one) => v.is(v.object({ client_id: v.string() }), one))
const SIGNED_IN = v.looseObject({
  home: v.string(), resource: v.string(), server: SERVER, client: CLIENT,
  access: v.nullable(v.string()), refresh: v.optional(v.nullable(v.string()), null),
})
export type SignedIn = Pick<v.InferOutput<typeof SIGNED_IN>, 'home' | 'resource' | 'server' | 'client' | 'access' | 'refresh'>
/** The app at `url` refused us. `challenge` is its header `www-authenticate`, which says where to sign in. */
export type Wants = { url: string, challenge: string }
/** What to ask for, when that is not what the app says by itself. */
export type Wish = { resource: string, scope: string }
type Started<T> = { until: number, back: string, home: string, resource: string, server: oauth.AuthorizationServer, client: oauth.Client, verifier: string, done: (signIn: SignedIn) => Promise<T> }

const MOST_FOR_SIGNING_IN = 10 * 60_000
const MOST_FOR_ANSWER = 10_000
const OVER = 'The sign-in of this app is over. Sign in again in Aplat.'

/** Addresses that are only good at home, or in this computer. */
const AT_HOME = new BlockList()
for (const [start, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) AT_HOME.addSubnet(start, bits, 'ipv4')
for (const [start, bits] of [['::', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]] as const) AT_HOME.addSubnet(start, bits, 'ipv6')
export const isAtHome = (address: string) => AT_HOME.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')

/**
 * An app says where to sign in, and a stranger could have made that app. So we only go to the app itself, which the person
 * named, and else to https at a public address: nothing at home gets a request because a stranger said so.
 */
export const checkPlace = async (home: string, place: string) => {
  if (!URL.canParse(place)) throw new Error('The app does not say well where to sign in.')
  const { origin, protocol, hostname, host } = new URL(place)
  if (origin === home) return
  if (protocol !== 'https:') throw new Error(`The app wants you to sign in at ${host}, which is not safe: it has no https.`)
  const found = await lookup(hostname.replace(/^\[|\]$/g, ''), { all: true }).catch(() => { throw new Error(`The app wants you to sign in at ${host}, and that is not there.`) })
  if (found.some(({ address }) => isAtHome(address))) throw new Error(`The app wants you to sign in at ${host}. That is another place in your home, so Aplat does not go there.`)
}

const fetchFrom = (home: string) => async (place: string, how: RequestInit = {}) => {
  await checkPlace(home, place)
  const answer = await fetch(place, { ...how, redirect: 'manual', signal: AbortSignal.timeout(MOST_FOR_ANSWER) }).catch(() => { throw new Error(`There is no connection to ${new URL(place).host}.`) })
  const { status, headers } = answer
  return new Response(status === 204 || status === 304 ? null : new Uint8Array(await bytesOf(answer)), { status, headers })
}
/** `checkPlace` decides about http. */
const from = (home: string) => ({ [oauth.allowInsecureRequests]: true, [oauth.customFetch]: fetchFrom(home) })

/** The errors of the library are for programmers. */
const inWords = async <T>(work: Promise<T>): Promise<T> => work.catch((error) => {
  const { code, error: said } = Object(error)
  if (!String(code).startsWith('OAUTH_')) throw error
  throw new Error(`The sign-in did not work: ${/^\w{1,40}$/.test(said) ? said : 'the app gave a strange answer'}. Start it again.`)
})

const said = (challenge: string, name: string) => challenge.match(new RegExp(`\\b${name}="?([^",]+)`, 'i'))?.[1].trim()
const isPartOf = (url: string, resource: unknown): resource is string => {
  if (typeof resource !== 'string' || !URL.canParse(resource)) return false
  const [part, whole] = [new URL(url), new URL(resource)]
  return part.origin === whole.origin && `${part.pathname}/`.startsWith(`${whole.pathname.replace(/\/+$/, '')}/`)
}

const LIST = maybe(v.array(v.string()))
const RESOURCE = v.object({ resource: v.optional(v.unknown()), authorization_servers: LIST, scopes_supported: LIST })
const aboutIn = (text: string) => {
  try {
    return readJson(RESOURCE, text)
  } catch {
    return null
  }
}
/** What the app says about itself. Null when it says nothing, as older ones do. */
const readResource = async ({ url, challenge }: Wants) => {
  const { origin, pathname } = new URL(url)
  const usual = `${origin}/.well-known/oauth-protected-resource`
  for (const place of new Set([said(challenge, 'resource_metadata') ?? usual, `${usual}${pathname.replace(/\/+$/, '')}`, usual])) {
    const answer = await fetchFrom(origin)(place)
    const found = answer.ok ? aboutIn(await answer.text()) : null
    if (found?.resource === undefined) continue
    if (!isPartOf(url, found.resource)) throw new Error('The app says that it is another app, so Aplat does not sign in.')
    return { ...found, resource: found.resource }
  }
  return null
}

const readServer = async (home: string, issuer: string) => {
  await checkPlace(home, issuer)
  for (const algorithm of ['oauth2', 'oidc'] as const) {
    const answer = await oauth.discoveryRequest(new URL(issuer), { algorithm, ...from(home) })
    if (answer.ok) return oauth.processDiscoveryResponse(new URL(issuer), answer)
  }
  return null
}

/** Makes us known to the place where people sign in. */
const register = async (home: string, server: oauth.AuthorizationServer, back: string) => {
  if (!server.registration_endpoint) throw new Error('This app only lets in apps that its maker knows, and Aplat is not one of them. Some of these apps also take a key.')
  const known = server.token_endpoint_auth_methods_supported ?? ['client_secret_basic']
  const method = ['none', 'client_secret_post', 'client_secret_basic'].find((one) => known.includes(one))
  if (!method) throw new Error('This app wants a kind of sign-in that Aplat does not have.')
  const answer = await oauth.dynamicClientRegistrationRequest(server, {
    client_name: 'Aplat', application_type: 'native', redirect_uris: [back], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: method,
  }, from(home))
  const { client_id, client_secret, token_endpoint_auth_method = method } = await oauth.processDynamicClientRegistrationResponse(answer)
  return { client_id, client_secret, token_endpoint_auth_method } as oauth.Client
}
const proofOf = ({ client_secret: secret, token_endpoint_auth_method: method }: oauth.Client) =>
  (typeof secret !== 'string' || method === 'none' ? oauth.None() : method === 'client_secret_basic' ? oauth.ClientSecretBasic(secret) : oauth.ClientSecretPost(secret))

const LONGEST = 10_000
const stateIn = (address: unknown) => (typeof address === 'string' && URL.canParse(address) ? new URL(address).searchParams.get('state') : null)
/**
 * What stands in the address of the page that did not open, because it is that of another computer. Nobody goes to that address.
 * `signIn` is the one that the person opened: what comes back from another one is not theirs.
 */
export const answerIn = (pasted: unknown, signIn: unknown) => {
  const answer = new URLSearchParams(typeof pasted === 'string' && pasted.length < LONGEST ? pasted.trim().split('#')[0].split('?')[1] : '')
  if (!answer.has('state') || !(answer.has('code') || answer.has('error'))) throw new Error('This is not the whole address. Copy all of it from the page that did not open.')
  if (answer.get('state') !== stateIn(signIn)) throw new Error('This address is of another sign-in. Copy the one of the page that opened last.')
  return answer
}

/** The sign-ins that people are doing now. Each is good once, and only here: a restart forgets them. */
export const openSignIns = <T>() => {
  const started = new Map<string, Started<T>>()

  /** Gives the address that the person has to open. `back` is where the browser comes back to. */
  const start = (wants: Wants, back: string, done: Started<T>['done'], wish?: Wish) => inWords((async () => {
    const home = new URL(wants.url).origin
    const about = await readResource(wants)
    const server = await readServer(home, about?.authorization_servers?.[0] ?? home)
    if (!server) throw new Error(about ? 'The app wants you to sign in, and does not say where.' : 'The app wants a key.')
    const { authorization_endpoint: page, token_endpoint: tokens, code_challenge_methods_supported: ways, scopes_supported: scopes } = server
    if (!page || !tokens || !ways?.includes('S256')) throw new Error('This app wants a kind of sign-in that is not safe enough.')
    await Promise.all([page, tokens].map((one) => checkPlace(home, one)))
    const client = await register(home, server, back)

    const [state, verifier] = [oauth.generateRandomState(), oauth.generateRandomCodeVerifier()]
    const resource = wish?.resource ?? about?.resource ?? wants.url
    const asked = wish?.scope ?? said(wants.challenge, 'scope') ?? about?.scopes_supported?.join(' ') ?? ''
    const scope = [...new Set([...asked.split(' ').filter(Boolean), ...(scopes?.includes('offline_access') ? ['offline_access'] : [])])].join(' ')
    for (const [old, { until }] of started) if (until < Date.now()) started.delete(old)
    started.set(state, { until: Date.now() + MOST_FOR_SIGNING_IN, back, home, resource, server, client, verifier, done })

    const address = new URL(page)
    const wanted = { response_type: 'code', client_id: client.client_id, redirect_uri: back, state, code_challenge: await oauth.calculatePKCECodeChallenge(verifier), code_challenge_method: 'S256', resource, ...(scope && { scope }) }
    for (const [name, value] of Object.entries(wanted)) address.searchParams.set(name, value)
    return address.href
  })())

  /** What the browser came back with. */
  const finish = (answer: URLSearchParams) => inWords((async () => {
    const state = answer.get('state') ?? ''
    const one = started.get(state)
    started.delete(state)
    if (!one || one.until < Date.now()) throw new Error('This sign-in was not started here, or it took too long. Start it again.')
    if (answer.get('error') === 'access_denied') throw new Error('You did not allow it, so nothing is connected.')
    const { back, home, resource, server, client, verifier, done } = one
    const code = oauth.validateAuthResponse(server, client, answer, state)
    const response = await oauth.authorizationCodeGrantRequest(server, client, proofOf(client), code, back, verifier, { additionalParameters: { resource }, ...from(home) })
    const { access_token: access, refresh_token: refresh = null } = await oauth.processAuthorizationCodeResponse(server, client, response)
    const { issuer, token_endpoint } = server
    return done({ home, resource, server: { issuer, token_endpoint }, client, access, refresh })
  })())

  return { start, finish }
}

/** One that cannot be read is over, so that the person signs in again. */
export const signInOf = (secret: unknown): SignedIn | null => {
  const { signIn = null } = v.parse(LOOSELY, secret)
  if (signIn === null) return null
  const told = v.safeParse(SIGNED_IN, signIn)
  return told.success ? told.output : { home: '', resource: '', server: { issuer: '' }, client: { client_id: '' }, access: null, refresh: null }
}
/** Null while it is good, or when nobody signed in. */
export const problemOf = (secret: unknown) => (signInOf(secret)?.access === null ? OVER : null)

/** Many places take back the old refresh token at once, so the new one is saved before anybody uses what came with it. */
const renew = async (file: SecretFile, old: SignedIn): Promise<string> => {
  /** Meanwhile the person can have disconnected the app, or signed in again. */
  const keep = async (next: Pick<SignedIn, 'access' | 'refresh'>) => {
    const secret = await Promise.try(file.read).catch(() => null)
    if (signInOf(secret)?.access === old.access) await file.write({ ...Object(secret), signIn: { ...old, ...next } })
  }
  const { home, resource, server, client, refresh } = old
  try {
    if (!refresh) throw new Error(OVER)
    const response = await oauth.refreshTokenGrantRequest(server, client, proofOf(client), refresh, { additionalParameters: { resource }, ...from(home) })
    if (response.status >= 500 || response.status === 429) throw new Error('The place where you signed in does not answer now.')
    const tokens = await oauth.processRefreshTokenResponse(server, client, response)
    await keep({ access: tokens.access_token, refresh: tokens.refresh_token ?? refresh })
    return tokens.access_token
  } catch (error) {
    if (refresh && !(error instanceof oauth.ResponseBodyError)) return inWords(Promise.reject(error))
    await keep({ access: null, refresh: null })
    throw new Error(OVER)
  }
}

/** By the name of the file. */
const renewing = new Map<string, Promise<string>>()
/** The token in this file, or a newer one than `refused`. All who ask at the same time wait for the same new one. */
export const tokenFrom = async (file: SecretFile, refused?: string): Promise<string> => {
  const signIn = signInOf(file.read())
  if (!signIn?.access) throw new Error(OVER)
  if (signIn.access !== refused) return signIn.access
  const next = renewing.get(file.name) ?? renew(file, signIn).finally(() => renewing.delete(file.name))
  renewing.set(file.name, next)
  return next
}

const escape = (text: string) => text.replace(/[&<>"']/g, (sign) => `&#${sign.charCodeAt(0)};`)
/** Where the browser ends after a sign-in. */
export const signedInPage = (title: string, text: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title>
<style>body { max-width: 32rem; margin: 20vh auto; padding: 0 1.5rem; font: 1.125rem/1.5 system-ui, sans-serif; color-scheme: light dark } h1 { font-size: 2rem; line-height: 1.2 }</style>
<h1>${escape(title)}</h1><p>${escape(text)}</p>`
