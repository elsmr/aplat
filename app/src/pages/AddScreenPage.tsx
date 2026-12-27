import { useState } from 'react'
import { Field, FieldRow, Form, Orientation, Screen, Segmented } from 'aplat-design'
import { columns, Stage, title } from 'aplat-design/designs/parts/pages'
import { cn, PageTitle } from 'etikit/behaviour'
import { useChange, useDrawing, useNear, useScreens } from '../api.ts'
import { hardware, shapeOf, triedOf } from '../hardware.ts'
import type { Hardware } from '../hardware.ts'
import { go } from '../moving.ts'

const OTHER = 'Another one'
const list = 'w-[calc(100%+1.75rem)] max-w-none -mx-3.5 flex-col bg-transparent ring-0 [&>label]:justify-between [&>label]:text-foreground [&>label]:hover:bg-subtle [&>label]:has-checked:bg-surface [&>label]:has-checked:text-foreground [&>label]:has-focus-visible:outline-ring! [&_span]:text-base [&_span]:text-muted-foreground'
const optionsOf = (all: readonly Hardware[]) => all.map(({ name, inches, path }) => ({ value: name, label: name, hint: `${inches} inch${path === 'cable' ? ', touch' : ''}` }))
const NEAR = 'trmnl'

const input = 'h-(--control-h) rounded-lg border bg-surface px-3 text-base outline-ring placeholder:text-muted-foreground placeholder:opacity-100'
const ROOMS = ['Kitchen', 'Hallway', 'Living room', 'Bedroom', 'Office']

type Filled = { across: number, down: number, inches: number, shades: string }
const usual = { across: 1200, down: 824, inches: 9.7, shades: '16' }

/** One name, and which screen it is. How it gets its page is on the page of the screen itself. */
export function AddScreenPage() {
  const change = useChange()
  const strangers = useNear().data?.strangers ?? []
  const taken = useScreens().data?.map((screen) => screen.name) ?? []
  const room = ROOMS.find((one) => !taken.includes(one)) ?? 'New screen'
  const [name, setName] = useState('')
  const [search, setSearch] = useState('')
  const [chosen, choose] = useState(location.search === '?near' ? NEAR : hardware[0].name)
  const [size, setSize] = useState<Partial<Filled>>(usual)
  const [isTurned, turn] = useState(false)
  const words = search.trim().toLowerCase()
  const found = hardware.filter(({ name, isPopular }) => (words ? name.toLowerCase().includes(words) : isPopular))
  const trmnl = hardware.find(({ model }) => model === 'trmnl')!
  const own: Hardware = { name: 'Your screen', pixels: [Math.max(200, size.across || 0), Math.max(200, size.down || 0)], inches: Math.max(2, size.inches || 0), shades: Number(size.shades ?? 16) as Hardware['shades'], model: 'other', path: 'browser' }
  const model = chosen === NEAR ? trmnl : hardware.find(({ name }) => name === chosen) ?? own
  const shape = shapeOf(model, isTurned)
  const picture = useDrawing(`_example.${shape.touch ? 'month' : 'time'}`, shape)
  const [across, down] = model.pixels
  const way = shape.width > shape.height ? 'landscape' : 'portrait'
  const pick = (name: string) => { choose(name); turn(false) }

  const add = async () => {
    const [width, height] = model.pixels
    const { id } = await change<{ id: string }>('screens', {
      name: name.trim() || room, model: model.model, ...(isTurned && { turn: 90 }), ...(model.model === 'other' && { size: { width, height, inches: model.inches, shades: model.shades } }), ...(chosen === NEAR && strangers[0] && { mac: strangers[0] }),
    })
    go(`/screens/${id}`, true)
  }
  return (
    <Stage title="Which screen?">
      <Form<Filled>
        submit="Add screen" values={usual} onChange={setSize} onSubmit={add}
        className={cn(columns, 'max-w-none md:grid-cols-[clamp(20rem,30vw,27rem)_minmax(0,1fr)_auto] md:grid-rows-[auto_1fr]')}
      >
        <div className="flex min-h-0 flex-col gap-4 md:row-span-2">
          <PageTitle className={title} />
          <input
            type="search" aria-label="Search screens" placeholder="Search screens" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }}
            className={cn(input, 'w-full shrink-0')}
          />
          <div className="-mx-3.5 min-h-0 overflow-x-hidden overflow-y-auto px-3.5 md:flex-1">
            {!words && strangers.length > 0 && <><h2 className="mb-1 text-base font-medium">On your network</h2><Segmented label="On your network" options={[{ value: NEAR, label: 'TRMNL', hint: '7.5 inch' }]} value={chosen} onChange={pick} className={list} /></>}
            {!words && strangers.length > 0 && <h2 className="mt-5 mb-1 text-base font-medium">Popular</h2>}
            <Segmented label="Screens" options={[...optionsOf(found), { value: OTHER, label: words && !found.length ? 'Not in the list? Add its size' : OTHER, hint: 'Any size' }]} value={chosen} onChange={pick} className={list} />
            {chosen === OTHER && (
              <div className="mt-3 flex flex-col gap-3.5 pb-1">
                <FieldRow className="grid-flow-col auto-cols-fr gap-x-3"><Field name="across" label="Pixels wide" type="number" min={200} max={4000} /><Field name="down" label="Pixels high" type="number" min={200} max={4000} /><Field name="inches" label="Inches" type="number" min={2} max={60} step={0.1} /></FieldRow>
                <Field name="shades" label="Shades of grey" type="segmented" options={['2', '4', '16']} />
              </div>
            )}
          </div>
        </div>
        <div className="@container md:col-span-2"><Screen screen={{ ...model, pixels: isTurned ? [down, across] : [across, down] }} picture={picture} moves="new" within={['100cqw', 'calc(var(--high) - 3rem)']} className="max-md:mx-auto" /></div>
        <div className="flex flex-col gap-3 self-start">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">Name<input value={name} onChange={(event) => setName(event.target.value)} placeholder={room} maxLength={60} autoComplete="off" className={cn(input, 'w-52 text-foreground')} /></label>
            <Orientation value={way} onChange={(next) => turn(next === (across > down ? 'portrait' : 'landscape'))} />
          </div>
          <p className="max-w-[52ch] text-pretty text-muted-foreground">{shape.touch ? 'You can press things on it.' : 'To look at: Aplat does not hear a touch on it.'} {triedOf(model.path)}</p>
        </div>
      </Form>
    </Stage>
  )
}
