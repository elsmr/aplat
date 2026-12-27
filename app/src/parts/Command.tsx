import { Button } from 'aplat-design'

/** Words or a command to take somewhere else. */
export const Command = ({ text }: { text: string }) => (
  <div className="flex w-full gap-2.5 max-md:flex-col">
    <code className="min-w-0 flex-1 rounded-lg border bg-surface px-3.5 py-2.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{text}</code>
    <Button label="Copy" intent="primary" onClick={() => navigator.clipboard.writeText(text)} done="Copied" />
  </div>
)
