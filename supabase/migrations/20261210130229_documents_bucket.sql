-- 20261210130229_documents_bucket.sql
-- PBI-021.1 (#128), step 1: the private Storage bucket that holds club files.
-- Path: <documentId>/<original file name>. The access level lives in
-- public.documents, never in the path or the bucket.
-- No policy on storage.objects: user tokens can neither read nor write here.
-- Admins upload through signed upload URLs the server makes with the secret
-- key, and the ingest worker reads with the secret key.
-- The size limit matches MAX_FILE_BYTES in web/src/contracts/documents.dto.ts.
-- No MIME type list: the app and the worker check the type by the file name's
-- ending, while Storage would check the Content-Type the browser sends, which
-- differs by system (Windows sends application/vnd.ms-excel for a .csv).
-- Re-running it resets the bucket to these settings.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20 * 1024 * 1024, null)
on conflict (id) do update set
  public             = excluded.public,
  file_size_limit    = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
