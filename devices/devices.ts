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

export type Size = { width: number, height: number }
export type Device = {
  /** In pixels, the width a multiple of 8. The height too when it `listens` sometimes, because it can be turned. */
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
  touch: 'many' | 'one' | 'none'
  /** Those that a page hears of. */
  buttons: readonly ('left' | 'right' | 'green')[]
  /** 'always': shows changes at once. Else it wakes and fetches a picture. */
  listens: 'always' | 'sometimes'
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

export const devices = {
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
   * - `frame`: sheet for the size, https://wiki.seeedstudio.com/getting_started_with_reterminal_e1003/. Where the glass is in it is
   *   read from the front view there, a few mm unsure. The colour is a guess.
   */
  'reterminal-e1003': {
    width: 1872, height: 1404, dpi: 227, shades: 2, columns: { step: 32, from: 'right' }, rows: { step: 16 },
    touch: 'many', buttons: ['left', 'right', 'green'], listens: 'always',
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
  },
  /**
   * The first TRMNL, 7.5 inch. Its only button wakes it, no page hears of that.
   * - Pixels, dpi, `paper`: sheet, GDEY075T7, gives back 35 %, https://www.laskakit.cz/user/related_files/gdey075t7.pdf. That
   *   the TRMNL has this panel is a guess. The tint is that of the E1003.
   * - `ink` (contrast 10), `frame` (size): sheet, https://trmnl.com/products/og/spec-sheet. Where the glass is in it is a guess.
   * - `changes`: sheet for the times of all three and how often they flicker, https://www.good-display.com/product/396.html. The
   *   order of the colours is a guess.
   * - `traces`: guess. The maker wants a full refresh after five quick ones, and traces of a simple waveform were up to
   *   5.8 steps darker, https://pmc.ncbi.nlm.nih.gov/articles/PMC7281290/.
   */
  trmnl: {
    width: 800, height: 480, dpi: 124, shades: 2, columns: { step: 8, from: 'left' }, rows: { step: 8 },
    touch: 'none', buttons: [], listens: 'sometimes',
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
    width: 1072, height: 1448, dpi: 300, shades: 16, columns: { step: 8, from: 'left' }, rows: { step: 8 },
    touch: 'none', buttons: [], listens: 'sometimes',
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
} satisfies Record<string, Device>
