import { Ask, Section } from 'aplat-design'
import { useChange } from '../api.ts'
import { go } from '../moving.ts'
import type { Answers } from '../words.ts'

/** Hands over what someone wants to who makes it. */
export const useAskFor = () => {
  const change = useChange()
  return (said: string, about: { dashboard?: string, screen?: string } = {}) => change<Answers['POST work']>('work', { said, ...about })
}

/** Where a dashboard begins: your own words. */
export function Make({ title, screen }: { title: string, screen?: string }) {
  const askFor = useAskFor()
  return (
    <Section title={title} actions={[{ label: 'Use your own coding agent', href: '/dashboards/by/agent' }]} className="max-md:[&>div:first-child_a]:hidden [&>div:first-child_a]:h-auto [&>div:first-child_a]:font-normal [&>div:first-child_a]:text-muted-foreground">
      <Ask label="Say what it should show, and when" send="Make it" onSend={async (said) => { const { id } = await askFor(said, { screen }); void go(`/dashboards/new/${id}`) }} />
    </Section>
  )
}
