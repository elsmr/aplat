import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'
import { firstSettings } from './manager.ts'
import { serve } from './server.ts'
import { readSettings } from './settings.ts'

/** `pnpm start <file>` reads the settings from somewhere else. */
const file = process.argv[2] ?? fileURLToPath(new URL('../screens.json', import.meta.url))

const load = () => {
  if (!existsSync(file)) writeFileSync(file, firstSettings(file), { mode: 0o600 })
  try {
    return readSettings(readFileSync(file, 'utf8'), dirname(file))
  } catch (error) {
    throw new Error(`Please correct ${file}. ${(error as Error).message}`)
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
