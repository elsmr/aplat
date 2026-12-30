import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { licenses, mode } from '@elsmr/aplat-design/vite'

const server = process.env.APLAT ?? 'http://127.0.0.1:4180'
/** The server only answers its own pages, so a request from here says that it is one. */
const proxy = { target: server, changeOrigin: true, headers: { origin: server } }
const OTHERS = ['fonts/OFL.txt', 'node_modules/tailwindcss/LICENSE', 'node_modules/tw-animate-css/LICENSE', 'logos/README.md']

export default defineConfig({
  // Inside Home Assistant the pages are under a longer address.
  base: './',
  // What follows a page on the glass is that of `aplat dev`, and there the kit stands at the root.
  resolve: { alias: { '/kit/picture.js': fileURLToPath(new URL('../kit/picture.js', import.meta.url)) } },
  plugins: [react(), tailwindcss(), mode(), licenses('assets/licenses.txt', OTHERS)],
  // One file of 710 kB comes from a server in the same house.
  build: { chunkSizeWarningLimit: 800 },
  server: { proxy: { '/api': proxy, '/drawings': proxy, '/previews': proxy, '^/screens/[^/]+/[^/]+\\.png$': proxy } },
})
