import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'
import { serve } from './server.ts'
import { readSettings } from './settings.ts'

/** `pnpm start <file>` reads the settings from somewhere else. */
const file = process.argv[2] ?? fileURLToPath(new URL('../screens.json', import.meta.url))

const load = () => {
  try {
    const settings = readSettings(readFileSync(file, 'utf8'))
    if (!settings.things) return settings
    // A file named in the settings is looked for next to the settings.
    const connections = new Map([...settings.things.connections].map(([name, one]) => [name, { ...one, access: one.access && resolve(dirname(file), one.access) }]))
    return { ...settings, things: { ...settings.things, connections } }
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    throw new Error(isMissing
      ? `There is no ${file} yet. Copy screens.example.json to it and put your screens in it.`
      : `Please correct ${file}. ${(error as Error).message}`)
  }
}

app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})

const fail = (error: Error) => {
  console.error(error.message)
  app.exit(1)
}
// Electron would show a window about it and wait for a click.
process.on('uncaughtException', (error) => {
  console.error(error)
  app.exit(1)
})

try {
  const settings = load()
  app.whenReady().then(() => serve(settings, file)).catch(fail)
} catch (error) {
  fail(error as Error)
}
