import { z } from "zod";
import { pageOf, pageQueryShape } from "./paging";

// Admin documents and batch upload. POST /api/documents/batches (#128), GET /api/documents (#494) and
// DELETE /api/documents/:id (#132) are built. The other routes are planned in docs/ENDPOINTS.md but not
// built, and their exact fields are open (#129, #130, #133); only the local mock serves them.

export const MAX_BATCH_FILES = 20;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const FILE_TYPES = ["pdf", "docx", "xlsx", "csv"] as const;

export const accessLevelDtoSchema = z.enum(["member", "ebmb"]);
export const documentStatusDtoSchema = z.enum(["uploading", "processing", "ready", "failed"]);
export const fileTypeDtoSchema = z.enum(FILE_TYPES);

/** The file type from the name's ending, or null for a type that is refused. */
export function fileTypeOf(name: string): FileTypeDto | null {
  const ending = name.toLowerCase().split(".").pop();
  return FILE_TYPES.find((type) => type === ending) ?? null;
}

export const documentDtoSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  fileType: fileTypeDtoSchema,
  accessLevel: accessLevelDtoSchema,
  status: documentStatusDtoSchema,
  /** The owner's name. */
  owner: z.string().min(1),
  /** Why indexing failed; null unless the status is "failed". */
  error: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  academicYear: z.string().nullable(),
  effectiveDate: z.iso.date().nullable(),
  /** False for an archived version that a newer one replaced. */
  isCurrent: z.boolean(),
  /** The older version this one replaces. */
  supersedes: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});

export const documentListDtoSchema = pageOf(documentDtoSchema);

export const documentQueryDtoSchema = z.object({
  ...pageQueryShape,
  search: z.string().max(200).default(""),
  status: documentStatusDtoSchema.optional(),
  accessLevel: accessLevelDtoSchema.optional(),
  /** "all" includes archived versions. */
  versions: z.enum(["current", "all"]).default("current"),
});

export const updateDocumentRequestDtoSchema = z.object({ accessLevel: accessLevelDtoSchema });

export const academicYearSchema = z.string().regex(/^\d{4}(-\d{4})?$/);

export const batchRequestDtoSchema = z
  .object({
    accessLevel: accessLevelDtoSchema,
    academicYear: academicYearSchema.optional(),
    effectiveDate: z.iso.date().optional(),
    files: z
      .array(
        z.object({
          name: z
            .string()
            .min(1)
            .max(200)
            .refine((name) => fileTypeOf(name) !== null, "type not allowed"),
          size: z.int().positive().max(MAX_FILE_BYTES),
          supersedesId: z.uuid().optional(),
        }),
      )
      .min(1)
      .max(MAX_BATCH_FILES),
  })
  // #135: a version is always dated.
  .refine((batch) => batch.academicYear || batch.effectiveDate, {
    message: "an academic year or an effective date is required",
    path: ["academicYear"],
  });

/** 201. One entry per file, in the order sent. */
export const batchCreatedDtoSchema = z.object({
  batchId: z.uuid(),
  files: z.array(
    z.object({
      name: z.string(),
      /** Null for a duplicate: the first copy is kept and this one is not uploaded. */
      documentId: z.uuid().nullable(),
      /** Where the file itself goes (Storage). Null: there is nothing to send (the mock). */
      uploadUrl: z.url().nullable(),
      duplicateOf: z.string().nullable(),
    }),
  ),
});

export const batchStatusDtoSchema = z.object({
  batchId: z.uuid(),
  files: z.array(
    z.object({
      documentId: z.uuid(),
      status: documentStatusDtoSchema,
      error: z.string().nullable(),
    }),
  ),
});

/** Replies with no body (204, 202). */
export const noContentDtoSchema = z.null();

export type AccessLevelDto = z.infer<typeof accessLevelDtoSchema>;
export type DocumentStatusDto = z.infer<typeof documentStatusDtoSchema>;
export type FileTypeDto = z.infer<typeof fileTypeDtoSchema>;
export type DocumentDto = z.infer<typeof documentDtoSchema>;
export type DocumentListDto = z.infer<typeof documentListDtoSchema>;
export type BatchRequestDto = z.infer<typeof batchRequestDtoSchema>;
export type BatchCreatedDto = z.infer<typeof batchCreatedDtoSchema>;
export type BatchStatusDto = z.infer<typeof batchStatusDtoSchema>;
export type DocumentQueryDto = z.infer<typeof documentQueryDtoSchema>;
