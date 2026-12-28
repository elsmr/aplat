/** All apps in a grid, and one search for apps, rooms and recipes. */
import { field, html, icon, opens, paintAll } from './parts.js'

/** The most used first, then what other views bring. */
const ORDER = ['Weather', 'Calendar', 'Clock', 'Food', 'Groceries', 'Controls', 'Climate', 'Energy', 'Music']
const NAMES = { Quick: 'Settings' }
const placeOf = (page) => { const at = ORDER.indexOf(page); return at < 0 ? ORDER.length : at }
const nameOf = (page) => NAMES[page] ?? page
/** The keyboard leaves room for two rows. */
const [PLACES, PLACES_TYPING] = [10, 4]

const ACROSS = 5

const plain = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

export const apps = (app) => {
  const all = () => app.apps().toSorted(([a], [b]) => placeOf(a) - placeOf(b))
  const found = (typed) => {
    const text = plain(typed)
    return text === '' ? [] : [...all().filter(([page]) => plain(nameOf(page)).includes(text)).map(([page, sign]) => ({ sign, title: nameOf(page), about: 'App', act: opens(page) })), ...app.finds(text)]
  }
  const hitsNow = () => found(app.my.text).slice(0, app.isTyping('everything') ? PLACES_TYPING : PLACES)
  const hit = ({ sign, picture, title, about, act }) => html`<button class="hit" ${act}>${picture ? html`<canvas class="photo"></canvas>` : html`<i>${icon(sign ?? 'search', 96)}</i>`}<span><b>${title}</b><small>${about}</small></span></button>`
  return {
    state: { text: '' },
    typed: { everything: (text) => app.set({ text }) },
    pages: {
      Apps: {
        get hasDock() { return app.my.text === '' && !app.isTyping('everything') },
        opened: () => app.set({ text: '' }),
        drawn: (page) => paintAll(page, '.hit canvas', hitsNow().map(({ picture }) => picture).filter(Boolean), app.aplat?.screen?.shades),
        draw: () => {
          const hits = hitsNow()
          return html`${field('everything', { hint: 'Search recipes, rooms and apps', sign: 'search', value: app.my.text })}
            ${app.my.text !== '' ? html`<div class="hits">${hits.map(hit)}${hits.length === 0 && html`<h2>Nothing found</h2>`}</div>`
              : html`<div class="grid">${all().slice(0, app.isTyping('everything') ? ACROSS : undefined).map(([page, sign]) => html`<button ${opens(page)} data-fails="${nameOf(page)} did not open"><i>${icon(sign, 96)}</i>${nameOf(page)}</button>`)}</div>`}`
        },
      },
    },
  }
}
