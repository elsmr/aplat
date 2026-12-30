import { cn } from 'cn'
import { useRun } from './Button.tsx'
import { Icon } from './Icon.tsx'
import type { IconName } from './Icon.tsx'

type Props = { label: string; icon: IconName; /** For what everybody knows, where words would be too many. */ iconOnly?: boolean; /** What sort of files, as an input takes it. */ accept: string; /** Several at once. */ multiple?: boolean; onChoose: (files: File[]) => unknown }
/** Takes files from someone, at once. */
export const FileButton = ({ label, icon, iconOnly = false, accept, multiple = false, onChoose }: Props) => {
  const { pending, run } = useRun()
  return (
    <label title={iconOnly ? label : undefined} aria-busy={pending || undefined} className={cn('relative inline-flex h-(--control-h) shrink-0 items-center justify-center gap-2 rounded-lg border border-input text-sm font-medium whitespace-nowrap outline-offset-2 hover:bg-(--kit-selected) has-focus-visible:outline-2 aria-busy:opacity-50', iconOnly ? 'w-(--control-h)' : 'px-4')}>
      <Icon name={icon} />{!iconOnly && label}
      <input
        type="file" aria-label={label} accept={accept} multiple={multiple} disabled={pending} className="absolute inset-0 size-full cursor-pointer opacity-0"
        onChange={({ target }) => {
          const files = [...target.files ?? []]
          // Else the same file cannot be chosen again.
          target.value = ''
          if (files.length) void run({ label, onClick: () => onChoose(files) })
        }}
      />
    </label>
  )
}
