/** What there is to say about an e-ink device. The types come from here, and `devices.ts` has the devices. */
import * as v from 'valibot'

const listOf = <const S extends v.GenericSchema>(one: S) => v.pipe(v.array(one), v.readonly())
const share = v.pipe(v.number(), v.minValue(0), v.maxValue(1))
const ms = v.pipe(v.number(), v.minValue(0))
const pixels = v.pipe(v.number(), v.integer(), v.minValue(1))
const millimetres = v.pipe(v.number(), v.minValue(0))

/** Red, green and blue: how much of the light comes back, 0 to 1. Not the numbers of a monitor, those are brighter in the middle. */
const COLOUR = v.pipe(v.tuple([share, share, share]), v.readonly())
/** 'new' is the picture that is coming, 'opposite' is black where that is light and white where it is dark, 'rest' is no push at all. */
const GOAL = v.picklist(['black', 'white', 'opposite', 'new', 'rest'])
/** Pushes in one direction, for so many milliseconds. The ink arrives at the end of it. */
const PHASE = v.pipe(v.tuple([GOAL, ms]), v.readonly())
/**
 * How the white of a pixel looks after a change, next to paper that was left alone: in steps of L* lighter, or darker below 0.
 * One step is just visible side by side. The second is how much of the way there one change goes, 0 to 1, so with less than 1 it builds up.
 */
const TRACE = v.pipe(v.tuple([v.pipe(v.number(), v.minValue(-15), v.maxValue(15)), share]), v.readonly())
const CHANGE = v.object({
  /** For pixels that get another shade. */
  changed: listOf(PHASE),
  /** For the others. */
  same: listOf(PHASE),
  /** Changes that follow different tables cannot run at the same time. */
  table: v.number(),
  traces: v.object({ changed: TRACE, same: TRACE }),
})
/** How far the ink has come after so many milliseconds of pushes, 0 to 1. In between it is a straight line. */
const CURVE = v.pipe(v.array(v.pipe(v.tuple([ms, share]), v.readonly())), v.minLength(2), v.readonly())
/** How the glass changes. */
export const GLASS = v.object({
  paper: COLOUR,
  ink: COLOUR,
  toBlack: CURVE,
  toWhite: CURVE,
  /** 'plain' is quick and may leave traces, 'refresh' also moves what stays the same, 'flash' is the strongest cleaning there is. */
  changes: v.object({ plain: CHANGE, refresh: CHANGE, flash: CHANGE }),
  /** How black and white dots become a photo in four greys, and go back, for a screen that can. `places` is how light those are, 0 to 1. */
  greys: v.optional(v.object({ places: v.pipe(v.tuple([share, share, share, share]), v.readonly()), change: CHANGE })),
  /** How many areas can change at the same time. */
  atOnce: pixels,
  /** After so many ms without a change the voltage is off, and the next change starts later. */
  sleeps: v.nullable(v.object({ after: ms, wakes: ms })),
})
/** What it looks like around the glass, in millimetres. What is left over is on the right and below. */
export const FRAME = v.object({ width: millimetres, height: millimetres, left: millimetres, top: millimetres, radius: millimetres, colour: COLOUR })

/** What a person set for the parts of a screen, by the names in its settings. `deepClean` is the time of the day, or never. */
const CHOSEN = v.object({ touch: v.boolean(), click: v.number(), tooWarm: v.nullable(v.number()), deepClean: v.union([v.string(), v.literal(false)]) })
const SETTING = {
  name: v.keyof(CHOSEN), label: v.string(), hint: v.optional(v.string()),
  /** Says nothing while this one is off. */
  needs: v.optional(v.literal('touch')),
}
/** What a person can set. `name` is that in the settings of the screen, `usual` counts until someone sets it, and null is "nobody knows yet". */
const SETTINGS = v.variant('type', [
  v.object({ ...SETTING, type: v.literal('switch'), usual: v.boolean() }),
  /** A time of the day, or false for never. */
  v.object({ ...SETTING, type: v.literal('time'), usual: v.string() }),
  v.object({ ...SETTING, type: v.literal('choice'), options: listOf(v.union([v.string(), v.number()])), usual: v.union([v.string(), v.number()]) }),
  v.object({ ...SETTING, type: v.literal('number'), unit: v.string(), min: v.number(), max: v.number(), step: v.number(), usual: v.nullable(v.number()) }),
])
/**
 * What a button of a screen can do:
 * - `previous`, `next`: turns the pages of the dashboard, and after those the dashboards
 * - `clean`: the display flashes once, against traces
 * - `dashboard`: shows this one of the dashboards on the screen
 * - `scene`: starts it. `from` is its connection, as at a thing, and `name` is what it was called when someone chose it
 */
const DOES = v.variant('does', [
  v.object({ does: v.picklist(['previous', 'next', 'clean', 'nothing']) }),
  v.object({ does: v.literal('dashboard'), id: v.string() }),
  v.object({ does: v.literal('scene'), from: v.string(), id: v.string(), name: v.string() }),
])
const ANY_PART = { name: v.string(), settings: v.optional(listOf(SETTINGS)) }
/**
 * One thing that a device has and that a page, a person or the server can use. The `kind` says what it does, and the same kind does the same on each device:
 * - `button`, `touch`: tell what a hand does. `touch` with 'one' finger hears only a tap or a drag
 * - `temperature`, `humidity`, `battery`: tell a number, in °C and percent
 * - `buzzer`: clicks, ticks and rings
 * - `microphone`: hears speech, only after someone asks for it at the screen
 * - `display`: shows the page. Each device has one
 */
const PART = v.variant('kind', [
  v.object({
    ...ANY_PART, kind: v.literal('button'),
    /** A short word, as in the message of the device. */
    id: v.string(),
    /** Counts until someone chooses. The one that usually cleans also closes a message, whatever it does else. */
    usual: DOES,
  }),
  v.object({ ...ANY_PART, kind: v.literal('touch'), fingers: v.picklist(['many', 'one']) }),
  v.object({ ...ANY_PART, kind: v.picklist(['buzzer', 'microphone', 'temperature', 'humidity', 'battery', 'display']) }),
])

/** What a page and the emulator have to know of a device. */
export const SCREEN = v.object({
  parts: listOf(PART),
  /** In pixels. */
  width: pixels,
  height: pixels,
  dpi: pixels,
  shades: v.picklist([2, 4, 16]),
  /**
   * Only for live screens. Areas start and end at a multiple of `step` pixels, counted from `from`, or at the edge of the screen.
   * A multiple of 8. What is left over at the other side belongs to the last column there.
   */
  columns: v.object({ step: v.pipe(pixels, v.multipleOf(8)), from: v.picklist(['left', 'right']) }),
  rows: v.object({ step: pixels }),
})
/**
 * All that `installer/` knows about a device: how to find it over USB, how to be sure that it is the right one, and what to tell the person
 * who holds it. Its firmware has the partitions of `firmware/partitions.csv`.
 */
const BY_CABLE = v.object({
  usb: v.object({ vendor: v.number(), product: v.number() }),
  chip: v.literal('ESP32-S3'),
  flash: v.picklist(['16MB', '32MB']),
  /** The name of our program for it, in the image. */
  firmware: v.string(),
  /** Only the software of the maker for this very device has this in it. */
  knownBy: v.instance(RegExp),
  /** Where the settings of the maker's software end at the latest. */
  settingsEnd: v.number(),
  /** `wayBack` puts the maker's software back. */
  maker: v.object({ name: v.string(), wayBack: v.string() }),
  /** How to get it into the list of the browser. */
  plugIn: v.string(),
  /** How to start it when it hangs. */
  wake: v.string(),
  /** When it is not in the list, what is quickest to try first. */
  notInList: listOf(v.object({ when: v.string(), next: v.string(), link: v.optional(v.string()) })),
})
const ANY = {
  ...SCREEN.entries,
  name: v.string(),
  /** Someone saw it working with Aplat. */
  isTried: v.boolean(),
  housing: v.picklist(['light', 'dark']),
  /** The edge below the glass is wider. */
  hasChin: v.optional(v.boolean()),
  /** 'always': shows changes at once. Else it wakes and fetches a picture. */
  listens: v.picklist(['always', 'sometimes']),
}
/** `joins` is how it comes to Aplat: 'cable' puts our software on it, 'trmnl' has its own that asks us, 'browser' opens an address, and 'address' has software that can load a picture from one. */
export const DEVICE = v.variant('joins', [
  v.object({ ...ANY, joins: v.literal('cable'), cable: BY_CABLE }),
  v.object({ ...ANY, joins: v.picklist(['trmnl', 'browser', 'address']) }),
])
/** One that the emulator can show. */
export const EMULATED = v.intersect([DEVICE, v.object({ glass: GLASS, frame: FRAME })])

export type Change = v.InferOutput<typeof CHANGE>
export type Kind = keyof v.InferOutput<typeof GLASS>['changes']
export type Chosen = v.InferOutput<typeof CHOSEN>
export type Setting = v.InferOutput<typeof SETTINGS>
export type Does = v.InferOutput<typeof DOES>
/** By the id of the button. */
export type Buttons = Readonly<Record<string, Does>>
export type Part = v.InferOutput<typeof PART>
export type Size = Pick<v.InferOutput<typeof SCREEN>, 'width' | 'height'>
export type ByCable = v.InferOutput<typeof BY_CABLE>
export type Device = v.InferOutput<typeof DEVICE>
export type Emulated = v.InferOutput<typeof EMULATED>
