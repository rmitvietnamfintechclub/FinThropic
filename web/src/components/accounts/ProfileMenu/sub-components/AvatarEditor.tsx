import { Trash2, Upload } from "lucide-react";
import { useRef } from "react";
import { SECONDARY_BUTTON } from "@/common/ui/data/styles";
import { AVATAR_SOURCE_TYPES, type AccountDto } from "@/contracts/accounts.dto";
import { useAvatarUpload } from "../hooks/useAvatarUpload.hook";
import { Avatar } from "./Avatar";

/** The profile photo: upload, replace or remove. Choosing a file saves it at once. */
export function AvatarEditor({ account }: { account: AccountDto }) {
  const avatar = useAvatarUpload();
  const input = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={account.name} src={account.avatarUrl} large />
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-2">
        <p className="font-semibold [overflow-wrap:anywhere]">{account.name}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={SECONDARY_BUTTON}
            disabled={avatar.busy !== null}
            onClick={() => input.current?.click()}
          >
            <Upload aria-hidden className="size-4" />
            {avatar.busy === "upload"
              ? "Uploading…"
              : account.avatarUrl
                ? "Change photo"
                : "Upload photo"}
          </button>
          {account.avatarUrl ? (
            <button
              type="button"
              className={SECONDARY_BUTTON}
              disabled={avatar.busy !== null}
              onClick={avatar.remove}
            >
              <Trash2 aria-hidden className="size-4" />
              {avatar.busy === "remove" ? "Removing…" : "Remove photo"}
            </button>
          ) : null}
        </div>
        <input
          ref={input}
          type="file"
          accept={AVATAR_SOURCE_TYPES.join(",")}
          aria-label="Choose a profile photo"
          // The button above opens it, so it is not a second stop for the keyboard.
          tabIndex={-1}
          className="sr-only"
          onChange={(event) => {
            avatar.choose(event.target.files?.[0]);
            // So the same file can be chosen again.
            event.target.value = "";
          }}
        />
        <p className="text-xs text-ink-muted">
          JPG, PNG or WebP, up to 5 MB. The middle of the picture is used.
        </p>
      </div>
    </div>
  );
}
