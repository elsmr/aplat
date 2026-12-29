import { Button, Section, State } from 'aplat-design'
import { useReport } from '../api.ts'
import { copy } from '../parts/Command.tsx'

const NAME = 'aplat-report.txt'
const PLACE = 'https://github.com/elsmr/aplat/issues/new?template=problem.yml'

/** One text for who helps when something does not work. It is all there to read, and nothing is sent. */
export function Report() {
  const report = useReport()
  return (
    <Section title="Report a problem">
      <p className="max-w-[62ch]">Make it go wrong once more, then copy this and <a href={PLACE} target="_blank" rel="noreferrer" className="link">describe it at GitHub</a>. Everybody can read it there. Names, addresses, keys and data of your home are not in it: “…” stands where one was.</p>
      <State query={report} what="report" lines={8}>
        {({ text }) => (
          <>
            <pre tabIndex={0} aria-label="The report" className="max-h-[45svh] w-full overflow-auto rounded-lg border bg-surface px-3.5 py-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{text}</pre>
            <div className="flex flex-wrap items-center gap-2">
              {/* A browser only has it over https or on the computer of Aplat. */}
              <Button label="Copy" icon="copy" intent="primary" onClick={() => copy(text)} done="Copied" />
              <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} download={NAME} className="link mx-2">Save it as a file</a>
              <Button label="Look again" intent="quiet" onClick={() => report.refetch()} />
            </div>
          </>
        )}
      </State>
    </Section>
  )
}
