/**
 * Which lamps and groups of lamps stand next to each other, so that nobody sees a group and what is in it at once. Pure.
 * A lamp here is `{ name, room, members, others }`: `members` is null for one lamp, and `others` is how many lamps of a group are not on this page.
 */
const once = (all) => [...new Set(all)]

/** `{ name, parts, lamps, others }` of a lamp or group. Its `parts` are what is right in it and its `lamps` all single ones, however deep. A group of one is that one. */
const lookInto = (byName) => {
  const look = (name, above = []) => {
    const { members, others = 0 } = byName.get(name)
    const known = (members ?? []).filter((one) => byName.has(one) && one !== name && !above.includes(one)).map((one) => look(one, [...above, name]))
    const inside = known.filter((one, i) => known.findIndex((other) => other.name === one.name) === i)
    if (!inside.length) return { name, parts: [], lamps: [name], others }
    if (inside.length === 1 && !others) return inside[0]
    return { name, parts: inside.map((one) => one.name), lamps: once(inside.flatMap(({ lamps }) => lamps)), others: others + inside.reduce((sum, one) => sum + one.others, 0) }
  }
  return look
}

/** The room with most of its lamps. When that is no single one, the room in its own name. */
const placeOf = (lamps, own, byName) => {
  const counts = Object.entries(Object.groupBy(lamps, (name) => byName.get(name).room)).map(([room, all]) => [room, all.length])
  const most = Math.max(...counts.map(([, count]) => count))
  const rooms = counts.filter(([, count]) => count === most).map(([room]) => room)
  return rooms.length === 1 || !rooms.includes(own) ? rooms[0] : own
}

export const arrange = (all) => {
  const byName = new Map(all.map((one) => [one.name, one]))
  const look = lookInto(byName)
  const seen = new Map(all.map(({ name }) => [name, look(name)]).filter(([name, one]) => one.name === name))
  const inside = (name) => once((seen.get(name)?.parts ?? []).flatMap((part) => [part, ...inside(part)]))
  /** Without what is in another one of them. */
  const outer = (names) => {
    const covered = new Set(names.flatMap(inside))
    return names.filter((name) => !covered.has(name)).toSorted((a, b) => isGroup(b) - isGroup(a))
  }
  const isGroup = (name) => (seen.get(name)?.parts.length ?? 0) > 0
  const names = [...seen.keys()]
  const roomOf = (name) => (isGroup(name) ? placeOf(seen.get(name).lamps, byName.get(name).room, byName) : byName.get(name).room)
  return {
    isGroup,
    /** Every single lamp once. */
    lamps: names.filter((name) => !isGroup(name)),
    /** Groups with lamps that this page does not have. */
    withOthers: names.filter((name) => isGroup(name) && seen.get(name).others > 0),
    lampsIn: (name) => seen.get(name).lamps,
    othersIn: (name) => seen.get(name).others,
    /** What to show of a room. Lamps of a group that stands in another room are shown in their own too. */
    inRoom: (room) => outer(names.filter((name) => roomOf(name) === room)),
    inGroup: (name) => outer(seen.get(name).parts),
    /** What to show for a choice of lamps, like those of one floor: only groups that are in it as a whole. */
    among: (lamps) => outer(names.filter((name) => (isGroup(name) ? !seen.get(name).others && seen.get(name).lamps.every((lamp) => lamps.includes(lamp)) : lamps.includes(name)))),
    /** The group that has all lamps of a room and no other, or null. */
    wholeRoom: (room) => {
      const [first, ...rest] = outer(names.filter((name) => roomOf(name) === room))
      return first && !rest.length && isGroup(first) && !seen.get(first).others && seen.get(first).lamps.every((lamp) => byName.get(lamp).room === room) ? first : null
    },
  }
}
