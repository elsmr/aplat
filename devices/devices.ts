/**
 * What e-ink devices are like: only data, nothing here does anything.
 *
 * Every number says where it is from:
 * - **ours**: measured on our own device, or judged by eye on it
 * - **sheet**: from the maker, with the link
 * - **others**: measured by someone else, with the link
 * - **guess**: nobody measured it
 */

/** Red, green and blue: how much of the light comes back, 0 to 1. Not the numbers of a monitor, those are brighter in the middle. */
export type Colour = readonly [red: number, green: number, blue: number]
/** 'new' is the picture that is coming, 'opposite' is black where that is light and white where it is dark, 'rest' is no push at all. */
export type Goal = 'black' | 'white' | 'opposite' | 'new' | 'rest'
/** Pushes in one direction, for so many milliseconds. The ink arrives at the end of it. */
export type Phase = readonly [goal: Goal, ms: number]
/** 'plain' is quick and may leave traces, 'refresh' also moves what stays the same, 'flash' is the strongest cleaning there is. */
export type Kind = 'plain' | 'refresh' | 'flash'
/**
 * How the white of a pixel looks after a change, next to paper that was left alone: in steps of L* lighter, or darker below 0.
 * One step is just visible side by side. `share` is how much of the way there one change goes, 0 to 1, so with less than 1 it builds up.
 */
export type Trace = readonly [steps: number, share: number]
export type Change = {
  /** For pixels that get another shade. */
  changed: readonly Phase[]
  /** For the others. */
  same: readonly Phase[]
  /** Changes that follow different tables cannot run at the same time. */
  table: number
  traces: { changed: Trace, same: Trace }
}

/** What a person set for the parts of a screen, by the names in its settings. */
export type Chosen = { touch: boolean, click: number, tooWarm: number | null, /** The time of the day, or never. */ deepClean: string | false }
/** What a person can set. `name` is that in the settings of the screen, `usual` counts until someone sets it, and null is "nobody knows yet". */
export type Setting = { name: keyof Chosen, label: string, hint?: string, /** Says nothing while this one is off. */ needs?: 'touch' } & (
  | { type: 'switch', usual: boolean }
  /** A time of the day, or false for never. */
  | { type: 'time', usual: string }
  | { type: 'choice', options: readonly (string | number)[], usual: string | number }
  | { type: 'number', unit: string, min: number, max: number, step: number, usual: number | null }
)
/**
 * What a button of a screen can do:
 * - `previous`, `next`: turns the pages of the dashboard, and after those the dashboards
 * - `clean`: the display flashes once, against traces
 * - `dashboard`: shows this one of the dashboards on the screen
 * - `scene`: starts it. `from` is its connection, as at a thing, and `name` is what it was called when someone chose it
 */
export type Does = { does: 'previous' | 'next' | 'clean' | 'nothing' } | { does: 'dashboard', id: string } | { does: 'scene', from: string, id: string, name: string }
/** By the id of the button. */
export type Buttons = Readonly<Record<string, Does>>
/**
 * One thing that a device has and that a page, a person or the server can use. The `kind` says what it does, and the same kind does the same on each device:
 * - `button`, `touch`: tell what a hand does. `touch` with 'one' finger hears only a tap or a drag
 * - `temperature`, `humidity`, `battery`: tell a number, in °C and percent
 * - `buzzer`: clicks, ticks and rings
 * - `microphone`: hears speech, only after someone asks for it at the screen
 * - `display`: shows the page. Each device has one
 */
export type Part = { name: string, settings?: readonly Setting[] } & (
  | { kind: 'button', /** A short word, as in the message of the device. */ id: string, /** Counts until someone chooses. The one that usually cleans also closes a message, whatever it does else. */ usual: Does }
  | { kind: 'touch', fingers: 'many' | 'one' }
  | { kind: 'buzzer' | 'microphone' | 'temperature' | 'humidity' | 'battery' | 'display' }
)

export type Size = { width: number, height: number }
/**
 * All that `installer/` knows about a device: how to find it over USB, how to be sure that it is the right one, and what to tell the person
 * who holds it. Its firmware has the partitions of `firmware/partitions.csv`.
 */
export type ByCable = {
  usb: { vendor: number, product: number }
  chip: 'ESP32-S3'
  flash: '16MB' | '32MB'
  /** The name of our program for it, in the image. */
  firmware: string
  /** Only the software of the maker for this very device has this in it. */
  knownBy: RegExp
  /** Where the settings of the maker's software end at the latest. */
  settingsEnd: number
  maker: { name: string, /** Puts the maker's software back. */ wayBack: string }
  /** How to get it into the list of the browser. */
  plugIn: string
  /** How to start it when it hangs. */
  wake: string
  /** When it is not in the list, what is quickest to try first. */
  notInList: readonly { when: string, next: string, link?: string }[]
}
export type Device = {
  name: string
  /** Someone saw it working with Aplat. */
  isTried: boolean
  parts: readonly Part[]
  housing: 'light' | 'dark'
  /** The edge below the glass is wider. */
  hasChin?: boolean
  /** In pixels. */
  width: number
  height: number
  dpi: number
  shades: 2 | 4 | 16
  /**
   * Only for live screens. Areas start and end at a multiple of `step` pixels, counted from `from`, or at the edge of the screen.
   * A multiple of 8. What is left over at the other side belongs to the last column there.
   */
  columns: { step: number, from: 'left' | 'right' }
  rows: { step: number }
  /** 'always': shows changes at once. Else it wakes and fetches a picture. */
  listens: 'always' | 'sometimes'
} & (
  /** How it comes to Aplat: 'cable' puts our software on it, 'trmnl' has its own that asks us, 'browser' opens an address, and 'address' has software that can load a picture from one. */
  | { joins: 'cable', cable: ByCable }
  | { joins: 'trmnl' | 'browser' | 'address' }
)
/** One that the emulator can show: how its glass changes, and what it looks like around it. */
export type Emulated = Device & {
  glass: {
    paper: Colour
    ink: Colour
    /** How far the ink has come after so many milliseconds of pushes, 0 to 1. In between it is a straight line. */
    toBlack: readonly (readonly [ms: number, share: number])[]
    toWhite: readonly (readonly [ms: number, share: number])[]
    changes: Record<Kind, Change>
    /** How black and white dots become a photo in four greys, and go back, for a screen that can. `places` is how light those are, 0 to 1. */
    greys?: { places: readonly [number, number, number, number], change: Change }
    /** How many areas can change at the same time. */
    atOnce: number
    /** After so many ms without a change the voltage is off, and the next change starts later. */
    sleeps: { after: number, wakes: number } | null
  }
  /** In millimetres. What is left over is on the right and below. */
  frame: Size & { left: number, top: number, radius: number, colour: Colour }
}

/**
 * others: a 10.3 inch panel of BOE at 15 V, read from figure 4 of https://pmc.ncbi.nlm.nih.gov/articles/PMC11433740/ and
 * scaled from 0 to 1. What we judged by eye on the E1003 (docs/07, "How fast the ink responds") is at most 0.08 away from it.
 * The slow end up to 282 ms is a guess: that is how long the chip of the E1003 pushes.
 */
const toBlack = [[0, 0], [15, 0.05], [30, 0.34], [45, 0.63], [60, 0.83], [75, 0.92], [90, 0.98], [282, 1]] as const
const toWhite = [[0, 0], [15, 0.14], [30, 0.37], [45, 0.58], [60, 0.72], [75, 0.83], [90, 0.91], [282, 1]] as const

const settings = {
  touch: { name: 'touch', label: 'Touch', type: 'switch', usual: true },
  click: { name: 'click', label: 'Tap sound', hint: 'Tap the screen to hear it. Quiet from 22:00 to 7:00 and on battery.', type: 'choice', options: [0, 1, 2, 3, 4, 5, 6], usual: 0, needs: 'touch' },
  tooWarm: { name: 'tooWarm', label: 'Reads too warm by', hint: 'Compare it with another thermometer', type: 'number', unit: '°C', min: -10, max: 10, step: 0.5, usual: null },
  deepClean: { name: 'deepClean', label: 'Clean the display', type: 'time', usual: '03:00' },
} as const satisfies Record<string, Setting>

const display = { kind: 'display', name: 'Display' } as const
/** For one that fetches a picture. */
/** Of a screen that we do not know, only with a browser. Its owner says whether it hears a finger. */
export const ownParts: readonly Part[] = [display, { kind: 'touch', name: 'Touch', fingers: 'one', settings: [{ name: 'touch', label: 'Touch', type: 'switch', usual: false }] }]
const fetches = { columns: { step: 8, from: 'left' }, rows: { step: 8 }, listens: 'sometimes', parts: [display], isTried: false } as const

const emulated = {
  /**
   * - Pixels, dpi: sheet, ED103TC2, https://files.pine64.org/doc/quartz64/Eink%20P-511-828-V1_ED103TC2%20Formal%20Spec%20V1.0_20190514.pdf
   * - `shades`: ours. The glass can do 16, our firmware shows black and white.
   * - `columns`: ours. The display chip starts an area only at a multiple of 32 pixels and shifts any other without a word. It
   *   counts from the right, because the panel is mounted mirrored, so the first column is 48 wide.
   * - `paper`, `ink`: sheet, gives back 43 %, contrast 14. The tint is of another film with the same 43 % (a* -1.16, b* 3),
   *   https://www.vniva.com/pdf-c3/E2213FS091.pdf, that of black is a guess. Nobody measured what the touch glass on top does.
   * - `changes`: ours, for a room of 21 to 24 °C (firmware/src/panel.rs, page.rs): a push takes 11.75 ms; 24 pushes and 2 of rest,
   *   a refresh 8 away and 8 back, a flash three changes in a row. Colder is slower, up to three times.
   * - `traces`: ours (docs/07, "White that gets grey"): white that is refreshed is like the paper after 50 times, slightly dark after
   *   200 and dark after 600, and a flash repairs 200 and not all of 600. How many steps "slightly" and "dark" are is a guess. What
   *   was just driven white is lighter than the paper, 15 times no more than once, and how much is a guess: 2 steps looked too strong. Some minutes later nobody
   *   saw that any more, also after 600 changes, but here it stays.
   * - `greys`: ours. How light they are was judged by eye (docs/07), and the time is that of the two passes at 22 °C, 4 and 2
   *   pushes with 2 of rest after each (it8951/src/photo.rs). Here the ink takes the straight way. Nobody saw it on the glass yet.
   * - `atOnce`, `table`, `sleeps`: ours (firmware/src/page.rs).
   * - `parts`: ours (docs/01, part 7 and 8). Its light is not here: nothing may touch that pin.
   * - `frame`: sheet for the size, https://wiki.seeedstudio.com/getting_started_with_reterminal_e1003/. Where the glass is in it is
   *   read from the front view there, a few mm unsure. The colour is a guess.
   * - `cable`: ours.
   */
  'reterminal-e1003': {
    name: 'reTerminal E1003', isTried: true, joins: 'cable', housing: 'light',
    width: 1872, height: 1404, dpi: 227, shades: 2, columns: { step: 32, from: 'right' }, rows: { step: 16 }, listens: 'always',
    parts: [
      { ...display, settings: [settings.deepClean] },
      { kind: 'touch', name: 'Touch', fingers: 'many', settings: [settings.touch] },
      { kind: 'button', id: 'left', name: 'Left button', usual: { does: 'previous' } }, { kind: 'button', id: 'right', name: 'Right button', usual: { does: 'next' } }, { kind: 'button', id: 'green', name: 'Green button', usual: { does: 'clean' } },
      { kind: 'buzzer', name: 'Buzzer', settings: [settings.click] },
      { kind: 'microphone', name: 'Microphone' },
      { kind: 'temperature', name: 'Thermometer', settings: [settings.tooWarm] }, { kind: 'humidity', name: 'Humidity' },
      { kind: 'battery', name: 'Battery' },
    ],
    glass: {
      paper: [0.43, 0.43, 0.4], ink: [0.031, 0.031, 0.031], toBlack, toWhite,
      changes: {
        plain: { changed: [['new', 282], ['rest', 23.5]], same: [], table: 0, traces: { changed: [1, 1], same: [0, 0] } },
        refresh: { changed: [['new', 282], ['rest', 23.5]], same: [['opposite', 94], ['new', 94]], table: 1, traces: { changed: [1, 1], same: [-8, 0.00125] } },
        flash: {
          changed: [['black', 282], ['rest', 23.5], ['white', 282], ['rest', 23.5], ['new', 282], ['rest', 23.5]],
          same: [['black', 282], ['rest', 23.5], ['white', 282], ['rest', 23.5], ['new', 282], ['rest', 23.5]],
          table: 0, traces: { changed: [0, 0.75], same: [0, 0.75] },
        },
      },
      greys: { places: [0, 0.25, 0.75, 1], change: { changed: [['new', 94], ['rest', 23.5]], same: [], table: 0, traces: { changed: [0, 0], same: [0, 0] } } },
      atOnce: 16, sleeps: { after: 20_000, wakes: 150 },
    },
    frame: { width: 224, height: 187, left: 7.2, top: 8, radius: 3, colour: [0.8, 0.8, 0.8] },
    cable: {
      usb: { vendor: 0x1a86, product: 0x7522 }, chip: 'ESP32-S3', flash: '32MB',
      firmware: 'e1003', knownBy: /reterminal[_ -]?e1003/i, settingsEnd: 0x90000,
      maker: { name: 'Seeed', wayBack: 'https://sensecraft.seeed.cc/hmi/tools/firmware' },
      plugIn: 'Plug it into this computer with its USB cable. Slide the switch on its back to ON and press the green button on top.',
      wake: 'Slide the switch on its back to OFF and to ON again, and press the green button on top.',
      notInList: [
        { when: 'It can be off or asleep', next: 'Slide the switch on its back to ON and press the green button on top. It falls asleep after 30 seconds.' },
        { when: 'The red light is on, but it is still not in the list', next: 'This cable only charges. Take the one from the box.' },
        { when: 'You have a Mac', next: 'It needs a driver for the USB chip in the screen, and your yes in the settings.', link: 'https://wiki.seeedstudio.com/getting_started_with_reterminal_e1003/' },
        { when: 'You have Windows', next: 'Wait a minute with the cable in: Windows gets the driver by itself.' },
      ],
    },
  },
  /**
   * The first TRMNL, 7.5 inch. Its only button wakes it, no page hears of that. It tells its battery when it asks for a picture.
   * - Pixels, dpi, `paper`: sheet, GDEY075T7, gives back 35 %, https://www.laskakit.cz/user/related_files/gdey075t7.pdf. That
   *   the TRMNL has this panel is a guess. The tint is that of the E1003.
   * - `ink` (contrast 10), `frame` (size): sheet, https://trmnl.com/products/og/spec-sheet. Where the glass is in it is a guess.
   * - `changes`: sheet for the times of all three and how often they flicker, https://www.good-display.com/product/396.html. The
   *   order of the colours is a guess.
   * - `traces`: guess. The maker wants a full refresh after five quick ones, and traces of a simple waveform were up to
   *   5.8 steps darker, https://pmc.ncbi.nlm.nih.gov/articles/PMC7281290/.
   */
  trmnl: {
    ...fetches, name: 'TRMNL', joins: 'trmnl', housing: 'dark', width: 800, height: 480, dpi: 124, shades: 2,
    parts: [display, { kind: 'battery', name: 'Battery' }],
    glass: {
      paper: [0.35, 0.35, 0.326], ink: [0.035, 0.035, 0.035], toBlack, toWhite,
      changes: {
        plain: { changed: [['new', 300]], same: [], table: 0, traces: { changed: [-5, 0.25], same: [0, 0] } },
        refresh: { changed: [['opposite', 500], ['new', 1000]], same: [['opposite', 500], ['new', 1000]], table: 0, traces: { changed: [0, 0.7], same: [0, 0.7] } },
        flash: {
          changed: [['black', 500], ['white', 500], ['black', 500], ['white', 500], ['new', 1000]],
          same: [['black', 500], ['white', 500], ['black', 500], ['white', 500], ['new', 1000]],
          table: 0, traces: { changed: [0, 1], same: [0, 1] },
        },
      },
      atOnce: 1, sleeps: null,
    },
    frame: { width: 171, height: 116, left: 3.6, top: 4, radius: 4, colour: [0.03, 0.03, 0.03] },
  },
  /**
   * The seventh generation, in its browser. Its touches stay on the device.
   * - Pixels, dpi: sheet, ED060KD1, https://www.panelook.com/ED060KD1_E_Ink_6.0_EPD_parameter_38250.html
   * - `paper`: sheet, Carta gives back 44 %, https://wiki.mobileread.com/wiki/E_Ink_Carta. The tint is that of the E1003.
   * - `ink`: others, contrast 16, https://www.ixbt.com/pda/amazon-kindle-paperwhite-3.shtml. Its lamp is off here.
   * - `changes`: sheet for the times and what they are for: DU, GL16 and GC16 in
   *   https://files.waveshare.com/upload/c/c4/E-paper-mode-declaration.pdf. Which one its browser takes is a guess.
   * - `traces`, `atOnce`: guess.
   * - `frame`: sheet for the size, https://wiki.mobileread.com/wiki/Kindle_paperwhite_3, the rest is a guess.
   */
  'kindle-paperwhite-3': {
    ...fetches, name: 'Kindle Paperwhite 3', joins: 'browser', housing: 'dark', hasChin: true, width: 1072, height: 1448, dpi: 300, shades: 16,
    glass: {
      paper: [0.44, 0.44, 0.41], ink: [0.0275, 0.0275, 0.0275], toBlack, toWhite,
      changes: {
        plain: { changed: [['new', 260]], same: [], table: 0, traces: { changed: [-3, 0.3], same: [0, 0] } },
        refresh: { changed: [['new', 450]], same: [], table: 0, traces: { changed: [-3, 0.15], same: [0, 0] } },
        flash: { changed: [['opposite', 225], ['new', 225]], same: [['opposite', 225], ['new', 225]], table: 0, traces: { changed: [0, 0.95], same: [0, 0.95] } },
      },
      atOnce: 16, sleeps: null,
    },
    frame: { width: 117, height: 169, left: 13.2, top: 17, radius: 8, colour: [0.03, 0.03, 0.03] },
  },
} satisfies Record<string, Emulated>
/** Those with a glass that we know. The pictures of the examples are drawn for these. */
export const known: Readonly<Record<keyof typeof emulated, Emulated>> = emulated

const reader = { ...fetches, joins: 'browser', housing: 'dark', hasChin: true, dpi: 300, shades: 16 } as const
const board = { ...fetches, joins: 'address', housing: 'light' } as const
/** All that Aplat knows, the most common first. The numbers of those below are from their makers, without a link, and nobody checked them on a device. */
export const devices = {
  ...emulated,
  'kobo-clara': { ...reader, name: 'Kobo Clara', width: 1072, height: 1448 },
  'kobo-libra': { ...reader, name: 'Kobo Libra', width: 1264, height: 1680 },
  'boox-note': { ...reader, name: 'Boox Note', width: 1404, height: 1872, dpi: 227, hasChin: false },
  'reterminal-e1001': { ...board, name: 'reTerminal E1001', width: 800, height: 480, dpi: 124, shades: 2 },
  'inkplate-10': { ...board, name: 'Inkplate 10', width: 1200, height: 825, dpi: 150, shades: 4 },
  'inkplate-6': { ...board, name: 'Inkplate 6', width: 800, height: 600, dpi: 167, shades: 4 },
  m5paper: { ...board, name: 'M5Paper', width: 540, height: 960, dpi: 234, shades: 16 },
} satisfies Record<string, Device>
export type Model = keyof typeof devices
