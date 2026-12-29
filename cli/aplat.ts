#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { ask } from './ask.ts'
import { create } from './create.ts'
import { openInBrowser, startDev } from './dev.ts'
import { get } from './get.ts'
import { SCREENS, STATES, takePicture } from './picture.ts'
import { installSkills } from './skills.ts'

const HELP = `Make a dashboard for an e-ink screen on your own computer.

  aplat create <name>       a new dashboard, in a folder of that name
  aplat get <address>       one that somebody made: of a repository, or a zip
  aplat dev [folder]        shows it as on the screen, and follows every save
  aplat picture [folder]    writes a picture of it, and says what is wrong
  aplat ask [app] [action] [input]
                            what an app answers in the made-up home, and which it knows
  aplat skills              teaches your coding agent to make good dashboards, in ~/.agents and ~/.claude

Every page is made of blocks. While aplat dev runs they are at /kit/blocks.js, each with a comment.

For dev:
  --port <number>           usually 4190
  --no-open                 does not open the browser
For picture:
  --screen <name>           ${SCREENS.join(', ')}
  --state <name>            ${STATES.join(', ')}
  --at <time>               as at 18:00, or at 2026-12-29T18:00
  --out <file>              usually .aplat/picture.png in the folder
  --browser <path>          a Chrome, Edge or Chromium, when it is not found. Or set APLAT_BROWSER`

const say = (text: string) => { console.log(text) }

const run = async () => {
  const { values, positionals: [command, given, ...more] } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
      screen: { type: 'string' }, state: { type: 'string' }, at: { type: 'string' }, out: { type: 'string' }, browser: { type: 'string' },
    },
  })
  if (!command || values.help) return say(HELP)
  if (command === 'ask' && more.length < 3) return say(await ask(given, ...more))
  if (command === 'get' && more.length < 2) return say(await get(given, more[0]))
  if (more.length) throw new Error(`There is too much: ${more.join(' ')}`)
  if (command === 'skills') return say(installSkills())
  if (command === 'create') return say(create(given))
  if (command === 'dev') {
    const { address } = await startDev(given ?? '.', { port: values.port, say })
    say(`${address}\nCtrl C ends it.`)
    // An agent reads the address, and has a browser of its own.
    if (process.stdout.isTTY && !values['no-open']) openInBrowser(address)
    return
  }
  if (command === 'picture') {
    const { file, problems } = await takePicture(given ?? '.', values)
    say([file, ...(problems.length ? problems : ['Nothing wrong'])].join('\n'))
    process.exitCode = problems.length ? 1 : 0
    return
  }
  throw new Error(`There is no "aplat ${command}". See: aplat --help`)
}

await run().catch(({ message }: Error) => {
  console.error(message)
  process.exitCode = 1
})
