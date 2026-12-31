import "server-only";
import type {
  CloseDocumentRequestDto,
  CreateDocumentRequestDto,
  DocumentRequestDto,
  DocumentRequestQueryDto,
  RequestStatusDto,
} from "@/contracts/requests.dto";
import type { Session } from "@/server/modules/auth";

/** Who is asking: the list and the document shown depend on it. */
export type Viewer = Pick<Session, "userId" | "role">;

/** One request as the reader may see it. Same shape as the contract. */
export type DocumentRequest = DocumentRequestDto;

export interface RequestListFilter {
  /** Only this person's requests. Null: every request (an Admin). */
  requesterId: string | null;
  status: RequestStatusDto | null;
  page: number;
  pageSize: number;
}

/** A document chosen on closing, with the level that decides who may read it. */
export interface RequestedDocument {
  id: string;
  name: string;
  accessLevel: string;
}

/** What closing writes. `documentId` only when the outcome is done. */
export interface RequestClosing {
  status: "done" | "rejected";
  documentId: string | null;
  reason: string;
}

export interface RequestRepository {
  /**
   * Runs create_document_request: the question and its time are copied from the caller's own answer
   * that had no information. Null when there is no such answer. `isNew` is false when it was sent before.
   */
  create(
    userId: string,
    requestId: string,
    note: string | null,
  ): Promise<{ id: string; isNew: boolean } | null>;
  /** One request, or null. `viewer` decides whether its document is shown. */
  find(id: string, viewer: Viewer): Promise<DocumentRequest | null>;
  list(
    filter: RequestListFilter,
    viewer: Viewer,
  ): Promise<{ items: DocumentRequest[]; total: number }>;
  /** Takes an open request in one statement. False when it was not open (or not there). */
  take(id: string, adminId: string): Promise<boolean>;
  /**
   * Closes a request in one statement, only while it is taken by `adminId`. `missed` when it was
   * not; `no_document` when the document was deleted meanwhile.
   */
  close(
    id: string,
    adminId: string,
    closing: RequestClosing,
  ): Promise<"closed" | "missed" | "no_document">;
  /** The document, or null. */
  findDocument(documentId: string): Promise<RequestedDocument | null>;
  /** The account's role, or null when it is gone. */
  roleOf(userId: string): Promise<string | null>;
}

export interface RequestService {
  send(
    viewer: Viewer,
    body: CreateDocumentRequestDto,
  ): Promise<{ request: DocumentRequest; isNew: boolean }>;
  list(
    viewer: Viewer,
    query: DocumentRequestQueryDto,
  ): Promise<{ items: DocumentRequest[]; total: number }>;
  take(admin: Viewer, id: string): Promise<DocumentRequest>;
  close(admin: Viewer, id: string, body: CloseDocumentRequestDto): Promise<DocumentRequest>;
}
