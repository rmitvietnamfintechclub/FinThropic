# AuditLog

Owner: Frontend 3. PBI-023.3 (#138).

The audit log with filters. Read only. The events come from `GET /api/audit` (#134), which only an Admin may call.

The events are shown as a line list grouped by day, in the style of React Bits' Line Sidebar (`sub-components/AuditLineList.tsx`), not a table.
