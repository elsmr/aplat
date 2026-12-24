/** What a model of screen is like. It says nothing about what is on the picture. */
export type Panel = {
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
}
export type Size = Pick<Panel, 'width' | 'height'>

export const panels = {
  /**
   * The display chip starts an area only at a multiple of 32 pixels and shifts any other without a word.
   * It counts from the right, because the panel is mounted mirrored, so the first column is 48 wide.
   */
  'reterminal-e1003': {
    width: 1872, height: 1404, dpi: 227, shades: 2, columns: { step: 32, from: 'right' }, rows: { step: 16 },
    touch: 'many', buttons: ['left', 'right', 'green'], listens: 'always',
  },
  /** The first TRMNL, 7.5 inch. Its only button wakes it, no page hears of that. */
  trmnl: {
    width: 800, height: 480, dpi: 124, shades: 2, columns: { step: 8, from: 'left' }, rows: { step: 8 },
    touch: 'none', buttons: [], listens: 'sometimes',
  },
  /** The seventh generation, in its browser. Its touches stay on the device. */
  'kindle-paperwhite-3': {
    width: 1072, height: 1448, dpi: 300, shades: 16, columns: { step: 8, from: 'left' }, rows: { step: 8 },
    touch: 'none', buttons: [], listens: 'sometimes',
  },
} satisfies Record<string, Panel>

export const pixels = ({ dpi }: Panel, millimetres: number) => Math.round(millimetres * dpi / 25.4)
