import { useQuery } from '@tanstack/react-query'
import { Page, Section, State } from 'aplat-design'
import { useParams } from 'wouter'
import { ask, useDashboards } from '../api.ts'
import { listOf } from '../words.ts'
import type { Answers, Found } from '../words.ts'

const WHAT: Record<Found['what'], string> = { key: 'a key', mail: 'a mail address', computer: 'the address of a computer' }
const foundIn = (found: readonly Found[]) => `It has ${listOf([...new Set(found.map(({ what }) => WHAT[what]))])} in it: ${listOf([...new Set(found.map(({ path, line }) => `${path}, line ${line}`))])}. Whoever gets the zip can read that.`

/** Gives a dashboard as a zip. Nothing is sent. */
export function SharePage() {
  const { id } = useParams<{ id: string }>()
  const name = useDashboards().data?.find((one) => one.id === id)?.name ?? id
  const looked = useQuery({ queryKey: ['share', id], queryFn: () => ask<Answers['GET share/id']>(`share/${id}`), retry: false, networkMode: 'always', gcTime: 0 })
  return (
    <Page title={`Share ${name}`} body="A zip with its pages and what it can connect to. What you chose, your connections and older versions stay here." back={{ label: name, href: `/dashboards/${id}` }} className="gap-8 md:pt-4.5 [&>*]:max-w-3xl">
      <State query={looked} what="dashboard">{({ file, found }) => (
        <>
          <div className="flex flex-wrap items-center gap-x-5.5 gap-y-3"><a href={file} download className="link">Download</a>{found.length > 0 && <p>{foundIn(found)}</p>}</div>
          <Section title="Give it to others"><p className="max-w-[62ch]">Unpack it in a public repository, for example at <a href="https://github.com/new" target="_blank" rel="noreferrer" className="link">GitHub</a>, and send the address of that page. Others paste it in their Aplat. One repository can have many dashboards.</p></Section>
        </>
      )}</State>
    </Page>
  )
}
