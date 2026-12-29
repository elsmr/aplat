import { useState } from 'react'
import { Button, Page, Section, Status } from 'aplat-design'
import { nextStart, putBack, useAplat } from '../api.ts'
import { listOf, when } from '../words.ts'
import type { Answers } from '../words.ts'

type Taken = Answers['POST copy']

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
  const about = useAplat().data
  return (
    <Page title="This Aplat" className="gap-10 md:gap-13 md:pt-4.5 md:pb-7 [&>*]:max-w-3xl">
      <Save />
      {about && <PutBack startedAt={about.startedAt} />}
      {about && about.before.length > 0 && <Before before={about.before} />}
    </Page>
  )
}
