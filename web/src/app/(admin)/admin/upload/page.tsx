import type { Metadata } from "next";
import { UploadBatch } from "@/components/documents/UploadBatch";

export const metadata: Metadata = { title: "Upload files | FinThropic Admin" };

export default function UploadPage() {
  return <UploadBatch />;
}
