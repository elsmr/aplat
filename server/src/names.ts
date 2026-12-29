/** Who made something is said by name, and what Aplat brings itself is by this one. */
export const APLAT = 'Aplat'
/** Also when it only looks like it: with other letters, spaces or signs. */
export const isNameOfAplat = (name: string) => name.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase() === APLAT.toLowerCase()
