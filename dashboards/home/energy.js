/** Energy: what flows now, and what was used. */
import { aged, html, on, tabs } from './parts.js'

const PERIODS = { Day: 'hour', Week: 'day', Month: 'day', Year: 'month' }

/** What a view gives and gets is in `views.js`. */
export const energy = (app) => {
  const watts = (value) => (value === null ? 'Not known' : `${value} W`)
  return {
    state: { period: 'Day' },
    apps: () => (app.home.energy ? [['Energy', 'zap']] : []),
    asks: () => ({ history: app.page.name === 'Energy' && ['ha', 'energy_history', { period: PERIODS[app.my.period] }, 600] }),
    says: () => (app.home.energy ? { sign: 'zap', title: `${watts(app.home.energy.use)} in use`, about: '' } : null),
    pages: {
      Energy: {
        isThere: () => app.home.energy !== null,
        draw: () => {
          const { sun, use, oldSince } = app.home.energy
          const { answer, problem } = app.answer('history')
          return html`<section><h1>${watts(use)}</h1><p>${aged(`${watts(sun)} from the sun`, oldSince)}</p>${tabs(Object.keys(PERIODS), app.my.period, (one) => on('period', one))}<p>${problem ?? (answer ? `${answer.rows.length} rows` : '')}</p></section>`
        },
      },
    },
    does: { period: (period) => app.set({ period }) },
  }
}
