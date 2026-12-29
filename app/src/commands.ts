/** What the app shows to type in a terminal. The forms are those of `server/src/commands.ts`, and a test holds them to it. */
export const NEW = 'my-dashboard'
export const SKILLS = 'aplat skills'
export const DEV = 'aplat dev'
/** `host` is where this browser found Aplat, so nobody has to type that. */
export const login = (host: string) => `aplat login ${host}`
export const create = (from?: string) => `aplat dashboard create ${NEW}${from ? ` --from ${from}` : ''}`
export const get = (dashboard: string) => `aplat dashboard get ${dashboard}`
export const PUBLISH = 'aplat dashboard publish'
export const show = (screen: string, dashboard: string) => `aplat screen show ${screen} ${dashboard}`
