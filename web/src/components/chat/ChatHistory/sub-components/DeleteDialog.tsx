import { Dialog } from "@base-ui/react/dialog";
import { WhileOpen } from "@/common/ui/WhileOpen";

const BUTTON =
  "min-h-11 cursor-pointer rounded-full px-5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-60 aria-disabled:cursor-default aria-disabled:opacity-60";

/** A destructive action is always confirmed. Focus stays inside, and returns on closing. */
export function DeleteDialog({
  title,
  deleting,
  onCancel,
  onConfirm,
  finalFocus,
}: {
  /** The conversation to delete, or null when the dialog is closed. */
  title: string | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  /** Where the focus goes when the dialog closes. */
  finalFocus: () => HTMLElement | true;
}) {
  return (
    <Dialog.Root open={title !== null} onOpenChange={(open) => !open && !deleting && onCancel()}>
      <Dialog.Portal>
        {/* Drawn also when nested in the history drawer, so the drawer is dimmed too. */}
        <Dialog.Backdrop forceRender className="fixed inset-0 z-50 bg-black/40 motion-backdrop" />
        <Dialog.Popup
          finalFocus={finalFocus}
          className="motion-pop fixed top-1/2 left-1/2 z-50 flex w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-3xl bg-surface p-6 text-ink shadow-2xl"
        >
          <WhileOpen open={title !== null}>
            <Dialog.Title className="text-lg font-semibold">Delete conversation?</Dialog.Title>
            <Dialog.Description className="text-sm leading-6 [overflow-wrap:anywhere] text-ink-muted">
              “{title}” will be removed from your history. This action cannot be undone.
            </Dialog.Description>
            <div className="mt-2 flex justify-end gap-2">
              <Dialog.Close disabled={deleting} className={`${BUTTON} border border-neutral-500`}>
                Cancel
              </Dialog.Close>
              {/* Not `disabled`: the pressed button keeps the focus while the delete runs. */}
              <button
                type="button"
                aria-disabled={deleting}
                onClick={() => {
                  if (!deleting) onConfirm();
                }}
                className={`${BUTTON} bg-red-700 text-white`}
              >
                {deleting ? "Deleting…" : "Delete"}
              </button>
            </div>
          </WhileOpen>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
