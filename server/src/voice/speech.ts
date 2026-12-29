import { existsSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { FILES } from './files.ts'
import type { Word } from './stream.ts'

/** Then its memory is free again. The next time it needs 2 seconds to start, which is while someone speaks. */
const KEEP_FOR = 5 * 60_000
const MOST_FOR_TEXT = 30_000

type Answer = { number: number } & ({ heard: readonly Word[] } | { problem: string })

/** Speech becomes text, on this computer. Sound goes in at 16 000 samples a second, with the words that are likely in it. */
export const openSpeech = (folder: string) => {
  let worker: Worker | null = null
  let number = 0
  let waiting: ReadonlyMap<number, (answer: Answer | { problem: string }) => void> = new Map()
  let idle: NodeJS.Timeout | undefined

  const stop = (problem = 'It stopped.') => {
    clearTimeout(idle)
    const [last, all] = [worker, [...waiting.values()]]
    worker = null
    waiting = new Map()
    void last?.terminate()
    for (const answer of all) answer({ problem })
  }
  /** So that it is ready when someone is done with speaking. */
  const warm = () => {
    clearTimeout(idle)
    idle = setTimeout(stop, KEEP_FOR).unref()
    if (worker) return worker
    const next = new Worker(new URL('model.ts', import.meta.url), { workerData: { folder } })
    const isOver = (problem: string) => { if (worker === next) stop(problem) }
    next.unref()
    next.on('message', (answer: Answer) => waiting.get(answer.number)?.(answer))
    next.on('error', (error) => isOver(String((error as Error).message)))
    next.on('exit', () => isOver('It stopped.'))
    worker = next
    return next
  }
  return {
    isThere: () => FILES.every(({ name }) => existsSync(`${folder}/${name}`)),
    warm: () => { warm() },
    hear: async (sound: Int16Array, words: readonly string[]) => {
      const mine = ++number
      const answer = await new Promise<Answer | { problem: string }>((resolve) => {
        const target = warm()
        waiting = new Map([...waiting, [mine, resolve]])
        setTimeout(() => { if (waiting.has(mine)) stop('It took too long.') }, MOST_FOR_TEXT).unref()
        target.postMessage({ number: mine, sound, words })
      })
      waiting = new Map([...waiting].filter(([one]) => one !== mine))
      if ('problem' in answer) throw new Error(answer.problem)
      return answer.heard
    },
    stop: () => stop(),
  }
}
export type Speech = Pick<ReturnType<typeof openSpeech>, 'isThere' | 'warm' | 'hear'>
