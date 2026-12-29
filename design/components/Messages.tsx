import { Toast } from '@base-ui/react/toast'
import { XIcon } from 'lucide-react'
import { BareButton } from './Button.tsx'

const messages = Toast.createToastManager()

/** Shows a short message and announces it to screen readers. */
export const notify = (title: string, { body, action }: { body?: string; action?: { label: string; onClick: () => void } } = {}) => {
  messages.add({
    title,
    description: body,
    // Base UI hides messages with a high priority from screen readers while they can still take focus.
    priority: 'low',
    // Someone using a keyboard or screen reader needs time to reach the button.
    timeout: action ? 0 : 6000,
    ...(action && { actionProps: { children: action.label, onClick: action.onClick } }),
  })
}

const place = [
  'absolute right-0 bottom-0 z-[calc(1000-var(--toast-index))] h-(--height) w-full origin-bottom will-change-transform',
  '[--gap:0.75rem] [--height:var(--toast-frontmost-height,var(--toast-height))] [--offset-y:calc(var(--toast-offset-y)*-1+calc(var(--toast-index)*var(--gap)*-1)+var(--toast-swipe-movement-y))] [--peek:0.75rem] [--scale:calc(max(0,1-(var(--toast-index)*0.1)))] [--shrink:calc(1-var(--scale))]',
  '[transform:translateX(var(--toast-swipe-movement-x))_translateY(calc(var(--toast-swipe-movement-y)-(var(--toast-index)*var(--peek))-(var(--shrink)*var(--height))))_scale(var(--scale))] [transition:transform_500ms_cubic-bezier(0.22,1,0.36,1),opacity_500ms,height_150ms]',
  "after:absolute after:top-full after:left-0 after:h-[calc(var(--gap)+1px)] after:w-full after:content-['']",
  'data-expanded:h-(--toast-height) data-expanded:[transform:translateX(var(--toast-swipe-movement-x))_translateY(var(--offset-y))]',
  'data-limited:opacity-0 data-starting-style:[transform:translateY(150%)]',
  '[&[data-ending-style]:not([data-limited]):not([data-swipe-direction])]:[transform:translateY(150%)]',
  'data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-movement-y)+150%))]',
  'data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-movement-x)+150%))_translateY(var(--offset-y))]',
].join(' ')
const close = 'relative inline-flex size-(--option-h) shrink-0 items-center justify-center rounded-md text-muted-foreground transition-all after:absolute after:-inset-2 hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px [&_svg]:size-4'

const All = () => Toast.useToastManager().toasts.map((one) => (
  <Toast.Root key={one.id} toast={one} data-slot="toast" className={`${place} pointer-events-auto rounded-xl border bg-popover text-popover-foreground shadow-lg select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50`}>
    <Toast.Content className="flex h-full items-center gap-3 overflow-hidden p-4 transition-opacity duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] data-behind:opacity-0 data-expanded:opacity-100">
      <div className="min-w-0 flex-1"><Toast.Title className="text-sm font-medium" /><Toast.Description className="text-sm text-muted-foreground" /></div>
      {one.actionProps && <Toast.Action render={<BareButton label={String(one.actionProps.children)} />} />}
      <Toast.Close data-slot="toast-close" aria-label="Close toast" className={close}><XIcon aria-hidden /></Toast.Close>
    </Toast.Content>
  </Toast.Root>
))
/** Where messages appear. App has it once. */
export const Messages = () => (
  <Toast.Provider toastManager={messages}>
    <Toast.Portal>
      <Toast.Viewport className="pointer-events-none fixed inset-x-4 bottom-4 z-50 mx-auto w-auto max-w-sm outline-none sm:right-4 sm:left-auto sm:mx-0 sm:w-full"><All /></Toast.Viewport>
    </Toast.Portal>
  </Toast.Provider>
)
