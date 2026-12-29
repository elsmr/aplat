import { useRun } from './Button.tsx'
import { Icon } from './Icon.tsx'
import type { IconName } from './Icon.tsx'

/** Takes a file from someone, at once. */
export const FileButton = ({ label, icon, accept, onChoose }: { label: string; icon: IconName; accept: string; onChoose: (file: File) => unknown }) => {
  const { pending, run } = useRun()
  return (
    <label title={label} aria-busy={pending || undefined} className="relative grid size-(--control-h) shrink-0 place-items-center rounded-lg border border-input outline-offset-2 hover:bg-(--kit-selected) has-focus-visible:outline-2 aria-busy:opacity-50">
      <Icon name={icon} />
      <input
        type="file" aria-label={label} accept={accept} disabled={pending} className="absolute inset-0 size-full cursor-pointer opacity-0"
        onChange={({ target }) => { const file = target.files?.[0]; if (file) void run({ label, onClick: () => onChoose(file) }).then(() => { target.value = '' }) }}
      />
    </label>
  )
}
