/** The screen itself: its messages, and how it and its apps are. */
import { messageOf } from './things.js'
import { html, icon, on, opens, option, plural } from './parts.js'

const letter = ({ id, title, when, canOpen }) => {
  const text = html`${icon('bell')}<span>${title}<small>${when}</small></span>`
  return html`<div class="message">${canOpen ? html`<button data-letter="${id}">${text}${icon('chevron-right')}</button>` : html`<div>${text}</div>`}<button data-seen="${id}">Seen</button></div>`
}
/** The newest of several opens all of them. */
export const newestLetter = (mail) => {
  const newest = messageOf(mail, new Date())
  return newest && (mail.length === 1 ? letter(newest) : html`<div class="message"><button ${opens('Messages')}>${icon('bell')}<span>${newest.title}<small>${newest.when}</small></span>${icon('chevron-right')}</button></div>`)
}
const MORNING = 7
/** The next time that it is seven in the morning. */
export const nextMorning = (now) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() < MORNING ? 0 : 1), MORNING).getTime()
export const QUIET = 'Quiet until 07:00'

export const screen = (app) => ({
  state: { quietUntil: app.kept?.('quiet', Number.isFinite) ?? null },
  says: () => ({ isQuiet: app.my.quietUntil > Date.now() }),
  does: {
    quiet: (word) => {
      const quietUntil = word === 'on' ? nextMorning(new Date()) : null
      app.keep('quiet', quietUntil)
      app.set({ quietUntil })
    },
  },
  pages: {
    Quiet: {
      title: () => 'Messages',
      draw: () => {
        const { isQuiet } = app.says('screen')
        return html`<div class="rows alone"><h1>${isQuiet ? QUIET : 'Shown'}</h1>${option('Show messages', 'On every page', !isQuiet, on('quiet', 'off'))}${option(QUIET, 'Only what is urgent still covers the screen', isQuiet, on('quiet', 'on'))}
          ${app.mail.length > 0 && html`<button class="name" ${opens('Messages')}><span><b>${plural(app.mail.length, 'message')}</b></span>${icon('chevron-right')}</button>`}</div>`
      },
    },
    Messages: {
      isThere: () => app.mail.length > 0,
      draw: () => html`<div class="rows" data-turns="Messages">${app.listed('Messages', app.mail, 7, (shown) => html`<ul class="letters">${shown.map((one) => html`<li>${letter(messageOf([one], new Date()))}</li>`)}</ul>`)}</div>`,
    },
    Status: {
      title: () => 'Screen and apps', isThere: () => app.condition.rows.length > 0,
      draw: () => html`<div class="rows" data-turns="Status">${app.listed('Status', app.condition.rows, 8, (shown) => html`<ul>${shown.map(([sign, label, text]) => html`<li><p class="name">${icon(sign)}<b>${label}</b></p><p>${text}</p></li>`)}</ul>`)}</div>`,
    },
  },
})
