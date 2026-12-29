import { cn } from 'cn'
import { Archive, ArrowLeft, BatteryMedium, Bot, Bug, CalendarClock, Check, Copy, Cpu, Download, Ellipsis, FolderUp, GitBranch, GripVertical, Hammer, Mic, Monitor, Package, Plus, RefreshCw, RotateCw, Shield, SlidersHorizontal, Smartphone, Sun, Thermometer, Trash2, Wifi, X } from 'lucide-react'

/** By what they say and not by what they look like, so that one thing has one icon everywhere. */
const icons = {
  about: Package, access: Shield, add: Plus, agent: Bot, appearance: Sun, back: ArrowLeft, backup: Archive, battery: BatteryMedium, build: Hammer, chosen: Check, configure: SlidersHorizontal, copy: Copy, delete: Trash2, device: Cpu, download: Download, drag: GripVertical,
  file: FolderUp, from: GitBranch, microphone: Mic, more: Ellipsis, phone: Smartphone, problem: Bug, schedule: CalendarClock, screen: Monitor, takeOff: X, temperature: Thermometer, turn: RotateCw, version: RefreshCw, wifi: Wifi,
}
export type IconName = keyof typeof icons
/** A small drawing beside words. It says nothing to a screen reader, so the words have to be there. */
export const Icon = ({ name, className }: { name: IconName; className?: string }) => {
  const Drawing = icons[name]
  return <Drawing aria-hidden className={cn('size-4.5 shrink-0', className)} />
}
