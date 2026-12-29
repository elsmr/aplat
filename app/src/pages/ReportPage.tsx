import { Button, Page, Section, State } from 'aplat-design'
import { useReport } from '../api.ts'

const NAME = 'aplat-report.txt'
const PLACE = 'https://github.com/elsmr/aplat/issues/new?template=problem.yml'

/** One text for who helps when something does not work. It is all there to read, and nothing is sent. */
export function ReportPage() {
  const report = useReport()
  return (
    <Page title="Something does not work" body="This is what somebody who helps has to know. Read it first: names, addresses, keys and data of your home are not in it, and “…” stands where one was. Nothing is sent from here." back={{ label: 'Screens', href: '/' }} className="gap-8 md:pt-4.5 md:pb-7 [&>*]:max-w-4xl">
      <State query={report} what="report" lines={8}>
        {({ text }) => (
          <>
            <pre tabIndex={0} aria-label="The report" className="max-h-[55svh] w-full overflow-auto rounded-lg border bg-surface px-3.5 py-3 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{text}</pre>
            <div className="flex flex-wrap items-center gap-x-5.5 gap-y-3">
              <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} download={NAME} className="link">Save it as a file</a>
              {/* A browser only has it over https or on the computer of Aplat. */}
              {'clipboard' in navigator && <Button label="Copy" onClick={() => navigator.clipboard.writeText(text)} done="Copied" />}
              <Button label="Look again" intent="quiet" onClick={() => report.refetch()} />
            </div>
          </>
        )}
      </State>
      <Section title="What now?">
        <ol className="ml-5 max-w-[62ch] list-decimal space-y-1.5">
          <li>Make it go wrong once more, and come back here soon: Aplat keeps only its last 200 lines, and none from before it started.</li>
          <li><a href={PLACE} target="_blank" rel="noreferrer" className="link">Describe it at GitHub</a> and put the report there. Everybody can read what you write, so leave out names yourself, also in pictures.</li>
        </ol>
      </Section>
    </Page>
  )
}
