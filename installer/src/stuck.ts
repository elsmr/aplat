/** What the page says when it does not go on: what is true, and then the next step. */

const AGAIN = 'Then start again.'
const WAKE = 'Slide the switch on its back to OFF and to ON again, and press the green button on top.'

const WORDS = {
  'no-browser': ['This browser cannot talk to a screen.', 'Open Aplat in Chrome, Edge or a new Firefox on a computer, and press "Add a screen" there.'],
  'not-chosen': ['You did not choose a screen.', 'Press the button again and choose it in the list. If it is not there, see below.'],
  taken: ['Another program is using the screen.', `Close other pages and programs that talk to it. ${AGAIN}`],
  driver: ['This browser cannot use the USB chip of the screen in this way.', 'Try the other way of connecting.'],
  silent: ['The screen is there, but it does not answer.', `${WAKE} ${AGAIN}`],
  'cut-off': ['The connection to the screen broke off.', `Leave the cable in and do not touch the switch. ${WAKE} ${AGAIN} Nothing is lost: until then it shows what it showed before.`],
  'other-device': ['This is not a reTerminal E1003.', 'Aplat only goes on that one. Nothing was changed on this device.'],
  locked: ['This screen is locked by the software that is on it.', 'It takes no other software. Nothing was changed.'],
  another: ['This is not the screen from before.', 'Connect only one, and start again.'],
  unsure: ['This does not say which screen it is.', 'Is the glass 10.3 inches, about as large as a sheet of paper? Then say yes. Aplat does not work on the smaller and larger ones.'],
  'not-running': ['Aplat is on the screen, but it does not start.', `${WAKE} If the picture does not change within a minute, install it again.`],
  'wifi-name': ['The name of a Wi-Fi has 1 to 32 letters.', 'Type it as your router shows it.'],
  'wifi-password': ['The password of a Wi-Fi has 8 to 63 letters.', 'A Wi-Fi without a password does not work with this screen.'],
  link: ['Aplat did not say what the screen has to know.', 'Go back to Aplat and press "Add a screen" again.'],
  'not-kept': ['The screen does not take this over the cable.', 'Put the newest version of Aplat on it. That always works.'],
  image: ['The software for the screen is damaged.', 'Load this page again. Nothing was changed on the screen.'],
} as const satisfies Record<string, readonly [say: string, next: string]>

export type Why = keyof typeof WORDS

export class Stuck extends Error {
  readonly why: Why
  /** What is true. */
  readonly say: string
  /** What to do. */
  readonly next: string
  constructor(why: Why, options?: ErrorOptions) {
    super(WORDS[why][0], options)
    this.name = 'Stuck'
    this.why = why
    this.say = WORDS[why][0]
    this.next = WORDS[why][1]
  }
}

/** For when the list of the browser is empty. Nobody can see from here which one it is, so in the order that is quickest to try. */
export const NOT_IN_THE_LIST = [
  { when: 'Always first', next: 'Slide the switch on its back to ON and press the green button on top. It falls asleep after 30 seconds, and then no computer sees it.' },
  { when: 'The red light is on, but it is still not in the list', next: 'This cable only charges. Take the one from the box.' },
  { when: 'You have a Mac', next: 'It needs a driver for the USB chip in the screen, and your yes in the settings.', link: 'https://wiki.seeedstudio.com/getting_started_with_reterminal_e1003/' },
  { when: 'You have Windows', next: 'Wait a minute with the cable in: Windows gets the driver by itself.' },
] as const

/** The way back. */
export const WAY_BACK = { say: 'You can always put the software of Seeed back, by cable, on their page.', link: 'https://sensecraft.seeed.cc/hmi/tools/firmware' } as const

/**
 * What became of the connection. The glass of the screen says the same, from `protocol/src/notice.rs`, and a test compares
 * them. Only the next step is another one where the person is at the cable already.
 */
export const REACHED = {
  server: ['It works.', 'You can take the cable out.'],
  'no-wifi': ['No Wi-Fi', 'Try it once more, or take another one.'],
  'not-found': ["I can't find your Wi-Fi", 'Is the router on? I need 2.4 GHz'],
  security: ["I can't join this Wi-Fi", 'Set the router to WPA2, not only WPA3'],
  password: ['Wrong Wi-Fi password', 'Type it again. Capital letters count.'],
  'no-address': ['No address from the router', 'Switch it off and on again'],
  'no-server': ['No connection to Aplat', 'Is the Aplat server running?'],
  refused: ["Aplat doesn't know me", 'Open Aplat to add me again'],
  empty: ['The battery is empty', 'Leave the screen on a charger for a while. Then slide the switch on its back to OFF and to ON again.'],
} as const satisfies Record<string, readonly [say: string, next: string]>
export type Reached = keyof typeof REACHED
