/** `node one-file.ts` puts `usb.html` and what it needs into one file, for a computer that has nothing of ours. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const here = (path: string) => new URL(path, import.meta.url)
const library = readFileSync(here('node_modules/esptool-js/bundle.js')).toString('base64')
const imports = JSON.stringify({ imports: { 'esptool-js': `data:text/javascript;base64,${library}` } })
mkdirSync(here('out'), { recursive: true })
writeFileSync(here('out/usb.html'), readFileSync(here('usb.html'), 'utf8').replace('<script type="module">', () => `<script type="importmap">${imports}</script>\n<script type="module">`))
