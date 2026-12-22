import "server-only";
import type { DocumentQueryDto } from "@/contracts/documents.dto";
import type {
  DocumentListRepository,
  DocumentListService,
  DocumentPage,
} from "../interfaces/documents.interface";

// Service: the document list on the Admin screen (#494).
export class DefaultDocumentListService implements DocumentListService {
  constructor(private readonly repository: DocumentListRepository) {}

  async list(query: DocumentQueryDto): Promise<DocumentPage> {
    const { items, total } = await this.repository.list(query);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }
}
