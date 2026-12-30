import type { RefObject } from 'react'
import { AlertDialog } from '@base-ui/react/alert-dialog'
import { BareButton } from './Button.tsx'

type Props = { title: string; body?: string; /** Of the button that does it. */ label: string; isOpen: boolean; isBusy: boolean; onYes: () => void; onNo: () => void; /** Gets the focus back. */ returnTo: RefObject<HTMLElement | null> }
/** Asked before something is lost. A Button with `confirm` brings it. */
export const Question = ({ title, body, label, isOpen, isBusy, onYes, onNo, returnTo }: Props) => (
  <AlertDialog.Root open={isOpen} onOpenChange={(next) => { if (!next && !isBusy) onNo() }}>
    <AlertDialog.Portal>
      <AlertDialog.Backdrop className="fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
      <AlertDialog.Popup finalFocus={() => returnTo.current ?? true} className="fixed top-1/2 left-1/2 z-50 grid w-full max-w-xs -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-popover-foreground shadow-lg ring-1 ring-foreground/10 outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 sm:max-w-sm">
        <div className="grid gap-1.5 text-center sm:text-left">
          <AlertDialog.Title className="font-heading text-lg">{title}</AlertDialog.Title>
          {body && <AlertDialog.Description className="text-sm text-balance text-muted-foreground md:text-pretty">{body}</AlertDialog.Description>}
        </div>
        <div className="-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-[inherit] border-t bg-muted/50 p-4 sm:flex-row sm:justify-end">
          <AlertDialog.Close disabled={isBusy} render={<BareButton label="Cancel" />} />
          <BareButton intent="danger" label={label} busy={isBusy} onClick={onYes} />
        </div>
      </AlertDialog.Popup>
    </AlertDialog.Portal>
  </AlertDialog.Root>
)
