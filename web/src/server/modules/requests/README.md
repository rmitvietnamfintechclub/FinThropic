# requests module

- **Owner:** Trong Giap (Backend 2)
- **Does:** Requests for a missing document (PBI-050). A member sends one from a chat answer that had no information; an Admin takes it, then closes it with a document and a reason, or rejects it with a reason. Every step is written to the audit log.
- **Owns tables:** document_requests (`supabase/migrations/20261228105934_document_requests.sql`, #390)
- **PBIs:** PBI-050 (#389): API #391; member screens #392, Admin screens #393
- **Writes:** only through the admin client, after `withAuth` (and `withRole(["admin"])` for take and close). Users have no write policy on the table, so nobody can skip the API and its audit log with their own token.
- **Reads:** also through the admin client, scoped in code: an Admin gets every request, anyone else only their own. Names of the requester and the Admin come from `profiles`, which a member cannot read under Row Level Security. A document is shown only when the reader's level may read it.

Routes and answers are in `docs/ENDPOINTS.md`.
