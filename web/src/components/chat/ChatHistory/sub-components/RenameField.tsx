import { useEffect, useId, useRef } from "react";
import { CONVERSATION_TITLE_MAX_LENGTH } from "@/contracts/conversations.dto";

/**
 * The title of one row, while it is being edited. Enter saves, Escape cancels, and leaving the
 * field saves. After Enter or Escape the focus goes back to the row's edit button.
 */
export function RenameField({
  id,
  title,
  detail,
  saving,
  onSave,
  onCancel,
}: {
  id: string;
  title: string;
  /** The date line under the title, kept so the row does not change height. */
  detail: string;
  saving: boolean;
  onSave: (title: string) => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const hint = useId();
  /** Set when the editing ends from the keyboard, so the blur that follows does nothing. */
  const ended = useRef(false);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
    // The sidebar and the drawer each have a list, so look only in this field's own one.
    const list = input.current?.closest("ul");
    // The edit button comes back when this field goes, which may be after a save finishes.
    return () => {
      if (!ended.current) return;
      requestAnimationFrame(() =>
        list?.querySelector<HTMLElement>(`[data-rename="${CSS.escape(id)}"]`)?.focus(),
      );
    };
  }, [id]);

  function finish(save: boolean) {
    ended.current = true;
    // Hold the focus on the row while the field goes. A focused element that disappears inside
    // the history drawer makes the drawer take the focus back to itself.
    input.current?.closest("li")?.focus();
    if (save) onSave(input.current?.value ?? "");
    else onCancel();
  }

  return (
    // The row itself becomes the field: same place, size and weight as the title, with only the
    // ink outline the app uses for focus.
    <div className="mr-1 min-w-0 flex-1 rounded-xl px-3 py-2 ring-2 ring-ink">
      <input
        ref={input}
        defaultValue={title}
        maxLength={CONVERSATION_TITLE_MAX_LENGTH}
        readOnly={saving}
        aria-label="Conversation title"
        aria-describedby={hint}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            finish(true);
          } else if (event.key === "Escape") {
            // Only this field closes; the history drawer around it stays open.
            event.preventDefault();
            event.stopPropagation();
            finish(false);
          }
        }}
        onBlur={() => {
          if (!ended.current) onSave(input.current?.value ?? "");
        }}
        // 16 px below 768 px, so phones do not zoom in when the field gets the focus.
        className="block w-full bg-transparent p-0 text-base leading-5 font-medium text-inherit outline-none selection:bg-ink/20 md:text-sm"
      />
      <span aria-hidden className="block text-xs opacity-75">
        {detail}
      </span>
      <span id={hint} className="sr-only">
        Press Enter to save or Escape to cancel.
      </span>
    </div>
  );
}
