import "server-only";
import type {
  CloseDocumentRequestDto,
  CreateDocumentRequestDto,
  DocumentRequestQueryDto,
} from "@/contracts/requests.dto";
import type { AuditService } from "@/server/modules/audit";
import {
  AlreadyClosedError,
  AlreadyTakenError,
  AnswerNotFoundError,
  InvalidDocumentError,
  NotHandlerError,
  RequestNotFoundError,
} from "../errors";
import type {
  DocumentRequest,
  RequestRepository,
  RequestService,
  Viewer,
} from "../interfaces/requests.interface";
import { mayRead } from "../repositories/request.repository";

// Service: the steps of a request for a missing document (PBI-050, #391) and their audit events (AC5).
// The audit target is the request id, never the question: the question is the member's own words.
export class DefaultRequestService implements RequestService {
  constructor(
    private readonly repository: RequestRepository,
    private readonly audit: AuditService,
  ) {}

  async send(viewer: Viewer, body: CreateDocumentRequestDto) {
    const created = await this.repository.create(viewer.userId, body.requestId, body.note ?? null);
    if (!created) throw new AnswerNotFoundError();
    const request = await this.found(created.id, viewer);
    // Sending the same answer twice makes one request and one event.
    if (created.isNew) {
      await this.audit.record({
        actorId: viewer.userId,
        action: "request.send",
        target: request.id,
      });
    }
    return { request, isNew: created.isNew };
  }

  list(viewer: Viewer, query: DocumentRequestQueryDto) {
    return this.repository.list(
      {
        requesterId: viewer.role === "admin" ? null : viewer.userId,
        status: query.status ?? null,
        page: query.page,
        pageSize: query.pageSize,
      },
      viewer,
    );
  }

  async take(admin: Viewer, id: string): Promise<DocumentRequest> {
    if (await this.repository.take(id, admin.userId)) {
      await this.audit.record({ actorId: admin.userId, action: "request.take", target: id });
      return this.found(id, admin);
    }
    const request = await this.found(id, admin);
    // Pressed twice by the same Admin: it is theirs already, nothing new to log.
    if (request.status === "taken" && request.handler?.id === admin.userId) return request;
    throw new AlreadyTakenError(request.handler?.name ?? "");
  }

  async close(admin: Viewer, id: string, body: CloseDocumentRequestDto): Promise<DocumentRequest> {
    const request = await this.found(id, admin);
    if (request.status === "done" || request.status === "rejected") throw new AlreadyClosedError();
    if (request.status !== "taken" || request.handler?.id !== admin.userId) {
      throw new NotHandlerError();
    }

    let documentName: string | null = null;
    if (body.outcome === "done") {
      // The member must be able to open what answers them: no EBMB document for a member.
      const document = await this.repository.findDocument(body.documentId);
      const role = await this.repository.roleOf(request.requester.id);
      if (!document || !role || !mayRead(role, document.accessLevel)) {
        throw new InvalidDocumentError();
      }
      documentName = document.name;
    }

    const result = await this.repository.close(id, admin.userId, {
      status: body.outcome,
      documentId: body.outcome === "done" ? body.documentId : null,
      reason: body.reason,
    });
    if (result === "no_document") throw new InvalidDocumentError();
    if (result === "missed") {
      // Changed between the read above and the update: closed by now, or no longer ours.
      const now = await this.found(id, admin);
      if (now.status === "done" || now.status === "rejected") throw new AlreadyClosedError();
      throw new NotHandlerError();
    }

    await this.audit.record({
      actorId: admin.userId,
      action: body.outcome === "done" ? "request.done" : "request.reject",
      target: id,
      ...(documentName === null ? {} : { metadata: { document: documentName } }),
    });
    return this.found(id, admin);
  }

  private async found(id: string, viewer: Viewer): Promise<DocumentRequest> {
    const request = await this.repository.find(id, viewer);
    if (!request) throw new RequestNotFoundError();
    return request;
  }
}
