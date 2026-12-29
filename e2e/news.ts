export type News = ReturnType<typeof openNews>

/** Waits for things to happen instead of for time to pass: `until` looks again each time that something was told. */
export const openNews = () => {
  let next = Promise.withResolvers<false>()
  const tell = () => {
    const now = next
    next = Promise.withResolvers()
    now.resolve(false)
  }
  /** Gives what `look` found. `most` is only for when it never comes, and then `explain` says more. */
  const until = async <T>(what: string, look: () => T | Promise<T>, most = 20_000, explain = () => ''): Promise<NonNullable<Exclude<T, false>>> => {
    const over = Promise.withResolvers<true>()
    const timer = setTimeout(over.resolve, most, true)
    try {
      for (;;) {
        // Taken before the look, so that nothing falls between the two.
        const happens = next.promise
        const found = await Promise.race([look(), over.promise.then(() => null)])
        if (found) return found as NonNullable<Exclude<T, false>>
        if (await Promise.race([over.promise, happens])) throw new Error(`Waited too long until ${what}.${explain()}`)
      }
    } finally {
      clearTimeout(timer)
    }
  }
  return { tell, until }
}
