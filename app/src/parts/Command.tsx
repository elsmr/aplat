import type { ReactNode } from 'react'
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

/** The sign of the focus is white on it, also on a light page. */
const box = 'rounded-xl bg-(--kit-code) py-1.5 pr-1.5 pl-4 font-mono text-xs text-white [--kit-focus:#fff]'
/** What a command is about. Behind it comes what it does. */
const NOUNS = ['dashboard', 'screen', 'connection']
/** A command of ours in the colours of what each word is: the program, what it is about, what it does, and options. */
const Coloured = ({ command }: { command: string }) => {
  const words = command.split(' ')
  const verb = words[0] !== 'aplat' ? -1 : NOUNS.includes(words[1]) ? 2 : 1
  const colourOf = (word: string, i: number) => (i === 0 ? 'font-bold' : word.startsWith('--') ? 'text-(--kit-code-other)' : i === verb ? 'text-(--kit-code-verb)' : i < verb ? 'text-(--kit-code-noun)' : undefined)
  return words.map((word, i) => <span key={`${i} ${word}`}>{i > 0 && ' '}<span className={colourOf(word, i)}>{word}</span></span>)
}
/** The same in a text for somebody else. */
export const Inline = ({ command }: { command: string }) => <span className="text-white"><Coloured command={command} /></span>
const Copy = ({ name, text }: { name: string, text: string }) => <Button label="Copy" icon="copy" iconOnly name={name} intent="quiet" done="Copied" onClick={() => copy(text)} className="self-start hover:bg-white/15" />
const Row = ({ command, note }: { command: string, note?: string }) => (
  <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
    <code className="overflow-x-auto whitespace-nowrap"><span aria-hidden className="mr-2.5 text-white/60 select-none">$</span><Coloured command={command} /></code><Copy name={command} text={command} />
    {note && <p className="col-span-full -mt-1 pb-2 font-sans text-white/70">{note}</p>}
  </div>
)
/** What someone types in a terminal, each line with a way to copy it. */
export const Terminal = ({ lines }: { lines: readonly { command: string, note?: string }[] }) => <div className={box}>{lines.map((line) => <Row key={line.command} {...line} />)}</div>
/** Words to give to somebody else. Without a `text` they are not whole yet, and cannot be copied. */
export const Words = ({ name, text, children }: { name: string, text: string | null, children: ReactNode }) => (
  <div className={`${box} grid grid-cols-[minmax(0,1fr)_auto] gap-x-2`}><p className="py-2.5 whitespace-pre-wrap text-white/80 wrap-anywhere **:[b]:font-normal **:[b]:text-(--kit-code-other)">{children}</p>{text !== null && <Copy name={name} text={text} />}</div>
)
