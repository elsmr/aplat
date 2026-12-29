import { cn } from 'cn'
import { AppLogo } from './AppLogo.tsx'
import { useRun } from './Button.tsx'

type Props = {
  title: string
  /** What someone would say to get it. */
  body: string
  picture: string
  /** The apps its data comes from. */
  needs: { name: string; logo: string }[]
  /** Starts a dashboard from it. */
  onClick: () => unknown
  /** The same as `moves` of the Screen that it becomes. */
  moves?: string
  className?: string
}
/** A dashboard to start from: what it looks like, what to say for it, and which apps it needs. */
export const ExampleCard = ({ title, body, picture, needs, onClick, moves, className }: Props) => {
  const { pending, run } = useRun()
  return (
    <button type="button" aria-busy={pending} onClick={() => run({ label: title, onClick })} className={cn('group flex w-full flex-col gap-3 rounded-md text-left outline-offset-8 outline-ring focus-visible:outline-3 aria-busy:opacity-50', className)}>
      <img src={picture} alt="" style={{ viewTransitionName: moves }} className="block h-auto w-full rounded-sm bg-poster-foreground ring-1 ring-border outline-offset-3 outline-foreground group-hover:outline-3" />
      <span className="flex items-center justify-between gap-3 font-medium">
        {title}
        <span className="flex gap-2">{needs.map(({ name, logo }) => <AppLogo key={name} name={name} src={logo} className="size-4.25" />)}</span>
      </span>
      <span className="text-[0.94em] text-pretty text-muted-foreground">{body}</span>
    </button>
  )
}
