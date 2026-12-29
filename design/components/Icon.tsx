import { cn } from 'cn'
import { Archive, ArrowLeft, BatteryMedium, Bot, Bug, Check, Copy, Download, Ellipsis, FolderUp, GitBranch, Hammer, Monitor, Package, Plus, Shield, SlidersHorizontal, Smartphone, Sun, Trash2, X } from 'lucide-react'

/** By what they say and not by what they look like, so that one thing has one icon everywhere. */
const icons = {
  about: Package, access: Shield, add: Plus, agent: Bot, appearance: Sun, back: ArrowLeft, backup: Archive, battery: BatteryMedium, build: Hammer, chosen: Check, configure: SlidersHorizontal, copy: Copy, delete: Trash2, download: Download,
  file: FolderUp, from: GitBranch, more: Ellipsis, phone: Smartphone, problem: Bug, screen: Monitor, takeOff: X,
}
export type IconName = keyof typeof icons
/** A small drawing beside words. It says nothing to a screen reader, so the words have to be there. */
export const Icon = ({ name, className }: { name: IconName; className?: string }) => {
  const Drawing = icons[name]
  return <Drawing aria-hidden className={cn('size-4.5 shrink-0', className)} />
}
