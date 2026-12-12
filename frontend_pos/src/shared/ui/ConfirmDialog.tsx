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
  isBusy,
}: ConfirmDialogProps) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg">
        <h3 className="mb-2">{title}</h3>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
        <div className="mt-6 flex gap-2">
          <button
            type="button"
            className="flex-1 rounded-lg bg-muted px-4 py-2 text-foreground hover:bg-muted/80"
            onClick={onCancel}
            disabled={isBusy}
          >
            {cancelText}
          </button>
          <button
            type="button"
            className="flex-1 rounded-lg bg-destructive px-4 py-2 text-destructive-foreground hover:bg-destructive/90"
            onClick={onConfirm}
            disabled={isBusy}
          >
            {isBusy ? "Working..." : confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
