import { useRef } from "react";
import { Button } from "./Button";
import { DialogFrame } from "./DialogFrame";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isBusy?: boolean;
}

export const ConfirmDialog = ({
  open,
  title,
  description,
  confirmText = "Confirm",
  cancelText = "Cancel",
  onConfirm,
  onCancel,
  isBusy = false,
}: ConfirmDialogProps) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <DialogFrame
      open={open}
      title={title}
      description={description}
      onClose={onCancel}
      busy={isBusy}
      initialFocus={cancelRef}
      footer={
        <>
          <Button
            ref={cancelRef}
            variant="secondary"
            className="flex-1"
            onClick={onCancel}
            disabled={isBusy}
          >
            {cancelText}
          </Button>
          <Button variant="destructive" className="flex-1" onClick={onConfirm} busy={isBusy}>
            {isBusy ? "Working..." : confirmText}
          </Button>
        </>
      }
    />
  );
};
