import { MonoButton } from './MonoButton.js';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
};

type MonoConfirmDialogProps = ConfirmOptions & {
  open: boolean;
  onResolve: (confirmed: boolean) => void;
};

type ConfirmController = {
  ask: (options: ConfirmOptions) => Promise<boolean>;
  dialog: ReactNode;
};

/**
 * A modal <dialog> rather than window.confirm, which can't carry the red
 * destructive accent. showModal still brings the top layer, a focus trap and
 * Escape to cancel. Cancel comes first so it takes the initial focus: Enter on
 * a dialog opened by mistake must never delete.
 */
const MonoConfirmDialog = ({
  confirmLabel = 'Delete',
  description,
  onResolve,
  open,
  title,
}: MonoConfirmDialogProps) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      aria-describedby={description ? descriptionId : undefined}
      aria-labelledby={titleId}
      className="mono-dialog"
      // Escape closes the dialog natively; treat that as Cancel.
      onClose={() => {
        if (open) onResolve(false);
      }}
      ref={ref}>
      <div className="mono-dialog__body">
        <h2 className="mono-dialog__title" id={titleId}>
          {title}
        </h2>
        {description ? (
          <p className="mono-dialog__description" id={descriptionId}>
            {description}
          </p>
        ) : null}
        <div className="mono-dialog__actions">
          <MonoButton onClick={() => onResolve(false)} size="compact">
            Cancel
          </MonoButton>
          <MonoButton className="mono-dialog__confirm" onClick={() => onResolve(true)} size="compact" tone="danger">
            {confirmLabel}
          </MonoButton>
        </div>
      </div>
    </dialog>
  );
};

/**
 * Awaited like window.confirm: render `dialog` once in the page, then
 * `await ask(...)` resolves true only when the user confirms.
 */
const useConfirm = (): ConfirmController => {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions>({ title: '' });
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    resolver.current?.(confirmed);
    resolver.current = null;
    setOpen(false);
  }, []);

  const ask = useCallback((next: ConfirmOptions) => {
    // A newer request supersedes a pending one, which counts as a cancel.
    resolver.current?.(false);
    setOptions(next);
    setOpen(true);
    return new Promise<boolean>(resolve => {
      resolver.current = resolve;
    });
  }, []);

  return { ask, dialog: <MonoConfirmDialog {...options} onResolve={settle} open={open} /> };
};

export { MonoConfirmDialog, useConfirm };
export type { ConfirmOptions };
