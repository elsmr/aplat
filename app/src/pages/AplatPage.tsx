import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Field, Form, Page, Section, Status } from 'aplat-design'
import { ask, nextStart, putBack, useAplat, useNewest } from '../api.ts'
import { Command } from '../parts/Command.tsx'
import { listOf, when } from '../words.ts'
import type { Answers } from '../words.ts'

type Taken = Answers['POST copy']

const RELEASES = 'https://github.com/elsmr/aplat/releases/tag/v'
/** Of a container, because only an image has a version. */
const UPDATE = 'docker compose pull && docker compose up -d'
/** Aplat never updates itself: it says that it can, and how. */
function Versions({ own, newest, asks }: Answers['GET newest']) {
  const client = useQueryClient()
  const choose = async ({ asks }: { asks: boolean }) => client.setQueryData(['newest'], await ask<Answers['GET newest']>('newest', { asks }))
  return (
    <Section title={newest ? `Aplat ${newest} is there` : 'New versions'}>
      {newest && (
        <>
          <p className="max-w-[62ch]">You have {own}. <a href={RELEASES + newest} target="_blank" rel="noreferrer" className="link">What is new</a></p>
          <p className="max-w-[62ch]">Save a copy below, and then type this in the folder with compose.yml. Nothing gets lost: your settings and dashboards are kept apart from the program.</p>
          <Command text={UPDATE} />
        </>
      )}
      {!newest && <p>{own ? `You have ${own}.` : 'Somebody built this Aplat, so it has no number and does not look for a newer one.'}</p>}
      {own && <Form<{ asks: boolean }> autosave values={{ asks }} onSubmit={choose} className="max-w-[62ch]"><Field name="asks" type="switch" label="Tell me when there is a new version" hint="At most once a day, while you have Aplat open, it asks GitHub for the number of the newest one. It says nothing about your home, but GitHub sees your internet address." /></Form>}
    </Section>
  )
}

const Save = () => (
  <Section title="Save a copy">
    <div className="flex max-w-[62ch] flex-col gap-3">
      <p>One file with everything: your screens, your dashboards with all their versions, and what you connected.</p>
      <p><b className="font-medium">Your keys and passwords are in it.</b> Whoever has this file can open your home, so keep it where only you can get it.</p>
    </div>
    <Button label="Save a copy" intent="primary" onClick={() => location.assign('/api/copy')} />
  </Section>
)

function PutBack({ startedAt }: { startedAt: string }) {
  const [copy, choose] = useState<File>()
  const [taken, setTaken] = useState<Taken>()
  const put = async () => {
    const next = await putBack(copy!)
    setTaken(next)
    if (next.restarts) void nextStart(startedAt).then(() => { if (!next.broken.length) location.assign('/') })
  }
  return (
    <Section title="Put back a copy">
      {taken ? (
        <>
          <Status className="text-base text-foreground">{taken.restarts ? 'Aplat starts again with the copy. That takes a moment.' : 'The copy is ready. Stop Aplat and start it again, then it has everything of the copy.'}</Status>
          {taken.broken.length > 0 && <Status tone="danger">{`These came along, but cannot be shown: ${listOf(taken.broken)}.`}</Status>}
          {taken.restarts && taken.broken.length > 0 && <Button label="Go to your screens" onClick={() => location.assign('/')} />}
        </>
      ) : (
        <>
          <p className="max-w-[62ch]"><b className="font-medium">Stop the old one first.</b> Two Aplats with the same copy have the same screens, and each screen only listens to one.</p>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">A file that ends in .copy<input type="file" accept=".copy" onChange={({ target }) => choose(target.files?.[0])} className="text-base text-foreground file:mr-3 file:rounded-lg file:border file:bg-surface file:px-3.5 file:py-2.5 file:font-medium" /></label>
          {copy && <Button label="Put it back" confirm="The copy takes the place of everything that this Aplat has now. What is here goes to a folder beside it." onClick={put} />}
        </>
      )}
    </Section>
  )
}

const FROM: Readonly<Record<string, string>> = { 'before-copy': 'before you put back a copy' }
/** Someone who gives the computer away, or makes a copy of the folder, has to know that these are there. */
const Before = ({ before }: Pick<Answers['GET aplat'], 'before'>) => (
  <Section title="From before">
    <p className="max-w-[62ch]">These folders are beside the settings of Aplat, for when something went wrong. Your keys are in them too. You can delete them once all is well.</p>
    <ul>{before.map(({ folder, at }) => <li key={folder} className="border-b py-2.5 leading-snug"><p className="font-medium">{folder}</p><p className="text-[0.94em] text-muted-foreground">Everything from {FROM[folder] ?? 'before an update'}, {when(at)}</p></li>)}</ul>
  </Section>
)

/** What is about Aplat itself, and not about one screen or dashboard. */
export function AplatPage() {
  const [about, versions] = [useAplat().data, useNewest().data]
  return (
    <Page title="Copies and updates" className="gap-10 md:gap-13 md:pt-4.5 md:pb-7 [&>*]:max-w-3xl">
      {versions?.newest && <Versions {...versions} />}
      <Save />
      {about && <PutBack startedAt={about.startedAt} />}
      {about && about.before.length > 0 && <Before before={about.before} />}
      {versions && !versions.newest && <Versions {...versions} />}
    </Page>
  )
}
