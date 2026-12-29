import { Button } from 'aplat-design'

/** Browsers have a clipboard only at https and on the computer of Aplat itself. Elsewhere the old way still works, from something selected. */
export const copy = async (text: string) => {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  const field = Object.assign(document.createElement('textarea'), { value: text, readOnly: true })
  field.style.cssText = 'position: fixed; opacity: 0'
  document.body.append(field)
  field.select()
  const isCopied = document.execCommand('copy')
  field.remove()
  if (!isCopied) throw new Error('Your browser does not copy here. Select the words yourself.')
}

/** Words or a command to take somewhere else. */
export const Command = ({ text }: { text: string }) => (
  <div className="flex w-full gap-2.5 max-md:flex-col">
    <code className="min-w-0 flex-1 rounded-lg border border-input bg-surface px-3.5 py-2.5 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{text}</code>
    <Button label="Copy" intent="primary" onClick={() => copy(text)} done="Copied" />
  </div>
)
