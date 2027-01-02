import type { ChangeEvent } from "react";
import { TextField } from "@/common/ui/data/Field";
import { CONTROL } from "@/common/ui/data/styles";
import type { AccountDto } from "@/contracts/accounts.dto";
import { ACCOUNT_NAME_MAX_LENGTH, NEW_PASSWORD_MIN_LENGTH } from "@/contracts/accounts.dto";
import { useAccountForm, type PasswordField } from "../hooks/useAccountForm.hook";
import { AvatarEditor } from "./AvatarEditor";

export const ROLE_NAMES: Record<AccountDto["role"], string> = {
  member: "Member",
  ebmb: "EBMB",
  admin: "Admin",
};

const SUBMIT =
  "min-h-11 cursor-pointer self-start rounded-full bg-brand-navy px-5 text-sm font-medium text-on-navy outline-none hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-500";

const READ_ONLY = `${CONTROL} read-only:border-neutral-200 read-only:bg-neutral-100`;

export function AccountTab({ account }: { account: AccountDto }) {
  const { nameRef, currentRef, nextRef, againRef, ...form } = useAccountForm(account);
  const password = (field: PasswordField) => ({
    type: "password",
    value: form.passwords[field],
    error: form.errorOf(field),
    onChange: (event: ChangeEvent<HTMLInputElement>) => form.setPassword(field, event.target.value),
  });

  return (
    <div className="flex flex-col gap-8">
      <AvatarEditor account={account} />

      <form
        noValidate
        onSubmit={(event) => void form.saveName(event)}
        className="flex flex-col gap-4"
      >
        <TextField
          label="Display name"
          autoComplete="name"
          maxLength={ACCOUNT_NAME_MAX_LENGTH}
          value={form.name}
          error={form.errorOf("name")}
          ref={nameRef}
          onChange={(event) => form.setName(event.target.value)}
        />
        <button
          type="submit"
          disabled={!form.nameChanged || form.saving !== null}
          className={SUBMIT}
        >
          {form.saving === "name" ? "Saving…" : "Save name"}
        </button>
      </form>

      <div className="flex flex-col gap-4">
        <TextField label="Email" value={account.email} readOnly className={READ_ONLY} />
        <TextField
          label="Role"
          value={ROLE_NAMES[account.role]}
          readOnly
          className={READ_ONLY}
          hint="A club administrator manages your email and role."
        />
      </div>

      <form
        noValidate
        onSubmit={(event) => void form.savePassword(event)}
        className="flex flex-col gap-4 border-t border-neutral-200 pt-6"
      >
        <h3 className="font-semibold">Change password</h3>
        <TextField
          label="Current password"
          autoComplete="current-password"
          ref={currentRef}
          {...password("current")}
        />
        <TextField
          label="New password"
          hint={`At least ${NEW_PASSWORD_MIN_LENGTH} characters.`}
          autoComplete="new-password"
          ref={nextRef}
          {...password("next")}
        />
        <TextField
          label="New password again"
          autoComplete="new-password"
          ref={againRef}
          {...password("again")}
        />
        <button type="submit" disabled={form.saving !== null} className={SUBMIT}>
          {form.saving === "password" ? "Changing…" : "Change password"}
        </button>
      </form>
    </div>
  );
}
