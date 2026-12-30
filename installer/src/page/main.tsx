import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import * as installer from '../install.ts'
import { Installer } from './Installer.tsx'
import type { Does } from './useInstaller.ts'
import './page.css'

/** In `pnpm dev`: `?mock=<scene>` only plays, see `test/mock.ts`, and `?pretend` speaks with the code of the firmware, see `test/pretend.ts`. */
const inDev = async (): Promise<Does> => {
  const asked = new URLSearchParams(location.search)
  const scene = asked.get('mock')
  if (scene) return (await import('../../test/mock.ts')).play(scene)
  if (!asked.has('pretend')) return installer
  const { pretendPort } = await import('../../test/pretend-in-page.ts')
  return { ...installer, ways: () => ['serial'], knownPort: async () => null, choose: async () => pretendPort() }
}

const does = import.meta.env.DEV ? await inDev() : installer
const root = document.getElementById('root')!
const page = <StrictMode><Installer does={does} /></StrictMode>
// Only the build has the first view in the file.
if (import.meta.env.DEV) createRoot(root).render(page)
else hydrateRoot(root, page, { onRecoverableError: (error) => console.error(error) })
