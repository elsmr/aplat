import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import * as installer from '../install.ts'
import { Installer } from './Installer.tsx'

/** The page before anything happened, for `vite.config.ts` to put into the file. */
export const html = renderToString(<StrictMode><Installer does={installer} /></StrictMode>)
