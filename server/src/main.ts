import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'
import { putBack } from './copy.ts'
import { bringUp, showNewer } from './form.ts'
import { firstSettings } from './manager.ts'
import { isContainer } from './reach.ts'
import { serve } from './server.ts'
import { readSettings } from './settings.ts'
import { connectOwnHome, isApp, restartApp } from './supervisor.ts'

/** `pnpm start <file>` reads the settings from somewhere else. */
const file = process.argv[2] ?? fileURLToPath(new URL('../screens.json', import.meta.url))

/** Null when the settings are from a newer Aplat. */
const load = () => {
  putBack(file)
  if (!existsSync(file)) writeFileSync(file, firstSettings(file), { mode: 0o600 })
  try {
    if (bringUp(file) === 'newer') return null
    connectOwnHome(file)
    return readSettings(readFileSync(file, 'utf8'), dirname(file))
  } catch (error) {
    throw new Error(`Please correct ${file}. ${(error as Error).message}`)
  }
}

app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})

/** Where something starts it again. */
const restart = isApp ? () => { restartApp().catch(fail) } : isContainer ? () => app.exit(0) : null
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
  if (settings) app.whenReady().then(() => serve(settings, file, restart)).catch(fail)
  else showNewer(file).on('error', fail).once('listening', () => console.error('These settings are from a newer Aplat. Nothing was changed. Update Aplat.'))
} catch (error) {
  fail(error as Error)
}
