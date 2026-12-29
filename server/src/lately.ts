/** What the log said lately, for a report that someone sends. Only in memory: after a start there is nothing. */
export type Line = { at: number, who: string, text: string }

const MOST_LINES = 200
/** What is shorter is no key, and stands in other words too. */
const LEAST = 8

let lines: readonly Line[] = []
export const remember = (line: Line) => { lines = [...lines.slice(1 - MOST_LINES), line] }
export const lately = () => lines

/** An address without the place in it is no secret, but that of a calendar is as good as a key. */
const partsOf = (text: string) => {
  if (!URL.canParse(text) || !/^(https?|webcal):/.test(text)) return [text]
  const { href, pathname, search } = new URL(text)
  return pathname.length + search.length < LEAST ? [] : [text, href, pathname + search]
}
/** Every text in what an app is reached with, however deep, that nobody else may read. The names in it, and how a key is sent, are none. */
export const keysIn = (access: unknown): string[] => {
  if (typeof access === 'string') return partsOf(access).filter((one) => one.length >= LEAST)
  return typeof access === 'object' && access !== null ? Object.entries(access).flatMap(([name, one]) => (name === 'send' ? [] : keysIn(one))) : []
}
/** An app can say our key back in its answer, and that ends in a line of the log. The longest goes first, because one can stand in another. */
export const withoutKeys = (text: string, keys: readonly string[]) =>
  keys.flatMap((key) => [key, encodeURIComponent(key)]).toSorted((a, b) => b.length - a.length).reduce((said, key) => said.replaceAll(key, '…'), text)
