import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Alert, Button, Page, Section, State } from 'aplat-design'
import { useParams } from 'wouter'
import { ask, useDashboards } from '../api.ts'
import { foundOnce, listOf } from '../words.ts'
import type { Found } from '../words.ts'

type Held = { folder: null, found: Found[], missing: string[], left: string[], unchecked: string[] }
type Made = { folder: string, left: string[], unchecked: string[], goes: string[], texts: string[], words: string[], seen: { screen: string, picture: string }[] }
/** Other words for what is private, and what may go all the same. */
type Answers = { replace: Record<string, string>, keep: string[] }
const calm = 'gap-8 md:pt-4.5 [&>*]:max-w-3xl'

/** What is still of this home. Each gets another word in the folder, or may go. */
function Private({ held: { found, missing }, answers, onAnswer }: { held: Held, answers: Answers, onAnswer: (answers: Answers) => void }) {
  const [next, change] = useState(answers)
  const all = foundOnce(found)
  const [open, never] = [all.filter(({ canStay }) => canStay), all.filter(({ canStay }) => !canStay)]
  const row = ({ text, why, where }: (typeof all)[number]) => <span className="min-w-0 flex-1"><span className="block font-medium break-words">{text}</span><span className="block text-[0.94em] text-muted-foreground">It {why}. In {listOf(where)}</span></span>
  return (
    <>
      {never.length > 0 && <Section title="This never goes" body="Change the dashboard first, or ask your agent to. Then come back."><ul className="flex flex-col gap-3">{never.map((one) => <li key={one.text}>{row(one)}</li>)}</ul></Section>}
      {missing.length > 0 && <Alert title="It has no made-up data yet" body={`Nobody can see it before they connect their apps. Ask your agent for examples of: ${listOf(missing)}.`} />}
      {open.length > 0 && (
        <Section title="This is of your home" body="Give it another word for the others, or say that it may go. Your own dashboard stays as it is.">
          <ul className="flex flex-col">
            {open.map((one) => (
              <li key={one.text} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b py-3">
                {row(one)}
                <input aria-label={`Another word for ${one.text}`} placeholder="Another word" value={next.replace[one.text] ?? ''} disabled={next.keep.includes(one.text)} maxLength={100} onChange={({ target }) => change({ ...next, replace: { ...next.replace, [one.text]: target.value } })} className="h-(--control-h) w-44 rounded-lg border bg-surface px-2.5 disabled:opacity-50" />
                <label className="flex items-center gap-2"><input type="checkbox" checked={next.keep.includes(one.text)} onChange={({ target }) => change({ ...next, keep: target.checked ? [...next.keep, one.text] : next.keep.filter((other) => other !== one.text) })} className="size-4 accent-foreground" />This may go</label>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Button label="Look again" intent="primary" onClick={() => onAnswer({ keep: next.keep, replace: Object.fromEntries(Object.entries(next.replace).filter(([text, word]) => word.trim() && !next.keep.includes(text))) })} />
    </>
  )
}

/** A folder that is ready, with all that a person has to read before it goes. */
function Ready({ id, made: { goes, left, texts, unchecked, words, seen } }: { id: string, made: Made }) {
  return (
    <>
      <img src={`data:image/png;base64,${seen[0].picture}`} alt="What others see, with made-up data" className="w-full max-w-xl rounded-sm ring-1 ring-border" />
      {texts.length > 0 && <Section title="Is any of this true?" body="These are the texts of its made-up data. If one is true, change it in the dashboard first. Look at the numbers too: Aplat does not list those."><p className="max-h-60 overflow-y-auto text-[0.94em]">{texts.join(', ')}</p></Section>}
      {unchecked.length > 0 && <p>Aplat could not compare this with your real data of: {listOf(unchecked)}. So look at that yourself.</p>}
      <Section title="What others are told"><ul className="ml-5 max-w-[62ch] list-disc space-y-1.5">{words.map((one) => <li key={one}>{one}</li>)}</ul></Section>
      <Section title="Put it in a repository">
        <ol className="ml-5 max-w-[62ch] list-decimal space-y-1.5">
          <li><a href={`/shared/folders/${id}.zip`} download className="link">Download the folder</a> and unpack it. In it: {listOf(goes)}, a text about it and a picture.</li>
          <li>Make a public repository, for example at <a href="https://github.com/new" target="_blank" rel="noreferrer" className="link">GitHub</a>, and drop the folder on its page. One repository can have many of these folders.</li>
          <li>Send others the address of that page.</li>
        </ol>
        <p className="text-muted-foreground">{left.length > 0 ? `Stays here: ${listOf(left)}, all versions and what you asked for.` : 'All versions and what you asked for stay here.'} Whatever is public can be copied, so it cannot be taken back.</p>
      </Section>
    </>
  )
}

/** Makes a folder of a dashboard for others. Nothing is sent. */
export function SharePage() {
  const { id } = useParams<{ id: string }>()
  const name = useDashboards().data?.find((one) => one.id === id)?.name ?? id
  const [answers, setAnswers] = useState<Answers>({ replace: {}, keep: [] })
  const looked = useQuery({ queryKey: ['share', id, answers], queryFn: () => ask<Held | Made>(`share/${id}`, answers), retry: false, networkMode: 'always', staleTime: Infinity, gcTime: 0 })
  return (
    <Page title={`Share ${name}`} body="Aplat makes a clean folder of it with made-up data, and looks for what is only of your home. Nothing is sent." back={{ label: name, href: `/dashboards/${id}` }} className={calm}>
      <State query={looked} what="dashboard">{(all) => (all.folder === null ? <Private key={looked.dataUpdatedAt} held={all} answers={answers} onAnswer={(next) => { if (JSON.stringify(next) === JSON.stringify(answers)) void looked.refetch(); else setAnswers(next) }} /> : <Ready id={id} made={all} />)}</State>
    </Page>
  )
}
