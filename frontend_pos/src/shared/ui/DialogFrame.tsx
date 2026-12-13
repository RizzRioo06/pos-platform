import * as Dialog from "@radix-ui/react-dialog";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { Button } from "./Button";
import { cn } from "./utils";

export function DialogFrame({
  open,
  title,
  description,
  onClose,
  busy = false,
  closeLabel = "Close dialog",
  initialFocus,
  children,
  footer,
  className,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  onClose: () => void;
  busy?: boolean;
  closeLabel?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const returnFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (open)
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="ui-dialog-overlay" />
        <Dialog.Content
          className={cn("ui-dialog", className)}
          aria-label={title}
          aria-modal="true"
          aria-busy={busy}
          {...(!description ? { "aria-describedby": undefined } : {})}
          onPointerDownOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onOpenAutoFocus={(event) => {
            if (initialFocus?.current && !initialFocus.current.matches(":disabled")) {
              event.preventDefault();
              initialFocus.current.focus();
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (returnFocus.current?.isConnected) returnFocus.current.focus();
          }}
        >
          <div className="ui-dialog-header">
            <div className="min-w-0">
              <Dialog.Title className="ui-dialog-title">{title}</Dialog.Title>
              {description && (
                <Dialog.Description className="ui-field-description mt-2">
                  {description}
                </Dialog.Description>
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              disabled={busy}
              onClick={onClose}
              aria-label={closeLabel}
              className="shrink-0 -mr-2 -mt-2"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          {children && <div className="ui-dialog-body">{children}</div>}
          {footer && <div className="ui-dialog-footer">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
