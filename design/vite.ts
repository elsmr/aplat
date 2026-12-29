import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** Puts mode.js in the <head> of a page. As a file of its own it could come after the first paint. */
export const mode = (): Plugin => ({
  name: 'aplat-mode',
  transformIndexHtml: () => [{ tag: 'script', children: readFileSync(new URL('./mode.js', import.meta.url), 'utf8'), injectTo: 'head-prepend' }],
})
