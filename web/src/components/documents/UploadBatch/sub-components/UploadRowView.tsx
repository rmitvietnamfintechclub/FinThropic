import {
  Ban,
  CircleAlert,
  CircleCheck,
  Clock,
  CloudUpload,
  Copy,
  FileText,
  LoaderCircle,
  RotateCcw,
  X,
} from "lucide-react";
import { formatBytes } from "@/common/ui/data/format";
import { Badge } from "@/common/ui/data/parts";
import { CONTROL, SECONDARY_BUTTON } from "@/common/ui/data/styles";
import type { DocumentDto } from "@/contracts/documents.dto";
import type { UploadRow } from "../hooks/useUploadBatch.hook";

const STATES = {
  queued: { name: "Queued", icon: Clock, tone: "plain" },
  refused: { name: "Refused", icon: Ban, tone: "danger" },
  duplicate: { name: "Duplicate", icon: Copy, tone: "gold" },
  uploading: { name: "Uploading", icon: CloudUpload, tone: "plain" },
  processing: { name: "Indexing", icon: LoaderCircle, tone: "plain" },
  ready: { name: "Ready", icon: CircleCheck, tone: "plain" },
  failed: { name: "Failed", icon: CircleAlert, tone: "danger" },
} as const;

export function UploadRowView({
  row,
  editable,
  replaceable,
  canRetry,
  onRemove,
  onReplace,
  onRetry,
}: {
  row: UploadRow;
  /** Before the batch is sent. */
  editable: boolean;
  replaceable: DocumentDto[];
  /** False while the batch is still being sent or marked. */
  canRetry: boolean;
  onRemove: () => void;
  onReplace: (id: string) => void;
  onRetry: () => void;
}) {
  const { name, icon, tone } = STATES[row.state];
  const bad = row.state === "refused" || row.state === "failed";
  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-neutral-200 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <FileText aria-hidden className="size-5 flex-none text-ink-muted" />
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-sm font-medium [overflow-wrap:anywhere]">{row.file.name}</p>
          <p className="text-xs text-ink-muted">{formatBytes(row.file.size)}</p>
        </div>
        <Badge icon={icon} tone={tone} spin={row.state === "processing"}>
          {name}
        </Badge>
        {row.state === "failed" && row.documentId && canRetry ? (
          <button
            type="button"
            className={SECONDARY_BUTTON}
            onClick={onRetry}
            aria-label={`Retry ${row.file.name}`}
          >
            <RotateCcw aria-hidden className="size-4" />
            Retry
          </button>
        ) : null}
        {editable ? (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${row.file.name}`}
            className="inline-grid size-11 cursor-pointer place-items-center rounded-full outline-none hover:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-ink"
          >
            <X aria-hidden className="size-4" />
          </button>
        ) : null}
      </div>
      {row.reason ? (
        <p className={`text-sm ${bad ? "text-danger" : "text-ink-muted"}`}>{row.reason}</p>
      ) : null}
      {editable && row.state === "queued" && replaceable.length > 0 ? (
        <label className="flex flex-col gap-1 text-xs text-ink-muted sm:flex-row sm:items-center sm:gap-3">
          Replaces an older version
          <select
            className={`${CONTROL} sm:max-w-sm`}
            value={row.supersedesId}
            onChange={(event) => onReplace(event.target.value)}
            aria-label={`Older version that ${row.file.name} replaces`}
          >
            <option value="">Nothing</option>
            {replaceable.map((document) => (
              <option key={document.id} value={document.id}>
                {document.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </li>
  );
}
