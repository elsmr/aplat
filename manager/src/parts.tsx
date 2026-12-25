import { useId } from 'react'
import { Alert, notify } from 'etikit'
import { cn, useRun } from 'etikit/behaviour'
import { ChevronDown } from 'lucide-react'
import { useChange, usePicture } from './api.ts'
import { millimetres, panelOf, when } from './words.ts'
import type { Dashboard, Screen } from './words.ts'

/** How many millimetres are as wide as the room for a picture. All screens share it, so they keep their real sizes next to each other. */
const ROOM = 236

export function Picture({ screen, className }: { screen: Screen, className?: string }) {
  const { data, isError } = usePicture(screen)
  const { width, height } = data ?? panelOf(screen) ?? { width: 4, height: 3 }
  return (
    <div className={cn('grid aspect-4/3 place-items-center rounded-2xl bg-subtle', className)}>
      <div className="rounded-lg border bg-card p-[2%] shadow-sm" style={{ width: `${millimetres(screen, width) / ROOM * 100}%` }}>
        <div className="grid place-items-center overflow-hidden rounded-sm bg-subtle" style={{ aspectRatio: `${width}/${height}` }}>
          {data
            ? <img src={data.src} alt={`What is on ${screen.name}`} className={cn('size-full', !screen.isOnline && 'opacity-50')} />
            : <p className="p-2 text-center text-sm text-muted-foreground">{isError ? 'No picture yet' : 'Loading'}</p>}
        </div>
      </div>
    </div>
  )
}

export function Choose({ screen, dashboards }: { screen: Screen, dashboards: readonly Dashboard[] | undefined }) {
  const id = useId()
  const { run } = useRun()
  const { mutateAsync, isPending, variables } = useChange(screen)
  const shown = isPending ? variables?.dashboard : screen.dashboard
  const isThere = dashboards?.some((one) => one.id === screen.dashboard)

  const choose = (dashboard: string | null) => {
    const name = dashboards?.find((one) => one.id === dashboard)?.name ?? 'the page from the settings'
    // Only the server knows that page, so it is not in the list once something else is chosen.
    const undo = screen.dashboard === null && dashboard !== null ? { action: { label: 'Undo', onClick: () => { void choose(null) } } } : {}
    return run({
      label: `Show ${name} on ${screen.name}`,
      onClick: async () => {
        await mutateAsync({ dashboard })
        void notify(`${screen.name} ${screen.isOnline ? 'now shows' : 'will show'} ${name}`, undo)
      },
    })
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">Dashboard<span className="sr-only"> on {screen.name}</span></label>
      <div className="relative">
        <select id={id} value={shown ?? ''} disabled={!dashboards} aria-busy={isPending} onChange={({ target }) => choose(target.value)}
          className="h-(--control-h) w-full appearance-none truncate rounded-lg border bg-field pr-9 pl-3 text-base">
          {screen.dashboard === null && <option value="">Page from the settings</option>}
          {screen.dashboard !== null && !isThere && <option value={screen.dashboard}>{screen.dashboard}</option>}
          {dashboards?.filter((one) => !one.problem || one.id === screen.dashboard).map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  )
}

type Asked = { data: unknown, error: Error | null, dataUpdatedAt: number }
/** Keeps what was there when the server is gone for a moment, see `Lost`. */
export const kept = <Q extends Asked>(query: Q): Q => ({ ...query, error: query.data === undefined ? query.error : null })

export const Lost = ({ queries }: { queries: readonly Asked[] }) => {
  const lost = queries.find(({ data, error }) => error && data !== undefined)
  return lost && <Alert tone="danger" title={lost.error!.message} body={`You see how it was at ${when(lost.dataUpdatedAt)}. This page tries again by itself.`} />
}
