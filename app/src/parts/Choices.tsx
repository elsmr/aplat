import { Field, Form } from 'aplat-design'
import { useChange, useChoices } from '../api.ts'
import type { Choice, Picked } from '../words.ts'

const LONGEST_SIDE = 1872
const MOST_PICTURES = 12
const nameOfFile = (name: string, i: number) => `photos/${name.toLowerCase().replace(/\.\w+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `photo-${i + 1}`}.jpg`
/** No screen has more pixels, and a page has to load them. */
const smaller = async (file: File) => {
  const image = await createImageBitmap(file).catch(() => { throw new Error(`"${file.name}" is not a picture that this browser can open.`) })
  const scale = Math.min(1, LONGEST_SIDE / Math.max(image.width, image.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) })
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { base64: canvas.toDataURL('image/jpeg', 0.88).split(',')[1] }
}

const asPicked = (value: unknown): Picked[] => (Array.isArray(value) ? value : value ? [value as Picked] : [])

const wordOf = (value: unknown): string => (typeof value === 'string' ? value : asPicked(value).map(({ name }) => name).join(', '))
/** For the list of what was asked. */
const saidOf = (choices: Record<string, Choice>, next: Record<string, unknown>) =>
  Object.entries(next).map(([name, value]) => (choices[name].files ? 'Other pictures' : `${choices[name].ask}: ${wordOf(value) || (choices[name].none ?? 'nothing')}`)).join('. ')

type Listed = { ask: string, none?: string, offers: readonly Picked[], ids: readonly string[], onChange: (next: readonly Picked[]) => unknown, isOpen: boolean, onOpen: (isOpen: boolean) => void }
/** Some of many. Where none is right too, only that is said until someone opens it. */
function Several({ ask, none, offers, ids, onChange, isOpen, onOpen }: Listed) {
  const chosen = offers.filter(({ id }) => ids.includes(id))
  const boxes = offers.map((one) => <label key={one.id} className="flex items-center gap-2"><input type="checkbox" checked={chosen.includes(one)} onChange={({ target }) => onChange(target.checked ? [...chosen, one] : chosen.filter((other) => other !== one))} className="size-4 accent-foreground" />{one.name}</label>)
  const list = 'flex max-h-60 flex-col gap-1 overflow-y-auto'
  if (!none) return <fieldset className={list}><legend className="text-xs text-muted-foreground">{ask}</legend>{boxes}</fieldset>
  return (
    <details open={isOpen} onToggle={({ currentTarget }) => { if (currentTarget.open !== isOpen) onOpen(currentTarget.open) }}>
      <summary className="cursor-pointer"><span className="font-medium">{ask}:</span> <span className="text-muted-foreground">{chosen.map(({ name }) => name).join(', ') || none}</span></summary>
      {isOpen && <fieldset aria-label={ask} className={`mt-1.5 ${list}`}>{boxes}</fieldset>}
    </details>
  )
}

/** What is different in each home: the page itself says what there is to choose. Each change is saved, and is a version. `open` is the list that someone opened, kept outside because a new version starts this again. */
export function Choices({ dashboard, version, open, onOpen }: { dashboard: string, version: string, open: string | null, onOpen: (name: string | null) => void }) {
  const change = useChange()
  const { data } = useChoices(dashboard, version)
  if (!data || !Object.keys(data.choices).length) return null
  const { choices, chosen, offers } = data
  const save = (next: Record<string, unknown>, files: Record<string, unknown> = {}) =>
    change(`dashboards/${dashboard}`, { version, keep: true, asked: saidOf(choices, next), files: { ...files, 'choices.json': JSON.stringify({ ...chosen, ...next }, null, 2) } })
  /** Things of an app count only when that app has them. The made-up one stands in until then. */
  const offered = (name: string) => offers[name] ?? []
  const valueOf = (name: string, { of, from, many }: Choice) => {
    const value = chosen[name]
    if (of || !from) return value
    const ids = asPicked(value).map(({ id }) => id).filter((id) => offered(name).some((one) => one.id === id))
    return many ? '' : ids[0] ?? ''
  }
  const all = Object.entries(choices)
  const simple = all.filter(([, { files, many }]) => !files && !many)
  const filled = Object.fromEntries(simple.map(([name, choice]) => [name, valueOf(name, choice)])) as Record<string, string>
  return (
    <div className="flex w-full flex-col gap-3">
      {simple.length > 0 && (
        <Form autosave values={filled} onSubmit={(values: Record<string, string>) => save(Object.fromEntries(simple.filter(([name]) => values[name] && values[name] !== filled[name]).map(([name, { from }]) => [name, from ? offered(name).find(({ id }) => id === values[name]) : values[name]])))} className="gap-3">
          {simple.map(([name, { ask, of, from }]) => (from && !offered(name).length
            ? <p key={name} className="text-sm text-muted-foreground">{ask}: made up, until its app is connected</p>
            : <Field key={name} name={name} label={ask} {...(from ? { type: 'select', options: offered(name).map(({ id, name }) => ({ value: id, label: name })) } : of && of.join('').length < 34 ? { type: 'segmented', options: of } : of ? { type: 'select', options: of } : { type: 'text', maxLength: 200 })} />))}
        </Form>
      )}
      {all.filter(([name, { many }]) => many && offered(name).length > 0).map(([name, { ask, none }]) => (
        <Several key={name} ask={ask} none={none} offers={offered(name)} ids={asPicked(chosen[name]).map(({ id }) => id)} onChange={(next) => save({ [name]: next })} isOpen={open === name} onOpen={(isOpen) => onOpen(isOpen ? name : null)} />
      ))}
      {all.filter(([, { files }]) => files).map(([name, { ask }]) => <Pictures key={name} label={ask} files={(chosen[name] as string[] | undefined) ?? []} onSave={(next, files) => save({ [name]: next }, files)} />)}
    </div>
  )
}

function Pictures({ label, files, onSave }: { label: string, files: readonly string[], onSave: (names: string[], files: Record<string, unknown>) => Promise<unknown> }) {
  const add = async (chosen: File[]) => {
    const made = await Promise.all(chosen.map(async (file, i) => [nameOfFile(file.name, i), await smaller(file)] as const))
    await onSave([...new Set([...files, ...made.map(([name]) => name)])].slice(0, MOST_PICTURES), Object.fromEntries(made))
  }
  return (
    <Form<{ pictures: string }> submit="Add them" done="Your pictures are on it" onSubmit={async () => { const input = document.querySelector<HTMLInputElement>('#own-pictures'); if (!input?.files?.length) throw new Error('Choose some pictures first.'); await add([...input.files]); input.value = '' }} className="gap-2">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">{label}<input id="own-pictures" type="file" accept="image/*" multiple className="text-sm text-foreground file:mr-3 file:rounded-lg file:border file:bg-surface file:px-3 file:py-2 file:font-medium" /></label>
      {files.length > 0 && <p className="text-sm text-muted-foreground">{files.length === 1 ? 'One of yours is on it' : `${files.length} of yours are on it`}</p>}
    </Form>
  )
}
