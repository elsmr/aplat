import type { CSSProperties } from 'react'
import { cn } from 'cn'

/** A grey shape in the place of something that loads. A State shows it only after a while, elsewhere it needs `loading-in` around it. */
export const Bone = ({ className, style }: { className?: string; style?: CSSProperties }) => <span aria-hidden style={style} className={cn('block animate-pulse rounded-md bg-(--kit-soft-pressed)', className)} />
/** Of words, so that lines below each other are not equally long. */
export const wide = (i: number) => ['w-40', 'w-28', 'w-34'][i % 3]
