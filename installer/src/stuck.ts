/** What the page says when it does not go on: what is true, and then the next step. */
import type { Device } from '../../devices/devices.ts'

export type OnCable = Extract<Device, { joins: 'cable' }>

const AGAIN = 'Then start again.'

const wordsFor = ({ name, cable: { wake } }: Pick<OnCable, 'name' | 'cable'>) => ({
  'no-browser': ['This browser cannot talk to a screen', 'Open Aplat in Chrome, Edge or a new Firefox on a computer, and press “Add a screen” there.'],
  'not-chosen': ['No screen was chosen', 'Try again and choose it in the list. Is it not there?'],
  taken: ['Another program is using the screen', `Close other pages and programs that talk to it. ${AGAIN}`],
  driver: ['This browser cannot use the USB chip of the screen in this way', 'Try the other way of connecting.'],
  silent: ['The screen is there, but it does not answer', `${wake} ${AGAIN}`],
  'cut-off': ['The connection to the screen broke off', `${wake} ${AGAIN} Leave the cable in. Nothing is lost.`],
  'other-device': [`This is not a ${name}`, 'Nothing was changed on it.'],
  locked: ['This screen is locked by the software that is on it', 'It takes no other software. Nothing was changed.'],
  another: ['This is not the screen from before', 'Connect only one, and start again.'],
  unsure: ['This does not say which screen it is', `Is it a ${name}?`],
  'not-running': ['Aplat is on the screen, but it does not start', `${wake} If the picture does not change within a minute, install it again.`],
  'wifi-name': ['The name of a Wi-Fi has 1 to 32 letters', 'Type it as your router shows it.'],
  'wifi-password': ['The password of a Wi-Fi has 8 to 63 letters', 'A Wi-Fi without a password does not work with this screen.'],
  link: ['Aplat did not say what the screen has to know', 'Go back to Aplat and press “Add a screen” again.'],
  'other-model': ['This page does not know your screen', 'Load it again. If that changes nothing, your Aplat is newer than this page.'],
  'not-kept': ['The screen does not take this over the cable', 'Put the newest version of Aplat on it. That always works.'],
  image: ['The software for the screen is damaged', 'Load this page again. Nothing was changed on the screen.'],
}) as const satisfies Record<string, readonly [say: string, next: string]>

export type Why = keyof ReturnType<typeof wordsFor>
/** What is true, and what to do. */
export const wordsOf = (why: Why, device: Pick<OnCable, 'name' | 'cable'>): readonly [say: string, next: string] => wordsFor(device)[why]

export class Stuck extends Error {
  readonly why: Why
  constructor(why: Why, options?: ErrorOptions) {
    super(why, options)
    this.name = 'Stuck'
    this.why = why
  }
}

/**
 * What became of the connection. The glass of the screen says the same, from `protocol/src/notice.rs`, and a test compares
 * them. Only the next step is another one where the person is at the cable already.
 */
export const REACHED = {
  server: ['It works', 'You can take the cable out.'],
  'no-wifi': ['No Wi-Fi', 'Try it once more, or take another one.'],
  'not-found': ["I can't find your Wi-Fi", 'Is the router on? I need 2.4 GHz'],
  security: ["I can't join this Wi-Fi", 'Set the router to WPA2, not only WPA3'],
  password: ['Wrong Wi-Fi password', 'Type it again. Capital letters count.'],
  'no-address': ['No address from the router', 'Switch it off and on again'],
  'no-server': ['No connection to Aplat', 'Is the Aplat server running?'],
  refused: ["Aplat doesn't know me", 'Open Aplat to add me again'],
  empty: ['The battery is empty', 'Leave the screen on a charger for a while. Then switch it off and on again.'],
} as const satisfies Record<string, readonly [say: string, next: string]>
export type Reached = keyof typeof REACHED
