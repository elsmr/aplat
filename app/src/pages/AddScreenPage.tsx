import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Field, Form, Icon, List, Page, Screen, Tag } from '@elsmr/aplat-design'
import { useChange, useDashboards, useDrawing, useNear, useScreens } from '../api.ts'
import { anyScreen, drawn, hardware, hintOf, shapeOf } from '../hardware.ts'
import type { Hardware } from '../hardware.ts'
import { go } from '../moving.ts'
import { BLOCKED, askInstaller, isPhone, openInstaller, reachAt } from '../parts/FirstStep.tsx'
import type { Answers } from '../words.ts'

const [NEAR, OTHER, FEW, HOME] = ['near', 'other', 3, 'home']
const ROOMS = ['Kitchen', 'Hallway', 'Living room', 'Bedroom', 'Office']

type Filled = { name: string, across: number, down: number, inches: number, shades: string, touch: boolean }
const usual = { across: 1200, down: 824, inches: 9.7, shades: '16', touch: false }
/** While someone types, a number can be anything. */
const between = (least: number, most: number, value: number | undefined, instead: number) => Math.min(most, Math.max(least, value || instead))

function Kind({ value, title, hint, isTried, chosen, onChoose }: { value: string, title: string, hint: string, isTried: boolean, chosen: string, onChoose: (value: string) => void }) {
  return (
    <li className="border-b"><label className="flex min-h-19 cursor-pointer items-center gap-3 py-2.5 leading-snug">
      <input type="radio" name="kind" checked={value === chosen} onChange={() => onChoose(value)} className="mx-1.25 size-4.5 shrink-0 accent-foreground" />
      <span className="min-w-0 flex-1"><span className="block font-medium">{title}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
      {!isTried && <Tag look="line">Untested</Tag>}
    </label></li>
  )
}

/** What stands on a screen that nobody drew anything for. It follows each letter that someone types, which a real picture cannot. */
const StandIn = ({ hasTouch }: { hasTouch: boolean }) => {
  const [now] = useState(() => new Date())
  return (
    <span className="@container-[size] block size-full"><span className="flex size-full flex-col items-center justify-center gap-[calc(var(--u)*0.12)] overflow-hidden leading-none [--u:min(25cqw,33.3cqh)]">
      <b className="text-[length:calc(var(--u)*1.1)] font-medium tracking-tight">{now.toLocaleTimeString('en-GB', { timeStyle: 'short' })}</b>
      <span className="text-[length:calc(var(--u)*0.17)] font-medium">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      {hasTouch && <span className="mt-[calc(var(--u)*0.08)] flex gap-[calc(var(--u)*0.5)] rounded-[calc(var(--u)*0.12)] border border-current px-[calc(var(--u)*0.35)] py-[calc(var(--u)*0.12)]">{(['appearance', 'schedule', 'configure'] as const).map((name) => <Icon key={name} name={name} className="size-[calc(var(--u)*0.22)]" />)}</span>}
    </span></span>
  )
}
/** As large as it is next to the others, but never more than there is room for. */
function Drawing({ model, hasTouch }: { model: Hardware, hasTouch: boolean }) {
  const isOwn = model.model === 'other'
  const picture = useDrawing(isOwn ? null : `_example.${shapeOf(model, false).touch ? 'month' : 'time'}`, shapeOf(model, false))
  const [screen, largest] = [drawn(model, model.name, model), drawn(hardware[0], '', hardware[0])]
  return (
    <div className="@container min-w-0">
      <Screen screen={screen} nextTo={largest} picture={isOwn ? <StandIn hasTouch={hasTouch} /> : picture} alt="" within={['100cqw', '35rem']} />
      {isOwn && <p className="mt-2.5 text-xs text-muted-foreground">{model.width} × {model.height}, {model.dpi} dots per inch</p>}
    </div>
  )
}

/** One name, and which screen it is. How it gets its page is on the page of the screen itself. */
export function AddScreenPage() {
  const change = useChange()
  const strangers = useNear().data?.strangers ?? []
  const taken = useScreens().data?.map(({ name }) => name) ?? []
  const home = useDashboards().data?.find(({ id }) => id === HOME)?.id
  const room = ROOMS.find((one) => !taken.includes(one)) ?? 'New screen'
  const [chosen, choose] = useState(location.search === '?near' ? NEAR : hardware[0].model)
  const [isAll, showAll] = useState(false)
  const [filled, fill] = useState<Partial<Filled>>(usual)
  const trmnl = hardware.find(({ joins }) => joins === 'trmnl')!
  const size = { width: between(200, 4000, filled.across, usual.across), height: between(200, 4000, filled.down, usual.down), inches: between(2, 60, filled.inches, usual.inches) }
  const own = anyScreen({ width: size.width, height: size.height, dpi: Math.round(Math.hypot(size.width, size.height) / size.inches), shades: Number(filled.shades ?? usual.shades) as Hardware['shades'] })
  const model = chosen === NEAR ? trmnl : hardware.find((one) => one.model === chosen) ?? own
  const kinds = { chosen, onChoose: choose }
  const isConnecting = model.joins === 'cable' && !isPhone
  // Asked before the press, because a browser opens a window only within seconds after one.
  const client = useQueryClient()
  useQuery({ ...reachAt(), enabled: isConnecting })
  const connect = async (id: string) => {
    const [reach, installer] = await Promise.all([client.ensureQueryData(reachAt()), askInstaller(id)])
    return reach.address && reach.isProven ? openInstaller(installer, reach.address) : 'no-address'
  }

  const add = async ({ name, touch }: Filled) => {
    const { id } = await change<Answers['POST screens']>('screens', { name: name || room, model: model.model, ...(model.model === 'other' && { size: { ...size, shades: model.shades }, touch }), ...(chosen === NEAR && strangers[0] && { mac: strangers[0] }) })
    // One that hears fingers and shows changes at once begins with Home. For the others that is too much.
    if (model.joins === 'cable') await change(`screens/${id}`, { dashboard: home ?? (await change<Answers['POST dashboards']>('dashboards', { example: HOME })).id })
    // The page of the screen asks both again, and says what is wrong.
    const opened = isConnecting && await connect(id).catch(() => null)
    void go(`screens/${id}${opened === 'blocked' ? BLOCKED : ''}`, true)
  }
  const number = '[&_label]:sr-only w-26'
  return (
    <Page title="Add a screen" back={{ label: 'Screens', href: './' }}>
      <div className="grid items-start gap-x-14 gap-y-7.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <Form<Filled> submit={isConnecting ? 'Connect' : 'Add'} values={usual} onChange={fill} onSubmit={add} className="max-w-none flex-row flex-wrap items-start gap-3 [&>:not(:nth-last-child(-n+2))]:basis-full">
          <div>
            <List label="Which screen">
              {strangers.length > 0 && <Kind value={NEAR} title="TRMNL on your network" hint={hintOf(trmnl)} isTried={trmnl.isTried} {...kinds} />}
              {(isAll ? hardware : hardware.slice(0, FEW)).map((one) => <Kind key={one.model} value={one.model} title={one.name} hint={hintOf(one)} isTried={one.isTried} {...kinds} />)}
              <Kind value={OTHER} title="Another screen" hint="Any size" isTried={false} {...kinds} />
            </List>
            {!isAll && chosen !== OTHER && <Button label="Show more screens" intent="quiet" onClick={() => showAll(true)} className="mt-2 -ml-2.5" />}
          </div>
          {chosen === OTHER && (
            <div className="flex flex-col gap-3.5 pb-2">
              <div className="flex items-start justify-between gap-4"><span className="pt-2">Pixels</span><span className="flex items-start gap-2"><Field name="across" label="Pixels wide" type="number" min={200} max={4000} className={number} /><span className="pt-2">×</span><Field name="down" label="Pixels high" type="number" min={200} max={4000} className={number} /></span></div>
              <div className="flex items-start justify-between gap-4"><span className="pt-2">Inches</span><Field name="inches" label="Inches" type="number" min={2} max={60} className={number} /></div>
              <div className="flex items-start justify-between gap-4"><span className="pt-2">Greys</span><Field name="shades" label="Greys" type="segmented" options={['2', '4', '16']} className="[&>span]:sr-only" /></div>
              <Field name="touch" label="Touch" type="switch" className="**:font-normal" />
            </div>
          )}
          <Field name="name" label="Name" placeholder={room} optional maxLength={60} className="min-w-0 flex-1 [&_label]:sr-only" />
        </Form>
        <Drawing model={model} hasTouch={filled.touch === true} />
      </div>
    </Page>
  )
}
