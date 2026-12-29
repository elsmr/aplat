import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { App, Connection, Dashboard, Deleted, Example, Job, Offer, Screen, Shape, Version } from './words.ts'

const OFTEN = 3000
const SOMETIMES = 15_000
/** The server may be on this computer, so it can answer without internet. */
const always = { networkMode: 'always', refetchOnWindowFocus: true } as const

const reach = (address: string, options?: RequestInit) =>
  fetch(address, options).catch(() => { throw new Error('Aplat does not answer. Check that it is on.') })

export const ask = async <T>(path: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> => {
  const answer = await reach(`/api/${path}`, { method, body: body && JSON.stringify(body) })
  const said = await answer.json().catch(() => null)
  if (!answer.ok || said === null) throw new Error(said?.problem ?? 'Aplat does not answer as it should. Try again in a moment.')
  return said
}

type Near = { strangers: string[], firmware: string | null }
type Work = { agent: { name: string, at: number } | null, jobs: Job[] }
export type Choice = { ask: string, of?: string[], files?: 'image', from?: unknown, many?: boolean, example?: unknown, none?: string }
export type Picked = { id: string, name: string }
type Choices = { choices: Record<string, Choice>, chosen: Record<string, unknown>, offers: Record<string, Picked[] | null> }

/** The pretend screen counts only while someone has it open. */
const isThere = ({ id, isOnline }: Screen) => id !== 'pretend' || isOnline
export const useScreens = () => useQuery({ queryKey: ['screens'], queryFn: () => ask<Screen[]>('screens').then((all) => all.filter(isThere)), refetchInterval: OFTEN, ...always })
export const useDashboards = () => useQuery({ queryKey: ['dashboards'], queryFn: () => ask<Dashboard[]>('dashboards'), refetchInterval: SOMETIMES, ...always })
export const useDeleted = () => useQuery({ queryKey: ['deleted'], queryFn: () => ask<Deleted[]>('deleted'), ...always })
export const useVersions = (id: string | null) => useQuery({ queryKey: ['versions', id], queryFn: () => ask<Version[]>(`dashboards/${id}/versions`), enabled: id !== null, refetchInterval: SOMETIMES, ...always })
export const useExamples = () => useQuery({ queryKey: ['examples'], queryFn: () => ask<Example[]>('examples'), staleTime: Infinity, ...always })
export const useCatalog = () => useQuery({ queryKey: ['catalog'], queryFn: () => ask<App[]>('catalog'), staleTime: SOMETIMES, ...always })
export const useConnections = () => useQuery({ queryKey: ['connections'], queryFn: () => ask<{ connections: Connection[] }>('connections').then((all) => all.connections), refetchInterval: OFTEN, ...always })
/** What a button can start, by connection. Null for a home that is away. */
export type Scenes = Readonly<Record<string, readonly { id: string, name: string }[] | null>>
export const useScenes = () => useQuery({ queryKey: ['scenes'], queryFn: () => ask<Scenes>('scenes'), refetchInterval: SOMETIMES, ...always })
export const useNear = () => useQuery({ queryKey: ['near'], queryFn: () => ask<Near>('near'), refetchInterval: OFTEN, ...always })
/** What agents do, while someone looks. */
export const useWork = () => useQuery({ queryKey: ['work'], queryFn: () => ask<Work>('work'), refetchInterval: 1500, ...always })
/** Asks the apps, which can take a while. */
export const useChoices = (id: string, version: string | null) => useQuery({ queryKey: ['choices', id, version], queryFn: () => ask<Choices>(`dashboards/${id}/choices`), staleTime: SOMETIMES, ...always })
export const useOffers = (id: string, isWanted: boolean) => useQuery({ queryKey: ['offers', id], queryFn: () => ask<Record<string, Offer[]>>(`dashboards/${id}/offers`), enabled: isWanted, ...always })

/** Asks again what may have changed. */
export const useRefresh = () => {
  const client = useQueryClient()
  return () => Promise.all(['screens', 'dashboards', 'deleted', 'versions', 'connections', 'catalog', 'work', 'choices', 'offers'].map((name) => client.invalidateQueries({ queryKey: [name] })))
}
/** Does something, and then asks again what may have changed. */
export const useChange = () => {
  const refresh = useRefresh()
  return <T>(path: string, body: object = {}, method = 'POST') => ask<T>(path, body, method).finally(refresh)
}

const asText = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as string)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})
export const load = async (address: string) => {
  const answer = await reach(address)
  // An answer that nobody reads keeps its connection, and a browser has only six.
  const blob = await answer.blob()
  if (!answer.ok) throw new Error('There is no picture yet.')
  return { src: await asText(blob), number: Number(answer.headers.get('x-number') ?? 0) }
}

export const sizeIn = ({ width, height, dpi, shades, touch, isLive }: Shape) => ({ width, height, dpi, shades, touch: Number(touch), live: Number(isLive) })
/** White paper, until there is a picture. */
export const PAPER = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg"/%3E'

/** What a dashboard or an example looks like at this size. `what` is its id, with a version or `_example` and a dot in front. */
export const useDrawing = (what: string | null, shape: Shape) => {
  const address = `/drawings/${what}.png?${new URLSearchParams(Object.entries(sizeIn(shape)).map(([name, value]) => [name, String(value)]))}`
  return useQuery({ queryKey: ['drawing', address], queryFn: () => load(address), enabled: what !== null, staleTime: 5 * 60_000, retry: 1, networkMode: 'always' }).data?.src ?? PAPER
}
/** What is on each of these screens now. */
export const useGlass = (screens: readonly Pick<Screen, 'id' | 'dashboard'>[]) =>
  useQueries({ queries: screens.map(({ id, dashboard }) => ({ queryKey: ['glass', id, dashboard], queryFn: () => load(`/screens/${id}/page.png`), refetchInterval: OFTEN, retry: false, ...always })) }).map(({ data }) => data?.src ?? PAPER)
