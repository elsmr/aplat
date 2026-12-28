/** Weather: now, the days that come, and hour by hour. */
import { html, icon, old } from './parts.js'

/** What a view gives and gets is in `views.js`. */
export const weather = (app) => ({
  apps: () => (app.home.outside ? [['Weather', 'cloud-sun']] : []),
  says: () => (app.home.outside ? { sign: app.home.outside.sign ?? 'cloud', title: app.home.outside.outlook, about: '' } : null),
  pages: {
    Weather: {
      isThere: () => app.home.outside !== null,
      draw: () => { const { sign, degrees, outlook, oldSince } = app.home.outside; return html`<section>${sign && icon(sign, 200)}<h1>${degrees !== null && `${degrees}°`}</h1><h2>${outlook}</h2>${old(oldSince)}</section>` },
    },
  },
})
