'use client';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
export function Dialog({
  trigger,
  title,
  description,
  children,
  open,
  onOpenChange,
  busy = false,
}: {
  trigger?: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
  open?: boolean;
  busy?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const previous = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="dialog-overlay" />
        <DialogPrimitive.Content
          className="dialog-content"
          dir="rtl"
          aria-busy={busy}
          onOpenAutoFocus={(event) => {
            previous.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
            event.preventDefault();
            heading.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            if (previous.current?.isConnected && previous.current !== document.body) {
              event.preventDefault();
              previous.current.focus({ preventScroll: true });
            }
          }}
          onEscapeKeyDown={(e) => {
            if (busy || document.querySelector('.choice-menu')) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <header className="dialog-header">
            <div>
              <DialogPrimitive.Title ref={heading} tabIndex={-1}>
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="muted">
                {description}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="dialog-close" disabled={busy} aria-label="بستن">
              <X size={20} />
            </DialogPrimitive.Close>
          </header>
          <div className="dialog-body">{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
