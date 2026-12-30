#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { THINGS, TYPED } from '../server/src/commands.ts'
import type { TypedInput, TypedName, TypedOutput } from '../server/src/commands.ts'
import { about, canMiss, inside, read } from '../server/src/contract.ts'
import { DAYS } from '../server/src/screens/schedule.ts'
import { ask, listApps } from './ask.ts'
import { create } from './create.ts'
import { openInBrowser, startDev } from './dev.ts'
import { get } from './get.ts'
import { login, logout, readLogin } from './login.ts'
import { takePicture } from './picture.ts'
import { publish } from './publish.ts'
import { installSkills } from './skills.ts'
import { needLogin, useTool } from './tool.ts'

// What Node still calls experimental is for whoever makes Aplat, not for whoever reads this terminal.
process.removeAllListeners('warning')

/** What does each command of `commands.ts`, and what it says to a person then. */
type Doers = { [Name in TypedName]: { run: (input: TypedInput<Name>) => Promise<TypedOutput<Name>>, tell: (output: TypedOutput<Name>) => string } }

const say = (text: string) => { console.log(text) }
// An agent reads the address, and has a browser of its own.
const open = (address: string) => { if (process.stdout.isTTY) openInBrowser(address) }

/** The one of before is offered, for who says yes again. */
const askAddress = async () => {
  const before = readLogin()?.address
  if (!process.stdin.isTTY) throw new Error('Give the address of your Aplat: aplat login 192.168.0.5:4180')
  const terminal = createInterface(process.stdin, process.stdout)
  try {
    return (await terminal.question(`The address of your Aplat${before ? ` [${before}]` : ', like 192.168.0.5:4180'}: `)) || (before ?? '')
  } finally {
    terminal.close()
  }
}
/** One line for each, with what is not there left out. */
const table = (rows: readonly (readonly (string | false | undefined)[])[], none: string) => rows.map(([id, ...more]) => [String(id).padEnd(24), ...more].filter(Boolean).join('  ')).join('\n') || none
const readyIn = ({ folder }: { folder: string }) => `${folder} is ready.\n\n  cd ${folder}\n  aplat dev`

const tellScreen = ({ screen, dashboards, turns }: TypedOutput<'screen schedule'>) => [
  `${screen}: ${dashboards.join(', ') || 'nothing'}`,
  turns === null ? 'The next one comes when somebody turns it.' : 'every' in turns ? `The next one comes every ${turns.every} ${turns.unit}.`
    : [...turns.plans.flatMap(({ on, blocks }) => [on.length === DAYS.length ? 'Every day' : on.join(', '), ...blocks.map(({ at, dashboard }) => `  ${at}  ${dashboard}`)]), ...(turns.other ? [`Other days: ${turns.other}`] : [])].join('\n'),
].join('\n')

/** Like 20m, 2h or 1d. */
const lengthOf = (text: string) => {
  const [, count, letter = 'm'] = text.match(/^(\d+)([mhd])?$/) ?? []
  if (!count) throw new Error(`"${text}" is no length of time. Give one like 20m, 2h or 1d.`)
  return { every: Number(count), unit: ({ m: 'minutes', h: 'hours', d: 'days' } as const)[letter as 'm' | 'h' | 'd'] }
}

const dayOf = (text: string) => { const day = DAYS.find((one) => one === text); if (!day) throw new Error(`"${text}" is no day. Give some of: ${DAYS.join(',')}.`); return day }

const DOERS: Doers = {
  'dashboard list': { run: () => useTool('dashboard_list', {}), tell: ({ dashboards }) => table(dashboards.map(({ id, name, onScreens, problem, trouble }) => [id, name, onScreens.length > 0 && `on ${onScreens.join(', ')}`, problem ?? trouble]), 'There are no dashboards yet.') },
  'dashboard create': { run: create, tell: (made) => `${readyIn(made)}\n\nFor your coding agent, in every folder: aplat skills` },
  'dashboard get': { run: get, tell: readyIn },
  'dashboard dev': {
    run: async ({ folder = '.', port, 'no-open': isQuiet }) => {
      const { address } = await startDev(folder, { port, say })
      if (!isQuiet && process.stdout.isTTY) openInBrowser(address)
      return { address }
    },
    tell: ({ address }) => `${address}\nCtrl C ends it.`,
  },
  'dashboard picture': {
    run: async ({ folder = '.', ...wish }) => {
      const told = await takePicture(folder, wish)
      if (told.problems.length) process.exitCode = 1
      return told
    },
    tell: ({ file, problems }) => [file, ...(problems.length ? problems : ['Nothing wrong'])].join('\n'),
  },
  'dashboard install': { run: (wish) => useTool('dashboard_install', wish), tell: (content) => content.flatMap((one) => (one.type === 'text' ? [one.text] : [])).join('\n') },
  'dashboard update': {
    run: (wish) => useTool('dashboard_update', wish),
    tell: (told) => ('version' in told ? 'It is the newest version now.' : 'asks' in told ? `The new version wants more than the one before, and waits for your yes: ${needLogin().address}/shared/${told.asks}` : 'Somebody changed it in Aplat, and those changes would go. If that is right: --over'),
  },
  'dashboard copy': { run: (wish) => useTool('dashboard_copy', wish), tell: ({ id }) => `It is in your Aplat as ${id}.` },
  'dashboard delete': { run: (wish) => useTool('dashboard_delete', wish), tell: ({ id, wasOn }) => `${id} is gone${wasOn.length ? `, also from ${wasOn.join(', ')}` : ''}. For 30 days the app can put it back.` },
  'dashboard publish': {
    run: ({ folder = '.', as, over = false }) => publish(folder, { as, isOver: over }),
    tell: ({ address, id, isWaiting }) => [`${id} is in your Aplat: ${address}/dashboards/${id}`, ...(isWaiting ? [`Something in it is from others, so it waits for your yes: ${address}/shared/${id}`] : []), `On a screen: aplat screen show <screen> ${id}`].join('\n'),
  },
  'screen list': { run: () => useTool('screen_list', {}), tell: ({ screens }) => table(screens.map(({ id, name, dashboard, isOnline }) => [id, name, dashboard !== null && `shows ${dashboard}`, !isOnline && 'offline']), 'There are no screens yet.') },
  'screen show': { run: (wish) => useTool('screen_show', wish), tell: ({ screen }) => `${screen} shows it now.` },
  'screen remove': { run: (wish) => useTool('screen_remove', wish), tell: tellScreen },
  'screen schedule': {
    run: ({ screen, order, every, at, on, other, manual }) => useTool('screen_schedule', {
      screen, ...(order && { order: order.split(',') }), ...(every && lengthOf(every)), ...(manual && { manual }),
      ...(at && { plans: [{ on: on ? on.split(',').map(dayOf) : [...DAYS], blocks: at.split(',').map((one) => { const [dashboard, time = ''] = one.split('='); return { at: time, dashboard } }) }], ...(other && { other }) }),
    }),
    tell: tellScreen,
  },
  'screen picture': {
    run: async ({ screen, out = `${screen}.png` }) => {
      const [picture] = await useTool('screen_picture', { screen })
      if (picture.type === 'image') writeFileSync(out, Buffer.from(picture.data, 'base64'))
      return { file: resolve(out) }
    },
    tell: ({ file }) => file,
  },
  'connection list': { run: async ({ live }) => (live ? useTool('connection_list', {}) : listApps()), tell: ({ connections }) => table(connections.map(({ id, actions }) => [id, actions.map(({ name }) => name).join(', ')]), 'Nothing is connected yet.') },
  'connection try': { run: ask, tell: ({ answer }) => JSON.stringify(answer, null, 2) },
  login: { run: async ({ address }) => login(address ?? await askAddress(), { say, open }), tell: ({ address }) => `This computer can use ${address} now. aplat dev has Live beside the made-up data.` },
  logout: {
    run: logout,
    tell: ({ address, isTold }) => (address === null ? 'This computer is not connected to an Aplat.' : isTold ? `This computer cannot use ${address} any more.`
      : `The key is gone from this computer. ${address} does not answer, so remove this computer there too, under Settings, Access.`),
  },
  skills: { run: async () => installSkills(), tell: ({ skills, folders }) => `${skills.join(' and ')} are in:\n${folders.map((one) => `  ${one}`).join('\n')}` },
}

const NAMES = Object.keys(TYPED) as TypedName[]
const usageOf = (name: TypedName) => [name, ...TYPED[name].args.map((one) => (canMiss(TYPED[name].input.entries[one]) ? `[${one}]` : `<${one}>`))].join(' ')
const isSwitch = (name: TypedName, option: string) => inside(TYPED[name].input.entries[option]).type === 'boolean'
const optionsOf = (name: TypedName) => Object.keys(TYPED[name].input.entries).filter((one) => !TYPED[name].args.includes(one))
const line = (typed: string, says: string) => `  aplat ${typed.padEnd(44)} ${says}`
const ofThing = (thing: string) => NAMES.filter((name) => name.startsWith(`${thing} `))

const INTRO = [
  'Dashboards for e-ink screens, made on your own computer.\n',
  ...Object.entries(THINGS).map(([thing, says]) => line(thing, says)),
  ...NAMES.filter((name) => !name.includes(' ')).map((name) => line(usageOf(name), TYPED[name].says)),
  line('dev [folder]', 'the short form of: aplat dashboard dev'),
].join('\n')
/** An option stands under each command that has it. */
export const helpFor = (names: readonly TypedName[]) => names.flatMap((name) => [
  line(usageOf(name), `${TYPED[name].says}${TYPED[name].needsLogin ? ', after aplat login' : ''}`),
  ...optionsOf(name).map((one) => `      ${`--${one}${isSwitch(name, one) ? '' : ' <…>'}`.padEnd(18)} ${about(TYPED[name].input.entries[one])}`),
]).join('\n')

const isHelp = (word: string | undefined) => word === undefined || ['help', '--help', '-h'].includes(word)
const readWords = (name: TypedName, words: readonly string[]) => {
  const { args, input } = TYPED[name]
  const { values, positionals } = parseArgs({ args: [...words], allowPositionals: true, options: Object.fromEntries(optionsOf(name).map((one) => [one, { type: isSwitch(name, one) ? 'boolean' : 'string' }] as const)) })
  if (positionals.length > args.length) throw new Error(`There is too much: ${positionals.slice(args.length).join(' ')}`)
  return read(input, { ...Object.fromEntries(positionals.map((one, i) => [args[i], one])), ...values })
}

export const run = async (words: readonly string[]) => {
  const [first, ...more] = words[0] === 'dev' ? ['dashboard', ...words] : words
  if (isHelp(first)) return say(INTRO)
  const isThing = Object.hasOwn(THINGS, first)
  if (isThing && isHelp(more[0])) return say(`${THINGS[first as keyof typeof THINGS]}.\n\n${helpFor(ofThing(first))}`)
  const name = NAMES.find((one) => one === (isThing ? `${first} ${more[0]}` : first))
  if (!name) throw new Error(`There is no "aplat ${isThing ? `${first} ${more[0]}` : first}". See: aplat${isThing ? ` ${first}` : ''}`)
  const given = isThing ? more.slice(1) : more
  if (given.some((one) => one !== 'help' && isHelp(one))) return say(helpFor([name]))
  const { run: work, tell } = DOERS[name] as unknown as { run: (input: unknown) => Promise<unknown>, tell: (output: unknown) => string }
  say(tell(await work(readWords(name, given))))
}

if (import.meta.main) await run(process.argv.slice(2)).catch(({ message }: Error) => {
  console.error(message)
  process.exitCode = 1
})
