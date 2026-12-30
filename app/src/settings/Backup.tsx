import { useState } from 'react'
import { Button, List, Row, Section, Status } from '@elsmr/aplat-design'
import { ask, nextStart, putBack, useAplat } from '../api.ts'
import { listOf, when } from '../words.ts'
import type { Answers } from '../words.ts'

type Taken = Answers['POST copy']

function Restore() {
  const [file, choose] = useState<File>()
  const [taken, setTaken] = useState<Taken>()
  const restore = async () => {
    const { startedAt } = await ask<Answers['GET aplat']>('aplat')
    const next = await putBack(file!)
    setTaken(next)
    if (next.restarts) void nextStart(startedAt).then(() => { if (!next.broken.length) location.assign('./') })
  }
  return (
    <Section title="Restore">
      {taken ? (
        <>
          <Status className="text-base text-foreground">{taken.restarts ? 'Aplat starts again with the backup. That takes a moment.' : 'The backup is ready. Stop Aplat and start it again, then it has everything of the backup.'}</Status>
          {taken.broken.length > 0 && <Status tone="danger">{`These came along, but cannot be shown: ${listOf(taken.broken)}.`}</Status>}
          {taken.restarts && taken.broken.length > 0 && <Button label="Go to your screens" onClick={() => location.assign('./')} />}
        </>
      ) : (
        <>
          <p className="max-w-[62ch]">Takes the place of everything that is here now. <b className="font-medium">Is it of another Aplat? Stop that one first,</b> because a screen listens to only one.</p>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">A file that ends in .copy<input type="file" accept=".copy" onChange={({ target }) => choose(target.files?.[0])} className="text-base text-foreground file:mr-3 file:h-(--control-h) file:rounded-lg file:border file:border-input file:bg-transparent file:px-4 file:font-medium" /></label>
          {file && <Button label="Restore" confirm="The backup takes the place of everything that this Aplat has now. What is here goes to a folder beside it." onClick={restore} />}
        </>
      )}
    </Section>
  )
}

const FROM: Readonly<Record<string, string>> = { 'before-copy': 'before you restored a backup' }
/** Someone who gives the computer away, or makes a copy of the folder, has to know that these are there. */
const Before = ({ before }: Pick<Answers['GET aplat'], 'before'>) => (
  <Section title="From before" body="These folders are beside the settings of Aplat, for when something went wrong. Your keys are in them too. You can delete them once all is well.">
    <List>{before.map(({ folder, at }) => <Row key={folder} title={folder} note={`Everything from ${FROM[folder] ?? 'before an update'}, ${when(at)}`} />)}</List>
  </Section>
)

/** Everything in one file, and the way back. */
export function Backup() {
  const aplat = useAplat().data
  return (
    <div className="flex flex-col gap-8.5">
      <Section title="Backup">
        <p className="max-w-[62ch]">Your screens, dashboards and connections in one file. It has your keys in it, so keep it safe.</p>
        <Button label="Download a backup" icon="download" intent="primary" onClick={() => location.assign('api/copy')} />
      </Section>
      <Restore />
      {aplat && aplat.before.length > 0 && <Before before={aplat.before} />}
    </div>
  )
}
