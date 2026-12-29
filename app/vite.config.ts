import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { LICENSES, licenses, mode } from '../design/vite.ts'

const server = process.env.APLAT ?? 'http://127.0.0.1:4180'
/** The server only answers its own pages, so a request from here says that it is one. */
const proxy = { target: server, changeOrigin: true, headers: { origin: server } }

export default defineConfig({
  plugins: [react(), tailwindcss(), mode(), licenses()],
  // One file of 620 kB comes from a server in the same house.
  build: { chunkSizeWarningLimit: 700, license: { fileName: LICENSES } },
  server: { proxy: { '/api': proxy, '/drawings': proxy, '/previews': proxy, '^/screens/[^/]+/[^/]+\\.png$': proxy } },
})
