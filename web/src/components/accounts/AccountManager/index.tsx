"use client";

import {
  Ban,
  CircleCheck,
  FileUp,
  Hourglass,
  Mail,
  RotateCcw,
  ShieldCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import Link from "next/link";
import { DataTable } from "@/common/ui/data/DataTable";
import { SelectField, TextField } from "@/common/ui/data/Field";
import { Filters } from "@/common/ui/data/Filters";
import { formatDateTime } from "@/common/ui/data/format";
import { ConfirmDialog, Modal } from "@/common/ui/data/Modal";
import { Badge, ListStates, PageHeader, Pager } from "@/common/ui/data/parts";
import { RowMenu } from "@/common/ui/data/RowMenu";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/common/ui/data/styles";
import { ACCOUNT_NAME_MAX_LENGTH, type UserRoleDto } from "@/contracts/accounts.dto";
import type { UserFilters } from "./services/accountManager.service";
import { ROLE_NAMES, useAccountManager } from "./hooks/useAccountManager.hook";
import { FormField } from "./sub-components/FormField";

const ROLE_OPTIONS = Object.entries(ROLE_NAMES).map(([value, label]) => ({ value, label }));

// Package entry: view only. Owner: Frontend 3. PBI-023.2 (#137), wireframe screen 9 (#211).
export function AccountManager() {
  // The ref is taken apart from the state: refs are only handed to elements.
  const { formRef, ...screen } = useAccountManager();
  const { data, status, reload } = screen.list;

  return (
    <section className="flex flex-col gap-5">
      <PageHeader title="Accounts">
        <Link
          href="/admin/accounts/import"
          transitionTypes={["nav-forward"]}
          className={SECONDARY_BUTTON}
        >
          <FileUp aria-hidden className="size-4" />
          Import roster
        </Link>
        <button type="button" className={PRIMARY_BUTTON} onClick={screen.openForm}>
          <UserPlus aria-hidden className="size-4" />
          Create account
        </button>
      </PageHeader>

      <Filters
        columns="sm:grid-cols-3"
        active={[screen.filters.role, screen.filters.status].filter(Boolean).length}
        search={
          <TextField
            label="Search by name or email"
            type="search"
            value={screen.filters.search}
            onChange={(event) => screen.filter({ search: event.target.value })}
          />
        }
      >
        <SelectField
          label="Role"
          value={screen.filters.role}
          onChange={(value) => screen.filter({ role: value as UserFilters["role"] })}
          options={[{ value: "", label: "Any role" }, ...ROLE_OPTIONS]}
        />
        <SelectField
          label="Status"
          value={screen.filters.status}
          onChange={(value) => screen.filter({ status: value as UserFilters["status"] })}
          options={[
            { value: "", label: "Any status" },
            { value: "active", label: "Active or invited" },
            { value: "deactivated", label: "Deactivated" },
          ]}
        />
      </Filters>

      <ListStates
        status={status}
        total={data?.total}
        emptyTitle={screen.filtered ? "No account matches" : "No accounts yet"}
        emptyHint={
          screen.filtered ? "Change the search or the filters." : "Create the first account."
        }
        onRetry={reload}
      >
        {data && data.items.length > 0 ? (
          <>
            <DataTable
              label="Accounts"
              rows={data.items}
              rowKey={(user) => user.id}
              columns={[
                {
                  header: "Name",
                  primary: true,
                  cell: (user) => (
                    <div className="flex min-w-0 flex-col">
                      <span className="font-medium">
                        {user.name}
                        {user.email === screen.ownEmail ? " (you)" : ""}
                      </span>
                      <span className="text-xs text-ink-muted">{user.email}</span>
                    </div>
                  ),
                },
                {
                  header: "Role",
                  // The semester sits under the role: a column of its own broke words at 1024 px.
                  cell: (user) => (
                    <div className="flex flex-col whitespace-nowrap">
                      <span>{ROLE_NAMES[user.role]}</span>
                      <span className="text-xs text-ink-muted">
                        {user.semester ?? "No semester"}
                      </span>
                    </div>
                  ),
                },
                {
                  header: "Status",
                  cell: (user) =>
                    user.status !== "active" ? (
                      <Badge icon={Ban} tone="danger">
                        Deactivated
                      </Badge>
                    ) : user.lastSignInAt ? (
                      <Badge icon={CircleCheck}>Active</Badge>
                    ) : (
                      <Badge icon={Hourglass}>Invited</Badge>
                    ),
                },
                {
                  header: "Last sign-in",
                  cell: (user) =>
                    user.lastSignInAt ? (
                      formatDateTime(user.lastSignInAt)
                    ) : (
                      <span className="text-ink-muted">Never</span>
                    ),
                },
                {
                  header: "Actions",
                  className: "md:text-right",
                  cell: (user) => {
                    // Nobody changes their own role or status (409 on the server too).
                    const own = user.email === screen.ownEmail;
                    return (
                      <div className="flex justify-end">
                        <RowMenu
                          label={`Actions for ${user.name}`}
                          actions={[
                            {
                              label: "Change role",
                              icon: ShieldCheck,
                              disabled: own,
                              onSelect: () => screen.openRole(user),
                            },
                            ...(user.status === "active" && !user.lastSignInAt
                              ? [
                                  {
                                    label: "Resend invitation",
                                    icon: Mail,
                                    onSelect: () => screen.resend(user),
                                  },
                                ]
                              : []),
                            user.status === "active"
                              ? {
                                  label: "Deactivate account",
                                  icon: UserX,
                                  danger: true,
                                  disabled: own,
                                  onSelect: () => screen.askStatus(user),
                                }
                              : {
                                  label: "Reactivate account",
                                  icon: RotateCcw,
                                  onSelect: () => screen.askStatus(user),
                                },
                          ]}
                        />
                      </div>
                    );
                  },
                },
              ]}
            />
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPage={(page) => screen.filter({ page })}
            />
          </>
        ) : null}
      </ListStates>

      <Modal
        open={screen.creating}
        title="Create account"
        description="The person gets an invitation email to set their password."
        onClose={screen.closeForm}
      >
        <form ref={formRef} noValidate onSubmit={screen.create} className="flex flex-col gap-4">
          <FormField
            label="Name"
            autoComplete="off"
            maxLength={ACCOUNT_NAME_MAX_LENGTH}
            error={screen.errorOf("name")}
            value={screen.form.name}
            onChange={(event) => screen.setForm({ name: event.target.value })}
          />
          <FormField
            label="Email"
            type="email"
            autoComplete="off"
            error={screen.errorOf("email")}
            value={screen.form.email}
            onChange={(event) => screen.setForm({ email: event.target.value })}
          />
          <SelectField
            label="Role"
            hint="Member reads Member documents. EBMB and Admin also read EBMB documents."
            options={ROLE_OPTIONS}
            value={screen.form.role}
            onChange={(value) => screen.setForm({ role: value as UserRoleDto })}
          />
          <FormField
            label="Semester"
            hint="The year, then A, B or C, for example 2026C."
            autoComplete="off"
            autoCapitalize="characters"
            error={screen.errorOf("semester")}
            value={screen.form.semester}
            onChange={(event) => screen.setForm({ semester: event.target.value })}
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={SECONDARY_BUTTON} onClick={screen.closeForm}>
              Cancel
            </button>
            <button type="submit" className={PRIMARY_BUTTON} disabled={screen.saving}>
              {screen.saving ? "Creating…" : "Create account"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={screen.roleFor !== null}
        title="Change role"
        description={
          screen.roleFor
            ? `${screen.roleFor.name} (${screen.roleFor.email}). The role decides which documents they can read.`
            : ""
        }
        onClose={screen.closeRole}
      >
        <SelectField
          label="New role"
          options={ROLE_OPTIONS}
          value={screen.role}
          onChange={(value) => screen.setRole(value as UserRoleDto)}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={SECONDARY_BUTTON} onClick={screen.closeRole}>
            Cancel
          </button>
          <button
            type="button"
            className={PRIMARY_BUTTON}
            disabled={screen.role === screen.roleFor?.role}
            onClick={screen.confirmRole}
          >
            Change role
          </button>
        </div>
      </Modal>

      <ConfirmDialog {...screen.confirm} />
    </section>
  );
}
