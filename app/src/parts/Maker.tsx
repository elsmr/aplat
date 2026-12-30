import { Tag } from '@elsmr/aplat-design'
import { useCatalog, useConnections } from '../api.ts'
import { makerOf } from '../words.ts'
import type { Dashboard } from '../words.ts'

/** Who made a dashboard. */
export const Maker = ({ dashboard }: { dashboard: Pick<Dashboard, 'madeBy' | 'author' | 'from'> }) =>
  <Tag look={dashboard.madeBy === 'aplat' ? 'plain' : 'line'} icon={dashboard.madeBy === 'others' ? 'from' : undefined}>{makerOf(dashboard)}</Tag>

/** What people call the apps that a dashboard uses. */
export const useAppNames = () => {
  const [catalog, connections] = [useCatalog(), useConnections()]
  return (id: string) => connections.data?.find((one) => one.id === id)?.title ?? catalog.data?.find((one) => one.id === id)?.name ?? { 'google-calendar': 'Google Calendar' }[id] ?? id
}
