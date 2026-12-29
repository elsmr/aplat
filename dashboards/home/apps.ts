/** All apps in a grid, and one search for apps, rooms and recipes. */
import { field, html, icon, opens, paintAll } from './parts.ts'
import type { App, Hit, View } from './views.ts'

/** The most used first, then what other views bring. */
const ORDER = ['Weather', 'Calendar', 'Clock', 'Food', 'Groceries', 'Controls', 'Climate', 'Energy', 'Music']
const NAMES: Readonly<Record<string, string>> = { Quick: 'Settings' }
const placeOf = (page: string) => { const at = ORDER.indexOf(page); return at < 0 ? ORDER.length : at }
const nameOf = (page: string) => NAMES[page] ?? page
const ACROSS = 5

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

type State = { text: string }
export const apps = (app: App<State>): View<State> => {
  const all = () => app.apps().toSorted(([a], [b]) => placeOf(a) - placeOf(b))
  const found = (typed: string): readonly Hit[] => {
    const text = plain(typed)
    return text === '' ? [] : [...all().filter(([page]) => plain(nameOf(page)).includes(text)).map(([page, sign]) => ({ sign, title: nameOf(page), about: 'App', act: opens(page) })), ...app.finds(text)]
  }
  const hitsNow = () => found(app.my.text)
  const hit = ({ sign, picture, title, about, act }: Hit) => html`<button class="hit" ${act}>${picture ? html`<canvas class="photo"></canvas>` : html`<i>${icon(sign ?? 'search', 96)}</i>`}<span><b>${title}</b><small>${about}</small></span></button>`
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
          return html`${field('everything', { hint: 'Search', sign: 'search', value: app.my.text })}
            ${app.my.text !== '' ? html`<div class="hits ${app.isTyping('everything') && 'typing'}" data-scroll="hits ${app.my.text}">${hits.map(hit)}${hits.length === 0 && html`<h2>Nothing found</h2>`}</div>`
              : html`<div class="grid">${all().slice(0, app.isTyping('everything') ? ACROSS : undefined).map(([page, sign]) => html`<button ${opens(page)} data-fails="${nameOf(page)} did not open"><i>${icon(sign, 96)}</i><span>${nameOf(page)}</span></button>`)}</div>`}`
        },
      },
    },
  }
}
