import { Alert, Button, DetailPage, Details, Field, Form, useParams } from 'etikit'
import { useChange, useDashboards, useScreens } from '../api.ts'
import { Choose, kept, Lost, Picture } from '../parts.tsx'
import { batteryOf, isPretend, modelOf, standingOf, when, wifiOf } from '../words.ts'
import type { Screen } from '../words.ts'

function Rename({ screen }: { screen: Screen }) {
  const { mutateAsync } = useChange(screen)
  return (
    <Form submit="Save name" done="Name saved" values={{ name: screen.name }} onSubmit={({ name }: { name: string }) => mutateAsync({ name })}>
      <Field name="name" label="Name" hint="Such as the room it is in" maxLength={60} />
    </Form>
  )
}

const factsOf = (screen: Screen) => {
  const { isOnline, lastSeen, lastStatus, volts } = screen
  return [
    { label: 'Model', value: modelOf(screen) },
    { label: 'Last contact', value: lastSeen ? when(lastSeen) : 'Not yet' },
    ...(isOnline && lastStatus ? [{ label: 'Wi-Fi', value: wifiOf(lastStatus.wifi) }] : []),
    ...(volts === null ? [] : [{ label: 'Battery', value: batteryOf(volts) }]),
  ]
}

export function ScreenPage() {
  const { id } = useParams<{ id: string }>()
  const [screens, dashboards] = [useScreens(), useDashboards()]
  const screen = screens.data?.find((one) => one.id === id)
  const query = { ...kept(screens), data: screen, ...(screens.data && !screen && { error: new Error('There is no such screen.') }) }
  return (
    <DetailPage
      query={query}
      what="screen"
      back={{ label: 'Screens', href: '/' }}
      view={(screen) => {
        const { tone, label, advice, look } = standingOf(screen, dashboards.data)
        return {
          title: screen.name,
          status: { tone, label },
          actions: isPretend(screen) ? [] : [{ label: 'Rename', dialog: <Rename screen={screen} /> }],
          children: (
            <div className="flex flex-col gap-6">
              <Lost queries={[screens, dashboards]} />
              {advice && <Alert tone={tone} title={advice} action={look ? { label: 'See the dashboard', href: `/dashboards/${look}` } : undefined} />}
              <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
                <Picture screen={screen} />
                <div className="flex flex-col gap-6">
                  <Choose screen={screen} dashboards={dashboards.data} />
                  {isPretend(screen) && !screen.isOnline && <Button label="Open it in the browser" onClick={() => { window.open('/pretend') }} />}
                  <Details items={factsOf(screen)} />
                </div>
              </div>
            </div>
          ),
        }
      }}
    />
  )
}
