import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { kit } from 'etikit/vite'
import { defineConfig } from 'vite'

const server = process.env.APLAT ?? 'http://127.0.0.1:4180'
/** The server only answers its own pages, so a request from here says that it is one. */
const proxy = { target: server, changeOrigin: true, headers: { origin: server } }

export default defineConfig({
  plugins: [react(), tailwindcss(), kit()],
  server: { fs: { allow: ['../..'] }, proxy: { '/api': proxy, '/drawings': proxy, '/previews': proxy, '^/screens/[^/]+/[^/]+\\.png$': proxy } },
})
