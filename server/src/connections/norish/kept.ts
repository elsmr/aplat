import { Old } from '../../things/connection.ts'

/** `isRight` is false when something changed it since, and then it is only for when there is no other. */
type Last = { answer: unknown, at: number, isRight: boolean }

/** The answers of one app, so that everybody who wants to know the same asks it once. Holds `most` of them, and those that nobody wanted for longest go first. */
export const openKept = (most: number) => {
  const answers = new Map<string, Last>()
  const asking = new Map<string, Promise<unknown>>()

  const put = (key: string, last: Last) => {
    answers.delete(key)
    answers.set(key, last)
    for (const oldest of answers.keys()) {
      if (answers.size <= most) break
      answers.delete(oldest)
    }
  }
  /** Not older than `age` in ms, else what `ask` gives. Fails with `Old` when there is only an older one. */
  const get = async (key: string, age: number, ask: () => Promise<unknown>): Promise<unknown> => {
    const last = answers.get(key)
    if (last) put(key, last)
    if (last?.isRight && Date.now() - last.at < age) return last.answer
    const asked = asking.get(key) ?? ask()
    asking.set(key, asked)
    try {
      const answer = await asked
      if (asking.get(key) === asked) {
        asking.delete(key)
        put(key, { answer, at: Date.now(), isRight: true })
      } else if (answers.get(key)?.answer !== answer) return get(key, age, ask)
      return answer
    } catch (error) {
      if (asking.get(key) === asked) asking.delete(key)
      const old = answers.get(key)
      throw old && !(error instanceof Old) ? new Old(error as Error, old.answer, new Date(old.at)) : error
    }
  }

  return {
    get,
    last: (key: string): unknown => answers.get(key)?.answer,
    put: (key: string, answer: unknown) => put(key, { answer, at: Date.now(), isRight: true }),
    /** All whose key starts with this are asked again, also those that are on their way: they may be from before the change. */
    forget: (start: string) => {
      for (const key of [...asking.keys()].filter((one) => one.startsWith(start))) asking.delete(key)
      for (const [key, last] of answers) if (key.startsWith(start)) answers.set(key, { ...last, isRight: false })
    },
    /** For a change of which we know what it did. One that is on its way may be from before it. */
    change: (key: string, how: (answer: unknown) => unknown) => {
      asking.delete(key)
      const last = answers.get(key)
      if (last) answers.set(key, { ...last, answer: how(last.answer) })
    },
  }
}
