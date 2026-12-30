import { useState } from 'react'
import { Button, notify } from '@elsmr/aplat-design'
import { useChange } from '../api.ts'
import { go } from '../moving.ts'
import type { Answers, Dashboard } from '../words.ts'

/** Brings another version from the repository of a dashboard. With changes of its own the person is asked first, and with more rights that is on a page. */
export const useUpdate = ({ id, name, version }: Pick<Dashboard, 'id' | 'name' | 'version'>) => {
  const change = useChange()
  const [waiting, wait] = useState<{ to: string | undefined } | null>(null)
  const update = async (to?: string, isSure = false): Promise<void> => {
    const answer = await change<Answers['POST dashboards/id/update']>(`dashboards/${id}/update`, { version, to, isSure })
    if ('asks' in answer) return go(`dashboards/shared/${answer.asks}`)
    if ('isChanged' in answer) return wait({ to })
    wait(null)
    notify(`${name} is another version now`)
  }
  /** In the place of the button that was pressed, until someone is sure. */
  const sure = waiting && <Button label="Replace your changes" confirm="You changed this dashboard. The other version takes the place of that, and you can go back to yours at Configure." onClick={() => update(waiting.to, true)} />
  return { update, sure }
}

/** Beside the name of a dashboard, when its repository has something newer. */
export function Update({ dashboard }: { dashboard: Dashboard }) {
  const { update, sure } = useUpdate(dashboard)
  if (!dashboard.update) return null
  return sure || <Button label={dashboard.update.version ? `Update to ${dashboard.update.version}` : 'Update'} intent="primary" onClick={() => update()} className="h-8.5 self-center" />
}
