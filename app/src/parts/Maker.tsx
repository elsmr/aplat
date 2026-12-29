import { Tag } from 'aplat-design'
import { useCatalog, useConnections, useExamples } from '../api.ts'
import { madeBy } from '../words.ts'
import type { Dashboard } from '../words.ts'

/** Who made a dashboard. */
export const Maker = ({ dashboard }: { dashboard: Pick<Dashboard, 'id' | 'from'> }) => {
  const examples = useExamples().data
  if (!examples) return null
  const { who, name } = madeBy(dashboard, examples)
  return <Tag look={who === 'aplat' ? 'plain' : 'line'} icon={who === 'others' ? 'from' : undefined}>{name}</Tag>
}

/** What people call the apps that a dashboard uses. */
export const useAppNames = () => {
  const [catalog, connections] = [useCatalog(), useConnections()]
  return (id: string) => connections.data?.find((one) => one.id === id)?.title ?? catalog.data?.find((one) => one.id === id)?.name ?? { 'google-calendar': 'Google Calendar' }[id] ?? id
}
