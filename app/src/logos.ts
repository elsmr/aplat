const files = import.meta.glob<string>('../node_modules/aplat-design/designs/pictures/logos/*.svg', { eager: true, import: 'default' })
const named = Object.fromEntries(Object.entries(files).map(([path, address]) => [path.match(/([^/]+)\.svg$/)![1], address]))

const SAME: Record<string, string> = { ha: 'home-assistant', 'open-meteo': 'weather', calendar: 'google-calendar', bvg: 'transport', awattar: 'power' }
/** A plug, for an app whose logo we do not have. */
const PLUG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/></svg>')}`
/** The logo of the app with this id. */
export const logoOf = (app: string) => named[SAME[app] ?? app] ?? PLUG
