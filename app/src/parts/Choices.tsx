import { Field, Form, Icon, Section } from 'aplat-design'
import { useChange, useChoices } from '../api.ts'
import type { Choice, Picked } from '../words.ts'

const LONGEST_SIDE = 1872
const MOST_PICTURES = 12
/** Only this folder is of the home: no package has it, no update touches it, and it is never in a zip. Phones call every picture image.jpg, so each gets a name that is new. */
const nameOfFile = (name: string, i: number) => `own/${name.toLowerCase().replace(/\.\w+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'photo'}-${Date.now().toString(36)}${i}.jpg`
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

/** Some of many. Where none is right too, that is said until someone chooses. */
function Several({ ask, none, offers, ids, onChange }: { ask: string, none?: string, offers: readonly Picked[], ids: readonly string[], onChange: (next: readonly Picked[]) => unknown }) {
  const chosen = offers.filter(({ id }) => ids.includes(id))
  return (
    <details className="py-1.75">
      <summary className="flex min-h-10.5 cursor-pointer items-center justify-between gap-4">{ask}<span className="flex min-w-0 items-center gap-2 text-right"><span className="line-clamp-2">{chosen.map(({ name }) => name).join(', ') || none || 'Choose'}</span><Icon name="open" className="size-4 text-muted-foreground" /></span></summary>
      <fieldset aria-label={ask} className="flex max-h-60 flex-col gap-2 overflow-y-auto py-2">{offers.map((one) => <label key={one.id} className="flex items-center gap-2.5"><input type="checkbox" checked={chosen.includes(one)} onChange={({ target }) => onChange(target.checked ? [...chosen, one] : chosen.filter((other) => other !== one))} className="size-4.5 accent-foreground" />{one.name}</label>)}</fieldset>
    </details>
  )
}

/** What is different in each home: the page itself says what there is to choose. Each change is saved, counts on every screen, and is a version. */
export function Choices({ dashboard, version }: { dashboard: string, version: string }) {
  const change = useChange()
  const { data } = useChoices(dashboard, version)
  if (!data || !Object.keys(data.choices).length) return null
  const { choices, chosen, offers } = data
  const save = (next: Record<string, unknown>, files: Record<string, unknown> = {}) =>
    change(`dashboards/${dashboard}`, { version, asked: saidOf(choices, next), files: { ...files, 'choices.json': JSON.stringify({ ...chosen, ...next }, null, 2) } })
  /** Things of an app count only when that app has them. */
  const offered = (name: string) => offers[name] ?? []
  const valueOf = (name: string, { of, from }: Choice) => {
    const value = chosen[name]
    if (of || !from) return value ?? ''
    return asPicked(value).map(({ id }) => id).find((id) => offered(name).some((one) => one.id === id)) ?? ''
  }
  const all = Object.entries(choices)
  const simple = all.filter(([, { files, many }]) => !files && !many)
  const filled = Object.fromEntries(simple.map(([name, choice]) => [name, valueOf(name, choice)])) as Record<string, string>
  const saveSome = async (values: Record<string, string>) => {
    const next = simple.filter(([name]) => values[name] && values[name] !== filled[name])
    if (next.length) await save(Object.fromEntries(next.map(([name, { from }]) => [name, from ? offered(name).find(({ id }) => id === values[name]) : values[name]])))
  }
  return (
    <Section title="Choices" className="gap-2">
      <div className="flex flex-col">
        {all.filter(([name, { many }]) => many && offered(name).length > 0).map(([name, { ask, none }]) => (
          <Several key={name} ask={ask} none={none} offers={offered(name)} ids={asPicked(chosen[name]).map(({ id }) => id)} onChange={(next) => save({ [name]: next })} />
        ))}
        {simple.length > 0 && (
          <Form autosave rows values={filled} onSubmit={saveSome} className="max-w-none">
            {simple.map(([name, { ask, of, from }]) => (from && !offered(name).length
              ? <p key={name} className="flex min-h-14 items-center justify-between gap-4 py-1.75">{ask}<span className="text-right text-muted-foreground">Connect its app first</span></p>
              : <Field key={name} name={name} label={ask} {...(from ? { type: 'select', options: offered(name).map(({ id, name }) => ({ value: id, label: name })) } : of && of.join('').length < 28 ? { type: 'segmented', options: of } : of ? { type: 'select', options: of } : { type: 'text', maxLength: 200 })} />))}
          </Form>
        )}
        {all.filter(([, { files }]) => files).map(([name, { ask }]) => <Pictures key={name} label={ask} files={(chosen[name] as string[] | undefined) ?? []} onSave={(next, files) => save({ [name]: next }, files)} />)}
      </div>
    </Section>
  )
}

function Pictures({ label, files, onSave }: { label: string, files: readonly string[], onSave: (names: string[], files: Record<string, unknown>) => Promise<unknown> }) {
  const add = async (chosen: File[]) => {
    const made = await Promise.all(chosen.slice(0, Math.max(0, MOST_PICTURES - files.length)).map(async (file, i) => [nameOfFile(file.name, i), await smaller(file)] as const))
    if (!made.length) throw new Error(`There are ${MOST_PICTURES} on it, and that is the most.`)
    await onSave([...new Set([...files, ...made.map(([name]) => name)])], Object.fromEntries(made))
  }
  return (
    <Form<{ pictures: string }> submit="Add them" done="Your pictures are on it" onSubmit={async () => { const input = document.querySelector<HTMLInputElement>('#own-pictures'); if (!input?.files?.length) throw new Error('Choose some pictures first.'); await add([...input.files]); input.value = '' }} className="gap-2">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">{label}<input id="own-pictures" type="file" accept="image/*" multiple className="text-base text-foreground file:mr-3 file:h-(--control-h) file:rounded-lg file:border file:border-input file:bg-transparent file:px-4 file:font-medium" /></label>
      {files.length > 0 && <p className="text-sm text-muted-foreground">{files.length === 1 ? 'One of yours is on it' : `${files.length} of yours are on it`}</p>}
    </Form>
  )
}
