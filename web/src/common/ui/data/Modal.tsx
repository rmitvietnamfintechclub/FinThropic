"use client";

import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import { WhileOpen } from "@/common/ui/WhileOpen";
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from "./styles";

/** A dialog box: focus stays inside, and returns when it closes. */
export function Modal({
  open,
  title,
  description,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/40 motion-backdrop" />
        <Dialog.Popup className="motion-pop fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100svh-2rem)] w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-3xl border border-neutral-200 bg-surface p-6 text-ink shadow-2xl">
          <WhileOpen open={open}>
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            {description ? (
              <Dialog.Description className="text-sm leading-6 [overflow-wrap:anywhere] text-ink-muted">
                {description}
              </Dialog.Description>
            ) : null}
            {children}
          </WhileOpen>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface Confirmation {
  title: string;
  description: string;
  /** What the button says: the action, such as "Delete document". */
  action: string;
  destructive?: boolean;
  run: () => Promise<void>;
}

/** Asks before an action. Open while `request` is set. */
export function ConfirmDialog({
  request,
  busy,
  onCancel,
  onConfirm,
}: {
  request: Confirmation | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={request !== null}
      title={request?.title ?? ""}
      description={request?.description}
      onClose={() => {
        if (!busy) onCancel();
      }}
    >
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={request?.destructive ? DANGER_BUTTON : PRIMARY_BUTTON}
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? "Working…" : request?.action}
        </button>
      </div>
    </Modal>
  );
}
