import "server-only";
import { DRIVE_MARKER_PREFIX } from "../constants/documents.constants";
import type {
  BatchFile,
  IndexingRepository,
  IndexingService,
  QueueResult,
  WorkerStarter,
} from "../interfaces/documents.interface";

// Service: hands uploaded files to the ingest worker (#129, #130, ADR 0042). The queue is the
// documents table itself: status `processing` with no lock time. Starting the worker only makes it
// look sooner, so a failed start loses nothing.
export class DefaultIndexingService implements IndexingService {
  constructor(
    private readonly repository: IndexingRepository,
    private readonly worker: WorkerStarter,
  ) {}

  async confirmUpload(batchId: string): Promise<QueueResult> {
    const files = await this.repository.batchFiles(batchId);
    if (!files) return "not_found";
    const waiting = files.filter((file) => file.status === "uploading");
    // Asked twice, for example after a lost reply: the files are already on their way.
    if (waiting.length === 0) return "queued";
    // Storage decides, not the browser: a file that never arrived stays `uploading` to be sent again.
    const arrived = await Promise.all(
      waiting.map((file) => this.repository.hasArrived(file.storagePath)),
    );
    const ids = waiting.filter((_, index) => arrived[index]).map((file) => file.documentId);
    if (ids.length === 0) return "conflict";
    await this.repository.queue(ids, "uploading");
    await this.worker.start();
    return "queued";
  }

  status(batchId: string): Promise<BatchFile[] | null> {
    return this.repository.batchFiles(batchId);
  }

  async retry(documentId: string): Promise<QueueResult> {
    const file = await this.repository.findFile(documentId);
    if (!file) return "not_found";
    // A document indexed straight from Drive has no file here: the Drive workflow retries it (ADR 0038).
    if (file.storagePath.startsWith(DRIVE_MARKER_PREFIX)) return "conflict";
    if ((await this.repository.queue([documentId], "failed")) === 0) return "conflict";
    await this.worker.start();
    return "queued";
  }
}
