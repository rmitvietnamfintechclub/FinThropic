"use client";

import { BrandHeader } from "@/common/ui/brand/BrandHeader";
import { useCleanAddress } from "../hooks/useWelcome.hook";

// The shared brand header, plus the welcome page's rule that its address stays "/".
export function SiteHeader() {
  useCleanAddress();
  return <BrandHeader />;
}
