import { useQueryClient } from '@tanstack/react-query'
import { Button, Facts, RowsLoading, Section, State, Tag } from '@elsmr/aplat-design'
import { ask, useAplat, useNewest } from '../api.ts'
import { Terminal } from '../parts/Command.tsx'
import { keptWith } from '../parts/Lost.tsx'
import { when } from '../words.ts'
import type { Answers } from '../words.ts'

const SOURCE = 'https://github.com/elsmr/aplat'
/** Of a container, because only an image has a version. */
const UPDATE = 'docker compose pull && docker compose up -d'

type Versions = Answers['GET newest']
/** Aplat never updates itself: it says that it can, and how. */
const Update = ({ newest }: { newest: string }) => (
  <Section title={`Aplat ${newest} is there`}>
    <p className="max-w-[62ch]"><a href="settings/backup" className="link">Download a backup</a> first. Then type this in the folder with compose.yml:</p>
    <Terminal lines={[{ command: UPDATE }]} />
  </Section>
)

/** The version of Aplat, and whether there is a newer one. */
export function About() {
  const client = useQueryClient()
  const [versions, about] = [useNewest(), useAplat()]
  const aplat = about.data
  const know = (next: Versions) => client.setQueryData(['newest'], next)
  const choose = async (asks: boolean) => know(await ask<Versions>('newest', { asks }))
  return (
    <State query={keptWith(versions, about)} what="version" like={<Section title="About"><RowsLoading of="facts" /></Section>}>
      {({ own, newest, isNewest, asks }) => (
        <div className="flex flex-col gap-8.5">
          {newest && aplat && !aplat.isApp && <Update newest={newest} />}
          <Section title="About">
            <Facts items={[
              { label: 'Version', value: own ? <>{own}{isNewest && <Tag>Newest</Tag>}</> : 'Built by yourself' },
              ...(aplat?.isApp ? [{ label: 'Updates', value: 'Home Assistant updates it: Settings, Apps' }] : own ? [{ label: 'Updates', value: (
                <>
                  <label className="flex items-center gap-2.5"><input type="checkbox" checked={asks} onChange={({ target }) => choose(target.checked)} className="size-4.5 accent-foreground" />Look once a day</label>
                  {asks && <Button label="Look now" intent="quiet" onClick={async () => know(await ask<Versions>('newest?now'))} className="-mr-2.5 ml-auto" />}
                </>
              ) }] : []),
              ...(aplat ? [{ label: 'Runs', value: `${aplat.isApp ? 'In Home Assistant, since' : aplat.isContainer ? 'In Docker, since' : 'Since'} ${when(aplat.startedAt)}` }] : []),
              { label: 'More', value: <><a href={SOURCE} target="_blank" rel="noreferrer" className="link">Source</a><a href={`${SOURCE}/releases`} target="_blank" rel="noreferrer" className="link">What is new</a><a href="assets/licenses.txt" target="_blank" className="link">Licences</a></> },
            ]} />
          </Section>
        </div>
      )}
    </State>
  )
}
