"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useConfirm } from "@/common/ui/data/useConfirm";
import { toast } from "@/common/ui/toast/toastStore";
import {
  createUserRequestDtoSchema,
  type CreateUserRequestDto,
  type UserDto,
  type UserRoleDto,
} from "@/contracts/accounts.dto";
import { useDebounced } from "@/hooks/useDebounced";
import { useLoad } from "@/hooks/useLoad";
import { pageToGoBackTo } from "@/utils/lastPage";
import { HttpError } from "@/utils/http";
import { leaveIfSignedOut } from "@/utils/leaveIfSignedOut";
import {
  createUser,
  getOwnAccount,
  listUsers,
  resendInvitation,
  updateUser,
  type UserFilters,
} from "../services/accountManager.service";

// State and event handlers of the accounts screen. No JSX.

export const ROLE_NAMES: Record<UserRoleDto, string> = {
  member: "Member",
  ebmb: "EBMB",
  admin: "Admin",
};

const NO_FILTERS: UserFilters = { search: "", role: "", status: "", page: 1 };
const EMPTY_FORM: CreateUserRequestDto = { name: "", email: "", role: "member", semester: "" };

const say = (tone: "success" | "error", title: string) =>
  toast.show({ id: "accounts", tone, title, duration: tone === "success" ? 4000 : 6000 });

export function useAccountManager() {
  const [filters, setFilters] = useState(NO_FILTERS);
  const search = useDebounced(filters.search);
  const query = { ...filters, search };
  const list = useLoad(async () => {
    const result = await listUsers(query);
    const back = pageToGoBackTo(result);
    // Only if the screen is still on that page.
    if (back) setFilters((all) => (all.page === result.page ? { ...all, page: back } : all));
    return result;
  }, JSON.stringify(query));
  const own = useLoad(getOwnAccount, "own");
  const confirm = useConfirm();

  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  /** The field in error and what is wrong with it: shown in a toast, read out on the field. */
  const [invalid, setInvalid] = useState<{ field: "name" | "email"; message: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [saving, setSaving] = useState(false);
  const sending = useRef(false);
  /** The person chosen for a role change. */
  const [roleFor, setRoleFor] = useState<UserDto | null>(null);
  const [role, setRole] = useState<UserRoleDto>("member");

  function closeForm() {
    setCreating(false);
    setForm(EMPTY_FORM);
    setInvalid(null);
  }

  // Next.js keeps a page you leave. Close what was open.
  useEffect(
    () => () => {
      closeForm();
      setRoleFor(null);
    },
    [],
  );

  function markInvalid(field: "name" | "email", message: string) {
    setInvalid({ field, message });
    say("error", message);
  }

  // The field in error takes the focus, so a keyboard or screen reader user lands on it.
  useEffect(() => {
    if (invalid) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [invalid]);

  async function create(event: FormEvent) {
    event.preventDefault();
    if (sending.current) return;
    const input = createUserRequestDtoSchema.safeParse(form);
    if (!input.success) {
      const field = input.error.issues[0]?.path[0] === "email" ? "email" : "name";
      return markInvalid(
        field,
        field === "email" ? "Enter a valid email address." : "Enter a name.",
      );
    }
    sending.current = true;
    setSaving(true);
    try {
      const user = await createUser(input.data);
      closeForm();
      say("success", `Account created. An invitation was sent to ${user.email}.`);
      list.reload();
    } catch (error) {
      if (leaveIfSignedOut(error)) return;
      if (error instanceof HttpError && error.status === 409) {
        markInvalid("email", "An account with this email already exists.");
      } else {
        say("error", "We could not create the account. Try again.");
      }
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  async function act(run: () => Promise<unknown>, done: string) {
    try {
      await run();
      say("success", done);
    } catch (error) {
      if (leaveIfSignedOut(error)) return;
      say(
        "error",
        error instanceof HttpError && error.status === 409
          ? "This change is not allowed: it would affect your own account or leave no active Admin."
          : "We could not make this change. Try again.",
      );
    }
    list.reload();
  }

  return {
    list,
    filters,
    filter: (change: Partial<UserFilters>) => setFilters((all) => ({ ...all, page: 1, ...change })),
    filtered: Boolean(filters.search || filters.role || filters.status),
    ownEmail: own.data?.email,
    confirm,

    creating,
    openForm: () => setCreating(true),
    closeForm,
    form,
    setForm: (change: Partial<CreateUserRequestDto>) => {
      setForm((all) => ({ ...all, ...change }));
      setInvalid(null);
    },
    /** What is wrong with a field, or undefined. */
    errorOf: (field: "name" | "email") => (invalid?.field === field ? invalid.message : undefined),
    formRef,
    saving,
    create: (event: FormEvent) => void create(event),

    roleFor,
    role,
    setRole,
    openRole(user: UserDto) {
      setRole(user.role);
      setRoleFor(user);
    },
    closeRole: () => setRoleFor(null),
    confirmRole() {
      const user = roleFor;
      setRoleFor(null);
      if (!user || user.role === role) return;
      void act(
        () => updateUser(user.id, { role }),
        `${user.name} now has the ${ROLE_NAMES[role]} role.`,
      );
    },

    askStatus(user: UserDto) {
      const deactivate = user.status === "active";
      confirm.ask({
        title: deactivate ? "Deactivate account?" : "Reactivate account?",
        description: deactivate
          ? `${user.name} (${user.email}) will be signed out and cannot sign in. Their history is kept, and you can reactivate the account later.`
          : `${user.name} (${user.email}) will be able to sign in again with their old password.`,
        action: deactivate ? "Deactivate account" : "Reactivate account",
        destructive: deactivate,
        run: () =>
          act(
            () => updateUser(user.id, { status: deactivate ? "deactivated" : "active" }),
            deactivate ? "Account deactivated." : "Account reactivated.",
          ),
      });
    },
    resend: (user: UserDto) =>
      void act(() => resendInvitation(user.id), `Invitation sent again to ${user.email}.`),
  };
}
