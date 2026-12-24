import { readFileSync } from 'node:fs'
import { app } from 'electron'
import { serve } from './server.ts'
import { readSettings } from './settings.ts'

const file = new URL('../screens.json', import.meta.url)

const load = () => {
  try {
    return readSettings(readFileSync(file, 'utf8'))
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    throw new Error(isMissing
      ? 'There is no screens.json yet. Copy screens.example.json to screens.json and put your screens in it.'
      : `Please correct screens.json. ${(error as Error).message}`)
  }
}

app.disableHardwareAcceleration()
app.dock?.hide()
app.on('window-all-closed', () => {})

const fail = (error: Error) => {
  console.error(error.message)
  app.exit(1)
}

try {
  const settings = load()
  app.whenReady().then(() => serve(settings)).catch(fail)
} catch (error) {
  fail(error as Error)
}
