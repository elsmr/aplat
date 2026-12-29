import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** Puts mode.js in the <head> of a page. As a file of its own it could come after the first paint. */
export const mode = (): Plugin => ({
  name: 'aplat-mode',
  transformIndexHtml: () => [{ tag: 'script', children: readFileSync(new URL('./mode.js', import.meta.url), 'utf8'), injectTo: 'head-prepend' }],
})

/** Where the built app has the licences of what others made. */
export const LICENSES = 'assets/licenses.txt'
const NO_CODE = ['./fonts/OFL.txt', './node_modules/tailwindcss/LICENSE', './node_modules/tw-animate-css/LICENSE', './logos/README.md']
/** Vite only finds the licences of code. This adds those of the styles, the typeface and the logos. */
export const licenses = (): Plugin => ({
  name: 'aplat-licenses',
  enforce: 'post',
  generateBundle: { order: 'post', handler(_, { [LICENSES]: file }) {
    if (file?.type !== 'asset') throw new Error('Vite made no file with licences.')
    file.source = [file.source, ...NO_CODE.map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'))].join('\n---\n\n')
  } },
})
