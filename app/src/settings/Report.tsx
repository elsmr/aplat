import { useState } from 'react'
import { Bone, Button, Section, State } from '@elsmr/aplat-design'
import { useReport } from '../api.ts'
import { issueFor } from '../words.ts'

/** Opens an issue at GitHub that is filled in. Aplat itself sends nothing. */
export function Report() {
  const report = useReport()
  const [what, setWhat] = useState('')
  const [hasLog, setLog] = useState(false)
  return (
    <Section title="Report a problem">
      <p className="max-w-[62ch]">This opens a new issue on GitHub, filled in for you. You read it and send it there.</p>
      <State query={report} what="report" like={<div className="flex flex-col gap-4"><div className="flex flex-col gap-3 pt-1"><Bone className="h-3 w-28" /><Bone className="h-24 w-full rounded-lg" /></div><Bone className="h-4.5 w-28" /><Bone className="h-(--control-h) w-44" /></div>}>
        {({ about, log }) => {
          const { address, isWhole } = issueFor({ what: what.trim(), about, log: hasLog ? log : null })
          return (
            <>
              <label className="flex flex-col gap-1.5"><span className="text-xs text-muted-foreground">What went wrong?</span><textarea rows={3} maxLength={500} value={what} onChange={({ target }) => setWhat(target.value)} placeholder="The screen stays white after…" className="w-full rounded-lg border border-input bg-surface px-3 py-2.25 placeholder:text-muted-foreground" /></label>
              <label className="flex items-center gap-2.5 self-start"><input type="checkbox" checked={hasLog} onChange={({ target }) => setLog(target.checked)} className="size-4.5 accent-foreground" />Include logs</label>
              {hasLog && (
                <>
                  <pre tabIndex={0} aria-label="The log" className="max-h-60 w-full overflow-auto rounded-lg border bg-surface px-3.5 py-3 font-mono text-xs">{log}</pre>
                  <p className="max-w-[62ch] text-xs text-muted-foreground">Everybody can read an issue on GitHub. Names from your home can be in the logs.{!isWhole && <> Only the newest lines fit. <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(log)}`} download="aplat.log" className="link">Save all of it</a> and drop the file in the issue.</>}</p>
                </>
              )}
              <Button label="Open on GitHub" icon="source" intent="primary" href={address} />
            </>
          )
        }}
      </State>
    </Section>
  )
}
