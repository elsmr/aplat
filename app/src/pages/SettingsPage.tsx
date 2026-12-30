import type { ComponentType } from 'react'
import { Anchor, Appearance, Icon, Page, Section } from '@elsmr/aplat-design'
import type { IconName } from '@elsmr/aplat-design'
import { cn } from 'cn'
import { useParams } from 'wouter'
import { About } from '../settings/About.tsx'
import { Access } from '../settings/Access.tsx'
import { Backup } from '../settings/Backup.tsx'
import { Report } from '../settings/Report.tsx'

const parts: readonly { id: string, name: string, icon: IconName, Part: ComponentType }[] = [
  { id: 'appearance', name: 'Appearance', icon: 'appearance', Part: () => <Section title="Appearance"><Appearance /></Section> },
  { id: 'access', name: 'Access', icon: 'access', Part: Access },
  { id: 'backup', name: 'Backup and restore', icon: 'backup', Part: Backup },
  { id: 'report', name: 'Report a problem', icon: 'problem', Part: Report },
  { id: 'about', name: 'About', icon: 'about', Part: About },
]

/** What is about Aplat itself, and not about one screen or dashboard. Each part has an address of its own. */
export function SettingsPage() {
  const { part } = useParams<{ part?: string }>()
  const open = parts.find(({ id }) => id === part) ?? parts[0]
  return (
    <Page title="Settings">
      <div className="grid gap-x-14 gap-y-6 md:grid-cols-[13.75rem_minmax(0,40rem)]">
        <nav aria-label="Settings"><ul className="flex flex-col gap-0.5">{parts.map(({ id, name, icon }) => (
          <li key={id}><Anchor href={`settings/${id}`} aria-current={id === open.id ? 'page' : undefined} className={cn('flex min-h-10.5 items-center gap-2.5 rounded-lg px-3 font-medium hover:bg-(--kit-selected)', id === open.id && 'bg-(--kit-selected)')}><Icon name={icon} />{name}</Anchor></li>
        ))}</ul></nav>
        <div className="min-w-0 md:pt-1.5"><open.Part /></div>
      </div>
    </Page>
  )
}
