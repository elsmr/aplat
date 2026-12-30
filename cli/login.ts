import { hostname } from 'node:os'
import * as v from 'valibot'
import { AplatError, LOGIN, connect, signIn } from '@elsmr/aplat-api'
import type { Connected, Login, ToolInput, ToolOutput, UseName } from '@elsmr/aplat-api'
import { forgetOwn, readOwn, writeOwn } from './user.ts'

const FILE = 'login.json'
/** The Aplat that this computer may use. Its key is only in a file of the user, never in the folder of a dashboard. */
export const readLogin = (): Login | null => {
  const own = readOwn(FILE)
  return v.is(LOGIN, own) ? own : null
}
export const needLogin = () => {
  const login = readLogin()
  if (!login) throw new Error('This needs your own Aplat. Type first: npx @elsmr/aplat login')
  return login
}
/** Asks the own Aplat. */
export const inAplat = async <T>(work: (aplat: Connected) => Promise<T>): Promise<T> => {
  const login = needLogin()
  try {
    return await work(connect(login))
  } catch (error) {
    if (error instanceof AplatError && error.reason === 'signed-out') throw new Error(`This computer may not use ${login.address} any more. Ask again with: npx @elsmr/aplat login`)
    throw error
  }
}
/** Does in Aplat what an agent does there with this tool. */
export const useTool = <Name extends UseName>(tool: Name, input: ToolInput<Name>): Promise<ToolOutput<Name>> => inAplat(({ use }) => (use as (name: Name, input: ToolInput<Name>) => Promise<ToolOutput<Name>>)(tool, input))

/** Asks to come in, and waits until somebody says yes or no in the app. */
export const login = async (typed: string, { say, open }: { say: (text: string) => void, open: (address: string) => void }) => {
  const name = `aplat on ${hostname().replace(/\.local$/, '')}`.replace(/[^\p{L}\p{N}\p{P} ]/gu, '').slice(0, 60)
  const mine = await signIn(typed, { name, say: ({ sign, page }) => { say(`Say yes to ${sign} in Aplat: ${page}`); open(page) } })
  writeOwn(FILE, `${JSON.stringify(mine)}\n`)
  return { address: mine.address }
}

/** Aplat forgets this computer, and this computer the key. */
export const logout = async () => {
  const known = readLogin()
  if (!known) return { address: null, isTold: false }
  const isTold = await connect(known).signOut().then(() => true, (error) => error instanceof AplatError && error.reason === 'signed-out')
  forgetOwn(FILE)
  return { address: known.address, isTold }
}
