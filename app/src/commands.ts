/** What the app shows to type in a terminal. The forms are those of `server/src/commands.ts` and of the scripts in a project, and a test holds them to that. */
export const NEW = 'my-dashboard'
/** `host` is where this browser found Aplat, so nobody has to type that. `npx` also works where there is no project yet. */
export const login = (host: string) => `npx aplat login ${host}`
export const get = (dashboard: string) => `npx aplat dashboard get ${dashboard}`
export const create = (from?: string) => `pnpm create aplat ${NEW}${from ? ` --from ${from}` : ''}`
export const install = (folder: string) => `cd ${folder} && pnpm install`
export const SKILLS = 'npx aplat skills'
export const DEV = 'pnpm dev'
export const PUSH = 'pnpm push'
export const show = (screen: string, dashboard: string) => `pnpm aplat screen show ${screen} ${dashboard}`
