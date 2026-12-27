import { Button, Status } from 'aplat-design'
import { useChange, useNear } from '../api.ts'
import { canUpdate, updateOf } from '../words.ts'
import type { Screen } from '../words.ts'

/** A new version of our software for this screen, and how it goes. */
export function UpdateNote({ screen }: { screen: Screen }) {
  const change = useChange()
  const newest = useNear().data?.firmware ?? null
  const says = updateOf(screen)
  const isUnderWay = screen.update !== null && !['done', 'failed'].includes(screen.update.step)
  if (!says && !canUpdate(screen, newest)) return null
  return (
    <div className="flex flex-col items-start gap-1">
      {says && <Status tone={screen.update!.step === 'failed' ? 'danger' : 'neutral'}>{says}</Status>}
      {isUnderWay && <progress aria-label="The new version" max={100} value={screen.update!.percent} className="h-1.5 w-58 accent-foreground" />}
      {canUpdate(screen, newest) && <Button label={says ? 'Try again' : 'Install the new version'} onClick={() => change(`screens/${screen.id}/update`)} />}
    </div>
  )
}
