# 0023 A component package may have several hooks and services

Status: accepted
Date: 2026-12-01   Decided by: Quoc Khanh (2 Dec 2026)

## Context
`ARCHITECTURE.md` gives a component package "one hook, one service". Some packages have separate
jobs with their own state: `accounts/ProfileMenu` (the menu, the account form and the photo),
`auth/SignIn` (the form and its progress) and `documents/UploadBatch` (the upload and the status
polling). One hook for all of them grows large and is harder to test.

## Options
1. Keep the rule and merge the hooks: one long file per package that mixes unrelated state.
2. Keep the rule and split the packages: packages cannot import each other, so the parts of one
   screen would have to talk through a global store.
3. Allow several hooks and services in a package, grouped in two folders.

## Decision
Option 3, accepted by the Project Leader on 2 December 2026 because the structure is clean. In a
package:

- `hooks/use<Name>.hook.ts`: state and handlers, no JSX. One per job.
- `services/<name>.service.ts` and its test: the only code that knows the routes.
- `index.tsx` (view only) and `sub-components/` stay as they are. A store or helper used only by
  the package stays at its root.

Everything else in the rule stands: page, package, hook, service, HTTP helper, in one direction;
a package never imports another. A package uses a folder when it has a file for it: for example
`admin/AdminShell` and `auth/Welcome` have no `services/`, and `admin/UnansweredQuestions` has
neither.

## Consequences
- Smaller files, each testable on its own.
- Whoever copies `health/HealthBadge` copies the new shape.
- Nothing enforces "no JSX in a hook" or the folder names; review does.
