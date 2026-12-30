import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { BASE } from './moving.ts'
import type { Answers, Dashboard, Screen, Shape } from './words.ts'

const OFTEN = 3000
const SOMETIMES = 15_000
/** The server may be on this computer, so it can answer without internet. */
const always = { networkMode: 'always', refetchOnWindowFocus: true } as const

const reach = (address: string, options?: RequestInit) =>
  fetch(address, options).catch(() => { throw new Error('Aplat does not answer. Check that it is on.') })

export const ask = async <T>(path: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> => {
  const answer = await reach(`api/${path}`, { method, body: body && JSON.stringify(body) })
  const said = await answer.json().catch(() => null)
  if (!answer.ok || said === null) throw new Error(said?.problem ?? 'Aplat does not answer as it should. Try again in a moment.')
  return said
}

/** The pretend screen counts only while someone has it open. */
const isThere = ({ id, isOnline }: Screen) => id !== 'pretend' || isOnline
export const useScreens = () => useQuery({ queryKey: ['screens'], queryFn: () => ask<Answers['GET screens']>('screens').then((all) => all.filter(isThere)), refetchInterval: OFTEN, ...always })
export const useDashboards = () => useQuery({ queryKey: ['dashboards'], queryFn: () => ask<Answers['GET dashboards']>('dashboards'), refetchInterval: SOMETIMES, ...always })
export const useDeleted = () => useQuery({ queryKey: ['deleted'], queryFn: () => ask<Answers['GET deleted']>('deleted'), ...always })
export const useVersions = (id: string) => useQuery({ queryKey: ['versions', id], queryFn: () => ask<Answers['GET dashboards/id/versions']>(`dashboards/${id}/versions`), refetchInterval: SOMETIMES, ...always })
export const useExamples = () => useQuery({ queryKey: ['examples'], queryFn: () => ask<Answers['GET examples']>('examples'), staleTime: Infinity, ...always })
export const useCatalog = () => useQuery({ queryKey: ['catalog'], queryFn: () => ask<Answers['GET catalog']>('catalog'), staleTime: SOMETIMES, ...always })
export const useConnections = () => useQuery({ queryKey: ['connections'], queryFn: () => ask<Answers['GET connections']>('connections').then((all) => all.connections), refetchInterval: OFTEN, ...always })
/** What a button can start. */
export const useScenes = () => useQuery({ queryKey: ['scenes'], queryFn: () => ask<Answers['GET scenes']>('scenes'), refetchInterval: SOMETIMES, ...always })
export const useNear = () => useQuery({ queryKey: ['near'], queryFn: () => ask<Answers['GET near']>('near'), refetchInterval: OFTEN, ...always })
export const useAplat = () => useQuery({ queryKey: ['aplat'], queryFn: () => ask<Answers['GET aplat']>('aplat'), ...always })
/** Where agents and terminals find this Aplat. Inside Home Assistant the bar of the browser has the address of that, so there the server says it. */
export const useAddress = () => {
  const { data } = useQuery({ queryKey: ['address'], queryFn: () => ask<Answers['GET reach']>(`reach?${new URLSearchParams({ from: location.origin })}`), enabled: BASE !== '', ...always })
  return BASE === '' ? location.origin : `http://${data?.address ?? `${location.hostname}:4180`}`
}
/** The server asks at most once a day, so this may be asked by every page. */
export const useNewest = () => useQuery({ queryKey: ['newest'], queryFn: () => ask<Answers['GET newest']>('newest'), staleTime: 60 * 60_000, networkMode: 'always' })
export const useReport = () => useQuery({ queryKey: ['report'], queryFn: () => ask<Answers['GET report']>('report'), staleTime: Infinity, gcTime: 0, ...always, refetchOnWindowFocus: false })
/** Which connection a dashboard takes for each app that it can use. */
export const useLinks = (id: string) => useQuery({ queryKey: ['links', id], queryFn: () => ask<Answers['GET dashboards/id/connections']>(`dashboards/${id}/connections`), ...always })
/** Asks its repository. */
export const useReleases = ({ id, version }: Pick<Dashboard, 'id' | 'version'>) => useQuery({ queryKey: ['releases', id, version], queryFn: () => ask<Answers['GET dashboards/id/releases']>(`dashboards/${id}/releases`), staleTime: SOMETIMES, placeholderData: (before) => before, ...always })
/** What agents do, while someone looks. */
export const useWork = () => useQuery({ queryKey: ['work'], queryFn: () => ask<Answers['GET work']>('work'), refetchInterval: 1500, ...always })
/** Asks the apps, which can take a while. */
export const useChoices = (id: string, version: string) => useQuery({ queryKey: ['choices', id, version], queryFn: () => ask<Answers['GET dashboards/id/choices']>(`dashboards/${id}/choices`), staleTime: SOMETIMES, placeholderData: (before) => before, ...always })
export const useOffers = (id: string, isWanted: boolean) => useQuery({ queryKey: ['offers', id], queryFn: () => ask<Answers['GET dashboards/id/offers']>(`dashboards/${id}/offers`), enabled: isWanted, ...always })

/** Gives a copy to Aplat. The file goes as it is, because it can be larger than the memory for a text. */
export const putBack = async (copy: File): Promise<Answers['POST copy']> => {
  const answer = await reach('api/copy', { method: 'POST', body: copy })
  const said = await answer.json().catch(() => null)
  if (!answer.ok || said === null) throw new Error(said?.problem ?? 'Aplat does not answer as it should. Try again in a moment.')
  return said
}
/** Ends when another start of Aplat answers. */
export const nextStart = async (last: string): Promise<void> => {
  const now = await ask<Answers['GET aplat']>('aplat').then(({ startedAt }) => startedAt, () => last)
  if (now !== last) return
  await new Promise((resolve) => setTimeout(resolve, 1000))
  return nextStart(last)
}

/** Asks again what may have changed. */
export const useRefresh = () => {
  const client = useQueryClient()
  return () => {
    // Nobody waits for these: a new one can take some seconds.
    void client.invalidateQueries({ queryKey: ['drawing'] })
    return Promise.all(['screens', 'dashboards', 'deleted', 'versions', 'connections', 'catalog', 'work', 'choices', 'offers', 'links'].map((name) => client.invalidateQueries({ queryKey: [name] })))
  }
}
/** Does something, and then asks again what may have changed. */
export const useChange = () => {
  const refresh = useRefresh()
  return <T>(path: string, body: object = {}, method = 'POST') => ask<T>(path, body, method).finally(refresh)
}

/** As the address of a picture or file, with all of it inside. */
export const asText = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as string)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})
/** `number` counts the pictures of a preview. */
export const loadPicture = async (address: string) => {
  const answer = await reach(address)
  // An answer that nobody reads keeps its connection, and a browser has only six.
  const blob = await answer.blob()
  if (!answer.ok) throw new Error('There is no picture yet.')
  return { blob, number: Number(answer.headers.get('x-number') ?? 0) }
}
const load = async (address: string) => ({ src: await asText((await loadPicture(address)).blob) })

export const sizeIn = ({ width, height, dpi, shades, touch, isLive }: Shape) => ({ width, height, dpi, shades, touch: Number(touch), live: Number(isLive) })
/** Null when there is none, undefined while it loads. One that failed is tried again, but nobody waits for it. */
const srcOf = ({ data, isFetched }: { data: { src: string } | undefined, isFetched: boolean }) => data?.src ?? (isFetched ? null : undefined)

/** The address of a drawing without the version in it. */
const anyVersion = (address: unknown) => String(address).replace(/\/[^/.]+\.(?=[^/.]+\.png)/, '/')

/** What a dashboard or an example looks like at this size. `what` is its id, with a version or `_example` and a dot in front. The last picture stays until that of a new version is there. */
export const useDrawing = (what: string | null, shape: Shape) => {
  const address = `drawings/${what}.png?${new URLSearchParams(Object.entries(sizeIn(shape)).map(([name, value]) => [name, String(value)]))}`
  const drawing = useQuery({ queryKey: ['drawing', address], queryFn: () => load(address), enabled: what !== null, staleTime: 5 * 60_000, retry: 1, placeholderData: (last, query) => (query && anyVersion(query.queryKey[1]) === anyVersion(address) ? last : undefined), networkMode: 'always' })
  return what === null ? null : srcOf(drawing)
}
/** What is on each of these screens now. */
export const useGlass = (screens: readonly Pick<Screen, 'id' | 'dashboard'>[]) =>
  useQueries({ queries: screens.map(({ id, dashboard }) => ({ queryKey: ['glass', id, dashboard], queryFn: () => load(`screens/${id}/page.png`), refetchInterval: OFTEN, retry: false, ...always })) }).map(srcOf)
