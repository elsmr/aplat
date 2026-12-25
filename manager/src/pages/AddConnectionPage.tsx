import { DetailPage, Field, navigate, useParams } from 'etikit'
import { ask, useConnections, useHomeChange } from '../api.ts'
import { kept, Lost, SourceForm } from '../parts.tsx'
import { aboutOf, freeName, toName } from '../words.ts'

/** Not a name that a field of the server can have. */
const OWN_NAME = '-name'

export function AddConnectionPage() {
  const { kind } = useParams<{ kind: string }>()
  const connections = useConnections()
  const change = useHomeChange()
  const source = connections.data?.kinds.find((one) => one.kind === kind)
  const query = { ...kept(connections), data: source, ...(connections.data && !source && { error: new Error('There is no such connection.') }) }
  const known = connections.data?.connections ?? []
  return (
    <DetailPage
      query={query}
      what="connection"
      back={{ label: 'Connections', href: '/connections' }}
      view={(source) => ({
        title: `Connect ${source.label}`,
        body: aboutOf(source),
        children: (
          <>
            <Lost queries={[connections]} />
            <SourceForm source={source} submit="Connect" done={`${source.label} is connected`} onSave={({ [OWN_NAME]: own, ...fields }) => {
              const name = freeName(toName(String(own ?? '')) || toName(source.label), known.map((one) => one.name))
              return change(() => ask(`connections/${name}`, { kind, fields })).then(() => navigate(`/connections/${name}`))
            }}>
              {known.some((one) => one.kind === kind) && <Field name={OWN_NAME} label="Name" hint={`To tell it from the other ${source.label}`} maxLength={30} />}
            </SourceForm>
          </>
        ),
      })}
    />
  )
}
