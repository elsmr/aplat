import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isLive } from './words.ts'
import type { Connection, Dashboard, Offer, Screen, Source, Thing, Version } from './words.ts'

type Picture = { src: string, width: number, height: number }

const OFTEN = 3000
const SOMETIMES = 30_000
/** By then a screen usually shows another dashboard. */
const LOADED = 1000
/** The server may be on this computer, so it can answer without internet. */
const always = { networkMode: 'always', refetchOnWindowFocus: true } as const

const reach = (address: string, options?: RequestInit) =>
  fetch(address, options).catch(() => { throw new Error('The server does not answer. Check that it is on.') })

export const ask = async <T>(path: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> => {
  const answer = await reach(`/api/${path}`, { method, body: body && JSON.stringify(body) })
  const said = await answer.json().catch(() => null)
  if (!answer.ok || said === null) throw new Error(said?.problem ?? 'The server does not answer as it should. Try again in a moment.')
  return said
}

const asText = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as string)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})

const draw = async (address: string): Promise<Picture> => {
  const answer = await reach(address)
  // An answer that nobody reads keeps its connection, and a browser has only six.
  const blob = await answer.blob()
  if (!answer.ok) throw new Error('There is no picture yet.')
  const { width, height } = await createImageBitmap(blob)
  return { src: await asText(blob), width, height }
}

export const useScreens = () => useQuery({ queryKey: ['screens'], queryFn: () => ask<Screen[]>('screens'), refetchInterval: OFTEN, ...always })
export const useDashboards = () => useQuery({ queryKey: ['dashboards'], queryFn: () => ask<Dashboard[]>('dashboards'), refetchInterval: SOMETIMES, ...always })
export const useVersions = (id: string) => useQuery({ queryKey: ['versions', id], queryFn: () => ask<Version[]>(`dashboards/${id}/versions`), refetchInterval: SOMETIMES, ...always })
export const useConnections = () => useQuery({ queryKey: ['connections'], queryFn: () => ask<{ connections: Connection[], kinds: Source[] }>('connections'), refetchInterval: OFTEN, ...always })
export const useThings = () => useQuery({ queryKey: ['things'], queryFn: () => ask<{ mayChange: boolean, things: Thing[] }>('things'), refetchInterval: SOMETIMES, ...always })
/** The server asks the connection for this each time, which can take a while. */
export const useOffers = (name: string) => useQuery({ queryKey: ['offers', name], queryFn: () => ask<Offer[]>(`connections/${name}/things`), retry: false, networkMode: 'always', refetchOnWindowFocus: false })

/** What is on the screen. When only the page knows that, what the page looks like. */
export const usePicture = (screen: Screen) => {
  const what = isLive(screen) && screen.lastSeen ? 'sent' : 'page'
  return useQuery({ queryKey: ['picture', screen.id, what], queryFn: () => draw(`/screens/${screen.id}/${what}.png`), refetchInterval: OFTEN, retry: false, ...always })
}

export const useChange = ({ id }: Screen) => {
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: (change: { name?: string, dashboard?: string | null }) => ask<Screen>(`screens/${id}`, change),
    onSuccess: async (changed) => {
      await client.cancelQueries({ queryKey: ['screens'] })
      client.setQueryData<Screen[]>(['screens'], (screens) => screens?.map((screen) => (screen.id === id ? { ...screen, ...changed } : screen)))
      setTimeout(() => client.invalidateQueries({ queryKey: ['picture', id] }), LOADED)
    },
  })
}

export const useGoBack = (id: string) => {
  const client = useQueryClient()
  return (version: string, to: string) => ask(`dashboards/${id}/back`, { version, to })
    .finally(() => Promise.all([['versions', id], ['dashboards']].map((queryKey) => client.invalidateQueries({ queryKey }))))
}

/** Connections, things and what dashboards get hang together, so after a change all of it is asked again. */
export const useHomeChange = () => {
  const client = useQueryClient()
  return <T>(change: () => Promise<T>) => change()
    .finally(() => Promise.all([['connections'], ['things'], ['dashboards']].map((queryKey) => client.invalidateQueries({ queryKey }))))
}
