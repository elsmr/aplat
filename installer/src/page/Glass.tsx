import { Screen } from '@elsmr/aplat-design'
import type { OnCable } from '../install.ts'
import type { Stage } from './view.ts'

const Face = ({ done }: { done: number | null }) => (
  <span className="absolute inset-0 grid place-items-center">
    {done === null ? <span className="mark size-[calc(var(--inch)*1.6)]" /> : <span className="text-[length:calc(var(--inch)*1.6)] leading-none font-medium tracking-tight tabular-nums">{Math.floor(done * 100)}%</span>}
  </span>
)

/** The screen on the cable, to scale. It fills with ink as far as the work is, and is all ink when it works. */
export const Glass = ({ device: { name, width, height, dpi, housing }, stage }: { device: OnCable, stage: Stage }) => {
  const done = stage.at === 'working' ? stage.done : null
  const ink = done ?? (stage.at === 'works' ? 1 : 0)
  return (
    <div aria-hidden className="@container">
      <Screen screen={{ name, pixels: [width, height], inches: Math.hypot(width, height) / dpi, housing }} within={['100cqw', '26rem']} picture={(
        <span className="relative block size-full">
          <Face done={done} />
          <span className="absolute inset-0 bg-(--kit-ink) text-(--kit-paper) transition-[clip-path] duration-200 ease-linear" style={{ clipPath: `inset(${100 - ink * 100}% 0 0)` }}><Face done={done} /></span>
        </span>
      )} />
    </div>
  )
}
