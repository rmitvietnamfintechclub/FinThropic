import { useId, type ComponentProps } from "react";
import type { AccountDto } from "@/contracts/accounts.dto";
import { ACCOUNT_NAME_MAX_LENGTH, NEW_PASSWORD_MIN_LENGTH } from "@/contracts/accounts.dto";
import { useAccountForm, type PasswordField } from "../useAccountForm.hook";
import { Avatar } from "./Avatar";

export const ROLE_NAMES: Record<AccountDto["role"], string> = {
  member: "Member",
  ebmb: "EBMB",
  admin: "Admin",
};

const SUBMIT =
  "min-h-11 cursor-pointer self-start rounded-full bg-brand-navy px-5 text-sm font-medium text-on-navy outline-none hover:brightness-125 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-500";

function Field({
  label,
  hint,
  invalid = false,
  ...input
}: { label: string; hint?: string; invalid?: boolean } & ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="min-h-11 w-full rounded-xl border border-neutral-500 bg-surface px-3 text-base text-ink outline-none read-only:border-neutral-200 read-only:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink aria-invalid:border-danger aria-invalid:ring-1 aria-invalid:ring-danger"
        {...input}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function AccountTab({ account }: { account: AccountDto }) {
  const form = useAccountForm(account);
  const password = (field: PasswordField, label: string, hint?: string) => (
    <Field
      label={label}
      hint={hint}
      type="password"
      autoComplete={field === "current" ? "current-password" : "new-password"}
      value={form.passwords[field]}
      invalid={form.invalid === field}
      onChange={(event) => form.setPassword(field, event.target.value)}
    />
  );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-4">
        <Avatar name={account.name} large />
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">{account.name}</p>
          <p className="text-sm text-ink-muted">Your picture shows your initials.</p>
        </div>
      </div>

      <form
        noValidate
        onSubmit={(event) => void form.saveName(event)}
        className="flex flex-col gap-4"
      >
        <Field
          label="Display name"
          autoComplete="name"
          maxLength={ACCOUNT_NAME_MAX_LENGTH}
          value={form.name}
          invalid={form.invalid === "name"}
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
        <Field label="Email" value={account.email} readOnly />
        <Field
          label="Role"
          value={ROLE_NAMES[account.role]}
          readOnly
          hint="A club administrator manages your email and role."
        />
      </div>

      <form
        noValidate
        onSubmit={(event) => void form.savePassword(event)}
        className="flex flex-col gap-4 border-t border-neutral-200 pt-6"
      >
        <h3 className="font-semibold">Change password</h3>
        {password("current", "Current password")}
        {password("next", "New password", `At least ${NEW_PASSWORD_MIN_LENGTH} characters.`)}
        {password("again", "New password again")}
        <button type="submit" disabled={form.saving !== null} className={SUBMIT}>
          {form.saving === "password" ? "Changing…" : "Change password"}
        </button>
      </form>
    </div>
  );
}
