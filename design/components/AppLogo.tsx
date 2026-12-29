import { cn } from 'cn'

/** The logo of an app that brings data, in the colour of the text around it. `src` is an SVG file. Give it a `name` where that is not written beside it. */
export const AppLogo = ({ src, name, className }: { src: string; name?: string; className?: string }) => (
  <span {...(name ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true })} style={{ mask: `url("${src}") center / contain no-repeat` }} className={cn('block size-7.5 shrink-0 bg-current', className)} />
)
